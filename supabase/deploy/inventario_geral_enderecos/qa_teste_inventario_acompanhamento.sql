-- Bateria da tela de acompanhamento do inventário — SÓ QA. Tudo é desfeito no fim.
-- Uso: SELECT qa.fn_teste_inventario_acompanhamento();   → {ok, falhas, casos[]} (esperado: 0 falhas)
-- Depende dos ajudantes qa._ie_* de qa_teste_inventario_geral_enderecos.sql (rode aquele arquivo antes).
-- Massa: a mesma da bateria do inventário por endereço (tenant corelogitrack, 3 produtos sem estoque,
-- 9 endereços livres). Inventário por produto do P1: E1 10 · E2 10 · E3 10 · E7 2 (4 endereços).
-- Toda chamada roda como usuário real (papel authenticated + request.jwt.claims).

CREATE OR REPLACE FUNCTION qa.fn_teste_inventario_acompanhamento()
RETURNS jsonb
LANGUAGE plpgsql
SET search_path TO 'public'
AS $function$
DECLARE
  v_casos jsonb := '[]'::jsonb;
  v_falhas int := 0;
  t uuid; emp uuid; arm uuid; sup uuid; sup_auth uuid; o1 uuid; o1a uuid; o2 uuid; o2a uuid; o3 uuid; o3a uuid;
  tb uuid; ub uuid; uba uuid; vperf uuid; vmod uuid; vperm uuid;
  prods uuid[]; ends uuid[]; cods numeric[]; eans text[];
  inv uuid; inv2 uuid; inv3 uuid; r jsonb; r2 jsonb; d jsonb; rod uuid; ok boolean; i int; v_nome text; tk tarefa;
BEGIN
  BEGIN
    -- ======================= arranjo =======================
    SELECT id INTO t FROM tenant WHERE slug = 'corelogitrack';
    SELECT u.id, u.auth_user_id, u.empresa_id INTO sup, sup_auth, emp
      FROM usuario u
     WHERE u.tenant_id = t AND u.auth_user_id IS NOT NULL AND u.ativo
       AND fn_usuario_tem_permissao(u.id, 'web.atividades.inventario.supervisao', 'EXECUTE')
       AND fn_usuario_tem_permissao(u.id, 'web.atividades.inventario.encerrar_contagem', 'EXECUTE')
       AND fn_usuario_tem_permissao(u.id, 'coletor.inventario', 'EXECUTE')
     ORDER BY u.login LIMIT 1;
    IF sup IS NULL THEN RAISE EXCEPTION 'QA: sem supervisor com Encerrar contagem'; END IF;
    SELECT (array_agg(u.id ORDER BY u.login))[1], (array_agg(u.auth_user_id ORDER BY u.login))[1],
           (array_agg(u.id ORDER BY u.login))[2], (array_agg(u.auth_user_id ORDER BY u.login))[2],
           (array_agg(u.id ORDER BY u.login))[3], (array_agg(u.auth_user_id ORDER BY u.login))[3]
      INTO o1, o1a, o2, o2a, o3, o3a
      FROM usuario u
     WHERE u.tenant_id = t AND u.empresa_id = emp AND u.auth_user_id IS NOT NULL AND u.ativo
       AND fn_usuario_tem_permissao(u.id, 'coletor.inventario', 'EXECUTE')
       AND NOT fn_usuario_tem_permissao(u.id, 'web.atividades.inventario.supervisao', 'EXECUTE');
    IF o3 IS NULL THEN RAISE EXCEPTION 'QA: precisa de 3 operadores só com o coletor na empresa'; END IF;

    SELECT a.id INTO arm FROM armazem a
     WHERE a.empresa_id = emp AND a.ativo
     ORDER BY (SELECT count(*) FROM endereco e WHERE e.armazem_id = a.id AND e.ativo AND e.situacao = 'LIVRE') DESC LIMIT 1;
    UPDATE inventario SET armazem_id = NULL
     WHERE tenant_id = t AND armazem_id = arm AND tipo_execucao = 'ATUALIZACAO'
       AND status IN ('CRIADO', 'GERANDO_TAREFAS', 'EM_CONTAGEM', 'AGUARDANDO_RECONTAGEM', 'EM_ANALISE', 'EM_APURACAO');
    SELECT array_agg(x.id ORDER BY x.id) INTO prods FROM (
      SELECT p.id FROM produto p
       WHERE p.empresa_id = emp AND p.ativo
         AND NOT EXISTS (SELECT 1 FROM estoque_geral eg WHERE eg.produto_id = p.id)
         AND (SELECT count(*) FROM produto_embalagem pe WHERE pe.produto_id = p.id AND pe.ativo AND pe.fator = 1 AND coalesce(pe.ean, '') <> '') >= 1
         AND NOT EXISTS (SELECT 1 FROM produto_embalagem pe JOIN produto_embalagem pe2 ON pe2.ean = pe.ean AND pe2.id <> pe.id
                          WHERE pe.produto_id = p.id AND pe.tenant_id = t)
       ORDER BY p.id LIMIT 3) x;
    SELECT array_agg(x.id ORDER BY x.codigo_endereco), array_agg(x.codigo_endereco ORDER BY x.codigo_endereco) INTO ends, cods FROM (
      SELECT e.id, e.codigo_endereco FROM endereco e
       WHERE e.armazem_id = arm AND e.ativo AND e.situacao = 'LIVRE' AND e.codigo_endereco IS NOT NULL
         AND NOT EXISTS (SELECT 1 FROM estoque_geral eg WHERE eg.endereco_id = e.id)
         AND (SELECT count(*) FROM endereco e2 WHERE e2.tenant_id = t AND e2.codigo_endereco = e.codigo_endereco) = 1
       ORDER BY e.codigo_endereco LIMIT 9) x;
    IF coalesce(array_length(prods, 1), 0) < 3 OR coalesce(array_length(ends, 1), 0) < 9 THEN
      RAISE EXCEPTION 'QA: massa insuficiente (3 produtos sem estoque, 9 endereços livres)';
    END IF;
    eans := ARRAY(SELECT (SELECT pe.ean FROM produto_embalagem pe
                           WHERE pe.produto_id = u.p AND pe.ativo AND pe.fator = 1 AND coalesce(pe.ean, '') <> '' ORDER BY pe.ean LIMIT 1)
                    FROM unnest(prods) WITH ORDINALITY AS u(p, o) ORDER BY u.o);

    -- E1 P1 10 · E2 P1 10 · E3 P1 10 + P2 5 · E4 P2 8 · E5 vazio · E6 P2 4 · E7 P1 2 · E8 P3 6 · E9 vazio
    INSERT INTO estoque_geral (tenant_id, empresa_id, produto_id, endereco_id, quantidade_disponivel, quantidade_total)
    VALUES (t, emp, prods[1], ends[1], 10, 10), (t, emp, prods[1], ends[2], 10, 10), (t, emp, prods[1], ends[3], 10, 10),
           (t, emp, prods[2], ends[3], 5, 5), (t, emp, prods[2], ends[4], 8, 8), (t, emp, prods[2], ends[6], 4, 4),
           (t, emp, prods[1], ends[7], 2, 2), (t, emp, prods[3], ends[8], 6, 6);
    UPDATE endereco SET situacao = 'OCUPADO' WHERE id = ANY (ARRAY[ends[1], ends[2], ends[3], ends[4], ends[6], ends[7], ends[8]]);

    -- Tenant B (isolamento): usuário com login e perfil de coletor/inventário só nesta transação
    SELECT id INTO tb FROM tenant WHERE slug = 'qa-lms-alfa';
    SELECT u.id INTO ub FROM usuario u WHERE u.tenant_id = tb ORDER BY u.login LIMIT 1;
    uba := gen_random_uuid();
    UPDATE usuario SET auth_user_id = uba, ativo = true WHERE id = ub;
    INSERT INTO perfil (tenant_id, nome) VALUES (tb, 'QA isolamento inventário') RETURNING id INTO vperf;
    INSERT INTO usuario_perfil (tenant_id, usuario_id, perfil_id) VALUES (tb, ub, vperf);
    FOR i IN 1..2 LOOP
      INSERT INTO modulo (tenant_id, codigo, descricao, ambiente, ativo, menu_grupo)
      SELECT tb, m.codigo, m.descricao, m.ambiente, true, m.menu_grupo FROM modulo m
       WHERE m.tenant_id = t AND m.codigo = (ARRAY['coletor.inventario', 'web.atividades.inventario'])[i]
      ON CONFLICT (tenant_id, codigo) DO NOTHING;
      SELECT id INTO vmod FROM modulo WHERE tenant_id = tb AND codigo = (ARRAY['coletor.inventario', 'web.atividades.inventario'])[i];
      INSERT INTO permissao (tenant_id, modulo_id, acao) VALUES (tb, vmod, (ARRAY['EXECUTE', 'READ'])[i]::enum_acao_permissao)
      ON CONFLICT (tenant_id, modulo_id, acao) DO NOTHING;
      SELECT id INTO vperm FROM permissao WHERE tenant_id = tb AND modulo_id = vmod AND acao::text = (ARRAY['EXECUTE', 'READ'])[i];
      INSERT INTO perfil_permissao (tenant_id, perfil_id, permissao_id) VALUES (tb, vperf, vperm);
    END LOOP;


    UPDATE produto SET preco_custo = 5.5 WHERE id = prods[1];
    SELECT nome INTO v_nome FROM usuario WHERE id = sup;

    r := qa._ie_sql(sup_auth, format($q$SELECT public.fn_criar_inventario_v2(%L, %L, %L, %L, 'QA acompanhamento · P1', 'PRODUTO', 'ATUALIZACAO',
           false, NULL, NULL, NULL, %L)::jsonb$q$, t, emp, arm, sup, prods[1]));
    inv := (r->>'inventario_id')::uuid;
    IF inv IS NULL THEN RAISE EXCEPTION 'QA: criação falhou %', r; END IF;

    -- 01 · começo: 4 endereços esperados, todos falta contar
    r := qa._ie_sql(sup_auth, format('SELECT public.rpc_inventario_acompanhamento(%L)', inv));
    d := r->'dados';
    ok := (r->>'sucesso')::boolean AND (d->'progresso'->>'esperados')::int = 4 AND (d->'progresso'->>'falta_contar')::int = 4
          AND (d->'progresso'->>'concluidos')::int = 0 AND (d->'progresso'->>'pct_concluido')::numeric = 0
          AND jsonb_array_length(d->'coletor') = 0 AND (d->'fila'->>'total')::int = 0
          AND (d->'estado'->>'em_contagem')::boolean AND NOT (d->'para_finalizar'->>'pode_finalizar')::boolean
          AND d->'inventario'->>'tipo_inventario' = 'PRODUTO' AND d->'resultado' = 'null'::jsonb;
    v_casos := v_casos || jsonb_build_object('caso', '01 · começo: 4 endereços esperados, falta contar 4, nada no coletor nem na fila', 'ok', ok, 'retorno', d->'progresso');
    IF NOT ok THEN v_falhas := v_falhas + 1; END IF;

    -- 02 · lista: situação FALTA_CONTAR e card
    r := qa._ie_sql(sup_auth, format('SELECT public.rpc_inventario_apuracao(%L, %L)', inv, 'FALTA_CONTAR'));
    ok := (r->'dados'->>'total')::int = 4 AND (r->'dados'->'cards'->>'falta_contar')::int = 4
          AND (SELECT bool_and(e->>'situacao' = 'FALTA_CONTAR' AND (e->>'itens')::int = 1) FROM jsonb_array_elements(r->'dados'->'enderecos') e);
    v_casos := v_casos || jsonb_build_object('caso', '02 · lista: filtro Falta contar traz os 4 endereços (1 SKU cada) e o card conta 4', 'ok', ok, 'retorno', r->'dados'->'cards');
    IF NOT ok THEN v_falhas := v_falhas + 1; END IF;

    -- 03 · operador abre E1 e lê 1 parte: aparece em "Agora no coletor"
    r := qa._ie_abrir(o1a, inv, cods[1]);
    rod := (r->'dados'->>'rodada_id')::uuid;
    PERFORM qa._ie_parte(o1a, rod, eans[1], 10);
    r := qa._ie_sql(sup_auth, format('SELECT public.rpc_inventario_acompanhamento(%L)', inv));
    d := r->'dados';
    ok := jsonb_array_length(d->'coletor') = 1 AND (d->'coletor'->0->>'leituras')::int = 1
          AND d->'coletor'->0->>'operador' = (SELECT nome FROM usuario WHERE id = o1)
          AND NOT (d->'coletor'->0->>'aberto_por_mim')::boolean
          AND (d->'progresso'->>'em_contagem')::int = 1 AND (d->'progresso'->>'falta_contar')::int = 3
          AND (d->'para_finalizar'->>'abertos_no_coletor')::int = 1;
    v_casos := v_casos || jsonb_build_object('caso', '03 · endereço aberto no coletor aparece com operador e leituras; sai de falta contar', 'ok', ok, 'retorno', d->'coletor');
    IF NOT ok THEN v_falhas := v_falhas + 1; END IF;

    -- 04 · fecha E1 igual ao saldo, E2 com 8 (−2) e E7 com 3 (+1): fila ordenada pelo valor
    PERFORM qa._ie_fechar(o1a, rod);
    PERFORM qa._ie_contar(o1a, inv, cods[2], ARRAY[eans[1]], ARRAY[8::numeric]);
    PERFORM qa._ie_contar(o2a, inv, cods[7], ARRAY[eans[1]], ARRAY[3::numeric]);
    r := qa._ie_sql(sup_auth, format('SELECT public.rpc_inventario_acompanhamento(%L)', inv));
    d := r->'dados';
    ok := (d->'progresso'->>'concluidos')::int = 1 AND (d->'progresso'->>'com_diferenca')::int = 2
          AND (d->'progresso'->>'falta_contar')::int = 1 AND (d->'progresso'->>'pct_concluido')::numeric = 25
          AND (d->'fila'->>'total')::int = 2 AND (d->'fila'->>'itens')::int = 2
          AND (d->'fila'->'enderecos'->0->>'endereco_id')::uuid = ends[2]
          AND (d->'fila'->'enderecos'->0->'itens_lista'->0->>'diferenca')::numeric = -2
          AND (d->'fila'->'enderecos'->0->'itens_lista'->0->>'contado')::numeric = 8
          AND (d->'fila'->'enderecos'->0->'itens_lista'->0->>'saldo_sistema')::numeric = 10
          AND (d->'fila'->'enderecos'->0->>'valor')::numeric = -11
          AND (d->'fila'->'enderecos'->1->>'valor')::numeric = 5.5
          AND (d->'fila'->'enderecos'->0->>'pode_recontar')::boolean
          AND d->'fila'->'enderecos'->0->>'ultimo_operador' = (SELECT nome FROM usuario WHERE id = o1);
    v_casos := v_casos || jsonb_build_object('caso', '04 · fila "Precisa de você": maior diferença em R$ primeiro (−R$ 11,00 antes de +R$ 5,50), com sistema, contado e quem contou', 'ok', ok, 'retorno', d->'fila');
    IF NOT ok THEN v_falhas := v_falhas + 1; END IF;

    r := qa._ie_sql(sup_auth, format('SELECT public.rpc_inventario_acompanhamento(%L, %L)', inv, 'rua'));
    ok := r->'dados'->'fila'->>'ordem' = 'RUA' AND (r->'dados'->'fila'->>'total')::int = 2;
    v_casos := v_casos || jsonb_build_object('caso', '05 · fila na ordem da rua', 'ok', ok);
    IF NOT ok THEN v_falhas := v_falhas + 1; END IF;

    -- 06 · decidir em lote e repetir: a segunda diz quem já decidiu
    r := qa._ie_sql(sup_auth, format('SELECT public.rpc_inventario_apuracao_decidir(%L, %L, %L, %L::uuid[])', inv, 'ACEITAR', 'QA aceitar lote', ARRAY[ends[2], ends[7]]));
    r2 := qa._ie_sql(sup_auth, format('SELECT public.rpc_inventario_apuracao_decidir(%L, %L, %L, %L::uuid[])', inv, 'ACEITAR', 'QA aceitar lote', ARRAY[ends[2], ends[7]]));
    ok := (r->>'sucesso')::boolean AND (r->'dados'->>'enderecos')::int = 2
          AND r2->>'codigo' = 'NADA_PARA_DECIDIR' AND r2->>'mensagem' LIKE '%' || v_nome || '%';
    v_casos := v_casos || jsonb_build_object('caso', '06 · aceitar 2 endereços de uma vez; repetir diz quem decidiu por último', 'ok', ok, 'retorno', jsonb_build_array(r->>'mensagem', r2->>'mensagem'));
    IF NOT ok THEN v_falhas := v_falhas + 1; END IF;

    -- 07 · encerrar com E3 sem contar: em apuração, pede motivo, pode finalizar
    r := qa._ie_sql(sup_auth, format('SELECT public.rpc_inventario_encerrar_contagem(%L, NULL)', inv));
    r := qa._ie_sql(sup_auth, format('SELECT public.rpc_inventario_acompanhamento(%L)', inv));
    d := r->'dados';
    ok := (d->'estado'->>'em_apuracao')::boolean AND (d->'para_finalizar'->>'saldo_sem_contar_enderecos')::int = 1
          AND (d->'para_finalizar'->>'pede_motivo')::boolean AND (d->'para_finalizar'->>'pode_finalizar')::boolean
          AND (d->'para_finalizar'->>'diferencas_enderecos')::int = 0 AND d->'inventario'->>'contagem_encerrada_por' = v_nome;
    v_casos := v_casos || jsonb_build_object('caso', '07 · em apuração: 1 endereço com saldo sem contar pede motivo; nada impede finalizar', 'ok', ok, 'retorno', d->'para_finalizar');
    IF NOT ok THEN v_falhas := v_falhas + 1; END IF;

    -- 08 · finalizar: resultado com sobra e falta em unidades e R$
    r := qa._ie_sql(sup_auth, format('SELECT public.rpc_inventario_alterar_status(%L, %L, %L)', inv, 'FINALIZAR', 'QA finalizar com E3 sem contar'));
    r2 := qa._ie_sql(sup_auth, format('SELECT public.rpc_inventario_acompanhamento(%L)', inv));
    d := r2->'dados';
    ok := (r->>'sucesso')::boolean AND (d->'estado'->>'finalizado')::boolean
          AND (d->'resultado'->>'itens_contados')::int = 3 AND (d->'resultado'->>'itens_com_ajuste')::int = 2
          AND (d->'resultado'->>'unidades_falta')::numeric = 2 AND (d->'resultado'->>'unidades_sobra')::numeric = 1
          AND (d->'resultado'->>'valor_falta')::numeric = 11 AND (d->'resultado'->>'valor_sobra')::numeric = 5.5
          AND (d->'progresso'->>'falta_contar')::int = 0 AND d->'erp' IS NOT NULL AND (d->'erp'->>'elegivel')::boolean;
    v_casos := v_casos || jsonb_build_object('caso', '08 · finalizado: 3 itens contados, 2 ajustados, falta 2 (R$ 11,00) e sobra 1 (R$ 5,50); bloco do ERP', 'ok', ok, 'retorno', jsonb_build_array(r->>'mensagem', d->'resultado', d->'erp'));
    IF NOT ok THEN v_falhas := v_falhas + 1; END IF;

    -- 11 · aceitar a última diferença com todo o saldo contado finaliza na hora (P3 em E8: saldo 6, contado 5)
    r := qa._ie_sql(sup_auth, format($q$SELECT public.fn_criar_inventario_v2(%L, %L, %L, %L, 'QA acompanhamento · P3', 'PRODUTO', 'ATUALIZACAO',
           false, NULL, NULL, NULL, %L)::jsonb$q$, t, emp, arm, sup, prods[3]));
    inv2 := (r->>'inventario_id')::uuid;
    PERFORM qa._ie_contar(o1a, inv2, cods[8], ARRAY[eans[3]], ARRAY[5::numeric]);
    PERFORM qa._ie_sql(sup_auth, format('SELECT public.rpc_inventario_encerrar_contagem(%L, NULL)', inv2));
    ok := (SELECT status::text FROM inventario WHERE id = inv2) = 'EM_APURACAO';
    r := qa._ie_sql(sup_auth, format('SELECT public.rpc_inventario_apuracao_decidir(%L, %L, %L, %L::uuid[])', inv2, 'ACEITAR', 'QA aceitar a última', ARRAY[ends[8]]));
    ok := ok AND (r->>'sucesso')::boolean AND (r->'dados'->>'inventario_finalizado')::boolean
          AND r->>'mensagem' LIKE '%o inventário foi finalizado%'
          AND (SELECT status::text FROM inventario WHERE id = inv2) = 'FINALIZADO'
          AND (qa._ie_tarefa(inv2, ends[8], prods[3])).quantidade_executada4 = 5;
    v_casos := v_casos || jsonb_build_object('caso', '11 · aceitar a última diferença, sem nada pendente e sem saldo por contar, finaliza o inventário', 'ok', ok, 'retorno', r->>'mensagem');
    IF NOT ok THEN v_falhas := v_falhas + 1; END IF;

    -- 12 · resolver o último item também finaliza (P2: E3 5 contado 4, E4 8, E6 4)
    r := qa._ie_sql(sup_auth, format($q$SELECT public.fn_criar_inventario_v2(%L, %L, %L, %L, 'QA acompanhamento · P2', 'PRODUTO', 'ATUALIZACAO',
           false, NULL, NULL, NULL, %L)::jsonb$q$, t, emp, arm, sup, prods[2]));
    inv3 := (r->>'inventario_id')::uuid;
    PERFORM qa._ie_contar(o1a, inv3, cods[4], ARRAY[eans[2]], ARRAY[8::numeric]);
    PERFORM qa._ie_contar(o1a, inv3, cods[6], ARRAY[eans[2]], ARRAY[4::numeric]);
    PERFORM qa._ie_contar(o2a, inv3, cods[3], ARRAY[eans[2]], ARRAY[4::numeric]);
    PERFORM qa._ie_sql(sup_auth, format('SELECT public.rpc_inventario_encerrar_contagem(%L, NULL)', inv3));
    ok := (SELECT status::text FROM inventario WHERE id = inv3) = 'EM_APURACAO';
    tk := qa._ie_tarefa(inv3, ends[3], prods[2]);
    r := qa._ie_sql(sup_auth, format('SELECT public.rpc_inventario_resolver_divergencia(%L, 4, %L)', tk.id, 'QA conferido no local'));
    ok := ok AND (r->>'sucesso')::boolean AND r->>'mensagem' LIKE '%o inventário foi finalizado%'
          AND (SELECT status::text FROM inventario WHERE id = inv3) = 'FINALIZADO';
    v_casos := v_casos || jsonb_build_object('caso', '12 · resolver o último item da apuração finaliza o inventário', 'ok', ok, 'retorno', r->>'mensagem');
    IF NOT ok THEN v_falhas := v_falhas + 1; END IF;

    -- 09 · outro cliente não vê
    r := qa._ie_sql(uba, format('SELECT public.rpc_inventario_acompanhamento(%L)', inv));
    ok := r->>'codigo' = 'INVENTARIO_NAO_ENCONTRADO';
    v_casos := v_casos || jsonb_build_object('caso', '09 · usuário de outro cliente recebe "não encontrado"', 'ok', ok, 'retorno', r->>'codigo');
    IF NOT ok THEN v_falhas := v_falhas + 1; END IF;

    -- 10 · tempo real e acesso
    ok := EXISTS (SELECT 1 FROM pg_publication_tables WHERE pubname = 'supabase_realtime' AND tablename = 'inventario_endereco_rodada')
          AND NOT has_function_privilege('anon', 'public.rpc_inventario_acompanhamento(uuid,text)', 'EXECUTE')
          AND NOT has_function_privilege('authenticated', 'public._fn_inv_acomp_faltando(uuid,uuid)', 'EXECUTE');
    v_casos := v_casos || jsonb_build_object('caso', '10 · Realtime nas rodadas; RPC fechada para anon; ajudante interno fechado', 'ok', ok);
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
