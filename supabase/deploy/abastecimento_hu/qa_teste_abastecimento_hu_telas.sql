-- QA apenas (nunca vai para produção): apoio às telas do abastecimento (migration 20261211170600).
-- Usa as funções auxiliares de qa_teste_abastecimento_hu.sql (qa._abast_fixture, qa._abast_como).
-- Rodar: SELECT qa.fn_teste_abastecimento_hu_telas();  -- desfaz tudo no fim
CREATE OR REPLACE FUNCTION qa.fn_teste_abastecimento_hu_telas()
RETURNS jsonb
LANGUAGE plpgsql
SET search_path TO 'public'
AS $function$
DECLARE
  v_casos jsonb := '[]'::jsonb; v_falhas integer; v_r jsonb; v_nome text; v_ok boolean; v_det jsonb;
  ADM uuid := '7c937c97-e340-4598-a676-62f31f359a42';
  PERF_EMP uuid := '117217d1-2b0d-4a75-a660-1a7bff75d316'; PERF_ABS uuid := '4d70cf69-48c0-4032-b0c4-e8d5657786b8';
  f jsonb; g jsonb; c jsonb; x jsonb;
BEGIN

  v_nome := '21 · reativo acima do mínimo completa até o máximo (no mínimo a falta, em caixas); corretivo não gera; lista de operadores';
  BEGIN
    -- máximo 60: a HU de 50 não cabe inteira (30 + 50 > 60 + 10%); o reativo completa até o máximo (30 = 5 cx de 6), nunca menos que a falta (7)
    f := qa._abast_fixture('DIRETO', 1, 50, 1, 60, 30);
    PERFORM qa._abast_conceder(PERF_EMP, 'coletor.abastecimento.descer-hu', 'EXECUTE');
    PERFORM qa._abast_conceder(PERF_ABS, 'coletor.abastecimento.abastecer', 'EXECUTE');
    PERFORM qa._abast_como(ADM);
    x := jsonb_build_object(
      'corretivo', rpc_abastecimento_gerar((f->>'armazem')::uuid, 'CORRETIVO', ARRAY[(f->>'picking')::uuid], gen_random_uuid())->>'codigo',
      'sem_qtd', rpc_abastecimento_gerar((f->>'armazem')::uuid, 'REATIVO', ARRAY[(f->>'picking')::uuid], gen_random_uuid())->>'codigo');
    g := rpc_abastecimento_gerar((f->>'armazem')::uuid, 'REATIVO', ARRAY[(f->>'picking')::uuid], gen_random_uuid(),
           NULL, 'Falta na liberação da onda', NULL, 7);
    c := rpc_abastecimento_operadores();
    PERFORM qa._abast_como(NULL);
    v_det := x || jsonb_build_object('gerar', g->>'codigo', 'qtd', g->'dados'->'itens'->0->>'quantidade',
      'unidade', g->'dados'->'itens'->0->>'unidade', 'tipo', (SELECT tipo FROM abastecimento WHERE id = (g->'dados'->>'abastecimento_id')::uuid),
      'emp_descer', (SELECT o->>'descer_hu' FROM jsonb_array_elements(c->'dados') o WHERE o->>'id' = 'b7abd988-36a0-49ad-a09a-2fcdddadf10c'),
      'abs_abastecer', (SELECT o->>'abastecer' FROM jsonb_array_elements(c->'dados') o WHERE o->>'id' = '8804b352-8d7c-46b9-a72c-17c9f87deba4'));
    v_ok := v_det->>'corretivo' = 'NADA_A_ABASTECER' AND v_det->>'sem_qtd' = 'TIPO_INVALIDO' AND v_det->>'gerar' = 'ABASTECIMENTO_GERADO'
        AND (v_det->>'qtd')::numeric = 30 AND v_det->>'unidade' = 'CAIXA' AND v_det->>'tipo' = 'REATIVO'
        AND (v_det->>'emp_descer')::boolean AND (v_det->>'abs_abastecer')::boolean;
    RAISE EXCEPTION USING ERRCODE = 'QA001', MESSAGE = jsonb_build_object('ok', v_ok, 'det', v_det)::text;
  EXCEPTION WHEN SQLSTATE 'QA001' THEN v_r := SQLERRM::jsonb; v_casos := v_casos || jsonb_build_object('caso', v_nome, 'ok', v_r->'ok', 'det', v_r->'det');
            WHEN OTHERS THEN v_casos := v_casos || jsonb_build_object('caso', v_nome, 'ok', false, 'erro', SQLERRM);
  END;

  v_nome := '22 · resumo do painel: picking com HU conta em prontos; sem estoque no pulmão conta em sem saldo';
  BEGIN
    PERFORM qa._abast_como(ADM);
    x := rpc_abastecimento_necessidades('156a8a02-683a-420c-9bf2-b647a1ee486d')->'dados';
    PERFORM qa._abast_como(NULL);
    f := qa._abast_fixture('DIRETO', 1, 18, 1, 100);          -- picking zerado, HU de 18 no pulmão
    g := qa._abast_fixture('DIRETO', 1, 18, 1, 100);          -- outro produto, sem estoque no pulmão
    DELETE FROM estoque_geral WHERE hu_id = (g->>'hu1')::uuid;
    PERFORM qa._abast_como(ADM);
    c := rpc_abastecimento_necessidades('156a8a02-683a-420c-9bf2-b647a1ee486d')->'dados';
    PERFORM qa._abast_como(NULL);
    v_det := jsonb_build_object('antes', x, 'depois', c);
    v_ok := (c->>'prontos')::int = (x->>'prontos')::int + 1
        AND (c->>'sem_saldo_pulmao')::int = (x->>'sem_saldo_pulmao')::int + 1;
    RAISE EXCEPTION USING ERRCODE = 'QA001', MESSAGE = jsonb_build_object('ok', v_ok, 'det', v_det)::text;
  EXCEPTION WHEN SQLSTATE 'QA001' THEN v_r := SQLERRM::jsonb; v_casos := v_casos || jsonb_build_object('caso', v_nome, 'ok', v_r->'ok', 'det', v_r->'det');
            WHEN OTHERS THEN v_casos := v_casos || jsonb_build_object('caso', v_nome, 'ok', false, 'erro', SQLERRM);
  END;

  SELECT count(*) INTO v_falhas FROM jsonb_array_elements(v_casos) cs WHERE NOT COALESCE((cs->>'ok')::boolean, false);
  RETURN jsonb_build_object('ok', v_falhas = 0, 'falhas', v_falhas, 'total', jsonb_array_length(v_casos), 'casos', v_casos);
END $function$;
