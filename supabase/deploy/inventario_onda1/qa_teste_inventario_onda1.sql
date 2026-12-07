-- Bateria da Onda 1 de correções do inventário — SÓ QA. Tudo é desfeito no fim.
-- Uso: SELECT qa.fn_teste_inventario_onda1();   → {ok, falhas, casos[]} (esperado: 0 falhas)
-- Massa: tenant corelogitrack; cria estoque de teste em endereços livres, um inventário por
-- PRODUTO (4 endereços) e um GERAL; chama as RPCs com a sessão de um usuário real do tenant
-- (request.jwt.claims), nunca pelo atalho de administrador do banco.

CREATE SCHEMA IF NOT EXISTS qa;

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

CREATE OR REPLACE FUNCTION qa.fn_teste_inventario_onda1()
RETURNS jsonb
LANGUAGE plpgsql
SET search_path TO 'public'
AS $function$
DECLARE
  v_casos jsonb := '[]'::jsonb;
  v_falhas int := 0;
  t uuid; emp uuid; arm uuid; ua uuid; ua_auth uuid; uop uuid; uop_auth uuid;
  prods uuid[]; ends uuid[]; tk uuid[]; inv uuid; inv_g uuid; ean2 text; cod5 numeric;
  r jsonb; r2 jsonb; ok boolean; n int; q numeric; op1 uuid := gen_random_uuid(); op2 uuid := gen_random_uuid();
  st text;
BEGIN
  BEGIN
    -- ---------------- arranjo ----------------
    SELECT id INTO t FROM tenant WHERE slug = 'corelogitrack';
    SELECT u.id, u.auth_user_id, u.empresa_id INTO ua, ua_auth, emp
      FROM usuario u
     WHERE u.tenant_id = t AND u.auth_user_id IS NOT NULL AND u.ativo
       AND fn_usuario_tem_permissao(u.id, 'web.atividades.inventario', 'UPDATE')
       AND fn_usuario_tem_permissao(u.id, 'web.atividades.inventario', 'CREATE')
     ORDER BY u.login LIMIT 1;
    IF ua IS NULL THEN RAISE EXCEPTION 'QA: sem usuário com permissão de inventário'; END IF;
    SELECT u.id, u.auth_user_id INTO uop, uop_auth
      FROM usuario u
     WHERE u.tenant_id = t AND u.empresa_id = emp AND u.auth_user_id IS NOT NULL AND u.ativo
       AND NOT fn_usuario_tem_permissao(u.id, 'web.atividades.inventario', 'UPDATE')
     ORDER BY u.login LIMIT 1;
    SELECT a.id INTO arm FROM armazem a
     WHERE a.empresa_id = emp AND a.ativo
     ORDER BY (SELECT count(*) FROM endereco e WHERE e.armazem_id = a.id AND e.ativo AND e.situacao = 'LIVRE') DESC LIMIT 1;
    -- Onda 2 (ponto 8) recusa inventário de atualização com outro aberto no mesmo armazém:
    -- os já abertos saem do armazém só durante a bateria (tudo é desfeito no fim)
    UPDATE inventario SET armazem_id = NULL
     WHERE tenant_id = t AND armazem_id = arm AND tipo_execucao = 'ATUALIZACAO'
       AND status::text IN ('CRIADO', 'GERANDO_TAREFAS', 'EM_CONTAGEM', 'AGUARDANDO_RECONTAGEM', 'EM_ANALISE', 'EM_APURACAO');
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
    SELECT pe.ean INTO ean2 FROM produto_embalagem pe WHERE pe.produto_id = prods[2] AND pe.ativo AND pe.fator = 1 AND coalesce(pe.ean, '') <> '' LIMIT 1;
    SELECT e.codigo_endereco INTO cod5 FROM endereco e WHERE e.id = ends[5];

    INSERT INTO estoque_geral (tenant_id, empresa_id, produto_id, endereco_id, quantidade_disponivel, quantidade_total)
    SELECT t, emp, prods[1], e, 10, 10 FROM unnest(ends[1:4]) e;

    PERFORM set_config('request.jwt.claims', json_build_object('sub', ua_auth, 'role', 'authenticated')::text, true);

    r := fn_criar_inventario_v2(t, emp, arm, ua, 'QA onda 1', 'PRODUTO', 'ATUALIZACAO', false, NULL, NULL, NULL, prods[1],
                                NULL, NULL, NULL, NULL, false, NULL, NULL)::jsonb;
    inv := (r->>'inventario_id')::uuid;
    PERFORM qa._inv_como_legado(inv);
    r := fn_gerar_tarefas_inventario(t, inv, 200)::jsonb;
    SELECT array_agg(x.id ORDER BY array_position(ends, x.id_local_origem)) INTO tk
      FROM tarefa x WHERE x.id_documento_origem = inv AND x.tipo_documento_origem = 'INVENTARIO';
    ok := coalesce(array_length(tk, 1), 0) = 4;
    v_casos := v_casos || jsonb_build_object('caso', '00 · arranjo: inventário por produto com 4 tarefas', 'ok', ok, 'retorno', r);
    IF NOT ok THEN RAISE EXCEPTION 'QA: arranjo falhou %', r; END IF;

    -- ---------------- tela de itens: nada contado ainda ----------------
    r := rpc_inventario_itens(inv);
    ok := (r->>'sucesso')::boolean AND (r->'kpis'->>'pendentes')::int = 4 AND (r->>'total')::int = 4
          AND NOT EXISTS (SELECT 1 FROM jsonb_array_elements(r->'itens') x WHERE x->>'c1' IS NOT NULL OR x->>'resultado' <> 'PENDENTE');
    v_casos := v_casos || jsonb_build_object('caso', 'T1 · itens: não contado aparece sem 1ª contagem (não como 0) e como pendente', 'ok', ok,
                                             'retorno', r->'kpis');
    IF NOT ok THEN v_falhas := v_falhas + 1; END IF;

    -- ---------------- ponto 1: número da contagem decidido no servidor ----------------
    r := fn_inventario_registrar_contagem(t, tk[1], ua, 2, 0, ends[1]);
    SELECT count(*) INTO n FROM tarefa_execucao WHERE tarefa_id = tk[1];
    ok := r->>'codigo' = 'CONTAGEM_DESATUALIZADA' AND (r->'dados'->>'contagem_atual')::int = 1 AND n = 0;
    v_casos := v_casos || jsonb_build_object('caso', '1a · 2ª contagem enviada para item na 1ª: recusa e não grava', 'ok', ok, 'retorno', r->>'codigo');
    IF NOT ok THEN v_falhas := v_falhas + 1; END IF;

    -- ---------------- regressão: 1ª contagem certa ----------------
    r := fn_inventario_registrar_contagem(t, tk[1], ua, 1, 10, ends[1]);
    SELECT count(*), coalesce(sum(em.quantidade), -1) INTO n, q FROM estoque_movimento em
      JOIN tarefa_execucao te ON te.id = em.tarefa_execucao_id WHERE te.tarefa_id = tk[1];
    ok := r->>'codigo' = 'INVENTARIO_CONCLUIDO' AND n = 1 AND q = 0;
    v_casos := v_casos || jsonb_build_object('caso', 'R1 · 1ª contagem igual ao saldo: conclui com ajuste zero', 'ok', ok, 'retorno', r->>'codigo');
    IF NOT ok THEN v_falhas := v_falhas + 1; END IF;

    -- ---------------- ponto 2: tarefa encerrada e chave de operação ----------------
    r := fn_inventario_registrar_contagem(t, tk[1], ua, 1, 10, ends[1]);
    SELECT count(*) INTO n FROM tarefa_execucao WHERE tarefa_id = tk[1];
    ok := r->>'codigo' = 'TAREFA_JA_CONCLUIDA' AND n = 1;
    v_casos := v_casos || jsonb_build_object('caso', '2b · contagem em item encerrado: TAREFA_JA_CONCLUIDA, sem nova execução', 'ok', ok, 'retorno', r->>'codigo');
    IF NOT ok THEN v_falhas := v_falhas + 1; END IF;

    r := fn_inventario_registrar_contagem(t, tk[2], ua, 1, 12, ends[2], p_id_operacao => op1);
    r2 := fn_inventario_registrar_contagem(t, tk[2], ua, 1, 12, ends[2], p_id_operacao => op1);
    SELECT count(*) INTO n FROM tarefa_execucao WHERE tarefa_id = tk[2];
    ok := r->>'codigo' = 'SEGUNDA_CONTAGEM_GERADA' AND r2->>'codigo' = 'SEGUNDA_CONTAGEM_GERADA'
          AND (r2->>'reprocessado')::boolean AND n = 1
          AND (SELECT contagem_inventario FROM tarefa WHERE id = tk[2]) = 2;
    v_casos := v_casos || jsonb_build_object('caso', '2a · mesma chave enviada duas vezes: 1 execução, mesmo resultado', 'ok', ok,
                                             'retorno', jsonb_build_array(r->>'codigo', r2->>'codigo', n));
    IF NOT ok THEN v_falhas := v_falhas + 1; END IF;

    -- regressão: 2ª contagem igual à 1ª converge e ajusta a diferença
    r := fn_inventario_registrar_contagem(t, tk[2], ua, 2, 12, ends[2]);
    SELECT coalesce(sum(CASE WHEN em.endereco_destino_id IS NOT NULL THEN em.quantidade ELSE -em.quantidade END), 0) INTO q
      FROM estoque_movimento em JOIN tarefa_execucao te ON te.id = em.tarefa_execucao_id WHERE te.tarefa_id = tk[2];
    ok := r->>'codigo' = 'INVENTARIO_CONCLUIDO' AND q = 2
          AND (SELECT sum(quantidade_total) FROM estoque_geral WHERE endereco_id = ends[2] AND produto_id = prods[1]) = 12;
    v_casos := v_casos || jsonb_build_object('caso', 'R2 · 2ª contagem igual à 1ª: conclui e ajusta +2', 'ok', ok, 'retorno', r->>'codigo');
    IF NOT ok THEN v_falhas := v_falhas + 1; END IF;

    -- ---------------- pontos 3 e 4: status só por regra ----------------
    r := rpc_inventario_alterar_status(inv, 'PAUSAR', 'QA pausa');
    PERFORM count(*) FROM fn_inventario_buscar_tarefas(t, emp, ua, inv, 2);
    SELECT status::text INTO st FROM inventario WHERE id = inv;
    r2 := fn_inventario_registrar_contagem(t, tk[3], ua, 1, 10, ends[3]);
    ok := r->>'codigo' = 'STATUS_ALTERADO' AND st = 'EM_ANALISE' AND r2->>'codigo' = 'INVENTARIO_STATUS_INVALIDO';
    v_casos := v_casos || jsonb_build_object('caso', '3 · pausado: abrir lista da 2ª contagem não reabre; contagem recusada', 'ok', ok,
                                             'retorno', jsonb_build_array(r->>'codigo', st, r2->>'codigo'));
    IF NOT ok THEN v_falhas := v_falhas + 1; END IF;

    IF uop_auth IS NOT NULL THEN
      PERFORM set_config('request.jwt.claims', json_build_object('sub', uop_auth, 'role', 'authenticated')::text, true);
      r := rpc_inventario_alterar_status(inv, 'RETOMAR', NULL);
      r2 := rpc_inventario_resolver_divergencia(tk[3], 10, 'QA sem permissão');
      PERFORM set_config('request.jwt.claims', json_build_object('sub', ua_auth, 'role', 'authenticated')::text, true);
      ok := r->>'codigo' = 'SEM_PERMISSAO' AND r2->>'codigo' = 'SEM_PERMISSAO';
    ELSE
      ok := false; r := jsonb_build_object('codigo', 'sem operador sem permissão no tenant');
    END IF;
    v_casos := v_casos || jsonb_build_object('caso', '4b · operador sem permissão: retomar e resolver recusados', 'ok', ok, 'retorno', r->>'codigo');
    IF NOT ok THEN v_falhas := v_falhas + 1; END IF;

    PERFORM set_config('request.jwt.claims', json_build_object('sub', gen_random_uuid(), 'role', 'authenticated')::text, true);
    r := rpc_inventario_alterar_status(inv, 'RETOMAR', NULL);
    PERFORM set_config('request.jwt.claims', json_build_object('sub', ua_auth, 'role', 'authenticated')::text, true);
    ok := r->>'codigo' = 'SEM_SESSAO';
    v_casos := v_casos || jsonb_build_object('caso', 'I · sessão de fora do tenant: SEM_SESSAO', 'ok', ok, 'retorno', r->>'codigo');
    IF NOT ok THEN v_falhas := v_falhas + 1; END IF;

    r := rpc_inventario_alterar_status(inv, 'RETOMAR', NULL);
    r2 := rpc_inventario_alterar_status(inv, 'FINALIZAR', NULL);
    ok := r->>'status_novo' = 'EM_CONTAGEM' AND r2->>'codigo' = 'INVENTARIO_COM_PENDENCIAS'
          AND (r2->'dados'->>'tarefas_abertas')::int = 2;
    v_casos := v_casos || jsonb_build_object('caso', '4c · retomar volta a contar; finalizar com 2 itens abertos é recusado', 'ok', ok,
                                             'retorno', jsonb_build_array(r->>'status_novo', r2->>'codigo'));
    IF NOT ok THEN v_falhas := v_falhas + 1; END IF;

    -- ---------------- ponto 5: divergência ----------------
    r := fn_inventario_registrar_contagem(t, tk[3], ua, 1, 11, ends[3]);
    r := fn_inventario_registrar_contagem(t, tk[3], ua, 2, 12, ends[3]);
    r := fn_inventario_registrar_contagem(t, tk[3], ua, 3, 13, ends[3]);
    r2 := fn_inventario_registrar_contagem(t, tk[4], ua, 1, 10, ends[4]);
    SELECT status::text INTO st FROM inventario WHERE id = inv;
    ok := r->>'codigo' = 'DIVERGENCIA_FINAL' AND r2->>'codigo' = 'INVENTARIO_CONCLUIDO' AND st <> 'FINALIZADO'
          AND NOT EXISTS (SELECT 1 FROM estoque_movimento em JOIN tarefa_execucao te ON te.id = em.tarefa_execucao_id WHERE te.tarefa_id = tk[3]);
    v_casos := v_casos || jsonb_build_object('caso', '5a · três contagens diferentes: DIVERGENTE, sem ajuste, inventário não finaliza', 'ok', ok,
                                             'retorno', jsonb_build_array(r->>'codigo', st));
    IF NOT ok THEN v_falhas := v_falhas + 1; END IF;

    r := rpc_inventario_itens(inv, p_resultado => 'DIVERGENTES');
    ok := (r->>'total')::int = 2 AND (r->'kpis'->>'a_resolver')::int = 1
          AND EXISTS (SELECT 1 FROM jsonb_array_elements(r->'itens') x
                       WHERE (x->>'id')::uuid = tk[3] AND x->>'resultado' = 'A_RESOLVER'
                         AND (x->>'c1')::numeric = 11 AND (x->>'c2')::numeric = 12 AND (x->>'c3')::numeric = 13 AND x->>'final' IS NULL)
          AND EXISTS (SELECT 1 FROM jsonb_array_elements(r->'itens') x
                       WHERE (x->>'id')::uuid = tk[2] AND x->>'resultado' = 'SOBRA' AND (x->>'diferenca')::numeric = 2);
    v_casos := v_casos || jsonb_build_object('caso', 'T2 · itens: divergente mostra as 3 contagens e "a resolver"; sobra com diferença +2', 'ok', ok,
                                             'retorno', r->'kpis');
    IF NOT ok THEN v_falhas := v_falhas + 1; END IF;

    r := rpc_inventario_resolver_divergencia(tk[3], 12, '  ');
    r2 := rpc_inventario_resolver_divergencia(tk[1], 12, 'QA item que não é divergente');
    ok := r->>'codigo' = 'MOTIVO_OBRIGATORIO' AND r2->>'codigo' = 'TAREFA_NAO_DIVERGENTE';
    v_casos := v_casos || jsonb_build_object('caso', '5b · resolver sem motivo ou item não divergente: recusado', 'ok', ok,
                                             'retorno', jsonb_build_array(r->>'codigo', r2->>'codigo'));
    IF NOT ok THEN v_falhas := v_falhas + 1; END IF;

    r := rpc_inventario_resolver_divergencia(tk[3], 12, 'Recontagem do supervisor no endereço');
    SELECT status::text INTO st FROM inventario WHERE id = inv;
    ok := r->>'codigo' = 'DIVERGENCIA_RESOLVIDA' AND (r->'dados'->>'ajuste')::numeric = 2
          AND (r->'dados'->>'inventario_finalizado')::boolean AND st = 'FINALIZADO'
          AND (SELECT sum(quantidade_total) FROM estoque_geral WHERE endereco_id = ends[3] AND produto_id = prods[1]) = 12
          AND EXISTS (SELECT 1 FROM inventario_evento ev WHERE ev.inventario_id = inv AND ev.evento = 'DIVERGENCIA_RESOLVIDA' AND ev.usuario_id = ua);
    v_casos := v_casos || jsonb_build_object('caso', '5c · supervisor resolve: ajuste +2, evento gravado, inventário finaliza', 'ok', ok,
                                             'retorno', jsonb_build_array(r->>'codigo', r->'dados'->>'ajuste', st));
    IF NOT ok THEN v_falhas := v_falhas + 1; END IF;

    r := rpc_inventario_itens(inv, p_ordenar => 'diferenca', p_desc => true, p_limit => 1);
    ok := (r->'kpis'->>'conformes')::int = 2 AND (r->'kpis'->>'sobras')::int = 2 AND (r->'kpis'->>'acuracidade')::numeric = 50
          AND (r->'kpis'->>'unidades_sobra')::numeric = 4 AND (r->>'total')::int = 4 AND jsonb_array_length(r->'itens') = 1
          AND (r->'itens'->0->>'diferenca')::numeric = 2 AND r->'inventario'->>'status' = 'FINALIZADO';
    v_casos := v_casos || jsonb_build_object('caso', 'T3 · itens: indicadores (2 conformes, 2 sobras, 50%), ordenação e página no servidor', 'ok', ok,
                                             'retorno', r->'kpis');
    IF NOT ok THEN v_falhas := v_falhas + 1; END IF;

    PERFORM set_config('request.jwt.claims', json_build_object('sub', gen_random_uuid(), 'role', 'authenticated')::text, true);
    r := rpc_inventario_itens(inv);
    PERFORM set_config('request.jwt.claims', json_build_object('sub', ua_auth, 'role', 'authenticated')::text, true);
    ok := r->>'codigo' = 'SEM_SESSAO';
    v_casos := v_casos || jsonb_build_object('caso', 'T4 · itens: sessão de fora do tenant não lê o inventário', 'ok', ok, 'retorno', r->>'codigo');
    IF NOT ok THEN v_falhas := v_falhas + 1; END IF;

    -- ---------------- ponto 4: finalizado não volta ----------------
    BEGIN
      UPDATE inventario SET status = 'EM_CONTAGEM' WHERE id = inv;
      ok := false;
    EXCEPTION WHEN others THEN
      ok := sqlerrm LIKE '%INVENTARIO_TRANSICAO_INVALIDA%';
    END;
    v_casos := v_casos || jsonb_build_object('caso', '4a · update direto de FINALIZADO para EM_CONTAGEM: recusado pelo gatilho', 'ok', ok);
    IF NOT ok THEN v_falhas := v_falhas + 1; END IF;

    PERFORM count(*) FROM fn_inventario_buscar_tarefas(t, emp, ua, inv, 2);
    SELECT status::text INTO st FROM inventario WHERE id = inv;
    SELECT count(*) INTO n FROM inventario_evento WHERE inventario_id = inv AND evento = 'STATUS_ALTERADO';
    ok := st = 'FINALIZADO' AND n >= 3;
    v_casos := v_casos || jsonb_build_object('caso', '3b · lista da 2ª contagem em finalizado não reabre; trocas de status no histórico', 'ok', ok,
                                             'retorno', jsonb_build_array(st, n));
    IF NOT ok THEN v_falhas := v_falhas + 1; END IF;

    -- ---------------- ponto 2 no GERAL: contagem livre ----------------
    r := fn_criar_inventario_v2(t, emp, arm, ua, 'QA onda 1 geral', 'GERAL', 'ATUALIZACAO', false, NULL, NULL, NULL, NULL,
                                NULL, NULL, NULL, NULL, false, NULL, NULL)::jsonb;
    inv_g := (r->>'inventario_id')::uuid;
    r := fn_inventario_contagem_livre(t, inv_g, ua, cod5, ean2, -1, '', '1900-01-01', '1900-01-01')::jsonb;
    ok := r->>'codigo' = 'QUANTIDADE_INVALIDA';
    r := fn_inventario_contagem_livre(t, inv_g, ua, cod5, ean2, 5, '', '1900-01-01', '1900-01-01', op2)::jsonb;
    r2 := fn_inventario_contagem_livre(t, inv_g, ua, cod5, ean2, 5, '', '1900-01-01', '1900-01-01', op2)::jsonb;
    SELECT count(*) INTO n FROM estoque_movimento em JOIN tarefa_execucao te ON te.id = em.tarefa_execucao_id
      JOIN tarefa x ON x.id = te.tarefa_id WHERE x.id_documento_origem = inv_g;
    ok := ok AND (r->>'sucesso')::boolean AND (r2->>'reprocessado')::boolean AND n = 1
          AND (SELECT sum(quantidade_total) FROM estoque_geral WHERE endereco_id = ends[5] AND produto_id = prods[2]) = 5;
    v_casos := v_casos || jsonb_build_object('caso', '2c · contagem livre: quantidade negativa recusada; reenvio da chave não ajusta em dobro', 'ok', ok,
                                             'retorno', jsonb_build_array(r->>'resultado', r2->>'reprocessado', n));
    IF NOT ok THEN v_falhas := v_falhas + 1; END IF;

    RAISE EXCEPTION 'QA_DESFAZER';
  EXCEPTION WHEN others THEN
    IF sqlerrm <> 'QA_DESFAZER' THEN
      v_casos := v_casos || jsonb_build_object('caso', 'erro inesperado', 'ok', false, 'erro', sqlerrm);
      v_falhas := v_falhas + 1;
    END IF;
  END;
  RETURN jsonb_build_object('ok', v_falhas = 0, 'falhas', v_falhas, 'casos', v_casos);
END;
$function$;
