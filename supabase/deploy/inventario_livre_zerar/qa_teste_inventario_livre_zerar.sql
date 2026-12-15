-- QA ONLY · nunca aplicar em produção.
-- Bateria do "zerar item" no inventário livre. Usa qa._livre_fixture / qa._livre_criar / qa._livre_saldo
-- (qa_teste_inventario_livre.sql) e qa._abast_como. Cada caso roda como usuário autenticado e é desfeito no fim.
CREATE OR REPLACE FUNCTION qa.fn_teste_inventario_livre_zerar()
RETURNS jsonb
LANGUAGE plpgsql
SET search_path TO 'public'
AS $function$
DECLARE
  v_casos jsonb := '[]'::jsonb; v_falhas integer := 0; v_nome text; v_ok boolean; v_det jsonb;
  ADM uuid := '7c937c97-e340-4598-a676-62f31f359a42'; U_ADM uuid;
  f jsonb; inv uuid; rod uuid; p jsonb; p2 jsonb; x jsonb; c json; pA uuid; pB uuid; v_end uuid; v_hu uuid; v_op uuid;
BEGIN
  SELECT id INTO U_ADM FROM usuario WHERE auth_user_id = ADM;

  -- Z1 ───────── Produto por unidade lido com 0; outro não lido fica
  v_nome := 'Z1 · A saldo 8 lido com 0 = 0; B saldo 5 não lido = 5; resumo marca zerado; movimento de saída 8';
  v_det := NULL;
  BEGIN
    f := qa._livre_fixture(ARRAY[8, 5]::numeric[]);
    pA := (f->'produtos'->0->>'id')::uuid; pB := (f->'produtos'->1->>'id')::uuid; v_end := (f->>'endereco')::uuid;
    PERFORM qa._abast_como(ADM);
    inv := (qa._livre_criar(f, 'ATUALIZACAO', U_ADM)::jsonb->>'inventario_id')::uuid;
    rod := (rpc_coletor_inventario_endereco_abrir(inv, (f->>'codigo')::numeric, gen_random_uuid())->'dados'->>'rodada_id')::uuid;
    p := rpc_coletor_inventario_endereco_parte(rod, f->'produtos'->0->>'ean', 0, NULL, NULL, NULL, gen_random_uuid());
    x := jsonb_build_object('parte', p->>'codigo', 'zerado', p->'dados'->>'zerado',
           'resumo_zerado', (SELECT e->>'zerado' FROM jsonb_array_elements(rpc_coletor_inventario_endereco_resumo(rod)->'dados'->'produtos') e LIMIT 1),
           'fechar', rpc_coletor_inventario_endereco_fechar(rod, gen_random_uuid())->>'codigo');
    PERFORM qa._abast_como(NULL);
    v_det := x || jsonb_build_object('A', qa._livre_saldo(pA, v_end), 'B', qa._livre_saldo(pB, v_end),
      'mov_A', (SELECT sum(quantidade) FROM estoque_movimento WHERE produto_id = pA AND endereco_origem_id = v_end));
    v_ok := v_det->>'parte' = 'PARTE_REGISTRADA' AND v_det->>'zerado' = 'true' AND v_det->>'resumo_zerado' = 'true'
        AND v_det->>'fechar' = 'ENDERECO_FECHADO' AND (v_det->>'A')::numeric = 0 AND (v_det->>'B')::numeric = 5
        AND (v_det->>'mov_A')::numeric = 8;
    RAISE EXCEPTION 'QA_DESFAZER';
  EXCEPTION WHEN OTHERS THEN
    IF SQLERRM <> 'QA_DESFAZER' THEN v_ok := false; v_det := jsonb_build_object('erro', SQLERRM, 'det', v_det); END IF;
  END;
  PERFORM qa._abast_como(NULL);
  v_casos := v_casos || jsonb_build_object('caso', v_nome, 'ok', v_ok, 'det', v_det);
  IF NOT v_ok THEN v_falhas := v_falhas + 1; END IF;

  -- Z2 ───────── Produto com lote: zera todos os lotes sem pedir lote
  v_nome := 'Z2 · lote L1 = 5 e L2 = 3 lido com 0 sem informar lote: L1 = 0 e L2 = 0';
  v_det := NULL;
  BEGIN
    f := qa._livre_fixture(ARRAY[5]::numeric[], true);
    pA := (f->'produtos'->0->>'id')::uuid; v_end := (f->>'endereco')::uuid;
    INSERT INTO estoque_geral (tenant_id, empresa_id, produto_id, endereco_id, hu_id, lote, data_validade, data_fabricacao,
      quantidade_disponivel, quantidade_bloqueada, quantidade_total)
    VALUES ((f->>'tenant')::uuid, (f->>'empresa')::uuid, pA, v_end, hu_padrao(), 'L2', (f->>'validade')::date + 30, (f->>'fabricacao')::date, 3, 0, 3);
    PERFORM qa._abast_como(ADM);
    inv := (qa._livre_criar(f, 'ATUALIZACAO', U_ADM)::jsonb->>'inventario_id')::uuid;
    rod := (rpc_coletor_inventario_endereco_abrir(inv, (f->>'codigo')::numeric, gen_random_uuid())->'dados'->>'rodada_id')::uuid;
    p := rpc_coletor_inventario_endereco_parte(rod, f->'produtos'->0->>'ean', 0, NULL, NULL, NULL, gen_random_uuid());
    x := jsonb_build_object('parte', p->>'codigo', 'fechar', rpc_coletor_inventario_endereco_fechar(rod, gen_random_uuid())->>'codigo');
    PERFORM qa._abast_como(NULL);
    v_det := x || jsonb_build_object('L1', qa._livre_saldo(pA, v_end, 'L1'), 'L2', qa._livre_saldo(pA, v_end, 'L2'));
    v_ok := v_det->>'parte' = 'PARTE_REGISTRADA' AND v_det->>'fechar' = 'ENDERECO_FECHADO'
        AND (v_det->>'L1')::numeric = 0 AND (v_det->>'L2')::numeric = 0;
    RAISE EXCEPTION 'QA_DESFAZER';
  EXCEPTION WHEN OTHERS THEN
    IF SQLERRM <> 'QA_DESFAZER' THEN v_ok := false; v_det := jsonb_build_object('erro', SQLERRM, 'det', v_det); END IF;
  END;
  PERFORM qa._abast_como(NULL);
  v_casos := v_casos || jsonb_build_object('caso', v_nome, 'ok', v_ok, 'det', v_det);
  IF NOT v_ok THEN v_falhas := v_falhas + 1; END IF;

  -- Z3 ───────── Saldo em HU fica
  v_nome := 'Z3 · saldo solto 4 e em HU 10 no endereço, lido com 0: solto = 0, HU continua 10';
  v_det := NULL;
  BEGIN
    f := qa._livre_fixture(ARRAY[4]::numeric[]);
    pA := (f->'produtos'->0->>'id')::uuid; v_end := (f->>'endereco')::uuid;
    SELECT h.id INTO v_hu FROM hu h WHERE h.tenant_id = (f->>'tenant')::uuid AND h.id <> hu_padrao() ORDER BY h.id LIMIT 1;
    INSERT INTO estoque_geral (tenant_id, empresa_id, produto_id, endereco_id, hu_id, lote, data_validade, data_fabricacao,
      quantidade_disponivel, quantidade_bloqueada, quantidade_total)
    VALUES ((f->>'tenant')::uuid, (f->>'empresa')::uuid, pA, v_end, v_hu, '', DATE '1900-01-01', DATE '1900-01-01', 10, 0, 10);
    PERFORM qa._abast_como(ADM);
    inv := (qa._livre_criar(f, 'ATUALIZACAO', U_ADM)::jsonb->>'inventario_id')::uuid;
    rod := (rpc_coletor_inventario_endereco_abrir(inv, (f->>'codigo')::numeric, gen_random_uuid())->'dados'->>'rodada_id')::uuid;
    p := rpc_coletor_inventario_endereco_parte(rod, f->'produtos'->0->>'ean', 0, NULL, NULL, NULL, gen_random_uuid());
    x := jsonb_build_object('fechar', rpc_coletor_inventario_endereco_fechar(rod, gen_random_uuid())->>'codigo');
    PERFORM qa._abast_como(NULL);
    v_det := x || jsonb_build_object('hu', v_hu,
      'solto', (SELECT coalesce(sum(quantidade_total), 0) FROM estoque_geral WHERE produto_id = pA AND endereco_id = v_end AND hu_id = hu_padrao()),
      'em_hu', (SELECT coalesce(sum(quantidade_total), 0) FROM estoque_geral WHERE produto_id = pA AND endereco_id = v_end AND hu_id = v_hu));
    v_ok := v_det->>'fechar' = 'ENDERECO_FECHADO' AND (v_det->>'solto')::numeric = 0 AND (v_det->>'em_hu')::numeric = 10;
    RAISE EXCEPTION 'QA_DESFAZER';
  EXCEPTION WHEN OTHERS THEN
    IF SQLERRM <> 'QA_DESFAZER' THEN v_ok := false; v_det := jsonb_build_object('erro', SQLERRM, 'det', v_det); END IF;
  END;
  PERFORM qa._abast_como(NULL);
  v_casos := v_casos || jsonb_build_object('caso', v_nome, 'ok', v_ok, 'det', v_det);
  IF NOT v_ok THEN v_falhas := v_falhas + 1; END IF;

  -- Z4 ───────── Produto sem saldo lido com 0
  v_nome := 'Z4 · produto sem saldo lido com 0: nenhum movimento com quantidade, 1 item registrado com 0';
  v_det := NULL;
  BEGIN
    f := qa._livre_fixture(ARRAY[0]::numeric[]);
    pA := (f->'produtos'->0->>'id')::uuid; v_end := (f->>'endereco')::uuid;
    PERFORM qa._abast_como(ADM);
    inv := (qa._livre_criar(f, 'ATUALIZACAO', U_ADM)::jsonb->>'inventario_id')::uuid;
    rod := (rpc_coletor_inventario_endereco_abrir(inv, (f->>'codigo')::numeric, gen_random_uuid())->'dados'->>'rodada_id')::uuid;
    p := rpc_coletor_inventario_endereco_parte(rod, f->'produtos'->0->>'ean', 0, NULL, NULL, NULL, gen_random_uuid());
    x := jsonb_build_object('fechar', rpc_coletor_inventario_endereco_fechar(rod, gen_random_uuid())->>'codigo');
    PERFORM qa._abast_como(NULL);
    v_det := x || jsonb_build_object(
      'movimentos', (SELECT count(*) FROM estoque_movimento WHERE produto_id = pA AND quantidade <> 0),
      'itens', (SELECT count(*) FROM inventario_endereco_item WHERE inventario_id = inv),
      'saldo', qa._livre_saldo(pA, v_end));
    v_ok := v_det->>'fechar' = 'ENDERECO_FECHADO' AND (v_det->>'movimentos')::int = 0 AND (v_det->>'itens')::int = 1
        AND (v_det->>'saldo')::numeric = 0;
    RAISE EXCEPTION 'QA_DESFAZER';
  EXCEPTION WHEN OTHERS THEN
    IF SQLERRM <> 'QA_DESFAZER' THEN v_ok := false; v_det := jsonb_build_object('erro', SQLERRM, 'det', v_det); END IF;
  END;
  PERFORM qa._abast_como(NULL);
  v_casos := v_casos || jsonb_build_object('caso', v_nome, 'ok', v_ok, 'det', v_det);
  IF NOT v_ok THEN v_falhas := v_falhas + 1; END IF;

  -- Z5 ───────── Não mistura 0 e quantidade
  v_nome := 'Z5 · 0 depois 3 = PRODUTO_LIDO_COM_ZERO; 3 depois 0 = PRODUTO_JA_CONTADO';
  v_det := NULL;
  BEGIN
    f := qa._livre_fixture(ARRAY[8, 5]::numeric[]);
    PERFORM qa._abast_como(ADM);
    inv := (qa._livre_criar(f, 'ATUALIZACAO', U_ADM)::jsonb->>'inventario_id')::uuid;
    rod := (rpc_coletor_inventario_endereco_abrir(inv, (f->>'codigo')::numeric, gen_random_uuid())->'dados'->>'rodada_id')::uuid;
    p := rpc_coletor_inventario_endereco_parte(rod, f->'produtos'->0->>'ean', 0, NULL, NULL, NULL, gen_random_uuid());
    x := jsonb_build_object('zero_depois_3', rpc_coletor_inventario_endereco_parte(rod, f->'produtos'->0->>'ean', 3, NULL, NULL, NULL, gen_random_uuid())->>'codigo');
    p := rpc_coletor_inventario_endereco_parte(rod, f->'produtos'->1->>'ean', 3, NULL, NULL, NULL, gen_random_uuid());
    x := x || jsonb_build_object('3_depois_zero', rpc_coletor_inventario_endereco_parte(rod, f->'produtos'->1->>'ean', 0, NULL, NULL, NULL, gen_random_uuid())->>'codigo');
    PERFORM qa._abast_como(NULL);
    v_det := x;
    v_ok := x->>'zero_depois_3' = 'PRODUTO_LIDO_COM_ZERO' AND x->>'3_depois_zero' = 'PRODUTO_JA_CONTADO';
    RAISE EXCEPTION 'QA_DESFAZER';
  EXCEPTION WHEN OTHERS THEN
    IF SQLERRM <> 'QA_DESFAZER' THEN v_ok := false; v_det := jsonb_build_object('erro', SQLERRM, 'det', v_det); END IF;
  END;
  PERFORM qa._abast_como(NULL);
  v_casos := v_casos || jsonb_build_object('caso', v_nome, 'ok', v_ok, 'det', v_det);
  IF NOT v_ok THEN v_falhas := v_falhas + 1; END IF;

  -- Z6 ───────── Desfazer o zero antes de fechar
  v_nome := 'Z6 · lido com 0 e desfeito antes de fechar: saldo continua 8';
  v_det := NULL;
  BEGIN
    f := qa._livre_fixture(ARRAY[8]::numeric[]);
    pA := (f->'produtos'->0->>'id')::uuid; v_end := (f->>'endereco')::uuid;
    PERFORM qa._abast_como(ADM);
    inv := (qa._livre_criar(f, 'ATUALIZACAO', U_ADM)::jsonb->>'inventario_id')::uuid;
    rod := (rpc_coletor_inventario_endereco_abrir(inv, (f->>'codigo')::numeric, gen_random_uuid())->'dados'->>'rodada_id')::uuid;
    p := rpc_coletor_inventario_endereco_parte(rod, f->'produtos'->0->>'ean', 0, NULL, NULL, NULL, gen_random_uuid());
    x := jsonb_build_object('desfazer', rpc_coletor_inventario_endereco_desfazer_parte((p->'dados'->>'parte_id')::uuid)->>'codigo',
                            'fechar', rpc_coletor_inventario_endereco_fechar(rod, gen_random_uuid())->>'codigo');
    PERFORM qa._abast_como(NULL);
    v_det := x || jsonb_build_object('A', qa._livre_saldo(pA, v_end));
    v_ok := v_det->>'fechar' = 'ENDERECO_FECHADO' AND (v_det->>'A')::numeric = 8;
    RAISE EXCEPTION 'QA_DESFAZER';
  EXCEPTION WHEN OTHERS THEN
    IF SQLERRM <> 'QA_DESFAZER' THEN v_ok := false; v_det := jsonb_build_object('erro', SQLERRM, 'det', v_det); END IF;
  END;
  PERFORM qa._abast_como(NULL);
  v_casos := v_casos || jsonb_build_object('caso', v_nome, 'ok', v_ok, 'det', v_det);
  IF NOT v_ok THEN v_falhas := v_falhas + 1; END IF;

  -- Z7 ───────── Zero repetido
  v_nome := 'Z7 · zero repetido devolve a mesma leitura; mesmo id de operação = reprocessado; 1 leitura só';
  v_det := NULL;
  BEGIN
    f := qa._livre_fixture(ARRAY[8]::numeric[]);
    PERFORM qa._abast_como(ADM);
    inv := (qa._livre_criar(f, 'ATUALIZACAO', U_ADM)::jsonb->>'inventario_id')::uuid;
    rod := (rpc_coletor_inventario_endereco_abrir(inv, (f->>'codigo')::numeric, gen_random_uuid())->'dados'->>'rodada_id')::uuid;
    v_op := gen_random_uuid();
    p := rpc_coletor_inventario_endereco_parte(rod, f->'produtos'->0->>'ean', 0, NULL, NULL, NULL, v_op);
    p2 := rpc_coletor_inventario_endereco_parte(rod, f->'produtos'->0->>'ean', 0, NULL, NULL, NULL, gen_random_uuid());
    x := jsonb_build_object('mesma', p->'dados'->>'parte_id' = p2->'dados'->>'parte_id',
           'reprocessado', rpc_coletor_inventario_endereco_parte(rod, f->'produtos'->0->>'ean', 0, NULL, NULL, NULL, v_op)->>'reprocessado');
    PERFORM qa._abast_como(NULL);
    v_det := x || jsonb_build_object('leituras', (SELECT count(*) FROM inventario_contagem_parte WHERE rodada_id = rod));
    v_ok := (v_det->>'mesma')::boolean AND v_det->>'reprocessado' = 'true' AND (v_det->>'leituras')::int = 1;
    RAISE EXCEPTION 'QA_DESFAZER';
  EXCEPTION WHEN OTHERS THEN
    IF SQLERRM <> 'QA_DESFAZER' THEN v_ok := false; v_det := jsonb_build_object('erro', SQLERRM, 'det', v_det); END IF;
  END;
  PERFORM qa._abast_como(NULL);
  v_casos := v_casos || jsonb_build_object('caso', v_nome, 'ok', v_ok, 'det', v_det);
  IF NOT v_ok THEN v_falhas := v_falhas + 1; END IF;

  -- Z8 ───────── Auditoria
  v_nome := 'Z8 · livre de auditoria lido com 0: contado 0 registrado, estoque continua 8';
  v_det := NULL;
  BEGIN
    f := qa._livre_fixture(ARRAY[8]::numeric[]);
    pA := (f->'produtos'->0->>'id')::uuid; v_end := (f->>'endereco')::uuid;
    PERFORM qa._abast_como(ADM);
    inv := (qa._livre_criar(f, 'AUDITORIA', U_ADM)::jsonb->>'inventario_id')::uuid;
    rod := (rpc_coletor_inventario_endereco_abrir(inv, (f->>'codigo')::numeric, gen_random_uuid())->'dados'->>'rodada_id')::uuid;
    p := rpc_coletor_inventario_endereco_parte(rod, f->'produtos'->0->>'ean', 0, NULL, NULL, NULL, gen_random_uuid());
    x := jsonb_build_object('fechar', rpc_coletor_inventario_endereco_fechar(rod, gen_random_uuid())->>'codigo');
    PERFORM qa._abast_como(NULL);
    v_det := x || jsonb_build_object('A', qa._livre_saldo(pA, v_end),
      'contado', (SELECT t.quantidade_executada FROM tarefa t WHERE t.id_documento_origem = inv AND t.produto_id = pA),
      'saldo_sistema', (SELECT i.saldo_sistema FROM inventario_endereco_item i WHERE i.inventario_id = inv AND i.produto_id = pA));
    v_ok := v_det->>'fechar' = 'ENDERECO_FECHADO' AND (v_det->>'A')::numeric = 8 AND (v_det->>'contado')::numeric = 0
        AND (v_det->>'saldo_sistema')::numeric = 8;
    RAISE EXCEPTION 'QA_DESFAZER';
  EXCEPTION WHEN OTHERS THEN
    IF SQLERRM <> 'QA_DESFAZER' THEN v_ok := false; v_det := jsonb_build_object('erro', SQLERRM, 'det', v_det); END IF;
  END;
  PERFORM qa._abast_como(NULL);
  v_casos := v_casos || jsonb_build_object('caso', v_nome, 'ok', v_ok, 'det', v_det);
  IF NOT v_ok THEN v_falhas := v_falhas + 1; END IF;

  -- Z9 ───────── Outros tipos continuam recusando 0; negativo recusado no livre
  v_nome := 'Z9 · inventário por endereço recusa 0 (QUANTIDADE_INVALIDA); livre recusa negativo';
  v_det := NULL;
  BEGIN
    f := qa._livre_fixture(ARRAY[8]::numeric[]);
    v_end := (f->>'endereco')::uuid;
    PERFORM qa._abast_como(ADM);
    c := fn_criar_inventario_v2(p_tenant_id => (f->>'tenant')::uuid, p_empresa_id => (f->>'empresa')::uuid,
      p_armazem_id => (f->>'armazem')::uuid, p_usuario_id => U_ADM, p_descricao => 'QA endereço',
      p_tipo_inventario => 'ENDERECO'::enum_tipo_inventario, p_tipo_execucao => 'ATUALIZACAO'::enum_execucao_inventario,
      p_bloquear_movimentacao => false, p_endereco_id => v_end, p_modalidade_apuracao => 'UNICA');
    inv := (c::jsonb->>'inventario_id')::uuid;
    rod := (rpc_coletor_inventario_endereco_abrir(inv, (f->>'codigo')::numeric, gen_random_uuid())->'dados'->>'rodada_id')::uuid;
    x := jsonb_build_object('criar', c::jsonb->>'sucesso',
           'endereco_zero', rpc_coletor_inventario_endereco_parte(rod, f->'produtos'->0->>'ean', 0, NULL, NULL, NULL, gen_random_uuid())->>'codigo');
    PERFORM rpc_coletor_inventario_endereco_fechar(rod, gen_random_uuid());
    inv := (qa._livre_criar(f, 'ATUALIZACAO', U_ADM)::jsonb->>'inventario_id')::uuid;
    rod := (rpc_coletor_inventario_endereco_abrir(inv, (f->>'codigo')::numeric, gen_random_uuid())->'dados'->>'rodada_id')::uuid;
    x := x || jsonb_build_object('livre_negativo', rpc_coletor_inventario_endereco_parte(rod, f->'produtos'->0->>'ean', -1, NULL, NULL, NULL, gen_random_uuid())->>'codigo');
    PERFORM qa._abast_como(NULL);
    v_det := x;
    v_ok := x->>'endereco_zero' = 'QUANTIDADE_INVALIDA' AND x->>'livre_negativo' = 'QUANTIDADE_INVALIDA';
    RAISE EXCEPTION 'QA_DESFAZER';
  EXCEPTION WHEN OTHERS THEN
    IF SQLERRM <> 'QA_DESFAZER' THEN v_ok := false; v_det := jsonb_build_object('erro', SQLERRM, 'det', v_det); END IF;
  END;
  PERFORM qa._abast_como(NULL);
  v_casos := v_casos || jsonb_build_object('caso', v_nome, 'ok', v_ok, 'det', v_det);
  IF NOT v_ok THEN v_falhas := v_falhas + 1; END IF;

  PERFORM qa._abast_como(NULL);
  RETURN jsonb_build_object('ok', v_falhas = 0, 'falhas', v_falhas, 'casos', v_casos);
END $function$;
