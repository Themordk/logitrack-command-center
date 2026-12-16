-- Movimentos verticais · parte 4: motor único de movimentação de pulmão (F0).
-- Funções internas (sem EXECUTE para o cliente). As RPCs do coletor e da web (partes 5 e 6) só identificam quem chama,
-- conferem permissão e chamam este motor. Molde: _fn_abast_mover (abastecimento com HU).
--   I1 uma HU, um endereço · I2 picking não guarda HU · I3 hu_item = estoque da HU · I4 só move o disponível · I5 tudo deixa rastro

-- ───────────── Idempotência e registro de recusas ─────────────
CREATE OR REPLACE FUNCTION public._fn_mov_op_ler(p_tenant uuid, p_id_operacao uuid)
RETURNS jsonb
LANGUAGE sql
STABLE SECURITY DEFINER
SET search_path TO 'public'
AS $function$
  SELECT o.resposta || jsonb_build_object('repetida', true) FROM public.mov_operacao o
   WHERE p_id_operacao IS NOT NULL AND o.tenant_id = p_tenant AND o.id_operacao = p_id_operacao AND o.sucesso;
$function$;

-- Grava sucesso e recusa (a recusa pode ser sobrescrita por uma nova tentativa com o mesmo id; o sucesso, nunca).
CREATE OR REPLACE FUNCTION public._fn_mov_op_gravar(p_tenant uuid, p_id_operacao uuid, p_rpc text, p_usuario uuid, p_armazem uuid, p_resposta jsonb)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public'
AS $function$
BEGIN
  IF p_id_operacao IS NOT NULL THEN
    INSERT INTO public.mov_operacao (tenant_id, id_operacao, rpc, usuario_id, armazem_id, sucesso, codigo, resposta)
    VALUES (p_tenant, p_id_operacao, p_rpc, p_usuario, p_armazem, COALESCE((p_resposta->>'sucesso')::boolean, false),
            p_resposta->>'codigo', p_resposta)
    ON CONFLICT (tenant_id, id_operacao) DO UPDATE
       SET sucesso = EXCLUDED.sucesso, codigo = EXCLUDED.codigo, resposta = EXCLUDED.resposta, updated_at = now()
     WHERE NOT mov_operacao.sucesso;
  END IF;
  RETURN p_resposta;
END $function$;

-- Erro de negócio no formato padrão (para RAISE dentro do motor)
CREATE OR REPLACE FUNCTION public._fn_mov_falha(p_codigo text, p_mensagem text, p_extra jsonb DEFAULT NULL)
RETURNS void
LANGUAGE plpgsql
AS $function$
BEGIN
  RAISE EXCEPTION USING ERRCODE = 'P0001',
    MESSAGE = (jsonb_build_object('codigo', p_codigo, 'mensagem', p_mensagem) || COALESCE(p_extra, '{}'::jsonb))::text;
END $function$;

-- Converte exceção de negócio (P0001 com JSON) na resposta padrão; outras exceções seguem.
CREATE OR REPLACE FUNCTION public._fn_mov_erro_json(p_sqlstate text, p_mensagem text)
RETURNS jsonb
LANGUAGE plpgsql
IMMUTABLE
AS $function$
DECLARE v jsonb;
BEGIN
  IF p_sqlstate = 'P0001' THEN
    BEGIN
      v := p_mensagem::jsonb;
      IF v ? 'codigo' THEN RETURN jsonb_build_object('sucesso', false) || v; END IF;
    EXCEPTION WHEN others THEN NULL;
    END;
  END IF;
  RETURN NULL;
END $function$;

-- ───────────── hu_item: creditar (o baixar reaproveita _fn_abast_hu_item_baixar) ─────────────
CREATE OR REPLACE FUNCTION public._fn_mov_hu_item_creditar(p_tenant uuid, p_hu uuid, p_produto uuid, p_lote text, p_validade date,
  p_fabricacao date, p_qtd numeric, p_execucao uuid, p_usuario uuid)
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public'
AS $function$
DECLARE v_id uuid;
BEGIN
  IF p_hu IS NULL OR p_hu = public.hu_padrao() OR p_qtd <= 0 THEN RETURN; END IF;
  SELECT hi.id INTO v_id FROM public.hu_item hi
   WHERE hi.hu_id = p_hu AND hi.produto_id = p_produto AND hi.lote = COALESCE(p_lote, '')
     AND hi.data_validade = COALESCE(p_validade, DATE '1900-01-01') AND hi.data_fabricacao = COALESCE(p_fabricacao, DATE '1900-01-01')
   ORDER BY hi.created_at LIMIT 1 FOR UPDATE;
  IF v_id IS NOT NULL THEN
    UPDATE public.hu_item SET quantidade = quantidade + p_qtd, updated_at = now() WHERE id = v_id;
  ELSE
    INSERT INTO public.hu_item (tenant_id, hu_id, produto_id, tarefa_execucao_id, quantidade, lote, data_validade, data_fabricacao, created_by)
    VALUES (p_tenant, p_hu, p_produto, p_execucao, p_qtd, COALESCE(p_lote, ''), COALESCE(p_validade, DATE '1900-01-01'),
            COALESCE(p_fabricacao, DATE '1900-01-01'), p_usuario);
  END IF;
END $function$;

-- ───────────── Tipo de tarefa e tarefa do movimento ─────────────
CREATE OR REPLACE FUNCTION public._fn_mov_criar_tarefa(p_tenant uuid, p_empresa uuid, p_armazem uuid, p_tipo_codigo text, p_produto uuid,
  p_quantidade numeric, p_origem uuid, p_destino uuid, p_usuario uuid, p_tipo_doc text DEFAULT 'MOV_AVULSO', p_doc uuid DEFAULT NULL,
  p_status text DEFAULT 'CONCLUIDA')
RETURNS uuid
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public'
AS $function$
DECLARE v_tipo uuid; v_id uuid;
BEGIN
  SELECT tt.id INTO v_tipo FROM public.tipo_tarefa tt
   WHERE tt.tenant_id = p_tenant AND tt.codigo = p_tipo_codigo AND tt.ativo ORDER BY tt.id LIMIT 1;
  IF v_tipo IS NULL THEN
    PERFORM public._fn_mov_falha('TIPO_TAREFA_NAO_CONFIGURADO',
      format('O tipo de tarefa %s não está configurado nesta empresa. Peça ao administrador.', p_tipo_codigo));
  END IF;
  INSERT INTO public.tarefa (tenant_id, empresa_id, tipo_tarefa_id, produto_id, armazem_id, quantidade_requerida, quantidade_executada,
                             status, prioridade_tarefa, criado_em, concluido_em, criado_por, id_local_origem, id_local_destino,
                             tipo_documento_origem, id_documento_origem)
  VALUES (p_tenant, p_empresa, v_tipo, p_produto, p_armazem, p_quantidade,
          CASE WHEN p_status = 'CONCLUIDA' THEN p_quantidade ELSE 0 END,
          p_status::public.enum_status_tarefa, 'NORMAL', now(), CASE WHEN p_status = 'CONCLUIDA' THEN now() END, p_usuario,
          p_origem, p_destino, p_tipo_doc, p_doc)
  RETURNING id INTO v_id;
  RETURN v_id;
END $function$;

-- ───────────── Pendências (generaliza fn_mudanca_picking_pendencias) ─────────────
-- Tarefas abertas que tocam os endereços ou as HUs. p_incluir_separacao = false ignora separação/conferência/expedição,
-- que protegem o saldo por reserva (só o disponível se move).
CREATE OR REPLACE FUNCTION public._fn_mov_pendencias(p_tenant uuid, p_enderecos uuid[], p_hus uuid[], p_incluir_separacao boolean DEFAULT false,
  p_ignorar_tarefa uuid DEFAULT NULL)
RETURNS jsonb
LANGUAGE sql
STABLE SECURITY DEFINER
SET search_path TO 'public'
AS $function$
  SELECT COALESCE(jsonb_agg(x ORDER BY x->>'tipo_tarefa'), '[]'::jsonb) FROM (
    SELECT DISTINCT jsonb_build_object('tarefa_id', t.id, 'tipo_tarefa', tt.descricao, 'categoria', tt.categoria::text,
             'status', t.status::text, 'endereco', e.descricao) AS x
      FROM public.tarefa t
      JOIN public.tipo_tarefa tt ON tt.id = t.tipo_tarefa_id
      LEFT JOIN public.tarefa_execucao te ON te.tarefa_id = t.id AND te.tenant_id = t.tenant_id
      LEFT JOIN public.endereco e ON e.tenant_id = p_tenant AND e.id = ANY (COALESCE(p_enderecos, '{}'))
             AND e.id IN (t.id_local_origem, t.id_local_destino, te.endereco_origem_id, te.endereco_destino_id)
     WHERE t.tenant_id = p_tenant
       AND t.id IS DISTINCT FROM p_ignorar_tarefa
       AND (t.status IN ('CRIADA', 'ATRIBUIDA', 'EM_ANDAMENTO', 'PAUSADA', 'DIVERGENTE')
            OR te.status IN ('ATRIBUIDA', 'EM_ANDAMENTO', 'PAUSADA', 'COLETA_PENDENTE'))
       AND (p_incluir_separacao OR COALESCE(tt.categoria::text, '') NOT IN ('SEPARACAO', 'CONFERENCIA', 'EXPEDICAO'))
       AND (e.id IS NOT NULL OR te.hu = ANY (COALESCE(p_hus, '{}')))
    UNION
    SELECT DISTINCT jsonb_build_object('tarefa_id', a.tarefa_id, 'tipo_tarefa', 'Abastecimento', 'categoria', 'ABASTECIMENTO',
             'status', a.etapa, 'endereco', e.descricao)
      FROM public.abast_tarefa a LEFT JOIN public.endereco e ON e.id = a.endereco_atual_id
     WHERE a.tenant_id = p_tenant AND a.etapa IN ('AGUARDANDO_DESCIDA', 'PRONTA', 'AGUARDANDO_DEVOLUCAO')
       AND a.tarefa_id IS DISTINCT FROM p_ignorar_tarefa
       AND (a.hu_id = ANY (COALESCE(p_hus, '{}')) OR a.endereco_atual_id = ANY (COALESCE(p_enderecos, '{}'))
            OR a.endereco_origem_id = ANY (COALESCE(p_enderecos, '{}')))
    UNION
    SELECT DISTINCT jsonb_build_object('tarefa_id', m.tarefa_id, 'tipo_tarefa', 'Movimentação de pulmão', 'categoria', 'MOVIMENTACAO',
             'status', m.etapa, 'endereco', e.descricao)
      FROM public.ordem_movimentacao_tarefa m LEFT JOIN public.endereco e ON e.id = m.endereco_origem_id
     WHERE m.tenant_id = p_tenant AND m.etapa IN ('AGUARDANDO', 'EM_MOVIMENTO')
       AND m.tarefa_id IS DISTINCT FROM p_ignorar_tarefa
       AND (m.hu_origem_id = ANY (COALESCE(p_hus, '{}')) OR m.hu_destino_id = ANY (COALESCE(p_hus, '{}'))
            OR m.endereco_origem_id = ANY (COALESCE(p_enderecos, '{}')) OR m.endereco_destino_id = ANY (COALESCE(p_enderecos, '{}')))
    LIMIT 20) s;
$function$;

-- ───────────── Destino ─────────────
-- p_ctx: {modo: HU_INTEIRA | HU_NOVA | HU_EXISTENTE | PICKING | PALETIZAR, hu_id, hu_destino_id, empresa_id,
--         origem_endereco_id, itens: [{produto_id, lote, data_validade, quantidade}]}
CREATE OR REPLACE FUNCTION public._fn_mov_validar_destino(p_tenant uuid, p_armazem uuid, p_destino uuid, p_ctx jsonb)
RETURNS jsonb
LANGUAGE plpgsql
STABLE SECURITY DEFINER
SET search_path TO 'public'
AS $function$
DECLARE e record; c record; v_modo text := p_ctx->>'modo'; v_itens jsonb := COALESCE(p_ctx->'itens', '[]'::jsonb);
  v_cfg record; v_aval jsonb; v_cod text; i jsonb; v_pk jsonb; v_hu record; v_aceita jsonb;
BEGIN
  SELECT en.*, s.tipo::text AS setor_tipo INTO e FROM public.endereco en LEFT JOIN public.setor s ON s.id = en.setor_id
   WHERE en.id = p_destino AND en.tenant_id = p_tenant;
  IF NOT FOUND THEN
    RETURN jsonb_build_object('aceito', false, 'codigo', 'ENDERECO_NAO_ENCONTRADO', 'mensagem', 'Endereço de destino não encontrado.');
  END IF;
  IF e.armazem_id IS DISTINCT FROM p_armazem THEN
    RETURN jsonb_build_object('aceito', false, 'codigo', 'ENDERECO_OUTRO_ARMAZEM', 'mensagem', format('O endereço %s é de outro armazém.', e.descricao));
  END IF;
  IF NOT COALESCE(e.ativo, false) THEN
    RETURN jsonb_build_object('aceito', false, 'codigo', 'ENDERECO_INATIVO', 'mensagem', format('O endereço %s está inativo.', e.descricao));
  END IF;
  IF e.situacao::text = 'BLOQUEADO_INVENTARIO' THEN
    RETURN jsonb_build_object('aceito', false, 'codigo', 'ENDERECO_EM_INVENTARIO', 'mensagem', format('O endereço %s está em inventário.', e.descricao));
  END IF;
  IF e.situacao::text = 'BLOQUEADO' THEN
    RETURN jsonb_build_object('aceito', false, 'codigo', 'ENDERECO_BLOQUEADO', 'mensagem', format('O endereço %s está bloqueado.', e.descricao));
  END IF;
  SELECT * INTO v_cfg FROM public.armazem_config ac WHERE ac.tenant_id = p_tenant AND ac.armazem_id = p_armazem;
  IF p_destino IN (v_cfg.endereco_avaria_id, v_cfg.endereco_quarentena_id, v_cfg.endereco_cancelamento_id) THEN
    RETURN jsonb_build_object('aceito', false, 'codigo', 'ENDERECO_ESPECIAL',
      'mensagem', format('O endereço %s é de avaria, quarentena ou cancelamento e não recebe movimentação.', e.descricao));
  END IF;
  IF public._fn_endereco_eh_staging(p_destino) THEN
    RETURN jsonb_build_object('aceito', false, 'codigo', 'ENDERECO_STAGING', 'mensagem', format('O endereço %s é o staging do abastecimento.', e.descricao));
  END IF;

  -- Picking: só itens soltos (I2), pela regra do picking
  IF e.tipo_endereco::text = 'PICKING' THEN
    IF v_modo <> 'PICKING' THEN
      RETURN jsonb_build_object('aceito', false, 'codigo', 'PICKING_NAO_GUARDA_HU',
        'mensagem', format('O endereço %s é de picking e não guarda HU. Use Descer para o picking.', e.descricao));
    END IF;
    FOR i IN SELECT * FROM jsonb_array_elements(v_itens) LOOP
      v_pk := public._fn_picking_aceita(p_tenant, p_armazem, (i->>'produto_id')::uuid, p_destino, nullif(i->>'lote', ''),
                                        nullif(nullif(i->>'data_validade', ''), '1900-01-01')::date, COALESCE((i->>'quantidade')::numeric, 1));
      IF NOT COALESCE((v_pk->>'valido')::boolean, false) THEN
        RETURN jsonb_build_object('aceito', false, 'codigo', COALESCE(v_pk->'codigos'->>0, 'PICKING_RECUSADO'), 'regra', 'picking',
          'mensagem', COALESCE(v_pk->'erros'->>0, format('O picking %s não aceita este produto.', e.descricao)), 'endereco', e.descricao);
      END IF;
    END LOOP;
    RETURN jsonb_build_object('aceito', true, 'codigo', 'ENDERECO_ACEITO', 'tipo', 'PICKING', 'endereco', e.descricao,
      'mensagem', format('Picking %s aceito.', e.descricao));
  END IF;

  IF v_modo = 'PICKING' THEN
    RETURN jsonb_build_object('aceito', false, 'codigo', 'DESTINO_NAO_PICKING',
      'mensagem', format('O endereço %s é de pulmão. Para descer, leia um endereço de picking.', e.descricao));
  END IF;
  IF e.setor_tipo IS DISTINCT FROM 'PULMAO' THEN
    RETURN jsonb_build_object('aceito', false, 'codigo', 'SETOR_NAO_PULMAO', 'mensagem', format('O endereço %s não fica num setor de pulmão.', e.descricao));
  END IF;

  IF v_modo = 'HU_INTEIRA' THEN
    IF p_destino = (p_ctx->>'origem_endereco_id')::uuid THEN
      RETURN jsonb_build_object('aceito', false, 'codigo', 'MESMO_ENDERECO', 'mensagem', format('A HU já está em %s.', e.descricao));
    END IF;
    v_aval := public._fn_armz_pulmao_avaliar(p_tenant, p_armazem, (p_ctx->>'hu_id')::uuid, p_destino);
    RETURN v_aval || jsonb_build_object('tipo', 'PULMAO');
  END IF;

  IF v_modo IN ('HU_NOVA', 'PALETIZAR') THEN
    IF v_modo = 'HU_NOVA' THEN
      SELECT * INTO c FROM public._fn_armz_pulmao_candidatos(p_tenant, p_armazem, NULL, NULL, p_destino) LIMIT 1;
      IF c.livres <= 0 THEN
        RETURN jsonb_build_object('aceito', false, 'codigo', 'ENDERECO_OCUPADO', 'endereco', e.descricao,
          'mensagem', format('O endereço %s não tem posição livre para uma HU nova (%s de %s ocupadas). Escolha outro ou use uma HU que já está lá.',
                             e.descricao, LEAST(c.posicoes - c.livres, c.posicoes), c.posicoes));
      END IF;
    END IF;
    v_cod := public._fn_pulmao_mistura(p_tenant, p_armazem, p_destino, v_itens, NULL);
    IF v_cod IS NOT NULL THEN
      RETURN jsonb_build_object('aceito', false, 'codigo', v_cod, 'regra', 'pulmao', 'endereco', e.descricao,
        'mensagem', public._fn_mistura_mensagem(v_cod, 'o pulmão ' || e.descricao));
    END IF;
    v_cod := public._fn_mistura_codigo(public._fn_armazem_regras(p_tenant, p_armazem)->'hu', '[]'::jsonb, v_itens);
    IF v_cod IS NOT NULL THEN
      RETURN jsonb_build_object('aceito', false, 'codigo', v_cod, 'regra', 'hu', 'endereco', e.descricao,
        'mensagem', public._fn_mistura_mensagem(v_cod, 'a mesma HU'));
    END IF;
    RETURN jsonb_build_object('aceito', true, 'codigo', 'ENDERECO_ACEITO', 'tipo', 'PULMAO', 'endereco', e.descricao,
      'mensagem', format('Pulmão %s aceito.', e.descricao));
  END IF;

  IF v_modo = 'HU_EXISTENTE' THEN
    SELECT * INTO v_hu FROM public.hu h WHERE h.id = (p_ctx->>'hu_destino_id')::uuid AND h.tenant_id = p_tenant;
    IF NOT FOUND THEN
      RETURN jsonb_build_object('aceito', false, 'codigo', 'HU_NAO_ENCONTRADA', 'mensagem', 'HU de destino não encontrada.');
    END IF;
    IF v_hu.id = (p_ctx->>'hu_id')::uuid THEN
      RETURN jsonb_build_object('aceito', false, 'codigo', 'MESMA_HU', 'mensagem', 'A HU de destino é a mesma da origem.');
    END IF;
    IF v_hu.endereco_id IS DISTINCT FROM p_destino THEN
      RETURN jsonb_build_object('aceito', false, 'codigo', 'HU_FORA_DO_DESTINO',
        'mensagem', format('A HU %s não está em %s.', v_hu.codigo_hu, e.descricao));
    END IF;
    IF p_ctx->>'empresa_id' IS NOT NULL AND v_hu.empresa_id IS DISTINCT FROM (p_ctx->>'empresa_id')::uuid THEN
      RETURN jsonb_build_object('aceito', false, 'codigo', 'HU_OUTRA_EMPRESA', 'mensagem', format('A HU %s é de outra empresa.', v_hu.codigo_hu));
    END IF;
    IF jsonb_array_length(public._fn_mov_pendencias(p_tenant, NULL, ARRAY[v_hu.id], false)) > 0 THEN
      RETURN jsonb_build_object('aceito', false, 'codigo', 'HU_COM_TAREFA', 'pendencias', public._fn_mov_pendencias(p_tenant, NULL, ARRAY[v_hu.id], false),
        'mensagem', format('A HU %s tem tarefa aberta. Espere a outra tarefa terminar.', v_hu.codigo_hu));
    END IF;
    v_aceita := public._fn_hu_aceita(p_tenant, p_armazem, v_hu.id, v_itens);
    IF NOT (v_aceita->>'aceito')::boolean THEN RETURN v_aceita; END IF;
    v_cod := public._fn_pulmao_mistura(p_tenant, p_armazem, p_destino, v_itens, NULL);
    IF v_cod IS NOT NULL THEN
      RETURN jsonb_build_object('aceito', false, 'codigo', v_cod, 'regra', 'pulmao', 'endereco', e.descricao,
        'mensagem', public._fn_mistura_mensagem(v_cod, 'o pulmão ' || e.descricao));
    END IF;
    RETURN v_aceita || jsonb_build_object('tipo', 'PULMAO', 'endereco', e.descricao,
      'mensagem', format('HU %s em %s aceita.', v_hu.codigo_hu, e.descricao));
  END IF;

  RETURN jsonb_build_object('aceito', false, 'codigo', 'MODO_INVALIDO', 'mensagem', 'Ação de movimento desconhecida.');
END $function$;

-- ───────────── Mover uma linha de estoque ─────────────
-- Trava a linha, confere o disponível (ou a reserva da própria tarefa), cria a execução, grava o ledger com HU de origem e de destino,
-- credita o destino (HU padrão no picking), baixa/credita hu_item e atualiza a situação dos endereços.
CREATE OR REPLACE FUNCTION public._fn_mov_linha(p_tarefa uuid, p_usuario uuid, p_linha uuid, p_qtd numeric, p_destino uuid, p_hu_destino uuid,
  p_sistema boolean DEFAULT false, p_reserva_tarefa uuid DEFAULT NULL, OUT execucao_id uuid, OUT linha_destino_id uuid)
RETURNS record
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public'
AS $function$
DECLARE l record; t record; v_tipo_dest text; v_hu_dest uuid; v_ant_o numeric; v_ant_d numeric; v_reservado numeric;
  v_resta numeric; v_cons numeric; r record; v_exige_hu text;
BEGIN
  IF p_qtd IS NULL OR p_qtd <= 0 THEN
    PERFORM public._fn_mov_falha('QUANTIDADE_INVALIDA', 'Informe uma quantidade maior que zero.');
  END IF;
  SELECT * INTO l FROM public.estoque_geral WHERE id = p_linha FOR UPDATE;
  IF NOT FOUND THEN PERFORM public._fn_mov_falha('SALDO_MUDOU', 'O saldo mudou no endereço. Leia a origem de novo.'); END IF;
  SELECT tr.* INTO t FROM public.tarefa tr WHERE tr.id = p_tarefa;
  IF t.tenant_id IS DISTINCT FROM l.tenant_id THEN PERFORM public._fn_mov_falha('TAREFA_INVALIDA', 'Tarefa de outra empresa.'); END IF;

  IF p_reserva_tarefa IS NULL THEN
    IF l.quantidade_disponivel < p_qtd THEN
      IF l.quantidade_total >= p_qtd THEN
        PERFORM public._fn_mov_falha('SALDO_RESERVADO',
          format('Só %s un. estão livres nesta linha; o resto está reservado para outra tarefa.', trim(to_char(l.quantidade_disponivel, 'FM999G999G990D###'))));
      END IF;
      PERFORM public._fn_mov_falha('SALDO_INSUFICIENTE',
        format('A linha tem %s un. e o pedido é de %s un. Leia a origem de novo.', l.quantidade_total, p_qtd));
    END IF;
  ELSE
    SELECT COALESCE(sum(ar.quantidade), 0) INTO v_reservado FROM public.abast_reserva ar
     WHERE ar.tarefa_id = p_reserva_tarefa AND ar.estoque_geral_id = p_linha AND ar.ativa;
    IF v_reservado < p_qtd OR l.quantidade_bloqueada < p_qtd THEN
      PERFORM public._fn_mov_falha('RESERVA_INSUFICIENTE',
        format('A tarefa tem %s un. reservadas nesta linha e o pedido é de %s un.', v_reservado, p_qtd));
    END IF;
  END IF;

  SELECT e.tipo_endereco::text INTO v_tipo_dest FROM public.endereco e WHERE e.id = p_destino AND e.tenant_id = l.tenant_id;
  IF v_tipo_dest IS NULL THEN PERFORM public._fn_mov_falha('ENDERECO_NAO_ENCONTRADO', 'Endereço de destino não encontrado.'); END IF;
  v_hu_dest := CASE WHEN v_tipo_dest = 'PICKING' THEN public.hu_padrao() ELSE COALESCE(p_hu_destino, public.hu_padrao()) END;
  IF v_tipo_dest = 'PULMAO' AND v_hu_dest = public.hu_padrao() THEN
    SELECT ac.pulmao_controle_hu INTO v_exige_hu FROM public.armazem_config ac JOIN public.endereco e ON e.armazem_id = ac.armazem_id
     WHERE e.id = p_destino AND ac.tenant_id = l.tenant_id;
    IF v_exige_hu = 'OBRIGATORIO' THEN
      PERFORM public._fn_mov_falha('PULMAO_EXIGE_HU', 'Regra do armazém: o pulmão só recebe estoque dentro de uma HU.');
    END IF;
  END IF;
  IF l.endereco_id = p_destino AND l.hu_id = v_hu_dest THEN
    PERFORM public._fn_mov_falha('MESMO_LUGAR', 'Origem e destino são o mesmo endereço e a mesma HU.');
  END IF;

  SELECT s.saldo_ant_origem, s.saldo_ant_destino INTO v_ant_o, v_ant_d
    FROM public.fn_pme_capturar_saldos_anteriores(l.tenant_id, l.empresa_id, l.produto_id, 3, l.endereco_id, p_destino) s;

  IF p_sistema THEN PERFORM set_config('logitrack.execucao_sistema', '1', true); END IF;
  INSERT INTO public.tarefa_execucao (tenant_id, tarefa_id, usuario_id, status, atribuido_em, iniciado_em, concluido_em,
    quantidade_executada, hu, lote, validade, fabricacao, endereco_origem_id, endereco_destino_id)
  VALUES (l.tenant_id, p_tarefa, p_usuario, 'EM_ANDAMENTO', now(), now(), now(),
    p_qtd, l.hu_id, l.lote, l.data_validade, l.data_fabricacao, l.endereco_id, p_destino)
  RETURNING id INTO execucao_id;
  IF p_sistema THEN PERFORM set_config('logitrack.execucao_sistema', '', true); END IF;

  INSERT INTO public.estoque_movimento (tenant_id, empresa_id, documento_origem_id, produto_id, hu_id, hu_destino_id,
    endereco_origem_id, endereco_destino_id, data_validade, lote, data_fabricacao, tipo_movimento, quantidade,
    tarefa_execucao_id, tipo_documento_origem, usuario_id, saldo_anterior_origem, saldo_posterior_origem,
    saldo_anterior_destino, saldo_posterior_destino)
  VALUES (l.tenant_id, l.empresa_id, t.id_documento_origem::text, l.produto_id, l.hu_id, v_hu_dest,
    l.endereco_id, p_destino, l.data_validade, l.lote, l.data_fabricacao, 3, p_qtd,
    execucao_id, COALESCE(t.tipo_documento_origem, 'MOV_AVULSO'), p_usuario,
    v_ant_o, v_ant_o - CASE WHEN l.endereco_id = p_destino THEN 0 ELSE p_qtd END,
    v_ant_d, COALESCE(v_ant_d, 0) + CASE WHEN l.endereco_id = p_destino THEN 0 ELSE p_qtd END);

  -- Destino primeiro, como em _fn_abast_mover: a HU nunca fica sem saldo no meio do movimento
  -- (senão o gatilho de HU a desmontaria antes de o saldo chegar ao destino)
  INSERT INTO public.estoque_geral (tenant_id, empresa_id, produto_id, endereco_id, hu_id, data_validade, data_fabricacao, lote,
    quantidade_disponivel, quantidade_bloqueada, quantidade_total)
  VALUES (l.tenant_id, l.empresa_id, l.produto_id, p_destino, v_hu_dest, l.data_validade, l.data_fabricacao, l.lote, p_qtd, 0, p_qtd)
  ON CONFLICT (tenant_id, empresa_id, produto_id, endereco_id, hu_id, lote, data_validade, data_fabricacao)
  DO UPDATE SET quantidade_disponivel = estoque_geral.quantidade_disponivel + EXCLUDED.quantidade_disponivel,
                quantidade_total = estoque_geral.quantidade_total + EXCLUDED.quantidade_total, atualizado_em = now()
  RETURNING id INTO linha_destino_id;

  IF p_reserva_tarefa IS NULL THEN
    UPDATE public.estoque_geral
       SET quantidade_disponivel = quantidade_disponivel - p_qtd, quantidade_total = quantidade_total - p_qtd, atualizado_em = now()
     WHERE id = p_linha;
  ELSE
    UPDATE public.estoque_geral
       SET quantidade_bloqueada = quantidade_bloqueada - p_qtd, quantidade_total = quantidade_total - p_qtd, atualizado_em = now()
     WHERE id = p_linha;
    v_resta := p_qtd;
    FOR r IN SELECT ar.* FROM public.abast_reserva ar
              WHERE ar.tarefa_id = p_reserva_tarefa AND ar.estoque_geral_id = p_linha AND ar.ativa ORDER BY ar.criado_em FOR UPDATE LOOP
      EXIT WHEN v_resta <= 0;
      v_cons := LEAST(r.quantidade, v_resta);
      UPDATE public.abast_reserva SET quantidade = quantidade - v_cons, ativa = (quantidade - v_cons) > 0,
             baixada_em = CASE WHEN (quantidade - v_cons) > 0 THEN NULL ELSE now() END
       WHERE id = r.id;
      v_resta := v_resta - v_cons;
    END LOOP;
  END IF;


  IF l.hu_id IS DISTINCT FROM v_hu_dest THEN
    PERFORM public._fn_abast_hu_item_baixar(l.hu_id, l.produto_id, l.lote, l.data_validade, l.data_fabricacao, p_qtd);
    PERFORM public._fn_mov_hu_item_creditar(l.tenant_id, v_hu_dest, l.produto_id, l.lote, l.data_validade, l.data_fabricacao,
                                            p_qtd, execucao_id, p_usuario);
  END IF;

  IF l.endereco_id IS DISTINCT FROM p_destino THEN
    PERFORM public.fn_pme_atualizar_situacao_endereco(l.tenant_id, 3, l.endereco_id, p_destino);
  END IF;
  UPDATE public.tarefa_execucao SET status = 'CONCLUIDA', concluido_em = now() WHERE id = execucao_id;
END $function$;

-- ───────────── Reconciliação hu_item × estoque (I1 e I3) ─────────────
CREATE OR REPLACE FUNCTION public._fn_mov_hu_reconciliar(p_hu uuid)
RETURNS jsonb
LANGUAGE sql
STABLE SECURITY DEFINER
SET search_path TO 'public'
AS $function$
  WITH h AS (SELECT * FROM public.hu WHERE id = p_hu),
  est AS (SELECT eg.produto_id, eg.lote, eg.data_validade, eg.data_fabricacao, sum(eg.quantidade_total) AS q
            FROM public.estoque_geral eg WHERE eg.hu_id = p_hu AND eg.quantidade_total > 0 GROUP BY 1, 2, 3, 4),
  itm AS (SELECT hi.produto_id, hi.lote, hi.data_validade, hi.data_fabricacao, sum(hi.quantidade) AS q
            FROM public.hu_item hi WHERE hi.hu_id = p_hu AND hi.quantidade > 0 GROUP BY 1, 2, 3, 4),
  dif AS (SELECT COALESCE(est.produto_id, itm.produto_id) AS produto_id, COALESCE(est.lote, itm.lote) AS lote,
                 COALESCE(est.data_validade, itm.data_validade) AS data_validade, COALESCE(est.q, 0) AS estoque, COALESCE(itm.q, 0) AS hu_item
            FROM est FULL JOIN itm ON itm.produto_id = est.produto_id AND itm.lote = est.lote
                                  AND itm.data_validade = est.data_validade AND itm.data_fabricacao = est.data_fabricacao
           WHERE COALESCE(est.q, 0) <> COALESCE(itm.q, 0)),
  ends AS (SELECT array_agg(DISTINCT eg.endereco_id) AS a FROM public.estoque_geral eg WHERE eg.hu_id = p_hu AND eg.quantidade_total > 0)
  SELECT jsonb_build_object(
    'hu_id', p_hu,
    'ok', NOT EXISTS (SELECT 1 FROM dif) AND COALESCE(array_length((SELECT a FROM ends), 1), 0) <= 1
          AND ((SELECT a FROM ends) IS NULL OR (SELECT a[1] FROM ends) IS NOT DISTINCT FROM (SELECT endereco_id FROM h)),
    'enderecos', COALESCE(array_length((SELECT a FROM ends), 1), 0),
    'endereco_hu_confere', (SELECT a FROM ends) IS NULL OR (SELECT a[1] FROM ends) IS NOT DISTINCT FROM (SELECT endereco_id FROM h),
    'diferencas', COALESCE((SELECT jsonb_agg(to_jsonb(dif)) FROM dif), '[]'::jsonb));
$function$;

-- ───────────── Mover a HU inteira ─────────────
-- Uma tarefa por produto (LMS conta unidades certas); linhas em ordem fixa (evita deadlock).
-- p_hu_destino: NULL = a própria HU muda de endereço; outra HU = juntar (a origem fica Desmontada).
CREATE OR REPLACE FUNCTION public._fn_mov_hu(p_tenant uuid, p_usuario uuid, p_hu uuid, p_destino uuid, p_hu_destino uuid,
  p_tipo_codigo text, p_tipo_doc text DEFAULT 'MOV_AVULSO', p_doc uuid DEFAULT NULL, p_tarefa_existente uuid DEFAULT NULL)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public'
AS $function$
DECLARE h record; l record; v_tarefas jsonb := '{}'::jsonb; v_tarefa uuid; v_total numeric := 0; v_linhas int := 0; v_rec jsonb;
  v_principal uuid;
BEGIN
  SELECT * INTO h FROM public.hu WHERE id = p_hu AND tenant_id = p_tenant FOR UPDATE;
  IF EXISTS (SELECT 1 FROM public.estoque_geral eg WHERE eg.hu_id = p_hu AND eg.quantidade_total > 0 AND eg.quantidade_bloqueada > 0) THEN
    PERFORM public._fn_mov_falha('HU_COM_RESERVA',
      format('A HU %s tem saldo reservado para outra tarefa. Use Tirar parte para levar só o que está livre.', h.codigo_hu));
  END IF;
  IF NOT EXISTS (SELECT 1 FROM public.estoque_geral eg WHERE eg.hu_id = p_hu AND eg.quantidade_total > 0) THEN
    PERFORM public._fn_mov_falha('NADA_A_MOVER', format('A HU %s está vazia.', h.codigo_hu));
  END IF;

  IF p_hu_destino IS NULL THEN
    -- a HU já "está" no destino: o gatilho de HU não grava MOVIDA duplicada
    UPDATE public.hu SET endereco_id = p_destino, updated_by = p_usuario WHERE id = p_hu;
  ELSE
    -- juntar: a origem sai do controle do gatilho antes de esvaziar
    UPDATE public.hu SET status = 'DESMONTADA', disponibilidade = 'DISPONIVEL', encerrada_em = now(), updated_by = p_usuario WHERE id = p_hu;
  END IF;

  FOR l IN SELECT eg.* FROM public.estoque_geral eg WHERE eg.hu_id = p_hu AND eg.quantidade_total > 0 ORDER BY eg.produto_id, eg.id LOOP
    IF p_tarefa_existente IS NOT NULL THEN
      v_tarefa := p_tarefa_existente;
    ELSE
      v_tarefa := (v_tarefas->>l.produto_id::text)::uuid;
      IF v_tarefa IS NULL THEN
        v_tarefa := public._fn_mov_criar_tarefa(p_tenant, l.empresa_id, h.armazem_id, p_tipo_codigo, l.produto_id,
          (SELECT sum(x.quantidade_total) FROM public.estoque_geral x WHERE x.hu_id = p_hu AND x.produto_id = l.produto_id AND x.quantidade_total > 0),
          l.endereco_id, p_destino, p_usuario, p_tipo_doc, p_doc);
        v_tarefas := v_tarefas || jsonb_build_object(l.produto_id::text, v_tarefa);
      END IF;
    END IF;
    v_principal := COALESCE(v_principal, v_tarefa);
    PERFORM public._fn_mov_linha(v_tarefa, p_usuario, l.id, l.quantidade_total, p_destino, COALESCE(p_hu_destino, p_hu),
                                 p_tarefa_existente IS NOT NULL AND l.produto_id IS DISTINCT FROM
                                   (SELECT tr.produto_id FROM public.tarefa tr WHERE tr.id = p_tarefa_existente));
    v_total := v_total + l.quantidade_total; v_linhas := v_linhas + 1;
  END LOOP;

  DELETE FROM public.armz_reserva_endereco WHERE hu_id = p_hu;
  v_rec := public._fn_mov_hu_reconciliar(COALESCE(p_hu_destino, p_hu));
  IF NOT (v_rec->>'ok')::boolean THEN
    PERFORM public._fn_mov_falha('DIVERGENCIA_HU', 'O conteúdo da HU não bate com o estoque depois do movimento. Nada foi gravado. Avise o gestor.',
      jsonb_build_object('reconciliacao', v_rec));
  END IF;
  RETURN jsonb_build_object('tarefa_id', v_principal, 'tarefas', (SELECT COALESCE(jsonb_agg(v), '[]'::jsonb) FROM jsonb_each_text(v_tarefas) x(k, v)),
                            'quantidade', v_total, 'linhas', v_linhas);
END $function$;

-- ───────────── Reconciliação diária (cron) ─────────────
CREATE OR REPLACE FUNCTION public.cron_mov_reconciliar_hu()
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public'
AS $function$
DECLARE t record; v_ini timestamptz; v_div jsonb;
BEGIN
  FOR t IN SELECT DISTINCT h.tenant_id FROM public.hu h WHERE h.status = 'ARMAZENADA' AND h.id <> public.hu_padrao() LOOP
    v_ini := clock_timestamp();
    BEGIN
      SELECT COALESCE(jsonb_agg(r ORDER BY r->>'hu_id'), '[]'::jsonb) INTO v_div
        FROM (SELECT public._fn_mov_hu_reconciliar(h.id) || jsonb_build_object('codigo_hu', h.codigo_hu) AS r
                FROM public.hu h WHERE h.tenant_id = t.tenant_id AND h.status = 'ARMAZENADA') x
       WHERE NOT (r->>'ok')::boolean;
      INSERT INTO public.log_cron_execucao (id, tenant_id, nome_cron, executado_em, sucesso, resultado, duracao_ms)
      VALUES (gen_random_uuid(), t.tenant_id, 'cron_mov_reconciliar_hu', now(), true,
              jsonb_build_object('hus_com_divergencia', jsonb_array_length(v_div), 'divergencias', v_div),
              (extract(epoch FROM clock_timestamp() - v_ini) * 1000)::int);
    EXCEPTION WHEN others THEN
      INSERT INTO public.log_cron_execucao (id, tenant_id, nome_cron, executado_em, sucesso, erro, duracao_ms)
      VALUES (gen_random_uuid(), t.tenant_id, 'cron_mov_reconciliar_hu', now(), false, SQLERRM,
              (extract(epoch FROM clock_timestamp() - v_ini) * 1000)::int);
    END;
  END LOOP;
END $function$;

-- ───────────── Trava na transferência de picking (USE_MOVIMENTO_PULMAO) e destino validado no servidor ─────────────
DO $$
DECLARE d text := pg_get_functiondef('public.rpc_transferencia_confirmar(uuid, uuid, uuid, uuid, numeric, uuid, uuid, text, date, date, uuid)'::regprocedure);
  v_alvo text := $a$'Endereço de origem ou destino não encontrado.');
  END IF;$a$;
  v_novo text := $a$'Endereço de origem ou destino não encontrado.');
  END IF;
  IF (p_hu_id IS NOT NULL AND p_hu_id <> public.hu_padrao())
     OR EXISTS (SELECT 1 FROM endereco e WHERE e.id IN (p_origem_id, p_destino_id) AND e.tipo_endereco = 'PULMAO') THEN
    RETURN jsonb_build_object('sucesso', false, 'codigo', 'USE_MOVIMENTO_PULMAO',
      'mensagem', 'A transferência é só entre pickings. Para pulmão ou HU, use Movimentar pulmão.');
  END IF;
  IF EXISTS (SELECT 1 FROM endereco e WHERE e.id = p_destino_id
              AND (NOT COALESCE(e.ativo, false) OR e.situacao::text IN ('BLOQUEADO', 'BLOQUEADO_INVENTARIO'))) THEN
    RETURN jsonb_build_object('sucesso', false, 'codigo', 'ENDERECO_BLOQUEADO',
      'mensagem', 'O endereço de destino está inativo, bloqueado ou em inventário. Escolha outro.');
  END IF;$a$;
BEGIN
  IF position('USE_MOVIMENTO_PULMAO' IN d) > 0 THEN RETURN; END IF;
  IF (length(d) - length(replace(d, v_alvo, ''))) / length(v_alvo) <> 1 THEN
    RAISE EXCEPTION 'rpc_transferencia_confirmar mudou: trecho de endereço não encontrado uma única vez.';
  END IF;
  EXECUTE replace(d, v_alvo, v_novo);
END $$;

-- ───────────── "Pulmão exige HU" no motor genérico (armazenagem de entrada, cancelamento) ─────────────
-- Só age quando o armazém marcou OBRIGATORIO; com o padrão (OPCIONAL) o comportamento é o de hoje.
DO $$
DECLARE d text := pg_get_functiondef('public.fn_pme_creditar_estoque_destino(uuid, uuid, uuid, uuid, uuid, date, date, text, numeric)'::regprocedure);
  v_alvo text := $a$BEGIN
  INSERT INTO estoque_geral ($a$;
  v_novo text := $a$BEGIN
  IF (p_hu_id IS NULL OR p_hu_id = public.hu_padrao())
     AND EXISTS (SELECT 1 FROM endereco e JOIN armazem_config ac ON ac.tenant_id = e.tenant_id AND ac.armazem_id = e.armazem_id
                  WHERE e.id = p_endereco_destino_id AND e.tipo_endereco = 'PULMAO' AND ac.pulmao_controle_hu = 'OBRIGATORIO') THEN
    RAISE EXCEPTION USING ERRCODE = 'P0001', MESSAGE = jsonb_build_object('codigo', 'PULMAO_EXIGE_HU',
      'mensagem', 'Regra do armazém: o pulmão só recebe estoque dentro de uma HU. Vincule uma HU antes de armazenar.')::text;
  END IF;
  INSERT INTO estoque_geral ($a$;
BEGIN
  IF position('PULMAO_EXIGE_HU' IN d) > 0 THEN RETURN; END IF;
  IF (length(d) - length(replace(d, v_alvo, ''))) / length(v_alvo) <> 1 THEN
    RAISE EXCEPTION 'fn_pme_creditar_estoque_destino mudou: início não encontrado uma única vez.';
  END IF;
  EXECUTE replace(d, v_alvo, v_novo);
END $$;

-- ───────────── Permissões de execução ─────────────
REVOKE ALL ON FUNCTION public._fn_mov_op_ler(uuid, uuid) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public._fn_mov_op_gravar(uuid, uuid, text, uuid, uuid, jsonb) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public._fn_mov_falha(text, text, jsonb) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public._fn_mov_erro_json(text, text) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public._fn_mov_hu_item_creditar(uuid, uuid, uuid, text, date, date, numeric, uuid, uuid) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public._fn_mov_criar_tarefa(uuid, uuid, uuid, text, uuid, numeric, uuid, uuid, uuid, text, uuid, text) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public._fn_mov_pendencias(uuid, uuid[], uuid[], boolean, uuid) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public._fn_mov_validar_destino(uuid, uuid, uuid, jsonb) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public._fn_mov_linha(uuid, uuid, uuid, numeric, uuid, uuid, boolean, uuid) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public._fn_mov_hu_reconciliar(uuid) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public._fn_mov_hu(uuid, uuid, uuid, uuid, uuid, text, text, uuid, uuid) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.cron_mov_reconciliar_hu() FROM PUBLIC, anon, authenticated;

-- Cron diário (03:17 UTC, fora do pico)
DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM cron.job WHERE jobname = 'mov-reconciliar-hu') THEN
    PERFORM cron.schedule('mov-reconciliar-hu', '17 3 * * *', 'SELECT public.cron_mov_reconciliar_hu()');
  END IF;
END $$;
