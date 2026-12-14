-- Leituras da armazenagem pelo banco (plano de 11/12/2026) · parte 3: RPCs da tela Armazenar.
-- Tenant e usuário vêm da sessão (_fn_hu_contexto, coletor.armazenagem EXECUTE ou READ); respostas
-- {sucesso, codigo, mensagem, dados}. Os códigos de erro já têm título no errorMapper.

-- Recusa de sessão/permissão com a frase da armazenagem (a função comum fala em "ação na HU").
CREATE OR REPLACE FUNCTION public._fn_armz_coletor_recusa_contexto(p_ctx jsonb)
RETURNS jsonb
LANGUAGE sql
IMMUTABLE
SET search_path TO 'public'
AS $function$
  SELECT p_ctx || CASE WHEN p_ctx->>'codigo' = 'SEM_PERMISSAO'
    THEN jsonb_build_object('mensagem', 'Seu perfil não tem permissão para a armazenagem no coletor. Fale com o supervisor.')
    ELSE '{}'::jsonb END;
$function$;
REVOKE ALL ON FUNCTION public._fn_armz_coletor_recusa_contexto(jsonb) FROM PUBLIC, anon, authenticated;

-- Endereço lido na tela Armazenar (só leitura). Recusa endereço de outro armazém na hora (antes a tela aceitava
-- qualquer endereço do tenant e só o finalizar recusava).
CREATE OR REPLACE FUNCTION public.rpc_coletor_armz_ler_endereco(
  p_codigo text, p_tarefa_id uuid, p_destino_tipo text DEFAULT NULL, p_origem_cancelamento_id uuid DEFAULT NULL)
RETURNS jsonb
LANGUAGE plpgsql
STABLE SECURITY DEFINER
SET search_path TO 'public'
AS $function$
DECLARE
  v_ctx jsonb; v_tenant uuid; v_armazem uuid; v_codigo numeric; v_end record; v_aviso text;
BEGIN
  v_ctx := public._fn_hu_contexto(ARRAY['coletor.armazenagem:EXECUTE', 'coletor.armazenagem:READ']);
  IF NOT (v_ctx->>'sucesso')::boolean THEN RETURN public._fn_armz_coletor_recusa_contexto(v_ctx); END IF;
  v_tenant := (v_ctx->>'tenant_id')::uuid;

  SELECT t.armazem_id INTO v_armazem FROM public.tarefa t WHERE t.id = p_tarefa_id AND t.tenant_id = v_tenant;
  IF NOT FOUND THEN
    RETURN jsonb_build_object('sucesso', false, 'codigo', 'TAREFA_NAO_ENCONTRADA',
      'mensagem', 'Tarefa de armazenagem não encontrada. Volte à lista e escolha o item de novo.');
  END IF;

  IF trim(coalesce(p_codigo, '')) !~ '^[0-9]+$' THEN
    RETURN jsonb_build_object('sucesso', false, 'codigo', 'ENDERECO_NAO_ENCONTRADO',
      'mensagem', format('Nenhum endereço com o código %s.', coalesce(p_codigo, '')));
  END IF;
  v_codigo := trim(p_codigo)::numeric;

  SELECT e.id, e.descricao, e.tipo_endereco::text AS tipo, e.situacao::text AS situacao, e.armazem_id,
         coalesce(e.ativo, true) AS ativo, e.codigo_endereco
    INTO v_end
    FROM public.endereco e
   WHERE e.tenant_id = v_tenant AND e.codigo_endereco = v_codigo
   ORDER BY (e.armazem_id = v_armazem) DESC
   LIMIT 1;
  IF NOT FOUND THEN
    RETURN jsonb_build_object('sucesso', false, 'codigo', 'ENDERECO_NAO_ENCONTRADO',
      'mensagem', format('Nenhum endereço com o código %s.', p_codigo));
  END IF;
  IF v_end.armazem_id IS DISTINCT FROM v_armazem THEN
    RETURN jsonb_build_object('sucesso', false, 'codigo', 'ENDERECO_OUTRO_ARMAZEM',
      'mensagem', format('O endereço %s é de outro armazém.', v_end.descricao));
  END IF;
  IF p_origem_cancelamento_id IS NOT NULL AND v_end.id = p_origem_cancelamento_id THEN
    RETURN jsonb_build_object('sucesso', false, 'codigo', 'DESTINO_IGUAL_ORIGEM',
      'mensagem', format('O endereço %s é o endereço de cancelamento.', v_end.descricao));
  END IF;
  IF NOT v_end.ativo OR v_end.situacao NOT IN ('LIVRE', 'OCUPADO') THEN
    RETURN jsonb_build_object('sucesso', false, 'codigo', 'ENDERECO_BLOQUEADO',
      'mensagem', format('O endereço %s está %s.', v_end.descricao,
                         CASE WHEN NOT v_end.ativo THEN 'inativo' ELSE lower(replace(v_end.situacao, '_', ' ')) END));
  END IF;

  IF p_destino_tipo IN ('PICKING', 'PULMAO') AND v_end.tipo IS DISTINCT FROM p_destino_tipo THEN
    v_aviso := 'TIPO_DIFERENTE';
  END IF;

  RETURN jsonb_build_object('sucesso', true, 'codigo', 'OK', 'dados', jsonb_build_object(
    'endereco', jsonb_build_object('id', v_end.id, 'descricao', v_end.descricao, 'tipo', v_end.tipo,
                                   'situacao', v_end.situacao, 'codigo', v_end.codigo_endereco),
    'aviso', v_aviso));
END $function$;

-- Documento cancelado (só leitura): olha todas as NFs do movimento da tarefa (antes só a primeira).
CREATE OR REPLACE FUNCTION public.rpc_coletor_armz_documento_cancelado(p_tarefa_id uuid)
RETURNS jsonb
LANGUAGE plpgsql
STABLE SECURITY DEFINER
SET search_path TO 'public'
AS $function$
DECLARE v_ctx jsonb; v_tenant uuid; v_mov uuid; v_doc record;
BEGIN
  v_ctx := public._fn_hu_contexto(ARRAY['coletor.armazenagem:EXECUTE', 'coletor.armazenagem:READ']);
  IF NOT (v_ctx->>'sucesso')::boolean THEN RETURN public._fn_armz_coletor_recusa_contexto(v_ctx); END IF;
  v_tenant := (v_ctx->>'tenant_id')::uuid;

  SELECT mei.movimento_entrada_id INTO v_mov
    FROM public.tarefa t
    JOIN public.movimento_entrada_item mei ON mei.id = t.id_documento_origem AND mei.tenant_id = t.tenant_id
   WHERE t.id = p_tarefa_id AND t.tenant_id = v_tenant;

  IF v_mov IS NOT NULL THEN
    SELECT de.id, de.numero_nota, de.cancelamento_motivo, de.cancelamento_origem
      INTO v_doc
      FROM public.movimento_entrada_documento med
      JOIN public.documento_entrada de ON de.id = med.documento_entrada_id AND de.tenant_id = med.tenant_id
     WHERE med.movimento_entrada_id = v_mov AND med.tenant_id = v_tenant AND de.status IN (8, 9)
     ORDER BY de.cancelamento_solicitado_em DESC NULLS LAST
     LIMIT 1;
  END IF;

  RETURN jsonb_build_object('sucesso', true, 'codigo', 'OK', 'dados', jsonb_build_object(
    'cancelado', v_doc.id IS NOT NULL,
    'documento_entrada_id', v_doc.id,
    'numero_nf', v_doc.numero_nota,
    'motivo', coalesce(v_doc.cancelamento_motivo, CASE WHEN v_doc.id IS NOT NULL THEN 'Cancelamento solicitado' END),
    'origem', coalesce(v_doc.cancelamento_origem, CASE WHEN v_doc.id IS NOT NULL THEN 'ERP' END)));
END $function$;

-- Registro da sugestão de destino depois de armazenar. Repetir a mesma operação não duplica.
CREATE OR REPLACE FUNCTION public.rpc_coletor_armz_registrar_sugestao(
  p_tarefa_id uuid, p_endereco_escolhido_id uuid, p_endereco_recomendado_id uuid DEFAULT NULL,
  p_endereco_destino_id uuid DEFAULT NULL, p_motivo text DEFAULT NULL, p_quantidade numeric DEFAULT 0,
  p_lote text DEFAULT NULL, p_id_operacao uuid DEFAULT NULL)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public'
AS $function$
DECLARE v_ctx jsonb; v_tenant uuid; v_usuario uuid; v_t record; v_id uuid;
BEGIN
  v_ctx := public._fn_hu_contexto(ARRAY['coletor.armazenagem:EXECUTE']);
  IF NOT (v_ctx->>'sucesso')::boolean THEN RETURN public._fn_armz_coletor_recusa_contexto(v_ctx); END IF;
  v_tenant := (v_ctx->>'tenant_id')::uuid; v_usuario := (v_ctx->>'usuario_id')::uuid;

  SELECT t.empresa_id, t.armazem_id, t.produto_id INTO v_t
    FROM public.tarefa t WHERE t.id = p_tarefa_id AND t.tenant_id = v_tenant;
  IF NOT FOUND THEN
    RETURN jsonb_build_object('sucesso', false, 'codigo', 'TAREFA_NAO_ENCONTRADA', 'mensagem', 'Tarefa de armazenagem não encontrada.');
  END IF;
  IF NOT EXISTS (SELECT 1 FROM public.endereco e WHERE e.id = p_endereco_escolhido_id AND e.tenant_id = v_tenant) THEN
    RETURN jsonb_build_object('sucesso', false, 'codigo', 'ENDERECO_NAO_ENCONTRADO', 'mensagem', 'Endereço escolhido não encontrado.');
  END IF;

  INSERT INTO public.log_sugestao_armazenagem (
    tenant_id, empresa_id, armazem_id, produto_id, endereco_sugerido_id, endereco_escolhido_id, score,
    tipo_sugestao, motivo_sugestao, aceita, lote, quantidade, usuario_id, tarefa_id, operacao_id)
  VALUES (
    v_tenant, v_t.empresa_id, v_t.armazem_id, v_t.produto_id,
    coalesce(p_endereco_recomendado_id, p_endereco_destino_id, p_endereco_escolhido_id), p_endereco_escolhido_id, 0,
    'RECOMENDACAO_DESTINO', coalesce(nullif(trim(p_motivo), ''), 'SEM_RECOMENDACAO'),
    CASE WHEN p_endereco_recomendado_id IS NULL THEN NULL ELSE p_endereco_escolhido_id = p_endereco_recomendado_id END,
    nullif(trim(coalesce(p_lote, '')), ''), coalesce(p_quantidade, 0), v_usuario, p_tarefa_id, p_id_operacao)
  ON CONFLICT (tenant_id, operacao_id) WHERE operacao_id IS NOT NULL DO NOTHING
  RETURNING id INTO v_id;

  RETURN jsonb_build_object('sucesso', true, 'codigo', CASE WHEN v_id IS NULL THEN 'JA_REGISTRADO' ELSE 'OK' END,
    'dados', jsonb_build_object('id', v_id));
END $function$;

REVOKE ALL ON FUNCTION public.rpc_coletor_armz_ler_endereco(text, uuid, text, uuid) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.rpc_coletor_armz_documento_cancelado(uuid) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.rpc_coletor_armz_registrar_sugestao(uuid, uuid, uuid, uuid, text, numeric, text, uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.rpc_coletor_armz_ler_endereco(text, uuid, text, uuid) TO authenticated;
GRANT EXECUTE ON FUNCTION public.rpc_coletor_armz_documento_cancelado(uuid) TO authenticated;
GRANT EXECUTE ON FUNCTION public.rpc_coletor_armz_registrar_sugestao(uuid, uuid, uuid, uuid, text, numeric, text, uuid) TO authenticated;
