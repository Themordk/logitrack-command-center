-- =====================================================================
-- 2026-11-29 · Inventário · Onda 1 (4/4) · Resolver divergência (ponto 5)
--
-- Antes: com três contagens diferentes a tarefa ficava DIVERGENTE, o estoque
-- não era ajustado e não havia como resolver; o inventário finalizava assim mesmo.
-- Agora: o supervisor informa a quantidade final e o motivo.
--   • grava uma execução (contagem = 4) e conclui a tarefa com essa quantidade;
--   • no inventário de ATUALIZAÇÃO o ajuste de estoque (tipo 6) é feito pelo
--     caminho de sempre (processar_movimento_estoque), contra o saldo atual;
--     no de AUDITORIA nada muda no estoque;
--   • registra DIVERGENCIA_RESOLVIDA em inventario_evento, com as três contagens;
--   • se era a última pendência, o inventário finaliza.
-- Permissão: web.atividades.inventario:UPDATE (a Onda 2 cria a permissão própria
-- de supervisão de inventário).
-- Reversão: supabase/deploy/inventario_onda1/99_reversao.sql
-- =====================================================================

CREATE OR REPLACE FUNCTION public.rpc_inventario_resolver_divergencia(p_tarefa_id uuid, p_quantidade numeric, p_motivo text)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public' AS $function$
DECLARE
  v_ctx jsonb; v_tenant uuid; v_usuario uuid; v_t record; v_inv record; v_ult record;
  v_exec uuid; v_finalizou boolean; v_ajuste numeric; v_motivo text := btrim(coalesce(p_motivo, ''));
BEGIN
  v_ctx := public._fn_inventario_contexto(ARRAY['web.atividades.inventario:UPDATE']);
  IF NOT (v_ctx->>'sucesso')::boolean THEN RETURN v_ctx; END IF;
  v_tenant := (v_ctx->>'tenant_id')::uuid;
  v_usuario := (v_ctx->>'usuario_id')::uuid;

  SELECT * INTO v_t FROM public.tarefa
   WHERE id = p_tarefa_id AND tenant_id = v_tenant AND tipo_documento_origem = 'INVENTARIO'
   FOR UPDATE;
  IF NOT FOUND THEN
    RETURN jsonb_build_object('sucesso', false, 'codigo', 'TAREFA_NAO_ENCONTRADA', 'mensagem', 'Tarefa de inventário não encontrada.');
  END IF;
  IF v_t.status <> 'DIVERGENTE' THEN
    RETURN jsonb_build_object('sucesso', false, 'codigo', 'TAREFA_NAO_DIVERGENTE',
      'mensagem', format('Este item não está com divergência aberta (status: %s).', v_t.status));
  END IF;

  SELECT * INTO v_inv FROM public.inventario WHERE id = v_t.id_documento_origem AND tenant_id = v_tenant FOR UPDATE;
  IF v_inv.status NOT IN ('EM_CONTAGEM', 'AGUARDANDO_RECONTAGEM', 'EM_ANALISE') THEN
    RETURN jsonb_build_object('sucesso', false, 'codigo', 'INVENTARIO_STATUS_INVALIDO',
      'mensagem', format('O inventário não aceita resolução neste status (%s).', v_inv.status));
  END IF;

  IF p_quantidade IS NULL OR p_quantidade < 0 THEN
    RETURN jsonb_build_object('sucesso', false, 'codigo', 'QUANTIDADE_INVALIDA', 'mensagem', 'Informe uma quantidade igual ou maior que zero.');
  END IF;
  IF length(v_motivo) < 5 THEN
    RETURN jsonb_build_object('sucesso', false, 'codigo', 'MOTIVO_OBRIGATORIO', 'mensagem', 'Descreva o motivo da quantidade final (mínimo de 5 caracteres).');
  END IF;

  -- Mesmo lote/validade/HU da última contagem (o ajuste é feito nessa combinação)
  SELECT te.lote, te.validade, te.fabricacao, te.hu, te.endereco_origem_id INTO v_ult
    FROM public.tarefa_execucao te
   WHERE te.tarefa_id = p_tarefa_id AND te.status = 'CONCLUIDA'
   ORDER BY te.concluido_em DESC NULLS LAST LIMIT 1;

  INSERT INTO public.tarefa_execucao (
    tenant_id, tarefa_id, usuario_id, status, atribuido_em, iniciado_em, concluido_em,
    quantidade_executada, endereco_origem_id, lote, validade, fabricacao, hu, contagem
  ) VALUES (
    v_tenant, p_tarefa_id, v_usuario, 'CONCLUIDA', now(), now(), now(),
    p_quantidade, COALESCE(v_ult.endereco_origem_id, v_t.id_local_origem), v_ult.lote, v_ult.validade, v_ult.fabricacao, v_ult.hu, 4
  ) RETURNING id INTO v_exec;

  UPDATE public.tarefa SET status = 'CONCLUIDA', quantidade_executada4 = p_quantidade, concluido_em = now()
   WHERE id = p_tarefa_id;

  PERFORM public.processar_movimento_estoque(v_exec);

  SELECT CASE WHEN em.endereco_destino_id IS NOT NULL THEN em.quantidade ELSE -em.quantidade END
    INTO v_ajuste
    FROM public.estoque_movimento em WHERE em.tarefa_execucao_id = v_exec;

  INSERT INTO public.inventario_evento (tenant_id, inventario_id, tarefa_id, evento, usuario_id, motivo, dados)
  VALUES (v_tenant, v_inv.id, p_tarefa_id, 'DIVERGENCIA_RESOLVIDA', v_usuario, v_motivo,
          jsonb_build_object('quantidade_esperada', v_t.quantidade_requerida,
                             'contagens', jsonb_build_array(v_t.quantidade_executada, v_t.quantidade_executada2, v_t.quantidade_executada3),
                             'quantidade_final', p_quantidade, 'ajuste', v_ajuste, 'execucao_id', v_exec));

  IF v_t.id_local_origem IS NOT NULL THEN
    PERFORM public._fn_inventario_liberar_endereco(v_tenant, v_t.id_local_origem, p_tarefa_id);
  END IF;
  v_finalizou := public._fn_inventario_tentar_finalizar(v_tenant, v_inv.id, v_usuario);

  RETURN jsonb_build_object('sucesso', true, 'codigo', 'DIVERGENCIA_RESOLVIDA',
    'mensagem', CASE WHEN v_inv.tipo_execucao = 'AUDITORIA' THEN 'Divergência resolvida. Inventário de auditoria: o estoque não muda.'
                     WHEN coalesce(v_ajuste, 0) = 0 THEN 'Divergência resolvida. O estoque já estava com essa quantidade.'
                     ELSE format('Divergência resolvida. Estoque ajustado em %s.', v_ajuste) END,
    'dados', jsonb_build_object('execucao_id', v_exec, 'ajuste', v_ajuste, 'inventario_finalizado', v_finalizou));
END $function$;

REVOKE ALL ON FUNCTION public.rpc_inventario_resolver_divergencia(uuid, numeric, text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.rpc_inventario_resolver_divergencia(uuid, numeric, text) TO authenticated, service_role;
