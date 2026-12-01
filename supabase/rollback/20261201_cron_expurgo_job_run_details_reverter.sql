-- Reversão de 20261201170500_cron_expurgo_job_run_details
-- Remove o job de expurgo. As linhas já apagadas não voltam (histórico de execução do cron,
-- sem valor de negócio).
SELECT cron.unschedule(jobid)
  FROM cron.job
 WHERE jobname = 'cron_expurgo_job_run_details';
