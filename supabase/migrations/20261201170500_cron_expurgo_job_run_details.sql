-- 20261201170500_cron_expurgo_job_run_details
-- v1 (2026-12-01): expurgo diário do histórico do pg_cron (cron.job_run_details).
-- Motivo: a tabela tinha 2,39 milhões de linhas / 556 MB sem expurgo; 18 jobs rodam
-- a cada 10 s–1 min e geram ~30 mil linhas/dia. Mantém 7 dias para diagnóstico.
-- Plano de performance de processamento, Fase 0, item 2.
-- Reversão: supabase/rollback/20261201_cron_expurgo_job_run_details_reverter.sql

SELECT cron.unschedule(jobid)
  FROM cron.job
 WHERE jobname = 'cron_expurgo_job_run_details';

SELECT cron.schedule(
  'cron_expurgo_job_run_details',
  '41 6 * * *',  -- 03:41 em Brasília/Fortaleza, fora da operação
  $$DELETE FROM cron.job_run_details WHERE end_time < now() - interval '7 days'$$
);
