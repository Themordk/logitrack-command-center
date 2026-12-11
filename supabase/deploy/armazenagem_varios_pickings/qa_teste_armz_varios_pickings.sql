-- Bateria da release armazenagem_varios_pickings — SÓ QA. Tudo é desfeito no fim.
-- Uso: SELECT qa.fn_teste_armz_varios_pickings();   → {ok, falhas, casos[]}
--
-- Massa (criada e desfeita dentro da bateria, tenant corelogitrack, armazém com endereço de cancelamento):
--   produtos inventados QA-VP-1 (vários pickings), QA-VP-2 (picking fixo), QA-VP-3 (outro produto),
--   QA-VP-6 (picking fixo com FRACIONADO inativo), QA-VP-7 (não usa picking);
--   endereços de picking livres e vazios do armazém; pulmão do armazém desligado (sem pulmão utilizável);
--   regra do armazém sem mistura de SKU; tarefas de cancelamento geradas pelo próprio gatilho do estoque.
-- As chamadas das RPCs da tela (destino, finalizar_*) rodam como o usuário do coletor (role authenticated
-- com JWT simulado); arranjos e conferências rodam como dono.

CREATE SCHEMA IF NOT EXISTS qa;

CREATE OR REPLACE FUNCTION qa.fn_teste_armz_varios_pickings()
RETURNS jsonb
LANGUAGE plpgsql
SET search_path TO 'public'
AS $function$
DECLARE
  v_res jsonb := '[]'::jsonb;
  t uuid; outro_t uuid; emp uuid; arm uuid; canc uuid; ua uuid; ua_auth uuid;
  p1 uuid; p2 uuid; p3 uuid; p6 uuid; p7 uuid;
  e uuid[]; pulmoes uuid[];
  tk1 uuid; tk2 uuid;
  ta_e uuid; mov_e uuid; prod_e uuid; lote_e text; val_e date; fab_e date; exec_e numeric;
  r jsonb; n numeric; ok boolean; txt text;
BEGIN
  BEGIN
    -- ===================== Arranjo (dono) =====================
    SELECT id INTO t FROM tenant WHERE slug = 'corelogitrack';
    SELECT id INTO outro_t FROM tenant WHERE id <> t ORDER BY slug LIMIT 1;
    SELECT ac.armazem_id, ac.endereco_cancelamento_id INTO arm, canc
      FROM armazem_config ac
     WHERE ac.tenant_id = t AND ac.endereco_cancelamento_id IS NOT NULL AND ac.ativo
     LIMIT 1;
    IF arm IS NULL THEN RAISE EXCEPTION 'QA: sem armazém com endereço de cancelamento'; END IF;
    SELECT a.empresa_id INTO emp FROM armazem a WHERE a.id = arm;

    SELECT u.id, u.auth_user_id INTO ua, ua_auth FROM usuario u
     WHERE u.tenant_id = t AND u.auth_user_id IS NOT NULL
       AND fn_usuario_tem_permissao(u.id, 'coletor.armazenagem', 'EXECUTE')
     ORDER BY u.login LIMIT 1;
    IF ua IS NULL THEN RAISE EXCEPTION 'QA: sem usuário com permissão de armazenagem no coletor'; END IF;

    UPDATE armazem_config SET gerar_tarefa_retirada = true WHERE tenant_id = t AND armazem_id = arm;
    UPDATE regra_armazenagem SET permite_mistura_sku = false WHERE tenant_id = t AND armazem_id = arm;
    SELECT array_agg(p.id) INTO pulmoes FROM endereco p JOIN setor s ON s.id = p.setor_id
     WHERE p.tenant_id = t AND p.armazem_id = arm AND p.tipo_endereco = 'PULMAO' AND p.ativo AND s.tipo = 'PULMAO';
    UPDATE endereco SET ativo = false WHERE id = ANY (COALESCE(pulmoes, ARRAY[]::uuid[]));

    SELECT array_agg(x.id ORDER BY x.descricao) INTO e FROM (
      SELECT en.id, en.descricao FROM endereco en
       WHERE en.tenant_id = t AND en.armazem_id = arm AND en.tipo_endereco = 'PICKING'
         AND en.ativo AND en.situacao = 'LIVRE' AND en.id <> canc
         AND NOT EXISTS (SELECT 1 FROM estoque_geral eg WHERE eg.endereco_id = en.id AND eg.quantidade_total <> 0)
         AND NOT EXISTS (SELECT 1 FROM picking_produto pp WHERE pp.endereco_id = en.id)
       ORDER BY en.descricao LIMIT 12) x;
    IF COALESCE(array_length(e, 1), 0) < 12 THEN RAISE EXCEPTION 'QA: faltam endereços de picking livres'; END IF;
    -- e[1] A: picking mapeado de P1 (acima do máximo) · e[2] B: picking novo de P1 · e[3] C: picking de P3
    -- e[4] D: saldo de P3 sem mapeamento · e[5] F: picking de P2 · e[6] G: saldo de P1 sem mapeamento
    -- e[7] H: P1 com mapeamento inativo · e[8] X: P6 FRACIONADO inativo · e[9..10] livres · e[11..12] entrada

    INSERT INTO produto (tenant_id, empresa_id, parceiro_id, sku, descricao, referencia, tipo_controle, tipo_separacao,
                         usa_picking, varios_pickings, ativo)
    SELECT b.tenant_id, b.empresa_id, b.parceiro_id, 'QA-VP-' || v.n, 'Produto QA vários pickings ' || v.n, 'QA-VP',
           'UNIDADE', b.tipo_separacao, v.usa, v.varios, true
      FROM (SELECT * FROM produto WHERE tenant_id = t AND empresa_id = emp LIMIT 1) b,
           (VALUES (1, true, true), (2, true, false), (3, true, false), (6, true, false), (7, false, false)) v(n, usa, varios);
    SELECT id INTO p1 FROM produto WHERE tenant_id = t AND sku = 'QA-VP-1';
    SELECT id INTO p2 FROM produto WHERE tenant_id = t AND sku = 'QA-VP-2';
    SELECT id INTO p3 FROM produto WHERE tenant_id = t AND sku = 'QA-VP-3';
    SELECT id INTO p6 FROM produto WHERE tenant_id = t AND sku = 'QA-VP-6';
    SELECT id INTO p7 FROM produto WHERE tenant_id = t AND sku = 'QA-VP-7';

    INSERT INTO picking_produto (tenant_id, empresa_id, armazem_id, produto_id, endereco_id, tipo_picking, est_minimo, est_maximo, ativo)
    VALUES (t, emp, arm, p1, e[1], 'FRACIONADO', 1, 8, true),
           (t, emp, arm, p2, e[5], 'FRACIONADO', 1, 8, true),
           (t, emp, arm, p3, e[3], 'FRACIONADO', 1, 50, true),
           (t, emp, arm, p1, e[7], 'MASTER', 1, 50, false),
           (t, emp, arm, p6, e[8], 'FRACIONADO', 1, 50, false);

    INSERT INTO estoque_geral (tenant_id, empresa_id, produto_id, endereco_id, quantidade_disponivel, quantidade_total)
    VALUES (t, emp, p1, e[1], 233, 233), (t, emp, p2, e[5], 8, 8), (t, emp, p3, e[4], 4, 4),
           (t, emp, p1, e[6], 3, 3), (t, emp, p1, canc, 8, 8), (t, emp, p2, canc, 5, 5);

    SELECT x.tarefa_id INTO tk1 FROM tarefa_armz_cancelamento x WHERE x.produto_id = p1 AND x.ativo;
    SELECT x.tarefa_id INTO tk2 FROM tarefa_armz_cancelamento x WHERE x.produto_id = p2 AND x.ativo;
    IF tk1 IS NULL OR tk2 IS NULL THEN RAISE EXCEPTION 'QA: o gatilho não gerou as tarefas de cancelamento'; END IF;

    PERFORM set_config('request.jwt.claims', json_build_object('sub', ua_auth, 'role', 'authenticated')::text, true);

    -- ===================== Painel "Para onde vai" =====================
    SET LOCAL ROLE authenticated;
    r := rpc_coletor_armazenagem_destino(t, emp, arm, p1, tk1, NULL);
    RESET ROLE;
    v_res := v_res || jsonb_build_object('caso', 'D01 vários pickings, picking acima do máximo, sem pulmão: OUTRO_PICKING com 8 UN',
      'ok', r->'recomendacao'->>'destino' = 'OUTRO_PICKING'
        AND (r->'recomendacao'->>'quantidade_outro_picking')::numeric = 8
        AND (r->'recomendacao'->>'quantidade_sem_destino')::numeric = 0
        AND (r->'produto'->>'permite_outro_picking')::boolean,
      'retorno', r->'recomendacao');

    ok := EXISTS (SELECT 1 FROM jsonb_array_elements(r->'pickings') x
                   WHERE (x->>'endereco_id')::uuid = e[6] AND x->>'status' = 'NAO_MAPEADO' AND NOT (x->>'mapeado')::boolean)
      AND EXISTS (SELECT 1 FROM jsonb_array_elements(r->'pickings') x
                   WHERE (x->>'endereco_id')::uuid = e[1] AND (x->>'mapeado')::boolean
                     AND x->>'tipo_picking' = 'FRACIONADO' AND x->>'status' = 'ACIMA_MAXIMO')
      AND NOT EXISTS (SELECT 1 FROM jsonb_array_elements(r->'pickings') x WHERE (x->>'endereco_id')::uuid = canc);
    v_res := v_res || jsonb_build_object('caso', 'D02 lista o picking mapeado e o endereço com saldo não mapeado (sem o de cancelamento)', 'ok', ok);

    SET LOCAL ROLE authenticated;
    r := rpc_coletor_armazenagem_destino(t, emp, arm, p2, tk2, NULL);
    RESET ROLE;
    v_res := v_res || jsonb_build_object('caso', 'D03 picking fixo sem espaço e sem pulmão continua SEM_DESTINO',
      'ok', r->'recomendacao'->>'destino' = 'SEM_DESTINO'
        AND NOT (r->'produto'->>'permite_outro_picking')::boolean
        AND NOT EXISTS (SELECT 1 FROM jsonb_array_elements(r->'pickings') x WHERE x->>'status' = 'NAO_MAPEADO'),
      'retorno', r->'recomendacao'->>'destino');

    IF COALESCE(array_length(pulmoes, 1), 0) > 0 THEN
      UPDATE endereco SET ativo = true WHERE id = ANY (pulmoes);
      SET LOCAL ROLE authenticated;
      r := rpc_coletor_armazenagem_destino(t, emp, arm, p1, tk1, NULL);
      RESET ROLE;
      UPDATE endereco SET ativo = false WHERE id = ANY (pulmoes);
      v_res := v_res || jsonb_build_object('caso', 'D04 com pulmão a recomendação continua PULMAO',
        'ok', r->'recomendacao'->>'destino' = 'PULMAO' AND (r->'recomendacao'->>'quantidade_outro_picking')::numeric = 0,
        'retorno', r->'recomendacao'->>'destino');
    ELSE
      v_res := v_res || jsonb_build_object('caso', 'D04 com pulmão (armazém sem pulmão no QA)', 'ok', false);
    END IF;

    UPDATE picking_produto SET est_maximo = 235 WHERE produto_id = p1 AND endereco_id = e[1];
    SET LOCAL ROLE authenticated;
    r := rpc_coletor_armazenagem_destino(t, emp, arm, p1, tk1, NULL);
    RESET ROLE;
    UPDATE picking_produto SET est_maximo = 8 WHERE produto_id = p1 AND endereco_id = e[1];
    v_res := v_res || jsonb_build_object('caso', 'D05 espaço só para parte: 2 no picking e 6 para outro picking, nada sem destino',
      'ok', r->'recomendacao'->>'destino' = 'PICKING'
        AND (r->'recomendacao'->>'endereco_id')::uuid = e[1]
        AND (r->'recomendacao'->>'quantidade_picking')::numeric = 2
        AND (r->'recomendacao'->>'quantidade_outro_picking')::numeric = 6
        AND (r->'recomendacao'->>'quantidade_sem_destino')::numeric = 0,
      'retorno', r->'recomendacao');

    -- ===================== Armazenar cancelamento =====================
    SET LOCAL ROLE authenticated;
    r := finalizar_armazenagem_cancelamento(t, tk1, ua, 8, e[2]);
    RESET ROLE;
    v_res := v_res || jsonb_build_object('caso', 'F01 endereço novo sem mín/máx: PICKING_NAO_CADASTRADO adicional, 3 tipos, 1 picking existente',
      'ok', r->>'codigo' = 'PICKING_NAO_CADASTRADO' AND (r->'dados'->>'adicional')::boolean
        AND jsonb_array_length(r->'dados'->'tipos_disponiveis') = 3
        AND jsonb_array_length(r->'dados'->'pickings_existentes') = 1,
      'retorno', r->>'codigo');

    SET LOCAL ROLE authenticated;
    r := finalizar_armazenagem_cancelamento(t, tk1, ua, 8, e[2], 'FRACIONADO', 1, 5);
    RESET ROLE;
    v_res := v_res || jsonb_build_object('caso', 'F02 máximo informado menor que a quantidade: CAPACIDADE_EXCEDIDA e nada cadastrado',
      'ok', r->>'codigo' = 'CAPACIDADE_EXCEDIDA' AND (r->'dados'->>'picking_novo')::boolean
        AND (r->'dados'->>'cabe_mais')::numeric = 5
        AND NOT EXISTS (SELECT 1 FROM picking_produto WHERE produto_id = p1 AND endereco_id = e[2]),
      'retorno', r->>'codigo');

    SET LOCAL ROLE authenticated;
    r := finalizar_armazenagem_cancelamento(t, tk1, ua, 8, e[2], 'FRACIONADO', 5, 2);
    RESET ROLE;
    v_res := v_res || jsonb_build_object('caso', 'F03 mínimo maior que o máximo: PICKING_PARAMETROS_INVALIDOS',
      'ok', r->>'codigo' = 'PICKING_PARAMETROS_INVALIDOS', 'retorno', r->>'codigo');

    SET LOCAL ROLE authenticated;
    r := finalizar_armazenagem_cancelamento(t, tk1, ua, 8, e[3], 'FRACIONADO', 1, 50);
    RESET ROLE;
    v_res := v_res || jsonb_build_object('caso', 'F04 endereço que é picking de outro produto (sem mistura): PICKING_ENDERECO_OUTRO_PRODUTO',
      'ok', r->>'codigo' = 'PICKING_ENDERECO_OUTRO_PRODUTO', 'retorno', r->>'codigo');

    SET LOCAL ROLE authenticated;
    r := finalizar_armazenagem_cancelamento(t, tk1, ua, 8, e[4], 'FRACIONADO', 1, 50);
    RESET ROLE;
    v_res := v_res || jsonb_build_object('caso', 'F05 endereço com saldo de outro produto (sem mistura): ENDERECO_COM_OUTRO_PRODUTO',
      'ok', r->>'codigo' = 'ENDERECO_COM_OUTRO_PRODUTO', 'retorno', r->>'codigo');

    SET LOCAL ROLE authenticated;
    r := finalizar_armazenagem_cancelamento(t, tk1, ua, 5, e[2], 'FRACIONADO', 1, 10);
    RESET ROLE;
    ok := (r->>'sucesso')::boolean AND (r->>'picking_registrado')::boolean
      AND EXISTS (SELECT 1 FROM picking_produto pp WHERE pp.produto_id = p1 AND pp.endereco_id = e[2] AND pp.ativo
                    AND pp.tipo_picking = 'FRACIONADO' AND pp.picking_adicional AND pp.est_minimo = 1 AND pp.est_maximo = 10)
      AND (SELECT sum(quantidade_disponivel) FROM estoque_geral WHERE produto_id = p1 AND endereco_id = e[2]) = 5
      AND (SELECT sum(quantidade_disponivel) FROM estoque_geral WHERE produto_id = p1 AND endereco_id = canc) = 3
      AND (SELECT quantidade_executada FROM tarefa WHERE id = tk1) = 5;
    v_res := v_res || jsonb_build_object('caso', 'F06 com tipo/mín/máx: cadastra 2º FRACIONADO (adicional) e move 5 UN do cancelamento',
      'ok', ok, 'retorno', r);

    SET LOCAL ROLE authenticated;
    r := finalizar_armazenagem_cancelamento(t, tk1, ua, 3, e[2]);
    RESET ROLE;
    ok := (r->>'sucesso')::boolean AND NOT (r->>'picking_registrado')::boolean
      AND (SELECT sum(quantidade_disponivel) FROM estoque_geral WHERE produto_id = p1 AND endereco_id = e[2]) = 8
      AND (SELECT status::text FROM tarefa WHERE id = tk1) = 'CONCLUIDA'
      AND (SELECT count(*) FROM picking_produto WHERE produto_id = p1 AND endereco_id = e[2]) = 1;
    v_res := v_res || jsonb_build_object('caso', 'F07 segunda armazenagem no picking novo usa o mapeamento e conclui a tarefa',
      'ok', ok, 'retorno', r);

    SET LOCAL ROLE authenticated;
    r := finalizar_armazenagem_cancelamento(t, tk2, ua, 5, e[2]);
    RESET ROLE;
    v_res := v_res || jsonb_build_object('caso', 'F08 picking fixo em outro endereço continua PICKING_ENDERECO_DIVERGENTE',
      'ok', r->>'codigo' = 'PICKING_ENDERECO_DIVERGENTE', 'retorno', r->>'codigo');

    SET LOCAL ROLE authenticated;
    r := finalizar_armazenagem_cancelamento(t, tk2, ua, 99, e[2]);
    RESET ROLE;
    v_res := v_res || jsonb_build_object('caso', 'F09 quantidade é validada antes do picking (QUANTIDADE_EXCEDIDA)',
      'ok', r->>'codigo' = 'QUANTIDADE_EXCEDIDA', 'retorno', r->>'codigo');

    -- ===================== Regra de picking (função interna) =====================
    r := _fn_armz_destino_picking(t, emp, arm, p6, e[9], 1, 'FRACIONADO', 1, 10);
    v_res := v_res || jsonb_build_object('caso', 'H01 picking fixo não repete tipo (mesmo inativo): PICKING_TIPO_JA_MAPEADO',
      'ok', r->>'codigo' = 'PICKING_TIPO_JA_MAPEADO'
        AND NOT (r->'dados'->'tipos_disponiveis') ? 'FRACIONADO', 'retorno', r);

    r := _fn_armz_destino_picking(t, emp, arm, p6, e[9], 1, 'MASTER', 1, 10);
    v_res := v_res || jsonb_build_object('caso', 'H02 picking fixo com tipo livre cadastra o principal (não adicional)',
      'ok', (r->>'sucesso')::boolean AND (r->>'picking_registrado')::boolean AND NOT (r->>'picking_adicional')::boolean
        AND EXISTS (SELECT 1 FROM picking_produto WHERE produto_id = p6 AND endereco_id = e[9] AND ativo AND NOT picking_adicional),
      'retorno', r);

    r := _fn_armz_destino_picking(t, emp, arm, p1, e[7], 1, 'FRACIONADO', 2, 20);
    v_res := v_res || jsonb_build_object('caso', 'H03 mapeamento inativo no endereço é reativado (sem duplicar)',
      'ok', (r->>'sucesso')::boolean
        AND (SELECT count(*) FROM picking_produto WHERE produto_id = p1 AND endereco_id = e[7]) = 1
        AND EXISTS (SELECT 1 FROM picking_produto WHERE produto_id = p1 AND endereco_id = e[7] AND ativo
                      AND tipo_picking = 'FRACIONADO' AND picking_adicional AND est_minimo = 2 AND est_maximo = 20),
      'retorno', r);

    r := _fn_armz_destino_picking(t, emp, arm, p7, e[10], 1);
    v_res := v_res || jsonb_build_object('caso', 'H04 produto sem picking em endereço de picking: PICKING_FIXO_INVALIDO (como antes)',
      'ok', r->>'codigo' = 'PICKING_FIXO_INVALIDO', 'retorno', r->>'codigo');

    r := _fn_armz_destino_picking(t, emp, arm, p1, e[1], 1);
    v_res := v_res || jsonb_build_object('caso', 'H05 picking mapeado cheio: CAPACIDADE_EXCEDIDA com cabe_mais 0 (como antes)',
      'ok', r->>'codigo' = 'CAPACIDADE_EXCEDIDA' AND (r->'dados'->>'cabe_mais')::numeric = 0
        AND NOT (r->'dados' ? 'picking_novo'), 'retorno', r->>'codigo');

    BEGIN
      INSERT INTO picking_produto (tenant_id, empresa_id, armazem_id, produto_id, endereco_id, tipo_picking, est_minimo, est_maximo, ativo)
      VALUES (t, emp, arm, p2, e[10], 'FRACIONADO', 1, 8, true);
      ok := false;
    EXCEPTION WHEN unique_violation THEN ok := true;
    END;
    v_res := v_res || jsonb_build_object('caso', 'H06 trava de 1 principal por tipo continua no cadastro comum', 'ok', ok);

    -- ===================== Armazenagem de entrada =====================
    SELECT ta.id, me.id, ta.produto_id, ta.quantidade_requerida - COALESCE(ta.quantidade_executada, 0)
      INTO ta_e, mov_e, prod_e, n
      FROM tarefa ta
      JOIN tipo_tarefa tt ON tt.id = ta.tipo_tarefa_id AND tt.codigo = 'ENTR-ARMZ'
      JOIN movimento_entrada_item mei ON mei.id = ta.id_documento_origem
      JOIN movimento_entrada me ON me.id = mei.movimento_entrada_id
     WHERE ta.tenant_id = t AND me.armazem_id = arm AND ta.status IN ('CRIADA', 'EM_ANDAMENTO')
       AND ta.quantidade_requerida - COALESCE(ta.quantidade_executada, 0) >= 3
       AND NOT EXISTS (SELECT 1 FROM tarefa tc2 JOIN tarefa_execucao te2 ON te2.tarefa_id = tc2.id
                        JOIN hu_item hi2 ON hi2.tarefa_execucao_id = te2.id
                        WHERE tc2.id_documento_origem = ta.id_documento_origem)
     ORDER BY ta.id LIMIT 1;

    IF ta_e IS NULL THEN
      v_res := v_res || jsonb_build_object('caso', 'E01-E03 entrada (sem tarefa de armazenagem pendente no QA)', 'ok', false);
    ELSE
      UPDATE produto SET usa_picking = true, varios_pickings = true WHERE id = prod_e;
      IF NOT EXISTS (SELECT 1 FROM picking_produto WHERE produto_id = prod_e AND armazem_id = arm AND ativo) THEN
        INSERT INTO picking_produto (tenant_id, empresa_id, armazem_id, produto_id, endereco_id, tipo_picking, est_minimo, est_maximo, ativo, picking_adicional)
        VALUES (t, emp, arm, prod_e, e[11], 'FRACIONADO', 1, 1000, true,
                EXISTS (SELECT 1 FROM picking_produto WHERE produto_id = prod_e AND armazem_id = arm AND tipo_picking = 'FRACIONADO' AND NOT picking_adicional));
      END IF;
      lote_e := 'QA-VP';
      val_e  := CASE WHEN (SELECT tipo_controle::text FROM produto WHERE id = prod_e) = 'VALIDADE' THEN current_date + 3650 ELSE DATE '1900-01-01' END;
      fab_e  := DATE '1900-01-01';
      SELECT COALESCE(quantidade_executada, 0) INTO exec_e FROM tarefa WHERE id = ta_e;

      SET LOCAL ROLE authenticated;
      r := finalizar_armazenagem(t, ta_e, mov_e, ua, n + 1000, e[12], lote_e, val_e, fab_e, NULL, 'FRACIONADO', 1, 5000);
      RESET ROLE;
      v_res := v_res || jsonb_build_object('caso', 'E01 entrada: quantidade acima da tarefa é recusada antes de cadastrar picking',
        'ok', r->>'codigo' = 'QUANTIDADE_EXCEDIDA'
          AND NOT EXISTS (SELECT 1 FROM picking_produto WHERE produto_id = prod_e AND endereco_id = e[12]),
        'retorno', r->>'codigo');

      SET LOCAL ROLE authenticated;
      r := finalizar_armazenagem(t, ta_e, mov_e, ua, 1, e[12], lote_e, val_e, fab_e, NULL, NULL, NULL, NULL);
      RESET ROLE;
      v_res := v_res || jsonb_build_object('caso', 'E02 entrada: endereço novo pede tipo/mín/máx (PICKING_NAO_CADASTRADO adicional)',
        'ok', r->>'codigo' = 'PICKING_NAO_CADASTRADO' AND (r->'dados'->>'adicional')::boolean, 'retorno', r->>'codigo');

      SET LOCAL ROLE authenticated;
      r := finalizar_armazenagem(t, ta_e, mov_e, ua, 1, e[12], lote_e, val_e, fab_e, NULL, 'FRACIONADO', 1, 10);
      RESET ROLE;
      v_res := v_res || jsonb_build_object('caso', 'E03 entrada: cadastra o picking novo e armazena',
        'ok', (r->>'sucesso')::boolean AND (r->>'picking_registrado')::boolean
          AND EXISTS (SELECT 1 FROM picking_produto WHERE produto_id = prod_e AND endereco_id = e[12] AND ativo AND est_maximo = 10)
          AND (SELECT quantidade_executada FROM tarefa WHERE id = ta_e) = exec_e + 1,
        'retorno', r);
    END IF;

    -- ===================== Segurança =====================
    ok := NOT has_function_privilege('authenticated', 'public._fn_armz_destino_picking(uuid,uuid,uuid,uuid,uuid,numeric,enum_tipo_picking,numeric,numeric)', 'execute')
      AND NOT has_function_privilege('anon', 'public._fn_armz_destino_picking(uuid,uuid,uuid,uuid,uuid,numeric,enum_tipo_picking,numeric,numeric)', 'execute')
      AND has_function_privilege('authenticated', 'public.finalizar_armazenagem_cancelamento(uuid,uuid,uuid,numeric,uuid,enum_tipo_picking,numeric,numeric)', 'execute')
      AND has_function_privilege('authenticated', 'public.finalizar_armazenagem(uuid,uuid,uuid,uuid,numeric,uuid,text,date,date,uuid,enum_tipo_picking,numeric,numeric)', 'execute')
      AND has_function_privilege('authenticated', 'public.rpc_coletor_armazenagem_destino(uuid,uuid,uuid,uuid,uuid,numeric)', 'execute')
      AND NOT has_function_privilege('anon', 'public.finalizar_armazenagem_cancelamento(uuid,uuid,uuid,numeric,uuid,enum_tipo_picking,numeric,numeric)', 'execute')
      AND NOT has_function_privilege('anon', 'public.rpc_coletor_armazenagem_destino(uuid,uuid,uuid,uuid,uuid,numeric)', 'execute')
      AND NOT has_function_privilege('authenticated', 'public.finalizar_armazenagem_bkp_20261210(uuid,uuid,uuid,uuid,numeric,uuid,text,date,date,uuid,enum_tipo_picking,numeric,numeric)', 'execute')
      AND NOT has_function_privilege('authenticated', 'public.finalizar_armazenagem_cancelamento_bkp_20261210(uuid,uuid,uuid,numeric,uuid,enum_tipo_picking,numeric,numeric)', 'execute')
      AND NOT has_function_privilege('authenticated', 'public.rpc_coletor_armazenagem_destino_bkp_20261210(uuid,uuid,uuid,uuid,uuid,numeric)', 'execute');
    v_res := v_res || jsonb_build_object('caso', 'S01 permissões: função interna e cópias _bkp fora da API; as 3 RPCs só para authenticated', 'ok', ok);

    BEGIN
      SET LOCAL ROLE authenticated;
      r := rpc_coletor_armazenagem_destino(outro_t, emp, arm, p1, NULL, NULL);
      RESET ROLE;
      ok := false; txt := 'aceitou';
    EXCEPTION WHEN OTHERS THEN
      ok := true; txt := SQLERRM;
    END;
    RESET ROLE;
    v_res := v_res || jsonb_build_object('caso', 'S02 outro tenant é recusado no painel de destino', 'ok', ok, 'retorno', txt);

    BEGIN
      SET LOCAL ROLE authenticated;
      r := finalizar_armazenagem_cancelamento(outro_t, tk2, ua, 1, e[2]);
      RESET ROLE;
      ok := false; txt := 'aceitou';
    EXCEPTION WHEN OTHERS THEN
      ok := true; txt := SQLERRM;
    END;
    RESET ROLE;
    v_res := v_res || jsonb_build_object('caso', 'S03 outro tenant é recusado ao armazenar cancelamento', 'ok', ok, 'retorno', txt);

    RAISE EXCEPTION 'QA_DESFAZER';
  EXCEPTION WHEN OTHERS THEN
    IF SQLERRM <> 'QA_DESFAZER' THEN
      v_res := v_res || jsonb_build_object('caso', 'erro inesperado', 'ok', false, 'erro', SQLERRM);
    END IF;
  END;
  RESET ROLE;
  PERFORM set_config('request.jwt.claims', '', true);
  RETURN jsonb_build_object(
    'ok', NOT EXISTS (SELECT 1 FROM jsonb_array_elements(v_res) x WHERE NOT (x->>'ok')::boolean),
    'falhas', (SELECT count(*) FROM jsonb_array_elements(v_res) x WHERE NOT (x->>'ok')::boolean),
    'casos', v_res);
END;
$function$;

REVOKE ALL ON FUNCTION qa.fn_teste_armz_varios_pickings() FROM PUBLIC, anon, authenticated;
