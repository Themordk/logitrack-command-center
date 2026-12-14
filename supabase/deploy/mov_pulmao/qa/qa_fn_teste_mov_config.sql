-- QA (não vai para produção): bateria das configurações do armazém por etapa.
-- Cada caso roda como usuário real (JWT simulado) e é desfeito no fim (exceção controlada).
CREATE OR REPLACE FUNCTION qa.fn_teste_mov_config()
RETURNS jsonb
LANGUAGE plpgsql
SET search_path TO 'public'
AS $function$
DECLARE
  ADM uuid := '7c937c97-e340-4598-a676-62f31f359a42';
  SEMP uuid; ARM uuid := '156a8a02-683a-420c-9bf2-b647a1ee486d'; OUTRO uuid;
  v_casos jsonb := '[]'::jsonb; v_falhas int := 0; v_nome text; v_ok boolean; v_det jsonb;
  r jsonb; r2 jsonb; op uuid; v_reg jsonb; v_n int;
BEGIN
  SELECT auth_user_id INTO SEMP FROM usuario WHERE id = 'db90f82e-b90a-4f14-af5a-61896c140512';
  SELECT id INTO OUTRO FROM armazem WHERE tenant_id <> 'f89963dc-9afc-49be-8b70-3559c9fd80bd' LIMIT 1;

  FOR i IN 1..12 LOOP
    v_ok := false; v_det := NULL;
    BEGIN
      CASE i
      WHEN 1 THEN
        v_nome := '01 · obter: 7 etapas (LMS fica na tela do LMS), padrões do pulmão, pode editar';
        PERFORM qa._abast_como(ADM);
        r := rpc_armazem_config_obter(ARM);
        PERFORM qa._abast_como(NULL);
        SELECT f INTO r2 FROM jsonb_array_elements(r->'dados'->'etapas') e, jsonb_array_elements(e->'cartoes') c, jsonb_array_elements(c->'campos') f
         WHERE f->>'chave' = 'regra.PULMAO.permite_mistura_sku';
        v_det := jsonb_build_object('etapas', jsonb_array_length(r->'dados'->'etapas'), 'pode_editar', r->'dados'->'pode_editar', 'mistura_pulmao', r2->'valor');
        v_ok := (r->>'sucesso')::boolean AND jsonb_array_length(r->'dados'->'etapas') = 7 AND (r->'dados'->>'pode_editar')::boolean
                AND (r2->>'valor')::boolean AND NOT (r2->>'alterado')::boolean;
      WHEN 2 THEN
        v_nome := '02 · salvar sem permissão: SEM_PERMISSAO';
        PERFORM qa._abast_como(SEMP);
        r := rpc_armazem_config_salvar(ARM, '{"cfg.mov_avulso":"SO_ORDEM"}', gen_random_uuid());
        PERFORM qa._abast_como(NULL);
        v_det := r; v_ok := r->>'codigo' = 'SEM_PERMISSAO';
      WHEN 3 THEN
        v_nome := '03 · validações: chave desconhecida, fora da faixa, chave do LMS recusada, opção inválida';
        PERFORM qa._abast_como(ADM);
        v_det := jsonb_build_object(
          'chave', rpc_armazem_config_salvar(ARM, '{"cfg.tenant_id":"x"}', NULL)->>'codigo',
          'faixa', rpc_armazem_config_salvar(ARM, '{"cfg.pulmao_reserva_destino_min":0}', NULL)->>'codigo',
          'lms', rpc_armazem_config_salvar(ARM, '{"cfg.lms_faixa_bom_pct":120}', NULL)->>'codigo',
          'opcao', rpc_armazem_config_salvar(ARM, '{"cfg.mov_avulso":"TALVEZ"}', NULL)->>'codigo',
          'tipo', rpc_armazem_config_salvar(ARM, '{"regra.PULMAO.permite_mistura_sku":"nao"}', NULL)->>'codigo');
        PERFORM qa._abast_como(NULL);
        v_ok := v_det = '{"chave":"CONFIG_CHAVE_INVALIDA","faixa":"CONFIG_FORA_DA_FAIXA","lms":"CONFIG_CHAVE_INVALIDA","opcao":"CONFIG_VALOR_INVALIDO","tipo":"CONFIG_VALOR_INVALIDO"}'::jsonb;
      WHEN 4 THEN
        v_nome := '04 · pulmão sem mistura de produto: cria a regra PULMAO só no 1º salvar, demais itens seguem permitidos';
        SELECT count(*) INTO v_n FROM regra_armazenagem WHERE armazem_id = ARM AND escopo = 'PULMAO';
        PERFORM qa._abast_como(ADM);
        r := rpc_armazem_config_salvar(ARM, '{"regra.PULMAO.permite_mistura_sku":false}', gen_random_uuid());
        PERFORM qa._abast_como(NULL);
        v_reg := _fn_armazem_regras('f89963dc-9afc-49be-8b70-3559c9fd80bd', ARM)->'pulmao';
        v_det := jsonb_build_object('antes', v_n, 'r', r->>'codigo', 'regra', v_reg,
                   'eventos', (SELECT count(*) FROM armazem_config_evento WHERE armazem_id = ARM AND chave = 'regra.PULMAO.permite_mistura_sku'));
        v_ok := v_n = 0 AND r->>'codigo' = 'CONFIG_SALVA' AND (v_reg->>'existe')::boolean AND NOT (v_reg->>'mistura_sku')::boolean
                AND (v_reg->>'mistura_lote')::boolean AND (v_reg->>'mistura_validade')::boolean AND (v_reg->>'usar_curva')::boolean
                AND (v_det->>'eventos')::int = 1;
      WHEN 5 THEN
        v_nome := '05 · HU: nasce como cópia do picking e muda só o campo pedido';
        PERFORM qa._abast_como(ADM);
        r := rpc_armazem_config_salvar(ARM, '{"regra.HU.tolerancia_validade_dias":15}', NULL);
        PERFORM qa._abast_como(NULL);
        v_reg := _fn_armazem_regras('f89963dc-9afc-49be-8b70-3559c9fd80bd', ARM);
        v_det := jsonb_build_object('hu', v_reg->'hu', 'picking', v_reg->'picking');
        v_ok := (v_reg->'hu'->>'existe')::boolean AND (v_reg->'hu'->>'tolerancia_dias')::int = 15
                AND v_reg->'hu'->'mistura_sku' = v_reg->'picking'->'mistura_sku'
                AND v_reg->'hu'->'mistura_lote' = v_reg->'picking'->'mistura_lote';
      WHEN 6 THEN
        v_nome := '06 · mesma operação repetida: devolve a 1ª resposta e não grava de novo';
        op := gen_random_uuid();
        PERFORM qa._abast_como(ADM);
        r := rpc_armazem_config_salvar(ARM, '{"cfg.mov_prazo_hu_em_movimento_min":45}', op);
        r2 := rpc_armazem_config_salvar(ARM, '{"cfg.mov_prazo_hu_em_movimento_min":45}', op);
        PERFORM qa._abast_como(NULL);
        v_det := jsonb_build_object('r', r->>'codigo', 'r2', r2->>'repetida',
                   'eventos', (SELECT count(*) FROM armazem_config_evento WHERE armazem_id = ARM AND chave = 'cfg.mov_prazo_hu_em_movimento_min'),
                   'valor', (SELECT mov_prazo_hu_em_movimento_min FROM armazem_config WHERE armazem_id = ARM));
        v_ok := r->>'codigo' = 'CONFIG_SALVA' AND (r2->>'repetida')::boolean AND (v_det->>'eventos')::int = 1 AND (v_det->>'valor')::int = 45;
      WHEN 7 THEN
        v_nome := '07 · salvar o mesmo valor: CONFIG_SEM_ALTERACAO, sem histórico';
        PERFORM qa._abast_como(ADM);
        r := rpc_armazem_config_salvar(ARM, '{"cfg.mov_avulso":"PERMITIDO","regra.PULMAO.permite_mistura_lote":true}', NULL);
        PERFORM qa._abast_como(NULL);
        v_det := jsonb_build_object('r', r->>'codigo', 'pulmao', (SELECT count(*) FROM regra_armazenagem WHERE armazem_id = ARM AND escopo = 'PULMAO'));
        v_ok := r->>'codigo' = 'CONFIG_SEM_ALTERACAO' AND (v_det->>'pulmao')::int = 0;
      WHEN 8 THEN
        v_nome := '08 · impacto: pulmão passa a exigir HU e conta os pulmões com saldo solto';
        SELECT count(DISTINCT eg.endereco_id) INTO v_n FROM estoque_geral eg JOIN endereco e ON e.id = eg.endereco_id
         WHERE e.armazem_id = ARM AND e.tipo_endereco = 'PULMAO' AND eg.quantidade_total > 0 AND eg.hu_id = hu_padrao();
        PERFORM qa._abast_como(ADM);
        r := rpc_armazem_config_impacto(ARM, '{"cfg.pulmao_controle_hu":"OBRIGATORIO","regra.PICKING.permite_mistura_sku":false,"cfg.pulmao_excesso_pallet":"BLOQUEAR"}');
        PERFORM qa._abast_como(NULL);
        v_det := jsonb_build_object('esperado', v_n, 'avisos', r->'dados'->'avisos');
        v_ok := (r->>'sucesso')::boolean AND EXISTS (SELECT 1 FROM jsonb_array_elements(r->'dados'->'avisos') a
                                                   WHERE a->>'chave' = 'cfg.pulmao_controle_hu' AND (a->>'quantidade')::int = v_n)
                AND EXISTS (SELECT 1 FROM jsonb_array_elements(r->'dados'->'avisos') a WHERE a->>'chave' = 'cfg.pulmao_excesso_pallet');
      WHEN 9 THEN
        v_nome := '09 · armazém de outra empresa: ARMAZEM_NAO_ENCONTRADO em obter, impacto, salvar e histórico';
        PERFORM qa._abast_como(ADM);
        v_det := jsonb_build_object('o', rpc_armazem_config_obter(OUTRO)->>'codigo', 'i', rpc_armazem_config_impacto(OUTRO, '{}')->>'codigo',
                   's', rpc_armazem_config_salvar(OUTRO, '{"cfg.mov_avulso":"SO_ORDEM"}', NULL)->>'codigo',
                   'h', rpc_armazem_config_historico(OUTRO, 10)->>'codigo');
        PERFORM qa._abast_como(NULL);
        v_ok := v_det = '{"o":"ARMAZEM_NAO_ENCONTRADO","i":"ARMAZEM_NAO_ENCONTRADO","s":"ARMAZEM_NAO_ENCONTRADO","h":"ARMAZEM_NAO_ENCONTRADO"}'::jsonb;
      WHEN 10 THEN
        v_nome := '10 · histórico: mostra quem mudou, de quanto para quanto, com o rótulo do campo';
        PERFORM qa._abast_como(ADM);
        PERFORM rpc_armazem_config_salvar(ARM, '{"cfg.mov_avulso":"SO_ORDEM","cfg.mov_exige_motivo":true}', NULL);
        r := rpc_armazem_config_historico(ARM, 5);
        PERFORM qa._abast_como(NULL);
        v_det := r->'dados'->'itens'->0;
        v_ok := (r->>'sucesso')::boolean AND jsonb_array_length(r->'dados'->'itens') >= 2 AND v_det->>'usuario' IS NOT NULL
                AND v_det->>'rotulo' IS NOT NULL AND v_det->>'etapa' = 'PULMAO';
      WHEN 11 THEN
        v_nome := '11 · endereço que não é deste armazém em campo de endereço: CONFIG_ENDERECO_INVALIDO';
        PERFORM qa._abast_como(ADM);
        r := rpc_armazem_config_salvar(ARM, jsonb_build_object('cfg.endereco_avaria_id',
               gen_random_uuid()), NULL);
        PERFORM qa._abast_como(NULL);
        v_det := r; v_ok := r->>'codigo' = 'CONFIG_ENDERECO_INVALIDO';
      WHEN 12 THEN
        v_nome := '12 · tela antiga: a regra PICKING continua uma só depois de criar PULMAO e HU';
        PERFORM qa._abast_como(ADM);
        PERFORM rpc_armazem_config_salvar(ARM, '{"regra.PULMAO.permite_mistura_lote":false,"regra.HU.permite_mistura_sku":false}', NULL);
        PERFORM qa._abast_como(NULL);
        SELECT count(*) INTO v_n FROM regra_armazenagem WHERE armazem_id = ARM AND escopo = 'PICKING';
        v_det := jsonb_build_object('picking', v_n, 'total', (SELECT count(*) FROM regra_armazenagem WHERE armazem_id = ARM));
        v_ok := v_n = 1 AND (v_det->>'total')::int = 3;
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
  RETURN jsonb_build_object('total', jsonb_array_length(v_casos), 'falhas', v_falhas, 'casos', v_casos);
END $function$;
