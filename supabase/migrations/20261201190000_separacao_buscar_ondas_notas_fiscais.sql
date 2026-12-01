-- Separação (coletor): filtro da lista por chave de acesso ou nº da NF-e.
-- separacao_buscar_ondas v5: mesma regra da v4 (convocação híbrida) e uma coluna nova no fim,
-- notas_fiscais = [{numero, chave}] das NF-e válidas dos pedidos da onda (documento_saida_nf sem
-- data_cancelamento, como em carga_listar, e fora de CANCELADA/DENEGADA/INUTILIZADA: em produção há
-- NF INUTILIZADA sem data_cancelamento).
-- O filtro é local no coletor (useOndasFilter), como os demais da lista, para seguir valendo offline.
-- A coluna nova muda o tipo de retorno: por isso DROP + CREATE na mesma transação da migration
-- (grants refeitos iguais aos de antes).
-- Reversão: supabase/rollback/20261201_separacao_buscar_ondas_notas_fiscais_reverter.sql

DROP FUNCTION IF EXISTS public.separacao_buscar_ondas(uuid, uuid, uuid);

CREATE FUNCTION public.separacao_buscar_ondas(p_tenant_id uuid, p_empresa_id uuid, p_usuario_id uuid)
 RETURNS TABLE(movimento_saida_id uuid, numero_onda bigint, pedidos text, tipo_venda text, prioridade text, status text, exibe_parceiro boolean, parceiro_nome text, atribuida_ao_usuario boolean, operador_nome text, qtd_operadores integer, exibe_vendedor boolean, vendedor_nome text, notas_fiscais jsonb)
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
#variable_conflict use_column
-- v5 (2026-12-01): + notas_fiscais [{numero, chave}] (NF-e válidas dos pedidos) para o filtro do coletor.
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
         o.exibe_vendedor, o.vendedor_nome,
         COALESCE(nfs.lista, '[]'::jsonb)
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
  LEFT JOIN LATERAL (
      SELECT jsonb_agg(DISTINCT jsonb_build_object('numero', nf.numero_nf, 'chave', nf.chave_nfe)) AS lista
      FROM movimento_saida_documento msd2
      JOIN documento_saida_nf nf ON nf.documento_saida_id = msd2.documento_saida_id
                                AND nf.tenant_id = p_tenant_id
      WHERE msd2.movimento_saida_id = o.id
        AND nf.data_cancelamento IS NULL
        AND nf.situacao NOT IN ('CANCELADA', 'DENEGADA', 'INUTILIZADA')
        AND (nf.numero_nf IS NOT NULL OR nf.chave_nfe IS NOT NULL)
  ) nfs ON true
  ORDER BY COALESCE(a.atribuida_ao_usuario, false) DESC, o.prioridade DESC, o.numero_onda;
END;
$function$;

REVOKE ALL ON FUNCTION public.separacao_buscar_ondas(uuid, uuid, uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.separacao_buscar_ondas(uuid, uuid, uuid) TO authenticated, service_role;
