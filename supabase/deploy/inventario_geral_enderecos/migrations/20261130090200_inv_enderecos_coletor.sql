-- =====================================================================
-- 2026-11-30 · Inventário geral por endereço (3/6) · RPCs do coletor
--
--   rpc_coletor_inventario_enderecos_situacao  o que o operador tem aberto, totais e recontagens
--   rpc_coletor_inventario_endereco_abrir      abre um endereço (um operador por endereço,
--                                              um endereço aberto por operador)
--                                              (regra em _fn_inv_end_abrir_rodada, a mesma
--                                              usada pelo supervisor na web)
--   rpc_coletor_inventario_endereco_parte      registra uma leitura (aceita fila sem sinal)
--   rpc_coletor_inventario_endereco_desfazer_parte
--   rpc_coletor_inventario_endereco_resumo     o que foi lido no endereço aberto (sem saldo)
--   rpc_coletor_inventario_endereco_fechar     fecha o endereço e aplica a regra
--   rpc_inventario_encerrar_contagem           leva o inventário para "Em apuração"
--                                              (permissão Inventário · Encerrar contagem)
-- Abrir e fechar exigem conexão (id_operacao protege o reenvio); a parte pode
-- entrar na fila do aparelho: o reenvio com o mesmo id_operacao devolve a mesma parte.
-- A contagem é às cegas: nada aqui devolve saldo do sistema.
-- Reversão: supabase/deploy/inventario_geral_enderecos/99_reversao.sql
-- =====================================================================

-- Rótulo curto do endereço para mensagens
CREATE OR REPLACE FUNCTION public._fn_inv_end_rotulo(p_endereco_id uuid)
RETURNS text LANGUAGE sql STABLE SECURITY DEFINER SET search_path TO 'public' AS $function$
  SELECT coalesce(nullif(btrim(e.descricao), ''), e.codigo_endereco::text) FROM public.endereco e WHERE e.id = p_endereco_id;
$function$;
REVOKE ALL ON FUNCTION public._fn_inv_end_rotulo(uuid) FROM PUBLIC, anon, authenticated;

-- ---------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.rpc_coletor_inventario_enderecos_situacao(p_inventario_id uuid)
RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path TO 'public' AS $function$
DECLARE
  v_ctx jsonb; v_tenant uuid; v_usuario uuid; v_inv record; v_minha jsonb; v_totais jsonb; v_recont jsonb;
BEGIN
  v_ctx := public._fn_inventario_contexto(ARRAY['coletor.inventario:EXECUTE', 'coletor.inventario:READ']);
  IF NOT (v_ctx->>'sucesso')::boolean THEN RETURN v_ctx; END IF;
  v_tenant := (v_ctx->>'tenant_id')::uuid;
  v_usuario := (v_ctx->>'usuario_id')::uuid;

  SELECT * INTO v_inv FROM public.inventario WHERE id = p_inventario_id AND tenant_id = v_tenant;
  IF NOT FOUND THEN
    RETURN jsonb_build_object('sucesso', false, 'codigo', 'INVENTARIO_NAO_ENCONTRADO', 'mensagem', 'Inventário não encontrado.');
  END IF;

  SELECT jsonb_build_object(
           'rodada_id', r.id, 'rodada', r.rodada, 'ciclo', r.ciclo, 'aberto_em', r.aberto_em,
           'endereco', jsonb_build_object('id', e.id, 'codigo', e.codigo_endereco, 'descricao', e.descricao,
                                          'rua', e.rua, 'predio', e.predio, 'nivel', e.nivel, 'apto', e.apto),
           'partes', (SELECT count(*) FROM public.inventario_contagem_parte p WHERE p.rodada_id = r.id AND p.desfeita_em IS NULL),
           'produtos', (SELECT count(DISTINCT p.produto_id) FROM public.inventario_contagem_parte p WHERE p.rodada_id = r.id AND p.desfeita_em IS NULL))
    INTO v_minha
    FROM public.inventario_endereco_rodada r
    JOIN public.endereco e ON e.id = r.endereco_id
   WHERE r.tenant_id = v_tenant AND r.inventario_id = p_inventario_id AND r.operador_id = v_usuario AND r.status = 'ABERTO';

  SELECT jsonb_build_object(
           'abertos', count(*) FILTER (WHERE s.situacao = 'ABERTO'),
           'aguardando_recontagem', count(*) FILTER (WHERE s.situacao = 'AGUARDANDO_RECONTAGEM'),
           'em_apuracao', count(*) FILTER (WHERE s.situacao = 'EM_APURACAO'),
           'concluidos', count(*) FILTER (WHERE s.situacao = 'CONCLUIDO'))
    INTO v_totais
    FROM public._fn_inv_end_enderecos(v_tenant, p_inventario_id) s;

  SELECT coalesce(jsonb_agg(x ORDER BY x->>'descricao'), '[]'::jsonb) INTO v_recont FROM (
    SELECT jsonb_build_object('endereco_id', e.id, 'codigo', e.codigo_endereco, 'descricao', e.descricao,
                              'proxima_rodada', s.proxima_rodada,
                              'posso_recontar', v_inv.permite_mesmo_operador_recontagem OR NOT (v_usuario = ANY (s.operadores))) AS x
      FROM public._fn_inv_end_enderecos(v_tenant, p_inventario_id) s
      JOIN public.endereco e ON e.id = s.endereco_id
     WHERE s.situacao = 'AGUARDANDO_RECONTAGEM'
     ORDER BY e.descricao LIMIT 100) q;

  RETURN jsonb_build_object('sucesso', true, 'codigo', 'OK', 'dados', jsonb_build_object(
    'inventario', jsonb_build_object('id', v_inv.id, 'numero', v_inv.numero_inventario, 'status', v_inv.status,
                                     'tipo_inventario', v_inv.tipo_inventario, 'tipo_execucao', v_inv.tipo_execucao,
                                     'modalidade_apuracao', v_inv.modalidade_apuracao,
                                     'permite_mesmo_operador_recontagem', v_inv.permite_mesmo_operador_recontagem),
    'modo', CASE WHEN v_inv.modalidade_apuracao IS NULL THEN 'LIVRE' ELSE 'ENDERECO' END,
    'minha_rodada', v_minha,
    'totais', v_totais,
    'recontagens', v_recont,
    'pode_encerrar', v_inv.modalidade_apuracao IS NOT NULL
                     AND v_inv.status IN ('EM_CONTAGEM', 'AGUARDANDO_RECONTAGEM')
                     AND (public._fn_inventario_contexto_acao('encerrar_contagem')->>'sucesso')::boolean));
END $function$;

-- ---------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public._fn_inv_end_abrir_rodada(
  p_tenant_id uuid, p_usuario_id uuid, p_inventario_id uuid, p_endereco_codigo numeric)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public' AS $function$
DECLARE
  v_tenant uuid := p_tenant_id; v_usuario uuid := p_usuario_id;
  v_inv record; v_end record; v_minha record; v_sit record;
  v_rodada integer; v_ciclo integer; v_id uuid; v_ret jsonb; v_rotulo text;
BEGIN
  SELECT * INTO v_inv FROM public.inventario WHERE id = p_inventario_id AND tenant_id = v_tenant FOR SHARE;
  IF NOT FOUND THEN
    RETURN jsonb_build_object('sucesso', false, 'codigo', 'INVENTARIO_NAO_ENCONTRADO', 'mensagem', 'Inventário não encontrado.');
  END IF;
  IF v_inv.modalidade_apuracao IS NULL THEN
    RETURN jsonb_build_object('sucesso', false, 'codigo', 'CONTAGEM_LIVRE',
      'mensagem', 'Este inventário usa a contagem livre. Volte e abra o inventário de novo.');
  END IF;
  IF v_inv.status = 'EM_APURACAO' THEN
    RETURN jsonb_build_object('sucesso', false, 'codigo', 'CONTAGEM_ENCERRADA',
      'mensagem', 'A contagem deste inventário foi encerrada. O supervisor está apurando as diferenças.');
  END IF;
  IF v_inv.status NOT IN ('EM_CONTAGEM', 'AGUARDANDO_RECONTAGEM') THEN
    RETURN jsonb_build_object('sucesso', false, 'codigo', 'INVENTARIO_STATUS_INVALIDO',
      'mensagem', format('O inventário não está em contagem (status: %s).', v_inv.status));
  END IF;

  SELECT e.id, e.codigo_endereco, e.descricao, e.situacao INTO v_end
    FROM public.endereco e
   WHERE e.tenant_id = v_tenant AND e.codigo_endereco = p_endereco_codigo
     AND e.armazem_id = v_inv.armazem_id AND e.ativo
   LIMIT 1;
  IF NOT FOUND THEN
    RETURN jsonb_build_object('sucesso', false, 'codigo', 'ENDERECO_NAO_ENCONTRADO',
      'mensagem', 'Endereço não encontrado neste armazém ou inativo. Confira a etiqueta e leia de novo.');
  END IF;
  v_rotulo := coalesce(nullif(btrim(v_end.descricao), ''), v_end.codigo_endereco::text);

  PERFORM pg_advisory_xact_lock(hashtextextended('inv_end:' || p_inventario_id::text || ':' || v_end.id::text, 0));
  PERFORM pg_advisory_xact_lock(hashtextextended('inv_op:' || p_inventario_id::text || ':' || v_usuario::text, 0));

  SELECT r.*, public._fn_inv_end_rotulo(r.endereco_id) AS rotulo INTO v_minha
    FROM public.inventario_endereco_rodada r
   WHERE r.inventario_id = p_inventario_id AND r.operador_id = v_usuario AND r.status = 'ABERTO';
  IF FOUND THEN
    IF v_minha.endereco_id = v_end.id THEN
      RETURN jsonb_build_object('sucesso', true, 'codigo', 'ENDERECO_JA_ABERTO',
        'mensagem', format('O endereço %s já está aberto com você. Continue a contagem.', v_rotulo),
        'dados', jsonb_build_object('rodada_id', v_minha.id, 'rodada', v_minha.rodada, 'ciclo', v_minha.ciclo,
                                    'recontagem', v_minha.rodada > 1, 'aberto_em', v_minha.aberto_em,
                                    'endereco', jsonb_build_object('id', v_end.id, 'codigo', v_end.codigo_endereco, 'descricao', v_end.descricao)));
    END IF;
    RETURN jsonb_build_object('sucesso', false, 'codigo', 'OPERADOR_COM_ENDERECO_ABERTO',
      'mensagem', format('Você está com o endereço %s aberto. Feche esse endereço antes de abrir outro.', v_minha.rotulo),
      'dados', jsonb_build_object('rodada_id', v_minha.id, 'endereco', v_minha.rotulo));
  END IF;

  SELECT * INTO v_sit FROM public._fn_inv_end_enderecos(v_tenant, p_inventario_id, v_end.id);
  IF v_sit.situacao = 'ABERTO' THEN
    RETURN jsonb_build_object('sucesso', false, 'codigo', 'ENDERECO_EM_CONTAGEM',
      'mensagem', format('O endereço %s está sendo contado por %s.', v_rotulo,
                         coalesce((SELECT u.nome FROM public.usuario u WHERE u.id = v_sit.operador_aberto_id), 'outro operador')));
  ELSIF v_sit.situacao = 'CONCLUIDO' THEN
    RETURN jsonb_build_object('sucesso', false, 'codigo', 'ENDERECO_JA_FECHADO',
      'mensagem', format('O endereço %s já está fechado para contagem neste inventário.', v_rotulo));
  ELSIF v_sit.situacao = 'EM_APURACAO' THEN
    RETURN jsonb_build_object('sucesso', false, 'codigo', 'ENDERECO_EM_APURACAO',
      'mensagem', format('O endereço %s tem diferença em análise pelo supervisor. Aguarde a decisão.', v_rotulo));
  ELSIF v_sit.situacao = 'AGUARDANDO_RECONTAGEM' THEN
    IF NOT v_inv.permite_mesmo_operador_recontagem AND v_usuario = ANY (v_sit.operadores) THEN
      RETURN jsonb_build_object('sucesso', false, 'codigo', 'MESMO_OPERADOR_RECONTAGEM',
        'mensagem', format('Você já contou o endereço %s. A recontagem precisa ser feita por outro operador.', v_rotulo));
    END IF;
    v_rodada := v_sit.proxima_rodada;
    v_ciclo := v_sit.ciclo;
  ELSE
    v_rodada := 1;
    SELECT coalesce(max(r.ciclo), 0) + 1 INTO v_ciclo FROM public.inventario_endereco_rodada r
     WHERE r.inventario_id = p_inventario_id AND r.endereco_id = v_end.id AND r.status = 'SUBSTITUIDO';
  END IF;

  INSERT INTO public.inventario_endereco_rodada (tenant_id, inventario_id, endereco_id, ciclo, rodada, operador_id)
  VALUES (v_tenant, p_inventario_id, v_end.id, v_ciclo, v_rodada, v_usuario)
  RETURNING id INTO v_id;

  IF v_inv.tipo_execucao = 'ATUALIZACAO' AND v_end.situacao IN ('LIVRE', 'OCUPADO') THEN
    UPDATE public.endereco SET situacao = 'BLOQUEADO_INVENTARIO' WHERE id = v_end.id;
  END IF;

  v_ret := jsonb_build_object('sucesso', true, 'codigo', 'ENDERECO_ABERTO',
    'mensagem', CASE WHEN v_rodada > 1 THEN format('Recontagem do endereço %s (%sª contagem). Leia os produtos.', v_rotulo, v_rodada)
                     ELSE format('Endereço %s aberto. Leia os produtos.', v_rotulo) END,
    'dados', jsonb_build_object('rodada_id', v_id, 'rodada', v_rodada, 'ciclo', v_ciclo, 'recontagem', v_rodada > 1,
                                'aberto_em', now(),
                                'endereco', jsonb_build_object('id', v_end.id, 'codigo', v_end.codigo_endereco, 'descricao', v_end.descricao)));
  RETURN v_ret;
EXCEPTION WHEN unique_violation THEN
  RETURN jsonb_build_object('sucesso', false, 'codigo', 'ENDERECO_EM_CONTAGEM',
    'mensagem', 'Este endereço acabou de ser aberto por outro operador. Escolha outro endereço.');
END $function$;
REVOKE ALL ON FUNCTION public._fn_inv_end_abrir_rodada(uuid, uuid, uuid, numeric) FROM PUBLIC, anon, authenticated;

-- ---------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.rpc_coletor_inventario_endereco_abrir(
  p_inventario_id uuid, p_endereco_codigo numeric, p_id_operacao uuid DEFAULT NULL)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public' AS $function$
DECLARE
  v_ctx jsonb; v_tenant uuid; v_usuario uuid; v_ret jsonb;
BEGIN
  v_ctx := public._fn_inventario_contexto(ARRAY['coletor.inventario:EXECUTE']);
  IF NOT (v_ctx->>'sucesso')::boolean THEN RETURN v_ctx; END IF;
  v_tenant := (v_ctx->>'tenant_id')::uuid;
  v_usuario := (v_ctx->>'usuario_id')::uuid;

  IF p_id_operacao IS NOT NULL THEN
    PERFORM pg_advisory_xact_lock(hashtextextended('inventario_operacao:' || p_id_operacao::text, 0));
    SELECT o.resultado INTO v_ret FROM public.inventario_operacao o
     WHERE o.tenant_id = v_tenant AND o.id_operacao = p_id_operacao;
    IF FOUND THEN RETURN v_ret || jsonb_build_object('reprocessado', true); END IF;
  END IF;

  v_ret := public._fn_inv_end_abrir_rodada(v_tenant, v_usuario, p_inventario_id, p_endereco_codigo);
  IF (v_ret->>'sucesso')::boolean AND v_ret->>'codigo' = 'ENDERECO_ABERTO' AND p_id_operacao IS NOT NULL THEN
    INSERT INTO public.inventario_operacao (tenant_id, id_operacao, origem, usuario_id, resultado)
    VALUES (v_tenant, p_id_operacao, 'endereco_abrir', v_usuario, v_ret);
  END IF;
  RETURN v_ret;
END $function$;

-- ---------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.rpc_coletor_inventario_endereco_parte(
  p_rodada_id uuid, p_ean text, p_quantidade numeric,
  p_lote text DEFAULT NULL, p_validade date DEFAULT NULL, p_fabricacao date DEFAULT NULL,
  p_id_operacao uuid DEFAULT NULL)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public' AS $function$
DECLARE
  v_ctx jsonb; v_tenant uuid; v_usuario uuid; v_rod record; v_inv record; v_emb record; v_parte record;
  v_ean text := btrim(coalesce(p_ean, ''));
BEGIN
  v_ctx := public._fn_inventario_contexto(ARRAY['coletor.inventario:EXECUTE']);
  IF NOT (v_ctx->>'sucesso')::boolean THEN RETURN v_ctx; END IF;
  v_tenant := (v_ctx->>'tenant_id')::uuid;
  v_usuario := (v_ctx->>'usuario_id')::uuid;

  IF p_id_operacao IS NOT NULL THEN
    PERFORM pg_advisory_xact_lock(hashtextextended('inventario_operacao:' || p_id_operacao::text, 0));
    SELECT * INTO v_parte FROM public.inventario_contagem_parte
     WHERE tenant_id = v_tenant AND id_operacao = p_id_operacao;
    IF FOUND THEN
      RETURN jsonb_build_object('sucesso', true, 'codigo', 'PARTE_REGISTRADA', 'reprocessado', true,
        'mensagem', 'Leitura já registrada.',
        'dados', jsonb_build_object('parte_id', v_parte.id, 'quantidade', v_parte.quantidade,
                                    'desfeita', v_parte.desfeita_em IS NOT NULL));
    END IF;
  END IF;

  SELECT * INTO v_rod FROM public.inventario_endereco_rodada WHERE id = p_rodada_id AND tenant_id = v_tenant FOR SHARE;
  IF NOT FOUND THEN
    RETURN jsonb_build_object('sucesso', false, 'codigo', 'RODADA_NAO_ENCONTRADA', 'mensagem', 'Endereço aberto não encontrado. Abra o endereço de novo.');
  END IF;
  IF v_rod.operador_id <> v_usuario THEN
    RETURN jsonb_build_object('sucesso', false, 'codigo', 'RODADA_DE_OUTRO_OPERADOR', 'mensagem', 'Este endereço está aberto com outro operador.');
  END IF;
  IF v_rod.status <> 'ABERTO' THEN
    RETURN jsonb_build_object('sucesso', false, 'codigo', 'RODADA_FECHADA',
      'mensagem', format('O endereço %s já foi fechado. A leitura não foi registrada.', public._fn_inv_end_rotulo(v_rod.endereco_id)));
  END IF;

  SELECT id, status, empresa_id INTO v_inv FROM public.inventario WHERE id = v_rod.inventario_id;
  IF v_inv.status NOT IN ('EM_CONTAGEM', 'AGUARDANDO_RECONTAGEM') THEN
    RETURN jsonb_build_object('sucesso', false, 'codigo', 'INVENTARIO_STATUS_INVALIDO',
      'mensagem', format('O inventário não está em contagem (status: %s). A leitura não foi registrada.', v_inv.status));
  END IF;

  IF p_quantidade IS NULL OR p_quantidade <= 0 THEN
    RETURN jsonb_build_object('sucesso', false, 'codigo', 'QUANTIDADE_INVALIDA', 'mensagem', 'Informe uma quantidade maior que zero.');
  END IF;

  SELECT pe.produto_id, pe.fator, pe.embalagem, p.sku, p.descricao INTO v_emb
    FROM public.produto_embalagem pe
    JOIN public.produto p ON p.id = pe.produto_id AND p.tenant_id = v_tenant AND p.empresa_id = v_inv.empresa_id AND p.ativo
   WHERE pe.tenant_id = v_tenant AND pe.ean = v_ean AND pe.ativo
   ORDER BY pe.fator
   LIMIT 1;
  IF NOT FOUND THEN
    RETURN jsonb_build_object('sucesso', false, 'codigo', 'EAN_NAO_ENCONTRADO',
      'mensagem', 'EAN não cadastrado, inativo ou de produto de outra empresa. Confira a etiqueta.');
  END IF;

  INSERT INTO public.inventario_contagem_parte (
    tenant_id, inventario_id, rodada_id, produto_id, ean, embalagem, fator, quantidade_informada, quantidade,
    lote, validade, fabricacao, usuario_id, id_operacao)
  VALUES (
    v_tenant, v_rod.inventario_id, p_rodada_id, v_emb.produto_id, v_ean, v_emb.embalagem, coalesce(v_emb.fator, 1),
    p_quantidade, p_quantidade * coalesce(v_emb.fator, 1),
    coalesce(nullif(btrim(coalesce(p_lote, '')), ''), ''), coalesce(p_validade, DATE '1900-01-01'),
    coalesce(p_fabricacao, DATE '1900-01-01'), v_usuario, p_id_operacao)
  RETURNING * INTO v_parte;

  RETURN jsonb_build_object('sucesso', true, 'codigo', 'PARTE_REGISTRADA', 'mensagem', 'Leitura registrada.',
    'dados', jsonb_build_object(
      'parte_id', v_parte.id,
      'produto', jsonb_build_object('id', v_emb.produto_id, 'sku', v_emb.sku, 'descricao', v_emb.descricao),
      'embalagem', v_emb.embalagem, 'fator', coalesce(v_emb.fator, 1),
      'quantidade_informada', v_parte.quantidade_informada, 'quantidade', v_parte.quantidade,
      'total_produto', (SELECT sum(p.quantidade) FROM public.inventario_contagem_parte p
                         WHERE p.rodada_id = p_rodada_id AND p.desfeita_em IS NULL AND p.produto_id = v_emb.produto_id),
      'partes_produto', (SELECT count(*) FROM public.inventario_contagem_parte p
                          WHERE p.rodada_id = p_rodada_id AND p.desfeita_em IS NULL AND p.produto_id = v_emb.produto_id),
      'total_partes', (SELECT count(*) FROM public.inventario_contagem_parte p
                        WHERE p.rodada_id = p_rodada_id AND p.desfeita_em IS NULL)));
END $function$;

-- ---------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.rpc_coletor_inventario_endereco_desfazer_parte(p_parte_id uuid)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public' AS $function$
DECLARE v_ctx jsonb; v_tenant uuid; v_usuario uuid; v_parte record; v_rod record;
BEGIN
  v_ctx := public._fn_inventario_contexto(ARRAY['coletor.inventario:EXECUTE']);
  IF NOT (v_ctx->>'sucesso')::boolean THEN RETURN v_ctx; END IF;
  v_tenant := (v_ctx->>'tenant_id')::uuid;
  v_usuario := (v_ctx->>'usuario_id')::uuid;

  SELECT * INTO v_parte FROM public.inventario_contagem_parte WHERE id = p_parte_id AND tenant_id = v_tenant FOR UPDATE;
  IF NOT FOUND THEN
    RETURN jsonb_build_object('sucesso', false, 'codigo', 'PARTE_NAO_ENCONTRADA', 'mensagem', 'Leitura não encontrada.');
  END IF;
  SELECT * INTO v_rod FROM public.inventario_endereco_rodada WHERE id = v_parte.rodada_id FOR SHARE;
  IF v_rod.operador_id <> v_usuario THEN
    RETURN jsonb_build_object('sucesso', false, 'codigo', 'RODADA_DE_OUTRO_OPERADOR', 'mensagem', 'Esta leitura é de outro operador.');
  END IF;
  IF v_rod.status <> 'ABERTO' THEN
    RETURN jsonb_build_object('sucesso', false, 'codigo', 'RODADA_FECHADA', 'mensagem', 'O endereço já foi fechado. A leitura não pode mais ser desfeita.');
  END IF;
  IF v_parte.desfeita_em IS NOT NULL THEN
    RETURN jsonb_build_object('sucesso', true, 'codigo', 'PARTE_DESFEITA', 'reprocessado', true, 'mensagem', 'Leitura já desfeita.');
  END IF;
  UPDATE public.inventario_contagem_parte SET desfeita_em = now(), desfeita_por = v_usuario WHERE id = p_parte_id;
  RETURN jsonb_build_object('sucesso', true, 'codigo', 'PARTE_DESFEITA', 'mensagem', 'Leitura desfeita.',
    'dados', jsonb_build_object('parte_id', p_parte_id,
      'total_produto', coalesce((SELECT sum(p.quantidade) FROM public.inventario_contagem_parte p
                                  WHERE p.rodada_id = v_parte.rodada_id AND p.desfeita_em IS NULL AND p.produto_id = v_parte.produto_id), 0)));
END $function$;

-- ---------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.rpc_coletor_inventario_endereco_resumo(p_rodada_id uuid)
RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path TO 'public' AS $function$
DECLARE v_ctx jsonb; v_tenant uuid; v_usuario uuid; v_rod record; v_prod jsonb;
BEGIN
  v_ctx := public._fn_inventario_contexto(ARRAY['coletor.inventario:EXECUTE']);
  IF NOT (v_ctx->>'sucesso')::boolean THEN RETURN v_ctx; END IF;
  v_tenant := (v_ctx->>'tenant_id')::uuid;
  v_usuario := (v_ctx->>'usuario_id')::uuid;

  SELECT r.*, e.codigo_endereco, e.descricao AS endereco_descricao INTO v_rod
    FROM public.inventario_endereco_rodada r JOIN public.endereco e ON e.id = r.endereco_id
   WHERE r.id = p_rodada_id AND r.tenant_id = v_tenant;
  IF NOT FOUND THEN
    RETURN jsonb_build_object('sucesso', false, 'codigo', 'RODADA_NAO_ENCONTRADA', 'mensagem', 'Endereço aberto não encontrado.');
  END IF;
  IF v_rod.operador_id <> v_usuario THEN
    RETURN jsonb_build_object('sucesso', false, 'codigo', 'RODADA_DE_OUTRO_OPERADOR', 'mensagem', 'Este endereço está aberto com outro operador.');
  END IF;

  SELECT coalesce(jsonb_agg(g ORDER BY g->>'sku', g->>'lote'), '[]'::jsonb) INTO v_prod FROM (
    SELECT jsonb_build_object(
             'produto_id', pr.id, 'sku', pr.sku, 'descricao', pr.descricao,
             'lote', nullif(p.lote, ''), 'validade', nullif(p.validade, DATE '1900-01-01'),
             'quantidade', sum(p.quantidade),
             'partes', jsonb_agg(jsonb_build_object('parte_id', p.id, 'embalagem', p.embalagem, 'fator', p.fator,
                                                    'quantidade_informada', p.quantidade_informada,
                                                    'quantidade', p.quantidade, 'criado_em', p.criado_em)
                                 ORDER BY p.criado_em)) AS g
      FROM public.inventario_contagem_parte p
      JOIN public.produto pr ON pr.id = p.produto_id
     WHERE p.rodada_id = p_rodada_id AND p.desfeita_em IS NULL
     GROUP BY pr.id, pr.sku, pr.descricao, p.lote, p.validade) q;

  RETURN jsonb_build_object('sucesso', true, 'codigo', 'OK', 'dados', jsonb_build_object(
    'rodada_id', v_rod.id, 'rodada', v_rod.rodada, 'status', v_rod.status, 'aberto_em', v_rod.aberto_em,
    'endereco', jsonb_build_object('id', v_rod.endereco_id, 'codigo', v_rod.codigo_endereco, 'descricao', v_rod.endereco_descricao),
    'produtos', v_prod,
    'total_produtos', jsonb_array_length(v_prod),
    'total_partes', (SELECT count(*) FROM public.inventario_contagem_parte p WHERE p.rodada_id = p_rodada_id AND p.desfeita_em IS NULL)));
END $function$;

-- ---------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.rpc_coletor_inventario_endereco_fechar(p_rodada_id uuid, p_id_operacao uuid DEFAULT NULL)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public' AS $function$
DECLARE v_ctx jsonb; v_tenant uuid; v_usuario uuid; v_rod record; v_inv record; v_r jsonb; v_ret jsonb; v_rotulo text;
BEGIN
  v_ctx := public._fn_inventario_contexto(ARRAY['coletor.inventario:EXECUTE']);
  IF NOT (v_ctx->>'sucesso')::boolean THEN RETURN v_ctx; END IF;
  v_tenant := (v_ctx->>'tenant_id')::uuid;
  v_usuario := (v_ctx->>'usuario_id')::uuid;

  IF p_id_operacao IS NOT NULL THEN
    PERFORM pg_advisory_xact_lock(hashtextextended('inventario_operacao:' || p_id_operacao::text, 0));
    SELECT o.resultado INTO v_ret FROM public.inventario_operacao o
     WHERE o.tenant_id = v_tenant AND o.id_operacao = p_id_operacao;
    IF FOUND THEN RETURN v_ret || jsonb_build_object('reprocessado', true); END IF;
  END IF;

  SELECT * INTO v_rod FROM public.inventario_endereco_rodada WHERE id = p_rodada_id AND tenant_id = v_tenant;
  IF NOT FOUND THEN
    RETURN jsonb_build_object('sucesso', false, 'codigo', 'RODADA_NAO_ENCONTRADA', 'mensagem', 'Endereço aberto não encontrado.');
  END IF;
  IF v_rod.operador_id <> v_usuario THEN
    RETURN jsonb_build_object('sucesso', false, 'codigo', 'RODADA_DE_OUTRO_OPERADOR', 'mensagem', 'Este endereço está aberto com outro operador.');
  END IF;
  v_rotulo := public._fn_inv_end_rotulo(v_rod.endereco_id);
  SELECT id, status INTO v_inv FROM public.inventario WHERE id = v_rod.inventario_id FOR SHARE;
  IF v_inv.status NOT IN ('EM_CONTAGEM', 'AGUARDANDO_RECONTAGEM') THEN
    RETURN jsonb_build_object('sucesso', false, 'codigo', 'INVENTARIO_STATUS_INVALIDO',
      'mensagem', format('O inventário não está em contagem (status: %s). O endereço continua aberto.', v_inv.status));
  END IF;

  v_r := public._fn_inv_end_fechar_rodada(v_tenant, p_rodada_id, v_usuario, 'OPERADOR');
  IF NOT (v_r->>'sucesso')::boolean THEN RETURN v_r; END IF;

  v_ret := jsonb_build_object('sucesso', true, 'codigo', 'ENDERECO_FECHADO',
    'mensagem', CASE v_r->>'situacao'
                  WHEN 'AGUARDANDO_RECONTAGEM' THEN format('Endereço %s fechado. Ele vai para recontagem por outro operador.', v_rotulo)
                  WHEN 'EM_APURACAO' THEN format('Endereço %s fechado. O supervisor vai conferir as diferenças.', v_rotulo)
                  ELSE format('Endereço %s fechado.', v_rotulo) END,
    'dados', jsonb_build_object('situacao', v_r->>'situacao', 'rodada', (v_r->>'rodada')::integer,
                                'proxima_rodada', (v_r->>'proxima_rodada')::integer,
                                'itens', (v_r->'resumo'->>'itens')::integer,
                                'partes', (v_r->'resumo'->>'partes')::integer));
  IF p_id_operacao IS NOT NULL THEN
    INSERT INTO public.inventario_operacao (tenant_id, id_operacao, origem, usuario_id, resultado)
    VALUES (v_tenant, p_id_operacao, 'endereco_fechar', v_usuario, v_ret);
  END IF;
  RETURN v_ret;
END $function$;

-- ---------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.rpc_inventario_encerrar_contagem(p_inventario_id uuid, p_motivo text DEFAULT NULL)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public' AS $function$
DECLARE v_ctx jsonb; v_tenant uuid; v_usuario uuid; v_inv record; v_abertos jsonb; v_qtd integer; v_totais jsonb;
BEGIN
  v_ctx := public._fn_inventario_contexto_acao('encerrar_contagem');
  IF NOT (v_ctx->>'sucesso')::boolean THEN RETURN v_ctx; END IF;
  v_tenant := (v_ctx->>'tenant_id')::uuid;
  v_usuario := (v_ctx->>'usuario_id')::uuid;

  SELECT * INTO v_inv FROM public.inventario WHERE id = p_inventario_id AND tenant_id = v_tenant FOR UPDATE;
  IF NOT FOUND THEN
    RETURN jsonb_build_object('sucesso', false, 'codigo', 'INVENTARIO_NAO_ENCONTRADO', 'mensagem', 'Inventário não encontrado.');
  END IF;
  IF v_inv.modalidade_apuracao IS NULL THEN
    RETURN jsonb_build_object('sucesso', false, 'codigo', 'CONTAGEM_LIVRE',
      'mensagem', 'Este inventário usa a contagem livre. Para fechar, use Finalizar no painel web.');
  END IF;
  IF v_inv.status NOT IN ('EM_CONTAGEM', 'AGUARDANDO_RECONTAGEM') THEN
    RETURN jsonb_build_object('sucesso', false, 'codigo', 'ACAO_INVALIDA_PARA_STATUS',
      'mensagem', format('Só dá para encerrar a contagem de inventário em contagem. Status atual: %s.', v_inv.status));
  END IF;

  SELECT count(*)::integer,
         coalesce(jsonb_agg(jsonb_build_object('endereco', public._fn_inv_end_rotulo(r.endereco_id),
                                               'operador', u.nome, 'aberto_em', r.aberto_em) ORDER BY r.aberto_em)
                  FILTER (WHERE r.rn <= 20), '[]'::jsonb)
    INTO v_qtd, v_abertos
    FROM (SELECT r0.*, row_number() OVER (ORDER BY r0.aberto_em) AS rn
            FROM public.inventario_endereco_rodada r0
           WHERE r0.inventario_id = p_inventario_id AND r0.status = 'ABERTO') r
    LEFT JOIN public.usuario u ON u.id = r.operador_id;
  IF v_qtd > 0 THEN
    RETURN jsonb_build_object('sucesso', false, 'codigo', 'ENDERECOS_ABERTOS',
      'mensagem', format('%s endereço(s) ainda estão abertos. Os operadores precisam fechar, ou o supervisor fecha ou descarta pelo painel web.', v_qtd),
      'dados', jsonb_build_object('total', v_qtd, 'enderecos', v_abertos));
  END IF;

  SELECT jsonb_build_object(
           'aguardando_recontagem', count(*) FILTER (WHERE s.situacao = 'AGUARDANDO_RECONTAGEM'),
           'em_apuracao', count(*) FILTER (WHERE s.situacao = 'EM_APURACAO'),
           'concluidos', count(*) FILTER (WHERE s.situacao = 'CONCLUIDO'))
    INTO v_totais FROM public._fn_inv_end_enderecos(v_tenant, p_inventario_id) s;

  PERFORM set_config('logitrack.inventario_motivo', btrim(coalesce(p_motivo, '')), true);
  PERFORM set_config('logitrack.inventario_origem', 'encerrar_contagem', true);
  PERFORM set_config('logitrack.inventario_dados', v_totais::text, true);
  UPDATE public.inventario
     SET status = 'EM_APURACAO', contagem_encerrada_em = now(), contagem_encerrada_por = v_usuario,
         updated_at = now(), updated_by = v_usuario
   WHERE id = p_inventario_id;
  PERFORM set_config('logitrack.inventario_dados', '', true);

  RETURN jsonb_build_object('sucesso', true, 'codigo', 'CONTAGEM_ENCERRADA',
    'mensagem', 'Contagem encerrada. O inventário está em apuração com o supervisor.',
    'dados', v_totais);
END $function$;

DO $$
DECLARE f text;
BEGIN
  FOREACH f IN ARRAY ARRAY[
    'public.rpc_coletor_inventario_enderecos_situacao(uuid)',
    'public.rpc_coletor_inventario_endereco_abrir(uuid,numeric,uuid)',
    'public.rpc_coletor_inventario_endereco_parte(uuid,text,numeric,text,date,date,uuid)',
    'public.rpc_coletor_inventario_endereco_desfazer_parte(uuid)',
    'public.rpc_coletor_inventario_endereco_resumo(uuid)',
    'public.rpc_coletor_inventario_endereco_fechar(uuid,uuid)',
    'public.rpc_inventario_encerrar_contagem(uuid,text)'] LOOP
    EXECUTE format('REVOKE ALL ON FUNCTION %s FROM PUBLIC, anon', f);
    EXECUTE format('GRANT EXECUTE ON FUNCTION %s TO authenticated, service_role', f);
  END LOOP;
END $$;
