-- Bateria de lote, validade e fabricação na apuração do inventário por endereço — SÓ QA. Tudo é desfeito no fim.
-- Uso: SELECT qa.fn_teste_inventario_controle();   → {ok, falhas, casos[]} (esperado: 0 falhas)
-- Depende dos ajudantes qa._ie_* de qa_teste_inventario_geral_enderecos.sql (rode aquele arquivo antes).
-- Massa: tenant corelogitrack, 3 produtos sem estoque (P1 controla VALIDADE, P2 só UNIDADE, P3 controla LOTE)
-- e 4 endereços livres:
--   E1 P1 10 (val. 01/01/2027, fab. 01/01/2026) · E2 P1 5 (mesma validade) · E3 P2 4 · E4 P3 6 (lote L1)
-- Toda chamada roda como usuário real (papel authenticated + request.jwt.claims).

CREATE OR REPLACE FUNCTION qa.fn_teste_inventario_controle()
RETURNS jsonb
LANGUAGE plpgsql
SET search_path TO 'public'
AS $function$
DECLARE
  v_casos jsonb := '[]'::jsonb;
  v_falhas int := 0;
  t uuid; emp uuid; arm uuid; sup uuid; sup_auth uuid; o1 uuid; o1a uuid; o2 uuid; o2a uuid;
  tb uuid; ub uuid; uba uuid; vperf uuid; vmod uuid; vperm uuid;
  prods uuid[]; ends uuid[]; cods numeric[]; eans text[];
  inv uuid; inv2 uuid; inv3 uuid; r jsonb; r2 jsonb; d jsonb; rod uuid; ok boolean; i int; n int;
  tk_velho uuid; tk_novo uuid; tk_e2 uuid; tk_p2 uuid; p1 jsonb;
  c_val date := DATE '2027-01-01'; c_fab date := DATE '2026-01-01';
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
           (array_agg(u.id ORDER BY u.login))[2], (array_agg(u.auth_user_id ORDER BY u.login))[2]
      INTO o1, o1a, o2, o2a
      FROM usuario u
     WHERE u.tenant_id = t AND u.empresa_id = emp AND u.auth_user_id IS NOT NULL AND u.ativo
       AND fn_usuario_tem_permissao(u.id, 'coletor.inventario', 'EXECUTE')
       AND NOT fn_usuario_tem_permissao(u.id, 'web.atividades.inventario.supervisao', 'EXECUTE');
    IF o2 IS NULL THEN RAISE EXCEPTION 'QA: precisa de 2 operadores só com o coletor na empresa'; END IF;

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
       ORDER BY e.codigo_endereco LIMIT 4) x;
    IF coalesce(array_length(prods, 1), 0) < 3 OR coalesce(array_length(ends, 1), 0) < 4 THEN
      RAISE EXCEPTION 'QA: massa insuficiente (3 produtos sem estoque, 4 endereços livres)';
    END IF;
    eans := ARRAY(SELECT (SELECT pe.ean FROM produto_embalagem pe
                           WHERE pe.produto_id = u.p AND pe.ativo AND pe.fator = 1 AND coalesce(pe.ean, '') <> '' ORDER BY pe.ean LIMIT 1)
                    FROM unnest(prods) WITH ORDINALITY AS u(p, o) ORDER BY u.o);

    UPDATE produto SET tipo_controle = 'VALIDADE', preco_custo = 2 WHERE id = prods[1];
    UPDATE produto SET tipo_controle = 'UNIDADE' WHERE id = prods[2];
    UPDATE produto SET tipo_controle = 'LOTE' WHERE id = prods[3];
    INSERT INTO estoque_geral (tenant_id, empresa_id, produto_id, endereco_id, quantidade_disponivel, quantidade_total,
                               lote, data_validade, data_fabricacao)
    VALUES (t, emp, prods[1], ends[1], 10, 10, '', c_val, c_fab),
           (t, emp, prods[1], ends[2], 5, 5, '', c_val, c_fab),
           (t, emp, prods[2], ends[3], 4, 4, '', DATE '1900-01-01', DATE '1900-01-01'),
           (t, emp, prods[3], ends[4], 6, 6, 'L1', DATE '2027-06-01', DATE '2026-06-01');
    UPDATE endereco SET situacao = 'OCUPADO' WHERE id = ANY (ends);

    -- Tenant B (isolamento)
    SELECT id INTO tb FROM tenant WHERE slug = 'qa-lms-alfa';
    SELECT u.id INTO ub FROM usuario u WHERE u.tenant_id = tb ORDER BY u.login LIMIT 1;
    uba := gen_random_uuid();
    UPDATE usuario SET auth_user_id = uba, ativo = true WHERE id = ub;
    INSERT INTO perfil (tenant_id, nome) VALUES (tb, 'QA isolamento inventário controle') RETURNING id INTO vperf;
    INSERT INTO usuario_perfil (tenant_id, usuario_id, perfil_id) VALUES (tb, ub, vperf);
    FOR i IN 1..2 LOOP
      INSERT INTO modulo (tenant_id, codigo, descricao, ambiente, ativo, menu_grupo)
      SELECT tb, m.codigo, m.descricao, m.ambiente, true, m.menu_grupo FROM modulo m
       WHERE m.tenant_id = t AND m.codigo = (ARRAY['web.atividades.inventario', 'web.atividades.inventario.supervisao'])[i]
      ON CONFLICT (tenant_id, codigo) DO NOTHING;
      SELECT id INTO vmod FROM modulo WHERE tenant_id = tb AND codigo = (ARRAY['web.atividades.inventario', 'web.atividades.inventario.supervisao'])[i];
      INSERT INTO permissao (tenant_id, modulo_id, acao) VALUES (tb, vmod, (ARRAY['READ', 'EXECUTE'])[i]::enum_acao_permissao)
      ON CONFLICT (tenant_id, modulo_id, acao) DO NOTHING;
      SELECT id INTO vperm FROM permissao WHERE tenant_id = tb AND modulo_id = vmod AND acao::text = (ARRAY['READ', 'EXECUTE'])[i];
      INSERT INTO perfil_permissao (tenant_id, perfil_id, permissao_id) VALUES (tb, vperf, vperm);
    END LOOP;

    r := qa._ie_sql(sup_auth, format($q$SELECT public.fn_criar_inventario_v2(%L, %L, %L, %L, 'QA controle · P1 validade', 'PRODUTO', 'ATUALIZACAO',
           false, NULL, NULL, NULL, %L)::jsonb$q$, t, emp, arm, sup, prods[1]));
    inv := (r->>'inventario_id')::uuid;
    r := qa._ie_sql(sup_auth, format($q$SELECT public.fn_criar_inventario_v2(%L, %L, %L, %L, 'QA controle · P2 unidade', 'PRODUTO', 'ATUALIZACAO',
           false, NULL, NULL, NULL, %L)::jsonb$q$, t, emp, arm, sup, prods[2]));
    inv2 := (r->>'inventario_id')::uuid;
    r := qa._ie_sql(sup_auth, format($q$SELECT public.fn_criar_inventario_v2(%L, %L, %L, %L, 'QA controle · P3 lote', 'PRODUTO', 'ATUALIZACAO',
           false, NULL, NULL, NULL, %L)::jsonb$q$, t, emp, arm, sup, prods[3]));
    inv3 := (r->>'inventario_id')::uuid;
    IF inv IS NULL OR inv2 IS NULL OR inv3 IS NULL THEN RAISE EXCEPTION 'QA: criação falhou %', r; END IF;

    -- ======================= coletor: campos obrigatórios =======================
    r := qa._ie_abrir(o1a, inv, cods[1]);
    rod := (r->'dados'->>'rodada_id')::uuid;
    r := qa._ie_sql(o1a, format('SELECT public.rpc_coletor_inventario_endereco_parte(%L::uuid, %L, 10, NULL, NULL, NULL, %L::uuid)', rod, eans[1], gen_random_uuid()));
    r2 := qa._ie_sql(o1a, format('SELECT public.rpc_coletor_inventario_endereco_parte(%L::uuid, %L, 10, NULL, %L::date, %L::date, %L::uuid)',
                                 rod, eans[1], DATE '2026-01-01', DATE '2027-05-01', gen_random_uuid()));
    ok := r->>'codigo' = 'CONTROLE_OBRIGATORIO' AND r2->>'codigo' = 'DATAS_INVALIDAS'
          AND NOT EXISTS (SELECT 1 FROM inventario_contagem_parte WHERE rodada_id = rod);
    v_casos := v_casos || jsonb_build_object('caso', '01 · validade: leitura sem datas e fabricação depois da validade são recusadas; nada é gravado', 'ok', ok,
                                             'retorno', jsonb_build_array(r->>'codigo', r2->>'codigo'));
    IF NOT ok THEN v_falhas := v_falhas + 1; END IF;

    -- 02 · mesma quantidade com outra validade: o motivo é a validade
    r := qa._ie_sql(o1a, format('SELECT public.rpc_coletor_inventario_endereco_parte(%L::uuid, %L, 10, NULL, %L::date, %L::date, %L::uuid)',
                                rod, eans[1], DATE '2027-05-01', c_fab, gen_random_uuid()));
    PERFORM qa._ie_fechar(o1a, rod);
    r := qa._ie_sql(sup_auth, format('SELECT public.rpc_inventario_apuracao_endereco(%L, %L)', inv, ends[1]));
    d := r->'dados';
    p1 := (SELECT x FROM jsonb_array_elements(d->'produtos') x WHERE x->>'sku' = (SELECT sku FROM produto WHERE id = prods[1]));
    ok := (r->>'sucesso')::boolean AND d->>'situacao' = 'EM_APURACAO'
          AND p1->'motivos' = '["VALIDADE"]'::jsonb AND (p1->>'diferenca')::numeric = 0
          AND (p1->>'saldo_sistema')::numeric = 10 AND (p1->>'contado')::numeric = 10 AND (p1->>'valor')::numeric = 0
          AND p1->'mudancas'->0->>'campo' = 'VALIDADE'
          AND p1->'mudancas'->0->'de' = '["2027-01-01"]'::jsonb AND p1->'mudancas'->0->'para' = '["2027-05-01"]'::jsonb
          AND jsonb_array_length(d->'itens') = 2
          AND (SELECT bool_and(x->>'fabricacao' = '2026-01-01' AND x->'hu' = 'null'::jsonb AND x->>'tipo_controle' = 'VALIDADE'
                               AND x->>'origem' = 'CONTAGEM') FROM jsonb_array_elements(d->'itens') x);
    v_casos := v_casos || jsonb_build_object('caso', '02 · contou 10 com outra validade: produto sem diferença de quantidade, motivo VALIDADE (01/01/2027 → 01/05/2027), itens com fabricação e sem HU interno', 'ok', ok,
                                             'retorno', p1);
    IF NOT ok THEN v_falhas := v_falhas + 1; END IF;

    -- 03 · diferença só de quantidade (mesma validade)
    r := qa._ie_abrir(o2a, inv, cods[2]);
    rod := (r->'dados'->>'rodada_id')::uuid;
    PERFORM qa._ie_sql(o2a, format('SELECT public.rpc_coletor_inventario_endereco_parte(%L::uuid, %L, 3, NULL, %L::date, %L::date, %L::uuid)',
                                   rod, eans[1], c_val, c_fab, gen_random_uuid()));
    PERFORM qa._ie_fechar(o2a, rod);
    r := qa._ie_sql(sup_auth, format('SELECT public.rpc_inventario_apuracao_endereco(%L, %L)', inv, ends[2]));
    p1 := r->'dados'->'produtos'->0;
    ok := p1->'motivos' = '["QUANTIDADE"]'::jsonb AND p1->'mudancas' = '[]'::jsonb AND (p1->>'diferenca')::numeric = -2
          AND (p1->>'valor')::numeric = -4;
    v_casos := v_casos || jsonb_build_object('caso', '03 · contou 3 de 5 com a mesma validade: motivo só QUANTIDADE, −2 e −R$ 4,00', 'ok', ok, 'retorno', p1);
    IF NOT ok THEN v_falhas := v_falhas + 1; END IF;

    -- 04 · fila do acompanhamento por produto
    r := qa._ie_sql(sup_auth, format('SELECT public.rpc_inventario_acompanhamento(%L)', inv));
    d := r->'dados'->'fila';
    ok := (d->>'total')::int = 2 AND (d->>'itens')::int = 2
          AND (SELECT bool_and(jsonb_array_length(e->'itens_lista') = 1 AND (e->>'itens')::int = 1) FROM jsonb_array_elements(d->'enderecos') e)
          AND EXISTS (SELECT 1 FROM jsonb_array_elements(d->'enderecos') e
                       WHERE e->>'endereco_id' = ends[1]::text AND e->'itens_lista'->0->'motivos' = '["VALIDADE"]'::jsonb
                         AND (e->>'valor')::numeric = 0);
    v_casos := v_casos || jsonb_build_object('caso', '04 · "Precisa de você": um produto por endereço, com o motivo; troca de validade vale R$ 0', 'ok', ok, 'retorno', d);
    IF NOT ok THEN v_falhas := v_falhas + 1; END IF;

    -- ======================= resolver o produto =======================
    r := qa._ie_sql(sup_auth, format('SELECT public.rpc_inventario_encerrar_contagem(%L)', inv));
    SELECT i.tarefa_id INTO tk_velho FROM inventario_endereco_item i WHERE i.inventario_id = inv AND i.endereco_id = ends[1] AND i.validade = c_val;
    SELECT i.tarefa_id INTO tk_novo FROM inventario_endereco_item i WHERE i.inventario_id = inv AND i.endereco_id = ends[1] AND i.validade = DATE '2027-05-01';
    SELECT i.tarefa_id INTO tk_e2 FROM inventario_endereco_item i WHERE i.inventario_id = inv AND i.endereco_id = ends[2];

    -- 05 · recusas
    r := qa._ie_sql(sup_auth, format('SELECT public.rpc_inventario_resolver_produto(%L, %L, %L, %L::jsonb, %L)', inv, ends[1], prods[1],
           jsonb_build_array(jsonb_build_object('tarefa_id', tk_velho, 'quantidade', 0), jsonb_build_object('tarefa_id', tk_novo, 'quantidade', 10)), 'ok'));
    ok := r->>'codigo' = 'MOTIVO_OBRIGATORIO';
    r := qa._ie_sql(sup_auth, format('SELECT public.rpc_inventario_resolver_produto(%L, %L, %L, %L::jsonb, %L)', inv, ends[1], prods[1],
           jsonb_build_array(jsonb_build_object('tarefa_id', tk_novo, 'quantidade', 10)), 'QA conferido'));
    ok := ok AND r->>'codigo' = 'LINHAS_INCOMPLETAS';
    r := qa._ie_sql(sup_auth, format('SELECT public.rpc_inventario_resolver_produto(%L, %L, %L, %L::jsonb, %L)', inv, ends[1], prods[1],
           jsonb_build_array(jsonb_build_object('tarefa_id', tk_velho, 'quantidade', 0), jsonb_build_object('tarefa_id', tk_novo, 'quantidade', 6),
                             jsonb_build_object('validade', '2027-08-01', 'quantidade', 4)), 'QA conferido'));
    ok := ok AND r->>'codigo' = 'CONTROLE_OBRIGATORIO';
    r := qa._ie_sql(sup_auth, format('SELECT public.rpc_inventario_resolver_produto(%L, %L, %L, %L::jsonb, %L)', inv, ends[1], prods[1],
           jsonb_build_array(jsonb_build_object('tarefa_id', tk_velho, 'quantidade', 0), jsonb_build_object('tarefa_id', tk_novo, 'quantidade', 6),
                             jsonb_build_object('validade', '2027-05-01', 'fabricacao', '2026-01-01', 'quantidade', 4)), 'QA conferido'));
    ok := ok AND r->>'codigo' = 'LINHA_DUPLICADA';
    r := qa._ie_sql(sup_auth, format('SELECT public.rpc_inventario_resolver_produto(%L, %L, %L, %L::jsonb, %L)', inv, ends[1], prods[1],
           jsonb_build_array(jsonb_build_object('tarefa_id', tk_velho, 'quantidade', 0), jsonb_build_object('tarefa_id', tk_e2, 'quantidade', 6)), 'QA conferido'));
    ok := ok AND r->>'codigo' = 'LINHA_INVALIDA';
    r := qa._ie_sql(o1a, format('SELECT public.rpc_inventario_resolver_produto(%L, %L, %L, %L::jsonb, %L)', inv, ends[1], prods[1],
           jsonb_build_array(jsonb_build_object('tarefa_id', tk_velho, 'quantidade', 0), jsonb_build_object('tarefa_id', tk_novo, 'quantidade', 10)), 'QA conferido'));
    ok := ok AND NOT coalesce((r->>'sucesso')::boolean, false)
          AND qa._ie_saldo(ends[1], prods[1]) = 10
          AND (SELECT count(*) FROM tarefa WHERE id IN (tk_velho, tk_novo) AND status = 'DIVERGENTE') = 2;
    v_casos := v_casos || jsonb_build_object('caso', '05 · resolver recusa: motivo curto, linha faltando, nova linha sem fabricação, validade já na lista, linha de outro endereço, operador sem supervisão; nada muda', 'ok', ok,
                                             'retorno', r->>'codigo');
    IF NOT ok THEN v_falhas := v_falhas + 1; END IF;

    -- 06 · outro cliente não resolve
    r := qa._ie_sql(uba, format('SELECT public.rpc_inventario_resolver_produto(%L, %L, %L, %L::jsonb, %L)', inv, ends[1], prods[1],
           jsonb_build_array(jsonb_build_object('tarefa_id', tk_velho, 'quantidade', 0), jsonb_build_object('tarefa_id', tk_novo, 'quantidade', 10)), 'QA conferido'));
    ok := NOT coalesce((r->>'sucesso')::boolean, false) AND qa._ie_saldo(ends[1], prods[1]) = 10;
    v_casos := v_casos || jsonb_build_object('caso', '06 · usuário de outro cliente não resolve', 'ok', ok, 'retorno', r->>'codigo');
    IF NOT ok THEN v_falhas := v_falhas + 1; END IF;

    -- 07 · resolve com uma validade nova: 0 na antiga, 6 na contada, 4 numa terceira
    r := qa._ie_sql(sup_auth, format('SELECT public.rpc_inventario_resolver_produto(%L, %L, %L, %L::jsonb, %L)', inv, ends[1], prods[1],
           jsonb_build_array(jsonb_build_object('tarefa_id', tk_velho, 'quantidade', 0), jsonb_build_object('tarefa_id', tk_novo, 'quantidade', 6),
                             jsonb_build_object('validade', '2027-08-01', 'fabricacao', '2026-02-01', 'quantidade', 4)), 'QA conferido no local'));
    ok := (r->>'sucesso')::boolean AND r->>'codigo' = 'PRODUTO_RESOLVIDO' AND (r->'dados'->>'linhas_novas')::int = 1
          AND NOT (r->'dados'->>'inventario_finalizado')::boolean
          AND r->>'mensagem' LIKE '%Estoque ajustado:%' AND r->>'mensagem' LIKE '%val. 01/08/2027%'
          AND (SELECT coalesce(sum(quantidade_total), 0) FROM estoque_geral WHERE endereco_id = ends[1] AND produto_id = prods[1] AND data_validade = c_val) = 0
          AND (SELECT coalesce(sum(quantidade_total), 0) FROM estoque_geral WHERE endereco_id = ends[1] AND produto_id = prods[1] AND data_validade = DATE '2027-05-01') = 6
          AND (SELECT coalesce(sum(quantidade_total), 0) FROM estoque_geral WHERE endereco_id = ends[1] AND produto_id = prods[1]
                AND data_validade = DATE '2027-08-01' AND data_fabricacao = DATE '2026-02-01') = 4
          AND qa._ie_saldo(ends[1], prods[1]) = 10
          AND EXISTS (SELECT 1 FROM inventario_endereco_item i JOIN tarefa tt ON tt.id = i.tarefa_id
                       WHERE i.inventario_id = inv AND i.endereco_id = ends[1] AND i.origem = 'SUPERVISOR'
                         AND i.validade = DATE '2027-08-01' AND tt.status = 'CONCLUIDA' AND tt.quantidade_executada4 = 4)
          AND qa._ie_sit(inv, ends[1]) = 'CONCLUIDO'
          AND (SELECT count(*) FROM inventario_evento ev WHERE ev.inventario_id = inv AND ev.evento = 'DIVERGENCIA_RESOLVIDA'
                AND ev.dados->>'resolucao' = 'PRODUTO' AND ev.usuario_id = sup) = 3;
    v_casos := v_casos || jsonb_build_object('caso', '07 · resolver o produto: 0 na validade antiga, 6 na contada e 4 numa validade nova; total 10, linha nova marcada SUPERVISOR, 3 eventos, endereço concluído', 'ok', ok,
                                             'retorno', r);
    IF NOT ok THEN v_falhas := v_falhas + 1; END IF;

    -- 08 · resolver o último produto finaliza o inventário
    r := qa._ie_sql(sup_auth, format('SELECT public.rpc_inventario_resolver_produto(%L, %L, %L, %L::jsonb, %L)', inv, ends[2], prods[1],
           jsonb_build_array(jsonb_build_object('tarefa_id', tk_e2, 'quantidade', 3)), 'QA conferido no local'));
    ok := (r->>'sucesso')::boolean AND (r->'dados'->>'inventario_finalizado')::boolean
          AND (SELECT status::text FROM inventario WHERE id = inv) = 'FINALIZADO' AND qa._ie_saldo(ends[2], prods[1]) = 3
          AND r->>'mensagem' LIKE '%−2 em fab. 01/01/2026 · val. 01/01/2027%';
    v_casos := v_casos || jsonb_build_object('caso', '08 · resolver o último produto com diferença finaliza o inventário (−2 na validade 01/01/2027)', 'ok', ok, 'retorno', r);
    IF NOT ok THEN v_falhas := v_falhas + 1; END IF;

    -- ======================= produto só por unidade =======================
    r := qa._ie_abrir(o1a, inv2, cods[3]);
    rod := (r->'dados'->>'rodada_id')::uuid;
    r := qa._ie_sql(o1a, format('SELECT public.rpc_coletor_inventario_endereco_parte(%L::uuid, %L, 3, %L, %L::date, %L::date, %L::uuid)',
                                rod, eans[2], 'LX', DATE '2027-01-01', DATE '2026-01-01', gen_random_uuid()));
    PERFORM qa._ie_fechar(o1a, rod);
    ok := (r->>'sucesso')::boolean
          AND EXISTS (SELECT 1 FROM inventario_contagem_parte WHERE rodada_id = rod AND lote = '' AND validade = DATE '1900-01-01' AND fabricacao = DATE '1900-01-01')
          AND (SELECT count(*) FROM inventario_endereco_item WHERE inventario_id = inv2 AND endereco_id = ends[3]) = 1;
    v_casos := v_casos || jsonb_build_object('caso', '09 · produto só por unidade: lote e datas enviados são ignorados; uma linha só (sem diferença falsa)', 'ok', ok, 'retorno', r->>'codigo');
    IF NOT ok THEN v_falhas := v_falhas + 1; END IF;

    SELECT i.tarefa_id INTO tk_p2 FROM inventario_endereco_item i WHERE i.inventario_id = inv2 AND i.endereco_id = ends[3];
    r := qa._ie_sql(sup_auth, format('SELECT public.rpc_inventario_resolver_produto(%L, %L, %L, %L::jsonb, %L)', inv2, ends[3], prods[2],
           jsonb_build_array(jsonb_build_object('tarefa_id', tk_p2, 'quantidade', 3), jsonb_build_object('validade', '2027-01-01', 'fabricacao', '2026-01-01', 'quantidade', 1)), 'QA conferido'));
    r2 := qa._ie_sql(sup_auth, format('SELECT public.rpc_inventario_resolver_produto(%L, %L, %L, %L::jsonb, %L)', inv2, ends[3], prods[2],
           jsonb_build_array(jsonb_build_object('tarefa_id', tk_p2, 'quantidade', 3)), 'QA conferido'));
    ok := r->>'codigo' = 'NOVA_LINHA_SEM_CONTROLE' AND (r2->>'sucesso')::boolean AND qa._ie_saldo(ends[3], prods[2]) = 3
          AND r2->>'mensagem' LIKE '%Estoque ajustado: −1.';
    v_casos := v_casos || jsonb_build_object('caso', '10 · produto só por unidade: linha nova recusada; só a quantidade resolve (4 → 3)', 'ok', ok,
                                             'retorno', jsonb_build_array(r->>'codigo', r2->>'mensagem'));
    IF NOT ok THEN v_falhas := v_falhas + 1; END IF;

    -- ======================= produto por lote =======================
    r := qa._ie_abrir(o1a, inv3, cods[4]);
    rod := (r->'dados'->>'rodada_id')::uuid;
    r := qa._ie_sql(o1a, format('SELECT public.rpc_coletor_inventario_endereco_parte(%L::uuid, %L, 6, NULL, %L::date, %L::date, %L::uuid)',
                                rod, eans[3], DATE '2027-06-01', DATE '2026-06-01', gen_random_uuid()));
    r2 := qa._ie_sql(o1a, format('SELECT public.rpc_coletor_inventario_endereco_parte(%L::uuid, %L, 6, %L, %L::date, %L::date, %L::uuid)',
                                 rod, eans[3], 'L2', DATE '2027-06-01', DATE '2026-06-01', gen_random_uuid()));
    PERFORM qa._ie_fechar(o1a, rod);
    d := qa._ie_sql(sup_auth, format('SELECT public.rpc_inventario_apuracao_endereco(%L, %L)', inv3, ends[4]))->'dados'->'produtos'->0;
    ok := r->>'codigo' = 'CONTROLE_OBRIGATORIO' AND (r2->>'sucesso')::boolean
          AND d->'motivos' = '["LOTE"]'::jsonb AND d->'mudancas'->0->'de' = '["L1"]'::jsonb AND d->'mudancas'->0->'para' = '["L2"]'::jsonb;
    v_casos := v_casos || jsonb_build_object('caso', '11 · lote: leitura sem lote recusada; contar 6 do lote L2 onde o sistema tem L1 mostra motivo LOTE (L1 → L2)', 'ok', ok,
                                             'retorno', d);
    IF NOT ok THEN v_falhas := v_falhas + 1; END IF;

    -- 12 · acesso
    ok := NOT has_function_privilege('anon', 'public.rpc_inventario_resolver_produto(uuid,uuid,uuid,jsonb,text)', 'EXECUTE')
          AND has_function_privilege('authenticated', 'public.rpc_inventario_resolver_produto(uuid,uuid,uuid,jsonb,text)', 'EXECUTE')
          AND NOT has_function_privilege('authenticated', 'public._fn_inv_end_resumo_produtos(uuid,uuid,uuid,boolean)', 'EXECUTE');
    v_casos := v_casos || jsonb_build_object('caso', '12 · resolver fechado para anon e aberto para usuário logado; resumo interno fechado', 'ok', ok);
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
