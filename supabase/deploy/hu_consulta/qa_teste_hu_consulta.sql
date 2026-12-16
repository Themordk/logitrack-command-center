-- Bateria da Consulta de HU no coletor (16/12/2026). Só QA; nunca rodar em produção.
-- Roda como usuário conectado (role authenticated + request.jwt.claims); cada caso se desfaz sozinho.
-- Usa as HUs que já existem no QA (uma encerrada no picking, uma armazenada, uma aberta ou fechada com itens).
-- Uso: SELECT qa.fn_teste_hu_consulta();

CREATE OR REPLACE FUNCTION qa.fn_teste_hu_consulta()
RETURNS jsonb
LANGUAGE plpgsql
SET search_path TO 'public'
AS $function$
DECLARE
  ADM uuid := '7c937c97-e340-4598-a676-62f31f359a42';
  TEN uuid := 'f89963dc-9afc-49be-8b70-3559c9fd80bd';
  v_casos jsonb := '[]'::jsonb; v_falhas int := 0; v_nome text; v_ok boolean; v_det jsonb;
  r jsonb; d jsonb; v_enc text; v_arm text; v_arm_id uuid; v_ab text; v_ab_id uuid; v_end record; v_n int; v_m numeric; v_x numeric;
BEGIN
  SELECT h.codigo_hu INTO v_enc FROM hu h JOIN hu_evento e ON e.hu_id = h.id AND e.evento = 'DESCARTADA' AND e.dados ? 'picking'
   WHERE h.tenant_id = TEN AND h.status = 'DESCARTADA' ORDER BY e.created_at DESC LIMIT 1;
  SELECT h.codigo_hu, h.id INTO v_arm, v_arm_id FROM hu h
   WHERE h.tenant_id = TEN AND h.status = 'ARMAZENADA'
     AND (SELECT count(DISTINCT eg.endereco_id) FROM estoque_geral eg WHERE eg.hu_id = h.id AND eg.quantidade_total > 0) = 1
   ORDER BY h.created_at DESC LIMIT 1;
  SELECT h.codigo_hu, h.id INTO v_ab, v_ab_id FROM hu h
   WHERE h.tenant_id = TEN AND h.status IN ('ABERTA', 'FECHADA') AND EXISTS (SELECT 1 FROM hu_item hi WHERE hi.hu_id = h.id)
   ORDER BY (SELECT count(*) FROM hu_item hi WHERE hi.hu_id = h.id) DESC LIMIT 1;

  FOR i IN 1..10 LOOP
    v_ok := false; v_det := NULL;
    BEGIN
      PERFORM qa._abast_como(ADM);
      CASE i
      WHEN 1 THEN
        v_nome := '01 · HU esvaziada no picking: encerrada, tipo ESVAZIADA_NO_PICKING, picking, último endereço e sem verificar local';
        r := rpc_coletor_hu_consulta(v_enc); d := r->'dados'->'situacao';
        v_det := jsonb_build_object('hu', v_enc, 'situacao', d, 'acoes', r->'dados'->'acoes');
        v_ok := (d->>'encerrada')::boolean AND d->>'tipo' = 'ESVAZIADA_NO_PICKING' AND d->>'local_encerramento' IS NOT NULL
            AND d->>'endereco_atual' IS NULL AND d->>'ultimo_endereco' IS NOT NULL AND d->>'ultimo_endereco' <> d->>'local_encerramento'
            AND d->>'encerrada_em' IS NOT NULL AND NOT (r->'dados'->'acoes'->>'verificar_local')::boolean
            AND r->'dados'->'acoes'->>'verificar_local_motivo' IS NOT NULL;
      WHEN 2 THEN
        v_nome := '02 · HU armazenada: está no único endereço com saldo, desde a armazenagem ou movimento, conteúdo do estoque';
        r := rpc_coletor_hu_consulta(v_arm); d := r->'dados';
        SELECT e.descricao INTO v_end FROM estoque_geral eg JOIN endereco e ON e.id = eg.endereco_id
         WHERE eg.hu_id = v_arm_id AND eg.quantidade_total > 0 LIMIT 1;
        SELECT sum(quantidade_total) INTO v_m FROM estoque_geral WHERE hu_id = v_arm_id AND quantidade_total > 0;
        SELECT sum((l->>'quantidade')::numeric) INTO v_x FROM jsonb_array_elements(d->'conteudo'->'linhas') l;
        v_det := jsonb_build_object('hu', v_arm, 'situacao', d->'situacao', 'estoque', v_m, 'conteudo', v_x, 'origem', d->'conteudo'->>'origem');
        v_ok := NOT (d->'situacao'->>'encerrada')::boolean AND d->'situacao'->>'endereco_atual' = v_end.descricao
            AND d->'situacao'->>'desde' IS NOT NULL AND d->'conteudo'->>'origem' = 'ESTOQUE' AND v_x = v_m
            AND (d->'acoes'->>'verificar_local')::boolean;
      WHEN 3 THEN
        v_nome := '03 · HU aberta ou fechada: sem endereço atual, conteúdo dos itens conferidos';
        r := rpc_coletor_hu_consulta(v_ab); d := r->'dados';
        v_det := jsonb_build_object('hu', v_ab, 'situacao', d->'situacao', 'origem', d->'conteudo'->>'origem');
        v_ok := NOT (d->'situacao'->>'encerrada')::boolean AND d->'situacao'->>'endereco_atual' IS NULL
            AND d->'conteudo'->>'origem' = 'ITENS';
      WHEN 4 THEN
        v_nome := '04 · Conteúdo agrupado: uma linha por SKU + lote + validade, mesma soma dos itens, com fator de caixa';
        r := rpc_coletor_hu_consulta(v_enc); d := r->'dados';
        SELECT count(*), sum(q) INTO v_n, v_m FROM (
          SELECT hi.produto_id, nullif(btrim(hi.lote), ''), hi.data_validade, sum(hi.quantidade) q
            FROM hu_item hi JOIN hu h ON h.id = hi.hu_id WHERE h.codigo_hu = v_enc AND h.tenant_id = TEN
           GROUP BY 1, 2, 3) g;
        SELECT sum((l->>'quantidade')::numeric) INTO v_x FROM jsonb_array_elements(d->'conteudo'->'linhas') l;
        v_det := jsonb_build_object('itens_brutos', jsonb_array_length(d->'itens'), 'linhas', jsonb_array_length(d->'conteudo'->'linhas'),
                                    'grupos', v_n, 'soma', v_x, 'esperado', v_m, 'linha', d->'conteudo'->'linhas'->0);
        v_ok := jsonb_array_length(d->'conteudo'->'linhas') = v_n AND v_x = v_m
            AND jsonb_array_length(d->'itens') > jsonb_array_length(d->'conteudo'->'linhas')
            AND (d->'conteudo'->'linhas'->0->>'fator_caixa') IS NOT NULL;
      WHEN 5 THEN
        v_nome := '05 · Histórico: até 6 eventos, mais recente primeiro, sem impressão de etiqueta, com endereço e usuário';
        r := rpc_coletor_hu_consulta(v_enc); d := r->'dados'->'eventos';
        SELECT count(*) INTO v_n FROM jsonb_array_elements(d) WITH ORDINALITY a(e, n)
          JOIN jsonb_array_elements(d) WITH ORDINALITY b(e, n) ON b.n = a.n + 1
         WHERE (a.e->>'em')::timestamptz < (b.e->>'em')::timestamptz;
        v_det := jsonb_build_object('eventos', jsonb_array_length(d), 'fora_de_ordem', v_n, 'primeiro', d->0);
        v_ok := jsonb_array_length(d) BETWEEN 1 AND 6 AND v_n = 0
            AND NOT EXISTS (SELECT 1 FROM jsonb_array_elements(d) e WHERE e->>'evento' = 'IMPRESSA')
            AND d->0->>'evento' = 'ESVAZIADA_NO_PICKING' AND d->0->>'endereco' IS NOT NULL AND d->0->>'usuario' IS NOT NULL;
      WHEN 6 THEN
        v_nome := '06 · Verificar local de HU encerrada é recusado (HU_ENCERRADA) e não grava evento';
        SELECT count(*) INTO v_n FROM hu_evento e JOIN hu h ON h.id = e.hu_id WHERE h.codigo_hu = v_enc AND e.evento = 'VERIFICADA';
        r := rpc_coletor_hu_verificar_local_lido((SELECT id FROM hu WHERE codigo_hu = v_enc AND tenant_id = TEN), 'R01-P02-N03-A04');
        SELECT count(*) INTO v_m FROM hu_evento e JOIN hu h ON h.id = e.hu_id WHERE h.codigo_hu = v_enc AND e.evento = 'VERIFICADA';
        v_det := jsonb_build_object('resposta', r, 'eventos_antes', v_n, 'eventos_depois', v_m);
        v_ok := NOT (r->>'sucesso')::boolean AND r->>'codigo' = 'HU_ENCERRADA' AND v_m = v_n;
      WHEN 7 THEN
        v_nome := '07 · Verificar local pelo endereço lido: descrição (minúscula), código numérico e endereço errado';
        SELECT e.descricao, e.codigo_endereco INTO v_end FROM estoque_geral eg JOIN endereco e ON e.id = eg.endereco_id
         WHERE eg.hu_id = v_arm_id AND eg.quantidade_total > 0 LIMIT 1;
        v_det := jsonb_build_object(
          'por_descricao', rpc_coletor_hu_verificar_local_lido(v_arm_id, '  ' || lower(v_end.descricao) || ' '),
          'por_codigo', rpc_coletor_hu_verificar_local_lido(v_arm_id, v_end.codigo_endereco::text),
          'inexistente', rpc_coletor_hu_verificar_local_lido(v_arm_id, 'R99-X'),
          'vazio', rpc_coletor_hu_verificar_local_lido(v_arm_id, '  '));
        v_ok := (v_det->'por_descricao'->>'confere')::boolean AND (v_det->'por_codigo'->>'confere')::boolean
            AND v_det->'inexistente'->>'codigo' = 'ENDERECO_NAO_ENCONTRADO' AND v_det->'vazio'->>'codigo' = 'ENDERECO_NAO_ENCONTRADO';
      WHEN 8 THEN
        v_nome := '08 · Verificar local em outro endereço registra a divergência (não confere)';
        SELECT e.descricao INTO v_end FROM endereco e
         WHERE e.tenant_id = TEN AND e.id NOT IN (SELECT eg.endereco_id FROM estoque_geral eg WHERE eg.hu_id = v_arm_id) LIMIT 1;
        r := rpc_coletor_hu_verificar_local_lido(v_arm_id, v_end.descricao);
        v_det := jsonb_build_object('resposta', r);
        v_ok := (r->>'sucesso')::boolean AND NOT (r->>'confere')::boolean
            AND (rpc_coletor_hu_consulta(v_arm)->'dados'->'ultima_verificacao'->>'confere') = 'false';
      WHEN 9 THEN
        v_nome := '09 · Compatível com a tela atual: hu, itens, estoque e ultima_verificacao continuam; HU inexistente = NAO_ENCONTRADO';
        r := rpc_coletor_hu_consulta(v_arm);
        d := rpc_coletor_hu_consulta('HU-999999999');
        v_det := jsonb_build_object('chaves', (SELECT jsonb_agg(k) FROM jsonb_object_keys(r->'dados') k), 'inexistente', d);
        v_ok := (r->'dados') ?& ARRAY['hu', 'itens', 'estoque', 'ultima_verificacao', 'situacao', 'conteudo', 'eventos', 'acoes']
            AND NOT (d->>'sucesso')::boolean AND d->>'codigo' = 'NAO_ENCONTRADO';
      WHEN 10 THEN
        v_nome := '10 · Permissões: anon não executa as duas funções; authenticated executa';
        PERFORM qa._abast_como(NULL);
        SELECT jsonb_object_agg(p.proname, jsonb_build_object('anon', has_function_privilege('anon', p.oid, 'execute'),
                                                               'auth', has_function_privilege('authenticated', p.oid, 'execute')))
          INTO v_det FROM pg_proc p WHERE p.proname IN ('rpc_coletor_hu_consulta', 'rpc_coletor_hu_verificar_local_lido');
        v_ok := NOT (v_det->'rpc_coletor_hu_verificar_local_lido'->>'anon')::boolean
            AND (v_det->'rpc_coletor_hu_verificar_local_lido'->>'auth')::boolean
            AND (v_det->'rpc_coletor_hu_consulta'->>'auth')::boolean;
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
  RETURN jsonb_build_object('ok', v_falhas = 0, 'total', jsonb_array_length(v_casos), 'falhas', v_falhas,
                            'massa', jsonb_build_object('encerrada', v_enc, 'armazenada', v_arm, 'aberta', v_ab), 'casos', v_casos);
END $function$;
