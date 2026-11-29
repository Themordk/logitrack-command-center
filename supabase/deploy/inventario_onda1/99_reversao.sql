-- Reversão da Onda 1 do inventário (migrations 20261129130000 … 20261129130300).
-- Uma transação. Devolve as três funções de contagem à definição guardada em
-- integracao.bkp_funcao_definicao e remove o que a Onda 1 criou.
-- Descarta: histórico de status/divergência (inventario_evento), chaves de operação
-- (inventario_operacao) e a coluna tarefa_execucao.contagem. Ajustes de estoque feitos por
-- resolução de divergência continuam no estoque e no ledger (são movimentos normais tipo 6).

BEGIN;

-- 1) RPCs e gatilhos novos
DROP FUNCTION IF EXISTS public.rpc_inventario_itens(uuid, text, integer, integer, integer, integer, text, text, boolean, integer, integer);
DROP FUNCTION IF EXISTS public.rpc_inventario_resolver_divergencia(uuid, numeric, text);
DROP FUNCTION IF EXISTS public.rpc_inventario_alterar_status(uuid, text, text);
DROP TRIGGER IF EXISTS trg_inventario_validar_status ON public.inventario;
DROP TRIGGER IF EXISTS trg_inventario_registrar_status ON public.inventario;
DROP FUNCTION IF EXISTS public.tg_inventario_validar_status();
DROP FUNCTION IF EXISTS public.tg_inventario_registrar_status();

-- 2) Funções de contagem: tira as novas assinaturas e recria as antigas
DROP FUNCTION IF EXISTS public.fn_inventario_registrar_contagem(uuid, uuid, uuid, integer, numeric, uuid, text, date, date, uuid, uuid);
DROP FUNCTION IF EXISTS public.fn_inventario_contagem_livre(uuid, uuid, uuid, numeric, text, numeric, text, date, date, uuid);

DO $do$
DECLARE r record; n int := 0;
BEGIN
  FOR r IN SELECT DISTINCT ON (funcao) funcao, definicao
             FROM integracao.bkp_funcao_definicao
            WHERE motivo = 'Antes de inventario_onda1'
            ORDER BY funcao, criado_em DESC LOOP
    EXECUTE r.definicao;
    n := n + 1;
  END LOOP;
  IF n <> 3 THEN
    RAISE EXCEPTION 'Reversão: esperadas 3 definições guardadas, encontradas %', n;
  END IF;
END
$do$;

REVOKE ALL ON FUNCTION public.fn_inventario_registrar_contagem(uuid, uuid, uuid, integer, numeric, uuid, text, date, date, uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.fn_inventario_registrar_contagem(uuid, uuid, uuid, integer, numeric, uuid, text, date, date, uuid) TO authenticated, service_role;
REVOKE ALL ON FUNCTION public.fn_inventario_contagem_livre(uuid, uuid, uuid, numeric, text, numeric, text, date, date) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.fn_inventario_contagem_livre(uuid, uuid, uuid, numeric, text, numeric, text, date, date) TO authenticated, service_role;

-- 3) Auxiliares e estrutura
DROP FUNCTION IF EXISTS public._fn_inventario_tentar_finalizar(uuid, uuid, uuid);
DROP FUNCTION IF EXISTS public._fn_inventario_liberar_endereco(uuid, uuid, uuid);
DROP FUNCTION IF EXISTS public._fn_inventario_transicao_permitida(text, text);
DROP FUNCTION IF EXISTS public._fn_inventario_contexto(text[]);
DROP TABLE IF EXISTS public.inventario_operacao;
DROP TABLE IF EXISTS public.inventario_evento;
ALTER TABLE public.tarefa_execucao DROP COLUMN IF EXISTS contagem;

COMMIT;
