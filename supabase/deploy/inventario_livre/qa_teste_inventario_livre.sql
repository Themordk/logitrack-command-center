-- QA ONLY · nunca aplicar em produção.
-- Bateria do inventário livre. Cada caso roda como usuário autenticado (qa._abast_como) e é desfeito no fim.
-- Depende de qa._abast_como e qa._abast_conceder (qa_teste_abastecimento_hu.sql).
CREATE SCHEMA IF NOT EXISTS qa;

-- Cenário: endereço de picking novo no Armazem 01 do tenant corelogitrack, com produtos novos e EAN próprio.
-- p_saldos: quantidades iniciais por produto (0 = sem saldo no endereço). p_lote: produtos com controle de lote.
CREATE OR REPLACE FUNCTION qa._livre_fixture(p_saldos numeric[], p_lote boolean DEFAULT false, p_situacao text DEFAULT 'OCUPADO')
RETURNS jsonb
LANGUAGE plpgsql
SET search_path TO 'public'
AS $function$
DECLARE
  v_arm uuid := '156a8a02-683a-420c-9bf2-b647a1ee486d'; v_t uuid; v_emp uuid; bk record; v_sfx text := substr(md5(random()::text), 1, 6);
  v_end uuid; v_cod numeric := 990000000 + floor(random() * 9000000); v_prods jsonb := '[]'::jsonb; v_p uuid; i integer;
  v_val date := CASE WHEN p_lote THEN current_date + 200 ELSE DATE '1900-01-01' END;
  v_fab date := CASE WHEN p_lote THEN current_date - 10 ELSE DATE '1900-01-01' END;
BEGIN
  SELECT tenant_id, empresa_id INTO v_t, v_emp FROM armazem WHERE id = v_arm;
  SELECT * INTO bk FROM endereco WHERE id = (SELECT endereco_id FROM picking_produto WHERE armazem_id = v_arm AND ativo LIMIT 1);
  INSERT INTO endereco SELECT (jsonb_populate_record(NULL::endereco, to_jsonb(bk) || jsonb_build_object('id', gen_random_uuid(),
    'rua', 980 + (random() * 15)::int, 'predio', 1, 'nivel', 1, 'apto', (random() * 900)::int, 'descricao', 'QA-LV-' || v_sfx,
    'codigo_endereco', v_cod, 'situacao', p_situacao, 'capacidade_unidades', NULL, 'ativo', true))).* RETURNING id INTO v_end;

  FOR i IN 1 .. coalesce(array_length(p_saldos, 1), 0) LOOP
    INSERT INTO produto SELECT (jsonb_populate_record(NULL::produto, to_jsonb(p) || jsonb_build_object('id', gen_random_uuid(),
      'sku', 'QA-LV-' || v_sfx || '-' || i, 'referencia', 'QA-LV-' || v_sfx || '-' || i, 'codigo_erp', NULL, 'fator_caixa', 1, 'peso_variavel', false,
      'tipo_controle', CASE WHEN p_lote THEN 'LOTE' ELSE 'UNIDADE' END, 'ativo', true))).*
      FROM produto p WHERE p.tenant_id = v_t AND p.sku = '5050328' LIMIT 1
    RETURNING id INTO v_p;
    INSERT INTO produto_embalagem (tenant_id, empresa_id, produto_id, ean, fator, embalagem, ativo)
    VALUES (v_t, v_emp, v_p, '7899' || v_sfx || lpad(i::text, 3, '0'), 1, 'UN', true);
    IF p_saldos[i] > 0 THEN
      INSERT INTO estoque_geral (tenant_id, empresa_id, produto_id, endereco_id, hu_id, lote, data_validade, data_fabricacao,
        quantidade_disponivel, quantidade_bloqueada, quantidade_total)
      VALUES (v_t, v_emp, v_p, v_end, hu_padrao(), CASE WHEN p_lote THEN 'L1' ELSE '' END, v_val, v_fab, p_saldos[i], 0, p_saldos[i]);
    END IF;
    v_prods := v_prods || jsonb_build_object('id', v_p, 'ean', '7899' || v_sfx || lpad(i::text, 3, '0'));
  END LOOP;
  RETURN jsonb_build_object('tenant', v_t, 'empresa', v_emp, 'armazem', v_arm, 'endereco', v_end, 'codigo', v_cod,
                            'desc', 'QA-LV-' || v_sfx, 'produtos', v_prods, 'validade', v_val, 'fabricacao', v_fab);
END $function$;

-- Saldo total de um produto no endereço (todas as linhas) ou de um lote
CREATE OR REPLACE FUNCTION qa._livre_saldo(p_produto uuid, p_endereco uuid, p_lote text DEFAULT NULL)
RETURNS numeric
LANGUAGE sql
SET search_path TO 'public'
AS $function$
  SELECT coalesce(sum(quantidade_total), 0) FROM estoque_geral
   WHERE produto_id = p_produto AND endereco_id = p_endereco AND (p_lote IS NULL OR lote = p_lote);
$function$;
GRANT EXECUTE ON FUNCTION qa._livre_saldo(uuid, uuid, text) TO authenticated;

-- Cria um inventário livre como o usuário corrente (chamada igual à da tela)
CREATE OR REPLACE FUNCTION qa._livre_criar(p_f jsonb, p_exec text, p_usuario uuid)
RETURNS json
LANGUAGE sql
SET search_path TO 'public'
AS $function$
  SELECT fn_criar_inventario_v2(p_tenant_id => (p_f->>'tenant')::uuid, p_empresa_id => (p_f->>'empresa')::uuid,
    p_armazem_id => (p_f->>'armazem')::uuid, p_usuario_id => p_usuario, p_descricao => 'QA livre',
    p_tipo_inventario => 'LIVRE'::enum_tipo_inventario, p_tipo_execucao => p_exec::enum_execucao_inventario,
    p_bloquear_movimentacao => false, p_data_planejada => current_date);
$function$;
GRANT EXECUTE ON FUNCTION qa._livre_criar(jsonb, text, uuid) TO authenticated;

CREATE OR REPLACE FUNCTION qa.fn_teste_inventario_livre()
RETURNS jsonb
LANGUAGE plpgsql
SET search_path TO 'public'
AS $function$
DECLARE
  v_casos jsonb := '[]'::jsonb; v_falhas integer := 0; v_nome text; v_ok boolean; v_det jsonb;
  ADM uuid := '7c937c97-e340-4598-a676-62f31f359a42'; OPE uuid := 'e03fe221-c0fc-4316-b2ee-d0a86a30df27';  -- JOSE PEREIRA, mesma empresa, sem acesso total
  U_ADM uuid; U_OPE uuid;
  f jsonb; f2 jsonb; c json; inv uuid; inv2 uuid; a jsonb; p jsonb; x jsonb; rod uuid; pA uuid; pB uuid; pC uuid; pD uuid;
  t0 timestamptz; v_ms numeric; v_n integer; v_end2 uuid;
BEGIN
  SELECT id INTO U_ADM FROM usuario WHERE auth_user_id = ADM;
  SELECT id INTO U_OPE FROM usuario WHERE auth_user_id = OPE;

  -- 1 ───────── Criação: permissão própria, contagem única, já em contagem
  v_nome := '01 · criar: quem tem a permissão cria (contagem única, em contagem); operador sem permissão é recusado';
  v_det := NULL;
  BEGIN
    f := qa._livre_fixture(ARRAY[8]::numeric[]);
    PERFORM qa._abast_como(OPE);
    c := qa._livre_criar(f, 'ATUALIZACAO', U_OPE);
    PERFORM qa._abast_como(ADM);
    x := qa._livre_criar(f, 'ATUALIZACAO', U_ADM)::jsonb;
    inv := (x->>'inventario_id')::uuid;
    PERFORM qa._abast_como(NULL);
    v_det := jsonb_build_object('operador', c, 'adm', x,
      'inv', (SELECT jsonb_build_object('status', status, 'modalidade', modalidade_apuracao, 'bloquear', bloquear_movimentacao)
                FROM inventario WHERE id = inv));
    v_ok := c::jsonb->>'codigo' = 'SEM_PERMISSAO_INVENTARIO_LIVRE' AND (x->>'sucesso')::boolean
        AND v_det->'inv'->>'status' = 'EM_CONTAGEM' AND v_det->'inv'->>'modalidade' = 'UNICA'
        AND NOT (v_det->'inv'->>'bloquear')::boolean;
    RAISE EXCEPTION 'QA_DESFAZER';
  EXCEPTION WHEN OTHERS THEN
    IF SQLERRM <> 'QA_DESFAZER' THEN v_ok := false; v_det := jsonb_build_object('erro', SQLERRM); END IF;
  END;
  v_casos := v_casos || jsonb_build_object('caso', v_nome, 'ok', v_ok, 'det', v_det);
  IF NOT v_ok THEN v_falhas := v_falhas + 1; END IF;

  -- 2 ───────── A regra: lido para mais, lido para menos, não lido intacto, produto novo cria saldo
  v_nome := '02 · fechar: A 8→10, B 5→2, C 3 não lido fica 3, D sem saldo lido 4 cria 4; endereço não bloqueia';
  v_det := NULL;
  BEGIN
    f := qa._livre_fixture(ARRAY[8, 5, 3, 0]::numeric[]);
    pA := (f->'produtos'->0->>'id')::uuid; pB := (f->'produtos'->1->>'id')::uuid;
    pC := (f->'produtos'->2->>'id')::uuid; pD := (f->'produtos'->3->>'id')::uuid;
    PERFORM qa._abast_como(ADM);
    inv := (qa._livre_criar(f, 'ATUALIZACAO', U_ADM)::jsonb->>'inventario_id')::uuid;
    a := rpc_coletor_inventario_endereco_abrir(inv, (f->>'codigo')::numeric, gen_random_uuid());
    rod := (a->'dados'->>'rodada_id')::uuid;
    x := jsonb_build_object('sit_aberto', (SELECT situacao FROM endereco WHERE id = (f->>'endereco')::uuid));
    p := rpc_coletor_inventario_endereco_parte(rod, f->'produtos'->0->>'ean', 10, NULL, NULL, NULL, gen_random_uuid());
    p := rpc_coletor_inventario_endereco_parte(rod, f->'produtos'->1->>'ean', 2, NULL, NULL, NULL, gen_random_uuid());
    p := rpc_coletor_inventario_endereco_parte(rod, f->'produtos'->3->>'ean', 4, NULL, NULL, NULL, gen_random_uuid());
    x := x || jsonb_build_object('fechar', rpc_coletor_inventario_endereco_fechar(rod, gen_random_uuid()));
    PERFORM qa._abast_como(NULL);
    v_det := x || jsonb_build_object('abrir', a->>'codigo',
      'A', qa._livre_saldo(pA, (f->>'endereco')::uuid), 'B', qa._livre_saldo(pB, (f->>'endereco')::uuid),
      'C', qa._livre_saldo(pC, (f->>'endereco')::uuid), 'D', qa._livre_saldo(pD, (f->>'endereco')::uuid),
      'itens', (SELECT count(*) FROM inventario_endereco_item WHERE inventario_id = inv),
      'tarefas_C', (SELECT count(*) FROM tarefa WHERE id_documento_origem = inv AND produto_id = pC));
    v_ok := a->>'codigo' = 'ENDERECO_ABERTO' AND (v_det->'fechar'->>'sucesso')::boolean
        AND (v_det->>'A')::numeric = 10 AND (v_det->>'B')::numeric = 2 AND (v_det->>'C')::numeric = 3
        AND (v_det->>'D')::numeric = 4 AND (v_det->>'itens')::int = 3 AND (v_det->>'tarefas_C')::int = 0
        AND v_det->>'sit_aberto' = 'OCUPADO';
    RAISE EXCEPTION 'QA_DESFAZER';
  EXCEPTION WHEN OTHERS THEN
    IF SQLERRM <> 'QA_DESFAZER' THEN v_ok := false; v_det := jsonb_build_object('erro', SQLERRM, 'det', v_det); END IF;
  END;
  v_casos := v_casos || jsonb_build_object('caso', v_nome, 'ok', v_ok, 'det', v_det);
  IF NOT v_ok THEN v_falhas := v_falhas + 1; END IF;

  -- 3 ───────── Contar o mesmo endereço de novo (ciclo novo) e finalizar direto da contagem
  v_nome := '03 · reabrir o endereço concluído (ciclo 2: A 10→7); finalizar recusado com endereço aberto e aceito depois, sem pedir motivo';
  v_det := NULL;
  BEGIN
    f := qa._livre_fixture(ARRAY[8]::numeric[]);
    pA := (f->'produtos'->0->>'id')::uuid;
    PERFORM qa._abast_como(ADM);
    inv := (qa._livre_criar(f, 'ATUALIZACAO', U_ADM)::jsonb->>'inventario_id')::uuid;
    rod := (rpc_coletor_inventario_endereco_abrir(inv, (f->>'codigo')::numeric, gen_random_uuid())->'dados'->>'rodada_id')::uuid;
    p := rpc_coletor_inventario_endereco_parte(rod, f->'produtos'->0->>'ean', 10, NULL, NULL, NULL, gen_random_uuid());
    p := rpc_coletor_inventario_endereco_fechar(rod, gen_random_uuid());
    a := rpc_coletor_inventario_endereco_abrir(inv, (f->>'codigo')::numeric, gen_random_uuid());
    rod := (a->'dados'->>'rodada_id')::uuid;
    p := rpc_coletor_inventario_endereco_parte(rod, f->'produtos'->0->>'ean', 7, NULL, NULL, NULL, gen_random_uuid());
    x := jsonb_build_object('finalizar_aberto', rpc_inventario_alterar_status(inv, 'FINALIZAR', NULL)->>'codigo');
    p := rpc_coletor_inventario_endereco_fechar(rod, gen_random_uuid());
    x := x || jsonb_build_object('pode_finalizar', rpc_inventario_acompanhamento(inv, NULL)->'dados'->'para_finalizar'->>'pode_finalizar');
    x := x || jsonb_build_object('finalizar', rpc_inventario_alterar_status(inv, 'FINALIZAR', NULL));
    PERFORM qa._abast_como(NULL);
    v_det := x || jsonb_build_object('reabrir', a->>'codigo', 'ciclo', a->'dados'->>'ciclo',
      'A', qa._livre_saldo(pA, (f->>'endereco')::uuid), 'status', (SELECT status FROM inventario WHERE id = inv));
    v_ok := v_det->>'reabrir' = 'ENDERECO_ABERTO' AND v_det->>'ciclo' = '2' AND (v_det->>'A')::numeric = 7
        AND v_det->>'finalizar_aberto' = 'INVENTARIO_COM_PENDENCIAS' AND v_det->>'pode_finalizar' = 'true'
        AND (v_det->'finalizar'->>'sucesso')::boolean AND v_det->>'status' = 'FINALIZADO';
    RAISE EXCEPTION 'QA_DESFAZER';
  EXCEPTION WHEN OTHERS THEN
    IF SQLERRM <> 'QA_DESFAZER' THEN v_ok := false; v_det := jsonb_build_object('erro', SQLERRM, 'det', v_det); END IF;
  END;
  v_casos := v_casos || jsonb_build_object('caso', v_nome, 'ok', v_ok, 'det', v_det);
  IF NOT v_ok THEN v_falhas := v_falhas + 1; END IF;

  -- 4 ───────── Auditoria só registra
  v_nome := '04 · auditoria: registra o contado (A lido 12) e não mexe no estoque (A continua 8)';
  v_det := NULL;
  BEGIN
    f := qa._livre_fixture(ARRAY[8]::numeric[]);
    pA := (f->'produtos'->0->>'id')::uuid;
    PERFORM qa._abast_como(ADM);
    inv := (qa._livre_criar(f, 'AUDITORIA', U_ADM)::jsonb->>'inventario_id')::uuid;
    rod := (rpc_coletor_inventario_endereco_abrir(inv, (f->>'codigo')::numeric, gen_random_uuid())->'dados'->>'rodada_id')::uuid;
    p := rpc_coletor_inventario_endereco_parte(rod, f->'produtos'->0->>'ean', 12, NULL, NULL, NULL, gen_random_uuid());
    x := rpc_coletor_inventario_endereco_fechar(rod, gen_random_uuid());
    PERFORM qa._abast_como(NULL);
    v_det := jsonb_build_object('fechar', x->>'codigo', 'A', qa._livre_saldo(pA, (f->>'endereco')::uuid),
      'contado', (SELECT t.quantidade_executada4 FROM tarefa t WHERE t.id_documento_origem = inv AND t.produto_id = pA),
      'movimentos', (SELECT count(*) FROM estoque_movimento em WHERE em.produto_id = pA));
    v_ok := v_det->>'fechar' = 'ENDERECO_FECHADO' AND (v_det->>'A')::numeric = 8 AND (v_det->>'contado')::numeric = 12
        AND (v_det->>'movimentos')::int = 0;
    RAISE EXCEPTION 'QA_DESFAZER';
  EXCEPTION WHEN OTHERS THEN
    IF SQLERRM <> 'QA_DESFAZER' THEN v_ok := false; v_det := jsonb_build_object('erro', SQLERRM, 'det', v_det); END IF;
  END;
  v_casos := v_casos || jsonb_build_object('caso', v_nome, 'ok', v_ok, 'det', v_det);
  IF NOT v_ok THEN v_falhas := v_falhas + 1; END IF;

  -- 5 ───────── Lote: cada lote é um item; o lote não lido fica como está
  v_nome := '05 · lote: saldo L1=5; lido L2=3 cria L2=3 e L1 continua 5; leitura sem datas é recusada';
  v_det := NULL;
  BEGIN
    f := qa._livre_fixture(ARRAY[5]::numeric[], true);
    pA := (f->'produtos'->0->>'id')::uuid;
    PERFORM qa._abast_como(ADM);
    inv := (qa._livre_criar(f, 'ATUALIZACAO', U_ADM)::jsonb->>'inventario_id')::uuid;
    rod := (rpc_coletor_inventario_endereco_abrir(inv, (f->>'codigo')::numeric, gen_random_uuid())->'dados'->>'rodada_id')::uuid;
    x := jsonb_build_object('sem_datas', rpc_coletor_inventario_endereco_parte(rod, f->'produtos'->0->>'ean', 3, 'L2', NULL, NULL, gen_random_uuid())->>'codigo');
    p := rpc_coletor_inventario_endereco_parte(rod, f->'produtos'->0->>'ean', 3, 'L2', (f->>'validade')::date, (f->>'fabricacao')::date, gen_random_uuid());
    x := x || jsonb_build_object('parte', p->>'codigo', 'fechar', rpc_coletor_inventario_endereco_fechar(rod, gen_random_uuid())->>'codigo');
    PERFORM qa._abast_como(NULL);
    v_det := x || jsonb_build_object('L1', qa._livre_saldo(pA, (f->>'endereco')::uuid, 'L1'),
                                     'L2', qa._livre_saldo(pA, (f->>'endereco')::uuid, 'L2'));
    v_ok := v_det->>'sem_datas' = 'CONTROLE_OBRIGATORIO' AND v_det->>'fechar' = 'ENDERECO_FECHADO'
        AND (v_det->>'L1')::numeric = 5 AND (v_det->>'L2')::numeric = 3;
    RAISE EXCEPTION 'QA_DESFAZER';
  EXCEPTION WHEN OTHERS THEN
    IF SQLERRM <> 'QA_DESFAZER' THEN v_ok := false; v_det := jsonb_build_object('erro', SQLERRM, 'det', v_det); END IF;
  END;
  v_casos := v_casos || jsonb_build_object('caso', v_nome, 'ok', v_ok, 'det', v_det);
  IF NOT v_ok THEN v_falhas := v_falhas + 1; END IF;

  -- 6 ───────── Endereço grande: 3.000 produtos com saldo, 1 lido; fecha rápido e não cria item dos outros
  v_nome := '06 · endereço com 3.000 produtos: fechar com 1 lido leva menos de 1 s e cria 1 item';
  v_det := NULL;
  BEGIN
    f := qa._livre_fixture(ARRAY[5]::numeric[]);
    INSERT INTO estoque_geral (tenant_id, empresa_id, produto_id, endereco_id, hu_id, lote, data_validade, data_fabricacao,
      quantidade_disponivel, quantidade_bloqueada, quantidade_total)
    SELECT (f->>'tenant')::uuid, (f->>'empresa')::uuid, pr.id, (f->>'endereco')::uuid, hu_padrao(), '', DATE '1900-01-01', DATE '1900-01-01', 1, 0, 1
      FROM produto pr WHERE pr.tenant_id = (f->>'tenant')::uuid AND pr.ativo AND pr.id <> (f->'produtos'->0->>'id')::uuid LIMIT 3000;
    GET DIAGNOSTICS v_n = ROW_COUNT;
    PERFORM qa._abast_como(ADM);
    inv := (qa._livre_criar(f, 'ATUALIZACAO', U_ADM)::jsonb->>'inventario_id')::uuid;
    rod := (rpc_coletor_inventario_endereco_abrir(inv, (f->>'codigo')::numeric, gen_random_uuid())->'dados'->>'rodada_id')::uuid;
    p := rpc_coletor_inventario_endereco_parte(rod, f->'produtos'->0->>'ean', 6, NULL, NULL, NULL, gen_random_uuid());
    t0 := clock_timestamp();
    x := rpc_coletor_inventario_endereco_fechar(rod, gen_random_uuid());
    v_ms := round(extract(epoch FROM clock_timestamp() - t0) * 1000);
    PERFORM qa._abast_como(NULL);
    v_det := jsonb_build_object('linhas_extra', v_n, 'ms', v_ms, 'fechar', x->>'codigo',
      'itens', (SELECT count(*) FROM inventario_endereco_item WHERE inventario_id = inv),
      'outros_saldo', (SELECT sum(quantidade_total) FROM estoque_geral WHERE endereco_id = (f->>'endereco')::uuid
                        AND produto_id <> (f->'produtos'->0->>'id')::uuid));
    v_ok := v_det->>'fechar' = 'ENDERECO_FECHADO' AND v_ms < 1000 AND (v_det->>'itens')::int = 1
        AND (v_det->>'outros_saldo')::numeric = v_n;
    RAISE EXCEPTION 'QA_DESFAZER';
  EXCEPTION WHEN OTHERS THEN
    IF SQLERRM <> 'QA_DESFAZER' THEN v_ok := false; v_det := jsonb_build_object('erro', SQLERRM, 'det', v_det); END IF;
  END;
  v_casos := v_casos || jsonb_build_object('caso', v_nome, 'ok', v_ok, 'det', v_det);
  IF NOT v_ok THEN v_falhas := v_falhas + 1; END IF;

  -- 7 ───────── Endereço bloqueado e endereço aberto em outro inventário
  v_nome := '07 · abrir: endereço bloqueado é recusado; endereço aberto em outro inventário é recusado';
  v_det := NULL;
  BEGIN
    f := qa._livre_fixture(ARRAY[1]::numeric[], false, 'BLOQUEADO');
    f2 := qa._livre_fixture(ARRAY[1]::numeric[]);
    PERFORM qa._abast_como(ADM);
    inv := (qa._livre_criar(f, 'ATUALIZACAO', U_ADM)::jsonb->>'inventario_id')::uuid;
    inv2 := (qa._livre_criar(f, 'ATUALIZACAO', U_ADM)::jsonb->>'inventario_id')::uuid;
    x := jsonb_build_object('bloqueado', rpc_coletor_inventario_endereco_abrir(inv, (f->>'codigo')::numeric, gen_random_uuid())->>'codigo');
    a := rpc_coletor_inventario_endereco_abrir(inv, (f2->>'codigo')::numeric, gen_random_uuid());
    PERFORM qa._abast_como(OPE);
    x := x || jsonb_build_object('outro_inventario', rpc_coletor_inventario_endereco_abrir(inv2, (f2->>'codigo')::numeric, gen_random_uuid())->>'codigo');
    PERFORM qa._abast_como(NULL);
    v_det := x || jsonb_build_object('primeiro', a->>'codigo');
    v_ok := v_det->>'bloqueado' = 'ENDERECO_BLOQUEADO' AND v_det->>'primeiro' = 'ENDERECO_ABERTO'
        AND v_det->>'outro_inventario' = 'ENDERECO_EM_OUTRO_INVENTARIO';
    RAISE EXCEPTION 'QA_DESFAZER';
  EXCEPTION WHEN OTHERS THEN
    IF SQLERRM <> 'QA_DESFAZER' THEN v_ok := false; v_det := jsonb_build_object('erro', SQLERRM, 'det', v_det); END IF;
  END;
  v_casos := v_casos || jsonb_build_object('caso', v_nome, 'ok', v_ok, 'det', v_det);
  IF NOT v_ok THEN v_falhas := v_falhas + 1; END IF;

  -- 8 ───────── Telas: sem "Falta contar", sem lista no coletor, zerar recusado, rótulo do escopo
  v_nome := '08 · acompanhamento sem falta contar; coletor sem lista; zerar não contados recusado; rótulo Livre';
  v_det := NULL;
  BEGIN
    f := qa._livre_fixture(ARRAY[8]::numeric[]);
    PERFORM qa._abast_como(ADM);
    inv := (qa._livre_criar(f, 'ATUALIZACAO', U_ADM)::jsonb->>'inventario_id')::uuid;
    x := jsonb_build_object(
      'acomp', rpc_inventario_acompanhamento(inv, NULL)->>'sucesso',
      'apuracao_falta', rpc_inventario_apuracao(inv, 'FALTA_CONTAR', NULL, 50, 0)->'dados'->>'total',
      'a_contar', rpc_coletor_inventario_enderecos_a_contar(inv)->>'codigo',
      'zerar', rpc_inventario_zerar_nao_contados(inv, 1, 'teste QA livre')->>'codigo',
      'card', rpc_coletor_inventario_cards(ARRAY[inv])->'dados');
    PERFORM qa._abast_como(NULL);
    x := x || jsonb_build_object('falta_contar', (SELECT count(*) FROM _fn_inv_acomp_faltando((f->>'tenant')::uuid, inv)),
                                 'rotulo', _fn_inv_escopo_json(inv)->>'rotulo');
    v_det := x;
    v_ok := x->>'acomp' = 'true' AND (x->>'falta_contar')::int = 0 AND coalesce((x->>'apuracao_falta')::int, 0) = 0
        AND x->>'a_contar' = 'SEM_LISTA' AND x->>'zerar' = 'CONTAGEM_POR_ENDERECO'
        AND x->>'rotulo' = 'Livre · qualquer endereço do armazém';
    RAISE EXCEPTION 'QA_DESFAZER';
  EXCEPTION WHEN OTHERS THEN
    IF SQLERRM <> 'QA_DESFAZER' THEN v_ok := false; v_det := jsonb_build_object('erro', SQLERRM, 'det', v_det); END IF;
  END;
  v_casos := v_casos || jsonb_build_object('caso', v_nome, 'ok', v_ok, 'det', v_det);
  IF NOT v_ok THEN v_falhas := v_falhas + 1; END IF;

  -- 9 ───────── Um livre aberto não trava a criação de outros inventários de atualização
  v_nome := '09 · com um livre de atualização aberto, criar um inventário por endereço de atualização continua possível';
  v_det := NULL;
  BEGIN
    f := qa._livre_fixture(ARRAY[8]::numeric[]);
    PERFORM qa._abast_como(ADM);
    inv := (qa._livre_criar(f, 'ATUALIZACAO', U_ADM)::jsonb->>'inventario_id')::uuid;
    c := fn_criar_inventario_v2(p_tenant_id => (f->>'tenant')::uuid, p_empresa_id => (f->>'empresa')::uuid,
      p_armazem_id => (f->>'armazem')::uuid, p_usuario_id => U_ADM, p_descricao => 'QA endereço',
      p_tipo_inventario => 'ENDERECO'::enum_tipo_inventario, p_tipo_execucao => 'ATUALIZACAO'::enum_execucao_inventario,
      p_bloquear_movimentacao => false, p_endereco_id => (f->>'endereco')::uuid, p_modalidade_apuracao => 'SALDO');
    PERFORM qa._abast_como(NULL);
    v_det := jsonb_build_object('livre', inv IS NOT NULL, 'endereco', c);
    v_ok := inv IS NOT NULL AND (c::jsonb->>'sucesso')::boolean;
    RAISE EXCEPTION 'QA_DESFAZER';
  EXCEPTION WHEN OTHERS THEN
    IF SQLERRM <> 'QA_DESFAZER' THEN v_ok := false; v_det := jsonb_build_object('erro', SQLERRM, 'det', v_det); END IF;
  END;
  v_casos := v_casos || jsonb_build_object('caso', v_nome, 'ok', v_ok, 'det', v_det);
  IF NOT v_ok THEN v_falhas := v_falhas + 1; END IF;

  -- 10 ───────── Outro cliente não enxerga
  v_nome := '10 · inventário livre de outro cliente: abrir endereço é recusado como não encontrado';
  v_det := NULL;
  BEGIN
    f := qa._livre_fixture(ARRAY[8]::numeric[]);
    INSERT INTO inventario (tenant_id, empresa_id, armazem_id, descricao, tipo_inventario, tipo_execucao, origem, status,
                            modalidade_apuracao, criado_por, total_itens, cursor_processamento)
    SELECT a2.tenant_id, a2.empresa_id, a2.id, 'QA outro cliente', 'LIVRE', 'ATUALIZACAO', 'MANUAL', 'EM_CONTAGEM', 'UNICA', NULL, 0, 0
      FROM armazem a2 WHERE a2.tenant_id <> (f->>'tenant')::uuid LIMIT 1
    RETURNING id INTO inv2;
    PERFORM qa._abast_como(ADM);
    x := rpc_coletor_inventario_endereco_abrir(inv2, (f->>'codigo')::numeric, gen_random_uuid());
    PERFORM qa._abast_como(NULL);
    v_det := jsonb_build_object('abrir', x->>'codigo');
    v_ok := x->>'codigo' = 'INVENTARIO_NAO_ENCONTRADO';
    RAISE EXCEPTION 'QA_DESFAZER';
  EXCEPTION WHEN OTHERS THEN
    IF SQLERRM <> 'QA_DESFAZER' THEN v_ok := false; v_det := jsonb_build_object('erro', SQLERRM, 'det', v_det); END IF;
  END;
  v_casos := v_casos || jsonb_build_object('caso', v_nome, 'ok', v_ok, 'det', v_det);
  IF NOT v_ok THEN v_falhas := v_falhas + 1; END IF;

  PERFORM qa._abast_como(NULL);
  RETURN jsonb_build_object('ok', v_falhas = 0, 'falhas', v_falhas, 'casos', v_casos);
END $function$;
