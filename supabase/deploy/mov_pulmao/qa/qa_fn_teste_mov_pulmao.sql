-- QA (não vai para produção): bateria dos movimentos de pulmão, como usuário real (JWT simulado).
-- Cada caso é desfeito no fim (exceção controlada QA001). Massa: pickings do Armazem 01 com saldo inteiro.
CREATE OR REPLACE FUNCTION qa._mov_massa()
RETURNS jsonb
LANGUAGE sql
SET search_path TO 'public'
AS $function$
  -- picking com saldo inteiro, fora de endereços especiais e sem tarefa aberta
  WITH esp AS (SELECT unnest(ARRAY[ac.endereco_avaria_id, ac.endereco_quarentena_id, ac.endereco_cancelamento_id, ac.endereco_staging_id]) AS id
                 FROM armazem_config ac WHERE ac.armazem_id = '156a8a02-683a-420c-9bf2-b647a1ee486d'),
  l AS (
    SELECT eg.id, eg.produto_id, eg.endereco_id, e.descricao, row_number() OVER (PARTITION BY eg.produto_id ORDER BY eg.quantidade_disponivel DESC) rn
      FROM estoque_geral eg JOIN endereco e ON e.id = eg.endereco_id
     WHERE e.armazem_id = '156a8a02-683a-420c-9bf2-b647a1ee486d' AND e.tipo_endereco = 'PICKING' AND eg.hu_id = hu_padrao()
       AND eg.quantidade_disponivel >= 10 AND eg.quantidade_disponivel = trunc(eg.quantidade_disponivel)
       AND e.situacao::text NOT IN ('BLOQUEADO', 'BLOQUEADO_INVENTARIO')
       AND e.id NOT IN (SELECT id FROM esp WHERE id IS NOT NULL)
       AND jsonb_array_length(_fn_mov_pendencias(e.tenant_id, ARRAY[e.id], NULL, false)) = 0)
  SELECT jsonb_build_object('a', (SELECT to_jsonb(x) FROM l x WHERE rn = 1 ORDER BY produto_id LIMIT 1),
                            'b', (SELECT to_jsonb(x) FROM l x WHERE rn = 1 ORDER BY produto_id OFFSET 1 LIMIT 1));
$function$;

CREATE OR REPLACE FUNCTION qa.fn_teste_mov_pulmao()
RETURNS jsonb
LANGUAGE plpgsql
SET search_path TO 'public'
AS $function$
DECLARE
  ADM uuid := '7c937c97-e340-4598-a676-62f31f359a42'; TEN uuid := 'f89963dc-9afc-49be-8b70-3559c9fd80bd';
  ARM uuid := '156a8a02-683a-420c-9bf2-b647a1ee486d'; SEMP uuid;
  m jsonb; A jsonb; B jsonb; v_casos jsonb := '[]'::jsonb; v_falhas int := 0; v_nome text; v_ok boolean; v_det jsonb;
  s jsonb; r1 jsonb; r2 jsonb; r3 jsonb; r4 jsonb; h1 uuid; h2 uuid; c1 text; c2 text; p1 text; p2 text; p3 text; v_n int; v_s0 numeric; v_s1 numeric;
  op uuid;
BEGIN
  SELECT auth_user_id INTO SEMP FROM usuario WHERE id = 'db90f82e-b90a-4f14-af5a-61896c140512';
  m := qa._mov_massa(); A := m->'a'; B := m->'b';
  IF A IS NULL OR B IS NULL THEN
    RETURN jsonb_build_object('ok', false, 'falhas', 1, 'casos', jsonb_build_array(jsonb_build_object('caso', 'massa', 'ok', false,
      'erro', 'Massa do QA incompleta: precisa de dois produtos com saldo inteiro (>= 10) em picking do Armazem 01.')));
  END IF;

  FOR i IN 1..16 LOOP
    v_ok := false; v_det := NULL;
    BEGIN
      SELECT sum(quantidade_total) INTO v_s0 FROM estoque_geral WHERE produto_id = (A->>'produto_id')::uuid;
      PERFORM qa._abast_como(ADM);
      -- pulmões sugeridos para o produto A e duas HUs novas com A (3 e 2 un.), usadas por quase todos os casos
      s := rpc_coletor_mov_destinos(ARM, 'SUBIR', (A->>'endereco_id')::uuid, NULL, jsonb_build_array(jsonb_build_object('estoque_geral_id', A->>'id', 'quantidade', 3)));
      p1 := s->'dados'->'pulmoes'->0->>'endereco'; p2 := s->'dados'->'pulmoes'->1->>'endereco'; p3 := s->'dados'->'pulmoes'->2->>'endereco';
      r1 := rpc_coletor_mov_tirar_parte((A->>'endereco_id')::uuid, jsonb_build_array(jsonb_build_object('estoque_geral_id', A->>'id', 'quantidade', 3)),
              p1, 'NOVA', 'PALLET', NULL, NULL, NULL, false, gen_random_uuid());
      r2 := rpc_coletor_mov_tirar_parte((A->>'endereco_id')::uuid, jsonb_build_array(jsonb_build_object('estoque_geral_id', A->>'id', 'quantidade', 2)),
              p2, 'NOVA', 'PALLET', NULL, NULL, NULL, false, gen_random_uuid());
      h1 := (r1->'dados'->>'hu_id')::uuid; h2 := (r2->'dados'->>'hu_id')::uuid; c1 := r1->'dados'->>'codigo_hu'; c2 := r2->'dados'->>'codigo_hu';
      PERFORM qa._abast_como(NULL);

      CASE i
      WHEN 1 THEN
        v_nome := '01 · subir do picking para HU nova no pulmão: HU armazenada, conteúdo = estoque, saldo do produto igual';
        SELECT sum(quantidade_total) INTO v_s1 FROM estoque_geral WHERE produto_id = (A->>'produto_id')::uuid;
        v_det := jsonb_build_object('r1', r1->>'codigo', 'hu', (SELECT status FROM hu WHERE id = h1), 'reconc', _fn_mov_hu_reconciliar(h1)->'ok',
                   'saldo', jsonb_build_array(v_s0, v_s1), 'ledger_hu_destino', (SELECT count(*) FROM estoque_movimento WHERE hu_destino_id = h1));
        v_ok := r1->>'codigo' = 'SUBIDO_PULMAO' AND v_det->>'hu' = 'ARMAZENADA' AND (v_det->>'reconc')::boolean AND v_s0 = v_s1
                AND (v_det->>'ledger_hu_destino')::int = 1;
      WHEN 2 THEN
        v_nome := '02 · mover HU inteira: endereço da HU muda, evento MOVIDA, HU continua armazenada';
        PERFORM qa._abast_como(ADM);
        r3 := rpc_coletor_mov_hu(h1, p3, NULL, NULL, gen_random_uuid());
        PERFORM qa._abast_como(NULL);
        v_det := jsonb_build_object('r', r3->>'codigo', 'end', (SELECT e.descricao FROM hu JOIN endereco e ON e.id = hu.endereco_id WHERE hu.id = h1),
                   'status', (SELECT status FROM hu WHERE id = h1), 'movida', (SELECT count(*) FROM hu_evento WHERE hu_id = h1 AND evento = 'MOVIDA'),
                   'reconc', _fn_mov_hu_reconciliar(h1)->'ok');
        v_ok := r3->>'codigo' = 'HU_MOVIDA' AND v_det->>'end' = p3 AND v_det->>'status' = 'ARMAZENADA' AND (v_det->>'movida')::int = 1 AND (v_det->>'reconc')::boolean;
      WHEN 3 THEN
        v_nome := '03 · desfazer o mover: HU volta à origem; desfazer de novo é recusado';
        PERFORM qa._abast_como(ADM);
        r3 := rpc_coletor_mov_hu(h1, p3, NULL, NULL, gen_random_uuid());
        r4 := rpc_coletor_mov_desfazer((r3->'dados'->>'tarefa_id')::uuid, gen_random_uuid());
        s := rpc_coletor_mov_desfazer((r3->'dados'->>'tarefa_id')::uuid, gen_random_uuid());
        PERFORM qa._abast_como(NULL);
        v_det := jsonb_build_object('desfazer', r4->>'codigo', 'de_novo', s->>'codigo',
                   'end', (SELECT e.descricao FROM hu JOIN endereco e ON e.id = hu.endereco_id WHERE hu.id = h1), 'reconc', _fn_mov_hu_reconciliar(h1)->'ok');
        v_ok := r4->>'codigo' = 'MOVIMENTO_DESFEITO' AND s->>'codigo' = 'DESFAZER_JA_FEITO' AND v_det->>'end' = p1 AND (v_det->>'reconc')::boolean;
      WHEN 4 THEN
        v_nome := '04 · juntar HUs do mesmo produto: origem desmontada, destino com 5 un.';
        PERFORM qa._abast_como(ADM);
        r3 := rpc_coletor_mov_juntar(h2, c1, true, gen_random_uuid());
        PERFORM qa._abast_como(NULL);
        v_det := jsonb_build_object('r', r3->>'codigo', 'h2', (SELECT status FROM hu WHERE id = h2), 'h1_qtd', (SELECT sum(quantidade) FROM hu_item WHERE hu_id = h1),
                   'reconc', _fn_mov_hu_reconciliar(h1)->'ok', 'h2_estoque', (SELECT COALESCE(sum(quantidade_total), 0) FROM estoque_geral WHERE hu_id = h2));
        v_ok := r3->>'codigo' = 'HUS_JUNTADAS' AND v_det->>'h2' = 'DESMONTADA' AND (v_det->>'h1_qtd')::numeric = 5 AND (v_det->>'reconc')::boolean
                AND (v_det->>'h2_estoque')::numeric = 0;
      WHEN 5 THEN
        v_nome := '05 · descer para o picking (abastecimento avulso): documento AVULSO finalizado, HU vazia fica desmontada';
        PERFORM qa._abast_como(ADM);
        r3 := rpc_coletor_abast_avulso((SELECT endereco_id FROM hu WHERE id = h2),
                jsonb_build_array(jsonb_build_object('estoque_geral_id', (SELECT id FROM estoque_geral WHERE hu_id = h2 AND quantidade_total > 0 LIMIT 1), 'quantidade', 2)),
                A->>'descricao', true, gen_random_uuid());
        PERFORM qa._abast_como(NULL);
        v_det := jsonb_build_object('r', r3->>'codigo', 'msg', r3->>'mensagem', 'doc', (SELECT tipo || '/' || status FROM abastecimento WHERE id = (r3->'dados'->>'abastecimento_id')::uuid),
                   'h2', (SELECT status FROM hu WHERE id = h2), 'evento', (SELECT count(*) FROM hu_evento WHERE hu_id = h2 AND evento = 'DESCIDA_AVULSA'));
        v_ok := r3->>'codigo' = 'DESCIDO_PICKING' AND v_det->>'doc' = 'AVULSO/FINALIZADO' AND v_det->>'h2' = 'DESMONTADA' AND (v_det->>'evento')::int = 1;
      WHEN 6 THEN
        v_nome := '06 · mesmo id_operacao duas vezes: devolve a 1ª resposta e não grava de novo';
        op := gen_random_uuid();
        PERFORM qa._abast_como(ADM);
        r3 := rpc_coletor_mov_hu(h1, p3, NULL, NULL, op);
        r4 := rpc_coletor_mov_hu(h1, p3, NULL, NULL, op);
        PERFORM qa._abast_como(NULL);
        v_det := jsonb_build_object('r1', r3->>'codigo', 'r2_repetida', r4->'repetida', 'movida', (SELECT count(*) FROM hu_evento WHERE hu_id = h1 AND evento = 'MOVIDA'));
        v_ok := r3->>'codigo' = 'HU_MOVIDA' AND (r4->>'repetida')::boolean AND (v_det->>'movida')::int = 1;
      WHEN 7 THEN
        v_nome := '07 · levar HU para picking é recusado (PICKING_NAO_GUARDA_HU) e a recusa fica registrada';
        op := gen_random_uuid();
        PERFORM qa._abast_como(ADM);
        r3 := rpc_coletor_mov_hu(h1, A->>'descricao', NULL, NULL, op);
        PERFORM qa._abast_como(NULL);
        v_det := jsonb_build_object('r', r3->>'codigo', 'registro', (SELECT codigo FROM mov_operacao WHERE id_operacao = op AND NOT sucesso));
        v_ok := r3->>'codigo' = 'PICKING_NAO_GUARDA_HU' AND v_det->>'registro' = 'PICKING_NAO_GUARDA_HU';
      WHEN 8 THEN
        v_nome := '08 · regra do pulmão sem mistura de produto: levar outro produto para a HU que está no pulmão é recusado pela regra do pulmão';
        INSERT INTO regra_armazenagem (tenant_id, empresa_id, armazem_id, escopo, permite_mistura_sku, permite_mistura_lote, permite_mistura_validade,
          tolerancia_validade_dias, usar_cruzamento_curvas, priorizar_consolidacao, ativo)
        SELECT TEN, a.empresa_id, ARM, 'PULMAO', false, true, true, 0, true, true, true FROM armazem a WHERE a.id = ARM;
        PERFORM qa._abast_como(ADM);
        r3 := rpc_coletor_mov_tirar_parte((B->>'endereco_id')::uuid, jsonb_build_array(jsonb_build_object('estoque_geral_id', B->>'id', 'quantidade', 1)),
                p1, c1, 'PALLET', NULL, NULL, NULL, false, gen_random_uuid());
        PERFORM qa._abast_como(NULL);
        v_det := jsonb_build_object('r', r3->>'codigo', 'msg', r3->>'mensagem', 'regra', r3->>'regra');
        v_ok := r3->>'codigo' = 'MISTURA_PRODUTO' AND r3->>'mensagem' LIKE 'Regra do armazém:%';
      WHEN 9 THEN
        v_nome := '09 · regra da HU sem mistura de produto: tirar parte do produto B para a HU de A é recusado';
        INSERT INTO regra_armazenagem (tenant_id, empresa_id, armazem_id, escopo, permite_mistura_sku, permite_mistura_lote, permite_mistura_validade,
          tolerancia_validade_dias, usar_cruzamento_curvas, priorizar_consolidacao, ativo)
        SELECT TEN, a.empresa_id, ARM, 'HU', false, false, false, 0, false, true, true FROM armazem a WHERE a.id = ARM;
        PERFORM qa._abast_como(ADM);
        r3 := rpc_coletor_mov_tirar_parte((B->>'endereco_id')::uuid, jsonb_build_array(jsonb_build_object('estoque_geral_id', B->>'id', 'quantidade', 1)),
                p1, c1, 'PALLET', NULL, NULL, NULL, false, gen_random_uuid());
        PERFORM qa._abast_como(NULL);
        v_det := jsonb_build_object('r', r3->>'codigo', 'msg', r3->>'mensagem');
        v_ok := r3->>'codigo' = 'MISTURA_PRODUTO';
      WHEN 10 THEN
        v_nome := '10 · transferência de picking com pulmão é recusada (USE_MOVIMENTO_PULMAO)';
        PERFORM qa._abast_como(ADM);
        r3 := rpc_transferencia_confirmar(TEN, (SELECT empresa_id FROM armazem WHERE id = ARM), (SELECT id FROM usuario WHERE auth_user_id = ADM),
                (A->>'produto_id')::uuid, 1, (A->>'endereco_id')::uuid, (SELECT endereco_id FROM hu WHERE id = h1), NULL, NULL, NULL, NULL);
        PERFORM qa._abast_como(NULL);
        v_det := r3; v_ok := r3->>'codigo' = 'USE_MOVIMENTO_PULMAO';
      WHEN 11 THEN
        v_nome := '11 · operador sem permissão: SEM_PERMISSAO em mover, juntar e descer';
        PERFORM qa._abast_como(SEMP);
        v_det := jsonb_build_object('mover', rpc_coletor_mov_hu(h1, p3, NULL, NULL, NULL)->>'codigo',
                   'juntar', rpc_coletor_mov_juntar(h2, c1, false, NULL)->>'codigo',
                   'descer', rpc_coletor_abast_avulso((SELECT endereco_id FROM hu WHERE id = h1), '[]', A->>'descricao', false, NULL)->>'codigo');
        PERFORM qa._abast_como(NULL);
        v_ok := v_det = '{"mover":"SEM_PERMISSAO","juntar":"SEM_PERMISSAO","descer":"SEM_PERMISSAO"}'::jsonb;
      WHEN 12 THEN
        v_nome := '12 · ordem de consolidação: gera, reserva (avulso recusado), assume, coleta e entrega';
        PERFORM qa._abast_como(ADM);
        r3 := rpc_movimentacao_gerar(ARM, 'CONSOLIDACAO', jsonb_build_array(jsonb_build_object('acao', 'JUNTAR', 'hu_origem_id', h2, 'hu_destino_id', h1)), gen_random_uuid());
        r4 := rpc_coletor_mov_hu(h2, p3, NULL, NULL, NULL);
        PERFORM rpc_coletor_mov_tarefa_assumir((r3->'dados'->'tarefas'->0->>'tarefa_id')::uuid);
        PERFORM rpc_coletor_mov_tarefa_coletar((r3->'dados'->'tarefas'->0->>'tarefa_id')::uuid, c2);
        s := rpc_coletor_mov_tarefa_entregar((r3->'dados'->'tarefas'->0->>'tarefa_id')::uuid, c1, NULL, true, gen_random_uuid());
        PERFORM qa._abast_como(NULL);
        v_det := jsonb_build_object('gerar', r3->>'codigo', 'avulso', r4->>'codigo', 'entregar', s->>'codigo',
                   'ordem', (SELECT status FROM ordem_movimentacao WHERE id = (r3->'dados'->>'ordem_id')::uuid),
                   'reservas', (SELECT count(*) FROM abast_reserva WHERE tarefa_id = (r3->'dados'->'tarefas'->0->>'tarefa_id')::uuid AND ativa),
                   'reconc', _fn_mov_hu_reconciliar(h1)->'ok');
        v_ok := r3->>'codigo' = 'ORDEM_GERADA' AND r4->>'codigo' = 'ENDERECO_COM_TAREFA' AND s->>'codigo' = 'HUS_JUNTADAS'
                AND v_det->>'ordem' = 'CONCLUIDA' AND (v_det->>'reservas')::int = 0 AND (v_det->>'reconc')::boolean;
      WHEN 13 THEN
        v_nome := '13 · cancelar ordem com HU em movimento: reservas devolvidas, HU disponível, evento DEVOLVIDA_ORIGEM';
        PERFORM qa._abast_como(ADM);
        r3 := rpc_movimentacao_gerar(ARM, 'REALOCACAO', jsonb_build_array(jsonb_build_object('acao', 'MOVER_HU', 'hu_origem_id', h1,
                'endereco_destino_id', (SELECT id FROM endereco WHERE descricao = p3 AND armazem_id = ARM))), gen_random_uuid());
        PERFORM rpc_coletor_mov_tarefa_coletar((r3->'dados'->'tarefas'->0->>'tarefa_id')::uuid, c1);
        r4 := rpc_movimentacao_cancelar((r3->'dados'->>'ordem_id')::uuid, 'QA', gen_random_uuid());
        PERFORM qa._abast_como(NULL);
        v_det := jsonb_build_object('gerar', r3->>'codigo', 'cancelar', r4->>'codigo', 'disp', (SELECT disponibilidade FROM hu WHERE id = h1),
                   'bloq', (SELECT sum(quantidade_bloqueada) FROM estoque_geral WHERE hu_id = h1),
                   'devolvida', (SELECT count(*) FROM hu_evento WHERE hu_id = h1 AND evento = 'DEVOLVIDA_ORIGEM'));
        v_ok := r3->>'codigo' = 'ORDEM_GERADA' AND r4->>'codigo' = 'ORDEM_CANCELADA' AND v_det->>'disp' = 'DISPONIVEL'
                AND (v_det->>'bloq')::numeric = 0 AND (v_det->>'devolvida')::int = 1;
      WHEN 14 THEN
        v_nome := '14 · pulmão exige HU: crédito sem HU em pulmão é recusado no motor genérico';
        UPDATE armazem_config SET pulmao_controle_hu = 'OBRIGATORIO' WHERE armazem_id = ARM;
        BEGIN
          PERFORM fn_pme_creditar_estoque_destino(TEN, (SELECT empresa_id FROM armazem WHERE id = ARM), (A->>'produto_id')::uuid,
            (SELECT endereco_id FROM hu WHERE id = h1), hu_padrao(), DATE '1900-01-01', DATE '1900-01-01', '', 1);
          v_det := jsonb_build_object('erro', null);
        EXCEPTION WHEN others THEN v_det := jsonb_build_object('erro', SQLERRM::jsonb->>'codigo');
        END;
        v_ok := v_det->>'erro' = 'PULMAO_EXIGE_HU';
      WHEN 15 THEN
        v_nome := '15 · destino diferente do sugerido bloqueado pela regra do armazém';
        UPDATE armazem_config SET mov_destino_diferente = 'BLOQUEAR' WHERE armazem_id = ARM;
        PERFORM qa._abast_como(ADM);
        r3 := rpc_coletor_mov_hu(h1, p3, (SELECT id FROM endereco WHERE descricao = p2 AND armazem_id = ARM), NULL, gen_random_uuid());
        PERFORM qa._abast_como(NULL);
        v_det := r3; v_ok := r3->>'codigo' = 'DESTINO_DIFERENTE_BLOQUEADO';
      WHEN 16 THEN
        v_nome := '16 · HU ou endereço de outra empresa não aparecem (isolamento)';
        PERFORM qa._abast_como(ADM);
        v_det := jsonb_build_object(
          'hu', rpc_coletor_mov_hu(COALESCE((SELECT id FROM hu WHERE tenant_id <> TEN AND id <> hu_padrao() LIMIT 1), gen_random_uuid()), p3, NULL, NULL, NULL)->>'codigo',
          'ler', rpc_coletor_mov_ler_origem(ARM, COALESCE((SELECT descricao FROM endereco WHERE tenant_id <> TEN LIMIT 1), 'XX-NAO-EXISTE'))->>'codigo',
          'destinos', rpc_coletor_mov_destinos(COALESCE((SELECT id FROM armazem WHERE tenant_id <> TEN LIMIT 1), gen_random_uuid()), 'SUBIR', (A->>'endereco_id')::uuid, NULL, NULL)->>'codigo');
        PERFORM qa._abast_como(NULL);
        v_ok := v_det->>'hu' = 'HU_NAO_ENCONTRADA' AND v_det->>'ler' IN ('CODIGO_NAO_ENCONTRADO', 'ENDERECO_OUTRO_ARMAZEM') AND v_det->>'destinos' = 'ENDERECO_NAO_ENCONTRADO';
      END CASE;
      RAISE EXCEPTION USING ERRCODE = 'QA001', MESSAGE = 'desfazer';
    EXCEPTION
      WHEN SQLSTATE 'QA001' THEN NULL;
      WHEN OTHERS THEN
        PERFORM qa._abast_como(NULL);
        v_ok := false; v_det := jsonb_build_object('erro', SQLERRM, 'estado', SQLSTATE);
    END;
    IF NOT v_ok THEN v_falhas := v_falhas + 1; END IF;
    v_casos := v_casos || jsonb_build_object('caso', v_nome, 'ok', v_ok, 'detalhe', v_det);
  END LOOP;
  RETURN jsonb_build_object('ok', v_falhas = 0, 'total', jsonb_array_length(v_casos), 'falhas', v_falhas, 'casos', v_casos);
END $function$;
