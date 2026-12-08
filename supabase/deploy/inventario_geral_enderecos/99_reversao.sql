-- Reversão do inventário por endereço (migrations 20261130090000 … 20261208090000).
-- Uma transação. Recusa se houver inventário por endereço ainda aberto: finalize,
-- encerre com pendências ou cancele antes (o código antigo não conhece "Em apuração").
-- Devolve as treze funções à definição guardada em integracao.bkp_funcao_definicao
-- (estado da Onda 2), tira as RPCs e funções novas e o gatilho de configuração.
-- Ficam, sem uso: os valores EM_APURACAO e SUBGRUPO_PRODUTO dos enums (Postgres não
-- remove valor de enum), as colunas novas de inventario (inclusive subgrupo_produto_id e
-- os checks de modalidade/subgrupo), as tabelas inventario_endereco_rodada,
-- inventario_contagem_parte e inventario_endereco_item (histórico das contagens, com a coluna origem),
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
DROP FUNCTION IF EXISTS public.rpc_inventario_resolver_produto(uuid, uuid, uuid, jsonb, text);
DROP FUNCTION IF EXISTS public._fn_inv_end_resumo_produtos(uuid, uuid, uuid, boolean);
DROP FUNCTION IF EXISTS public._fn_inv_ctrl_rotulo(text, date, date);
DROP FUNCTION IF EXISTS public._fn_inv_fmt_qtd(numeric);
DROP FUNCTION IF EXISTS public._fn_inv_finalizar_se_pronto(uuid);
DROP FUNCTION IF EXISTS public.rpc_inventario_acompanhamento(uuid, text);
DROP FUNCTION IF EXISTS public._fn_inv_acomp_faltando(uuid, uuid);
DO $do$
BEGIN
  IF EXISTS (SELECT 1 FROM pg_publication_tables
              WHERE pubname = 'supabase_realtime' AND schemaname = 'public' AND tablename = 'inventario_endereco_rodada') THEN
    ALTER PUBLICATION supabase_realtime DROP TABLE public.inventario_endereco_rodada;
  END IF;
END $do$;
DROP FUNCTION IF EXISTS public.rpc_coletor_inventario_cards(uuid[]);
DROP FUNCTION IF EXISTS public.rpc_coletor_inventario_enderecos_a_contar(uuid);
DROP FUNCTION IF EXISTS public.rpc_inventario_preview_escopo(uuid, text, uuid, uuid, uuid);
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
DROP FUNCTION IF EXISTS public.rpc_inventario_endereco_supervisor_abrir(uuid, numeric, boolean);
DROP FUNCTION IF EXISTS public.rpc_inventario_config_recontagem(uuid, boolean, text);
DROP FUNCTION IF EXISTS public._fn_inv_end_abrir_rodada(uuid, uuid, uuid, numeric);
DROP FUNCTION IF EXISTS public._fn_inv_end_sugeridos(uuid, uuid);
DROP FUNCTION IF EXISTS public._fn_inv_end_esperados(uuid, uuid, uuid);
DROP FUNCTION IF EXISTS public._fn_inv_end_sugeridos_escopo(uuid, uuid, uuid, text, uuid, uuid, uuid);
DROP FUNCTION IF EXISTS public._fn_inv_escopo_json(uuid);
DROP FUNCTION IF EXISTS public._fn_inv_escopo_ok(uuid, uuid, uuid);
DROP FUNCTION IF EXISTS public._fn_inv_endereco_no_escopo(uuid, uuid);
DROP TABLE IF EXISTS public.inventario_escopo_produto;
DROP FUNCTION IF EXISTS public._fn_inv_produto_no_escopo(uuid, uuid);
DROP FUNCTION IF EXISTS public._fn_inv_no_escopo(text, uuid, uuid, uuid, uuid, uuid, uuid);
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
DROP FUNCTION IF EXISTS public.fn_criar_inventario_v2(uuid,uuid,uuid,uuid,text,enum_tipo_inventario,enum_execucao_inventario,boolean,date,uuid,uuid,uuid,uuid,enum_criterio_selecao_inventario,enum_curva,integer,boolean,date,date,text,numeric,numeric,boolean,uuid);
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
  IF n <> 13 THEN
    RAISE EXCEPTION 'Reversão: esperadas 13 definições guardadas, encontradas %', n;
  END IF;
END
$do$;
REVOKE ALL ON FUNCTION public.fn_criar_inventario_v2(uuid,uuid,uuid,uuid,text,enum_tipo_inventario,enum_execucao_inventario,boolean,date,uuid,uuid,uuid,uuid,enum_criterio_selecao_inventario,enum_curva,integer,boolean,date,date) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.fn_criar_inventario_v2(uuid,uuid,uuid,uuid,text,enum_tipo_inventario,enum_execucao_inventario,boolean,date,uuid,uuid,uuid,uuid,enum_criterio_selecao_inventario,enum_curva,integer,boolean,date,date) TO authenticated, service_role;

-- 4) Lista de inventários como a Onda 2 deixou (sem modalidade; "Em apuração" não existia)
DROP VIEW IF EXISTS public.vw_inventario_lista;
CREATE VIEW public.vw_inventario_lista WITH (security_invoker = true) AS
 SELECT i.id, i.tenant_id, i.empresa_id, i.armazem_id, i.numero_inventario, i.tipo_inventario, i.descricao, i.status,
    i.criado_em, i.criado_por, i.total_itens, i.total_divergencias, i.acuracidade, i.origem, i.tipo_execucao, i.observacao,
    u.login AS criado_por_nome,
        CASE
            WHEN i.status = ANY (ARRAY['CRIADO'::enum_status_inventario, 'GERANDO_TAREFAS'::enum_status_inventario, 'EM_CONTAGEM'::enum_status_inventario, 'AGUARDANDO_RECONTAGEM'::enum_status_inventario, 'EM_ANALISE'::enum_status_inventario]) THEN floor(EXTRACT(epoch FROM now() - COALESCE(i.iniciado_em, i.criado_em)) / 86400::numeric)::integer
            ELSE NULL::integer
        END AS dias_aberto,
    COALESCE(cfg.prazo, 7) AS prazo_alerta_dias,
    (i.status = ANY (ARRAY['CRIADO'::enum_status_inventario, 'GERANDO_TAREFAS'::enum_status_inventario, 'EM_CONTAGEM'::enum_status_inventario, 'AGUARDANDO_RECONTAGEM'::enum_status_inventario, 'EM_ANALISE'::enum_status_inventario])) AND (now() - COALESCE(i.iniciado_em, i.criado_em)) > make_interval(days => COALESCE(cfg.prazo, 7)) AS prazo_excedido
   FROM inventario i
     LEFT JOIN usuario u ON u.id = i.criado_por
     LEFT JOIN LATERAL ( SELECT ac.inventario_prazo_alerta_dias AS prazo
           FROM armazem_config ac
          WHERE ac.armazem_id = i.armazem_id AND ac.tenant_id = i.tenant_id
          ORDER BY ac.ativo DESC, ac.updated_at DESC NULLS LAST
         LIMIT 1) cfg ON true
  WHERE i.tenant_id = get_current_tenant();
GRANT SELECT, INSERT, UPDATE, DELETE, TRUNCATE, REFERENCES, TRIGGER ON public.vw_inventario_lista TO anon, authenticated, service_role;

COMMIT;

-- Limpeza opcional (apaga o histórico das contagens por endereço; rode à parte se quiser):
-- DROP TABLE public.inventario_contagem_parte, public.inventario_endereco_item, public.inventario_endereco_rodada;
-- ALTER TABLE public.inventario DROP CONSTRAINT inventario_modalidade_apuracao_check, DROP CONSTRAINT inventario_tolerancia_check,
--   DROP COLUMN modalidade_apuracao, DROP COLUMN tolerancia_pct, DROP COLUMN tolerancia_unidades,
--   DROP COLUMN permite_mesmo_operador_recontagem, DROP COLUMN contagem_encerrada_em, DROP COLUMN contagem_encerrada_por;
