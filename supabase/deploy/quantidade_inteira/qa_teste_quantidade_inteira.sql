-- QA apenas (nunca vai para produção). Quantidade fracionada só em produto que aceita (peso variável ou METROS).
-- Usa a massa do abastecimento (qa._abast_fixture / qa._abast_como, de abastecimento_hu/qa_teste_abastecimento_hu.sql).
-- Rodar: SELECT qa.fn_teste_quantidade_inteira();  -- desfaz tudo no fim
CREATE OR REPLACE FUNCTION qa.fn_teste_quantidade_inteira()
RETURNS jsonb
LANGUAGE plpgsql
SET search_path TO 'public'
AS $function$
DECLARE
  v_casos jsonb := '[]'::jsonb; v_falhas integer; v_r jsonb; v_nome text; v_ok boolean; v_det jsonb;
  ADM uuid := '7c937c97-e340-4598-a676-62f31f359a42';
  f jsonb; g jsonb; t uuid; c jsonb; e jsonb; e2 jsonb; v_te uuid; v_prod uuid; v_err text; x jsonb;
BEGIN
  -- 1 · gatilho: execução fracionada de produto que não aceita é recusada; inteira passa; peso variável e METROS aceitam
  v_nome := '1 · gatilho em tarefa_execucao: fração recusada; inteiro, peso variável e METROS aceitos';
  BEGIN
    SELECT te.id, t2.produto_id INTO v_te, v_prod
      FROM tarefa_execucao te JOIN tarefa t2 ON t2.id = te.tarefa_id JOIN produto p ON p.id = t2.produto_id
     WHERE NOT COALESCE(p.peso_variavel, false) AND p.tipo_controle::text <> 'METROS' LIMIT 1;
    x := '{}'::jsonb;
    BEGIN UPDATE tarefa_execucao SET quantidade_executada = 1.5 WHERE id = v_te; x := x || '{"fracao":"ACEITOU"}';
    EXCEPTION WHEN OTHERS THEN x := x || jsonb_build_object('fracao', SQLERRM::jsonb->>'codigo'); END;
    BEGIN UPDATE tarefa_execucao SET quantidade_executada = 2 WHERE id = v_te; x := x || '{"inteiro":"ACEITOU"}';
    EXCEPTION WHEN OTHERS THEN x := x || jsonb_build_object('inteiro', SQLERRM); END;
    UPDATE produto SET peso_variavel = true WHERE id = v_prod;
    BEGIN UPDATE tarefa_execucao SET quantidade_executada = 1.25 WHERE id = v_te; x := x || '{"peso_variavel":"ACEITOU"}';
    EXCEPTION WHEN OTHERS THEN x := x || jsonb_build_object('peso_variavel', SQLERRM); END;
    UPDATE produto SET peso_variavel = false, tipo_controle = 'METROS' WHERE id = v_prod;
    BEGIN UPDATE tarefa_execucao SET quantidade_executada = 3.5 WHERE id = v_te; x := x || '{"metros":"ACEITOU"}';
    EXCEPTION WHEN OTHERS THEN x := x || jsonb_build_object('metros', SQLERRM); END;
    v_det := x;
    v_ok := x->>'fracao' = 'QUANTIDADE_FRACIONADA' AND x->>'inteiro' = 'ACEITOU' AND x->>'peso_variavel' = 'ACEITOU' AND x->>'metros' = 'ACEITOU';
    RAISE EXCEPTION USING ERRCODE = 'QA001', MESSAGE = jsonb_build_object('ok', v_ok, 'det', v_det)::text;
  EXCEPTION WHEN SQLSTATE 'QA001' THEN v_r := SQLERRM::jsonb; v_casos := v_casos || jsonb_build_object('caso', v_nome, 'ok', v_r->'ok', 'det', v_r->'det');
            WHEN OTHERS THEN v_casos := v_casos || jsonb_build_object('caso', v_nome, 'ok', false, 'erro', SQLERRM);
  END;

  -- 2 · abastecimento: entregar 1,5 un. recusa; com peso variável no cadastro, aceita
  v_nome := '2 · abastecimento: entregar fração recusa (QUANTIDADE_FRACIONADA); peso variável aceita; item traz aceita_fracao';
  BEGIN
    f := qa._abast_fixture('DIRETO', 1, 50, 1, 60, 30);
    PERFORM qa._abast_como(ADM);
    g := rpc_abastecimento_gerar((f->>'armazem')::uuid, 'REATIVO', ARRAY[(f->>'picking')::uuid], gen_random_uuid(), NULL, NULL, NULL, 7);
    t := (g->'dados'->'itens'->0->>'tarefa_id')::uuid;
    c := rpc_coletor_abast_conferir_origem(t, f->>'hu1_cod');
    BEGIN e := rpc_coletor_abast_entregar(t, f->>'pk_desc', 1.5, gen_random_uuid());
    EXCEPTION WHEN OTHERS THEN e := jsonb_build_object('codigo', COALESCE(SQLERRM::jsonb->>'codigo', SQLERRM)); END;
    PERFORM qa._abast_como(NULL);
    UPDATE produto SET peso_variavel = true WHERE id = (f->>'produto')::uuid;
    PERFORM qa._abast_como(ADM);
    BEGIN e2 := rpc_coletor_abast_entregar(t, f->>'pk_desc', 1.5, gen_random_uuid());
    EXCEPTION WHEN OTHERS THEN e2 := jsonb_build_object('codigo', SQLERRM); END;
    PERFORM qa._abast_como(NULL);
    x := public._fn_abast_item_json(t);
    v_det := jsonb_build_object('item_aceita', g->'dados'->'itens'->0->>'aceita_fracao', 'fracao', e->>'codigo',
                                'peso_variavel', e2->>'codigo', 'item_depois', x->>'aceita_fracao');
    v_ok := v_det->>'item_aceita' = 'false' AND v_det->>'fracao' = 'QUANTIDADE_FRACIONADA'
        AND v_det->>'peso_variavel' = 'ABASTECIMENTO_ENTREGUE' AND v_det->>'item_depois' = 'true';
    RAISE EXCEPTION USING ERRCODE = 'QA001', MESSAGE = jsonb_build_object('ok', v_ok, 'det', v_det)::text;
  EXCEPTION WHEN SQLSTATE 'QA001' THEN v_r := SQLERRM::jsonb; v_casos := v_casos || jsonb_build_object('caso', v_nome, 'ok', v_r->'ok', 'det', v_r->'det');
            WHEN OTHERS THEN v_casos := v_casos || jsonb_build_object('caso', v_nome, 'ok', false, 'erro', SQLERRM);
  END;

  -- 3 · conferência de entrada: finalizar_conferencia_entrada_item com 1,5 recusa pelo mesmo código
  v_nome := '3 · conferência de entrada: quantidade fracionada recusada (QUANTIDADE_FRACIONADA)';
  BEGIN
    SELECT t2.id INTO t FROM tarefa t2 JOIN tipo_tarefa tt ON tt.id = t2.tipo_tarefa_id AND tt.descricao = 'CONFERENCIA_ENTRADA'
      JOIN produto p ON p.id = t2.produto_id
     WHERE t2.tenant_id = 'f89963dc-9afc-49be-8b70-3559c9fd80bd' AND t2.status IN ('CRIADA', 'ATRIBUIDA', 'EM_ANDAMENTO')
       AND NOT COALESCE(p.peso_variavel, false) AND p.tipo_controle::text = 'UNIDADE' LIMIT 1;
    PERFORM qa._abast_como(ADM);
    BEGIN e := finalizar_conferencia_entrada_item(t, ADM, 1.5, '', DATE '1900-01-01', DATE '1900-01-01', NULL);
    EXCEPTION WHEN OTHERS THEN e := jsonb_build_object('codigo', COALESCE(SQLERRM::jsonb->>'codigo', SQLERRM)); END;
    BEGIN e2 := finalizar_conferencia_entrada_item(t, ADM, 2, '', DATE '1900-01-01', DATE '1900-01-01', NULL);
    EXCEPTION WHEN OTHERS THEN e2 := jsonb_build_object('codigo', SQLERRM); END;
    PERFORM qa._abast_como(NULL);
    v_det := jsonb_build_object('tarefa', t, 'fracao', e, 'inteiro', e2->>'codigo');
    v_ok := t IS NOT NULL AND (e->>'codigo' = 'QUANTIDADE_FRACIONADA' OR e::text LIKE '%QUANTIDADE_FRACIONADA%')
        AND e2->>'codigo' = 'CONFERENCIA_REGISTRADA';
    RAISE EXCEPTION USING ERRCODE = 'QA001', MESSAGE = jsonb_build_object('ok', v_ok, 'det', v_det)::text;
  EXCEPTION WHEN SQLSTATE 'QA001' THEN v_r := SQLERRM::jsonb; v_casos := v_casos || jsonb_build_object('caso', v_nome, 'ok', v_r->'ok', 'det', v_r->'det');
            WHEN OTHERS THEN v_casos := v_casos || jsonb_build_object('caso', v_nome, 'ok', false, 'erro', SQLERRM);
  END;

  SELECT count(*) INTO v_falhas FROM jsonb_array_elements(v_casos) cs WHERE NOT COALESCE((cs->>'ok')::boolean, false);
  RETURN jsonb_build_object('ok', v_falhas = 0, 'falhas', v_falhas, 'total', jsonb_array_length(v_casos), 'casos', v_casos);
END $function$;
