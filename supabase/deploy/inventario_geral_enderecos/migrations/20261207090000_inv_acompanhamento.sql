-- =====================================================================
-- Tela de acompanhamento do inventário (plano UI/UX aprovado em 07/12/2026)
--  1. _fn_inv_acomp_faltando: endereços do escopo com saldo que ainda não têm tarefa
--  2. rpc_inventario_acompanhamento: tudo da parte de cima da tela numa chamada só
--     (cabeçalho, progresso, fila "Precisa de você" com valor em R$, agora no coletor,
--      para finalizar, resultado e o que o estado permite)
--  3. rpc_inventario_apuracao: situação FALTA_CONTAR na lista e no card
--  4. rpc_inventario_apuracao_decidir: mensagem do lote com os ignorados e quem decidiu antes
--  5. Realtime em inventario_endereco_rodada (RLS por tenant já existe)
-- =====================================================================

-- 1 -------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public._fn_inv_acomp_faltando(p_tenant_id uuid, p_inventario_id uuid)
 RETURNS TABLE(endereco_id uuid, skus integer, unidades numeric)
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
DECLARE v_inv record;
BEGIN
  SELECT id, empresa_id, armazem_id, tipo_inventario, produto_id, grupo_produto_id, subgrupo_produto_id
    INTO v_inv FROM public.inventario WHERE id = p_inventario_id AND tenant_id = p_tenant_id;
  IF NOT FOUND THEN RETURN; END IF;
  -- mesma regra de _fn_inventario_cobertura_geral (usada para pedir motivo ao finalizar)
  RETURN QUERY
  WITH saldo AS (
    SELECT eg.endereco_id, eg.produto_id, sum(eg.quantidade_total) AS qtd
      FROM public.estoque_geral eg
      JOIN public.endereco e ON e.id = eg.endereco_id AND e.tenant_id = p_tenant_id
      JOIN public.produto pz ON pz.id = eg.produto_id
     WHERE eg.tenant_id = p_tenant_id AND eg.empresa_id = v_inv.empresa_id
       AND e.armazem_id = v_inv.armazem_id AND e.ativo
       AND (CASE WHEN v_inv.tipo_inventario::text IN ('ZONA', 'ENDERECO', 'ROTATIVO')
                 THEN public._fn_inv_escopo_ok(v_inv.id, e.id, pz.id)
                 ELSE public._fn_inv_no_escopo(v_inv.tipo_inventario::text, v_inv.produto_id, v_inv.grupo_produto_id,
                                               v_inv.subgrupo_produto_id, pz.id, pz.grupo_id, pz.subgrupo_id) END)
     GROUP BY eg.endereco_id, eg.produto_id
    HAVING sum(eg.quantidade_total) > 0
  )
  SELECT s.endereco_id, count(*)::integer, sum(s.qtd)
    FROM saldo s
   WHERE NOT EXISTS (SELECT 1 FROM public.tarefa t
                      WHERE t.tenant_id = p_tenant_id AND t.id_documento_origem = p_inventario_id
                        AND t.tipo_documento_origem = 'INVENTARIO'
                        AND t.id_local_origem = s.endereco_id AND t.produto_id = s.produto_id
                        AND t.status <> 'CANCELADA')
   GROUP BY s.endereco_id;
END $function$;

REVOKE ALL ON FUNCTION public._fn_inv_acomp_faltando(uuid, uuid) FROM PUBLIC, anon, authenticated;

-- 2 -------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.rpc_inventario_acompanhamento(p_inventario_id uuid, p_ordem text DEFAULT 'VALOR')
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
DECLARE
  v_ctx jsonb; v_tenant uuid; v_usuario uuid; v_inv record;
  v_ordem text := CASE WHEN upper(coalesce(p_ordem, '')) = 'RUA' THEN 'RUA' ELSE 'VALOR' END;
  v_sit jsonb; v_falta integer := 0; v_saldo_end integer := 0; v_saldo_skus integer := 0;
  v_fila jsonb; v_fila_total integer := 0; v_fila_itens integer := 0; v_coletor jsonb;
  v_abertas integer := 0; v_div integer := 0; v_rodadas integer := 0;
  v_resultado jsonb := NULL; v_erp jsonb := NULL; v_cab jsonb; v_prog jsonb; v_final jsonb;
  v_esperados integer;
BEGIN
  v_ctx := public._fn_inventario_contexto(ARRAY['web.atividades.inventario:READ']);
  IF NOT (v_ctx->>'sucesso')::boolean THEN RETURN v_ctx; END IF;
  v_tenant := (v_ctx->>'tenant_id')::uuid;
  v_usuario := (v_ctx->>'usuario_id')::uuid;

  SELECT i.*, a.descricao AS armazem_nome, u.nome AS criado_por_nome, ue.nome AS encerrada_por_nome
    INTO v_inv
    FROM public.inventario i
    LEFT JOIN public.armazem a ON a.id = i.armazem_id
    LEFT JOIN public.usuario u ON u.id = i.criado_por
    LEFT JOIN public.usuario ue ON ue.id = i.contagem_encerrada_por
   WHERE i.id = p_inventario_id AND i.tenant_id = v_tenant;
  IF NOT FOUND THEN
    RETURN jsonb_build_object('sucesso', false, 'codigo', 'INVENTARIO_NAO_ENCONTRADO', 'mensagem', 'Inventário não encontrado.');
  END IF;
  IF v_inv.modalidade_apuracao IS NULL THEN
    RETURN jsonb_build_object('sucesso', false, 'codigo', 'CONTAGEM_LIVRE',
      'mensagem', 'Este inventário não é contado por endereço. Veja os itens na tela do inventário.');
  END IF;

  -- situação dos endereços já abertos ao menos uma vez
  SELECT jsonb_build_object(
           'concluidos', count(*) FILTER (WHERE s.situacao = 'CONCLUIDO'),
           'em_contagem', count(*) FILTER (WHERE s.situacao = 'ABERTO'),
           'para_recontar', count(*) FILTER (WHERE s.situacao = 'AGUARDANDO_RECONTAGEM'),
           'com_diferenca', count(*) FILTER (WHERE s.situacao = 'EM_APURACAO'))
    INTO v_sit FROM public._fn_inv_end_enderecos(v_tenant, p_inventario_id) s;

  -- endereços com saldo do escopo ainda sem tarefa (só enquanto o inventário está aberto)
  IF v_inv.status IN ('EM_CONTAGEM', 'AGUARDANDO_RECONTAGEM', 'EM_ANALISE', 'EM_APURACAO') THEN
    SELECT count(*) FILTER (WHERE NOT EXISTS (SELECT 1 FROM public.inventario_endereco_rodada r
                                               WHERE r.inventario_id = p_inventario_id AND r.endereco_id = f.endereco_id
                                                 AND r.status IN ('ABERTO', 'FECHADO'))),
           count(*), coalesce(sum(f.skus), 0)
      INTO v_falta, v_saldo_end, v_saldo_skus
      FROM public._fn_inv_acomp_faltando(v_tenant, p_inventario_id) f;
  END IF;

  v_esperados := (v_sit->>'concluidos')::int + (v_sit->>'em_contagem')::int + (v_sit->>'para_recontar')::int
               + (v_sit->>'com_diferenca')::int + v_falta;
  v_prog := v_sit || jsonb_build_object(
    'falta_contar', v_falta, 'esperados', v_esperados,
    'pct_concluido', CASE WHEN v_esperados > 0 THEN round(100.0 * (v_sit->>'concluidos')::int / v_esperados, 1) ELSE 0 END);

  -- fila "Precisa de você": endereços com diferença, itens divergentes com valor
  WITH ends AS (
    SELECT s.endereco_id, s.rodada_atual FROM public._fn_inv_end_enderecos(v_tenant, p_inventario_id) s
     WHERE s.situacao = 'EM_APURACAO'
  ), itens AS (
    SELECT i.endereco_id, pr.sku, pr.descricao, i.saldo_sistema,
           coalesce(CASE WHEN t.status = 'DIVERGENTE' THEN t.quantidade_executada4 END,
                    t.quantidade_executada3, t.quantidade_executada2, t.quantidade_executada) AS contado,
           coalesce(pr.preco_custo, 0) AS preco
      FROM ends e
      JOIN public.inventario_endereco_item i ON i.inventario_id = p_inventario_id AND i.endereco_id = e.endereco_id
                                           AND i.substituido_em IS NULL
      JOIN public.tarefa t ON t.id = i.tarefa_id AND t.status = 'DIVERGENTE'
      JOIN public.produto pr ON pr.id = i.produto_id
  ), por_end AS (
    SELECT e.endereco_id, e.rodada_atual, en.descricao, en.codigo_endereco, en.rua, en.predio, en.nivel, en.apto,
           count(it.sku)::int AS itens,
           coalesce(sum((it.contado - it.saldo_sistema) * it.preco), 0) AS valor,
           coalesce(sum(abs(it.contado - it.saldo_sistema) * it.preco), 0) AS valor_abs,
           coalesce(sum(abs(it.contado - it.saldo_sistema)), 0) AS unidades_abs,
           coalesce(jsonb_agg(jsonb_build_object(
             'sku', it.sku, 'descricao', it.descricao, 'saldo_sistema', it.saldo_sistema, 'contado', it.contado,
             'diferenca', it.contado - it.saldo_sistema, 'valor', round((it.contado - it.saldo_sistema) * it.preco, 2))
             ORDER BY abs(it.contado - it.saldo_sistema) * it.preco DESC, it.sku) FILTER (WHERE it.sku IS NOT NULL),
             '[]'::jsonb) AS lista
      FROM ends e
      JOIN public.endereco en ON en.id = e.endereco_id
      LEFT JOIN itens it ON it.endereco_id = e.endereco_id
     GROUP BY e.endereco_id, e.rodada_atual, en.descricao, en.codigo_endereco, en.rua, en.predio, en.nivel, en.apto
  ), ord AS (
    SELECT p.*, count(*) OVER () AS total, sum(p.itens) OVER () AS total_itens,
           row_number() OVER (ORDER BY CASE WHEN v_ordem = 'VALOR' THEN p.valor_abs END DESC NULLS LAST,
                                       CASE WHEN v_ordem = 'VALOR' THEN p.unidades_abs END DESC NULLS LAST,
                                       p.rua, p.predio, p.nivel, p.apto, p.descricao) AS pos
      FROM por_end p
  )
  SELECT coalesce(jsonb_agg(jsonb_build_object(
           'endereco_id', o.endereco_id, 'rotulo', public._fn_inv_end_rotulo(o.endereco_id),
           'rodada_atual', o.rodada_atual,
           'ultimo_operador', (SELECT u.nome FROM public.inventario_endereco_rodada r JOIN public.usuario u ON u.id = r.operador_id
                                WHERE r.inventario_id = p_inventario_id AND r.endereco_id = o.endereco_id AND r.status = 'FECHADO'
                                ORDER BY r.fechado_em DESC NULLS LAST LIMIT 1),
           'itens', o.itens, 'valor', round(o.valor, 2),
           'pode_recontar', v_inv.modalidade_apuracao = 'SALDO' AND o.rodada_atual < 3,
           'itens_lista', (SELECT coalesce(jsonb_agg(x), '[]'::jsonb) FROM (SELECT x FROM jsonb_array_elements(o.lista) x LIMIT 3) y))
           ORDER BY o.pos) FILTER (WHERE o.pos <= 20), '[]'::jsonb),
         coalesce(max(o.total), 0), coalesce(max(o.total_itens), 0)
    INTO v_fila, v_fila_total, v_fila_itens
    FROM ord o;

  -- agora no coletor
  SELECT coalesce(jsonb_agg(jsonb_build_object(
           'endereco_id', r.endereco_id, 'rotulo', public._fn_inv_end_rotulo(r.endereco_id),
           'operador', u.nome, 'aberto_por_mim', r.operador_id = v_usuario, 'aberto_em', r.aberto_em,
           'rodada', r.rodada,
           'leituras', (SELECT count(*) FROM public.inventario_contagem_parte cp WHERE cp.rodada_id = r.id AND cp.desfeita_em IS NULL))
           ORDER BY r.aberto_em), '[]'::jsonb)
    INTO v_coletor
    FROM public.inventario_endereco_rodada r
    LEFT JOIN public.usuario u ON u.id = r.operador_id
   WHERE r.tenant_id = v_tenant AND r.inventario_id = p_inventario_id AND r.status = 'ABERTO';

  -- para finalizar: as mesmas contas de rpc_inventario_alterar_status (FINALIZAR)
  SELECT count(*) FILTER (WHERE t.status NOT IN ('CONCLUIDA', 'DIVERGENTE', 'CANCELADA', 'AUDITADA')),
         count(*) FILTER (WHERE t.status = 'DIVERGENTE')
    INTO v_abertas, v_div
    FROM public.tarefa t
   WHERE t.id_documento_origem = p_inventario_id AND t.tipo_documento_origem = 'INVENTARIO' AND t.tenant_id = v_tenant;
  v_rodadas := jsonb_array_length(v_coletor);

  v_final := jsonb_build_object(
    'diferencas_enderecos', (v_sit->>'com_diferenca')::int, 'diferencas_itens', v_div,
    'esperando_recontagem_enderecos', (v_sit->>'para_recontar')::int, 'esperando_recontagem_itens', v_abertas,
    'abertos_no_coletor', v_rodadas,
    'saldo_sem_contar_enderecos', v_saldo_end, 'saldo_sem_contar_skus', v_saldo_skus,
    'pede_motivo', v_saldo_end > 0,
    'pode_finalizar', v_inv.status = 'EM_APURACAO' AND v_abertas = 0 AND v_div = 0 AND v_rodadas = 0);

  -- resultado e ERP (finalizado)
  IF v_inv.status = 'FINALIZADO' THEN
    SELECT jsonb_build_object(
             'itens_contados', count(*),
             'itens_com_ajuste', count(*) FILTER (WHERE t.quantidade_executada4 IS NOT NULL AND t.quantidade_executada4 <> i.saldo_sistema),
             'unidades_sobra', coalesce(sum(greatest(t.quantidade_executada4 - i.saldo_sistema, 0)), 0),
             'unidades_falta', coalesce(sum(greatest(i.saldo_sistema - t.quantidade_executada4, 0)), 0),
             'valor_sobra', round(coalesce(sum(greatest(t.quantidade_executada4 - i.saldo_sistema, 0) * coalesce(pr.preco_custo, 0)), 0), 2),
             'valor_falta', round(coalesce(sum(greatest(i.saldo_sistema - t.quantidade_executada4, 0) * coalesce(pr.preco_custo, 0)), 0), 2),
             'acuracidade', v_inv.acuracidade)
      INTO v_resultado
      FROM public.inventario_endereco_item i
      JOIN public.tarefa t ON t.id = i.tarefa_id AND t.status = 'CONCLUIDA'
      JOIN public.produto pr ON pr.id = i.produto_id
     WHERE i.tenant_id = v_tenant AND i.inventario_id = p_inventario_id AND i.substituido_em IS NULL;

    SELECT jsonb_build_object('elegivel', public._fn_inventario_erp_elegivel(p_inventario_id),
                              'status', ig.status, 'mensagem', ig.mensagem, 'atualizado_em', ig.atualizado_em)
      INTO v_erp
      FROM (SELECT 1) d LEFT JOIN public.inventario_integracao ig ON ig.inventario_id = p_inventario_id;
  END IF;

  v_cab := jsonb_build_object(
    'id', v_inv.id, 'numero', v_inv.numero_inventario, 'descricao', v_inv.descricao, 'status', v_inv.status,
    'tipo_inventario', v_inv.tipo_inventario, 'tipo_execucao', v_inv.tipo_execucao,
    'escopo', public._fn_inv_escopo_json(v_inv.id), 'armazem', v_inv.armazem_nome,
    'modalidade_apuracao', v_inv.modalidade_apuracao,
    'tolerancia_pct', v_inv.tolerancia_pct, 'tolerancia_unidades', v_inv.tolerancia_unidades,
    'permite_mesmo_operador_recontagem', v_inv.permite_mesmo_operador_recontagem,
    'criado_em', v_inv.criado_em, 'criado_por', v_inv.criado_por_nome, 'iniciado_em', v_inv.iniciado_em,
    'contagem_encerrada_em', v_inv.contagem_encerrada_em, 'contagem_encerrada_por', v_inv.encerrada_por_nome,
    'observacao', v_inv.observacao);

  RETURN jsonb_build_object('sucesso', true, 'codigo', 'OK', 'dados', jsonb_build_object(
    'inventario', v_cab,
    'progresso', v_prog,
    'fila', jsonb_build_object('ordem', v_ordem, 'total', v_fila_total, 'itens', v_fila_itens, 'enderecos', v_fila),
    'coletor', v_coletor,
    'para_finalizar', v_final,
    'resultado', v_resultado,
    'erp', v_erp,
    'estado', jsonb_build_object(
      'recebendo_contagem', v_inv.status IN ('EM_CONTAGEM', 'AGUARDANDO_RECONTAGEM'),
      'em_contagem', v_inv.status IN ('EM_CONTAGEM', 'AGUARDANDO_RECONTAGEM', 'EM_ANALISE'),
      'em_apuracao', v_inv.status = 'EM_APURACAO',
      'aberto', v_inv.status IN ('EM_CONTAGEM', 'AGUARDANDO_RECONTAGEM', 'EM_ANALISE', 'EM_APURACAO'),
      'finalizado', v_inv.status = 'FINALIZADO'),
    'gerado_em', now()));
END $function$;

REVOKE ALL ON FUNCTION public.rpc_inventario_acompanhamento(uuid, text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.rpc_inventario_acompanhamento(uuid, text) TO authenticated;

-- 3 -------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.rpc_inventario_apuracao(p_inventario_id uuid, p_situacao text DEFAULT NULL::text, p_busca text DEFAULT NULL::text, p_limite integer DEFAULT 50, p_offset integer DEFAULT 0)
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
DECLARE
  v_ctx jsonb; v_tenant uuid; v_inv record; v_cards jsonb; v_lista jsonb; v_total integer; v_cob jsonb;
  v_falta integer := 0; v_falta_ids uuid[] := '{}'; v_falta_skus integer[] := '{}';
  v_sit text := nullif(upper(btrim(coalesce(p_situacao, ''))), '');
  v_busca text := nullif(btrim(coalesce(p_busca, '')), '');
  v_lim integer := least(greatest(coalesce(p_limite, 50), 1), 200);
  v_off integer := greatest(coalesce(p_offset, 0), 0);
  v_aberto boolean;
BEGIN
  v_ctx := public._fn_inventario_contexto(ARRAY['web.atividades.inventario:READ']);
  IF NOT (v_ctx->>'sucesso')::boolean THEN RETURN v_ctx; END IF;
  v_tenant := (v_ctx->>'tenant_id')::uuid;

  SELECT * INTO v_inv FROM public.inventario WHERE id = p_inventario_id AND tenant_id = v_tenant;
  IF NOT FOUND THEN
    RETURN jsonb_build_object('sucesso', false, 'codigo', 'INVENTARIO_NAO_ENCONTRADO', 'mensagem', 'Inventário não encontrado.');
  END IF;
  IF v_inv.modalidade_apuracao IS NULL THEN
    RETURN jsonb_build_object('sucesso', false, 'codigo', 'CONTAGEM_LIVRE',
      'mensagem', 'Este inventário não é contado por endereço. Veja os itens na tela do inventário.');
  END IF;
  v_aberto := v_inv.status IN ('EM_CONTAGEM', 'AGUARDANDO_RECONTAGEM', 'EM_ANALISE', 'EM_APURACAO');

  v_cob := public._fn_inventario_cobertura_geral(v_tenant, p_inventario_id);

  -- endereços com saldo do escopo que ninguém abriu (só com o inventário aberto)
  IF v_aberto THEN
    SELECT coalesce(array_agg(f.endereco_id), '{}'), coalesce(array_agg(f.skus), '{}')
      INTO v_falta_ids, v_falta_skus
      FROM public._fn_inv_acomp_faltando(v_tenant, p_inventario_id) f
     WHERE NOT EXISTS (SELECT 1 FROM public.inventario_endereco_rodada r
                        WHERE r.inventario_id = p_inventario_id AND r.endereco_id = f.endereco_id
                          AND r.status IN ('ABERTO', 'FECHADO'));
  END IF;
  v_falta := cardinality(v_falta_ids);

  SELECT jsonb_build_object(
           'abertos', count(*) FILTER (WHERE s.situacao = 'ABERTO'),
           'aguardando_recontagem', count(*) FILTER (WHERE s.situacao = 'AGUARDANDO_RECONTAGEM'),
           'em_apuracao', count(*) FILTER (WHERE s.situacao = 'EM_APURACAO'),
           'concluidos', count(*) FILTER (WHERE s.situacao = 'CONCLUIDO'),
           'falta_contar', v_falta,
           'itens_divergentes', coalesce(sum(s.itens_divergentes), 0),
           'enderecos_com_saldo_nao_contados', coalesce((v_cob->>'enderecos_nao_visitados')::integer, 0))
    INTO v_cards FROM public._fn_inv_end_enderecos(v_tenant, p_inventario_id) s;

  WITH sit AS (
    SELECT s.endereco_id, s.situacao, s.rodada_atual, s.proxima_rodada, s.operador_aberto_id, s.aberto_em,
           s.rodada_aberta_id, s.operadores, s.itens, s.itens_divergentes, s.itens_pendentes, s.ultimo_fechamento
      FROM public._fn_inv_end_enderecos(v_tenant, p_inventario_id) s
    UNION ALL
    SELECT f.endereco_id, 'FALTA_CONTAR', NULL::smallint, NULL::smallint, NULL::uuid, NULL::timestamptz,
           NULL::uuid, ARRAY[]::uuid[], f.skus, 0, 0, NULL::timestamptz
      FROM unnest(v_falta_ids, v_falta_skus) AS f(endereco_id, skus)
  ), base AS (
    SELECT s.*, e.codigo_endereco, e.descricao, e.rua, e.predio, e.nivel, e.apto,
           CASE s.situacao WHEN 'EM_APURACAO' THEN 1 WHEN 'AGUARDANDO_RECONTAGEM' THEN 2 WHEN 'ABERTO' THEN 3
                           WHEN 'FALTA_CONTAR' THEN 5 ELSE 4 END AS ordem
      FROM sit s
      JOIN public.endereco e ON e.id = s.endereco_id
     WHERE (v_sit IS NULL OR s.situacao = v_sit)
       AND (v_busca IS NULL OR e.descricao ILIKE '%' || v_busca || '%' OR e.codigo_endereco::text LIKE v_busca || '%')
  ), pag AS (
    SELECT b.*, count(*) OVER () AS total FROM base b
     ORDER BY b.ordem, b.descricao, b.codigo_endereco LIMIT v_lim OFFSET v_off
  )
  SELECT coalesce(jsonb_agg(jsonb_build_object(
           'endereco_id', p.endereco_id, 'codigo', p.codigo_endereco, 'descricao', p.descricao,
           'rua', p.rua, 'predio', p.predio, 'nivel', p.nivel, 'apto', p.apto,
           'situacao', p.situacao, 'rodada_atual', p.rodada_atual, 'proxima_rodada', p.proxima_rodada,
           'operador_aberto', (SELECT u.nome FROM public.usuario u WHERE u.id = p.operador_aberto_id),
           'aberto_em', p.aberto_em,
           'aberto_por_mim', p.operador_aberto_id IS NOT NULL AND p.operador_aberto_id = (v_ctx->>'usuario_id')::uuid,
           'partes_abertas', CASE WHEN p.rodada_aberta_id IS NOT NULL THEN
                               (SELECT count(*) FROM public.inventario_contagem_parte cp
                                 WHERE cp.rodada_id = p.rodada_aberta_id AND cp.desfeita_em IS NULL) END,
           'operadores', (SELECT coalesce(jsonb_agg(u.nome ORDER BY u.nome), '[]'::jsonb) FROM public.usuario u WHERE u.id = ANY (p.operadores)),
           'itens', p.itens, 'itens_divergentes', p.itens_divergentes, 'itens_pendentes', p.itens_pendentes,
           'ultimo_fechamento', p.ultimo_fechamento,
           'pode_aceitar', p.situacao = 'EM_APURACAO',
           'pode_recontar', p.situacao = 'EM_APURACAO' AND v_inv.modalidade_apuracao = 'SALDO' AND p.rodada_atual < 3,
           'pode_fechar', p.situacao = 'ABERTO',
           'pode_reabrir', p.situacao = 'CONCLUIDO')
           ORDER BY p.ordem, p.descricao, p.codigo_endereco), '[]'::jsonb),
         coalesce(max(p.total), 0)
    INTO v_lista, v_total FROM pag p;

  RETURN jsonb_build_object('sucesso', true, 'codigo', 'OK', 'dados', jsonb_build_object(
    'inventario', jsonb_build_object('id', v_inv.id, 'numero', v_inv.numero_inventario, 'status', v_inv.status,
                                     'tipo_execucao', v_inv.tipo_execucao,
                                     'modalidade_apuracao', v_inv.modalidade_apuracao,
                                     'tolerancia_pct', v_inv.tolerancia_pct, 'tolerancia_unidades', v_inv.tolerancia_unidades,
                                     'permite_mesmo_operador_recontagem', v_inv.permite_mesmo_operador_recontagem,
                                     'contagem_encerrada_em', v_inv.contagem_encerrada_em,
                                     'tipo_inventario', v_inv.tipo_inventario,
                                     'escopo', public._fn_inv_escopo_json(v_inv.id)),
    'cards', v_cards, 'enderecos', v_lista, 'total', v_total, 'limite', v_lim, 'offset', v_off));
END $function$;

-- 4 -------------------------------------------------------------------
CREATE OR REPLACE FUNCTION pg_temp.trocar_uma_vez(p_texto text, p_ancora text, p_novo text, p_onde text)
RETURNS text LANGUAGE plpgsql AS $f$
DECLARE n integer := (length(p_texto) - length(replace(p_texto, p_ancora, ''))) / greatest(length(p_ancora), 1);
BEGIN
  IF n <> 1 THEN
    RAISE EXCEPTION 'Âncora % encontrada % vez(es) em %', left(p_ancora, 60), n, p_onde;
  END IF;
  RETURN replace(p_texto, p_ancora, p_novo);
END $f$;

DO $do$
DECLARE d text;
BEGIN
  d := pg_get_functiondef('public.rpc_inventario_apuracao_decidir(uuid,text,text,uuid[])'::regprocedure);
  -- dois supervisores na mesma tela: diz quem decidiu por último
  d := pg_temp.trocar_uma_vez(d,
    E'  IF v_alvo = 0 THEN\n    RETURN jsonb_build_object(\'sucesso\', false, \'codigo\', \'NADA_PARA_DECIDIR\',\n      \'mensagem\', \'Nenhum endereço selecionado está em apuração. Atualize a lista.\');\n  END IF;',
    E'  IF v_alvo = 0 THEN\n'
 || E'    RETURN jsonb_build_object(\'sucesso\', false, \'codigo\', \'NADA_PARA_DECIDIR\',\n'
 || E'      \'mensagem\', coalesce((SELECT format(\'Esses endereços já foram decididos. Última decisão: %s às %s. A lista foi atualizada.\',\n'
 || E'                                    u.nome, to_char(ev.criado_em AT TIME ZONE \'America/Fortaleza\', \'HH24:MI\'))\n'
 || E'                               FROM public.inventario_evento ev JOIN public.usuario u ON u.id = ev.usuario_id\n'
 || E'                              WHERE ev.inventario_id = p_inventario_id AND ev.evento = \'APURACAO_DECIDIDA\'\n'
 || E'                                AND ev.criado_em > now() - interval \'30 minutes\'\n'
 || E'                              ORDER BY ev.criado_em DESC LIMIT 1),\n'
 || E'                            \'Nenhum endereço selecionado está em apuração. Atualize a lista.\'));\n'
 || E'  END IF;',
    'decidir (nada para decidir)');
  -- lote: diz quantos ficaram de fora
  d := pg_temp.trocar_uma_vez(d,
    E'                     ELSE format(\'%s endereço(s) vão para recontagem (%s item(ns)).%s\', v_enderecos, v_itens,\n                                 CASE WHEN v_voltou THEN \' O inventário voltou para contagem.\' ELSE \'\' END) END,',
    E'                     ELSE format(\'%s endereço(s) vão para recontagem (%s item(ns)).%s%s\', v_enderecos, v_itens,\n'
 || E'                                 CASE WHEN v_voltou THEN \' O inventário voltou para contagem.\' ELSE \'\' END,\n'
 || E'                                 CASE WHEN jsonb_array_length(v_ignorados) > 0\n'
 || E'                                      THEN format(\' %s endereço(s) ficaram de fora: já tiveram 3 contagens.\', jsonb_array_length(v_ignorados))\n'
 || E'                                      ELSE \'\' END) END,',
    'decidir (ignorados no lote)');
  EXECUTE d;
END $do$;

-- 5 -------------------------------------------------------------------
DO $do$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_publication_tables
                  WHERE pubname = 'supabase_realtime' AND schemaname = 'public' AND tablename = 'inventario_endereco_rodada') THEN
    ALTER PUBLICATION supabase_realtime ADD TABLE public.inventario_endereco_rodada;
  END IF;
END $do$;
