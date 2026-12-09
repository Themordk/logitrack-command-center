-- Bateria: armazenagem de entrada com HU no coletor. SÓ QA (nunca vai para produção).
-- Usa o movimento 332 do corelogitrack (HU-000000113 Pallet M com 38 un. do 3200711, HU-000000114 Pallet G
-- com 24 un. do 9018441 e 10 un. soltas do 6850317). Cria pulmões e um picking de teste, chama as RPCs como o
-- armazenista (role authenticated, qa._rc) e desfaz tudo no fim.
--   SELECT qa.fn_teste_armazenagem_hu();
CREATE OR REPLACE FUNCTION qa.fn_teste_armazenagem_hu()
RETURNS jsonb
LANGUAGE plpgsql
SET search_path TO 'public'
AS $function$
DECLARE
  v_casos jsonb := '[]'::jsonb; v_falhas int := 0; v_ok boolean; r jsonb; r2 jsonb;
  v_tenant uuid; v_mov uuid; v_arm uuid; v_emp uuid;
  v_auth uuid := '7c937c97-e340-4598-a676-62f31f359a42'; v_usuario uuid;
  v_h113 uuid; v_h114 uuid; v_r05 uuid; v_pk uuid; v_pk_cod numeric; v_prod113 uuid;
  v_a uuid; v_b uuid; v_c uuid; v_d uuid; v_sem_perm uuid; v_hu_outro uuid; v_mov_outro uuid;
BEGIN
  BEGIN
    SELECT id INTO v_tenant FROM public.tenant WHERE slug = 'corelogitrack';
    SELECT me.id, me.armazem_id, me.empresa_id INTO v_mov, v_arm, v_emp FROM public.movimento_entrada me
     WHERE me.tenant_id = v_tenant AND me.numero_movimento = 332;
    SELECT id INTO v_usuario FROM public.usuario WHERE auth_user_id = v_auth AND tenant_id = v_tenant;
    SELECT id INTO v_h113 FROM public.hu WHERE tenant_id = v_tenant AND codigo_hu = 'HU-000000113' AND status = 'FECHADA';
    SELECT id INTO v_h114 FROM public.hu WHERE tenant_id = v_tenant AND codigo_hu = 'HU-000000114' AND status = 'FECHADA';
    SELECT id INTO v_r05 FROM public.endereco WHERE tenant_id = v_tenant AND descricao = 'R05-P01-N01-A01';
    SELECT e.id, e.codigo_endereco INTO v_pk, v_pk_cod FROM public.endereco e
     WHERE e.tenant_id = v_tenant AND e.armazem_id = v_arm AND e.tipo_endereco = 'PICKING' AND e.ativo
       AND e.situacao::text IN ('LIVRE', 'OCUPADO') AND e.codigo_endereco IS NOT NULL
       AND NOT EXISTS (SELECT 1 FROM public.picking_produto pp WHERE pp.endereco_id = e.id AND pp.ativo)
       AND NOT EXISTS (SELECT 1 FROM public.estoque_geral eg WHERE eg.endereco_id = e.id AND eg.quantidade_total > 0)
     ORDER BY e.codigo_endereco LIMIT 1;
    SELECT produto_id INTO v_prod113 FROM public.hu_item WHERE hu_id = v_h113 LIMIT 1;
    IF v_mov IS NULL OR v_usuario IS NULL OR v_h113 IS NULL OR v_h114 IS NULL OR v_r05 IS NULL OR v_pk IS NULL THEN
      RAISE EXCEPTION 'Massa do QA incompleta (movimento 332, HU-000000113/114 Fechadas, pulmão R05-P01-N01-A01, picking livre).';
    END IF;

    -- Pulmões de teste, copiados do R05-P01-N01-A01 (mesmo armazém e setor de pulmão)
    INSERT INTO public.endereco SELECT (jsonb_populate_record(NULL::public.endereco, to_jsonb(e) || jsonb_build_object(
      'id', gen_random_uuid(), 'descricao', 'QA-PUL-A', 'apto', 91, 'codigo_endereco', 990001, 'total_pallet', 1,
      'tamanho_max_hu', 'P', 'situacao', 'LIVRE'))).* FROM public.endereco e WHERE e.id = v_r05 RETURNING id INTO v_a;
    INSERT INTO public.endereco SELECT (jsonb_populate_record(NULL::public.endereco, to_jsonb(e) || jsonb_build_object(
      'id', gen_random_uuid(), 'descricao', 'QA-PUL-B', 'apto', 92, 'codigo_endereco', 990002, 'total_pallet', 1,
      'tipo_estrutura', 'PRATELEIRA', 'situacao', 'LIVRE'))).* FROM public.endereco e WHERE e.id = v_r05 RETURNING id INTO v_b;
    INSERT INTO public.endereco SELECT (jsonb_populate_record(NULL::public.endereco, to_jsonb(e) || jsonb_build_object(
      'id', gen_random_uuid(), 'descricao', 'QA-PUL-C', 'apto', 93, 'codigo_endereco', 990003, 'total_pallet', 1,
      'situacao', 'LIVRE'))).* FROM public.endereco e WHERE e.id = v_r05 RETURNING id INTO v_c;
    INSERT INTO public.endereco SELECT (jsonb_populate_record(NULL::public.endereco, to_jsonb(e) || jsonb_build_object(
      'id', gen_random_uuid(), 'descricao', 'QA-PUL-D', 'apto', 94, 'codigo_endereco', 990004, 'total_pallet', 2,
      'tamanho_max_hu', 'GG', 'situacao', 'LIVRE'))).* FROM public.endereco e WHERE e.id = v_r05 RETURNING id INTO v_d;

    -- 1 · o movimento separa HUs (pulmão) e itens soltos (picking)
    r := qa._rc(v_auth, format('SELECT public.rpc_coletor_armazenagem_movimento(%L::uuid)', v_mov));
    v_ok := (r->>'sucesso')::boolean
        AND (SELECT count(*) FROM jsonb_array_elements(r->'dados'->'hus') x WHERE x->>'codigo_hu' IN ('HU-000000113', 'HU-000000114')) = 2
        AND EXISTS (SELECT 1 FROM jsonb_array_elements(r->'dados'->'soltos') x WHERE x->>'sku' = '6850317' AND (x->>'qtd_restante')::numeric = 10)
        AND NOT EXISTS (SELECT 1 FROM jsonb_array_elements(r->'dados'->'soltos') x WHERE x->>'sku' IN ('3200711', '9018441'));
    v_casos := v_casos || jsonb_build_object('caso', '1 · movimento: 2 HUs e só o 6850317 solto (10 un.)', 'ok', v_ok,
                 'totais', r->'dados'->'totais', 'resposta', CASE WHEN v_ok THEN NULL ELSE r END);
    IF NOT v_ok THEN v_falhas := v_falhas + 1; END IF;

    -- 2 · listas: movimento e painel contam HUs e itens soltos
    r := qa._rc(v_auth, format('SELECT to_jsonb(x) FROM public.rpc_coletor_armazenagem_listar_movimentos(%L::uuid, %L::uuid, NULL) x WHERE x.movimento_entrada_id = %L::uuid', v_tenant, v_emp, v_mov));
    r2 := qa._rc(v_auth, format('SELECT to_jsonb(x) FROM public.rpc_coletor_armazenagem_dashboard(%L::uuid, %L::uuid) x', v_tenant, v_emp));
    v_ok := (r->>'hus_pendentes')::int = 2 AND (r->>'itens_soltos')::int = 1 AND (r2->>'hus_pendentes')::int >= 2;
    v_casos := v_casos || jsonb_build_object('caso', '2 · lista e painel: 2 HUs · 1 item solto', 'ok', v_ok, 'lista', r, 'painel', r2);
    IF NOT v_ok THEN v_falhas := v_falhas + 1; END IF;

    -- 3 · ler a HU: sugere o pulmão que comporta (QA-PUL-D, medido) e reserva para o operador
    r := qa._rc(v_auth, 'SELECT public.rpc_coletor_hu_armazenagem(''HU-000000113'')');
    v_ok := (r->>'pode_armazenar')::boolean AND r->'destino'->'sugerido'->>'endereco' = 'QA-PUL-D'
        AND EXISTS (SELECT 1 FROM public.armz_reserva_endereco WHERE hu_id = v_h113 AND endereco_id = v_d AND expira_em > now())
        AND NOT EXISTS (SELECT 1 FROM jsonb_array_elements(r->'destino'->'alternativas') x WHERE x->>'endereco' IN ('QA-PUL-A', 'QA-PUL-B'));
    v_casos := v_casos || jsonb_build_object('caso', '3 · sugere QA-PUL-D, reserva e não oferece pulmão que não comporta', 'ok', v_ok,
                 'destino', r->'destino');
    IF NOT v_ok THEN v_falhas := v_falhas + 1; END IF;

    -- 4 · ler de novo mantém a mesma sugestão e uma reserva só
    r := qa._rc(v_auth, 'SELECT public.rpc_coletor_hu_armazenagem(''HU-000000113'')');
    v_ok := r->'destino'->'sugerido'->>'endereco' = 'QA-PUL-D' AND (SELECT count(*) FROM public.armz_reserva_endereco WHERE hu_id = v_h113) = 1;
    v_casos := v_casos || jsonb_build_object('caso', '4 · nova leitura mantém a reserva', 'ok', v_ok);
    IF NOT v_ok THEN v_falhas := v_falhas + 1; END IF;

    -- 5 · tamanho máximo da HU no endereço
    r := qa._rc(v_auth, format('SELECT public.rpc_coletor_armz_hu_conferir_endereco(%L::uuid, %L)', v_h113, '990001'));
    v_ok := r->>'codigo' = 'HU_NAO_CABE';
    v_casos := v_casos || jsonb_build_object('caso', '5 · HU M em pulmão até P: HU_NAO_CABE', 'ok', v_ok, 'resposta', r);
    IF NOT v_ok THEN v_falhas := v_falhas + 1; END IF;

    -- 6 · estrutura: pallet não vai em prateleira
    r := qa._rc(v_auth, format('SELECT public.rpc_coletor_armz_hu_conferir_endereco(%L::uuid, %L)', v_h113, 'QA-PUL-B'));
    v_ok := r->>'codigo' = 'ESTRUTURA_INCOMPATIVEL';
    v_casos := v_casos || jsonb_build_object('caso', '6 · pallet em prateleira: ESTRUTURA_INCOMPATIVEL (lido pela descrição)', 'ok', v_ok, 'resposta', r);
    IF NOT v_ok THEN v_falhas := v_falhas + 1; END IF;

    -- 7 · posição reservada para outra HU conta como ocupada
    PERFORM public._fn_armz_reservar(v_tenant, v_c, v_h114, v_usuario);
    r := qa._rc(v_auth, format('SELECT public.rpc_coletor_armz_hu_conferir_endereco(%L::uuid, %L)', v_h113, '990003'));
    v_ok := r->>'codigo' = 'ENDERECO_OCUPADO';
    v_casos := v_casos || jsonb_build_object('caso', '7 · única posição reservada para outra HU: ENDERECO_OCUPADO', 'ok', v_ok, 'resposta', r);
    IF NOT v_ok THEN v_falhas := v_falhas + 1; END IF;

    -- 8 · picking sem nenhum produto da HU: leve para o pulmão
    r := qa._rc(v_auth, format('SELECT public.rpc_coletor_armz_hu_conferir_endereco(%L::uuid, %L)', v_h114, v_pk_cod::text));
    v_ok := r->>'codigo' = 'HU_DESTINO_PULMAO';
    v_casos := v_casos || jsonb_build_object('caso', '8 · picking que não é de produto da HU: HU_DESTINO_PULMAO', 'ok', v_ok, 'resposta', r);
    IF NOT v_ok THEN v_falhas := v_falhas + 1; END IF;

    -- 9 · picking com espaço para parte: HU desmontada, o resto fica solto
    BEGIN
      INSERT INTO public.picking_produto (tenant_id, armazem_id, produto_id, endereco_id, tipo_picking, est_minimo, est_maximo, ativo, empresa_id)
      VALUES (v_tenant, v_arm, v_prod113, v_pk, (enum_range(NULL::public.enum_tipo_picking))[1], 0, 30, true, v_emp);
      r := qa._rc(v_auth, format('SELECT public.rpc_coletor_armz_hu_conferir_endereco(%L::uuid, %L)', v_h113, v_pk_cod::text));
      r2 := qa._rc(v_auth, format('SELECT public.rpc_coletor_armazenar_hu(%L::uuid, %L::uuid)', v_h113, v_pk));
      v_ok := r->'picking'->>'resultado' = 'DESMONTADA' AND (r->'picking'->>'para_picking')::numeric = 30
          AND (r->'picking'->>'fica_solto')::numeric = 8
          AND r2->>'status' = 'DESMONTADA' AND (r2->>'fica_solto')::numeric = 8
          AND (SELECT status::text FROM public.hu WHERE id = v_h113) = 'DESMONTADA'
          AND (SELECT COALESCE(sum(quantidade_total), 0) FROM public.estoque_geral WHERE endereco_id = v_pk AND produto_id = v_prod113) = 30;
      r := qa._rc(v_auth, format('SELECT public.rpc_coletor_armazenagem_movimento(%L::uuid)', v_mov));
      v_ok := v_ok AND EXISTS (SELECT 1 FROM jsonb_array_elements(r->'dados'->'soltos') x WHERE x->>'sku' = '3200711' AND (x->>'qtd_restante')::numeric = 8)
          AND NOT EXISTS (SELECT 1 FROM jsonb_array_elements(r->'dados'->'hus') x WHERE x->>'codigo_hu' = 'HU-000000113');
      v_casos := v_casos || jsonb_build_object('caso', '9 · picking até 30: 30 un. no picking, HU desmontada, 8 un. soltas', 'ok', v_ok,
                   'armazenar', r2);
      IF NOT v_ok THEN v_falhas := v_falhas + 1; END IF;
      RAISE EXCEPTION 'QA_SUB';
    EXCEPTION WHEN others THEN
      IF SQLERRM <> 'QA_SUB' THEN
        v_casos := v_casos || jsonb_build_object('caso', '9 · erro inesperado', 'ok', false, 'erro', SQLERRM);
        v_falhas := v_falhas + 1;
      END IF;
    END;

    -- 10 · picking que recebe tudo: HU encerrada (descartada)
    BEGIN
      INSERT INTO public.picking_produto (tenant_id, armazem_id, produto_id, endereco_id, tipo_picking, est_minimo, est_maximo, ativo, empresa_id)
      VALUES (v_tenant, v_arm, v_prod113, v_pk, (enum_range(NULL::public.enum_tipo_picking))[1], 0, 100, true, v_emp);
      r2 := qa._rc(v_auth, format('SELECT public.rpc_coletor_armazenar_hu(%L::uuid, %L::uuid)', v_h113, v_pk));
      v_ok := r2->>'status' = 'DESCARTADA' AND (r2->>'fica_solto')::numeric = 0
          AND (SELECT status::text = 'DESCARTADA' AND NOT ativo FROM public.hu WHERE id = v_h113)
          AND NOT EXISTS (SELECT 1 FROM public.armz_reserva_endereco WHERE hu_id = v_h113);
      v_casos := v_casos || jsonb_build_object('caso', '10 · picking recebe tudo: HU encerrada e reserva liberada', 'ok', v_ok, 'armazenar', r2);
      IF NOT v_ok THEN v_falhas := v_falhas + 1; END IF;
      RAISE EXCEPTION 'QA_SUB';
    EXCEPTION WHEN others THEN
      IF SQLERRM <> 'QA_SUB' THEN
        v_casos := v_casos || jsonb_build_object('caso', '10 · erro inesperado', 'ok', false, 'erro', SQLERRM);
        v_falhas := v_falhas + 1;
      END IF;
    END;

    -- 11 · pulmão diferente do sugerido: aceito, avisado e registrado no histórico
    r := qa._rc(v_auth, format('SELECT public.rpc_coletor_armz_hu_conferir_endereco(%L::uuid, %L)', v_h113, '1000'));
    r2 := qa._rc(v_auth, format('SELECT public.rpc_coletor_armazenar_hu(%L::uuid, %L::uuid)', v_h113, v_r05));
    v_ok := (r->>'sucesso')::boolean AND NOT (r->>'sugerido')::boolean AND r->>'mensagem' LIKE '%diferente do sugerido%'
        AND r2->>'status' = 'ARMAZENADA' AND (r2->>'destino_trocado')::boolean AND r2->>'sugerido' = 'QA-PUL-D'
        AND (SELECT status::text = 'ARMAZENADA' AND endereco_id = v_r05 FROM public.hu WHERE id = v_h113)
        AND EXISTS (SELECT 1 FROM public.hu_evento e WHERE e.hu_id = v_h113 AND e.evento = 'ARMAZENADA'
                     AND (e.dados->>'destino_trocado')::boolean AND e.dados->>'sugerido' = 'QA-PUL-D')
        AND NOT EXISTS (SELECT 1 FROM public.armz_reserva_endereco WHERE hu_id = v_h113)
        AND (SELECT COALESCE(sum(quantidade_total), 0) FROM public.estoque_geral WHERE endereco_id = v_r05 AND hu_id = v_h113) = 38;
    v_casos := v_casos || jsonb_build_object('caso', '11 · R05 no lugar do QA-PUL-D: armazenada, troca no histórico, estoque com a HU', 'ok', v_ok,
                 'conferir', r, 'armazenar', r2);
    IF NOT v_ok THEN v_falhas := v_falhas + 1; END IF;

    -- 12 · HU já armazenada não armazena de novo
    r := qa._rc(v_auth, format('SELECT public.rpc_coletor_armazenar_hu(%L::uuid, %L::uuid)', v_h113, v_r05));
    v_ok := r->>'codigo' = 'HU_JA_ARMAZENADA';
    v_casos := v_casos || jsonb_build_object('caso', '12 · armazenar de novo: HU_JA_ARMAZENADA', 'ok', v_ok);
    IF NOT v_ok THEN v_falhas := v_falhas + 1; END IF;

    -- 13 · item solto: o destino desconta o que está em HU e indica o pulmão
    r := qa._rc(v_auth, format(
      'SELECT public.rpc_coletor_armazenagem_destino(%L::uuid, %L::uuid, %L::uuid, t.produto_id, t.id) FROM public.tarefa t
        JOIN public.tipo_tarefa tt ON tt.id = t.tipo_tarefa_id AND tt.codigo = ''ENTR-ARMZ''
        JOIN public.movimento_entrada_item mei ON mei.id = t.id_documento_origem AND mei.movimento_entrada_id = %L::uuid
        JOIN public.produto p ON p.id = t.produto_id AND p.sku = ''9018441''', v_tenant, v_emp, v_arm, v_mov));
    v_ok := (r->>'sucesso')::boolean AND (r->'tarefa'->>'restante')::numeric = 0 AND (r->'tarefa'->>'em_hu')::numeric = 24;
    v_casos := v_casos || jsonb_build_object('caso', '13 · destino do 9018441: restante 0 (24 un. estão na HU)', 'ok', v_ok, 'tarefa', r->'tarefa');
    IF NOT v_ok THEN v_falhas := v_falhas + 1; END IF;

    -- 14 · sem permissão de armazenagem
    SELECT u.auth_user_id INTO v_sem_perm FROM public.usuario u
     WHERE u.tenant_id = v_tenant AND u.auth_user_id IS NOT NULL
       AND NOT public.fn_usuario_tem_permissao(u.id, 'coletor.armazenagem', 'EXECUTE')
       AND NOT public.fn_usuario_tem_permissao(u.id, 'coletor.armazenagem', 'READ') LIMIT 1;
    IF v_sem_perm IS NOT NULL THEN
      r := qa._rc(v_sem_perm, format('SELECT public.rpc_coletor_armazenagem_movimento(%L::uuid)', v_mov));
      r2 := qa._rc(v_sem_perm, format('SELECT public.rpc_coletor_armz_hu_conferir_endereco(%L::uuid, %L)', v_h114, '1000'));
      v_ok := r->>'codigo' = 'SEM_PERMISSAO' AND r2->>'codigo' = 'SEM_PERMISSAO';
      v_casos := v_casos || jsonb_build_object('caso', '14 · usuário sem permissão: SEM_PERMISSAO', 'ok', v_ok);
    ELSE
      r := qa._rc(gen_random_uuid(), format('SELECT public.rpc_coletor_armazenagem_movimento(%L::uuid)', v_mov));
      v_ok := NOT COALESCE((r->>'sucesso')::boolean, false);
      v_casos := v_casos || jsonb_build_object('caso', '14 · sem usuário sem permissão no QA; login desconhecido é recusado', 'ok', v_ok, 'codigo', r->>'codigo');
    END IF;
    IF NOT v_ok THEN v_falhas := v_falhas + 1; END IF;

    -- 15 · outro tenant não aparece
    SELECT h.id INTO v_hu_outro FROM public.hu h WHERE h.tenant_id <> v_tenant LIMIT 1;
    SELECT me.id INTO v_mov_outro FROM public.movimento_entrada me WHERE me.tenant_id <> v_tenant LIMIT 1;
    v_ok := true;
    IF v_mov_outro IS NOT NULL THEN
      r := qa._rc(v_auth, format('SELECT public.rpc_coletor_armazenagem_movimento(%L::uuid)', v_mov_outro));
      v_ok := v_ok AND r->>'codigo' = 'MOVIMENTO_NAO_ENCONTRADO';
    END IF;
    IF v_hu_outro IS NOT NULL THEN
      r := qa._rc(v_auth, format('SELECT public.rpc_coletor_armz_hu_conferir_endereco(%L::uuid, %L)', v_hu_outro, '1000'));
      v_ok := v_ok AND r->>'codigo' = 'NAO_ENCONTRADO';
    END IF;
    r := qa._rc(v_auth, format('SELECT public.rpc_coletor_armazenagem_movimento(%L::uuid)', gen_random_uuid()));
    v_ok := v_ok AND r->>'codigo' = 'MOVIMENTO_NAO_ENCONTRADO';
    v_casos := v_casos || jsonb_build_object('caso', '15 · movimento/HU de outro tenant: não encontrado', 'ok', v_ok,
                 'com_massa_outro_tenant', v_mov_outro IS NOT NULL OR v_hu_outro IS NOT NULL);
    IF NOT v_ok THEN v_falhas := v_falhas + 1; END IF;

    RAISE EXCEPTION 'QA_DESFAZER';
  EXCEPTION WHEN others THEN
    IF SQLERRM <> 'QA_DESFAZER' THEN
      v_casos := v_casos || jsonb_build_object('caso', 'erro inesperado', 'ok', false, 'erro', SQLERRM);
      v_falhas := v_falhas + 1;
    END IF;
  END;
  RETURN jsonb_build_object('ok', v_falhas = 0, 'falhas', v_falhas, 'casos', v_casos);
END $function$;
