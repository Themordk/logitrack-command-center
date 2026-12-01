-- =====================================================================
-- Ensaio da reversão (desfeito no final) · 20261201190000_separacao_buscar_ondas_notas_fiscais
-- Ambiente: branch-qa, com a v5 aplicada. Só QA: não vai para produção.
--   1. guarda a lista da v5 (como authenticated) para cada usuário com onda visível
--   2. executa o corpo de supabase/rollback/20261201_separacao_buscar_ondas_notas_fiscais_reverter.sql
--   3. confere: hash = produção antes do deploy (94713887…), grants iguais, sem a coluna notas_fiscais
--   4. paridade: as 13 colunas da v4 = as 13 primeiras da v5 (mesmas ondas, mesma ordem)
-- Termina com RAISE de propósito: a v5 continua aplicada no QA. Ler o log na mensagem.
-- =====================================================================
DO $teste$
DECLARE
  u record; v5 jsonb; v4 jsonb; log text := ''; falhas int := 0; h text; usuarios int := 0;
  v5_por_usuario jsonb := '{}'::jsonb;
BEGIN
  FOR u IN
    SELECT DISTINCT us.id, us.auth_user_id, us.tenant_id, ms.empresa_id
      FROM usuario us
      JOIN movimento_saida ms ON ms.tenant_id = us.tenant_id AND ms.status IN ('LIBERADO', 'EM_PICKING')
     WHERE us.auth_user_id IS NOT NULL AND us.ativo
  LOOP
    PERFORM set_config('request.jwt.claims', json_build_object('sub', u.auth_user_id, 'role', 'authenticated')::text, true);
    SET LOCAL ROLE authenticated;
    SELECT COALESCE(jsonb_agg(to_jsonb(x) - 'notas_fiscais' ORDER BY ord), '[]') INTO v5
      FROM (SELECT b.*, row_number() OVER () ord FROM separacao_buscar_ondas(u.tenant_id, u.empresa_id, u.id) b) x;
    RESET ROLE;
    v5_por_usuario := v5_por_usuario || jsonb_build_object(u.id::text || '|' || u.empresa_id, v5);
  END LOOP;

  EXECUTE $reversao$
DROP FUNCTION IF EXISTS public.separacao_buscar_ondas(uuid, uuid, uuid);

CREATE OR REPLACE FUNCTION public.separacao_buscar_ondas(p_tenant_id uuid, p_empresa_id uuid, p_usuario_id uuid)
 RETURNS TABLE(movimento_saida_id uuid, numero_onda bigint, pedidos text, tipo_venda text, prioridade text, status text, exibe_parceiro boolean, parceiro_nome text, atribuida_ao_usuario boolean, operador_nome text, qtd_operadores integer, exibe_vendedor boolean, vendedor_nome text)
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
#variable_conflict use_column
-- v4 (2026-11-11): convocação híbrida. Mostra só ondas que o operador pode pegar
--   (convocado pelo gestor, ou etapa livre); as que já são dele aparecem primeiro.
DECLARE
  v_sep uuid;
BEGIN
  PERFORM public.assert_tenant_access(p_tenant_id);
  PERFORM public.assert_usuario_sessao(p_usuario_id);

  SELECT tt.id INTO v_sep FROM tipo_tarefa tt WHERE tt.tenant_id = p_tenant_id AND tt.codigo = 'SEP' LIMIT 1;

  RETURN QUERY
  WITH elegiveis AS (
    SELECT ms.id
    FROM movimento_saida ms
    WHERE ms.tenant_id = p_tenant_id
      AND ms.empresa_id = p_empresa_id
      AND ms.status IN ('LIBERADO', 'EM_PICKING')
      AND (public.fn_onda_usuario_pode_executar(ms.id, v_sep, p_usuario_id) ->> 'permitido')::boolean
  ), ondas AS (
    SELECT
        ms.id,
        ms.numero_onda,
        string_agg(DISTINCT ds.numero_pedido::text, ', ') AS pedidos,
        ts.descricao AS tipo_venda,
        ms.prioridade::text AS prioridade,
        ms.status::text AS status,
        COALESCE(bool_and(ts.exibe_parceiro_separacao), true) AS exibe_parceiro,
        CASE WHEN COALESCE(bool_and(ts.exibe_parceiro_separacao), true) THEN
                string_agg(DISTINCT COALESCE(NULLIF(trim(p.nome_fantasia), ''), p.razaosocial), ' / ')::text
             ELSE NULL END AS parceiro_nome,
        COALESCE(bool_and(ts.exibe_vendedor_separacao), false) AS exibe_vendedor,
        CASE WHEN COALESCE(bool_and(ts.exibe_vendedor_separacao), false) THEN
                string_agg(DISTINCT NULLIF(btrim(ds.vendedor), ''), ' / ')::text
             ELSE NULL END AS vendedor_nome
    FROM elegiveis el
    JOIN movimento_saida ms ON ms.id = el.id
    JOIN movimento_saida_documento msd ON msd.movimento_saida_id = ms.id
    JOIN documento_saida ds ON ds.id = msd.documento_saida_id
    JOIN tipo_saida ts ON ts.id = ds.tipo_pedido_id
    LEFT JOIN parceiro p ON p.id = ds.parceiro_id
    GROUP BY ms.id, ms.numero_onda, ts.descricao, ms.prioridade, ms.status
  )
  SELECT o.id, o.numero_onda, o.pedidos, o.tipo_venda, o.prioridade, o.status,
         o.exibe_parceiro, o.parceiro_nome,
         COALESCE(a.atribuida_ao_usuario, false), a.operador_nome, COALESCE(a.qtd_operadores, 0),
         o.exibe_vendedor, o.vendedor_nome
  FROM ondas o
  LEFT JOIN LATERAL (
      SELECT bool_or(ta.usuario_id = p_usuario_id) AS atribuida_ao_usuario,
             string_agg(DISTINCT u.nome, ' / ')    AS operador_nome,
             COUNT(DISTINCT ta.usuario_id)::int    AS qtd_operadores
      FROM movimento_saida_item msi
      JOIN tarefa t             ON t.id_documento_origem = msi.id AND t.tipo_tarefa_id = v_sep
      JOIN tarefa_atribuicao ta ON ta.tarefa_id = t.id AND ta.liberado_em IS NULL
      JOIN usuario u            ON u.id = ta.usuario_id
      WHERE msi.movimento_saida_id = o.id
  ) a ON true
  ORDER BY COALESCE(a.atribuida_ao_usuario, false) DESC, o.prioridade DESC, o.numero_onda;
END;
$function$;

REVOKE ALL ON FUNCTION public.separacao_buscar_ondas(uuid, uuid, uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.separacao_buscar_ondas(uuid, uuid, uuid) TO authenticated, service_role;
$reversao$;

  h := md5(pg_get_functiondef('public.separacao_buscar_ondas(uuid,uuid,uuid)'::regprocedure));
  log := log || E'\nhash depois da reversão=' || h;
  IF h <> '94713887c49ebf65018feac876035766' THEN falhas := falhas + 1; log := log || ' <<FALHA'; END IF;
  IF has_function_privilege('anon', 'public.separacao_buscar_ondas(uuid,uuid,uuid)', 'EXECUTE')
     OR NOT has_function_privilege('authenticated', 'public.separacao_buscar_ondas(uuid,uuid,uuid)', 'EXECUTE')
     OR NOT has_function_privilege('service_role', 'public.separacao_buscar_ondas(uuid,uuid,uuid)', 'EXECUTE') THEN
    falhas := falhas + 1; log := log || E'\ngrants diferentes <<FALHA';
  ELSE
    log := log || E'\ngrants: authenticated e service_role sim, anon não';
  END IF;

  FOR u IN
    SELECT DISTINCT us.id, us.auth_user_id, us.tenant_id, ms.empresa_id
      FROM usuario us
      JOIN movimento_saida ms ON ms.tenant_id = us.tenant_id AND ms.status IN ('LIBERADO', 'EM_PICKING')
     WHERE us.auth_user_id IS NOT NULL AND us.ativo
  LOOP
    PERFORM set_config('request.jwt.claims', json_build_object('sub', u.auth_user_id, 'role', 'authenticated')::text, true);
    SET LOCAL ROLE authenticated;
    SELECT COALESCE(jsonb_agg(to_jsonb(x) ORDER BY ord), '[]') INTO v4
      FROM (SELECT b.*, row_number() OVER () ord FROM separacao_buscar_ondas(u.tenant_id, u.empresa_id, u.id) b) x;
    RESET ROLE;
    usuarios := usuarios + 1;
    IF v4 IS DISTINCT FROM v5_por_usuario -> (u.id::text || '|' || u.empresa_id) THEN
      falhas := falhas + 1; log := log || E'\nparidade diferente para ' || u.id || ' <<FALHA';
    END IF;
    IF jsonb_array_length(v4) > 0 AND (v4 -> 0) ? 'notas_fiscais' THEN
      falhas := falhas + 1; log := log || E'\nv4 ainda com notas_fiscais <<FALHA';
    END IF;
  END LOOP;
  log := log || E'\nparidade v4 x v5 (13 colunas) conferida para ' || usuarios || ' usuário(s)';

  RAISE EXCEPTION 'RESULTADO (desfeito): % falha(s)%', falhas, log;
END $teste$;
