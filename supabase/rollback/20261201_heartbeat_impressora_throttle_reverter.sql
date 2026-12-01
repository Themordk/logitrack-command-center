-- Reversão de 20261201174000_heartbeat_impressora_throttle
DO $rb$
DECLARE v_def text := pg_get_functiondef('public._registrar_heartbeat_agent_core_bkp_20261201(uuid,text,text,text,text,jsonb)'::regprocedure);
BEGIN
  EXECUTE replace(v_def, 'FUNCTION public._registrar_heartbeat_agent_core_bkp_20261201(', 'FUNCTION public._registrar_heartbeat_agent_core(');
END
$rb$;
