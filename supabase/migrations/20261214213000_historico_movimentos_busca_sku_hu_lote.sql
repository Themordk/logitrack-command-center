-- 20261214213000 · Relatório Histórico de movimentações: busca obrigatória por SKU, HU ou lote
-- Plano aprovado pelo dono em 14/12/2026 (supabase/deploy/historico_busca/README.md).
--
-- O que muda
--  * RPC nova rpc_relatorio_historico_movimentos: tenant da sessão (JWT), busca por SKU, HU (código ou SSCC)
--    ou lote, código da HU de origem e de destino em cada linha, erros {codigo, mensagem}.
--  * Saldo global do SKU calculado sem ler os movimentos anteriores ao período: saldo atual − efeito dos
--    movimentos a partir do fim do período − efeito acumulado dentro do período. Mesmo resultado da função antiga.
--  * Período no dia de America/Fortaleza (a função antiga usava o fuso do servidor).
--  * Índice do ledger por lote. Em produção ele é criado antes, com CONCURRENTLY (indice_producao.sql);
--    aqui o IF NOT EXISTS vira no-op.
--  * rpc_historico_movimento_com_saldo continua (tela antiga) e sai num release seguinte.

CREATE INDEX IF NOT EXISTS ix_estoque_movimento_lote_criado
  ON public.estoque_movimento (tenant_id, lower(btrim(lote)), criado_em DESC)
  WHERE lote IS NOT NULL AND btrim(lote) <> '';

CREATE OR REPLACE FUNCTION public.rpc_relatorio_historico_movimentos(
  p_data_inicio date,
  p_data_fim    date,
  p_busca_tipo  text,
  p_busca       text,
  p_empresa_id  uuid     DEFAULT NULL,
  p_tipo_mov    smallint DEFAULT NULL,
  p_armazem_id  uuid     DEFAULT NULL,
  p_rua         integer  DEFAULT NULL,
  p_predio      integer  DEFAULT NULL,
  p_nivel       integer  DEFAULT NULL,
  p_apto        integer  DEFAULT NULL
)
RETURNS TABLE(
  id uuid, criado_em timestamptz, tipo_movimento smallint, quantidade numeric, lote text,
  hu_id uuid, hu_destino_id uuid, hu_codigo text, hu_destino_codigo text,
  sku text, produto_descricao text, endereco_origem text, endereco_destino text, usuario_nome text,
  tipo_documento_origem text, tipo_tarefa_codigo text, tipo_tarefa_descricao text,
  tarefa_execucao_id uuid, tarefa_execucao_status text,
  saldo_anterior_origem numeric, saldo_posterior_origem numeric,
  saldo_anterior_destino numeric, saldo_posterior_destino numeric,
  saldo_inicial numeric, saldo_final numeric,
  saldo_global_anterior numeric, saldo_global_posterior numeric,
  estorno_da_execucao_id uuid
)
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path TO 'public'
AS $function$
DECLARE
  c_fuso    constant text := 'America/Fortaleza';
  c_limite  constant int  := 20000;
  c_sem_hu  constant uuid := '00000000-0000-0000-0000-000000000000';  -- HU "SEM_HU" do cadastro = sem HU
  v_tenant  uuid := public.get_current_tenant();
  v_tipo    text := upper(btrim(COALESCE(p_busca_tipo, '')));
  v_busca   text := NULLIF(btrim(COALESCE(p_busca, '')), '');
  v_ini     timestamptz;
  v_fim     timestamptz;
  v_prods   uuid[];
  v_hu      uuid;
  v_lote    text;
  v_alvo    text;
  v_total   bigint;
  v_filtra_end boolean := p_armazem_id IS NOT NULL OR p_rua IS NOT NULL OR p_predio IS NOT NULL
                          OR p_nivel IS NOT NULL OR p_apto IS NOT NULL;
  v_filtros text;
BEGIN
  IF v_tenant IS NULL THEN
    RAISE EXCEPTION USING ERRCODE = 'P0001', MESSAGE = jsonb_build_object(
      'codigo', 'SESSAO_SEM_TENANT', 'mensagem', 'Sessão sem empresa válida. Entre novamente.')::text;
  END IF;
  IF v_tipo NOT IN ('SKU', 'HU', 'LOTE') OR v_busca IS NULL THEN
    RAISE EXCEPTION USING ERRCODE = 'P0001', MESSAGE = jsonb_build_object(
      'codigo', 'HISTORICO_BUSCA_OBRIGATORIA', 'mensagem', 'Informe o SKU, a HU ou o lote.')::text;
  END IF;
  IF p_data_inicio IS NULL OR p_data_fim IS NULL OR p_data_fim < p_data_inicio THEN
    RAISE EXCEPTION USING ERRCODE = 'P0001', MESSAGE = jsonb_build_object(
      'codigo', 'HISTORICO_PERIODO_INVALIDO',
      'mensagem', 'Informe a data inicial e a final, com a final igual ou depois da inicial.')::text;
  END IF;
  IF p_empresa_id IS NOT NULL
     AND NOT EXISTS (SELECT 1 FROM empresa e WHERE e.id = p_empresa_id AND e.tenant_id = v_tenant) THEN
    RAISE EXCEPTION USING ERRCODE = 'P0001', MESSAGE = jsonb_build_object(
      'codigo', 'EMPRESA_INVALIDA', 'mensagem', 'Empresa não encontrada para este usuário.')::text;
  END IF;

  v_ini := p_data_inicio::timestamp AT TIME ZONE c_fuso;
  v_fim := (p_data_fim + 1)::timestamp AT TIME ZONE c_fuso;

  -- Linhas pedidas (alvo): cada busca com o predicado que casa com um índice do ledger.
  IF v_tipo = 'SKU' THEN
    SELECT array_agg(pr.id) INTO v_prods
      FROM produto pr
     WHERE pr.tenant_id = v_tenant
       AND (p_empresa_id IS NULL OR pr.empresa_id = p_empresa_id)
       AND lower(btrim(pr.sku)) = lower(v_busca);
    IF v_prods IS NULL THEN RETURN; END IF;
    v_alvo := 'em.produto_id = ANY($4)';
  ELSIF v_tipo = 'HU' THEN
    SELECT h.id INTO v_hu
      FROM hu h
     WHERE h.tenant_id = v_tenant
       AND h.id <> c_sem_hu
       AND h.codigo_hu IN (public._fn_hu_normalizar_codigo(v_busca), upper(v_busca))
     LIMIT 1;
    IF v_hu IS NULL THEN
      RAISE EXCEPTION USING ERRCODE = 'P0001', MESSAGE = jsonb_build_object(
        'codigo', 'HISTORICO_HU_NAO_ENCONTRADA',
        'mensagem', format('Nenhuma HU com o código %s. Confira a etiqueta.', v_busca))::text;
    END IF;
    v_alvo := format('((em.hu_id = $5 AND em.hu_id IS NOT NULL AND em.hu_id <> %L) OR em.hu_destino_id = $5)', c_sem_hu);
  ELSE
    v_lote := lower(v_busca);
    v_alvo := 'em.lote IS NOT NULL AND btrim(em.lote) <> '''' AND lower(btrim(em.lote)) = $6';
  END IF;

  v_filtros := format($f$
        em.tenant_id = $1
    AND em.criado_em >= $2 AND em.criado_em < $3
    AND ($7::uuid IS NULL OR em.empresa_id = $7)
    AND %s
    AND ($8::smallint IS NULL
         OR (CASE WHEN em.tipo_documento_origem = 'INVENTARIO' THEN 6::smallint ELSE em.tipo_movimento END) = $8)
    AND (NOT $9
         OR EXISTS (SELECT 1 FROM endereco e
                     WHERE e.id IN (em.endereco_origem_id, em.endereco_destino_id) AND e.tenant_id = $1
                       AND ($10::uuid IS NULL OR e.armazem_id = $10)
                       AND ($11::int  IS NULL OR e.rua    = $11)
                       AND ($12::int  IS NULL OR e.predio = $12)
                       AND ($13::int  IS NULL OR e.nivel  = $13)
                       AND ($14::int  IS NULL OR e.apto   = $14)))$f$, v_alvo);

  EXECUTE 'SELECT count(*) FROM estoque_movimento em WHERE ' || v_filtros
     INTO v_total
    USING v_tenant, v_ini, v_fim, v_prods, v_hu, v_lote, p_empresa_id, p_tipo_mov,
          v_filtra_end, p_armazem_id, p_rua, p_predio, p_nivel, p_apto;
  IF v_total > c_limite THEN
    RAISE EXCEPTION USING ERRCODE = 'P0001', MESSAGE = jsonb_build_object(
      'codigo', 'HISTORICO_MUITAS_LINHAS',
      'mensagem', format('A busca trouxe %s movimentos; o limite é %s. Reduza o período ou use mais filtros.',
                         to_char(v_total, 'FM999G999G999'), to_char(c_limite, 'FM999G999')))::text;
  END IF;
  IF v_total = 0 THEN RETURN; END IF;

  RETURN QUERY EXECUTE format($q$
  WITH alvo AS MATERIALIZED (
    SELECT em.* FROM estoque_movimento em WHERE %1$s
  ),
  produtos AS (
    SELECT DISTINCT a.empresa_id, a.produto_id FROM alvo a
  ),
  -- efeito de cada movimento no saldo global do SKU (todas as posições da empresa)
  periodo AS (
    SELECT em.id, em.empresa_id, em.produto_id,
           SUM((CASE WHEN em.endereco_destino_id IS NOT NULL THEN em.quantidade ELSE 0 END)
             - (CASE WHEN em.endereco_origem_id  IS NOT NULL THEN em.quantidade ELSE 0 END)) OVER (
             PARTITION BY em.empresa_id, em.produto_id
             ORDER BY em.criado_em DESC, em.id DESC
             ROWS BETWEEN UNBOUNDED PRECEDING AND CURRENT ROW) AS acumulado
      FROM estoque_movimento em
      JOIN produtos p ON p.empresa_id = em.empresa_id AND p.produto_id = em.produto_id
     WHERE em.tenant_id = $1 AND em.criado_em >= $2 AND em.criado_em < $3
  ),
  depois AS (
    SELECT em.empresa_id, em.produto_id,
           SUM((CASE WHEN em.endereco_destino_id IS NOT NULL THEN em.quantidade ELSE 0 END)
             - (CASE WHEN em.endereco_origem_id  IS NOT NULL THEN em.quantidade ELSE 0 END)) AS efeito
      FROM estoque_movimento em
      JOIN produtos p ON p.empresa_id = em.empresa_id AND p.produto_id = em.produto_id
     WHERE em.tenant_id = $1 AND em.criado_em >= $3
     GROUP BY em.empresa_id, em.produto_id
  ),
  saldo_atual AS (
    SELECT eg.empresa_id, eg.produto_id, SUM(eg.quantidade_total) AS saldo
      FROM estoque_geral eg
      JOIN produtos p ON p.empresa_id = eg.empresa_id AND p.produto_id = eg.produto_id
     WHERE eg.tenant_id = $1
     GROUP BY eg.empresa_id, eg.produto_id
  ),
  h AS (
    SELECT a.*,
           (CASE WHEN a.endereco_destino_id IS NOT NULL THEN a.quantidade ELSE 0 END)
         - (CASE WHEN a.endereco_origem_id  IS NOT NULL THEN a.quantidade ELSE 0 END) AS efeito_global,
           (a.tipo_documento_origem = 'INVENTARIO') AS eh_inventario,
           CASE WHEN a.tipo_documento_origem = 'INVENTARIO' THEN 6::smallint ELSE a.tipo_movimento END AS tipo_efetivo,
           COALESCE(sa.saldo, 0) - COALESCE(d.efeito, 0) - pe.acumulado AS sg_anterior
      FROM alvo a
      JOIN periodo pe          ON pe.id = a.id
      LEFT JOIN depois d       ON d.empresa_id = a.empresa_id AND d.produto_id = a.produto_id
      LEFT JOIN saldo_atual sa ON sa.empresa_id = a.empresa_id AND sa.produto_id = a.produto_id
  )
  SELECT
    h.id, h.criado_em, h.tipo_efetivo, h.quantidade, h.lote,
    h.hu_id, h.hu_destino_id, hu_o.codigo_hu::text, hu_d.codigo_hu::text,
    pr.sku::text, pr.descricao::text, eo.descricao::text, ed.descricao::text, u.nome::text,
    COALESCE(h.tipo_documento_origem,
             CASE WHEN h.tipo_movimento = 99 AND h.estorno_da_execucao_id IS NOT NULL
                  THEN 'LIMPEZA_SEPARACAO_ITEM' END,
             t.tipo_documento_origem)::text,
    tt.codigo::text, tt.descricao::text,
    COALESCE(h.tarefa_execucao_id, h.estorno_da_execucao_id),
    te.status::text,
    CASE WHEN h.eh_inventario AND h.endereco_origem_id IS NULL THEN NULL ELSE h.saldo_anterior_origem END,
    CASE WHEN h.eh_inventario AND h.endereco_origem_id IS NULL THEN NULL ELSE h.saldo_posterior_origem END,
    CASE WHEN h.eh_inventario AND h.endereco_destino_id IS NOT NULL
         THEN COALESCE(h.saldo_anterior_destino, h.saldo_anterior_origem) ELSE h.saldo_anterior_destino END,
    CASE WHEN h.eh_inventario AND h.endereco_destino_id IS NOT NULL
         THEN COALESCE(h.saldo_posterior_destino, h.saldo_posterior_origem) ELSE h.saldo_posterior_destino END,
    CASE
      WHEN h.eh_inventario AND h.endereco_destino_id IS NOT NULL
        THEN COALESCE(h.saldo_anterior_destino, h.saldo_anterior_origem, 0)
      WHEN h.eh_inventario THEN COALESCE(h.saldo_anterior_origem, 0)
      WHEN h.tipo_movimento IN (2, 5) THEN COALESCE(h.saldo_anterior_origem, 0)
      WHEN h.tipo_movimento IN (1, 4, 99) THEN COALESCE(h.saldo_anterior_destino, 0)
      WHEN h.tipo_movimento = 3 THEN
        CASE WHEN h.endereco_origem_id IS NOT NULL AND h.endereco_destino_id IS NOT NULL
               THEN COALESCE(h.saldo_anterior_origem, 0)
             WHEN h.endereco_destino_id IS NOT NULL THEN COALESCE(h.saldo_anterior_destino, 0)
             ELSE COALESCE(h.saldo_anterior_origem, 0) END
      ELSE 0
    END,
    CASE
      WHEN h.eh_inventario AND h.endereco_destino_id IS NOT NULL
        THEN COALESCE(h.saldo_posterior_destino, h.saldo_posterior_origem, 0)
      WHEN h.eh_inventario THEN COALESCE(h.saldo_posterior_origem, 0)
      WHEN h.tipo_movimento IN (2, 5) THEN COALESCE(h.saldo_posterior_origem, 0)
      WHEN h.tipo_movimento IN (1, 4, 99) THEN COALESCE(h.saldo_posterior_destino, 0)
      WHEN h.tipo_movimento = 3 THEN
        CASE WHEN h.endereco_origem_id IS NOT NULL AND h.endereco_destino_id IS NOT NULL
               THEN COALESCE(h.saldo_posterior_origem, 0)
             WHEN h.endereco_destino_id IS NOT NULL THEN COALESCE(h.saldo_posterior_destino, 0)
             ELSE COALESCE(h.saldo_posterior_origem, 0) END
      ELSE 0
    END,
    h.sg_anterior,
    h.sg_anterior + h.efeito_global,
    h.estorno_da_execucao_id
  FROM h
  JOIN produto pr              ON pr.id = h.produto_id AND pr.tenant_id = $1
  LEFT JOIN hu hu_o            ON hu_o.id = h.hu_id AND hu_o.tenant_id = $1 AND hu_o.id <> %2$L
  LEFT JOIN hu hu_d            ON hu_d.id = h.hu_destino_id AND hu_d.tenant_id = $1 AND hu_d.id <> %2$L
  LEFT JOIN endereco eo        ON eo.id = h.endereco_origem_id AND eo.tenant_id = $1
  LEFT JOIN endereco ed        ON ed.id = h.endereco_destino_id AND ed.tenant_id = $1
  LEFT JOIN usuario u          ON u.id = h.usuario_id AND u.tenant_id = $1
  LEFT JOIN tarefa_execucao te ON te.id = COALESCE(h.tarefa_execucao_id, h.estorno_da_execucao_id) AND te.tenant_id = $1
  LEFT JOIN tarefa t           ON t.id = te.tarefa_id AND t.tenant_id = $1
  LEFT JOIN tipo_tarefa tt     ON tt.id = t.tipo_tarefa_id
  ORDER BY h.criado_em DESC, h.id DESC
  $q$, v_filtros, c_sem_hu)
  USING v_tenant, v_ini, v_fim, v_prods, v_hu, v_lote, p_empresa_id, p_tipo_mov,
        v_filtra_end, p_armazem_id, p_rua, p_predio, p_nivel, p_apto;
END;
$function$;

COMMENT ON FUNCTION public.rpc_relatorio_historico_movimentos(date, date, text, text, uuid, smallint, uuid, integer, integer, integer, integer) IS
  'Relatório Histórico de movimentações (14/12/2026): busca obrigatória por SKU, HU ou lote, tenant da sessão, código da HU e saldo global do SKU sem ler o histórico anterior ao período.';

REVOKE ALL ON FUNCTION public.rpc_relatorio_historico_movimentos(date, date, text, text, uuid, smallint, uuid, integer, integer, integer, integer) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.rpc_relatorio_historico_movimentos(date, date, text, text, uuid, smallint, uuid, integer, integer, integer, integer) TO authenticated, service_role;
