-- =====================================================================
-- Referência do produto nos relatórios Curva ABC e Cortes de Separação (05/12/2026)
--
-- O usuário decide ações a partir desses relatórios pela referência do cadastro
-- (produto.referencia). As duas funções passam a devolvê-la; regras, filtros,
-- ordenação e totais não mudam.
-- - rpc_relatorio_curva_abc (jsonb): campo 'referencia' em cada item. Mesma
--   assinatura (CREATE OR REPLACE); corpo de partida = 20261204125243 (= produção).
-- - fn_relatorio_cortes: coluna referencia depois de descricao. O tipo de retorno
--   muda, então a função é recriada (DROP + CREATE) com os mesmos argumentos,
--   grants e comentário. Corpo de partida = produção de 05/12/2026 (não havia
--   migration no repositório).
-- Telas antigas continuam funcionando (só ignoram o campo novo).
-- Reversão: supabase/deploy/referencia_relatorios/99_reversao.sql
-- =====================================================================

-- 1) Curva ABC
CREATE OR REPLACE FUNCTION public.rpc_relatorio_curva_abc(
  p_tenant_id   uuid,
  p_empresa_id  uuid,
  p_data_inicio date,
  p_data_fim    date,
  p_criterio    text    DEFAULT 'QUANTIDADE'::text,
  p_armazem_id  uuid    DEFAULT NULL::uuid,
  p_limite_a    numeric DEFAULT 0.80,
  p_limite_b    numeric DEFAULT 0.95,
  p_grupo_id    uuid    DEFAULT NULL::uuid,
  p_subgrupo_id uuid    DEFAULT NULL::uuid,
  p_marca       text    DEFAULT NULL::text,
  p_sku         text    DEFAULT NULL::text,
  p_classe      text    DEFAULT NULL::text,
  p_fuso        text    DEFAULT 'America/Fortaleza'::text,
  p_saldo_min   numeric DEFAULT NULL::numeric,
  p_saldo_max   numeric DEFAULT NULL::numeric
)
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE
 SET search_path TO 'public'
AS $function$
DECLARE
  v_criterio text := upper(coalesce(nullif(btrim(p_criterio), ''), 'QUANTIDADE'));
  v_classe   text := upper(nullif(btrim(p_classe), ''));
  v_marca    text := nullif(btrim(p_marca), '');
  v_sku      text := nullif(btrim(p_sku), '');
  v_fuso     text := coalesce(nullif(btrim(p_fuso), ''), 'America/Fortaleza');
  v_ini      timestamptz;
  v_fim      timestamptz;
  v_enderecos uuid[];
  v_result   jsonb;
BEGIN
  -- ---------------- Validações ----------------
  IF p_tenant_id IS NULL THEN
    RAISE EXCEPTION 'tenant_id obrigatório' USING ERRCODE = '22023', HINT = 'CURVA_ABC_TENANT_OBRIGATORIO';
  END IF;
  IF p_empresa_id IS NULL THEN
    RAISE EXCEPTION 'empresa_id obrigatório' USING ERRCODE = '22023', HINT = 'CURVA_ABC_EMPRESA_OBRIGATORIA';
  END IF;
  PERFORM public.assert_tenant_access(p_tenant_id);

  IF p_data_inicio IS NULL OR p_data_fim IS NULL THEN
    RAISE EXCEPTION 'Período obrigatório' USING ERRCODE = '22023', HINT = 'CURVA_ABC_PERIODO_OBRIGATORIO';
  END IF;
  IF p_data_fim < p_data_inicio THEN
    RAISE EXCEPTION 'Data final menor que a inicial' USING ERRCODE = '22023', HINT = 'CURVA_ABC_PERIODO_INVALIDO';
  END IF;
  IF p_data_fim - p_data_inicio > 366 THEN
    RAISE EXCEPTION 'Período máximo de 366 dias' USING ERRCODE = '22023', HINT = 'CURVA_ABC_PERIODO_EXCEDIDO';
  END IF;
  IF v_criterio NOT IN ('QUANTIDADE', 'VALOR', 'ACESSOS') THEN
    RAISE EXCEPTION 'Critério inválido: %', p_criterio USING ERRCODE = '22023', HINT = 'CURVA_ABC_CRITERIO_INVALIDO';
  END IF;
  IF p_limite_a IS NULL OR p_limite_b IS NULL
     OR p_limite_a <= 0 OR p_limite_b >= 1 OR p_limite_a >= p_limite_b THEN
    RAISE EXCEPTION 'Limites inválidos (0 < A < B < 1)' USING ERRCODE = '22023', HINT = 'CURVA_ABC_LIMITES_INVALIDOS';
  END IF;
  IF v_classe IS NOT NULL AND v_classe NOT IN ('A', 'B', 'C') THEN
    RAISE EXCEPTION 'Classe inválida: %', p_classe USING ERRCODE = '22023', HINT = 'CURVA_ABC_CLASSE_INVALIDA';
  END IF;
  IF p_saldo_min < 0 OR p_saldo_max < 0
     OR (p_saldo_min IS NOT NULL AND p_saldo_max IS NOT NULL AND p_saldo_min > p_saldo_max) THEN
    RAISE EXCEPTION 'Faixa de saldo inválida (0 <= mínimo <= máximo)' USING ERRCODE = '22023', HINT = 'CURVA_ABC_SALDO_INVALIDO';
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_timezone_names WHERE name = v_fuso) THEN
    v_fuso := 'America/Fortaleza';
  END IF;

  -- Janela [início 00:00 local, fim+1 00:00 local)
  v_ini := (p_data_inicio::timestamp)    AT TIME ZONE v_fuso;
  v_fim := ((p_data_fim + 1)::timestamp) AT TIME ZONE v_fuso;

  -- Filtro de armazém pré-resolvido em lista de endereços (evita EXISTS por linha)
  IF p_armazem_id IS NOT NULL THEN
    SELECT coalesce(array_agg(e.id), '{}'::uuid[]) INTO v_enderecos
    FROM endereco e
    WHERE e.tenant_id = p_tenant_id AND e.armazem_id = p_armazem_id;
  END IF;

  -- ---------------- Cálculo ----------------
  -- SQL dinâmico: planejado a cada chamada com os valores reais (custom plan).
  -- Em SQL estático o PL/pgSQL passa a usar plano genérico após ~5 execuções,
  -- o que gerou planos ruins no benchmark (variação de 1s -> 10s).
  EXECUTE $q$
  WITH saidas AS MATERIALIZED (
    SELECT em.produto_id, em.tarefa_execucao_id, em.quantidade
    FROM estoque_movimento em
    WHERE em.tenant_id      = $1
      AND em.empresa_id     = $2
      AND em.tipo_movimento = 2
      AND em.criado_em     >= $3
      AND em.criado_em     <  $4
      AND ($5::uuid[] IS NULL OR em.endereco_origem_id = ANY ($5))
  ),
  -- Estorno sempre ocorre depois da saída: limita a leitura a criado_em >= início
  estornos AS (
    SELECT es.estorno_da_execucao_id AS execucao_id, sum(es.quantidade) AS qtd
    FROM estoque_movimento es
    WHERE es.tenant_id      = $1
      AND es.empresa_id     = $2
      AND es.tipo_movimento = 99
      AND es.criado_em     >= $3
      AND es.estorno_da_execucao_id IS NOT NULL
    GROUP BY es.estorno_da_execucao_id
  ),
  liquido AS (
    SELECT s.produto_id,
           least(coalesce(e.qtd, 0), s.quantidade)        AS qtd_estornada,
           greatest(s.quantidade - coalesce(e.qtd, 0), 0) AS qtd_liquida
    FROM saidas s
    LEFT JOIN estornos e ON e.execucao_id = s.tarefa_execucao_id
  ),
  agg_todos AS (
    SELECT l.produto_id,
           sum(l.qtd_liquida)                        AS qtd_saida,
           sum(l.qtd_estornada)                      AS qtd_estornada,
           count(*) FILTER (WHERE l.qtd_liquida > 0) AS acessos
    FROM liquido l
    GROUP BY l.produto_id
  ),
  agg AS MATERIALIZED (
    SELECT * FROM agg_todos WHERE qtd_saida > 0
  ),
  base AS (
    SELECT a.produto_id, a.qtd_saida, a.qtd_estornada, a.acessos,
           p.sku, p.descricao, p.referencia, p.marca, p.grupo_id, p.subgrupo_id, p.preco_custo,
           a.qtd_saida * coalesce(p.preco_custo, 0) AS valor_saida,
           CASE $6
             WHEN 'VALOR'   THEN a.qtd_saida * coalesce(p.preco_custo, 0)
             WHEN 'ACESSOS' THEN a.acessos::numeric
             ELSE a.qtd_saida
           END AS metrica
    FROM agg a
    JOIN produto p ON p.id = a.produto_id AND p.tenant_id = $1
  ),
  calc AS (
    SELECT b.*,
           sum(b.metrica) OVER () AS total,
           sum(b.metrica) OVER (ORDER BY b.metrica DESC, b.sku, b.produto_id
                                ROWS UNBOUNDED PRECEDING) AS acum,
           row_number()  OVER (ORDER BY b.metrica DESC, b.sku, b.produto_id) AS posicao
    FROM base b
  ),
  saldo AS (
    SELECT eg.produto_id, sum(eg.quantidade_total) AS saldo_atual
    FROM estoque_geral eg
    JOIN agg a ON a.produto_id = eg.produto_id
    WHERE eg.tenant_id  = $1
      AND eg.empresa_id = $2
      AND ($5::uuid[] IS NULL OR eg.endereco_id = ANY ($5))
    GROUP BY eg.produto_id
  ),
  final AS MATERIALIZED (
    SELECT c.*,
           CASE WHEN c.total > 0 THEN c.metrica / c.total ELSE 0 END AS participacao,
           CASE WHEN c.total > 0 THEN c.acum    / c.total ELSE 0 END AS acumulado,
           CASE
             WHEN c.total <= 0                         THEN 'C'
             WHEN (c.acum - c.metrica) / c.total < $7 THEN 'A'
             WHEN (c.acum - c.metrica) / c.total < $8 THEN 'B'
             ELSE 'C'
           END AS classe,
           coalesce(s.saldo_atual, 0) AS saldo_atual
    FROM calc c
    LEFT JOIN saldo s ON s.produto_id = c.produto_id
  ),
  resumo_classe AS (
    SELECT f.classe, count(*) AS skus, sum(f.metrica) AS metrica, sum(f.participacao) AS participacao
    FROM final f
    GROUP BY f.classe
  ),
  -- Filtros de exibição: não alteram a classificação nem o resumo por classe
  exibicao AS MATERIALIZED (
    SELECT f.*
    FROM final f
    WHERE ($9::uuid  IS NULL OR f.grupo_id    = $9)
      AND ($10::uuid IS NULL OR f.subgrupo_id = $10)
      AND ($11::text IS NULL OR strpos(lower(coalesce(f.marca, '')), lower($11)) > 0)
      AND ($12::text IS NULL OR strpos(lower(f.sku), lower($12)) > 0)
      AND ($13::text IS NULL OR f.classe = $13)
      AND ($14::numeric IS NULL OR f.saldo_atual >= $14)
      AND ($15::numeric IS NULL OR f.saldo_atual <= $15)
  )
  SELECT jsonb_build_object(
    'resumo', jsonb_build_object(
      'criterio',            $6,
      'limite_a',            $7,
      'limite_b',            $8,
      'total_skus',          (SELECT count(*) FROM final),
      'total_metrica',       coalesce((SELECT sum(metrica) FROM final), 0),
      'total_qtd_saida',     coalesce((SELECT sum(qtd_saida) FROM final), 0),
      -- estornos de TODO o período, inclusive SKUs 100% estornados (fora da curva)
      'total_qtd_estornada', coalesce((SELECT sum(qtd_estornada) FROM agg_todos), 0),
      'skus_100_estornados', (SELECT count(*) FROM agg_todos WHERE qtd_saida = 0),
      'total_valor_saida',   coalesce((SELECT sum(valor_saida) FROM final), 0),
      'total_acessos',       coalesce((SELECT sum(acessos) FROM final), 0),
      'skus_sem_custo',      (SELECT count(*) FROM final WHERE coalesce(preco_custo, 0) = 0),
      'skus_exibidos',       (SELECT count(*) FROM exibicao),
      'classes', (
        SELECT jsonb_object_agg(c.classe, jsonb_build_object(
                 'skus',         coalesce(r.skus, 0),
                 'metrica',      coalesce(r.metrica, 0),
                 'participacao', round(coalesce(r.participacao, 0), 6)))
        FROM (VALUES ('A'), ('B'), ('C')) c(classe)
        LEFT JOIN resumo_classe r ON r.classe = c.classe
      )
    ),
    'itens', coalesce((
      SELECT jsonb_agg(jsonb_build_object(
               'posicao',       x.posicao,
               'produto_id',    x.produto_id,
               'sku',           x.sku,
               'descricao',     x.descricao,
               'referencia',    x.referencia,
               'marca',         coalesce(x.marca, ''),
               'grupo_id',      x.grupo_id,
               'subgrupo_id',   x.subgrupo_id,
               'preco_custo',   coalesce(x.preco_custo, 0),
               'qtd_saida',     x.qtd_saida,
               'qtd_estornada', x.qtd_estornada,
               'acessos',       x.acessos,
               'valor_saida',   round(x.valor_saida, 2),
               'participacao',  round(x.participacao, 6),
               'acumulado',     round(x.acumulado, 6),
               'saldo_atual',   x.saldo_atual,
               'classe',        x.classe
             ) ORDER BY x.posicao)
      FROM exibicao x
    ), '[]'::jsonb)
  )
  $q$
  INTO v_result
  USING p_tenant_id, p_empresa_id, v_ini, v_fim, v_enderecos, v_criterio,
        p_limite_a, p_limite_b, p_grupo_id, p_subgrupo_id, v_marca, v_sku, v_classe,
        p_saldo_min, p_saldo_max;

  v_result := jsonb_set(v_result, '{resumo}', (v_result->'resumo') || jsonb_build_object(
    'data_inicio', p_data_inicio, 'data_fim', p_data_fim, 'fuso', v_fuso, 'armazem_id', p_armazem_id));

  RETURN v_result;
END;
$function$;

-- 2) Cortes de Separação
DROP FUNCTION IF EXISTS public.fn_relatorio_cortes(uuid, uuid, date, date, uuid[], uuid, text, text);

CREATE FUNCTION public.fn_relatorio_cortes(p_tenant_id uuid, p_empresa_id uuid, p_data_inicio date, p_data_fim date, p_motivo_ids uuid[] DEFAULT NULL::uuid[], p_usuario_autorizou_id uuid DEFAULT NULL::uuid, p_sku text DEFAULT NULL::text, p_tem_saldo text DEFAULT NULL::text)
 RETURNS TABLE(id uuid, movimento_saida_id uuid, numero_onda bigint, produto_id uuid, sku text, descricao text, referencia text, qtde_cortada numeric, preco_custo numeric, custo_total numeric, saldo_disponivel_no_corte numeric, tem_saldo text, motivo_id uuid, motivo text, solicitante_login text, solicitante_nome text, autorizador_login text, autorizador_nome text, metodo text, autorizado_em timestamp with time zone)
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
DECLARE
  -- v2 (2026-12-05): devolve produto.referencia.
  c_tz        constant text := 'America/Sao_Paulo';
  v_sku       text := NULLIF(btrim(p_sku), '');
  v_tem_saldo text := NULLIF(upper(btrim(p_tem_saldo)), '');
  v_motivos   uuid[] := CASE WHEN cardinality(p_motivo_ids) > 0 THEN p_motivo_ids END;
  v_ini       timestamptz;
  v_fim       timestamptz;
BEGIN
  IF p_tenant_id IS NULL THEN
    RAISE EXCEPTION 'TENANT_OBRIGATORIO: tenant_id é obrigatório.' USING ERRCODE = '22023';
  END IF;
  PERFORM public.assert_tenant_access(p_tenant_id);

  IF p_empresa_id IS NULL THEN
    RAISE EXCEPTION 'EMPRESA_OBRIGATORIA: selecione uma empresa para gerar o relatório.' USING ERRCODE = '22023';
  END IF;
  IF p_data_inicio IS NULL OR p_data_fim IS NULL THEN
    RAISE EXCEPTION 'PERIODO_OBRIGATORIO: data início e data fim são obrigatórias.' USING ERRCODE = '22023';
  END IF;
  IF p_data_fim < p_data_inicio THEN
    RAISE EXCEPTION 'PERIODO_INVALIDO: a data fim deve ser maior ou igual à data início.' USING ERRCODE = '22023';
  END IF;
  IF p_data_fim - p_data_inicio > 366 THEN
    RAISE EXCEPTION 'PERIODO_MUITO_LONGO: o período máximo é de 1 ano.' USING ERRCODE = '22023';
  END IF;
  IF v_tem_saldo IS NOT NULL AND v_tem_saldo NOT IN ('SIM', 'NAO') THEN
    RAISE EXCEPTION 'FILTRO_SALDO_INVALIDO: use SIM, NAO ou vazio.' USING ERRCODE = '22023';
  END IF;

  -- Datas inclusivas no fuso local
  v_ini := (p_data_inicio::timestamp)       AT TIME ZONE c_tz;
  v_fim := ((p_data_fim + 1)::timestamp)    AT TIME ZONE c_tz;

  RETURN QUERY
  SELECT
    msi.id,
    msi.movimento_saida_id,
    ms.numero_onda,
    msi.produto_id,
    prod.sku::text,
    prod.descricao::text,
    prod.referencia::text,
    msi.qtde_cortada,
    COALESCE(prod.preco_custo, 0)::numeric                         AS preco_custo,
    (COALESCE(prod.preco_custo, 0) * msi.qtde_cortada)::numeric    AS custo_total,
    msi.saldo_disponivel_no_corte,
    CASE
      WHEN msi.saldo_disponivel_no_corte IS NULL THEN 'SEM_REGISTRO'
      WHEN msi.saldo_disponivel_no_corte > 0     THEN 'SIM'
      ELSE 'NAO'
    END                                                            AS tem_saldo,
    msi.motivo_ocorrencia                                          AS motivo_id,
    mo.descricao::text                                             AS motivo,
    us.login::text                                                 AS solicitante_login,
    us.nome::text                                                  AS solicitante_nome,
    ua.login::text                                                 AS autorizador_login,
    ua.nome::text                                                  AS autorizador_nome,
    sca.metodo::text                                               AS metodo,
    msi.autorizado_em
  FROM public.movimento_saida_item msi
  JOIN public.movimento_saida ms
    ON ms.id = msi.movimento_saida_id
   AND ms.tenant_id = p_tenant_id
   AND ms.empresa_id = p_empresa_id
  JOIN public.produto prod
    ON prod.id = msi.produto_id
  LEFT JOIN public.motivo_ocorrencia mo
    ON mo.id = msi.motivo_ocorrencia
   AND mo.tenant_id = p_tenant_id
  LEFT JOIN public.usuario ua
    ON ua.id = msi.usuario_autorizou
   AND ua.tenant_id = p_tenant_id
  LEFT JOIN public.usuario us
    ON us.id = msi.usuario_solicitou_corte
   AND us.tenant_id = p_tenant_id
  LEFT JOIN public.separacao_corte_autorizacao sca
    ON sca.id = msi.corte_autorizacao_id
   AND sca.tenant_id = p_tenant_id
  WHERE msi.tenant_id = p_tenant_id
    AND msi.qtde_cortada > 0
    AND msi.autorizado_em >= v_ini
    AND msi.autorizado_em <  v_fim
    AND (v_motivos IS NULL OR msi.motivo_ocorrencia = ANY (v_motivos))
    AND (p_usuario_autorizou_id IS NULL OR msi.usuario_autorizou = p_usuario_autorizou_id)
    AND (v_sku IS NULL OR prod.sku ILIKE '%' || v_sku || '%')
    AND (
      v_tem_saldo IS NULL
      OR (v_tem_saldo = 'SIM' AND msi.saldo_disponivel_no_corte > 0)
      OR (v_tem_saldo = 'NAO' AND msi.saldo_disponivel_no_corte = 0)
    )
  ORDER BY msi.autorizado_em DESC, msi.id;
END;
$function$;

REVOKE ALL ON FUNCTION public.fn_relatorio_cortes(uuid, uuid, date, date, uuid[], uuid, text, text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.fn_relatorio_cortes(uuid, uuid, date, date, uuid[], uuid, text, text) TO authenticated, service_role;
COMMENT ON FUNCTION public.fn_relatorio_cortes(uuid, uuid, date, date, uuid[], uuid, text, text) IS
  'Relatório de Cortes de Separação (2026-11-09; referência do produto em 2026-12-05). Filtra por empresa, período (America/Sao_Paulo), motivos, autorizador, SKU e saldo no corte.';

NOTIFY pgrst, 'reload schema';
