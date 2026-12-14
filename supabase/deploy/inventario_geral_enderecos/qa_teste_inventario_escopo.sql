-- Bateria do inventário por endereço com escopo (produto, grupo e subgrupo) — SÓ QA. Tudo é desfeito no fim.
-- Uso: SELECT qa.fn_teste_inventario_escopo();   → {ok, falhas, casos[]} (esperado: 0 falhas)
-- Depende dos ajudantes qa._ie_* de qa_teste_inventario_geral_enderecos.sql (aplique aquele antes).
-- Massa: tenant corelogitrack; um grupo e um subgrupo de teste, 3 produtos sem estoque e 6 endereços
-- livres no armazém com mais endereços livres (os inventários de atualização já abertos nele saem
-- do armazém só durante a bateria). Toda chamada roda com o papel authenticated e a sessão de um
-- usuário real (request.jwt.claims).
--   E1 P1 10 · E2 P1 5 + P3 4 · E3 P2 7 · E4 picking de P1 sem saldo (não entra na lista) · E5 vazio (sobra fora do lugar) · E6 vazio
--   P1 e P2 no grupo G; só P1 no subgrupo S; P3 fora do grupo.

CREATE SCHEMA IF NOT EXISTS qa;

CREATE OR REPLACE FUNCTION qa.fn_teste_inventario_escopo()
RETURNS jsonb
LANGUAGE plpgsql
SET search_path TO 'public'
AS $function$
DECLARE
  v_casos jsonb := '[]'::jsonb;
  v_falhas int := 0;
  t uuid; emp uuid; arm uuid; sup uuid; sup_auth uuid; o1 uuid; o1a uuid; o2 uuid; o2a uuid;
  tb uuid; ub uuid; uba uuid;
  g uuid; sg uuid; prods uuid[]; ends uuid[]; cods numeric[]; eans text[];
  inv uuid; inv_g uuid; inv_s uuid; inv_x uuid;
  r jsonb; r2 jsonb; rod uuid; ok boolean; n int; tk uuid;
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
    INSERT INTO picking_produto (tenant_id, empresa_id, armazem_id, produto_id, endereco_id, tipo_picking, est_minimo, est_maximo)
    VALUES (t, emp, arm, prods[1], ends[4], 'FRACIONADO', 0, 10);

    SELECT id INTO tb FROM tenant WHERE slug = 'qa-lms-alfa';
    SELECT u.id INTO ub FROM usuario u WHERE u.tenant_id = tb ORDER BY u.login LIMIT 1;
    uba := gen_random_uuid();
    UPDATE usuario SET auth_user_id = uba, ativo = true WHERE id = ub;

    -- ======================= criação por produto =======================
    r := qa._ie_sql(sup_auth, format($q$SELECT public.fn_criar_inventario_v2(%L, %L, %L, %L, 'QA escopo · P1', 'PRODUTO', 'ATUALIZACAO',
           false, NULL, NULL, NULL, %L)::jsonb$q$, t, emp, arm, sup, prods[1]));
    inv := (r->>'inventario_id')::uuid;
    ok := r->>'proximo_passo' = 'PRONTO' AND r->>'modalidade_apuracao' = 'SALDO'
          AND (SELECT status::text = 'EM_CONTAGEM' AND modalidade_apuracao = 'SALDO' AND tolerancia_pct = 0 AND tolerancia_unidades = 0
                      AND NOT permite_mesmo_operador_recontagem FROM inventario WHERE id = inv)
          AND NOT EXISTS (SELECT 1 FROM tarefa WHERE id_documento_origem = inv);
    v_casos := v_casos || jsonb_build_object('caso', '01 · por produto nasce por endereço: contagem × saldo, tolerância 0, outro operador reconta, em contagem, sem tarefas', 'ok', ok, 'retorno', r);
    IF NOT ok THEN v_falhas := v_falhas + 1; END IF;

    r := qa._ie_sql(sup_auth, format($q$SELECT public.rpc_inventario_preview_escopo(%L, 'PRODUTO', %L)$q$, arm, prods[1]));
    ok := (r->'dados'->>'enderecos')::int = 2 AND (r->'dados'->>'enderecos_com_saldo')::int = 2
          AND (r->'dados'->>'enderecos_picking')::int = 0 AND (r->'dados'->>'skus_escopo')::int = 1;
    v_casos := v_casos || jsonb_build_object('caso', '02 · prévia: 2 endereços (só com saldo; picking sem saldo não entra), 1 produto', 'ok', ok, 'retorno', r->'dados');
    IF NOT ok THEN v_falhas := v_falhas + 1; END IF;

    r := qa._ie_sql(o1a, format('SELECT public.rpc_coletor_inventario_enderecos_a_contar(%L)', inv));
    r2 := qa._ie_sql(o1a, format('SELECT public.rpc_coletor_inventario_cards(ARRAY[%L]::uuid[])', inv));
    ok := (r->'dados'->'totais'->>'total')::int = 2 AND (r->'dados'->'totais'->>'a_contar')::int = 2
          AND NOT EXISTS (SELECT 1 FROM jsonb_array_elements(r->'dados'->'enderecos') x WHERE x->>'endereco_id' = ends[4]::text)
          AND NOT (r->'dados'->'enderecos'->0->>'fora_da_lista')::boolean
          AND r->'dados'->'escopo'->>'rotulo' LIKE '%' || (SELECT sku FROM produto WHERE id = prods[1]) || '%'
          AND (r2->'dados'->0->>'enderecos_sugeridos')::int = 2
          AND r2->'dados'->0->>'escopo' = r->'dados'->'escopo'->>'rotulo'
          AND NOT EXISTS (SELECT 1 FROM jsonb_array_elements(r->'dados'->'enderecos') x WHERE x ? 'saldo');
    v_casos := v_casos || jsonb_build_object('caso', '03 · coletor: lista de endereços a contar (2, sem o picking sem saldo, sem quantidade) e card com escopo e total de endereços', 'ok', ok,
                                             'retorno', r->'dados'->'totais');
    IF NOT ok THEN v_falhas := v_falhas + 1; END IF;

    -- ======================= contagem com escopo =======================
    r := qa._ie_abrir(o1a, inv, cods[2]);
    rod := (r->'dados'->>'rodada_id')::uuid;
    r2 := qa._ie_parte(o1a, rod, eans[3], 4);
    ok := r2->>'codigo' = 'PRODUTO_FORA_DO_ESCOPO' AND NOT EXISTS (SELECT 1 FROM inventario_contagem_parte WHERE rodada_id = rod);
    r2 := qa._ie_parte(o1a, rod, eans[1], 5);
    r := qa._ie_fechar(o1a, rod);
    ok := ok AND r->'dados'->>'situacao' = 'CONCLUIDO' AND qa._ie_saldo(ends[2], prods[1]) = 5 AND qa._ie_saldo(ends[2], prods[3]) = 4
          AND NOT EXISTS (SELECT 1 FROM inventario_endereco_item WHERE inventario_id = inv AND produto_id = prods[3])
          AND (SELECT situacao::text FROM endereco WHERE id = ends[2]) = 'OCUPADO';
    v_casos := v_casos || jsonb_build_object('caso', '04 · endereço com outro produto: leitura fora do escopo recusada; fechar não zera o produto de fora (P3 continua 4)', 'ok', ok,
                                             'retorno', r->>'mensagem');
    IF NOT ok THEN v_falhas := v_falhas + 1; END IF;

    r := qa._ie_contar(o1a, inv, cods[1], ARRAY[eans[1]], ARRAY[8]);
    ok := r->'dados'->>'situacao' = 'EM_APURACAO' AND qa._ie_saldo(ends[1], prods[1]) = 10;
    v_casos := v_casos || jsonb_build_object('caso', '05 · diferença (10 → 8) vai para o supervisor, estoque igual', 'ok', ok, 'retorno', r->>'mensagem');
    IF NOT ok THEN v_falhas := v_falhas + 1; END IF;

    r := qa._ie_abrir(o2a, inv, cods[5]);
    rod := (r->'dados'->>'rodada_id')::uuid;
    ok := (r->>'sucesso')::boolean AND (r->'dados'->>'fora_da_lista')::boolean AND r->>'mensagem' LIKE '%fora da lista%';
    r2 := qa._ie_parte(o2a, rod, eans[1], 3);
    r2 := qa._ie_fechar(o2a, rod);
    r := qa._ie_sql(o1a, format('SELECT public.rpc_coletor_inventario_enderecos_a_contar(%L)', inv));
    ok := ok AND (r->'dados'->'totais'->>'fora_da_lista')::int = 1 AND (r->'dados'->'totais'->>'total')::int = 2;
    r := qa._ie_sql(sup_auth, format($q$SELECT public.rpc_inventario_apuracao_decidir(%L, 'ACEITAR', 'QA sobra conferida', ARRAY[%L]::uuid[])$q$, inv, ends[5]));
    ok := ok AND r2->'dados'->>'situacao' = 'EM_APURACAO' AND (r->>'sucesso')::boolean AND qa._ie_saldo(ends[5], prods[1]) = 3;
    v_casos := v_casos || jsonb_build_object('caso', '06 · sobra fora do lugar: endereço fora da lista abre com aviso e aparece marcado na lista; 3 un achadas entram no estoque ao aceitar', 'ok', ok,
                                             'retorno', r->'dados'->'totais');
    IF NOT ok THEN v_falhas := v_falhas + 1; END IF;

    r := qa._ie_sql(o1a, format('SELECT public.rpc_coletor_inventario_enderecos_situacao(%L)', inv));
    r2 := to_jsonb(public._fn_inventario_cobertura_geral(t, inv));
    ok := r->'dados'->'inventario'->'escopo'->>'tipo' = 'PRODUTO' AND r->'dados'->>'modo' = 'ENDERECO'
          AND (r2->>'pares_com_saldo')::int = 3 AND (r2->>'pares_nao_visitados')::int = 0;
    v_casos := v_casos || jsonb_build_object('caso', '07 · situação do coletor traz o escopo; "saldo não contado" só olha o produto do inventário', 'ok', ok,
                                             'retorno', jsonb_build_array(r2->>'pares_com_saldo', r2->>'pares_nao_visitados'));
    IF NOT ok THEN v_falhas := v_falhas + 1; END IF;

    -- ======================= sobreposição =======================
    r := qa._ie_sql(sup_auth, format($q$SELECT public.fn_criar_inventario_v2(%L, %L, %L, %L, 'QA escopo · P1 de novo', 'PRODUTO', 'ATUALIZACAO',
           false, NULL, NULL, NULL, %L)::jsonb$q$, t, emp, arm, sup, prods[1]));
    r2 := qa._ie_sql(sup_auth, format($q$SELECT public.fn_criar_inventario_v2(%L, %L, %L, %L, 'QA escopo · grupo', 'GRUPO_PRODUTO', 'ATUALIZACAO',
           false, NULL, NULL, NULL, NULL, %L)::jsonb$q$, t, emp, arm, sup, g));
    ok := r->>'codigo' = 'INVENTARIO_SOBREPOSTO' AND r2->>'codigo' = 'INVENTARIO_SOBREPOSTO';
    r := qa._ie_sql(sup_auth, format($q$SELECT public.fn_criar_inventario_v2(%L, %L, %L, %L, 'QA escopo · P3', 'PRODUTO', 'ATUALIZACAO',
           false, NULL, NULL, NULL, %L)::jsonb$q$, t, emp, arm, sup, prods[3]));
    inv_x := (r->>'inventario_id')::uuid;
    ok := ok AND (r->>'sucesso')::boolean;
    r := qa._ie_sql(sup_auth, format($q$SELECT public.rpc_inventario_alterar_status(%L, 'CANCELAR', 'QA só testando sobreposição')$q$, inv_x));
    ok := ok AND (r->>'sucesso')::boolean;
    v_casos := v_casos || jsonb_build_object('caso', '08 · sobreposição por produto: outro inventário de P1 e o grupo de P1 são recusados; P3 (sem produto em comum) é aceito', 'ok', ok);
    IF NOT ok THEN v_falhas := v_falhas + 1; END IF;

    -- ======================= convivência com o fluxo por tarefa =======================
    SELECT tarefa_id INTO tk FROM inventario_endereco_item WHERE inventario_id = inv AND endereco_id = ends[1];
    r := qa._ie_sql(o1a, format($q$SELECT jsonb_build_object('n', (SELECT count(*) FROM public.fn_inventario_buscar_tarefas(%L, %L, %L, %L, 1)))$q$, t, emp, o1, inv));
    r2 := qa._ie_sql(o1a, format($q$SELECT public.fn_inventario_registrar_contagem(%L, %L, %L, 1, 8, NULL, NULL, NULL, NULL, NULL, gen_random_uuid())$q$, t, tk, o1));
    ok := (r->>'n')::int = 0 AND NOT (r2->>'sucesso')::boolean
          AND r2->>'codigo' IN ('CONTAGEM_POR_ENDERECO', 'TAREFA_JA_CONCLUIDA')
          AND (SELECT count(*) FROM tarefa_execucao WHERE tarefa_id = tk) = 1;
    v_casos := v_casos || jsonb_build_object('caso', '09 · o fluxo por tarefa não entrega nem conta item de inventário por endereço', 'ok', ok,
                                             'retorno', jsonb_build_array(r->'n', r2->>'codigo'));
    IF NOT ok THEN v_falhas := v_falhas + 1; END IF;

    -- ======================= encerrar e finalizar =======================
    r := qa._ie_sql(sup_auth, format('SELECT public.rpc_inventario_encerrar_contagem(%L)', inv));
    r2 := qa._ie_sql(sup_auth, format($q$SELECT public.rpc_inventario_apuracao_decidir(%L, 'ACEITAR', 'QA conferido')$q$, inv));
    -- aceitar a última diferença finaliza sozinho (nada mais pendente na apuração)
    ok := r->>'codigo' = 'CONTAGEM_ENCERRADA' AND (r2->>'sucesso')::boolean AND qa._ie_saldo(ends[1], prods[1]) = 8
          AND (r2->'dados'->>'inventario_finalizado')::boolean
          AND (SELECT status::text FROM inventario WHERE id = inv) = 'FINALIZADO'
          AND (SELECT total_itens FROM inventario WHERE id = inv) = 3;
    v_casos := v_casos || jsonb_build_object('caso', '10 · encerrar e aceitar (10 → 8): finaliza sozinho com 3 itens, só do produto do inventário', 'ok', ok,
                                             'retorno', jsonb_build_array(r2->>'codigo', r2->'dados'->>'inventario_finalizado', (SELECT total_itens FROM inventario WHERE id = inv)));
    IF NOT ok THEN v_falhas := v_falhas + 1; END IF;

    -- ======================= grupo (auditoria) =======================
    r := qa._ie_sql(sup_auth, format($q$SELECT public.fn_criar_inventario_v2(%L, %L, %L, %L, 'QA escopo · grupo', 'GRUPO_PRODUTO', 'AUDITORIA',
           false, NULL, NULL, NULL, NULL, %L)::jsonb$q$, t, emp, arm, sup, g));
    inv_g := (r->>'inventario_id')::uuid;
    r := qa._ie_sql(o1a, format('SELECT public.rpc_coletor_inventario_enderecos_a_contar(%L)', inv_g));
    ok := (r->'dados'->'totais'->>'total')::int = 4 AND r->'dados'->'escopo'->>'rotulo' = 'QA grupo escopo';
    r := qa._ie_contar(o1a, inv_g, cods[3], ARRAY[eans[2]], ARRAY[6]);
    r2 := qa._ie_sql(sup_auth, format($q$SELECT public.rpc_inventario_apuracao_decidir(%L, 'ACEITAR', 'QA auditoria')$q$, inv_g));
    ok := ok AND r->'dados'->>'situacao' = 'EM_APURACAO' AND (r2->>'sucesso')::boolean AND qa._ie_saldo(ends[3], prods[2]) = 7
          AND qa._ie_sit(inv_g, ends[3]) = 'CONCLUIDO';
    r := qa._ie_abrir(o2a, inv_g, cods[2]);
    r2 := qa._ie_parte(o2a, (r->'dados'->>'rodada_id')::uuid, eans[3], 1);
    ok := ok AND r2->>'codigo' = 'PRODUTO_FORA_DO_ESCOPO';
    PERFORM qa._ie_sql(sup_auth, format($q$SELECT public.rpc_inventario_alterar_status(%L, 'ENCERRAR', 'QA fim do grupo')$q$, inv_g));
    v_casos := v_casos || jsonb_build_object('caso', '11 · por grupo (auditoria): 4 endereços com saldo (com o achado), P2 contado 6 e aceito sem mexer no estoque (7); P3 fora do grupo recusado', 'ok', ok);
    IF NOT ok THEN v_falhas := v_falhas + 1; END IF;

    -- ======================= subgrupo =======================
    r := qa._ie_sql(sup_auth, format($q$SELECT public.fn_criar_inventario_v2(%L, %L, %L, %L, 'QA escopo · sub', 'SUBGRUPO_PRODUTO', 'ATUALIZACAO')::jsonb$q$,
           t, emp, arm, sup));
    r2 := qa._ie_sql(sup_auth, format($q$SELECT public.fn_criar_inventario_v2(%L, %L, %L, %L, 'QA escopo · sub', 'SUBGRUPO_PRODUTO', 'ATUALIZACAO',
           p_subgrupo_produto_id => %L)::jsonb$q$, t, emp, arm, sup, sg));
    inv_s := (r2->>'inventario_id')::uuid;
    ok := r->>'codigo' = 'ESCOPO_SUBGRUPO_OBRIGATORIO' AND (r2->>'sucesso')::boolean
          AND (SELECT subgrupo_produto_id = sg AND modalidade_apuracao = 'SALDO' FROM inventario WHERE id = inv_s);
    r := qa._ie_sql(o1a, format('SELECT public.rpc_coletor_inventario_enderecos_a_contar(%L)', inv_s));
    ok := ok AND (r->'dados'->'totais'->>'total')::int = 3 AND r->'dados'->'escopo'->>'rotulo' = 'QA grupo escopo › QA subgrupo escopo';
    r := qa._ie_abrir(o1a, inv_s, cods[3]);
    r2 := qa._ie_parte(o1a, (r->'dados'->>'rodada_id')::uuid, eans[2], 7);
    ok := ok AND (r->'dados'->>'fora_da_lista')::boolean AND r2->>'codigo' = 'PRODUTO_FORA_DO_ESCOPO';
    v_casos := v_casos || jsonb_build_object('caso', '12 · por subgrupo: exige o subgrupo; lista de 3 endereços com saldo de P1; P2 (mesmo grupo, outro subgrupo) recusado', 'ok', ok,
                                             'retorno', jsonb_build_array(r->>'mensagem', r2->>'codigo'));
    IF NOT ok THEN v_falhas := v_falhas + 1; END IF;

    -- Produto sem saldo no WMS (só picking mapeado) não vira endereço nem produto a contar
    r := qa._ie_abrir(o2a, inv_s, cods[4]);
    r2 := qa._ie_sql(o2a, format('SELECT public.rpc_coletor_inventario_endereco_resumo(%L)', (r->'dados'->>'rodada_id')::uuid));
    ok := (r->>'sucesso')::boolean AND (r->'dados'->>'fora_da_lista')::boolean
          AND jsonb_array_length(coalesce(r2->'dados'->'esperados', '[]'::jsonb)) = 0;
    v_casos := v_casos || jsonb_build_object('caso', '12b · picking mapeado sem saldo: endereço fora da lista e nenhum produto esperado nele', 'ok', ok,
                                             'retorno', jsonb_build_array(r->>'codigo', r2->'dados'->'esperados'));
    IF NOT ok THEN v_falhas := v_falhas + 1; END IF;

    -- ======================= permissão e isolamento =======================
    r := qa._ie_sql(uba, format('SELECT public.rpc_coletor_inventario_enderecos_a_contar(%L)', inv_s));
    r2 := qa._ie_sql(uba, format($q$SELECT public.rpc_inventario_preview_escopo(%L, 'PRODUTO', %L)$q$, arm, prods[1]));
    ok := r->>'codigo' IN ('INVENTARIO_NAO_ENCONTRADO', 'SEM_PERMISSAO') AND r2->>'codigo' IN ('ARMAZEM_INVALIDO', 'SEM_PERMISSAO');
    v_casos := v_casos || jsonb_build_object('caso', '13 · outro cliente não vê a lista nem a prévia', 'ok', ok,
                                             'retorno', jsonb_build_array(r->>'codigo', r2->>'codigo'));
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

REVOKE ALL ON FUNCTION qa.fn_teste_inventario_escopo() FROM PUBLIC, anon, authenticated;
