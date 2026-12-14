-- Abastecimento de picking com HU · parte 7: apoio às telas.
--   · rpc_abastecimento_gerar aceita REATIVO para um picking com a falta (botão Abastecer da liberação de onda,
--     que antes lia estoque_geral na tela e mandava a origem e a quantidade)
--   · rpc_abastecimento_operadores: quem pode receber tarefa de abastecimento (substitui a leitura da tabela usuario)

DROP FUNCTION IF EXISTS public.rpc_abastecimento_gerar(uuid, text, uuid[], uuid, uuid, text, jsonb);
CREATE OR REPLACE FUNCTION public.rpc_abastecimento_gerar(p_armazem_id uuid, p_tipo text, p_pickings uuid[] DEFAULT NULL,
  p_id_operacao uuid DEFAULT NULL, p_atribuir_a uuid DEFAULT NULL, p_observacao text DEFAULT NULL, p_esperado jsonb DEFAULT NULL,
  p_quantidade_minima numeric DEFAULT NULL)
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

  IF p_tipo NOT IN ('CORRETIVO', 'PREVENTIVO', 'REATIVO') THEN
    RETURN jsonb_build_object('sucesso', false, 'codigo', 'TIPO_INVALIDO', 'mensagem', 'Escolha Corretivo ou Preventivo.');
  END IF;
  -- Reativo: a falta de um picking (liberação de onda). Um picking por vez.
  IF p_tipo = 'REATIVO' AND (p_pickings IS NULL OR cardinality(p_pickings) <> 1 OR COALESCE(p_quantidade_minima, 0) <= 0) THEN
    RETURN jsonb_build_object('sucesso', false, 'codigo', 'TIPO_INVALIDO',
      'mensagem', 'Para pedir a falta, informe um picking e a quantidade que falta.');
  END IF;
  v_empresa := public._fn_abast_armazem(v_tenant, p_armazem_id);
  IF v_empresa IS NULL THEN
    RETURN jsonb_build_object('sucesso', false, 'codigo', 'ARMAZEM_NAO_ENCONTRADO', 'mensagem', 'Armazém não encontrado.');
  END IF;
  IF p_atribuir_a IS NOT NULL AND NOT EXISTS (SELECT 1 FROM public.usuario u WHERE u.id = p_atribuir_a AND u.tenant_id = v_tenant AND u.ativo) THEN
    RETURN jsonb_build_object('sucesso', false, 'codigo', 'OPERADOR_INVALIDO', 'mensagem', 'O operador escolhido não está ativo nesta empresa.');
  END IF;

  v_r := public._fn_abast_gerar(v_tenant, v_empresa, p_armazem_id, p_tipo, p_pickings, v_usuario,
           CASE WHEN p_tipo = 'REATIVO' THEN p_quantidade_minima END, NULL, p_observacao, p_atribuir_a);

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
REVOKE ALL ON FUNCTION public.rpc_abastecimento_gerar(uuid, text, uuid[], uuid, uuid, text, jsonb, numeric) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.rpc_abastecimento_gerar(uuid, text, uuid[], uuid, uuid, text, jsonb, numeric) TO authenticated;

-- Operadores que podem receber tarefa de abastecimento (alguma das três ações do coletor)
CREATE OR REPLACE FUNCTION public.rpc_abastecimento_operadores()
RETURNS jsonb
LANGUAGE plpgsql
STABLE SECURITY DEFINER
SET search_path TO 'public'
AS $function$
DECLARE v_ctx jsonb; v_tenant uuid;
BEGIN
  v_ctx := public._fn_abast_contexto(ARRAY['web.atividades.abastecimento:READ']);
  IF NOT (v_ctx->>'sucesso')::boolean THEN RETURN v_ctx; END IF;
  v_tenant := (v_ctx->>'tenant_id')::uuid;
  RETURN jsonb_build_object('sucesso', true, 'dados', COALESCE((
    SELECT jsonb_agg(x.j ORDER BY x.nome) FROM (
      SELECT u.nome, jsonb_build_object('id', u.id, 'nome', u.nome,
               'descer_hu', public.fn_usuario_tem_permissao(u.id, 'coletor.abastecimento.descer-hu', 'EXECUTE'),
               'abastecer', public.fn_usuario_tem_permissao(u.id, 'coletor.abastecimento.abastecer', 'EXECUTE'),
               'devolver_hu', public.fn_usuario_tem_permissao(u.id, 'coletor.abastecimento.devolver-hu', 'EXECUTE')) AS j
        FROM public.usuario u
       WHERE u.tenant_id = v_tenant AND u.ativo
         AND (public.fn_usuario_tem_permissao(u.id, 'coletor.abastecimento.descer-hu', 'EXECUTE')
              OR public.fn_usuario_tem_permissao(u.id, 'coletor.abastecimento.abastecer', 'EXECUTE'))) x), '[]'::jsonb));
END $function$;
REVOKE ALL ON FUNCTION public.rpc_abastecimento_operadores() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.rpc_abastecimento_operadores() TO authenticated;
