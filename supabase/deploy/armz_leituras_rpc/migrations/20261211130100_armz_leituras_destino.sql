-- Leituras da armazenagem pelo banco (plano de 11/12/2026) · parte 2: destino ampliado.
-- Parte da versão do QA em 11/12/2026 (vários pickings de 10/12 + HU de 09/12) e só ACRESCENTA campos:
--   produto.eans            [{ean, fator, embalagem}] das embalagens ativas com EAN (a tela confere o EAN bipado)
--   tarefa.movimento_entrada_id e tarefa.documentos [{id, numero_nf, status, cancelado}] com todas as NFs
-- Assim as telas Conferir produto e Armazenar não leem produto_embalagem, tarefa, movimento_entrada_item
-- nem movimento_entrada_documento direto.

CREATE OR REPLACE FUNCTION public.rpc_coletor_armazenagem_destino(p_tenant_id uuid, p_empresa_id uuid, p_armazem_id uuid, p_produto_id uuid, p_tarefa_id uuid DEFAULT NULL::uuid, p_quantidade numeric DEFAULT NULL::numeric)
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
DECLARE
  v_produto     record;
  v_requerida   numeric;
  v_executada   numeric;
  v_restante    numeric;
  v_em_hu       numeric := 0;
  v_mei         uuid;
  v_pul_id      uuid;
  v_pul_end     text;
  v_pul_motivo  text;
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
  v_eans        jsonb;
  v_mov         uuid;
  v_docs        jsonb := '[]'::jsonb;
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

  -- EANs das embalagens ativas (a tela confere o EAN bipado e guarda no aparelho para usar sem sinal)
  SELECT COALESCE(jsonb_agg(jsonb_build_object('ean', upper(trim(pe.ean)), 'fator', COALESCE(NULLIF(pe.fator, 0), 1),
                                               'embalagem', pe.embalagem)
                            ORDER BY COALESCE(pe.fator, 1), pe.ean), '[]'::jsonb)
    INTO v_eans
  FROM produto_embalagem pe
  WHERE pe.tenant_id = p_tenant_id
    AND pe.produto_id = p_produto_id
    AND COALESCE(pe.ativo, true)
    AND NULLIF(trim(pe.ean), '') IS NOT NULL;

  IF p_tarefa_id IS NOT NULL THEN
    SELECT t.quantidade_requerida,
           COALESCE(t.quantidade_executada, 0),
           GREATEST(t.quantidade_requerida - COALESCE(t.quantidade_executada, 0), 0),
           t.id_documento_origem
      INTO v_requerida, v_executada, v_restante, v_mei
    FROM tarefa t
    WHERE t.id = p_tarefa_id AND t.tenant_id = p_tenant_id AND t.produto_id = p_produto_id;

    IF NOT FOUND THEN
      RETURN jsonb_build_object('sucesso', false, 'codigo', 'TAREFA_NAO_ENCONTRADA',
        'mensagem', 'Tarefa de armazenagem não encontrada para este produto.');
    END IF;
    -- Armazenagem com HU (09/12/2026): a quantidade em HU Aberta/Fechada vai com a HU;
    -- o destino aqui é só do que está solto
    v_em_hu := public._fn_armz_qtd_em_hu(p_tenant_id, v_mei);
    v_restante := GREATEST(v_restante - v_em_hu, 0);

    -- Movimento da tarefa e todas as NFs dele (a tela vigia o cancelamento de qualquer uma)
    SELECT mei.movimento_entrada_id INTO v_mov
      FROM movimento_entrada_item mei
     WHERE mei.id = v_mei AND mei.tenant_id = p_tenant_id;
    IF v_mov IS NOT NULL THEN
      SELECT COALESCE(jsonb_agg(jsonb_build_object('id', de.id, 'numero_nf', de.numero_nota, 'status', de.status,
                                                   'cancelado', de.status IN (8, 9))
                                ORDER BY de.numero_nota), '[]'::jsonb)
        INTO v_docs
      FROM movimento_entrada_documento med
      JOIN documento_entrada de ON de.id = med.documento_entrada_id AND de.tenant_id = med.tenant_id
      WHERE med.movimento_entrada_id = v_mov AND med.tenant_id = p_tenant_id;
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

  -- Pulmão indicado para a parte solta que vai para o pulmão (mesma regra da HU, sem tamanho de HU)
  IF v_qtd_pulmao > 0 THEN
    SELECT s.endereco_id, s.endereco, s.motivo INTO v_pul_id, v_pul_end, v_pul_motivo
      FROM public._fn_armz_sugerir_pulmao(p_tenant_id, p_armazem_id, NULL, p_produto_id, 1) s;
  END IF;

  RETURN jsonb_build_object(
    'sucesso', true,
    'produto', jsonb_build_object(
      'produto_id', v_produto.id, 'sku', v_produto.sku, 'descricao', v_produto.descricao,
      'usa_picking', v_produto.usa_picking, 'varios_pickings', v_produto.varios_pickings,
      'permite_outro_picking', v_permite_outro,
      'fator_caixa', v_produto.fator_caixa,
      'eans', v_eans),
    'tarefa', CASE WHEN p_tarefa_id IS NULL THEN NULL ELSE jsonb_build_object(
      'tarefa_id', p_tarefa_id, 'requerida', v_requerida,
      'executada', v_executada, 'restante', v_restante, 'em_hu', v_em_hu,
      'movimento_entrada_id', v_mov, 'documentos', v_docs) END,
    'quantidade', v_qtd,
    'pickings', v_pickings,
    'pulmao', jsonb_build_object('saldo', v_pulmao_sld, 'enderecos', v_pulmao_end,
                                 'habilitado', v_tem_pulmao, 'enderecos_disponiveis', v_pulmao_disp,
                                 'sugerido', CASE WHEN v_pul_id IS NOT NULL THEN jsonb_build_object(
                                   'endereco_id', v_pul_id, 'endereco', v_pul_end, 'motivo', v_pul_motivo) END),
    'recomendacao', jsonb_build_object(
      'destino', v_destino,
      'endereco_id', CASE WHEN v_destino IN ('PICKING', 'DIVIDIR') THEN v_m_id END,
      'endereco', CASE WHEN v_destino IN ('PICKING', 'DIVIDIR') THEN v_m_desc END,
      'quantidade_picking', v_qtd_picking,
      'quantidade_pulmao', v_qtd_pulmao,
      'quantidade_sem_destino', v_qtd_sem_dest,
      'quantidade_outro_picking', v_qtd_outro,
      'pulmao_endereco_id', v_pul_id,
      'pulmao_endereco', v_pul_end,
      'motivo', v_motivo)
  );
END;
$function$;
