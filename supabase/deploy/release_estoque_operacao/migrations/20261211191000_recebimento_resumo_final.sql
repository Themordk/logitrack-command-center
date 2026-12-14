-- Release estoque-operacao (13/12/2026) · resumo do recebimento com os dois trabalhos juntos
-- rpc_coletor_recebimento_resumo é definida em recebimento_coletor_rpc (20261209120000, com fator_caixa) e de novo em
-- liberar_armz_coletor (20261211120100, com liberar_armazenagem/pode_armazenar, sem fator_caixa). Na ordem das datas o
-- arquivo do liberar viria por último e o coletor perderia as caixas. Esta migration, a última da release, grava a versão
-- com as duas coisas — a mesma que está no QA desde 11/12 (conferida por hash no ensaio).
-- Reversão: recebimento_coletor_rpc/99_reversao.sql remove a função (consolidado em release_estoque_operacao/99_reversao.sql).

CREATE OR REPLACE FUNCTION public.rpc_coletor_recebimento_resumo(p_movimento_entrada_id uuid)
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
DECLARE v_ctx jsonb; v_tenant uuid; v_usuario uuid; v_mov record; v_dados jsonb;
BEGIN
  v_ctx := public._fn_recebimento_coletor_contexto();
  IF NOT (v_ctx->>'sucesso')::boolean THEN RETURN v_ctx; END IF;
  v_tenant := (v_ctx->>'tenant_id')::uuid;
  v_usuario := (v_ctx->>'usuario_id')::uuid;

  SELECT me.id, me.numero_movimento INTO v_mov
    FROM public.movimento_entrada me WHERE me.id = p_movimento_entrada_id AND me.tenant_id = v_tenant;
  IF NOT FOUND THEN
    RETURN jsonb_build_object('sucesso', false, 'codigo', 'MOVIMENTO_NAO_ENCONTRADO',
      'mensagem', 'Movimento não encontrado. Atualize a lista.');
  END IF;

  WITH ex AS (
    SELECT te.id AS tarefa_execucao_id, t.id AS tarefa_id, t.status::text = 'CONCLUIDA' AS tarefa_concluida, p.id AS produto_id,
           p.sku, p.descricao, p.fator_caixa, u.nome AS operador, h.codigo_hu, coalesce(te.quantidade_executada, 0) AS quantidade,
           te.concluido_em, nullif(te.lote, '') AS lote, te.status::text AS status
      FROM public.tarefa t
      JOIN public.tipo_tarefa tt ON tt.id = t.tipo_tarefa_id AND tt.descricao = 'CONFERENCIA_ENTRADA'
      JOIN public.tarefa_execucao te ON te.tarefa_id = t.id AND te.status <> 'CANCELADA'
      JOIN public.usuario u ON u.id = te.usuario_id
      LEFT JOIN public.hu h ON h.id = te.hu
      JOIN public.produto p ON p.id = t.produto_id
      JOIN public.movimento_entrada_item mei ON mei.id = t.id_documento_origem AND mei.movimento_entrada_id = v_mov.id
     WHERE t.tenant_id = v_tenant
  ), por_produto AS (
    SELECT e.codigo_hu, e.produto_id, e.sku, e.descricao, e.fator_caixa, sum(e.quantidade) AS quantidade,
           coalesce(jsonb_agg(DISTINCT e.lote) FILTER (WHERE e.lote IS NOT NULL), '[]'::jsonb) AS lotes,
           coalesce(jsonb_agg(DISTINCT e.operador) FILTER (WHERE e.operador IS NOT NULL), '[]'::jsonb) AS operadores,
           min(e.concluido_em) AS primeiro
      FROM ex e
     GROUP BY e.codigo_hu, e.produto_id, e.sku, e.descricao, e.fator_caixa
  ), grupos AS (
    SELECT x.codigo_hu, min(x.primeiro) AS primeiro,
           jsonb_agg(jsonb_build_object('produto_id', x.produto_id, 'sku', x.sku, 'descricao', x.descricao,
                                        'quantidade', x.quantidade, 'fator_caixa', x.fator_caixa, 'lotes', x.lotes, 'operadores', x.operadores)
                                        ORDER BY x.primeiro NULLS LAST, x.sku) AS produtos
      FROM por_produto x
     GROUP BY x.codigo_hu
  )
  , div AS (
    SELECT DISTINCT mei.produto_id
      FROM public.movimento_entrada_item mei
     WHERE mei.movimento_entrada_id = v_mov.id AND mei.tenant_id = v_tenant
       AND mei.status_item_movimento::text = 'DIVERGENTE'
  )
  SELECT jsonb_build_object(
    'movimento_id', v_mov.id, 'numero', v_mov.numero_movimento,
    'itens', (SELECT coalesce(jsonb_agg(jsonb_build_object(
                'tarefa_execucao_id', tarefa_execucao_id, 'tarefa_id', tarefa_id, 'tarefa_concluida', tarefa_concluida,
                'produto_id', produto_id, 'sku', sku, 'descricao', descricao, 'fator_caixa', fator_caixa, 'operador', operador, 'codigo_hu', codigo_hu,
                'quantidade_executada', quantidade, 'concluido_em', concluido_em, 'lote', lote, 'status', status)
                ORDER BY concluido_em DESC NULLS FIRST, sku), '[]'::jsonb) FROM ex),
    'grupos', (SELECT coalesce(jsonb_agg(jsonb_build_object('codigo_hu', g.codigo_hu, 'produtos', g.produtos)
                                ORDER BY (g.codigo_hu IS NULL), g.primeiro NULLS LAST, g.codigo_hu), '[]'::jsonb) FROM grupos g),
    'totais', (SELECT jsonb_build_object('produtos', count(DISTINCT produto_id), 'unidades', coalesce(sum(quantidade), 0),
                                         'hus', count(DISTINCT codigo_hu),
                                         'divergentes', (SELECT count(*) FROM div)) FROM ex),
    'hus_abertas', (SELECT jsonb_build_object(
                       'com_itens', count(*) FILTER (WHERE a.qtd_itens > 0),
                       'vazias', count(*) FILTER (WHERE a.qtd_itens = 0 AND a.criada_no_movimento))
                     FROM public._fn_recebimento_hus_abertas(v_tenant, v_mov.id) a),
    'liberar_armazenagem', public._fn_recebimento_liberar_armz_avaliar(v_tenant, v_mov.id, v_usuario),
    'pode_armazenar', public.fn_usuario_tem_permissao(v_usuario, 'coletor.armazenagem', 'EXECUTE'))
    INTO v_dados;

  RETURN jsonb_build_object('sucesso', true, 'codigo', 'OK', 'dados', v_dados);
END $function$;

REVOKE ALL ON FUNCTION public.rpc_coletor_recebimento_resumo(uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.rpc_coletor_recebimento_resumo(uuid) TO authenticated;
