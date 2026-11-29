-- Reversão do inventário geral por endereço (migrations 20261130090000 … 20261130090500).
-- Uma transação. Recusa se houver inventário por endereço ainda aberto: finalize,
-- encerre com pendências ou cancele antes (o código antigo não conhece "Em apuração").
-- Devolve as nove funções à definição guardada em integracao.bkp_funcao_definicao
-- (estado da Onda 2), tira as RPCs e funções novas e o gatilho de configuração.
-- Ficam, sem uso: o valor EM_APURACAO do enum (Postgres não remove valor de enum),
-- as colunas novas de inventario, as tabelas inventario_endereco_rodada,
-- inventario_contagem_parte e inventario_endereco_item (histórico das contagens),
-- os eventos/origens novos aceitos nos checks e a permissão "Inventário · Encerrar
-- contagem". Ajustes de estoque feitos nesse período continuam no estoque e no ledger.

BEGIN;

-- 0) Nada aberto no modo por endereço
DO $do$
DECLARE n int;
BEGIN
  SELECT count(*) INTO n FROM public.inventario
   WHERE modalidade_apuracao IS NOT NULL
     AND status IN ('CRIADO', 'GERANDO_TAREFAS', 'EM_CONTAGEM', 'AGUARDANDO_RECONTAGEM', 'EM_ANALISE', 'EM_APURACAO');
  IF n > 0 THEN
    RAISE EXCEPTION 'Reversão: % inventário(s) por endereço ainda abertos. Finalize, encerre ou cancele antes.', n;
  END IF;
END
$do$;

-- 1) Funções novas
DROP FUNCTION IF EXISTS public.rpc_coletor_inventario_enderecos_situacao(uuid);
DROP FUNCTION IF EXISTS public.rpc_coletor_inventario_endereco_abrir(uuid, numeric, uuid);
DROP FUNCTION IF EXISTS public.rpc_coletor_inventario_endereco_parte(uuid, text, numeric, text, date, date, uuid);
DROP FUNCTION IF EXISTS public.rpc_coletor_inventario_endereco_desfazer_parte(uuid);
DROP FUNCTION IF EXISTS public.rpc_coletor_inventario_endereco_resumo(uuid);
DROP FUNCTION IF EXISTS public.rpc_coletor_inventario_endereco_fechar(uuid, uuid);
DROP FUNCTION IF EXISTS public.rpc_inventario_encerrar_contagem(uuid, text);
DROP FUNCTION IF EXISTS public.rpc_inventario_apuracao(uuid, text, text, integer, integer);
DROP FUNCTION IF EXISTS public.rpc_inventario_apuracao_endereco(uuid, uuid);
DROP FUNCTION IF EXISTS public.rpc_inventario_apuracao_decidir(uuid, text, text, uuid[]);
DROP FUNCTION IF EXISTS public.rpc_inventario_endereco_supervisor(uuid, uuid, text, text);
DROP FUNCTION IF EXISTS public.rpc_inventario_config_recontagem(uuid, boolean, text);
DROP FUNCTION IF EXISTS public._fn_inv_end_descartar_abertos(uuid, uuid, uuid, text);
DROP FUNCTION IF EXISTS public._fn_inv_end_liberar_todos(uuid, uuid);
DROP FUNCTION IF EXISTS public._fn_inv_end_aceitar_item(uuid, uuid, uuid);
DROP FUNCTION IF EXISTS public._fn_inv_end_descartar_rodada(uuid, uuid, uuid, text);
DROP FUNCTION IF EXISTS public._fn_inv_end_fechar_rodada(uuid, uuid, uuid, text, text);
DROP FUNCTION IF EXISTS public._fn_inv_end_finalizar_item(uuid, numeric, uuid, boolean);
DROP FUNCTION IF EXISTS public._fn_inv_end_atribuir(uuid, uuid, uuid, uuid);
DROP FUNCTION IF EXISTS public._fn_inv_end_liberar(uuid, uuid, uuid);
DROP FUNCTION IF EXISTS public._fn_inv_end_rotulo(uuid);
DROP FUNCTION IF EXISTS public._fn_inv_end_enderecos(uuid, uuid, uuid);
DROP FUNCTION IF EXISTS public._fn_inv_end_regra(text, integer, numeric, numeric, numeric, numeric, numeric, numeric);
DROP FUNCTION IF EXISTS public._fn_inv_end_dentro(numeric, numeric, numeric, numeric);
DROP FUNCTION IF EXISTS public.fn_seed_permissao_inventario_encerrar_contagem(uuid);
DROP TRIGGER IF EXISTS trg_inventario_apuracao_imutavel ON public.inventario;
DROP FUNCTION IF EXISTS public.tg_inventario_apuracao_imutavel();

-- 2) fn_criar_inventario_v2 volta para a assinatura de 19 parâmetros
DROP FUNCTION IF EXISTS public.fn_criar_inventario_v2(uuid,uuid,uuid,uuid,text,enum_tipo_inventario,enum_execucao_inventario,boolean,date,uuid,uuid,uuid,uuid,enum_criterio_selecao_inventario,enum_curva,integer,boolean,date,date,text,numeric,numeric,boolean);

-- 3) Funções trocadas: volta ao que estava antes deste pacote
DO $do$
DECLARE r record; n int := 0;
BEGIN
  FOR r IN SELECT DISTINCT ON (funcao) funcao, definicao
             FROM integracao.bkp_funcao_definicao
            WHERE motivo = 'Antes de inventario_geral_enderecos'
            ORDER BY funcao, criado_em DESC LOOP
    EXECUTE r.definicao;
    n := n + 1;
  END LOOP;
  IF n <> 9 THEN
    RAISE EXCEPTION 'Reversão: esperadas 9 definições guardadas, encontradas %', n;
  END IF;
END
$do$;
REVOKE ALL ON FUNCTION public.fn_criar_inventario_v2(uuid,uuid,uuid,uuid,text,enum_tipo_inventario,enum_execucao_inventario,boolean,date,uuid,uuid,uuid,uuid,enum_criterio_selecao_inventario,enum_curva,integer,boolean,date,date) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.fn_criar_inventario_v2(uuid,uuid,uuid,uuid,text,enum_tipo_inventario,enum_execucao_inventario,boolean,date,uuid,uuid,uuid,uuid,enum_criterio_selecao_inventario,enum_curva,integer,boolean,date,date) TO authenticated, service_role;

COMMIT;

-- Limpeza opcional (apaga o histórico das contagens por endereço; rode à parte se quiser):
-- DROP TABLE public.inventario_contagem_parte, public.inventario_endereco_item, public.inventario_endereco_rodada;
-- ALTER TABLE public.inventario DROP CONSTRAINT inventario_modalidade_apuracao_check, DROP CONSTRAINT inventario_tolerancia_check,
--   DROP COLUMN modalidade_apuracao, DROP COLUMN tolerancia_pct, DROP COLUMN tolerancia_unidades,
--   DROP COLUMN permite_mesmo_operador_recontagem, DROP COLUMN contagem_encerrada_em, DROP COLUMN contagem_encerrada_por;
