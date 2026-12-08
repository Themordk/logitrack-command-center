-- =====================================================================
-- Hora e dia de Fortaleza nas listas de Ondas e Movimento de Entrada (05/12/2026)
--
-- 1) listar_ondas_carregamento / rpc_ondas_carregamento_lista devolviam
--    data_emissao como "timestamp without time zone" (ms.data_emissao::timestamp,
--    com a sessão em UTC). A tela lia "11:37" sem fuso como hora local e mostrava
--    a onda 3 h adiantada. Agora a coluna sai com fuso (timestamptz) e a tela
--    converte para America/Fortaleza (formatDateTime).
-- 2) Os filtros "Data de / Data até" das duas listas usavam o dia de UTC
--    (onda criada às 22h do dia 4 caía no dia 5). Agora usam o dia de Fortaleza.
--
-- Como o tipo de retorno muda, as duas funções das ondas são recriadas
-- (DROP + CREATE) com os mesmos argumentos, grants e comentário.
-- listar_movimentos_entrada muda só o corpo (CREATE OR REPLACE).
-- Corpos de partida = produção de 05/12/2026 (iguais no QA e em
-- 20261203190000 / 20261204200000).
-- Reversão: supabase/deploy/fuso_listas_ondas_entrada/99_reversao.sql
-- =====================================================================

drop function if exists public.rpc_ondas_carregamento_lista(uuid,text,date,date,bigint,bigint,uuid,text,text,text,integer,integer,text,text,text);
drop function if exists public.listar_ondas_carregamento(uuid,uuid,text,date,date,bigint,bigint,uuid,text,text,text,integer,integer,text,text,text);

-- ---------------------------------------------------------------------
-- 1) listar_ondas_carregamento (+ p_parceiro_nome)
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
  p_numero_nf           text    default null,
  p_parceiro_nome       text    default null
)
returns table (
  id               uuid,
  numero_onda      bigint,
  status           text,
  prioridade       text,
  data_emissao     timestamp with time zone,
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
-- v4 (2026-12-03): filtro p_parceiro_nome (razão social/fantasia contém, sem acento; ou código ERP igual).
-- v5 (2026-12-05): data_emissao com fuso (timestamptz) e filtro de datas pelo dia de Fortaleza.
DECLARE
  v_sku           text    := NULLIF(upper(btrim(p_sku)), '');
  v_nf_ativo      boolean := NULLIF(btrim(p_numero_nf), '') IS NOT NULL;
  v_nf_digitos    text    := regexp_replace(COALESCE(p_numero_nf, ''), '\D', '', 'g');
  v_nf_chave      text;
  v_nf_numero     text;
  v_parceiro_txt  text    := NULLIF(btrim(p_parceiro_nome), '');
  v_parceiro_like text;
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

  IF v_parceiro_txt IS NOT NULL THEN
    -- mesmo normalizador do lado da coluna; \ % _ digitados viram literais
    v_parceiro_like := '%' || replace(replace(replace(
                         COALESCE(public._fn_normalizar_marca(v_parceiro_txt), ''),
                         '\', '\\'), '%', '\%'), '_', '\_') || '%';
  END IF;

  RETURN QUERY
  WITH
  ondas_filtradas AS (
    SELECT
      ms.id,
      ms.numero_onda,
      ms.status::text        AS status,
      ms.prioridade::text    AS prioridade,
      ms.data_emissao,
      ms.box_id,
      ms.rota_id,
      ms.veiculo_id,
      ms.motorista,
      ms.total_pedidos
    FROM public.movimento_saida ms
    WHERE ms.tenant_id = p_tenant_id
      AND (p_empresa_id IS NULL    OR ms.empresa_id = p_empresa_id)
      AND (p_status IS NULL        OR ms.status::text = p_status)
      -- dia local de Fortaleza (05/12/2026); antes o dia era o de UTC
      AND (p_data_de IS NULL       OR ms.data_emissao >= (p_data_de::timestamp AT TIME ZONE 'America/Fortaleza'))
      AND (p_data_ate IS NULL      OR ms.data_emissao <  ((p_data_ate + 1)::timestamp AT TIME ZONE 'America/Fortaleza'))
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
      -- obsoleto (frontend anterior a 03/12/2026): código ERP exato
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
      -- ── filtro Parceiro (qualquer pedido da onda) ──
      AND (
        v_parceiro_txt IS NULL
        OR EXISTS (
          SELECT 1
          FROM public.movimento_saida_documento msd_pn
          JOIN public.documento_saida ds_pn
            ON ds_pn.id = msd_pn.documento_saida_id
           AND ds_pn.tenant_id = p_tenant_id
          JOIN public.parceiro par_pn ON par_pn.id = ds_pn.parceiro_id
          WHERE msd_pn.movimento_saida_id = ms.id
            AND (
                 public._fn_normalizar_marca(par_pn.razaosocial)   LIKE v_parceiro_like ESCAPE '\'
              OR public._fn_normalizar_marca(par_pn.nome_fantasia) LIKE v_parceiro_like ESCAPE '\'
              OR par_pn.codigo_erp = v_parceiro_txt
            )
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

revoke all on function public.listar_ondas_carregamento(uuid,uuid,text,date,date,bigint,bigint,uuid,text,text,text,integer,integer,text,text,text) from public, anon;
grant execute on function public.listar_ondas_carregamento(uuid,uuid,text,date,date,bigint,bigint,uuid,text,text,text,integer,integer,text,text,text) to authenticated, service_role;

-- ---------------------------------------------------------------------
-- 2) rpc_ondas_carregamento_lista (+ p_parceiro_nome) — chamada pela tela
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
  p_numero_nf           text    default null,
  p_parceiro_nome       text    default null
)
returns table (
  id                    uuid,
  numero_onda           bigint,
  status                text,
  prioridade            text,
  data_emissao          timestamp with time zone,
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
             p_transportador, p_page, p_page_size, p_sku, p_numero_nf, p_parceiro_nome) l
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

revoke all on function public.rpc_ondas_carregamento_lista(uuid,text,date,date,bigint,bigint,uuid,text,text,text,integer,integer,text,text,text) from public, anon;
grant execute on function public.rpc_ondas_carregamento_lista(uuid,text,date,date,bigint,bigint,uuid,text,text,text,integer,integer,text,text,text) to authenticated, service_role;

comment on function public.rpc_ondas_carregamento_lista(uuid,text,date,date,bigint,bigint,uuid,text,text,text,integer,integer,text,text,text) is
  'Lista de Ondas de Carregamento (filtros de listar_ondas_carregamento; p_parceiro_nome = razão social/fantasia contém, sem acento, ou código ERP igual, em qualquer pedido da onda) com tipo de saída do movimento, integração, operadores, aguardando NF, sem saldo e entrega numa chamada. Tenant do JWT.';

-- ---------------------------------------------------------------------
-- 3) listar_movimentos_entrada: filtro de datas pelo dia de Fortaleza
-- ---------------------------------------------------------------------
create or replace function public.listar_movimentos_entrada(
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
  p_sku                 text    default null,
  p_parceiro_nome       text    default null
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
-- v3 (2026-12-04): filtro p_parceiro_nome (razão social/fantasia contém, sem acento; ou código ERP igual).
-- v4 (2026-12-05): filtro de datas pelo dia de Fortaleza.
DECLARE
  v_sku           text := NULLIF(upper(btrim(p_sku)), '');
  v_parceiro_txt  text := NULLIF(btrim(p_parceiro_nome), '');
  v_parceiro_like text;
BEGIN
  PERFORM public.assert_tenant_access(p_tenant_id); -- seguranca 2026-10-12 L2
  IF p_tenant_id IS NULL THEN
    RAISE EXCEPTION 'tenant_id é obrigatório';
  END IF;

  IF v_parceiro_txt IS NOT NULL THEN
    -- mesmo normalizador do lado da coluna; \ % _ digitados viram literais
    v_parceiro_like := '%' || replace(replace(replace(
                         COALESCE(public._fn_normalizar_marca(v_parceiro_txt), ''),
                         '\', '\\'), '%', '\%'), '_', '\_') || '%';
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
      -- dia local de Fortaleza (05/12/2026); antes o dia era o de UTC
      AND (p_data_de IS NULL           OR me.created_at >= (p_data_de::timestamp AT TIME ZONE 'America/Fortaleza'))
      AND (p_data_ate IS NULL          OR me.created_at <  ((p_data_ate + 1)::timestamp AT TIME ZONE 'America/Fortaleza'))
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
      -- obsoleto (frontend anterior a 04/12/2026): código ERP exato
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
      -- ── filtro Parceiro (qualquer NF do movimento) ──
      AND (
        v_parceiro_txt IS NULL
        OR EXISTS (
          SELECT 1
          FROM public.movimento_entrada_documento med_pn
          JOIN public.documento_entrada de_pn
            ON de_pn.id = med_pn.documento_entrada_id
           AND de_pn.tenant_id = p_tenant_id
          JOIN public.parceiro par_pn ON par_pn.id = de_pn.parceiro_id
          WHERE med_pn.movimento_entrada_id = me.id
            AND (
                 public._fn_normalizar_marca(par_pn.razaosocial)   LIKE v_parceiro_like ESCAPE '\'
              OR public._fn_normalizar_marca(par_pn.nome_fantasia) LIKE v_parceiro_like ESCAPE '\'
              OR par_pn.codigo_erp = v_parceiro_txt
            )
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

notify pgrst, 'reload schema';
