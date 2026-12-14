-- Recebimento no coletor: RPCs no lugar das gravações e leituras diretas do navegador
-- (Plano · RPCs do recebimento no coletor, aprovado em 09/12/2026).
--   rpc_coletor_recebimento_iniciar          marca o início (só na 1ª vez) + atribui as tarefas, numa transação
--   rpc_coletor_recebimento_confirmar_volumes grava e compara os volumes no banco; diverge = ERRO_TRANSPORTADOR
--   rpc_coletor_recebimento_resumo            itens conferidos, grupos por HU e totais
-- Reversão: 99_reversao.sql.

ALTER TABLE public.movimento_entrada
  ADD COLUMN IF NOT EXISTS total_volume_conferido_por uuid REFERENCES public.usuario(id),
  ADD COLUMN IF NOT EXISTS total_volume_conferido_em timestamptz,
  ADD COLUMN IF NOT EXISTS total_volume_operacao_id uuid;

COMMENT ON COLUMN public.movimento_entrada.total_volume_conferido_por IS 'Quem informou os volumes no coletor (rpc_coletor_recebimento_confirmar_volumes).';
COMMENT ON COLUMN public.movimento_entrada.total_volume_conferido_em IS 'Quando os volumes foram informados no coletor.';
COMMENT ON COLUMN public.movimento_entrada.total_volume_operacao_id IS 'Id da operação do coletor que gravou os volumes (repetição devolve a mesma resposta).';

-- Sessão, tenant e permissão do recebimento no coletor
CREATE OR REPLACE FUNCTION public._fn_recebimento_coletor_contexto()
RETURNS jsonb
LANGUAGE plpgsql
STABLE SECURITY DEFINER
SET search_path TO 'public'
AS $function$
DECLARE v_tenant uuid := public.get_current_tenant(); v_usuario uuid;
BEGIN
  IF v_tenant IS NULL THEN
    RETURN jsonb_build_object('sucesso', false, 'codigo', 'SEM_SESSAO', 'mensagem', 'Sessão expirada. Entre de novo no coletor.');
  END IF;
  SELECT u.id INTO v_usuario FROM public.usuario u
   WHERE u.auth_user_id = auth.uid() AND u.tenant_id = v_tenant AND u.ativo LIMIT 1;
  IF v_usuario IS NULL OR NOT public.fn_usuario_tem_permissao(v_usuario, 'coletor.recebimento', 'EXECUTE') THEN
    RETURN jsonb_build_object('sucesso', false, 'codigo', 'SEM_PERMISSAO',
      'mensagem', 'Seu perfil não tem permissão para conferir recebimentos. Fale com o supervisor.');
  END IF;
  RETURN jsonb_build_object('sucesso', true, 'tenant_id', v_tenant, 'usuario_id', v_usuario);
END $function$;

-- Status do movimento em texto de tela ("em conferência", "armazenado"…)
CREATE OR REPLACE FUNCTION public._fn_recebimento_status_texto(p_status text)
RETURNS text
LANGUAGE sql
IMMUTABLE
SET search_path TO 'public'
AS $function$
  SELECT CASE p_status
    WHEN 'GERADO' THEN 'gerado' WHEN 'LIBERADO' THEN 'liberado' WHEN 'ERRO_TRANSPORTADOR' THEN 'com erro no transporte'
    WHEN 'EM_CONFERENCIA' THEN 'em conferência' WHEN 'CONFERIDO' THEN 'conferido' WHEN 'DIVERGENCIA' THEN 'com divergência'
    WHEN 'LIB_ARMAZENAGEM' THEN 'liberado para armazenagem' WHEN 'ARMAZENAGEM_PARCIAL' THEN 'em armazenagem parcial'
    WHEN 'ARMAZENADO' THEN 'armazenado' WHEN 'EXPORTADO' THEN 'exportado' WHEN 'CANCELADO' THEN 'cancelado'
    ELSE lower(coalesce(p_status, '')) END;
$function$;

-- 1. Iniciar a conferência: marca o início (só na 1ª vez) e atribui as tarefas numa transação só
CREATE OR REPLACE FUNCTION public.rpc_coletor_recebimento_iniciar(p_movimento_entrada_id uuid)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public'
AS $function$
DECLARE v_ctx jsonb; v_tenant uuid; v_usuario uuid; v_mov record; v_tarefas jsonb; v_docs jsonb; v_n int;
BEGIN
  v_ctx := public._fn_recebimento_coletor_contexto();
  IF NOT (v_ctx->>'sucesso')::boolean THEN RETURN v_ctx; END IF;
  v_tenant := (v_ctx->>'tenant_id')::uuid; v_usuario := (v_ctx->>'usuario_id')::uuid;

  SELECT me.id, me.empresa_id, me.armazem_id, me.status::text AS status, me.numero_movimento,
         coalesce(me.confirma_volume, false) AS confirma_volume, me.total_volume_conferido
    INTO v_mov
    FROM public.movimento_entrada me
   WHERE me.id = p_movimento_entrada_id AND me.tenant_id = v_tenant
   FOR UPDATE;
  IF NOT FOUND THEN
    RETURN jsonb_build_object('sucesso', false, 'codigo', 'MOVIMENTO_NAO_ENCONTRADO',
      'mensagem', 'Movimento não encontrado. Atualize a lista.');
  END IF;
  IF v_mov.status = 'ERRO_TRANSPORTADOR' THEN
    RETURN jsonb_build_object('sucesso', false, 'codigo', 'MOVIMENTO_AGUARDANDO_LIBERACAO',
      'mensagem', format('O movimento %s está com erro no transporte. Um supervisor precisa liberar para continuar.', v_mov.numero_movimento));
  END IF;
  IF v_mov.status NOT IN ('LIBERADO', 'EM_CONFERENCIA', 'DIVERGENCIA', 'LIB_ARMAZENAGEM', 'ARMAZENAGEM_PARCIAL') THEN
    RETURN jsonb_build_object('sucesso', false, 'codigo', 'STATUS_NAO_PERMITE_CONFERENCIA',
      'mensagem', format('O movimento %s está %s e não aceita conferência. Atualize a lista.',
                         v_mov.numero_movimento, public._fn_recebimento_status_texto(v_mov.status)));
  END IF;

  -- Um segundo conferente (ou a recontagem com armazenagem em paralelo) não troca quem iniciou nem quando
  UPDATE public.movimento_entrada
     SET conferencia_iniciada_em = now(), conferencia_iniciada_por = v_usuario
   WHERE id = v_mov.id AND conferencia_iniciada_em IS NULL;

  -- Mesma regra de atribuição de sempre (convocação, claim seguro, EM_CONFERENCIA)
  SELECT coalesce(jsonb_agg(to_jsonb(x) ORDER BY x.ordem_tarefa), '[]'::jsonb), count(*)
    INTO v_tarefas, v_n
    FROM public.entrada_conferencia_buscar_tarefas(v_tenant, v_mov.empresa_id, v_usuario, v_mov.id) x;

  SELECT coalesce(jsonb_agg(DISTINCT med.documento_entrada_id), '[]'::jsonb) INTO v_docs
    FROM public.movimento_entrada_documento med
   WHERE med.movimento_entrada_id = v_mov.id AND med.tenant_id = v_tenant;

  RETURN jsonb_build_object('sucesso', true, 'codigo', 'CONFERENCIA_INICIADA',
    'mensagem', format('Conferência iniciada: %s tarefa(s) com você.', v_n),
    'dados', jsonb_build_object(
      'movimento_id', v_mov.id, 'numero', v_mov.numero_movimento, 'armazem_id', v_mov.armazem_id,
      'tarefas', v_tarefas, 'documentos', v_docs,
      'precisa_confirmar_volume', v_mov.confirma_volume AND v_mov.total_volume_conferido IS NULL));
END $function$;

-- 2. Confirmar volumes: grava e compara no banco. Contagem cega (dono, 11/12/2026): o esperado da NF nunca volta
--    ao coletor, nem na divergência; a resposta traz só o que o operador informou (contados).
--    Repetir o mesmo p_id_operacao (rede caiu na resposta) devolve o mesmo resultado sem gravar de novo.
--    Volume diferente: o movimento espera o supervisor (liberar_recebimento_erro_transporte); o retorno ao ERP sai pelo gatilho.
CREATE OR REPLACE FUNCTION public.rpc_coletor_recebimento_confirmar_volumes(
  p_movimento_entrada_id uuid, p_volumes numeric, p_id_operacao uuid DEFAULT NULL)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public'
AS $function$
DECLARE v_ctx jsonb; v_tenant uuid; v_usuario uuid; v_mov record; v_esperados numeric;
BEGIN
  v_ctx := public._fn_recebimento_coletor_contexto();
  IF NOT (v_ctx->>'sucesso')::boolean THEN RETURN v_ctx; END IF;
  v_tenant := (v_ctx->>'tenant_id')::uuid; v_usuario := (v_ctx->>'usuario_id')::uuid;

  IF p_volumes IS NULL OR p_volumes <= 0 OR p_volumes <> trunc(p_volumes) THEN
    RETURN jsonb_build_object('sucesso', false, 'codigo', 'VOLUMES_INVALIDOS',
      'mensagem', 'Informe a quantidade de volumes recebidos: um número inteiro maior que zero.');
  END IF;

  SELECT me.id, me.status::text AS status, me.numero_movimento, me.total_volume, me.total_volume_conferido,
         me.total_volume_operacao_id
    INTO v_mov
    FROM public.movimento_entrada me
   WHERE me.id = p_movimento_entrada_id AND me.tenant_id = v_tenant
   FOR UPDATE;
  IF NOT FOUND THEN
    RETURN jsonb_build_object('sucesso', false, 'codigo', 'MOVIMENTO_NAO_ENCONTRADO',
      'mensagem', 'Movimento não encontrado. Atualize a lista.');
  END IF;
  v_esperados := coalesce(v_mov.total_volume, 0);

  IF p_id_operacao IS NOT NULL AND v_mov.total_volume_operacao_id = p_id_operacao THEN
    IF v_mov.total_volume_conferido = v_esperados THEN
      RETURN jsonb_build_object('sucesso', true, 'codigo', 'VOLUMES_CONFERIDOS', 'mensagem', 'Volumes conferidos. Siga para os itens.');
    END IF;
    RETURN jsonb_build_object('sucesso', true, 'codigo', 'VOLUMES_DIVERGENTES',
      'mensagem', 'Os volumes não batem com a NF. Um supervisor precisa liberar para continuar.',
      'dados', jsonb_build_object('contados', v_mov.total_volume_conferido));
  END IF;

  IF v_mov.status = 'ERRO_TRANSPORTADOR' THEN
    RETURN jsonb_build_object('sucesso', false, 'codigo', 'MOVIMENTO_AGUARDANDO_LIBERACAO',
      'mensagem', format('O movimento %s está com erro no transporte. Um supervisor precisa liberar para continuar.', v_mov.numero_movimento));
  END IF;
  IF v_mov.total_volume_conferido IS NOT NULL THEN
    RETURN jsonb_build_object('sucesso', true, 'codigo', 'VOLUMES_JA_CONFIRMADOS',
      'mensagem', 'Os volumes deste movimento já foram confirmados. Siga para os itens.');
  END IF;
  IF v_mov.status NOT IN ('LIBERADO', 'EM_CONFERENCIA', 'DIVERGENCIA', 'LIB_ARMAZENAGEM', 'ARMAZENAGEM_PARCIAL') THEN
    RETURN jsonb_build_object('sucesso', false, 'codigo', 'STATUS_NAO_PERMITE_CONFERENCIA',
      'mensagem', format('O movimento %s está %s e não aceita conferência. Atualize a lista.',
                         v_mov.numero_movimento, public._fn_recebimento_status_texto(v_mov.status)));
  END IF;

  UPDATE public.movimento_entrada
     SET total_volume_conferido = p_volumes, total_volume_conferido_por = v_usuario,
         total_volume_conferido_em = now(), total_volume_operacao_id = p_id_operacao
   WHERE id = v_mov.id;

  IF p_volumes = v_esperados THEN
    RETURN jsonb_build_object('sucesso', true, 'codigo', 'VOLUMES_CONFERIDOS', 'mensagem', 'Volumes conferidos. Siga para os itens.');
  END IF;

  UPDATE public.movimento_entrada SET status = 'ERRO_TRANSPORTADOR'::enum_status_mov_entrada WHERE id = v_mov.id;
  RETURN jsonb_build_object('sucesso', true, 'codigo', 'VOLUMES_DIVERGENTES',
    'mensagem', 'Os volumes não batem com a NF. Um supervisor precisa liberar para continuar.',
    'dados', jsonb_build_object('contados', p_volumes));
END $function$;

-- 3. Resumo da conferência: itens conferidos, grupos por HU (Sem HU no fim) e totais. Itens e produtos trazem
--    produto.fator_caixa para o coletor mostrar caixas + unidades (padrão de 11/12/2026).
--    Conferência cega: o coletor nunca recebe quantidade esperada nem quais itens divergiram. Só o número de
--    produtos divergentes (status_item_movimento DIVERGENTE, o mesmo da tela Movimento de Entrada, inclusive os
--    que ninguém leu), que a tela final mostra depois de finalizar. Por isso o status da tarefa vai só como
--    tarefa_concluida (DIVERGENTE não sai daqui).
CREATE OR REPLACE FUNCTION public.rpc_coletor_recebimento_resumo(p_movimento_entrada_id uuid)
RETURNS jsonb
LANGUAGE plpgsql
STABLE SECURITY DEFINER
SET search_path TO 'public'
AS $function$
DECLARE v_ctx jsonb; v_tenant uuid; v_mov record; v_dados jsonb;
BEGIN
  v_ctx := public._fn_recebimento_coletor_contexto();
  IF NOT (v_ctx->>'sucesso')::boolean THEN RETURN v_ctx; END IF;
  v_tenant := (v_ctx->>'tenant_id')::uuid;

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
    -- O que a finalização vai fazer com as HUs Abertas (_fn_recebimento_encerrar_hus, migration 20261209160000)
    'hus_abertas', (SELECT jsonb_build_object(
                       'com_itens', count(*) FILTER (WHERE a.qtd_itens > 0),
                       'vazias', count(*) FILTER (WHERE a.qtd_itens = 0 AND a.criada_no_movimento))
                     FROM public._fn_recebimento_hus_abertas(v_tenant, v_mov.id) a))
    INTO v_dados;

  RETURN jsonb_build_object('sucesso', true, 'codigo', 'OK', 'dados', v_dados);
END $function$;

REVOKE ALL ON FUNCTION public._fn_recebimento_coletor_contexto() FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public._fn_recebimento_status_texto(text) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.rpc_coletor_recebimento_iniciar(uuid) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.rpc_coletor_recebimento_confirmar_volumes(uuid, numeric, uuid) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.rpc_coletor_recebimento_resumo(uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.rpc_coletor_recebimento_iniciar(uuid) TO authenticated;
GRANT EXECUTE ON FUNCTION public.rpc_coletor_recebimento_confirmar_volumes(uuid, numeric, uuid) TO authenticated;
GRANT EXECUTE ON FUNCTION public.rpc_coletor_recebimento_resumo(uuid) TO authenticated;
