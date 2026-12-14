-- Abastecimento de picking com HU · parte 4: geração e RPCs da web.
--   _fn_abast_gerar (núcleo: recalcula, reserva, cria tarefas e plano), rpc_abastecimento_simular / _gerar / _fila /
--   _painel / _detalhe / _cancelar / _cancelar_tarefa, reativo em rpc_separacao_solicitar_abastecimento e
--   fn_gerar_abastecimento como casca do núcleo (tela antiga continua funcionando até o front novo).

CREATE OR REPLACE FUNCTION public._fn_abast_item_json(p_tarefa uuid)
RETURNS jsonb
LANGUAGE sql
STABLE SECURITY DEFINER
SET search_path TO 'public'
AS $function$
  SELECT jsonb_build_object(
    'tarefa_id', t.id, 'status', t.status, 'prioridade', t.prioridade_tarefa,
    'produto_id', p.id, 'sku', p.sku, 'descricao', p.descricao,
    'picking_endereco_id', a.picking_endereco_id, 'picking', ep.descricao,
    'origem_endereco_id', a.endereco_origem_id, 'origem', eo.descricao,
    'atual_endereco_id', a.endereco_atual_id, 'atual', ea.descricao,
    'hu_id', NULLIF(a.hu_id, public.hu_padrao()), 'hu', h.codigo_hu,
    'quantidade', a.quantidade_planejada, 'entregue', a.quantidade_entregue,
    'aceita_fracao', COALESCE(p.peso_variavel, false) OR p.tipo_controle::text = 'METROS',
    'unidade', a.unidade, 'fator', a.fator,
    'caixas', CASE WHEN a.unidade = 'CAIXA' AND a.fator > 1 THEN floor(a.quantidade_planejada / a.fator) END,
    'caminho', a.caminho, 'modo_config', a.modo_config, 'modo_execucao', a.modo_execucao,
    'exige_empilhadeira', a.exige_empilhadeira, 'etapa', a.etapa, 'motivo', a.motivo,
    'tarefa_descer_id', a.tarefa_descer_id, 'tarefa_devolver_id', a.tarefa_devolver_id,
    'staging_desde', a.staging_desde)
  FROM public.abast_tarefa a
  JOIN public.tarefa t ON t.id = a.tarefa_id
  JOIN public.produto p ON p.id = a.produto_id
  JOIN public.endereco ep ON ep.id = a.picking_endereco_id
  JOIN public.endereco eo ON eo.id = a.endereco_origem_id
  JOIN public.endereco ea ON ea.id = a.endereco_atual_id
  LEFT JOIN public.hu h ON h.id = a.hu_id AND a.hu_id <> public.hu_padrao()
  WHERE a.tarefa_id = p_tarefa;
$function$;
REVOKE ALL ON FUNCTION public._fn_abast_item_json(uuid) FROM PUBLIC, anon, authenticated;

-- ───────────── Núcleo da geração ─────────────
CREATE OR REPLACE FUNCTION public._fn_abast_gerar(p_tenant uuid, p_empresa uuid, p_armazem uuid, p_tipo text,
  p_pickings uuid[], p_usuario uuid, p_quantidade_minima numeric DEFAULT NULL, p_origem_tarefa uuid DEFAULT NULL,
  p_observacao text DEFAULT NULL, p_atribuir_a uuid DEFAULT NULL)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public'
AS $function$
DECLARE
  cfg record; s record; v_doc uuid; v_tipo_abast uuid; v_tipo_desc uuid; v_t uuid; v_desc uuid; v_etapa text;
  v_itens jsonb := '[]'::jsonb; v_fila jsonb := '[]'::jsonb; v_n integer := 0; v_total numeric := 0; v_hu_total numeric;
  v_hu_padrao uuid := public.hu_padrao();
BEGIN
  -- R7: uma geração por armazém de cada vez; as linhas são lidas e travadas na ordem da sugestão
  PERFORM pg_advisory_xact_lock(hashtextextended('abastecimento:' || p_armazem::text, 0));
  SELECT * INTO cfg FROM public._fn_abast_config(p_tenant, p_armazem);
  SELECT id INTO v_tipo_abast FROM public.tipo_tarefa WHERE tenant_id = p_tenant AND codigo = 'ABAST' LIMIT 1;
  SELECT id INTO v_tipo_desc FROM public.tipo_tarefa WHERE tenant_id = p_tenant AND codigo = 'ABAST-DESC' LIMIT 1;
  IF v_tipo_abast IS NULL OR v_tipo_desc IS NULL THEN
    RETURN jsonb_build_object('sucesso', false, 'codigo', 'CONFIG_AUSENTE',
      'mensagem', 'Os tipos de tarefa do abastecimento (ABAST, ABAST-DESC) não estão cadastrados nesta empresa.');
  END IF;

  FOR s IN SELECT * FROM public._fn_abast_sugerir(p_tenant, p_empresa, p_armazem, p_tipo, p_pickings, NULL, p_quantidade_minima)
           ORDER BY ordem LOOP
    IF s.sem_origem THEN
      v_fila := v_fila || jsonb_build_object('produto_id', s.produto_id, 'picking_endereco_id', s.picking_endereco_id,
        'quantidade', s.quantidade, 'motivo', s.motivo,
        'sku', (SELECT sku FROM public.produto WHERE id = s.produto_id),
        'picking', (SELECT descricao FROM public.endereco WHERE id = s.picking_endereco_id));
      CONTINUE;
    END IF;

    IF v_doc IS NULL THEN
      INSERT INTO public.abastecimento (tenant_id, empresa_id, armazem_id, tipo, status, criado_por, total_tarefas, total_itens,
        observacao, origem_tarefa_id)
      VALUES (p_tenant, p_empresa, p_armazem, p_tipo::enum_tipo_abastecimento, 'GERADO', p_usuario, 0, 0,
        NULLIF(btrim(p_observacao), ''), p_origem_tarefa)
      RETURNING id INTO v_doc;
    END IF;

    INSERT INTO public.tarefa (tenant_id, empresa_id, tipo_tarefa_id, produto_id, id_local_origem, id_local_destino,
      quantidade_requerida, armazem_id, id_documento_origem, tipo_documento_origem, prioridade_tarefa, status, criado_por)
    VALUES (p_tenant, p_empresa, v_tipo_abast, s.produto_id, s.endereco_origem_id, s.picking_endereco_id, s.quantidade,
      p_armazem, v_doc, 'ABASTECIMENTO', s.prioridade::enum_prioridade_onda, 'CRIADA', p_usuario)
    RETURNING id INTO v_t;

    PERFORM public._fn_abast_reservar(v_t, s.linha_id, 'PICKING', s.quantidade);

    v_etapa := CASE WHEN s.exige_empilhadeira AND s.hu_id <> v_hu_padrao AND cfg.modo IN ('STAGING', 'MISTO')
                    THEN 'AGUARDANDO_DESCIDA' ELSE 'PRONTA' END;
    v_desc := NULL;
    IF v_etapa = 'AGUARDANDO_DESCIDA' THEN
      SELECT COALESCE(sum(eg.quantidade_total), 0) INTO v_hu_total FROM public.estoque_geral eg WHERE eg.hu_id = s.hu_id AND eg.quantidade_total > 0;
      INSERT INTO public.tarefa (tenant_id, empresa_id, tipo_tarefa_id, produto_id, id_local_origem, id_local_destino,
        quantidade_requerida, armazem_id, id_documento_origem, tipo_documento_origem, prioridade_tarefa, status, criado_por)
      VALUES (p_tenant, p_empresa, v_tipo_desc, s.produto_id, s.endereco_origem_id, cfg.staging_id, v_hu_total,
        p_armazem, v_doc, 'ABASTECIMENTO', s.prioridade::enum_prioridade_onda, 'CRIADA', p_usuario)
      RETURNING id INTO v_desc;
    END IF;

    INSERT INTO public.abast_tarefa (tarefa_id, tenant_id, empresa_id, armazem_id, abastecimento_id, produto_id, picking_endereco_id,
      hu_id, linha_origem_id, endereco_origem_id, endereco_atual_id, modo_config, modo_execucao, caminho, unidade, fator,
      exige_empilhadeira, etapa, quantidade_planejada, tarefa_descer_id, motivo)
    VALUES (v_t, p_tenant, p_empresa, p_armazem, v_doc, s.produto_id, s.picking_endereco_id,
      s.hu_id, s.linha_id, s.endereco_origem_id, s.endereco_origem_id, cfg.modo, s.modo_execucao, s.caminho, s.unidade, s.fator,
      s.exige_empilhadeira, v_etapa, s.quantidade, v_desc, s.motivo);

    IF p_atribuir_a IS NOT NULL THEN
      PERFORM public._fn_atribuicao_abrir(COALESCE(v_desc, v_t), p_atribuir_a, 'CONVOCACAO_GESTOR', p_usuario, now());
      UPDATE public.tarefa SET status = 'ATRIBUIDA' WHERE id = COALESCE(v_desc, v_t);
    END IF;

    v_n := v_n + 1; v_total := v_total + s.quantidade;
    v_itens := v_itens || public._fn_abast_item_json(v_t);
  END LOOP;

  IF v_doc IS NOT NULL THEN
    UPDATE public.abastecimento SET total_tarefas = v_n, total_itens = v_total WHERE id = v_doc;
  END IF;

  RETURN jsonb_build_object('sucesso', v_doc IS NOT NULL,
    'codigo', CASE WHEN v_doc IS NOT NULL THEN 'ABASTECIMENTO_GERADO'
                   WHEN jsonb_array_length(v_fila) > 0 THEN 'ABASTECIMENTO_SEM_ORIGEM'
                   ELSE 'NADA_A_ABASTECER' END,
    'mensagem', CASE WHEN v_doc IS NOT NULL THEN format('%s tarefa(s) de abastecimento gerada(s).', v_n)
                     WHEN jsonb_array_length(v_fila) > 0 THEN 'Nenhuma tarefa gerada: não há origem no pulmão que sirva. Veja o motivo de cada picking.'
                     ELSE 'Nenhum picking precisa de abastecimento agora (ou já há tarefa a caminho).' END,
    'dados', jsonb_build_object('abastecimento_id', v_doc, 'total_tarefas', v_n, 'total_itens', v_total,
                                'itens', v_itens, 'sem_origem', v_fila));
END $function$;
REVOKE ALL ON FUNCTION public._fn_abast_gerar(uuid, uuid, uuid, text, uuid[], uuid, numeric, uuid, text, uuid) FROM PUBLIC, anon, authenticated;

-- Armazém do tenant da sessão (e a empresa dele)
CREATE OR REPLACE FUNCTION public._fn_abast_armazem(p_tenant uuid, p_armazem uuid)
RETURNS uuid
LANGUAGE sql
STABLE SECURITY DEFINER
SET search_path TO 'public'
AS $function$
  SELECT a.empresa_id FROM public.armazem a WHERE a.id = p_armazem AND a.tenant_id = p_tenant;
$function$;
REVOKE ALL ON FUNCTION public._fn_abast_armazem(uuid, uuid) FROM PUBLIC, anon, authenticated;

-- ───────────── Simular ─────────────
CREATE OR REPLACE FUNCTION public.rpc_abastecimento_simular(p_armazem_id uuid, p_tipo text DEFAULT 'CORRETIVO',
  p_produtos uuid[] DEFAULT NULL, p_pickings uuid[] DEFAULT NULL)
RETURNS jsonb
LANGUAGE plpgsql
STABLE SECURITY DEFINER
SET search_path TO 'public'
AS $function$
DECLARE v_ctx jsonb; v_tenant uuid; v_empresa uuid; v_itens jsonb; v_fila jsonb; v_res jsonb;
BEGIN
  v_ctx := public._fn_abast_contexto(ARRAY['web.atividades.abastecimento:READ']);
  IF NOT (v_ctx->>'sucesso')::boolean THEN RETURN v_ctx; END IF;
  v_tenant := (v_ctx->>'tenant_id')::uuid;
  IF p_tipo NOT IN ('CORRETIVO', 'PREVENTIVO') THEN
    RETURN jsonb_build_object('sucesso', false, 'codigo', 'TIPO_INVALIDO', 'mensagem', 'Escolha Corretivo ou Preventivo.');
  END IF;
  v_empresa := public._fn_abast_armazem(v_tenant, p_armazem_id);
  IF v_empresa IS NULL THEN
    RETURN jsonb_build_object('sucesso', false, 'codigo', 'ARMAZEM_NAO_ENCONTRADO', 'mensagem', 'Armazém não encontrado.');
  END IF;

  WITH s AS (SELECT * FROM public._fn_abast_sugerir(v_tenant, v_empresa, p_armazem_id, p_tipo, p_pickings, p_produtos))
  SELECT
    COALESCE(jsonb_agg(jsonb_build_object(
      'ordem', s.ordem, 'produto_id', s.produto_id, 'sku', p.sku, 'descricao', p.descricao,
      'picking_endereco_id', s.picking_endereco_id, 'picking', ep.descricao, 'prioridade', s.prioridade,
      'saldo_picking', s.saldo_picking, 'est_minimo', s.est_minimo, 'est_maximo', s.est_maximo,
      'a_caminho', s.a_caminho, 'demanda', s.demanda, 'alvo', s.alvo,
      'origem_endereco_id', s.endereco_origem_id, 'origem', eo.descricao, 'origem_nivel', eo.nivel,
      'hu_id', NULLIF(s.hu_id, public.hu_padrao()), 'hu', h.codigo_hu, 'lote', NULLIF(s.lote, ''),
      'validade', NULLIF(s.data_validade, DATE '1900-01-01'),
      'quantidade', s.quantidade, 'unidade', s.unidade, 'fator', s.fator,
      'caixas', CASE WHEN s.unidade = 'CAIXA' AND s.fator > 1 THEN floor(s.quantidade / s.fator) END,
      'caminho', s.caminho, 'exige_empilhadeira', s.exige_empilhadeira, 'modo_execucao', s.modo_execucao,
      'motivo', s.motivo) ORDER BY s.ordem) FILTER (WHERE NOT s.sem_origem), '[]'::jsonb),
    COALESCE(jsonb_agg(jsonb_build_object(
      'produto_id', s.produto_id, 'sku', p.sku, 'descricao', p.descricao,
      'picking_endereco_id', s.picking_endereco_id, 'picking', ep.descricao, 'prioridade', s.prioridade,
      'saldo_picking', s.saldo_picking, 'est_minimo', s.est_minimo, 'est_maximo', s.est_maximo,
      'quantidade', s.quantidade, 'motivo', s.motivo) ORDER BY s.ordem) FILTER (WHERE s.sem_origem), '[]'::jsonb),
    jsonb_build_object(
      'pickings', count(DISTINCT s.picking_endereco_id) FILTER (WHERE NOT s.sem_origem),
      'tarefas', count(*) FILTER (WHERE NOT s.sem_origem),
      'unidades', COALESCE(sum(s.quantidade) FILTER (WHERE NOT s.sem_origem), 0),
      'hu_inteira', count(*) FILTER (WHERE s.caminho = 'INTEIRA'),
      'com_empilhadeira', count(*) FILTER (WHERE s.exige_empilhadeira),
      'sem_origem', count(*) FILTER (WHERE s.sem_origem))
    INTO v_itens, v_fila, v_res
    FROM s
    JOIN public.produto p ON p.id = s.produto_id
    JOIN public.endereco ep ON ep.id = s.picking_endereco_id
    LEFT JOIN public.endereco eo ON eo.id = s.endereco_origem_id
    LEFT JOIN public.hu h ON h.id = s.hu_id AND s.hu_id <> public.hu_padrao();

  RETURN jsonb_build_object('sucesso', true, 'codigo', 'SIMULACAO_OK',
    'mensagem', format('%s tarefa(s) sugerida(s).', COALESCE(v_res->>'tarefas', '0')),
    'dados', jsonb_build_object('itens', v_itens, 'sem_origem', v_fila, 'resumo', v_res,
      'config', (SELECT to_jsonb(c) FROM public._fn_abast_config(v_tenant, p_armazem_id) c)));
END $function$;

-- ───────────── Gerar ─────────────
CREATE OR REPLACE FUNCTION public.rpc_abastecimento_gerar(p_armazem_id uuid, p_tipo text, p_pickings uuid[] DEFAULT NULL,
  p_id_operacao uuid DEFAULT NULL, p_atribuir_a uuid DEFAULT NULL, p_observacao text DEFAULT NULL, p_esperado jsonb DEFAULT NULL)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public'
AS $function$
DECLARE v_ctx jsonb; v_tenant uuid; v_usuario uuid; v_empresa uuid; v_r jsonb; v_mud jsonb;
BEGIN
  v_ctx := public._fn_abast_contexto(ARRAY['web.atividades.abastecimento.gerar:EXECUTE', 'web.atividades.mov-saida.abastecer:EXECUTE']);
  IF NOT (v_ctx->>'sucesso')::boolean THEN RETURN v_ctx; END IF;
  v_tenant := (v_ctx->>'tenant_id')::uuid; v_usuario := (v_ctx->>'usuario_id')::uuid;
  PERFORM public._fn_exigir_acao('rpc_abastecimento_gerar',
    ARRAY['web.atividades.abastecimento.gerar:EXECUTE', 'web.atividades.mov-saida.abastecer:EXECUTE'], 'gerar abastecimento');

  v_r := public._fn_abast_op_ler(v_tenant, p_id_operacao);
  IF v_r IS NOT NULL THEN RETURN v_r; END IF;

  IF p_tipo NOT IN ('CORRETIVO', 'PREVENTIVO') THEN
    RETURN jsonb_build_object('sucesso', false, 'codigo', 'TIPO_INVALIDO', 'mensagem', 'Escolha Corretivo ou Preventivo.');
  END IF;
  v_empresa := public._fn_abast_armazem(v_tenant, p_armazem_id);
  IF v_empresa IS NULL THEN
    RETURN jsonb_build_object('sucesso', false, 'codigo', 'ARMAZEM_NAO_ENCONTRADO', 'mensagem', 'Armazém não encontrado.');
  END IF;
  IF p_atribuir_a IS NOT NULL AND NOT EXISTS (SELECT 1 FROM public.usuario u WHERE u.id = p_atribuir_a AND u.tenant_id = v_tenant AND u.ativo) THEN
    RETURN jsonb_build_object('sucesso', false, 'codigo', 'OPERADOR_INVALIDO', 'mensagem', 'O operador escolhido não está ativo nesta empresa.');
  END IF;

  v_r := public._fn_abast_gerar(v_tenant, v_empresa, p_armazem_id, p_tipo, p_pickings, v_usuario, NULL, NULL, p_observacao, p_atribuir_a);

  -- O que mudou desde a simulação (a tela manda [{picking_endereco_id, quantidade}] do que mostrou)
  IF p_esperado IS NOT NULL AND jsonb_typeof(p_esperado) = 'array' THEN
    WITH esp AS (SELECT (e->>'picking_endereco_id')::uuid AS pk, sum((e->>'quantidade')::numeric) AS qtd
                   FROM jsonb_array_elements(p_esperado) e GROUP BY 1),
         ger AS (SELECT (i->>'picking_endereco_id')::uuid AS pk, sum((i->>'quantidade')::numeric) AS qtd
                   FROM jsonb_array_elements(v_r->'dados'->'itens') i GROUP BY 1)
    SELECT COALESCE(jsonb_agg(jsonb_build_object('picking_endereco_id', COALESCE(esp.pk, ger.pk),
             'picking', (SELECT descricao FROM public.endereco WHERE id = COALESCE(esp.pk, ger.pk)),
             'simulado', COALESCE(esp.qtd, 0), 'gerado', COALESCE(ger.qtd, 0))), '[]'::jsonb)
      INTO v_mud
      FROM esp FULL JOIN ger ON ger.pk = esp.pk
     WHERE COALESCE(esp.qtd, 0) <> COALESCE(ger.qtd, 0);
    v_r := jsonb_set(v_r, '{dados,mudancas}', v_mud);
  END IF;

  RETURN public._fn_abast_op_gravar(v_tenant, p_id_operacao, 'rpc_abastecimento_gerar', v_r);
END $function$;

-- ───────────── Fila de necessidades (paginada) ─────────────
CREATE OR REPLACE FUNCTION public.rpc_abastecimento_fila(p_armazem_id uuid, p_tipo text DEFAULT 'CORRETIVO',
  p_busca text DEFAULT NULL, p_limit integer DEFAULT 50, p_offset integer DEFAULT 0)
RETURNS jsonb
LANGUAGE plpgsql
STABLE SECURITY DEFINER
SET search_path TO 'public'
AS $function$
DECLARE v_ctx jsonb; v_tenant uuid; v_empresa uuid; v_linhas jsonb; v_total integer; v_busca text;
BEGIN
  v_ctx := public._fn_abast_contexto(ARRAY['web.atividades.abastecimento:READ']);
  IF NOT (v_ctx->>'sucesso')::boolean THEN RETURN v_ctx; END IF;
  v_tenant := (v_ctx->>'tenant_id')::uuid;
  v_empresa := public._fn_abast_armazem(v_tenant, p_armazem_id);
  IF v_empresa IS NULL THEN
    RETURN jsonb_build_object('sucesso', false, 'codigo', 'ARMAZEM_NAO_ENCONTRADO', 'mensagem', 'Armazém não encontrado.');
  END IF;
  v_busca := NULLIF(btrim(p_busca), '');

  WITH s AS (SELECT * FROM public._fn_abast_sugerir(v_tenant, v_empresa, p_armazem_id, COALESCE(p_tipo, 'CORRETIVO'))),
  g AS (
    SELECT s.picking_endereco_id, s.produto_id, max(s.prioridade) AS prioridade, max(s.saldo_picking) AS saldo,
           max(s.est_minimo) AS minimo, max(s.est_maximo) AS maximo, max(s.a_caminho) AS a_caminho, max(s.alvo) AS alvo,
           max(s.demanda) AS demanda,
           COALESCE(sum(s.quantidade) FILTER (WHERE NOT s.sem_origem), 0) AS com_origem,
           COALESCE(sum(s.quantidade) FILTER (WHERE s.sem_origem), 0) AS sem_origem,
           count(*) FILTER (WHERE NOT s.sem_origem) AS origens,
           bool_or(s.caminho = 'INTEIRA') AS hu_inteira,
           (array_agg(s.motivo ORDER BY s.ordem) FILTER (WHERE s.sem_origem))[1] AS motivo_sem_origem,
           (array_agg(s.motivo ORDER BY s.ordem) FILTER (WHERE NOT s.sem_origem))[1] AS motivo
      FROM s GROUP BY 1, 2),
  f AS (
    SELECT g.*, p.sku, p.descricao, ep.descricao AS picking
      FROM g JOIN public.produto p ON p.id = g.produto_id JOIN public.endereco ep ON ep.id = g.picking_endereco_id
     WHERE v_busca IS NULL OR p.sku ILIKE '%' || v_busca || '%' OR p.descricao ILIKE '%' || v_busca || '%'
        OR ep.descricao ILIKE '%' || v_busca || '%')
  SELECT (SELECT count(*) FROM f),
         COALESCE((SELECT jsonb_agg(to_jsonb(x) - 'ord' ORDER BY x.ord, x.saldo, x.picking) FROM (
           SELECT f.*, CASE f.prioridade WHEN 'URGENTE' THEN 0 WHEN 'ALTA' THEN 1 ELSE 2 END AS ord
             FROM f ORDER BY CASE f.prioridade WHEN 'URGENTE' THEN 0 WHEN 'ALTA' THEN 1 ELSE 2 END, f.saldo, f.picking
            LIMIT GREATEST(COALESCE(p_limit, 50), 1) OFFSET GREATEST(COALESCE(p_offset, 0), 0)) x), '[]'::jsonb)
    INTO v_total, v_linhas;

  RETURN jsonb_build_object('sucesso', true, 'dados', jsonb_build_object('total', v_total, 'linhas', v_linhas));
END $function$;

-- ───────────── Painel ─────────────
CREATE OR REPLACE FUNCTION public.rpc_abastecimento_painel(p_armazem_id uuid, p_status text[] DEFAULT NULL, p_tipo text DEFAULT NULL,
  p_data_de date DEFAULT NULL, p_data_ate date DEFAULT NULL, p_limit integer DEFAULT 50, p_offset integer DEFAULT 0)
RETURNS jsonb
LANGUAGE plpgsql
STABLE SECURITY DEFINER
SET search_path TO 'public'
AS $function$
DECLARE v_ctx jsonb; v_tenant uuid; cfg record; v_ind jsonb; v_docs jsonb; v_total integer;
  v_fuso CONSTANT text := 'America/Fortaleza';
BEGIN
  v_ctx := public._fn_abast_contexto(ARRAY['web.atividades.abastecimento:READ']);
  IF NOT (v_ctx->>'sucesso')::boolean THEN RETURN v_ctx; END IF;
  v_tenant := (v_ctx->>'tenant_id')::uuid;
  IF public._fn_abast_armazem(v_tenant, p_armazem_id) IS NULL THEN
    RETURN jsonb_build_object('sucesso', false, 'codigo', 'ARMAZEM_NAO_ENCONTRADO', 'mensagem', 'Armazém não encontrado.');
  END IF;
  SELECT * INTO cfg FROM public._fn_abast_config(v_tenant, p_armazem_id);

  SELECT jsonb_build_object(
    'documentos_abertos', (SELECT count(*) FROM public.abastecimento a
                            WHERE a.tenant_id = v_tenant AND a.armazem_id = p_armazem_id AND a.status IN ('GERADO', 'EM_EXECUCAO')),
    'tarefas_abertas', count(*) FILTER (WHERE x.etapa IN ('AGUARDANDO_DESCIDA', 'PRONTA', 'AGUARDANDO_DEVOLUCAO')),
    'aguardando_descida', count(*) FILTER (WHERE x.etapa = 'AGUARDANDO_DESCIDA'),
    'prontas', count(*) FILTER (WHERE x.etapa = 'PRONTA'),
    'aguardando_devolucao', count(*) FILTER (WHERE x.etapa = 'AGUARDANDO_DEVOLUCAO'),
    'hus_staging', count(DISTINCT x.hu_id) FILTER (WHERE x.etapa IN ('PRONTA', 'AGUARDANDO_DEVOLUCAO') AND x.endereco_atual_id = cfg.staging_id),
    'hus_staging_atencao', count(DISTINCT x.hu_id) FILTER (WHERE x.etapa IN ('PRONTA', 'AGUARDANDO_DEVOLUCAO') AND x.endereco_atual_id = cfg.staging_id
                              AND x.staging_desde < now() - make_interval(mins => cfg.prazo_min)
                              AND x.staging_desde >= now() - make_interval(mins => cfg.prazo_min * 2)),
    'hus_staging_atrasadas', count(DISTINCT x.hu_id) FILTER (WHERE x.etapa IN ('PRONTA', 'AGUARDANDO_DEVOLUCAO') AND x.endereco_atual_id = cfg.staging_id
                              AND x.staging_desde < now() - make_interval(mins => cfg.prazo_min * 2)),
    'pct_hu_inteira_7d', round(100.0 * count(*) FILTER (WHERE x.etapa = 'CONCLUIDA' AND x.caminho = 'INTEIRA' AND x.updated_at >= now() - interval '7 days')
                               / NULLIF(count(*) FILTER (WHERE x.etapa = 'CONCLUIDA' AND x.updated_at >= now() - interval '7 days'), 0), 1),
    'posicoes_liberadas_hoje', count(*) FILTER (WHERE (x.updated_at AT TIME ZONE v_fuso)::date = (now() AT TIME ZONE v_fuso)::date
                              AND ((x.etapa = 'CONCLUIDA' AND x.caminho = 'INTEIRA') OR (x.staging_desde IS NOT NULL
                                   AND (x.staging_desde AT TIME ZONE v_fuso)::date = (now() AT TIME ZONE v_fuso)::date))),
    'necessidades', (SELECT count(*) FROM public.picking_produto pp
                      JOIN public.produto pr ON pr.id = pp.produto_id AND pr.ativo
                      CROSS JOIN LATERAL (SELECT COALESCE(sum(eg.quantidade_total), 0) AS saldo FROM public.estoque_geral eg
                              WHERE eg.endereco_id = pp.endereco_id AND eg.produto_id = pp.produto_id) sp
                      WHERE pp.tenant_id = v_tenant AND pp.armazem_id = p_armazem_id AND pp.ativo
                        AND pp.empresa_id = (SELECT az.empresa_id FROM public.armazem az WHERE az.id = p_armazem_id)
                        AND sp.saldo <= pp.est_minimo AND sp.saldo < pp.est_maximo
                        AND NOT EXISTS (SELECT 1 FROM public.tarefa t JOIN public.tipo_tarefa tt ON tt.id = t.tipo_tarefa_id AND tt.codigo = 'ABAST'
                                         WHERE t.tenant_id = v_tenant AND t.produto_id = pp.produto_id AND t.id_local_destino = pp.endereco_id
                                           AND t.status IN ('CRIADA', 'ATRIBUIDA', 'EM_ANDAMENTO', 'PAUSADA'))),
    'hus_abertas_pulmao', (SELECT count(DISTINCT h.id) FROM public.hu h
                            JOIN public.endereco e ON e.id = h.endereco_id AND e.armazem_id = p_armazem_id AND e.tipo_endereco = 'PULMAO'
                           WHERE h.tenant_id = v_tenant AND h.status = 'ARMAZENADA'
                             AND EXISTS (SELECT 1 FROM public.hu_evento he WHERE he.hu_id = h.id AND he.evento = 'RETIRADA_ABASTECIMENTO')),
    'modo', cfg.modo, 'staging', cfg.staging_desc, 'prazo_staging_min', cfg.prazo_min)
    INTO v_ind
    FROM public.abast_tarefa x
   WHERE x.tenant_id = v_tenant AND x.armazem_id = p_armazem_id;

  WITH d AS (
    SELECT a.*, u.nome AS criado_por_nome,
           (SELECT count(*) FROM public.tarefa t WHERE t.id_documento_origem = a.id AND t.tipo_documento_origem = 'ABASTECIMENTO'
              AND t.tipo_tarefa_id IN (SELECT id FROM public.tipo_tarefa WHERE tenant_id = v_tenant AND codigo = 'ABAST')) AS tarefas,
           (SELECT count(*) FROM public.abast_tarefa x WHERE x.abastecimento_id = a.id AND x.etapa = 'CONCLUIDA') AS concluidas,
           (SELECT count(*) FROM public.abast_tarefa x WHERE x.abastecimento_id = a.id AND x.etapa IN ('AGUARDANDO_DESCIDA', 'PRONTA', 'AGUARDANDO_DEVOLUCAO')) AS abertas,
           (SELECT count(*) FROM public.abast_tarefa x WHERE x.abastecimento_id = a.id AND x.etapa = 'AGUARDANDO_DEVOLUCAO') AS aguardando_devolucao
      FROM public.abastecimento a LEFT JOIN public.usuario u ON u.id = a.criado_por
     WHERE a.tenant_id = v_tenant AND a.armazem_id = p_armazem_id
       AND (p_status IS NULL OR a.status::text = ANY (p_status))
       AND (p_tipo IS NULL OR a.tipo::text = p_tipo)
       AND (p_data_de IS NULL OR (a.criado_em AT TIME ZONE v_fuso)::date >= p_data_de)
       AND (p_data_ate IS NULL OR (a.criado_em AT TIME ZONE v_fuso)::date <= p_data_ate))
  SELECT (SELECT count(*) FROM d),
         COALESCE((SELECT jsonb_agg(jsonb_build_object('id', x.id, 'tipo', x.tipo, 'status', x.status, 'criado_em', x.criado_em,
                     'criado_por', x.criado_por_nome, 'finalizado_em', x.finalizado_em, 'observacao', x.observacao,
                     'total_itens', x.total_itens, 'tarefas', x.tarefas, 'concluidas', x.concluidas, 'abertas', x.abertas,
                     'aguardando_devolucao', x.aguardando_devolucao) ORDER BY x.criado_em DESC)
                   FROM (SELECT * FROM d ORDER BY d.criado_em DESC
                          LIMIT GREATEST(COALESCE(p_limit, 50), 1) OFFSET GREATEST(COALESCE(p_offset, 0), 0)) x), '[]'::jsonb)
    INTO v_total, v_docs;

  RETURN jsonb_build_object('sucesso', true, 'dados', jsonb_build_object('indicadores', v_ind, 'total', v_total, 'documentos', v_docs));
END $function$;

-- ───────────── Detalhe ─────────────
CREATE OR REPLACE FUNCTION public.rpc_abastecimento_detalhe(p_abastecimento_id uuid)
RETURNS jsonb
LANGUAGE plpgsql
STABLE SECURITY DEFINER
SET search_path TO 'public'
AS $function$
DECLARE v_ctx jsonb; v_tenant uuid; v_doc jsonb;
BEGIN
  v_ctx := public._fn_abast_contexto(ARRAY['web.atividades.abastecimento:READ']);
  IF NOT (v_ctx->>'sucesso')::boolean THEN RETURN v_ctx; END IF;
  v_tenant := (v_ctx->>'tenant_id')::uuid;

  SELECT jsonb_build_object('id', a.id, 'tipo', a.tipo, 'status', a.status, 'criado_em', a.criado_em, 'criado_por', u.nome,
           'finalizado_em', a.finalizado_em, 'observacao', a.observacao, 'armazem_id', a.armazem_id, 'armazem', az.descricao,
           'total_tarefas', a.total_tarefas, 'total_itens', a.total_itens, 'origem_tarefa_id', a.origem_tarefa_id)
    INTO v_doc
    FROM public.abastecimento a LEFT JOIN public.usuario u ON u.id = a.criado_por LEFT JOIN public.armazem az ON az.id = a.armazem_id
   WHERE a.id = p_abastecimento_id AND a.tenant_id = v_tenant;
  IF v_doc IS NULL THEN
    RETURN jsonb_build_object('sucesso', false, 'codigo', 'ABASTECIMENTO_NAO_ENCONTRADO', 'mensagem', 'Abastecimento não encontrado.');
  END IF;

  RETURN jsonb_build_object('sucesso', true, 'dados', jsonb_build_object(
    'documento', v_doc,
    'tarefas', COALESCE((
      SELECT jsonb_agg(public._fn_abast_item_json(x.tarefa_id) || jsonb_build_object(
               'responsavel', (SELECT us.nome FROM public.tarefa_atribuicao ta JOIN public.usuario us ON us.id = ta.usuario_id
                                WHERE ta.tarefa_id = x.tarefa_id AND ta.liberado_em IS NULL ORDER BY ta.atribuido_em DESC LIMIT 1),
               'descer', (SELECT jsonb_build_object('tarefa_id', t.id, 'status', t.status,
                            'responsavel', (SELECT us.nome FROM public.tarefa_atribuicao ta JOIN public.usuario us ON us.id = ta.usuario_id
                                             WHERE ta.tarefa_id = t.id AND ta.liberado_em IS NULL ORDER BY ta.atribuido_em DESC LIMIT 1))
                            FROM public.tarefa t WHERE t.id = x.tarefa_descer_id),
               'devolver', (SELECT jsonb_build_object('tarefa_id', t.id, 'status', t.status,
                            'responsavel', (SELECT us.nome FROM public.tarefa_atribuicao ta JOIN public.usuario us ON us.id = ta.usuario_id
                                             WHERE ta.tarefa_id = t.id AND ta.liberado_em IS NULL ORDER BY ta.atribuido_em DESC LIMIT 1))
                            FROM public.tarefa t WHERE t.id = x.tarefa_devolver_id),
               'execucoes', COALESCE((
                  SELECT jsonb_agg(jsonb_build_object('execucao_id', te.id, 'etapa', tt.codigo, 'concluido_em', te.concluido_em,
                           'usuario', us.nome, 'quantidade', te.quantidade_executada, 'sku', pr.sku,
                           'de', eo.descricao, 'para', ed.descricao, 'hu', hh.codigo_hu,
                           'sistema', te.executado_por = 'SISTEMA') ORDER BY te.concluido_em, te.id)
                    FROM public.tarefa_execucao te
                    JOIN public.tarefa t2 ON t2.id = te.tarefa_id
                    JOIN public.tipo_tarefa tt ON tt.id = t2.tipo_tarefa_id
                    LEFT JOIN public.estoque_movimento em ON em.tarefa_execucao_id = te.id
                    LEFT JOIN public.produto pr ON pr.id = COALESCE(em.produto_id, t2.produto_id)
                    LEFT JOIN public.usuario us ON us.id = te.usuario_id
                    LEFT JOIN public.endereco eo ON eo.id = te.endereco_origem_id
                    LEFT JOIN public.endereco ed ON ed.id = te.endereco_destino_id
                    LEFT JOIN public.hu hh ON hh.id = te.hu AND te.hu <> public.hu_padrao()
                   WHERE te.tarefa_id IN (x.tarefa_id, x.tarefa_descer_id, x.tarefa_devolver_id) AND te.status = 'CONCLUIDA'), '[]'::jsonb))
             ORDER BY x.created_at, x.tarefa_id)
        FROM public.abast_tarefa x WHERE x.abastecimento_id = p_abastecimento_id), '[]'::jsonb),
    -- Tarefas antigas (geradas antes do plano novo, sem abast_tarefa)
    'tarefas_antigas', COALESCE((
      SELECT jsonb_agg(jsonb_build_object('tarefa_id', t.id, 'status', t.status, 'sku', p.sku, 'descricao', p.descricao,
               'origem', eo.descricao, 'picking', ed.descricao, 'quantidade', t.quantidade_requerida,
               'executada', t.quantidade_executada) ORDER BY t.criado_em)
        FROM public.tarefa t JOIN public.produto p ON p.id = t.produto_id
        LEFT JOIN public.endereco eo ON eo.id = t.id_local_origem LEFT JOIN public.endereco ed ON ed.id = t.id_local_destino
       WHERE t.tenant_id = v_tenant AND t.id_documento_origem = p_abastecimento_id
         AND NOT EXISTS (SELECT 1 FROM public.abast_tarefa x WHERE p_abastecimento_id = x.abastecimento_id
                           AND t.id IN (x.tarefa_id, x.tarefa_descer_id, x.tarefa_devolver_id))), '[]'::jsonb)));
END $function$;

-- ───────────── Cancelar ─────────────
CREATE OR REPLACE FUNCTION public._fn_abast_cancelar_tarefas(p_tenant uuid, p_tarefas uuid[], p_usuario uuid)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public'
AS $function$
DECLARE v_bloq jsonb; v_n integer := 0; v_dev integer;
BEGIN
  -- Recusa: coleta pendente da tela antiga, ou modo direto com a tarefa em execução (o empilhador termina ou devolve antes)
  SELECT jsonb_agg(jsonb_build_object('tarefa_id', t.id, 'sku', p.sku, 'picking', e.descricao,
           'motivo', CASE WHEN EXISTS (SELECT 1 FROM public.tarefa_execucao te WHERE te.tarefa_id = t.id AND te.status = 'COLETA_PENDENTE')
                          THEN 'Coleta pendente' ELSE 'Em execução no modo direto' END))
    INTO v_bloq
    FROM public.tarefa t
    JOIN public.produto p ON p.id = t.produto_id
    LEFT JOIN public.endereco e ON e.id = t.id_local_destino
    LEFT JOIN public.abast_tarefa a ON a.tarefa_id = t.id
   WHERE t.id = ANY (p_tarefas) AND t.status NOT IN ('CONCLUIDA', 'CANCELADA')
     AND (EXISTS (SELECT 1 FROM public.tarefa_execucao te WHERE te.tarefa_id = t.id AND te.status = 'COLETA_PENDENTE')
          OR (a.modo_execucao = 'DIRETO' AND a.etapa = 'PRONTA' AND t.status = 'EM_ANDAMENTO'));
  IF v_bloq IS NOT NULL THEN
    RETURN jsonb_build_object('sucesso', false, 'codigo', 'ABAST_EM_EXECUCAO',
      'mensagem', 'Há tarefa em execução que não pode ser cancelada agora. O operador precisa terminar ou devolver a HU antes.',
      'dados', jsonb_build_object('tarefas', v_bloq));
  END IF;

  PERFORM set_config('app.cancelamento_origem', 'ABASTECIMENTO', true);
  UPDATE public.tarefa t SET status = 'CANCELADA', cancelado_por = p_usuario
   WHERE t.id = ANY (p_tarefas) AND t.status NOT IN ('CONCLUIDA', 'CANCELADA');
  GET DIAGNOSTICS v_n = ROW_COUNT;
  PERFORM set_config('app.cancelamento_origem', '', true);

  SELECT count(*) INTO v_dev FROM public.abast_tarefa a WHERE a.tarefa_id = ANY (p_tarefas) AND a.etapa = 'AGUARDANDO_DEVOLUCAO';
  RETURN jsonb_build_object('sucesso', true, 'codigo', 'ABASTECIMENTO_CANCELADO',
    'mensagem', CASE WHEN v_dev > 0 THEN format('%s tarefa(s) cancelada(s). %s HU está(ão) fora e aguarda(m) a devolução.', v_n, v_dev)
                     ELSE format('%s tarefa(s) cancelada(s). O saldo reservado voltou para o pulmão.', v_n) END,
    'dados', jsonb_build_object('canceladas', v_n, 'aguardando_devolucao', v_dev));
END $function$;
REVOKE ALL ON FUNCTION public._fn_abast_cancelar_tarefas(uuid, uuid[], uuid) FROM PUBLIC, anon, authenticated;

DROP FUNCTION IF EXISTS public.rpc_abastecimento_cancelar(uuid);
CREATE OR REPLACE FUNCTION public.rpc_abastecimento_cancelar(p_abastecimento_id uuid, p_motivo text DEFAULT NULL)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public'
AS $function$
DECLARE v_ctx jsonb; v_tenant uuid; v_usuario uuid; v_doc record; v_tarefas uuid[]; v_r jsonb;
BEGIN
  v_ctx := public._fn_abast_contexto(ARRAY['web.atividades.abastecimento.cancelar:EXECUTE']);
  IF NOT (v_ctx->>'sucesso')::boolean THEN RETURN v_ctx; END IF;
  v_tenant := (v_ctx->>'tenant_id')::uuid; v_usuario := (v_ctx->>'usuario_id')::uuid;
  PERFORM public._fn_exigir_acao('rpc_abastecimento_cancelar', ARRAY['web.atividades.abastecimento.cancelar:EXECUTE'], 'cancelar o abastecimento');

  SELECT * INTO v_doc FROM public.abastecimento WHERE id = p_abastecimento_id AND tenant_id = v_tenant FOR UPDATE;
  IF NOT FOUND THEN
    RETURN jsonb_build_object('sucesso', false, 'codigo', 'ABASTECIMENTO_NAO_ENCONTRADO', 'mensagem', 'Abastecimento não encontrado.');
  END IF;
  IF v_doc.status NOT IN ('GERADO', 'EM_EXECUCAO') THEN
    RETURN jsonb_build_object('sucesso', false, 'codigo', 'ABASTECIMENTO_STATUS_INVALIDO',
      'mensagem', 'Este abastecimento já está finalizado ou cancelado.');
  END IF;

  -- Principais e descidas abertas; a devolução nunca é cancelada (a HU precisa voltar)
  SELECT array_agg(t.id ORDER BY t.id) INTO v_tarefas
    FROM public.tarefa t JOIN public.tipo_tarefa tt ON tt.id = t.tipo_tarefa_id
   WHERE t.tenant_id = v_tenant AND t.id_documento_origem = p_abastecimento_id
     AND t.status NOT IN ('CONCLUIDA', 'CANCELADA') AND tt.codigo IN ('ABAST', 'ABAST-DESC');
  IF v_tarefas IS NULL THEN
    RETURN jsonb_build_object('sucesso', false, 'codigo', 'NADA_A_CANCELAR',
      'mensagem', 'Não há tarefa aberta para cancelar; só falta devolver a HU.');
  END IF;

  v_r := public._fn_abast_cancelar_tarefas(v_tenant, v_tarefas, v_usuario);
  IF (v_r->>'sucesso')::boolean AND NULLIF(btrim(p_motivo), '') IS NOT NULL THEN
    UPDATE public.abastecimento SET observacao = concat_ws(E'\n', observacao, 'Cancelado: ' || btrim(p_motivo)) WHERE id = p_abastecimento_id;
  END IF;
  RETURN v_r;
END $function$;

CREATE OR REPLACE FUNCTION public.rpc_abastecimento_cancelar_tarefa(p_tarefa_id uuid)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public'
AS $function$
DECLARE v_ctx jsonb; v_tenant uuid; v_usuario uuid; v_ok boolean;
BEGIN
  v_ctx := public._fn_abast_contexto(ARRAY['web.atividades.abastecimento.cancelar:EXECUTE']);
  IF NOT (v_ctx->>'sucesso')::boolean THEN RETURN v_ctx; END IF;
  v_tenant := (v_ctx->>'tenant_id')::uuid; v_usuario := (v_ctx->>'usuario_id')::uuid;
  PERFORM public._fn_exigir_acao('rpc_abastecimento_cancelar_tarefa', ARRAY['web.atividades.abastecimento.cancelar:EXECUTE'], 'cancelar o abastecimento');
  SELECT true INTO v_ok FROM public.tarefa t JOIN public.tipo_tarefa tt ON tt.id = t.tipo_tarefa_id
   WHERE t.id = p_tarefa_id AND t.tenant_id = v_tenant AND t.tipo_documento_origem = 'ABASTECIMENTO' AND tt.codigo IN ('ABAST', 'ABAST-DESC');
  IF NOT FOUND THEN
    RETURN jsonb_build_object('sucesso', false, 'codigo', 'TAREFA_NAO_ENCONTRADA', 'mensagem', 'Tarefa de abastecimento não encontrada.');
  END IF;
  RETURN public._fn_abast_cancelar_tarefas(v_tenant, ARRAY[p_tarefa_id], v_usuario);
END $function$;

-- ───────────── Reativo: pedido da separação vira tarefa ─────────────
CREATE OR REPLACE FUNCTION public.rpc_separacao_solicitar_abastecimento(p_tenant_id uuid, p_tarefa_id uuid, p_motivo_ocorrencia_id uuid,
  p_observacao text DEFAULT NULL::text, p_usuario_id uuid DEFAULT NULL::uuid)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public'
AS $function$
DECLARE v_usuario uuid; v_t record; v_picking uuid; v_armazem uuid; v_falta numeric; v_r jsonb;
BEGIN
  PERFORM public.assert_tenant_access(p_tenant_id);
  v_usuario := public._fn_usuario_chamador(p_tenant_id, p_usuario_id);
  SELECT t.* INTO v_t FROM public.tarefa t WHERE t.id = p_tarefa_id AND t.tenant_id = p_tenant_id;
  IF NOT FOUND THEN
    RETURN jsonb_build_object('sucesso', false, 'codigo', 'TAREFA_NAO_ENCONTRADA', 'mensagem', 'Tarefa não encontrada.');
  END IF;

  INSERT INTO public.tarefa_evento_execucao (tenant_id, tarefa_id, tipo_evento, timestamp_evento, carga_util, created_by)
  VALUES (p_tenant_id, p_tarefa_id, 'SOLICITAR_ABASTECIMENTO', now(),
          jsonb_build_object('motivo_ocorrencia_id', p_motivo_ocorrencia_id, 'produto_id', v_t.produto_id,
                             'usuario_id', v_usuario, 'observacao', NULLIF(btrim(p_observacao), '')),
          v_usuario);

  v_armazem := COALESCE(v_t.armazem_id, (SELECT e.armazem_id FROM public.endereco e WHERE e.id = v_t.id_local_origem));
  SELECT pp.endereco_id INTO v_picking FROM public.picking_produto pp
   WHERE pp.tenant_id = p_tenant_id AND pp.armazem_id = v_armazem AND pp.produto_id = v_t.produto_id AND pp.ativo
   ORDER BY (pp.endereco_id = v_t.id_local_origem) DESC, pp.picking_adicional LIMIT 1;
  IF v_picking IS NULL OR v_t.produto_id IS NULL THEN
    RETURN jsonb_build_object('sucesso', true, 'codigo', 'ABASTECIMENTO_SOLICITADO',
      'mensagem', 'Solicitação registrada. O produto não tem picking neste armazém; o gestor precisa mapear.');
  END IF;

  v_falta := GREATEST(COALESCE(v_t.quantidade_requerida, 0) - COALESCE(v_t.quantidade_executada, 0), 0);
  v_r := public._fn_abast_gerar(p_tenant_id, v_t.empresa_id, v_armazem, 'REATIVO', ARRAY[v_picking], v_usuario,
           v_falta, p_tarefa_id, NULLIF(btrim(p_observacao), ''), NULL);

  RETURN jsonb_build_object('sucesso', true,
    'codigo', CASE v_r->>'codigo' WHEN 'ABASTECIMENTO_GERADO' THEN 'ABASTECIMENTO_GERADO'
                                  WHEN 'ABASTECIMENTO_SEM_ORIGEM' THEN 'ABASTECIMENTO_SEM_SALDO'
                                  ELSE 'ABASTECIMENTO_A_CAMINHO' END,
    'mensagem', CASE v_r->>'codigo'
      WHEN 'ABASTECIMENTO_GERADO' THEN 'Abastecimento pedido: a tarefa urgente já está na fila do coletor.'
      WHEN 'ABASTECIMENTO_SEM_ORIGEM' THEN format('Solicitação registrada. %s; o gestor vê na fila do painel.',
                                                  COALESCE(v_r->'dados'->'sem_origem'->0->>'motivo', 'Sem saldo no pulmão'))
      ELSE 'Solicitação registrada. Já há abastecimento a caminho deste picking.' END,
    'dados', v_r->'dados');
END $function$;

-- ───────────── Tela antiga: fn_gerar_abastecimento vira casca do núcleo ─────────────
-- Simular devolve o formato antigo; gravar usa só os pickings (destino) enviados e recalcula origem e quantidade.
CREATE OR REPLACE FUNCTION public.fn_gerar_abastecimento(p_tenant_id uuid, p_empresa_id uuid, p_armazem_id uuid, p_tipo text,
  p_usuario_id uuid, p_simular boolean DEFAULT true, p_itens jsonb DEFAULT NULL::jsonb)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public'
AS $function$
DECLARE v_usuario uuid; v_pickings uuid[]; v_r jsonb; v_lista jsonb;
BEGIN
  IF NOT COALESCE(p_simular, false) THEN
    PERFORM public._fn_exigir_acao('fn_gerar_abastecimento', '{web.atividades.abastecimento.gerar:EXECUTE,web.atividades.mov-saida.abastecer:EXECUTE}'::text[], 'gerar abastecimento');
  END IF;
  PERFORM public.assert_tenant_match(p_tenant_id);
  IF p_tipo NOT IN ('CORRETIVO', 'PREVENTIVO') THEN
    RETURN jsonb_build_object('sucesso', false, 'codigo', 'TIPO_INVALIDO', 'mensagem', 'Escolha Corretivo ou Preventivo.');
  END IF;

  IF COALESCE(p_simular, true) THEN
    SELECT COALESCE(jsonb_agg(jsonb_build_object(
             'produto_id', s.produto_id, 'origem', s.endereco_origem_id, 'destino', s.picking_endereco_id,
             'quantidade', s.quantidade, 'sku', p.sku, 'descricao', p.descricao,
             'endereco_origem_desc', eo.descricao, 'endereco_destino_desc', ed.descricao,
             'saldo_picking', s.saldo_picking,
             'saldo_pulmao', (SELECT COALESCE(sum(eg.quantidade_disponivel), 0) FROM public.estoque_geral eg
                               JOIN public.endereco e2 ON e2.id = eg.endereco_id
                              WHERE eg.tenant_id = p_tenant_id AND eg.empresa_id = p_empresa_id AND eg.produto_id = s.produto_id
                                AND e2.armazem_id = p_armazem_id AND e2.tipo_endereco = 'PULMAO'),
             'est_minimo', s.est_minimo, 'est_maximo', s.est_maximo, 'em_separacao', s.demanda,
             'setor_id', ed.setor_id, 'setor_descricao', st.descricao,
             'hu', h.codigo_hu, 'unidade', s.unidade, 'caminho', s.caminho, 'motivo', s.motivo) ORDER BY s.ordem), '[]'::jsonb)
      INTO v_lista
      FROM public._fn_abast_sugerir(p_tenant_id, p_empresa_id, p_armazem_id, p_tipo) s
      JOIN public.produto p ON p.id = s.produto_id
      JOIN public.endereco eo ON eo.id = s.endereco_origem_id
      JOIN public.endereco ed ON ed.id = s.picking_endereco_id
      LEFT JOIN public.setor st ON st.id = ed.setor_id
      LEFT JOIN public.hu h ON h.id = s.hu_id AND s.hu_id <> public.hu_padrao()
     WHERE NOT s.sem_origem;
    RETURN jsonb_build_object('sucesso', true, 'codigo', 'SIMULACAO_OK',
      'mensagem', jsonb_array_length(v_lista) || ' item(ns) identificado(s) para abastecimento.', 'dados', v_lista);
  END IF;

  v_usuario := public._fn_usuario_chamador(p_tenant_id, p_usuario_id);
  IF p_itens IS NOT NULL AND jsonb_typeof(p_itens) = 'array' THEN
    SELECT array_agg(DISTINCT (i->>'destino')::uuid) INTO v_pickings FROM jsonb_array_elements(p_itens) i WHERE i->>'destino' IS NOT NULL;
  END IF;
  v_r := public._fn_abast_gerar(p_tenant_id, p_empresa_id, p_armazem_id, p_tipo, v_pickings, v_usuario, NULL, NULL, NULL, NULL);
  IF NOT (v_r->>'sucesso')::boolean THEN RETURN v_r; END IF;
  RETURN jsonb_build_object('sucesso', true, 'codigo', 'ABASTECIMENTO_GERADO', 'mensagem', v_r->>'mensagem',
    'dados', jsonb_build_object('abastecimento_id', v_r->'dados'->'abastecimento_id',
                                'total_tarefas', v_r->'dados'->'total_tarefas', 'total_itens', v_r->'dados'->'total_itens'));
END $function$;

GRANT EXECUTE ON FUNCTION public.rpc_abastecimento_simular(uuid, text, uuid[], uuid[]) TO authenticated;
GRANT EXECUTE ON FUNCTION public.rpc_abastecimento_gerar(uuid, text, uuid[], uuid, uuid, text, jsonb) TO authenticated;
GRANT EXECUTE ON FUNCTION public.rpc_abastecimento_fila(uuid, text, text, integer, integer) TO authenticated;
GRANT EXECUTE ON FUNCTION public.rpc_abastecimento_painel(uuid, text[], text, date, date, integer, integer) TO authenticated;
GRANT EXECUTE ON FUNCTION public.rpc_abastecimento_detalhe(uuid) TO authenticated;
GRANT EXECUTE ON FUNCTION public.rpc_abastecimento_cancelar(uuid, text) TO authenticated;
GRANT EXECUTE ON FUNCTION public.rpc_abastecimento_cancelar_tarefa(uuid) TO authenticated;
REVOKE ALL ON FUNCTION public.rpc_abastecimento_simular(uuid, text, uuid[], uuid[]) FROM anon;
REVOKE ALL ON FUNCTION public.rpc_abastecimento_gerar(uuid, text, uuid[], uuid, uuid, text, jsonb) FROM anon;
REVOKE ALL ON FUNCTION public.rpc_abastecimento_fila(uuid, text, text, integer, integer) FROM anon;
REVOKE ALL ON FUNCTION public.rpc_abastecimento_painel(uuid, text[], text, date, date, integer, integer) FROM anon;
REVOKE ALL ON FUNCTION public.rpc_abastecimento_detalhe(uuid) FROM anon;
REVOKE ALL ON FUNCTION public.rpc_abastecimento_cancelar(uuid, text) FROM anon;
REVOKE ALL ON FUNCTION public.rpc_abastecimento_cancelar_tarefa(uuid) FROM anon;
