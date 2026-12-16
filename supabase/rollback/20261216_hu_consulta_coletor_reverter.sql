-- Reversão de 20261216213000_hu_consulta_coletor_situacao.sql (Consulta de HU no coletor, 16/12/2026).
-- Volta rpc_coletor_hu_consulta à definição de produção anterior (lida em 16/12/2026) e remove a leitura do endereço pela etiqueta.
-- Rode antes de voltar o frontend: a tela nova lê situacao/conteudo/eventos/acoes; a antiga ignora esses campos.
BEGIN;
DROP FUNCTION IF EXISTS public.rpc_coletor_hu_verificar_local_lido(uuid, text);
CREATE OR REPLACE FUNCTION public.rpc_coletor_hu_consulta(p_codigo_hu text)
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
DECLARE v_ctx jsonb; v_tenant uuid; v_b record;
BEGIN
  v_ctx := public._fn_hu_contexto(ARRAY['coletor.consulta:READ','coletor.consulta:EXECUTE','coletor.armazenagem:EXECUTE',
                                        'coletor.inventario:EXECUTE','coletor.recebimento:EXECUTE','web.atividades.hus:READ']);
  IF NOT (v_ctx->>'sucesso')::boolean THEN RETURN v_ctx; END IF;
  v_tenant := (v_ctx->>'tenant_id')::uuid;
  SELECT b.* INTO v_b FROM public._fn_hus_base(v_tenant, NULL) b WHERE b.codigo_hu = public._fn_hu_normalizar_codigo(p_codigo_hu);
  IF NOT FOUND THEN
    RETURN jsonb_build_object('sucesso', false, 'codigo', 'NAO_ENCONTRADO', 'mensagem', 'HU não encontrada: ' || COALESCE(p_codigo_hu, ''));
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
      WHERE x.hu_id = v_b.id AND x.evento = 'VERIFICADA' ORDER BY x.created_at DESC LIMIT 1)));
END $function$;
REVOKE ALL ON FUNCTION public.rpc_coletor_hu_consulta(text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.rpc_coletor_hu_consulta(text) TO authenticated, service_role;
COMMIT;
