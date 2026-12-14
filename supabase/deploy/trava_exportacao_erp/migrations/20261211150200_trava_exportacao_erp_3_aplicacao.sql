-- =====================================================================
-- Trava de ajustes após envio de itens ao ERP · 3/5 — Aplicação e carga inicial · 2026-12-11
--
-- 1) Gatilhos de fim de transação em integracao.retorno_execucao: quando uma execução real de
--    pedido de saída termina (sucesso ou erro), grava a trava conforme o nó "Atualizar documento"
--    que rodou. Mesmo padrão do S1 (DEFERRABLE INITIALLY DEFERRED: os passos já estão gravados).
--    Uma falha aqui vira WARNING e nunca derruba o dispatcher (que poderia reenviar ao ERP).
-- 2) Carga inicial: aplica a mesma regra às execuções já concluídas (origem CARGA_INICIAL).
-- Pré-requisito: 2/5 aplicada (os nós existentes já têm travar_ajustes).
-- =====================================================================

DO $do$
BEGIN
  IF EXISTS (
    SELECT 1 FROM integracao.retorno_fluxo_versao v,
           jsonb_array_elements(CASE WHEN jsonb_typeof(v.definicao->'nos') = 'array' THEN v.definicao->'nos' ELSE '[]'::jsonb END) n
     WHERE n->>'tipo' = 'acao.atualizar_documento' AND NOT (coalesce(n->'config', '{}'::jsonb) ? 'travar_ajustes')) THEN
    RAISE EXCEPTION 'trava-exportacao-erp: aplique a migration 2/5 antes (há nós sem travar_ajustes). Nada foi aplicado.';
  END IF;
END
$do$;

CREATE OR REPLACE FUNCTION integracao.trg_retorno_execucao_trava_ajuste()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public', 'integracao'
AS $function$
BEGIN
  BEGIN
    PERFORM public._fn_retorno_execucao_aplicar_trava(NEW.id, 'FLUXO');
  EXCEPTION WHEN OTHERS THEN
    RAISE WARNING 'trava-exportacao-erp: não foi possível gravar a trava da execução %: % (%)', NEW.id, SQLERRM, SQLSTATE;
  END;
  RETURN NULL;
END;
$function$;

REVOKE ALL ON FUNCTION integracao.trg_retorno_execucao_trava_ajuste() FROM PUBLIC, anon, authenticated;

DROP TRIGGER IF EXISTS trg_zz_retorno_execucao_trava_ajuste_ins ON integracao.retorno_execucao;
CREATE CONSTRAINT TRIGGER trg_zz_retorno_execucao_trava_ajuste_ins
  AFTER INSERT ON integracao.retorno_execucao
  DEFERRABLE INITIALLY DEFERRED
  FOR EACH ROW
  WHEN (NEW.entidade = 'documento_saida' AND NEW.modo <> ALL (ARRAY['teste', 'simulacao'])
        AND NEW.status = ANY (ARRAY['sucesso', 'erro']))
  EXECUTE FUNCTION integracao.trg_retorno_execucao_trava_ajuste();

DROP TRIGGER IF EXISTS trg_zz_retorno_execucao_trava_ajuste_upd ON integracao.retorno_execucao;
CREATE CONSTRAINT TRIGGER trg_zz_retorno_execucao_trava_ajuste_upd
  AFTER UPDATE OF status ON integracao.retorno_execucao
  DEFERRABLE INITIALLY DEFERRED
  FOR EACH ROW
  WHEN (NEW.entidade = 'documento_saida' AND NEW.modo <> ALL (ARRAY['teste', 'simulacao'])
        AND NEW.status = ANY (ARRAY['sucesso', 'erro']) AND OLD.status IS DISTINCT FROM NEW.status)
  EXECUTE FUNCTION integracao.trg_retorno_execucao_trava_ajuste();

-- Carga inicial: execuções já concluídas de fluxos cuja versão executada trava
DO $do$
DECLARE
  r       record;
  v_exec  int := 0;
  v_docs  int := 0;
BEGIN
  FOR r IN
    SELECT x.id
      FROM integracao.retorno_execucao x
      JOIN integracao.retorno_fluxo_versao v ON v.fluxo_id = x.fluxo_id AND v.versao = x.fluxo_versao
     WHERE x.entidade = 'documento_saida'
       AND x.modo NOT IN ('teste', 'simulacao')
       AND x.status IN ('sucesso', 'erro')
       AND public._fn_trava_ajuste_definicao_trava(v.definicao)
     ORDER BY coalesce(x.finalizado_em, x.created_at)
  LOOP
    v_exec := v_exec + 1;
    v_docs := v_docs + public._fn_retorno_execucao_aplicar_trava(r.id, 'CARGA_INICIAL');
  END LOOP;
  RAISE NOTICE 'trava-exportacao-erp: carga inicial leu % execução(ões) e travou % pedido(s) × onda.', v_exec, v_docs;
END
$do$;
