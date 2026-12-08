-- 20261201172000_backoff_liberacao_automatica_onda
-- v1 (2026-12-01): backoff na re-tentativa automática de liberação de onda.
-- Problema: cron_liberar_separacao_automatica (a cada 30 s) re-tentava TODA onda CRIADA bloqueada,
-- todo ciclo. 20 ondas sem estoque desde jul–set/2026 consumiam 45% do tempo de execução do banco.
-- Agora cada falha agenda a próxima tentativa: 30 s, 1, 2, 4, 8 min e depois a cada 15 min (teto).
-- Liberação manual pela tela não muda. Onda liberada/cancelada sai do controle automaticamente.
-- Plano de performance de processamento, Fase 1, item 4.
-- Reversão: supabase/rollback/20261201_backoff_liberacao_automatica_onda_reverter.sql

-- 1. Controle de tentativas por onda ----------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.movimento_saida_liberacao_auto (
  id                   uuid        NOT NULL DEFAULT gen_random_uuid(),
  tenant_id            uuid        NOT NULL REFERENCES public.tenant(id),
  empresa_id           uuid        NOT NULL REFERENCES public.empresa(id),
  movimento_saida_id   uuid        NOT NULL REFERENCES public.movimento_saida(id) ON DELETE CASCADE,
  tentativas           integer     NOT NULL DEFAULT 0,
  proxima_tentativa_em timestamptz NOT NULL,
  ultimo_codigo        text,
  ultima_mensagem      text,
  created_at           timestamptz NOT NULL DEFAULT now(),
  updated_at           timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT movimento_saida_liberacao_auto_pkey PRIMARY KEY (id),
  CONSTRAINT movimento_saida_liberacao_auto_mov_uk UNIQUE (movimento_saida_id)
);
COMMENT ON TABLE public.movimento_saida_liberacao_auto IS
  'Backoff da liberação automática de ondas (cron_liberar_separacao_automatica). Escrita só pelo cron.';

ALTER TABLE public.movimento_saida_liberacao_auto ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS movimento_saida_liberacao_auto_tenant_select ON public.movimento_saida_liberacao_auto;
CREATE POLICY movimento_saida_liberacao_auto_tenant_select
  ON public.movimento_saida_liberacao_auto FOR SELECT TO authenticated
  USING (tenant_id = (SELECT public.get_current_tenant()));
REVOKE ALL ON public.movimento_saida_liberacao_auto FROM anon;
REVOKE INSERT, UPDATE, DELETE, TRUNCATE ON public.movimento_saida_liberacao_auto FROM authenticated;

CREATE INDEX IF NOT EXISTS idx_mov_saida_lib_auto_tenant  ON public.movimento_saida_liberacao_auto (tenant_id);
CREATE INDEX IF NOT EXISTS idx_mov_saida_lib_auto_empresa ON public.movimento_saida_liberacao_auto (empresa_id);

DROP TRIGGER IF EXISTS trg_movimento_saida_liberacao_auto_updated_at ON public.movimento_saida_liberacao_auto;
CREATE TRIGGER trg_movimento_saida_liberacao_auto_updated_at
  BEFORE UPDATE ON public.movimento_saida_liberacao_auto
  FOR EACH ROW EXECUTE FUNCTION public.update_updated_at_column();

-- 2. Cron v6: aplica o backoff (edição pontual da v5, conferida por contagem de trechos) --------
DO $mig$
DECLARE
  v_def  text := pg_get_functiondef('public.cron_liberar_separacao_automatica(uuid)'::regprocedure);
  v_novo text;
  -- trechos da v5
  c_filtro  constant text := $q$WHERE ms.tenant_id = v_tenant.tenant_id AND ms.status::text = 'CRIADA' AND ts.libera_mov_automatico = true AND ts.ativo = true$q$;
  c_sucesso constant text := $q$IF coalesce((v_lib->>'sucesso')::boolean, false) THEN v_liberadas := v_liberadas + 1;$q$;
  c_falha   constant text := $q$v_lib->'ocorrencias','[]'::jsonb)) oc), 'mensagem', v_lib->>'mensagem');$q$;
  c_versao  constant text := '-- v5 (2026-10-19)';
  c_inicio  constant text := E'BEGIN\r\n  FOR v_tenant IN';
BEGIN
  IF v_def LIKE '%movimento_saida_liberacao_auto%' THEN
    RAISE NOTICE 'cron_liberar_separacao_automatica já está na v6; nada a fazer';
    RETURN;
  END IF;

  -- trechos esperados: filtro 2x (checagem + laço), demais 1x
  IF (length(v_def) - length(replace(v_def, c_filtro, ''))) / length(c_filtro) <> 2
     OR (length(v_def) - length(replace(v_def, c_sucesso, ''))) / length(c_sucesso) <> 1
     OR (length(v_def) - length(replace(v_def, c_falha, ''))) / length(c_falha) <> 1
     OR (length(v_def) - length(replace(v_def, c_versao, ''))) / length(c_versao) <> 1
     OR (length(v_def) - length(replace(v_def, c_inicio, ''))) / length(c_inicio) <> 1 THEN
    RAISE EXCEPTION 'cron_liberar_separacao_automatica não está na v5 esperada; migration abortada';
  END IF;

  -- backup da v5 (padrão _bkp_AAAAMMDD), sem acesso pela API
  EXECUTE replace(v_def, 'FUNCTION public.cron_liberar_separacao_automatica(',
                         'FUNCTION public.cron_liberar_separacao_automatica_bkp_20261201(');
  REVOKE ALL ON FUNCTION public.cron_liberar_separacao_automatica_bkp_20261201(uuid) FROM PUBLIC, anon, authenticated, service_role;

  v_novo := v_def;
  v_novo := replace(v_novo, c_versao,
    '-- v6 (2026-12-01): backoff na re-tentativa de onda bloqueada (30 s, 1, 2, 4, 8 min, teto 15 min)' || E'\r\n' ||
    '--     em movimento_saida_liberacao_auto; onda em espera não conta como pendência do ciclo.' || E'\r\n' || c_versao);
  v_novo := replace(v_novo, c_inicio,
    E'BEGIN\r\n' ||
    '  -- v6: ondas que saíram de CRIADA deixam o controle de backoff' || E'\r\n' ||
    '  DELETE FROM public.movimento_saida_liberacao_auto bk USING public.movimento_saida m' || E'\r\n' ||
    $q$   WHERE m.id = bk.movimento_saida_id AND m.status::text <> 'CRIADA';$q$ || E'\r\n' ||
    '  FOR v_tenant IN');
  v_novo := replace(v_novo, c_filtro,
    c_filtro || $q$ AND NOT EXISTS (SELECT 1 FROM public.movimento_saida_liberacao_auto bk WHERE bk.movimento_saida_id = ms.id AND bk.proxima_tentativa_em > now())$q$);
  v_novo := replace(v_novo, c_sucesso,
    c_sucesso || ' DELETE FROM public.movimento_saida_liberacao_auto WHERE movimento_saida_id = v_onda.id;');
  v_novo := replace(v_novo, c_falha,
    c_falha || E'\r\n' ||
    $q$          INSERT INTO public.movimento_saida_liberacao_auto AS bk (tenant_id, empresa_id, movimento_saida_id, tentativas, proxima_tentativa_em, ultimo_codigo, ultima_mensagem)$q$ || E'\r\n' ||
    $q$          VALUES (v_tenant.tenant_id, v_onda.empresa_id, v_onda.id, 1, now() + interval '30 seconds', v_lib->>'codigo', left(v_lib->>'mensagem', 500))$q$ || E'\r\n' ||
    $q$          ON CONFLICT (movimento_saida_id) DO UPDATE SET tentativas = bk.tentativas + 1,$q$ || E'\r\n' ||
    $q$            proxima_tentativa_em = now() + least(make_interval(secs => 30 * power(2, least(bk.tentativas, 10))), interval '15 minutes'),$q$ || E'\r\n' ||
    $q$            ultimo_codigo = EXCLUDED.ultimo_codigo, ultima_mensagem = EXCLUDED.ultima_mensagem;$q$);

  EXECUTE v_novo;
END
$mig$;
