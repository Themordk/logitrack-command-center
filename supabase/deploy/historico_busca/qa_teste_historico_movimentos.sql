-- Bateria do relatório Histórico de movimentações (busca por SKU, HU ou lote). Só QA; nunca rodar em produção.
-- Roda como usuário conectado (role authenticated + request.jwt.claims) e desfaz tudo ao fim de cada caso.
-- Uso: SELECT qa.fn_teste_historico_movimentos();

CREATE OR REPLACE FUNCTION qa.fn_teste_historico_movimentos()
RETURNS jsonb
LANGUAGE plpgsql
SET search_path TO 'public'
AS $function$
DECLARE
  ADM uuid := '7c937c97-e340-4598-a676-62f31f359a42';
  TEN uuid := 'f89963dc-9afc-49be-8b70-3559c9fd80bd';
  D0  date := DATE '2020-01-01';
  D1  date := DATE '2030-12-31';
  v_casos jsonb := '[]'::jsonb; v_falhas int := 0; v_nome text; v_ok boolean; v_det jsonb;
  r record; v_sku text; v_dif int; v_n int; v_m int; v_meio date; v_hu uuid; v_cod text; v_lote text; v_err text;
  v_skus int := 0; v_difs jsonb := '[]'::jsonb;
BEGIN
  FOR i IN 1..11 LOOP
    v_ok := false; v_det := NULL; v_err := NULL;
    BEGIN
      PERFORM qa._abast_como(ADM);
      CASE i
      WHEN 1 THEN
        v_nome := '01 · SKU: mesmas linhas, saldos e saldo global da função antiga, em todos os SKUs com movimento';
        FOR r IN SELECT DISTINCT pr.sku FROM estoque_movimento em JOIN produto pr ON pr.id = em.produto_id
                  WHERE em.tenant_id = TEN LOOP
          v_skus := v_skus + 1;
          SELECT count(*) INTO v_dif FROM (
            (SELECT o.id, o.tipo_movimento, o.quantidade, o.lote, o.hu_id, o.sku, o.endereco_origem, o.endereco_destino,
                    o.usuario_nome, o.tipo_documento_origem, o.tipo_tarefa_codigo, o.tarefa_execucao_id, o.tarefa_execucao_status,
                    o.saldo_anterior_origem, o.saldo_posterior_origem, o.saldo_anterior_destino, o.saldo_posterior_destino,
                    o.saldo_inicial, o.saldo_final, o.saldo_global_anterior, o.saldo_global_posterior, o.estorno_da_execucao_id
               FROM rpc_historico_movimento_com_saldo(TEN, NULL, D0, D1, r.sku) o
             EXCEPT
             SELECT n.id, n.tipo_movimento, n.quantidade, n.lote, n.hu_id, n.sku, n.endereco_origem, n.endereco_destino,
                    n.usuario_nome, n.tipo_documento_origem, n.tipo_tarefa_codigo, n.tarefa_execucao_id, n.tarefa_execucao_status,
                    n.saldo_anterior_origem, n.saldo_posterior_origem, n.saldo_anterior_destino, n.saldo_posterior_destino,
                    n.saldo_inicial, n.saldo_final, n.saldo_global_anterior, n.saldo_global_posterior, n.estorno_da_execucao_id
               FROM rpc_relatorio_historico_movimentos(D0, D1, 'SKU', r.sku) n)
            UNION ALL
            (SELECT n.id, n.tipo_movimento, n.quantidade, n.lote, n.hu_id, n.sku, n.endereco_origem, n.endereco_destino,
                    n.usuario_nome, n.tipo_documento_origem, n.tipo_tarefa_codigo, n.tarefa_execucao_id, n.tarefa_execucao_status,
                    n.saldo_anterior_origem, n.saldo_posterior_origem, n.saldo_anterior_destino, n.saldo_posterior_destino,
                    n.saldo_inicial, n.saldo_final, n.saldo_global_anterior, n.saldo_global_posterior, n.estorno_da_execucao_id
               FROM rpc_relatorio_historico_movimentos(D0, D1, 'SKU', r.sku) n
             EXCEPT
             SELECT o.id, o.tipo_movimento, o.quantidade, o.lote, o.hu_id, o.sku, o.endereco_origem, o.endereco_destino,
                    o.usuario_nome, o.tipo_documento_origem, o.tipo_tarefa_codigo, o.tarefa_execucao_id, o.tarefa_execucao_status,
                    o.saldo_anterior_origem, o.saldo_posterior_origem, o.saldo_anterior_destino, o.saldo_posterior_destino,
                    o.saldo_inicial, o.saldo_final, o.saldo_global_anterior, o.saldo_global_posterior, o.estorno_da_execucao_id
               FROM rpc_historico_movimento_com_saldo(TEN, NULL, D0, D1, r.sku) o)) x;
          IF v_dif > 0 THEN v_difs := v_difs || to_jsonb(r.sku); END IF;
        END LOOP;
        v_det := jsonb_build_object('skus', v_skus, 'skus_com_diferenca', v_difs);
        v_ok := v_skus > 0 AND jsonb_array_length(v_difs) = 0;
      WHEN 2 THEN
        v_nome := '02 · SKU com período no meio da história: saldo global igual ao da função antiga (cálculo em duas partes)';
        SELECT pr.sku INTO v_sku FROM estoque_movimento em JOIN produto pr ON pr.id = em.produto_id
         WHERE em.tenant_id = TEN GROUP BY pr.sku ORDER BY count(*) DESC LIMIT 1;
        SELECT (min(criado_em) + (max(criado_em) - min(criado_em)) / 2)::date INTO v_meio
          FROM estoque_movimento em JOIN produto pr ON pr.id = em.produto_id WHERE em.tenant_id = TEN AND pr.sku = v_sku;
        SELECT count(*), count(*) FILTER (WHERE o.saldo_global_anterior IS DISTINCT FROM n.saldo_global_anterior
                                             OR o.saldo_global_posterior IS DISTINCT FROM n.saldo_global_posterior)
          INTO v_n, v_dif
          FROM rpc_relatorio_historico_movimentos(v_meio - 2, v_meio + 2, 'SKU', v_sku) n
          JOIN rpc_historico_movimento_com_saldo(TEN, NULL, D0, D1, v_sku) o ON o.id = n.id;
        v_det := jsonb_build_object('sku', v_sku, 'periodo', format('%s a %s', v_meio - 2, v_meio + 2), 'linhas', v_n, 'diferentes', v_dif);
        v_ok := v_n > 0 AND v_dif = 0;
      WHEN 3 THEN
        v_nome := '03 · HU: traz os movimentos em que a HU foi origem e em que foi destino, com o código de cada uma';
        SELECT COALESCE(em.hu_destino_id, em.hu_id) INTO v_hu FROM estoque_movimento em
         WHERE em.tenant_id = TEN AND em.hu_destino_id IS NOT NULL AND em.hu_destino_id <> '00000000-0000-0000-0000-000000000000' LIMIT 1;
        IF v_hu IS NULL THEN
          SELECT em.hu_id INTO v_hu FROM estoque_movimento em
           WHERE em.tenant_id = TEN AND em.hu_id <> '00000000-0000-0000-0000-000000000000' LIMIT 1;
        END IF;
        SELECT codigo_hu INTO v_cod FROM hu WHERE id = v_hu;
        SELECT count(*) INTO v_m FROM estoque_movimento em
         WHERE em.tenant_id = TEN AND (em.hu_id = v_hu OR em.hu_destino_id = v_hu);
        SELECT count(*),
               count(*) FILTER (WHERE (n.hu_id = v_hu AND n.hu_codigo = v_cod) OR (n.hu_destino_id = v_hu AND n.hu_destino_codigo = v_cod))
          INTO v_n, v_dif
          FROM rpc_relatorio_historico_movimentos(D0, D1, 'HU', v_cod) n;
        v_det := jsonb_build_object('hu', v_cod, 'no_ledger', v_m, 'no_relatorio', v_n, 'com_codigo_certo', v_dif);
        v_ok := v_m > 0 AND v_n = v_m AND v_dif = v_m;
      WHEN 4 THEN
        v_nome := '04 · HU: código em minúscula, com espaços ou com o prefixo ]C1 da leitura encontra a mesma HU';
        SELECT count(*) INTO v_n FROM rpc_relatorio_historico_movimentos(D0, D1, 'HU', v_cod);
        SELECT count(*) INTO v_m FROM rpc_relatorio_historico_movimentos(D0, D1, 'hu', '  ' || lower(v_cod) || ' ');
        SELECT count(*) INTO v_dif FROM rpc_relatorio_historico_movimentos(D0, D1, 'HU', ']C1' || v_cod);
        v_det := jsonb_build_object('hu', v_cod, 'exato', v_n, 'minusculo', v_m, 'com_c1', v_dif);
        v_ok := v_n > 0 AND v_m = v_n AND v_dif = v_n;
      WHEN 5 THEN
        v_nome := '05 · Coluna HU: movimento sem HU volta sem código (a HU SEM_HU do cadastro não aparece)';
        SELECT count(*), count(*) FILTER (WHERE n.hu_codigo IS NOT NULL OR n.hu_destino_codigo IS NOT NULL)
          INTO v_n, v_dif
          FROM estoque_movimento em JOIN produto pr ON pr.id = em.produto_id,
               LATERAL rpc_relatorio_historico_movimentos(D0, D1, 'SKU', pr.sku) n
         WHERE em.tenant_id = TEN AND em.hu_id = '00000000-0000-0000-0000-000000000000'
           AND em.hu_destino_id IS NULL AND n.id = em.id;
        BEGIN
          PERFORM 1 FROM rpc_relatorio_historico_movimentos(D0, D1, 'HU', 'SEM_HU');
          v_err := 'aceitou';
        EXCEPTION WHEN OTHERS THEN v_err := (SQLERRM::jsonb)->>'codigo';
        END;
        v_det := jsonb_build_object('sem_hu', v_n, 'com_codigo_indevido', v_dif, 'busca_SEM_HU', v_err);
        v_ok := v_n > 0 AND v_dif = 0 AND v_err = 'HISTORICO_HU_NAO_ENCONTRADA';
      WHEN 6 THEN
        v_nome := '06 · Lote: maiúscula e espaços ignorados; traz todos os movimentos daquele lote';
        SELECT em.lote INTO v_lote FROM estoque_movimento em WHERE em.tenant_id = TEN AND btrim(COALESCE(em.lote, '')) <> '' LIMIT 1;
        SELECT count(*) INTO v_m FROM estoque_movimento em WHERE em.tenant_id = TEN AND lower(btrim(em.lote)) = lower(btrim(v_lote));
        SELECT count(*) INTO v_n FROM rpc_relatorio_historico_movimentos(D0, D1, 'LOTE', ' ' || lower(v_lote) || ' ');
        SELECT count(*) INTO v_dif FROM rpc_relatorio_historico_movimentos(D0, D1, 'LOTE', upper(v_lote));
        v_det := jsonb_build_object('lote', v_lote, 'no_ledger', v_m, 'minusculo_com_espacos', v_n, 'maiusculo', v_dif);
        v_ok := v_m > 0 AND v_n = v_m AND v_dif = v_m;
      WHEN 7 THEN
        v_nome := '07 · Filtros de tipo de movimento e de endereço dão o mesmo resultado da função antiga';
        SELECT pr.sku INTO v_sku FROM estoque_movimento em JOIN produto pr ON pr.id = em.produto_id
         WHERE em.tenant_id = TEN AND em.tipo_movimento = 3 GROUP BY pr.sku ORDER BY count(*) DESC LIMIT 1;
        SELECT e.rua INTO v_m FROM estoque_movimento em JOIN produto pr ON pr.id = em.produto_id
          JOIN endereco e ON e.id = COALESCE(em.endereco_destino_id, em.endereco_origem_id)
         WHERE em.tenant_id = TEN AND pr.sku = v_sku LIMIT 1;
        SELECT count(*) INTO v_dif FROM (
          (SELECT o.id FROM rpc_historico_movimento_com_saldo(TEN, NULL, D0, D1, v_sku, 3::smallint) o
           EXCEPT SELECT n.id FROM rpc_relatorio_historico_movimentos(D0, D1, 'SKU', v_sku, NULL, 3::smallint) n)
          UNION ALL
          (SELECT n.id FROM rpc_relatorio_historico_movimentos(D0, D1, 'SKU', v_sku, NULL, 3::smallint) n
           EXCEPT SELECT o.id FROM rpc_historico_movimento_com_saldo(TEN, NULL, D0, D1, v_sku, 3::smallint) o)
          UNION ALL
          (SELECT o.id FROM rpc_historico_movimento_com_saldo(TEN, NULL, D0, D1, v_sku, NULL, NULL, v_m) o
           EXCEPT SELECT n.id FROM rpc_relatorio_historico_movimentos(D0, D1, 'SKU', v_sku, NULL, NULL, NULL, v_m) n)
          UNION ALL
          (SELECT n.id FROM rpc_relatorio_historico_movimentos(D0, D1, 'SKU', v_sku, NULL, NULL, NULL, v_m) n
           EXCEPT SELECT o.id FROM rpc_historico_movimento_com_saldo(TEN, NULL, D0, D1, v_sku, NULL, NULL, v_m) o)) x;
        SELECT count(*) INTO v_n FROM rpc_relatorio_historico_movimentos(D0, D1, 'SKU', v_sku, NULL, 3::smallint);
        v_det := jsonb_build_object('sku', v_sku, 'rua', v_m, 'transferencias', v_n, 'diferencas', v_dif);
        v_ok := v_n > 0 AND v_dif = 0;
      WHEN 8 THEN
        v_nome := '08 · Erros: busca vazia ou tipo inválido, HU inexistente, período invertido, empresa de fora';
        v_det := '{}'::jsonb;
        BEGIN PERFORM 1 FROM rpc_relatorio_historico_movimentos(D0, D1, 'SKU', '  ');
          v_det := v_det || '{"vazio":"aceitou"}'; EXCEPTION WHEN OTHERS THEN v_det := v_det || jsonb_build_object('vazio', (SQLERRM::jsonb)->>'codigo'); END;
        BEGIN PERFORM 1 FROM rpc_relatorio_historico_movimentos(D0, D1, 'EAN', '123');
          v_det := v_det || '{"tipo":"aceitou"}'; EXCEPTION WHEN OTHERS THEN v_det := v_det || jsonb_build_object('tipo', (SQLERRM::jsonb)->>'codigo'); END;
        BEGIN PERFORM 1 FROM rpc_relatorio_historico_movimentos(D0, D1, 'HU', 'HU-999999999');
          v_det := v_det || '{"hu":"aceitou"}'; EXCEPTION WHEN OTHERS THEN v_det := v_det || jsonb_build_object('hu', (SQLERRM::jsonb)->>'codigo', 'hu_msg', (SQLERRM::jsonb)->>'mensagem'); END;
        BEGIN PERFORM 1 FROM rpc_relatorio_historico_movimentos(D1, D0, 'SKU', 'X');
          v_det := v_det || '{"periodo":"aceitou"}'; EXCEPTION WHEN OTHERS THEN v_det := v_det || jsonb_build_object('periodo', (SQLERRM::jsonb)->>'codigo'); END;
        BEGIN PERFORM 1 FROM rpc_relatorio_historico_movimentos(D0, D1, 'SKU', 'X', gen_random_uuid());
          v_det := v_det || '{"empresa":"aceitou"}'; EXCEPTION WHEN OTHERS THEN v_det := v_det || jsonb_build_object('empresa', (SQLERRM::jsonb)->>'codigo'); END;
        SELECT count(*) INTO v_n FROM rpc_relatorio_historico_movimentos(D0, D1, 'SKU', 'SKU-QUE-NAO-EXISTE');
        v_det := v_det || jsonb_build_object('sku_inexistente_linhas', v_n);
        v_ok := v_det->>'vazio' = 'HISTORICO_BUSCA_OBRIGATORIA' AND v_det->>'tipo' = 'HISTORICO_BUSCA_OBRIGATORIA'
            AND v_det->>'hu' = 'HISTORICO_HU_NAO_ENCONTRADA' AND v_det->>'periodo' = 'HISTORICO_PERIODO_INVALIDO'
            AND v_det->>'empresa' = 'EMPRESA_INVALIDA' AND v_n = 0;
      WHEN 9 THEN
        v_nome := '09 · Período no dia de Fortaleza: movimento às 22h de um dia (01h UTC do seguinte) entra no dia local';
        SELECT em.id, (em.criado_em AT TIME ZONE 'America/Fortaleza')::date, pr.sku INTO v_hu, v_meio, v_sku
          FROM estoque_movimento em JOIN produto pr ON pr.id = em.produto_id
         WHERE em.tenant_id = TEN
           AND (em.criado_em AT TIME ZONE 'America/Fortaleza')::date <> (em.criado_em AT TIME ZONE 'UTC')::date
         LIMIT 1;
        IF v_hu IS NULL THEN
          v_det := jsonb_build_object('aviso', 'nenhum movimento entre 21h e 0h no QA; caso sem dado');
          v_ok := true;
        ELSE
          SELECT count(*) INTO v_n FROM rpc_relatorio_historico_movimentos(v_meio, v_meio, 'SKU', v_sku) n WHERE n.id = v_hu;
          v_det := jsonb_build_object('movimento', v_hu, 'dia_local', v_meio, 'encontrado', v_n);
          v_ok := v_n = 1;
        END IF;
      WHEN 10 THEN
        v_nome := '10 · Sessão sem usuário do LogiTrack é recusada (SESSAO_SEM_TENANT)';
        PERFORM qa._abast_como(gen_random_uuid());
        BEGIN PERFORM 1 FROM rpc_relatorio_historico_movimentos(D0, D1, 'SKU', 'X'); v_err := 'aceitou';
        EXCEPTION WHEN OTHERS THEN v_err := (SQLERRM::jsonb)->>'codigo'; END;
        v_det := jsonb_build_object('resultado', v_err);
        v_ok := v_err = 'SESSAO_SEM_TENANT';
      WHEN 11 THEN
        v_nome := '11 · Permissões: anon não executa; authenticated executa';
        PERFORM qa._abast_como(NULL);
        SELECT jsonb_build_object(
                 'anon', has_function_privilege('anon', p.oid, 'execute'),
                 'authenticated', has_function_privilege('authenticated', p.oid, 'execute'),
                 'security_definer', p.prosecdef)
          INTO v_det
          FROM pg_proc p WHERE p.proname = 'rpc_relatorio_historico_movimentos';
        v_ok := NOT (v_det->>'anon')::boolean AND (v_det->>'authenticated')::boolean;
      END CASE;
      RAISE EXCEPTION USING ERRCODE = 'QA001', MESSAGE = 'desfazer';
    EXCEPTION
      WHEN SQLSTATE 'QA001' THEN NULL;
      WHEN OTHERS THEN
        v_ok := false; v_det := jsonb_build_object('erro', SQLERRM, 'estado', SQLSTATE, 'parcial', v_det);
    END;
    PERFORM qa._abast_como(NULL);
    v_ok := COALESCE(v_ok, false);
    IF NOT v_ok THEN v_falhas := v_falhas + 1; END IF;
    v_casos := v_casos || jsonb_build_object('caso', v_nome, 'ok', v_ok, 'detalhe', v_det);
  END LOOP;
  RETURN jsonb_build_object('ok', v_falhas = 0, 'total', jsonb_array_length(v_casos), 'falhas', v_falhas, 'casos', v_casos);
END $function$;
