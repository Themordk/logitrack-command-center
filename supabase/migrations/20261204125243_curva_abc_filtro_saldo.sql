-- Curva ABC: filtro por faixa de Saldo Atual (p_saldo_min / p_saldo_max)
-- Release curva_abc_filtro_saldo (04/12/2026). Reversão: supabase/rollback/20261204_curva_abc_filtro_saldo_reverter.sql
--
-- - Dois parâmetros novos no fim da assinatura, opcionais e inclusivos (NULL = sem limite).
-- - O filtro age só na exibição (CTE exibicao), como grupo/marca/SKU/classe:
--   a classificação A/B/C e o resumo continuam calculados sobre a curva inteira.
-- - A versão anterior fica como rpc_relatorio_curva_abc_bkp_20261204, sem acesso pela API.
--   Renomear (em vez de CREATE OR REPLACE) evita duas sobrecargas com o mesmo nome no PostgREST.

ALTER FUNCTION public.rpc_relatorio_curva_abc(uuid, uuid, date, date, text, uuid, numeric, numeric, uuid, uuid, text, text, text, text)
  RENAME TO rpc_relatorio_curva_abc_bkp_20261204;
REVOKE ALL ON FUNCTION public.rpc_relatorio_curva_abc_bkp_20261204(uuid, uuid, date, date, text, uuid, numeric, numeric, uuid, uuid, text, text, text, text)
  FROM PUBLIC, anon, authenticated;

CREATE FUNCTION public.rpc_relatorio_curva_abc(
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
           p.sku, p.descricao, p.marca, p.grupo_id, p.subgrupo_id, p.preco_custo,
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

REVOKE ALL ON FUNCTION public.rpc_relatorio_curva_abc(uuid, uuid, date, date, text, uuid, numeric, numeric, uuid, uuid, text, text, text, text, numeric, numeric)
  FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.rpc_relatorio_curva_abc(uuid, uuid, date, date, text, uuid, numeric, numeric, uuid, uuid, text, text, text, text, numeric, numeric)
  TO authenticated, service_role;

NOTIFY pgrst, 'reload schema';
