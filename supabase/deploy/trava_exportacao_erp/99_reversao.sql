-- =====================================================================
-- Reversão da trava de ajustes após envio de itens ao ERP (2026-12-11). Uma transação.
-- - Tira os gatilhos (limpeza e retorno ao ERP).
-- - Remove das 7 RPCs só os blocos marcados [trava-exportacao-erp 2026-12-11]; o resto de cada
--   função (inclusive mudanças feitas depois da publicação) fica como está.
-- - Tira a chave travar_ajustes dos nós "Atualizar documento" (rascunho, publicado e versões) e
--   devolve o catálogo do nó ao texto anterior.
-- - Apaga a tabela de travas (é recalculável pela carga inicial) e as funções novas.
-- Ficam no banco como plano B: as cópias *_bkp_20261211 das RPCs e integracao._bkp_trava_ajuste_20261211.
-- O frontend não precisa voltar: sem a chave, o editor mostra "Automático", mas o banco não aplica nada.
-- =====================================================================

BEGIN;

-- 1) Gatilhos
DROP TRIGGER IF EXISTS trg_tarefa_execucao_trava_exportacao_erp ON public.tarefa_execucao;
DROP FUNCTION IF EXISTS public.tg_trava_limpeza_onda_exportada();
DROP TRIGGER IF EXISTS trg_zz_retorno_execucao_trava_ajuste_ins ON integracao.retorno_execucao;
DROP TRIGGER IF EXISTS trg_zz_retorno_execucao_trava_ajuste_upd ON integracao.retorno_execucao;
DROP FUNCTION IF EXISTS integracao.trg_retorno_execucao_trava_ajuste();

-- 2) Blocos das 7 RPCs
DO $do$
DECLARE
  r     record;
  v_def text;
BEGIN
  FOR r IN
    SELECT * FROM (VALUES
      ('public.separacao_limpar_item(uuid,uuid,uuid,uuid,uuid)',            public._fn_trava_exportacao_bloco('ONDA', 'LIMPEZA_SEPARACAO_ITEM')),
      ('public.separacao_limpar_total(uuid,uuid,uuid,uuid)',                public._fn_trava_exportacao_bloco('ONDA', 'LIMPEZA_SEPARACAO_TOTAL')),
      ('public.separacao_conferencia_limpar_item(uuid,uuid,uuid,uuid)',     public._fn_trava_exportacao_bloco('ONDA', 'LIMPEZA_CONFERENCIA_ITEM')),
      ('public.separacao_conferencia_limpar_total(uuid,uuid,uuid)',         public._fn_trava_exportacao_bloco('ONDA', 'LIMPEZA_CONFERENCIA_TOTAL')),
      ('public.cortar_item_onda_web(uuid,uuid,uuid,uuid,text)',             public._fn_trava_exportacao_bloco('ONDA', 'CORTE')),
      ('public._fn_cortar_item_separacao_core(uuid,uuid,uuid,text,text)',   public._fn_trava_exportacao_bloco('TAREFA', 'CORTE')),
      ('public.fn_cancelar_saida_por_nf_cancelada(uuid,uuid,uuid,uuid,text)', public._fn_trava_exportacao_bloco('ISENCAO')),
      ('public.fn_cancelar_saida_por_nf_cancelada(uuid,uuid,uuid,uuid,text)', public._fn_trava_exportacao_bloco('ISENCAO_FIM'))
    ) AS t(assinatura, bloco)
  LOOP
    v_def := pg_get_functiondef(r.assinatura::regprocedure);
    IF position(r.bloco IN v_def) > 0 THEN
      EXECUTE replace(v_def, r.bloco, '');
    END IF;
  END LOOP;

  IF EXISTS (
    SELECT 1 FROM unnest(ARRAY[
      'public.separacao_limpar_item(uuid,uuid,uuid,uuid,uuid)',
      'public.separacao_limpar_total(uuid,uuid,uuid,uuid)',
      'public.separacao_conferencia_limpar_item(uuid,uuid,uuid,uuid)',
      'public.separacao_conferencia_limpar_total(uuid,uuid,uuid)',
      'public.cortar_item_onda_web(uuid,uuid,uuid,uuid,text)',
      'public._fn_cortar_item_separacao_core(uuid,uuid,uuid,text,text)',
      'public.fn_cancelar_saida_por_nf_cancelada(uuid,uuid,uuid,uuid,text)']) a
     WHERE position('[trava-exportacao-erp 2026-12-11]' IN pg_get_functiondef(a::regprocedure)) > 0) THEN
    RAISE EXCEPTION 'Reversão incompleta: ainda há RPC com o bloco da trava (texto alterado à mão?). Use as cópias *_bkp_20261211.';
  END IF;
END
$do$;

-- 3) Opção dos nós e catálogo
CREATE OR REPLACE FUNCTION pg_temp.fn_def_sem_trava(p_def jsonb)
RETURNS jsonb
LANGUAGE sql
IMMUTABLE
AS $function$
  SELECT CASE
    WHEN p_def IS NULL OR jsonb_typeof(p_def->'nos') IS DISTINCT FROM 'array' THEN p_def
    ELSE jsonb_set(p_def, '{nos}', (
      SELECT coalesce(jsonb_agg(
               CASE WHEN n->>'tipo' = 'acao.atualizar_documento' AND jsonb_typeof(n->'config') = 'object'
                    THEN jsonb_set(n, '{config}', (n->'config') - 'travar_ajustes') ELSE n END
               ORDER BY o), '[]'::jsonb)
        FROM jsonb_array_elements(p_def->'nos') WITH ORDINALITY a(n, o)))
  END;
$function$;

ALTER TABLE integracao.retorno_fluxo DISABLE TRIGGER trg_retorno_fluxo_updated_at;
UPDATE integracao.retorno_fluxo
   SET definicao_rascunho = pg_temp.fn_def_sem_trava(definicao_rascunho),
       definicao_publicada = pg_temp.fn_def_sem_trava(definicao_publicada)
 WHERE definicao_rascunho::text LIKE '%travar_ajustes%' OR definicao_publicada::text LIKE '%travar_ajustes%';
ALTER TABLE integracao.retorno_fluxo ENABLE TRIGGER trg_retorno_fluxo_updated_at;

UPDATE integracao.retorno_fluxo_versao
   SET definicao = pg_temp.fn_def_sem_trava(definicao)
 WHERE definicao::text LIKE '%travar_ajustes%';

UPDATE integracao.retorno_no_catalogo
   SET descricao = 'Declara o resultado da integração deste caminho (integrado, não precisou enviar, erro de negócio) e grava o marcador da regra no documento.',
       config_exemplo = '{"status_integracao": "retornado", "resultado_integracao": "integrado", "marcar_exportado": false}'::jsonb
 WHERE tipo = 'acao.atualizar_documento';

-- 4) Funções e tabela
DROP FUNCTION IF EXISTS public.rpc_onda_trava_exportacao(uuid);
DROP FUNCTION IF EXISTS public._fn_onda_trava_exportacao(uuid, uuid, text);
DROP FUNCTION IF EXISTS public._fn_onda_exportacao_erp(uuid, uuid);
DROP FUNCTION IF EXISTS public._fn_retorno_execucao_aplicar_trava(uuid, text);
DROP FUNCTION IF EXISTS public._fn_trava_ajuste_definicao_trava(jsonb);
DROP FUNCTION IF EXISTS public._fn_trava_ajuste_modo(jsonb);
DROP FUNCTION IF EXISTS public._fn_trava_exportacao_bloco(text, text);
DROP TABLE IF EXISTS public.documento_saida_trava_ajuste;

COMMIT;

-- Limpeza opcional, só depois de alguns dias estável:
-- DROP TABLE integracao._bkp_trava_ajuste_20261211;
-- DROP FUNCTION public.separacao_limpar_item_bkp_20261211(uuid,uuid,uuid,uuid,uuid); … (as 7 cópias)
