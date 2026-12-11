-- Reversão do pacote "Armazenagem de entrada com HU (coletor)" — 09/12/2026.
-- Definições copiadas do QA (pwynobnbftqcqygjtrdk) ANTES de aplicar 20261209170100 e 20261209170200
-- (o destino foi atualizado em 11/12/2026 para a versão de vários pickings, que entrou no QA em 10/12).
-- Ordem: tira as RPCs novas, volta as 5 RPCs antigas, depois tira a base (20261209170000).
-- O campo endereco.tamanho_max_hu só sai no fim e apaga o que foi cadastrado nele.

BEGIN;

-- 1 · RPCs novas
DROP FUNCTION IF EXISTS public.rpc_coletor_armz_hu_conferir_endereco(uuid, text);
DROP FUNCTION IF EXISTS public.rpc_coletor_armazenagem_movimento(uuid);
DROP FUNCTION IF EXISTS public._fn_armz_hu_armazem(uuid);

-- 2 · RPCs antigas (as listas mudaram de retorno: precisam de DROP antes)
DROP FUNCTION IF EXISTS public.rpc_coletor_armazenagem_dashboard(uuid, uuid);
CREATE FUNCTION public.rpc_coletor_armazenagem_dashboard(p_tenant_id uuid, p_empresa_id uuid)
 RETURNS TABLE(documentos_pendentes integer, produtos_pendentes integer, total_a_armazenar numeric, total_armazenado numeric, percentual_concluido numeric)
 LANGUAGE plpgsql
 SET search_path TO 'public'
AS $function$BEGIN

RETURN QUERY
SELECT
    -- 1. Traz o COUNT DISTINCT do ID do Movimento de Entrada (cabeçalho)
    COUNT(DISTINCT mei.movimento_entrada_id)::integer,
    COUNT(DISTINCT t.produto_id)::integer,
    COALESCE(SUM(t.quantidade_requerida), 0),
    COALESCE(SUM(te.quantidade_executada), 0),
    ROUND(
        COALESCE(SUM(te.quantidade_executada), 0)
        / NULLIF(SUM(t.quantidade_requerida), 0) * 100
    , 2)
FROM tarefa t
LEFT JOIN tarefa_execucao te ON te.tarefa_id = t.id
-- 2. Adiciona o JOIN com a tabela de itens
LEFT JOIN movimento_entrada_item mei ON mei.id = t.id_documento_origem
WHERE
    t.tipo_tarefa_id = (
        SELECT id
        FROM tipo_tarefa
        WHERE codigo = 'ENTR-ARMZ'
          AND tenant_id = p_tenant_id
        LIMIT 1
    )
    AND t.tenant_id = p_tenant_id
    AND t.empresa_id = p_empresa_id
    AND t.status IN ('CRIADA', 'EM_ANDAMENTO');

END;$function$;

DROP FUNCTION IF EXISTS public.rpc_coletor_armazenagem_listar_movimentos(uuid, uuid, uuid);
CREATE FUNCTION public.rpc_coletor_armazenagem_listar_movimentos(p_tenant_id uuid, p_empresa_id uuid, p_armazem_id uuid DEFAULT NULL::uuid)
 RETURNS TABLE(movimento_entrada_id uuid, numero_movimento numeric, status_movimento text, created_at timestamp with time zone, box_descricao text, total_itens integer, itens_armazenados integer, itens_pendentes integer, qtd_total_requerida numeric, qtd_total_executada numeric, percentual_concluido numeric, parceiro_nome text, tipo_entrada_id uuid, tipo_entrada text, prioridade text, devolucao boolean, crossdocking boolean, parceiro text, parceiro_busca text, notas text, qtd_documentos integer, placa_veiculo text)
 LANGUAGE plpgsql
 STABLE
 SET search_path TO 'public'
AS $function$
DECLARE
  v_tipo_armz uuid;
BEGIN
  IF p_tenant_id IS NULL THEN
    RAISE EXCEPTION 'tenant_id obrigatório';
  END IF;

  PERFORM public.assert_tenant_access(p_tenant_id);

  SELECT tt.id
    INTO v_tipo_armz
    FROM public.tipo_tarefa tt
   WHERE tt.tenant_id = p_tenant_id
     AND tt.codigo = 'ENTR-ARMZ'
   LIMIT 1;

  IF v_tipo_armz IS NULL THEN
    RETURN;   -- tenant sem tipo de tarefa de armazenagem: lista vazia
  END IF;

  RETURN QUERY
  SELECT
    me.id,
    me.numero_movimento::numeric,
    me.status::text,
    me.created_at::timestamptz,
    b.descricao::text,
    tp.total_itens,
    tp.itens_armz,
    tp.itens_pend,
    tp.qtd_req,
    tp.qtd_exec,
    ROUND(tp.qtd_exec / NULLIF(tp.qtd_req, 0) * 100, 1),
    docs.parceiro::text,
    me.tipo_entrada_id,
    te.descricao::text,
    COALESCE(te.prioridade::text, 'NORMAL'),
    COALESCE(te.devolucao, false),
    COALESCE(me.crossdocking, false),
    docs.parceiro::text,
    docs.parceiro_busca::text,
    docs.notas::text,
    COALESCE(docs.qtd_documentos, 0),
    me.placa_veiculo::text
  FROM public.movimento_entrada me
  LEFT JOIN public.box b
         ON b.id = me.box_id
        AND b.tenant_id = me.tenant_id
  LEFT JOIN public.tipo_entrada te
         ON te.id = me.tipo_entrada_id
        AND te.tenant_id = me.tenant_id
  -- Tarefas de armazenagem: 1 linha agregada por movimento
  CROSS JOIN LATERAL (
    SELECT
      count(t.id) FILTER (WHERE t.status <> 'CANCELADA')::int                                   AS total_itens,
      count(t.id) FILTER (WHERE t.status IN ('CONCLUIDA', 'AUDITADA'))::int                     AS itens_armz,
      count(t.id) FILTER (WHERE t.status IN ('CRIADA', 'ATRIBUIDA', 'EM_ANDAMENTO', 'PAUSADA'))::int AS itens_pend,
      COALESCE(sum(t.quantidade_requerida) FILTER (WHERE t.status <> 'CANCELADA'), 0)::numeric  AS qtd_req,
      COALESCE(sum(t.quantidade_executada) FILTER (WHERE t.status <> 'CANCELADA'), 0)::numeric  AS qtd_exec
    FROM public.movimento_entrada_item mei
    JOIN public.tarefa t
      ON t.id_documento_origem = mei.id
     AND t.tipo_tarefa_id = v_tipo_armz
     AND t.tenant_id = me.tenant_id
    WHERE mei.movimento_entrada_id = me.id
  ) tp
  -- Documentos / parceiros / notas: 1 linha agregada por movimento
  LEFT JOIN LATERAL (
    SELECT
      string_agg(DISTINCT COALESCE(NULLIF(trim(p.nome_fantasia), ''), p.razaosocial), ' / ')       AS parceiro,
      lower(string_agg(DISTINCT concat_ws(' ', p.razaosocial, p.nome_fantasia), ' | '))           AS parceiro_busca,
      string_agg(DISTINCT de.numero_nota::text, ', ')                                              AS notas,
      count(DISTINCT de.id)::int                                                                   AS qtd_documentos
    FROM public.movimento_entrada_documento med
    JOIN public.documento_entrada de
      ON de.id = med.documento_entrada_id
     AND de.tenant_id = me.tenant_id
     AND de.status <> 9
     AND de.excluido_em IS NULL
    LEFT JOIN public.parceiro p
      ON p.id = de.parceiro_id
    WHERE med.movimento_entrada_id = me.id
  ) docs ON true
  WHERE me.tenant_id  = p_tenant_id
    AND me.empresa_id = p_empresa_id
    AND me.status IN ('LIB_ARMAZENAGEM', 'ARMAZENAGEM_PARCIAL', 'LIBERADO', 'EM_CONFERENCIA', 'DIVERGENCIA', 'CONFERIDO')
    AND (p_armazem_id IS NULL OR me.armazem_id = p_armazem_id)
    AND tp.itens_pend > 0
  ORDER BY
    COALESCE(te.prioridade, 'NORMAL'::enum_prioridade_onda),   -- URGENTE > ALTA > NORMAL > BAIXA
    me.created_at;                                              -- mais antigo primeiro (como hoje)
END;
$function$;

-- destino: versão de vários pickings (20261210170100), a que estava no QA em 11/12/2026
CREATE OR REPLACE FUNCTION public.rpc_coletor_armazenagem_destino(p_tenant_id uuid, p_empresa_id uuid, p_armazem_id uuid, p_produto_id uuid, p_tarefa_id uuid DEFAULT NULL::uuid, p_quantidade numeric DEFAULT NULL::numeric)
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE
 SET search_path TO 'public'
AS $function$
DECLARE
  v_produto     record;
  v_requerida   numeric;
  v_executada   numeric;
  v_restante    numeric;
  v_qtd         numeric;
  v_pickings    jsonb;
  v_nao_mapeados jsonb;
  v_tem_picking boolean;
  v_m_id        uuid;
  v_m_desc      text;
  v_m_cabe      numeric;
  v_m_status    text;
  v_pulmao_sld  numeric;
  v_pulmao_end  integer;
  v_pulmao_disp integer;
  v_tem_pulmao  boolean;
  v_permite_outro boolean;
  v_qtd_sem_dest numeric := 0;
  v_qtd_outro   numeric := 0;
  v_destino     text;
  v_motivo      text;
  v_qtd_picking numeric := 0;
  v_qtd_pulmao  numeric := 0;
BEGIN
  PERFORM public.assert_tenant_access(p_tenant_id);
  IF p_tenant_id IS NULL OR p_empresa_id IS NULL OR p_armazem_id IS NULL OR p_produto_id IS NULL THEN
    RETURN jsonb_build_object('sucesso', false, 'codigo', 'PARAMETRO_OBRIGATORIO',
      'mensagem', 'Informe tenant, empresa, armazém e produto.');
  END IF;

  SELECT p.id, p.sku, p.descricao, COALESCE(p.usa_picking, false) AS usa_picking,
         COALESCE(p.varios_pickings, false) AS varios_pickings, COALESCE(p.fator_caixa, 1) AS fator_caixa
    INTO v_produto
  FROM produto p
  WHERE p.id = p_produto_id AND p.tenant_id = p_tenant_id;

  IF NOT FOUND THEN
    RETURN jsonb_build_object('sucesso', false, 'codigo', 'PRODUTO_NAO_ENCONTRADO',
      'mensagem', 'Produto não encontrado.');
  END IF;

  v_permite_outro := v_produto.usa_picking AND v_produto.varios_pickings;

  IF p_tarefa_id IS NOT NULL THEN
    SELECT t.quantidade_requerida,
           COALESCE(t.quantidade_executada, 0),
           GREATEST(t.quantidade_requerida - COALESCE(t.quantidade_executada, 0), 0)
      INTO v_requerida, v_executada, v_restante
    FROM tarefa t
    WHERE t.id = p_tarefa_id AND t.tenant_id = p_tenant_id AND t.produto_id = p_produto_id;

    IF NOT FOUND THEN
      RETURN jsonb_build_object('sucesso', false, 'codigo', 'TAREFA_NAO_ENCONTRADA',
        'mensagem', 'Tarefa de armazenagem não encontrada para este produto.');
    END IF;
  END IF;

  v_qtd := COALESCE(p_quantidade, v_restante, 0);

  -- Pickings mapeados do produto neste armazém (um por endereço), com saldo do produto
  WITH pp AS (
    SELECT DISTINCT ON (pp0.endereco_id) pp0.endereco_id, pp0.est_minimo, pp0.est_maximo, pp0.tipo_picking
    FROM picking_produto pp0
    WHERE pp0.tenant_id  = p_tenant_id
      AND pp0.armazem_id = p_armazem_id
      AND pp0.produto_id = p_produto_id
      AND pp0.ativo      = true
      AND (pp0.empresa_id IS NULL OR pp0.empresa_id = p_empresa_id)
    ORDER BY pp0.endereco_id, (pp0.empresa_id = p_empresa_id) DESC NULLS LAST
  ),
  linhas AS (
    SELECT pp.endereco_id, e.descricao, e.situacao::text AS situacao, e.rua, e.predio, e.nivel, e.apto,
           pp.tipo_picking::text AS tipo_picking,
           s.saldo,
           COALESCE(pp.est_minimo, 0) AS est_minimo,
           NULLIF(pp.est_maximo, 0)   AS est_maximo,
           CASE WHEN COALESCE(pp.est_maximo, 0) > 0 THEN GREATEST(pp.est_maximo - s.saldo, 0) END AS cabe,
           CASE
             WHEN COALESCE(pp.est_maximo, 0) <= 0     THEN 'SEM_LIMITE'
             WHEN s.saldo > pp.est_maximo              THEN 'ACIMA_MAXIMO'
             WHEN s.saldo = pp.est_maximo              THEN 'CHEIO'
             WHEN s.saldo < COALESCE(pp.est_minimo, 0) THEN 'ABAIXO_MINIMO'
             ELSE 'NORMAL'
           END AS status
    FROM pp
    JOIN endereco e ON e.id = pp.endereco_id AND e.tenant_id = p_tenant_id
    CROSS JOIN LATERAL (
      SELECT COALESCE(SUM(eg.quantidade_disponivel), 0) AS saldo
      FROM estoque_geral eg
      WHERE eg.tenant_id   = p_tenant_id
        AND eg.empresa_id  = p_empresa_id
        AND eg.produto_id  = p_produto_id
        AND eg.endereco_id = pp.endereco_id
    ) s
  )
  SELECT COALESCE(jsonb_agg(jsonb_build_object(
           'endereco_id', endereco_id, 'endereco', descricao, 'situacao', situacao,
           'saldo', saldo, 'est_minimo', est_minimo, 'est_maximo', est_maximo,
           'cabe', cabe, 'status', status, 'mapeado', true, 'tipo_picking', tipo_picking)
         ORDER BY rua, predio, nivel, apto), '[]'::jsonb)
    INTO v_pickings
  FROM linhas;

  v_tem_picking := jsonb_array_length(v_pickings) > 0;

  -- Melhor picking mapeado para receber: endereço utilizável; sem limite primeiro, depois quem cabe mais
  SELECT x.endereco_id, x.endereco, x.cabe, x.status
    INTO v_m_id, v_m_desc, v_m_cabe, v_m_status
  FROM jsonb_to_recordset(v_pickings)
       AS x(endereco_id uuid, endereco text, situacao text, cabe numeric, status text)
  WHERE x.situacao IN ('LIVRE', 'OCUPADO')
  ORDER BY (x.cabe IS NULL) DESC, x.cabe DESC NULLS LAST
  LIMIT 1;

  -- Vários pickings: endereços de picking com saldo do produto que ainda não são picking dele
  -- (candidatos naturais para cadastrar; só orientação, até 10)
  IF v_permite_outro THEN
    SELECT COALESCE(jsonb_agg(jsonb_build_object(
             'endereco_id', n.endereco_id, 'endereco', n.descricao, 'situacao', n.situacao,
             'saldo', n.saldo, 'est_minimo', NULL, 'est_maximo', NULL,
             'cabe', NULL, 'status', 'NAO_MAPEADO', 'mapeado', false, 'tipo_picking', NULL)
           ORDER BY n.rua, n.predio, n.nivel, n.apto), '[]'::jsonb)
      INTO v_nao_mapeados
    FROM (
      SELECT e.id AS endereco_id, e.descricao, e.situacao::text AS situacao, e.rua, e.predio, e.nivel, e.apto,
             SUM(eg.quantidade_disponivel) AS saldo
      FROM estoque_geral eg
      JOIN endereco e ON e.id = eg.endereco_id AND e.tenant_id = p_tenant_id
      WHERE eg.tenant_id    = p_tenant_id
        AND eg.empresa_id   = p_empresa_id
        AND eg.produto_id   = p_produto_id
        AND e.armazem_id    = p_armazem_id
        AND e.tipo_endereco = 'PICKING'
        AND e.ativo         = true
        AND NOT EXISTS (
          SELECT 1 FROM picking_produto pp
          WHERE pp.tenant_id   = p_tenant_id
            AND pp.produto_id  = p_produto_id
            AND pp.endereco_id = e.id
            AND pp.ativo       = true)
        AND NOT EXISTS (
          SELECT 1 FROM armazem_config ac
          WHERE ac.tenant_id = p_tenant_id
            AND ac.endereco_cancelamento_id = e.id)
      GROUP BY e.id, e.descricao, e.situacao, e.rua, e.predio, e.nivel, e.apto
      HAVING SUM(eg.quantidade_disponivel) > 0
      ORDER BY e.rua, e.predio, e.nivel, e.apto
      LIMIT 10
    ) n;
    v_pickings := v_pickings || v_nao_mapeados;
  END IF;

  -- Pulmão: saldo do produto em endereços de pulmão deste armazém
  SELECT COALESCE(SUM(eg.quantidade_disponivel), 0),
         COUNT(DISTINCT eg.endereco_id) FILTER (WHERE eg.quantidade_disponivel > 0)
    INTO v_pulmao_sld, v_pulmao_end
  FROM estoque_geral eg
  JOIN endereco e ON e.id = eg.endereco_id AND e.tenant_id = p_tenant_id
  WHERE eg.tenant_id    = p_tenant_id
    AND eg.empresa_id   = p_empresa_id
    AND eg.produto_id   = p_produto_id
    AND e.armazem_id    = p_armazem_id
    AND e.tipo_endereco = 'PULMAO';

  -- O armazém tem endereço de pulmão utilizável? (ativo, livre ou ocupado, em setor PULMAO)
  SELECT COUNT(*) INTO v_pulmao_disp
  FROM endereco e
  JOIN setor s ON s.id = e.setor_id AND s.tenant_id = p_tenant_id
  WHERE e.tenant_id     = p_tenant_id
    AND e.armazem_id    = p_armazem_id
    AND e.tipo_endereco = 'PULMAO'
    AND e.ativo         = true
    AND e.situacao IN ('LIVRE', 'OCUPADO')
    AND s.tipo          = 'PULMAO';
  v_tem_pulmao := v_pulmao_disp > 0;

  -- Recomendação
  IF NOT v_produto.usa_picking THEN
    IF v_tem_pulmao THEN
      v_destino := 'PULMAO';  v_qtd_pulmao := v_qtd;
      v_motivo  := 'Produto não usa picking.';
    ELSE
      v_destino := 'SEM_DESTINO';  v_qtd_sem_dest := v_qtd;
      v_motivo  := 'Produto não usa picking e o armazém não tem endereço de pulmão. Registre uma ocorrência.';
    END IF;
  ELSIF v_m_id IS NULL THEN
    IF v_tem_picking THEN
      IF v_tem_pulmao THEN
        v_destino := 'PULMAO';  v_qtd_pulmao := v_qtd;
        v_motivo  := 'Picking do produto bloqueado.';
      ELSIF v_permite_outro THEN
        v_destino := 'OUTRO_PICKING';  v_qtd_outro := v_qtd;
        v_motivo  := 'Picking do produto bloqueado. Este produto aceita vários pickings: bipe outro endereço de picking.';
      ELSE
        v_destino := 'SEM_DESTINO';  v_qtd_sem_dest := v_qtd;
        v_motivo  := 'Picking do produto bloqueado e o armazém não tem endereço de pulmão. Registre uma ocorrência.';
      END IF;
    ELSE
      v_destino := 'SEM_PICKING';
      IF v_tem_pulmao THEN
        v_qtd_pulmao := v_qtd;
        v_motivo  := 'Produto sem picking cadastrado.';
      ELSE
        v_motivo  := 'Produto sem picking cadastrado. Bipe um endereço de picking para cadastrá-lo.';
      END IF;
    END IF;
  ELSIF v_m_cabe IS NULL OR v_m_cabe >= v_qtd THEN
    v_destino := 'PICKING';  v_qtd_picking := v_qtd;
    v_motivo  := CASE WHEN v_m_cabe IS NULL
                   THEN 'Picking sem máximo configurado.'
                   ELSE 'Cabe tudo no picking.' END;
  ELSIF v_m_cabe > 0 THEN
    v_qtd_picking := v_m_cabe;
    IF v_tem_pulmao THEN
      v_destino := 'DIVIDIR';
      v_qtd_pulmao := v_qtd - v_m_cabe;
      v_motivo  := 'Picking tem espaço só para parte. O restante vai para o pulmão.';
    ELSIF v_permite_outro THEN
      v_destino := 'PICKING';
      v_qtd_outro := v_qtd - v_m_cabe;
      v_motivo  := 'Picking tem espaço só para parte. O restante vai para outro endereço de picking deste produto.';
    ELSE
      v_destino := 'PICKING';
      v_qtd_sem_dest := v_qtd - v_m_cabe;
      v_motivo  := 'Picking tem espaço só para parte e o armazém não tem pulmão. Registre uma ocorrência para o restante.';
    END IF;
  ELSE
    IF v_tem_pulmao THEN
      v_destino := 'PULMAO';  v_qtd_pulmao := v_qtd;
      v_motivo  := CASE v_m_status WHEN 'ACIMA_MAXIMO' THEN 'Picking acima do máximo.' ELSE 'Picking cheio.' END;
    ELSIF v_permite_outro THEN
      v_destino := 'OUTRO_PICKING';  v_qtd_outro := v_qtd;
      v_motivo  := CASE v_m_status WHEN 'ACIMA_MAXIMO' THEN 'Picking acima do máximo' ELSE 'Picking cheio' END
                   || '. Este produto aceita vários pickings: bipe outro endereço de picking.';
    ELSE
      v_destino := 'SEM_DESTINO';  v_qtd_sem_dest := v_qtd;
      v_motivo  := CASE v_m_status WHEN 'ACIMA_MAXIMO' THEN 'Picking acima do máximo' ELSE 'Picking cheio' END
                   || ' e o armazém não tem endereço de pulmão. Registre uma ocorrência.';
    END IF;
  END IF;

  RETURN jsonb_build_object(
    'sucesso', true,
    'produto', jsonb_build_object(
      'produto_id', v_produto.id, 'sku', v_produto.sku, 'descricao', v_produto.descricao,
      'usa_picking', v_produto.usa_picking, 'varios_pickings', v_produto.varios_pickings,
      'permite_outro_picking', v_permite_outro,
      'fator_caixa', v_produto.fator_caixa),
    'tarefa', CASE WHEN p_tarefa_id IS NULL THEN NULL ELSE jsonb_build_object(
      'tarefa_id', p_tarefa_id, 'requerida', v_requerida,
      'executada', v_executada, 'restante', v_restante) END,
    'quantidade', v_qtd,
    'pickings', v_pickings,
    'pulmao', jsonb_build_object('saldo', v_pulmao_sld, 'enderecos', v_pulmao_end,
                                 'habilitado', v_tem_pulmao, 'enderecos_disponiveis', v_pulmao_disp),
    'recomendacao', jsonb_build_object(
      'destino', v_destino,
      'endereco_id', CASE WHEN v_destino IN ('PICKING', 'DIVIDIR') THEN v_m_id END,
      'endereco', CASE WHEN v_destino IN ('PICKING', 'DIVIDIR') THEN v_m_desc END,
      'quantidade_picking', v_qtd_picking,
      'quantidade_pulmao', v_qtd_pulmao,
      'quantidade_sem_destino', v_qtd_sem_dest,
      'quantidade_outro_picking', v_qtd_outro,
      'motivo', v_motivo)
  );
END;
$function$;

CREATE OR REPLACE FUNCTION public.rpc_coletor_armazenar_hu(p_hu_id uuid, p_endereco_destino_id uuid, p_picking_tipo enum_tipo_picking DEFAULT NULL::enum_tipo_picking, p_picking_est_minimo numeric DEFAULT NULL::numeric, p_picking_est_maximo numeric DEFAULT NULL::numeric)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
DECLARE v_ctx jsonb; v_tenant uuid; v_usuario uuid; v_hu record; v_end record; v_i record; v_r jsonb;
        v_n int := 0; v_picking boolean; v_hu_estoque uuid; v_novo text; v_itens jsonb := '[]'::jsonb;
BEGIN
  v_ctx := public._fn_hu_contexto(ARRAY['coletor.armazenagem:EXECUTE']);
  IF NOT (v_ctx->>'sucesso')::boolean THEN RETURN v_ctx; END IF;
  v_tenant := (v_ctx->>'tenant_id')::uuid; v_usuario := (v_ctx->>'usuario_id')::uuid;

  SELECT h.* INTO v_hu FROM public.hu h WHERE h.id = p_hu_id AND h.tenant_id = v_tenant AND h.id <> public.hu_padrao() FOR UPDATE;
  IF NOT FOUND THEN RETURN jsonb_build_object('sucesso', false, 'codigo', 'NAO_ENCONTRADO', 'mensagem', 'HU não encontrada.'); END IF;
  IF v_hu.status NOT IN ('ABERTA', 'FECHADA') THEN
    RETURN jsonb_build_object('sucesso', false, 'codigo', 'HU_JA_ARMAZENADA',
      'mensagem', format('A HU %s já está %s.', v_hu.codigo_hu, lower(v_hu.status::text)));
  END IF;

  SELECT e.id, e.descricao, e.tipo_endereco, e.armazem_id INTO v_end
    FROM public.endereco e WHERE e.id = p_endereco_destino_id AND e.tenant_id = v_tenant;
  IF NOT FOUND THEN
    RETURN jsonb_build_object('sucesso', false, 'codigo', 'ENDERECO_NAO_ENCONTRADO', 'mensagem', 'Endereço destino não encontrado.');
  END IF;
  IF v_hu.armazem_id IS NOT NULL AND v_end.armazem_id IS DISTINCT FROM v_hu.armazem_id THEN
    RETURN jsonb_build_object('sucesso', false, 'codigo', 'HU_OUTRO_ARMAZEM',
      'mensagem', format('O endereço %s é de outro armazém.', v_end.descricao));
  END IF;
  v_picking := v_end.tipo_endereco = 'PICKING';
  v_hu_estoque := CASE WHEN v_picking THEN public.hu_padrao() ELSE v_hu.id END;

  IF NOT EXISTS (SELECT 1 FROM public.hu_item WHERE hu_id = v_hu.id) THEN
    RETURN jsonb_build_object('sucesso', false, 'codigo', 'HU_VAZIA', 'mensagem', 'A HU está vazia.');
  END IF;
  IF EXISTS (SELECT 1 FROM public._fn_hu_itens_armazenagem(v_tenant, v_hu.id) i
              WHERE i.tarefa_armz_id IS NULL OR i.armz_restante < i.quantidade) THEN
    RETURN jsonb_build_object('sucesso', false, 'codigo', 'HU_ITEM_NAO_LIBERADO',
      'mensagem', 'Há item da HU ainda não liberado para armazenagem. Finalize a conferência e libere a armazenagem.');
  END IF;

  IF v_hu.status = 'ABERTA' THEN
    UPDATE public.hu SET status = 'FECHADA', fechada_em = now(), updated_by = v_usuario WHERE id = v_hu.id;
    PERFORM public._fn_hu_evento(v_tenant, v_hu.id, 'FECHADA', 'ABERTA', 'FECHADA', v_usuario, 'Fechada na armazenagem');
  END IF;

  PERFORM set_config('logitrack.hu_armazenando', v_hu.id::text, true);
  FOR v_i IN SELECT * FROM public._fn_hu_itens_armazenagem(v_tenant, v_hu.id) LOOP
    v_r := public.finalizar_armazenagem(v_tenant, v_i.tarefa_armz_id, v_i.movimento_entrada_id, v_usuario,
             v_i.quantidade, p_endereco_destino_id, v_i.lote, v_i.validade, v_i.fabricacao, v_hu_estoque,
             p_picking_tipo, p_picking_est_minimo, p_picking_est_maximo);
    IF NOT COALESCE((v_r->>'sucesso')::boolean, false) THEN
      PERFORM set_config('logitrack.hu_armazenando', '', true);
      RAISE EXCEPTION '%', json_build_object('codigo', COALESCE(v_r->>'codigo', 'ERRO'),
        'mensagem', format('%s: %s', v_i.sku, COALESCE(v_r->>'mensagem', 'não foi possível armazenar.')),
        'dados', v_r->'dados')::text USING ERRCODE = 'P0001';
    END IF;
    v_n := v_n + 1;
    v_itens := v_itens || jsonb_build_object('sku', v_i.sku, 'quantidade', v_i.quantidade, 'lote', v_i.lote);
  END LOOP;
  PERFORM set_config('logitrack.hu_armazenando', '', true);

  v_novo := CASE WHEN v_picking THEN 'DESMONTADA' ELSE 'ARMAZENADA' END;
  UPDATE public.hu SET status = v_novo::enum_status_hu, endereco_id = p_endereco_destino_id,
         armazem_id = COALESCE(armazem_id, v_end.armazem_id), updated_by = v_usuario,
         encerrada_em = CASE WHEN v_picking THEN now() ELSE encerrada_em END
   WHERE id = v_hu.id;
  PERFORM public._fn_hu_evento(v_tenant, v_hu.id, v_novo, 'FECHADA', v_novo, v_usuario,
    CASE WHEN v_picking THEN 'Armazenada em picking: o estoque fica sem HU' END,
    jsonb_build_object('endereco_id', p_endereco_destino_id, 'endereco', v_end.descricao, 'itens', v_itens));

  RETURN jsonb_build_object('sucesso', true, 'status', v_novo, 'endereco', v_end.descricao, 'itens', v_n,
    'resultado', v_r->>'resultado',
    'mensagem', CASE WHEN v_picking
      THEN format('HU %s armazenada no picking %s (%s item(ns)); a HU foi desmontada.', v_hu.codigo_hu, v_end.descricao, v_n)
      ELSE format('HU %s armazenada em %s (%s item(ns)).', v_hu.codigo_hu, v_end.descricao, v_n) END);
END $function$;

CREATE OR REPLACE FUNCTION public.rpc_coletor_hu_armazenagem(p_codigo_hu text)
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
DECLARE v_ctx jsonb; v_tenant uuid; v_hu record; v_itens jsonb; v_pend int; v_end text;
BEGIN
  v_ctx := public._fn_hu_contexto(ARRAY['coletor.armazenagem:EXECUTE','coletor.armazenagem:READ']);
  IF NOT (v_ctx->>'sucesso')::boolean THEN RETURN v_ctx; END IF;
  v_tenant := (v_ctx->>'tenant_id')::uuid;
  SELECT h.* INTO v_hu FROM public.hu h
   WHERE h.tenant_id = v_tenant AND h.codigo_hu = public._fn_hu_normalizar_codigo(p_codigo_hu) AND h.id <> public.hu_padrao();
  IF NOT FOUND THEN
    RETURN jsonb_build_object('sucesso', false, 'codigo', 'NAO_ENCONTRADO', 'mensagem', 'HU não encontrada: ' || p_codigo_hu);
  END IF;
  SELECT e.descricao INTO v_end FROM public.endereco e WHERE e.id = v_hu.endereco_id;
  SELECT COALESCE(jsonb_agg(jsonb_build_object('hu_item_id', i.hu_item_id, 'produto_id', i.produto_id, 'sku', i.sku,
           'descricao', i.descricao, 'quantidade', i.quantidade, 'lote', i.lote, 'validade', i.validade,
           'liberado', i.tarefa_armz_id IS NOT NULL AND i.armz_restante >= i.quantidade)), '[]'::jsonb),
         count(*) FILTER (WHERE i.tarefa_armz_id IS NULL OR i.armz_restante < i.quantidade)
    INTO v_itens, v_pend
  FROM public._fn_hu_itens_armazenagem(v_tenant, v_hu.id) i;

  RETURN jsonb_build_object('sucesso', true,
    'hu', jsonb_build_object('hu_id', v_hu.id, 'codigo_hu', v_hu.codigo_hu, 'tipo_hu', v_hu.tipo_hu,
                             'tamanho', v_hu.tamanho, 'status', v_hu.status, 'endereco', v_end),
    'itens', v_itens,
    'pode_armazenar', v_hu.status IN ('ABERTA','FECHADA') AND jsonb_array_length(v_itens) > 0 AND v_pend = 0,
    'motivo', CASE
      WHEN v_hu.status NOT IN ('ABERTA','FECHADA') THEN format('A HU já está %s%s.', lower(v_hu.status::text),
             CASE WHEN v_end IS NOT NULL THEN ' em ' || v_end ELSE '' END)
      WHEN jsonb_array_length(v_itens) = 0 THEN 'A HU está vazia.'
      WHEN v_pend > 0 THEN format('%s item(ns) da HU ainda não foram liberados para armazenagem.', v_pend)
    END);
END $function$;

-- Grants como estavam antes
REVOKE ALL ON FUNCTION public.rpc_coletor_armazenagem_dashboard(uuid, uuid) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.rpc_coletor_armazenagem_listar_movimentos(uuid, uuid, uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.rpc_coletor_armazenagem_dashboard(uuid, uuid) TO authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.rpc_coletor_armazenagem_listar_movimentos(uuid, uuid, uuid) TO authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.rpc_coletor_armazenagem_destino(uuid, uuid, uuid, uuid, uuid, numeric) TO authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.rpc_coletor_armazenar_hu(uuid, uuid, enum_tipo_picking, numeric, numeric) TO authenticated;
GRANT EXECUTE ON FUNCTION public.rpc_coletor_hu_armazenagem(text) TO authenticated;

-- 3 · Base (20261209170000)
DROP FUNCTION IF EXISTS public._fn_armz_hu_picking(uuid, uuid, uuid);
DROP FUNCTION IF EXISTS public._fn_armz_reservar(uuid, uuid, uuid, uuid);
DROP FUNCTION IF EXISTS public._fn_armz_pulmao_avaliar(uuid, uuid, uuid, uuid);
DROP FUNCTION IF EXISTS public._fn_armz_sugerir_pulmao(uuid, uuid, uuid, uuid, integer);
DROP FUNCTION IF EXISTS public._fn_armz_pulmao_candidatos(uuid, uuid, uuid, uuid, uuid);
DROP FUNCTION IF EXISTS public._fn_armz_hu_perfil(uuid, uuid);
DROP FUNCTION IF EXISTS public._fn_armz_qtd_em_hu(uuid, uuid);
DROP TABLE IF EXISTS public.armz_reserva_endereco;
ALTER TABLE public.endereco DROP COLUMN IF EXISTS tamanho_max_hu;

COMMIT;
