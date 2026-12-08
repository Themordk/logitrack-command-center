-- Reversão de 20261202150000_sync_trava_execucao
-- 1) Desligar a trava em todas as entidades (efeito imediato, sem deploy):
UPDATE integracao.sync_config SET opcoes = opcoes - 'trava', em_execucao_ate = NULL, execucao_id = NULL;

-- 2) Restaurar o disparador v2:
DO $rb$
DECLARE v_def text := pg_get_functiondef('public.cron_disparar_sync_entidade_bkp_20261202()'::regprocedure);
BEGIN
  EXECUTE replace(v_def, 'FUNCTION public.cron_disparar_sync_entidade_bkp_20261202(', 'FUNCTION public.cron_disparar_sync_entidade(');
END
$rb$;

-- 3) Remover RPCs e colunas (só depois de voltar a Edge Function sync-entidade para a v16,
--    que não chama as RPCs):
DROP FUNCTION IF EXISTS public.integracao_sync_iniciar(uuid, uuid, text, integer);
DROP FUNCTION IF EXISTS public.integracao_sync_renovar(uuid, integer);
DROP FUNCTION IF EXISTS public.integracao_sync_finalizar(uuid);
ALTER TABLE integracao.sync_config
  DROP COLUMN IF EXISTS execucao_iniciada_em,
  DROP COLUMN IF EXISTS execucao_id,
  DROP COLUMN IF EXISTS em_execucao_ate,
  DROP COLUMN IF EXISTS opcoes;
