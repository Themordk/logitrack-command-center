-- Abastecimento de picking com HU · parte 3: funções base.
--   · _fn_endereco_eh_staging: staging fora da sugestão de pulmão (R5)
--   · _fn_picking_aceita: regra de mistura única; rpc_validar_endereco_picking passa a usá-la (resposta igual)
--   · _fn_abast_contexto, reserva com dono (R4), _fn_abast_mover (baixa a linha certa e credita com a HU certa, R1)
--   · _fn_abast_sugerir: necessidade, origem, unidade, caminho e motivo (mesma função na simulação, na gravação e no reativo)
--   · status automático do documento e tratamento do cancelamento de tarefa

-- ───────────── Staging ─────────────
CREATE OR REPLACE FUNCTION public._fn_endereco_eh_staging(p_endereco uuid)
RETURNS boolean
LANGUAGE sql
STABLE SECURITY DEFINER
SET search_path TO 'public'
AS $function$
  SELECT EXISTS (SELECT 1 FROM public.armazem_config c WHERE c.endereco_staging_id = p_endereco AND c.ativo);
$function$;
CREATE INDEX IF NOT EXISTS ix_armazem_config_staging ON public.armazem_config (endereco_staging_id) WHERE endereco_staging_id IS NOT NULL;

-- O staging nunca é sugerido nem aceito como pulmão de armazenagem
DO $$
DECLARE v_def text;
BEGIN
  v_def := pg_get_functiondef('public._fn_armz_pulmao_candidatos(uuid,uuid,uuid,uuid,uuid)'::regprocedure);
  IF position('ENDERECO_STAGING' IN v_def) = 0 THEN
    IF position($x$WHEN e.tipo_endereco::text <> 'PULMAO' THEN 'ENDERECO_NAO_PULMAO'$x$ IN v_def) = 0 THEN
      RAISE EXCEPTION '_fn_armz_pulmao_candidatos mudou: trecho do ENDERECO_NAO_PULMAO não encontrado.';
    END IF;
    EXECUTE replace(v_def, $x$WHEN e.tipo_endereco::text <> 'PULMAO' THEN 'ENDERECO_NAO_PULMAO'$x$,
      $x$WHEN public._fn_endereco_eh_staging(e.id) THEN 'ENDERECO_STAGING'
              WHEN e.tipo_endereco::text <> 'PULMAO' THEN 'ENDERECO_NAO_PULMAO'$x$);
  END IF;

  v_def := pg_get_functiondef('public._fn_armz_pulmao_avaliar(uuid,uuid,uuid,uuid)'::regprocedure);
  IF position('ENDERECO_STAGING' IN v_def) = 0 THEN
    IF position($x$WHEN 'ENDERECO_NAO_PULMAO' THEN$x$ IN v_def) = 0 THEN
      RAISE EXCEPTION '_fn_armz_pulmao_avaliar mudou: trecho do ENDERECO_NAO_PULMAO não encontrado.';
    END IF;
    EXECUTE replace(v_def, $x$WHEN 'ENDERECO_NAO_PULMAO' THEN$x$,
      $x$WHEN 'ENDERECO_STAGING' THEN format('O endereço %s é o staging do abastecimento e não guarda HU.', c.descricao)
      WHEN 'ENDERECO_NAO_PULMAO' THEN$x$);
  END IF;
END $$;

-- ───────────── Regra de mistura única ─────────────
-- Mesmas validações e textos de rpc_validar_endereco_picking (V1–V8), com um código por recusa.
CREATE OR REPLACE FUNCTION public._fn_picking_aceita(p_tenant_id uuid, p_armazem_id uuid, p_produto_id uuid, p_endereco_id uuid,
  p_lote text DEFAULT NULL, p_validade date DEFAULT NULL, p_quantidade numeric DEFAULT 1)
RETURNS jsonb
LANGUAGE plpgsql
STABLE SECURITY DEFINER
SET search_path TO 'public'
AS $function$
DECLARE
  v_regra record; v_endereco record; v_produto record; v_saldo record; v_picking_outro record;
  v_erros jsonb := '[]'::jsonb; v_codigos jsonb := '[]'::jsonb;
  v_mistura_sku boolean; v_mistura_lote boolean; v_mistura_val boolean; v_tol integer;
BEGIN
  IF p_tenant_id IS NULL OR p_armazem_id IS NULL OR p_produto_id IS NULL OR p_endereco_id IS NULL THEN
    RETURN jsonb_build_object('valido', false, 'codigos', '["PARAMETROS"]'::jsonb,
      'erros', '["Parâmetros obrigatórios não informados (tenant_id, armazem_id, produto_id, endereco_id)"]'::jsonb);
  END IF;

  SELECT p.tipo_controle::text AS tipo_controle, p.sku, p.descricao INTO v_produto
    FROM public.produto p WHERE p.id = p_produto_id AND p.tenant_id = p_tenant_id;
  IF NOT FOUND THEN
    RETURN jsonb_build_object('valido', false, 'codigos', '["PRODUTO_NAO_ENCONTRADO"]'::jsonb, 'erros', '["Produto não encontrado"]'::jsonb);
  END IF;

  SELECT e.tipo_endereco::text AS tipo_endereco, e.situacao::text AS situacao, e.ativo, e.descricao, e.capacidade_unidades
    INTO v_endereco FROM public.endereco e WHERE e.id = p_endereco_id AND e.tenant_id = p_tenant_id;
  IF NOT FOUND THEN
    RETURN jsonb_build_object('valido', false, 'codigos', '["ENDERECO_NAO_ENCONTRADO"]'::jsonb, 'erros', '["Endereço não encontrado"]'::jsonb);
  END IF;

  SELECT * INTO v_regra FROM public.regra_armazenagem ra
   WHERE ra.tenant_id = p_tenant_id AND ra.armazem_id = p_armazem_id AND ra.ativo = true LIMIT 1;
  v_mistura_sku  := COALESCE(v_regra.permite_mistura_sku, false);
  v_mistura_lote := COALESCE(v_regra.permite_mistura_lote, false);
  v_mistura_val  := COALESCE(v_regra.permite_mistura_validade, false);
  v_tol          := COALESCE(v_regra.tolerancia_validade_dias, 0);

  SELECT COALESCE(SUM(eg.quantidade_total), 0) AS saldo_total,
         BOOL_OR(eg.produto_id <> p_produto_id AND eg.quantidade_total > 0) AS tem_outro_sku,
         COUNT(DISTINCT eg.lote) FILTER (WHERE eg.lote IS NOT NULL AND eg.lote <> '' AND eg.quantidade_total > 0) AS qtd_lotes,
         MIN(eg.data_validade) FILTER (WHERE eg.data_validade IS NOT NULL AND eg.data_validade <> DATE '1900-01-01' AND eg.quantidade_total > 0) AS menor_validade
    INTO v_saldo
    FROM public.estoque_geral eg WHERE eg.tenant_id = p_tenant_id AND eg.endereco_id = p_endereco_id;

  -- V1
  IF v_endereco.tipo_endereco <> 'PICKING' THEN
    v_erros := v_erros || '"Este endereço não é do tipo PICKING"'::jsonb; v_codigos := v_codigos || '"ENDERECO_NAO_PICKING"'::jsonb;
  END IF;
  -- V2
  IF NOT v_endereco.ativo THEN
    v_erros := v_erros || '"Endereço inativo"'::jsonb; v_codigos := v_codigos || '"ENDERECO_INATIVO"'::jsonb;
  END IF;
  -- V3
  IF v_endereco.situacao IN ('BLOQUEADO', 'BLOQUEADO_INVENTARIO') THEN
    v_erros := v_erros || to_jsonb('Endereço bloqueado (situação: ' || v_endereco.situacao || ')');
    v_codigos := v_codigos || '"ENDERECO_BLOQUEADO"'::jsonb;
  END IF;
  -- V4
  IF NOT v_mistura_sku AND COALESCE(v_saldo.tem_outro_sku, false) THEN
    v_erros := v_erros || '"Este endereço não permite mistura de produtos diferentes (outro SKU já presente)"'::jsonb;
    v_codigos := v_codigos || '"MISTURA_PRODUTO"'::jsonb;
  END IF;
  -- V5
  IF v_produto.tipo_controle IN ('LOTE', 'VALIDADE', 'SERIE') AND NOT v_mistura_lote AND p_lote IS NOT NULL
     AND COALESCE(v_saldo.qtd_lotes, 0) > 0 AND COALESCE(v_saldo.saldo_total, 0) > 0 THEN
    IF EXISTS (SELECT 1 FROM public.estoque_geral eg
                WHERE eg.tenant_id = p_tenant_id AND eg.endereco_id = p_endereco_id AND eg.produto_id = p_produto_id
                  AND eg.lote <> p_lote AND eg.lote IS NOT NULL AND eg.lote <> '' AND eg.quantidade_total > 0) THEN
      v_erros := v_erros || '"Este endereço não permite mistura de lotes diferentes do mesmo produto"'::jsonb;
      v_codigos := v_codigos || '"MISTURA_LOTE"'::jsonb;
    END IF;
  END IF;
  -- V6
  IF v_produto.tipo_controle = 'VALIDADE' AND NOT v_mistura_val AND p_validade IS NOT NULL
     AND v_saldo.menor_validade IS NOT NULL AND COALESCE(v_saldo.saldo_total, 0) > 0 THEN
    IF v_tol > 0 THEN
      IF ABS(p_validade - v_saldo.menor_validade) > v_tol THEN
        v_erros := v_erros || to_jsonb('Diferença de validade (' || ABS(p_validade - v_saldo.menor_validade) ||
          ' dias) excede a tolerância configurada (' || v_tol || ' dias)');
        v_codigos := v_codigos || '"MISTURA_VALIDADE"'::jsonb;
      END IF;
    ELSIF p_validade <> v_saldo.menor_validade THEN
      v_erros := v_erros || '"Endereço não permite validades diferentes (tolerância = 0 dias)"'::jsonb;
      v_codigos := v_codigos || '"MISTURA_VALIDADE"'::jsonb;
    END IF;
  END IF;
  -- V7
  IF NOT v_mistura_sku THEN
    SELECT pp.produto_id, pr.sku, pr.descricao INTO v_picking_outro
      FROM public.picking_produto pp JOIN public.produto pr ON pr.id = pp.produto_id
     WHERE pp.tenant_id = p_tenant_id AND pp.armazem_id = p_armazem_id AND pp.endereco_id = p_endereco_id
       AND pp.produto_id <> p_produto_id AND pp.ativo = true
     LIMIT 1;
    IF FOUND THEN
      v_erros := v_erros || to_jsonb('Endereço mapeado para o produto ' || v_picking_outro.sku || ' - ' || v_picking_outro.descricao ||
        '. Mistura de SKU não permitida neste armazém.');
      v_codigos := v_codigos || '"PICKING_OUTRO_PRODUTO"'::jsonb;
    END IF;
  END IF;
  -- V8
  IF v_endereco.capacidade_unidades IS NOT NULL
     AND (COALESCE(v_saldo.saldo_total, 0) + p_quantidade) > v_endereco.capacidade_unidades THEN
    v_erros := v_erros || to_jsonb('Capacidade insuficiente (disponível: ' ||
      (v_endereco.capacidade_unidades - COALESCE(v_saldo.saldo_total, 0))::text || ', necessário: ' || p_quantidade::text || ')');
    v_codigos := v_codigos || '"CAPACIDADE_EXCEDIDA"'::jsonb;
  END IF;

  RETURN jsonb_build_object(
    'valido', jsonb_array_length(v_erros) = 0,
    'erros', v_erros,
    'codigos', v_codigos,
    'endereco', jsonb_build_object('descricao', v_endereco.descricao, 'tipo_endereco', v_endereco.tipo_endereco,
      'situacao', v_endereco.situacao, 'saldo_atual', COALESCE(v_saldo.saldo_total, 0), 'capacidade', v_endereco.capacidade_unidades));
END $function$;
REVOKE ALL ON FUNCTION public._fn_picking_aceita(uuid, uuid, uuid, uuid, text, date, numeric) FROM PUBLIC, anon, authenticated;

CREATE OR REPLACE FUNCTION public.rpc_validar_endereco_picking(p_tenant_id uuid, p_armazem_id uuid, p_produto_id uuid, p_endereco_id uuid,
  p_lote text DEFAULT NULL::text, p_validade date DEFAULT NULL::date, p_quantidade numeric DEFAULT 1)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public'
AS $function$
BEGIN
  PERFORM public.assert_tenant_access(p_tenant_id);
  RETURN public._fn_picking_aceita(p_tenant_id, p_armazem_id, p_produto_id, p_endereco_id, p_lote, p_validade, p_quantidade) - 'codigos';
END $function$;

-- Texto curto do motivo de recusa (fila do painel e coletor)
CREATE OR REPLACE FUNCTION public._fn_abast_motivo_mistura(p_codigos jsonb)
RETURNS text
LANGUAGE sql
IMMUTABLE
AS $function$
  SELECT CASE
    WHEN p_codigos ? 'MISTURA_LOTE' THEN 'Lote diferente do picking'
    WHEN p_codigos ? 'MISTURA_VALIDADE' THEN 'Validade fora da tolerância'
    WHEN p_codigos ? 'MISTURA_PRODUTO' OR p_codigos ? 'PICKING_OUTRO_PRODUTO' THEN 'Picking com outro produto'
    WHEN p_codigos ? 'CAPACIDADE_EXCEDIDA' THEN 'Picking sem capacidade'
    WHEN p_codigos ? 'ENDERECO_BLOQUEADO' THEN 'Picking bloqueado'
    WHEN p_codigos ? 'ENDERECO_INATIVO' THEN 'Picking inativo'
    ELSE 'Picking recusou' END;
$function$;

-- ───────────── Contexto e idempotência ─────────────
CREATE OR REPLACE FUNCTION public._fn_abast_contexto(p_permissoes text[])
RETURNS jsonb
LANGUAGE plpgsql
STABLE SECURITY DEFINER
SET search_path TO 'public'
AS $function$
DECLARE v_tenant uuid := public.get_current_tenant(); v_usuario uuid; v_par text;
BEGIN
  IF v_tenant IS NULL THEN
    RETURN jsonb_build_object('sucesso', false, 'codigo', 'SEM_SESSAO', 'mensagem', 'Sessão sem empresa válida. Entre novamente.');
  END IF;
  SELECT u.id INTO v_usuario FROM public.usuario u WHERE u.auth_user_id = auth.uid() AND u.tenant_id = v_tenant AND u.ativo LIMIT 1;
  IF v_usuario IS NULL THEN
    RETURN jsonb_build_object('sucesso', false, 'codigo', 'SEM_SESSAO', 'mensagem', 'Usuário não encontrado nesta empresa. Entre novamente.');
  END IF;
  IF p_permissoes IS NOT NULL THEN
    FOREACH v_par IN ARRAY p_permissoes LOOP
      IF public.fn_usuario_tem_permissao(v_usuario, split_part(v_par, ':', 1), split_part(v_par, ':', 2)) THEN
        RETURN jsonb_build_object('sucesso', true, 'tenant_id', v_tenant, 'usuario_id', v_usuario);
      END IF;
    END LOOP;
    RETURN jsonb_build_object('sucesso', false, 'codigo', 'SEM_PERMISSAO',
      'mensagem', 'Seu perfil não tem permissão para esta etapa do abastecimento. Peça ao administrador em Perfis de Acesso.');
  END IF;
  RETURN jsonb_build_object('sucesso', true, 'tenant_id', v_tenant, 'usuario_id', v_usuario);
END $function$;
REVOKE ALL ON FUNCTION public._fn_abast_contexto(text[]) FROM PUBLIC, anon, authenticated;

CREATE OR REPLACE FUNCTION public._fn_abast_op_ler(p_tenant uuid, p_id_operacao uuid)
RETURNS jsonb
LANGUAGE sql
STABLE SECURITY DEFINER
SET search_path TO 'public'
AS $function$
  SELECT o.resposta || jsonb_build_object('repetida', true) FROM public.abast_operacao o
   WHERE p_id_operacao IS NOT NULL AND o.tenant_id = p_tenant AND o.id_operacao = p_id_operacao;
$function$;

CREATE OR REPLACE FUNCTION public._fn_abast_op_gravar(p_tenant uuid, p_id_operacao uuid, p_rpc text, p_resposta jsonb)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public'
AS $function$
BEGIN
  IF p_id_operacao IS NOT NULL AND COALESCE((p_resposta->>'sucesso')::boolean, false) THEN
    INSERT INTO public.abast_operacao (tenant_id, id_operacao, rpc, resposta)
    VALUES (p_tenant, p_id_operacao, p_rpc, p_resposta) ON CONFLICT DO NOTHING;
  END IF;
  RETURN p_resposta;
END $function$;
REVOKE ALL ON FUNCTION public._fn_abast_op_ler(uuid, uuid) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public._fn_abast_op_gravar(uuid, uuid, text, jsonb) FROM PUBLIC, anon, authenticated;

-- ───────────── Reserva com dono ─────────────
CREATE OR REPLACE FUNCTION public._fn_abast_reservar(p_tarefa uuid, p_linha uuid, p_tipo text, p_qtd numeric)
RETURNS uuid
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public'
AS $function$
DECLARE l record; v_id uuid;
BEGIN
  IF p_qtd IS NULL OR p_qtd <= 0 THEN RETURN NULL; END IF;
  SELECT * INTO l FROM public.estoque_geral WHERE id = p_linha FOR UPDATE;
  IF NOT FOUND OR l.quantidade_disponivel < p_qtd THEN
    RAISE EXCEPTION USING ERRCODE = 'P0001', MESSAGE = jsonb_build_object('codigo', 'ABAST_SALDO_MUDOU',
      'mensagem', format('O saldo disponível mudou (disponível: %s, pedido: %s). Atualize e gere de novo.',
                         COALESCE(l.quantidade_disponivel, 0), p_qtd))::text;
  END IF;
  UPDATE public.estoque_geral
     SET quantidade_disponivel = quantidade_disponivel - p_qtd,
         quantidade_bloqueada = COALESCE(quantidade_bloqueada, 0) + p_qtd, atualizado_em = now()
   WHERE id = p_linha;
  INSERT INTO public.abast_reserva (tenant_id, tarefa_id, estoque_geral_id, hu_id, produto_id, tipo, quantidade)
  VALUES (l.tenant_id, p_tarefa, p_linha, l.hu_id, l.produto_id, p_tipo, p_qtd)
  RETURNING id INTO v_id;
  RETURN v_id;
END $function$;

-- Devolve ao disponível as reservas ativas da tarefa (todas, ou só de um tipo / de uma linha)
CREATE OR REPLACE FUNCTION public._fn_abast_liberar(p_tarefa uuid, p_tipo text DEFAULT NULL, p_linha uuid DEFAULT NULL)
RETURNS numeric
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public'
AS $function$
DECLARE r record; v_total numeric := 0;
BEGIN
  FOR r IN SELECT ar.* FROM public.abast_reserva ar
            WHERE ar.tarefa_id = p_tarefa AND ar.ativa
              AND (p_tipo IS NULL OR ar.tipo = p_tipo) AND (p_linha IS NULL OR ar.estoque_geral_id = p_linha)
            ORDER BY ar.estoque_geral_id FOR UPDATE LOOP
    UPDATE public.estoque_geral
       SET quantidade_bloqueada = GREATEST(COALESCE(quantidade_bloqueada, 0) - r.quantidade, 0),
           quantidade_disponivel = quantidade_disponivel + LEAST(r.quantidade, COALESCE(quantidade_bloqueada, 0)),
           atualizado_em = now()
     WHERE id = r.estoque_geral_id;
    UPDATE public.abast_reserva SET ativa = false, baixada_em = now() WHERE id = r.id;
    v_total := v_total + r.quantidade;
  END LOOP;
  RETURN v_total;
END $function$;

-- Baixa parcial do conteúdo da HU (hu_item acompanha a retirada)
CREATE OR REPLACE FUNCTION public._fn_abast_hu_item_baixar(p_hu uuid, p_produto uuid, p_lote text, p_validade date, p_fabricacao date, p_qtd numeric)
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public'
AS $function$
DECLARE r record; v_resta numeric := p_qtd;
BEGIN
  IF p_hu IS NULL OR p_hu = public.hu_padrao() OR p_qtd <= 0 THEN RETURN; END IF;
  FOR r IN SELECT hi.* FROM public.hu_item hi
            WHERE hi.hu_id = p_hu AND hi.produto_id = p_produto
            ORDER BY (hi.lote = COALESCE(p_lote, '') AND hi.data_validade = COALESCE(p_validade, DATE '1900-01-01')
                      AND hi.data_fabricacao = COALESCE(p_fabricacao, DATE '1900-01-01')) DESC, hi.created_at
            FOR UPDATE LOOP
    EXIT WHEN v_resta <= 0;
    IF r.quantidade <= v_resta THEN
      DELETE FROM public.hu_item WHERE id = r.id;
      v_resta := v_resta - r.quantidade;
    ELSE
      UPDATE public.hu_item SET quantidade = quantidade - v_resta, updated_at = now() WHERE id = r.id;
      v_resta := 0;
    END IF;
  END LOOP;
END $function$;

-- ───────────── Movimento de estoque do abastecimento ─────────────
-- Uma execução por linha. Tira da linha de origem (do saldo bloqueado pela reserva da tarefa) e credita o destino
-- com a HU escolhida: picking sem HU (hu_padrao), staging/pulmão com a mesma HU. A reserva acompanha o saldo quando
-- o destino fica bloqueado (staging). O lançamento (ledger) é gravado aqui; ao concluir a execução, o gatilho de
-- estoque vê o lançamento e não processa de novo.
CREATE OR REPLACE FUNCTION public._fn_abast_mover(
  p_tarefa_exec uuid, p_tarefa_reserva uuid, p_usuario uuid, p_linha uuid, p_qtd numeric,
  p_destino uuid, p_hu_destino uuid, p_bloquear_destino boolean, p_sistema boolean DEFAULT false,
  OUT execucao_id uuid, OUT linha_destino_id uuid)
RETURNS record
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public'
AS $function$
DECLARE l record; t record; r record; v_ant_o numeric; v_ant_d numeric; v_mov uuid; v_resta numeric; v_cons numeric;
  v_reservado numeric;
BEGIN
  IF p_qtd IS NULL OR p_qtd <= 0 THEN
    RAISE EXCEPTION USING ERRCODE = 'P0001', MESSAGE = jsonb_build_object('codigo', 'QUANTIDADE_INVALIDA', 'mensagem', 'Informe uma quantidade maior que zero.')::text;
  END IF;
  SELECT * INTO l FROM public.estoque_geral WHERE id = p_linha FOR UPDATE;
  SELECT tr.*, tt.codigo AS tipo_codigo INTO t FROM public.tarefa tr JOIN public.tipo_tarefa tt ON tt.id = tr.tipo_tarefa_id WHERE tr.id = p_tarefa_exec;

  SELECT COALESCE(sum(ar.quantidade), 0) INTO v_reservado FROM public.abast_reserva ar
   WHERE ar.tarefa_id = p_tarefa_reserva AND ar.estoque_geral_id = p_linha AND ar.ativa;
  IF v_reservado < p_qtd OR COALESCE(l.quantidade_bloqueada, 0) < p_qtd THEN
    RAISE EXCEPTION USING ERRCODE = 'P0001', MESSAGE = jsonb_build_object('codigo', 'ABAST_RESERVA_INSUFICIENTE',
      'mensagem', format('A tarefa tem %s un. reservadas nesta linha e o pedido é de %s un. Confira a quantidade.', v_reservado, p_qtd))::text;
  END IF;

  SELECT s.saldo_ant_origem, s.saldo_ant_destino INTO v_ant_o, v_ant_d
    FROM public.fn_pme_capturar_saldos_anteriores(l.tenant_id, l.empresa_id, l.produto_id, 3, l.endereco_id, p_destino) s;

  IF p_sistema THEN PERFORM set_config('logitrack.execucao_sistema', '1', true); END IF;
  INSERT INTO public.tarefa_execucao (tenant_id, tarefa_id, usuario_id, status, atribuido_em, iniciado_em, concluido_em,
    quantidade_executada, hu, lote, validade, fabricacao, endereco_origem_id, endereco_destino_id)
  VALUES (l.tenant_id, p_tarefa_exec, p_usuario, 'EM_ANDAMENTO', now(), now(), now(),
    p_qtd, l.hu_id, l.lote, l.data_validade, l.data_fabricacao, l.endereco_id, p_destino)
  RETURNING id INTO execucao_id;
  IF p_sistema THEN PERFORM set_config('logitrack.execucao_sistema', '', true); END IF;

  INSERT INTO public.estoque_movimento (tenant_id, empresa_id, documento_origem_id, produto_id, hu_id,
    endereco_origem_id, endereco_destino_id, data_validade, lote, data_fabricacao, tipo_movimento, quantidade,
    tarefa_execucao_id, tipo_documento_origem, usuario_id, saldo_anterior_origem, saldo_posterior_origem,
    saldo_anterior_destino, saldo_posterior_destino)
  VALUES (l.tenant_id, l.empresa_id, t.id_documento_origem::text, l.produto_id, l.hu_id,
    l.endereco_id, p_destino, l.data_validade, l.lote, l.data_fabricacao, 3, p_qtd,
    execucao_id, 'ABASTECIMENTO', p_usuario, v_ant_o, v_ant_o - p_qtd, v_ant_d, COALESCE(v_ant_d, 0) + p_qtd)
  RETURNING id INTO v_mov;

  INSERT INTO public.estoque_geral (tenant_id, empresa_id, produto_id, endereco_id, hu_id, data_validade, data_fabricacao, lote,
    quantidade_disponivel, quantidade_bloqueada, quantidade_total)
  VALUES (l.tenant_id, l.empresa_id, l.produto_id, p_destino, COALESCE(p_hu_destino, public.hu_padrao()), l.data_validade,
    l.data_fabricacao, l.lote, CASE WHEN p_bloquear_destino THEN 0 ELSE p_qtd END,
    CASE WHEN p_bloquear_destino THEN p_qtd ELSE 0 END, p_qtd)
  ON CONFLICT (tenant_id, empresa_id, produto_id, endereco_id, hu_id, lote, data_validade, data_fabricacao)
  DO UPDATE SET quantidade_disponivel = estoque_geral.quantidade_disponivel + EXCLUDED.quantidade_disponivel,
                quantidade_bloqueada = COALESCE(estoque_geral.quantidade_bloqueada, 0) + EXCLUDED.quantidade_bloqueada,
                quantidade_total = estoque_geral.quantidade_total + EXCLUDED.quantidade_total, atualizado_em = now()
  RETURNING id INTO linha_destino_id;

  -- Baixa a origem só depois de creditar o destino: o gatilho da HU vê o saldo já no novo endereço
  -- (move a HU) e nunca uma HU sem saldo (que ele marcaria como Desmontada)
  UPDATE public.estoque_geral
     SET quantidade_bloqueada = quantidade_bloqueada - p_qtd, quantidade_total = quantidade_total - p_qtd, atualizado_em = now()
   WHERE id = p_linha;

  -- A reserva consumida acompanha o saldo quando o destino fica bloqueado
  v_resta := p_qtd;
  FOR r IN SELECT ar.* FROM public.abast_reserva ar
            WHERE ar.tarefa_id = p_tarefa_reserva AND ar.estoque_geral_id = p_linha AND ar.ativa
            ORDER BY CASE ar.tipo WHEN 'PICKING' THEN 0 ELSE 1 END, ar.criado_em FOR UPDATE LOOP
    EXIT WHEN v_resta <= 0;
    v_cons := LEAST(r.quantidade, v_resta);
    UPDATE public.abast_reserva SET quantidade = quantidade - v_cons,
           ativa = (quantidade - v_cons) > 0, baixada_em = CASE WHEN (quantidade - v_cons) > 0 THEN NULL ELSE now() END
     WHERE id = r.id;
    IF p_bloquear_destino THEN
      INSERT INTO public.abast_reserva (tenant_id, tarefa_id, estoque_geral_id, hu_id, produto_id, tipo, quantidade)
      VALUES (r.tenant_id, p_tarefa_reserva, linha_destino_id, COALESCE(p_hu_destino, public.hu_padrao()), r.produto_id, r.tipo, v_cons);
    END IF;
    v_resta := v_resta - v_cons;
  END LOOP;

  PERFORM public.fn_pme_atualizar_situacao_endereco(l.tenant_id, 3, l.endereco_id, p_destino);

  UPDATE public.tarefa_execucao SET status = 'CONCLUIDA', concluido_em = now() WHERE id = execucao_id;
END $function$;

REVOKE ALL ON FUNCTION public._fn_abast_reservar(uuid, uuid, text, numeric) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public._fn_abast_liberar(uuid, text, uuid) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public._fn_abast_hu_item_baixar(uuid, uuid, text, date, date, numeric) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public._fn_abast_mover(uuid, uuid, uuid, uuid, numeric, uuid, uuid, boolean, boolean) FROM PUBLIC, anon, authenticated;

-- ───────────── Configuração do armazém (com padrões) ─────────────
CREATE OR REPLACE FUNCTION public._fn_abast_config(p_tenant uuid, p_armazem uuid)
RETURNS TABLE(modo text, staging_id uuid, staging_desc text, prazo_min integer, nivel_sem integer, tolerancia numeric)
LANGUAGE sql
STABLE SECURITY DEFINER
SET search_path TO 'public'
AS $function$
  SELECT COALESCE(c.abast_modo, 'DIRETO'), c.endereco_staging_id, e.descricao, COALESCE(c.abast_prazo_staging_min, 60),
         COALESCE(c.abast_nivel_sem_empilhadeira, 1), COALESCE(c.abast_tolerancia_hu_pct, 10)
    FROM (SELECT 1) x
    LEFT JOIN public.armazem_config c ON c.tenant_id = p_tenant AND c.armazem_id = p_armazem AND c.ativo
    LEFT JOIN public.endereco e ON e.id = c.endereco_staging_id
   LIMIT 1;
$function$;
REVOKE ALL ON FUNCTION public._fn_abast_config(uuid, uuid) FROM PUBLIC, anon, authenticated;

-- ───────────── Sugestão (necessidade, origem, unidade, caminho, motivo) ─────────────
-- Uma linha por (picking, linha de origem). Necessidade sem origem que sirva vem com linha_id nula e o motivo.
-- p_pickings filtra os pickings (gravação e reativo); p_quantidade_minima (reativo) garante ao menos essa quantidade.
CREATE OR REPLACE FUNCTION public._fn_abast_sugerir(p_tenant uuid, p_empresa uuid, p_armazem uuid, p_tipo text,
  p_pickings uuid[] DEFAULT NULL, p_produtos uuid[] DEFAULT NULL, p_quantidade_minima numeric DEFAULT NULL)
RETURNS TABLE(
  ordem integer, produto_id uuid, picking_endereco_id uuid, picking_produto_id uuid, tipo text, prioridade text,
  saldo_picking numeric, est_minimo numeric, est_maximo numeric, a_caminho numeric, demanda numeric, alvo numeric,
  linha_id uuid, endereco_origem_id uuid, hu_id uuid, lote text, data_validade date, data_fabricacao date,
  quantidade numeric, unidade text, fator numeric, caminho text, exige_empilhadeira boolean, modo_execucao text,
  motivo text, sem_origem boolean)
LANGUAGE plpgsql
STABLE SECURITY DEFINER
SET search_path TO 'public'
AS $function$
DECLARE
  cfg record; n record; c record; v_usado jsonb := '{}'::jsonb; v_restante numeric; v_take numeric; v_disp numeric;
  v_fator numeric; v_unid text; v_cam text; v_exige boolean; v_modo text; v_motivo text; v_ok jsonb; v_rej jsonb;
  v_ordem integer := 0; v_hu_padrao uuid := public.hu_padrao(); v_achou boolean;
  v_lim_inteira numeric; v_pri text; v_regra record;
BEGIN
  SELECT * INTO cfg FROM public._fn_abast_config(p_tenant, p_armazem);
  SELECT * INTO v_regra FROM public.regra_armazenagem ra WHERE ra.tenant_id = p_tenant AND ra.armazem_id = p_armazem AND ra.ativo LIMIT 1;

  FOR n IN
    WITH pk AS (
      SELECT pp.id AS pp_id, pp.produto_id, pp.endereco_id, pp.est_minimo, pp.est_maximo, pp.picking_adicional,
             row_number() OVER (PARTITION BY pp.produto_id ORDER BY pp.picking_adicional, e.rua, e.predio, e.nivel, e.apto) AS ordem_pk
        FROM public.picking_produto pp
        JOIN public.endereco e ON e.id = pp.endereco_id
        JOIN public.produto pr ON pr.id = pp.produto_id AND pr.ativo
       WHERE pp.tenant_id = p_tenant AND pp.armazem_id = p_armazem AND pp.ativo AND pp.empresa_id = p_empresa
         AND (p_pickings IS NULL OR pp.endereco_id = ANY (p_pickings))
         AND (p_produtos IS NULL OR pp.produto_id = ANY (p_produtos))),
    saldo AS (
      SELECT pk.pp_id, COALESCE(sum(eg.quantidade_total), 0) AS saldo
        FROM pk LEFT JOIN public.estoque_geral eg ON eg.tenant_id = p_tenant AND eg.endereco_id = pk.endereco_id AND eg.produto_id = pk.produto_id
       GROUP BY pk.pp_id),
    caminho AS (
      SELECT pk.pp_id, COALESCE(sum(GREATEST(t.quantidade_requerida - COALESCE(t.quantidade_executada, 0), 0)), 0) AS qtd
        FROM pk JOIN public.tarefa t ON t.tenant_id = p_tenant AND t.produto_id = pk.produto_id AND t.id_local_destino = pk.endereco_id
        JOIN public.tipo_tarefa tt ON tt.id = t.tipo_tarefa_id AND tt.codigo = 'ABAST'
       WHERE t.status IN ('CRIADA', 'ATRIBUIDA', 'EM_ANDAMENTO', 'PAUSADA')
       GROUP BY pk.pp_id),
    dem AS (
      SELECT i.produto_id, sum(GREATEST(i.qtd_esperada - COALESCE(i.qtd_separada, 0) - COALESCE(i.qtde_cortada, 0), 0)) AS demanda
        FROM public.movimento_saida_item i JOIN public.movimento_saida ms ON ms.id = i.movimento_saida_id
       WHERE i.tenant_id = p_tenant AND ms.empresa_id = p_empresa AND i.status = 'PENDENTE'
         AND i.produto_id IN (SELECT pk.produto_id FROM pk)
       GROUP BY i.produto_id),
    base AS (
      SELECT pk.*, s.saldo, COALESCE(cm.qtd, 0) AS a_caminho, COALESCE(d.demanda, 0) AS demanda,
             (SELECT sum(p2.est_maximo) FROM pk p2 WHERE p2.produto_id = pk.produto_id) AS soma_max
        FROM pk JOIN saldo s ON s.pp_id = pk.pp_id LEFT JOIN caminho cm ON cm.pp_id = pk.pp_id
        LEFT JOIN dem d ON d.produto_id = pk.produto_id)
    SELECT b.*,
      CASE
        WHEN p_tipo = 'CORRETIVO' THEN CASE WHEN b.saldo <= b.est_minimo THEN b.est_maximo - b.saldo - b.a_caminho END
        WHEN p_tipo = 'PREVENTIVO' THEN CASE WHEN b.demanda > 0 THEN
             GREATEST(b.est_maximo + CASE WHEN b.ordem_pk = 1 THEN GREATEST(b.demanda - b.soma_max, 0) ELSE 0 END, 0)
             - b.saldo - b.a_caminho END
        ELSE GREATEST(b.est_maximo - b.saldo - b.a_caminho, COALESCE(p_quantidade_minima, 0) - b.a_caminho)
      END AS alvo_calc
      FROM base b
     ORDER BY b.produto_id, b.ordem_pk
  LOOP
    CONTINUE WHEN n.alvo_calc IS NULL OR n.alvo_calc <= 0;
    v_pri := CASE WHEN p_tipo = 'REATIVO' THEN 'URGENTE'
                  WHEN p_tipo = 'PREVENTIVO' AND n.demanda > 0 THEN 'URGENTE'
                  WHEN n.saldo <= 0 THEN 'ALTA' ELSE 'NORMAL' END;
    v_restante := n.alvo_calc;
    v_lim_inteira := n.alvo_calc + n.est_maximo * cfg.tolerancia / 100;
    v_achou := false; v_rej := NULL;
    SELECT COALESCE(max(pe.fator), 1) INTO v_fator FROM public.produto_embalagem pe
     WHERE pe.produto_id = n.produto_id AND pe.ativo AND pe.fator > 1;
    IF v_fator <= 1 THEN
      SELECT COALESCE(NULLIF(pr.fator_caixa, 0), 1) INTO v_fator FROM public.produto pr WHERE pr.id = n.produto_id;
    END IF;

    FOR c IN
      SELECT eg.id, eg.endereco_id, eg.hu_id, eg.lote, eg.data_validade, eg.data_fabricacao, eg.quantidade_disponivel AS disp,
             e.nivel, (eg.hu_id <> v_hu_padrao) AS tem_hu,
             (eg.hu_id = v_hu_padrao OR EXISTS (SELECT 1 FROM public.hu_evento he WHERE he.hu_id = eg.hu_id AND he.evento = 'RETIRADA_ABASTECIMENTO')) AS aberta,
             CASE WHEN eg.hu_id = v_hu_padrao THEN NULL ELSE
               (SELECT sum(e2.quantidade_total) FROM public.estoque_geral e2 WHERE e2.hu_id = eg.hu_id AND e2.quantidade_total > 0) END AS hu_total,
             CASE WHEN eg.hu_id = v_hu_padrao THEN NULL ELSE
               (SELECT count(*) FROM public.estoque_geral e2 WHERE e2.hu_id = eg.hu_id AND e2.quantidade_total > 0) END AS hu_linhas,
             CASE WHEN eg.hu_id = v_hu_padrao THEN NULL ELSE
               (SELECT COALESCE(sum(e2.quantidade_bloqueada), 0) FROM public.estoque_geral e2 WHERE e2.hu_id = eg.hu_id) END AS hu_bloq,
             pr.tipo_controle::text IN ('LOTE', 'VALIDADE') AS controla
        FROM public.estoque_geral eg
        JOIN public.endereco e ON e.id = eg.endereco_id
        JOIN public.produto pr ON pr.id = eg.produto_id
        LEFT JOIN public.hu h ON h.id = eg.hu_id AND eg.hu_id <> v_hu_padrao
       WHERE eg.tenant_id = p_tenant AND eg.empresa_id = p_empresa AND eg.produto_id = n.produto_id
         AND e.armazem_id = p_armazem AND e.tipo_endereco = 'PULMAO' AND e.ativo
         AND e.situacao::text IN ('LIVRE', 'OCUPADO')
         AND NOT public._fn_endereco_eh_staging(e.id)
         AND eg.quantidade_disponivel > 0
         AND (eg.data_validade = DATE '1900-01-01' OR eg.data_validade >= current_date)
         AND (eg.hu_id = v_hu_padrao OR (h.status = 'ARMAZENADA' AND COALESCE(h.disponibilidade::text, 'DISPONIVEL') NOT IN ('EM_MOVIMENTO', 'BLOQUEADA', 'DESCARTADA')
              AND NOT EXISTS (SELECT 1 FROM public.abast_tarefa x WHERE x.hu_id = eg.hu_id
                                AND x.etapa IN ('AGUARDANDO_DESCIDA', 'PRONTA', 'AGUARDANDO_DEVOLUCAO'))))
       ORDER BY CASE WHEN pr.tipo_controle::text IN ('LOTE', 'VALIDADE') THEN NULLIF(eg.data_validade, DATE '1900-01-01') END ASC NULLS LAST,
                CASE WHEN eg.hu_id = v_hu_padrao
                       OR EXISTS (SELECT 1 FROM public.hu_evento he WHERE he.hu_id = eg.hu_id AND he.evento = 'RETIRADA_ABASTECIMENTO')
                     THEN 0 ELSE 1 END,
                CASE WHEN eg.quantidade_disponivel >= n.alvo_calc THEN 0 ELSE 1 END,
                CASE WHEN eg.quantidade_disponivel >= n.alvo_calc THEN eg.quantidade_disponivel END ASC,
                eg.quantidade_disponivel DESC,
                COALESCE((SELECT min(he.created_at) FROM public.hu_evento he WHERE he.hu_id = eg.hu_id AND he.status_novo = 'ARMAZENADA'),
                         h.created_at, eg.atualizado_em),
                eg.id
    LOOP
      EXIT WHEN v_restante <= 0;
      v_disp := c.disp - COALESCE((v_usado->>c.id::text)::numeric, 0);
      CONTINUE WHEN v_disp <= 0;
      -- (HU armazenada costuma ficar RESERVADA desde a conferência; só Em movimento/Bloqueada fica fora)
      -- Uma HU atende uma tarefa só (duas tarefas não disputam a mesma HU na descida)
      CONTINUE WHEN c.tem_hu AND v_usado ? ('hu:' || c.hu_id::text);

      v_ok := public._fn_picking_aceita(p_tenant, p_armazem, n.produto_id, n.endereco_id,
                NULLIF(c.lote, ''), NULLIF(c.data_validade, DATE '1900-01-01'), 0);
      IF NOT (v_ok->>'valido')::boolean THEN
        v_rej := COALESCE(v_rej, v_ok->'codigos');
        CONTINUE;
      END IF;

      -- HU inteira: a HU só tem esta linha, nada dela está reservado, e o conteúdo cabe no picking (com a tolerância)
      IF c.tem_hu AND c.hu_linhas = 1 AND COALESCE(c.hu_bloq, 0) = 0 AND v_disp = c.hu_total AND c.hu_total <= v_lim_inteira
         AND COALESCE((SELECT en.capacidade_unidades FROM public.endereco en WHERE en.id = n.endereco_id), 'Infinity'::numeric)
             >= n.saldo + n.a_caminho + c.hu_total THEN
        v_take := c.hu_total; v_unid := 'HU_INTEIRA';
      ELSE
        v_take := LEAST(v_disp, v_restante);
        IF p_tipo = 'REATIVO' AND v_fator > 1 AND ceil(v_restante / v_fator) * v_fator <= v_disp THEN
          -- Reativo: a separação está esperando; arredonda para cima em caixas fechadas
          v_take := ceil(v_restante / v_fator) * v_fator; v_unid := 'CAIXA';
        ELSIF v_fator > 1 AND v_take >= v_fator THEN
          v_take := floor(v_take / v_fator) * v_fator; v_unid := 'CAIXA';
        ELSE
          v_unid := 'UNIDADE';
        END IF;
      END IF;
      CONTINUE WHEN v_take <= 0;

      v_exige := c.nivel > cfg.nivel_sem;
      v_cam := CASE WHEN v_unid = 'HU_INTEIRA' THEN 'INTEIRA'
                    WHEN NOT c.tem_hu OR NOT v_exige THEN 'NO_LUGAR'
                    ELSE 'DESCER' END;
      v_modo := CASE WHEN NOT v_exige OR NOT c.tem_hu THEN 'DIRETO'
                     WHEN cfg.modo = 'STAGING' THEN 'STAGING'
                     WHEN cfg.modo = 'MISTO' THEN CASE WHEN v_cam = 'INTEIRA' THEN 'DIRETO' ELSE 'STAGING' END
                     ELSE 'DIRETO' END;
      v_motivo := CASE WHEN c.controla AND c.data_validade <> DATE '1900-01-01' THEN 'Validade mais curta'
                       WHEN NOT c.tem_hu THEN 'Saldo solto no pulmão'
                       WHEN c.aberta THEN 'HU já aberta'
                       WHEN v_unid = 'HU_INTEIRA' THEN 'HU inteira cabe no picking'
                       WHEN c.disp >= n.alvo_calc THEN 'Menor HU que cobre o alvo'
                       ELSE 'Entrada mais antiga' END
                  || CASE WHEN c.controla AND NOT COALESCE(v_regra.permite_mistura_lote, false) AND n.saldo > 0
                          THEN ' · mesmo lote do picking' ELSE '' END;

      v_usado := v_usado || jsonb_build_object(c.id::text, COALESCE((v_usado->>c.id::text)::numeric, 0) + v_take);
      IF c.tem_hu THEN v_usado := v_usado || jsonb_build_object('hu:' || c.hu_id::text, true); END IF;
      v_restante := v_restante - v_take;
      v_ordem := v_ordem + 1; v_achou := true;

      ordem := v_ordem; produto_id := n.produto_id; picking_endereco_id := n.endereco_id; picking_produto_id := n.pp_id;
      tipo := p_tipo; prioridade := v_pri; saldo_picking := n.saldo; est_minimo := n.est_minimo; est_maximo := n.est_maximo;
      a_caminho := n.a_caminho; demanda := n.demanda; alvo := n.alvo_calc;
      linha_id := c.id; endereco_origem_id := c.endereco_id; hu_id := c.hu_id; lote := c.lote;
      data_validade := c.data_validade; data_fabricacao := c.data_fabricacao;
      quantidade := v_take; unidade := v_unid; fator := v_fator; caminho := v_cam; exige_empilhadeira := v_exige;
      modo_execucao := v_modo; motivo := v_motivo; sem_origem := false;
      RETURN NEXT;
    END LOOP;

    IF v_restante > 0 THEN
      v_ordem := v_ordem + 1;
      ordem := v_ordem; produto_id := n.produto_id; picking_endereco_id := n.endereco_id; picking_produto_id := n.pp_id;
      tipo := p_tipo; prioridade := v_pri; saldo_picking := n.saldo; est_minimo := n.est_minimo; est_maximo := n.est_maximo;
      a_caminho := n.a_caminho; demanda := n.demanda; alvo := n.alvo_calc;
      linha_id := NULL; endereco_origem_id := NULL; hu_id := NULL; lote := NULL; data_validade := NULL; data_fabricacao := NULL;
      quantidade := v_restante; unidade := NULL; fator := v_fator; caminho := NULL; exige_empilhadeira := NULL; modo_execucao := NULL;
      motivo := CASE WHEN v_rej IS NOT NULL AND NOT v_achou THEN public._fn_abast_motivo_mistura(v_rej)
                     WHEN v_achou THEN 'Sem saldo no pulmão para o restante'
                     ELSE 'Sem saldo no pulmão' END;
      sem_origem := true;
      RETURN NEXT;
    END IF;
  END LOOP;
END $function$;
REVOKE ALL ON FUNCTION public._fn_abast_sugerir(uuid, uuid, uuid, text, uuid[], uuid[], numeric) FROM PUBLIC, anon, authenticated;

-- ───────────── Status do documento ─────────────
CREATE OR REPLACE FUNCTION public._fn_abast_recalcular(p_abastecimento uuid)
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public'
AS $function$
DECLARE v_doc record; v_abertas integer; v_total integer; v_canc integer; v_mexeu boolean; v_novo text;
  v_principais integer; v_principais_canc integer;
BEGIN
  SELECT * INTO v_doc FROM public.abastecimento WHERE id = p_abastecimento FOR UPDATE;
  IF NOT FOUND THEN RETURN; END IF;
  SELECT count(*) FILTER (WHERE t.status NOT IN ('CONCLUIDA', 'CANCELADA')), count(*),
         count(*) FILTER (WHERE t.status = 'CANCELADA'),
         bool_or(t.status NOT IN ('CRIADA', 'CANCELADA') OR EXISTS (SELECT 1 FROM public.tarefa_execucao te WHERE te.tarefa_id = t.id)),
         count(*) FILTER (WHERE tt.codigo = 'ABAST'), count(*) FILTER (WHERE tt.codigo = 'ABAST' AND t.status = 'CANCELADA')
    INTO v_abertas, v_total, v_canc, v_mexeu, v_principais, v_principais_canc
    FROM public.tarefa t JOIN public.tipo_tarefa tt ON tt.id = t.tipo_tarefa_id
   WHERE t.tenant_id = v_doc.tenant_id AND t.id_documento_origem = p_abastecimento AND t.tipo_documento_origem = 'ABASTECIMENTO';
  IF v_total = 0 THEN RETURN; END IF;
  -- Cancelado = todas as tarefas principais canceladas (a descida e a devolução da HU não contam)
  v_novo := CASE WHEN v_abertas = 0 AND (v_canc = v_total OR (v_principais > 0 AND v_principais_canc = v_principais)) THEN 'CANCELADO'
                 WHEN v_abertas = 0 THEN 'FINALIZADO'
                 WHEN COALESCE(v_mexeu, false) THEN 'EM_EXECUCAO'
                 ELSE 'GERADO' END;
  IF v_novo IS DISTINCT FROM v_doc.status::text THEN
    UPDATE public.abastecimento SET status = v_novo::enum_status_abastecimento,
           finalizado_em = CASE WHEN v_novo IN ('FINALIZADO', 'CANCELADO') THEN COALESCE(finalizado_em, now()) ELSE NULL END
     WHERE id = p_abastecimento;
  END IF;
END $function$;
REVOKE ALL ON FUNCTION public._fn_abast_recalcular(uuid) FROM PUBLIC, anon, authenticated;

-- Cancelamento de qualquer tarefa do abastecimento, por qualquer caminho:
--  · principal com a HU no lugar de origem: devolve toda a reserva e cancela a descida aberta
--  · principal com a HU fora (staging): a HU fica travada e nasce/continua a tarefa de devolver
--  · descida cancelada antes de descer: cancela a principal junto
--  · devolver HU não pode ser cancelada enquanto a HU estiver fora
CREATE OR REPLACE FUNCTION public._fn_abast_ao_cancelar(p_tarefa uuid)
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public'
AS $function$
DECLARE a record; v_dev uuid;
BEGIN
  SELECT * INTO a FROM public.abast_tarefa WHERE tarefa_id = p_tarefa FOR UPDATE;
  IF FOUND THEN
    IF a.etapa IN ('CONCLUIDA', 'CANCELADA') THEN RETURN; END IF;
    IF a.endereco_atual_id <> a.endereco_origem_id AND a.hu_id <> public.hu_padrao() THEN
      -- HU fora da posição: a parte do picking passa a ser parte da HU e espera a devolução
      UPDATE public.abast_reserva SET tipo = 'HU' WHERE tarefa_id = p_tarefa AND ativa AND tipo = 'PICKING';
      IF a.tarefa_devolver_id IS NULL THEN
        v_dev := public._fn_abast_criar_tarefa_devolver(p_tarefa, NULL);
      END IF;
      UPDATE public.abast_tarefa SET etapa = 'AGUARDANDO_DEVOLUCAO', motivo = COALESCE(motivo, 'Cancelado com a HU fora'),
             updated_at = now() WHERE tarefa_id = p_tarefa;
    ELSE
      PERFORM public._fn_abast_liberar(p_tarefa);
      UPDATE public.abast_tarefa SET etapa = 'CANCELADA', updated_at = now() WHERE tarefa_id = p_tarefa;
      IF a.hu_id <> public.hu_padrao() THEN
        UPDATE public.hu SET disponibilidade = 'DISPONIVEL'
         WHERE id = a.hu_id AND disponibilidade = 'EM_MOVIMENTO'
           AND NOT EXISTS (SELECT 1 FROM public.abast_tarefa x WHERE x.hu_id = a.hu_id AND x.tarefa_id <> p_tarefa
                             AND x.etapa IN ('AGUARDANDO_DESCIDA', 'PRONTA', 'AGUARDANDO_DEVOLUCAO'));
      END IF;
    END IF;
    IF a.tarefa_descer_id IS NOT NULL THEN
      UPDATE public.tarefa SET status = 'CANCELADA', cancelado_em = now(), cancelado_origem = 'ABASTECIMENTO'
       WHERE id = a.tarefa_descer_id AND status NOT IN ('CONCLUIDA', 'CANCELADA');
    END IF;
    RETURN;
  END IF;

  SELECT * INTO a FROM public.abast_tarefa WHERE tarefa_descer_id = p_tarefa FOR UPDATE;
  IF FOUND THEN
    IF a.etapa = 'AGUARDANDO_DESCIDA' THEN
      UPDATE public.tarefa SET status = 'CANCELADA', cancelado_em = now(), cancelado_origem = 'ABASTECIMENTO'
       WHERE id = a.tarefa_id AND status NOT IN ('CONCLUIDA', 'CANCELADA');
    END IF;
    RETURN;
  END IF;

  SELECT * INTO a FROM public.abast_tarefa WHERE tarefa_devolver_id = p_tarefa;
  IF FOUND AND a.etapa = 'AGUARDANDO_DEVOLUCAO' THEN
    RAISE EXCEPTION USING ERRCODE = 'P0001', MESSAGE = jsonb_build_object('codigo', 'ABAST_DEVOLUCAO_OBRIGATORIA',
      'mensagem', 'A tarefa Devolver HU não pode ser cancelada: a HU está fora do pulmão. Devolva a HU pelo coletor.')::text;
  END IF;
END $function$;
REVOKE ALL ON FUNCTION public._fn_abast_ao_cancelar(uuid) FROM PUBLIC, anon, authenticated;

-- Cria a tarefa Devolver HU (empilhador). No modo direto ela já nasce com quem fez a entrega.
CREATE OR REPLACE FUNCTION public._fn_abast_criar_tarefa_devolver(p_tarefa uuid, p_usuario uuid)
RETURNS uuid
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public'
AS $function$
DECLARE a record; t record; v_tipo uuid; v_id uuid; v_qtd numeric;
BEGIN
  SELECT * INTO a FROM public.abast_tarefa WHERE tarefa_id = p_tarefa;
  IF a.tarefa_devolver_id IS NOT NULL THEN RETURN a.tarefa_devolver_id; END IF;
  SELECT * INTO t FROM public.tarefa WHERE id = p_tarefa;
  SELECT id INTO v_tipo FROM public.tipo_tarefa WHERE tenant_id = a.tenant_id AND codigo = 'ABAST-DEV' LIMIT 1;
  SELECT COALESCE(sum(eg.quantidade_total), 0) INTO v_qtd FROM public.estoque_geral eg WHERE eg.hu_id = a.hu_id AND eg.quantidade_total > 0;
  INSERT INTO public.tarefa (tenant_id, empresa_id, tipo_tarefa_id, produto_id, id_local_origem, quantidade_requerida,
    armazem_id, id_documento_origem, tipo_documento_origem, prioridade_tarefa, status, criado_por)
  VALUES (a.tenant_id, a.empresa_id, v_tipo, a.produto_id, a.endereco_atual_id, v_qtd, a.armazem_id, a.abastecimento_id,
    'ABASTECIMENTO', t.prioridade_tarefa, 'CRIADA', p_usuario)
  RETURNING id INTO v_id;
  UPDATE public.abast_tarefa SET tarefa_devolver_id = v_id, updated_at = now() WHERE tarefa_id = p_tarefa;
  IF p_usuario IS NOT NULL THEN
    PERFORM public._fn_atribuicao_abrir(v_id, p_usuario, 'AUTO_CONVOCADO', p_usuario, now());
    UPDATE public.tarefa SET status = 'ATRIBUIDA' WHERE id = v_id;
  END IF;
  RETURN v_id;
END $function$;
REVOKE ALL ON FUNCTION public._fn_abast_criar_tarefa_devolver(uuid, uuid) FROM PUBLIC, anon, authenticated;

CREATE OR REPLACE FUNCTION public.tg_tarefa_abastecimento_status()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public'
AS $function$
BEGIN
  IF NEW.status = 'CANCELADA' AND OLD.status IS DISTINCT FROM 'CANCELADA' THEN
    PERFORM public._fn_abast_ao_cancelar(NEW.id);
  END IF;
  IF NEW.id_documento_origem IS NOT NULL THEN
    PERFORM public._fn_abast_recalcular(NEW.id_documento_origem);
  END IF;
  RETURN NULL;
END $function$;

DROP TRIGGER IF EXISTS trg_tarefa_abastecimento_status ON public.tarefa;
CREATE TRIGGER trg_tarefa_abastecimento_status
  AFTER UPDATE OF status ON public.tarefa
  FOR EACH ROW WHEN (NEW.tipo_documento_origem = 'ABASTECIMENTO' AND OLD.status IS DISTINCT FROM NEW.status)
  EXECUTE FUNCTION public.tg_tarefa_abastecimento_status();
