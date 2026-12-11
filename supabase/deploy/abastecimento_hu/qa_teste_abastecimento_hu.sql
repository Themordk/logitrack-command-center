-- QA ONLY · nunca aplicar em produção.
-- Massa e bateria do abastecimento com HU. Tudo roda dentro de transação desfeita (RAISE no fim de cada caso).
CREATE SCHEMA IF NOT EXISTS qa;

-- Cenário: produto novo com picking próprio, pulmões, staging e HUs no Armazem 01 do tenant corelogitrack.
CREATE OR REPLACE FUNCTION qa._abast_fixture(p_modo text DEFAULT 'DIRETO', p_nivel_sem integer DEFAULT 1,
  p_hu_qtd numeric DEFAULT 18, p_hu_nivel integer DEFAULT 1, p_max numeric DEFAULT 100, p_saldo_picking numeric DEFAULT 0,
  p_hu2_qtd numeric DEFAULT 0, p_tipo_controle text DEFAULT 'UNIDADE', p_lote_hu text DEFAULT '', p_lote_picking text DEFAULT '')
RETURNS jsonb
LANGUAGE plpgsql
SET search_path TO 'public'
AS $function$
DECLARE
  v_arm uuid := '156a8a02-683a-420c-9bf2-b647a1ee486d'; v_t uuid; v_emp uuid; bp record; bk record; v_sfx text := substr(md5(random()::text), 1, 6);
  v_prod uuid; v_p1 uuid; v_p2 uuid; v_p3 uuid; v_st uuid; v_k uuid; v_hu1 uuid; v_hu2 uuid; v_rua integer := 900 + (random() * 90)::int;
  v_val date := CASE WHEN p_tipo_controle IN ('LOTE', 'VALIDADE') THEN current_date + 200 ELSE DATE '1900-01-01' END;
BEGIN
  SELECT tenant_id, empresa_id INTO v_t, v_emp FROM armazem WHERE id = v_arm;
  SELECT * INTO bp FROM endereco WHERE armazem_id = v_arm AND tipo_endereco = 'PULMAO' LIMIT 1;
  SELECT * INTO bk FROM endereco WHERE id = (SELECT endereco_id FROM picking_produto WHERE armazem_id = v_arm AND ativo LIMIT 1);

  INSERT INTO endereco SELECT (jsonb_populate_record(NULL::endereco, to_jsonb(bp) || jsonb_build_object('id', gen_random_uuid(),
    'rua', v_rua, 'predio', 1, 'nivel', p_hu_nivel, 'apto', 1, 'descricao', 'QA-P1-' || v_sfx, 'codigo_endereco', NULL,
    'situacao', 'OCUPADO', 'total_pallet', 1, 'tamanho_max_hu', NULL, 'capacidade_unidades', NULL))).* RETURNING id INTO v_p1;
  INSERT INTO endereco SELECT (jsonb_populate_record(NULL::endereco, to_jsonb(bp) || jsonb_build_object('id', gen_random_uuid(),
    'rua', v_rua, 'predio', 1, 'nivel', 1, 'apto', 2, 'descricao', 'QA-P2-' || v_sfx, 'codigo_endereco', NULL,
    'situacao', CASE WHEN p_hu2_qtd > 0 THEN 'OCUPADO' ELSE 'LIVRE' END, 'total_pallet', 1, 'tamanho_max_hu', NULL, 'capacidade_unidades', NULL))).* RETURNING id INTO v_p2;
  INSERT INTO endereco SELECT (jsonb_populate_record(NULL::endereco, to_jsonb(bp) || jsonb_build_object('id', gen_random_uuid(),
    'rua', v_rua, 'predio', 2, 'nivel', 3, 'apto', 1, 'descricao', 'QA-P3-' || v_sfx, 'codigo_endereco', NULL,
    'situacao', 'LIVRE', 'total_pallet', 1, 'tamanho_max_hu', 'M', 'capacidade_unidades', NULL))).* RETURNING id INTO v_p3;
  INSERT INTO endereco SELECT (jsonb_populate_record(NULL::endereco, to_jsonb(bp) || jsonb_build_object('id', gen_random_uuid(),
    'rua', v_rua, 'predio', 9, 'nivel', 1, 'apto', 1, 'descricao', 'QA-ST-' || v_sfx, 'codigo_endereco', NULL,
    'situacao', 'LIVRE', 'total_pallet', 10, 'tamanho_max_hu', NULL, 'capacidade_unidades', NULL))).* RETURNING id INTO v_st;
  INSERT INTO endereco SELECT (jsonb_populate_record(NULL::endereco, to_jsonb(bk) || jsonb_build_object('id', gen_random_uuid(),
    'rua', v_rua, 'predio', 5, 'nivel', 1, 'apto', 1, 'descricao', 'QA-PK-' || v_sfx, 'codigo_endereco', NULL,
    'situacao', CASE WHEN p_saldo_picking > 0 THEN 'OCUPADO' ELSE 'LIVRE' END, 'capacidade_unidades', NULL))).* RETURNING id INTO v_k;

  INSERT INTO produto SELECT (jsonb_populate_record(NULL::produto, to_jsonb(p) || jsonb_build_object('id', gen_random_uuid(),
    'sku', 'QA-AB-' || v_sfx, 'referencia', 'QA-AB-' || v_sfx, 'codigo_erp', NULL, 'fator_caixa', 6,
    'tipo_controle', p_tipo_controle, 'ativo', true))).* FROM produto p WHERE p.tenant_id = v_t AND p.sku = '5050328' LIMIT 1
  RETURNING id INTO v_prod;

  INSERT INTO picking_produto (tenant_id, armazem_id, produto_id, endereco_id, tipo_picking, est_minimo, est_maximo, ativo, empresa_id, picking_adicional)
  VALUES (v_t, v_arm, v_prod, v_k, 'MASTER', 5, p_max, true, v_emp, false);

  INSERT INTO hu (tenant_id, codigo_hu, tipo_hu, tamanho, disponibilidade, empresa_id, armazem_id, endereco_id, status, ativo)
  VALUES (v_t, 'QAHU-' || v_sfx || '-1', 'PALLET', 'M', 'RESERVADA', v_emp, v_arm, v_p1, 'ARMAZENADA', true) RETURNING id INTO v_hu1;
  INSERT INTO estoque_geral (tenant_id, empresa_id, produto_id, endereco_id, hu_id, lote, data_validade, data_fabricacao,
    quantidade_disponivel, quantidade_bloqueada, quantidade_total)
  VALUES (v_t, v_emp, v_prod, v_p1, v_hu1, p_lote_hu, v_val, DATE '1900-01-01', p_hu_qtd, 0, p_hu_qtd);
  INSERT INTO hu_item (tenant_id, hu_id, produto_id, quantidade, lote, data_validade, data_fabricacao)
  VALUES (v_t, v_hu1, v_prod, p_hu_qtd, p_lote_hu, v_val, DATE '1900-01-01');

  IF p_hu2_qtd > 0 THEN
    INSERT INTO hu (tenant_id, codigo_hu, tipo_hu, tamanho, disponibilidade, empresa_id, armazem_id, endereco_id, status, ativo)
    VALUES (v_t, 'QAHU-' || v_sfx || '-2', 'PALLET', 'M', 'RESERVADA', v_emp, v_arm, v_p2, 'ARMAZENADA', true) RETURNING id INTO v_hu2;
    INSERT INTO estoque_geral (tenant_id, empresa_id, produto_id, endereco_id, hu_id, lote, data_validade, data_fabricacao,
      quantidade_disponivel, quantidade_bloqueada, quantidade_total)
    VALUES (v_t, v_emp, v_prod, v_p2, v_hu2, p_lote_hu, v_val, DATE '1900-01-01', p_hu2_qtd, 0, p_hu2_qtd);
  END IF;

  IF p_saldo_picking > 0 THEN
    INSERT INTO estoque_geral (tenant_id, empresa_id, produto_id, endereco_id, hu_id, lote, data_validade, data_fabricacao,
      quantidade_disponivel, quantidade_bloqueada, quantidade_total)
    VALUES (v_t, v_emp, v_prod, v_k, hu_padrao(), p_lote_picking, v_val, DATE '1900-01-01', p_saldo_picking, 0, p_saldo_picking);
  END IF;

  UPDATE armazem_config SET abast_modo = 'DIRETO', endereco_staging_id = NULL WHERE armazem_id = v_arm;
  UPDATE armazem_config SET endereco_staging_id = CASE WHEN p_modo <> 'DIRETO' THEN v_st END, abast_modo = p_modo,
         abast_nivel_sem_empilhadeira = p_nivel_sem
   WHERE armazem_id = v_arm;

  RETURN jsonb_build_object('tenant', v_t, 'empresa', v_emp, 'armazem', v_arm, 'produto', v_prod,
    'p1', v_p1, 'p2', v_p2, 'p3', v_p3, 'staging', v_st, 'picking', v_k, 'hu1', v_hu1, 'hu2', v_hu2,
    'p1_desc', 'QA-P1-' || v_sfx, 'p2_desc', 'QA-P2-' || v_sfx, 'p3_desc', 'QA-P3-' || v_sfx,
    'st_desc', 'QA-ST-' || v_sfx, 'pk_desc', 'QA-PK-' || v_sfx,
    'hu1_cod', 'QAHU-' || v_sfx || '-1', 'hu2_cod', 'QAHU-' || v_sfx || '-2');
END $function$;

-- Entra como usuário autenticado (RLS e permissões valem) e volta para o dono da sessão
CREATE OR REPLACE FUNCTION qa._abast_como(p_auth uuid)
RETURNS void
LANGUAGE plpgsql
AS $function$
BEGIN
  IF p_auth IS NULL THEN
    PERFORM set_config('role', 'postgres', true);
    PERFORM set_config('request.jwt.claims', '', true);
  ELSE
    PERFORM set_config('request.jwt.claims', json_build_object('sub', p_auth, 'role', 'authenticated')::text, true);
    PERFORM set_config('role', 'authenticated', true);
  END IF;
END $function$;

-- Saldo de uma linha: total/disponível/bloqueado por endereço e HU
CREATE OR REPLACE FUNCTION qa._abast_saldo(p_produto uuid, p_endereco uuid, p_hu uuid DEFAULT NULL)
RETURNS jsonb
LANGUAGE sql
SET search_path TO 'public'
AS $function$
  SELECT jsonb_build_object('total', COALESCE(sum(quantidade_total), 0), 'disp', COALESCE(sum(quantidade_disponivel), 0),
                            'bloq', COALESCE(sum(quantidade_bloqueada), 0))
    FROM estoque_geral WHERE produto_id = p_produto AND endereco_id = p_endereco AND (p_hu IS NULL OR hu_id = p_hu);
$function$;

GRANT USAGE ON SCHEMA qa TO authenticated;
GRANT EXECUTE ON FUNCTION qa._abast_como(uuid) TO authenticated;
GRANT EXECUTE ON FUNCTION qa._abast_saldo(uuid, uuid, uuid) TO authenticated;

-- Concede uma permissão a um perfil (só dentro do caso, que é desfeito)
CREATE OR REPLACE FUNCTION qa._abast_conceder(p_perfil uuid, p_modulo text, p_acao text)
RETURNS void
LANGUAGE sql
SET search_path TO 'public'
AS $function$
  INSERT INTO perfil_permissao (id, tenant_id, perfil_id, permissao_id)
  SELECT gen_random_uuid(), pf.tenant_id, pf.id, pm.id
    FROM perfil pf JOIN modulo m ON m.tenant_id = pf.tenant_id AND m.codigo = p_modulo
    JOIN permissao pm ON pm.modulo_id = m.id AND pm.acao::text = p_acao
   WHERE pf.id = p_perfil
     AND NOT EXISTS (SELECT 1 FROM perfil_permissao x WHERE x.perfil_id = pf.id AND x.permissao_id = pm.id);
$function$;

CREATE OR REPLACE FUNCTION qa.fn_teste_abastecimento_hu()
RETURNS jsonb
LANGUAGE plpgsql
SET search_path TO 'public'
AS $function$
DECLARE
  v_casos jsonb := '[]'::jsonb; v_falhas integer := 0; v_r jsonb; v_nome text;
  ADM uuid := '7c937c97-e340-4598-a676-62f31f359a42';
  EMP uuid; ABS uuid; SEMP uuid; PERF_EMP uuid := '117217d1-2b0d-4a75-a660-1a7bff75d316'; PERF_ABS uuid := '4d70cf69-48c0-4032-b0c4-e8d5657786b8';
  f jsonb; g jsonb; g2 jsonb; t uuid; tdesc uuid; tdev uuid; c jsonb; e jsonb; d jsonb; x jsonb; v_ok boolean; v_det jsonb; op uuid; v_doc uuid;
  v_sep uuid; v_n integer; v_arm_outro uuid;
BEGIN
  SELECT auth_user_id INTO EMP FROM usuario WHERE id = 'b7abd988-36a0-49ad-a09a-2fcdddadf10c';   -- JOSE PEREIRA (SUPERVISOR): empilhador
  SELECT auth_user_id INTO ABS FROM usuario WHERE id = '8804b352-8d7c-46b9-a72c-17c9f87deba4';   -- PAULO FEITOSA (OPERADOR): abastecedor
  SELECT auth_user_id INTO SEMP FROM usuario WHERE id = 'db90f82e-b90a-4f14-af5a-61896c140512';  -- ANTONIO (OPERADOR), sem ação de gerar
  SELECT id INTO v_arm_outro FROM armazem WHERE tenant_id <> 'f89963dc-9afc-49be-8b70-3559c9fd80bd' LIMIT 1;

  -- 1 ───────── Direto, nível baixo: HU inteira vai ao picking
  v_nome := '01 · direto, HU inteira no picking (sem HU no picking, HU descartada, documento finalizado)';
  BEGIN
    f := qa._abast_fixture('DIRETO', 1, 18, 1, 100);
    PERFORM qa._abast_como(ADM);
    g := rpc_abastecimento_gerar((f->>'armazem')::uuid, 'CORRETIVO', ARRAY[(f->>'picking')::uuid], gen_random_uuid());
    t := (g->'dados'->'itens'->0->>'tarefa_id')::uuid;
    c := rpc_coletor_abast_conferir_origem(t, f->>'hu1_cod');
    e := rpc_coletor_abast_entregar(t, f->>'pk_desc', 18, gen_random_uuid());
    PERFORM qa._abast_como(NULL);
    v_det := jsonb_build_object('caminho', g->'dados'->'itens'->0->>'caminho', 'conferir', c->>'codigo', 'entregar', e->>'codigo',
      'pk', qa._abast_saldo((f->>'produto')::uuid, (f->>'picking')::uuid), 'p1', qa._abast_saldo((f->>'produto')::uuid, (f->>'p1')::uuid),
      'hu', (SELECT status FROM hu WHERE id = (f->>'hu1')::uuid), 'doc', (SELECT status FROM abastecimento WHERE id = (g->'dados'->>'abastecimento_id')::uuid),
      'pk_sem_hu', (SELECT bool_and(hu_id = hu_padrao()) FROM estoque_geral WHERE endereco_id = (f->>'picking')::uuid),
      'reservas', (SELECT count(*) FROM abast_reserva WHERE tarefa_id = t AND ativa));
    v_ok := v_det->>'caminho' = 'INTEIRA' AND v_det->>'conferir' = 'HU_CONFIRMADA' AND v_det->>'entregar' = 'ABASTECIMENTO_ENTREGUE'
        AND (v_det->'pk'->>'total')::numeric = 18 AND (v_det->'p1'->>'total')::numeric = 0 AND v_det->>'hu' = 'DESCARTADA'
        AND v_det->>'doc' = 'FINALIZADO' AND (v_det->>'pk_sem_hu')::boolean AND (v_det->>'reservas')::int = 0;
    RAISE EXCEPTION USING ERRCODE = 'QA001', MESSAGE = jsonb_build_object('ok', v_ok, 'det', v_det)::text;
  EXCEPTION WHEN SQLSTATE 'QA001' THEN v_r := SQLERRM::jsonb; v_casos := v_casos || jsonb_build_object('caso', v_nome, 'ok', v_r->'ok', 'det', v_r->'det');
            WHEN OTHERS THEN v_casos := v_casos || jsonb_build_object('caso', v_nome, 'ok', false, 'erro', SQLERRM);
  END;

  -- 2 ───────── Direto com empilhadeira: retira parte e devolve ao mesmo endereço, informando o tamanho atual
  v_nome := '02 · direto com empilhadeira, parcial em caixas, sobra volta ao endereço de antes';
  BEGIN
    f := qa._abast_fixture('DIRETO', 0, 50, 3, 20);
    PERFORM qa._abast_como(ADM);
    g := rpc_abastecimento_gerar((f->>'armazem')::uuid, 'CORRETIVO', ARRAY[(f->>'picking')::uuid], gen_random_uuid());
    t := (g->'dados'->'itens'->0->>'tarefa_id')::uuid;
    c := rpc_coletor_abast_conferir_origem(t, f->>'hu1_cod');
    e := rpc_coletor_abast_entregar(t, f->>'pk_desc', 18, gen_random_uuid());
    tdev := (e->'dados'->>'tarefa_devolver_id')::uuid;
    x := rpc_coletor_abast_sair(tdev);
    d := rpc_coletor_abast_devolver(tdev, f->>'p1_desc', 'P', gen_random_uuid());
    PERFORM qa._abast_como(NULL);
    v_det := jsonb_build_object('unidade', g->'dados'->'itens'->0->>'unidade', 'caixas', g->'dados'->'itens'->0->'caixas',
      'proximo', e->'dados'->>'proximo', 'sair', x->>'codigo', 'devolver', d->>'codigo',
      'p1', qa._abast_saldo((f->>'produto')::uuid, (f->>'p1')::uuid), 'pk', qa._abast_saldo((f->>'produto')::uuid, (f->>'picking')::uuid),
      'hu', (SELECT jsonb_build_object('status', status, 'disp', disponibilidade, 'tam', tamanho) FROM hu WHERE id = (f->>'hu1')::uuid),
      'hu_item', (SELECT sum(quantidade) FROM hu_item WHERE hu_id = (f->>'hu1')::uuid),
      'doc', (SELECT status FROM abastecimento WHERE id = (g->'dados'->>'abastecimento_id')::uuid));
    v_ok := v_det->>'unidade' = 'CAIXA' AND (v_det->>'caixas')::int = 3 AND v_det->>'proximo' = 'DEVOLVER' AND v_det->>'sair' = 'ABAST_HU_EM_MAOS'
        AND v_det->>'devolver' = 'HU_DEVOLVIDA' AND (v_det->'p1'->>'disp')::numeric = 32 AND (v_det->'p1'->>'bloq')::numeric = 0
        AND (v_det->'pk'->>'total')::numeric = 18 AND v_det->'hu'->>'disp' = 'DISPONIVEL' AND v_det->'hu'->>'tam' = 'P'
        AND (v_det->>'hu_item')::numeric = 32 AND v_det->>'doc' = 'FINALIZADO';
    RAISE EXCEPTION USING ERRCODE = 'QA001', MESSAGE = jsonb_build_object('ok', v_ok, 'det', v_det)::text;
  EXCEPTION WHEN SQLSTATE 'QA001' THEN v_r := SQLERRM::jsonb; v_casos := v_casos || jsonb_build_object('caso', v_nome, 'ok', v_r->'ok', 'det', v_r->'det');
            WHEN OTHERS THEN v_casos := v_casos || jsonb_build_object('caso', v_nome, 'ok', false, 'erro', SQLERRM);
  END;

  -- 3 ───────── Via staging, dois papéis: empilhador desce, abastecedor leva, empilhador devolve a outro pulmão
  v_nome := '03 · via staging com dois papéis (posição liberada na descida, sobra em outro pulmão, sem permissão recusada)';
  BEGIN
    f := qa._abast_fixture('STAGING', 0, 50, 3, 20);
    PERFORM qa._abast_conceder(PERF_EMP, 'coletor.abastecimento', 'READ');
    PERFORM qa._abast_conceder(PERF_EMP, 'coletor.abastecimento.descer-hu', 'EXECUTE');
    PERFORM qa._abast_conceder(PERF_EMP, 'coletor.abastecimento.devolver-hu', 'EXECUTE');
    PERFORM qa._abast_conceder(PERF_ABS, 'coletor.abastecimento', 'READ');
    PERFORM qa._abast_conceder(PERF_ABS, 'coletor.abastecimento.abastecer', 'EXECUTE');
    PERFORM qa._abast_como(ADM);
    g := rpc_abastecimento_gerar((f->>'armazem')::uuid, 'CORRETIVO', ARRAY[(f->>'picking')::uuid], gen_random_uuid());
    t := (g->'dados'->'itens'->0->>'tarefa_id')::uuid; tdesc := (g->'dados'->'itens'->0->>'tarefa_descer_id')::uuid;
    PERFORM qa._abast_como(ABS);
    x := jsonb_build_object('abs_lista', rpc_coletor_abast_listar((f->>'armazem')::uuid)->'dados'->'contagem',
                            'abs_descer', rpc_coletor_abast_descer(tdesc, f->>'st_desc')->>'codigo');
    PERFORM qa._abast_como(EMP);
    x := x || jsonb_build_object('emp_lista', rpc_coletor_abast_listar((f->>'armazem')::uuid)->'dados'->'contagem',
                                 'conferir', rpc_coletor_abast_conferir_origem(tdesc, f->>'hu1_cod')->>'codigo',
                                 'staging_errado', rpc_coletor_abast_descer(tdesc, f->>'p3_desc')->>'codigo');
    d := rpc_coletor_abast_descer(tdesc, f->>'st_desc', NULL, gen_random_uuid());
    PERFORM qa._abast_como(NULL);
    x := x || jsonb_build_object('descer', d->>'codigo', 'proximo_emp', d->'dados'->>'proximo',
      'p1_apos', qa._abast_saldo((f->>'produto')::uuid, (f->>'p1')::uuid), 'st_apos', qa._abast_saldo((f->>'produto')::uuid, (f->>'staging')::uuid),
      'hu_end_st', (SELECT endereco_id = (f->>'staging')::uuid FROM hu WHERE id = (f->>'hu1')::uuid),
      'p1_livre', (public._fn_armz_pulmao_avaliar((f->>'tenant')::uuid, (f->>'armazem')::uuid, NULL, (f->>'p1')::uuid)->>'aceito'));
    PERFORM qa._abast_como(ABS);
    e := rpc_coletor_abast_entregar(t, f->>'pk_desc', 18, gen_random_uuid());
    tdev := (e->'dados'->>'tarefa_devolver_id')::uuid;
    x := x || jsonb_build_object('entregar', e->>'codigo', 'dev_com_abs', (SELECT count(*) FROM tarefa_atribuicao WHERE tarefa_id = tdev AND liberado_em IS NULL));
    PERFORM qa._abast_como(EMP);
    x := x || jsonb_build_object('opcoes', rpc_coletor_abast_devolver_opcoes(tdev, 'M')->'dados'->'estava_em'->>'aceito',
                                 'nao_cabe', rpc_coletor_abast_devolver(tdev, f->>'p3_desc', 'G')->>'codigo');
    d := rpc_coletor_abast_devolver(tdev, f->>'p3_desc', 'M', gen_random_uuid());
    PERFORM qa._abast_como(NULL);
    v_det := x || jsonb_build_object('devolver', d->>'codigo', 'trocado', d->'dados'->'destino_trocado',
      'p3', qa._abast_saldo((f->>'produto')::uuid, (f->>'p3')::uuid), 'st', qa._abast_saldo((f->>'produto')::uuid, (f->>'staging')::uuid),
      'pk', qa._abast_saldo((f->>'produto')::uuid, (f->>'picking')::uuid),
      'hu_end_p3', (SELECT endereco_id = (f->>'p3')::uuid FROM hu WHERE id = (f->>'hu1')::uuid),
      'doc', (SELECT status FROM abastecimento WHERE id = (g->'dados'->>'abastecimento_id')::uuid),
      'execs_sistema', (SELECT count(*) FROM tarefa_execucao WHERE tarefa_id IN (t, tdesc, tdev) AND executado_por = 'SISTEMA'));
    v_ok := (v_det->'abs_lista'->>'descer')::int = 0 AND v_det->>'abs_descer' = 'SEM_PERMISSAO' AND (v_det->'emp_lista'->>'descer')::int = 1
        AND v_det->>'conferir' = 'HU_CONFIRMADA' AND v_det->>'staging_errado' = 'STAGING_DIFERENTE' AND v_det->>'descer' = 'HU_NO_STAGING'
        AND v_det->>'proximo_emp' IS NULL AND (v_det->'p1_apos'->>'total')::numeric = 0 AND (v_det->'st_apos'->>'bloq')::numeric = 50
        AND (v_det->>'hu_end_st')::boolean AND (v_det->>'p1_livre')::boolean
        AND v_det->>'entregar' = 'ABASTECIMENTO_ENTREGUE' AND (v_det->>'dev_com_abs')::int = 0
        AND v_det->>'opcoes' = 'true' AND v_det->>'nao_cabe' = 'HU_NAO_CABE' AND v_det->>'devolver' = 'HU_DEVOLVIDA'
        AND (v_det->>'trocado')::boolean AND (v_det->'p3'->>'disp')::numeric = 32 AND (v_det->'st'->>'total')::numeric = 0
        AND (v_det->'pk'->>'total')::numeric = 18 AND (v_det->>'hu_end_p3')::boolean AND v_det->>'doc' = 'FINALIZADO';
    RAISE EXCEPTION USING ERRCODE = 'QA001', MESSAGE = jsonb_build_object('ok', v_ok, 'det', v_det)::text;
  EXCEPTION WHEN SQLSTATE 'QA001' THEN v_r := SQLERRM::jsonb; v_casos := v_casos || jsonb_build_object('caso', v_nome, 'ok', v_r->'ok', 'det', v_r->'det');
            WHEN OTHERS THEN v_casos := v_casos || jsonb_build_object('caso', v_nome, 'ok', false, 'erro', SQLERRM);
  END;

  -- 4 ───────── Via staging: a sobra é juntada a outra HU do mesmo produto
  v_nome := '04 · via staging, devolução juntando com outra HU (HU devolvida descartada, conteúdo na outra)';
  BEGIN
    f := qa._abast_fixture('STAGING', 0, 50, 3, 18, 0, 10);
    PERFORM qa._abast_como(ADM);
    g := rpc_abastecimento_gerar((f->>'armazem')::uuid, 'CORRETIVO', ARRAY[(f->>'picking')::uuid], gen_random_uuid());
    -- A HU2 (10 un., nível 1) é escolhida primeiro? Deve ser a HU1 por cobrir o alvo; a HU2 não cobre
    t := (g->'dados'->'itens'->0->>'tarefa_id')::uuid; tdesc := (g->'dados'->'itens'->0->>'tarefa_descer_id')::uuid;
    d := rpc_coletor_abast_descer(tdesc, f->>'st_desc', NULL, gen_random_uuid());
    e := rpc_coletor_abast_entregar(t, f->>'pk_desc', 18, gen_random_uuid());
    tdev := (e->'dados'->>'tarefa_devolver_id')::uuid;
    x := rpc_coletor_abast_devolver_opcoes(tdev);
    d := rpc_coletor_abast_devolver(tdev, f->>'hu2_cod', NULL, gen_random_uuid());
    PERFORM qa._abast_como(NULL);
    v_det := jsonb_build_object('hu_tarefa', g->'dados'->'itens'->0->>'hu', 'juntar_opcoes', jsonb_array_length(x->'dados'->'juntar_com'),
      'devolver', d->>'codigo', 'hu1', (SELECT status FROM hu WHERE id = (f->>'hu1')::uuid),
      'hu2_total', (SELECT sum(quantidade_total) FROM estoque_geral WHERE hu_id = (f->>'hu2')::uuid),
      'p2', qa._abast_saldo((f->>'produto')::uuid, (f->>'p2')::uuid), 'st', qa._abast_saldo((f->>'produto')::uuid, (f->>'staging')::uuid),
      'hu_item_hu2', (SELECT sum(quantidade) FROM hu_item WHERE hu_id = (f->>'hu2')::uuid),
      'eventos_hu1', (SELECT jsonb_agg(evento ORDER BY created_at) FROM hu_evento WHERE hu_id = (f->>'hu1')::uuid));
    v_ok := v_det->>'hu_tarefa' = f->>'hu1_cod' AND (v_det->>'juntar_opcoes')::int >= 1 AND v_det->>'devolver' = 'HU_JUNTADA'
        AND v_det->>'hu1' = 'DESCARTADA' AND (v_det->>'hu2_total')::numeric = 42 AND (v_det->'p2'->>'disp')::numeric = 42
        AND (v_det->'st'->>'total')::numeric = 0 AND (v_det->>'hu_item_hu2')::numeric = 32;
    RAISE EXCEPTION USING ERRCODE = 'QA001', MESSAGE = jsonb_build_object('ok', v_ok, 'det', v_det)::text;
  EXCEPTION WHEN SQLSTATE 'QA001' THEN v_r := SQLERRM::jsonb; v_casos := v_casos || jsonb_build_object('caso', v_nome, 'ok', v_r->'ok', 'det', v_r->'det');
            WHEN OTHERS THEN v_casos := v_casos || jsonb_build_object('caso', v_nome, 'ok', false, 'erro', SQLERRM);
  END;

  -- 5 ───────── Misto: o empilhador escolhe levar direto ao picking
  v_nome := '05 · misto, empilhador escolhe levar direto (descida sem staging, devolução na mesma pessoa)';
  BEGIN
    f := qa._abast_fixture('MISTO', 0, 50, 3, 20);
    PERFORM qa._abast_como(ADM);
    g := rpc_abastecimento_gerar((f->>'armazem')::uuid, 'CORRETIVO', ARRAY[(f->>'picking')::uuid], gen_random_uuid());
    t := (g->'dados'->'itens'->0->>'tarefa_id')::uuid; tdesc := (g->'dados'->'itens'->0->>'tarefa_descer_id')::uuid;
    x := rpc_coletor_abast_listar((f->>'armazem')::uuid, 'DESCER')->'dados'->'itens'->0;
    d := rpc_coletor_abast_descer(tdesc, NULL, 'DIRETO', gen_random_uuid());
    e := rpc_coletor_abast_entregar(t, f->>'pk_desc', 18, gen_random_uuid());
    tdev := (e->'dados'->>'tarefa_devolver_id')::uuid;
    c := rpc_coletor_abast_devolver(tdev, f->>'p1_desc', NULL, gen_random_uuid());
    PERFORM qa._abast_como(NULL);
    v_det := jsonb_build_object('pode_escolher', x->'pode_escolher_modo', 'sugere_direto', x->'sugere_direto', 'descer', d->>'codigo',
      'modo_exec', (SELECT modo_execucao FROM abast_tarefa WHERE tarefa_id = t), 'entregar', e->>'codigo',
      'dev_com_mesmo', (SELECT count(*) FROM tarefa_atribuicao ta JOIN usuario u ON u.id = ta.usuario_id
                         WHERE ta.tarefa_id = tdev AND u.auth_user_id = ADM), 'devolver', c->>'codigo',
      'st', qa._abast_saldo((f->>'produto')::uuid, (f->>'staging')::uuid), 'p1', qa._abast_saldo((f->>'produto')::uuid, (f->>'p1')::uuid));
    v_ok := (v_det->>'pode_escolher')::boolean AND NOT (v_det->>'sugere_direto')::boolean AND v_det->>'descer' = 'HU_COM_VOCE'
        AND v_det->>'modo_exec' = 'DIRETO' AND v_det->>'entregar' = 'ABASTECIMENTO_ENTREGUE' AND (v_det->>'dev_com_mesmo')::int = 1
        AND v_det->>'devolver' = 'HU_DEVOLVIDA' AND (v_det->'st'->>'total')::numeric = 0 AND (v_det->'p1'->>'disp')::numeric = 32;
    RAISE EXCEPTION USING ERRCODE = 'QA001', MESSAGE = jsonb_build_object('ok', v_ok, 'det', v_det)::text;
  EXCEPTION WHEN SQLSTATE 'QA001' THEN v_r := SQLERRM::jsonb; v_casos := v_casos || jsonb_build_object('caso', v_nome, 'ok', v_r->'ok', 'det', v_r->'det');
            WHEN OTHERS THEN v_casos := v_casos || jsonb_build_object('caso', v_nome, 'ok', false, 'erro', SQLERRM);
  END;

  -- 6 ───────── Cancelar antes da descida devolve a reserva
  v_nome := '06 · cancelar antes da descida (saldo volta ao disponível, documento cancelado)';
  BEGIN
    f := qa._abast_fixture('STAGING', 0, 50, 3, 20);
    PERFORM qa._abast_como(ADM);
    g := rpc_abastecimento_gerar((f->>'armazem')::uuid, 'CORRETIVO', ARRAY[(f->>'picking')::uuid], gen_random_uuid());
    PERFORM qa._abast_como(NULL);
    x := jsonb_build_object('p1_reservado', qa._abast_saldo((f->>'produto')::uuid, (f->>'p1')::uuid));
    PERFORM qa._abast_como(ADM);
    c := rpc_abastecimento_cancelar((g->'dados'->>'abastecimento_id')::uuid, 'teste');
    PERFORM qa._abast_como(NULL);
    v_det := x || jsonb_build_object('cancelar', c->>'codigo', 'p1', qa._abast_saldo((f->>'produto')::uuid, (f->>'p1')::uuid),
      'doc', (SELECT status FROM abastecimento WHERE id = (g->'dados'->>'abastecimento_id')::uuid),
      'tarefas_abertas', (SELECT count(*) FROM tarefa WHERE id_documento_origem = (g->'dados'->>'abastecimento_id')::uuid AND status NOT IN ('CONCLUIDA', 'CANCELADA')),
      'reservas', (SELECT count(*) FROM abast_reserva ar JOIN abast_tarefa a ON a.tarefa_id = ar.tarefa_id
                    WHERE a.abastecimento_id = (g->'dados'->>'abastecimento_id')::uuid AND ar.ativa));
    v_ok := (v_det->'p1_reservado'->>'bloq')::numeric = 18 AND v_det->>'cancelar' = 'ABASTECIMENTO_CANCELADO'
        AND (v_det->'p1'->>'disp')::numeric = 50 AND (v_det->'p1'->>'bloq')::numeric = 0 AND v_det->>'doc' = 'CANCELADO'
        AND (v_det->>'tarefas_abertas')::int = 0 AND (v_det->>'reservas')::int = 0;
    RAISE EXCEPTION USING ERRCODE = 'QA001', MESSAGE = jsonb_build_object('ok', v_ok, 'det', v_det)::text;
  EXCEPTION WHEN SQLSTATE 'QA001' THEN v_r := SQLERRM::jsonb; v_casos := v_casos || jsonb_build_object('caso', v_nome, 'ok', v_r->'ok', 'det', v_r->'det');
            WHEN OTHERS THEN v_casos := v_casos || jsonb_build_object('caso', v_nome, 'ok', false, 'erro', SQLERRM);
  END;

  -- 7 ───────── Cancelar com a HU no staging abre a devolução
  v_nome := '07 · cancelar com a HU no staging (devolução obrigatória, documento só fecha quando a HU volta)';
  BEGIN
    f := qa._abast_fixture('STAGING', 0, 50, 3, 20);
    PERFORM qa._abast_como(ADM);
    g := rpc_abastecimento_gerar((f->>'armazem')::uuid, 'CORRETIVO', ARRAY[(f->>'picking')::uuid], gen_random_uuid());
    t := (g->'dados'->'itens'->0->>'tarefa_id')::uuid; tdesc := (g->'dados'->'itens'->0->>'tarefa_descer_id')::uuid;
    d := rpc_coletor_abast_descer(tdesc, f->>'st_desc', NULL, gen_random_uuid());
    c := rpc_coletor_abast_sair(t);
    c := rpc_abastecimento_cancelar((g->'dados'->>'abastecimento_id')::uuid);
    PERFORM qa._abast_como(NULL);
    tdev := (SELECT tarefa_devolver_id FROM abast_tarefa WHERE tarefa_id = t);
    x := jsonb_build_object('cancelar', c->>'codigo', 'aguardando', c->'dados'->'aguardando_devolucao',
      'etapa', (SELECT etapa FROM abast_tarefa WHERE tarefa_id = t), 'doc_meio', (SELECT status FROM abastecimento WHERE id = (g->'dados'->>'abastecimento_id')::uuid),
      'st_bloq', qa._abast_saldo((f->>'produto')::uuid, (f->>'staging')::uuid));
    BEGIN
      UPDATE tarefa SET status = 'CANCELADA' WHERE id = tdev;
      x := x || jsonb_build_object('cancelar_dev', 'PERMITIU');
    EXCEPTION WHEN OTHERS THEN x := x || jsonb_build_object('cancelar_dev', CASE WHEN SQLERRM LIKE '%ABAST_DEVOLUCAO_OBRIGATORIA%' THEN 'RECUSOU' ELSE SQLERRM END);
    END;
    PERFORM qa._abast_como(ADM);
    d := rpc_coletor_abast_devolver(tdev, f->>'p1_desc', NULL, gen_random_uuid());
    PERFORM qa._abast_como(NULL);
    v_det := x || jsonb_build_object('devolver', d->>'codigo', 'p1', qa._abast_saldo((f->>'produto')::uuid, (f->>'p1')::uuid),
      'doc_fim', (SELECT status FROM abastecimento WHERE id = (g->'dados'->>'abastecimento_id')::uuid));
    v_ok := v_det->>'cancelar' = 'ABASTECIMENTO_CANCELADO' AND (v_det->>'aguardando')::int = 1 AND v_det->>'etapa' = 'AGUARDANDO_DEVOLUCAO'
        AND v_det->>'doc_meio' = 'EM_EXECUCAO' AND (v_det->'st_bloq'->>'bloq')::numeric = 50 AND v_det->>'cancelar_dev' = 'RECUSOU'
        AND v_det->>'devolver' = 'HU_DEVOLVIDA' AND (v_det->'p1'->>'disp')::numeric = 50 AND v_det->>'doc_fim' = 'CANCELADO';
    RAISE EXCEPTION USING ERRCODE = 'QA001', MESSAGE = jsonb_build_object('ok', v_ok, 'det', v_det)::text;
  EXCEPTION WHEN SQLSTATE 'QA001' THEN v_r := SQLERRM::jsonb; v_casos := v_casos || jsonb_build_object('caso', v_nome, 'ok', v_r->'ok', 'det', v_r->'det');
            WHEN OTHERS THEN v_casos := v_casos || jsonb_build_object('caso', v_nome, 'ok', false, 'erro', SQLERRM);
  END;

  -- 8 ───────── Modo direto em execução não cancela
  v_nome := '08 · cancelar recusado no modo direto com a HU nas mãos do empilhador';
  BEGIN
    f := qa._abast_fixture('DIRETO', 0, 50, 3, 20);
    PERFORM qa._abast_como(ADM);
    g := rpc_abastecimento_gerar((f->>'armazem')::uuid, 'CORRETIVO', ARRAY[(f->>'picking')::uuid], gen_random_uuid());
    t := (g->'dados'->'itens'->0->>'tarefa_id')::uuid;
    c := rpc_coletor_abast_conferir_origem(t, f->>'hu1_cod');
    x := rpc_abastecimento_cancelar((g->'dados'->>'abastecimento_id')::uuid);
    PERFORM qa._abast_como(NULL);
    v_det := jsonb_build_object('cancelar', x->>'codigo', 'tarefa', (SELECT status FROM tarefa WHERE id = t));
    v_ok := v_det->>'cancelar' = 'ABAST_EM_EXECUCAO' AND v_det->>'tarefa' = 'EM_ANDAMENTO';
    RAISE EXCEPTION USING ERRCODE = 'QA001', MESSAGE = jsonb_build_object('ok', v_ok, 'det', v_det)::text;
  EXCEPTION WHEN SQLSTATE 'QA001' THEN v_r := SQLERRM::jsonb; v_casos := v_casos || jsonb_build_object('caso', v_nome, 'ok', v_r->'ok', 'det', v_r->'det');
            WHEN OTHERS THEN v_casos := v_casos || jsonb_build_object('caso', v_nome, 'ok', false, 'erro', SQLERRM);
  END;

  -- 9 ───────── Mistura de lote: na geração e de novo na entrega
  v_nome := '09 · mistura de lote proibida (fica na fila com o motivo; entrega recusada se o picking mudou)';
  BEGIN
    UPDATE regra_armazenagem SET permite_mistura_lote = false WHERE armazem_id = '156a8a02-683a-420c-9bf2-b647a1ee486d' AND ativo;
    f := qa._abast_fixture('DIRETO', 1, 18, 1, 100, 2, 0, 'LOTE', 'B', 'A');
    PERFORM qa._abast_como(ADM);
    x := rpc_abastecimento_simular((f->>'armazem')::uuid, 'CORRETIVO', ARRAY[(f->>'produto')::uuid]);
    g := rpc_abastecimento_gerar((f->>'armazem')::uuid, 'CORRETIVO', ARRAY[(f->>'picking')::uuid], gen_random_uuid());
    v_det := jsonb_build_object('motivo', x->'dados'->'sem_origem'->0->>'motivo', 'tarefas', x->'dados'->'resumo'->'tarefas', 'gerar', g->>'codigo');
    -- picking vazio na geração; outro lote chega antes da entrega
    PERFORM qa._abast_como(NULL);
    DELETE FROM estoque_geral WHERE produto_id = (f->>'produto')::uuid AND endereco_id = (f->>'picking')::uuid;
    PERFORM qa._abast_como(ADM);
    g := rpc_abastecimento_gerar((f->>'armazem')::uuid, 'CORRETIVO', ARRAY[(f->>'picking')::uuid], gen_random_uuid());
    t := (g->'dados'->'itens'->0->>'tarefa_id')::uuid;
    PERFORM qa._abast_como(NULL);
    INSERT INTO estoque_geral (tenant_id, empresa_id, produto_id, endereco_id, hu_id, lote, data_validade, data_fabricacao,
      quantidade_disponivel, quantidade_bloqueada, quantidade_total)
    VALUES ((f->>'tenant')::uuid, (f->>'empresa')::uuid, (f->>'produto')::uuid, (f->>'picking')::uuid, hu_padrao(), 'A', current_date + 200, DATE '1900-01-01', 1, 0, 1);
    PERFORM qa._abast_como(ADM);
    e := rpc_coletor_abast_entregar(t, f->>'pk_desc', 18, gen_random_uuid());
    PERFORM qa._abast_como(NULL);
    v_det := v_det || jsonb_build_object('gerar_vazio', g->>'codigo', 'entregar', e->>'codigo',
      'p1', qa._abast_saldo((f->>'produto')::uuid, (f->>'p1')::uuid), 'pk', qa._abast_saldo((f->>'produto')::uuid, (f->>'picking')::uuid));
    v_ok := v_det->>'motivo' = 'Lote diferente do picking' AND (v_det->>'tarefas')::int = 0 AND v_det->>'gerar' = 'ABASTECIMENTO_SEM_ORIGEM'
        AND v_det->>'gerar_vazio' = 'ABASTECIMENTO_GERADO' AND v_det->>'entregar' = 'MISTURA_LOTE'
        AND (v_det->'p1'->>'total')::numeric = 18 AND (v_det->'pk'->>'total')::numeric = 1;
    RAISE EXCEPTION USING ERRCODE = 'QA001', MESSAGE = jsonb_build_object('ok', v_ok, 'det', v_det)::text;
  EXCEPTION WHEN SQLSTATE 'QA001' THEN v_r := SQLERRM::jsonb; v_casos := v_casos || jsonb_build_object('caso', v_nome, 'ok', v_r->'ok', 'det', v_r->'det');
            WHEN OTHERS THEN v_casos := v_casos || jsonb_build_object('caso', v_nome, 'ok', false, 'erro', SQLERRM);
  END;

  -- 10 ───────── Mistura de produto proibida
  v_nome := '10 · mistura de produto proibida (outro SKU no picking recusa a entrega)';
  BEGIN
    UPDATE regra_armazenagem SET permite_mistura_sku = false WHERE armazem_id = '156a8a02-683a-420c-9bf2-b647a1ee486d' AND ativo;
    f := qa._abast_fixture('DIRETO', 1, 18, 1, 100);
    PERFORM qa._abast_como(ADM);
    g := rpc_abastecimento_gerar((f->>'armazem')::uuid, 'CORRETIVO', ARRAY[(f->>'picking')::uuid], gen_random_uuid());
    t := (g->'dados'->'itens'->0->>'tarefa_id')::uuid;
    PERFORM qa._abast_como(NULL);
    INSERT INTO estoque_geral (tenant_id, empresa_id, produto_id, endereco_id, hu_id, quantidade_disponivel, quantidade_bloqueada, quantidade_total)
    SELECT (f->>'tenant')::uuid, (f->>'empresa')::uuid, p.id, (f->>'picking')::uuid, hu_padrao(), 3, 0, 3
      FROM produto p WHERE p.tenant_id = (f->>'tenant')::uuid AND p.sku = '5050328' LIMIT 1;
    PERFORM qa._abast_como(ADM);
    e := rpc_coletor_abast_entregar(t, f->>'pk_desc', 18, gen_random_uuid());
    PERFORM qa._abast_como(NULL);
    v_det := jsonb_build_object('gerar', g->>'codigo', 'entregar', e->>'codigo', 'mensagem', e->>'mensagem');
    v_ok := v_det->>'gerar' = 'ABASTECIMENTO_GERADO' AND v_det->>'entregar' = 'MISTURA_PRODUTO';
    RAISE EXCEPTION USING ERRCODE = 'QA001', MESSAGE = jsonb_build_object('ok', v_ok, 'det', v_det)::text;
  EXCEPTION WHEN SQLSTATE 'QA001' THEN v_r := SQLERRM::jsonb; v_casos := v_casos || jsonb_build_object('caso', v_nome, 'ok', v_r->'ok', 'det', v_r->'det');
            WHEN OTHERS THEN v_casos := v_casos || jsonb_build_object('caso', v_nome, 'ok', false, 'erro', SQLERRM);
  END;

  -- 11 ───────── Idempotência: mesma operação duas vezes
  v_nome := '11 · id de operação repetido (gerar e entregar uma vez só)';
  BEGIN
    f := qa._abast_fixture('DIRETO', 1, 50, 1, 20);
    PERFORM qa._abast_como(ADM);
    op := gen_random_uuid();
    g := rpc_abastecimento_gerar((f->>'armazem')::uuid, 'CORRETIVO', ARRAY[(f->>'picking')::uuid], op);
    g2 := rpc_abastecimento_gerar((f->>'armazem')::uuid, 'CORRETIVO', ARRAY[(f->>'picking')::uuid], op);
    t := (g->'dados'->'itens'->0->>'tarefa_id')::uuid;
    op := gen_random_uuid();
    e := rpc_coletor_abast_entregar(t, f->>'pk_desc', 12, op);
    x := rpc_coletor_abast_entregar(t, f->>'pk_desc', 12, op);
    PERFORM qa._abast_como(NULL);
    v_det := jsonb_build_object('mesmo_doc', g->'dados'->>'abastecimento_id' = g2->'dados'->>'abastecimento_id', 'repetida_gerar', g2->'repetida',
      'docs', (SELECT count(*) FROM abastecimento WHERE origem_tarefa_id IS NULL AND id IN (SELECT abastecimento_id FROM abast_tarefa WHERE produto_id = (f->>'produto')::uuid)),
      'repetida_entregar', x->'repetida', 'pk', qa._abast_saldo((f->>'produto')::uuid, (f->>'picking')::uuid),
      'p1', qa._abast_saldo((f->>'produto')::uuid, (f->>'p1')::uuid));
    v_ok := (v_det->>'mesmo_doc')::boolean AND (v_det->>'repetida_gerar')::boolean AND (v_det->>'docs')::int = 1
        AND (v_det->>'repetida_entregar')::boolean AND (v_det->'pk'->>'total')::numeric = 12 AND (v_det->'p1'->>'disp')::numeric = 38;
    RAISE EXCEPTION USING ERRCODE = 'QA001', MESSAGE = jsonb_build_object('ok', v_ok, 'det', v_det)::text;
  EXCEPTION WHEN SQLSTATE 'QA001' THEN v_r := SQLERRM::jsonb; v_casos := v_casos || jsonb_build_object('caso', v_nome, 'ok', v_r->'ok', 'det', v_r->'det');
            WHEN OTHERS THEN v_casos := v_casos || jsonb_build_object('caso', v_nome, 'ok', false, 'erro', SQLERRM);
  END;

  -- 12 ───────── Troca de HU na coleta
  v_nome := '12 · troca de HU na coleta (reserva muda de linha, retirada sai da HU lida)';
  BEGIN
    f := qa._abast_fixture('DIRETO', 1, 30, 1, 18, 0, 40);
    PERFORM qa._abast_como(ADM);
    g := rpc_abastecimento_gerar((f->>'armazem')::uuid, 'CORRETIVO', ARRAY[(f->>'picking')::uuid], gen_random_uuid());
    t := (g->'dados'->'itens'->0->>'tarefa_id')::uuid;
    c := rpc_coletor_abast_conferir_origem(t, f->>'hu2_cod');
    e := rpc_coletor_abast_entregar(t, f->>'pk_desc', 18, gen_random_uuid());
    PERFORM qa._abast_como(NULL);
    v_det := jsonb_build_object('hu_planejada', g->'dados'->'itens'->0->>'hu', 'conferir', c->>'codigo', 'entregar', e->>'codigo',
      'p1', qa._abast_saldo((f->>'produto')::uuid, (f->>'p1')::uuid), 'p2', qa._abast_saldo((f->>'produto')::uuid, (f->>'p2')::uuid));
    v_ok := v_det->>'hu_planejada' = f->>'hu1_cod' AND v_det->>'conferir' = 'HU_TROCADA' AND v_det->>'entregar' = 'ABASTECIMENTO_ENTREGUE'
        AND (v_det->'p1'->>'disp')::numeric = 30 AND (v_det->'p1'->>'bloq')::numeric = 0 AND (v_det->'p2'->>'total')::numeric = 22;
    RAISE EXCEPTION USING ERRCODE = 'QA001', MESSAGE = jsonb_build_object('ok', v_ok, 'det', v_det)::text;
  EXCEPTION WHEN SQLSTATE 'QA001' THEN v_r := SQLERRM::jsonb; v_casos := v_casos || jsonb_build_object('caso', v_nome, 'ok', v_r->'ok', 'det', v_r->'det');
            WHEN OTHERS THEN v_casos := v_casos || jsonb_build_object('caso', v_nome, 'ok', false, 'erro', SQLERRM);
  END;

  -- 13 ───────── Reativo: pedido da separação vira tarefa urgente
  v_nome := '13 · reativo (pedido da separação gera tarefa urgente; segundo pedido não duplica)';
  BEGIN
    f := qa._abast_fixture('DIRETO', 1, 50, 1, 20, 15);
    INSERT INTO tarefa (tenant_id, empresa_id, tipo_tarefa_id, produto_id, id_local_origem, quantidade_requerida, armazem_id, status)
    VALUES ((f->>'tenant')::uuid, (f->>'empresa')::uuid, 'd02db562-04f9-4a71-bcd9-af827623b1f7', (f->>'produto')::uuid,
            (f->>'picking')::uuid, 25, (f->>'armazem')::uuid, 'CRIADA') RETURNING id INTO v_sep;
    PERFORM qa._abast_como(ADM);
    c := rpc_separacao_solicitar_abastecimento((f->>'tenant')::uuid, v_sep, NULL, 'falta no picking');
    x := rpc_separacao_solicitar_abastecimento((f->>'tenant')::uuid, v_sep, NULL, NULL);
    PERFORM qa._abast_como(NULL);
    v_doc := (c->'dados'->>'abastecimento_id')::uuid;
    v_det := jsonb_build_object('primeiro', c->>'codigo', 'segundo', x->>'codigo',
      'tipo', (SELECT tipo FROM abastecimento WHERE id = v_doc), 'origem', (SELECT origem_tarefa_id = v_sep FROM abastecimento WHERE id = v_doc),
      'prioridade', (SELECT prioridade_tarefa FROM tarefa WHERE id_documento_origem = v_doc LIMIT 1),
      'qtd', (SELECT sum(quantidade_planejada) FROM abast_tarefa WHERE abastecimento_id = v_doc));
    v_ok := v_det->>'primeiro' = 'ABASTECIMENTO_GERADO' AND v_det->>'segundo' = 'ABASTECIMENTO_A_CAMINHO' AND v_det->>'tipo' = 'REATIVO'
        AND (v_det->>'origem')::boolean AND v_det->>'prioridade' = 'URGENTE' AND (v_det->>'qtd')::numeric >= 10;
    RAISE EXCEPTION USING ERRCODE = 'QA001', MESSAGE = jsonb_build_object('ok', v_ok, 'det', v_det)::text;
  EXCEPTION WHEN SQLSTATE 'QA001' THEN v_r := SQLERRM::jsonb; v_casos := v_casos || jsonb_build_object('caso', v_nome, 'ok', v_r->'ok', 'det', v_r->'det');
            WHEN OTHERS THEN v_casos := v_casos || jsonb_build_object('caso', v_nome, 'ok', false, 'erro', SQLERRM);
  END;

  -- 14 ───────── Tela antiga: gerar, coletar e entregar saldo de HU (o defeito de hoje: ESTOQUE_INEXISTENTE)
  v_nome := '14 · tela antiga com HU (fn_gerar_abastecimento + coleta + entrega concluem sem saldo preso)';
  BEGIN
    f := qa._abast_fixture('DIRETO', 1, 50, 1, 20);
    PERFORM qa._abast_como(ADM);
    x := fn_gerar_abastecimento((f->>'tenant')::uuid, (f->>'empresa')::uuid, (f->>'armazem')::uuid, 'CORRETIVO', NULL, true, NULL);
    g := fn_gerar_abastecimento((f->>'tenant')::uuid, (f->>'empresa')::uuid, (f->>'armazem')::uuid, 'CORRETIVO', NULL, false,
           jsonb_build_array(jsonb_build_object('destino', f->>'picking')));
    PERFORM qa._abast_como(NULL);
    t := (SELECT tarefa_id FROM abast_tarefa WHERE abastecimento_id = (g->'dados'->>'abastecimento_id')::uuid LIMIT 1);
    PERFORM qa._abast_como(ADM);
    c := rpc_coletor_abastecimento_confirmar_coleta((f->>'tenant')::uuid, (f->>'empresa')::uuid, t, (f->>'p1')::uuid, 18, NULL);
    e := rpc_coletor_abastecimento_confirmar_entrega((f->>'tenant')::uuid, (f->>'empresa')::uuid, t, (c->'dados'->>'execucao_id')::uuid,
           (f->>'picking')::uuid, 18, NULL);
    PERFORM qa._abast_como(NULL);
    v_det := jsonb_build_object('simular_tem_item', EXISTS (SELECT 1 FROM jsonb_array_elements(x->'dados') i WHERE i->>'destino' = f->>'picking'),
      'gerar', g->>'codigo', 'coleta', c->>'codigo', 'entrega', e->>'codigo',
      'pk', qa._abast_saldo((f->>'produto')::uuid, (f->>'picking')::uuid), 'p1', qa._abast_saldo((f->>'produto')::uuid, (f->>'p1')::uuid));
    v_ok := (v_det->>'simular_tem_item')::boolean AND v_det->>'gerar' = 'ABASTECIMENTO_GERADO' AND v_det->>'coleta' = 'COLETA_CONFIRMADA'
        AND v_det->>'entrega' = 'ABASTECIMENTO_CONCLUIDO' AND (v_det->'pk'->>'total')::numeric = 18
        AND (v_det->'p1'->>'disp')::numeric = 32 AND (v_det->'p1'->>'bloq')::numeric = 0;
    RAISE EXCEPTION USING ERRCODE = 'QA001', MESSAGE = jsonb_build_object('ok', v_ok, 'det', v_det)::text;
  EXCEPTION WHEN SQLSTATE 'QA001' THEN v_r := SQLERRM::jsonb; v_casos := v_casos || jsonb_build_object('caso', v_nome, 'ok', v_r->'ok', 'det', v_r->'det');
            WHEN OTHERS THEN v_casos := v_casos || jsonb_build_object('caso', v_nome, 'ok', false, 'erro', SQLERRM);
  END;

  -- 15 ───────── Tela antiga, tarefa anterior ao plano com duas HUs no endereço
  v_nome := '15 · tarefa antiga com duas HUs no endereço (HU_OBRIGATORIA, nada bloqueado)';
  BEGIN
    f := qa._abast_fixture('DIRETO', 1, 30, 1, 20, 0, 40);
    UPDATE estoque_geral SET endereco_id = (f->>'p1')::uuid WHERE hu_id = (f->>'hu2')::uuid;
    INSERT INTO abastecimento (tenant_id, empresa_id, armazem_id, tipo, status, total_tarefas, total_itens)
    VALUES ((f->>'tenant')::uuid, (f->>'empresa')::uuid, (f->>'armazem')::uuid, 'CORRETIVO', 'GERADO', 1, 20) RETURNING id INTO v_doc;
    INSERT INTO tarefa (tenant_id, empresa_id, tipo_tarefa_id, produto_id, id_local_origem, id_local_destino, quantidade_requerida,
      armazem_id, id_documento_origem, status)
    SELECT (f->>'tenant')::uuid, (f->>'empresa')::uuid, tt.id, (f->>'produto')::uuid, (f->>'p1')::uuid, (f->>'picking')::uuid, 20,
           (f->>'armazem')::uuid, v_doc, 'CRIADA'
      FROM tipo_tarefa tt WHERE tt.tenant_id = (f->>'tenant')::uuid AND tt.codigo = 'ABAST'
    RETURNING id INTO t;
    PERFORM qa._abast_como(ADM);
    c := rpc_coletor_abastecimento_confirmar_coleta((f->>'tenant')::uuid, (f->>'empresa')::uuid, t, (f->>'p1')::uuid, 18, NULL);
    PERFORM qa._abast_como(NULL);
    v_det := jsonb_build_object('coleta', c->>'codigo', 'p1', qa._abast_saldo((f->>'produto')::uuid, (f->>'p1')::uuid));
    v_ok := v_det->>'coleta' = 'HU_OBRIGATORIA' AND (v_det->'p1'->>'bloq')::numeric = 0;
    RAISE EXCEPTION USING ERRCODE = 'QA001', MESSAGE = jsonb_build_object('ok', v_ok, 'det', v_det)::text;
  EXCEPTION WHEN SQLSTATE 'QA001' THEN v_r := SQLERRM::jsonb; v_casos := v_casos || jsonb_build_object('caso', v_nome, 'ok', v_r->'ok', 'det', v_r->'det');
            WHEN OTHERS THEN v_casos := v_casos || jsonb_build_object('caso', v_nome, 'ok', false, 'erro', SQLERRM);
  END;

  -- 16 ───────── Configuração do armazém
  v_nome := '16 · configuração (staging obrigatório, staging não pode ser picking, troca recusada com HU no staging)';
  BEGIN
    f := qa._abast_fixture('STAGING', 0, 50, 3, 20);
    x := '{}'::jsonb;
    BEGIN UPDATE armazem_config SET endereco_staging_id = NULL WHERE armazem_id = (f->>'armazem')::uuid; x := x || '{"sem_staging":"PERMITIU"}';
    EXCEPTION WHEN OTHERS THEN x := x || jsonb_build_object('sem_staging', (SQLERRM::jsonb)->>'codigo'); END;
    BEGIN UPDATE armazem_config SET endereco_staging_id = (f->>'picking')::uuid WHERE armazem_id = (f->>'armazem')::uuid; x := x || '{"staging_picking":"PERMITIU"}';
    EXCEPTION WHEN OTHERS THEN x := x || jsonb_build_object('staging_picking', (SQLERRM::jsonb)->>'codigo'); END;
    PERFORM qa._abast_como(ADM);
    g := rpc_abastecimento_gerar((f->>'armazem')::uuid, 'CORRETIVO', ARRAY[(f->>'picking')::uuid], gen_random_uuid());
    d := rpc_coletor_abast_descer((g->'dados'->'itens'->0->>'tarefa_descer_id')::uuid, f->>'st_desc', NULL, gen_random_uuid());
    PERFORM qa._abast_como(NULL);
    BEGIN UPDATE armazem_config SET abast_modo = 'DIRETO' WHERE armazem_id = (f->>'armazem')::uuid; x := x || '{"troca_modo":"PERMITIU"}';
    EXCEPTION WHEN OTHERS THEN x := x || jsonb_build_object('troca_modo', (SQLERRM::jsonb)->>'codigo'); END;
    x := x || jsonb_build_object('staging_como_pulmao', public._fn_armz_pulmao_avaliar((f->>'tenant')::uuid, (f->>'armazem')::uuid, NULL, (f->>'staging')::uuid)->>'codigo');
    v_det := x;
    v_ok := v_det->>'sem_staging' = 'ABAST_STAGING_OBRIGATORIO' AND v_det->>'staging_picking' = 'ABAST_STAGING_PICKING'
        AND v_det->>'troca_modo' = 'ABAST_HU_NO_STAGING' AND v_det->>'staging_como_pulmao' = 'ENDERECO_STAGING';
    RAISE EXCEPTION USING ERRCODE = 'QA001', MESSAGE = jsonb_build_object('ok', v_ok, 'det', v_det)::text;
  EXCEPTION WHEN SQLSTATE 'QA001' THEN v_r := SQLERRM::jsonb; v_casos := v_casos || jsonb_build_object('caso', v_nome, 'ok', v_r->'ok', 'det', v_r->'det');
            WHEN OTHERS THEN v_casos := v_casos || jsonb_build_object('caso', v_nome, 'ok', false, 'erro', SQLERRM);
  END;

  -- 17 ───────── Simular e gerar dão a mesma sugestão; preventivo usa a demanda
  v_nome := '17 · simulação igual à geração e o que mudou entre as duas';
  BEGIN
    f := qa._abast_fixture('DIRETO', 1, 50, 1, 20, 0, 40);
    PERFORM qa._abast_como(ADM);
    x := rpc_abastecimento_simular((f->>'armazem')::uuid, 'CORRETIVO', NULL, ARRAY[(f->>'picking')::uuid]);
    g := rpc_abastecimento_gerar((f->>'armazem')::uuid, 'CORRETIVO', ARRAY[(f->>'picking')::uuid], gen_random_uuid(), NULL, NULL,
           jsonb_build_array(jsonb_build_object('picking_endereco_id', f->>'picking', 'quantidade', 99)));
    PERFORM qa._abast_como(NULL);
    v_det := jsonb_build_object('sim', (SELECT sum((i->>'quantidade')::numeric) FROM jsonb_array_elements(x->'dados'->'itens') i),
      'ger', g->'dados'->'total_itens', 'mudancas', g->'dados'->'mudancas');
    v_ok := (v_det->>'sim')::numeric = (v_det->>'ger')::numeric AND jsonb_array_length(v_det->'mudancas') = 1
        AND (v_det->'mudancas'->0->>'simulado')::numeric = 99;
    RAISE EXCEPTION USING ERRCODE = 'QA001', MESSAGE = jsonb_build_object('ok', v_ok, 'det', v_det)::text;
  EXCEPTION WHEN SQLSTATE 'QA001' THEN v_r := SQLERRM::jsonb; v_casos := v_casos || jsonb_build_object('caso', v_nome, 'ok', v_r->'ok', 'det', v_r->'det');
            WHEN OTHERS THEN v_casos := v_casos || jsonb_build_object('caso', v_nome, 'ok', false, 'erro', SQLERRM);
  END;

  -- 18 ───────── Painel, fila, detalhe, permissões e outro tenant
  v_nome := '18 · painel/fila/detalhe respondem; sem ação de gerar recusa; armazém e documento de outro tenant não aparecem';
  BEGIN
    f := qa._abast_fixture('STAGING', 0, 50, 3, 20);
    PERFORM qa._abast_como(ADM);
    g := rpc_abastecimento_gerar((f->>'armazem')::uuid, 'CORRETIVO', ARRAY[(f->>'picking')::uuid], gen_random_uuid());
    d := rpc_coletor_abast_descer((g->'dados'->'itens'->0->>'tarefa_descer_id')::uuid, f->>'st_desc', NULL, gen_random_uuid());
    x := jsonb_build_object('painel', rpc_abastecimento_painel((f->>'armazem')::uuid)->'dados'->'indicadores',
      'fila', rpc_abastecimento_fila((f->>'armazem')::uuid)->>'sucesso',
      'detalhe', jsonb_array_length(rpc_abastecimento_detalhe((g->'dados'->>'abastecimento_id')::uuid)->'dados'->'tarefas'),
      'outro_armazem', rpc_abastecimento_painel(v_arm_outro)->>'codigo');
    PERFORM qa._abast_como(NULL);
    INSERT INTO abastecimento (tenant_id, empresa_id, armazem_id, tipo, status, total_tarefas, total_itens)
    SELECT a.tenant_id, a.empresa_id, a.id, 'CORRETIVO', 'GERADO', 0, 0 FROM armazem a WHERE a.id = v_arm_outro RETURNING id INTO v_doc;
    PERFORM qa._abast_como(ADM);
    x := x || jsonb_build_object('outro_doc', rpc_abastecimento_detalhe(v_doc)->>'codigo');
    PERFORM qa._abast_como(NULL);
    DELETE FROM perfil_permissao pp USING permissao p, modulo m
     WHERE pp.perfil_id = PERF_ABS AND p.id = pp.permissao_id AND m.id = p.modulo_id
       AND m.codigo IN ('web.atividades.abastecimento.gerar', 'web.atividades.mov-saida.abastecer');
    PERFORM qa._abast_como(SEMP);
    BEGIN
      c := rpc_abastecimento_gerar((f->>'armazem')::uuid, 'CORRETIVO', ARRAY[(f->>'picking')::uuid], gen_random_uuid());
      x := x || jsonb_build_object('sem_acao', c->>'codigo');
    EXCEPTION WHEN OTHERS THEN x := x || jsonb_build_object('sem_acao', (SQLERRM::jsonb)->>'codigo');
    END;
    x := x || jsonb_build_object('sem_permissao_coletor', rpc_coletor_abast_listar((f->>'armazem')::uuid)->>'codigo');
    PERFORM qa._abast_como(NULL);
    v_det := x;
    -- >= 1: o armazém do QA pode ter abastecimentos de teste manual abertos (o painel é do armazém inteiro)
    v_ok := (v_det->'painel'->>'hus_staging')::int >= 1 AND (v_det->'painel'->>'prontas')::int >= 1 AND v_det->>'fila' = 'true'
        AND (v_det->>'detalhe')::int = 1 AND v_det->>'outro_armazem' = 'ARMAZEM_NAO_ENCONTRADO'
        AND v_det->>'outro_doc' = 'ABASTECIMENTO_NAO_ENCONTRADO' AND v_det->>'sem_acao' = 'SEM_PERMISSAO'
        AND v_det->>'sem_permissao_coletor' = 'SEM_PERMISSAO';
    RAISE EXCEPTION USING ERRCODE = 'QA001', MESSAGE = jsonb_build_object('ok', v_ok, 'det', v_det)::text;
  EXCEPTION WHEN SQLSTATE 'QA001' THEN v_r := SQLERRM::jsonb; v_casos := v_casos || jsonb_build_object('caso', v_nome, 'ok', v_r->'ok', 'det', v_r->'det');
            WHEN OTHERS THEN v_casos := v_casos || jsonb_build_object('caso', v_nome, 'ok', false, 'erro', SQLERRM);
  END;

  -- 19 ───────── HU com saldo bloqueado por outra rotina não sai; quantidade e picking errados
  v_nome := '19 · recusas na execução (saldo bloqueado por outra rotina, quantidade acima da reservada, picking errado)';
  BEGIN
    f := qa._abast_fixture('STAGING', 0, 50, 3, 20);
    PERFORM qa._abast_como(ADM);
    g := rpc_abastecimento_gerar((f->>'armazem')::uuid, 'CORRETIVO', ARRAY[(f->>'picking')::uuid], gen_random_uuid());
    t := (g->'dados'->'itens'->0->>'tarefa_id')::uuid; tdesc := (g->'dados'->'itens'->0->>'tarefa_descer_id')::uuid;
    PERFORM qa._abast_como(NULL);
    UPDATE estoque_geral SET quantidade_disponivel = quantidade_disponivel - 5, quantidade_bloqueada = quantidade_bloqueada + 5
     WHERE hu_id = (f->>'hu1')::uuid;
    PERFORM qa._abast_como(ADM);
    x := jsonb_build_object('bloqueada', rpc_coletor_abast_descer(tdesc, f->>'st_desc')->>'codigo');
    PERFORM qa._abast_como(NULL);
    UPDATE estoque_geral SET quantidade_disponivel = quantidade_disponivel + 5, quantidade_bloqueada = quantidade_bloqueada - 5
     WHERE hu_id = (f->>'hu1')::uuid;
    PERFORM qa._abast_como(ADM);
    d := rpc_coletor_abast_descer(tdesc, f->>'st_desc', NULL, gen_random_uuid());
    x := x || jsonb_build_object('acima', rpc_coletor_abast_entregar(t, f->>'pk_desc', 19)->>'codigo',
                                 'picking_errado', rpc_coletor_abast_entregar(t, f->>'p3_desc', 18)->>'codigo',
                                 'entregar_antes', rpc_coletor_abast_conferir_origem(t, f->>'p1_desc')->>'codigo');
    PERFORM qa._abast_como(NULL);
    v_det := x;
    v_ok := v_det->>'bloqueada' = 'HU_SALDO_BLOQUEADO' AND v_det->>'acima' = 'QUANTIDADE_INVALIDA'
        AND v_det->>'picking_errado' = 'PICKING_DIFERENTE' AND v_det->>'entregar_antes' = 'ENDERECO_DIFERENTE';
    RAISE EXCEPTION USING ERRCODE = 'QA001', MESSAGE = jsonb_build_object('ok', v_ok, 'det', v_det)::text;
  EXCEPTION WHEN SQLSTATE 'QA001' THEN v_r := SQLERRM::jsonb; v_casos := v_casos || jsonb_build_object('caso', v_nome, 'ok', v_r->'ok', 'det', v_r->'det');
            WHEN OTHERS THEN v_casos := v_casos || jsonb_build_object('caso', v_nome, 'ok', false, 'erro', SQLERRM);
  END;

  -- 20 ───────── Sem saldo no pulmão e preventivo
  v_nome := '20 · sem saldo no pulmão fica na fila; preventivo usa a demanda pendente';
  BEGIN
    f := qa._abast_fixture('DIRETO', 1, 50, 1, 20);
    DELETE FROM estoque_geral WHERE hu_id = (f->>'hu1')::uuid;
    PERFORM qa._abast_como(ADM);
    x := rpc_abastecimento_simular((f->>'armazem')::uuid, 'CORRETIVO', ARRAY[(f->>'produto')::uuid]);
    PERFORM qa._abast_como(NULL);
    v_det := jsonb_build_object('motivo', x->'dados'->'sem_origem'->0->>'motivo', 'tarefas', x->'dados'->'resumo'->'tarefas');
    v_ok := v_det->>'motivo' = 'Sem saldo no pulmão' AND (v_det->>'tarefas')::int = 0;
    RAISE EXCEPTION USING ERRCODE = 'QA001', MESSAGE = jsonb_build_object('ok', v_ok, 'det', v_det)::text;
  EXCEPTION WHEN SQLSTATE 'QA001' THEN v_r := SQLERRM::jsonb; v_casos := v_casos || jsonb_build_object('caso', v_nome, 'ok', v_r->'ok', 'det', v_r->'det');
            WHEN OTHERS THEN v_casos := v_casos || jsonb_build_object('caso', v_nome, 'ok', false, 'erro', SQLERRM);
  END;

  SELECT count(*) INTO v_falhas FROM jsonb_array_elements(v_casos) cs WHERE NOT COALESCE((cs->>'ok')::boolean, false);
  RETURN jsonb_build_object('ok', v_falhas = 0, 'falhas', v_falhas, 'total', jsonb_array_length(v_casos), 'casos', v_casos);
END $function$;
