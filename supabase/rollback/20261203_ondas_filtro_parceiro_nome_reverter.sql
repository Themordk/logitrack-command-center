-- =====================================================================
-- REVERSÃO de 20261203190000_ondas_filtro_parceiro_nome.sql
-- Volta listar_ondas_carregamento e rpc_ondas_carregamento_lista à assinatura
-- anterior (sem p_parceiro_nome), com a mesma lógica de antes. Nenhum dado é
-- perdido. O frontend que envia p_parceiro_nome deixa de achar a função:
-- reverta o frontend junto (ou antes).
-- =====================================================================
begin;

drop function if exists public.rpc_ondas_carregamento_lista(uuid,text,date,date,bigint,bigint,uuid,text,text,text,integer,integer,text,text,text);
drop function if exists public.listar_ondas_carregamento(uuid,uuid,text,date,date,bigint,bigint,uuid,text,text,text,integer,integer,text,text,text);

-- ---------------------------------------------------------------------
-- 1) listar_ondas_carregamento (assinatura anterior)
-- ---------------------------------------------------------------------
create function public.listar_ondas_carregamento(
  p_tenant_id           uuid,
  p_empresa_id          uuid    default null,
  p_status              text    default null,
  p_data_de             date    default null,
  p_data_ate            date    default null,
  p_numero_onda         bigint  default null,
  p_numero_documento    bigint  default null,
  p_tipo_saida_id       uuid    default null,
  p_parceiro_codigo_erp text    default null,
  p_vendedor            text    default null,
  p_transportador       text    default null,
  p_page                integer default 1,
  p_page_size           integer default 50,
  p_sku                 text    default null,
  p_numero_nf           text    default null
)
returns table (
  id               uuid,
  numero_onda      bigint,
  status           text,
  prioridade       text,
  data_emissao     timestamp without time zone,
  parceiro_nome    text,
  operador_nome    text,
  box_descricao    text,
  rota_descricao   text,
  veiculo_placa    text,
  motorista        text,
  total_pedidos    integer,
  total_itens      bigint,
  total_esperado   numeric,
  total_separado   numeric,
  total_conferido  numeric,
  total_cortado    numeric,
  total_registros  bigint
)
language plpgsql
security definer
set search_path to 'public'
as $function$
-- v2 (2026-10-12): filtro p_sku.
-- v3 (2026-11-09): filtro p_numero_nf (número ou chave de acesso).
DECLARE
  v_sku           text    := NULLIF(upper(btrim(p_sku)), '');
  v_nf_ativo      boolean := NULLIF(btrim(p_numero_nf), '') IS NOT NULL;
  v_nf_digitos    text    := regexp_replace(COALESCE(p_numero_nf, ''), '\D', '', 'g');
  v_nf_chave      text;
  v_nf_numero     text;
BEGIN
  PERFORM public.assert_tenant_access(p_tenant_id); -- seguranca 2026-10-12 L2
  IF p_tenant_id IS NULL THEN
    RAISE EXCEPTION 'tenant_id é obrigatório';
  END IF;

  IF v_nf_ativo THEN
    IF length(v_nf_digitos) = 44 THEN
      v_nf_chave := v_nf_digitos;
    ELSE
      v_nf_numero := NULLIF(ltrim(v_nf_digitos, '0'), '');
    END IF;
  END IF;


  RETURN QUERY
  WITH
  ondas_filtradas AS (
    SELECT
      ms.id,
      ms.numero_onda,
      ms.status::text        AS status,
      ms.prioridade::text    AS prioridade,
      ms.data_emissao::timestamp,
      ms.box_id,
      ms.rota_id,
      ms.veiculo_id,
      ms.motorista,
      ms.total_pedidos
    FROM public.movimento_saida ms
    WHERE ms.tenant_id = p_tenant_id
      AND (p_empresa_id IS NULL    OR ms.empresa_id = p_empresa_id)
      AND (p_status IS NULL        OR ms.status::text = p_status)
      AND (p_data_de IS NULL       OR ms.data_emissao >= p_data_de::timestamp)
      AND (p_data_ate IS NULL      OR ms.data_emissao <  (p_data_ate + INTERVAL '1 day')::timestamp)
      AND (p_numero_onda IS NULL   OR ms.numero_onda = p_numero_onda)
      AND (
        p_numero_documento IS NULL
        OR EXISTS (
          SELECT 1
          FROM public.movimento_saida_documento msd_nd
          JOIN public.documento_saida ds_nd ON ds_nd.id = msd_nd.documento_saida_id
          WHERE msd_nd.movimento_saida_id = ms.id
            AND ds_nd.numero_pedido = p_numero_documento
        )
      )
      AND (
        p_tipo_saida_id IS NULL
        OR EXISTS (
          SELECT 1
          FROM public.movimento_saida_documento msd_ts
          JOIN public.documento_saida ds_ts ON ds_ts.id = msd_ts.documento_saida_id
          WHERE msd_ts.movimento_saida_id = ms.id
            AND ds_ts.tipo_pedido_id = p_tipo_saida_id
        )
      )
      AND (
        p_parceiro_codigo_erp IS NULL
        OR EXISTS (
          SELECT 1
          FROM public.movimento_saida_documento msd_p
          JOIN public.documento_saida ds_p ON ds_p.id = msd_p.documento_saida_id
          JOIN public.parceiro par_p ON par_p.id = ds_p.parceiro_id
          WHERE msd_p.movimento_saida_id = ms.id
            AND par_p.codigo_erp = p_parceiro_codigo_erp
        )
      )
      AND (
        p_vendedor IS NULL
        OR EXISTS (
          SELECT 1
          FROM public.movimento_saida_documento msd_v
          JOIN public.documento_saida ds_v ON ds_v.id = msd_v.documento_saida_id
          WHERE msd_v.movimento_saida_id = ms.id
            AND ds_v.vendedor ILIKE '%' || p_vendedor || '%'
        )
      )
      AND (
        p_transportador IS NULL
        OR EXISTS (
          SELECT 1
          FROM public.movimento_saida_documento msd_t
          JOIN public.documento_saida ds_t ON ds_t.id = msd_t.documento_saida_id
          WHERE msd_t.movimento_saida_id = ms.id
            AND ds_t.transportador ILIKE '%' || p_transportador || '%'
        )
      )
      -- ── filtro SKU (onda contém o produto) ──
      AND (
        v_sku IS NULL
        OR EXISTS (
          SELECT 1
          FROM public.movimento_saida_item msi_s
          JOIN public.produto p_s ON p_s.id = msi_s.produto_id
          WHERE msi_s.movimento_saida_id = ms.id
            AND msi_s.tenant_id = p_tenant_id
            AND upper(p_s.sku) = v_sku
        )
      )
      -- ── filtro Nº NF / chave de acesso (onda contém pedido com a NF) ──
      AND (
        NOT v_nf_ativo
        OR EXISTS (
          SELECT 1
          FROM public.movimento_saida_documento msd_nf
          JOIN public.documento_saida_nf nf
            ON nf.documento_saida_id = msd_nf.documento_saida_id
           AND nf.tenant_id = p_tenant_id
          WHERE msd_nf.movimento_saida_id = ms.id
            AND nf.situacao IN ('AUTORIZADA', 'CANCELADA', 'DENEGADA')
            AND (
                 (v_nf_chave  IS NOT NULL AND nf.chave_nfe = v_nf_chave)
              OR (v_nf_numero IS NOT NULL AND nf.numero_nf IS NOT NULL
                                          AND ltrim(nf.numero_nf, '0') = v_nf_numero)
            )
        )
      )
  ),
  contagem AS (
    SELECT COUNT(*)::bigint AS total FROM ondas_filtradas
  ),
  paginado AS (
    SELECT ofil.*
    FROM ondas_filtradas ofil
    ORDER BY ofil.numero_onda DESC
    LIMIT p_page_size
    OFFSET (p_page - 1) * p_page_size
  ),
  itens_agg AS (
    SELECT
      msi.movimento_saida_id,
      COUNT(*)::bigint                        AS total_itens,
      COALESCE(SUM(msi.qtd_esperada), 0)      AS total_esperado,
      COALESCE(SUM(msi.qtd_separada), 0)      AS total_separado,
      COALESCE(SUM(msi.qtd_conferida), 0)     AS total_conferido,
      COALESCE(SUM(msi.qtde_cortada), 0)      AS total_cortado
    FROM public.movimento_saida_item msi
    WHERE msi.movimento_saida_id IN (SELECT pg.id FROM paginado pg)
    GROUP BY msi.movimento_saida_id
  )
  SELECT
    pg.id,
    pg.numero_onda,
    pg.status,
    pg.prioridade,
    pg.data_emissao,
    parc_sub.razaosocial                       AS parceiro_nome,
    oper_sub.nome                              AS operador_nome,
    b.descricao                                AS box_descricao,
    r.descricao                                AS rota_descricao,
    v.placa                                    AS veiculo_placa,
    pg.motorista,
    pg.total_pedidos,
    COALESCE(ia.total_itens, 0)::bigint,
    COALESCE(ia.total_esperado, 0),
    COALESCE(ia.total_separado, 0),
    COALESCE(ia.total_conferido, 0),
    COALESCE(ia.total_cortado, 0),
    (SELECT total FROM contagem)
  FROM paginado pg
  LEFT JOIN public.box b ON b.id = pg.box_id
  LEFT JOIN public.rotas r ON r.id = pg.rota_id
  LEFT JOIN public.veiculos v ON v.id = pg.veiculo_id
  LEFT JOIN itens_agg ia ON ia.movimento_saida_id = pg.id
  LEFT JOIN LATERAL (
    SELECT par.razaosocial
    FROM public.movimento_saida_documento msd
    JOIN public.documento_saida ds ON ds.id = msd.documento_saida_id
    JOIN public.parceiro par ON par.id = ds.parceiro_id
    WHERE msd.movimento_saida_id = pg.id
    ORDER BY msd.ordem
    LIMIT 1
  ) parc_sub ON true
  LEFT JOIN LATERAL (
    SELECT u.nome
    FROM public.tarefa t
    JOIN public.tarefa_execucao te ON te.tarefa_id = t.id
    JOIN public.usuario u ON u.id = te.usuario_id
    WHERE t.tipo_documento_origem = 'MOVIMENTO_SAIDA_ITEM'
      AND t.id_documento_origem IN (
        SELECT msi.id FROM public.movimento_saida_item msi
        WHERE msi.movimento_saida_id = pg.id
      )
    ORDER BY te.atribuido_em DESC
    LIMIT 1
  ) oper_sub ON true
  ORDER BY pg.numero_onda DESC;
END;
$function$;

revoke all on function public.listar_ondas_carregamento(uuid,uuid,text,date,date,bigint,bigint,uuid,text,text,text,integer,integer,text,text) from public, anon;
grant execute on function public.listar_ondas_carregamento(uuid,uuid,text,date,date,bigint,bigint,uuid,text,text,text,integer,integer,text,text) to authenticated, service_role;

-- ---------------------------------------------------------------------
-- 2) rpc_ondas_carregamento_lista (assinatura anterior) — chamada pela tela
-- ---------------------------------------------------------------------
create function public.rpc_ondas_carregamento_lista(
  p_empresa_id          uuid    default null,
  p_status              text    default null,
  p_data_de             date    default null,
  p_data_ate            date    default null,
  p_numero_onda         bigint  default null,
  p_numero_documento    bigint  default null,
  p_tipo_saida_id       uuid    default null,
  p_parceiro_codigo_erp text    default null,
  p_vendedor            text    default null,
  p_transportador       text    default null,
  p_page                integer default 1,
  p_page_size           integer default 50,
  p_sku                 text    default null,
  p_numero_nf           text    default null
)
returns table (
  id                    uuid,
  numero_onda           bigint,
  status                text,
  prioridade            text,
  data_emissao          timestamp without time zone,
  parceiro_nome         text,
  operador_nome         text,
  box_descricao         text,
  rota_descricao        text,
  veiculo_placa         text,
  motorista             text,
  total_pedidos         integer,
  total_itens           bigint,
  total_esperado        numeric,
  total_separado        numeric,
  total_conferido       numeric,
  total_cortado         numeric,
  total_registros       bigint,
  tipo_saida_descricao  text,
  integracao_resumo     text,
  operadores            jsonb,
  docs_sem_nf           integer,
  qtd_sem_saldo         integer,
  entrega_resumo        text,
  entrega_total         integer,
  entrega_entregues     integer,
  entrega_nao_entregues integer,
  integracao_docs_erro  integer
)
language plpgsql
stable
security definer
set search_path to 'public'
as $function$
declare
  v_tenant uuid := public.get_current_tenant();
begin
  if v_tenant is null then
    raise exception using errcode = 'P0001', message = jsonb_build_object(
      'codigo', 'SESSAO_SEM_TENANT',
      'mensagem', 'Sessão sem empresa válida. Entre novamente.')::text;
  end if;

  return query
  with base as materialized (
    select l.*
      from public.listar_ondas_carregamento(
             v_tenant, p_empresa_id, p_status, p_data_de, p_data_ate, p_numero_onda,
             p_numero_documento, p_tipo_saida_id, p_parceiro_codigo_erp, p_vendedor,
             p_transportador, p_page, p_page_size, p_sku, p_numero_nf) l
  ),
  pend as (
    select pp.movimento_saida_id, count(*)::integer as n
      from public.rpc_onda_pendencias_picking(
             v_tenant,
             coalesce((select array_agg(b.id) from base b where b.status in ('LIBERADO', 'EM_PICKING')), '{}'::uuid[])
           ) pp
     group by pp.movimento_saida_id
  ),
  nf as (
    select a.movimento_saida_id, a.docs_sem_nf
      from public.conferencia_ondas_aguardando_nf(
             v_tenant,
             coalesce((select array_agg(b.id) from base b where b.status in ('SEPARADO', 'EM_CONFERENCIA')), '{}'::uuid[])
           ) a
  )
  select b.id, b.numero_onda, b.status, b.prioridade, b.data_emissao, b.parceiro_nome,
         b.operador_nome, b.box_descricao, b.rota_descricao, b.veiculo_placa, b.motorista,
         b.total_pedidos, b.total_itens, b.total_esperado, b.total_separado,
         b.total_conferido, b.total_cortado, b.total_registros,
         ts.descricao                          as tipo_saida_descricao,
         ms.integracao_resumo,
         coalesce(ops.operadores, '[]'::jsonb) as operadores,
         nf.docs_sem_nf,
         coalesce(pend.n, 0) as qtd_sem_saldo,
         ms.entrega_resumo, ms.entrega_total, ms.entrega_entregues, ms.entrega_nao_entregues,
         (select count(*)::integer
            from public.movimento_saida_documento msd
            join public.documento_saida ds
              on ds.id = msd.documento_saida_id
             and ds.tenant_id = v_tenant
           where msd.movimento_saida_id = b.id
             and ds.integracao_estado = 'erro') as integracao_docs_erro
    from base b
    join public.movimento_saida ms
      on ms.id = b.id
     and ms.tenant_id = v_tenant
    left join public.tipo_saida ts
      on ts.id = ms.tipo_saida
     and ts.tenant_id = v_tenant
    left join pend on pend.movimento_saida_id = b.id
    left join nf   on nf.movimento_saida_id = b.id
    left join lateral (
      select jsonb_agg(distinct jsonb_build_object('nome', x.nome, 'codigo', x.codigo, 'ativo', x.ativo)) as operadores
        from (
          select u.nome, tt.codigo, true as ativo
            from public.movimento_saida_item msi
            join public.tarefa t
              on t.id_documento_origem = msi.id
             and t.tipo_documento_origem = 'MOVIMENTO_SAIDA_ITEM'
             and t.tenant_id = v_tenant
             and t.status in ('CRIADA', 'ATRIBUIDA', 'EM_ANDAMENTO', 'PAUSADA')
            join public.tarefa_atribuicao ta
              on ta.tarefa_id = t.id
             and ta.tenant_id = v_tenant
             and ta.liberado_em is null
            join public.usuario u
              on u.id = ta.usuario_id
             and u.tenant_id = v_tenant
            left join public.tipo_tarefa tt
              on tt.id = t.tipo_tarefa_id
           where msi.movimento_saida_id = b.id
             and msi.tenant_id = v_tenant
          union
          select u.nome, tt.codigo, false as ativo
            from public.movimento_saida_item msi
            join public.tarefa t
              on t.id_documento_origem = msi.id
             and t.tipo_documento_origem = 'MOVIMENTO_SAIDA_ITEM'
             and t.tenant_id = v_tenant
             and t.status <> 'CANCELADA'
            join public.tarefa_execucao te
              on te.tarefa_id = t.id
             and te.tenant_id = v_tenant
            join public.usuario u
              on u.id = te.usuario_id
             and u.tenant_id = v_tenant
            left join public.tipo_tarefa tt
              on tt.id = t.tipo_tarefa_id
           where msi.movimento_saida_id = b.id
             and msi.tenant_id = v_tenant
        ) x
    ) ops on true
   order by b.numero_onda desc;
end;
$function$;

revoke all on function public.rpc_ondas_carregamento_lista(uuid,text,date,date,bigint,bigint,uuid,text,text,text,integer,integer,text,text) from public, anon;
grant execute on function public.rpc_ondas_carregamento_lista(uuid,text,date,date,bigint,bigint,uuid,text,text,text,integer,integer,text,text) to authenticated, service_role;

comment on function public.rpc_ondas_carregamento_lista(uuid,text,date,date,bigint,bigint,uuid,text,text,text,integer,integer,text,text) is
  'Lista de Ondas de Carregamento (filtros de listar_ondas_carregamento) com tipo de saída do movimento, integração, operadores, aguardando NF e sem saldo numa chamada. Tenant do JWT.';

notify pgrst, 'reload schema';

commit;
