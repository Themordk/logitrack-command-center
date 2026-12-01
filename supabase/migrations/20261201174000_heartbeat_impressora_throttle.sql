-- 20261201174000_heartbeat_impressora_throttle
-- v1 (2026-12-01): heartbeat do agente de impressão só regrava a impressora quando o status de
-- conexão muda ou quando o último registro tem mais de 60 s.
-- Problema: 23 mil updates em 8 impressoras; impressora está na publicação do Realtime, então cada
-- heartbeat virava evento para todas as telas inscritas. print_agent continua a cada heartbeat
-- (impressora_elegivel usa print_agent.ultimo_heartbeat com janela de 2 min).
-- Plano de performance de processamento, Fase 1, item 7.
-- Reversão: supabase/rollback/20261201_heartbeat_impressora_throttle_reverter.sql

DO $mig$
DECLARE
  v_def text := pg_get_functiondef('public._registrar_heartbeat_agent_core(uuid,text,text,text,text,jsonb)'::regprocedure);
  c_alvo constant text := E'        AND agent_id = p_agent_id;';
BEGIN
  IF v_def LIKE '%interval ''60 seconds''%' THEN
    RAISE NOTICE '_registrar_heartbeat_agent_core já tem o throttle';
    RETURN;
  END IF;
  IF (length(v_def) - length(replace(v_def, c_alvo, ''))) / length(c_alvo) <> 1 THEN
    RAISE EXCEPTION '_registrar_heartbeat_agent_core não está na versão esperada; migration abortada';
  END IF;

  EXECUTE replace(v_def, 'FUNCTION public._registrar_heartbeat_agent_core(', 'FUNCTION public._registrar_heartbeat_agent_core_bkp_20261201(');
  REVOKE ALL ON FUNCTION public._registrar_heartbeat_agent_core_bkp_20261201(uuid,text,text,text,text,jsonb) FROM PUBLIC, anon, authenticated, service_role;

  EXECUTE replace(v_def, c_alvo,
    E'        AND agent_id = p_agent_id\n' ||
    E'        -- v2026-12-01: só regrava com mudança de status ou a cada 60 s\n' ||
    E'        AND (status_conexao IS DISTINCT FROM (v_item->>\'status\')::enum_status_conexao_impressora\n' ||
    E'             OR ultimo_heartbeat IS NULL OR ultimo_heartbeat < now() - interval \'60 seconds\');');
END
$mig$;
