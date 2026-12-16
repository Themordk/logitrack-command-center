-- 20261216213000 · Consulta de HU no coletor: situação, conteúdo agrupado, histórico e verificação pelo endereço lido
-- Pedido do dono (16/12/2026, análise da tela Consulta HU). Detalhes em supabase/deploy/hu_consulta/README.md.
--
-- rpc_coletor_hu_consulta continua devolvendo hu, itens, estoque e ultima_verificacao (tela atual de produção) e
-- passa a devolver também:
--   situacao  · encerrada, tipo do encerramento (ESVAZIADA_NO_PICKING quando o abastecimento levou a HU inteira ao
--               picking; DESCARTADA, DESMONTADA ou EXPEDIDA), onde está agora, desde quando, último endereço,
--               local, data, usuário e motivo do encerramento
--   conteudo  · uma linha por SKU + lote + validade, com fator de caixa; do estoque quando a HU está armazenada,
--               senão dos itens conferidos (numa HU encerrada: o que havia ao encerrar)
--   eventos   · os 6 últimos, com endereço, quantidade e usuário (DESCARTADA no picking vira ESVAZIADA_NO_PICKING)
--   acoes     · verificar_local + motivo quando não pode (HU encerrada)
-- rpc_coletor_hu_verificar_local_lido: lê o endereço pelo código da etiqueta ou pela descrição, recusa HU encerrada
-- (HU_ENCERRADA) e registra pela mesma rpc_coletor_hu_verificar_local de antes, que não muda.

CREATE OR REPLACE FUNCTION public.rpc_coletor_hu_consulta(p_codigo_hu text)
RETURNS jsonb
LANGUAGE plpgsql
STABLE SECURITY DEFINER
SET search_path TO 'public'
AS $function$
DECLARE
  v_ctx jsonb; v_tenant uuid; v_b record;
  v_encerrada boolean; v_tipo text; v_local text; v_ult_end text; v_ult_em timestamptz;
  v_enc_em timestamptz; v_enc_dados jsonb; v_enc_obs text; v_enc_usuario text; v_enc_motivo text;
  v_atual text; v_desde timestamptz; v_conteudo jsonb; v_origem text;
BEGIN
  v_ctx := public._fn_hu_contexto(ARRAY['coletor.consulta:READ','coletor.consulta:EXECUTE','coletor.armazenagem:EXECUTE',
                                        'coletor.inventario:EXECUTE','coletor.recebimento:EXECUTE','web.atividades.hus:READ']);
  IF NOT (v_ctx->>'sucesso')::boolean THEN RETURN v_ctx; END IF;
  v_tenant := (v_ctx->>'tenant_id')::uuid;
  SELECT b.* INTO v_b FROM public._fn_hus_base(v_tenant, NULL) b WHERE b.codigo_hu = public._fn_hu_normalizar_codigo(p_codigo_hu);
  IF NOT FOUND THEN
    RETURN jsonb_build_object('sucesso', false, 'codigo', 'NAO_ENCONTRADO', 'mensagem', 'HU não encontrada: ' || COALESCE(p_codigo_hu, ''));
  END IF;

  v_encerrada := v_b.status IN ('EXPEDIDA', 'DESCARTADA', 'DESMONTADA');

  -- Último endereço em que a HU ficou (armazenada ou movida)
  SELECT x.dados->>'endereco', x.created_at INTO v_ult_end, v_ult_em
    FROM public.hu_evento x
   WHERE x.hu_id = v_b.id AND x.tenant_id = v_tenant AND x.evento IN ('ARMAZENADA', 'MOVIDA') AND x.dados ? 'endereco'
   ORDER BY x.created_at DESC LIMIT 1;

  IF v_encerrada THEN
    SELECT x.created_at, x.dados, x.observacao, u.nome, m.descricao
      INTO v_enc_em, v_enc_dados, v_enc_obs, v_enc_usuario, v_enc_motivo
      FROM public.hu_evento x
      LEFT JOIN public.usuario u ON u.id = x.usuario_id
      LEFT JOIN public.motivo_ocorrencia m ON m.id = x.motivo_ocorrencia_id
     WHERE x.hu_id = v_b.id AND x.tenant_id = v_tenant AND x.evento = v_b.status
     ORDER BY x.created_at DESC LIMIT 1;
    v_tipo := CASE WHEN v_b.status = 'DESCARTADA' AND COALESCE(v_enc_dados ? 'picking', false) THEN 'ESVAZIADA_NO_PICKING' ELSE v_b.status END;
    v_local := COALESCE(v_enc_dados->>'picking', v_enc_dados->>'endereco');
  ELSE
    -- Onde está agora: o único endereço com saldo da HU; sem saldo, o endereço do cadastro só se estiver armazenada
    SELECT CASE WHEN count(DISTINCT eg.endereco_id) = 1 THEN min(e.descricao) END INTO v_atual
      FROM public.estoque_geral eg JOIN public.endereco e ON e.id = eg.endereco_id
     WHERE eg.hu_id = v_b.id AND eg.tenant_id = v_tenant AND eg.quantidade_total > 0;
    IF v_atual IS NULL AND v_b.status IN ('ARMAZENADA', 'EM_TRANSITO') AND v_b.estoque_enderecos = 0 THEN
      v_atual := v_b.endereco;
    END IF;
    v_desde := CASE WHEN v_atual IS NOT NULL AND v_ult_end = v_atual THEN v_ult_em END;
  END IF;

  -- Conteúdo: estoque quando há saldo com a HU; senão os itens conferidos. Uma linha por SKU + lote + validade.
  IF EXISTS (SELECT 1 FROM public.estoque_geral eg WHERE eg.hu_id = v_b.id AND eg.tenant_id = v_tenant AND eg.quantidade_total > 0) THEN
    v_origem := 'ESTOQUE';
    SELECT COALESCE(jsonb_agg(l ORDER BY l->>'descricao', l->>'lote', l->>'validade'), '[]'::jsonb) INTO v_conteudo FROM (
      SELECT jsonb_build_object('sku', p.sku, 'descricao', p.descricao, 'lote', nullif(btrim(eg.lote), ''),
               'validade', CASE WHEN eg.data_validade = DATE '1900-01-01' THEN NULL ELSE eg.data_validade END,
               'quantidade', sum(eg.quantidade_total), 'fator_caixa', COALESCE(p.fator_caixa, 1)) AS l
        FROM public.estoque_geral eg JOIN public.produto p ON p.id = eg.produto_id
       WHERE eg.hu_id = v_b.id AND eg.tenant_id = v_tenant AND eg.quantidade_total > 0
       GROUP BY p.id, p.sku, p.descricao, p.fator_caixa, nullif(btrim(eg.lote), ''), eg.data_validade) x;
  ELSE
    v_origem := 'ITENS';
    SELECT COALESCE(jsonb_agg(l ORDER BY l->>'descricao', l->>'lote', l->>'validade'), '[]'::jsonb) INTO v_conteudo FROM (
      SELECT jsonb_build_object('sku', p.sku, 'descricao', p.descricao, 'lote', nullif(btrim(hi.lote), ''),
               'validade', CASE WHEN hi.data_validade = DATE '1900-01-01' THEN NULL ELSE hi.data_validade END,
               'quantidade', sum(hi.quantidade), 'fator_caixa', COALESCE(p.fator_caixa, 1)) AS l
        FROM public.hu_item hi JOIN public.produto p ON p.id = hi.produto_id
       WHERE hi.hu_id = v_b.id
       GROUP BY p.id, p.sku, p.descricao, p.fator_caixa, nullif(btrim(hi.lote), ''), hi.data_validade
      HAVING sum(hi.quantidade) > 0) x;
  END IF;

  RETURN jsonb_build_object('sucesso', true, 'codigo', 'OK', 'dados', jsonb_build_object(
    'hu', to_jsonb(v_b),
    'itens', COALESCE((
      SELECT jsonb_agg(jsonb_build_object('sku', p.sku, 'descricao', p.descricao, 'quantidade', hi.quantidade,
               'lote', nullif(hi.lote, ''),
               'validade', CASE WHEN hi.data_validade = DATE '1900-01-01' THEN NULL ELSE hi.data_validade END) ORDER BY p.descricao)
      FROM public.hu_item hi JOIN public.produto p ON p.id = hi.produto_id WHERE hi.hu_id = v_b.id), '[]'::jsonb),
    'estoque', COALESCE((
      SELECT jsonb_agg(jsonb_build_object('endereco', e.descricao, 'sku', p.sku, 'descricao', p.descricao,
               'lote', nullif(eg.lote, ''), 'quantidade', eg.quantidade_total) ORDER BY e.descricao, p.descricao)
      FROM public.estoque_geral eg JOIN public.produto p ON p.id = eg.produto_id
      LEFT JOIN public.endereco e ON e.id = eg.endereco_id
      WHERE eg.hu_id = v_b.id AND eg.tenant_id = v_tenant AND eg.quantidade_total > 0), '[]'::jsonb),
    'ultima_verificacao', (
      SELECT jsonb_build_object('created_at', x.created_at, 'usuario', u.nome, 'endereco', x.dados->>'endereco',
                                'confere', (x.dados->>'confere')::boolean)
      FROM public.hu_evento x LEFT JOIN public.usuario u ON u.id = x.usuario_id
      WHERE x.hu_id = v_b.id AND x.evento = 'VERIFICADA' ORDER BY x.created_at DESC LIMIT 1),
    'situacao', jsonb_build_object(
      'encerrada', v_encerrada,
      'tipo', v_tipo,
      'endereco_atual', v_atual,
      'desde', v_desde,
      'ultimo_endereco', CASE WHEN v_encerrada THEN v_ult_end END,
      'encerrada_em', v_enc_em,
      'encerrada_por', v_enc_usuario,
      'local_encerramento', v_local,
      'motivo', COALESCE(v_enc_motivo, CASE WHEN v_tipo = 'ESVAZIADA_NO_PICKING' THEN NULL ELSE v_enc_obs END)),
    'conteudo', jsonb_build_object('origem', v_origem, 'linhas', v_conteudo),
    'eventos', COALESCE((
      SELECT jsonb_agg(ev ORDER BY (ev->>'em')::timestamptz DESC) FROM (
        SELECT jsonb_build_object(
                 'evento', CASE WHEN x.evento = 'DESCARTADA' AND x.dados ? 'picking' THEN 'ESVAZIADA_NO_PICKING' ELSE x.evento END,
                 'em', x.created_at,
                 'usuario', u.nome,
                 'endereco', COALESCE(x.dados->>'picking', x.dados->>'endereco'),
                 'quantidade', CASE WHEN x.evento IN ('ITEM_ADICIONADO', 'ITEM_REMOVIDO', 'DESCARTADA', 'DESMONTADA')
                                    THEN (x.dados->>'quantidade')::numeric END,
                 'confere', CASE WHEN x.evento = 'VERIFICADA' THEN (x.dados->>'confere')::boolean END) AS ev
          FROM public.hu_evento x LEFT JOIN public.usuario u ON u.id = x.usuario_id
         WHERE x.hu_id = v_b.id AND x.tenant_id = v_tenant AND x.evento <> 'IMPRESSA'
         ORDER BY x.created_at DESC LIMIT 6) s), '[]'::jsonb),
    'acoes', jsonb_build_object(
      'verificar_local', NOT v_encerrada,
      'verificar_local_motivo', CASE WHEN v_encerrada THEN 'A HU foi encerrada e não existe mais no armazém.' END)));
END $function$;

CREATE OR REPLACE FUNCTION public.rpc_coletor_hu_verificar_local_lido(p_hu_id uuid, p_endereco text)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public'
AS $function$
DECLARE
  v_ctx jsonb; v_tenant uuid; v_hu record; v_end record; v_lido text := upper(btrim(COALESCE(p_endereco, '')));
BEGIN
  v_ctx := public._fn_hu_contexto(ARRAY['coletor.consulta:EXECUTE','coletor.inventario:EXECUTE','coletor.armazenagem:EXECUTE','web.atividades.hus:UPDATE']);
  IF NOT (v_ctx->>'sucesso')::boolean THEN RETURN v_ctx; END IF;
  v_tenant := (v_ctx->>'tenant_id')::uuid;

  SELECT h.id, h.codigo_hu, h.status::text AS status, h.armazem_id INTO v_hu
    FROM public.hu h WHERE h.id = p_hu_id AND h.tenant_id = v_tenant AND h.id <> public.hu_padrao();
  IF NOT FOUND THEN RETURN jsonb_build_object('sucesso', false, 'codigo', 'NAO_ENCONTRADO', 'mensagem', 'HU não encontrada.'); END IF;
  IF v_hu.status IN ('EXPEDIDA', 'DESCARTADA', 'DESMONTADA') THEN
    RETURN jsonb_build_object('sucesso', false, 'codigo', 'HU_ENCERRADA',
      'mensagem', format('A HU %s foi encerrada e não existe mais no armazém. Não há local para verificar.', v_hu.codigo_hu));
  END IF;
  IF v_lido = '' THEN
    RETURN jsonb_build_object('sucesso', false, 'codigo', 'ENDERECO_NAO_ENCONTRADO', 'mensagem', 'Leia a etiqueta do endereço.');
  END IF;

  -- Código numérico da etiqueta ou descrição do endereço (R01-P02-N03-A04); prefere o armazém da HU
  SELECT e.id, e.descricao INTO v_end
    FROM public.endereco e
   WHERE e.tenant_id = v_tenant
     AND ((v_lido ~ '^[0-9]+$' AND e.codigo_endereco = v_lido::numeric) OR e.descricao = v_lido)
   ORDER BY (e.armazem_id = v_hu.armazem_id) DESC
   LIMIT 1;
  IF NOT FOUND THEN
    RETURN jsonb_build_object('sucesso', false, 'codigo', 'ENDERECO_NAO_ENCONTRADO',
      'mensagem', format('Nenhum endereço com o código %s.', btrim(p_endereco)));
  END IF;

  RETURN public.rpc_coletor_hu_verificar_local(v_hu.id, v_end.id);
END $function$;

COMMENT ON FUNCTION public.rpc_coletor_hu_verificar_local_lido(uuid, text) IS
  'Coletor › Consulta HU (16/12/2026): verifica o local da HU pelo endereço lido (código da etiqueta ou descrição); recusa HU encerrada.';

REVOKE ALL ON FUNCTION public.rpc_coletor_hu_verificar_local_lido(uuid, text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.rpc_coletor_hu_verificar_local_lido(uuid, text) TO authenticated, service_role;
