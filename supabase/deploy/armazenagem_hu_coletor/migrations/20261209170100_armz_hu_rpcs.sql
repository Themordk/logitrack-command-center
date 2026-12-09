-- Armazenagem de entrada com HU · Parte 2: RPCs do coletor.

-- Armazém de trabalho da HU: o dela ou o do recebimento
CREATE OR REPLACE FUNCTION public._fn_armz_hu_armazem(p_hu uuid)
RETURNS uuid
LANGUAGE sql STABLE SECURITY DEFINER SET search_path TO 'public'
AS $function$
  SELECT COALESCE(h.armazem_id, me.armazem_id)
    FROM public.hu h LEFT JOIN public.movimento_entrada me ON me.id = h.movimento_entrada_id
   WHERE h.id = p_hu;
$function$;
REVOKE ALL ON FUNCTION public._fn_armz_hu_armazem(uuid) FROM PUBLIC, anon, authenticated;

-- HU lida na armazenagem: conteúdo, se pode armazenar e o pulmão sugerido (reservado por 10 min)
CREATE OR REPLACE FUNCTION public.rpc_coletor_hu_armazenagem(p_codigo_hu text)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public'
AS $function$
DECLARE v_ctx jsonb; v_tenant uuid; v_usuario uuid; v_hu record; v_itens jsonb; v_pend int; v_end text;
        v_armazem uuid; v_pode boolean; v_sug jsonb := '[]'::jsonb; v_reserva record; v_ate timestamptz;
        v_destino jsonb; v_perfil record;
BEGIN
  v_ctx := public._fn_hu_contexto(ARRAY['coletor.armazenagem:EXECUTE','coletor.armazenagem:READ']);
  IF NOT (v_ctx->>'sucesso')::boolean THEN RETURN v_ctx; END IF;
  v_tenant := (v_ctx->>'tenant_id')::uuid; v_usuario := (v_ctx->>'usuario_id')::uuid;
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
  v_pode := v_hu.status IN ('ABERTA','FECHADA') AND jsonb_array_length(v_itens) > 0 AND v_pend = 0;
  SELECT * INTO v_perfil FROM public._fn_armz_hu_perfil(v_tenant, v_hu.id);

  IF v_pode THEN
    v_armazem := public._fn_armz_hu_armazem(v_hu.id);
    -- A reserva vigente da HU continua sugerida enquanto o pulmão ainda a recebe
    SELECT r.endereco_id, e.descricao INTO v_reserva
      FROM public.armz_reserva_endereco r JOIN public.endereco e ON e.id = r.endereco_id
     WHERE r.hu_id = v_hu.id AND r.expira_em > now();
    IF FOUND AND (public._fn_armz_pulmao_avaliar(v_tenant, v_armazem, v_hu.id, v_reserva.endereco_id)->>'aceito')::boolean THEN
      SELECT jsonb_agg(x ORDER BY x.ordem) INTO v_sug FROM (
        SELECT 0 AS ordem, s.endereco_id, s.endereco, s.codigo_endereco, s.motivo, s.falta_medida
          FROM public._fn_armz_sugerir_pulmao(v_tenant, v_armazem, v_hu.id, NULL, 50) s
         WHERE s.endereco_id = v_reserva.endereco_id
        UNION ALL
        SELECT * FROM (SELECT row_number() OVER () AS ordem, s.endereco_id, s.endereco, s.codigo_endereco, s.motivo, s.falta_medida
          FROM public._fn_armz_sugerir_pulmao(v_tenant, v_armazem, v_hu.id, NULL, 3) s
         WHERE s.endereco_id <> v_reserva.endereco_id LIMIT 2) y
      ) x;
    ELSE
      SELECT COALESCE(jsonb_agg(x ORDER BY x.ordem), '[]'::jsonb) INTO v_sug FROM (
        SELECT row_number() OVER () AS ordem, s.endereco_id, s.endereco, s.codigo_endereco, s.motivo, s.falta_medida
          FROM public._fn_armz_sugerir_pulmao(v_tenant, v_armazem, v_hu.id, NULL, 3) s) x;
    END IF;
    IF jsonb_array_length(COALESCE(v_sug, '[]'::jsonb)) > 0 THEN
      v_ate := public._fn_armz_reservar(v_tenant, (v_sug->0->>'endereco_id')::uuid, v_hu.id, v_usuario);
    END IF;
    v_destino := jsonb_build_object(
      'sugerido', CASE WHEN jsonb_array_length(COALESCE(v_sug, '[]'::jsonb)) > 0
                       THEN (v_sug->0) - 'ordem' END,
      'alternativas', COALESCE((SELECT jsonb_agg(a - 'ordem') FROM jsonb_array_elements(v_sug) WITH ORDINALITY t(a, n) WHERE n > 1), '[]'::jsonb),
      'reservado_ate', v_ate,
      'sem_pulmao', jsonb_array_length(COALESCE(v_sug, '[]'::jsonb)) = 0,
      'falta_medida', COALESCE((v_sug->0->>'falta_medida')::boolean, false),
      'peso_estimado', COALESCE(v_perfil.peso_estimado, false),
      'peso', v_perfil.peso);
  END IF;

  RETURN jsonb_build_object('sucesso', true,
    'hu', jsonb_build_object('hu_id', v_hu.id, 'codigo_hu', v_hu.codigo_hu, 'tipo_hu', v_hu.tipo_hu,
                             'tamanho', v_hu.tamanho, 'status', v_hu.status, 'endereco', v_end,
                             'altura', nullif(v_hu.altura, 0), 'produtos', v_perfil.produtos, 'unidades', v_perfil.unidades),
    'itens', v_itens,
    'pode_armazenar', v_pode,
    'destino', v_destino,
    'motivo', CASE
      WHEN v_hu.status NOT IN ('ABERTA','FECHADA') THEN format('A HU já está %s%s.', lower(v_hu.status::text),
             CASE WHEN v_end IS NOT NULL THEN ' em ' || v_end ELSE '' END)
      WHEN jsonb_array_length(v_itens) = 0 THEN 'A HU está vazia.'
      WHEN v_pend > 0 THEN format('%s item(ns) da HU ainda não foram liberados para armazenagem.', v_pend)
    END);
END $function$;

-- Endereço lido para a HU: aceita ou diz por que não; no picking, quanto vai e o que fica solto
CREATE OR REPLACE FUNCTION public.rpc_coletor_armz_hu_conferir_endereco(p_hu_id uuid, p_codigo text)
RETURNS jsonb
LANGUAGE plpgsql
STABLE SECURITY DEFINER
SET search_path TO 'public'
AS $function$
DECLARE v_ctx jsonb; v_tenant uuid; v_hu record; v_end record; v_cod text := btrim(COALESCE(p_codigo, ''));
        v_armazem uuid; v_r jsonb; v_reservado uuid; v_para numeric; v_total numeric; v_itens jsonb;
BEGIN
  v_ctx := public._fn_hu_contexto(ARRAY['coletor.armazenagem:EXECUTE']);
  IF NOT (v_ctx->>'sucesso')::boolean THEN RETURN v_ctx; END IF;
  v_tenant := (v_ctx->>'tenant_id')::uuid;
  SELECT h.* INTO v_hu FROM public.hu h WHERE h.id = p_hu_id AND h.tenant_id = v_tenant AND h.id <> public.hu_padrao();
  IF NOT FOUND THEN RETURN jsonb_build_object('sucesso', false, 'codigo', 'NAO_ENCONTRADO', 'mensagem', 'HU não encontrada.'); END IF;
  IF v_cod = '' THEN
    RETURN jsonb_build_object('sucesso', false, 'codigo', 'ENDERECO_NAO_ENCONTRADO', 'mensagem', 'Leia a etiqueta do endereço.');
  END IF;
  SELECT e.id, e.descricao, e.tipo_endereco::text AS tipo, e.situacao::text AS situacao, e.armazem_id INTO v_end
    FROM public.endereco e
   WHERE e.tenant_id = v_tenant
     AND ((v_cod ~ '^[0-9]+$' AND e.codigo_endereco = v_cod::numeric) OR upper(e.descricao) = upper(v_cod))
   ORDER BY (v_cod ~ '^[0-9]+$' AND e.codigo_endereco = v_cod::numeric) DESC
   LIMIT 1;
  IF NOT FOUND THEN
    RETURN jsonb_build_object('sucesso', false, 'codigo', 'ENDERECO_NAO_ENCONTRADO',
      'mensagem', format('Endereço não encontrado: %s. Leia a etiqueta do endereço.', v_cod));
  END IF;
  v_armazem := public._fn_armz_hu_armazem(v_hu.id);
  SELECT r.endereco_id INTO v_reservado FROM public.armz_reserva_endereco r WHERE r.hu_id = v_hu.id AND r.expira_em > now();

  IF v_end.tipo = 'PICKING' THEN
    IF v_end.armazem_id IS DISTINCT FROM v_armazem THEN
      RETURN jsonb_build_object('sucesso', false, 'codigo', 'ENDERECO_OUTRO_ARMAZEM',
        'mensagem', format('O endereço %s é de outro armazém.', v_end.descricao));
    END IF;
    IF v_end.situacao IN ('BLOQUEADO', 'BLOQUEADO_INVENTARIO') THEN
      RETURN jsonb_build_object('sucesso', false, 'codigo', 'ENDERECO_BLOQUEADO',
        'mensagem', format('O endereço %s está bloqueado.', v_end.descricao));
    END IF;
    SELECT COALESCE(sum(p.para_picking), 0), COALESCE(sum(p.quantidade), 0),
           COALESCE(jsonb_agg(jsonb_build_object('sku', p.sku, 'quantidade', p.quantidade, 'para_picking', p.para_picking)), '[]'::jsonb)
      INTO v_para, v_total, v_itens
      FROM public._fn_armz_hu_picking(v_tenant, v_hu.id, v_end.id) p;
    IF v_para <= 0 THEN
      RETURN jsonb_build_object('sucesso', false, 'codigo', 'HU_DESTINO_PULMAO',
        'mensagem', format('O picking %s não é de nenhum produto da HU ou está cheio. Leve a HU para o pulmão sugerido.', v_end.descricao));
    END IF;
    RETURN jsonb_build_object('sucesso', true, 'codigo', 'ENDERECO_ACEITO',
      'endereco', jsonb_build_object('id', v_end.id, 'descricao', v_end.descricao, 'tipo', 'PICKING'),
      'sugerido', false,
      'picking', jsonb_build_object('para_picking', v_para, 'fica_solto', v_total - v_para,
                                    'resultado', CASE WHEN v_para >= v_total THEN 'DESCARTADA' ELSE 'DESMONTADA' END,
                                    'itens', v_itens),
      'mensagem', CASE WHEN v_para >= v_total
                       THEN format('Tudo vai para o picking %s e a HU é encerrada.', v_end.descricao)
                       ELSE format('%s un. vão para o picking %s; %s un. ficam soltas para armazenar e a HU é desmontada.',
                                   v_para, v_end.descricao, v_total - v_para) END);
  END IF;

  v_r := public._fn_armz_pulmao_avaliar(v_tenant, v_armazem, v_hu.id, v_end.id);
  IF NOT (v_r->>'aceito')::boolean THEN
    RETURN jsonb_build_object('sucesso', false, 'codigo', v_r->>'codigo', 'mensagem', v_r->>'mensagem');
  END IF;
  RETURN jsonb_build_object('sucesso', true, 'codigo', 'ENDERECO_ACEITO',
    'endereco', jsonb_build_object('id', v_end.id, 'descricao', v_end.descricao, 'tipo', 'PULMAO'),
    'sugerido', v_reservado IS NOT DISTINCT FROM v_end.id,
    'falta_medida', (v_r->>'falta_medida')::boolean,
    'mensagem', CASE WHEN v_reservado IS NULL OR v_reservado = v_end.id THEN v_r->>'mensagem'
                     ELSE format('Pulmão %s aceito. É diferente do sugerido; a troca fica no histórico da HU.', v_end.descricao) END);
END $function$;

-- Armazena a HU: pulmão (confere posição, estrutura e tamanho) ou picking (total = HU descartada; parcial = desmontada)
CREATE OR REPLACE FUNCTION public.rpc_coletor_armazenar_hu(p_hu_id uuid, p_endereco_destino_id uuid,
  p_picking_tipo enum_tipo_picking DEFAULT NULL::enum_tipo_picking, p_picking_est_minimo numeric DEFAULT NULL::numeric,
  p_picking_est_maximo numeric DEFAULT NULL::numeric)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public'
AS $function$
DECLARE v_ctx jsonb; v_tenant uuid; v_usuario uuid; v_hu record; v_end record; v_i record; v_r jsonb;
        v_n int := 0; v_picking boolean; v_novo text; v_itens jsonb := '[]'::jsonb; v_soltos jsonb := '[]'::jsonb;
        v_armazem uuid; v_aval jsonb; v_reservado uuid; v_reservado_desc text; v_trocado boolean := false;
        v_para numeric := 0; v_total numeric := 0; v_msg text;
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

  -- Trava o endereço: duas HUs não disputam a mesma posição
  SELECT e.id, e.descricao, e.tipo_endereco, e.armazem_id, e.situacao::text AS situacao INTO v_end
    FROM public.endereco e WHERE e.id = p_endereco_destino_id AND e.tenant_id = v_tenant FOR UPDATE;
  IF NOT FOUND THEN
    RETURN jsonb_build_object('sucesso', false, 'codigo', 'ENDERECO_NAO_ENCONTRADO', 'mensagem', 'Endereço destino não encontrado.');
  END IF;
  v_armazem := public._fn_armz_hu_armazem(v_hu.id);
  IF v_armazem IS NOT NULL AND v_end.armazem_id IS DISTINCT FROM v_armazem THEN
    RETURN jsonb_build_object('sucesso', false, 'codigo', 'HU_OUTRO_ARMAZEM',
      'mensagem', format('O endereço %s é de outro armazém.', v_end.descricao));
  END IF;
  v_picking := v_end.tipo_endereco = 'PICKING';

  IF NOT EXISTS (SELECT 1 FROM public.hu_item WHERE hu_id = v_hu.id) THEN
    RETURN jsonb_build_object('sucesso', false, 'codigo', 'HU_VAZIA', 'mensagem', 'A HU está vazia.');
  END IF;
  IF EXISTS (SELECT 1 FROM public._fn_hu_itens_armazenagem(v_tenant, v_hu.id) i
              WHERE i.tarefa_armz_id IS NULL OR i.armz_restante < i.quantidade) THEN
    RETURN jsonb_build_object('sucesso', false, 'codigo', 'HU_ITEM_NAO_LIBERADO',
      'mensagem', 'Há item da HU ainda não liberado para armazenagem. Finalize a conferência e libere a armazenagem.');
  END IF;

  IF v_picking THEN
    IF v_end.situacao IN ('BLOQUEADO', 'BLOQUEADO_INVENTARIO') THEN
      RETURN jsonb_build_object('sucesso', false, 'codigo', 'ENDERECO_BLOQUEADO',
        'mensagem', format('O endereço %s está bloqueado.', v_end.descricao));
    END IF;
    SELECT COALESCE(sum(p.para_picking), 0), COALESCE(sum(p.quantidade), 0) INTO v_para, v_total
      FROM public._fn_armz_hu_picking(v_tenant, v_hu.id, v_end.id) p;
    IF v_para <= 0 THEN
      RETURN jsonb_build_object('sucesso', false, 'codigo', 'HU_DESTINO_PULMAO',
        'mensagem', format('O picking %s não é de nenhum produto da HU ou está cheio. Leve a HU para o pulmão sugerido.', v_end.descricao));
    END IF;
  ELSE
    v_aval := public._fn_armz_pulmao_avaliar(v_tenant, v_armazem, v_hu.id, v_end.id);
    IF NOT (v_aval->>'aceito')::boolean THEN
      RETURN jsonb_build_object('sucesso', false, 'codigo', v_aval->>'codigo', 'mensagem', v_aval->>'mensagem');
    END IF;
  END IF;

  SELECT r.endereco_id, e.descricao INTO v_reservado, v_reservado_desc
    FROM public.armz_reserva_endereco r JOIN public.endereco e ON e.id = r.endereco_id
   WHERE r.hu_id = v_hu.id AND r.expira_em > now();
  v_trocado := v_reservado IS NOT NULL AND v_reservado <> v_end.id;

  IF v_hu.status = 'ABERTA' THEN
    UPDATE public.hu SET status = 'FECHADA', fechada_em = now(), updated_by = v_usuario WHERE id = v_hu.id;
    PERFORM public._fn_hu_evento(v_tenant, v_hu.id, 'FECHADA', 'ABERTA', 'FECHADA', v_usuario, 'Fechada na armazenagem');
  END IF;

  PERFORM set_config('logitrack.hu_armazenando', v_hu.id::text, true);
  IF v_picking THEN
    FOR v_i IN SELECT * FROM public._fn_armz_hu_picking(v_tenant, v_hu.id, v_end.id) LOOP
      IF v_i.para_picking > 0 THEN
        v_r := public.finalizar_armazenagem(v_tenant, v_i.tarefa_armz_id, v_i.movimento_entrada_id, v_usuario,
                 v_i.para_picking, p_endereco_destino_id, v_i.lote, v_i.validade, v_i.fabricacao, public.hu_padrao(),
                 p_picking_tipo, p_picking_est_minimo, p_picking_est_maximo);
        IF NOT COALESCE((v_r->>'sucesso')::boolean, false) THEN
          PERFORM set_config('logitrack.hu_armazenando', '', true);
          RAISE EXCEPTION '%', json_build_object('codigo', COALESCE(v_r->>'codigo', 'ERRO'),
            'mensagem', format('%s: %s', v_i.sku, COALESCE(v_r->>'mensagem', 'não foi possível armazenar.')),
            'dados', v_r->'dados')::text USING ERRCODE = 'P0001';
        END IF;
        v_n := v_n + 1;
        v_itens := v_itens || jsonb_build_object('sku', v_i.sku, 'quantidade', v_i.para_picking, 'lote', v_i.lote);
      END IF;
      IF v_i.quantidade > v_i.para_picking THEN
        v_soltos := v_soltos || jsonb_build_object('sku', v_i.sku, 'quantidade', v_i.quantidade - v_i.para_picking);
      END IF;
    END LOOP;
  ELSE
    FOR v_i IN SELECT * FROM public._fn_hu_itens_armazenagem(v_tenant, v_hu.id) LOOP
      v_r := public.finalizar_armazenagem(v_tenant, v_i.tarefa_armz_id, v_i.movimento_entrada_id, v_usuario,
               v_i.quantidade, p_endereco_destino_id, v_i.lote, v_i.validade, v_i.fabricacao, v_hu.id,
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
  END IF;
  PERFORM set_config('logitrack.hu_armazenando', '', true);

  -- Picking: tudo no picking = HU descartada (encerrada); parte = desmontada e o restante fica solto
  v_novo := CASE WHEN NOT v_picking THEN 'ARMAZENADA' WHEN v_para >= v_total THEN 'DESCARTADA' ELSE 'DESMONTADA' END;
  UPDATE public.hu SET status = v_novo::enum_status_hu, endereco_id = p_endereco_destino_id,
         armazem_id = COALESCE(armazem_id, v_end.armazem_id), updated_by = v_usuario,
         encerrada_em = CASE WHEN v_picking THEN now() ELSE encerrada_em END,
         disponibilidade = CASE WHEN v_novo = 'DESCARTADA' THEN 'DESCARTADA'::enum_disponibilidade_hu ELSE disponibilidade END,
         ativo = CASE WHEN v_novo = 'DESCARTADA' THEN false ELSE ativo END
   WHERE id = v_hu.id;
  PERFORM public._fn_hu_evento(v_tenant, v_hu.id, v_novo, 'FECHADA', v_novo, v_usuario,
    CASE v_novo
      WHEN 'DESCARTADA' THEN format('Armazenada inteira no picking %s: a HU foi encerrada.', v_end.descricao)
      WHEN 'DESMONTADA' THEN format('Parte no picking %s; o restante ficou solto para armazenar.', v_end.descricao)
      ELSE CASE WHEN v_trocado THEN format('Destino trocado: sugerido %s, armazenada em %s.', v_reservado_desc, v_end.descricao) END END,
    jsonb_build_object('endereco_id', p_endereco_destino_id, 'endereco', v_end.descricao, 'itens', v_itens,
                       'soltos', v_soltos, 'sugerido', v_reservado_desc, 'destino_trocado', v_trocado));
  DELETE FROM public.armz_reserva_endereco WHERE hu_id = v_hu.id;

  v_msg := CASE v_novo
    WHEN 'ARMAZENADA' THEN format('HU %s armazenada em %s (%s item(ns)).', v_hu.codigo_hu, v_end.descricao, v_n)
    WHEN 'DESCARTADA' THEN format('HU %s armazenada inteira no picking %s; a HU foi encerrada.', v_hu.codigo_hu, v_end.descricao)
    ELSE format('%s un. da HU %s foram para o picking %s; %s un. ficaram soltas para armazenar.',
                v_para, v_hu.codigo_hu, v_end.descricao, v_total - v_para) END;
  RETURN jsonb_build_object('sucesso', true, 'status', v_novo, 'endereco', v_end.descricao, 'itens', v_n,
    'resultado', v_r->>'resultado', 'destino_trocado', v_trocado, 'sugerido', v_reservado_desc,
    'fica_solto', CASE WHEN v_picking THEN v_total - v_para ELSE 0 END, 'mensagem', v_msg);
END $function$;

-- Tela do movimento na armazenagem: HUs (vão para pulmão) e itens soltos (só a quantidade fora de HU)
CREATE OR REPLACE FUNCTION public.rpc_coletor_armazenagem_movimento(p_movimento_entrada_id uuid)
RETURNS jsonb
LANGUAGE plpgsql
STABLE SECURITY DEFINER
SET search_path TO 'public'
AS $function$
DECLARE v_ctx jsonb; v_tenant uuid; v_mov record; v_hus jsonb; v_soltos jsonb; v_eans jsonb; v_feitos jsonb;
BEGIN
  v_ctx := public._fn_hu_contexto(ARRAY['coletor.armazenagem:EXECUTE','coletor.armazenagem:READ']);
  IF NOT (v_ctx->>'sucesso')::boolean THEN RETURN v_ctx; END IF;
  v_tenant := (v_ctx->>'tenant_id')::uuid;
  SELECT me.id, me.numero_movimento, me.status::text AS status, me.armazem_id, me.empresa_id INTO v_mov
    FROM public.movimento_entrada me WHERE me.id = p_movimento_entrada_id AND me.tenant_id = v_tenant;
  IF NOT FOUND THEN
    RETURN jsonb_build_object('sucesso', false, 'codigo', 'MOVIMENTO_NAO_ENCONTRADO', 'mensagem', 'Movimento não encontrado. Atualize a lista.');
  END IF;

  -- HUs Abertas/Fechadas com itens deste recebimento
  WITH h AS (
    SELECT DISTINCT hu.id, hu.codigo_hu, hu.status::text AS status, hu.tipo_hu::text AS tipo, hu.tamanho::text AS tamanho
      FROM public.hu hu
      JOIN public.hu_item hi ON hi.hu_id = hu.id
      JOIN public.tarefa_execucao te ON te.id = hi.tarefa_execucao_id
      JOIN public.tarefa tc ON tc.id = te.tarefa_id
      JOIN public.movimento_entrada_item mei ON mei.id = tc.id_documento_origem AND mei.movimento_entrada_id = v_mov.id
     WHERE hu.tenant_id = v_tenant AND hu.status IN ('ABERTA', 'FECHADA') AND hu.id <> public.hu_padrao()
  )
  SELECT COALESCE(jsonb_agg(jsonb_build_object(
           'hu_id', h.id, 'codigo_hu', h.codigo_hu, 'status', h.status, 'tipo_hu', h.tipo, 'tamanho', h.tamanho,
           'produtos', x.produtos, 'unidades', x.unidades, 'pendentes', x.pendentes,
           'pode_armazenar', x.pendentes = 0,
           'motivo', CASE WHEN x.pendentes > 0 THEN format('%s item(ns) ainda não liberados para armazenagem.', x.pendentes) END)
         ORDER BY h.codigo_hu), '[]'::jsonb)
    INTO v_hus
    FROM h
    CROSS JOIN LATERAL (
      SELECT count(DISTINCT i.produto_id)::int AS produtos, COALESCE(sum(i.quantidade), 0) AS unidades,
             count(*) FILTER (WHERE i.tarefa_armz_id IS NULL OR i.armz_restante < i.quantidade)::int AS pendentes
        FROM public._fn_hu_itens_armazenagem(v_tenant, h.id) i) x;

  -- Itens soltos: tarefa de armazenagem pendente menos o que está em HU Aberta/Fechada
  WITH t AS (
    SELECT t.id AS tarefa_id, mei.id AS mei_id, t.produto_id, t.quantidade_requerida,
           COALESCE(t.quantidade_executada, 0) AS executada,
           t.quantidade_requerida - COALESCE(t.quantidade_executada, 0) AS restante,
           public._fn_armz_qtd_em_hu(v_tenant, mei.id) AS em_hu,
           COALESCE(t.armazem_id, v_mov.armazem_id) AS armazem_id
      FROM public.tarefa t
      JOIN public.tipo_tarefa tt ON tt.id = t.tipo_tarefa_id AND tt.codigo = 'ENTR-ARMZ'
      JOIN public.movimento_entrada_item mei ON mei.id = t.id_documento_origem AND mei.movimento_entrada_id = v_mov.id
     WHERE t.tenant_id = v_tenant AND t.status IN ('CRIADA', 'EM_ANDAMENTO')
       AND t.quantidade_requerida - COALESCE(t.quantidade_executada, 0) > 0
  ), s AS (
    SELECT t.*, p.sku, p.referencia, p.descricao, COALESCE(p.varios_pickings, false) AS varios_pickings, p.fator_caixa,
           lc.lote, lc.validade, lc.fabricacao, pk.endereco_id AS pk_id, pk.descricao AS pk_desc, pk.rua, pk.predio, pk.nivel, pk.apto,
           COALESCE(pk.est_minimo, 0) AS est_min, COALESCE(pk.est_maximo, 0) AS est_max,
           COALESCE((SELECT sum(eg.quantidade_disponivel) FROM public.estoque_geral eg
                      WHERE eg.tenant_id = v_tenant AND eg.empresa_id = v_mov.empresa_id
                        AND eg.produto_id = t.produto_id AND eg.endereco_id = pk.endereco_id), 0) AS saldo
      FROM t
      JOIN public.produto p ON p.id = t.produto_id
      LEFT JOIN LATERAL (
        SELECT te.lote, te.validade, te.fabricacao FROM public.tarefa_execucao te
          JOIN public.tarefa tc ON tc.id = te.tarefa_id
          JOIN public.tipo_tarefa ttc ON ttc.id = tc.tipo_tarefa_id AND ttc.codigo = 'ENTR-CONF'
         WHERE tc.id_documento_origem = t.mei_id AND te.status <> 'CANCELADA'
         ORDER BY te.concluido_em DESC NULLS LAST LIMIT 1) lc ON true
      LEFT JOIN LATERAL (
        SELECT pp.endereco_id, e.descricao, e.rua, e.predio, e.nivel, e.apto, pp.est_minimo, pp.est_maximo
          FROM public.picking_produto pp JOIN public.endereco e ON e.id = pp.endereco_id
         WHERE pp.tenant_id = v_tenant AND pp.ativo AND pp.produto_id = t.produto_id AND pp.armazem_id = t.armazem_id
         ORDER BY e.rua, e.predio, e.nivel, e.apto LIMIT 1) pk ON true
     WHERE t.restante - t.em_hu > 0
  )
  SELECT COALESCE(jsonb_agg(jsonb_build_object(
           'tarefa_id', s.tarefa_id, 'movimento_entrada_item_id', s.mei_id, 'produto_id', s.produto_id,
           'sku', s.sku, 'referencia', s.referencia, 'descricao', s.descricao,
           'quantidade_requerida', s.quantidade_requerida, 'quantidade_executada', s.executada,
           'qtd_restante', s.restante - s.em_hu, 'qtd_em_hu', s.em_hu,
           'lote', COALESCE(s.lote, ''), 'validade', s.validade, 'fabricacao', s.fabricacao,
           'varios_pickings', s.varios_pickings, 'picking_endereco_id', s.pk_id, 'picking_endereco_desc', s.pk_desc,
           'picking_rua', s.rua, 'picking_predio', s.predio, 'picking_nivel', s.nivel, 'picking_apto', s.apto,
           'saldo_picking', s.saldo, 'picking_est_minimo', s.est_min, 'picking_est_maximo', s.est_max,
           'picking_ok', CASE WHEN s.pk_id IS NULL THEN NULL ELSE s.saldo >= s.est_min END,
           'fator_caixa', s.fator_caixa)
         ORDER BY s.rua NULLS LAST, s.predio NULLS LAST, s.nivel NULLS LAST, s.apto NULLS LAST, s.descricao), '[]'::jsonb)
    INTO v_soltos FROM s;

  -- EANs das embalagens dos produtos com armazenagem pendente (leitura também sem conexão)
  SELECT COALESCE(jsonb_agg(DISTINCT jsonb_build_object('produto_id', pe.produto_id, 'ean', pe.ean, 'fator', pe.fator, 'ativo', pe.ativo)), '[]'::jsonb)
    INTO v_eans
    FROM public.produto_embalagem pe
   WHERE pe.produto_id IN (
           SELECT t.produto_id FROM public.tarefa t
             JOIN public.tipo_tarefa tt ON tt.id = t.tipo_tarefa_id AND tt.codigo = 'ENTR-ARMZ'
             JOIN public.movimento_entrada_item mei ON mei.id = t.id_documento_origem AND mei.movimento_entrada_id = v_mov.id
            WHERE t.tenant_id = v_tenant)
     AND nullif(btrim(pe.ean), '') IS NOT NULL;

  -- Já armazenados: HUs encerradas na armazenagem e itens concluídos
  SELECT jsonb_build_object(
    'hus', (SELECT count(DISTINCT hu.id) FROM public.hu hu
              JOIN public.hu_item hi ON hi.hu_id = hu.id
              JOIN public.tarefa_execucao te ON te.id = hi.tarefa_execucao_id
              JOIN public.tarefa tc ON tc.id = te.tarefa_id
              JOIN public.movimento_entrada_item mei ON mei.id = tc.id_documento_origem AND mei.movimento_entrada_id = v_mov.id
             WHERE hu.tenant_id = v_tenant AND hu.status IN ('ARMAZENADA', 'DESMONTADA', 'DESCARTADA', 'EXPEDIDA')),
    'itens', (SELECT count(*) FROM public.tarefa t
                JOIN public.tipo_tarefa tt ON tt.id = t.tipo_tarefa_id AND tt.codigo = 'ENTR-ARMZ'
                JOIN public.movimento_entrada_item mei ON mei.id = t.id_documento_origem AND mei.movimento_entrada_id = v_mov.id
               WHERE t.tenant_id = v_tenant AND t.status IN ('CONCLUIDA', 'AUDITADA')))
    INTO v_feitos;

  RETURN jsonb_build_object('sucesso', true, 'codigo', 'OK', 'dados', jsonb_build_object(
    'movimento', jsonb_build_object('id', v_mov.id, 'numero', v_mov.numero_movimento, 'status', v_mov.status, 'armazem_id', v_mov.armazem_id),
    'hus', v_hus, 'soltos', v_soltos, 'eans', v_eans, 'armazenados', v_feitos,
    'totais', jsonb_build_object(
      'hus', jsonb_array_length(v_hus), 'itens_soltos', jsonb_array_length(v_soltos),
      'unidades_hu', COALESCE((SELECT sum((x->>'unidades')::numeric) FROM jsonb_array_elements(v_hus) x), 0),
      'unidades_soltas', COALESCE((SELECT sum((x->>'qtd_restante')::numeric) FROM jsonb_array_elements(v_soltos) x), 0))));
END $function$;

REVOKE ALL ON FUNCTION public.rpc_coletor_hu_armazenagem(text) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.rpc_coletor_armz_hu_conferir_endereco(uuid, text) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.rpc_coletor_armazenar_hu(uuid, uuid, enum_tipo_picking, numeric, numeric) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.rpc_coletor_armazenagem_movimento(uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.rpc_coletor_hu_armazenagem(text) TO authenticated;
GRANT EXECUTE ON FUNCTION public.rpc_coletor_armz_hu_conferir_endereco(uuid, text) TO authenticated;
GRANT EXECUTE ON FUNCTION public.rpc_coletor_armazenar_hu(uuid, uuid, enum_tipo_picking, numeric, numeric) TO authenticated;
GRANT EXECUTE ON FUNCTION public.rpc_coletor_armazenagem_movimento(uuid) TO authenticated;
