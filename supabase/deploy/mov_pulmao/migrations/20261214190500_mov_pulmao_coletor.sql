-- Movimentos verticais · parte 5: RPCs do coletor (F1 a F3).
-- Entrada única "Movimentar pulmão": ler origem → escolher ação → destino → gravar → concluído (com Desfazer por 15 min).
-- Toda recusa sai no formato {sucesso:false, codigo, mensagem}; sucesso em {sucesso:true, codigo, mensagem, dados}.
-- Cada gravação aceita p_id_operacao: repetir devolve a 1ª resposta (repetida=true); recusas ficam em mov_operacao.

-- ───────────── Auxiliares ─────────────
-- Linhas escolhidas pelo operador: [{estoque_geral_id, quantidade}] → linhas conferidas (do endereço, só o disponível)
CREATE OR REPLACE FUNCTION public._fn_mov_itens_conferir(p_tenant uuid, p_endereco uuid, p_itens jsonb)
RETURNS jsonb
LANGUAGE plpgsql
STABLE SECURITY DEFINER
SET search_path TO 'public'
AS $function$
DECLARE i jsonb; l record; v_out jsonb := '[]'::jsonb; v_qtd numeric; v_ids uuid[] := '{}';
BEGIN
  IF p_itens IS NULL OR jsonb_typeof(p_itens) <> 'array' OR jsonb_array_length(p_itens) = 0 THEN
    PERFORM public._fn_mov_falha('NADA_A_MOVER', 'Escolha ao menos um item e a quantidade.');
  END IF;
  FOR i IN SELECT * FROM jsonb_array_elements(p_itens) LOOP
    v_qtd := (i->>'quantidade')::numeric;
    SELECT eg.*, p.sku, p.descricao AS produto INTO l FROM public.estoque_geral eg JOIN public.produto p ON p.id = eg.produto_id
     WHERE eg.id = (i->>'estoque_geral_id')::uuid AND eg.tenant_id = p_tenant;
    IF NOT FOUND OR l.endereco_id IS DISTINCT FROM p_endereco THEN
      PERFORM public._fn_mov_falha('SALDO_MUDOU', 'Um dos itens não está mais neste endereço. Leia a origem de novo.');
    END IF;
    IF l.id = ANY (v_ids) THEN
      PERFORM public._fn_mov_falha('ITEM_REPETIDO', format('O item %s foi escolhido duas vezes.', l.sku));
    END IF;
    v_ids := v_ids || l.id;
    IF v_qtd IS NULL OR v_qtd <= 0 THEN
      PERFORM public._fn_mov_falha('QUANTIDADE_INVALIDA', format('Informe a quantidade de %s.', l.sku));
    END IF;
    IF v_qtd > l.quantidade_disponivel THEN
      PERFORM public._fn_mov_falha(CASE WHEN v_qtd <= l.quantidade_total THEN 'SALDO_RESERVADO' ELSE 'SALDO_INSUFICIENTE' END,
        format('%s: só %s un. estão livres para mover.', l.sku, l.quantidade_disponivel));
    END IF;
    v_out := v_out || jsonb_build_object('estoque_geral_id', l.id, 'produto_id', l.produto_id, 'sku', l.sku, 'produto', l.produto,
      'lote', l.lote, 'data_validade', l.data_validade, 'data_fabricacao', l.data_fabricacao, 'hu_id', l.hu_id,
      'empresa_id', l.empresa_id, 'quantidade', v_qtd);
  END LOOP;
  RETURN v_out;
END $function$;

-- Destino diferente do sugerido e motivo, conforme as Configurações do armazém
CREATE OR REPLACE FUNCTION public._fn_mov_regra_motivo(p_regras jsonb, p_destino uuid, p_sugerido uuid, p_motivo text)
RETURNS void
LANGUAGE plpgsql
AS $function$
DECLARE v_mov jsonb := p_regras->'movimentacao'; v_trocou boolean := p_sugerido IS NOT NULL AND p_destino IS DISTINCT FROM p_sugerido;
BEGIN
  IF v_trocou AND v_mov->>'destino_diferente' = 'BLOQUEAR' THEN
    PERFORM public._fn_mov_falha('DESTINO_DIFERENTE_BLOQUEADO', 'Regra do armazém: leve para o destino sugerido.');
  END IF;
  IF nullif(btrim(COALESCE(p_motivo, '')), '') IS NULL
     AND ((v_mov->>'exige_motivo')::boolean OR (v_trocou AND v_mov->>'destino_diferente' = 'PERMITIR_COM_MOTIVO')) THEN
    PERFORM public._fn_mov_falha('MOTIVO_OBRIGATORIO',
      CASE WHEN v_trocou THEN 'Regra do armazém: informe o motivo de levar para outro destino.'
           ELSE 'Regra do armazém: informe o motivo do movimento.' END);
  END IF;
END $function$;

-- HU nova já armazenada no destino
CREATE OR REPLACE FUNCTION public._fn_mov_hu_criar(p_tenant uuid, p_empresa uuid, p_armazem uuid, p_endereco uuid, p_tipo_hu text,
  p_tamanho text, p_usuario uuid, p_origem text, OUT hu_id uuid, OUT codigo_hu text)
RETURNS record
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public'
AS $function$
BEGIN
  IF COALESCE(p_tipo_hu, 'PALLET') <> ALL (enum_range(NULL::public.enum_tipo_hu)::text[]) THEN
    PERFORM public._fn_mov_falha('TIPO_HU_INVALIDO', 'Escolha o tipo da HU da lista.');
  END IF;
  IF p_tamanho IS NOT NULL AND p_tamanho <> ALL (enum_range(NULL::public.enum_tamanho_hu)::text[]) THEN
    PERFORM public._fn_mov_falha('TAMANHO_INVALIDO', 'Escolha um tamanho da lista.');
  END IF;
  codigo_hu := public._fn_hu_proximo_codigo(p_tenant, p_empresa);
  INSERT INTO public.hu (tenant_id, empresa_id, armazem_id, endereco_id, codigo_hu, tipo_hu, tamanho, status, disponibilidade,
                         created_by, updated_by, ativo, fechada_em)
  VALUES (p_tenant, p_empresa, p_armazem, p_endereco, codigo_hu, COALESCE(p_tipo_hu, 'PALLET')::public.enum_tipo_hu,
          nullif(p_tamanho, '')::public.enum_tamanho_hu, 'ARMAZENADA', 'DISPONIVEL', p_usuario, p_usuario, true, now())
  RETURNING id INTO hu_id;
  PERFORM public._fn_hu_evento(p_tenant, hu_id, 'CRIADA', NULL, 'ARMAZENADA', p_usuario, NULL, jsonb_build_object('origem', p_origem));
END $function$;

-- Conteúdo de um endereço (ou de uma HU) para a tela de origem
CREATE OR REPLACE FUNCTION public._fn_mov_conteudo(p_tenant uuid, p_endereco uuid, p_hu uuid DEFAULT NULL)
RETURNS jsonb
LANGUAGE sql
STABLE SECURITY DEFINER
SET search_path TO 'public'
AS $function$
  WITH linhas AS (
    SELECT eg.id, eg.hu_id, eg.produto_id, p.sku, p.descricao, eg.lote, eg.data_validade, eg.data_fabricacao,
           eg.quantidade_total, eg.quantidade_disponivel, eg.quantidade_bloqueada, pp.un_por_caixa
      FROM public.estoque_geral eg JOIN public.produto p ON p.id = eg.produto_id
      LEFT JOIN LATERAL public._fn_hu_padrao_pallet(eg.produto_id) pp ON true
     WHERE eg.tenant_id = p_tenant AND eg.endereco_id = p_endereco AND eg.quantidade_total > 0
       AND (p_hu IS NULL OR eg.hu_id = p_hu)),
  item AS (SELECT l.hu_id, jsonb_agg(jsonb_build_object('estoque_geral_id', l.id, 'produto_id', l.produto_id, 'sku', l.sku,
             'produto', l.descricao, 'lote', nullif(l.lote, ''), 'data_validade', nullif(l.data_validade, DATE '1900-01-01'),
             'quantidade', l.quantidade_total, 'disponivel', l.quantidade_disponivel, 'reservado', l.quantidade_bloqueada,
             'un_por_caixa', l.un_por_caixa) ORDER BY l.sku, l.data_validade, l.lote) AS itens
             FROM linhas l GROUP BY l.hu_id)
  SELECT jsonb_build_object(
    'hus', COALESCE((SELECT jsonb_agg(jsonb_build_object('hu_id', h.id, 'codigo_hu', h.codigo_hu, 'tipo_hu', h.tipo_hu, 'tamanho', h.tamanho,
              'status', h.status, 'disponibilidade', h.disponibilidade,
              'ocupacao_pct', (SELECT round(COALESCE(sum(o.fracao), 0) * 100) FROM public._fn_hu_ocupacao(p_tenant, h.id) o),
              'itens', item.itens) ORDER BY h.codigo_hu)
              FROM item JOIN public.hu h ON h.id = item.hu_id WHERE item.hu_id <> public.hu_padrao()), '[]'::jsonb),
    'solto', COALESCE((SELECT item.itens FROM item WHERE item.hu_id = public.hu_padrao()), '[]'::jsonb));
$function$;

-- ───────────── Ler a origem ─────────────
CREATE OR REPLACE FUNCTION public.rpc_coletor_mov_ler_origem(p_armazem_id uuid, p_codigo text)
RETURNS jsonb
LANGUAGE plpgsql
STABLE SECURITY DEFINER
SET search_path TO 'public'
AS $function$
DECLARE v_ctx jsonb; v_tenant uuid; v_usuario uuid; v_hu record; v_end record; v_cont jsonb; v_pend jsonb; v_regras jsonb;
  v_acoes jsonb := '[]'::jsonb; v_so_ordem boolean; v_tem_disp boolean; v_tem_solto boolean; v_aviso text; v_cfg record;
BEGIN
  v_ctx := public._fn_mov_contexto(ARRAY['coletor.movimentos.pulmao:READ']);
  IF NOT (v_ctx->>'sucesso')::boolean THEN RETURN v_ctx; END IF;
  v_tenant := (v_ctx->>'tenant_id')::uuid; v_usuario := (v_ctx->>'usuario_id')::uuid;
  IF NOT EXISTS (SELECT 1 FROM public.armazem a WHERE a.id = p_armazem_id AND a.tenant_id = v_tenant) THEN
    RETURN jsonb_build_object('sucesso', false, 'codigo', 'ARMAZEM_NAO_ENCONTRADO', 'mensagem', 'Armazém não encontrado.');
  END IF;

  SELECT h.* INTO v_hu FROM public.hu h WHERE h.id = public._fn_abast_hu_por_codigo(v_tenant, p_codigo);
  IF v_hu.id IS NOT NULL THEN
    IF v_hu.status::text <> 'ARMAZENADA' THEN
      RETURN jsonb_build_object('sucesso', false, 'codigo', 'HU_NAO_ARMAZENADA',
        'mensagem', format('A HU %s está %s. HU aberta, fechada ou em trânsito vai pela Armazenar HU.', v_hu.codigo_hu, lower(v_hu.status::text)));
    END IF;
    IF v_hu.armazem_id IS DISTINCT FROM p_armazem_id THEN
      RETURN jsonb_build_object('sucesso', false, 'codigo', 'HU_OUTRO_ARMAZEM', 'mensagem', format('A HU %s é de outro armazém.', v_hu.codigo_hu));
    END IF;
  END IF;
  SELECT e.*, s.tipo::text AS setor_tipo INTO v_end FROM public.endereco e LEFT JOIN public.setor s ON s.id = e.setor_id
   WHERE e.id = COALESCE(v_hu.endereco_id, public._fn_abast_endereco_por_codigo(v_tenant, p_armazem_id, p_codigo)) AND e.tenant_id = v_tenant;
  IF v_end.id IS NULL THEN
    RETURN jsonb_build_object('sucesso', false, 'codigo', 'CODIGO_NAO_ENCONTRADO',
      'mensagem', format('Nenhum endereço ou HU com o código %s.', COALESCE(p_codigo, '')));
  END IF;
  IF v_end.armazem_id IS DISTINCT FROM p_armazem_id THEN
    RETURN jsonb_build_object('sucesso', false, 'codigo', 'ENDERECO_OUTRO_ARMAZEM', 'mensagem', format('O endereço %s é de outro armazém.', v_end.descricao));
  END IF;

  v_cont := public._fn_mov_conteudo(v_tenant, v_end.id, v_hu.id);
  v_pend := public._fn_mov_pendencias(v_tenant, ARRAY[v_end.id],
              ARRAY(SELECT (x->>'hu_id')::uuid FROM jsonb_array_elements(v_cont->'hus') x), false);
  v_regras := public._fn_armazem_regras(v_tenant, p_armazem_id);
  v_so_ordem := v_regras->'movimentacao'->>'avulso' = 'SO_ORDEM';
  SELECT * INTO v_cfg FROM public.armazem_config ac WHERE ac.tenant_id = v_tenant AND ac.armazem_id = p_armazem_id;
  v_tem_solto := EXISTS (SELECT 1 FROM jsonb_array_elements(v_cont->'solto') x WHERE (x->>'disponivel')::numeric > 0);
  v_tem_disp := v_tem_solto OR EXISTS (SELECT 1 FROM jsonb_array_elements(v_cont->'hus') h, jsonb_array_elements(h->'itens') x
                                        WHERE (x->>'disponivel')::numeric > 0);

  IF v_end.situacao::text IN ('BLOQUEADO', 'BLOQUEADO_INVENTARIO') THEN
    v_aviso := format('O endereço %s está %s. Nada sai daqui até liberar.', v_end.descricao,
                      CASE WHEN v_end.situacao::text = 'BLOQUEADO' THEN 'bloqueado' ELSE 'em inventário' END);
  ELSIF v_end.id IN (v_cfg.endereco_avaria_id, v_cfg.endereco_quarentena_id, v_cfg.endereco_cancelamento_id) THEN
    v_aviso := format('O endereço %s é de avaria, quarentena ou cancelamento e não usa Movimentar pulmão.', v_end.descricao);
  ELSIF jsonb_array_length(v_pend) > 0 THEN
    v_aviso := 'Há tarefa aberta neste endereço ou HU. Espere terminar para movimentar.';
  ELSIF NOT v_tem_disp THEN
    v_aviso := 'Nada livre para mover aqui: o saldo está reservado ou o endereço está vazio.';
  ELSIF v_end.tipo_endereco::text = 'PULMAO' THEN
    IF v_hu.id IS NOT NULL OR jsonb_array_length(v_cont->'hus') > 0 THEN
      IF NOT v_so_ordem AND public.fn_usuario_tem_permissao(v_usuario, 'coletor.movimentos.pulmao.mover-hu', 'EXECUTE') THEN
        v_acoes := v_acoes || '"MOVER_HU"'::jsonb; END IF;
      IF NOT v_so_ordem AND public.fn_usuario_tem_permissao(v_usuario, 'coletor.movimentos.pulmao.juntar', 'EXECUTE') THEN
        v_acoes := v_acoes || '"JUNTAR"'::jsonb; END IF;
    END IF;
    IF NOT v_so_ordem AND public.fn_usuario_tem_permissao(v_usuario, 'coletor.movimentos.pulmao.tirar-parte', 'EXECUTE') THEN
      v_acoes := v_acoes || '"TIRAR_PARTE"'::jsonb; END IF;
    IF v_tem_solto AND v_hu.id IS NULL AND public.fn_usuario_tem_permissao(v_usuario, 'coletor.movimentos.pulmao.paletizar', 'EXECUTE') THEN
      v_acoes := v_acoes || '"PALETIZAR"'::jsonb; END IF;
    IF public.fn_usuario_tem_permissao(v_usuario, 'coletor.movimentos.pulmao.descer', 'EXECUTE') THEN
      v_acoes := v_acoes || '"DESCER"'::jsonb; END IF;
  ELSIF v_end.tipo_endereco::text = 'PICKING' THEN
    IF NOT v_so_ordem AND public.fn_usuario_tem_permissao(v_usuario, 'coletor.movimentos.pulmao.subir', 'EXECUTE') THEN
      v_acoes := v_acoes || '"SUBIR"'::jsonb; END IF;
  END IF;
  IF v_aviso IS NULL AND jsonb_array_length(v_acoes) = 0 THEN
    v_aviso := 'Seu perfil não tem ação de movimento para este endereço. Peça ao administrador em Perfis de Acesso.';
  END IF;

  RETURN jsonb_build_object('sucesso', true, 'codigo', 'ORIGEM_LIDA', 'mensagem', v_end.descricao,
    'dados', jsonb_build_object(
      'tipo_leitura', CASE WHEN v_hu.id IS NOT NULL THEN 'HU' ELSE 'ENDERECO' END,
      'hu_id', v_hu.id,
      'endereco', jsonb_build_object('id', v_end.id, 'descricao', v_end.descricao, 'codigo_endereco', v_end.codigo_endereco,
                                     'tipo', v_end.tipo_endereco, 'situacao', v_end.situacao),
      'hus', v_cont->'hus', 'solto', v_cont->'solto', 'pendencias', v_pend, 'acoes', v_acoes, 'aviso', v_aviso,
      'regras', jsonb_build_object('exige_motivo', v_regras->'movimentacao'->'exige_motivo',
                                   'destino_diferente', v_regras->'movimentacao'->'destino_diferente',
                                   'excesso_pallet', v_regras->'hu'->'excesso_pallet')));
END $function$;

-- ───────────── Destinos sugeridos ─────────────
-- p_acao: MOVER_HU | TIRAR_PARTE | SUBIR | JUNTAR | DESCER | PALETIZAR
CREATE OR REPLACE FUNCTION public.rpc_coletor_mov_destinos(p_armazem_id uuid, p_acao text, p_endereco_origem_id uuid,
  p_hu_id uuid DEFAULT NULL, p_itens jsonb DEFAULT NULL)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public'
AS $function$
DECLARE v_ctx jsonb; v_tenant uuid; v_usuario uuid; v_itens jsonb; v_produto uuid; v_pulmoes jsonb := '[]'::jsonb; v_hus jsonb := '[]'::jsonb;
  v_pickings jsonb := '[]'::jsonb; v_res uuid; v_min int; v_r jsonb;
BEGIN
  v_ctx := public._fn_mov_contexto(ARRAY['coletor.movimentos.pulmao:READ']);
  IF NOT (v_ctx->>'sucesso')::boolean THEN RETURN v_ctx; END IF;
  v_tenant := (v_ctx->>'tenant_id')::uuid; v_usuario := (v_ctx->>'usuario_id')::uuid;
  IF NOT EXISTS (SELECT 1 FROM public.endereco e WHERE e.id = p_endereco_origem_id AND e.tenant_id = v_tenant AND e.armazem_id = p_armazem_id) THEN
    RETURN jsonb_build_object('sucesso', false, 'codigo', 'ENDERECO_NAO_ENCONTRADO', 'mensagem', 'Endereço de origem não encontrado neste armazém.');
  END IF;
  IF p_hu_id IS NOT NULL AND NOT EXISTS (SELECT 1 FROM public.hu h WHERE h.id = p_hu_id AND h.tenant_id = v_tenant) THEN
    RETURN jsonb_build_object('sucesso', false, 'codigo', 'HU_NAO_ENCONTRADA', 'mensagem', 'HU não encontrada.');
  END IF;
  BEGIN
    v_itens := CASE WHEN p_acao IN ('MOVER_HU', 'JUNTAR') THEN public._fn_hu_itens_json(p_hu_id)
                    WHEN p_itens IS NOT NULL THEN public._fn_mov_itens_conferir(v_tenant, p_endereco_origem_id, p_itens)
                    ELSE '[]'::jsonb END;
  EXCEPTION WHEN others THEN
    v_r := public._fn_mov_erro_json(SQLSTATE, SQLERRM); IF v_r IS NULL THEN RAISE; END IF; RETURN v_r;
  END;
  v_produto := (v_itens->0->>'produto_id')::uuid;

  IF p_acao = 'MOVER_HU' THEN
    SELECT COALESCE(jsonb_agg(to_jsonb(s)), '[]'::jsonb) INTO v_pulmoes
      FROM public._fn_armz_sugerir_pulmao(v_tenant, p_armazem_id, p_hu_id, NULL, 4) s WHERE s.endereco_id <> p_endereco_origem_id;
    v_res := (v_pulmoes->0->>'endereco_id')::uuid;
    IF v_res IS NOT NULL THEN
      v_min := (public._fn_armazem_regras(v_tenant, p_armazem_id)->'pulmao'->>'reserva_destino_min')::int;
      DELETE FROM public.armz_reserva_endereco WHERE hu_id = p_hu_id OR (usuario_id = v_usuario AND expira_em <= now());
      INSERT INTO public.armz_reserva_endereco (tenant_id, endereco_id, hu_id, usuario_id, expira_em)
      VALUES (v_tenant, v_res, p_hu_id, v_usuario, now() + make_interval(mins => v_min));
    END IF;
  ELSIF p_acao IN ('TIRAR_PARTE', 'SUBIR') THEN
    SELECT COALESCE(jsonb_agg(to_jsonb(s)), '[]'::jsonb) INTO v_pulmoes
      FROM public._fn_armz_sugerir_pulmao(v_tenant, p_armazem_id, NULL, v_produto, 4) s;
  ELSIF p_acao = 'DESCER' THEN
    SELECT COALESCE(jsonb_agg(jsonb_build_object('endereco_id', e.id, 'endereco', e.descricao, 'codigo_endereco', e.codigo_endereco,
             'saldo', (SELECT COALESCE(sum(eg.quantidade_total), 0) FROM public.estoque_geral eg WHERE eg.endereco_id = e.id AND eg.produto_id = v_produto),
             'minimo', pp.est_minimo, 'maximo', pp.est_maximo) ORDER BY e.rua, e.predio, e.nivel, e.apto), '[]'::jsonb) INTO v_pickings
      FROM public.picking_produto pp JOIN public.endereco e ON e.id = pp.endereco_id
     WHERE pp.tenant_id = v_tenant AND pp.armazem_id = p_armazem_id AND pp.produto_id = v_produto AND pp.ativo AND e.ativo;
  END IF;

  IF p_acao IN ('TIRAR_PARTE', 'SUBIR', 'JUNTAR') AND v_produto IS NOT NULL THEN
    SELECT COALESCE(jsonb_agg(c ORDER BY (c->>'ocupacao_pct')::numeric DESC) FILTER (WHERE c IS NOT NULL), '[]'::jsonb) INTO v_hus FROM (
      SELECT jsonb_build_object('hu_id', h.id, 'codigo_hu', h.codigo_hu, 'endereco_id', h.endereco_id, 'endereco', e.descricao,
               'ocupacao_pct', ac->'ocupacao_antes', 'ocupacao_depois_pct', ac->'ocupacao_depois', 'aviso', ac->'aviso') AS c
        FROM public.hu h JOIN public.endereco e ON e.id = h.endereco_id
        CROSS JOIN LATERAL public._fn_hu_aceita(v_tenant, p_armazem_id, h.id, v_itens) ac
       WHERE h.tenant_id = v_tenant AND h.armazem_id = p_armazem_id AND h.status = 'ARMAZENADA' AND h.id IS DISTINCT FROM p_hu_id
         AND e.tipo_endereco = 'PULMAO'
         AND EXISTS (SELECT 1 FROM public.hu_item hi WHERE hi.hu_id = h.id AND hi.produto_id = v_produto)
         AND (ac->>'aceito')::boolean
       LIMIT 5) x;
  END IF;

  RETURN jsonb_build_object('sucesso', true, 'codigo', 'DESTINOS', 'mensagem',
    CASE WHEN jsonb_array_length(v_pulmoes) + jsonb_array_length(v_hus) + jsonb_array_length(v_pickings) = 0
         THEN 'Sem sugestão. Leia o destino que quiser.' ELSE 'Destinos sugeridos.' END,
    'dados', jsonb_build_object('pulmoes', v_pulmoes, 'hus', v_hus, 'pickings', v_pickings,
                                'reservado', v_res, 'reservado_min', v_min));
END $function$;

-- ───────────── Conferir o destino lido (não grava) ─────────────
CREATE OR REPLACE FUNCTION public.rpc_coletor_mov_conferir_destino(p_armazem_id uuid, p_acao text, p_endereco_origem_id uuid, p_codigo text,
  p_hu_id uuid DEFAULT NULL, p_itens jsonb DEFAULT NULL, p_hu_destino text DEFAULT NULL)
RETURNS jsonb
LANGUAGE plpgsql
STABLE SECURITY DEFINER
SET search_path TO 'public'
AS $function$
DECLARE v_ctx jsonb; v_tenant uuid; v_itens jsonb; v_dest uuid; v_hu_dest record; v_hd_id uuid; v_hd_cod text; v_ctxv jsonb; v_v jsonb; v_r jsonb;
BEGIN
  v_ctx := public._fn_mov_contexto(ARRAY['coletor.movimentos.pulmao:READ']);
  IF NOT (v_ctx->>'sucesso')::boolean THEN RETURN v_ctx; END IF;
  v_tenant := (v_ctx->>'tenant_id')::uuid;
  BEGIN
    v_itens := CASE WHEN p_acao IN ('MOVER_HU', 'JUNTAR') THEN public._fn_hu_itens_json(p_hu_id)
                    ELSE public._fn_mov_itens_conferir(v_tenant, p_endereco_origem_id, p_itens) END;
  EXCEPTION WHEN others THEN
    v_r := public._fn_mov_erro_json(SQLSTATE, SQLERRM); IF v_r IS NULL THEN RAISE; END IF; RETURN v_r;
  END;

  IF p_acao = 'JUNTAR' OR (p_hu_destino IS NOT NULL AND upper(p_hu_destino) <> 'NOVA') THEN
    SELECT h.* INTO v_hu_dest FROM public.hu h
     WHERE h.id = public._fn_abast_hu_por_codigo(v_tenant, CASE WHEN p_acao = 'JUNTAR' THEN p_codigo ELSE p_hu_destino END);
    IF v_hu_dest.id IS NULL THEN
      RETURN jsonb_build_object('sucesso', false, 'codigo', 'HU_NAO_ENCONTRADA', 'mensagem', 'HU de destino não encontrada.');
    END IF;
    v_hd_id := v_hu_dest.id; v_hd_cod := v_hu_dest.codigo_hu;
    v_dest := CASE WHEN p_acao = 'JUNTAR' THEN v_hu_dest.endereco_id
                   ELSE public._fn_abast_endereco_por_codigo(v_tenant, p_armazem_id, p_codigo) END;
    v_ctxv := jsonb_build_object('modo', 'HU_EXISTENTE', 'hu_id', p_hu_id, 'hu_destino_id', v_hu_dest.id, 'itens', v_itens,
                                 'empresa_id', COALESCE(v_itens->0->>'empresa_id', (SELECT h.empresa_id::text FROM public.hu h WHERE h.id = p_hu_id)));
    IF p_acao = 'JUNTAR' AND v_hu_dest.status::text <> 'ARMAZENADA' THEN
      RETURN jsonb_build_object('sucesso', false, 'codigo', 'HU_NAO_ARMAZENADA', 'mensagem', format('A HU %s não está armazenada.', v_hu_dest.codigo_hu));
    END IF;
  ELSE
    v_dest := public._fn_abast_endereco_por_codigo(v_tenant, p_armazem_id, p_codigo);
    v_ctxv := jsonb_build_object('modo', CASE p_acao WHEN 'MOVER_HU' THEN 'HU_INTEIRA' WHEN 'DESCER' THEN 'PICKING'
                                                     WHEN 'PALETIZAR' THEN 'PALETIZAR' ELSE 'HU_NOVA' END,
                                 'hu_id', p_hu_id, 'origem_endereco_id', p_endereco_origem_id, 'itens', v_itens);
  END IF;
  IF v_dest IS NULL THEN
    RETURN jsonb_build_object('sucesso', false, 'codigo', 'CODIGO_NAO_ENCONTRADO', 'mensagem', format('Nenhum endereço com o código %s.', COALESCE(p_codigo, '')));
  END IF;
  v_v := public._fn_mov_validar_destino(v_tenant, p_armazem_id, v_dest, v_ctxv);
  RETURN jsonb_build_object('sucesso', (v_v->>'aceito')::boolean, 'codigo', v_v->>'codigo', 'mensagem', v_v->>'mensagem',
    'dados', v_v || jsonb_build_object('endereco_id', v_dest, 'hu_destino_id', v_hd_id, 'codigo_hu_destino', v_hd_cod));
END $function$;

-- ───────────── Mover HU inteira (MOV-HU) ─────────────
CREATE OR REPLACE FUNCTION public.rpc_coletor_mov_hu(p_hu_id uuid, p_codigo_destino text, p_destino_sugerido_id uuid DEFAULT NULL,
  p_motivo text DEFAULT NULL, p_id_operacao uuid DEFAULT NULL)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public'
AS $function$
DECLARE v_ctx jsonb; v_tenant uuid; v_usuario uuid; v_r jsonb; h record; v_de record; v_dest uuid; v_v jsonb; v_regras jsonb; v_m jsonb;
  v_pend jsonb; v_doc uuid := COALESCE(p_id_operacao, gen_random_uuid());
BEGIN
  v_ctx := public._fn_mov_contexto(ARRAY['coletor.movimentos.pulmao.mover-hu:EXECUTE']);
  IF NOT (v_ctx->>'sucesso')::boolean THEN RETURN v_ctx; END IF;
  v_tenant := (v_ctx->>'tenant_id')::uuid; v_usuario := (v_ctx->>'usuario_id')::uuid;
  v_r := public._fn_mov_op_ler(v_tenant, p_id_operacao);
  IF v_r IS NOT NULL THEN RETURN v_r; END IF;

  BEGIN
    SELECT * INTO h FROM public.hu WHERE id = p_hu_id AND tenant_id = v_tenant FOR UPDATE;
    IF NOT FOUND THEN PERFORM public._fn_mov_falha('HU_NAO_ENCONTRADA', 'HU não encontrada.'); END IF;
    IF h.status::text <> 'ARMAZENADA' THEN
      PERFORM public._fn_mov_falha('HU_NAO_ARMAZENADA', format('A HU %s está %s.', h.codigo_hu, lower(h.status::text)));
    END IF;
    IF h.disponibilidade::text IN ('EM_MOVIMENTO', 'BLOQUEADA', 'DESCARTADA') THEN
      PERFORM public._fn_mov_falha('HU_EM_MOVIMENTO', format('A HU %s está %s.', h.codigo_hu, lower(replace(h.disponibilidade::text, '_', ' '))));
    END IF;
    SELECT * INTO v_de FROM public.endereco WHERE id = h.endereco_id;
    IF v_de.tipo_endereco::text IS DISTINCT FROM 'PULMAO' THEN
      PERFORM public._fn_mov_falha('ORIGEM_NAO_PULMAO', format('A HU %s não está num pulmão.', h.codigo_hu));
    END IF;
    IF v_de.situacao::text IN ('BLOQUEADO', 'BLOQUEADO_INVENTARIO') THEN
      PERFORM public._fn_mov_falha('ENDERECO_EM_INVENTARIO', format('O endereço %s está bloqueado ou em inventário.', v_de.descricao));
    END IF;
    v_regras := public._fn_armazem_regras(v_tenant, h.armazem_id);
    IF v_regras->'movimentacao'->>'avulso' = 'SO_ORDEM' THEN
      PERFORM public._fn_mov_falha('MOV_SO_POR_ORDEM', 'Regra do armazém: mover HU só por tarefa gerada pelo gestor.');
    END IF;
    v_dest := public._fn_abast_endereco_por_codigo(v_tenant, h.armazem_id, p_codigo_destino);
    IF v_dest IS NULL THEN
      PERFORM public._fn_mov_falha('CODIGO_NAO_ENCONTRADO', format('Nenhum endereço com o código %s.', COALESCE(p_codigo_destino, '')));
    END IF;
    v_pend := public._fn_mov_pendencias(v_tenant, ARRAY[h.endereco_id, v_dest], ARRAY[h.id], false);
    IF jsonb_array_length(v_pend) > 0 THEN
      PERFORM public._fn_mov_falha('ENDERECO_COM_TAREFA', 'Há tarefa aberta na HU ou nos endereços. Espere terminar.', jsonb_build_object('pendencias', v_pend));
    END IF;
    v_v := public._fn_mov_validar_destino(v_tenant, h.armazem_id, v_dest,
             jsonb_build_object('modo', 'HU_INTEIRA', 'hu_id', h.id, 'origem_endereco_id', h.endereco_id));
    IF NOT (v_v->>'aceito')::boolean THEN PERFORM public._fn_mov_falha(v_v->>'codigo', v_v->>'mensagem', v_v - 'aceito' - 'codigo' - 'mensagem'); END IF;
    PERFORM public._fn_mov_regra_motivo(v_regras, v_dest, p_destino_sugerido_id, p_motivo);

    v_m := public._fn_mov_hu(v_tenant, v_usuario, h.id, v_dest, NULL, 'MOV-HU', 'MOV_AVULSO', v_doc);
    PERFORM public._fn_hu_evento(v_tenant, h.id, 'MOVIDA', 'ARMAZENADA', 'ARMAZENADA', v_usuario, nullif(btrim(p_motivo), ''),
      jsonb_build_object('endereco_anterior_id', h.endereco_id, 'endereco_anterior', v_de.descricao, 'endereco_id', v_dest,
        'endereco', v_v->>'endereco', 'destino_trocado', p_destino_sugerido_id IS NOT NULL AND v_dest <> p_destino_sugerido_id,
        'tarefa_id', v_m->>'tarefa_id', 'operacao', v_doc, 'rotina', 'MOV_PULMAO'));
    v_r := jsonb_build_object('sucesso', true, 'codigo', 'HU_MOVIDA',
      'mensagem', format('HU %s levada de %s para %s.', h.codigo_hu, v_de.descricao, v_v->>'endereco'),
      'dados', v_m || jsonb_build_object('operacao', v_doc, 'hu_id', h.id, 'codigo_hu', h.codigo_hu, 'de', v_de.descricao, 'para', v_v->>'endereco',
                                         'desfazer_ate', now() + interval '15 minutes'));
  EXCEPTION WHEN others THEN
    v_r := public._fn_mov_erro_json(SQLSTATE, SQLERRM); IF v_r IS NULL THEN RAISE; END IF;
  END;
  RETURN public._fn_mov_op_gravar(v_tenant, p_id_operacao, 'rpc_coletor_mov_hu', v_usuario, h.armazem_id, v_r);
END $function$;

-- ───────────── Paletizar saldo solto (MOV-PALET) ─────────────
CREATE OR REPLACE FUNCTION public.rpc_coletor_mov_paletizar(p_endereco_id uuid, p_linhas jsonb, p_tipo_hu text DEFAULT 'PALLET',
  p_tamanho text DEFAULT NULL, p_id_operacao uuid DEFAULT NULL)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public'
AS $function$
DECLARE v_ctx jsonb; v_tenant uuid; v_usuario uuid; v_r jsonb; e record; v_itens jsonb; v_v jsonb; v_hu record; i jsonb; v_tarefas jsonb := '{}'::jsonb;
  v_t uuid; v_total numeric := 0; v_rec jsonb; v_doc uuid := COALESCE(p_id_operacao, gen_random_uuid()); v_emp uuid;
BEGIN
  v_ctx := public._fn_mov_contexto(ARRAY['coletor.movimentos.pulmao.paletizar:EXECUTE']);
  IF NOT (v_ctx->>'sucesso')::boolean THEN RETURN v_ctx; END IF;
  v_tenant := (v_ctx->>'tenant_id')::uuid; v_usuario := (v_ctx->>'usuario_id')::uuid;
  v_r := public._fn_mov_op_ler(v_tenant, p_id_operacao);
  IF v_r IS NOT NULL THEN RETURN v_r; END IF;

  BEGIN
    SELECT * INTO e FROM public.endereco WHERE id = p_endereco_id AND tenant_id = v_tenant;
    IF NOT FOUND THEN PERFORM public._fn_mov_falha('ENDERECO_NAO_ENCONTRADO', 'Endereço não encontrado.'); END IF;
    IF e.tipo_endereco::text <> 'PULMAO' THEN PERFORM public._fn_mov_falha('ORIGEM_NAO_PULMAO', format('O endereço %s não é de pulmão.', e.descricao)); END IF;
    IF e.situacao::text IN ('BLOQUEADO', 'BLOQUEADO_INVENTARIO') THEN
      PERFORM public._fn_mov_falha('ENDERECO_EM_INVENTARIO', format('O endereço %s está bloqueado ou em inventário.', e.descricao));
    END IF;
    PERFORM 1 FROM public.estoque_geral eg WHERE eg.id IN (SELECT (x->>'estoque_geral_id')::uuid FROM jsonb_array_elements(p_linhas) x)
      ORDER BY eg.id FOR UPDATE;
    v_itens := public._fn_mov_itens_conferir(v_tenant, p_endereco_id, p_linhas);
    IF EXISTS (SELECT 1 FROM jsonb_array_elements(v_itens) x WHERE (x->>'hu_id')::uuid <> public.hu_padrao()) THEN
      PERFORM public._fn_mov_falha('ITEM_JA_EM_HU', 'Paletizar é só para saldo solto. Para o que já está em HU, use Tirar parte ou Juntar.');
    END IF;
    SELECT min(x->>'empresa_id'), count(DISTINCT x->>'empresa_id') INTO v_emp, v_total
      FROM jsonb_array_elements(v_itens) x;
    IF v_total > 1 THEN PERFORM public._fn_mov_falha('HU_OUTRA_EMPRESA', 'Os itens são de empresas diferentes e não vão na mesma HU.'); END IF;
    v_total := 0;
    IF jsonb_array_length(public._fn_mov_pendencias(v_tenant, ARRAY[e.id], NULL, false)) > 0 THEN
      PERFORM public._fn_mov_falha('ENDERECO_COM_TAREFA', 'Há tarefa aberta neste endereço. Espere terminar.',
        jsonb_build_object('pendencias', public._fn_mov_pendencias(v_tenant, ARRAY[e.id], NULL, false)));
    END IF;
    v_v := public._fn_mov_validar_destino(v_tenant, e.armazem_id, e.id, jsonb_build_object('modo', 'PALETIZAR', 'itens', v_itens));
    IF NOT (v_v->>'aceito')::boolean THEN PERFORM public._fn_mov_falha(v_v->>'codigo', v_v->>'mensagem'); END IF;

    SELECT * INTO v_hu FROM public._fn_mov_hu_criar(v_tenant, v_emp, e.armazem_id, e.id, p_tipo_hu, p_tamanho, v_usuario, 'PALETIZAR');
    FOR i IN SELECT * FROM jsonb_array_elements(v_itens) LOOP
      v_t := (v_tarefas->>(i->>'produto_id'))::uuid;
      IF v_t IS NULL THEN
        v_t := public._fn_mov_criar_tarefa(v_tenant, v_emp, e.armazem_id, 'MOV-PALET', (i->>'produto_id')::uuid,
                 (SELECT sum((y->>'quantidade')::numeric) FROM jsonb_array_elements(v_itens) y WHERE y->>'produto_id' = i->>'produto_id'),
                 e.id, e.id, v_usuario, 'MOV_AVULSO', v_doc);
        v_tarefas := v_tarefas || jsonb_build_object(i->>'produto_id', v_t);
      END IF;
      PERFORM public._fn_mov_linha(v_t, v_usuario, (i->>'estoque_geral_id')::uuid, (i->>'quantidade')::numeric, e.id, v_hu.hu_id);
      v_total := v_total + (i->>'quantidade')::numeric;
    END LOOP;
    v_rec := public._fn_mov_hu_reconciliar(v_hu.hu_id);
    IF NOT (v_rec->>'ok')::boolean THEN
      PERFORM public._fn_mov_falha('DIVERGENCIA_HU', 'O conteúdo da HU não bate com o estoque. Nada foi gravado. Avise o gestor.', jsonb_build_object('reconciliacao', v_rec));
    END IF;
    PERFORM public._fn_hu_evento(v_tenant, v_hu.hu_id, 'PALETIZADA', 'ARMAZENADA', 'ARMAZENADA', v_usuario, NULL,
      jsonb_build_object('endereco_id', e.id, 'endereco', e.descricao, 'quantidade', v_total, 'operacao', v_doc,
                         'tarefas', (SELECT jsonb_agg(v) FROM jsonb_each_text(v_tarefas) x(k, v))));
    v_r := jsonb_build_object('sucesso', true, 'codigo', 'HU_PALETIZADA',
      'mensagem', format('HU %s criada em %s com %s un. Cole a etiqueta.', v_hu.codigo_hu, e.descricao, v_total),
      'dados', jsonb_build_object('operacao', v_doc, 'hu_id', v_hu.hu_id, 'codigo_hu', v_hu.codigo_hu, 'endereco', e.descricao,
        'quantidade', v_total, 'tarefa_id', (SELECT min(v) FROM jsonb_each_text(v_tarefas) x(k, v)),
        'etiqueta', jsonb_build_object('hu_id', v_hu.hu_id, 'codigo_hu', v_hu.codigo_hu, 'armazem_id', e.armazem_id),
        'desfazer_ate', now() + interval '15 minutes'));
  EXCEPTION WHEN others THEN
    v_r := public._fn_mov_erro_json(SQLSTATE, SQLERRM); IF v_r IS NULL THEN RAISE; END IF;
  END;
  RETURN public._fn_mov_op_gravar(v_tenant, p_id_operacao, 'rpc_coletor_mov_paletizar', v_usuario, e.armazem_id, v_r);
END $function$;

-- ───────────── Tirar parte · Dividir no endereço · Subir para o pulmão (MOV-PULM / MOV-SUBIR) ─────────────
-- D3: o que sai vai sempre para uma HU: nova (p_hu_destino = 'NOVA') ou uma que já está no destino (código da HU),
-- esta só se as regras de mistura e capacidade do armazém aceitarem.
CREATE OR REPLACE FUNCTION public.rpc_coletor_mov_tirar_parte(p_endereco_origem_id uuid, p_itens jsonb, p_codigo_destino text,
  p_hu_destino text, p_tipo_hu text DEFAULT 'PALLET', p_tamanho text DEFAULT NULL, p_destino_sugerido_id uuid DEFAULT NULL,
  p_motivo text DEFAULT NULL, p_confirmar_excesso boolean DEFAULT false, p_id_operacao uuid DEFAULT NULL)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public'
AS $function$
DECLARE v_ctx jsonb; v_tenant uuid; v_usuario uuid; v_r jsonb; o record; v_itens jsonb; v_dest uuid; v_v jsonb; v_regras jsonb;
  v_hu_dest uuid; v_cod_dest text; v_nova boolean; v_subir boolean; v_tipo text; i jsonb; v_t uuid; v_tarefas jsonb := '{}'::jsonb;
  v_total numeric := 0; v_rec jsonb; v_emp uuid; v_n int; v_origens uuid[]; v_h uuid; v_cod_h text; v_doc uuid := COALESCE(p_id_operacao, gen_random_uuid());
  v_dest_desc text; v_perm text;
BEGIN
  v_ctx := public._fn_mov_contexto(ARRAY['coletor.movimentos.pulmao.tirar-parte:EXECUTE', 'coletor.movimentos.pulmao.subir:EXECUTE']);
  IF NOT (v_ctx->>'sucesso')::boolean THEN RETURN v_ctx; END IF;
  v_tenant := (v_ctx->>'tenant_id')::uuid; v_usuario := (v_ctx->>'usuario_id')::uuid;
  v_r := public._fn_mov_op_ler(v_tenant, p_id_operacao);
  IF v_r IS NOT NULL THEN RETURN v_r; END IF;

  BEGIN
    SELECT * INTO o FROM public.endereco WHERE id = p_endereco_origem_id AND tenant_id = v_tenant;
    IF NOT FOUND THEN PERFORM public._fn_mov_falha('ENDERECO_NAO_ENCONTRADO', 'Endereço de origem não encontrado.'); END IF;
    v_subir := o.tipo_endereco::text = 'PICKING';
    v_tipo := CASE WHEN v_subir THEN 'MOV-SUBIR' ELSE 'MOV-PULM' END;
    v_perm := CASE WHEN v_subir THEN 'coletor.movimentos.pulmao.subir' ELSE 'coletor.movimentos.pulmao.tirar-parte' END;
    IF NOT public.fn_usuario_tem_permissao(v_usuario, v_perm, 'EXECUTE') THEN
      PERFORM public._fn_mov_falha('SEM_PERMISSAO', 'Seu perfil não tem permissão para esta ação. Peça ao administrador em Perfis de Acesso.');
    END IF;
    IF o.situacao::text IN ('BLOQUEADO', 'BLOQUEADO_INVENTARIO') THEN
      PERFORM public._fn_mov_falha('ENDERECO_EM_INVENTARIO', format('O endereço %s está bloqueado ou em inventário.', o.descricao));
    END IF;
    v_regras := public._fn_armazem_regras(v_tenant, o.armazem_id);
    IF v_regras->'movimentacao'->>'avulso' = 'SO_ORDEM' THEN
      PERFORM public._fn_mov_falha('MOV_SO_POR_ORDEM', 'Regra do armazém: este movimento só por tarefa gerada pelo gestor.');
    END IF;
    PERFORM 1 FROM public.estoque_geral eg WHERE eg.id IN (SELECT (x->>'estoque_geral_id')::uuid FROM jsonb_array_elements(p_itens) x)
      ORDER BY eg.id FOR UPDATE;
    v_itens := public._fn_mov_itens_conferir(v_tenant, o.id, p_itens);
    SELECT min(x->>'empresa_id'), count(DISTINCT x->>'empresa_id') INTO v_emp, v_n FROM jsonb_array_elements(v_itens) x;
    IF v_n > 1 THEN PERFORM public._fn_mov_falha('HU_OUTRA_EMPRESA', 'Os itens são de empresas diferentes e não vão na mesma HU.'); END IF;
    v_origens := ARRAY(SELECT DISTINCT (x->>'hu_id')::uuid FROM jsonb_array_elements(v_itens) x WHERE (x->>'hu_id')::uuid <> public.hu_padrao());
    IF EXISTS (SELECT 1 FROM public.hu h WHERE h.id = ANY (v_origens) AND h.disponibilidade::text IN ('EM_MOVIMENTO', 'BLOQUEADA', 'DESCARTADA')) THEN
      PERFORM public._fn_mov_falha('HU_EM_MOVIMENTO', 'A HU de origem está em movimento ou bloqueada.');
    END IF;
    IF EXISTS (SELECT 1 FROM public.hu h WHERE h.id = ANY (v_origens) AND h.status::text <> 'ARMAZENADA') THEN
      PERFORM public._fn_mov_falha('HU_NAO_ARMAZENADA', 'A HU de origem não está armazenada. Confira a HU antes de movimentar.');
    END IF;

    IF nullif(btrim(COALESCE(p_hu_destino, '')), '') IS NULL THEN
      PERFORM public._fn_mov_falha('HU_DESTINO_OBRIGATORIA', 'Escolha em qual HU vai o que está tirando: uma HU nova ou uma que já está no destino.');
    END IF;
    v_nova := upper(btrim(p_hu_destino)) = 'NOVA';
    v_dest := public._fn_abast_endereco_por_codigo(v_tenant, o.armazem_id, p_codigo_destino);
    IF v_dest IS NULL THEN
      PERFORM public._fn_mov_falha('CODIGO_NAO_ENCONTRADO', format('Nenhum endereço com o código %s.', COALESCE(p_codigo_destino, '')));
    END IF;
    IF NOT v_nova THEN
      v_hu_dest := public._fn_abast_hu_por_codigo(v_tenant, p_hu_destino);
      IF v_hu_dest IS NULL THEN PERFORM public._fn_mov_falha('HU_NAO_ENCONTRADA', format('Nenhuma HU com o código %s.', p_hu_destino)); END IF;
      IF v_hu_dest = ANY (v_origens) THEN PERFORM public._fn_mov_falha('MESMA_HU', 'A HU de destino é a mesma de onde sai o item.'); END IF;
    END IF;
    IF jsonb_array_length(public._fn_mov_pendencias(v_tenant, ARRAY[o.id, v_dest], v_origens || v_hu_dest, false)) > 0 THEN
      PERFORM public._fn_mov_falha('ENDERECO_COM_TAREFA', 'Há tarefa aberta na origem, no destino ou nas HUs. Espere terminar.',
        jsonb_build_object('pendencias', public._fn_mov_pendencias(v_tenant, ARRAY[o.id, v_dest], v_origens || v_hu_dest, false)));
    END IF;
    v_v := public._fn_mov_validar_destino(v_tenant, o.armazem_id, v_dest,
             jsonb_build_object('modo', CASE WHEN v_nova THEN 'HU_NOVA' ELSE 'HU_EXISTENTE' END, 'hu_destino_id', v_hu_dest,
                                'empresa_id', v_emp, 'origem_endereco_id', o.id, 'itens', v_itens));
    IF NOT (v_v->>'aceito')::boolean THEN PERFORM public._fn_mov_falha(v_v->>'codigo', v_v->>'mensagem', v_v - 'aceito' - 'codigo' - 'mensagem'); END IF;
    IF v_v->>'aviso' = 'ACIMA_DO_PALLET' AND NOT p_confirmar_excesso THEN
      PERFORM public._fn_mov_falha('ACIMA_DO_PALLET',
        format('A HU vai ficar com %s%% do pallet. Confirme se cabe mesmo.', v_v->>'ocupacao_depois'), jsonb_build_object('pode_confirmar', true));
    END IF;
    PERFORM public._fn_mov_regra_motivo(v_regras, v_dest, p_destino_sugerido_id, p_motivo);
    v_dest_desc := v_v->>'endereco';

    IF v_nova THEN
      SELECT x.hu_id, x.codigo_hu INTO v_hu_dest, v_cod_dest
        FROM public._fn_mov_hu_criar(v_tenant, v_emp, o.armazem_id, v_dest, p_tipo_hu, p_tamanho, v_usuario, CASE WHEN v_subir THEN 'SUBIR' ELSE 'TIRAR_PARTE' END) x;
    ELSE
      SELECT codigo_hu INTO v_cod_dest FROM public.hu WHERE id = v_hu_dest FOR UPDATE;
    END IF;

    FOR i IN SELECT * FROM jsonb_array_elements(v_itens) LOOP
      v_t := (v_tarefas->>(i->>'produto_id'))::uuid;
      IF v_t IS NULL THEN
        v_t := public._fn_mov_criar_tarefa(v_tenant, v_emp, o.armazem_id, v_tipo, (i->>'produto_id')::uuid,
                 (SELECT sum((y->>'quantidade')::numeric) FROM jsonb_array_elements(v_itens) y WHERE y->>'produto_id' = i->>'produto_id'),
                 o.id, v_dest, v_usuario, 'MOV_AVULSO', v_doc);
        v_tarefas := v_tarefas || jsonb_build_object(i->>'produto_id', v_t);
      END IF;
      PERFORM public._fn_mov_linha(v_t, v_usuario, (i->>'estoque_geral_id')::uuid, (i->>'quantidade')::numeric, v_dest, v_hu_dest);
      v_total := v_total + (i->>'quantidade')::numeric;
    END LOOP;

    FOREACH v_h IN ARRAY (v_origens || v_hu_dest) LOOP
      IF (SELECT status::text FROM public.hu WHERE id = v_h) = 'ARMAZENADA' THEN
        v_rec := public._fn_mov_hu_reconciliar(v_h);
        IF NOT (v_rec->>'ok')::boolean THEN
          PERFORM public._fn_mov_falha('DIVERGENCIA_HU', 'O conteúdo da HU não bate com o estoque. Nada foi gravado. Avise o gestor.', jsonb_build_object('reconciliacao', v_rec));
        END IF;
      END IF;
    END LOOP;
    FOREACH v_h IN ARRAY v_origens LOOP
      PERFORM public._fn_hu_evento(v_tenant, v_h, 'PARTE_RETIRADA', 'ARMAZENADA', (SELECT status::text FROM public.hu WHERE id = v_h), v_usuario,
        nullif(btrim(p_motivo), ''), jsonb_build_object('hu_destino', v_cod_dest, 'endereco', v_dest_desc, 'operacao', v_doc,
          'quantidade', (SELECT sum((x->>'quantidade')::numeric) FROM jsonb_array_elements(v_itens) x WHERE (x->>'hu_id')::uuid = v_h)));
    END LOOP;
    PERFORM public._fn_hu_evento(v_tenant, v_hu_dest, CASE WHEN v_subir THEN 'SUBIDA_PICKING' ELSE 'PARTE_RECEBIDA' END, 'ARMAZENADA', 'ARMAZENADA',
      v_usuario, nullif(btrim(p_motivo), ''), jsonb_build_object('origem', o.descricao, 'endereco', v_dest_desc, 'quantidade', v_total,
        'hu_nova', v_nova, 'operacao', v_doc, 'destino_trocado', p_destino_sugerido_id IS NOT NULL AND v_dest <> p_destino_sugerido_id));

    v_r := jsonb_build_object('sucesso', true, 'codigo', CASE WHEN v_subir THEN 'SUBIDO_PULMAO' ELSE 'PARTE_MOVIDA' END,
      'mensagem', format('%s un. levadas de %s para a HU %s em %s.%s', v_total, o.descricao, v_cod_dest, v_dest_desc,
                         CASE WHEN v_nova THEN ' Cole a etiqueta da HU nova.' ELSE '' END),
      'dados', jsonb_build_object('operacao', v_doc, 'hu_id', v_hu_dest, 'codigo_hu', v_cod_dest, 'hu_nova', v_nova, 'de', o.descricao,
        'para', v_dest_desc, 'quantidade', v_total, 'tarefa_id', (SELECT min(v) FROM jsonb_each_text(v_tarefas) x(k, v)),
        'origens_desmontadas', (SELECT COALESCE(jsonb_agg(h.codigo_hu), '[]'::jsonb) FROM public.hu h WHERE h.id = ANY (v_origens) AND h.status::text = 'DESMONTADA'),
        'etiqueta', CASE WHEN v_nova THEN jsonb_build_object('hu_id', v_hu_dest, 'codigo_hu', v_cod_dest, 'armazem_id', o.armazem_id) END,
        'desfazer_ate', now() + interval '15 minutes'));
  EXCEPTION WHEN others THEN
    v_r := public._fn_mov_erro_json(SQLSTATE, SQLERRM); IF v_r IS NULL THEN RAISE; END IF;
  END;
  RETURN public._fn_mov_op_gravar(v_tenant, p_id_operacao, 'rpc_coletor_mov_tirar_parte', v_usuario, o.armazem_id, v_r);
END $function$;

-- ───────────── Juntar HUs (MOV-CONS) ─────────────
CREATE OR REPLACE FUNCTION public.rpc_coletor_mov_juntar(p_hu_origem_id uuid, p_codigo_hu_destino text, p_confirmar_excesso boolean DEFAULT false,
  p_id_operacao uuid DEFAULT NULL)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public'
AS $function$
DECLARE v_ctx jsonb; v_tenant uuid; v_usuario uuid; v_r jsonb; h record; d record; v_de text; v_v jsonb; v_m jsonb; v_pend jsonb;
  v_doc uuid := COALESCE(p_id_operacao, gen_random_uuid()); v_regras jsonb;
BEGIN
  v_ctx := public._fn_mov_contexto(ARRAY['coletor.movimentos.pulmao.juntar:EXECUTE']);
  IF NOT (v_ctx->>'sucesso')::boolean THEN RETURN v_ctx; END IF;
  v_tenant := (v_ctx->>'tenant_id')::uuid; v_usuario := (v_ctx->>'usuario_id')::uuid;
  v_r := public._fn_mov_op_ler(v_tenant, p_id_operacao);
  IF v_r IS NOT NULL THEN RETURN v_r; END IF;

  BEGIN
    SELECT * INTO h FROM public.hu WHERE id = p_hu_origem_id AND tenant_id = v_tenant;
    IF NOT FOUND THEN PERFORM public._fn_mov_falha('HU_NAO_ENCONTRADA', 'HU de origem não encontrada.'); END IF;
    SELECT * INTO d FROM public.hu WHERE id = public._fn_abast_hu_por_codigo(v_tenant, p_codigo_hu_destino);
    IF d.id IS NULL THEN PERFORM public._fn_mov_falha('HU_NAO_ENCONTRADA', format('Nenhuma HU com o código %s.', COALESCE(p_codigo_hu_destino, ''))); END IF;
    IF d.id = h.id THEN PERFORM public._fn_mov_falha('MESMA_HU', 'Leia a HU com que vai juntar, não a própria HU.'); END IF;
    -- trava as duas em ordem fixa
    PERFORM 1 FROM public.hu WHERE id IN (h.id, d.id) ORDER BY id FOR UPDATE;
    SELECT * INTO h FROM public.hu WHERE id = h.id;
    SELECT * INTO d FROM public.hu WHERE id = d.id;
    IF h.status::text <> 'ARMAZENADA' OR d.status::text <> 'ARMAZENADA' THEN
      PERFORM public._fn_mov_falha('HU_NAO_ARMAZENADA', 'As duas HUs precisam estar armazenadas no pulmão.');
    END IF;
    IF h.disponibilidade::text IN ('EM_MOVIMENTO', 'BLOQUEADA', 'DESCARTADA') THEN
      PERFORM public._fn_mov_falha('HU_EM_MOVIMENTO', format('A HU %s está %s.', h.codigo_hu, lower(replace(h.disponibilidade::text, '_', ' '))));
    END IF;
    IF h.armazem_id IS DISTINCT FROM d.armazem_id THEN PERFORM public._fn_mov_falha('HU_OUTRO_ARMAZEM', format('A HU %s é de outro armazém.', d.codigo_hu)); END IF;
    v_regras := public._fn_armazem_regras(v_tenant, h.armazem_id);
    IF v_regras->'movimentacao'->>'avulso' = 'SO_ORDEM' THEN
      PERFORM public._fn_mov_falha('MOV_SO_POR_ORDEM', 'Regra do armazém: juntar HUs só por tarefa gerada pelo gestor.');
    END IF;
    SELECT descricao INTO v_de FROM public.endereco WHERE id = h.endereco_id;
    IF (SELECT tipo_endereco::text FROM public.endereco WHERE id = h.endereco_id) <> 'PULMAO' THEN
      PERFORM public._fn_mov_falha('ORIGEM_NAO_PULMAO', format('A HU %s não está num pulmão.', h.codigo_hu));
    END IF;
    v_pend := public._fn_mov_pendencias(v_tenant, ARRAY[h.endereco_id], ARRAY[h.id], false);
    IF jsonb_array_length(v_pend) > 0 THEN
      PERFORM public._fn_mov_falha('HU_COM_TAREFA', format('A HU %s tem tarefa aberta. Espere terminar.', h.codigo_hu), jsonb_build_object('pendencias', v_pend));
    END IF;
    v_v := public._fn_mov_validar_destino(v_tenant, h.armazem_id, d.endereco_id,
             jsonb_build_object('modo', 'HU_EXISTENTE', 'hu_id', h.id, 'hu_destino_id', d.id, 'empresa_id', h.empresa_id,
                                'itens', public._fn_hu_itens_json(h.id)));
    IF NOT (v_v->>'aceito')::boolean THEN PERFORM public._fn_mov_falha(v_v->>'codigo', v_v->>'mensagem', v_v - 'aceito' - 'codigo' - 'mensagem'); END IF;
    IF v_v->>'aviso' = 'ACIMA_DO_PALLET' AND NOT p_confirmar_excesso THEN
      PERFORM public._fn_mov_falha('ACIMA_DO_PALLET',
        format('A HU %s vai ficar com %s%% do pallet. Confirme se cabe mesmo.', d.codigo_hu, v_v->>'ocupacao_depois'), jsonb_build_object('pode_confirmar', true));
    END IF;

    v_m := public._fn_mov_hu(v_tenant, v_usuario, h.id, d.endereco_id, d.id, 'MOV-CONS', 'MOV_AVULSO', v_doc);
    PERFORM public._fn_hu_evento(v_tenant, h.id, 'CONSOLIDADA', 'ARMAZENADA', 'DESMONTADA', v_usuario,
      format('Juntada à HU %s em %s.', d.codigo_hu, v_v->>'endereco'),
      jsonb_build_object('hu_destino', d.codigo_hu, 'hu_destino_id', d.id, 'endereco', v_v->>'endereco', 'quantidade', v_m->'quantidade',
                         'operacao', v_doc, 'tarefa_id', v_m->>'tarefa_id'));
    PERFORM public._fn_hu_evento(v_tenant, d.id, 'PARTE_RECEBIDA', 'ARMAZENADA', 'ARMAZENADA', v_usuario,
      format('Recebeu o conteúdo da HU %s (%s un.).', h.codigo_hu, v_m->>'quantidade'),
      jsonb_build_object('hu_origem', h.codigo_hu, 'hu_origem_id', h.id, 'origem', v_de, 'quantidade', v_m->'quantidade', 'operacao', v_doc));
    v_r := jsonb_build_object('sucesso', true, 'codigo', 'HUS_JUNTADAS',
      'mensagem', format('HU %s juntada à HU %s em %s. Retire a etiqueta da HU %s.', h.codigo_hu, d.codigo_hu, v_v->>'endereco', h.codigo_hu),
      'dados', v_m || jsonb_build_object('operacao', v_doc, 'hu_origem', h.codigo_hu, 'hu_destino', d.codigo_hu, 'hu_destino_id', d.id,
        'de', v_de, 'para', v_v->>'endereco', 'ocupacao_depois_pct', v_v->'ocupacao_depois', 'desfazer_ate', now() + interval '15 minutes'));
  EXCEPTION WHEN others THEN
    v_r := public._fn_mov_erro_json(SQLSTATE, SQLERRM); IF v_r IS NULL THEN RAISE; END IF;
  END;
  RETURN public._fn_mov_op_gravar(v_tenant, p_id_operacao, 'rpc_coletor_mov_juntar', v_usuario, h.armazem_id, v_r);
END $function$;

-- ───────────── Desfazer (até 15 min, mesmo operador, se nada mudou) ─────────────
CREATE OR REPLACE FUNCTION public.rpc_coletor_mov_desfazer(p_tarefa_id uuid, p_id_operacao uuid DEFAULT NULL)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public'
AS $function$
DECLARE v_xmin xid; v_ev_ini timestamptz; v_ctx jsonb; v_tenant uuid; v_usuario uuid; v_r jsonb; t record; v_doc uuid; v_tarefas uuid[]; v_execs uuid[]; v_fim timestamptz;
  v_ends uuid[]; v_hus uuid[]; m record; l uuid; v_nt uuid; v_mapa jsonb := '{}'::jsonb; v_h uuid; v_rec jsonb; v_total numeric := 0;
  v_novo_doc uuid := COALESCE(p_id_operacao, gen_random_uuid()); v_tipo text;
BEGIN
  v_ctx := public._fn_mov_contexto(ARRAY['coletor.movimentos.pulmao:READ']);
  IF NOT (v_ctx->>'sucesso')::boolean THEN RETURN v_ctx; END IF;
  v_tenant := (v_ctx->>'tenant_id')::uuid; v_usuario := (v_ctx->>'usuario_id')::uuid;
  v_r := public._fn_mov_op_ler(v_tenant, p_id_operacao);
  IF v_r IS NOT NULL THEN RETURN v_r; END IF;

  BEGIN
    SELECT tr.*, tt.codigo AS tipo_codigo INTO t FROM public.tarefa tr JOIN public.tipo_tarefa tt ON tt.id = tr.tipo_tarefa_id
     WHERE tr.id = p_tarefa_id AND tr.tenant_id = v_tenant;
    IF NOT FOUND OR t.tipo_documento_origem IS DISTINCT FROM 'MOV_AVULSO' THEN
      PERFORM public._fn_mov_falha('DESFAZER_NAO_PERMITIDO', 'Só dá para desfazer um movimento avulso de pulmão.');
    END IF;
    IF t.criado_por IS DISTINCT FROM v_usuario THEN
      PERFORM public._fn_mov_falha('DESFAZER_NAO_PERMITIDO', 'Só quem fez o movimento pode desfazer.');
    END IF;
    IF t.criado_em < now() - interval '15 minutes' THEN
      PERFORM public._fn_mov_falha('DESFAZER_EXPIRADO', 'Passaram 15 minutos. Para corrigir, faça um movimento novo com o motivo CORRECAO.');
    END IF;
    v_doc := t.id_documento_origem;
    PERFORM pg_advisory_xact_lock(hashtextextended('mov_desfazer:' || v_doc::text, 0));
    IF EXISTS (SELECT 1 FROM public.tarefa x WHERE x.tenant_id = v_tenant AND x.tipo_documento_origem = 'MOV_DESFAZER' AND x.id_documento_origem = v_doc) THEN
      PERFORM public._fn_mov_falha('DESFAZER_JA_FEITO', 'Este movimento já foi desfeito.');
    END IF;
    v_tarefas := ARRAY(SELECT x.id FROM public.tarefa x WHERE x.tenant_id = v_tenant AND x.tipo_documento_origem = 'MOV_AVULSO'
                                                       AND x.id_documento_origem = v_doc);
    v_execs := ARRAY(SELECT te.id FROM public.tarefa_execucao te WHERE te.tarefa_id = ANY (v_tarefas));
    SELECT max(em.criado_em), array_agg(DISTINCT em.endereco_origem_id) || array_agg(DISTINCT em.endereco_destino_id),
           array_agg(DISTINCT em.hu_id) FILTER (WHERE em.hu_id <> public.hu_padrao())
             || array_agg(DISTINCT em.hu_destino_id) FILTER (WHERE em.hu_destino_id <> public.hu_padrao())
      INTO v_fim, v_ends, v_hus
      FROM public.estoque_movimento em WHERE em.tarefa_execucao_id = ANY (v_execs);
    v_hus := ARRAY(SELECT DISTINCT x FROM unnest(v_hus) x WHERE x IS NOT NULL);
    -- transação do movimento (o ledger e os eventos dele foram gravados juntos) e a hora do 1º evento dele
    SELECT em.xmin INTO v_xmin FROM public.estoque_movimento em WHERE em.tarefa_execucao_id = ANY (v_execs) LIMIT 1;
    SELECT min(he.created_at) INTO v_ev_ini FROM public.hu_evento he WHERE he.hu_id = ANY (COALESCE(v_hus, '{}')) AND he.xmin = v_xmin;
    IF v_fim IS NULL THEN PERFORM public._fn_mov_falha('DESFAZER_NAO_PERMITIDO', 'O movimento não tem lançamento de estoque.'); END IF;
    -- nada mudou depois: nenhum lançamento novo nos endereços ou nas HUs envolvidos
    IF EXISTS (SELECT 1 FROM public.estoque_movimento em
                WHERE em.tenant_id = v_tenant AND em.criado_em > v_fim AND NOT (em.tarefa_execucao_id = ANY (v_execs))
                  AND (em.endereco_origem_id = ANY (v_ends) OR em.endereco_destino_id = ANY (v_ends)
                       OR em.hu_id = ANY (COALESCE(v_hus, '{}')) OR em.hu_destino_id = ANY (COALESCE(v_hus, '{}'))))
       OR EXISTS (SELECT 1 FROM public.hu_evento he WHERE he.hu_id = ANY (COALESCE(v_hus, '{}'))
                    AND NOT (he.xmin = v_xmin) AND he.created_at > COALESCE(v_ev_ini, v_fim)
                    AND he.evento NOT IN ('IMPRESSA', 'VERIFICADA')) THEN
      PERFORM public._fn_mov_falha('DESFAZER_SALDO_MUDOU', 'Algo mudou na HU ou nos endereços depois do movimento. Para corrigir, faça um movimento novo.');
    END IF;

    -- HUs que esvaziaram voltam a valer antes do caminho inverso
    UPDATE public.hu h SET status = 'ARMAZENADA', encerrada_em = NULL, updated_by = v_usuario,
           endereco_id = (SELECT em.endereco_origem_id FROM public.estoque_movimento em
                           WHERE em.tarefa_execucao_id = ANY (v_execs) AND em.hu_id = h.id LIMIT 1)
     WHERE h.id = ANY (COALESCE(v_hus, '{}')) AND h.status::text = 'DESMONTADA'
       AND EXISTS (SELECT 1 FROM public.estoque_movimento em WHERE em.tarefa_execucao_id = ANY (v_execs) AND em.hu_id = h.id);
    -- HU inteira que mudou de endereço: volta de uma vez (sem MOVIDA duplicada)
    UPDATE public.hu h SET endereco_id = x.origem, updated_by = v_usuario
      FROM (SELECT DISTINCT em.hu_id, em.endereco_origem_id AS origem FROM public.estoque_movimento em
             WHERE em.tarefa_execucao_id = ANY (v_execs) AND em.hu_id = em.hu_destino_id AND em.hu_id <> public.hu_padrao()) x
     WHERE h.id = x.hu_id;

    FOR m IN SELECT em.*, te.tarefa_id FROM public.estoque_movimento em JOIN public.tarefa_execucao te ON te.id = em.tarefa_execucao_id
              WHERE em.tarefa_execucao_id = ANY (v_execs) ORDER BY em.criado_em DESC, em.id LOOP
      SELECT eg.id INTO l FROM public.estoque_geral eg
       WHERE eg.tenant_id = v_tenant AND eg.empresa_id = m.empresa_id AND eg.produto_id = m.produto_id AND eg.endereco_id = m.endereco_destino_id
         AND eg.hu_id = m.hu_destino_id AND eg.lote = COALESCE(m.lote, '') AND eg.data_validade = COALESCE(m.data_validade, DATE '1900-01-01')
         AND eg.data_fabricacao = COALESCE(m.data_fabricacao, DATE '1900-01-01');
      IF l IS NULL THEN PERFORM public._fn_mov_falha('DESFAZER_SALDO_MUDOU', 'O saldo levado não está mais no destino.'); END IF;
      v_nt := (v_mapa->>m.tarefa_id::text)::uuid;
      IF v_nt IS NULL THEN
        SELECT tt.codigo INTO v_tipo FROM public.tarefa x JOIN public.tipo_tarefa tt ON tt.id = x.tipo_tarefa_id WHERE x.id = m.tarefa_id;
        v_nt := public._fn_mov_criar_tarefa(v_tenant, m.empresa_id, t.armazem_id, v_tipo, m.produto_id,
                  (SELECT sum(z.quantidade) FROM public.estoque_movimento z JOIN public.tarefa_execucao zt ON zt.id = z.tarefa_execucao_id
                    WHERE zt.tarefa_id = m.tarefa_id), m.endereco_destino_id, m.endereco_origem_id, v_usuario, 'MOV_DESFAZER', v_doc);
        v_mapa := v_mapa || jsonb_build_object(m.tarefa_id::text, v_nt);
      END IF;
      PERFORM public._fn_mov_linha(v_nt, v_usuario, l, m.quantidade, m.endereco_origem_id, m.hu_id);
      v_total := v_total + m.quantidade;
    END LOOP;

    FOREACH v_h IN ARRAY COALESCE(v_hus, '{}') LOOP
      IF (SELECT status::text FROM public.hu WHERE id = v_h) = 'ARMAZENADA' THEN
        v_rec := public._fn_mov_hu_reconciliar(v_h);
        IF NOT (v_rec->>'ok')::boolean THEN
          PERFORM public._fn_mov_falha('DIVERGENCIA_HU', 'O conteúdo da HU não bate com o estoque. Nada foi desfeito. Avise o gestor.', jsonb_build_object('reconciliacao', v_rec));
        END IF;
      END IF;
      PERFORM public._fn_hu_evento(v_tenant, v_h, 'MOVIMENTO_DESFEITO', NULL, (SELECT status::text FROM public.hu WHERE id = v_h), v_usuario, NULL,
        jsonb_build_object('operacao_desfeita', v_doc, 'operacao', v_novo_doc, 'tarefa_id', p_tarefa_id));
    END LOOP;
    v_r := jsonb_build_object('sucesso', true, 'codigo', 'MOVIMENTO_DESFEITO',
      'mensagem', format('Movimento desfeito: %s un. voltaram para a origem.', v_total),
      'dados', jsonb_build_object('operacao', v_novo_doc, 'operacao_desfeita', v_doc, 'quantidade', v_total,
                                  'tarefas', (SELECT jsonb_agg(v) FROM jsonb_each_text(v_mapa) x(k, v))));
  EXCEPTION WHEN others THEN
    v_r := public._fn_mov_erro_json(SQLSTATE, SQLERRM); IF v_r IS NULL THEN RAISE; END IF;
  END;
  RETURN public._fn_mov_op_gravar(v_tenant, p_id_operacao, 'rpc_coletor_mov_desfazer', v_usuario, t.armazem_id, v_r);
END $function$;

-- ───────────── Descer para o picking: abastecimento AVULSO (D2) ─────────────
CREATE OR REPLACE FUNCTION public.rpc_coletor_abast_avulso(p_endereco_origem_id uuid, p_itens jsonb, p_codigo_picking text,
  p_confirmar_fefo boolean DEFAULT false, p_id_operacao uuid DEFAULT NULL)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public'
AS $function$
DECLARE v_ctx jsonb; v_tenant uuid; v_usuario uuid; v_r jsonb; o record; v_itens jsonb; v_pk uuid; v_v jsonb; v_regras jsonb; v_emp uuid;
  v_n int; v_produto uuid; v_doc uuid; v_t uuid; v_tipo uuid; i jsonb; v_total numeric := 0; v_val date; v_fefo_val date; v_fefo_end text; v_origens uuid[];
  v_h uuid; v_rec jsonb; v_cfg record; v_pk_desc text;
BEGIN
  v_ctx := public._fn_mov_contexto(ARRAY['coletor.movimentos.pulmao.descer:EXECUTE']);
  IF NOT (v_ctx->>'sucesso')::boolean THEN RETURN v_ctx; END IF;
  v_tenant := (v_ctx->>'tenant_id')::uuid; v_usuario := (v_ctx->>'usuario_id')::uuid;
  v_r := public._fn_mov_op_ler(v_tenant, p_id_operacao);
  IF v_r IS NOT NULL THEN RETURN v_r; END IF;

  BEGIN
    SELECT * INTO o FROM public.endereco WHERE id = p_endereco_origem_id AND tenant_id = v_tenant;
    IF NOT FOUND THEN PERFORM public._fn_mov_falha('ENDERECO_NAO_ENCONTRADO', 'Endereço de origem não encontrado.'); END IF;
    IF o.tipo_endereco::text <> 'PULMAO' THEN PERFORM public._fn_mov_falha('ORIGEM_NAO_PULMAO', format('O endereço %s não é de pulmão.', o.descricao)); END IF;
    IF o.situacao::text IN ('BLOQUEADO', 'BLOQUEADO_INVENTARIO') THEN
      PERFORM public._fn_mov_falha('ENDERECO_EM_INVENTARIO', format('O endereço %s está bloqueado ou em inventário.', o.descricao));
    END IF;
    PERFORM 1 FROM public.estoque_geral eg WHERE eg.id IN (SELECT (x->>'estoque_geral_id')::uuid FROM jsonb_array_elements(p_itens) x)
      ORDER BY eg.id FOR UPDATE;
    v_itens := public._fn_mov_itens_conferir(v_tenant, o.id, p_itens);
    SELECT min(x->>'produto_id'), count(DISTINCT x->>'produto_id'), min(x->>'empresa_id') INTO v_produto, v_n, v_emp FROM jsonb_array_elements(v_itens) x;
    IF v_n > 1 THEN PERFORM public._fn_mov_falha('PRODUTO_UNICO', 'Desça um produto por vez: o picking é de um produto.'); END IF;
    IF (SELECT count(DISTINCT x->>'empresa_id') FROM jsonb_array_elements(v_itens) x) > 1 THEN
      PERFORM public._fn_mov_falha('HU_OUTRA_EMPRESA', 'Os itens são de empresas diferentes.');
    END IF;
    v_origens := ARRAY(SELECT DISTINCT (x->>'hu_id')::uuid FROM jsonb_array_elements(v_itens) x WHERE (x->>'hu_id')::uuid <> public.hu_padrao());
    IF EXISTS (SELECT 1 FROM public.hu h WHERE h.id = ANY (v_origens) AND h.disponibilidade::text IN ('EM_MOVIMENTO', 'BLOQUEADA', 'DESCARTADA')) THEN
      PERFORM public._fn_mov_falha('HU_EM_MOVIMENTO', 'A HU de origem está em movimento ou bloqueada.');
    END IF;
    IF EXISTS (SELECT 1 FROM public.hu h WHERE h.id = ANY (v_origens) AND h.status::text <> 'ARMAZENADA') THEN
      PERFORM public._fn_mov_falha('HU_NAO_ARMAZENADA', 'A HU de origem não está armazenada. Confira a HU antes de movimentar.');
    END IF;
    v_pk := public._fn_abast_endereco_por_codigo(v_tenant, o.armazem_id, p_codigo_picking);
    IF v_pk IS NULL THEN PERFORM public._fn_mov_falha('CODIGO_NAO_ENCONTRADO', format('Nenhum endereço com o código %s.', COALESCE(p_codigo_picking, ''))); END IF;
    IF jsonb_array_length(public._fn_mov_pendencias(v_tenant, ARRAY[o.id], v_origens, false)) > 0 THEN
      PERFORM public._fn_mov_falha('ENDERECO_COM_TAREFA', 'Há tarefa aberta na origem ou na HU. Espere terminar.',
        jsonb_build_object('pendencias', public._fn_mov_pendencias(v_tenant, ARRAY[o.id], v_origens, false)));
    END IF;
    v_v := public._fn_mov_validar_destino(v_tenant, o.armazem_id, v_pk, jsonb_build_object('modo', 'PICKING', 'itens', v_itens));
    IF NOT (v_v->>'aceito')::boolean THEN PERFORM public._fn_mov_falha(v_v->>'codigo', v_v->>'mensagem'); END IF;
    v_pk_desc := v_v->>'endereco';

    -- FEFO: existe validade mais curta livre em outro pulmão?
    v_regras := public._fn_armazem_regras(v_tenant, o.armazem_id);
    IF v_regras->'movimentacao'->>'fefo_descida_avulsa' <> 'NAO_VERIFICAR' THEN
      SELECT min(nullif((x->>'data_validade')::date, DATE '1900-01-01')) INTO v_val FROM jsonb_array_elements(v_itens) x;
      IF v_val IS NOT NULL THEN
        SELECT eg.data_validade, e.descricao INTO v_fefo_val, v_fefo_end FROM public.estoque_geral eg JOIN public.endereco e ON e.id = eg.endereco_id
         WHERE eg.tenant_id = v_tenant AND eg.produto_id = v_produto AND e.armazem_id = o.armazem_id AND e.tipo_endereco = 'PULMAO'
           AND eg.quantidade_disponivel > 0 AND eg.data_validade <> DATE '1900-01-01' AND eg.data_validade < v_val
           AND e.situacao::text NOT IN ('BLOQUEADO', 'BLOQUEADO_INVENTARIO')
         ORDER BY eg.data_validade, e.descricao LIMIT 1;
        IF v_fefo_val IS NOT NULL AND (v_regras->'movimentacao'->>'fefo_descida_avulsa' = 'BLOQUEAR' OR NOT p_confirmar_fefo) THEN
          PERFORM public._fn_mov_falha('FEFO_VALIDADE_MAIS_CURTA',
            format('Há validade mais curta (%s) em %s. Desça aquela primeiro%s', to_char(v_fefo_val, 'DD/MM/YYYY'), v_fefo_end,
                   CASE WHEN v_regras->'movimentacao'->>'fefo_descida_avulsa' = 'BLOQUEAR' THEN '.' ELSE ' ou confirme para descer esta.' END),
            jsonb_build_object('pode_confirmar', v_regras->'movimentacao'->>'fefo_descida_avulsa' <> 'BLOQUEAR',
                               'validade_mais_curta', v_fefo_val, 'endereco_mais_curta', v_fefo_end));
        END IF;
      END IF;
    END IF;

    SELECT id INTO v_tipo FROM public.tipo_tarefa WHERE tenant_id = v_tenant AND codigo = 'ABAST' AND ativo LIMIT 1;
    IF v_tipo IS NULL THEN PERFORM public._fn_mov_falha('CONFIG_AUSENTE', 'O tipo de tarefa ABAST não está cadastrado nesta empresa.'); END IF;
    SELECT * INTO v_cfg FROM public._fn_abast_config(v_tenant, o.armazem_id);
    SELECT sum((x->>'quantidade')::numeric) INTO v_total FROM jsonb_array_elements(v_itens) x;
    INSERT INTO public.abastecimento (tenant_id, empresa_id, armazem_id, tipo, status, criado_por, total_tarefas, total_itens, observacao)
    VALUES (v_tenant, v_emp, o.armazem_id, 'AVULSO', 'EM_EXECUCAO', v_usuario, 1, v_total, 'Descida avulsa pelo coletor')
    RETURNING id INTO v_doc;
    INSERT INTO public.tarefa (tenant_id, empresa_id, tipo_tarefa_id, produto_id, id_local_origem, id_local_destino, quantidade_requerida,
      quantidade_executada, armazem_id, id_documento_origem, tipo_documento_origem, prioridade_tarefa, status, criado_por, criado_em, concluido_em)
    VALUES (v_tenant, v_emp, v_tipo, v_produto, o.id, v_pk, v_total, v_total, o.armazem_id, v_doc, 'ABASTECIMENTO', 'NORMAL', 'CONCLUIDA',
      v_usuario, now(), now())
    RETURNING id INTO v_t;
    INSERT INTO public.abast_tarefa (tarefa_id, tenant_id, empresa_id, armazem_id, abastecimento_id, produto_id, picking_endereco_id, hu_id,
      linha_origem_id, endereco_origem_id, endereco_atual_id, modo_config, modo_execucao, caminho, unidade, fator, exige_empilhadeira, etapa,
      quantidade_planejada, quantidade_entregue, motivo)
    VALUES (v_t, v_tenant, v_emp, o.armazem_id, v_doc, v_produto, v_pk, COALESCE(v_origens[1], public.hu_padrao()),
      (v_itens->0->>'estoque_geral_id')::uuid, o.id, o.id, COALESCE(v_cfg.modo, 'DIRETO'), 'DIRETO', 'NO_LUGAR', 'UNIDADE', 1, false, 'CONCLUIDA',
      v_total, v_total, 'Descida avulsa');

    FOR i IN SELECT * FROM jsonb_array_elements(v_itens) LOOP
      PERFORM public._fn_mov_linha(v_t, v_usuario, (i->>'estoque_geral_id')::uuid, (i->>'quantidade')::numeric, v_pk, NULL);
    END LOOP;
    PERFORM public._fn_abast_recalcular(v_doc);

    FOREACH v_h IN ARRAY v_origens LOOP
      IF (SELECT status::text FROM public.hu WHERE id = v_h) = 'ARMAZENADA' THEN
        v_rec := public._fn_mov_hu_reconciliar(v_h);
        IF NOT (v_rec->>'ok')::boolean THEN
          PERFORM public._fn_mov_falha('DIVERGENCIA_HU', 'O conteúdo da HU não bate com o estoque. Nada foi gravado. Avise o gestor.', jsonb_build_object('reconciliacao', v_rec));
        END IF;
      END IF;
      PERFORM public._fn_hu_evento(v_tenant, v_h, 'DESCIDA_AVULSA', 'ARMAZENADA', (SELECT status::text FROM public.hu WHERE id = v_h), v_usuario, NULL,
        jsonb_build_object('picking', v_pk_desc, 'abastecimento_id', v_doc, 'tarefa_id', v_t,
          'quantidade', (SELECT sum((x->>'quantidade')::numeric) FROM jsonb_array_elements(v_itens) x WHERE (x->>'hu_id')::uuid = v_h),
          'fefo_confirmado', p_confirmar_fefo AND v_fefo_val IS NOT NULL));
    END LOOP;
    v_r := jsonb_build_object('sucesso', true, 'codigo', 'DESCIDO_PICKING',
      'mensagem', format('%s un. descidas de %s para o picking %s.', v_total, o.descricao, v_pk_desc),
      'dados', jsonb_build_object('abastecimento_id', v_doc, 'tarefa_id', v_t, 'de', o.descricao, 'para', v_pk_desc, 'quantidade', v_total,
        'origens_desmontadas', (SELECT COALESCE(jsonb_agg(h.codigo_hu), '[]'::jsonb) FROM public.hu h WHERE h.id = ANY (v_origens) AND h.status::text = 'DESMONTADA')));
  EXCEPTION WHEN others THEN
    v_r := public._fn_mov_erro_json(SQLSTATE, SQLERRM); IF v_r IS NULL THEN RAISE; END IF;
  END;
  RETURN public._fn_mov_op_gravar(v_tenant, p_id_operacao, 'rpc_coletor_abast_avulso', v_usuario, o.armazem_id, v_r);
END $function$;

-- ───────────── Permissões de execução ─────────────
REVOKE ALL ON FUNCTION public._fn_mov_itens_conferir(uuid, uuid, jsonb) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public._fn_mov_regra_motivo(jsonb, uuid, uuid, text) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public._fn_mov_hu_criar(uuid, uuid, uuid, uuid, text, text, uuid, text) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public._fn_mov_conteudo(uuid, uuid, uuid) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.rpc_coletor_mov_ler_origem(uuid, text) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.rpc_coletor_mov_destinos(uuid, text, uuid, uuid, jsonb) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.rpc_coletor_mov_conferir_destino(uuid, text, uuid, text, uuid, jsonb, text) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.rpc_coletor_mov_hu(uuid, text, uuid, text, uuid) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.rpc_coletor_mov_paletizar(uuid, jsonb, text, text, uuid) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.rpc_coletor_mov_tirar_parte(uuid, jsonb, text, text, text, text, uuid, text, boolean, uuid) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.rpc_coletor_mov_juntar(uuid, text, boolean, uuid) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.rpc_coletor_mov_desfazer(uuid, uuid) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.rpc_coletor_abast_avulso(uuid, jsonb, text, boolean, uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.rpc_coletor_mov_ler_origem(uuid, text) TO authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.rpc_coletor_mov_destinos(uuid, text, uuid, uuid, jsonb) TO authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.rpc_coletor_mov_conferir_destino(uuid, text, uuid, text, uuid, jsonb, text) TO authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.rpc_coletor_mov_hu(uuid, text, uuid, text, uuid) TO authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.rpc_coletor_mov_paletizar(uuid, jsonb, text, text, uuid) TO authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.rpc_coletor_mov_tirar_parte(uuid, jsonb, text, text, text, text, uuid, text, boolean, uuid) TO authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.rpc_coletor_mov_juntar(uuid, text, boolean, uuid) TO authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.rpc_coletor_mov_desfazer(uuid, uuid) TO authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.rpc_coletor_abast_avulso(uuid, jsonb, text, boolean, uuid) TO authenticated, service_role;
