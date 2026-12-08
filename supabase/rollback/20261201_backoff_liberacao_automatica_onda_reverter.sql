-- Reversão de 20261201172000_backoff_liberacao_automatica_onda
-- Restaura a v5 do cron a partir do backup e remove a tabela de backoff.
DO $rb$
DECLARE
  v_def text := pg_get_functiondef('public.cron_liberar_separacao_automatica_bkp_20261201(uuid)'::regprocedure);
BEGIN
  EXECUTE replace(v_def, 'FUNCTION public.cron_liberar_separacao_automatica_bkp_20261201(',
                         'FUNCTION public.cron_liberar_separacao_automatica(');
END
$rb$;
DROP TABLE IF EXISTS public.movimento_saida_liberacao_auto;
