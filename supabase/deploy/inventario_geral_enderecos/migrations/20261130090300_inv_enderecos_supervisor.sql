-- =====================================================================
-- 2026-11-30 · Inventário geral por endereço (4/6) · Apuração pelo supervisor
--
--   rpc_inventario_apuracao             endereços por situação, cards e paginação
--   rpc_inventario_apuracao_endereco    rodadas, itens (saldo × contagens) e partes de um endereço
--   rpc_inventario_apuracao_decidir     ACEITAR (vale a última contagem) ou RECONTAR
--                                       (só contagem × saldo, até a 3ª); sem lista = todos
--                                       os endereços em apuração ("Recontar todos os divergentes")
--   rpc_inventario_endereco_supervisor  FECHAR ou DESCARTAR um endereço aberto, REABRIR um concluído;
--                                       FECHAR_ACEITAR fecha e já aceita o que foi para o supervisor
--   rpc_inventario_endereco_supervisor_abrir  o supervisor abre um endereço (código) com o próprio
--                                       usuário; p_abrir = false só confere o código e mostra o saldo
--   rpc_inventario_config_recontagem    liga/desliga "o mesmo operador pode recontar" (com registro)
-- Ajustes nas funções existentes:
--   • rpc_inventario_alterar_status: aceita "Em apuração"; no inventário por endereço
--     Finalizar só depois de encerrar a contagem e sem endereço aberto; Cancelar e
--     Encerrar com pendências descartam os endereços abertos e liberam os bloqueios;
--   • rpc_inventario_resolver_divergencia: aceita "Em apuração"; no inventário por
--     endereço libera o endereço só quando ele termina e não finaliza sozinho.
-- Permissões: leitura = Inventário · Ver; ações = Inventário · Supervisão.
-- Reversão: supabase/deploy/inventario_geral_enderecos/99_reversao.sql
-- =====================================================================

-- Proteção: as duas funções trocadas por inteiro precisam estar como a Onda 2 deixou
DO $$
BEGIN
  IF md5(pg_get_functiondef('public.rpc_inventario_alterar_status(uuid,text,text)'::regprocedure)) <> '46c2828ce184888cb9093f12f94a89f3'
     OR md5(pg_get_functiondef('public.rpc_inventario_resolver_divergencia(uuid,numeric,text)'::regprocedure)) <> '03241ec9b896b4a243d02b3cc74c51b9' THEN
    RAISE EXCEPTION 'rpc_inventario_alterar_status ou rpc_inventario_resolver_divergencia mudou depois da Onda 2. Revise antes de aplicar.';
  END IF;
END $$;

-- Descarta os endereços abertos e libera os bloqueios (cancelar / encerrar)
CREATE OR REPLACE FUNCTION public._fn_inv_end_descartar_abertos(p_tenant_id uuid, p_inventario_id uuid, p_usuario_id uuid, p_motivo text)
RETURNS integer LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public' AS $function$
DECLARE v_n integer := 0; r record;
BEGIN
  FOR r IN SELECT id FROM public.inventario_endereco_rodada
            WHERE tenant_id = p_tenant_id AND inventario_id = p_inventario_id AND status = 'ABERTO' FOR UPDATE LOOP
    IF public._fn_inv_end_descartar_rodada(p_tenant_id, r.id, p_usuario_id, p_motivo) THEN v_n := v_n + 1; END IF;
  END LOOP;
  RETURN v_n;
END $function$;

CREATE OR REPLACE FUNCTION public._fn_inv_end_liberar_todos(p_tenant_id uuid, p_inventario_id uuid)
RETURNS integer LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public' AS $function$
DECLARE v_n integer := 0; r record;
BEGIN
  FOR r IN SELECT DISTINCT endereco_id FROM public.inventario_endereco_rodada
            WHERE tenant_id = p_tenant_id AND inventario_id = p_inventario_id LOOP
    IF public._fn_inv_end_liberar(p_tenant_id, p_inventario_id, r.endereco_id) THEN v_n := v_n + 1; END IF;
  END LOOP;
  RETURN v_n;
END $function$;
REVOKE ALL ON FUNCTION public._fn_inv_end_descartar_abertos(uuid, uuid, uuid, text) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public._fn_inv_end_liberar_todos(uuid, uuid) FROM PUBLIC, anon, authenticated;

-- ---------------------------------------------------------------------
-- Ações de status pela web (Onda 2 + inventário por endereço)
CREATE OR REPLACE FUNCTION public.rpc_inventario_alterar_status(p_inventario_id uuid, p_acao text, p_motivo text DEFAULT NULL)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public' AS $function$
DECLARE
  v_ctx jsonb; v_tenant uuid; v_usuario uuid; v_inv record;
  v_acao text := upper(btrim(coalesce(p_acao, ''))); v_motivo text := btrim(coalesce(p_motivo, ''));
  v_para text; v_abertas integer; v_div integer; v_ajustados integer; v_rodadas integer := 0; v_desc integer;
  v_cob jsonb; v_canc jsonb; v_fech jsonb; v_dados jsonb := '{}'::jsonb; v_por_endereco boolean;
BEGIN
  IF v_acao NOT IN ('PAUSAR', 'RETOMAR', 'FINALIZAR', 'CANCELAR', 'ENCERRAR') THEN
    RETURN jsonb_build_object('sucesso', false, 'codigo', 'ACAO_INVALIDA',
      'mensagem', 'Ação de status desconhecida. Use PAUSAR, RETOMAR, FINALIZAR, ENCERRAR ou CANCELAR.');
  END IF;

  v_ctx := public._fn_inventario_contexto_acao(CASE v_acao
             WHEN 'PAUSAR' THEN 'pausar' WHEN 'RETOMAR' THEN 'liberar' WHEN 'FINALIZAR' THEN 'finalizar'
             ELSE 'supervisao' END);
  IF NOT (v_ctx->>'sucesso')::boolean THEN RETURN v_ctx; END IF;
  v_tenant := (v_ctx->>'tenant_id')::uuid;
  v_usuario := (v_ctx->>'usuario_id')::uuid;

  SELECT * INTO v_inv FROM public.inventario WHERE id = p_inventario_id AND tenant_id = v_tenant FOR UPDATE;
  IF NOT FOUND THEN
    RETURN jsonb_build_object('sucesso', false, 'codigo', 'INVENTARIO_NAO_ENCONTRADO', 'mensagem', 'Inventário não encontrado.');
  END IF;
  v_por_endereco := v_inv.modalidade_apuracao IS NOT NULL;

  PERFORM set_config('logitrack.inventario_motivo', v_motivo, true);
  PERFORM set_config('logitrack.inventario_origem', 'web', true);
  PERFORM set_config('logitrack.inventario_dados', '', true);

  IF v_acao IN ('PAUSAR', 'RETOMAR') THEN
    IF v_acao = 'PAUSAR' AND v_inv.status NOT IN ('EM_CONTAGEM', 'AGUARDANDO_RECONTAGEM') THEN
      RETURN jsonb_build_object('sucesso', false, 'codigo', 'ACAO_INVALIDA_PARA_STATUS',
        'mensagem', format('Só dá para pausar inventário em contagem. Status atual: %s.', v_inv.status));
    END IF;
    IF v_acao = 'RETOMAR' AND NOT (v_inv.status = 'EM_ANALISE' OR (v_por_endereco AND v_inv.status = 'EM_APURACAO')) THEN
      RETURN jsonb_build_object('sucesso', false, 'codigo', 'ACAO_INVALIDA_PARA_STATUS',
        'mensagem', format('Só dá para retomar inventário pausado (ou, no inventário por endereço, em apuração). Status atual: %s.', v_inv.status));
    END IF;
    v_para := CASE v_acao WHEN 'PAUSAR' THEN 'EM_ANALISE' ELSE 'EM_CONTAGEM' END;
    UPDATE public.inventario SET status = v_para::enum_status_inventario, updated_at = now(), updated_by = v_usuario,
           contagem_encerrada_em = CASE WHEN v_acao = 'RETOMAR' THEN NULL ELSE contagem_encerrada_em END,
           contagem_encerrada_por = CASE WHEN v_acao = 'RETOMAR' THEN NULL ELSE contagem_encerrada_por END
     WHERE id = p_inventario_id;
    RETURN jsonb_build_object('sucesso', true, 'codigo', 'STATUS_ALTERADO', 'status_anterior', v_inv.status, 'status_novo', v_para,
      'mensagem', CASE WHEN v_para = 'EM_ANALISE' THEN 'Inventário pausado.'
                       WHEN v_inv.status = 'EM_APURACAO' THEN 'Contagem retomada. Os operadores voltam a abrir endereços no coletor.'
                       ELSE 'Inventário retomado.' END);
  END IF;

  IF v_acao = 'CANCELAR' THEN
    IF v_inv.status NOT IN ('CRIADO', 'GERANDO_TAREFAS', 'EM_CONTAGEM', 'AGUARDANDO_RECONTAGEM', 'EM_ANALISE', 'EM_APURACAO') THEN
      RETURN jsonb_build_object('sucesso', false, 'codigo', 'ACAO_INVALIDA_PARA_STATUS',
        'mensagem', format('Só dá para cancelar inventário aberto. Status atual: %s.', v_inv.status));
    END IF;
    IF length(v_motivo) < 5 THEN
      RETURN jsonb_build_object('sucesso', false, 'codigo', 'MOTIVO_OBRIGATORIO',
        'mensagem', 'Descreva o motivo do cancelamento (mínimo de 5 caracteres).');
    END IF;
    v_ajustados := public._fn_inventario_itens_ajustados(v_tenant, p_inventario_id);
    IF v_ajustados > 0 THEN
      RETURN jsonb_build_object('sucesso', false, 'codigo', 'INVENTARIO_COM_AJUSTE',
        'mensagem', format('Este inventário já ajustou o estoque de %s item(ns) e não pode ser cancelado. Use Encerrar com pendências: os ajustes continuam valendo e o documento fecha.', v_ajustados),
        'dados', jsonb_build_object('itens_ajustados', v_ajustados));
    END IF;
    v_desc := public._fn_inv_end_descartar_abertos(v_tenant, p_inventario_id, v_usuario, v_motivo);
    v_canc := public._fn_inventario_cancelar_tarefas(v_tenant, p_inventario_id, 'INVENTARIO_CANCELADO');
    PERFORM public._fn_inv_end_liberar_todos(v_tenant, p_inventario_id);
    IF v_por_endereco THEN v_canc := v_canc || jsonb_build_object('enderecos_abertos_descartados', v_desc); END IF;
    PERFORM set_config('logitrack.inventario_dados', v_canc::text, true);
    UPDATE public.inventario SET status = 'CANCELADO', updated_at = now(), updated_by = v_usuario
     WHERE id = p_inventario_id;
    RETURN jsonb_build_object('sucesso', true, 'codigo', 'STATUS_ALTERADO', 'status_anterior', v_inv.status,
      'status_novo', 'CANCELADO', 'dados', v_canc,
      'mensagem', format('Inventário cancelado. %s tarefa(s) cancelada(s); o estoque não mudou.', v_canc->>'tarefas_canceladas'));
  END IF;

  IF v_inv.status NOT IN ('EM_CONTAGEM', 'AGUARDANDO_RECONTAGEM', 'EM_ANALISE', 'EM_APURACAO') THEN
    RETURN jsonb_build_object('sucesso', false, 'codigo', 'ACAO_INVALIDA_PARA_STATUS',
      'mensagem', format('Este inventário não pode ser finalizado. Status atual: %s.', v_inv.status));
  END IF;
  IF v_acao = 'ENCERRAR' AND length(v_motivo) < 5 THEN
    RETURN jsonb_build_object('sucesso', false, 'codigo', 'MOTIVO_OBRIGATORIO',
      'mensagem', 'Descreva por que o inventário fecha com pendências (mínimo de 5 caracteres).');
  END IF;
  IF v_acao = 'FINALIZAR' AND v_por_endereco AND v_inv.status <> 'EM_APURACAO' THEN
    RETURN jsonb_build_object('sucesso', false, 'codigo', 'CONTAGEM_NAO_ENCERRADA',
      'mensagem', 'Encerre a contagem antes de finalizar: o inventário passa para Em apuração e você confere as diferenças.');
  END IF;

  SELECT count(*) FILTER (WHERE t.status NOT IN ('CONCLUIDA', 'DIVERGENTE', 'CANCELADA', 'AUDITADA')),
         count(*) FILTER (WHERE t.status = 'DIVERGENTE')
    INTO v_abertas, v_div
    FROM public.tarefa t
   WHERE t.id_documento_origem = p_inventario_id AND t.tipo_documento_origem = 'INVENTARIO' AND t.tenant_id = v_tenant;
  IF v_por_endereco THEN
    SELECT count(*) INTO v_rodadas FROM public.inventario_endereco_rodada
     WHERE inventario_id = p_inventario_id AND status = 'ABERTO';
  END IF;

  IF v_acao = 'FINALIZAR' AND (v_abertas > 0 OR v_div > 0 OR v_rodadas > 0) THEN
    RETURN jsonb_build_object('sucesso', false, 'codigo', 'INVENTARIO_COM_PENDENCIAS',
      'mensagem', CASE WHEN v_por_endereco
                       THEN format('Faltam %s item(ns) à espera de recontagem, %s divergência(s) para decidir e %s endereço(s) abertos. Para fechar assim mesmo, use Encerrar com pendências.', v_abertas, v_div, v_rodadas)
                       ELSE format('Faltam %s item(ns) sem contagem final e %s divergência(s) para o supervisor resolver. Para fechar assim mesmo, use Encerrar com pendências.', v_abertas, v_div) END,
      'dados', jsonb_build_object('tarefas_abertas', v_abertas, 'divergencias', v_div, 'enderecos_abertos', v_rodadas));
  END IF;

  IF v_inv.tipo_inventario = 'GERAL' THEN
    v_cob := public._fn_inventario_cobertura_geral(v_tenant, p_inventario_id);
    IF coalesce((v_cob->>'pares_nao_visitados')::integer, 0) > 0 THEN
      IF length(v_motivo) < 5 THEN
        RETURN jsonb_build_object('sucesso', false, 'codigo', 'COBERTURA_INCOMPLETA',
          'mensagem', format('%s endereço(s) com saldo de %s SKU(s) não foram contados neste inventário geral. O saldo deles não muda. Informe o motivo para finalizar assim mesmo.',
                             v_cob->>'enderecos_nao_visitados', v_cob->>'skus_nao_visitados'),
          'dados', v_cob);
      END IF;
      v_dados := v_dados || jsonb_build_object('cobertura', v_cob - 'amostra');
    END IF;
  END IF;

  IF v_acao = 'ENCERRAR' THEN
    v_desc := public._fn_inv_end_descartar_abertos(v_tenant, p_inventario_id, v_usuario, v_motivo);
    v_canc := public._fn_inventario_cancelar_tarefas(v_tenant, p_inventario_id, 'INVENTARIO_ENCERRADO');
    PERFORM public._fn_inv_end_liberar_todos(v_tenant, p_inventario_id);
    v_dados := v_dados || v_canc || jsonb_build_object('encerrado_com_pendencias', true);
    IF v_por_endereco THEN v_dados := v_dados || jsonb_build_object('enderecos_abertos_descartados', v_desc); END IF;
  END IF;

  PERFORM set_config('logitrack.inventario_dados', v_dados::text, true);
  v_fech := public._fn_inventario_fechar(v_tenant, p_inventario_id, v_usuario);

  RETURN jsonb_build_object('sucesso', true, 'codigo', 'STATUS_ALTERADO', 'status_anterior', v_inv.status,
    'status_novo', 'FINALIZADO', 'dados', v_dados || v_fech,
    'mensagem', CASE WHEN v_acao = 'ENCERRAR'
                     THEN format('Inventário encerrado. %s tarefa(s) cancelada(s); os ajustes já feitos continuam no estoque.', coalesce(v_canc->>'tarefas_canceladas', '0'))
                     ELSE 'Inventário finalizado.' END);
END $function$;

REVOKE ALL ON FUNCTION public.rpc_inventario_alterar_status(uuid, text, text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.rpc_inventario_alterar_status(uuid, text, text) TO authenticated, service_role;

-- ---------------------------------------------------------------------
-- Resolver divergência (informar a quantidade final de um item)
CREATE OR REPLACE FUNCTION public.rpc_inventario_resolver_divergencia(p_tarefa_id uuid, p_quantidade numeric, p_motivo text)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public' AS $function$
DECLARE
  v_ctx jsonb; v_tenant uuid; v_usuario uuid; v_t record; v_inv record; v_ult record;
  v_exec uuid; v_finalizou boolean := false; v_ajuste numeric; v_motivo text := btrim(coalesce(p_motivo, ''));
BEGIN
  v_ctx := public._fn_inventario_contexto_acao('supervisao');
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
  IF v_inv.status NOT IN ('EM_CONTAGEM', 'AGUARDANDO_RECONTAGEM', 'EM_ANALISE', 'EM_APURACAO') THEN
    RETURN jsonb_build_object('sucesso', false, 'codigo', 'INVENTARIO_STATUS_INVALIDO',
      'mensagem', format('O inventário não aceita resolução neste status (%s).', v_inv.status));
  END IF;

  IF p_quantidade IS NULL OR p_quantidade < 0 THEN
    RETURN jsonb_build_object('sucesso', false, 'codigo', 'QUANTIDADE_INVALIDA', 'mensagem', 'Informe uma quantidade igual ou maior que zero.');
  END IF;
  IF length(v_motivo) < 5 THEN
    RETURN jsonb_build_object('sucesso', false, 'codigo', 'MOTIVO_OBRIGATORIO', 'mensagem', 'Descreva o motivo da quantidade final (mínimo de 5 caracteres).');
  END IF;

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

  IF v_inv.modalidade_apuracao IS NOT NULL THEN
    IF v_t.id_local_origem IS NOT NULL THEN
      PERFORM public._fn_inv_end_liberar(v_tenant, v_inv.id, v_t.id_local_origem);
    END IF;
  ELSE
    IF v_t.id_local_origem IS NOT NULL THEN
      PERFORM public._fn_inventario_liberar_endereco(v_tenant, v_t.id_local_origem, p_tarefa_id);
    END IF;
    v_finalizou := public._fn_inventario_tentar_finalizar(v_tenant, v_inv.id, v_usuario);
  END IF;

  RETURN jsonb_build_object('sucesso', true, 'codigo', 'DIVERGENCIA_RESOLVIDA',
    'mensagem', CASE WHEN v_inv.tipo_execucao = 'AUDITORIA' THEN 'Divergência resolvida. Inventário de auditoria: o estoque não muda.'
                     WHEN coalesce(v_ajuste, 0) = 0 THEN 'Divergência resolvida. O estoque já estava com essa quantidade.'
                     ELSE format('Divergência resolvida. Estoque ajustado em %s.', v_ajuste) END,
    'dados', jsonb_build_object('execucao_id', v_exec, 'ajuste', v_ajuste, 'inventario_finalizado', v_finalizou));
END $function$;

REVOKE ALL ON FUNCTION public.rpc_inventario_resolver_divergencia(uuid, numeric, text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.rpc_inventario_resolver_divergencia(uuid, numeric, text) TO authenticated, service_role;

-- ---------------------------------------------------------------------
-- Lista da apuração
CREATE OR REPLACE FUNCTION public.rpc_inventario_apuracao(
  p_inventario_id uuid, p_situacao text DEFAULT NULL, p_busca text DEFAULT NULL,
  p_limite integer DEFAULT 50, p_offset integer DEFAULT 0)
RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path TO 'public' AS $function$
DECLARE
  v_ctx jsonb; v_tenant uuid; v_inv record; v_cards jsonb; v_lista jsonb; v_total integer; v_cob jsonb;
  v_sit text := nullif(upper(btrim(coalesce(p_situacao, ''))), '');
  v_busca text := nullif(btrim(coalesce(p_busca, '')), '');
  v_lim integer := least(greatest(coalesce(p_limite, 50), 1), 200);
  v_off integer := greatest(coalesce(p_offset, 0), 0);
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

  v_cob := public._fn_inventario_cobertura_geral(v_tenant, p_inventario_id);

  SELECT jsonb_build_object(
           'abertos', count(*) FILTER (WHERE s.situacao = 'ABERTO'),
           'aguardando_recontagem', count(*) FILTER (WHERE s.situacao = 'AGUARDANDO_RECONTAGEM'),
           'em_apuracao', count(*) FILTER (WHERE s.situacao = 'EM_APURACAO'),
           'concluidos', count(*) FILTER (WHERE s.situacao = 'CONCLUIDO'),
           'itens_divergentes', coalesce(sum(s.itens_divergentes), 0),
           'enderecos_com_saldo_nao_contados', coalesce((v_cob->>'enderecos_nao_visitados')::integer, 0))
    INTO v_cards FROM public._fn_inv_end_enderecos(v_tenant, p_inventario_id) s;

  WITH base AS (
    SELECT s.*, e.codigo_endereco, e.descricao, e.rua, e.predio, e.nivel, e.apto,
           CASE s.situacao WHEN 'EM_APURACAO' THEN 1 WHEN 'AGUARDANDO_RECONTAGEM' THEN 2 WHEN 'ABERTO' THEN 3 ELSE 4 END AS ordem
      FROM public._fn_inv_end_enderecos(v_tenant, p_inventario_id) s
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

-- ---------------------------------------------------------------------
-- Detalhe de um endereço: rodadas, itens e partes
CREATE OR REPLACE FUNCTION public.rpc_inventario_apuracao_endereco(p_inventario_id uuid, p_endereco_id uuid)
RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path TO 'public' AS $function$
DECLARE v_ctx jsonb; v_tenant uuid; v_inv record; v_end record; v_sit record; v_rod jsonb; v_itens jsonb;
BEGIN
  v_ctx := public._fn_inventario_contexto(ARRAY['web.atividades.inventario:READ']);
  IF NOT (v_ctx->>'sucesso')::boolean THEN RETURN v_ctx; END IF;
  v_tenant := (v_ctx->>'tenant_id')::uuid;

  SELECT * INTO v_inv FROM public.inventario WHERE id = p_inventario_id AND tenant_id = v_tenant;
  IF NOT FOUND THEN
    RETURN jsonb_build_object('sucesso', false, 'codigo', 'INVENTARIO_NAO_ENCONTRADO', 'mensagem', 'Inventário não encontrado.');
  END IF;
  SELECT id, codigo_endereco, descricao, situacao INTO v_end FROM public.endereco WHERE id = p_endereco_id AND tenant_id = v_tenant;
  IF NOT FOUND THEN
    RETURN jsonb_build_object('sucesso', false, 'codigo', 'ENDERECO_NAO_ENCONTRADO', 'mensagem', 'Endereço não encontrado.');
  END IF;
  SELECT * INTO v_sit FROM public._fn_inv_end_enderecos(v_tenant, p_inventario_id, p_endereco_id);

  SELECT coalesce(jsonb_agg(jsonb_build_object(
           'rodada_id', r.id, 'ciclo', r.ciclo, 'rodada', r.rodada, 'status', r.status,
           'operador', uo.nome, 'aberto_em', r.aberto_em, 'fechado_em', r.fechado_em,
           'fechado_por', uf.nome, 'fechamento_origem', r.fechamento_origem, 'motivo', r.motivo,
           'partes', coalesce((SELECT jsonb_agg(jsonb_build_object(
                                 'parte_id', p.id, 'sku', pr.sku, 'descricao', pr.descricao, 'embalagem', p.embalagem,
                                 'quantidade_informada', p.quantidade_informada, 'quantidade', p.quantidade,
                                 'lote', nullif(p.lote, ''), 'validade', nullif(p.validade, DATE '1900-01-01'),
                                 'criado_em', p.criado_em, 'desfeita', p.desfeita_em IS NOT NULL) ORDER BY p.criado_em)
                                FROM public.inventario_contagem_parte p JOIN public.produto pr ON pr.id = p.produto_id
                               WHERE p.rodada_id = r.id), '[]'::jsonb))
           ORDER BY r.ciclo, r.rodada, r.aberto_em), '[]'::jsonb)
    INTO v_rod
    FROM public.inventario_endereco_rodada r
    LEFT JOIN public.usuario uo ON uo.id = r.operador_id
    LEFT JOIN public.usuario uf ON uf.id = r.fechado_por
   WHERE r.tenant_id = v_tenant AND r.inventario_id = p_inventario_id AND r.endereco_id = p_endereco_id;

  SELECT coalesce(jsonb_agg(jsonb_build_object(
           'tarefa_id', t.id, 'produto_id', pr.id, 'sku', pr.sku, 'descricao', pr.descricao,
           'lote', nullif(i.lote, ''), 'validade', nullif(i.validade, DATE '1900-01-01'),
           'hu', h.codigo_hu, 'ciclo', i.ciclo, 'substituido', i.substituido_em IS NOT NULL,
           'saldo_sistema', i.saldo_sistema,
           'contagem_1', t.quantidade_executada, 'contagem_2', t.quantidade_executada2, 'contagem_3', t.quantidade_executada3,
           'status', t.status, 'proxima_contagem', CASE WHEN t.status IN ('CRIADA', 'ATRIBUIDA', 'EM_ANDAMENTO') THEN t.contagem_inventario END,
           'valor_final', CASE WHEN t.status = 'CONCLUIDA' THEN t.quantidade_executada4 END,
           'ultima_contagem', coalesce(CASE WHEN t.status = 'DIVERGENTE' THEN t.quantidade_executada4 END,
                                       t.quantidade_executada3, t.quantidade_executada2,
                                       CASE WHEN t.status <> 'ATRIBUIDA' THEN t.quantidade_executada END),
           'diferenca', coalesce(CASE WHEN t.status = 'CONCLUIDA' THEN t.quantidade_executada4 END,
                                 CASE WHEN t.status = 'DIVERGENTE' THEN t.quantidade_executada4 END,
                                 t.quantidade_executada3, t.quantidade_executada2, t.quantidade_executada) - i.saldo_sistema)
           ORDER BY i.substituido_em NULLS FIRST, pr.sku, i.lote), '[]'::jsonb)
    INTO v_itens
    FROM public.inventario_endereco_item i
    JOIN public.tarefa t ON t.id = i.tarefa_id
    JOIN public.produto pr ON pr.id = i.produto_id
    LEFT JOIN public.hu h ON h.id = i.hu_id
   WHERE i.tenant_id = v_tenant AND i.inventario_id = p_inventario_id AND i.endereco_id = p_endereco_id;

  RETURN jsonb_build_object('sucesso', true, 'codigo', 'OK', 'dados', jsonb_build_object(
    'endereco', jsonb_build_object('id', v_end.id, 'codigo', v_end.codigo_endereco, 'descricao', v_end.descricao,
                                   'situacao_endereco', v_end.situacao),
    'situacao', coalesce(v_sit.situacao, 'NAO_CONTADO'), 'rodada_atual', v_sit.rodada_atual, 'proxima_rodada', v_sit.proxima_rodada,
    'modalidade_apuracao', v_inv.modalidade_apuracao,
    'tolerancia_pct', v_inv.tolerancia_pct, 'tolerancia_unidades', v_inv.tolerancia_unidades,
    'pode_aceitar', v_sit.situacao = 'EM_APURACAO',
    'pode_recontar', v_sit.situacao = 'EM_APURACAO' AND v_inv.modalidade_apuracao = 'SALDO' AND v_sit.rodada_atual < 3,
    'rodadas', v_rod, 'itens', v_itens));
END $function$;

-- ---------------------------------------------------------------------
-- Decisão do supervisor sobre endereços em apuração
CREATE OR REPLACE FUNCTION public.rpc_inventario_apuracao_decidir(
  p_inventario_id uuid, p_acao text, p_motivo text, p_endereco_ids uuid[] DEFAULT NULL)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public' AS $function$
DECLARE
  v_ctx jsonb; v_tenant uuid; v_usuario uuid; v_inv record; e record; t record;
  v_acao text := upper(btrim(coalesce(p_acao, ''))); v_motivo text := btrim(coalesce(p_motivo, ''));
  v_enderecos integer := 0; v_itens integer := 0; v_ignorados jsonb := '[]'::jsonb; v_alvo integer := 0;
  v_voltou boolean := false; v_dados jsonb;
BEGIN
  v_ctx := public._fn_inventario_contexto_acao('supervisao');
  IF NOT (v_ctx->>'sucesso')::boolean THEN RETURN v_ctx; END IF;
  v_tenant := (v_ctx->>'tenant_id')::uuid;
  v_usuario := (v_ctx->>'usuario_id')::uuid;

  IF v_acao NOT IN ('ACEITAR', 'RECONTAR') THEN
    RETURN jsonb_build_object('sucesso', false, 'codigo', 'ACAO_INVALIDA', 'mensagem', 'Use ACEITAR ou RECONTAR.');
  END IF;
  SELECT * INTO v_inv FROM public.inventario WHERE id = p_inventario_id AND tenant_id = v_tenant FOR UPDATE;
  IF NOT FOUND THEN
    RETURN jsonb_build_object('sucesso', false, 'codigo', 'INVENTARIO_NAO_ENCONTRADO', 'mensagem', 'Inventário não encontrado.');
  END IF;
  IF v_inv.modalidade_apuracao IS NULL THEN
    RETURN jsonb_build_object('sucesso', false, 'codigo', 'CONTAGEM_LIVRE', 'mensagem', 'Este inventário não é contado por endereço.');
  END IF;
  IF v_inv.status NOT IN ('EM_CONTAGEM', 'AGUARDANDO_RECONTAGEM', 'EM_ANALISE', 'EM_APURACAO') THEN
    RETURN jsonb_build_object('sucesso', false, 'codigo', 'INVENTARIO_STATUS_INVALIDO',
      'mensagem', format('O inventário não aceita decisões neste status (%s).', v_inv.status));
  END IF;
  IF length(v_motivo) < 5 THEN
    RETURN jsonb_build_object('sucesso', false, 'codigo', 'MOTIVO_OBRIGATORIO', 'mensagem', 'Descreva o motivo da decisão (mínimo de 5 caracteres).');
  END IF;
  IF v_acao = 'RECONTAR' AND v_inv.modalidade_apuracao <> 'SALDO' THEN
    RETURN jsonb_build_object('sucesso', false, 'codigo', 'RECONTAGEM_NAO_PERMITIDA',
      'mensagem', 'Na contagem × contagem as recontagens são automáticas. Depois da 3ª contagem, aceite a última ou resolva item a item.');
  END IF;

  FOR e IN
    SELECT s.*, public._fn_inv_end_rotulo(s.endereco_id) AS rotulo
      FROM public._fn_inv_end_enderecos(v_tenant, p_inventario_id) s
     WHERE s.situacao = 'EM_APURACAO' AND (p_endereco_ids IS NULL OR s.endereco_id = ANY (p_endereco_ids))
     ORDER BY 1
  LOOP
    v_alvo := v_alvo + 1;
    IF v_acao = 'RECONTAR' AND e.rodada_atual >= 3 THEN
      v_ignorados := v_ignorados || jsonb_build_object('endereco', e.rotulo, 'motivo', 'Já teve 3 contagens: aceite a última ou resolva item a item.');
      CONTINUE;
    END IF;
    FOR t IN SELECT tr.id FROM public.inventario_endereco_item i
               JOIN public.tarefa tr ON tr.id = i.tarefa_id
              WHERE i.inventario_id = p_inventario_id AND i.endereco_id = e.endereco_id
                AND i.substituido_em IS NULL AND tr.status = 'DIVERGENTE'
              FOR UPDATE OF tr LOOP
      IF v_acao = 'ACEITAR' THEN
        PERFORM public._fn_inv_end_aceitar_item(v_tenant, t.id, v_usuario);
      ELSE
        UPDATE public.tarefa SET status = 'EM_ANDAMENTO', contagem_inventario = e.rodada_atual + 1, quantidade_executada4 = NULL
         WHERE id = t.id;
      END IF;
      v_itens := v_itens + 1;
    END LOOP;
    IF v_acao = 'ACEITAR' THEN
      PERFORM public._fn_inv_end_liberar(v_tenant, p_inventario_id, e.endereco_id);
    END IF;
    v_enderecos := v_enderecos + 1;
  END LOOP;

  IF v_alvo = 0 THEN
    RETURN jsonb_build_object('sucesso', false, 'codigo', 'NADA_PARA_DECIDIR',
      'mensagem', 'Nenhum endereço selecionado está em apuração. Atualize a lista.');
  END IF;
  IF v_enderecos = 0 THEN
    RETURN jsonb_build_object('sucesso', false, 'codigo', 'RECONTAGEM_ESGOTADA',
      'mensagem', 'Os endereços selecionados já tiveram 3 contagens. Aceite a última ou resolva item a item.',
      'dados', jsonb_build_object('ignorados', v_ignorados));
  END IF;

  v_dados := jsonb_build_object('acao', v_acao, 'enderecos', v_enderecos, 'itens', v_itens, 'ignorados', v_ignorados,
                                'todos', p_endereco_ids IS NULL);
  INSERT INTO public.inventario_evento (tenant_id, inventario_id, evento, usuario_id, motivo, dados)
  VALUES (v_tenant, p_inventario_id, 'APURACAO_DECIDIDA', v_usuario, v_motivo, v_dados);

  IF v_acao = 'RECONTAR' AND v_inv.status = 'EM_APURACAO' THEN
    PERFORM set_config('logitrack.inventario_motivo', v_motivo, true);
    PERFORM set_config('logitrack.inventario_origem', 'recontagem', true);
    PERFORM set_config('logitrack.inventario_dados', jsonb_build_object('enderecos_recontagem', v_enderecos)::text, true);
    UPDATE public.inventario SET status = 'EM_CONTAGEM', updated_at = now(), updated_by = v_usuario WHERE id = p_inventario_id;
    PERFORM set_config('logitrack.inventario_dados', '', true);
    v_voltou := true;
  END IF;

  RETURN jsonb_build_object('sucesso', true, 'codigo', 'APURACAO_DECIDIDA',
    'mensagem', CASE WHEN v_acao = 'ACEITAR'
                     THEN format('%s endereço(s) aceitos com a última contagem (%s item(ns)).', v_enderecos, v_itens)
                     ELSE format('%s endereço(s) vão para recontagem (%s item(ns)).%s', v_enderecos, v_itens,
                                 CASE WHEN v_voltou THEN ' O inventário voltou para contagem.' ELSE '' END) END,
    'dados', v_dados || jsonb_build_object('inventario_voltou_para_contagem', v_voltou));
END $function$;

-- ---------------------------------------------------------------------
-- Ação do supervisor num endereço: FECHAR / DESCARTAR (aberto) ou REABRIR (concluído)
CREATE OR REPLACE FUNCTION public.rpc_inventario_endereco_supervisor(
  p_inventario_id uuid, p_endereco_id uuid, p_acao text, p_motivo text)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public' AS $function$
DECLARE
  v_ctx jsonb; v_tenant uuid; v_usuario uuid; v_inv record; v_sit record; v_r jsonb; v_rotulo text; v_n integer;
  v_acao text := upper(btrim(coalesce(p_acao, ''))); v_motivo text := btrim(coalesce(p_motivo, ''));
  v_voltou boolean := false; v_aceitos integer := 0; v_proprio boolean; v_final text; t record;
BEGIN
  v_ctx := public._fn_inventario_contexto_acao('supervisao');
  IF NOT (v_ctx->>'sucesso')::boolean THEN RETURN v_ctx; END IF;
  v_tenant := (v_ctx->>'tenant_id')::uuid;
  v_usuario := (v_ctx->>'usuario_id')::uuid;

  IF v_acao NOT IN ('FECHAR', 'FECHAR_ACEITAR', 'DESCARTAR', 'REABRIR') THEN
    RETURN jsonb_build_object('sucesso', false, 'codigo', 'ACAO_INVALIDA', 'mensagem', 'Use FECHAR, FECHAR_ACEITAR, DESCARTAR ou REABRIR.');
  END IF;
  SELECT * INTO v_inv FROM public.inventario WHERE id = p_inventario_id AND tenant_id = v_tenant FOR UPDATE;
  IF NOT FOUND THEN
    RETURN jsonb_build_object('sucesso', false, 'codigo', 'INVENTARIO_NAO_ENCONTRADO', 'mensagem', 'Inventário não encontrado.');
  END IF;
  IF v_inv.modalidade_apuracao IS NULL THEN
    RETURN jsonb_build_object('sucesso', false, 'codigo', 'CONTAGEM_LIVRE', 'mensagem', 'Este inventário não é contado por endereço.');
  END IF;
  IF v_inv.status NOT IN ('EM_CONTAGEM', 'AGUARDANDO_RECONTAGEM', 'EM_ANALISE', 'EM_APURACAO') THEN
    RETURN jsonb_build_object('sucesso', false, 'codigo', 'INVENTARIO_STATUS_INVALIDO',
      'mensagem', format('O inventário não aceita esta ação neste status (%s).', v_inv.status));
  END IF;
  v_rotulo := public._fn_inv_end_rotulo(p_endereco_id);
  SELECT * INTO v_sit FROM public._fn_inv_end_enderecos(v_tenant, p_inventario_id, p_endereco_id);
  -- Fechar a própria contagem não pede motivo (é o mesmo que o operador fechar no coletor);
  -- fechar a de outro operador, descartar, reabrir e aceitar pedem.
  v_proprio := v_sit.situacao = 'ABERTO' AND v_sit.operador_aberto_id = v_usuario;
  IF length(v_motivo) < 5 AND NOT (v_acao = 'FECHAR' AND v_proprio) THEN
    RETURN jsonb_build_object('sucesso', false, 'codigo', 'MOTIVO_OBRIGATORIO', 'mensagem', 'Descreva o motivo (mínimo de 5 caracteres).');
  END IF;

  IF v_acao IN ('FECHAR', 'FECHAR_ACEITAR', 'DESCARTAR') THEN
    IF v_sit.situacao IS DISTINCT FROM 'ABERTO' THEN
      RETURN jsonb_build_object('sucesso', false, 'codigo', 'ENDERECO_NAO_ABERTO',
        'mensagem', format('O endereço %s não está aberto para contagem.', v_rotulo));
    END IF;
    IF v_acao IN ('FECHAR', 'FECHAR_ACEITAR') THEN
      v_r := public._fn_inv_end_fechar_rodada(v_tenant, v_sit.rodada_aberta_id, v_usuario,
                                              CASE WHEN v_proprio THEN 'OPERADOR' ELSE 'SUPERVISOR' END,
                                              nullif(v_motivo, ''));
      IF NOT (v_r->>'sucesso')::boolean THEN RETURN v_r; END IF;
      -- Aceitar já: só o que a regra mandou para o supervisor (nunca pula a recontagem da contagem × contagem)
      IF v_acao = 'FECHAR_ACEITAR' AND v_r->>'situacao' = 'EM_APURACAO' THEN
        FOR t IN SELECT tr.id FROM public.inventario_endereco_item i
                   JOIN public.tarefa tr ON tr.id = i.tarefa_id
                  WHERE i.inventario_id = p_inventario_id AND i.endereco_id = p_endereco_id
                    AND i.substituido_em IS NULL AND tr.status = 'DIVERGENTE'
                  FOR UPDATE OF tr LOOP
          PERFORM public._fn_inv_end_aceitar_item(v_tenant, t.id, v_usuario);
          v_aceitos := v_aceitos + 1;
        END LOOP;
        PERFORM public._fn_inv_end_liberar(v_tenant, p_inventario_id, p_endereco_id);
      END IF;
      SELECT s.situacao INTO v_final FROM public._fn_inv_end_enderecos(v_tenant, p_inventario_id, p_endereco_id) s;
      v_r := v_r || jsonb_build_object('situacao', v_final, 'itens_aceitos', v_aceitos);
    ELSE
      PERFORM public._fn_inv_end_descartar_rodada(v_tenant, v_sit.rodada_aberta_id, v_usuario, v_motivo);
      v_r := jsonb_build_object('rodada', v_sit.rodada_atual);
    END IF;
  ELSE
    IF v_sit.situacao IS DISTINCT FROM 'CONCLUIDO' THEN
      RETURN jsonb_build_object('sucesso', false, 'codigo', 'ENDERECO_NAO_CONCLUIDO',
        'mensagem', format('Só dá para reabrir endereço concluído. O endereço %s está %s.', v_rotulo,
                           lower(replace(coalesce(v_sit.situacao, 'não contado'), '_', ' '))));
    END IF;
    UPDATE public.inventario_endereco_rodada SET status = 'SUBSTITUIDO'
     WHERE inventario_id = p_inventario_id AND endereco_id = p_endereco_id AND ciclo = v_sit.ciclo AND status = 'FECHADO';
    UPDATE public.inventario_endereco_item SET substituido_em = now(), substituido_por = v_usuario
     WHERE inventario_id = p_inventario_id AND endereco_id = p_endereco_id AND ciclo = v_sit.ciclo AND substituido_em IS NULL;
    GET DIAGNOSTICS v_n = ROW_COUNT;
    v_r := jsonb_build_object('ciclo_anterior', v_sit.ciclo, 'itens_substituidos', v_n);
    IF v_inv.status = 'EM_APURACAO' THEN
      PERFORM set_config('logitrack.inventario_motivo', v_motivo, true);
      PERFORM set_config('logitrack.inventario_origem', 'reabrir_endereco', true);
      PERFORM set_config('logitrack.inventario_dados', jsonb_build_object('endereco', v_rotulo)::text, true);
      UPDATE public.inventario SET status = 'EM_CONTAGEM', updated_at = now(), updated_by = v_usuario WHERE id = p_inventario_id;
      PERFORM set_config('logitrack.inventario_dados', '', true);
      v_voltou := true;
    END IF;
  END IF;

  INSERT INTO public.inventario_evento (tenant_id, inventario_id, evento, usuario_id, motivo, dados)
  VALUES (v_tenant, p_inventario_id, 'ENDERECO_SUPERVISOR', v_usuario, nullif(v_motivo, ''),
          jsonb_build_object('acao', v_acao, 'endereco_id', p_endereco_id, 'endereco', v_rotulo, 'propria_contagem', coalesce(v_proprio, false))
          || coalesce(v_r - 'sucesso' - 'codigo', '{}'::jsonb));

  RETURN jsonb_build_object('sucesso', true, 'codigo', 'ENDERECO_' || v_acao,
    'mensagem', CASE
                  WHEN v_acao IN ('FECHAR', 'FECHAR_ACEITAR') THEN
                    format('Endereço %s fechado%s.', v_rotulo, CASE WHEN v_proprio THEN '' ELSE ' pelo supervisor' END)
                    || CASE v_final
                         WHEN 'CONCLUIDO' THEN CASE WHEN v_aceitos > 0 THEN format(' %s item(ns) aceitos e estoque ajustado.', v_aceitos)
                                                    ELSE ' Contagem concluída.' END
                         WHEN 'EM_APURACAO' THEN ' A diferença ficou com o supervisor.'
                         WHEN 'AGUARDANDO_RECONTAGEM' THEN ' Ele vai para recontagem.'
                         ELSE '' END
                  WHEN v_acao = 'DESCARTAR' THEN format('Contagem aberta do endereço %s descartada. O endereço pode ser contado de novo.', v_rotulo)
                  ELSE format('Endereço %s reaberto. A próxima contagem começa do zero e o valor dela é que vale.%s', v_rotulo,
                              CASE WHEN v_voltou THEN ' O inventário voltou para contagem.' ELSE '' END) END,
    'dados', coalesce(v_r, '{}'::jsonb) || jsonb_build_object('inventario_voltou_para_contagem', v_voltou));
END $function$;

-- ---------------------------------------------------------------------
-- O supervisor abre um endereço na web com o próprio usuário (mesma regra do coletor).
-- p_abrir = false só confere: devolve o endereço, a situação e o saldo, sem abrir nada.
CREATE OR REPLACE FUNCTION public.rpc_inventario_endereco_supervisor_abrir(
  p_inventario_id uuid, p_endereco_codigo numeric, p_abrir boolean DEFAULT true)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public' AS $function$
DECLARE
  v_ctx jsonb; v_tenant uuid; v_usuario uuid; v_inv record; v_end record; v_sit record; v_saldo record;
  v_r jsonb; v_info jsonb; v_rotulo text;
BEGIN
  v_ctx := public._fn_inventario_contexto_acao('supervisao');
  IF NOT (v_ctx->>'sucesso')::boolean THEN RETURN v_ctx; END IF;
  v_tenant := (v_ctx->>'tenant_id')::uuid;
  v_usuario := (v_ctx->>'usuario_id')::uuid;

  SELECT * INTO v_inv FROM public.inventario WHERE id = p_inventario_id AND tenant_id = v_tenant;
  IF NOT FOUND THEN
    RETURN jsonb_build_object('sucesso', false, 'codigo', 'INVENTARIO_NAO_ENCONTRADO', 'mensagem', 'Inventário não encontrado.');
  END IF;
  IF v_inv.modalidade_apuracao IS NULL THEN
    RETURN jsonb_build_object('sucesso', false, 'codigo', 'CONTAGEM_LIVRE', 'mensagem', 'Este inventário não é contado por endereço.');
  END IF;
  IF v_inv.status = 'EM_APURACAO' THEN
    RETURN jsonb_build_object('sucesso', false, 'codigo', 'CONTAGEM_ENCERRADA',
      'mensagem', 'A contagem está encerrada. Use Retomar contagem para abrir endereços de novo.');
  END IF;
  IF p_endereco_codigo IS NULL THEN
    RETURN jsonb_build_object('sucesso', false, 'codigo', 'ENDERECO_NAO_ENCONTRADO', 'mensagem', 'Digite o código do endereço.');
  END IF;

  SELECT e.id, e.codigo_endereco, e.descricao, e.ativo, e.armazem_id INTO v_end
    FROM public.endereco e
   WHERE e.tenant_id = v_tenant AND e.codigo_endereco = p_endereco_codigo
   ORDER BY (e.armazem_id = v_inv.armazem_id) DESC, e.ativo DESC
   LIMIT 1;
  IF NOT FOUND THEN
    RETURN jsonb_build_object('sucesso', false, 'codigo', 'ENDERECO_NAO_ENCONTRADO',
      'mensagem', format('Não existe endereço com o código %s. Confira o código no cadastro de endereços.', p_endereco_codigo));
  END IF;
  IF v_end.armazem_id IS DISTINCT FROM v_inv.armazem_id THEN
    RETURN jsonb_build_object('sucesso', false, 'codigo', 'ENDERECO_OUTRO_ARMAZEM',
      'mensagem', format('O endereço %s é de outro armazém. Este inventário só conta o armazém dele.', p_endereco_codigo));
  END IF;
  IF NOT v_end.ativo THEN
    RETURN jsonb_build_object('sucesso', false, 'codigo', 'ENDERECO_INATIVO',
      'mensagem', format('O endereço %s está inativo. Ative o endereço no cadastro para contar.', p_endereco_codigo));
  END IF;
  v_rotulo := coalesce(nullif(btrim(v_end.descricao), ''), v_end.codigo_endereco::text);

  SELECT * INTO v_sit FROM public._fn_inv_end_enderecos(v_tenant, p_inventario_id, v_end.id);
  SELECT count(DISTINCT eg.produto_id) AS produtos, coalesce(sum(eg.quantidade_total), 0) AS quantidade INTO v_saldo
    FROM public.estoque_geral eg
   WHERE eg.tenant_id = v_tenant AND eg.empresa_id = v_inv.empresa_id AND eg.endereco_id = v_end.id AND eg.quantidade_total > 0;
  v_info := jsonb_build_object(
    'endereco', jsonb_build_object('id', v_end.id, 'codigo', v_end.codigo_endereco, 'descricao', v_end.descricao, 'rotulo', v_rotulo),
    'situacao', coalesce(v_sit.situacao, 'NAO_CONTADO'),
    'operador_aberto', (SELECT u.nome FROM public.usuario u WHERE u.id = v_sit.operador_aberto_id),
    'aberto_por_mim', v_sit.operador_aberto_id IS NOT DISTINCT FROM v_usuario AND v_sit.operador_aberto_id IS NOT NULL,
    'saldo_produtos', v_saldo.produtos, 'saldo_quantidade', v_saldo.quantidade);

  IF NOT coalesce(p_abrir, true) THEN
    RETURN jsonb_build_object('sucesso', true, 'codigo', 'ENDERECO_CONFERIDO',
      'mensagem', format('Endereço %s encontrado.', v_rotulo), 'dados', v_info);
  END IF;

  v_r := public._fn_inv_end_abrir_rodada(v_tenant, v_usuario, p_inventario_id, p_endereco_codigo);
  IF NOT (v_r->>'sucesso')::boolean THEN
    RETURN v_r || jsonb_build_object('dados', coalesce(v_r->'dados', '{}'::jsonb) || v_info);
  END IF;
  IF v_r->>'codigo' = 'ENDERECO_ABERTO' THEN
    INSERT INTO public.inventario_evento (tenant_id, inventario_id, evento, usuario_id, motivo, dados)
    VALUES (v_tenant, p_inventario_id, 'ENDERECO_SUPERVISOR', v_usuario, NULL,
            jsonb_build_object('acao', 'ABRIR', 'endereco_id', v_end.id, 'endereco', v_rotulo,
                               'rodada_id', v_r->'dados'->>'rodada_id', 'rodada', (v_r->'dados'->>'rodada')::integer));
  END IF;
  RETURN jsonb_build_object('sucesso', true, 'codigo', v_r->>'codigo',
    'mensagem', CASE WHEN v_r->>'codigo' = 'ENDERECO_JA_ABERTO'
                     THEN format('O endereço %s já está aberto com você.', v_rotulo)
                     ELSE format('Endereço %s aberto com o seu usuário (%sª contagem). Leia os produtos no coletor ou feche aqui; o que não for lido conta como zero.',
                                 v_rotulo, v_r->'dados'->>'rodada') END,
    'dados', v_r->'dados' || v_info);
END $function$;

-- ---------------------------------------------------------------------
-- "O mesmo operador pode recontar"
CREATE OR REPLACE FUNCTION public.rpc_inventario_config_recontagem(p_inventario_id uuid, p_permite boolean, p_motivo text)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public' AS $function$
DECLARE v_ctx jsonb; v_tenant uuid; v_usuario uuid; v_inv record; v_motivo text := btrim(coalesce(p_motivo, ''));
BEGIN
  v_ctx := public._fn_inventario_contexto_acao('supervisao');
  IF NOT (v_ctx->>'sucesso')::boolean THEN RETURN v_ctx; END IF;
  v_tenant := (v_ctx->>'tenant_id')::uuid;
  v_usuario := (v_ctx->>'usuario_id')::uuid;

  SELECT * INTO v_inv FROM public.inventario WHERE id = p_inventario_id AND tenant_id = v_tenant FOR UPDATE;
  IF NOT FOUND THEN
    RETURN jsonb_build_object('sucesso', false, 'codigo', 'INVENTARIO_NAO_ENCONTRADO', 'mensagem', 'Inventário não encontrado.');
  END IF;
  IF v_inv.modalidade_apuracao IS NULL THEN
    RETURN jsonb_build_object('sucesso', false, 'codigo', 'CONTAGEM_LIVRE', 'mensagem', 'Este inventário não é contado por endereço.');
  END IF;
  IF v_inv.status NOT IN ('EM_CONTAGEM', 'AGUARDANDO_RECONTAGEM', 'EM_ANALISE', 'EM_APURACAO') THEN
    RETURN jsonb_build_object('sucesso', false, 'codigo', 'INVENTARIO_STATUS_INVALIDO',
      'mensagem', format('Só dá para mudar com o inventário aberto. Status atual: %s.', v_inv.status));
  END IF;
  IF p_permite IS NULL THEN
    RETURN jsonb_build_object('sucesso', false, 'codigo', 'VALOR_OBRIGATORIO', 'mensagem', 'Informe se o mesmo operador pode recontar.');
  END IF;
  IF p_permite = v_inv.permite_mesmo_operador_recontagem THEN
    RETURN jsonb_build_object('sucesso', true, 'codigo', 'SEM_ALTERACAO', 'mensagem', 'A configuração já estava assim.',
      'dados', jsonb_build_object('permite_mesmo_operador_recontagem', p_permite));
  END IF;
  IF length(v_motivo) < 5 THEN
    RETURN jsonb_build_object('sucesso', false, 'codigo', 'MOTIVO_OBRIGATORIO', 'mensagem', 'Descreva o motivo da mudança (mínimo de 5 caracteres).');
  END IF;

  UPDATE public.inventario SET permite_mesmo_operador_recontagem = p_permite, updated_at = now(), updated_by = v_usuario
   WHERE id = p_inventario_id;
  INSERT INTO public.inventario_evento (tenant_id, inventario_id, evento, usuario_id, motivo, dados)
  VALUES (v_tenant, p_inventario_id, 'CONFIG_ALTERADA', v_usuario, v_motivo,
          jsonb_build_object('campo', 'permite_mesmo_operador_recontagem',
                             'de', v_inv.permite_mesmo_operador_recontagem, 'para', p_permite));
  RETURN jsonb_build_object('sucesso', true, 'codigo', 'CONFIG_ALTERADA',
    'mensagem', CASE WHEN p_permite THEN 'O operador que já contou um endereço agora pode recontá-lo.'
                     ELSE 'A recontagem agora precisa ser feita por outro operador.' END,
    'dados', jsonb_build_object('permite_mesmo_operador_recontagem', p_permite));
END $function$;

DO $$
DECLARE f text;
BEGIN
  FOREACH f IN ARRAY ARRAY[
    'public.rpc_inventario_apuracao(uuid,text,text,integer,integer)',
    'public.rpc_inventario_apuracao_endereco(uuid,uuid)',
    'public.rpc_inventario_apuracao_decidir(uuid,text,text,uuid[])',
    'public.rpc_inventario_endereco_supervisor(uuid,uuid,text,text)',
    'public.rpc_inventario_endereco_supervisor_abrir(uuid,numeric,boolean)',
    'public.rpc_inventario_config_recontagem(uuid,boolean,text)'] LOOP
    EXECUTE format('REVOKE ALL ON FUNCTION %s FROM PUBLIC, anon', f);
    EXECUTE format('GRANT EXECUTE ON FUNCTION %s TO authenticated, service_role', f);
  END LOOP;
END $$;
