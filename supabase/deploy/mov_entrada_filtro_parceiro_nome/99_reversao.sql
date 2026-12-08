-- =====================================================================
-- Reversão · Movimento de Entrada › filtro "Parceiro" por nome (04/12/2026)
-- Volta listar_movimentos_entrada à assinatura e lógica de produção de
-- 04/12/2026 (sem p_parceiro_nome; filtro só por p_parceiro_codigo_erp).
-- Rodar JUNTO com a reversão do frontend (o novo envia p_parceiro_nome).
-- =====================================================================
begin;

drop function if exists public.listar_movimentos_entrada(uuid,uuid,text,date,date,numeric,text,uuid,text,uuid,text,integer,integer,text,text);

create function public.listar_movimentos_entrada(
  p_tenant_id           uuid,
  p_empresa_id          uuid    default null,
  p_status              text    default null,
  p_data_de             date    default null,
  p_data_ate            date    default null,
  p_numero_movimento    numeric default null,
  p_numero_nf           text    default null,
  p_tipo_entrada_id     uuid    default null,
  p_placa_veiculo       text    default null,
  p_box_id              uuid    default null,
  p_parceiro_codigo_erp text    default null,
  p_page                integer default 1,
  p_page_size           integer default 50,
  p_sku                 text    default null
)
returns table (
  id                     uuid,
  numero_movimento       numeric,
  status                 text,
  created_at             timestamp with time zone,
  parceiro_nome          text,
  operador_nome          text,
  box_descricao          text,
  tipo_entrada_descricao text,
  total_itens            bigint,
  total_esperado         numeric,
  total_conferido        numeric,
  total_armazenado       numeric,
  total_registros        bigint,
  integracao_resumo      text,
  integracao_docs_erro   integer
)
language plpgsql
security definer
set search_path to 'public'
as $function$
-- v2 (2026-10-12): filtro p_sku.
DECLARE
  v_sku text := NULLIF(upper(btrim(p_sku)), '');
BEGIN
  PERFORM public.assert_tenant_access(p_tenant_id); -- seguranca 2026-10-12 L2
  IF p_tenant_id IS NULL THEN
    RAISE EXCEPTION 'tenant_id é obrigatório';
  END IF;

  RETURN QUERY
  WITH
  movimentos_filtrados AS (
    SELECT
      me.id,
      me.numero_movimento,
      me.status::text                  AS status,
      me.created_at,
      me.created_by,
      me.box_id,
      me.tipo_entrada_id
    FROM public.movimento_entrada me
    WHERE me.tenant_id = p_tenant_id
      AND (p_empresa_id IS NULL        OR me.empresa_id = p_empresa_id)
      AND (p_status IS NULL            OR me.status::text = p_status)
      AND (p_data_de IS NULL           OR me.created_at >= p_data_de::timestamptz)
      AND (p_data_ate IS NULL          OR me.created_at <  (p_data_ate + INTERVAL '1 day')::timestamptz)
      AND (p_numero_movimento IS NULL  OR me.numero_movimento = p_numero_movimento)
      AND (p_tipo_entrada_id IS NULL   OR me.tipo_entrada_id = p_tipo_entrada_id)
      AND (p_placa_veiculo IS NULL     OR me.placa_veiculo ILIKE '%' || p_placa_veiculo || '%')
      AND (p_box_id IS NULL            OR me.box_id = p_box_id)
      AND (
        p_numero_nf IS NULL
        OR EXISTS (
          SELECT 1
          FROM public.movimento_entrada_documento med_nf
          JOIN public.documento_entrada de_nf ON de_nf.id = med_nf.documento_entrada_id
          WHERE med_nf.movimento_entrada_id = me.id
            AND de_nf.numero_nota ILIKE '%' || p_numero_nf || '%'
        )
      )
      AND (
        p_parceiro_codigo_erp IS NULL
        OR EXISTS (
          SELECT 1
          FROM public.movimento_entrada_documento med_p
          JOIN public.documento_entrada de_p ON de_p.id = med_p.documento_entrada_id
          JOIN public.parceiro par_p ON par_p.id = de_p.parceiro_id
          WHERE med_p.movimento_entrada_id = me.id
            AND par_p.codigo_erp = p_parceiro_codigo_erp
        )
      )
      -- ── filtro SKU (movimento contém o produto) ──
      AND (
        v_sku IS NULL
        OR EXISTS (
          SELECT 1
          FROM public.movimento_entrada_item mei_s
          JOIN public.produto p_s ON p_s.id = mei_s.produto_id
          WHERE mei_s.movimento_entrada_id = me.id
            AND mei_s.tenant_id = p_tenant_id
            AND upper(p_s.sku) = v_sku
        )
      )
  ),
  contagem AS (
    SELECT COUNT(*)::bigint AS total FROM movimentos_filtrados
  ),
  paginado AS (
    SELECT mf.*
    FROM movimentos_filtrados mf
    ORDER BY mf.numero_movimento DESC
    LIMIT p_page_size
    OFFSET (p_page - 1) * p_page_size
  ),
  itens_agg AS (
    SELECT
      mei.movimento_entrada_id,
      COUNT(*)::bigint                       AS total_itens,
      COALESCE(SUM(mei.qtd_esperada), 0)     AS total_esperado,
      COALESCE(SUM(mei.qtd_conferida), 0)    AS total_conferido,
      COALESCE(SUM(mei.qtd_armazenada), 0)   AS total_armazenado
    FROM public.movimento_entrada_item mei
    WHERE mei.movimento_entrada_id IN (SELECT pg.id FROM paginado pg)
    GROUP BY mei.movimento_entrada_id
  )
  SELECT
    pg.id,
    pg.numero_movimento,
    pg.status,
    pg.created_at,
    parc_sub.razaosocial                       AS parceiro_nome,
    u.nome                                     AS operador_nome,
    b.descricao                                AS box_descricao,
    te.descricao                               AS tipo_entrada_descricao,
    COALESCE(ia.total_itens, 0)::bigint,
    COALESCE(ia.total_esperado, 0),
    COALESCE(ia.total_conferido, 0),
    COALESCE(ia.total_armazenado, 0),
    (SELECT total FROM contagem),
    (SELECT me_i.integracao_resumo FROM public.movimento_entrada me_i WHERE me_i.id = pg.id),
    (SELECT count(*)::integer
       FROM public.movimento_entrada_documento med_e
       JOIN public.documento_entrada de_e
         ON de_e.id = med_e.documento_entrada_id
        AND de_e.tenant_id = p_tenant_id
      WHERE med_e.movimento_entrada_id = pg.id
        AND de_e.integracao_estado = 'erro')
  FROM paginado pg
  LEFT JOIN public.usuario u ON u.id = pg.created_by
  LEFT JOIN public.box b ON b.id = pg.box_id
  LEFT JOIN public.tipo_entrada te ON te.id = pg.tipo_entrada_id
  LEFT JOIN itens_agg ia ON ia.movimento_entrada_id = pg.id
  LEFT JOIN LATERAL (
    SELECT par.razaosocial
    FROM public.movimento_entrada_documento med
    JOIN public.documento_entrada de ON de.id = med.documento_entrada_id
    JOIN public.parceiro par ON par.id = de.parceiro_id
    WHERE med.movimento_entrada_id = pg.id
    LIMIT 1
  ) parc_sub ON true
  ORDER BY pg.numero_movimento DESC;
END;
$function$;

revoke all on function public.listar_movimentos_entrada(uuid,uuid,text,date,date,numeric,text,uuid,text,uuid,text,integer,integer,text) from public, anon;
grant execute on function public.listar_movimentos_entrada(uuid,uuid,text,date,date,numeric,text,uuid,text,uuid,text,integer,integer,text) to authenticated, service_role;

commit;
