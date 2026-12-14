-- =====================================================================
-- Trava de ajustes após envio de itens ao ERP · 5/5 — Rede de segurança na limpeza · 2026-12-11
--
-- Mesmo que surja um caminho novo de limpeza (outra tela, chamada direta, fila offline do coletor),
-- o cancelamento de uma execução de tarefa feito por uma LIMPEZA de separação/conferência é recusado
-- se a onda está travada pelo retorno ao ERP (itens enviados ou envio em andamento). O gatilho só olha cancelamentos cuja origem é LIMPEZA_* (definida
-- pelas próprias RPCs de limpeza); cancelar onda, remover pedido, tarefas órfãs etc. não são afetados.
-- Respeita a mesma isenção (logitrack.trava_exportacao_isenta).
-- =====================================================================

CREATE OR REPLACE FUNCTION public.tg_trava_limpeza_onda_exportada()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public'
AS $function$
DECLARE
  v_onda uuid;
  v      jsonb;
BEGIN
  IF coalesce(current_setting('app.cancelamento_origem', true), '') NOT LIKE 'LIMPEZA%' THEN
    RETURN NEW;
  END IF;
  IF nullif(current_setting('logitrack.trava_exportacao_isenta', true), '') IS NOT NULL THEN
    RETURN NEW;
  END IF;

  SELECT msi.movimento_saida_id INTO v_onda
    FROM tarefa t
    JOIN movimento_saida_item msi ON msi.id = t.id_documento_origem AND msi.tenant_id = t.tenant_id
   WHERE t.id = NEW.tarefa_id AND t.tenant_id = NEW.tenant_id;
  IF v_onda IS NULL THEN
    RETURN NEW;
  END IF;

  -- Uma consulta por onda na transação (limpeza total cancela muitas execuções da mesma onda)
  IF current_setting('logitrack.trava_exportacao_ok', true) = v_onda::text THEN
    RETURN NEW;
  END IF;

  v := public._fn_onda_exportacao_erp(NEW.tenant_id, v_onda);
  IF v IS NOT NULL THEN
    RAISE EXCEPTION 'ONDA_EXPORTADA_ERP: a onda #% está travada pelo retorno ao ERP (%); a limpeza foi bloqueada.', v->>'numero_onda',
      CASE v->>'motivo' WHEN 'DADOS_ENVIADOS' THEN 'itens já enviados' ELSE 'envio em andamento' END
      USING ERRCODE = 'P0001',
            DETAIL  = 'ONDA_EXPORTADA_ERP',
            HINT    = 'Depois da exportação, qualquer ajuste deve ser feito pela alteração do pedido no ERP.';
  END IF;

  PERFORM set_config('logitrack.trava_exportacao_ok', v_onda::text, true);
  RETURN NEW;
END;
$function$;

REVOKE ALL ON FUNCTION public.tg_trava_limpeza_onda_exportada() FROM PUBLIC, anon, authenticated;

DROP TRIGGER IF EXISTS trg_tarefa_execucao_trava_exportacao_erp ON public.tarefa_execucao;
CREATE TRIGGER trg_tarefa_execucao_trava_exportacao_erp
  BEFORE UPDATE OF status ON public.tarefa_execucao
  FOR EACH ROW
  WHEN (NEW.status = 'CANCELADA'::enum_status_execucao_tarefa AND OLD.status IS DISTINCT FROM NEW.status)
  EXECUTE FUNCTION public.tg_trava_limpeza_onda_exportada();

COMMENT ON TRIGGER trg_tarefa_execucao_trava_exportacao_erp ON public.tarefa_execucao IS
  'Trava de exportação ao ERP (2026-12-11): recusa limpeza (app.cancelamento_origem LIMPEZA_*) em onda já exportada.';
