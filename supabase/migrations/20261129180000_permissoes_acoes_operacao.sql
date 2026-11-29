-- 29/11/2026 · Permissão por ação nas telas de Operação
--
-- Cada ação (liberar onda, cancelar movimento, limpar separação…) vira um submódulo
-- <tela>.<acao> com a ação EXECUTE, exibido em Perfis de Acesso logo abaixo da tela.
--
-- Concessão inicial (só quando a permissão é criada; rodar de novo não remarca nada):
--   · perfis que têm Visualizar (READ) na tela recebem a ação → ninguém perde o que já fazia;
--   · "Responsáveis" segue a regra que o banco já aplicava (Editar na tela);
--   · perfis com acesso total recebem tudo pelo gatilho trg_permissao_conceder_acesso_total.
--
-- Bloqueio no banco: _fn_exigir_acao é chamada no início das funções de cada ação e só
-- exige a permissão quando a função é chamada DIRETO pela API (o texto do comando do
-- cliente, current_query(), contém "public"."<funcao>"(). Chamadas internas (coletor
-- finalizando conferência, cron, gatilhos, outra RPC) não são afetadas.
-- Ações que gravavam direto na tabela ganham RPC própria (a tela passa a usá-las).
--
-- Reversão: supabase/rollback/20261129_permissoes_acoes_operacao_reverter.sql

-- ───────────────────────────── 1. Exigir permissão da ação ─────────────────────────────
CREATE OR REPLACE FUNCTION public._fn_exigir_acao(p_funcao text, p_permissoes text[], p_rotulo text)
RETURNS void
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path TO 'public'
AS $function$
DECLARE
  v_uid     uuid := auth.uid();
  v_query   text := coalesce(current_query(), '');
  v_usuario uuid;
  v_par     text;
BEGIN
  -- Sem usuário (cron, service_role, Edge Function de sistema): não se aplica.
  IF v_uid IS NULL THEN RETURN; END IF;

  -- Só vale quando a função é o alvo da chamada do cliente (API/PostgREST ou SQL direto).
  IF position('"public"."' || p_funcao || '"(' IN v_query) = 0
     AND position('public.' || p_funcao || '(' IN v_query) = 0 THEN
    RETURN;
  END IF;

  SELECT u.id INTO v_usuario
    FROM public.usuario u
   WHERE u.auth_user_id = v_uid
     AND u.tenant_id = public.get_current_tenant();

  IF v_usuario IS NOT NULL THEN
    FOREACH v_par IN ARRAY p_permissoes LOOP
      IF public.fn_usuario_tem_permissao(v_usuario, split_part(v_par, ':', 1), split_part(v_par, ':', 2)) THEN
        RETURN;
      END IF;
    END LOOP;
  END IF;

  RAISE EXCEPTION USING ERRCODE = 'P0001', MESSAGE = jsonb_build_object(
    'codigo', 'ACAO_SEM_PERMISSAO',
    'mensagem', format('Seu perfil não tem permissão para %s. Peça ao administrador para marcar essa ação em Perfis de Acesso.', p_rotulo)
  )::text;
END;
$function$;

REVOKE ALL ON FUNCTION public._fn_exigir_acao(text, text[], text) FROM public, anon;
-- authenticated precisa executar: várias funções de ação são SECURITY INVOKER.
GRANT EXECUTE ON FUNCTION public._fn_exigir_acao(text, text[], text) TO authenticated, service_role;

-- ───────────────────────────── 2. Catálogo e seed das permissões ─────────────────────────────
CREATE OR REPLACE FUNCTION public.fn_seed_permissoes_acoes_operacao(p_tenant_id uuid)
RETURNS integer
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public'
AS $function$
DECLARE
  v_acao    record;
  v_pai     record;
  v_mod_id  uuid;
  v_perm_id uuid;
  v_cnt     integer := 0;
BEGIN
  IF p_tenant_id IS NULL THEN RAISE EXCEPTION 'tenant_id obrigatório'; END IF;

  FOR v_acao IN
    SELECT * FROM (VALUES
      -- tela,                          sufixo,                    descrição,                                              concede a quem tem
      ('web.atividades.entradas',     'gerar-movimento',         'Gerar Entradas · Gerar movimento',                     ARRAY['web.atividades.entradas:READ']),
      ('web.atividades.saidas',       'gerar-onda',              'Gerar Saída · Gerar onda',                             ARRAY['web.atividades.saidas:READ']),
      ('web.atividades.movimentos',   'liberar-conferencia',     'Movimento de Entrada · Liberar para conferência',      ARRAY['web.atividades.movimentos:READ']),
      ('web.atividades.movimentos',   'retirar-conferencia',     'Movimento de Entrada · Retirar de conferência',        ARRAY['web.atividades.movimentos:READ']),
      ('web.atividades.movimentos',   'liberar-armazenagem',     'Movimento de Entrada · Liberar armazenagem',           ARRAY['web.atividades.movimentos:READ']),
      ('web.atividades.movimentos',   'liberar-erro-transporte', 'Movimento de Entrada · Liberar com erro no transporte', ARRAY['web.atividades.movimentos:READ']),
      ('web.atividades.movimentos',   'responsaveis',            'Movimento de Entrada · Responsáveis',                  ARRAY['web.atividades.entradas:UPDATE', 'web.atividades.movimentos:UPDATE']),
      ('web.atividades.movimentos',   'cancelar',                'Movimento de Entrada · Cancelar movimento',            ARRAY['web.atividades.movimentos:READ']),
      ('web.atividades.mov-saida',    'liberar',                 'Ondas · Liberar para separação',                       ARRAY['web.atividades.mov-saida:READ']),
      ('web.atividades.mov-saida',    'retirar',                 'Ondas · Retirar da separação',                         ARRAY['web.atividades.mov-saida:READ']),
      ('web.atividades.mov-saida',    'cancelar',                'Ondas · Cancelar onda',                                ARRAY['web.atividades.mov-saida:READ']),
      ('web.atividades.mov-saida',    'limpar-separacao',        'Ondas · Limpar separação total',                       ARRAY['web.atividades.mov-saida:READ']),
      ('web.atividades.mov-saida',    'limpar-separacao-item',   'Ondas · Limpar separação do item',                     ARRAY['web.atividades.mov-saida:READ']),
      ('web.atividades.mov-saida',    'limpar-conferencia',      'Ondas · Limpar conferência total',                     ARRAY['web.atividades.mov-saida:READ']),
      ('web.atividades.mov-saida',    'limpar-conferencia-item', 'Ondas · Limpar conferência do item',                   ARRAY['web.atividades.mov-saida:READ']),
      ('web.atividades.mov-saida',    'prioridade',              'Ondas · Prioridade',                                   ARRAY['web.atividades.mov-saida:READ']),
      ('web.atividades.mov-saida',    'responsaveis',            'Ondas · Responsáveis da onda',                         ARRAY['web.atividades.mov-saida:UPDATE']),
      ('web.atividades.mov-saida',    'abastecer',               'Ondas · Abastecer picking',                            ARRAY['web.atividades.mov-saida:READ']),
      ('web.atividades.abastecimento','gerar',                   'Abastecimento · Gerar abastecimento',                  ARRAY['web.atividades.abastecimento:READ']),
      ('web.atividades.abastecimento','cancelar',                'Abastecimento · Cancelar abastecimento',               ARRAY['web.atividades.abastecimento:READ']),
      ('web.atividades.inventario',   'liberar',                 'Inventário · Liberar contagem',                        ARRAY['web.atividades.inventario:READ']),
      ('web.atividades.inventario',   'pausar',                  'Inventário · Pausar',                                  ARRAY['web.atividades.inventario:READ']),
      ('web.atividades.inventario',   'finalizar',               'Inventário · Finalizar',                               ARRAY['web.atividades.inventario:READ']),
      ('web.atividades.ocorrencias',  'investigar',              'Ocorrências · Iniciar investigação',                   ARRAY['web.atividades.ocorrencias:READ']),
      ('web.atividades.ocorrencias',  'tratar',                  'Ocorrências · Iniciar tratamento',                     ARRAY['web.atividades.ocorrencias:READ']),
      ('web.atividades.ocorrencias',  'resolver',                'Ocorrências · Resolver',                               ARRAY['web.atividades.ocorrencias:READ'])
    ) AS a(pai, sufixo, descricao, concede)
  LOOP
    SELECT id, menu_grupo, ambiente INTO v_pai
      FROM public.modulo WHERE tenant_id = p_tenant_id AND codigo = v_acao.pai;
    IF NOT FOUND THEN CONTINUE; END IF;

    INSERT INTO public.modulo (tenant_id, codigo, descricao, ambiente, ativo, menu_grupo)
    VALUES (p_tenant_id, v_acao.pai || '.' || v_acao.sufixo, v_acao.descricao, v_pai.ambiente, true,
            coalesce(v_pai.menu_grupo, 'operacao'))
    ON CONFLICT (tenant_id, codigo) DO NOTHING;

    SELECT id INTO v_mod_id FROM public.modulo
     WHERE tenant_id = p_tenant_id AND codigo = v_acao.pai || '.' || v_acao.sufixo;

    v_perm_id := NULL;
    INSERT INTO public.permissao (tenant_id, modulo_id, acao, descricao)
    VALUES (p_tenant_id, v_mod_id, 'EXECUTE', v_acao.descricao || ' - EXECUTE')
    ON CONFLICT (tenant_id, modulo_id, acao) DO NOTHING
    RETURNING id INTO v_perm_id;

    -- Concede só na criação: rodar de novo não remarca o que o administrador desmarcou.
    IF v_perm_id IS NOT NULL THEN
      INSERT INTO public.perfil_permissao (tenant_id, perfil_id, permissao_id)
      SELECT DISTINCT p_tenant_id, pp.perfil_id, v_perm_id
        FROM public.perfil_permissao pp
        JOIN public.permissao pe ON pe.id = pp.permissao_id
        JOIN public.modulo m     ON m.id = pe.modulo_id
       WHERE pp.tenant_id = p_tenant_id
         AND (m.codigo || ':' || pe.acao::text) = ANY (v_acao.concede)
      ON CONFLICT (tenant_id, perfil_id, permissao_id) DO NOTHING;
      v_cnt := v_cnt + 1;
    END IF;
  END LOOP;
  RETURN v_cnt;
END;
$function$;

REVOKE ALL ON FUNCTION public.fn_seed_permissoes_acoes_operacao(uuid) FROM public, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.fn_seed_permissoes_acoes_operacao(uuid) TO service_role;

DO $$
DECLARE v_t uuid;
BEGIN
  FOR v_t IN SELECT id FROM public.tenant LOOP
    PERFORM public.fn_seed_permissoes_acoes_operacao(v_t);
  END LOOP;
END $$;

-- Tenants novos: chamada no provisionamento, logo após o seed do corte.
DO $$
DECLARE
  v_def text := pg_get_functiondef('public.fn_provisionar_tenant_completo(uuid)'::regprocedure);
  v_ref text := 'PERFORM public.fn_seed_permissoes_corte(p_tenant_id);';
BEGIN
  IF position('fn_seed_permissoes_acoes_operacao' IN v_def) > 0 THEN RETURN; END IF;
  IF position(v_ref IN v_def) = 0 THEN
    RAISE EXCEPTION 'fn_provisionar_tenant_completo sem a chamada de fn_seed_permissoes_corte; ajuste a migration';
  END IF;
  v_def := replace(v_def, v_ref,
    v_ref || E'\n  PERFORM public.fn_seed_permissoes_acoes_operacao(p_tenant_id); -- permissões por ação da Operação');
  EXECUTE v_def;
END $$;

-- ───────────────────────────── 3. Checagem nas funções das ações ─────────────────────────────
-- Insere uma linha no início do bloco principal de cada função (marcada com
-- "-- acao-operacao", que a reversão remove). Edita a definição atual de cada ambiente.
DO $$
DECLARE
  v_alvo record;
  v_oid  oid;
  v_def  text;
  v_pos  integer;
  v_linha text;
BEGIN
  FOR v_alvo IN
    SELECT * FROM (VALUES
      ('gerar_movimento_entrada',             NULL::text, ARRAY['web.atividades.entradas.gerar-movimento:EXECUTE'],                'gerar movimento de entrada'),
      ('gerar_onda_separacao',                NULL,       ARRAY['web.atividades.saidas.gerar-onda:EXECUTE'],                       'gerar onda'),
      ('gerar_tarefas_conferencia_entrada',   NULL,       ARRAY['web.atividades.movimentos.liberar-conferencia:EXECUTE'],          'liberar o movimento para conferência'),
      ('liberar_armazenagem',                 NULL,       ARRAY['web.atividades.movimentos.liberar-armazenagem:EXECUTE'],          'liberar a armazenagem'),
      ('liberar_recebimento_erro_transporte', NULL,       ARRAY['web.atividades.movimentos.liberar-erro-transporte:EXECUTE'],      'liberar recebimento com erro no transporte'),
      ('fn_cancelar_movimento_entrada',       NULL,       ARRAY['web.atividades.movimentos.cancelar:EXECUTE'],                     'cancelar o movimento de entrada'),
      ('liberar_onda_separacao',              NULL,       ARRAY['web.atividades.mov-saida.liberar:EXECUTE'],                       'liberar a onda para separação'),
      ('retirar_onda_separacao',              NULL,       ARRAY['web.atividades.mov-saida.retirar:EXECUTE'],                       'retirar a onda da separação'),
      ('fn_cancelar_onda_carregamento',       NULL,       ARRAY['web.atividades.mov-saida.cancelar:EXECUTE'],                      'cancelar a onda'),
      ('separacao_limpar_total',              NULL,       ARRAY['web.atividades.mov-saida.limpar-separacao:EXECUTE'],              'limpar a separação da onda'),
      ('separacao_limpar_item',               NULL,       ARRAY['web.atividades.mov-saida.limpar-separacao-item:EXECUTE'],         'limpar a separação do item'),
      ('separacao_conferencia_limpar_total',  NULL,       ARRAY['web.atividades.mov-saida.limpar-conferencia:EXECUTE'],            'limpar a conferência da onda'),
      ('separacao_conferencia_limpar_item',   NULL,       ARRAY['web.atividades.mov-saida.limpar-conferencia-item:EXECUTE',
                                                                'coletor.conferencia:EXECUTE', 'coletor.conferencia:READ'],          'limpar a conferência do item'),
      ('fn_gerar_abastecimento',              'NOT coalesce(p_simular, false)',
                                                          ARRAY['web.atividades.abastecimento.gerar:EXECUTE',
                                                                'web.atividades.mov-saida.abastecer:EXECUTE'],                      'gerar abastecimento'),
      ('fn_inventario_finalizar_geral',       NULL,       ARRAY['web.atividades.inventario.finalizar:EXECUTE'],                    'finalizar o inventário')
    ) AS a(funcao, condicao, permissoes, rotulo)
  LOOP
    SELECT p.oid INTO v_oid
      FROM pg_proc p
     WHERE p.pronamespace = 'public'::regnamespace AND p.proname = v_alvo.funcao;
    IF v_oid IS NULL THEN
      RAISE EXCEPTION 'Função public.% não encontrada', v_alvo.funcao;
    END IF;
    IF (SELECT count(*) FROM pg_proc WHERE pronamespace = 'public'::regnamespace AND proname = v_alvo.funcao) > 1 THEN
      RAISE EXCEPTION 'Função public.% tem mais de uma assinatura; ajuste a migration', v_alvo.funcao;
    END IF;

    v_def := pg_get_functiondef(v_oid);
    IF position('-- acao-operacao' IN v_def) > 0 THEN CONTINUE; END IF;

    v_linha := format('PERFORM public._fn_exigir_acao(%L, %L::text[], %L);', v_alvo.funcao, v_alvo.permissoes, v_alvo.rotulo);
    IF v_alvo.condicao IS NOT NULL THEN
      v_linha := format('IF %s THEN %s END IF;', v_alvo.condicao, v_linha);
    END IF;
    v_linha := '  ' || v_linha || ' -- acao-operacao';

    -- Início do bloco principal: primeira linha só com BEGIN depois de "AS $function$". Aceita \r\n (há funções salvas com quebra de linha do Windows).
    v_pos := regexp_instr(v_def, '\n[ \t]*BEGIN[ \t\r]*\n', position('$function$' IN v_def), 1, 1, 'i');
    IF v_pos = 0 THEN
      RAISE EXCEPTION 'Início do bloco de public.% não encontrado; ajuste a migration', v_alvo.funcao;
    END IF;
    v_def := substr(v_def, 1, v_pos - 1) || v_linha || E'\n' || substr(v_def, v_pos);
    EXECUTE v_def;
  END LOOP;
END $$;

-- Responsáveis: a convocação passa a seguir a permissão da ação (tipo ADMINISTRADOR/GESTOR continua liberado).
CREATE OR REPLACE FUNCTION public._fn_usuario_pode_convocar(p_usuario_id uuid)
RETURNS boolean
LANGUAGE sql
STABLE SECURITY DEFINER
SET search_path TO 'public'
AS $function$
  SELECT EXISTS (SELECT 1 FROM usuario u
                 WHERE u.id = p_usuario_id AND u.ativo
                   AND (u.tipo_usuario::text IN ('ADMINISTRADOR', 'GESTOR')
                        OR public.fn_usuario_tem_permissao(u.id, 'web.atividades.mov-saida.responsaveis', 'EXECUTE')));
$function$;

CREATE OR REPLACE FUNCTION public._fn_usuario_pode_convocar_entrada(p_usuario_id uuid)
RETURNS boolean
LANGUAGE sql
STABLE SECURITY DEFINER
SET search_path TO 'public'
AS $function$
  SELECT EXISTS (SELECT 1 FROM usuario u
                 WHERE u.id = p_usuario_id AND u.ativo
                   AND (u.tipo_usuario::text IN ('ADMINISTRADOR', 'GESTOR')
                        OR public.fn_usuario_tem_permissao(u.id, 'web.atividades.movimentos.responsaveis', 'EXECUTE')));
$function$;

-- ───────────────────────────── 4. RPCs das ações que gravavam direto na tabela ─────────────────────────────
CREATE OR REPLACE FUNCTION public.rpc_movimento_entrada_retirar_conferencia(p_movimento_entrada_id uuid)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public'
AS $function$
DECLARE
  v_tenant uuid := public.get_current_tenant();
  v_status text;
BEGIN
  IF v_tenant IS NULL THEN
    RAISE EXCEPTION USING ERRCODE = 'P0001', MESSAGE = jsonb_build_object('codigo', 'SESSAO_SEM_TENANT', 'mensagem', 'Sessão sem empresa válida. Entre novamente.')::text;
  END IF;
  PERFORM public._fn_exigir_acao('rpc_movimento_entrada_retirar_conferencia',
    ARRAY['web.atividades.movimentos.retirar-conferencia:EXECUTE'], 'retirar o movimento de conferência');

  SELECT status::text INTO v_status FROM movimento_entrada
   WHERE id = p_movimento_entrada_id AND tenant_id = v_tenant FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION USING ERRCODE = 'P0001', MESSAGE = jsonb_build_object('codigo', 'MOVIMENTO_NAO_ENCONTRADO', 'mensagem', 'Movimento não encontrado.')::text;
  END IF;
  IF v_status NOT IN ('LIBERADO', 'EM_CONFERENCIA') THEN
    RAISE EXCEPTION USING ERRCODE = 'P0001', MESSAGE = jsonb_build_object('codigo', 'MOVIMENTO_STATUS_INVALIDO',
      'mensagem', 'Só movimentos liberados ou em conferência podem ser retirados da conferência.')::text;
  END IF;

  UPDATE movimento_entrada SET status = 'GERADO' WHERE id = p_movimento_entrada_id AND tenant_id = v_tenant;
  RETURN jsonb_build_object('sucesso', true);
END;
$function$;

CREATE OR REPLACE FUNCTION public.rpc_onda_definir_prioridade(p_movimento_saida_id uuid, p_prioridade public.enum_prioridade_onda)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public'
AS $function$
DECLARE
  v_tenant uuid := public.get_current_tenant();
BEGIN
  IF v_tenant IS NULL THEN
    RAISE EXCEPTION USING ERRCODE = 'P0001', MESSAGE = jsonb_build_object('codigo', 'SESSAO_SEM_TENANT', 'mensagem', 'Sessão sem empresa válida. Entre novamente.')::text;
  END IF;
  PERFORM public._fn_exigir_acao('rpc_onda_definir_prioridade',
    ARRAY['web.atividades.mov-saida.prioridade:EXECUTE'], 'alterar a prioridade da onda');

  UPDATE movimento_saida SET prioridade = p_prioridade
   WHERE id = p_movimento_saida_id AND tenant_id = v_tenant;
  IF NOT FOUND THEN
    RAISE EXCEPTION USING ERRCODE = 'P0001', MESSAGE = jsonb_build_object('codigo', 'ONDA_NAO_ENCONTRADA', 'mensagem', 'Onda não encontrada.')::text;
  END IF;
  RETURN jsonb_build_object('sucesso', true);
END;
$function$;

CREATE OR REPLACE FUNCTION public.rpc_abastecimento_cancelar(p_abastecimento_id uuid)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public'
AS $function$
DECLARE
  v_tenant uuid := public.get_current_tenant();
  v_status text;
BEGIN
  IF v_tenant IS NULL THEN
    RAISE EXCEPTION USING ERRCODE = 'P0001', MESSAGE = jsonb_build_object('codigo', 'SESSAO_SEM_TENANT', 'mensagem', 'Sessão sem empresa válida. Entre novamente.')::text;
  END IF;
  PERFORM public._fn_exigir_acao('rpc_abastecimento_cancelar',
    ARRAY['web.atividades.abastecimento.cancelar:EXECUTE'], 'cancelar o abastecimento');

  SELECT status::text INTO v_status FROM abastecimento
   WHERE id = p_abastecimento_id AND tenant_id = v_tenant FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION USING ERRCODE = 'P0001', MESSAGE = jsonb_build_object('codigo', 'ABASTECIMENTO_NAO_ENCONTRADO', 'mensagem', 'Abastecimento não encontrado.')::text;
  END IF;
  IF v_status <> 'GERADO' THEN
    RAISE EXCEPTION USING ERRCODE = 'P0001', MESSAGE = jsonb_build_object('codigo', 'ABASTECIMENTO_STATUS_INVALIDO',
      'mensagem', 'Só abastecimentos com status Gerado podem ser cancelados.')::text;
  END IF;

  UPDATE abastecimento SET status = 'CANCELADO' WHERE id = p_abastecimento_id AND tenant_id = v_tenant;
  RETURN jsonb_build_object('sucesso', true);
END;
$function$;

-- Nome próprio: no QA existe rpc_inventario_alterar_status(p_inventario_id, p_acao, p_motivo) de outra frente,
-- fora do repositório e de produção; esta atende só Liberar/Pausar da lista de inventários.
CREATE OR REPLACE FUNCTION public.rpc_inventario_liberar_ou_pausar(p_inventario_id uuid, p_status text)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public'
AS $function$
DECLARE
  v_tenant uuid := public.get_current_tenant();
  v_atual  text;
BEGIN
  IF v_tenant IS NULL THEN
    RAISE EXCEPTION USING ERRCODE = 'P0001', MESSAGE = jsonb_build_object('codigo', 'SESSAO_SEM_TENANT', 'mensagem', 'Sessão sem empresa válida. Entre novamente.')::text;
  END IF;
  IF p_status = 'EM_CONTAGEM' THEN
    PERFORM public._fn_exigir_acao('rpc_inventario_liberar_ou_pausar', ARRAY['web.atividades.inventario.liberar:EXECUTE'], 'liberar o inventário');
  ELSIF p_status = 'EM_ANALISE' THEN
    PERFORM public._fn_exigir_acao('rpc_inventario_liberar_ou_pausar', ARRAY['web.atividades.inventario.pausar:EXECUTE'], 'pausar o inventário');
  ELSE
    RAISE EXCEPTION USING ERRCODE = 'P0001', MESSAGE = jsonb_build_object('codigo', 'INVENTARIO_STATUS_INVALIDO',
      'mensagem', 'Use Liberar ou Pausar. Para finalizar, use Finalizar inventário.')::text;
  END IF;

  SELECT status::text INTO v_atual FROM inventario
   WHERE id = p_inventario_id AND tenant_id = v_tenant FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION USING ERRCODE = 'P0001', MESSAGE = jsonb_build_object('codigo', 'INVENTARIO_NAO_ENCONTRADO', 'mensagem', 'Inventário não encontrado.')::text;
  END IF;
  IF v_atual = 'FINALIZADO' THEN
    RAISE EXCEPTION USING ERRCODE = 'P0001', MESSAGE = jsonb_build_object('codigo', 'INVENTARIO_STATUS_INVALIDO',
      'mensagem', 'Inventário finalizado não pode ser liberado nem pausado.')::text;
  END IF;

  UPDATE inventario SET status = p_status::public.enum_status_inventario WHERE id = p_inventario_id AND tenant_id = v_tenant;
  RETURN jsonb_build_object('sucesso', true);
END;
$function$;

CREATE OR REPLACE FUNCTION public.rpc_ocorrencia_operacional_alterar_status(p_ocorrencia_id uuid, p_status text, p_texto text DEFAULT NULL)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public'
AS $function$
DECLARE
  v_tenant  uuid := public.get_current_tenant();
  v_usuario uuid;
  v_atual   text;
  v_texto   text := nullif(btrim(coalesce(p_texto, '')), '');
BEGIN
  IF v_tenant IS NULL THEN
    RAISE EXCEPTION USING ERRCODE = 'P0001', MESSAGE = jsonb_build_object('codigo', 'SESSAO_SEM_TENANT', 'mensagem', 'Sessão sem empresa válida. Entre novamente.')::text;
  END IF;
  IF p_status = 'EM_INVESTIGACAO' THEN
    PERFORM public._fn_exigir_acao('rpc_ocorrencia_operacional_alterar_status', ARRAY['web.atividades.ocorrencias.investigar:EXECUTE'], 'iniciar a investigação');
  ELSIF p_status = 'EM_TRATAMENTO' THEN
    PERFORM public._fn_exigir_acao('rpc_ocorrencia_operacional_alterar_status', ARRAY['web.atividades.ocorrencias.tratar:EXECUTE'], 'iniciar o tratamento');
  ELSIF p_status = 'RESOLVIDA' THEN
    PERFORM public._fn_exigir_acao('rpc_ocorrencia_operacional_alterar_status', ARRAY['web.atividades.ocorrencias.resolver:EXECUTE'], 'resolver a ocorrência');
    IF v_texto IS NULL THEN
      RAISE EXCEPTION USING ERRCODE = 'P0001', MESSAGE = jsonb_build_object('codigo', 'OCORRENCIA_RESOLUCAO_OBRIGATORIA',
        'mensagem', 'Descreva como a ocorrência foi resolvida.')::text;
    END IF;
  ELSE
    RAISE EXCEPTION USING ERRCODE = 'P0001', MESSAGE = jsonb_build_object('codigo', 'OCORRENCIA_STATUS_INVALIDO', 'mensagem', 'Situação inválida para a ocorrência.')::text;
  END IF;

  SELECT u.id INTO v_usuario FROM usuario u WHERE u.auth_user_id = auth.uid() AND u.tenant_id = v_tenant;

  SELECT status::text INTO v_atual FROM ocorrencia_operacional
   WHERE id = p_ocorrencia_id AND tenant_id = v_tenant FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION USING ERRCODE = 'P0001', MESSAGE = jsonb_build_object('codigo', 'OCORRENCIA_NAO_ENCONTRADA', 'mensagem', 'Ocorrência não encontrada.')::text;
  END IF;
  IF v_atual NOT IN ('ABERTA', 'EM_INVESTIGACAO', 'EM_TRATAMENTO')
     OR (p_status = 'EM_INVESTIGACAO' AND v_atual <> 'ABERTA')
     OR (p_status = 'EM_TRATAMENTO' AND v_atual <> 'EM_INVESTIGACAO') THEN
    RAISE EXCEPTION USING ERRCODE = 'P0001', MESSAGE = jsonb_build_object('codigo', 'OCORRENCIA_STATUS_INVALIDO',
      'mensagem', 'A situação da ocorrência mudou. Atualize a lista e tente de novo.')::text;
  END IF;

  IF p_status = 'RESOLVIDA' THEN
    UPDATE ocorrencia_operacional
       SET status = p_status::public.enum_status_ocorrencia, updated_by = v_usuario, resolvido_por = v_usuario, resolvido_em = now(), resolucao = v_texto
     WHERE id = p_ocorrencia_id AND tenant_id = v_tenant;
  ELSE
    UPDATE ocorrencia_operacional
       SET status = p_status::public.enum_status_ocorrencia, updated_by = v_usuario, observacao = coalesce(v_texto, observacao)
     WHERE id = p_ocorrencia_id AND tenant_id = v_tenant;
  END IF;
  RETURN jsonb_build_object('sucesso', true);
END;
$function$;

REVOKE ALL ON FUNCTION public.rpc_movimento_entrada_retirar_conferencia(uuid) FROM public, anon;
REVOKE ALL ON FUNCTION public.rpc_onda_definir_prioridade(uuid, public.enum_prioridade_onda) FROM public, anon;
REVOKE ALL ON FUNCTION public.rpc_abastecimento_cancelar(uuid) FROM public, anon;
REVOKE ALL ON FUNCTION public.rpc_inventario_liberar_ou_pausar(uuid, text) FROM public, anon;
REVOKE ALL ON FUNCTION public.rpc_ocorrencia_operacional_alterar_status(uuid, text, text) FROM public, anon;
GRANT EXECUTE ON FUNCTION public.rpc_movimento_entrada_retirar_conferencia(uuid) TO authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.rpc_onda_definir_prioridade(uuid, public.enum_prioridade_onda) TO authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.rpc_abastecimento_cancelar(uuid) TO authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.rpc_inventario_liberar_ou_pausar(uuid, text) TO authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.rpc_ocorrencia_operacional_alterar_status(uuid, text, text) TO authenticated, service_role;
