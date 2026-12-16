-- Movimentos verticais · parte 6: consolidação planejada (F4), tarefas no coletor, alerta de HU em movimento
-- e encaminhamento das telas de HU para os movimentos novos.

-- ───────────── Motor: HU inteira com reserva da própria tarefa ─────────────
DROP FUNCTION IF EXISTS public._fn_mov_hu(uuid, uuid, uuid, uuid, uuid, text, text, uuid, uuid);
CREATE OR REPLACE FUNCTION public._fn_mov_hu(p_tenant uuid, p_usuario uuid, p_hu uuid, p_destino uuid, p_hu_destino uuid,
  p_tipo_codigo text, p_tipo_doc text DEFAULT 'MOV_AVULSO', p_doc uuid DEFAULT NULL, p_tarefa_existente uuid DEFAULT NULL,
  p_reserva_tarefa uuid DEFAULT NULL)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public'
AS $function$
DECLARE h record; l record; v_tarefas jsonb := '{}'::jsonb; v_tarefa uuid; v_total numeric := 0; v_linhas int := 0; v_rec jsonb;
  v_principal uuid; v_res numeric; v_sis boolean;
BEGIN
  SELECT * INTO h FROM public.hu WHERE id = p_hu AND tenant_id = p_tenant FOR UPDATE;
  IF EXISTS (SELECT 1 FROM public.estoque_geral eg WHERE eg.hu_id = p_hu AND eg.quantidade_total > 0
               AND eg.quantidade_bloqueada > COALESCE((SELECT sum(ar.quantidade) FROM public.abast_reserva ar
                                                        WHERE ar.estoque_geral_id = eg.id AND ar.ativa AND ar.tarefa_id = p_reserva_tarefa), 0)) THEN
    PERFORM public._fn_mov_falha('HU_COM_RESERVA',
      format('A HU %s tem saldo reservado para outra tarefa. Use Tirar parte para levar só o que está livre.', h.codigo_hu));
  END IF;
  IF NOT EXISTS (SELECT 1 FROM public.estoque_geral eg WHERE eg.hu_id = p_hu AND eg.quantidade_total > 0) THEN
    PERFORM public._fn_mov_falha('NADA_A_MOVER', format('A HU %s está vazia.', h.codigo_hu));
  END IF;

  IF p_hu_destino IS NULL THEN
    UPDATE public.hu SET endereco_id = p_destino, updated_by = p_usuario WHERE id = p_hu;
  ELSE
    UPDATE public.hu SET status = 'DESMONTADA', disponibilidade = 'DISPONIVEL', encerrada_em = now(), updated_by = p_usuario WHERE id = p_hu;
  END IF;

  FOR l IN SELECT eg.* FROM public.estoque_geral eg WHERE eg.hu_id = p_hu AND eg.quantidade_total > 0 ORDER BY eg.produto_id, eg.id LOOP
    IF p_tarefa_existente IS NOT NULL THEN
      v_tarefa := p_tarefa_existente;
    ELSE
      v_tarefa := (v_tarefas->>l.produto_id::text)::uuid;
      IF v_tarefa IS NULL THEN
        v_tarefa := public._fn_mov_criar_tarefa(p_tenant, l.empresa_id, h.armazem_id, p_tipo_codigo, l.produto_id,
          (SELECT sum(x.quantidade_total) FROM public.estoque_geral x WHERE x.hu_id = p_hu AND x.produto_id = l.produto_id AND x.quantidade_total > 0),
          l.endereco_id, p_destino, p_usuario, p_tipo_doc, p_doc);
        v_tarefas := v_tarefas || jsonb_build_object(l.produto_id::text, v_tarefa);
      END IF;
    END IF;
    v_principal := COALESCE(v_principal, v_tarefa);
    v_sis := p_tarefa_existente IS NOT NULL AND l.produto_id IS DISTINCT FROM (SELECT tr.produto_id FROM public.tarefa tr WHERE tr.id = p_tarefa_existente);
    v_res := 0;
    IF p_reserva_tarefa IS NOT NULL THEN
      SELECT COALESCE(sum(ar.quantidade), 0) INTO v_res FROM public.abast_reserva ar
       WHERE ar.estoque_geral_id = l.id AND ar.ativa AND ar.tarefa_id = p_reserva_tarefa;
      v_res := LEAST(v_res, l.quantidade_total);
      IF v_res > 0 THEN
        PERFORM public._fn_mov_linha(v_tarefa, p_usuario, l.id, v_res, p_destino, COALESCE(p_hu_destino, p_hu), v_sis, p_reserva_tarefa);
      END IF;
    END IF;
    IF l.quantidade_total - v_res > 0 THEN
      PERFORM public._fn_mov_linha(v_tarefa, p_usuario, l.id, l.quantidade_total - v_res, p_destino, COALESCE(p_hu_destino, p_hu), v_sis);
    END IF;
    v_total := v_total + l.quantidade_total; v_linhas := v_linhas + 1;
  END LOOP;

  DELETE FROM public.armz_reserva_endereco WHERE hu_id = p_hu;
  v_rec := public._fn_mov_hu_reconciliar(COALESCE(p_hu_destino, p_hu));
  IF NOT (v_rec->>'ok')::boolean THEN
    PERFORM public._fn_mov_falha('DIVERGENCIA_HU', 'O conteúdo da HU não bate com o estoque depois do movimento. Nada foi gravado. Avise o gestor.',
      jsonb_build_object('reconciliacao', v_rec));
  END IF;
  RETURN jsonb_build_object('tarefa_id', v_principal, 'tarefas', (SELECT COALESCE(jsonb_agg(v), '[]'::jsonb) FROM jsonb_each_text(v_tarefas) x(k, v)),
                            'quantidade', v_total, 'linhas', v_linhas);
END $function$;
REVOKE ALL ON FUNCTION public._fn_mov_hu(uuid, uuid, uuid, uuid, uuid, text, text, uuid, uuid, uuid) FROM PUBLIC, anon, authenticated;

-- Destino: a tarefa planejada não conta como pendência dela mesma
DO $$
DECLARE d text := pg_get_functiondef('public._fn_mov_validar_destino(uuid, uuid, uuid, jsonb)'::regprocedure);
BEGIN
  IF position('ignorar_tarefa_id' IN d) > 0 THEN RETURN; END IF;
  d := replace(d, 'public._fn_mov_pendencias(p_tenant, NULL, ARRAY[v_hu.id], false)',
                  'public._fn_mov_pendencias(p_tenant, NULL, ARRAY[v_hu.id], false, (p_ctx->>''ignorar_tarefa_id'')::uuid)');
  IF position('ignorar_tarefa_id' IN d) = 0 THEN RAISE EXCEPTION '_fn_mov_validar_destino mudou'; END IF;
  EXECUTE d;
END $$;

-- ───────────── Auxiliares das ordens ─────────────
CREATE OR REPLACE FUNCTION public._fn_mov_hu_ocupacao_pct(p_tenant uuid, p_hu uuid)
RETURNS numeric
LANGUAGE sql
STABLE SECURITY DEFINER
SET search_path TO 'public'
AS $function$
  SELECT round(COALESCE(sum(o.fracao), 0) * 100, 1) FROM public._fn_hu_ocupacao(p_tenant, p_hu) o;
$function$;

-- Recalcula o status da ordem a partir das tarefas
CREATE OR REPLACE FUNCTION public._fn_mov_ordem_recalcular(p_ordem uuid)
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public'
AS $function$
DECLARE v_aberta int; v_conc int; v_canc int; v_and int;
BEGIN
  SELECT count(*) FILTER (WHERE etapa = 'AGUARDANDO'), count(*) FILTER (WHERE etapa = 'CONCLUIDA'),
         count(*) FILTER (WHERE etapa = 'CANCELADA'), count(*) FILTER (WHERE etapa = 'EM_MOVIMENTO')
    INTO v_aberta, v_conc, v_canc, v_and
    FROM public.ordem_movimentacao_tarefa WHERE ordem_id = p_ordem;
  UPDATE public.ordem_movimentacao SET
    status = CASE WHEN v_aberta + v_and > 0 THEN CASE WHEN v_conc + v_and > 0 THEN 'EM_EXECUCAO' ELSE 'GERADA' END
                  WHEN v_conc > 0 THEN 'CONCLUIDA' ELSE 'CANCELADA' END,
    concluida_em = CASE WHEN v_aberta + v_and = 0 AND v_conc > 0 THEN COALESCE(concluida_em, now()) END,
    updated_at = now()
   WHERE id = p_ordem AND status <> 'CANCELADA';
END $function$;

-- Encerra uma tarefa planejada sem mover: devolve reservas e a HU fica onde está
CREATE OR REPLACE FUNCTION public._fn_mov_ordem_tarefa_encerrar(p_tarefa uuid, p_usuario uuid, p_motivo text, p_evento text DEFAULT NULL)
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public'
AS $function$
DECLARE m record;
BEGIN
  SELECT * INTO m FROM public.ordem_movimentacao_tarefa WHERE tarefa_id = p_tarefa FOR UPDATE;
  IF m.etapa IN ('CONCLUIDA', 'CANCELADA') THEN RETURN; END IF;
  PERFORM public._fn_abast_liberar(p_tarefa);
  DELETE FROM public.armz_reserva_endereco WHERE hu_id = m.hu_origem_id;
  UPDATE public.hu SET disponibilidade = 'DISPONIVEL', updated_by = p_usuario WHERE id = m.hu_origem_id AND disponibilidade = 'EM_MOVIMENTO';
  PERFORM set_config('app.cancelamento_origem', 'MOVIMENTACAO', true);
  UPDATE public.tarefa SET status = 'CANCELADA', cancelado_por = p_usuario WHERE id = p_tarefa AND status NOT IN ('CONCLUIDA', 'CANCELADA');
  PERFORM set_config('app.cancelamento_origem', '', true);
  UPDATE public.ordem_movimentacao_tarefa SET etapa = 'CANCELADA', motivo = p_motivo, updated_at = now() WHERE tarefa_id = p_tarefa;
  IF p_evento IS NOT NULL THEN
    PERFORM public._fn_hu_evento(m.tenant_id, m.hu_origem_id, p_evento, 'ARMAZENADA', 'ARMAZENADA', p_usuario, p_motivo,
      jsonb_build_object('tarefa_id', p_tarefa, 'ordem_id', m.ordem_id, 'estava', m.etapa));
  END IF;
END $function$;

-- ───────────── Sugestão de consolidação (somente leitura) ─────────────
-- Grupos de HUs com o mesmo produto, lote e validade (e só isso dentro) cuja soma cabe em menos pallets.
CREATE OR REPLACE FUNCTION public._fn_mov_consolidacao_grupos(p_tenant uuid, p_armazem uuid)
RETURNS jsonb
LANGUAGE sql
STABLE SECURITY DEFINER
SET search_path TO 'public'
AS $function$
  WITH cfg AS (SELECT public._fn_armazem_regras(p_tenant, p_armazem) AS r),
  hus AS (
    SELECT h.id, h.codigo_hu, h.empresa_id, h.endereco_id, e.descricao AS endereco, e.nivel, e.rua, e.predio,
           min(hi.produto_id::text)::uuid AS produto_id, min(hi.lote) AS lote, min(hi.data_validade) AS data_validade,
           sum(hi.quantidade) AS quantidade
      FROM public.hu h JOIN public.endereco e ON e.id = h.endereco_id JOIN public.hu_item hi ON hi.hu_id = h.id
     WHERE h.tenant_id = p_tenant AND h.armazem_id = p_armazem AND h.status = 'ARMAZENADA' AND e.tipo_endereco = 'PULMAO'
       AND h.disponibilidade::text NOT IN ('EM_MOVIMENTO', 'BLOQUEADA', 'DESCARTADA')
       AND e.situacao::text NOT IN ('BLOQUEADO', 'BLOQUEADO_INVENTARIO')
     GROUP BY h.id, h.codigo_hu, h.empresa_id, h.endereco_id, e.descricao, e.nivel, e.rua, e.predio
    HAVING count(DISTINCT (hi.produto_id, hi.lote, hi.data_validade)) = 1),
  livres AS (
    SELECT hus.*, pp.un_por_pallet, hus.quantidade / pp.un_por_pallet AS fracao,
           (SELECT min(abs(COALESCE(pe.rua, 0) - COALESCE(hus.rua, 0)) * 1000 + abs(COALESCE(pe.predio, 0) - COALESCE(hus.predio, 0)))
              FROM public.picking_produto pk JOIN public.endereco pe ON pe.id = pk.endereco_id
             WHERE pk.tenant_id = p_tenant AND pk.armazem_id = p_armazem AND pk.produto_id = hus.produto_id AND pk.ativo) AS distancia
      FROM hus CROSS JOIN LATERAL public._fn_hu_padrao_pallet(hus.produto_id) pp
     WHERE pp.tem_padrao AND pp.un_por_pallet > 0
       AND NOT EXISTS (SELECT 1 FROM public.estoque_geral eg WHERE eg.hu_id = hus.id AND eg.quantidade_bloqueada > 0)
       AND jsonb_array_length(public._fn_mov_pendencias(p_tenant, NULL, ARRAY[hus.id], false)) = 0),
  ordenadas AS (
    SELECT l.*, row_number() OVER (PARTITION BY l.empresa_id, l.produto_id, l.lote, l.data_validade
             ORDER BY CASE (SELECT r->'consolidacao'->>'hu_fica' FROM cfg)
                        WHEN 'NIVEL_MAIS_BAIXO' THEN l.nivel::numeric WHEN 'PERTO_PICKING' THEN l.distancia::numeric ELSE -l.fracao END NULLS LAST,
                      -l.fracao, l.codigo_hu) AS ordem,
           count(*) OVER (PARTITION BY l.empresa_id, l.produto_id, l.lote, l.data_validade) AS n
      FROM livres l),
  grupos AS (
    SELECT o.*, first_value(o.id) OVER w AS destino_id, first_value(o.fracao) OVER w AS destino_fracao
      FROM ordenadas o WHERE o.n >= 2
    WINDOW w AS (PARTITION BY o.empresa_id, o.produto_id, o.lote, o.data_validade ORDER BY o.ordem)),
  origens AS (
    SELECT g.*, g.destino_fracao + sum(g.fracao) OVER (PARTITION BY g.destino_id ORDER BY g.fracao, g.codigo_hu
                                                       ROWS BETWEEN UNBOUNDED PRECEDING AND CURRENT ROW) AS acumulado
      FROM grupos g WHERE g.id <> g.destino_id),
  sel AS (SELECT * FROM origens WHERE acumulado <= 1.0001)
  SELECT COALESCE(jsonb_agg(x ORDER BY (x->>'posicoes_liberadas')::int DESC, x->>'sku'), '[]'::jsonb) FROM (
    SELECT jsonb_build_object(
      'produto_id', d.produto_id, 'sku', p.sku, 'produto', p.descricao, 'lote', nullif(d.lote, ''),
      'data_validade', nullif(d.data_validade, DATE '1900-01-01'),
      'hu_destino', jsonb_build_object('hu_id', d.id, 'codigo_hu', d.codigo_hu, 'endereco', d.endereco, 'endereco_id', d.endereco_id,
                                       'ocupacao_pct', round(d.fracao * 100, 1)),
      'hus_origem', jsonb_agg(jsonb_build_object('hu_id', s.id, 'codigo_hu', s.codigo_hu, 'endereco', s.endereco, 'endereco_id', s.endereco_id,
                                                 'quantidade', s.quantidade, 'ocupacao_pct', round(s.fracao * 100, 1)) ORDER BY s.fracao),
      'ocupacao_final_pct', round(max(s.acumulado) * 100, 1),
      'posicoes_liberadas', count(*) FILTER (WHERE s.endereco_id <> d.endereco_id
                                               AND NOT EXISTS (SELECT 1 FROM public.estoque_geral eg WHERE eg.endereco_id = s.endereco_id
                                                                 AND eg.quantidade_total > 0 AND eg.hu_id <> s.id))) AS x
      FROM sel s JOIN ordenadas d ON d.id = s.destino_id JOIN public.produto p ON p.id = d.produto_id
     GROUP BY d.produto_id, p.sku, p.descricao, d.lote, d.data_validade, d.id, d.codigo_hu, d.endereco, d.endereco_id, d.fracao) y;
$function$;

-- ───────────── Web: sugestão, resumo, gerar, painel, detalhe, cancelar, operadores, indicadores ─────────────
CREATE OR REPLACE FUNCTION public.rpc_movimentacao_consolidacao_sugerir(p_armazem_id uuid, p_filtros jsonb DEFAULT '{}'::jsonb)
RETURNS jsonb
LANGUAGE plpgsql
STABLE SECURITY DEFINER
SET search_path TO 'public'
AS $function$
DECLARE v_ctx jsonb; v_tenant uuid; v_g jsonb; v_max numeric;
BEGIN
  v_ctx := public._fn_mov_contexto(ARRAY['web.atividades.movimentacao:READ']);
  IF NOT (v_ctx->>'sucesso')::boolean THEN RETURN v_ctx; END IF;
  v_tenant := (v_ctx->>'tenant_id')::uuid;
  IF NOT EXISTS (SELECT 1 FROM public.armazem a WHERE a.id = p_armazem_id AND a.tenant_id = v_tenant) THEN
    RETURN jsonb_build_object('sucesso', false, 'codigo', 'ARMAZEM_NAO_ENCONTRADO', 'mensagem', 'Armazém não encontrado.');
  END IF;
  v_max := COALESCE((p_filtros->>'ocupacao_max_pct')::numeric,
                    (public._fn_armazem_regras(v_tenant, p_armazem_id)->'consolidacao'->>'ocupacao_max_pct')::numeric);
  SELECT COALESCE(jsonb_agg(g), '[]'::jsonb) INTO v_g
    FROM jsonb_array_elements(public._fn_mov_consolidacao_grupos(v_tenant, p_armazem_id)) g
   WHERE (p_filtros->>'produto_id' IS NULL OR g->>'produto_id' = p_filtros->>'produto_id')
     AND (g->'hu_destino'->>'ocupacao_pct')::numeric < 100
     AND EXISTS (SELECT 1 FROM jsonb_array_elements(g->'hus_origem') o WHERE (o->>'ocupacao_pct')::numeric < v_max);
  RETURN jsonb_build_object('sucesso', true, 'codigo', 'SUGESTAO',
    'mensagem', CASE WHEN jsonb_array_length(v_g) = 0 THEN 'Nenhuma consolidação a sugerir agora.'
                     ELSE format('%s grupo(s) podem ser consolidados.', jsonb_array_length(v_g)) END,
    'dados', jsonb_build_object('grupos', v_g, 'ocupacao_max_pct', v_max,
      'posicoes_liberaveis', (SELECT COALESCE(sum((g->>'posicoes_liberadas')::int), 0) FROM jsonb_array_elements(v_g) g)));
END $function$;

CREATE OR REPLACE FUNCTION public.rpc_movimentacao_ocupacao_resumo(p_armazem_id uuid)
RETURNS jsonb
LANGUAGE plpgsql
STABLE SECURITY DEFINER
SET search_path TO 'public'
AS $function$
DECLARE v_ctx jsonb; v_tenant uuid; v_max numeric; v_r jsonb;
BEGIN
  v_ctx := public._fn_mov_contexto(ARRAY['web.atividades.movimentacao:READ']);
  IF NOT (v_ctx->>'sucesso')::boolean THEN RETURN v_ctx; END IF;
  v_tenant := (v_ctx->>'tenant_id')::uuid;
  IF NOT EXISTS (SELECT 1 FROM public.armazem a WHERE a.id = p_armazem_id AND a.tenant_id = v_tenant) THEN
    RETURN jsonb_build_object('sucesso', false, 'codigo', 'ARMAZEM_NAO_ENCONTRADO', 'mensagem', 'Armazém não encontrado.');
  END IF;
  v_max := (public._fn_armazem_regras(v_tenant, p_armazem_id)->'consolidacao'->>'ocupacao_max_pct')::numeric;
  WITH pul AS (SELECT e.id, GREATEST(COALESCE(e.total_pallet, 0), 1) AS posicoes FROM public.endereco e
                WHERE e.tenant_id = v_tenant AND e.armazem_id = p_armazem_id AND e.tipo_endereco = 'PULMAO' AND e.ativo),
       hus AS (SELECT h.id, h.endereco_id, h.disponibilidade FROM public.hu h
                WHERE h.tenant_id = v_tenant AND h.armazem_id = p_armazem_id AND h.status = 'ARMAZENADA')
  SELECT jsonb_build_object(
    'pulmoes', (SELECT count(*) FROM pul),
    'posicoes', (SELECT COALESCE(sum(posicoes), 0) FROM pul),
    'hus_armazenadas', (SELECT count(*) FROM hus),
    'pulmoes_com_saldo_solto', (SELECT count(DISTINCT eg.endereco_id) FROM public.estoque_geral eg JOIN pul ON pul.id = eg.endereco_id
                                 WHERE eg.quantidade_total > 0 AND eg.hu_id = public.hu_padrao()),
    'pulmoes_com_saldo', (SELECT count(DISTINCT eg.endereco_id) FROM public.estoque_geral eg JOIN pul ON pul.id = eg.endereco_id WHERE eg.quantidade_total > 0),
    'hus_abaixo_pct', (SELECT count(*) FROM hus WHERE public._fn_mov_hu_ocupacao_pct(v_tenant, hus.id) BETWEEN 0.01 AND v_max - 0.01),
    'ocupacao_max_pct', v_max,
    'skus_fragmentados', (SELECT count(*) FROM (SELECT eg.produto_id FROM public.estoque_geral eg JOIN pul ON pul.id = eg.endereco_id
                                                 WHERE eg.quantidade_total > 0 GROUP BY eg.produto_id HAVING count(DISTINCT eg.endereco_id) > 1) x),
    'posicoes_liberaveis', (SELECT COALESCE(sum((g->>'posicoes_liberadas')::int), 0)
                              FROM jsonb_array_elements(public._fn_mov_consolidacao_grupos(v_tenant, p_armazem_id)) g),
    'hus_em_movimento', (SELECT count(*) FROM hus WHERE disponibilidade::text = 'EM_MOVIMENTO'),
    'hus_com_divergencia', (SELECT count(*) FROM hus WHERE NOT (public._fn_mov_hu_reconciliar(hus.id)->>'ok')::boolean),
    'tarefas_abertas', (SELECT count(*) FROM public.ordem_movimentacao_tarefa m JOIN public.ordem_movimentacao o ON o.id = m.ordem_id
                         WHERE o.armazem_id = p_armazem_id AND m.etapa IN ('AGUARDANDO', 'EM_MOVIMENTO'))) INTO v_r;
  RETURN jsonb_build_object('sucesso', true, 'codigo', 'RESUMO', 'mensagem', 'Resumo do pulmão.', 'dados', v_r);
END $function$;

-- p_itens: [{acao: 'JUNTAR', hu_origem_id, hu_destino_id} | {acao: 'MOVER_HU', hu_origem_id, endereco_destino_id}]
CREATE OR REPLACE FUNCTION public.rpc_movimentacao_gerar(p_armazem_id uuid, p_tipo text, p_itens jsonb, p_id_operacao uuid DEFAULT NULL,
  p_atribuir_a uuid DEFAULT NULL, p_observacao text DEFAULT NULL, p_prioridade text DEFAULT 'NORMAL', p_origem text DEFAULT 'SUGESTAO')
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public'
AS $function$
DECLARE v_ctx jsonb; v_tenant uuid; v_usuario uuid; v_r jsonb; v_arm record; v_ordem uuid; v_num bigint; i jsonb; h record;
  v_dest uuid; v_v jsonb; v_t uuid; v_recusados jsonb := '[]'::jsonb; v_geradas jsonb := '[]'::jsonb; v_acao text; l record;
  v_tipo_codigo text; v_pend jsonb; v_prod uuid; v_qtd numeric; v_usados uuid[] := '{}'; v_d_id uuid; v_d_cod text; v_d_status text;
BEGIN
  v_ctx := public._fn_mov_contexto(ARRAY['web.atividades.movimentacao.gerar:EXECUTE']);
  IF NOT (v_ctx->>'sucesso')::boolean THEN RETURN v_ctx; END IF;
  v_tenant := (v_ctx->>'tenant_id')::uuid; v_usuario := (v_ctx->>'usuario_id')::uuid;
  v_r := public._fn_mov_op_ler(v_tenant, p_id_operacao);
  IF v_r IS NOT NULL THEN RETURN v_r; END IF;

  BEGIN
    SELECT a.* INTO v_arm FROM public.armazem a WHERE a.id = p_armazem_id AND a.tenant_id = v_tenant;
    IF NOT FOUND THEN PERFORM public._fn_mov_falha('ARMAZEM_NAO_ENCONTRADO', 'Armazém não encontrado.'); END IF;
    IF p_tipo NOT IN ('CONSOLIDACAO', 'REALOCACAO', 'ESVAZIAR_ENDERECO') THEN PERFORM public._fn_mov_falha('TIPO_INVALIDO', 'Tipo de ordem inválido.'); END IF;
    IF COALESCE(p_prioridade, 'NORMAL') NOT IN ('NORMAL', 'ALTA', 'URGENTE') THEN PERFORM public._fn_mov_falha('PRIORIDADE_INVALIDA', 'Prioridade inválida.'); END IF;
    IF p_itens IS NULL OR jsonb_typeof(p_itens) <> 'array' OR jsonb_array_length(p_itens) = 0 THEN
      PERFORM public._fn_mov_falha('NADA_A_MOVER', 'Escolha ao menos um movimento.');
    END IF;
    IF p_atribuir_a IS NOT NULL AND NOT EXISTS (SELECT 1 FROM public.usuario u WHERE u.id = p_atribuir_a AND u.tenant_id = v_tenant AND u.ativo) THEN
      PERFORM public._fn_mov_falha('OPERADOR_INVALIDO', 'O operador escolhido não está ativo nesta empresa.');
    END IF;
    PERFORM pg_advisory_xact_lock(hashtextextended('mov_ordem:' || v_tenant::text, 0));
    SELECT COALESCE(max(numero), 0) + 1 INTO v_num FROM public.ordem_movimentacao WHERE tenant_id = v_tenant;

    FOR i IN SELECT * FROM jsonb_array_elements(p_itens) LOOP
      v_acao := upper(COALESCE(i->>'acao', ''));
      SELECT * INTO h FROM public.hu WHERE id = (i->>'hu_origem_id')::uuid AND tenant_id = v_tenant FOR UPDATE;
      IF NOT FOUND OR h.id IS NULL OR h.status::text <> 'ARMAZENADA' OR h.armazem_id IS DISTINCT FROM p_armazem_id THEN
        v_recusados := v_recusados || jsonb_build_object('item', i, 'codigo', 'HU_NAO_ARMAZENADA', 'mensagem', 'HU não está armazenada neste armazém.'); CONTINUE;
      END IF;
      IF h.id = ANY (v_usados) THEN
        v_recusados := v_recusados || jsonb_build_object('item', i, 'codigo', 'HU_REPETIDA', 'mensagem', format('A HU %s já está em outro movimento desta ordem.', h.codigo_hu)); CONTINUE;
      END IF;
      IF h.disponibilidade::text IN ('EM_MOVIMENTO', 'BLOQUEADA', 'DESCARTADA')
         OR EXISTS (SELECT 1 FROM public.estoque_geral eg WHERE eg.hu_id = h.id AND eg.quantidade_bloqueada > 0) THEN
        v_recusados := v_recusados || jsonb_build_object('item', i, 'codigo', 'HU_COM_RESERVA', 'mensagem', format('A HU %s tem saldo reservado ou está em movimento.', h.codigo_hu)); CONTINUE;
      END IF;
      v_pend := public._fn_mov_pendencias(v_tenant, ARRAY[h.endereco_id], ARRAY[h.id], false);
      IF jsonb_array_length(v_pend) > 0 THEN
        v_recusados := v_recusados || jsonb_build_object('item', i, 'codigo', 'HU_COM_TAREFA', 'mensagem', format('A HU %s tem tarefa aberta.', h.codigo_hu), 'pendencias', v_pend); CONTINUE;
      END IF;
      v_d_id := NULL; v_d_cod := NULL; v_d_status := NULL;
      IF v_acao = 'JUNTAR' THEN
        SELECT hd.id, hd.codigo_hu, hd.status::text, hd.endereco_id INTO v_d_id, v_d_cod, v_d_status, v_dest
          FROM public.hu hd WHERE hd.id = (i->>'hu_destino_id')::uuid AND hd.tenant_id = v_tenant;
        IF v_d_id IS NULL OR v_d_status <> 'ARMAZENADA' OR v_d_id = ANY (v_usados) OR v_d_id = h.id THEN
          v_recusados := v_recusados || jsonb_build_object('item', i, 'codigo', 'HU_NAO_ARMAZENADA', 'mensagem', 'HU de destino não está armazenada.'); CONTINUE;
        END IF;
        v_tipo_codigo := 'MOV-CONS';
        v_v := public._fn_mov_validar_destino(v_tenant, p_armazem_id, v_dest, jsonb_build_object('modo', 'HU_EXISTENTE', 'hu_id', h.id,
                 'hu_destino_id', v_d_id, 'empresa_id', h.empresa_id, 'itens', public._fn_hu_itens_json(h.id)));
      ELSIF v_acao = 'MOVER_HU' THEN
        v_dest := (i->>'endereco_destino_id')::uuid; v_tipo_codigo := 'MOV-HU';
        v_v := public._fn_mov_validar_destino(v_tenant, p_armazem_id, v_dest,
                 jsonb_build_object('modo', 'HU_INTEIRA', 'hu_id', h.id, 'origem_endereco_id', h.endereco_id));
      ELSE
        v_recusados := v_recusados || jsonb_build_object('item', i, 'codigo', 'ACAO_INVALIDA', 'mensagem', 'Ação de ordem não suportada: use MOVER_HU ou JUNTAR.'); CONTINUE;
      END IF;
      IF NOT (v_v->>'aceito')::boolean THEN
        v_recusados := v_recusados || jsonb_build_object('item', i, 'codigo', v_v->>'codigo', 'mensagem', v_v->>'mensagem'); CONTINUE;
      END IF;

      IF v_ordem IS NULL THEN
        INSERT INTO public.ordem_movimentacao (tenant_id, empresa_id, armazem_id, numero, tipo, origem, prioridade, observacao, created_by, updated_by)
        VALUES (v_tenant, v_arm.empresa_id, p_armazem_id, v_num, p_tipo, CASE WHEN p_origem = 'MANUAL' THEN 'MANUAL' ELSE 'SUGESTAO' END,
                COALESCE(p_prioridade, 'NORMAL'), nullif(btrim(p_observacao), ''), v_usuario, v_usuario)
        RETURNING id INTO v_ordem;
      END IF;
      SELECT min(hi.produto_id::text)::uuid, sum(hi.quantidade) INTO v_prod, v_qtd FROM public.hu_item hi WHERE hi.hu_id = h.id;
      v_t := public._fn_mov_criar_tarefa(v_tenant, h.empresa_id, p_armazem_id, v_tipo_codigo, v_prod, v_qtd, h.endereco_id, v_dest, v_usuario,
                                         'ORDEM_MOVIMENTACAO', v_ordem, 'CRIADA');
      UPDATE public.tarefa SET prioridade_tarefa = CASE p_prioridade WHEN 'URGENTE' THEN 'URGENTE' WHEN 'ALTA' THEN 'ALTA' ELSE 'NORMAL' END::public.enum_prioridade_onda
       WHERE id = v_t;
      FOR l IN SELECT eg.* FROM public.estoque_geral eg WHERE eg.hu_id = h.id AND eg.quantidade_total > 0 ORDER BY eg.id LOOP
        PERFORM public._fn_abast_reservar(v_t, l.id, 'MOVIMENTO', l.quantidade_disponivel);
      END LOOP;
      IF v_acao = 'MOVER_HU' THEN
        DELETE FROM public.armz_reserva_endereco WHERE hu_id = h.id;
        INSERT INTO public.armz_reserva_endereco (tenant_id, endereco_id, hu_id, usuario_id, expira_em)
        VALUES (v_tenant, v_dest, h.id, v_usuario, now() + interval '7 days');
      END IF;
      INSERT INTO public.ordem_movimentacao_tarefa (tarefa_id, tenant_id, ordem_id, acao, hu_origem_id, hu_destino_id, endereco_origem_id,
        endereco_destino_id, produto_id, quantidade_planejada)
      VALUES (v_t, v_tenant, v_ordem, v_acao, h.id, v_d_id, h.endereco_id, v_dest, v_prod, v_qtd);
      IF p_atribuir_a IS NOT NULL THEN
        PERFORM public._fn_atribuicao_abrir(v_t, p_atribuir_a, 'CONVOCACAO_GESTOR', v_usuario, now());
        UPDATE public.tarefa SET status = 'ATRIBUIDA' WHERE id = v_t;
      END IF;
      v_usados := v_usados || h.id || v_d_id;
      v_geradas := v_geradas || jsonb_build_object('tarefa_id', v_t, 'acao', v_acao, 'hu_origem', h.codigo_hu, 'hu_destino', v_d_cod,
                                                   'destino', v_v->>'endereco', 'quantidade', v_qtd);
    END LOOP;

    IF v_ordem IS NULL THEN
      v_r := jsonb_build_object('sucesso', false, 'codigo', 'NADA_GERADO', 'mensagem', 'Nenhum movimento pôde ser gerado. Veja o motivo de cada um.',
                                'dados', jsonb_build_object('recusados', v_recusados));
    ELSE
      v_r := jsonb_build_object('sucesso', true, 'codigo', 'ORDEM_GERADA',
        'mensagem', format('Ordem %s gerada com %s tarefa(s).%s', v_num, jsonb_array_length(v_geradas),
                           CASE WHEN jsonb_array_length(v_recusados) > 0 THEN format(' %s item(ns) ficaram de fora.', jsonb_array_length(v_recusados)) ELSE '' END),
        'dados', jsonb_build_object('ordem_id', v_ordem, 'numero', v_num, 'tarefas', v_geradas, 'recusados', v_recusados));
    END IF;
  EXCEPTION WHEN others THEN
    v_r := public._fn_mov_erro_json(SQLSTATE, SQLERRM); IF v_r IS NULL THEN RAISE; END IF;
  END;
  RETURN public._fn_mov_op_gravar(v_tenant, p_id_operacao, 'rpc_movimentacao_gerar', v_usuario, p_armazem_id, v_r);
END $function$;

CREATE OR REPLACE FUNCTION public.rpc_movimentacao_painel(p_armazem_id uuid, p_status text DEFAULT NULL, p_pagina integer DEFAULT 1, p_tamanho integer DEFAULT 50)
RETURNS jsonb
LANGUAGE plpgsql
STABLE SECURITY DEFINER
SET search_path TO 'public'
AS $function$
DECLARE v_ctx jsonb; v_tenant uuid; v_tam int := LEAST(GREATEST(COALESCE(p_tamanho, 50), 1), 200); v_pag int := GREATEST(COALESCE(p_pagina, 1), 1);
BEGIN
  v_ctx := public._fn_mov_contexto(ARRAY['web.atividades.movimentacao:READ']);
  IF NOT (v_ctx->>'sucesso')::boolean THEN RETURN v_ctx; END IF;
  v_tenant := (v_ctx->>'tenant_id')::uuid;
  RETURN jsonb_build_object('sucesso', true, 'codigo', 'PAINEL', 'mensagem', 'Ordens de movimentação.', 'dados', jsonb_build_object(
    'total', (SELECT count(*) FROM public.ordem_movimentacao o WHERE o.tenant_id = v_tenant AND o.armazem_id = p_armazem_id
               AND (p_status IS NULL OR o.status = p_status)),
    'pagina', v_pag, 'tamanho', v_tam,
    'itens', COALESCE((SELECT jsonb_agg(x ORDER BY (x->>'numero')::bigint DESC) FROM (
      SELECT jsonb_build_object('ordem_id', o.id, 'numero', o.numero, 'tipo', o.tipo, 'status', o.status, 'origem', o.origem,
               'prioridade', o.prioridade, 'criada_em', o.created_at, 'criada_por', u.nome, 'concluida_em', o.concluida_em,
               'tarefas', (SELECT count(*) FROM public.ordem_movimentacao_tarefa m WHERE m.ordem_id = o.id),
               'concluidas', (SELECT count(*) FROM public.ordem_movimentacao_tarefa m WHERE m.ordem_id = o.id AND m.etapa = 'CONCLUIDA'),
               'em_movimento', (SELECT count(*) FROM public.ordem_movimentacao_tarefa m WHERE m.ordem_id = o.id AND m.etapa = 'EM_MOVIMENTO'),
               'canceladas', (SELECT count(*) FROM public.ordem_movimentacao_tarefa m WHERE m.ordem_id = o.id AND m.etapa = 'CANCELADA')) AS x
        FROM public.ordem_movimentacao o LEFT JOIN public.usuario u ON u.id = o.created_by
       WHERE o.tenant_id = v_tenant AND o.armazem_id = p_armazem_id AND (p_status IS NULL OR o.status = p_status)
       ORDER BY o.numero DESC LIMIT v_tam OFFSET (v_pag - 1) * v_tam) y), '[]'::jsonb)));
END $function$;

CREATE OR REPLACE FUNCTION public.rpc_movimentacao_detalhe(p_ordem_id uuid)
RETURNS jsonb
LANGUAGE plpgsql
STABLE SECURITY DEFINER
SET search_path TO 'public'
AS $function$
DECLARE v_ctx jsonb; v_tenant uuid; o record;
BEGIN
  v_ctx := public._fn_mov_contexto(ARRAY['web.atividades.movimentacao:READ']);
  IF NOT (v_ctx->>'sucesso')::boolean THEN RETURN v_ctx; END IF;
  v_tenant := (v_ctx->>'tenant_id')::uuid;
  SELECT * INTO o FROM public.ordem_movimentacao WHERE id = p_ordem_id AND tenant_id = v_tenant;
  IF NOT FOUND THEN RETURN jsonb_build_object('sucesso', false, 'codigo', 'ORDEM_NAO_ENCONTRADA', 'mensagem', 'Ordem não encontrada.'); END IF;
  RETURN jsonb_build_object('sucesso', true, 'codigo', 'DETALHE', 'mensagem', format('Ordem %s.', o.numero), 'dados', jsonb_build_object(
    'ordem', to_jsonb(o),
    'tarefas', COALESCE((SELECT jsonb_agg(jsonb_build_object('tarefa_id', m.tarefa_id, 'acao', m.acao, 'etapa', m.etapa,
        'hu_origem', ho.codigo_hu, 'hu_destino', hd.codigo_hu, 'origem', eo.descricao, 'destino', ed.descricao,
        'sku', p.sku, 'produto', p.descricao, 'quantidade_planejada', m.quantidade_planejada, 'quantidade_executada', m.quantidade_executada,
        'coletada_em', m.coletada_em, 'motivo', m.motivo, 'status_tarefa', t.status,
        'operador', (SELECT u.nome FROM public.tarefa_atribuicao ta JOIN public.usuario u ON u.id = ta.usuario_id
                      WHERE ta.tarefa_id = m.tarefa_id ORDER BY ta.liberado_em IS NULL DESC, ta.id DESC LIMIT 1),
        'eventos', (SELECT COALESCE(jsonb_agg(jsonb_build_object('evento', he.evento, 'em', he.created_at, 'observacao', he.observacao) ORDER BY he.created_at), '[]'::jsonb)
                      FROM public.hu_evento he WHERE he.hu_id = m.hu_origem_id AND he.created_at >= o.created_at))
        ORDER BY m.created_at)
      FROM public.ordem_movimentacao_tarefa m JOIN public.tarefa t ON t.id = m.tarefa_id
      LEFT JOIN public.hu ho ON ho.id = m.hu_origem_id LEFT JOIN public.hu hd ON hd.id = m.hu_destino_id
      LEFT JOIN public.endereco eo ON eo.id = m.endereco_origem_id LEFT JOIN public.endereco ed ON ed.id = m.endereco_destino_id
      LEFT JOIN public.produto p ON p.id = m.produto_id
     WHERE m.ordem_id = o.id), '[]'::jsonb)));
END $function$;

CREATE OR REPLACE FUNCTION public.rpc_movimentacao_cancelar(p_ordem_id uuid, p_motivo text, p_id_operacao uuid DEFAULT NULL)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public'
AS $function$
DECLARE v_ctx jsonb; v_tenant uuid; v_usuario uuid; v_r jsonb; o record; m record; v_n int := 0;
BEGIN
  v_ctx := public._fn_mov_contexto(ARRAY['web.atividades.movimentacao.cancelar:EXECUTE']);
  IF NOT (v_ctx->>'sucesso')::boolean THEN RETURN v_ctx; END IF;
  v_tenant := (v_ctx->>'tenant_id')::uuid; v_usuario := (v_ctx->>'usuario_id')::uuid;
  v_r := public._fn_mov_op_ler(v_tenant, p_id_operacao);
  IF v_r IS NOT NULL THEN RETURN v_r; END IF;
  SELECT * INTO o FROM public.ordem_movimentacao WHERE id = p_ordem_id AND tenant_id = v_tenant FOR UPDATE;
  IF NOT FOUND THEN
    v_r := jsonb_build_object('sucesso', false, 'codigo', 'ORDEM_NAO_ENCONTRADA', 'mensagem', 'Ordem não encontrada.');
  ELSIF nullif(btrim(COALESCE(p_motivo, '')), '') IS NULL THEN
    v_r := jsonb_build_object('sucesso', false, 'codigo', 'MOTIVO_OBRIGATORIO', 'mensagem', 'Informe o motivo do cancelamento.');
  ELSIF o.status IN ('CONCLUIDA', 'CANCELADA') THEN
    v_r := jsonb_build_object('sucesso', false, 'codigo', 'ORDEM_ENCERRADA', 'mensagem', 'A ordem já está encerrada.');
  ELSE
    FOR m IN SELECT * FROM public.ordem_movimentacao_tarefa WHERE ordem_id = o.id AND etapa IN ('AGUARDANDO', 'EM_MOVIMENTO') ORDER BY tarefa_id LOOP
      PERFORM public._fn_mov_ordem_tarefa_encerrar(m.tarefa_id, v_usuario, btrim(p_motivo),
        CASE WHEN m.etapa = 'EM_MOVIMENTO' THEN 'DEVOLVIDA_ORIGEM' END);
      v_n := v_n + 1;
    END LOOP;
    IF EXISTS (SELECT 1 FROM public.ordem_movimentacao_tarefa WHERE ordem_id = o.id AND etapa = 'CONCLUIDA') THEN
      PERFORM public._fn_mov_ordem_recalcular(o.id);
    ELSE
      UPDATE public.ordem_movimentacao SET status = 'CANCELADA', cancelada_em = now(), cancelada_por = v_usuario,
             motivo_cancelamento = btrim(p_motivo), updated_by = v_usuario, updated_at = now() WHERE id = o.id;
    END IF;
    v_r := jsonb_build_object('sucesso', true, 'codigo', 'ORDEM_CANCELADA',
      'mensagem', format('%s tarefa(s) cancelada(s). As reservas foram devolvidas e as HUs ficam onde estão no sistema.', v_n),
      'dados', jsonb_build_object('ordem_id', o.id, 'canceladas', v_n));
  END IF;
  RETURN public._fn_mov_op_gravar(v_tenant, p_id_operacao, 'rpc_movimentacao_cancelar', v_usuario, o.armazem_id, v_r);
END $function$;

CREATE OR REPLACE FUNCTION public.rpc_movimentacao_cancelar_tarefa(p_tarefa_id uuid, p_motivo text)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public'
AS $function$
DECLARE v_ctx jsonb; v_tenant uuid; v_usuario uuid; m record;
BEGIN
  v_ctx := public._fn_mov_contexto(ARRAY['web.atividades.movimentacao.cancelar:EXECUTE']);
  IF NOT (v_ctx->>'sucesso')::boolean THEN RETURN v_ctx; END IF;
  v_tenant := (v_ctx->>'tenant_id')::uuid; v_usuario := (v_ctx->>'usuario_id')::uuid;
  SELECT * INTO m FROM public.ordem_movimentacao_tarefa WHERE tarefa_id = p_tarefa_id AND tenant_id = v_tenant;
  IF NOT FOUND THEN RETURN jsonb_build_object('sucesso', false, 'codigo', 'TAREFA_NAO_ENCONTRADA', 'mensagem', 'Tarefa de movimentação não encontrada.'); END IF;
  IF nullif(btrim(COALESCE(p_motivo, '')), '') IS NULL THEN
    RETURN jsonb_build_object('sucesso', false, 'codigo', 'MOTIVO_OBRIGATORIO', 'mensagem', 'Informe o motivo do cancelamento.');
  END IF;
  IF m.etapa IN ('CONCLUIDA', 'CANCELADA') THEN
    RETURN jsonb_build_object('sucesso', false, 'codigo', 'TAREFA_ENCERRADA', 'mensagem', 'A tarefa já está encerrada.');
  END IF;
  PERFORM public._fn_mov_ordem_tarefa_encerrar(p_tarefa_id, v_usuario, btrim(p_motivo), CASE WHEN m.etapa = 'EM_MOVIMENTO' THEN 'DEVOLVIDA_ORIGEM' END);
  PERFORM public._fn_mov_ordem_recalcular(m.ordem_id);
  RETURN jsonb_build_object('sucesso', true, 'codigo', 'TAREFA_CANCELADA', 'mensagem', 'Tarefa cancelada. A reserva foi devolvida.',
    'dados', jsonb_build_object('tarefa_id', p_tarefa_id, 'ordem_id', m.ordem_id));
END $function$;

-- Gestor encerra tarefa abandonada com a HU lida: no sistema a HU nunca saiu da origem; volta a ficar disponível
CREATE OR REPLACE FUNCTION public.rpc_movimentacao_hu_devolver_origem(p_tarefa_id uuid, p_motivo text)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public'
AS $function$
DECLARE v_ctx jsonb; v_tenant uuid; v_usuario uuid; m record; v_cod text; v_end text;
BEGIN
  v_ctx := public._fn_mov_contexto(ARRAY['web.atividades.movimentacao.cancelar:EXECUTE']);
  IF NOT (v_ctx->>'sucesso')::boolean THEN RETURN v_ctx; END IF;
  v_tenant := (v_ctx->>'tenant_id')::uuid; v_usuario := (v_ctx->>'usuario_id')::uuid;
  SELECT * INTO m FROM public.ordem_movimentacao_tarefa WHERE tarefa_id = p_tarefa_id AND tenant_id = v_tenant;
  IF NOT FOUND THEN RETURN jsonb_build_object('sucesso', false, 'codigo', 'TAREFA_NAO_ENCONTRADA', 'mensagem', 'Tarefa de movimentação não encontrada.'); END IF;
  IF nullif(btrim(COALESCE(p_motivo, '')), '') IS NULL THEN
    RETURN jsonb_build_object('sucesso', false, 'codigo', 'MOTIVO_OBRIGATORIO', 'mensagem', 'Informe o motivo.');
  END IF;
  IF m.etapa <> 'EM_MOVIMENTO' THEN
    RETURN jsonb_build_object('sucesso', false, 'codigo', 'HU_NAO_ESTA_EM_MOVIMENTO', 'mensagem', 'A HU desta tarefa não está em movimento.');
  END IF;
  PERFORM public._fn_mov_ordem_tarefa_encerrar(p_tarefa_id, v_usuario, btrim(p_motivo), 'DEVOLVIDA_ORIGEM');
  PERFORM public._fn_mov_ordem_recalcular(m.ordem_id);
  SELECT h.codigo_hu, e.descricao INTO v_cod, v_end FROM public.hu h LEFT JOIN public.endereco e ON e.id = h.endereco_id WHERE h.id = m.hu_origem_id;
  RETURN jsonb_build_object('sucesso', true, 'codigo', 'HU_DEVOLVIDA_ORIGEM',
    'mensagem', format('Tarefa encerrada. A HU %s volta para %s; confira se ela está fisicamente lá.', v_cod, v_end),
    'dados', jsonb_build_object('tarefa_id', p_tarefa_id, 'hu', v_cod, 'endereco', v_end));
END $function$;

CREATE OR REPLACE FUNCTION public.rpc_movimentacao_operadores()
RETURNS jsonb
LANGUAGE plpgsql
STABLE SECURITY DEFINER
SET search_path TO 'public'
AS $function$
DECLARE v_ctx jsonb; v_tenant uuid;
BEGIN
  v_ctx := public._fn_mov_contexto(ARRAY['web.atividades.movimentacao:READ']);
  IF NOT (v_ctx->>'sucesso')::boolean THEN RETURN v_ctx; END IF;
  v_tenant := (v_ctx->>'tenant_id')::uuid;
  RETURN jsonb_build_object('sucesso', true, 'codigo', 'OPERADORES', 'mensagem', 'Operadores.', 'dados', COALESCE((
    SELECT jsonb_agg(x.j ORDER BY x.nome) FROM (
      SELECT u.nome, jsonb_build_object('id', u.id, 'nome', u.nome,
               'mover_hu', public.fn_usuario_tem_permissao(u.id, 'coletor.movimentos.pulmao.mover-hu', 'EXECUTE'),
               'juntar', public.fn_usuario_tem_permissao(u.id, 'coletor.movimentos.pulmao.juntar', 'EXECUTE')) AS j
        FROM public.usuario u
       WHERE u.tenant_id = v_tenant AND u.ativo
         AND (public.fn_usuario_tem_permissao(u.id, 'coletor.movimentos.pulmao.mover-hu', 'EXECUTE')
              OR public.fn_usuario_tem_permissao(u.id, 'coletor.movimentos.pulmao.juntar', 'EXECUTE'))) x), '[]'::jsonb));
END $function$;

CREATE OR REPLACE FUNCTION public.rpc_movimentacao_indicadores(p_armazem_id uuid, p_data_de date, p_data_ate date)
RETURNS jsonb
LANGUAGE plpgsql
STABLE SECURITY DEFINER
SET search_path TO 'public'
AS $function$
DECLARE v_ctx jsonb; v_tenant uuid; v_ini timestamptz; v_fim timestamptz;
BEGIN
  v_ctx := public._fn_mov_contexto(ARRAY['web.atividades.movimentacao:READ']);
  IF NOT (v_ctx->>'sucesso')::boolean THEN RETURN v_ctx; END IF;
  v_tenant := (v_ctx->>'tenant_id')::uuid;
  IF p_data_de IS NULL OR p_data_ate IS NULL OR p_data_ate < p_data_de OR p_data_ate - p_data_de > 366 THEN
    RETURN jsonb_build_object('sucesso', false, 'codigo', 'PERIODO_INVALIDO', 'mensagem', 'Escolha um período de até um ano.');
  END IF;
  v_ini := (p_data_de::timestamp AT TIME ZONE 'America/Fortaleza'); v_fim := ((p_data_ate + 1)::timestamp AT TIME ZONE 'America/Fortaleza');
  RETURN jsonb_build_object('sucesso', true, 'codigo', 'INDICADORES', 'mensagem', 'Indicadores de movimentação.', 'dados', jsonb_build_object(
    'movimentos', COALESCE((SELECT jsonb_object_agg(x.codigo, x.n) FROM (
        SELECT tt.codigo, count(*) AS n FROM public.tarefa t JOIN public.tipo_tarefa tt ON tt.id = t.tipo_tarefa_id
         WHERE t.tenant_id = v_tenant AND t.armazem_id = p_armazem_id AND t.status = 'CONCLUIDA' AND t.concluido_em >= v_ini AND t.concluido_em < v_fim
           AND (tt.codigo LIKE 'MOV-%' OR (tt.codigo = 'ABAST' AND EXISTS (SELECT 1 FROM public.abastecimento a WHERE a.id = t.id_documento_origem AND a.tipo = 'AVULSO')))
           AND t.tipo_documento_origem IS DISTINCT FROM 'MOV_DESFAZER'
         GROUP BY tt.codigo) x), '{}'::jsonb),
    'desfeitos', (SELECT count(DISTINCT t.id_documento_origem) FROM public.tarefa t
                   WHERE t.tenant_id = v_tenant AND t.armazem_id = p_armazem_id AND t.tipo_documento_origem = 'MOV_DESFAZER'
                     AND t.criado_em >= v_ini AND t.criado_em < v_fim),
    'recusas_por_codigo', COALESCE((SELECT jsonb_object_agg(x.codigo, x.n) FROM (
        SELECT COALESCE(o.codigo, 'SEM_CODIGO') AS codigo, count(*) AS n FROM public.mov_operacao o
         WHERE o.tenant_id = v_tenant AND o.armazem_id = p_armazem_id AND NOT o.sucesso AND o.created_at >= v_ini AND o.created_at < v_fim
         GROUP BY 1) x), '{}'::jsonb),
    'destino_trocado', (SELECT count(*) FROM public.hu_evento he JOIN public.hu h ON h.id = he.hu_id
                         WHERE he.tenant_id = v_tenant AND h.armazem_id = p_armazem_id AND (he.dados->>'destino_trocado')::boolean
                           AND he.created_at >= v_ini AND he.created_at < v_fim),
    'posicoes_liberadas', (SELECT count(*) FROM public.ordem_movimentacao_tarefa m JOIN public.tarefa t ON t.id = m.tarefa_id
                            WHERE m.tenant_id = v_tenant AND t.armazem_id = p_armazem_id AND m.acao = 'JUNTAR' AND m.etapa = 'CONCLUIDA'
                              AND m.endereco_origem_id <> m.endereco_destino_id AND t.concluido_em >= v_ini AND t.concluido_em < v_fim),
    'hus_em_movimento_agora', (SELECT count(*) FROM public.hu h WHERE h.tenant_id = v_tenant AND h.armazem_id = p_armazem_id
                                AND h.status = 'ARMAZENADA' AND h.disponibilidade::text = 'EM_MOVIMENTO'),
    'reconciliacao', (SELECT l.resultado || jsonb_build_object('em', l.executado_em) FROM public.log_cron_execucao l
                       WHERE l.tenant_id = v_tenant AND l.nome_cron = 'cron_mov_reconciliar_hu' ORDER BY l.executado_em DESC LIMIT 1)));
END $function$;

-- ───────────── Coletor: tarefas das ordens ─────────────
CREATE OR REPLACE FUNCTION public.rpc_coletor_mov_tarefas_listar(p_armazem_id uuid)
RETURNS jsonb
LANGUAGE plpgsql
STABLE SECURITY DEFINER
SET search_path TO 'public'
AS $function$
DECLARE v_ctx jsonb; v_tenant uuid; v_usuario uuid;
BEGIN
  v_ctx := public._fn_mov_contexto(ARRAY['coletor.movimentos.pulmao:READ']);
  IF NOT (v_ctx->>'sucesso')::boolean THEN RETURN v_ctx; END IF;
  v_tenant := (v_ctx->>'tenant_id')::uuid; v_usuario := (v_ctx->>'usuario_id')::uuid;
  RETURN jsonb_build_object('sucesso', true, 'codigo', 'TAREFAS', 'mensagem', 'Tarefas de movimentação.', 'dados', COALESCE((
    SELECT jsonb_agg(x.j ORDER BY x.minha DESC, x.prio, x.numero, x.criado) FROM (
      SELECT (dono.usuario_id = v_usuario) AS minha, CASE t.prioridade_tarefa::text WHEN 'URGENTE' THEN 0 WHEN 'ALTA' THEN 1 ELSE 2 END AS prio,
             o.numero, m.created_at AS criado,
             jsonb_build_object('tarefa_id', m.tarefa_id, 'ordem', o.numero, 'acao', m.acao, 'etapa', m.etapa, 'prioridade', t.prioridade_tarefa,
               'hu_origem', ho.codigo_hu, 'hu_destino', hd.codigo_hu, 'origem', eo.descricao, 'destino', ed.descricao,
               'sku', p.sku, 'produto', p.descricao, 'quantidade', m.quantidade_planejada,
               'minha', COALESCE(dono.usuario_id = v_usuario, false), 'com', du.nome) AS j
        FROM public.ordem_movimentacao_tarefa m
        JOIN public.ordem_movimentacao o ON o.id = m.ordem_id
        JOIN public.tarefa t ON t.id = m.tarefa_id
        LEFT JOIN LATERAL (SELECT ta.usuario_id FROM public.tarefa_atribuicao ta WHERE ta.tarefa_id = m.tarefa_id AND ta.liberado_em IS NULL LIMIT 1) dono ON true
        LEFT JOIN public.usuario du ON du.id = dono.usuario_id
        LEFT JOIN public.hu ho ON ho.id = m.hu_origem_id LEFT JOIN public.hu hd ON hd.id = m.hu_destino_id
        LEFT JOIN public.endereco eo ON eo.id = m.endereco_origem_id LEFT JOIN public.endereco ed ON ed.id = m.endereco_destino_id
        LEFT JOIN public.produto p ON p.id = m.produto_id
       WHERE m.tenant_id = v_tenant AND o.armazem_id = p_armazem_id AND m.etapa IN ('AGUARDANDO', 'EM_MOVIMENTO')
         AND (dono.usuario_id IS NULL OR dono.usuario_id = v_usuario)) x), '[]'::jsonb));
END $function$;

CREATE OR REPLACE FUNCTION public.rpc_coletor_mov_tarefa_assumir(p_tarefa_id uuid)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public'
AS $function$
DECLARE v_ctx jsonb; v_tenant uuid; v_usuario uuid; m record; v_err jsonb;
BEGIN
  v_ctx := public._fn_mov_contexto(ARRAY['coletor.movimentos.pulmao:READ']);
  IF NOT (v_ctx->>'sucesso')::boolean THEN RETURN v_ctx; END IF;
  v_tenant := (v_ctx->>'tenant_id')::uuid; v_usuario := (v_ctx->>'usuario_id')::uuid;
  SELECT * INTO m FROM public.ordem_movimentacao_tarefa WHERE tarefa_id = p_tarefa_id AND tenant_id = v_tenant;
  IF NOT FOUND OR m.etapa NOT IN ('AGUARDANDO', 'EM_MOVIMENTO') THEN
    RETURN jsonb_build_object('sucesso', false, 'codigo', 'TAREFA_NAO_ENCONTRADA', 'mensagem', 'Tarefa não encontrada ou já encerrada. Volte à lista.');
  END IF;
  IF NOT public.fn_usuario_tem_permissao(v_usuario, CASE m.acao WHEN 'JUNTAR' THEN 'coletor.movimentos.pulmao.juntar' ELSE 'coletor.movimentos.pulmao.mover-hu' END, 'EXECUTE') THEN
    RETURN jsonb_build_object('sucesso', false, 'codigo', 'SEM_PERMISSAO', 'mensagem', 'Seu perfil não tem permissão para esta tarefa. Peça ao administrador em Perfis de Acesso.');
  END IF;
  v_err := public._fn_abast_assumir(p_tarefa_id, v_usuario);
  IF v_err IS NOT NULL THEN RETURN v_err; END IF;
  RETURN jsonb_build_object('sucesso', true, 'codigo', 'TAREFA_ASSUMIDA', 'mensagem', 'Tarefa com você. Vá até a origem e leia a HU.',
    'dados', jsonb_build_object('tarefa_id', p_tarefa_id));
END $function$;

CREATE OR REPLACE FUNCTION public.rpc_coletor_mov_tarefa_sair(p_tarefa_id uuid)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public'
AS $function$
DECLARE v_ctx jsonb; v_tenant uuid; v_usuario uuid; m record; v_atr uuid;
BEGIN
  v_ctx := public._fn_mov_contexto(ARRAY['coletor.movimentos.pulmao:READ']);
  IF NOT (v_ctx->>'sucesso')::boolean THEN RETURN v_ctx; END IF;
  v_tenant := (v_ctx->>'tenant_id')::uuid; v_usuario := (v_ctx->>'usuario_id')::uuid;
  SELECT * INTO m FROM public.ordem_movimentacao_tarefa WHERE tarefa_id = p_tarefa_id AND tenant_id = v_tenant;
  IF NOT FOUND THEN RETURN jsonb_build_object('sucesso', false, 'codigo', 'TAREFA_NAO_ENCONTRADA', 'mensagem', 'Tarefa não encontrada.'); END IF;
  IF m.etapa = 'EM_MOVIMENTO' THEN
    RETURN jsonb_build_object('sucesso', false, 'codigo', 'HU_EM_MAOS', 'mensagem', 'A HU está com você. Entregue no destino ou peça ao gestor para encerrar a tarefa.');
  END IF;
  SELECT ta.id INTO v_atr FROM public.tarefa_atribuicao ta WHERE ta.tarefa_id = p_tarefa_id AND ta.usuario_id = v_usuario AND ta.liberado_em IS NULL LIMIT 1;
  IF v_atr IS NULL THEN RETURN jsonb_build_object('sucesso', true, 'codigo', 'NADA_A_LIBERAR', 'mensagem', 'A tarefa não estava com você.'); END IF;
  PERFORM public._fn_atribuicao_encerrar(v_atr, 'SAIR_ETAPA', 'OPERADOR', v_usuario, NULL, 'LIBERADA');
  UPDATE public.tarefa SET status = 'CRIADA' WHERE id = p_tarefa_id AND status IN ('ATRIBUIDA', 'EM_ANDAMENTO');
  RETURN jsonb_build_object('sucesso', true, 'codigo', 'TAREFA_LIBERADA', 'mensagem', 'Tarefa devolvida para a fila.');
END $function$;

-- Ler a HU na origem: a HU passa a EM_MOVIMENTO (o estoque só muda na entrega)
CREATE OR REPLACE FUNCTION public.rpc_coletor_mov_tarefa_coletar(p_tarefa_id uuid, p_codigo_hu text)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public'
AS $function$
DECLARE v_ctx jsonb; v_tenant uuid; v_usuario uuid; m record; h record; v_err jsonb; v_v jsonb; v_alt jsonb; v_dest_desc text;
BEGIN
  v_ctx := public._fn_mov_contexto(ARRAY['coletor.movimentos.pulmao:READ']);
  IF NOT (v_ctx->>'sucesso')::boolean THEN RETURN v_ctx; END IF;
  v_tenant := (v_ctx->>'tenant_id')::uuid; v_usuario := (v_ctx->>'usuario_id')::uuid;
  SELECT * INTO m FROM public.ordem_movimentacao_tarefa WHERE tarefa_id = p_tarefa_id AND tenant_id = v_tenant FOR UPDATE;
  IF NOT FOUND OR m.etapa NOT IN ('AGUARDANDO', 'EM_MOVIMENTO') THEN
    RETURN jsonb_build_object('sucesso', false, 'codigo', 'TAREFA_NAO_ENCONTRADA', 'mensagem', 'Tarefa não encontrada ou já encerrada.');
  END IF;
  v_err := public._fn_abast_assumir(p_tarefa_id, v_usuario);
  IF v_err IS NOT NULL THEN RETURN v_err; END IF;
  SELECT * INTO h FROM public.hu WHERE id = m.hu_origem_id FOR UPDATE;
  IF public._fn_abast_hu_por_codigo(v_tenant, p_codigo_hu) IS DISTINCT FROM h.id THEN
    RETURN jsonb_build_object('sucesso', false, 'codigo', 'HU_DIFERENTE', 'mensagem', format('Leia a HU %s.', h.codigo_hu));
  END IF;
  IF h.endereco_id IS DISTINCT FROM m.endereco_origem_id OR h.status::text <> 'ARMAZENADA' THEN
    RETURN jsonb_build_object('sucesso', false, 'codigo', 'HU_MUDOU', 'mensagem', format('A HU %s não está mais na origem. Avise o gestor.', h.codigo_hu));
  END IF;
  -- O destino ainda serve?
  IF m.acao = 'MOVER_HU' THEN
    v_v := public._fn_mov_validar_destino(v_tenant, h.armazem_id, m.endereco_destino_id,
             jsonb_build_object('modo', 'HU_INTEIRA', 'hu_id', h.id, 'origem_endereco_id', h.endereco_id));
    IF NOT (v_v->>'aceito')::boolean THEN
      SELECT COALESCE(jsonb_agg(to_jsonb(s)), '[]'::jsonb) INTO v_alt
        FROM public._fn_armz_sugerir_pulmao(v_tenant, h.armazem_id, h.id, NULL, 3) s WHERE s.endereco_id <> h.endereco_id;
    END IF;
  END IF;
  UPDATE public.hu SET disponibilidade = 'EM_MOVIMENTO', updated_by = v_usuario WHERE id = h.id;
  UPDATE public.ordem_movimentacao_tarefa SET etapa = 'EM_MOVIMENTO', coletada_em = COALESCE(coletada_em, now()), updated_at = now() WHERE tarefa_id = p_tarefa_id;
  UPDATE public.tarefa SET status = 'EM_ANDAMENTO' WHERE id = p_tarefa_id AND status IN ('CRIADA', 'ATRIBUIDA');
  IF m.etapa = 'AGUARDANDO' THEN
    PERFORM public._fn_hu_evento(v_tenant, h.id, 'EM_MOVIMENTO', 'ARMAZENADA', 'ARMAZENADA', v_usuario, NULL,
      jsonb_build_object('tarefa_id', p_tarefa_id, 'ordem_id', m.ordem_id));
  END IF;
  PERFORM public._fn_mov_ordem_recalcular(m.ordem_id);
  SELECT descricao INTO v_dest_desc FROM public.endereco WHERE id = m.endereco_destino_id;
  RETURN jsonb_build_object('sucesso', true, 'codigo', CASE WHEN v_alt IS NOT NULL THEN 'DESTINO_MUDOU' ELSE 'HU_COLETADA' END,
    'mensagem', CASE WHEN v_alt IS NOT NULL THEN format('O destino %s não serve mais (%s). Leve para um dos sugeridos.', v_dest_desc, v_v->>'mensagem')
                     WHEN m.acao = 'JUNTAR' THEN format('Leve a HU %s até a HU %s em %s.', h.codigo_hu, (SELECT codigo_hu FROM public.hu WHERE id = m.hu_destino_id), v_dest_desc)
                     ELSE format('Leve a HU %s para %s.', h.codigo_hu, v_dest_desc) END,
    'dados', jsonb_build_object('tarefa_id', p_tarefa_id, 'acao', m.acao, 'hu', h.codigo_hu, 'destino', v_dest_desc,
      'hu_destino', (SELECT codigo_hu FROM public.hu WHERE id = m.hu_destino_id), 'alternativas', v_alt));
END $function$;

-- Ler o destino e gravar o movimento planejado
CREATE OR REPLACE FUNCTION public.rpc_coletor_mov_tarefa_entregar(p_tarefa_id uuid, p_codigo_destino text, p_motivo text DEFAULT NULL,
  p_confirmar_excesso boolean DEFAULT false, p_id_operacao uuid DEFAULT NULL)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public'
AS $function$
DECLARE v_ctx jsonb; v_tenant uuid; v_usuario uuid; v_r jsonb; m record; h record; v_d_id uuid; v_d_cod text; v_d_end uuid; v_dest uuid; v_v jsonb;
  v_mv jsonb; v_regras jsonb; v_de text; v_arm uuid;
BEGIN
  v_ctx := public._fn_mov_contexto(ARRAY['coletor.movimentos.pulmao:READ']);
  IF NOT (v_ctx->>'sucesso')::boolean THEN RETURN v_ctx; END IF;
  v_tenant := (v_ctx->>'tenant_id')::uuid; v_usuario := (v_ctx->>'usuario_id')::uuid;
  v_r := public._fn_mov_op_ler(v_tenant, p_id_operacao);
  IF v_r IS NOT NULL THEN RETURN v_r; END IF;

  BEGIN
    SELECT * INTO m FROM public.ordem_movimentacao_tarefa WHERE tarefa_id = p_tarefa_id AND tenant_id = v_tenant FOR UPDATE;
    IF NOT FOUND OR m.etapa <> 'EM_MOVIMENTO' THEN
      PERFORM public._fn_mov_falha('TAREFA_NAO_EM_MOVIMENTO', 'Leia a HU na origem antes de entregar.');
    END IF;
    IF NOT EXISTS (SELECT 1 FROM public.tarefa_atribuicao ta WHERE ta.tarefa_id = p_tarefa_id AND ta.usuario_id = v_usuario AND ta.liberado_em IS NULL) THEN
      PERFORM public._fn_mov_falha('TAREFA_COM_OUTRO', 'Esta tarefa não está com você.');
    END IF;
    IF NOT public.fn_usuario_tem_permissao(v_usuario, CASE m.acao WHEN 'JUNTAR' THEN 'coletor.movimentos.pulmao.juntar' ELSE 'coletor.movimentos.pulmao.mover-hu' END, 'EXECUTE') THEN
      PERFORM public._fn_mov_falha('SEM_PERMISSAO', 'Seu perfil não tem permissão para esta tarefa.');
    END IF;
    SELECT * INTO h FROM public.hu WHERE id = m.hu_origem_id FOR UPDATE;
    v_arm := h.armazem_id;
    SELECT descricao INTO v_de FROM public.endereco WHERE id = h.endereco_id;
    v_regras := public._fn_armazem_regras(v_tenant, h.armazem_id);
    -- a HU volta a "disponível" só dentro desta transação, para os validadores; se algo recusar, tudo volta
    UPDATE public.hu SET disponibilidade = 'DISPONIVEL' WHERE id = h.id;

    IF m.acao = 'JUNTAR' THEN
      SELECT hd.id, hd.codigo_hu, hd.endereco_id INTO v_d_id, v_d_cod, v_d_end FROM public.hu hd WHERE hd.id = public._fn_abast_hu_por_codigo(v_tenant, p_codigo_destino);
      IF v_d_id IS DISTINCT FROM m.hu_destino_id THEN
        PERFORM public._fn_mov_falha('HU_DIFERENTE', format('Leia a HU de destino %s.', (SELECT codigo_hu FROM public.hu WHERE id = m.hu_destino_id)));
      END IF;
      v_v := public._fn_mov_validar_destino(v_tenant, h.armazem_id, v_d_end,
               jsonb_build_object('modo', 'HU_EXISTENTE', 'hu_id', h.id, 'hu_destino_id', v_d_id, 'empresa_id', h.empresa_id,
                                  'itens', public._fn_hu_itens_json(h.id), 'ignorar_tarefa_id', p_tarefa_id));
      IF NOT (v_v->>'aceito')::boolean THEN PERFORM public._fn_mov_falha(v_v->>'codigo', v_v->>'mensagem'); END IF;
      IF v_v->>'aviso' = 'ACIMA_DO_PALLET' AND NOT p_confirmar_excesso THEN
        PERFORM public._fn_mov_falha('ACIMA_DO_PALLET', format('A HU %s vai ficar com %s%% do pallet. Confirme se cabe mesmo.', v_d_cod, v_v->>'ocupacao_depois'),
          jsonb_build_object('pode_confirmar', true));
      END IF;
      v_dest := v_d_end;
      v_mv := public._fn_mov_hu(v_tenant, v_usuario, h.id, v_dest, v_d_id, 'MOV-CONS', 'ORDEM_MOVIMENTACAO', m.ordem_id, p_tarefa_id, p_tarefa_id);
      PERFORM public._fn_hu_evento(v_tenant, h.id, 'CONSOLIDADA', 'ARMAZENADA', 'DESMONTADA', v_usuario, nullif(btrim(p_motivo), ''),
        jsonb_build_object('hu_destino', v_d_cod, 'endereco', v_v->>'endereco', 'quantidade', v_mv->'quantidade', 'tarefa_id', p_tarefa_id, 'ordem_id', m.ordem_id));
      PERFORM public._fn_hu_evento(v_tenant, v_d_id, 'PARTE_RECEBIDA', 'ARMAZENADA', 'ARMAZENADA', v_usuario, NULL,
        jsonb_build_object('hu_origem', h.codigo_hu, 'origem', v_de, 'quantidade', v_mv->'quantidade', 'tarefa_id', p_tarefa_id, 'ordem_id', m.ordem_id));
    ELSE
      v_dest := public._fn_abast_endereco_por_codigo(v_tenant, h.armazem_id, p_codigo_destino);
      IF v_dest IS NULL THEN PERFORM public._fn_mov_falha('CODIGO_NAO_ENCONTRADO', format('Nenhum endereço com o código %s.', COALESCE(p_codigo_destino, ''))); END IF;
      PERFORM public._fn_mov_regra_motivo(v_regras, v_dest, m.endereco_destino_id, p_motivo);
      v_v := public._fn_mov_validar_destino(v_tenant, h.armazem_id, v_dest,
               jsonb_build_object('modo', 'HU_INTEIRA', 'hu_id', h.id, 'origem_endereco_id', h.endereco_id));
      IF NOT (v_v->>'aceito')::boolean THEN PERFORM public._fn_mov_falha(v_v->>'codigo', v_v->>'mensagem'); END IF;
      v_mv := public._fn_mov_hu(v_tenant, v_usuario, h.id, v_dest, NULL, 'MOV-HU', 'ORDEM_MOVIMENTACAO', m.ordem_id, p_tarefa_id, p_tarefa_id);
      PERFORM public._fn_hu_evento(v_tenant, h.id, 'MOVIDA', 'ARMAZENADA', 'ARMAZENADA', v_usuario, nullif(btrim(p_motivo), ''),
        jsonb_build_object('endereco_anterior', v_de, 'endereco', v_v->>'endereco', 'destino_trocado', v_dest <> m.endereco_destino_id,
                           'tarefa_id', p_tarefa_id, 'ordem_id', m.ordem_id, 'rotina', 'ORDEM_MOVIMENTACAO'));
    END IF;

    PERFORM public._fn_abast_liberar(p_tarefa_id);
    UPDATE public.ordem_movimentacao_tarefa SET etapa = 'CONCLUIDA', quantidade_executada = (v_mv->>'quantidade')::numeric,
           endereco_destino_id = v_dest, motivo = COALESCE(nullif(btrim(p_motivo), ''), motivo), updated_at = now()
     WHERE tarefa_id = p_tarefa_id;
    UPDATE public.tarefa SET status = 'CONCLUIDA', concluido_em = now(), quantidade_executada = (v_mv->>'quantidade')::numeric, id_local_destino = v_dest
     WHERE id = p_tarefa_id;
    PERFORM public._fn_mov_ordem_recalcular(m.ordem_id);
    v_r := jsonb_build_object('sucesso', true, 'codigo', CASE m.acao WHEN 'JUNTAR' THEN 'HUS_JUNTADAS' ELSE 'HU_MOVIDA' END,
      'mensagem', CASE m.acao WHEN 'JUNTAR' THEN format('HU %s juntada à HU %s. Retire a etiqueta da HU %s.', h.codigo_hu, v_d_cod, h.codigo_hu)
                              ELSE format('HU %s guardada em %s.', h.codigo_hu, v_v->>'endereco') END,
      'dados', v_mv || jsonb_build_object('tarefa_id', p_tarefa_id, 'ordem_id', m.ordem_id, 'de', v_de, 'para', v_v->>'endereco'));
  EXCEPTION WHEN others THEN
    v_r := public._fn_mov_erro_json(SQLSTATE, SQLERRM); IF v_r IS NULL THEN RAISE; END IF;
  END;
  RETURN public._fn_mov_op_gravar(v_tenant, p_id_operacao, 'rpc_coletor_mov_tarefa_entregar', v_usuario, v_arm, v_r);
END $function$;

-- ───────────── Alerta de HU em movimento (cron a cada 5 min) ─────────────
CREATE OR REPLACE FUNCTION public.cron_mov_hu_em_movimento()
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public'
AS $function$
DECLARE t record; v_lista jsonb;
BEGIN
  FOR t IN SELECT DISTINCT m.tenant_id FROM public.ordem_movimentacao_tarefa m WHERE m.etapa = 'EM_MOVIMENTO' LOOP
    SELECT jsonb_agg(jsonb_build_object('tarefa_id', m.tarefa_id, 'hu', h.codigo_hu, 'armazem_id', o.armazem_id, 'desde', m.coletada_em,
             'minutos', round(extract(epoch FROM now() - m.coletada_em) / 60), 'operador',
             (SELECT u.nome FROM public.tarefa_atribuicao ta JOIN public.usuario u ON u.id = ta.usuario_id WHERE ta.tarefa_id = m.tarefa_id AND ta.liberado_em IS NULL LIMIT 1)))
      INTO v_lista
      FROM public.ordem_movimentacao_tarefa m JOIN public.ordem_movimentacao o ON o.id = m.ordem_id JOIN public.hu h ON h.id = m.hu_origem_id
      LEFT JOIN public.armazem_config ac ON ac.tenant_id = o.tenant_id AND ac.armazem_id = o.armazem_id
     WHERE m.tenant_id = t.tenant_id AND m.etapa = 'EM_MOVIMENTO'
       AND m.coletada_em < now() - make_interval(mins => COALESCE(ac.mov_prazo_hu_em_movimento_min, 30));
    IF v_lista IS NOT NULL THEN
      INSERT INTO public.log_cron_execucao (id, tenant_id, nome_cron, executado_em, sucesso, resultado)
      VALUES (gen_random_uuid(), t.tenant_id, 'cron_mov_hu_em_movimento', now(), true,
              jsonb_build_object('hus_atrasadas', jsonb_array_length(v_lista), 'itens', v_lista));
    END IF;
  END LOOP;
END $function$;
DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM cron.job WHERE jobname = 'mov-hu-em-movimento') THEN
    PERFORM cron.schedule('mov-hu-em-movimento', '*/5 * * * *', 'SELECT public.cron_mov_hu_em_movimento()');
  END IF;
END $$;

-- ───────────── Telas de HU: HU armazenada vai para os movimentos novos ─────────────
DO $$
DECLARE d text;
BEGIN
  d := pg_get_functiondef('public.rpc_hu_dividir(uuid, jsonb, text)'::regprocedure);
  IF position('USE_MOVIMENTO_PULMAO' IN d) = 0 THEN
    d := replace(d, $a$  IF v_hu.status NOT IN ('ABERTA', 'FECHADA') THEN$a$, $a$  IF v_hu.status = 'ARMAZENADA' THEN
    RETURN jsonb_build_object('sucesso', false, 'codigo', 'USE_MOVIMENTO_PULMAO',
      'mensagem', format('A HU %s está armazenada. Para tirar parte dela, use o coletor: Movimentar pulmão › Tirar parte.', v_hu.codigo_hu));
  END IF;
  IF v_hu.status NOT IN ('ABERTA', 'FECHADA') THEN$a$);
    IF position('USE_MOVIMENTO_PULMAO' IN d) = 0 THEN RAISE EXCEPTION 'rpc_hu_dividir mudou'; END IF;
    EXECUTE d;
  END IF;

  d := pg_get_functiondef('public.rpc_hu_juntar(uuid, text, text)'::regprocedure);
  IF position('USE_MOVIMENTO_PULMAO' IN d) = 0 THEN
    d := replace(d, $a$  IF v_o.status NOT IN ('ABERTA', 'FECHADA') OR v_d.status NOT IN ('ABERTA', 'FECHADA') THEN$a$,
                    $a$  IF v_o.status = 'ARMAZENADA' AND v_d.status = 'ARMAZENADA' THEN
    RETURN jsonb_build_object('sucesso', false, 'codigo', 'USE_MOVIMENTO_PULMAO',
      'mensagem', 'As duas HUs estão armazenadas. Junte pelo coletor: Movimentar pulmão › Juntar, ou gere uma ordem de consolidação.');
  END IF;
  IF v_o.status NOT IN ('ABERTA', 'FECHADA') OR v_d.status NOT IN ('ABERTA', 'FECHADA') THEN$a$);
    IF position('USE_MOVIMENTO_PULMAO' IN d) = 0 THEN RAISE EXCEPTION 'rpc_hu_juntar mudou'; END IF;
    EXECUTE d;
  END IF;

  d := pg_get_functiondef('public.rpc_hu_detalhe(uuid)'::regprocedure);
  IF position('mover_pulmao' IN d) = 0 THEN
    d := replace(d, $a$      'juntar', v_pode_upd AND v_b.status IN ('ABERTA', 'FECHADA') AND v_b.qtd_skus > 0)));$a$,
                    $a$      'juntar', v_pode_upd AND v_b.status IN ('ABERTA', 'FECHADA') AND v_b.qtd_skus > 0,
      'mover_pulmao', v_b.status::text = 'ARMAZENADA' AND public.fn_usuario_tem_permissao(v_usuario, 'coletor.movimentos.pulmao.mover-hu', 'EXECUTE'),
      'juntar_pulmao', v_b.status::text = 'ARMAZENADA' AND public.fn_usuario_tem_permissao(v_usuario, 'coletor.movimentos.pulmao.juntar', 'EXECUTE'),
      'tirar_parte_pulmao', v_b.status::text = 'ARMAZENADA' AND public.fn_usuario_tem_permissao(v_usuario, 'coletor.movimentos.pulmao.tirar-parte', 'EXECUTE'),
      'consolidar', v_b.status::text = 'ARMAZENADA' AND public.fn_usuario_tem_permissao(v_usuario, 'web.atividades.movimentacao.gerar', 'EXECUTE'))));$a$);
    IF position('mover_pulmao' IN d) = 0 THEN RAISE EXCEPTION 'rpc_hu_detalhe mudou'; END IF;
    EXECUTE d;
  END IF;
END $$;

-- ───────────── Permissões de execução ─────────────
REVOKE ALL ON FUNCTION public._fn_mov_hu_ocupacao_pct(uuid, uuid) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public._fn_mov_ordem_recalcular(uuid) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public._fn_mov_ordem_tarefa_encerrar(uuid, uuid, text, text) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public._fn_mov_consolidacao_grupos(uuid, uuid) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.cron_mov_hu_em_movimento() FROM PUBLIC, anon, authenticated;
DO $$
DECLARE f text;
BEGIN
  FOREACH f IN ARRAY ARRAY[
    'rpc_movimentacao_consolidacao_sugerir(uuid, jsonb)', 'rpc_movimentacao_ocupacao_resumo(uuid)',
    'rpc_movimentacao_gerar(uuid, text, jsonb, uuid, uuid, text, text, text)', 'rpc_movimentacao_painel(uuid, text, integer, integer)',
    'rpc_movimentacao_detalhe(uuid)', 'rpc_movimentacao_cancelar(uuid, text, uuid)', 'rpc_movimentacao_cancelar_tarefa(uuid, text)',
    'rpc_movimentacao_hu_devolver_origem(uuid, text)', 'rpc_movimentacao_operadores()', 'rpc_movimentacao_indicadores(uuid, date, date)',
    'rpc_coletor_mov_tarefas_listar(uuid)', 'rpc_coletor_mov_tarefa_assumir(uuid)', 'rpc_coletor_mov_tarefa_sair(uuid)',
    'rpc_coletor_mov_tarefa_coletar(uuid, text)', 'rpc_coletor_mov_tarefa_entregar(uuid, text, text, boolean, uuid)'] LOOP
    EXECUTE format('REVOKE ALL ON FUNCTION public.%s FROM PUBLIC, anon', f);
    EXECUTE format('GRANT EXECUTE ON FUNCTION public.%s TO authenticated, service_role', f);
  END LOOP;
END $$;
