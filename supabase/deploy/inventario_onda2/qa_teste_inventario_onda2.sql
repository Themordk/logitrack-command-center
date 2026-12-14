-- Bateria da Onda 2 de correções do inventário — SÓ QA. Tudo é desfeito no fim.
-- Uso: SELECT qa.fn_teste_inventario_onda2();   → {ok, falhas, casos[]} (esperado: 0 falhas)
-- Massa: tenant corelogitrack; cria estoque de teste em 5 endereços livres e inventários
-- próprios; chama as RPCs com a sessão de um usuário real do tenant (request.jwt.claims)
-- e, no ponto 10, com o papel authenticated (SET LOCAL ROLE), nunca pelo atalho de administrador.

CREATE SCHEMA IF NOT EXISTS qa;

-- Gatilho de teste (caso 9c): ao gravar a execução de uma tarefa, cancela outra, para
-- provocar uma recusa no meio do "zerar em lote". Só age com qa.zerar_* definido.
CREATE OR REPLACE FUNCTION qa._tg_teste_zerar_cancela()
RETURNS trigger LANGUAGE plpgsql SET search_path TO 'public' AS $function$
BEGIN
  IF NEW.tarefa_id::text = coalesce(current_setting('qa.zerar_gatilho', true), '') THEN
    UPDATE public.tarefa SET status = 'CANCELADA' WHERE id = current_setting('qa.zerar_cancelar')::uuid;
  END IF;
  RETURN NEW;
END $function$;

-- Inventário por produto criado como no fluxo antigo (por tarefa), como os que já estavam
-- abertos antes da contagem por endereço com escopo. Só para bateria: desliga os gatilhos de status e de configuração
-- só durante o UPDATE (a bateria desfaz tudo no fim).
CREATE OR REPLACE FUNCTION qa._inv_como_legado(p_inventario_id uuid)
RETURNS void LANGUAGE plpgsql AS $f$
BEGIN
  ALTER TABLE public.inventario DISABLE TRIGGER trg_inventario_apuracao_imutavel,
    DISABLE TRIGGER trg_inventario_validar_status, DISABLE TRIGGER trg_inventario_registrar_status;
  UPDATE public.inventario SET modalidade_apuracao = NULL, tolerancia_pct = 0, tolerancia_unidades = 0, status = 'CRIADO'
   WHERE id = p_inventario_id;
  ALTER TABLE public.inventario ENABLE TRIGGER trg_inventario_apuracao_imutavel,
    ENABLE TRIGGER trg_inventario_validar_status, ENABLE TRIGGER trg_inventario_registrar_status;
END $f$;
REVOKE ALL ON FUNCTION qa._inv_como_legado(uuid) FROM PUBLIC, anon, authenticated;

CREATE OR REPLACE FUNCTION qa.fn_teste_inventario_onda2()
RETURNS jsonb
LANGUAGE plpgsql
SET search_path TO 'public'
AS $function$
DECLARE
  v_casos jsonb := '[]'::jsonb;
  v_falhas int := 0;
  t uuid; emp uuid; arm uuid; ua uuid; ua_auth uuid; uop uuid; uop_auth uuid;
  prods uuid[]; ends uuid[]; tk uuid[]; inv uuid; inv2 uuid; inv3 uuid; inv_g uuid; inv_l uuid;
  ean1 text; ean2 text; cod1 numeric; cod5 numeric;
  r jsonb; r2 jsonb; ok boolean; n int; q numeric; st text; ordem uuid[];
BEGIN
  BEGIN
    -- ---------------- arranjo ----------------
    SELECT id INTO t FROM tenant WHERE slug = 'corelogitrack';
    SELECT u.id, u.auth_user_id, u.empresa_id INTO ua, ua_auth, emp
      FROM usuario u
     WHERE u.tenant_id = t AND u.auth_user_id IS NOT NULL AND u.ativo
       AND fn_usuario_tem_permissao(u.id, 'web.atividades.inventario.supervisao', 'EXECUTE')
       AND fn_usuario_tem_permissao(u.id, 'web.atividades.inventario.finalizar', 'EXECUTE')
       AND fn_usuario_tem_permissao(u.id, 'web.atividades.inventario', 'CREATE')
     ORDER BY u.login LIMIT 1;
    IF ua IS NULL THEN RAISE EXCEPTION 'QA: sem usuário com Inventário · Supervisão'; END IF;
    SELECT u.id, u.auth_user_id INTO uop, uop_auth
      FROM usuario u
     WHERE u.tenant_id = t AND u.empresa_id = emp AND u.auth_user_id IS NOT NULL AND u.ativo
       AND NOT fn_usuario_tem_permissao(u.id, 'web.atividades.inventario.supervisao', 'EXECUTE')
     ORDER BY u.login LIMIT 1;
    SELECT a.id INTO arm FROM armazem a
     WHERE a.empresa_id = emp AND a.ativo
     ORDER BY (SELECT count(*) FROM endereco e WHERE e.armazem_id = a.id AND e.ativo AND e.situacao = 'LIVRE') DESC LIMIT 1;
    -- isola o armazém do teste: os inventários de atualização já abertos nele saem do armazém
    -- só durante a bateria (tudo é desfeito no fim); a regra do ponto 8 olha o armazém
    UPDATE inventario SET armazem_id = NULL
     WHERE tenant_id = t AND armazem_id = arm AND tipo_execucao = 'ATUALIZACAO'
       AND status IN ('CRIADO', 'GERANDO_TAREFAS', 'EM_CONTAGEM', 'AGUARDANDO_RECONTAGEM', 'EM_ANALISE', 'EM_APURACAO');
    SELECT array_agg(x.id) INTO prods FROM (
      SELECT p.id FROM produto p
       WHERE p.empresa_id = emp AND p.ativo
         AND NOT EXISTS (SELECT 1 FROM estoque_geral eg WHERE eg.produto_id = p.id)
         AND EXISTS (SELECT 1 FROM produto_embalagem pe WHERE pe.produto_id = p.id AND pe.ativo AND pe.fator = 1 AND coalesce(pe.ean, '') <> '')
       ORDER BY p.id LIMIT 2) x;
    SELECT array_agg(x.id ORDER BY x.codigo_endereco) INTO ends FROM (
      SELECT e.id, e.codigo_endereco FROM endereco e
       WHERE e.armazem_id = arm AND e.ativo AND e.situacao = 'LIVRE'
         AND NOT EXISTS (SELECT 1 FROM estoque_geral eg WHERE eg.endereco_id = e.id)
       ORDER BY e.codigo_endereco LIMIT 5) x;
    IF coalesce(array_length(prods, 1), 0) < 2 OR coalesce(array_length(ends, 1), 0) < 5 THEN
      RAISE EXCEPTION 'QA: massa insuficiente (produtos sem estoque ou endereços livres)';
    END IF;
    SELECT pe.ean INTO ean1 FROM produto_embalagem pe WHERE pe.produto_id = prods[1] AND pe.ativo AND pe.fator = 1 AND coalesce(pe.ean, '') <> '' LIMIT 1;
    SELECT pe.ean INTO ean2 FROM produto_embalagem pe WHERE pe.produto_id = prods[2] AND pe.ativo AND pe.fator = 1 AND coalesce(pe.ean, '') <> '' LIMIT 1;
    SELECT e.codigo_endereco INTO cod1 FROM endereco e WHERE e.id = ends[1];
    SELECT e.codigo_endereco INTO cod5 FROM endereco e WHERE e.id = ends[5];

    INSERT INTO estoque_geral (tenant_id, empresa_id, produto_id, endereco_id, quantidade_disponivel, quantidade_total)
    SELECT t, emp, prods[1], e, 10, 10 FROM unnest(ends[1:4]) e;

    PERFORM set_config('request.jwt.claims', json_build_object('sub', ua_auth, 'role', 'authenticated')::text, true);

    -- inventário 1: PRODUTO · atualização, 4 tarefas
    r := fn_criar_inventario_v2(t, emp, arm, ua, 'QA onda 2 · 1', 'PRODUTO', 'ATUALIZACAO', false, NULL, NULL, NULL, prods[1],
                                NULL, NULL, NULL, NULL, false, NULL, NULL)::jsonb;
    inv := (r->>'inventario_id')::uuid;
    PERFORM qa._inv_como_legado(inv);
    r := fn_gerar_tarefas_inventario(t, inv, 200)::jsonb;
    SELECT count(*) INTO n FROM tarefa x WHERE x.id_documento_origem = inv;
    ok := n = 4;
    v_casos := v_casos || jsonb_build_object('caso', '00 · arranjo: inventário por produto com 4 tarefas', 'ok', ok, 'retorno', r);
    IF NOT ok THEN RAISE EXCEPTION 'QA: arranjo falhou %', r; END IF;

    -- ---------------- ponto 8: sobreposição ----------------
    r := fn_criar_inventario_v2(t, emp, arm, ua, 'QA onda 2 · sobreposto', 'PRODUTO', 'ATUALIZACAO', false, NULL, NULL, NULL, prods[1],
                                NULL, NULL, NULL, NULL, false, NULL, NULL)::jsonb;
    ok := r->>'codigo' = 'INVENTARIO_SOBREPOSTO' AND (r->'dados'->>'total')::int = 4
          AND NOT EXISTS (SELECT 1 FROM inventario WHERE descricao = 'QA onda 2 · sobreposto');
    v_casos := v_casos || jsonb_build_object('caso', '8a · criar outro de atualização com o mesmo endereço × SKU: INVENTARIO_SOBREPOSTO', 'ok', ok,
                                             'retorno', jsonb_build_array(r->>'codigo', r->'dados'->>'total'));
    IF NOT ok THEN v_falhas := v_falhas + 1; END IF;

    r := fn_criar_inventario_v2(t, emp, arm, ua, 'QA onda 2 · geral', 'GERAL', 'ATUALIZACAO', false, NULL, NULL, NULL, NULL,
                                NULL, NULL, NULL, NULL, false, NULL, NULL)::jsonb;
    ok := r->>'codigo' = 'INVENTARIO_SOBREPOSTO';
    v_casos := v_casos || jsonb_build_object('caso', '8b · GERAL de atualização com outro inventário aberto no armazém: recusado', 'ok', ok, 'retorno', r->>'codigo');
    IF NOT ok THEN v_falhas := v_falhas + 1; END IF;

    r := fn_criar_inventario_v2(t, emp, arm, ua, 'QA onda 2 · auditoria', 'PRODUTO', 'AUDITORIA', false, NULL, NULL, NULL, prods[1],
                                NULL, NULL, NULL, NULL, false, NULL, NULL)::jsonb;
    inv2 := (r->>'inventario_id')::uuid;
    PERFORM qa._inv_como_legado(inv2);
    r2 := fn_gerar_tarefas_inventario(t, inv2, 200)::jsonb;
    ok := (r->>'sucesso')::boolean AND (r2->>'sucesso')::boolean;
    v_casos := v_casos || jsonb_build_object('caso', '8c · auditoria no mesmo escopo continua permitida (não mexe no estoque)', 'ok', ok,
                                             'retorno', jsonb_build_array(r->>'codigo', r2->>'codigo'));
    IF NOT ok THEN v_falhas := v_falhas + 1; END IF;

    -- legado (como os inventários 73 e 76): um GERAL de atualização já aberto, criado antes da regra
    INSERT INTO inventario (tenant_id, empresa_id, armazem_id, descricao, tipo_inventario, tipo_execucao, origem, status,
                            criado_por, bloquear_movimentacao, considerar_saldo_atual, total_itens, cursor_processamento, iniciado_em)
    VALUES (t, emp, arm, 'QA onda 2 · geral legado', 'GERAL', 'ATUALIZACAO', 'MANUAL', 'EM_CONTAGEM', ua, false, true, 0, 0, now())
    RETURNING id INTO inv_l;
    r := fn_inventario_contagem_livre(t, inv_l, ua, cod1, ean1, 10, p_id_operacao => gen_random_uuid())::jsonb;
    SELECT count(*) INTO n FROM tarefa WHERE id_documento_origem = inv_l;
    ok := r->>'codigo' = 'INVENTARIO_SOBREPOSTO' AND n = 0;
    v_casos := v_casos || jsonb_build_object('caso', '8d · contagem livre de par que está em outro inventário aberto: recusada, nada gravado', 'ok', ok, 'retorno', r->>'codigo');
    IF NOT ok THEN v_falhas := v_falhas + 1; END IF;
    UPDATE inventario SET status = 'CANCELADO' WHERE id = inv_l;   -- tira o legado do caminho (sem ajuste: permitido)

    -- ---------------- ponto 6: cancelar ----------------
    r := rpc_inventario_alterar_status(inv, 'CANCELAR', NULL);
    ok := r->>'codigo' = 'MOTIVO_OBRIGATORIO';
    v_casos := v_casos || jsonb_build_object('caso', '6a · cancelar sem motivo: MOTIVO_OBRIGATORIO', 'ok', ok, 'retorno', r->>'codigo');
    IF NOT ok THEN v_falhas := v_falhas + 1; END IF;

    IF uop_auth IS NOT NULL THEN
      PERFORM set_config('request.jwt.claims', json_build_object('sub', uop_auth, 'role', 'authenticated')::text, true);
      r := rpc_inventario_alterar_status(inv, 'CANCELAR', 'QA sem permissão');
      r2 := rpc_inventario_zerar_nao_contados(inv, 1, 'QA sem permissão');
      PERFORM set_config('request.jwt.claims', json_build_object('sub', ua_auth, 'role', 'authenticated')::text, true);
      ok := r->>'codigo' = 'SEM_PERMISSAO' AND r2->>'codigo' = 'SEM_PERMISSAO';
    ELSE
      ok := false; r := jsonb_build_object('codigo', 'sem usuário sem supervisão no tenant');
    END IF;
    v_casos := v_casos || jsonb_build_object('caso', '6b · sem Inventário · Supervisão: cancelar e zerar recusados', 'ok', ok,
                                             'retorno', jsonb_build_array(r->>'codigo', r2->>'codigo'));
    IF NOT ok THEN v_falhas := v_falhas + 1; END IF;

    r := rpc_inventario_alterar_status(inv, 'CANCELAR', 'QA cancelamento sem ajuste');
    SELECT status::text INTO st FROM inventario WHERE id = inv;
    SELECT count(*) INTO n FROM tarefa WHERE id_documento_origem = inv AND status = 'CANCELADA' AND cancelado_origem = 'INVENTARIO_CANCELADO';
    ok := (r->>'sucesso')::boolean AND st = 'CANCELADO' AND n = 4
          AND EXISTS (SELECT 1 FROM inventario_evento ev WHERE ev.inventario_id = inv AND ev.status_novo = 'CANCELADO'
                       AND ev.motivo = 'QA cancelamento sem ajuste' AND (ev.dados->>'tarefas_canceladas')::int = 4);
    v_casos := v_casos || jsonb_build_object('caso', '6c · cancelar sem ajuste: CANCELADO, 4 tarefas canceladas, histórico com motivo', 'ok', ok,
                                             'retorno', jsonb_build_array(r->>'codigo', st, n));
    IF NOT ok THEN v_falhas := v_falhas + 1; END IF;

    BEGIN
      UPDATE inventario SET status = 'EM_CONTAGEM' WHERE id = inv;
      ok := false; r := '{}'::jsonb;
    EXCEPTION WHEN others THEN
      r := SQLERRM::jsonb; ok := r->>'codigo' = 'INVENTARIO_TRANSICAO_INVALIDA';
    END;
    r2 := rpc_inventario_alterar_status(inv, 'RETOMAR', NULL);
    ok := ok AND r2->>'codigo' = 'ACAO_INVALIDA_PARA_STATUS';
    v_casos := v_casos || jsonb_build_object('caso', '6d · CANCELADO não volta (update direto e RPC recusados)', 'ok', ok,
                                             'retorno', jsonb_build_array(r->>'codigo', r2->>'codigo'));
    IF NOT ok THEN v_falhas := v_falhas + 1; END IF;

    -- ---------------- inventário 3: com ajuste ----------------
    r := rpc_inventario_alterar_status(inv2, 'CANCELAR', 'QA tira a auditoria do caminho');
    r := fn_criar_inventario_v2(t, emp, arm, ua, 'QA onda 2 · 3', 'PRODUTO', 'ATUALIZACAO', false, NULL, NULL, NULL, prods[1],
                                NULL, NULL, NULL, NULL, false, NULL, NULL)::jsonb;
    inv3 := (r->>'inventario_id')::uuid;
    PERFORM qa._inv_como_legado(inv3);
    r := fn_gerar_tarefas_inventario(t, inv3, 200)::jsonb;
    SELECT array_agg(x.id ORDER BY array_position(ends, x.id_local_origem)) INTO tk
      FROM tarefa x WHERE x.id_documento_origem = inv3;
    ok := (r->>'sucesso')::boolean AND coalesce(array_length(tk, 1), 0) = 4;
    v_casos := v_casos || jsonb_build_object('caso', '8e · depois de cancelar os outros, o mesmo escopo volta a ser aceito', 'ok', ok, 'retorno', r->>'codigo');
    IF NOT ok THEN RAISE EXCEPTION 'QA: arranjo do inventário 3 falhou %', r; END IF;

    r := fn_inventario_registrar_contagem(t, tk[1], ua, 1, 12, ends[1]);
    r := fn_inventario_registrar_contagem(t, tk[1], ua, 2, 12, ends[1]);   -- converge: ajuste +2
    r := rpc_inventario_alterar_status(inv3, 'CANCELAR', 'QA cancelamento com ajuste');
    BEGIN
      UPDATE inventario SET status = 'CANCELADO' WHERE id = inv3;
      r2 := '{}'::jsonb;
    EXCEPTION WHEN others THEN r2 := SQLERRM::jsonb;
    END;
    ok := r->>'codigo' = 'INVENTARIO_COM_AJUSTE' AND (r->'dados'->>'itens_ajustados')::int = 1
          AND r2->>'codigo' = 'INVENTARIO_COM_AJUSTE'
          AND (SELECT status::text FROM inventario WHERE id = inv3) = 'EM_CONTAGEM';
    v_casos := v_casos || jsonb_build_object('caso', '6e · cancelar com ajuste gravado: recusado na RPC e no update direto', 'ok', ok,
                                             'retorno', jsonb_build_array(r->>'codigo', r2->>'codigo'));
    IF NOT ok THEN v_falhas := v_falhas + 1; END IF;

    -- ---------------- ponto 9: zerar em lote ----------------
    -- 9c primeiro: recusa no meio desfaz tudo
    SELECT array_agg(x.id ORDER BY e.descricao, p.sku) INTO ordem
      FROM tarefa x JOIN endereco e ON e.id = x.id_local_origem JOIN produto p ON p.id = x.produto_id
     WHERE x.id = ANY (tk[2:4]);
    CREATE TRIGGER qa_trg_teste_zerar AFTER INSERT ON tarefa_execucao FOR EACH ROW EXECUTE FUNCTION qa._tg_teste_zerar_cancela();
    PERFORM set_config('qa.zerar_gatilho', ordem[1]::text, true);
    PERFORM set_config('qa.zerar_cancelar', ordem[2]::text, true);
    r := rpc_inventario_zerar_nao_contados(inv3, 1, 'QA recusa no meio');
    PERFORM set_config('qa.zerar_gatilho', '', true);
    DROP TRIGGER qa_trg_teste_zerar ON tarefa_execucao;
    SELECT count(*) INTO n FROM tarefa_execucao WHERE tarefa_id = ANY (tk[2:4]);
    ok := r->>'codigo' = 'ZERAR_RECUSADO' AND n = 0
          AND (SELECT status::text FROM tarefa WHERE id = ordem[2]) <> 'CANCELADA'
          AND NOT EXISTS (SELECT 1 FROM inventario_evento WHERE inventario_id = inv3 AND evento = 'ZERADOS_EM_LOTE');
    v_casos := v_casos || jsonb_build_object('caso', '9c · um item recusa no meio do lote: nada é gravado', 'ok', ok,
                                             'retorno', jsonb_build_array(r->>'codigo', n, r->'dados'->>'codigo'));
    IF NOT ok THEN v_falhas := v_falhas + 1; END IF;

    r := rpc_inventario_zerar_nao_contados(inv3, 1, '');
    r2 := rpc_inventario_zerar_nao_contados(inv3, 2, 'QA sem itens na 2ª');
    ok := r->>'codigo' = 'MOTIVO_OBRIGATORIO' AND r2->>'codigo' = 'NADA_PARA_ZERAR';
    v_casos := v_casos || jsonb_build_object('caso', '9a · zerar sem motivo e sem itens na contagem: recusados', 'ok', ok,
                                             'retorno', jsonb_build_array(r->>'codigo', r2->>'codigo'));
    IF NOT ok THEN v_falhas := v_falhas + 1; END IF;

    r := rpc_inventario_zerar_nao_contados(inv3, 1, 'QA zerar não contados');
    SELECT count(*) INTO n FROM tarefa_execucao WHERE tarefa_id = ANY (tk[2:4]) AND contagem = 1 AND quantidade_executada = 0;
    ok := (r->>'sucesso')::boolean AND (r->'dados'->>'itens')::int = 3 AND n = 3
          AND (r->'dados'->>'em_recontagem')::int = 3
          AND EXISTS (SELECT 1 FROM inventario_evento ev WHERE ev.inventario_id = inv3 AND ev.evento = 'ZERADOS_EM_LOTE'
                       AND ev.motivo = 'QA zerar não contados' AND (ev.dados->>'itens')::int = 3);
    v_casos := v_casos || jsonb_build_object('caso', '9b · zerar 1ª contagem: 3 itens com 0, vão para recontagem, histórico com motivo', 'ok', ok,
                                             'retorno', r->'dados');
    IF NOT ok THEN v_falhas := v_falhas + 1; END IF;

    -- ---------------- ponto 6: finalizar com pendência e encerrar ----------------
    r := rpc_inventario_alterar_status(inv3, 'FINALIZAR', NULL);
    ok := r->>'codigo' = 'INVENTARIO_COM_PENDENCIAS' AND (r->'dados'->>'tarefas_abertas')::int = 3;
    v_casos := v_casos || jsonb_build_object('caso', '6f · finalizar com 3 itens em recontagem: INVENTARIO_COM_PENDENCIAS', 'ok', ok, 'retorno', r->>'codigo');
    IF NOT ok THEN v_falhas := v_falhas + 1; END IF;

    r := rpc_inventario_alterar_status(inv3, 'ENCERRAR', 'QA encerra com pendências');
    SELECT status::text INTO st FROM inventario WHERE id = inv3;
    SELECT count(*) INTO n FROM tarefa WHERE id_documento_origem = inv3 AND status = 'CANCELADA' AND cancelado_origem = 'INVENTARIO_ENCERRADO';
    ok := (r->>'sucesso')::boolean AND st = 'FINALIZADO' AND n = 3
          AND (SELECT sum(quantidade_total) FROM estoque_geral WHERE endereco_id = ends[1] AND produto_id = prods[1]) = 12
          AND (SELECT sum(quantidade_total) FROM estoque_geral WHERE endereco_id = ends[2] AND produto_id = prods[1]) = 10
          AND EXISTS (SELECT 1 FROM inventario_evento ev WHERE ev.inventario_id = inv3 AND ev.status_novo = 'FINALIZADO'
                       AND (ev.dados->>'encerrado_com_pendencias')::boolean AND (ev.dados->>'tarefas_canceladas')::int = 3);
    v_casos := v_casos || jsonb_build_object('caso', '6g · encerrar: cancela 3 pendentes e finaliza; ajuste +2 fica, zerados não mexem no saldo', 'ok', ok,
                                             'retorno', jsonb_build_array(r->>'codigo', st, n));
    IF NOT ok THEN v_falhas := v_falhas + 1; END IF;

    r := rpc_inventario_zerar_nao_contados(inv3, 1, 'QA inventário fechado');
    ok := r->>'codigo' = 'INVENTARIO_STATUS_INVALIDO';
    v_casos := v_casos || jsonb_build_object('caso', '9d · zerar em inventário finalizado: recusado', 'ok', ok, 'retorno', r->>'codigo');
    IF NOT ok THEN v_falhas := v_falhas + 1; END IF;

    -- ---------------- ponto 7: cobertura do GERAL ----------------
    r := fn_criar_inventario_v2(t, emp, arm, ua, 'QA onda 2 · geral', 'GERAL', 'ATUALIZACAO', false, NULL, NULL, NULL, NULL,
                                NULL, NULL, NULL, NULL, false, NULL, NULL)::jsonb;
    inv_g := (r->>'inventario_id')::uuid;
    ok := (r->>'sucesso')::boolean;
    v_casos := v_casos || jsonb_build_object('caso', '8f · sem outro de atualização aberto no armazém, o GERAL é aceito', 'ok', ok, 'retorno', r->>'codigo');
    IF NOT ok THEN RAISE EXCEPTION 'QA: GERAL não criado %', r; END IF;

    r := fn_inventario_contagem_livre(t, inv_g, ua, cod1, ean1, 12, p_id_operacao => gen_random_uuid())::jsonb;
    r := rpc_inventario_alterar_status(inv_g, 'FINALIZAR', NULL);
    ok := r->>'codigo' = 'COBERTURA_INCOMPLETA' AND (r->'dados'->>'pares_nao_visitados')::int >= 3
          AND jsonb_array_length(r->'dados'->'amostra') >= 3
          AND (SELECT status::text FROM inventario WHERE id = inv_g) = 'EM_CONTAGEM';
    v_casos := v_casos || jsonb_build_object('caso', '7a · finalizar GERAL com endereço com saldo não visitado: COBERTURA_INCOMPLETA com números', 'ok', ok,
                                             'retorno', (r->'dados') - 'amostra');
    IF NOT ok THEN v_falhas := v_falhas + 1; END IF;

    r := rpc_inventario_alterar_status(inv_g, 'FINALIZAR', 'QA cobertura parcial aceita');
    ok := (r->>'sucesso')::boolean AND (SELECT status::text FROM inventario WHERE id = inv_g) = 'FINALIZADO'
          AND (SELECT sum(quantidade_total) FROM estoque_geral WHERE endereco_id = ends[3] AND produto_id = prods[1]) = 10
          AND EXISTS (SELECT 1 FROM inventario_evento ev WHERE ev.inventario_id = inv_g AND ev.status_novo = 'FINALIZADO'
                       AND ev.motivo = 'QA cobertura parcial aceita' AND (ev.dados->'cobertura'->>'pares_nao_visitados')::int >= 3);
    v_casos := v_casos || jsonb_build_object('caso', '7b · com motivo: finaliza, saldo não visitado não muda, cobertura no histórico', 'ok', ok, 'retorno', r->>'codigo');
    IF NOT ok THEN v_falhas := v_falhas + 1; END IF;

    -- ---------------- lista: alerta de prazo ----------------
    r := fn_criar_inventario_v2(t, emp, arm, ua, 'QA onda 2 · prazo', 'PRODUTO', 'AUDITORIA', false, NULL, NULL, NULL, prods[1],
                                NULL, NULL, NULL, NULL, false, NULL, NULL)::jsonb;
    UPDATE inventario SET criado_em = now() - interval '9 days', iniciado_em = now() - interval '9 days'
     WHERE id = (r->>'inventario_id')::uuid;
    SELECT jsonb_build_object('dias', v.dias_aberto, 'prazo', v.prazo_alerta_dias, 'excedido', v.prazo_excedido) INTO r2
      FROM vw_inventario_lista v WHERE v.id = (r->>'inventario_id')::uuid;
    ok := (r2->>'dias')::int = 9 AND (r2->>'excedido')::boolean
          AND (SELECT v.prazo_excedido FROM vw_inventario_lista v WHERE v.id = inv3) = false;
    v_casos := v_casos || jsonb_build_object('caso', 'L1 · lista: aberto há 9 dias com prazo de 7 aparece com alerta; finalizado não', 'ok', ok, 'retorno', r2);
    IF NOT ok THEN v_falhas := v_falhas + 1; END IF;

    -- ---------------- ponto 10: funções fechadas para o usuário logado ----------------
    ok := NOT has_function_privilege('authenticated', 'public.processar_movimento_estoque(uuid)', 'EXECUTE')
      AND NOT has_function_privilege('authenticated', 'public.fn_inventario_finalizar_conferencia_endereco(uuid,uuid,uuid,numeric,text,date,date,uuid,uuid)', 'EXECUTE')
      AND NOT has_function_privilege('authenticated', 'public.fn_criar_inventario(uuid,uuid,uuid,uuid,text,enum_tipo_inventario,enum_execucao_inventario,uuid,uuid,uuid,uuid,integer,uuid)', 'EXECUTE')
      AND NOT has_function_privilege('anon', 'public.processar_movimento_estoque(uuid)', 'EXECUTE')
      AND has_function_privilege('service_role', 'public.processar_movimento_estoque(uuid)', 'EXECUTE');
    BEGIN
      SET LOCAL ROLE authenticated;
      PERFORM public.processar_movimento_estoque(gen_random_uuid());
      RESET ROLE;
      ok := false;
    EXCEPTION WHEN insufficient_privilege THEN
      RESET ROLE;
    END;
    v_casos := v_casos || jsonb_build_object('caso', '10a · usuário logado não executa as três funções fechadas', 'ok', ok);
    IF NOT ok THEN v_falhas := v_falhas + 1; END IF;

    -- o gatilho de estoque continua funcionando para quem grava execução como usuário logado
    -- (caminho da conferência de entrada, SECURITY INVOKER)
    r := NULL;
    BEGIN
      PERFORM set_config('logitrack.escrita_rpc', 'on', true);
      SET LOCAL ROLE authenticated;
      INSERT INTO tarefa_execucao (tenant_id, tarefa_id, usuario_id, status, atribuido_em, iniciado_em, concluido_em, quantidade_executada, endereco_origem_id)
      VALUES (t, tk[2], ua, 'CONCLUIDA', now(), now(), now(), 0, ends[2]);
      RESET ROLE;
      ok := true;
    EXCEPTION WHEN others THEN
      RESET ROLE;
      ok := false; r := jsonb_build_object('erro', SQLERRM);
    END;
    PERFORM set_config('logitrack.escrita_rpc', '', true);
    v_casos := v_casos || jsonb_build_object('caso', '10b · gravar execução como usuário logado: o gatilho de estoque ainda roda (sem erro de permissão)', 'ok', ok, 'retorno', r);
    IF NOT ok THEN v_falhas := v_falhas + 1; END IF;

    RAISE EXCEPTION 'QA_DESFAZER';
  EXCEPTION WHEN others THEN
    IF SQLERRM <> 'QA_DESFAZER' THEN
      v_casos := v_casos || jsonb_build_object('caso', 'erro inesperado', 'ok', false, 'erro', SQLERRM);
      v_falhas := v_falhas + 1;
    END IF;
  END;
  RETURN jsonb_build_object('ok', v_falhas = 0, 'falhas', v_falhas, 'casos', v_casos);
END;
$function$;

REVOKE ALL ON FUNCTION qa.fn_teste_inventario_onda2() FROM PUBLIC, anon, authenticated;
