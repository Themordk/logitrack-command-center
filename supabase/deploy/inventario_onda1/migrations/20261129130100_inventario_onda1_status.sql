-- =====================================================================
-- 2026-11-29 · Inventário · Onda 1 (2/4) · Status só por regra (pontos 3 e 4)
--
-- Antes: "Liberar"/"Pausar" na web gravavam o status direto na tabela e abrir a
-- lista da 2ª/3ª contagem no coletor punha o inventário em EM_CONTAGEM, mesmo
-- finalizado ou pausado (caso do inventário 60).
-- Agora:
--   • gatilho recusa qualquer transição fora da tabela abaixo, venha de onde vier
--     (RPC, tela ou update direto) → INVENTARIO_TRANSICAO_INVALIDA;
--   • toda troca de status fica em inventario_evento (quem, quando, motivo);
--   • rpc_inventario_alterar_status: PAUSAR, RETOMAR e FINALIZAR, com permissão
--     web.atividades.inventario:UPDATE;
--   • _fn_inventario_tentar_finalizar: finaliza sozinho só sem tarefa aberta e
--     sem divergência por resolver (ponto 5). Tarefa CANCELADA conta como encerrada.
--
-- Transições permitidas (FINALIZADO não sai mais):
--   CRIADO → GERANDO_TAREFAS | EM_CONTAGEM
--   GERANDO_TAREFAS → EM_CONTAGEM | CRIADO
--   EM_CONTAGEM → AGUARDANDO_RECONTAGEM | EM_ANALISE | FINALIZADO
--   AGUARDANDO_RECONTAGEM → EM_CONTAGEM | EM_ANALISE | FINALIZADO
--   EM_ANALISE (pausado) → EM_CONTAGEM | FINALIZADO
-- Reversão: supabase/deploy/inventario_onda1/99_reversao.sql
-- =====================================================================

CREATE OR REPLACE FUNCTION public._fn_inventario_transicao_permitida(p_de text, p_para text)
RETURNS boolean LANGUAGE sql IMMUTABLE SET search_path TO 'public' AS $function$
  SELECT p_de = p_para OR (p_de, p_para) IN (
    ('CRIADO', 'GERANDO_TAREFAS'), ('CRIADO', 'EM_CONTAGEM'),
    ('GERANDO_TAREFAS', 'EM_CONTAGEM'), ('GERANDO_TAREFAS', 'CRIADO'),
    ('EM_CONTAGEM', 'AGUARDANDO_RECONTAGEM'), ('EM_CONTAGEM', 'EM_ANALISE'), ('EM_CONTAGEM', 'FINALIZADO'),
    ('AGUARDANDO_RECONTAGEM', 'EM_CONTAGEM'), ('AGUARDANDO_RECONTAGEM', 'EM_ANALISE'), ('AGUARDANDO_RECONTAGEM', 'FINALIZADO'),
    ('EM_ANALISE', 'EM_CONTAGEM'), ('EM_ANALISE', 'FINALIZADO'));
$function$;

CREATE OR REPLACE FUNCTION public.tg_inventario_validar_status()
RETURNS trigger LANGUAGE plpgsql SET search_path TO 'public' AS $function$
BEGIN
  IF NOT public._fn_inventario_transicao_permitida(OLD.status::text, NEW.status::text) THEN
    RAISE EXCEPTION '%', json_build_object(
      'codigo', 'INVENTARIO_TRANSICAO_INVALIDA',
      'mensagem', format('O inventário nº %s não pode passar de %s para %s.', OLD.numero_inventario, OLD.status, NEW.status)
    )::text USING ERRCODE = 'P0001';
  END IF;
  RETURN NEW;
END $function$;

CREATE OR REPLACE FUNCTION public.tg_inventario_registrar_status()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public' AS $function$
BEGIN
  INSERT INTO public.inventario_evento (tenant_id, inventario_id, evento, status_anterior, status_novo, usuario_id, motivo, dados)
  VALUES (NEW.tenant_id, NEW.id, 'STATUS_ALTERADO', OLD.status::text, NEW.status::text,
          (SELECT u.id FROM public.usuario u WHERE u.auth_user_id = auth.uid() AND u.tenant_id = NEW.tenant_id LIMIT 1),
          nullif(btrim(coalesce(current_setting('logitrack.inventario_motivo', true), '')), ''),
          jsonb_build_object('origem', coalesce(nullif(current_setting('logitrack.inventario_origem', true), ''), 'sistema')));
  RETURN NULL;
END $function$;

DROP TRIGGER IF EXISTS trg_inventario_validar_status ON public.inventario;
CREATE TRIGGER trg_inventario_validar_status
  BEFORE UPDATE OF status ON public.inventario
  FOR EACH ROW WHEN (OLD.status IS DISTINCT FROM NEW.status)
  EXECUTE FUNCTION public.tg_inventario_validar_status();

DROP TRIGGER IF EXISTS trg_inventario_registrar_status ON public.inventario;
CREATE TRIGGER trg_inventario_registrar_status
  AFTER UPDATE OF status ON public.inventario
  FOR EACH ROW WHEN (OLD.status IS DISTINCT FROM NEW.status)
  EXECUTE FUNCTION public.tg_inventario_registrar_status();

-- Libera o endereço bloqueado para o inventário quando não sobra tarefa aberta nele
CREATE OR REPLACE FUNCTION public._fn_inventario_liberar_endereco(p_tenant_id uuid, p_endereco_id uuid, p_tarefa_id uuid)
RETURNS void LANGUAGE sql SECURITY DEFINER SET search_path TO 'public' AS $function$
  UPDATE public.endereco
     SET situacao = (CASE WHEN EXISTS (SELECT 1 FROM public.estoque_geral eg
                                        WHERE eg.endereco_id = p_endereco_id AND eg.quantidade_total > 0)
                          THEN 'OCUPADO' ELSE 'LIVRE' END)::enum_situacao_endereco
   WHERE id = p_endereco_id
     AND tenant_id = p_tenant_id
     AND situacao = 'BLOQUEADO_INVENTARIO'
     AND NOT EXISTS (SELECT 1 FROM public.tarefa t2
                      WHERE t2.id_local_origem = p_endereco_id
                        AND t2.tipo_documento_origem = 'INVENTARIO'
                        AND t2.tenant_id = p_tenant_id
                        AND t2.id <> p_tarefa_id
                        AND t2.status NOT IN ('CONCLUIDA', 'DIVERGENTE', 'CANCELADA'));
$function$;

-- Finaliza o inventário só quando não há tarefa aberta nem divergência por resolver.
-- Devolve true se finalizou agora.
CREATE OR REPLACE FUNCTION public._fn_inventario_tentar_finalizar(p_tenant_id uuid, p_inventario_id uuid, p_usuario_id uuid)
RETURNS boolean LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public' AS $function$
DECLARE v_total integer; v_div integer; v_acur numeric;
BEGIN
  IF EXISTS (SELECT 1 FROM public.tarefa t
              WHERE t.id_documento_origem = p_inventario_id AND t.tipo_documento_origem = 'INVENTARIO'
                AND t.tenant_id = p_tenant_id AND t.status NOT IN ('CONCLUIDA', 'CANCELADA')) THEN
    RETURN false;   -- tarefa aberta ou DIVERGENTE (precisa do supervisor)
  END IF;

  SELECT count(*), count(*) FILTER (WHERE t.quantidade_executada4 IS DISTINCT FROM t.quantidade_requerida)
    INTO v_total, v_div
    FROM public.tarefa t
   WHERE t.id_documento_origem = p_inventario_id AND t.tipo_documento_origem = 'INVENTARIO'
     AND t.tenant_id = p_tenant_id AND t.status = 'CONCLUIDA';

  v_acur := CASE WHEN v_total > 0 THEN round(((v_total - v_div)::numeric / v_total) * 100, 2) ELSE 0 END;

  UPDATE public.inventario
     SET status = 'FINALIZADO', total_itens = v_total, total_divergencias = v_div, acuracidade = v_acur,
         finalizado_em = now(), finalizado_por = p_usuario_id, updated_at = now(), updated_by = p_usuario_id
   WHERE id = p_inventario_id AND tenant_id = p_tenant_id
     AND status IN ('EM_CONTAGEM', 'AGUARDANDO_RECONTAGEM');
  RETURN FOUND;
END $function$;

REVOKE ALL ON FUNCTION public._fn_inventario_liberar_endereco(uuid, uuid, uuid) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public._fn_inventario_tentar_finalizar(uuid, uuid, uuid) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.tg_inventario_registrar_status() FROM PUBLIC, anon, authenticated;

-- Ações de status pela web
CREATE OR REPLACE FUNCTION public.rpc_inventario_alterar_status(p_inventario_id uuid, p_acao text, p_motivo text DEFAULT NULL)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public' AS $function$
DECLARE
  v_ctx jsonb; v_tenant uuid; v_usuario uuid; v_inv record; v_acao text := upper(btrim(coalesce(p_acao, '')));
  v_para text; v_abertas integer; v_div integer; v_r jsonb;
BEGIN
  v_ctx := public._fn_inventario_contexto(ARRAY['web.atividades.inventario:UPDATE']);
  IF NOT (v_ctx->>'sucesso')::boolean THEN RETURN v_ctx; END IF;
  v_tenant := (v_ctx->>'tenant_id')::uuid;
  v_usuario := (v_ctx->>'usuario_id')::uuid;

  SELECT * INTO v_inv FROM public.inventario WHERE id = p_inventario_id AND tenant_id = v_tenant FOR UPDATE;
  IF NOT FOUND THEN
    RETURN jsonb_build_object('sucesso', false, 'codigo', 'INVENTARIO_NAO_ENCONTRADO', 'mensagem', 'Inventário não encontrado.');
  END IF;

  PERFORM set_config('logitrack.inventario_motivo', coalesce(p_motivo, ''), true);
  PERFORM set_config('logitrack.inventario_origem', 'web', true);

  IF v_acao = 'PAUSAR' THEN
    IF v_inv.status NOT IN ('EM_CONTAGEM', 'AGUARDANDO_RECONTAGEM') THEN
      RETURN jsonb_build_object('sucesso', false, 'codigo', 'ACAO_INVALIDA_PARA_STATUS',
        'mensagem', format('Só dá para pausar inventário em contagem. Status atual: %s.', v_inv.status));
    END IF;
    v_para := 'EM_ANALISE';
  ELSIF v_acao = 'RETOMAR' THEN
    IF v_inv.status <> 'EM_ANALISE' THEN
      RETURN jsonb_build_object('sucesso', false, 'codigo', 'ACAO_INVALIDA_PARA_STATUS',
        'mensagem', format('Só dá para retomar inventário pausado. Status atual: %s.', v_inv.status));
    END IF;
    v_para := 'EM_CONTAGEM';
  ELSIF v_acao = 'FINALIZAR' THEN
    IF v_inv.status NOT IN ('EM_CONTAGEM', 'AGUARDANDO_RECONTAGEM', 'EM_ANALISE') THEN
      RETURN jsonb_build_object('sucesso', false, 'codigo', 'ACAO_INVALIDA_PARA_STATUS',
        'mensagem', format('Este inventário não pode ser finalizado. Status atual: %s.', v_inv.status));
    END IF;
    IF v_inv.tipo_inventario = 'GERAL' THEN
      v_r := public.fn_inventario_finalizar_geral(v_tenant, p_inventario_id, v_usuario)::jsonb;
      RETURN v_r || jsonb_build_object('codigo', CASE WHEN (v_r->>'sucesso')::boolean THEN 'STATUS_ALTERADO' ELSE v_r->>'codigo' END,
                                       'status_anterior', v_inv.status, 'status_novo', 'FINALIZADO');
    END IF;
    SELECT count(*) FILTER (WHERE t.status NOT IN ('CONCLUIDA', 'DIVERGENTE', 'CANCELADA')),
           count(*) FILTER (WHERE t.status = 'DIVERGENTE')
      INTO v_abertas, v_div
      FROM public.tarefa t
     WHERE t.id_documento_origem = p_inventario_id AND t.tipo_documento_origem = 'INVENTARIO' AND t.tenant_id = v_tenant;
    IF v_abertas > 0 OR v_div > 0 THEN
      RETURN jsonb_build_object('sucesso', false, 'codigo', 'INVENTARIO_COM_PENDENCIAS',
        'mensagem', format('Faltam %s item(ns) sem contagem final e %s divergência(s) para o supervisor resolver.', v_abertas, v_div),
        'dados', jsonb_build_object('tarefas_abertas', v_abertas, 'divergencias', v_div));
    END IF;
    IF v_inv.status = 'EM_ANALISE' THEN
      UPDATE public.inventario SET status = 'EM_CONTAGEM' WHERE id = p_inventario_id;
    END IF;
    PERFORM public._fn_inventario_tentar_finalizar(v_tenant, p_inventario_id, v_usuario);
    RETURN jsonb_build_object('sucesso', true, 'codigo', 'STATUS_ALTERADO', 'status_anterior', v_inv.status,
      'status_novo', 'FINALIZADO', 'mensagem', 'Inventário finalizado.');
  ELSE
    RETURN jsonb_build_object('sucesso', false, 'codigo', 'ACAO_INVALIDA',
      'mensagem', 'Ação de status desconhecida. Use PAUSAR, RETOMAR ou FINALIZAR.');
  END IF;

  UPDATE public.inventario SET status = v_para::enum_status_inventario, updated_at = now(), updated_by = v_usuario
   WHERE id = p_inventario_id;

  RETURN jsonb_build_object('sucesso', true, 'codigo', 'STATUS_ALTERADO', 'status_anterior', v_inv.status, 'status_novo', v_para,
    'mensagem', CASE v_para WHEN 'EM_ANALISE' THEN 'Inventário pausado.' ELSE 'Inventário retomado.' END);
END $function$;

REVOKE ALL ON FUNCTION public.rpc_inventario_alterar_status(uuid, text, text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.rpc_inventario_alterar_status(uuid, text, text) TO authenticated, service_role;
