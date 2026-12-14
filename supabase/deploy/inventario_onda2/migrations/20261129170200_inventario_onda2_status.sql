-- =====================================================================
-- 2026-11-29 · Inventário · Onda 2 (3/6) · Cancelar, encerrar e cobertura (pontos 6 e 7)
--
-- Antes: inventário não tinha cancelamento nem forma de encerrar com itens
-- pendentes (12 abertos em produção, os mais antigos há 139 dias), e finalizar o
-- GERAL não mostrava os endereços com saldo que ninguém visitou.
-- Agora, em rpc_inventario_alterar_status:
--   • CANCELAR (motivo obrigatório): só sem ajuste de estoque gravado; cancela
--     as tarefas abertas, libera os endereços e o inventário fica CANCELADO;
--     com ajuste → INVENTARIO_COM_AJUSTE (use Encerrar com pendências);
--   • ENCERRAR (motivo obrigatório): cancela as tarefas abertas e as divergências
--     sem resolução e finaliza; os ajustes já feitos continuam valendo;
--   • FINALIZAR do GERAL: com endereço × SKU com saldo não visitado devolve
--     COBERTURA_INCOMPLETA (números e amostra) e só finaliza com motivo;
--     com tarefa aberta → INVENTARIO_COM_PENDENCIAS, como nos demais tipos;
--   • permissão por ação: PAUSAR = Inventário · Pausar, RETOMAR = Liberar contagem,
--     FINALIZAR = Finalizar, CANCELAR/ENCERRAR = Supervisão (sem a permissão da
--     ação no tenant, vale Inventário · Alterar, como na Onda 1).
-- Gatilho de status: CANCELADO a partir de qualquer status aberto, nunca com
-- ajuste gravado, e não sai mais de CANCELADO. O histórico guarda os números
-- (tarefas canceladas, cobertura) em inventario_evento.dados.
-- Resolver divergência passa a exigir Inventário · Supervisão.
-- Reversão: supabase/deploy/inventario_onda2/99_reversao.sql
-- =====================================================================

CREATE OR REPLACE FUNCTION public._fn_inventario_transicao_permitida(p_de text, p_para text)
RETURNS boolean LANGUAGE sql IMMUTABLE SET search_path TO 'public' AS $function$
  SELECT p_de = p_para OR (p_de, p_para) IN (
    ('CRIADO', 'GERANDO_TAREFAS'), ('CRIADO', 'EM_CONTAGEM'), ('CRIADO', 'CANCELADO'),
    ('GERANDO_TAREFAS', 'EM_CONTAGEM'), ('GERANDO_TAREFAS', 'CRIADO'), ('GERANDO_TAREFAS', 'CANCELADO'),
    ('EM_CONTAGEM', 'AGUARDANDO_RECONTAGEM'), ('EM_CONTAGEM', 'EM_ANALISE'), ('EM_CONTAGEM', 'FINALIZADO'), ('EM_CONTAGEM', 'CANCELADO'),
    ('AGUARDANDO_RECONTAGEM', 'EM_CONTAGEM'), ('AGUARDANDO_RECONTAGEM', 'EM_ANALISE'), ('AGUARDANDO_RECONTAGEM', 'FINALIZADO'), ('AGUARDANDO_RECONTAGEM', 'CANCELADO'),
    ('EM_ANALISE', 'EM_CONTAGEM'), ('EM_ANALISE', 'FINALIZADO'), ('EM_ANALISE', 'CANCELADO'));
$function$;

CREATE OR REPLACE FUNCTION public.tg_inventario_validar_status()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public' AS $function$
DECLARE v_ajustados integer;
BEGIN
  IF NOT public._fn_inventario_transicao_permitida(OLD.status::text, NEW.status::text) THEN
    RAISE EXCEPTION '%', json_build_object(
      'codigo', 'INVENTARIO_TRANSICAO_INVALIDA',
      'mensagem', format('O inventário nº %s não pode passar de %s para %s.', OLD.numero_inventario, OLD.status, NEW.status)
    )::text USING ERRCODE = 'P0001';
  END IF;
  IF NEW.status::text = 'CANCELADO' THEN
    v_ajustados := public._fn_inventario_itens_ajustados(NEW.tenant_id, NEW.id);
    IF v_ajustados > 0 THEN
      RAISE EXCEPTION '%', json_build_object(
        'codigo', 'INVENTARIO_COM_AJUSTE',
        'mensagem', format('O inventário nº %s já ajustou o estoque de %s item(ns) e não pode ser cancelado. Use Encerrar com pendências.',
                           OLD.numero_inventario, v_ajustados)
      )::text USING ERRCODE = 'P0001';
    END IF;
  END IF;
  RETURN NEW;
END $function$;

CREATE OR REPLACE FUNCTION public.tg_inventario_registrar_status()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public' AS $function$
DECLARE v_dados jsonb;
BEGIN
  BEGIN
    v_dados := nullif(current_setting('logitrack.inventario_dados', true), '')::jsonb;
  EXCEPTION WHEN others THEN v_dados := NULL;
  END;
  INSERT INTO public.inventario_evento (tenant_id, inventario_id, evento, status_anterior, status_novo, usuario_id, motivo, dados)
  VALUES (NEW.tenant_id, NEW.id, 'STATUS_ALTERADO', OLD.status::text, NEW.status::text,
          (SELECT u.id FROM public.usuario u WHERE u.auth_user_id = auth.uid() AND u.tenant_id = NEW.tenant_id LIMIT 1),
          nullif(btrim(coalesce(current_setting('logitrack.inventario_motivo', true), '')), ''),
          jsonb_build_object('origem', coalesce(nullif(current_setting('logitrack.inventario_origem', true), ''), 'sistema'))
            || coalesce(v_dados, '{}'::jsonb));
  RETURN NULL;
END $function$;

REVOKE ALL ON FUNCTION public.tg_inventario_validar_status() FROM PUBLIC, anon, authenticated;

-- Ações de status pela web
CREATE OR REPLACE FUNCTION public.rpc_inventario_alterar_status(p_inventario_id uuid, p_acao text, p_motivo text DEFAULT NULL)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public' AS $function$
DECLARE
  v_ctx jsonb; v_tenant uuid; v_usuario uuid; v_inv record;
  v_acao text := upper(btrim(coalesce(p_acao, ''))); v_motivo text := btrim(coalesce(p_motivo, ''));
  v_para text; v_abertas integer; v_div integer; v_ajustados integer;
  v_cob jsonb; v_canc jsonb; v_fech jsonb; v_dados jsonb := '{}'::jsonb;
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

  PERFORM set_config('logitrack.inventario_motivo', v_motivo, true);
  PERFORM set_config('logitrack.inventario_origem', 'web', true);
  PERFORM set_config('logitrack.inventario_dados', '', true);

  -- ---------------- PAUSAR / RETOMAR ----------------
  IF v_acao IN ('PAUSAR', 'RETOMAR') THEN
    IF v_acao = 'PAUSAR' AND v_inv.status NOT IN ('EM_CONTAGEM', 'AGUARDANDO_RECONTAGEM') THEN
      RETURN jsonb_build_object('sucesso', false, 'codigo', 'ACAO_INVALIDA_PARA_STATUS',
        'mensagem', format('Só dá para pausar inventário em contagem. Status atual: %s.', v_inv.status));
    END IF;
    IF v_acao = 'RETOMAR' AND v_inv.status <> 'EM_ANALISE' THEN
      RETURN jsonb_build_object('sucesso', false, 'codigo', 'ACAO_INVALIDA_PARA_STATUS',
        'mensagem', format('Só dá para retomar inventário pausado. Status atual: %s.', v_inv.status));
    END IF;
    v_para := CASE v_acao WHEN 'PAUSAR' THEN 'EM_ANALISE' ELSE 'EM_CONTAGEM' END;
    UPDATE public.inventario SET status = v_para::enum_status_inventario, updated_at = now(), updated_by = v_usuario
     WHERE id = p_inventario_id;
    RETURN jsonb_build_object('sucesso', true, 'codigo', 'STATUS_ALTERADO', 'status_anterior', v_inv.status, 'status_novo', v_para,
      'mensagem', CASE v_para WHEN 'EM_ANALISE' THEN 'Inventário pausado.' ELSE 'Inventário retomado.' END);
  END IF;

  -- ---------------- CANCELAR ----------------
  IF v_acao = 'CANCELAR' THEN
    IF v_inv.status NOT IN ('CRIADO', 'GERANDO_TAREFAS', 'EM_CONTAGEM', 'AGUARDANDO_RECONTAGEM', 'EM_ANALISE') THEN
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
    v_canc := public._fn_inventario_cancelar_tarefas(v_tenant, p_inventario_id, 'INVENTARIO_CANCELADO');
    PERFORM set_config('logitrack.inventario_dados', v_canc::text, true);
    UPDATE public.inventario SET status = 'CANCELADO', updated_at = now(), updated_by = v_usuario
     WHERE id = p_inventario_id;
    RETURN jsonb_build_object('sucesso', true, 'codigo', 'STATUS_ALTERADO', 'status_anterior', v_inv.status,
      'status_novo', 'CANCELADO', 'dados', v_canc,
      'mensagem', format('Inventário cancelado. %s tarefa(s) cancelada(s); o estoque não mudou.', v_canc->>'tarefas_canceladas'));
  END IF;

  -- ---------------- FINALIZAR / ENCERRAR ----------------
  IF v_inv.status NOT IN ('EM_CONTAGEM', 'AGUARDANDO_RECONTAGEM', 'EM_ANALISE') THEN
    RETURN jsonb_build_object('sucesso', false, 'codigo', 'ACAO_INVALIDA_PARA_STATUS',
      'mensagem', format('Este inventário não pode ser finalizado. Status atual: %s.', v_inv.status));
  END IF;
  IF v_acao = 'ENCERRAR' AND length(v_motivo) < 5 THEN
    RETURN jsonb_build_object('sucesso', false, 'codigo', 'MOTIVO_OBRIGATORIO',
      'mensagem', 'Descreva por que o inventário fecha com pendências (mínimo de 5 caracteres).');
  END IF;

  SELECT count(*) FILTER (WHERE t.status NOT IN ('CONCLUIDA', 'DIVERGENTE', 'CANCELADA', 'AUDITADA')),
         count(*) FILTER (WHERE t.status = 'DIVERGENTE')
    INTO v_abertas, v_div
    FROM public.tarefa t
   WHERE t.id_documento_origem = p_inventario_id AND t.tipo_documento_origem = 'INVENTARIO' AND t.tenant_id = v_tenant;

  IF v_acao = 'FINALIZAR' AND (v_abertas > 0 OR v_div > 0) THEN
    RETURN jsonb_build_object('sucesso', false, 'codigo', 'INVENTARIO_COM_PENDENCIAS',
      'mensagem', format('Faltam %s item(ns) sem contagem final e %s divergência(s) para o supervisor resolver. Para fechar assim mesmo, use Encerrar com pendências.', v_abertas, v_div),
      'dados', jsonb_build_object('tarefas_abertas', v_abertas, 'divergencias', v_div));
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
    v_canc := public._fn_inventario_cancelar_tarefas(v_tenant, p_inventario_id, 'INVENTARIO_ENCERRADO');
    v_dados := v_dados || v_canc || jsonb_build_object('encerrado_com_pendencias', true);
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

-- Resolver divergência: permissão Inventário · Supervisão (corpo igual ao da Onda 1)
CREATE OR REPLACE FUNCTION public.rpc_inventario_resolver_divergencia(p_tarefa_id uuid, p_quantidade numeric, p_motivo text)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public' AS $function$
DECLARE
  v_ctx jsonb; v_tenant uuid; v_usuario uuid; v_t record; v_inv record; v_ult record;
  v_exec uuid; v_finalizou boolean; v_ajuste numeric; v_motivo text := btrim(coalesce(p_motivo, ''));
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
