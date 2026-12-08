-- 20261202150000_sync_trava_execucao
-- v1 (2026-12-02): uma execução do sync por vez para cada tenant/empresa/entidade (Fase 2, Etapa 1).
-- Problema: o disparador (cron_disparar_sync_entidade, a cada minuto) só olha ultimo_sync_em, gravado
-- quando a execução termina. Execução que leva mais que o intervalo, ou que é derrubada (546), é
-- disparada de novo em paralelo. Em 24 h: 770 execuções sobrepostas e 27 erros "já existe uma
-- requisição desse método sendo executada" no Omie (a 10ª requisição com erro bloqueia o método 30 min).
--
-- O que entra (tudo desligado por padrão; liga por sync_config.opcoes->>'trava' = 'true'):
--   * sync_config.opcoes (jsonb) — chaves da Fase 2 por tenant/entidade.
--   * sync_config.em_execucao_ate / execucao_id / execucao_iniciada_em — a "vez" da execução.
--   * integracao_sync_iniciar  — pega a vez (atômico). Trava desligada: sempre permite, não grava nada.
--   * integracao_sync_renovar  — estende a vez a cada página.
--   * integracao_sync_finalizar — devolve a vez.
--   * cron_disparar_sync_entidade v3 — não dispara configuração com execução viva.
-- Com a trava desligada o comportamento é o de hoje (as colunas novas ficam nulas).
-- Reversão: supabase/rollback/20261202_sync_trava_execucao_reverter.sql

-- 1. Colunas -----------------------------------------------------------------------------------
ALTER TABLE integracao.sync_config
  ADD COLUMN IF NOT EXISTS opcoes               jsonb       NOT NULL DEFAULT '{}'::jsonb,
  ADD COLUMN IF NOT EXISTS em_execucao_ate      timestamptz,
  ADD COLUMN IF NOT EXISTS execucao_id          uuid,
  ADD COLUMN IF NOT EXISTS execucao_iniciada_em timestamptz;

COMMENT ON COLUMN integracao.sync_config.opcoes IS
  'Chaves do sync por tenant/entidade (Fase 2): trava (bool), orcamento_ms (int), max_paginas (int), ttl_trava_s (int).';
COMMENT ON COLUMN integracao.sync_config.em_execucao_ate IS
  'Fim da vez da execução atual (trava). Nulo ou no passado = livre.';

-- 2. RPCs da trava ------------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.integracao_sync_iniciar(
  p_tenant_id  uuid,
  p_empresa_id uuid,
  p_entidade   text,
  p_ttl_s      integer DEFAULT NULL
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public', 'integracao'
AS $$
-- v1 (2026-12-02): Fase 2, Etapa 1.
DECLARE
  v_cfg   integracao.sync_config%ROWTYPE;
  v_ttl   integer;
  v_exec  uuid;
BEGIN
  IF p_tenant_id IS NULL THEN
    RAISE EXCEPTION 'tenant_id obrigatório';
  END IF;

  SELECT * INTO v_cfg FROM integracao.sync_config
   WHERE tenant_id = p_tenant_id AND empresa_id = p_empresa_id AND entidade = p_entidade
   LIMIT 1;

  IF NOT FOUND THEN
    RETURN jsonb_build_object('permitido', true, 'trava', false, 'motivo', 'SEM_CONFIG');
  END IF;

  -- Trava desligada: comportamento de hoje, nada é gravado.
  IF coalesce(v_cfg.opcoes->>'trava', 'false') <> 'true' THEN
    RETURN jsonb_build_object('permitido', true, 'trava', false, 'opcoes', v_cfg.opcoes);
  END IF;

  v_ttl := greatest(60, least(coalesce(p_ttl_s, (v_cfg.opcoes->>'ttl_trava_s')::int, 300), 900));

  UPDATE integracao.sync_config
     SET em_execucao_ate      = now() + make_interval(secs => v_ttl),
         execucao_id          = gen_random_uuid(),
         execucao_iniciada_em = now()
   WHERE id = v_cfg.id
     AND (em_execucao_ate IS NULL OR em_execucao_ate < now())
  RETURNING execucao_id INTO v_exec;

  IF v_exec IS NULL THEN
    SELECT * INTO v_cfg FROM integracao.sync_config WHERE id = v_cfg.id;
    RETURN jsonb_build_object('permitido', false, 'trava', true, 'motivo', 'EM_EXECUCAO',
                              'em_execucao_ate', v_cfg.em_execucao_ate,
                              'execucao_iniciada_em', v_cfg.execucao_iniciada_em);
  END IF;

  RETURN jsonb_build_object('permitido', true, 'trava', true, 'execucao_id', v_exec,
                            'ttl_s', v_ttl, 'opcoes', v_cfg.opcoes);
END;
$$;

CREATE OR REPLACE FUNCTION public.integracao_sync_renovar(p_execucao_id uuid, p_ttl_s integer DEFAULT 300)
RETURNS boolean
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public', 'integracao'
AS $$
-- v1 (2026-12-02): Fase 2, Etapa 1. Só renova se a vez ainda é desta execução.
BEGIN
  IF p_execucao_id IS NULL THEN RETURN false; END IF;
  UPDATE integracao.sync_config
     SET em_execucao_ate = now() + make_interval(secs => greatest(60, least(coalesce(p_ttl_s, 300), 900)))
   WHERE execucao_id = p_execucao_id;
  RETURN FOUND;
END;
$$;

CREATE OR REPLACE FUNCTION public.integracao_sync_finalizar(p_execucao_id uuid)
RETURNS boolean
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public', 'integracao'
AS $$
-- v1 (2026-12-02): Fase 2, Etapa 1. Devolve a vez (só a da própria execução).
BEGIN
  IF p_execucao_id IS NULL THEN RETURN false; END IF;
  UPDATE integracao.sync_config
     SET em_execucao_ate = NULL, execucao_id = NULL
   WHERE execucao_id = p_execucao_id;
  RETURN FOUND;
END;
$$;

REVOKE ALL ON FUNCTION public.integracao_sync_iniciar(uuid, uuid, text, integer) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.integracao_sync_renovar(uuid, integer)             FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.integracao_sync_finalizar(uuid)                     FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.integracao_sync_iniciar(uuid, uuid, text, integer) TO service_role;
GRANT EXECUTE ON FUNCTION public.integracao_sync_renovar(uuid, integer)             TO service_role;
GRANT EXECUTE ON FUNCTION public.integracao_sync_finalizar(uuid)                     TO service_role;

-- 3. Disparador v3: não reenvia o que está em execução (edição pontual da v2, conferida) ------
DO $mig$
DECLARE
  v_def  text := pg_get_functiondef('public.cron_disparar_sync_entidade()'::regprocedure);
  c_alvo constant text := E'    WHERE sc.ativo = true\r\n';
  c_ver  constant text := '-- v2 (2026-10-06)';
BEGIN
  IF v_def LIKE '%em_execucao_ate%' THEN
    RAISE NOTICE 'cron_disparar_sync_entidade já está na v3';
    RETURN;
  END IF;
  IF (length(v_def) - length(replace(v_def, c_alvo, ''))) / length(c_alvo) <> 1
     OR (length(v_def) - length(replace(v_def, c_ver, ''))) / length(c_ver) <> 1 THEN
    RAISE EXCEPTION 'cron_disparar_sync_entidade não está na v2 esperada; migration abortada';
  END IF;

  EXECUTE replace(v_def, 'FUNCTION public.cron_disparar_sync_entidade(', 'FUNCTION public.cron_disparar_sync_entidade_bkp_20261202(');
  REVOKE ALL ON FUNCTION public.cron_disparar_sync_entidade_bkp_20261202() FROM PUBLIC, anon, authenticated, service_role;

  v_def := replace(v_def, c_ver,
    '-- v3 (2026-12-02): não dispara configuração com execução viva (sync_config.em_execucao_ate).' || E'\r\n' || c_ver);
  v_def := replace(v_def, c_alvo,
    c_alvo || E'      AND (sc.em_execucao_ate IS NULL OR sc.em_execucao_ate < now())\r\n');
  EXECUTE v_def;
END
$mig$;
