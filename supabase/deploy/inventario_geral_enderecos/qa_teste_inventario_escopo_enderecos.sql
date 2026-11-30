-- Bateria do inventário por endereço com escopo de zona, endereço e rotativo — SÓ QA. Tudo é desfeito no fim.
-- Uso: SELECT qa.fn_teste_inventario_escopo_enderecos();   → {ok, falhas, casos[]} (esperado: 0 falhas)
-- Depende dos ajudantes qa._ie_* de qa_teste_inventario_geral_enderecos.sql (aplique aquele antes).
-- Massa igual à de qa_teste_inventario_escopo.sql, mais uma zona com E1, E2 e E5 e uma saída de P1 em jan/2001.
--   E1 P1 10 · E2 P1 5 + P3 4 · E3 P2 7 · E4 vazio · E5 vazio (na zona) · E6 vazio
--   P1 e P2 no grupo G; P3 fora do grupo. Zona Z = E1, E2, E5. Rotativo por saídas de jan/2001 = P1.

CREATE SCHEMA IF NOT EXISTS qa;

CREATE OR REPLACE FUNCTION qa.fn_teste_inventario_escopo_enderecos()
RETURNS jsonb
LANGUAGE plpgsql
SET search_path TO 'public'
AS $function$
DECLARE
  v_casos jsonb := '[]'::jsonb;
  v_falhas int := 0;
  t uuid; emp uuid; arm uuid; sup uuid; sup_auth uuid; o1 uuid; o1a uuid; o2 uuid; o2a uuid;
  tb uuid; ub uuid; uba uuid;
  g uuid; sg uuid; z uuid; prods uuid[]; ends uuid[]; cods numeric[]; eans text[];
  inv_z uuid; inv_e uuid; inv_r uuid; inv_x uuid;
  r jsonb; r2 jsonb; rod uuid; ok boolean;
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
    SELECT (array_agg(u.id ORDER BY u.login))[1], (array_agg(u.auth_user_id ORDER BY u.login))[1],
           (array_agg(u.id ORDER BY u.login))[2], (array_agg(u.auth_user_id ORDER BY u.login))[2]
      INTO o1, o1a, o2, o2a
      FROM usuario u
     WHERE u.tenant_id = t AND u.empresa_id = emp AND u.auth_user_id IS NOT NULL AND u.ativo
       AND fn_usuario_tem_permissao(u.id, 'coletor.inventario', 'EXECUTE')
       AND NOT fn_usuario_tem_permissao(u.id, 'web.atividades.inventario.supervisao', 'EXECUTE');
    IF sup IS NULL OR o2 IS NULL THEN RAISE EXCEPTION 'QA: precisa de um supervisor e dois operadores'; END IF;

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
         AND NOT EXISTS (SELECT 1 FROM picking_produto pp WHERE pp.produto_id = p.id)
         AND (SELECT count(*) FROM produto_embalagem pe WHERE pe.produto_id = p.id AND pe.ativo AND pe.fator = 1 AND coalesce(pe.ean, '') <> '') >= 1
         AND NOT EXISTS (SELECT 1 FROM produto_embalagem pe JOIN produto_embalagem pe2 ON pe2.ean = pe.ean AND pe2.id <> pe.id
                          WHERE pe.produto_id = p.id AND pe.tenant_id = t)
       ORDER BY p.id LIMIT 3) x;
    SELECT array_agg(x.id ORDER BY x.codigo_endereco), array_agg(x.codigo_endereco ORDER BY x.codigo_endereco) INTO ends, cods FROM (
      SELECT e.id, e.codigo_endereco FROM endereco e
       WHERE e.armazem_id = arm AND e.ativo AND e.situacao = 'LIVRE' AND e.codigo_endereco IS NOT NULL
         AND NOT EXISTS (SELECT 1 FROM estoque_geral eg WHERE eg.endereco_id = e.id)
         AND NOT EXISTS (SELECT 1 FROM picking_produto pp WHERE pp.endereco_id = e.id AND pp.ativo)
         AND (SELECT count(*) FROM endereco e2 WHERE e2.tenant_id = t AND e2.codigo_endereco = e.codigo_endereco) = 1
       ORDER BY e.codigo_endereco LIMIT 6) x;
    IF coalesce(array_length(prods, 1), 0) < 3 OR coalesce(array_length(ends, 1), 0) < 6 THEN
      RAISE EXCEPTION 'QA: massa insuficiente (3 produtos sem estoque, 6 endereços livres)';
    END IF;
    eans := ARRAY(SELECT (SELECT pe.ean FROM produto_embalagem pe
                           WHERE pe.produto_id = u.p AND pe.ativo AND pe.fator = 1 AND coalesce(pe.ean, '') <> '' ORDER BY pe.ean LIMIT 1)
                    FROM unnest(prods) WITH ORDINALITY AS u(p, o) ORDER BY u.o);

    INSERT INTO grupo_produto (tenant_id, empresa_id, descricao) VALUES (t, emp, 'QA grupo escopo') RETURNING id INTO g;
    INSERT INTO subgrupo_produto (tenant_id, empresa_id, grupo_id, descricao) VALUES (t, emp, g, 'QA subgrupo escopo') RETURNING id INTO sg;
    UPDATE produto SET grupo_id = g, subgrupo_id = sg WHERE id = prods[1];
    UPDATE produto SET grupo_id = g, subgrupo_id = NULL WHERE id = prods[2];
    UPDATE produto SET grupo_id = NULL, subgrupo_id = NULL WHERE id = prods[3];

    INSERT INTO estoque_geral (tenant_id, empresa_id, produto_id, endereco_id, quantidade_disponivel, quantidade_total)
    VALUES (t, emp, prods[1], ends[1], 10, 10), (t, emp, prods[1], ends[2], 5, 5), (t, emp, prods[3], ends[2], 4, 4),
           (t, emp, prods[2], ends[3], 7, 7);
    UPDATE endereco SET situacao = 'OCUPADO' WHERE id = ANY (ARRAY[ends[1], ends[2], ends[3]]);
    INSERT INTO zona_atividade (tenant_id, armazem_id, descricao, tipo_grupo, "Ativo")
    VALUES (t, arm, 'QA zona escopo', 'INVENTARIO', true) RETURNING id INTO z;
    INSERT INTO endereco_zona_atividade (tenant_id, zona_atividade_id, endereco_id)
    VALUES (t, z, ends[1]), (t, z, ends[2]), (t, z, ends[5]);
    -- saída de P1 em jan/2001 (período sem outro movimento no QA): só P1 entra no rotativo por saídas
    INSERT INTO estoque_movimento (tenant_id, empresa_id, produto_id, tipo_movimento, quantidade, criado_em)
    VALUES (t, emp, prods[1], 2, 1, '2001-01-15 12:00-03');

    SELECT id INTO tb FROM tenant WHERE slug = 'qa-lms-alfa';
    SELECT u.id INTO ub FROM usuario u WHERE u.tenant_id = tb ORDER BY u.login LIMIT 1;
    uba := gen_random_uuid();
    UPDATE usuario SET auth_user_id = uba, ativo = true WHERE id = ub;

    -- ======================= zona =======================
    r := qa._ie_sql(sup_auth, format($q$SELECT public.fn_criar_inventario_v2(%L, %L, %L, %L, 'QA esc · zona', 'ZONA', 'ATUALIZACAO',
           false, NULL, %L)::jsonb$q$, t, emp, arm, sup, z));
    inv_z := (r->>'inventario_id')::uuid;
    r2 := qa._ie_sql(o1a, format('SELECT public.rpc_coletor_inventario_enderecos_a_contar(%L)', inv_z));
    ok := r->>'proximo_passo' = 'PRONTO'
          AND (SELECT status::text = 'EM_CONTAGEM' AND modalidade_apuracao = 'SALDO' FROM inventario WHERE id = inv_z)
          AND NOT EXISTS (SELECT 1 FROM tarefa WHERE id_documento_origem = inv_z)
          AND (r2->'dados'->'totais'->>'total')::int = 2 AND r2->'dados'->'escopo'->>'rotulo' = 'QA zona escopo'
          AND (r2->'dados'->'escopo'->>'por_endereco')::boolean
          AND jsonb_array_length(public._fn_inv_end_esperados(t, inv_z, ends[2])) = 2;
    v_casos := v_casos || jsonb_build_object('caso', 'Z1 · zona nasce por endereço (contagem × saldo, sem tarefas); lista = 2 endereços da zona com saldo; esperados em E2 = P1 e P3', 'ok', ok,
                                             'retorno', jsonb_build_array(r, r2->'dados'->'totais'));
    IF NOT ok THEN v_falhas := v_falhas + 1; END IF;

    r := qa._ie_abrir(o1a, inv_z, cods[3]);
    ok := r->>'codigo' = 'ENDERECO_FORA_DO_ESCOPO' AND r->>'mensagem' LIKE '%QA zona escopo%'
          AND NOT EXISTS (SELECT 1 FROM inventario_endereco_rodada WHERE inventario_id = inv_z);
    v_casos := v_casos || jsonb_build_object('caso', 'Z2 · endereço fora da zona é recusado ao abrir', 'ok', ok, 'retorno', r->>'mensagem');
    IF NOT ok THEN v_falhas := v_falhas + 1; END IF;

    r := qa._ie_abrir(o2a, inv_z, cods[5]);
    rod := (r->'dados'->>'rodada_id')::uuid;
    r2 := qa._ie_sql(o2a, format('SELECT public.rpc_coletor_inventario_endereco_resumo(%L)', rod));
    ok := (r->>'sucesso')::boolean AND NOT coalesce((r->'dados'->>'fora_da_lista')::boolean, false)
          AND jsonb_array_length(coalesce(r2->'dados'->'esperados', '[]'::jsonb)) = 0;
    r := qa._ie_fechar(o2a, rod);
    ok := ok AND r->'dados'->>'situacao' = 'CONCLUIDO';
    v_casos := v_casos || jsonb_build_object('caso', 'Z3 · endereço vazio da zona abre sem aviso de fora da lista, sem produto esperado, e fecha vazio', 'ok', ok,
                                             'retorno', r->>'mensagem');
    IF NOT ok THEN v_falhas := v_falhas + 1; END IF;

    r := qa._ie_contar(o1a, inv_z, cods[2], ARRAY[eans[1], eans[3]], ARRAY[5, 4]);
    ok := r->'dados'->>'situacao' = 'CONCLUIDO' AND qa._ie_saldo(ends[2], prods[1]) = 5 AND qa._ie_saldo(ends[2], prods[3]) = 4;
    r := qa._ie_contar(o1a, inv_z, cods[1], ARRAY[eans[1]], ARRAY[8]);
    r2 := to_jsonb(public._fn_inventario_cobertura_geral(t, inv_z));
    ok := ok AND r->'dados'->>'situacao' = 'EM_APURACAO' AND qa._ie_saldo(ends[1], prods[1]) = 10
          AND (r2->>'pares_com_saldo')::int = 3;
    v_casos := v_casos || jsonb_build_object('caso', 'Z4 · na zona qualquer produto do endereço vale (P1 e P3); diferença vai ao supervisor; cobertura só olha a zona (3 pares)', 'ok', ok,
                                             'retorno', jsonb_build_array(r->>'mensagem', r2->>'pares_com_saldo'));
    IF NOT ok THEN v_falhas := v_falhas + 1; END IF;

    r := qa._ie_sql(sup_auth, format($q$SELECT public.fn_criar_inventario_v2(%L, %L, %L, %L, 'QA esc · P1', 'PRODUTO', 'ATUALIZACAO',
           false, NULL, NULL, NULL, %L)::jsonb$q$, t, emp, arm, sup, prods[1]));
    r2 := qa._ie_sql(sup_auth, format($q$SELECT public.fn_criar_inventario_v2(%L, %L, %L, %L, 'QA esc · P2', 'PRODUTO', 'ATUALIZACAO',
           false, NULL, NULL, NULL, %L)::jsonb$q$, t, emp, arm, sup, prods[2]));
    inv_x := (r2->>'inventario_id')::uuid;
    ok := r->>'codigo' = 'INVENTARIO_SOBREPOSTO' AND (r2->>'sucesso')::boolean;
    PERFORM qa._ie_sql(sup_auth, format($q$SELECT public.rpc_inventario_alterar_status(%L, 'CANCELAR', 'QA sobreposição')$q$, inv_x));
    v_casos := v_casos || jsonb_build_object('caso', 'Z5 · sobreposição por endereço × produto: P1 (na zona) recusado; P2 (fora da zona) aceito', 'ok', ok,
                                             'retorno', jsonb_build_array(r->>'codigo', r2->>'codigo'));
    IF NOT ok THEN v_falhas := v_falhas + 1; END IF;

    r := qa._ie_sql(sup_auth, format('SELECT public.rpc_inventario_encerrar_contagem(%L)', inv_z));
    r2 := qa._ie_sql(sup_auth, format($q$SELECT public.rpc_inventario_apuracao_decidir(%L, 'ACEITAR', 'QA zona conferida')$q$, inv_z));
    ok := r->>'codigo' = 'CONTAGEM_ENCERRADA' AND r->'dados'->>'finalizado' = 'false'
          AND (r2->>'sucesso')::boolean AND qa._ie_saldo(ends[1], prods[1]) = 8;
    r := qa._ie_sql(sup_auth, format($q$SELECT public.rpc_inventario_alterar_status(%L, 'FINALIZAR', 'QA fecha zona')$q$, inv_z));
    ok := ok AND (SELECT status::text FROM inventario WHERE id = inv_z) = 'FINALIZADO'
          AND (SELECT count(DISTINCT endereco_id) FROM inventario_endereco_item WHERE inventario_id = inv_z) <= 3
          AND NOT EXISTS (SELECT 1 FROM inventario_endereco_item WHERE inventario_id = inv_z AND endereco_id = ends[3]);
    v_casos := v_casos || jsonb_build_object('caso', 'Z6 · com diferença, encerrar fica em apuração; aceitar (10 → 8) e finalizar a zona; nada fora da zona entra', 'ok', ok,
                                             'retorno', jsonb_build_array(r->>'codigo', (SELECT total_itens FROM inventario WHERE id = inv_z)));
    IF NOT ok THEN v_falhas := v_falhas + 1; END IF;

    -- ======================= endereço =======================
    r := qa._ie_sql(sup_auth, format($q$SELECT public.fn_criar_inventario_v2(%L, %L, %L, %L, 'QA esc · vazio', 'ENDERECO', 'ATUALIZACAO',
           false, NULL, NULL, %L)::jsonb$q$, t, emp, arm, sup, ends[6]));
    r2 := qa._ie_sql(sup_auth, format($q$SELECT public.fn_criar_inventario_v2(%L, %L, %L, %L, 'QA esc · E3', 'ENDERECO', 'ATUALIZACAO',
           false, NULL, NULL, %L)::jsonb$q$, t, emp, arm, sup, ends[3]));
    inv_e := (r2->>'inventario_id')::uuid;
    ok := r->>'codigo' = 'SEM_ITENS_ELEGIVEIS' AND r2->>'proximo_passo' = 'PRONTO';
    r := qa._ie_sql(o1a, format('SELECT public.rpc_coletor_inventario_enderecos_a_contar(%L)', inv_e));
    ok := ok AND (r->'dados'->'totais'->>'total')::int = 1 AND r->'dados'->'enderecos'->0->>'endereco_id' = ends[3]::text;
    r := qa._ie_abrir(o1a, inv_e, cods[1]);
    ok := ok AND r->>'codigo' = 'ENDERECO_FORA_DO_ESCOPO';
    r := qa._ie_contar(o1a, inv_e, cods[3], ARRAY[eans[2]], ARRAY[7]);
    ok := ok AND r->'dados'->>'situacao' = 'CONCLUIDO' AND qa._ie_saldo(ends[3], prods[2]) = 7;
    r := qa._ie_sql(sup_auth, format('SELECT public.rpc_inventario_encerrar_contagem(%L)', inv_e));
    ok := ok AND r->>'codigo' = 'CONTAGEM_ENCERRADA' AND r->'dados'->>'finalizado' = 'true'
         AND (SELECT status::text FROM inventario WHERE id = inv_e) = 'FINALIZADO';
    r2 := qa._ie_sql(sup_auth, format($q$SELECT public.rpc_inventario_alterar_status(%L, 'FINALIZAR', 'QA fecha endereço')$q$, inv_e));
    ok := ok AND NOT (r2->>'sucesso')::boolean;
    v_casos := v_casos || jsonb_build_object('caso', 'E1 · por endereço: vazio recusado; lista = o endereço; outro endereço recusado; sem diferença, encerrar já finaliza', 'ok', ok,
                                             'retorno', jsonb_build_array(r->>'codigo', r2->>'codigo'));
    IF NOT ok THEN v_falhas := v_falhas + 1; END IF;

    -- ======================= rotativo =======================
    r := qa._ie_sql(sup_auth, format($q$SELECT public.fn_criar_inventario_v2(%L, %L, %L, %L, 'QA esc · rotativo', 'ROTATIVO', 'ATUALIZACAO',
           false, NULL, NULL, NULL, NULL, NULL, 'SAIDAS', NULL, 5, false, '2001-01-01', '2001-01-31')::jsonb$q$, t, emp, arm, sup));
    inv_r := (r->>'inventario_id')::uuid;
    r2 := qa._ie_sql(o1a, format('SELECT public.rpc_coletor_inventario_enderecos_a_contar(%L)', inv_r));
    ok := r->>'proximo_passo' = 'PRONTO' AND (SELECT modalidade_apuracao FROM inventario WHERE id = inv_r) = 'SALDO'
          AND (SELECT array_agg(produto_id) FROM inventario_escopo_produto WHERE inventario_id = inv_r) = ARRAY[prods[1]]
          AND (r2->'dados'->'totais'->>'total')::int = 2 AND r2->'dados'->'escopo'->>'rotulo' LIKE 'Saídas · %';
    v_casos := v_casos || jsonb_build_object('caso', 'R1 · rotativo por saídas nasce por endereço com os produtos congelados (só P1); lista = 2 endereços de P1', 'ok', ok,
                                             'retorno', jsonb_build_array(r, r2->'dados'->'escopo'->>'rotulo', r2->'dados'->'totais'));
    IF NOT ok THEN v_falhas := v_falhas + 1; END IF;

    r := qa._ie_abrir(o1a, inv_r, cods[2]);
    rod := (r->'dados'->>'rodada_id')::uuid;
    r2 := qa._ie_sql(o1a, format('SELECT public.rpc_coletor_inventario_endereco_resumo(%L)', rod));
    ok := jsonb_array_length(r2->'dados'->'esperados') = 1 AND r2->'dados'->'esperados'->0->>'produto_id' = prods[1]::text;
    r2 := qa._ie_parte(o1a, rod, eans[3], 4);
    ok := ok AND r2->>'codigo' = 'PRODUTO_FORA_DO_ESCOPO';
    r2 := qa._ie_parte(o1a, rod, eans[1], 5);
    r := qa._ie_fechar(o1a, rod);
    ok := ok AND r->'dados'->>'situacao' = 'CONCLUIDO' AND qa._ie_saldo(ends[2], prods[3]) = 4;
    v_casos := v_casos || jsonb_build_object('caso', 'R2 · rotativo: esperado no endereço só P1; P3 (sem saída) recusado e intocado', 'ok', ok,
                                             'retorno', r->>'mensagem');
    IF NOT ok THEN v_falhas := v_falhas + 1; END IF;

    r := qa._ie_abrir(o2a, inv_r, cods[5]);
    ok := (r->>'sucesso')::boolean AND (r->'dados'->>'fora_da_lista')::boolean;
    r := qa._ie_sql(sup_auth, format($q$SELECT public.fn_criar_inventario_v2(%L, %L, %L, %L, 'QA esc · G', 'GRUPO_PRODUTO', 'ATUALIZACAO',
           false, NULL, NULL, NULL, NULL, %L)::jsonb$q$, t, emp, arm, sup, g));
    ok := ok AND r->>'codigo' = 'INVENTARIO_SOBREPOSTO';
    v_casos := v_casos || jsonb_build_object('caso', 'R3 · rotativo aceita sobra fora da lista (com aviso) e bloqueia o grupo de P1 enquanto aberto', 'ok', ok,
                                             'retorno', r->>'codigo');
    IF NOT ok THEN v_falhas := v_falhas + 1; END IF;

    -- Saldo do escopo sem contar (E1 de P1): encerrar não finaliza; finalizar pede o motivo
    r := qa._ie_fechar(o2a, (SELECT id FROM inventario_endereco_rodada WHERE inventario_id = inv_r AND status = 'ABERTO' LIMIT 1));
    r := qa._ie_sql(sup_auth, format('SELECT public.rpc_inventario_encerrar_contagem(%L)', inv_r));
    r2 := qa._ie_sql(sup_auth, format($q$SELECT public.rpc_inventario_alterar_status(%L, 'FINALIZAR', NULL)$q$, inv_r));
    ok := r->>'codigo' = 'CONTAGEM_ENCERRADA' AND r->'dados'->>'finalizado' = 'false'
          AND (SELECT status::text FROM inventario WHERE id = inv_r) = 'EM_APURACAO' AND r2->>'codigo' = 'COBERTURA_INCOMPLETA';
    v_casos := v_casos || jsonb_build_object('caso', 'R4 · sem diferença mas com endereço do escopo sem contar: fica em apuração e finalizar pede o motivo', 'ok', ok,
                                             'retorno', jsonb_build_array(r->'dados', r2->>'codigo'));
    IF NOT ok THEN v_falhas := v_falhas + 1; END IF;

    -- ======================= isolamento =======================
    r := qa._ie_sql(uba, format('SELECT public.rpc_coletor_inventario_enderecos_a_contar(%L)', inv_r));
    ok := r->>'codigo' IN ('INVENTARIO_NAO_ENCONTRADO', 'SEM_PERMISSAO');
    v_casos := v_casos || jsonb_build_object('caso', 'I1 · outro cliente não vê a lista do rotativo', 'ok', ok, 'retorno', r->>'codigo');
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

REVOKE ALL ON FUNCTION qa.fn_teste_inventario_escopo_enderecos() FROM PUBLIC, anon, authenticated;
