-- Reversão de 20261201173000_sync_erp_sem_update_vazio: restaura as versões anteriores a partir dos backups.
DO $rb$
DECLARE v_def text;
BEGIN
  v_def := pg_get_functiondef('public.integracao_upsert_parceiro_bkp_20261201(uuid,uuid,text,text,text,text,text,text,text,text,text,text,text,text,text,boolean,text,uuid,text,text,text)'::regprocedure);
  EXECUTE replace(v_def, 'FUNCTION public.integracao_upsert_parceiro_bkp_20261201(', 'FUNCTION public.integracao_upsert_parceiro(');
  v_def := pg_get_functiondef('public.integracao_upsert_id_map_bkp_20261201(uuid,uuid,text,text,text,uuid,text)'::regprocedure);
  EXECUTE replace(v_def, 'FUNCTION public.integracao_upsert_id_map_bkp_20261201(', 'FUNCTION public.integracao_upsert_id_map(');
END
$rb$;
