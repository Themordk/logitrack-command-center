-- Liberar armazenagem pelo coletor no fim da conferência (plano auxiliar de 11/12/2026) · parte 2: regra e RPCs.
-- O banco decide se o botão aparece (_fn_recebimento_liberar_armz_avaliar, lida pelo resumo) e refaz a mesma
-- avaliação no clique (rpc_coletor_recebimento_liberar_armazenagem), que chama liberar_armazenagem em modo TODOS.
-- Conferência cega: nada aqui devolve quantidade esperada nem quais itens divergiram.

-- Quem liberou pelo coletor (a web não grava estas colunas)
ALTER TABLE public.movimento_entrada
  ADD COLUMN IF NOT EXISTS armazenagem_liberada_em timestamptz,
  ADD COLUMN IF NOT EXISTS armazenagem_liberada_por uuid REFERENCES public.usuario(id),
  ADD COLUMN IF NOT EXISTS armazenagem_liberada_origem text,
  ADD COLUMN IF NOT EXISTS armazenagem_liberacao_operacao_id uuid;

DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'movimento_entrada_armz_liberada_origem_chk') THEN
    ALTER TABLE public.movimento_entrada ADD CONSTRAINT movimento_entrada_armz_liberada_origem_chk
      CHECK (armazenagem_liberada_origem IS NULL OR armazenagem_liberada_origem IN ('COLETOR', 'WEB'));
  END IF;
END $$;

COMMENT ON COLUMN public.movimento_entrada.armazenagem_liberada_origem IS
  'Por onde a armazenagem foi liberada pelo coletor no fim da conferência (COLETOR). A liberação pela web não grava.';

-- Regra única: pode liberar pelo coletor? Devolve {pode, codigo, mensagem}.
CREATE OR REPLACE FUNCTION public._fn_recebimento_liberar_armz_avaliar(p_tenant_id uuid, p_movimento_entrada_id uuid, p_usuario_id uuid)
RETURNS jsonb
LANGUAGE plpgsql
STABLE SECURITY DEFINER
SET search_path TO 'public'
AS $function$
DECLARE
  v_mov       record;
  v_auto      boolean;
  v_pendentes integer;
  v_sem_tarefa boolean;
  v_tipo_armz uuid;
BEGIN
  SELECT me.id, me.numero_movimento, me.status::text AS status, me.conferencia_finalizada_em,
         me.total_volume, me.total_volume_conferido, me.tipo_entrada_id
    INTO v_mov
    FROM public.movimento_entrada me
   WHERE me.id = p_movimento_entrada_id AND me.tenant_id = p_tenant_id;
  IF NOT FOUND THEN
    RETURN jsonb_build_object('pode', false, 'codigo', 'MOVIMENTO_NAO_ENCONTRADO',
      'mensagem', 'Movimento não encontrado. Atualize a lista.');
  END IF;

  -- Mesma fonte de liberar_armazenagem (tipo de entrada do documento), com o do movimento como reserva
  SELECT coalesce(
           (SELECT te.armazenagem_automatica
              FROM public.movimento_entrada_documento med
              JOIN public.documento_entrada de ON de.id = med.documento_entrada_id AND de.tenant_id = med.tenant_id
              JOIN public.tipo_entrada te ON te.id = de.tipo_entrada_id
             WHERE med.movimento_entrada_id = v_mov.id AND med.tenant_id = p_tenant_id
             LIMIT 1),
           (SELECT te.armazenagem_automatica FROM public.tipo_entrada te WHERE te.id = v_mov.tipo_entrada_id),
           false)
    INTO v_auto;
  IF v_auto THEN
    RETURN jsonb_build_object('pode', false, 'codigo', 'LIBERAR_AUTOMATICA',
      'mensagem', 'Este tipo de entrada armazena sozinho ao finalizar a conferência.');
  END IF;

  IF v_mov.status IN ('LIB_ARMAZENAGEM', 'ARMAZENAGEM_PARCIAL', 'ARMAZENADO', 'EXPORTADO') THEN
    RETURN jsonb_build_object('pode', false, 'codigo', 'LIBERAR_JA_LIBERADO',
      'mensagem', 'A armazenagem deste movimento já foi liberada.');
  END IF;
  IF v_mov.status = 'DIVERGENCIA' THEN
    RETURN jsonb_build_object('pode', false, 'codigo', 'LIBERAR_COM_DIVERGENCIA',
      'mensagem', 'O movimento ficou diferente da NF. O supervisor revisa no Movimento de Entrada.');
  END IF;
  IF v_mov.status <> 'CONFERIDO' OR v_mov.conferencia_finalizada_em IS NULL THEN
    RETURN jsonb_build_object('pode', false, 'codigo', 'LIBERAR_STATUS_INVALIDO',
      'mensagem', format('O movimento %s está %s e não pode ser liberado agora. Atualize a lista.',
                         v_mov.numero_movimento, public._fn_recebimento_status_texto(v_mov.status)));
  END IF;

  -- Nenhuma diferença entre o conferido e a NF, item por item
  SELECT count(*) INTO v_pendentes
    FROM public.movimento_entrada_item mei
   WHERE mei.movimento_entrada_id = v_mov.id AND mei.tenant_id = p_tenant_id
     AND (mei.status_item_movimento::text IN ('PENDENTE', 'EM_ANDAMENTO', 'DIVERGENTE')
          OR coalesce(mei.qtd_conferida, 0) <> coalesce(mei.qtd_esperada, 0));
  IF v_pendentes > 0 THEN
    RETURN jsonb_build_object('pode', false, 'codigo', 'LIBERAR_COM_DIVERGENCIA',
      'mensagem', 'O movimento ficou diferente da NF. O supervisor revisa no Movimento de Entrada.');
  END IF;

  -- Volumes contados diferentes da NF (passou por Erro no transporte): fica com o supervisor (decisão 2 do plano)
  IF v_mov.total_volume_conferido IS NOT NULL AND v_mov.total_volume_conferido <> coalesce(v_mov.total_volume, 0) THEN
    RETURN jsonb_build_object('pode', false, 'codigo', 'LIBERAR_VOLUMES_DIVERGENTES',
      'mensagem', 'Os volumes não bateram com a NF. O supervisor revisa no Movimento de Entrada.');
  END IF;

  SELECT tt.id INTO v_tipo_armz FROM public.tipo_tarefa tt WHERE tt.tenant_id = p_tenant_id AND tt.codigo = 'ENTR-ARMZ' LIMIT 1;
  SELECT EXISTS (
    SELECT 1 FROM public.movimento_entrada_item mei
     WHERE mei.movimento_entrada_id = v_mov.id AND mei.tenant_id = p_tenant_id
       AND mei.status_item_movimento::text = 'CONFERIDO' AND mei.qtd_conferida > 0
       AND NOT EXISTS (SELECT 1 FROM public.tarefa t
                        WHERE t.tenant_id = p_tenant_id AND t.id_documento_origem = mei.id
                          AND t.tipo_tarefa_id = v_tipo_armz))
    INTO v_sem_tarefa;
  IF NOT v_sem_tarefa THEN
    RETURN jsonb_build_object('pode', false, 'codigo', 'LIBERAR_JA_LIBERADO',
      'mensagem', 'A armazenagem deste movimento já foi liberada.');
  END IF;

  IF p_usuario_id IS NULL OR NOT public.fn_usuario_tem_permissao(p_usuario_id, 'coletor.recebimento.liberar-armazenagem', 'EXECUTE') THEN
    RETURN jsonb_build_object('pode', false, 'codigo', 'LIBERAR_SEM_PERMISSAO',
      'mensagem', 'Seu perfil não libera armazenagem pelo coletor. O supervisor libera no Movimento de Entrada.');
  END IF;

  RETURN jsonb_build_object('pode', true, 'codigo', 'OK', 'mensagem', NULL);
END $function$;

REVOKE ALL ON FUNCTION public._fn_recebimento_liberar_armz_avaliar(uuid, uuid, uuid) FROM PUBLIC, anon, authenticated;

-- Resumo: igual ao de 09/12/2026 + liberar_armazenagem {pode, codigo, mensagem} e pode_armazenar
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
           p.sku, p.descricao, u.nome AS operador, h.codigo_hu, coalesce(te.quantidade_executada, 0) AS quantidade,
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
    SELECT e.codigo_hu, e.produto_id, e.sku, e.descricao, sum(e.quantidade) AS quantidade,
           coalesce(jsonb_agg(DISTINCT e.lote) FILTER (WHERE e.lote IS NOT NULL), '[]'::jsonb) AS lotes,
           coalesce(jsonb_agg(DISTINCT e.operador) FILTER (WHERE e.operador IS NOT NULL), '[]'::jsonb) AS operadores,
           min(e.concluido_em) AS primeiro
      FROM ex e
     GROUP BY e.codigo_hu, e.produto_id, e.sku, e.descricao
  ), grupos AS (
    SELECT x.codigo_hu, min(x.primeiro) AS primeiro,
           jsonb_agg(jsonb_build_object('produto_id', x.produto_id, 'sku', x.sku, 'descricao', x.descricao,
                                        'quantidade', x.quantidade, 'lotes', x.lotes, 'operadores', x.operadores)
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
                'produto_id', produto_id, 'sku', sku, 'descricao', descricao, 'operador', operador, 'codigo_hu', codigo_hu,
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

-- Ação: libera a armazenagem do movimento conferido sem diferença
CREATE OR REPLACE FUNCTION public.rpc_coletor_recebimento_liberar_armazenagem(p_movimento_entrada_id uuid, p_id_operacao uuid DEFAULT NULL)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public'
AS $function$
DECLARE
  v_ctx jsonb; v_tenant uuid; v_usuario uuid; v_mov record; v_aval jsonb; v_res jsonb;
  v_tarefas integer; v_status text;
BEGIN
  v_ctx := public._fn_recebimento_coletor_contexto();
  IF NOT (v_ctx->>'sucesso')::boolean THEN RETURN v_ctx; END IF;
  v_tenant := (v_ctx->>'tenant_id')::uuid;
  v_usuario := (v_ctx->>'usuario_id')::uuid;

  SELECT me.id, me.numero_movimento, me.status::text AS status, me.armazenagem_liberacao_operacao_id
    INTO v_mov
    FROM public.movimento_entrada me
   WHERE me.id = p_movimento_entrada_id AND me.tenant_id = v_tenant
   FOR UPDATE;
  IF NOT FOUND THEN
    RETURN jsonb_build_object('sucesso', false, 'codigo', 'MOVIMENTO_NAO_ENCONTRADO',
      'mensagem', 'Movimento não encontrado. Atualize a lista.');
  END IF;

  -- Mesmo toque repetido (sinal ruim, toque duplo): devolve a mesma resposta sem liberar de novo
  IF p_id_operacao IS NOT NULL AND v_mov.armazenagem_liberacao_operacao_id = p_id_operacao THEN
    SELECT count(*) INTO v_tarefas
      FROM public.tarefa t
      JOIN public.tipo_tarefa tt ON tt.id = t.tipo_tarefa_id AND tt.codigo = 'ENTR-ARMZ'
      JOIN public.movimento_entrada_item mei ON mei.id = t.id_documento_origem AND mei.movimento_entrada_id = v_mov.id
     WHERE t.tenant_id = v_tenant AND t.status <> 'CANCELADA';
    RETURN jsonb_build_object('sucesso', true, 'codigo', 'ARMAZENAGEM_LIBERADA',
      'mensagem', format('Armazenagem do movimento %s liberada.', v_mov.numero_movimento),
      'dados', jsonb_build_object('status_movimento', v_mov.status, 'tarefas_criadas', v_tarefas,
                                  'pode_armazenar', public.fn_usuario_tem_permissao(v_usuario, 'coletor.armazenagem', 'EXECUTE')));
  END IF;

  v_aval := public._fn_recebimento_liberar_armz_avaliar(v_tenant, v_mov.id, v_usuario);
  IF NOT (v_aval->>'pode')::boolean THEN
    RETURN jsonb_build_object('sucesso', false, 'codigo', v_aval->>'codigo', 'mensagem', v_aval->>'mensagem');
  END IF;

  -- A mesma liberação da web, com o usuário da sessão (nunca de parâmetro)
  BEGIN
    v_res := public.liberar_armazenagem(v_mov.id, v_tenant, v_usuario, 'TODOS', '[]'::jsonb, NULL);
  EXCEPTION WHEN others THEN
    RETURN jsonb_build_object('sucesso', false, 'codigo', 'LIBERAR_FALHOU',
      'mensagem', 'Não foi possível liberar a armazenagem. O supervisor libera no Movimento de Entrada.',
      'detalhe', SQLERRM);
  END;
  IF coalesce((v_res->>'sucesso')::boolean, false) IS NOT TRUE THEN
    RETURN jsonb_build_object('sucesso', false, 'codigo', 'LIBERAR_FALHOU',
      'mensagem', 'Não foi possível liberar a armazenagem. O supervisor libera no Movimento de Entrada.',
      'detalhe', v_res->>'mensagem');
  END IF;

  UPDATE public.movimento_entrada
     SET armazenagem_liberada_em = now(), armazenagem_liberada_por = v_usuario,
         armazenagem_liberada_origem = 'COLETOR', armazenagem_liberacao_operacao_id = p_id_operacao
   WHERE id = v_mov.id;

  SELECT status::text INTO v_status FROM public.movimento_entrada WHERE id = v_mov.id;
  v_tarefas := coalesce((v_res->>'tarefas_criadas')::int, 0);

  RETURN jsonb_build_object('sucesso', true, 'codigo', 'ARMAZENAGEM_LIBERADA',
    'mensagem', format('Armazenagem do movimento %s liberada.', v_mov.numero_movimento),
    'dados', jsonb_build_object('status_movimento', v_status, 'tarefas_criadas', v_tarefas,
                                'pode_armazenar', public.fn_usuario_tem_permissao(v_usuario, 'coletor.armazenagem', 'EXECUTE')));
END $function$;

REVOKE ALL ON FUNCTION public.rpc_coletor_recebimento_liberar_armazenagem(uuid, uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.rpc_coletor_recebimento_liberar_armazenagem(uuid, uuid) TO authenticated;
