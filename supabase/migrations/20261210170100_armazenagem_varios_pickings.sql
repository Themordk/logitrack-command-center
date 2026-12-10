-- Armazenagem com vários pickings (10/12/2026) · parte 2 de 2: regras
-- Release armazenagem_varios_pickings. Reversão: supabase/rollback/20261210_armazenagem_varios_pickings_reverter.sql
--
-- Produto com usa_picking + varios_pickings pode ser armazenado (entrada e cancelamento) num endereço
-- de picking diferente do mapeado. Se o endereço ainda não é picking do produto, o operador informa
-- tipo, mínimo e máximo e o endereço vira mais um picking do produto (picking_produto), como já acontece
-- no primeiro picking. Antes, o produto ficava no endereço sem mapeamento (sem mínimo/máximo e fora do
-- abastecimento).
--
-- 1. _fn_armz_destino_picking (nova, interna): regra única de picking das duas armazenagens.
--    - picking fixo (sem vários pickings) continua igual: PICKING_ENDERECO_DIVERGENTE / PICKING_FIXO_INVALIDO;
--    - endereço sem mapeamento: PICKING_NAO_CADASTRADO (com dados.adicional, pickings_existentes e
--      tipos_disponiveis) até a tela mandar tipo, mínimo e máximo;
--    - antes de cadastrar confere mínimo/máximo (PICKING_PARAMETROS_INVALIDOS), tipo
--      (PICKING_TIPO_JA_MAPEADO, só produto sem vários pickings), mistura de produtos no endereço quando o
--      armazém não permite (PICKING_ENDERECO_OUTRO_PRODUTO / ENDERECO_COM_OUTRO_PRODUTO) e se a quantidade
--      cabe no máximo informado (CAPACIDADE_EXCEDIDA com dados.picking_novo = true; nada é cadastrado);
--    - mapeamento inativo do produto no endereço é reativado em vez de inserir outro;
--    - repetir o tipo grava picking_adicional = true (ver parte 1).
-- 2. finalizar_armazenagem e finalizar_armazenagem_cancelamento usam a função acima. A regra de
--    picking passou para depois da validação de quantidade, para não cadastrar picking quando a
--    armazenagem vai ser recusada. O restante do corpo é o de produção em 10/12/2026.
-- 3. rpc_coletor_armazenagem_destino (painel "Para onde vai"):
--    - produto.permite_outro_picking (usa_picking e varios_pickings);
--    - pickings[] ganha mapeado e tipo_picking; com vários pickings, lista também endereços de picking
--      com saldo do produto que ainda não são picking dele (status NAO_MAPEADO, até 10; fora o endereço
--      de cancelamento);
--    - sem pulmão e sem espaço no picking, recomenda OUTRO_PICKING em vez de SEM_DESTINO;
--      com espaço só para parte, a sobra vai para outro picking (quantidade_outro_picking) e não fica
--      sem destino. Com pulmão, a recomendação continua a mesma (pulmão).
--
-- As versões anteriores ficam como *_bkp_20261210, sem acesso pela API (mesmo padrão das releases anteriores).

-- =====================================================================
-- 0. Guarda as versões de produção
-- =====================================================================
ALTER FUNCTION public.finalizar_armazenagem(uuid, uuid, uuid, uuid, numeric, uuid, text, date, date, uuid, enum_tipo_picking, numeric, numeric)
  RENAME TO finalizar_armazenagem_bkp_20261210;
REVOKE ALL ON FUNCTION public.finalizar_armazenagem_bkp_20261210(uuid, uuid, uuid, uuid, numeric, uuid, text, date, date, uuid, enum_tipo_picking, numeric, numeric)
  FROM PUBLIC, anon, authenticated;

ALTER FUNCTION public.finalizar_armazenagem_cancelamento(uuid, uuid, uuid, numeric, uuid, enum_tipo_picking, numeric, numeric)
  RENAME TO finalizar_armazenagem_cancelamento_bkp_20261210;
REVOKE ALL ON FUNCTION public.finalizar_armazenagem_cancelamento_bkp_20261210(uuid, uuid, uuid, numeric, uuid, enum_tipo_picking, numeric, numeric)
  FROM PUBLIC, anon, authenticated;

ALTER FUNCTION public.rpc_coletor_armazenagem_destino(uuid, uuid, uuid, uuid, uuid, numeric)
  RENAME TO rpc_coletor_armazenagem_destino_bkp_20261210;
REVOKE ALL ON FUNCTION public.rpc_coletor_armazenagem_destino_bkp_20261210(uuid, uuid, uuid, uuid, uuid, numeric)
  FROM PUBLIC, anon, authenticated;

-- =====================================================================
-- 1. Regra de picking do destino (interna)
-- =====================================================================
CREATE FUNCTION public._fn_armz_destino_picking(
  p_tenant_id    uuid,
  p_empresa_id   uuid,
  p_armazem_id   uuid,
  p_produto_id   uuid,
  p_endereco_id  uuid,
  p_quantidade   numeric,
  p_picking_tipo enum_tipo_picking DEFAULT NULL::enum_tipo_picking,
  p_est_minimo   numeric DEFAULT NULL::numeric,
  p_est_maximo   numeric DEFAULT NULL::numeric
)
 RETURNS jsonb
 LANGUAGE plpgsql
 SET search_path TO 'public'
AS $function$
DECLARE
  v_usa_picking     boolean;
  v_varios_pickings boolean;
  v_mapeado         boolean;
  v_outro_desc      text;
  v_existentes      jsonb;
  v_tipos_livres    text[];
  v_mistura_sku     boolean;
  v_outro_sku       text;
  v_outro_produto   text;
  v_inativo_id      uuid;
  v_adicional       boolean := false;
  v_registrado      boolean := false;
  v_maximo          numeric;
  v_saldo           numeric;
  v_livre           numeric;
BEGIN
  SELECT COALESCE(p.usa_picking, false), COALESCE(p.varios_pickings, false)
    INTO v_usa_picking, v_varios_pickings
  FROM produto p
  WHERE p.id = p_produto_id AND p.tenant_id = p_tenant_id;

  v_usa_picking     := COALESCE(v_usa_picking, false);
  v_varios_pickings := COALESCE(v_varios_pickings, false);

  SELECT EXISTS (
    SELECT 1 FROM picking_produto pp
    WHERE pp.tenant_id   = p_tenant_id
      AND pp.produto_id  = p_produto_id
      AND pp.endereco_id = p_endereco_id
      AND pp.ativo       = true
  ) INTO v_mapeado;

  -- 1. Endereço ainda não é picking deste produto
  IF NOT v_mapeado AND v_usa_picking THEN

    SELECT e.descricao INTO v_outro_desc
    FROM picking_produto pp
    JOIN endereco e ON e.id = pp.endereco_id
    WHERE pp.tenant_id  = p_tenant_id
      AND pp.armazem_id = p_armazem_id
      AND pp.produto_id = p_produto_id
      AND pp.ativo      = true
    ORDER BY e.descricao
    LIMIT 1;

    -- Picking fixo: só o endereço já cadastrado
    IF v_outro_desc IS NOT NULL AND NOT v_varios_pickings THEN
      RETURN jsonb_build_object('sucesso', false, 'codigo', 'PICKING_ENDERECO_DIVERGENTE',
        'mensagem', format('Este produto já possui picking cadastrado no endereço %s. Armazene no endereço correto ou utilize um endereço de pulmão.', v_outro_desc),
        'dados', jsonb_build_object('endereco_picking_cadastrado', v_outro_desc));
    END IF;

    -- Mapeamento inativo deste produto neste endereço: reativa em vez de inserir outro
    SELECT pp.id INTO v_inativo_id
    FROM picking_produto pp
    WHERE pp.tenant_id   = p_tenant_id
      AND pp.armazem_id  = p_armazem_id
      AND pp.produto_id  = p_produto_id
      AND pp.endereco_id = p_endereco_id
      AND pp.ativo       = false
    LIMIT 1;

    -- Tipos aceitos: com vários pickings, qualquer um (repetir vira picking adicional);
    -- sem vários pickings, só os tipos que o produto ainda não tem
    SELECT array_agg(t.tipo ORDER BY t.ordem) INTO v_tipos_livres
    FROM (VALUES ('FRACIONADO', 1), ('MASTER', 2), ('PDV', 3)) AS t(tipo, ordem)
    WHERE v_varios_pickings
       OR NOT EXISTS (
         SELECT 1 FROM picking_produto pp
         WHERE pp.tenant_id  = p_tenant_id
           AND pp.armazem_id = p_armazem_id
           AND pp.produto_id = p_produto_id
           AND pp.picking_adicional = false
           AND pp.tipo_picking::text = t.tipo
           AND pp.id IS DISTINCT FROM v_inativo_id);
    v_tipos_livres := COALESCE(v_tipos_livres, ARRAY[]::text[]);

    IF p_picking_tipo IS NULL OR p_est_minimo IS NULL OR p_est_maximo IS NULL THEN
      SELECT COALESCE(jsonb_agg(jsonb_build_object(
               'endereco', e.descricao, 'tipo_picking', pp.tipo_picking::text,
               'est_minimo', pp.est_minimo, 'est_maximo', pp.est_maximo)
             ORDER BY e.descricao), '[]'::jsonb)
        INTO v_existentes
      FROM picking_produto pp
      JOIN endereco e ON e.id = pp.endereco_id
      WHERE pp.tenant_id  = p_tenant_id
        AND pp.armazem_id = p_armazem_id
        AND pp.produto_id = p_produto_id
        AND pp.ativo      = true;

      RETURN jsonb_build_object('sucesso', false, 'codigo', 'PICKING_NAO_CADASTRADO',
        'mensagem', CASE WHEN v_outro_desc IS NULL
          THEN 'Produto sem endereço de picking cadastrado neste endereço. Informe os dados do picking para continuar.'
          ELSE 'Este endereço ainda não é picking deste produto. Informe o tipo, o mínimo e o máximo para cadastrá-lo como mais um picking.' END,
        'dados', jsonb_build_object(
          'produto_id', p_produto_id,
          'endereco_id', p_endereco_id,
          'adicional', v_outro_desc IS NOT NULL,
          'pickings_existentes', v_existentes,
          'tipos_disponiveis', to_jsonb(v_tipos_livres)));
    END IF;

    IF p_est_minimo < 0 OR p_est_maximo < 0 OR (p_est_maximo > 0 AND p_est_minimo > p_est_maximo) THEN
      RETURN jsonb_build_object('sucesso', false, 'codigo', 'PICKING_PARAMETROS_INVALIDOS',
        'mensagem', 'Mínimo e máximo inválidos. Informe valores a partir de zero, com o mínimo menor ou igual ao máximo.');
    END IF;

    IF NOT (p_picking_tipo::text = ANY (v_tipos_livres)) THEN
      RETURN jsonb_build_object('sucesso', false, 'codigo', 'PICKING_TIPO_JA_MAPEADO',
        'mensagem', format('Este produto já tem picking %s neste armazém. Escolha outro tipo.', p_picking_tipo::text),
        'dados', jsonb_build_object('tipos_disponiveis', to_jsonb(v_tipos_livres)));
    END IF;

    -- Mistura de produtos no endereço (mesma regra de rpc_validar_endereco_picking)
    SELECT COALESCE(bool_or(ra.permite_mistura_sku), false) INTO v_mistura_sku
    FROM regra_armazenagem ra
    WHERE ra.tenant_id  = p_tenant_id
      AND ra.armazem_id = p_armazem_id
      AND ra.ativo      = true;

    IF NOT v_mistura_sku THEN
      SELECT pr.sku, pr.descricao INTO v_outro_sku, v_outro_produto
      FROM picking_produto pp
      JOIN produto pr ON pr.id = pp.produto_id
      WHERE pp.tenant_id   = p_tenant_id
        AND pp.armazem_id  = p_armazem_id
        AND pp.endereco_id = p_endereco_id
        AND pp.produto_id <> p_produto_id
        AND pp.ativo       = true
      LIMIT 1;

      IF v_outro_sku IS NOT NULL THEN
        RETURN jsonb_build_object('sucesso', false, 'codigo', 'PICKING_ENDERECO_OUTRO_PRODUTO',
          'mensagem', format('Este endereço é picking do produto %s - %s e o armazém não permite misturar produtos. Bipe outro endereço.', v_outro_sku, v_outro_produto));
      END IF;

      IF EXISTS (
        SELECT 1 FROM estoque_geral eg
        WHERE eg.tenant_id   = p_tenant_id
          AND eg.endereco_id = p_endereco_id
          AND eg.produto_id <> p_produto_id
          AND eg.quantidade_total > 0
      ) THEN
        RETURN jsonb_build_object('sucesso', false, 'codigo', 'ENDERECO_COM_OUTRO_PRODUTO',
          'mensagem', 'Este endereço tem saldo de outro produto e o armazém não permite misturar produtos. Bipe outro endereço.');
      END IF;
    END IF;

    -- A quantidade cabe no máximo informado? (antes de gravar: se não couber, nada é cadastrado)
    IF p_est_maximo > 0 THEN
      SELECT COALESCE(SUM(eg.quantidade_disponivel), 0) INTO v_saldo
      FROM estoque_geral eg
      WHERE eg.tenant_id   = p_tenant_id
        AND eg.empresa_id  = p_empresa_id
        AND eg.produto_id  = p_produto_id
        AND eg.endereco_id = p_endereco_id;
      v_livre := p_est_maximo - v_saldo;
      IF p_quantidade > v_livre THEN
        RETURN jsonb_build_object('sucesso', false, 'codigo', 'CAPACIDADE_EXCEDIDA',
          'mensagem', 'O máximo informado para o picking não comporta a quantidade.',
          'dados', jsonb_build_object('maximo', p_est_maximo, 'saldo_atual', v_saldo,
                                      'cabe_mais', GREATEST(v_livre, 0), 'picking_novo', true));
      END IF;
    END IF;

    -- Repetir um tipo que o produto já tem como principal = picking adicional
    v_adicional := v_varios_pickings AND EXISTS (
      SELECT 1 FROM picking_produto pp
      WHERE pp.tenant_id  = p_tenant_id
        AND pp.armazem_id = p_armazem_id
        AND pp.produto_id = p_produto_id
        AND pp.picking_adicional = false
        AND pp.tipo_picking = p_picking_tipo
        AND pp.id IS DISTINCT FROM v_inativo_id);

    IF v_inativo_id IS NOT NULL THEN
      UPDATE picking_produto
         SET ativo             = true,
             empresa_id        = p_empresa_id,
             tipo_picking      = p_picking_tipo,
             est_minimo        = p_est_minimo,
             est_maximo        = p_est_maximo,
             picking_adicional = v_adicional
       WHERE id = v_inativo_id;
    ELSE
      INSERT INTO picking_produto (tenant_id, empresa_id, armazem_id, produto_id, endereco_id,
                                   tipo_picking, est_minimo, est_maximo, ativo, picking_adicional)
      VALUES (p_tenant_id, p_empresa_id, p_armazem_id, p_produto_id, p_endereco_id,
              p_picking_tipo, p_est_minimo, p_est_maximo, true, v_adicional);
    END IF;

    v_registrado := true;
    v_mapeado    := true;
  END IF;

  -- 2. Picking fixo: produto sem vários pickings só no endereço cadastrado
  IF NOT v_varios_pickings AND NOT v_mapeado THEN
    RETURN jsonb_build_object('sucesso', false, 'codigo', 'PICKING_FIXO_INVALIDO',
      'mensagem', 'Produto com picking fixo. O endereço informado não é o picking cadastrado para este produto.');
  END IF;

  -- 3. Capacidade do picking já cadastrado
  IF v_mapeado AND NOT v_registrado THEN
    SELECT pp.est_maximo INTO v_maximo
    FROM picking_produto pp
    WHERE pp.tenant_id   = p_tenant_id
      AND pp.produto_id  = p_produto_id
      AND pp.endereco_id = p_endereco_id
      AND pp.ativo       = true
    LIMIT 1;

    IF v_maximo IS NOT NULL AND v_maximo > 0 THEN
      SELECT COALESCE(SUM(eg.quantidade_disponivel), 0) INTO v_saldo
      FROM estoque_geral eg
      WHERE eg.tenant_id   = p_tenant_id
        AND eg.empresa_id  = p_empresa_id
        AND eg.produto_id  = p_produto_id
        AND eg.endereco_id = p_endereco_id;
      v_livre := v_maximo - v_saldo;
      IF p_quantidade > v_livre THEN
        RETURN jsonb_build_object('sucesso', false, 'codigo', 'CAPACIDADE_EXCEDIDA',
          'mensagem', 'Capacidade do picking insuficiente para a quantidade informada.',
          'dados', jsonb_build_object('maximo', v_maximo, 'saldo_atual', v_saldo,
                                      'cabe_mais', GREATEST(v_livre, 0)));
      END IF;
    END IF;
  END IF;

  RETURN jsonb_build_object('sucesso', true,
    'picking_registrado', v_registrado,
    'picking_adicional', v_registrado AND v_adicional);
END;
$function$;

REVOKE ALL ON FUNCTION public._fn_armz_destino_picking(uuid, uuid, uuid, uuid, uuid, numeric, enum_tipo_picking, numeric, numeric)
  FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public._fn_armz_destino_picking(uuid, uuid, uuid, uuid, uuid, numeric, enum_tipo_picking, numeric, numeric)
  TO service_role;

COMMENT ON FUNCTION public._fn_armz_destino_picking(uuid, uuid, uuid, uuid, uuid, numeric, enum_tipo_picking, numeric, numeric) IS
  'Regra de picking do destino da armazenagem (entrada e cancelamento): picking fixo, cadastro de picking novo/adicional com mínimo e máximo, mistura de produtos e capacidade. Interna: chamada só por finalizar_armazenagem e finalizar_armazenagem_cancelamento.';

-- =====================================================================
-- 2a. finalizar_armazenagem (entrada)
-- =====================================================================
CREATE FUNCTION public.finalizar_armazenagem(p_tenant_id uuid, p_tarefa_id uuid, p_movimento_entrada_id uuid, p_usuario uuid, p_quantidade numeric, p_endereco_destino_id uuid, p_lote text, p_validade date, p_fabricacao date, p_hu uuid, p_picking_tipo enum_tipo_picking DEFAULT NULL::enum_tipo_picking, p_picking_est_minimo numeric DEFAULT NULL::numeric, p_picking_est_maximo numeric DEFAULT NULL::numeric)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
AS $function$
DECLARE
  v_hu_ctx text;
  v_qtd_hu numeric;
  v_hus text;
  v_existem_pendentes         boolean;
  v_existem_sem_execucao      boolean;
  v_existem_itens_nao_finalizados boolean;
  v_qtd_requerida             numeric;
  v_qtd_executada             numeric;
  v_tenant_id                 uuid;
  v_produto_id                uuid;
  v_empresa_id                uuid;
  v_tipo_endereco             text;
  v_situacao_endereco         text;
  v_status_tarefa             text;
  v_armazem_id                uuid;
  v_picking_res               jsonb;
  v_picking_registrado        boolean := false;
BEGIN

  PERFORM public.assert_tenant_match(p_tenant_id);

  -- =====================================================
  -- 1. LOCK + LEITURA DA TAREFA
  -- =====================================================
  SELECT
    t.tenant_id,
    t.quantidade_requerida,
    COALESCE(t.quantidade_executada, 0),
    t.produto_id,
    t.status,
    t.empresa_id
  INTO
    v_tenant_id,
    v_qtd_requerida,
    v_qtd_executada,
    v_produto_id,
    v_status_tarefa,
    v_empresa_id
  FROM tarefa t
  WHERE t.id        = p_tarefa_id
    AND t.tenant_id = p_tenant_id
  FOR UPDATE;

  IF NOT FOUND THEN
    RETURN jsonb_build_object(
      'sucesso', false,
      'codigo', 'TAREFA_NAO_ENCONTRADA',
      'mensagem', 'Tarefa não encontrada.'
    );
  END IF;

  -- v-remocao-doc (2026-10-12): tarefa cancelada não aceita execução
  IF v_status_tarefa = 'CANCELADA' THEN
    RETURN jsonb_build_object('sucesso', false, 'codigo', 'TAREFA_CANCELADA',
      'mensagem', 'Esta tarefa foi cancelada. Atualize a lista de tarefas.');
  END IF;

  IF v_status_tarefa = 'CONCLUIDA' THEN
    RETURN jsonb_build_object(
      'sucesso', false,
      'codigo', 'TAREFA_CONCLUIDA',
      'mensagem', 'Esta tarefa já foi concluída.'
    );
  END IF;

  -- hu-h2 (16/11/2026): armazenagem com HU só pela HU inteira (rpc_coletor_armazenar_hu)
  v_hu_ctx := COALESCE(current_setting('logitrack.hu_armazenando', true), '');
  IF p_hu IS NOT NULL AND p_hu <> public.hu_padrao() AND v_hu_ctx <> p_hu::text THEN
    RETURN jsonb_build_object('sucesso', false, 'codigo', 'ARMAZENAR_PELA_HU',
      'mensagem', 'Para armazenar com HU, leia a HU: ela é armazenada inteira num endereço.');
  END IF;
  IF v_hu_ctx = '' THEN
    SELECT COALESCE(sum(hi.quantidade), 0), string_agg(DISTINCT h.codigo_hu, ', ')
      INTO v_qtd_hu, v_hus
    FROM public.hu_item hi
    JOIN public.hu h ON h.id = hi.hu_id AND h.status IN ('ABERTA', 'FECHADA')
    JOIN public.tarefa_execucao tex ON tex.id = hi.tarefa_execucao_id
    JOIN public.tarefa tcf ON tcf.id = tex.tarefa_id
    WHERE hi.tenant_id = p_tenant_id
      AND tcf.id_documento_origem = (SELECT ta.id_documento_origem FROM public.tarefa ta WHERE ta.id = p_tarefa_id);
    IF v_qtd_hu > 0 AND p_quantidade > (v_qtd_requerida - v_qtd_executada - v_qtd_hu) THEN
      RETURN jsonb_build_object('sucesso', false, 'codigo', 'ITEM_EM_HU',
        'mensagem', format('%s unidade(s) deste item estão na HU %s. Leia a HU para armazená-la inteira; avulso restam %s.',
                           v_qtd_hu, v_hus, GREATEST(v_qtd_requerida - v_qtd_executada - v_qtd_hu, 0)),
        'dados', jsonb_build_object('quantidade_em_hu', v_qtd_hu, 'hus', v_hus,
                                    'restante_avulso', GREATEST(v_qtd_requerida - v_qtd_executada - v_qtd_hu, 0)));
    END IF;
  END IF;

  -- =====================================================
  -- 2. VALIDAR ENDERECO DESTINO
  -- =====================================================
  SELECT e.tipo_endereco, e.situacao::text, e.armazem_id
    INTO v_tipo_endereco, v_situacao_endereco, v_armazem_id
  FROM endereco e
  WHERE e.id        = p_endereco_destino_id
    AND e.tenant_id = p_tenant_id;

  IF v_tipo_endereco IS NULL THEN
    RETURN jsonb_build_object(
      'sucesso', false,
      'codigo', 'ENDERECO_NAO_ENCONTRADO',
      'mensagem', 'Endereço destino não encontrado.'
    );
  END IF;

  IF v_situacao_endereco IN ('BLOQUEADO', 'BLOQUEADO_INVENTARIO') THEN
    RETURN jsonb_build_object(
      'sucesso', false,
      'codigo', 'ENDERECO_BLOQUEADO',
      'mensagem', format('Endereço está bloqueado (%s). Não é possível armazenar.', v_situacao_endereco),
      'dados', jsonb_build_object('situacao', v_situacao_endereco)
    );
  END IF;

  -- =====================================================
  -- 3. VALIDAR EXCESSO
  -- =====================================================
  IF (v_qtd_executada + p_quantidade) > v_qtd_requerida THEN
    RETURN jsonb_build_object(
      'sucesso', false,
      'codigo', 'QUANTIDADE_EXCEDIDA',
      'mensagem', 'Quantidade maior que a requerida.',
      'dados', jsonb_build_object(
        'restante', (v_qtd_requerida - v_qtd_executada)
      )
    );
  END IF;

  -- =====================================================
  -- 3b. REGRAS DE PICKING (picking fixo, picking novo/adicional, capacidade)
  --     armazenagem-varios-pickings (10/12/2026): regra única em _fn_armz_destino_picking,
  --     depois da validação de quantidade para não cadastrar picking de armazenagem recusada
  -- =====================================================
  IF v_tipo_endereco = 'PICKING' THEN
    v_picking_res := public._fn_armz_destino_picking(
      p_tenant_id, v_empresa_id, v_armazem_id, v_produto_id, p_endereco_destino_id, p_quantidade,
      p_picking_tipo, p_picking_est_minimo, p_picking_est_maximo);
    IF NOT COALESCE((v_picking_res->>'sucesso')::boolean, false) THEN
      RETURN v_picking_res;
    END IF;
    v_picking_registrado := COALESCE((v_picking_res->>'picking_registrado')::boolean, false);
  END IF;

  -- =====================================================
  -- 4. REGISTRAR EXECUCAO
  -- =====================================================
  INSERT INTO tarefa_execucao (
    tenant_id, tarefa_id, usuario_id, status,
    atribuido_em, iniciado_em, concluido_em,
    quantidade_executada, endereco_destino_id,
    lote, validade, fabricacao, hu
  ) VALUES (
    v_tenant_id, p_tarefa_id, p_usuario, 'CONCLUIDA',
    COALESCE((SELECT ta.atribuido_em::timestamptz FROM tarefa_atribuicao ta WHERE ta.tarefa_id = p_tarefa_id ORDER BY ta.atribuido_em DESC LIMIT 1), now()),
    COALESCE((SELECT MIN(te.iniciado_em) FROM tarefa_execucao te WHERE te.tarefa_id = p_tarefa_id AND te.status = 'CONCLUIDA'), now()),
    now(),
    p_quantidade, p_endereco_destino_id,
    p_lote, p_validade, p_fabricacao, p_hu
  );

  -- =====================================================
  -- 5. ATUALIZAR EXECUCAO DA TAREFA
  -- =====================================================
  UPDATE tarefa
  SET quantidade_executada = quantidade_executada + p_quantidade
  WHERE id        = p_tarefa_id
    AND tenant_id = p_tenant_id
  RETURNING quantidade_executada INTO v_qtd_executada;

  -- =====================================================
  -- 6. CONCLUIR TAREFA AUTOMATICAMENTE
  -- =====================================================
  IF v_qtd_executada >= v_qtd_requerida THEN
    UPDATE tarefa
    SET status       = 'CONCLUIDA',
        concluido_em = now()
    WHERE id        = p_tarefa_id
      AND tenant_id = p_tenant_id
      AND status   <> 'CONCLUIDA';
  END IF;

  -- =====================================================
  -- 7. LOCK MOVIMENTO
  -- =====================================================
  PERFORM 1
  FROM movimento_entrada
  WHERE id        = p_movimento_entrada_id
    AND tenant_id = p_tenant_id
  FOR UPDATE;

  -- =====================================================
  -- 8. ATUALIZAR ITEM
  -- =====================================================
  UPDATE movimento_entrada_item mei
  SET
    qtd_armazenada        = t.quantidade_executada,
    status_item_movimento = CASE
      WHEN t.quantidade_executada >= t.quantidade_requerida
        THEN 'ARMAZENADO'::enum_status_item_movimento
      ELSE 'EM_ANDAMENTO'::enum_status_item_movimento
    END
  FROM tarefa t
  WHERE t.id                      = p_tarefa_id
    AND t.id_documento_origem     = mei.id
    AND mei.movimento_entrada_id  = p_movimento_entrada_id
    AND mei.tenant_id             = p_tenant_id
    AND EXISTS (
      SELECT 1 FROM tipo_tarefa tt
      WHERE tt.id     = t.tipo_tarefa_id
        AND tt.codigo = 'ENTR-ARMZ'
    );

  -- =====================================================
  -- 9. EXISTEM SEM EXECUCAO
  -- =====================================================
  SELECT EXISTS (
    SELECT 1
    FROM tarefa t
    JOIN movimento_entrada_item mei ON mei.id = t.id_documento_origem
    JOIN tipo_tarefa tt             ON tt.id  = t.tipo_tarefa_id
    WHERE mei.movimento_entrada_id       = p_movimento_entrada_id
      AND mei.tenant_id                  = p_tenant_id
      AND tt.codigo                      = 'ENTR-ARMZ'
      AND COALESCE(t.quantidade_executada, 0) = 0
  ) INTO v_existem_sem_execucao;

  -- =====================================================
  -- 9b. EXISTEM ITENS NAO FINALIZADOS
  -- =====================================================
  SELECT EXISTS (
    SELECT 1
    FROM movimento_entrada_item mei
    WHERE mei.movimento_entrada_id = p_movimento_entrada_id
      AND mei.tenant_id            = p_tenant_id
      AND ( COALESCE(mei.qtd_conferida, 0) > 0
            -- v-conf-armz-simultanea (2026-10-23): item ainda em conferência
            OR EXISTS (
              SELECT 1
              FROM tarefa tc
              JOIN tipo_tarefa ttc ON ttc.id = tc.tipo_tarefa_id
              WHERE tc.id_documento_origem = mei.id
                AND tc.tenant_id           = p_tenant_id
                AND ttc.codigo             = 'ENTR-CONF'
                AND tc.status IN ('CRIADA', 'ATRIBUIDA', 'EM_ANDAMENTO', 'PAUSADA', 'DIVERGENTE')
            ) )
      AND mei.status_item_movimento NOT IN ('ARMAZENADO', 'CANCELADO')
  ) INTO v_existem_itens_nao_finalizados;

  -- =====================================================
  -- 10. EXISTEM PENDENTES
  -- =====================================================
  SELECT EXISTS (
    SELECT 1
    FROM tarefa t
    JOIN movimento_entrada_item mei ON mei.id = t.id_documento_origem
    JOIN tipo_tarefa tt             ON tt.id  = t.tipo_tarefa_id
    WHERE mei.movimento_entrada_id = p_movimento_entrada_id
      AND mei.tenant_id            = p_tenant_id
      AND tt.codigo                = 'ENTR-ARMZ'
      AND t.status                <> 'CONCLUIDA'
  ) INTO v_existem_pendentes;

  -- =====================================================
  -- 11. FINALIZAR MOVIMENTO
  -- =====================================================
  IF v_existem_pendentes OR v_existem_sem_execucao OR v_existem_itens_nao_finalizados THEN
    UPDATE movimento_entrada
    SET status = CASE WHEN status IN ('DIVERGENCIA'::enum_status_mov_entrada, 'CONFERIDO'::enum_status_mov_entrada)
                       THEN status
                       ELSE 'ARMAZENAGEM_PARCIAL'::enum_status_mov_entrada END
    WHERE id        = p_movimento_entrada_id
      AND tenant_id = p_tenant_id;
  ELSE
    UPDATE movimento_entrada
    SET status        = 'ARMAZENADO'::enum_status_mov_entrada,
        finalizado_em = now()
    WHERE id        = p_movimento_entrada_id
      AND tenant_id = p_tenant_id;
  END IF;

  -- =====================================================
  -- 12. RETORNO SUCESSO
  -- =====================================================
  IF v_existem_pendentes OR v_existem_sem_execucao OR v_existem_itens_nao_finalizados THEN
    RETURN jsonb_build_object(
      'sucesso', true,
      'resultado', 'ARMAZENAGEM_FINALIZADA_PARCIAL',
      'picking_registrado', v_picking_registrado
    );
  ELSE
    RETURN jsonb_build_object(
      'sucesso', true,
      'resultado', 'ARMAZENAGEM_FINALIZADA',
      'picking_registrado', v_picking_registrado
    );
  END IF;

END;
$function$;

REVOKE ALL ON FUNCTION public.finalizar_armazenagem(uuid, uuid, uuid, uuid, numeric, uuid, text, date, date, uuid, enum_tipo_picking, numeric, numeric)
  FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.finalizar_armazenagem(uuid, uuid, uuid, uuid, numeric, uuid, text, date, date, uuid, enum_tipo_picking, numeric, numeric)
  TO authenticated, service_role;

-- =====================================================================
-- 2b. finalizar_armazenagem_cancelamento
-- =====================================================================
CREATE FUNCTION public.finalizar_armazenagem_cancelamento(p_tenant_id uuid, p_tarefa_id uuid, p_usuario uuid, p_quantidade numeric, p_endereco_destino_id uuid, p_picking_tipo enum_tipo_picking DEFAULT NULL::enum_tipo_picking, p_picking_est_minimo numeric DEFAULT NULL::numeric, p_picking_est_maximo numeric DEFAULT NULL::numeric)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
DECLARE
  v_x                 record;
  v_t                 record;
  v_saldo             numeric;
  v_restante          numeric;
  v_tipo_endereco     text;
  v_situacao          text;
  v_armazem_destino   uuid;
  v_picking_res       jsonb;
  v_picking_registrado boolean := false;
  v_exec_final        numeric;
  v_status_final      text;
BEGIN
  PERFORM public.assert_tenant_access(p_tenant_id);

  IF p_tarefa_id IS NULL OR p_usuario IS NULL OR p_endereco_destino_id IS NULL
     OR p_quantidade IS NULL OR p_quantidade <= 0 THEN
    RETURN jsonb_build_object('sucesso', false, 'codigo', 'PARAMETRO_OBRIGATORIO',
      'mensagem', 'Informe tarefa, usuário, endereço de destino e quantidade maior que zero.');
  END IF;

  SELECT x.* INTO v_x FROM tarefa_armz_cancelamento x
   WHERE x.tarefa_id = p_tarefa_id AND x.tenant_id = p_tenant_id;
  IF NOT FOUND THEN
    RETURN jsonb_build_object('sucesso', false, 'codigo', 'TAREFA_NAO_ENCONTRADA',
      'mensagem', 'Tarefa de armazenagem de cancelamento não encontrada.');
  END IF;

  -- 1. Lock na ordem estoque → tarefa (mesma ordem da separação; evita deadlock)
  PERFORM 1 FROM estoque_geral eg
   WHERE eg.tenant_id = p_tenant_id AND eg.empresa_id = v_x.empresa_id
     AND eg.endereco_id = v_x.endereco_id AND eg.produto_id = v_x.produto_id
     AND eg.hu_id = v_x.hu_id AND eg.lote = v_x.lote
     AND eg.data_validade = v_x.data_validade AND eg.data_fabricacao = v_x.data_fabricacao
   FOR UPDATE;
  SELECT COALESCE(SUM(eg.quantidade_disponivel), 0) INTO v_saldo
    FROM estoque_geral eg
   WHERE eg.tenant_id = p_tenant_id AND eg.empresa_id = v_x.empresa_id
     AND eg.endereco_id = v_x.endereco_id AND eg.produto_id = v_x.produto_id
     AND eg.hu_id = v_x.hu_id AND eg.lote = v_x.lote
     AND eg.data_validade = v_x.data_validade AND eg.data_fabricacao = v_x.data_fabricacao;

  SELECT t.id, t.status::text AS status, t.quantidade_requerida,
         COALESCE(t.quantidade_executada, 0) AS exec, t.empresa_id
    INTO v_t
    FROM tarefa t WHERE t.id = p_tarefa_id AND t.tenant_id = p_tenant_id
   FOR UPDATE;

  IF v_t.status = 'CONCLUIDA' THEN
    RETURN jsonb_build_object('sucesso', false, 'codigo', 'TAREFA_CONCLUIDA',
      'mensagem', 'Esta tarefa já foi concluída.');
  END IF;
  IF v_t.status = 'CANCELADA' OR NOT v_x.ativo THEN
    RETURN jsonb_build_object('sucesso', false, 'codigo', 'TAREFA_CANCELADA',
      'mensagem', 'Esta tarefa foi encerrada (o saldo pode ter sido usado pela separação). Atualize a lista.');
  END IF;

  -- 2. Destino
  SELECT e.tipo_endereco::text, e.situacao::text, e.armazem_id
    INTO v_tipo_endereco, v_situacao, v_armazem_destino
    FROM endereco e WHERE e.id = p_endereco_destino_id AND e.tenant_id = p_tenant_id;
  IF v_tipo_endereco IS NULL THEN
    RETURN jsonb_build_object('sucesso', false, 'codigo', 'ENDERECO_NAO_ENCONTRADO',
      'mensagem', 'Endereço destino não encontrado.');
  END IF;
  IF p_endereco_destino_id = v_x.endereco_id THEN
    RETURN jsonb_build_object('sucesso', false, 'codigo', 'DESTINO_IGUAL_ORIGEM',
      'mensagem', 'O destino não pode ser o próprio endereço de cancelamento.');
  END IF;
  IF v_armazem_destino IS DISTINCT FROM v_x.armazem_id THEN
    RETURN jsonb_build_object('sucesso', false, 'codigo', 'ENDERECO_OUTRO_ARMAZEM',
      'mensagem', 'O endereço de destino pertence a outro armazém.');
  END IF;
  IF v_situacao IN ('BLOQUEADO', 'BLOQUEADO_INVENTARIO') THEN
    RETURN jsonb_build_object('sucesso', false, 'codigo', 'ENDERECO_BLOQUEADO',
      'mensagem', format('Endereço está bloqueado (%s). Não é possível armazenar.', v_situacao),
      'dados', jsonb_build_object('situacao', v_situacao));
  END IF;

  -- 3. Quantidade x saldo real do endereço de cancelamento
  v_restante := LEAST(v_t.quantidade_requerida - v_t.exec, v_saldo);
  IF v_saldo <= 0 THEN
    RETURN jsonb_build_object('sucesso', false, 'codigo', 'SALDO_INSUFICIENTE',
      'mensagem', 'Não há mais saldo deste item no endereço de cancelamento (pode ter sido usado pela separação). Atualize a lista.',
      'dados', jsonb_build_object('saldo', v_saldo, 'restante', 0));
  END IF;
  IF p_quantidade > v_restante THEN
    RETURN jsonb_build_object('sucesso', false,
      'codigo', CASE WHEN v_saldo < (v_t.quantidade_requerida - v_t.exec) THEN 'SALDO_INSUFICIENTE' ELSE 'QUANTIDADE_EXCEDIDA' END,
      'mensagem', format('Quantidade maior que a disponível no endereço de cancelamento. Restante permitido: %s.', trim_scale(v_restante)),
      'dados', jsonb_build_object('restante', v_restante, 'saldo', v_saldo));
  END IF;

  -- 4. Regras de picking (as mesmas de finalizar_armazenagem, em _fn_armz_destino_picking)
  --    armazenagem-varios-pickings (10/12/2026): depois da quantidade, para não cadastrar
  --    picking de armazenagem recusada
  IF v_tipo_endereco = 'PICKING' THEN
    v_picking_res := public._fn_armz_destino_picking(
      p_tenant_id, v_x.empresa_id, v_x.armazem_id, v_x.produto_id, p_endereco_destino_id, p_quantidade,
      p_picking_tipo, p_picking_est_minimo, p_picking_est_maximo);
    IF NOT COALESCE((v_picking_res->>'sucesso')::boolean, false) THEN
      RETURN v_picking_res;
    END IF;
    v_picking_registrado := COALESCE((v_picking_res->>'picking_registrado')::boolean, false);
  END IF;

  -- 5. Atualiza a tarefa ANTES do movimento (a sincronização usa executada + saldo)
  UPDATE tarefa
     SET quantidade_executada = COALESCE(quantidade_executada, 0) + p_quantidade,
         status = CASE WHEN status = 'CRIADA' THEN 'EM_ANDAMENTO'::enum_status_tarefa ELSE status END
   WHERE id = p_tarefa_id AND tenant_id = p_tenant_id;

  -- 6. Execução CONCLUIDA → trigger processar_movimento_estoque (tipo 3: baixa origem + credita destino)
  INSERT INTO tarefa_execucao (
    tenant_id, tarefa_id, usuario_id, status,
    atribuido_em, iniciado_em, concluido_em,
    quantidade_executada, endereco_origem_id, endereco_destino_id,
    lote, validade, fabricacao, hu
  ) VALUES (
    p_tenant_id, p_tarefa_id, p_usuario, 'CONCLUIDA',
    COALESCE((SELECT ta.atribuido_em::timestamptz FROM tarefa_atribuicao ta
               WHERE ta.tarefa_id = p_tarefa_id ORDER BY ta.atribuido_em DESC LIMIT 1), now()),
    now(), now(),
    p_quantidade, v_x.endereco_id, p_endereco_destino_id,
    v_x.lote,
    NULLIF(v_x.data_validade, DATE '1900-01-01'),
    NULLIF(v_x.data_fabricacao, DATE '1900-01-01'),
    NULLIF(v_x.hu_id, '00000000-0000-0000-0000-000000000000'::uuid)
  );

  -- 7. Garante o estado final (a trigger de estoque já sincroniza; aqui é idempotente)
  PERFORM public.fn_armz_canc_sincronizar(
    p_tenant_id, v_x.empresa_id, v_x.endereco_id, v_x.produto_id,
    v_x.hu_id, v_x.lote, v_x.data_validade, v_x.data_fabricacao);

  SELECT t.status::text, COALESCE(t.quantidade_executada, 0) INTO v_status_final, v_exec_final
    FROM tarefa t WHERE t.id = p_tarefa_id;

  RETURN jsonb_build_object(
    'sucesso', true,
    'resultado', CASE WHEN v_status_final = 'CONCLUIDA' THEN 'ARMAZENAGEM_FINALIZADA'
                      ELSE 'ARMAZENAGEM_FINALIZADA_PARCIAL' END,
    'picking_registrado', v_picking_registrado,
    'quantidade_executada', v_exec_final,
    'restante', GREATEST(v_restante - p_quantidade, 0));
END;
$function$;

REVOKE ALL ON FUNCTION public.finalizar_armazenagem_cancelamento(uuid, uuid, uuid, numeric, uuid, enum_tipo_picking, numeric, numeric)
  FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.finalizar_armazenagem_cancelamento(uuid, uuid, uuid, numeric, uuid, enum_tipo_picking, numeric, numeric)
  TO authenticated, service_role;

-- =====================================================================
-- 3. rpc_coletor_armazenagem_destino (painel "Para onde vai")
-- =====================================================================
CREATE FUNCTION public.rpc_coletor_armazenagem_destino(p_tenant_id uuid, p_empresa_id uuid, p_armazem_id uuid, p_produto_id uuid, p_tarefa_id uuid DEFAULT NULL::uuid, p_quantidade numeric DEFAULT NULL::numeric)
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

REVOKE ALL ON FUNCTION public.rpc_coletor_armazenagem_destino(uuid, uuid, uuid, uuid, uuid, numeric)
  FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.rpc_coletor_armazenagem_destino(uuid, uuid, uuid, uuid, uuid, numeric)
  TO authenticated, service_role;

COMMENT ON FUNCTION public.rpc_coletor_armazenagem_destino(uuid, uuid, uuid, uuid, uuid, numeric) IS
  'Coletor/armazenagem tela 2: pickings do produto (saldo x mín/máx; com vários pickings, também endereços de picking com saldo ainda não mapeados), pulmão e destino recomendado (OUTRO_PICKING quando o produto aceita vários pickings e não há espaço nem pulmão). Quantidades em unidades.';

NOTIFY pgrst, 'reload schema';
