-- =====================================================================
-- Reversão da trava de ajustes após envio de itens ao ERP (2026-12-11). Uma transação.
-- - Tira os gatilhos (limpeza e retorno ao ERP).
-- - Remove das 7 RPCs só os blocos marcados [trava-exportacao-erp 2026-12-11]; o resto de cada
--   função (inclusive mudanças feitas depois da publicação) fica como está.
-- - Devolve o catálogo do nó ao texto anterior. A opção travar_ajustes escolhida nos nós fica (inerte
--   sem as funções; o editor antigo preserva chaves que não conhece).
-- - Apaga a tabela de travas (é recalculável pela carga inicial) e as funções novas.
-- Ficam no banco como plano B: as cópias *_bkp_20261211 das RPCs.
-- O frontend não precisa voltar: o campo continua no editor, mas o banco não aplica nada.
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

-- 3) Catálogo do nó. A opção travar_ajustes que o usuário escolheu nos nós fica como está: sem as
--    funções abaixo ela não faz nada, e volta a valer se o pacote for publicado de novo.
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
-- DROP FUNCTION public.separacao_limpar_item_bkp_20261211(uuid,uuid,uuid,uuid,uuid); … (as 7 cópias)
