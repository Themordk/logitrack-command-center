-- QA (não vai para produção): bateria das configurações do armazém, como usuário real (JWT simulado).
-- Toda configuração é alterada pela função da tela (rpc_armazem_config_salvar) e o efeito é conferido em quem a usa.
-- Cada caso é desfeito no fim (exceção controlada QA001); nada fica gravado no QA.
--   qa.fn_teste_cfg_persistencia(): cada campo da tela grava, volta na tela, cai na coluna certa e entra no histórico.
--   qa.fn_teste_cfg_regras(): cada regra muda o comportamento do sistema (movimentos, sugestões, picking, abastecimento,
--                             cancelamento, corte, inventário, consolidação e áreas de staging).

-- Salvar como o administrador do QA
CREATE OR REPLACE FUNCTION qa._cfg_salvar(p_alt jsonb)
RETURNS jsonb
LANGUAGE plpgsql
SET search_path TO 'public'
AS $function$
DECLARE r jsonb;
BEGIN
  PERFORM qa._abast_como('7c937c97-e340-4598-a676-62f31f359a42');
  r := rpc_armazem_config_salvar('156a8a02-683a-420c-9bf2-b647a1ee486d', p_alt, gen_random_uuid());
  PERFORM qa._abast_como(NULL);
  RETURN r;
END $function$;

-- Conferir um destino no coletor sem gravar
CREATE OR REPLACE FUNCTION qa._cfg_conf(p_acao text, p_origem uuid, p_codigo text, p_hu uuid, p_itens jsonb, p_hu_dest text)
RETURNS jsonb
LANGUAGE plpgsql
SET search_path TO 'public'
AS $function$
DECLARE r jsonb;
BEGIN
  PERFORM qa._abast_como('7c937c97-e340-4598-a676-62f31f359a42');
  r := rpc_coletor_mov_conferir_destino('156a8a02-683a-420c-9bf2-b647a1ee486d', p_acao, p_origem, p_codigo, p_hu, p_itens, p_hu_dest);
  PERFORM qa._abast_como(NULL);
  RETURN r;
END $function$;

-- Crédito de saldo solto (dentro do caso, desfeito no fim)
CREATE OR REPLACE FUNCTION qa._cfg_credito(p_empresa uuid, p_produto uuid, p_endereco uuid, p_lote text, p_validade date, p_qtd numeric)
RETURNS uuid
LANGUAGE plpgsql
SET search_path TO 'public'
AS $function$
BEGIN
  PERFORM fn_pme_creditar_estoque_destino('f89963dc-9afc-49be-8b70-3559c9fd80bd', p_empresa, p_produto, p_endereco, hu_padrao(),
    p_validade, DATE '1900-01-01', p_lote, p_qtd);
  RETURN (SELECT id FROM estoque_geral WHERE endereco_id = p_endereco AND produto_id = p_produto AND COALESCE(lote, '') = COALESCE(p_lote, '')
             AND data_validade = p_validade AND hu_id = hu_padrao() AND quantidade_total > 0 LIMIT 1);
END $function$;

-- Pulmões vazios, fora das áreas de staging e sem tarefa
CREATE OR REPLACE FUNCTION qa._cfg_pulmoes_livres(p_n int)
RETURNS uuid[]
LANGUAGE sql
SET search_path TO 'public'
AS $function$
  WITH esp AS (SELECT array_remove(ARRAY[ac.endereco_avaria_id, ac.endereco_quarentena_id, ac.endereco_cancelamento_id, ac.endereco_staging_id,
                                         ac.endereco_armazenagem_automatica_id], NULL) AS ids
                 FROM armazem_config ac WHERE ac.armazem_id = '156a8a02-683a-420c-9bf2-b647a1ee486d')
  SELECT array_agg(id) FROM (
    SELECT c.endereco_id AS id
      FROM _fn_armz_pulmao_candidatos('f89963dc-9afc-49be-8b70-3559c9fd80bd', '156a8a02-683a-420c-9bf2-b647a1ee486d', NULL, NULL) c
     WHERE c.codigo_basico IS NULL AND c.livres > 0 AND c.livres = c.posicoes
       AND NOT EXISTS (SELECT 1 FROM estoque_geral eg WHERE eg.endereco_id = c.endereco_id AND eg.quantidade_total > 0)
       AND NOT (c.endereco_id = ANY (COALESCE((SELECT ids FROM esp), '{}')))
       AND jsonb_array_length(_fn_mov_pendencias('f89963dc-9afc-49be-8b70-3559c9fd80bd', ARRAY[c.endereco_id], NULL, false)) = 0
     ORDER BY c.rua, c.predio, c.nivel, c.apto LIMIT p_n) x;
$function$;

-- ═══════════════ 1. Gravação campo a campo ═══════════════
CREATE OR REPLACE FUNCTION qa.fn_teste_cfg_persistencia()
RETURNS jsonb
LANGUAGE plpgsql
SET search_path TO 'public'
AS $function$
DECLARE
  ADM uuid := '7c937c97-e340-4598-a676-62f31f359a42'; TEN uuid := 'f89963dc-9afc-49be-8b70-3559c9fd80bd';
  ARM uuid := '156a8a02-683a-420c-9bf2-b647a1ee486d';
  v_casos jsonb := '[]'::jsonb; v_falhas int := 0; v_nome text; v_ok boolean; v_det jsonb;
  v_cat jsonb; e jsonb; k jsonb; f jsonb; v_novo jsonb; v_alt jsonb; r jsonb; v_obt jsonb; v_tab jsonb; v_hist jsonb; v_livres uuid[]; v_chave text;
BEGIN
  v_livres := qa._cfg_pulmoes_livres(3);
  PERFORM qa._abast_como(ADM);
  v_cat := rpc_armazem_config_obter(ARM)->'dados'->'etapas';
  PERFORM qa._abast_como(NULL);

  FOR e IN SELECT * FROM jsonb_array_elements(v_cat) LOOP
   FOR k IN SELECT * FROM jsonb_array_elements(e->'cartoes') LOOP
    FOR f IN SELECT * FROM jsonb_array_elements(k->'campos') LOOP
      v_ok := false; v_det := NULL; v_chave := f->>'chave';
      v_nome := format('%s › %s › %s', e->>'titulo', k->>'titulo', f->>'rotulo');
      BEGIN
        v_novo := CASE f->>'tipo'
          WHEN 'booleano' THEN to_jsonb(NOT COALESCE((f->>'valor')::boolean, false))
          WHEN 'inteiro' THEN to_jsonb(CASE WHEN (f->>'valor')::int = (f->>'min')::int THEN (f->>'min')::int + 1 ELSE (f->>'min')::int END)
          WHEN 'opcao' THEN (SELECT o->'valor' FROM jsonb_array_elements(f->'opcoes') o WHERE o->>'valor' IS DISTINCT FROM f->>'valor' LIMIT 1)
          WHEN 'endereco' THEN to_jsonb(v_livres[1]::text) END;
        v_alt := jsonb_build_object(v_chave, v_novo);
        -- dependências entre campos
        IF v_chave = 'cfg.abast_modo' AND v_novo #>> '{}' <> 'DIRETO' THEN
          v_alt := v_alt || jsonb_build_object('cfg.endereco_staging_id', v_livres[2]::text);
        END IF;
        IF v_chave = 'cfg.gerar_tarefa_retirada' AND (v_novo #>> '{}')::boolean
           AND (SELECT endereco_cancelamento_id FROM armazem_config WHERE armazem_id = ARM) IS NULL THEN
          v_alt := v_alt || jsonb_build_object('cfg.endereco_cancelamento_id', v_livres[2]::text);
        END IF;

        r := qa._cfg_salvar(v_alt);
        PERFORM qa._abast_como(ADM);
        SELECT c INTO v_obt FROM jsonb_array_elements(rpc_armazem_config_obter(ARM)->'dados'->'etapas') ee,
               jsonb_array_elements(ee->'cartoes') kk, jsonb_array_elements(kk->'campos') c WHERE c->>'chave' = v_chave;
        SELECT i INTO v_hist FROM jsonb_array_elements(rpc_armazem_config_historico(ARM, 200)->'dados'->'itens') i
         WHERE i->>'chave' = v_chave AND i->'valor_novo' #>> '{}' = v_novo #>> '{}' LIMIT 1;
        PERFORM qa._abast_como(NULL);
        IF v_chave LIKE 'cfg.%' THEN
          SELECT to_jsonb(ac)->substr(v_chave, 5) INTO v_tab FROM armazem_config ac WHERE ac.tenant_id = TEN AND ac.armazem_id = ARM;
        ELSE
          SELECT to_jsonb(ra)->split_part(v_chave, '.', 3) INTO v_tab FROM regra_armazenagem ra
           WHERE ra.tenant_id = TEN AND ra.armazem_id = ARM AND ra.escopo = split_part(v_chave, '.', 2);
        END IF;
        v_det := jsonb_build_object('de', f->'valor', 'para', v_novo, 'salvar', r->>'codigo', 'msg', CASE WHEN NOT (r->>'sucesso')::boolean THEN r->>'mensagem' END,
                   'tela', v_obt->'valor', 'alterado', v_obt->'alterado', 'tabela', v_tab, 'historico', v_hist IS NOT NULL);
        v_ok := r->>'codigo' = 'CONFIG_SALVA'
                AND v_obt->'valor' #>> '{}' = v_novo #>> '{}'
                AND v_tab #>> '{}' = v_novo #>> '{}'
                AND (v_obt->>'alterado')::boolean = (v_novo #>> '{}' IS DISTINCT FROM f->'padrao' #>> '{}')
                AND v_hist IS NOT NULL;
        RAISE EXCEPTION USING ERRCODE = 'QA001', MESSAGE = 'desfazer';
      EXCEPTION
        WHEN SQLSTATE 'QA001' THEN NULL;
        WHEN OTHERS THEN
          PERFORM qa._abast_como(NULL);
          v_ok := false; v_det := jsonb_build_object('erro', SQLERRM, 'estado', SQLSTATE);
      END;
      IF NOT v_ok THEN v_falhas := v_falhas + 1; END IF;
      v_casos := v_casos || jsonb_build_object('caso', v_nome, 'chave', v_chave, 'ok', v_ok, 'detalhe', v_det);
    END LOOP;
   END LOOP;
  END LOOP;
  RETURN jsonb_build_object('ok', v_falhas = 0, 'total', jsonb_array_length(v_casos), 'falhas', v_falhas, 'casos', v_casos);
END $function$;

-- ═══════════════ 2. Efeito de cada regra ═══════════════
CREATE OR REPLACE FUNCTION qa.fn_teste_cfg_regras()
RETURNS jsonb
LANGUAGE plpgsql
SET search_path TO 'public'
AS $function$
DECLARE
  ADM uuid := '7c937c97-e340-4598-a676-62f31f359a42'; TEN uuid := 'f89963dc-9afc-49be-8b70-3559c9fd80bd';
  ARM uuid := '156a8a02-683a-420c-9bf2-b647a1ee486d';
  N_CASOS CONSTANT int := 36;
  m jsonb; A jsonb; B jsonb; AP uuid; BP uuid; AE uuid; BE uuid; EMP uuid; AVAL date;
  v_casos jsonb := '[]'::jsonb; v_falhas int := 0; v_nome text; v_ok boolean; v_det jsonb;
  s jsonb; r1 jsonb; r2 jsonb; r3 jsonb; r4 jsonb; r5 jsonb; h1 uuid; h2 uuid; c1 text; c2 text; p1 text; p2 text; e1 uuid; e2 uuid;
  L uuid[]; F1 uuid; F2 uuid; F3 uuid; F1d text; F2d text; F3d text; x uuid; y uuid; hv uuid; cv text; t1 uuid;
  a1 jsonb; a2 jsonb; a3 jsonb; a4 jsonb; n1 numeric; n2 numeric; v1 date;
BEGIN
  m := qa._mov_massa(); A := m->'a'; B := m->'b';
  IF A IS NULL OR B IS NULL THEN
    RETURN jsonb_build_object('ok', false, 'falhas', 1, 'casos', jsonb_build_array(jsonb_build_object('caso', 'massa', 'ok', false,
      'erro', 'Massa do QA incompleta: precisa de dois produtos com saldo inteiro (>= 10) em picking do Armazem 01.')));
  END IF;
  AP := (A->>'produto_id')::uuid; BP := (B->>'produto_id')::uuid; AE := (A->>'endereco_id')::uuid; BE := (B->>'endereco_id')::uuid;
  SELECT empresa_id, data_validade INTO EMP, AVAL FROM estoque_geral WHERE id = (A->>'id')::uuid;

  FOR i IN 1..N_CASOS LOOP
    v_ok := false; v_det := NULL; v_nome := format('%s · (sem nome)', i);
    BEGIN
      -- Massa do caso: duas HUs do produto A no pulmão (3 e 2 un.) e três pulmões vazios para destino
      PERFORM qa._abast_como(ADM);
      s := rpc_coletor_mov_destinos(ARM, 'SUBIR', AE, NULL, jsonb_build_array(jsonb_build_object('estoque_geral_id', A->>'id', 'quantidade', 3)));
      p1 := s->'dados'->'pulmoes'->0->>'endereco'; p2 := s->'dados'->'pulmoes'->1->>'endereco';
      r1 := rpc_coletor_mov_tirar_parte(AE, jsonb_build_array(jsonb_build_object('estoque_geral_id', A->>'id', 'quantidade', 3)), p1, 'NOVA', 'PALLET', NULL, NULL, NULL, false, gen_random_uuid());
      r2 := rpc_coletor_mov_tirar_parte(AE, jsonb_build_array(jsonb_build_object('estoque_geral_id', A->>'id', 'quantidade', 2)), p2, 'NOVA', 'PALLET', NULL, NULL, NULL, false, gen_random_uuid());
      PERFORM qa._abast_como(NULL);
      h1 := (r1->'dados'->>'hu_id')::uuid; h2 := (r2->'dados'->>'hu_id')::uuid; c1 := r1->'dados'->>'codigo_hu'; c2 := r2->'dados'->>'codigo_hu';
      IF h1 IS NULL OR h2 IS NULL THEN
        RAISE EXCEPTION 'massa: não subiu as HUs (%, %)', r1->>'codigo', r2->>'codigo';
      END IF;
      e1 := (SELECT endereco_id FROM hu WHERE id = h1); e2 := (SELECT endereco_id FROM hu WHERE id = h2);
      L := qa._cfg_pulmoes_livres(3); F1 := L[1]; F2 := L[2]; F3 := L[3];
      F1d := (SELECT descricao FROM endereco WHERE id = F1); F2d := (SELECT descricao FROM endereco WHERE id = F2); F3d := (SELECT descricao FROM endereco WHERE id = F3);

      CASE i
      -- ───── Áreas de staging ─────
      WHEN 1, 2, 3 THEN
        x := NULL;
        v_nome := CASE i WHEN 1 THEN '01 · Áreas de staging › Avaria: o endereço deixa de receber movimento de pulmão'
                         WHEN 2 THEN '02 · Áreas de staging › Quarentena: o endereço deixa de receber movimento de pulmão'
                         ELSE '03 · Áreas de staging › Cancelamento: o endereço deixa de receber movimento de pulmão' END;
        r3 := qa._cfg_conf('MOVER_HU', e1, F1d, h1, NULL, NULL);
        r4 := qa._cfg_salvar(jsonb_build_object(CASE i WHEN 1 THEN 'cfg.endereco_avaria_id' WHEN 2 THEN 'cfg.endereco_quarentena_id' ELSE 'cfg.endereco_cancelamento_id' END, F1::text));
        r5 := qa._cfg_conf('MOVER_HU', e1, F1d, h1, NULL, NULL);
        v_det := jsonb_build_object('antes', r3->>'codigo', 'salvar', r4->>'codigo', 'depois', r5->>'codigo');
        v_ok := (r3->>'sucesso')::boolean AND r4->>'codigo' = 'CONFIG_SALVA' AND r5->>'codigo' = 'ENDERECO_ESPECIAL';
      WHEN 4 THEN
        v_nome := '04 · Áreas de staging › Abastecimento: staging recusa HU e o abastecimento passa a usar o endereço e o prazo';
        r3 := qa._cfg_conf('MOVER_HU', e1, F1d, h1, NULL, NULL);
        r4 := qa._cfg_salvar(jsonb_build_object('cfg.abast_modo', 'STAGING', 'cfg.endereco_staging_id', F1::text, 'cfg.abast_prazo_staging_min', 45));
        r5 := qa._cfg_conf('MOVER_HU', e1, F1d, h1, NULL, NULL);
        SELECT to_jsonb(ac) INTO s FROM _fn_abast_config(TEN, ARM) ac;
        v_det := jsonb_build_object('antes', r3->>'codigo', 'salvar', r4->>'codigo', 'depois', r5->>'codigo', 'abast', s);
        v_ok := (r3->>'sucesso')::boolean AND r4->>'codigo' = 'CONFIG_SALVA' AND r5->>'codigo' = 'ENDERECO_STAGING'
                AND s->>'modo' = 'STAGING' AND s->>'staging_id' = F1::text AND (s->>'prazo_min')::int = 45;
      WHEN 5 THEN
        v_nome := '05 · Áreas de staging: o mesmo endereço em duas áreas é recusado (CONFIG_AREA_REPETIDA)';
        r3 := qa._cfg_salvar(jsonb_build_object('cfg.endereco_avaria_id', F1::text));
        r4 := qa._cfg_salvar(jsonb_build_object('cfg.endereco_quarentena_id', F1::text));
        r5 := qa._cfg_salvar(jsonb_build_object('cfg.endereco_quarentena_id', F2::text));
        v_det := jsonb_build_object('avaria', r3->>'codigo', 'quarentena_igual', r4->>'codigo', 'msg', r4->>'mensagem', 'quarentena_outro', r5->>'codigo');
        v_ok := r3->>'codigo' = 'CONFIG_SALVA' AND r4->>'codigo' = 'CONFIG_AREA_REPETIDA' AND r5->>'codigo' = 'CONFIG_SALVA';
      WHEN 6 THEN
        v_nome := '06 · Áreas de staging › Abastecimento: modo Via staging sem endereço é recusado';
        UPDATE armazem_config SET endereco_staging_id = NULL, abast_modo = 'DIRETO' WHERE armazem_id = ARM;
        r3 := qa._cfg_salvar('{"cfg.abast_modo":"STAGING"}');
        v_det := jsonb_build_object('salvar', r3->>'codigo', 'msg', r3->>'mensagem', 'modo', (SELECT abast_modo FROM armazem_config WHERE armazem_id = ARM));
        v_ok := NOT (r3->>'sucesso')::boolean AND r3->>'codigo' LIKE '%STAGING%' AND v_det->>'modo' = 'DIRETO';
      WHEN 7 THEN
        v_nome := '07 · Áreas de staging › Cancelamento: gerar tarefas liga e desliga a armazenagem do cancelamento';
        x := (SELECT endereco_cancelamento_id FROM armazem_config WHERE armazem_id = ARM);
        IF x IS NULL THEN PERFORM qa._cfg_salvar(jsonb_build_object('cfg.endereco_cancelamento_id', F3::text)); x := F3; END IF;
        r3 := qa._cfg_salvar('{"cfg.gerar_tarefa_retirada":true,"cfg.prazo_endereco_cancelamento_horas":5}');
        a1 := to_jsonb(fn_endereco_cancelamento_com_tarefa(TEN, x));
        r4 := qa._cfg_salvar('{"cfg.gerar_tarefa_retirada":false}');
        a2 := to_jsonb(fn_endereco_cancelamento_com_tarefa(TEN, x));
        v_det := jsonb_build_object('ligar', r3->>'codigo', 'com_tarefa', a1, 'desligar', r4->>'codigo', 'sem_tarefa', a2,
                   'prazo', (SELECT prazo_endereco_cancelamento_horas FROM armazem_config WHERE armazem_id = ARM));
        v_ok := r3->>'codigo' = 'CONFIG_SALVA' AND a1 = 'true' AND r4->>'codigo' = 'CONFIG_SALVA' AND a2 = 'false' AND (v_det->>'prazo')::int = 5;
      -- ───── Abastecimento, separação, inventário ─────
      WHEN 8 THEN
        v_nome := '08 · Abastecimento: nível sem empilhadeira e tolerância de HU inteira chegam ao abastecimento';
        SELECT to_jsonb(ac) INTO a1 FROM _fn_abast_config(TEN, ARM) ac;
        r3 := qa._cfg_salvar('{"cfg.abast_nivel_sem_empilhadeira":3,"cfg.abast_tolerancia_hu_pct":25}');
        SELECT to_jsonb(ac) INTO a2 FROM _fn_abast_config(TEN, ARM) ac;
        v_det := jsonb_build_object('antes', a1, 'salvar', r3->>'codigo', 'depois', a2);
        v_ok := r3->>'codigo' = 'CONFIG_SALVA' AND (a2->>'nivel_sem')::int = 3 AND (a2->>'tolerancia')::numeric = 25;
      WHEN 9 THEN
        v_nome := '09 · Separação › Corte: exigir autorização liga e desliga a exigência do supervisor; validade grava';
        r3 := qa._cfg_salvar('{"cfg.corte_exige_autorizacao":true,"cfg.corte_token_validade_seg":300}');
        a1 := to_jsonb(_fn_corte_exige_autorizacao(TEN, ARM, NULL));
        r4 := qa._cfg_salvar('{"cfg.corte_exige_autorizacao":false}');
        a2 := to_jsonb(_fn_corte_exige_autorizacao(TEN, ARM, NULL));
        v_det := jsonb_build_object('ligar', r3->>'codigo', 'exige', a1, 'desligar', r4->>'codigo', 'nao_exige', a2,
                   'validade_seg', (SELECT corte_token_validade_seg FROM armazem_config WHERE armazem_id = ARM));
        v_ok := a1 = 'true' AND a2 = 'false' AND (v_det->>'validade_seg')::int = 300;
      WHEN 10 THEN
        v_nome := '10 · Inventário: prazo de alerta chega à lista de inventários';
        r3 := qa._cfg_salvar('{"cfg.inventario_prazo_alerta_dias":3}');
        PERFORM qa._abast_como(ADM);
        SELECT jsonb_build_object('inventarios', count(*), 'prazos', COALESCE(jsonb_agg(DISTINCT prazo_alerta_dias), '[]'))
          INTO a1 FROM vw_inventario_lista WHERE armazem_id = ARM;
        PERFORM qa._abast_como(NULL);
        v_det := jsonb_build_object('salvar', r3->>'codigo', 'lista', a1, 'coluna', (SELECT inventario_prazo_alerta_dias FROM armazem_config WHERE armazem_id = ARM));
        v_ok := r3->>'codigo' = 'CONFIG_SALVA' AND (v_det->>'coluna')::int = 3
                AND ((a1->>'inventarios')::int = 0 OR a1->'prazos' = '[3]'::jsonb);
      -- ───── Pulmão › Controle de HU ─────
      WHEN 11 THEN
        v_nome := '11 · Pulmão › Pulmão exige HU: obrigatório recusa saldo sem HU no pulmão; opcional aceita';
        r3 := qa._cfg_salvar('{"cfg.pulmao_controle_hu":"OBRIGATORIO"}');
        BEGIN PERFORM qa._cfg_credito(EMP, AP, F1, 'QA-HU', DATE '1900-01-01', 1); a1 := '"aceito"';
        EXCEPTION WHEN others THEN a1 := to_jsonb(COALESCE(CASE WHEN left(SQLERRM, 1) = '{' THEN SQLERRM::jsonb->>'codigo' END, SQLERRM)); END;
        r4 := qa._cfg_salvar('{"cfg.pulmao_controle_hu":"OPCIONAL"}');
        BEGIN PERFORM qa._cfg_credito(EMP, AP, F1, 'QA-HU', DATE '1900-01-01', 1); a2 := '"aceito"';
        EXCEPTION WHEN others THEN a2 := to_jsonb(COALESCE(CASE WHEN left(SQLERRM, 1) = '{' THEN SQLERRM::jsonb->>'codigo' END, SQLERRM)); END;
        v_det := jsonb_build_object('obrigatorio', a1, 'opcional', a2);
        v_ok := a1 #>> '{}' = 'PULMAO_EXIGE_HU' AND a2 #>> '{}' = 'aceito';
      WHEN 12 THEN
        v_nome := '12 · Pulmão › Saldo solto ocupa uma posição: ligado, o pulmão de 1 posição com saldo solto fica cheio';
        UPDATE endereco SET total_pallet = 1 WHERE id = F1;
        PERFORM qa._cfg_credito(EMP, AP, F1, 'QA-SOLTO', DATE '1900-01-01', 1);
        PERFORM qa._cfg_salvar('{"cfg.pulmao_solto_ocupa_posicao":true}');
        r3 := qa._cfg_conf('MOVER_HU', e1, F1d, h1, NULL, NULL);
        PERFORM qa._cfg_salvar('{"cfg.pulmao_solto_ocupa_posicao":false}');
        r4 := qa._cfg_conf('MOVER_HU', e1, F1d, h1, NULL, NULL);
        v_det := jsonb_build_object('ocupa', r3->>'codigo', 'nao_ocupa', r4->>'codigo');
        v_ok := r3->>'codigo' = 'ENDERECO_OCUPADO' AND (r4->>'sucesso')::boolean;
      -- ───── Pulmão › Mistura no endereço (escopo PULMAO) ─────
      WHEN 13 THEN
        v_nome := '13 · Pulmão › Mistura no endereço › Produtos diferentes';
        PERFORM qa._cfg_salvar('{"regra.PULMAO.permite_mistura_sku":false,"regra.HU.permite_mistura_sku":true}');
        r3 := qa._cfg_conf('SUBIR', BE, p1, NULL, jsonb_build_array(jsonb_build_object('estoque_geral_id', B->>'id', 'quantidade', 1)), c1);
        PERFORM qa._cfg_salvar('{"regra.PULMAO.permite_mistura_sku":true}');
        r4 := qa._cfg_conf('SUBIR', BE, p1, NULL, jsonb_build_array(jsonb_build_object('estoque_geral_id', B->>'id', 'quantidade', 1)), c1);
        v_det := jsonb_build_object('bloqueado', r3->>'codigo', 'regra', r3->'dados'->>'regra', 'msg', r3->>'mensagem', 'permitido', r4->>'codigo');
        v_ok := r3->>'codigo' = 'MISTURA_PRODUTO' AND r3->>'mensagem' LIKE '%pulmão%' AND (r4->>'sucesso')::boolean;
      WHEN 14 THEN
        v_nome := '14 · Pulmão › Mistura no endereço › Lotes diferentes';
        x := qa._cfg_credito(EMP, AP, AE, 'QA-L2', AVAL, 2);
        PERFORM qa._cfg_salvar('{"regra.PULMAO.permite_mistura_lote":false,"regra.HU.permite_mistura_lote":true}');
        r3 := qa._cfg_conf('SUBIR', AE, p1, NULL, jsonb_build_array(jsonb_build_object('estoque_geral_id', x, 'quantidade', 1)), c1);
        PERFORM qa._cfg_salvar('{"regra.PULMAO.permite_mistura_lote":true}');
        r4 := qa._cfg_conf('SUBIR', AE, p1, NULL, jsonb_build_array(jsonb_build_object('estoque_geral_id', x, 'quantidade', 1)), c1);
        v_det := jsonb_build_object('bloqueado', r3->>'codigo', 'msg', r3->>'mensagem', 'permitido', r4->>'codigo');
        v_ok := r3->>'codigo' = 'MISTURA_LOTE' AND r3->>'mensagem' LIKE '%pulmão%' AND (r4->>'sucesso')::boolean;
      WHEN 15 THEN
        v_nome := '15 · Pulmão › Mistura no endereço › Validades diferentes e tolerância';
        v1 := DATE '2027-03-01';
        x := qa._cfg_credito(EMP, AP, AE, 'QA-V', v1, 2);
        PERFORM qa._abast_como(ADM);
        s := rpc_coletor_mov_tirar_parte(AE, jsonb_build_array(jsonb_build_object('estoque_geral_id', x, 'quantidade', 1)), F2d, 'NOVA', 'PALLET', NULL, NULL, NULL, false, gen_random_uuid());
        PERFORM qa._abast_como(NULL);
        cv := s->'dados'->>'codigo_hu';
        y := qa._cfg_credito(EMP, AP, AE, 'QA-V', v1 + 20, 2);
        PERFORM qa._cfg_salvar('{"regra.PULMAO.permite_mistura_validade":false,"regra.PULMAO.tolerancia_validade_dias":10,"regra.HU.permite_mistura_validade":true}');
        r3 := qa._cfg_conf('SUBIR', AE, F2d, NULL, jsonb_build_array(jsonb_build_object('estoque_geral_id', y, 'quantidade', 1)), cv);
        PERFORM qa._cfg_salvar('{"regra.PULMAO.tolerancia_validade_dias":30}');
        r4 := qa._cfg_conf('SUBIR', AE, F2d, NULL, jsonb_build_array(jsonb_build_object('estoque_geral_id', y, 'quantidade', 1)), cv);
        PERFORM qa._cfg_salvar('{"regra.PULMAO.permite_mistura_validade":true,"regra.PULMAO.tolerancia_validade_dias":0}');
        r5 := qa._cfg_conf('SUBIR', AE, F2d, NULL, jsonb_build_array(jsonb_build_object('estoque_geral_id', y, 'quantidade', 1)), cv);
        v_det := jsonb_build_object('massa', s->>'codigo', 'tol_10', r3->>'codigo', 'msg', r3->>'mensagem', 'tol_30', r4->>'codigo', 'permitido', r5->>'codigo');
        v_ok := s->>'codigo' = 'SUBIDO_PULMAO' AND r3->>'codigo' = 'MISTURA_VALIDADE' AND r3->>'mensagem' LIKE '%pulmão%'
                AND (r4->>'sucesso')::boolean AND (r5->>'sucesso')::boolean;
      -- ───── Pulmão › Mistura dentro da HU (escopo HU) ─────
      WHEN 16 THEN
        v_nome := '16 · Pulmão › Mistura dentro da HU › Produtos diferentes';
        PERFORM qa._cfg_salvar('{"regra.HU.permite_mistura_sku":false,"regra.PULMAO.permite_mistura_sku":true}');
        r3 := qa._cfg_conf('SUBIR', BE, p1, NULL, jsonb_build_array(jsonb_build_object('estoque_geral_id', B->>'id', 'quantidade', 1)), c1);
        PERFORM qa._cfg_salvar('{"regra.HU.permite_mistura_sku":true}');
        r4 := qa._cfg_conf('SUBIR', BE, p1, NULL, jsonb_build_array(jsonb_build_object('estoque_geral_id', B->>'id', 'quantidade', 1)), c1);
        v_det := jsonb_build_object('bloqueado', r3->>'codigo', 'msg', r3->>'mensagem', 'permitido', r4->>'codigo');
        v_ok := r3->>'codigo' = 'MISTURA_PRODUTO' AND r3->>'mensagem' LIKE '%HU%' AND (r4->>'sucesso')::boolean;
      WHEN 17 THEN
        v_nome := '17 · Pulmão › Mistura dentro da HU › Lotes diferentes';
        x := qa._cfg_credito(EMP, AP, AE, 'QA-L2', AVAL, 2);
        PERFORM qa._cfg_salvar('{"regra.HU.permite_mistura_lote":false,"regra.PULMAO.permite_mistura_lote":true}');
        r3 := qa._cfg_conf('SUBIR', AE, p1, NULL, jsonb_build_array(jsonb_build_object('estoque_geral_id', x, 'quantidade', 1)), c1);
        PERFORM qa._cfg_salvar('{"regra.HU.permite_mistura_lote":true}');
        r4 := qa._cfg_conf('SUBIR', AE, p1, NULL, jsonb_build_array(jsonb_build_object('estoque_geral_id', x, 'quantidade', 1)), c1);
        v_det := jsonb_build_object('bloqueado', r3->>'codigo', 'msg', r3->>'mensagem', 'permitido', r4->>'codigo');
        v_ok := r3->>'codigo' = 'MISTURA_LOTE' AND r3->>'mensagem' LIKE '%HU%' AND (r4->>'sucesso')::boolean;
      WHEN 18 THEN
        v_nome := '18 · Pulmão › Mistura dentro da HU › Validades diferentes e tolerância';
        v1 := DATE '2027-03-01';
        x := qa._cfg_credito(EMP, AP, AE, 'QA-V', v1, 2);
        PERFORM qa._abast_como(ADM);
        s := rpc_coletor_mov_tirar_parte(AE, jsonb_build_array(jsonb_build_object('estoque_geral_id', x, 'quantidade', 1)), F2d, 'NOVA', 'PALLET', NULL, NULL, NULL, false, gen_random_uuid());
        PERFORM qa._abast_como(NULL);
        cv := s->'dados'->>'codigo_hu';
        y := qa._cfg_credito(EMP, AP, AE, 'QA-V', v1 + 20, 2);
        PERFORM qa._cfg_salvar('{"regra.HU.permite_mistura_validade":false,"regra.HU.tolerancia_validade_dias":10,"regra.PULMAO.permite_mistura_validade":true}');
        r3 := qa._cfg_conf('SUBIR', AE, F2d, NULL, jsonb_build_array(jsonb_build_object('estoque_geral_id', y, 'quantidade', 1)), cv);
        PERFORM qa._cfg_salvar('{"regra.HU.tolerancia_validade_dias":30}');
        r4 := qa._cfg_conf('SUBIR', AE, F2d, NULL, jsonb_build_array(jsonb_build_object('estoque_geral_id', y, 'quantidade', 1)), cv);
        v_det := jsonb_build_object('massa', s->>'codigo', 'tol_10', r3->>'codigo', 'msg', r3->>'mensagem', 'tol_30', r4->>'codigo');
        v_ok := s->>'codigo' = 'SUBIDO_PULMAO' AND r3->>'codigo' = 'MISTURA_VALIDADE' AND r3->>'mensagem' LIKE '%HU%' AND (r4->>'sucesso')::boolean;
      -- ───── Pulmão › Capacidade ─────
      WHEN 19 THEN
        v_nome := '19 · Pulmão › Ao passar do padrão do pallet: avisar pede confirmação; bloquear recusa';
        UPDATE produto SET lastro = 1, camada = 4, fator_caixa = 1 WHERE id = AP;  -- pallet de 4 un.: 3 + 2 passa
        PERFORM qa._cfg_salvar('{"cfg.pulmao_excesso_pallet":"AVISAR"}');
        PERFORM qa._abast_como(ADM);
        r3 := rpc_coletor_mov_juntar(h2, c1, false, gen_random_uuid());
        PERFORM qa._abast_como(NULL);
        PERFORM qa._cfg_salvar('{"cfg.pulmao_excesso_pallet":"BLOQUEAR"}');
        PERFORM qa._abast_como(ADM);
        r4 := rpc_coletor_mov_juntar(h2, c1, true, gen_random_uuid());
        PERFORM qa._abast_como(NULL);
        PERFORM qa._cfg_salvar('{"cfg.pulmao_excesso_pallet":"AVISAR"}');
        PERFORM qa._abast_como(ADM);
        r5 := rpc_coletor_mov_juntar(h2, c1, true, gen_random_uuid());
        PERFORM qa._abast_como(NULL);
        v_det := jsonb_build_object('avisar', r3->>'codigo', 'pode_confirmar', r3->'pode_confirmar', 'bloquear', r4->>'codigo', 'confirmado', r5->>'codigo');
        v_ok := r3->>'codigo' = 'ACIMA_DO_PALLET' AND (r3->>'pode_confirmar')::boolean AND r4->>'codigo' = 'HU_DESTINO_CHEIA' AND r5->>'codigo' = 'HUS_JUNTADAS';
      WHEN 20 THEN
        v_nome := '20 · Pulmão › Exigir medidas da HU: ligado, pulmão com limite de altura recusa HU sem medida';
        UPDATE endereco SET altura = 2 WHERE id = F1;
        UPDATE hu SET altura = NULL WHERE id = h1;
        PERFORM qa._cfg_salvar('{"cfg.pulmao_exigir_medidas":false}');
        r3 := qa._cfg_conf('MOVER_HU', e1, F1d, h1, NULL, NULL);
        PERFORM qa._cfg_salvar('{"cfg.pulmao_exigir_medidas":true}');
        r4 := qa._cfg_conf('MOVER_HU', e1, F1d, h1, NULL, NULL);
        v_det := jsonb_build_object('desligado', r3->>'codigo', 'ligado', r4->>'codigo', 'msg', r4->>'mensagem');
        v_ok := (r3->>'sucesso')::boolean AND r4->>'codigo' = 'HU_SEM_MEDIDA';
      -- ───── Pulmão › Sugestão de destino ─────
      WHEN 21 THEN
        v_nome := '21 · Pulmão › Sugestão de destino: mesmo produto, curva de acesso e perto do picking mudam a ordem como configurado';
        a4 := '[]'::jsonb;
        FOR n1 IN 1..4 LOOP
          s := CASE n1::int WHEN 1 THEN '{"regra.PULMAO.priorizar_consolidacao":true,"regra.PULMAO.usar_cruzamento_curvas":true,"cfg.pulmao_priorizar_perto_picking":true}'
                            WHEN 2 THEN '{"regra.PULMAO.priorizar_consolidacao":false,"regra.PULMAO.usar_cruzamento_curvas":true,"cfg.pulmao_priorizar_perto_picking":true}'
                            WHEN 3 THEN '{"regra.PULMAO.priorizar_consolidacao":true,"regra.PULMAO.usar_cruzamento_curvas":false,"cfg.pulmao_priorizar_perto_picking":true}'
                            ELSE '{"regra.PULMAO.priorizar_consolidacao":true,"regra.PULMAO.usar_cruzamento_curvas":true,"cfg.pulmao_priorizar_perto_picking":false}' END::jsonb;
          PERFORM qa._cfg_salvar(s || '{"regra.PULMAO.permite_mistura_sku":true,"regra.PULMAO.permite_mistura_lote":true,"regra.PULMAO.permite_mistura_validade":true}');
          a1 := (SELECT COALESCE(jsonb_agg(endereco_id), '[]') FROM _fn_armz_sugerir_pulmao(TEN, ARM, NULL, AP, 25));
          a2 := (SELECT COALESCE(jsonb_agg(endereco_id ORDER BY ord), '[]') FROM (
                   SELECT c.endereco_id, row_number() OVER (ORDER BY c.falta_medida,
                            CASE WHEN (s->>'regra.PULMAO.priorizar_consolidacao')::boolean THEN c.mesmo_produto END DESC,
                            CASE WHEN (s->>'regra.PULMAO.usar_cruzamento_curvas')::boolean THEN c.curva_igual END DESC,
                            CASE WHEN (s->>'cfg.pulmao_priorizar_perto_picking')::boolean THEN c.distancia END NULLS LAST,
                            c.sobra NULLS LAST, c.rua, c.predio, c.nivel, c.apto) AS ord
                     FROM _fn_armz_pulmao_candidatos(TEN, ARM, NULL, AP, NULL) c
                    WHERE c.codigo_basico IS NULL AND c.ok_posicao AND c.ok_estrutura AND c.ok_tamanho AND c.ok_altura AND c.ok_peso AND c.ok_m3) z
                  WHERE ord <= 25);
          a4 := a4 || jsonb_build_object('config', s, 'igual_ao_esperado', a1 = a2, 'primeiros', (SELECT jsonb_agg(v) FROM (SELECT v FROM jsonb_array_elements(a1) v LIMIT 3) q));
        END LOOP;
        v_det := jsonb_build_object('combinacoes', a4,
                   'mesmo_produto_muda', a4->0->'primeiros' <> a4->1->'primeiros', 'curva_muda', a4->0->'primeiros' <> a4->2->'primeiros',
                   'picking_muda', a4->0->'primeiros' <> a4->3->'primeiros');
        v_ok := (SELECT bool_and((c->>'igual_ao_esperado')::boolean) FROM jsonb_array_elements(a4) c);
      WHEN 22 THEN
        v_nome := '22 · Pulmão › Reservar o pulmão sugerido por: a reserva dura o tempo configurado';
        PERFORM qa._cfg_salvar('{"cfg.pulmao_reserva_destino_min":25}');
        PERFORM qa._abast_como(ADM);
        r3 := rpc_coletor_mov_destinos(ARM, 'MOVER_HU', e1, h1, NULL);
        PERFORM qa._abast_como(NULL);
        n1 := (SELECT round(extract(epoch FROM expira_em - now()) / 60) FROM armz_reserva_endereco WHERE hu_id = h1 ORDER BY expira_em DESC LIMIT 1);
        PERFORM qa._cfg_salvar('{"cfg.pulmao_reserva_destino_min":5}');
        PERFORM qa._abast_como(ADM);
        r4 := rpc_coletor_mov_destinos(ARM, 'MOVER_HU', e1, h1, NULL);
        PERFORM qa._abast_como(NULL);
        n2 := (SELECT round(extract(epoch FROM expira_em - now()) / 60) FROM armz_reserva_endereco WHERE hu_id = h1 ORDER BY expira_em DESC LIMIT 1);
        v_det := jsonb_build_object('sugerido', r3->'dados'->'pulmoes'->0->>'endereco', 'min_25', n1, 'min_5', n2, 'reservas', (SELECT count(*) FROM armz_reserva_endereco WHERE hu_id = h1));
        v_ok := n1 = 25 AND n2 = 5 AND (v_det->>'reservas')::int = 1;
      -- ───── Pulmão › Movimentação e consolidação ─────
      WHEN 23 THEN
        v_nome := '23 · Movimentação › Destino diferente do sugerido: Permitir aceita sem motivo';
        PERFORM qa._cfg_salvar('{"cfg.mov_destino_diferente":"PERMITIR","cfg.mov_exige_motivo":false}');
        PERFORM qa._abast_como(ADM);
        r3 := rpc_coletor_mov_hu(h1, F1d, F2, NULL, gen_random_uuid());
        PERFORM qa._abast_como(NULL);
        v_det := jsonb_build_object('mover', r3->>'codigo', 'msg', r3->>'mensagem');
        v_ok := r3->>'codigo' = 'HU_MOVIDA';
      WHEN 24 THEN
        v_nome := '24 · Movimentação › Destino diferente do sugerido: Permitir com motivo pede o motivo e o guarda na HU';
        PERFORM qa._cfg_salvar('{"cfg.mov_destino_diferente":"PERMITIR_COM_MOTIVO","cfg.mov_exige_motivo":false}');
        PERFORM qa._abast_como(ADM);
        r3 := rpc_coletor_mov_hu(h1, F1d, F2, NULL, gen_random_uuid());
        r4 := rpc_coletor_mov_hu(h1, F1d, F2, 'Correção', gen_random_uuid());
        r5 := rpc_coletor_mov_hu(h2, F2d, F2, NULL, gen_random_uuid());  -- no sugerido: não pede motivo
        PERFORM qa._abast_como(NULL);
        v_det := jsonb_build_object('sem_motivo', r3->>'codigo', 'com_motivo', r4->>'codigo', 'no_sugerido', r5->>'codigo',
                   'evento', (SELECT observacao FROM hu_evento WHERE hu_id = h1 AND evento = 'MOVIDA' ORDER BY created_at DESC LIMIT 1));
        v_ok := r3->>'codigo' = 'MOTIVO_OBRIGATORIO' AND r4->>'codigo' = 'HU_MOVIDA' AND r5->>'codigo' = 'HU_MOVIDA' AND v_det->>'evento' = 'Correção';
      WHEN 25 THEN
        v_nome := '25 · Movimentação › Destino diferente do sugerido: Bloquear recusa outro destino e aceita o sugerido';
        PERFORM qa._cfg_salvar('{"cfg.mov_destino_diferente":"BLOQUEAR","cfg.mov_exige_motivo":false}');
        PERFORM qa._abast_como(ADM);
        r3 := rpc_coletor_mov_hu(h1, F1d, F2, NULL, gen_random_uuid());
        r4 := rpc_coletor_mov_hu(h1, F2d, F2, NULL, gen_random_uuid());
        PERFORM qa._abast_como(NULL);
        v_det := jsonb_build_object('outro', r3->>'codigo', 'sugerido', r4->>'codigo');
        v_ok := r3->>'codigo' = 'DESTINO_DIFERENTE_BLOQUEADO' AND r4->>'codigo' = 'HU_MOVIDA';
      WHEN 26 THEN
        v_nome := '26 · Movimentação › Pedir motivo em todo movimento';
        PERFORM qa._cfg_salvar('{"cfg.mov_destino_diferente":"PERMITIR","cfg.mov_exige_motivo":true}');
        PERFORM qa._abast_como(ADM);
        r3 := rpc_coletor_mov_hu(h1, F1d, F1, NULL, gen_random_uuid());
        r4 := rpc_coletor_mov_hu(h1, F1d, F1, 'Reorganização', gen_random_uuid());
        r5 := rpc_coletor_mov_tirar_parte(AE, jsonb_build_array(jsonb_build_object('estoque_geral_id', A->>'id', 'quantidade', 1)), F2d, 'NOVA', 'PALLET', NULL, NULL, NULL, false, gen_random_uuid());
        PERFORM qa._abast_como(NULL);
        v_det := jsonb_build_object('mover_sem', r3->>'codigo', 'mover_com', r4->>'codigo', 'subir_sem', r5->>'codigo');
        v_ok := r3->>'codigo' = 'MOTIVO_OBRIGATORIO' AND r4->>'codigo' = 'HU_MOVIDA' AND r5->>'codigo' = 'MOTIVO_OBRIGATORIO';
      WHEN 27 THEN
        v_nome := '27 · Movimentação › Movimento avulso só por ordem do gestor: coletor não move sozinho, tarefa da ordem segue';
        PERFORM qa._abast_como(ADM);
        a1 := rpc_coletor_mov_ler_origem(ARM, p1)->'dados'->'acoes';
        PERFORM qa._abast_como(NULL);
        PERFORM qa._cfg_salvar('{"cfg.mov_avulso":"SO_ORDEM"}');
        PERFORM qa._abast_como(ADM);
        a2 := rpc_coletor_mov_ler_origem(ARM, p1)->'dados'->'acoes';
        r3 := rpc_coletor_mov_hu(h1, F1d, NULL, NULL, gen_random_uuid());
        r4 := rpc_movimentacao_gerar(ARM, 'REALOCACAO', jsonb_build_array(jsonb_build_object('acao', 'MOVER_HU', 'hu_origem_id', h1, 'endereco_destino_id', F1)), gen_random_uuid());
        t1 := (r4->'dados'->'tarefas'->0->>'tarefa_id')::uuid;
        PERFORM rpc_coletor_mov_tarefa_assumir(t1);
        r5 := rpc_coletor_mov_tarefa_coletar(t1, c1);
        PERFORM qa._abast_como(NULL);
        v_det := jsonb_build_object('acoes_permitido', a1, 'acoes_so_ordem', a2, 'mover', r3->>'codigo', 'ordem', r4->>'codigo', 'coletar', r5->>'codigo');
        v_ok := a1 ? 'MOVER_HU' AND NOT a2 ? 'MOVER_HU' AND NOT a2 ? 'TIRAR_PARTE' AND NOT a2 ? 'JUNTAR'
                AND r3->>'codigo' = 'MOV_SO_POR_ORDEM' AND r4->>'codigo' = 'ORDEM_GERADA' AND r5->>'codigo' = 'HU_COLETADA';
      WHEN 28, 29, 30 THEN
        v_nome := CASE i WHEN 28 THEN '28 · Movimentação › FEFO na descida avulsa: Avisar pede confirmação'
                         WHEN 29 THEN '29 · Movimentação › FEFO na descida avulsa: Bloquear recusa mesmo confirmando'
                         ELSE '30 · Movimentação › FEFO na descida avulsa: Não verificar desce direto' END;
        x := qa._cfg_credito(EMP, AP, e2, 'QA-F', DATE '2027-12-31', 2);   -- origem da descida
        PERFORM qa._cfg_credito(EMP, AP, F1, 'QA-F', DATE '2027-06-30', 2); -- validade mais curta em outro pulmão
        PERFORM qa._cfg_salvar(jsonb_build_object('cfg.mov_fefo_descida_avulsa', CASE i WHEN 28 THEN 'AVISAR' WHEN 29 THEN 'BLOQUEAR' ELSE 'NAO_VERIFICAR' END,
                  'regra.PICKING.permite_mistura_lote', true, 'regra.PICKING.permite_mistura_validade', true));
        PERFORM qa._abast_como(ADM);
        r3 := rpc_coletor_abast_avulso(e2, jsonb_build_array(jsonb_build_object('estoque_geral_id', x, 'quantidade', 1)), A->>'descricao', false, gen_random_uuid());
        r4 := rpc_coletor_abast_avulso(e2, jsonb_build_array(jsonb_build_object('estoque_geral_id', x, 'quantidade', 1)), A->>'descricao', true, gen_random_uuid());
        PERFORM qa._abast_como(NULL);
        v_det := jsonb_build_object('sem_confirmar', r3->>'codigo', 'pode_confirmar', r3->'pode_confirmar', 'msg', r3->>'mensagem', 'confirmando', r4->>'codigo');
        v_ok := CASE i
          WHEN 28 THEN r3->>'codigo' = 'FEFO_VALIDADE_MAIS_CURTA' AND (r3->>'pode_confirmar')::boolean AND r4->>'codigo' = 'DESCIDO_PICKING'
          WHEN 29 THEN r3->>'codigo' = 'FEFO_VALIDADE_MAIS_CURTA' AND NOT COALESCE((r3->>'pode_confirmar')::boolean, false) AND r4->>'codigo' = 'FEFO_VALIDADE_MAIS_CURTA'
          ELSE r3->>'codigo' = 'DESCIDO_PICKING' END;
      WHEN 31 THEN
        v_nome := '31 · Movimentação › Alertar HU em movimento após: o alerta sai só depois do prazo configurado';
        PERFORM qa._abast_como(ADM);
        r4 := rpc_movimentacao_gerar(ARM, 'REALOCACAO', jsonb_build_array(jsonb_build_object('acao', 'MOVER_HU', 'hu_origem_id', h1, 'endereco_destino_id', F1)), gen_random_uuid());
        t1 := (r4->'dados'->'tarefas'->0->>'tarefa_id')::uuid;
        PERFORM rpc_coletor_mov_tarefa_assumir(t1);
        r5 := rpc_coletor_mov_tarefa_coletar(t1, c1);
        PERFORM qa._abast_como(NULL);
        UPDATE ordem_movimentacao_tarefa SET coletada_em = now() - interval '20 minutes' WHERE tarefa_id = t1;
        PERFORM qa._cfg_salvar('{"cfg.mov_prazo_hu_em_movimento_min":30}');
        PERFORM cron_mov_hu_em_movimento();
        n1 := (SELECT count(*) FROM log_cron_execucao WHERE tenant_id = TEN AND nome_cron = 'cron_mov_hu_em_movimento' AND executado_em = now() AND resultado::text LIKE '%' || c1 || '%');
        PERFORM qa._cfg_salvar('{"cfg.mov_prazo_hu_em_movimento_min":15}');
        PERFORM cron_mov_hu_em_movimento();
        n2 := (SELECT count(*) FROM log_cron_execucao WHERE tenant_id = TEN AND nome_cron = 'cron_mov_hu_em_movimento' AND executado_em = now() AND resultado::text LIKE '%' || c1 || '%');
        v_det := jsonb_build_object('coletar', r5->>'codigo', 'alertas_prazo_30', n1, 'alertas_prazo_15', n2);
        v_ok := r5->>'codigo' = 'HU_COLETADA' AND n1 = 0 AND n2 = 1;
      WHEN 32 THEN
        v_nome := '32 · Consolidação › Pallet pela metade abaixo de: o limite decide se as HUs entram na sugestão';
        UPDATE produto SET lastro = 1, camada = 10, fator_caixa = 1 WHERE id = AP;  -- pallet de 10 un.: HUs com 30% e 20%
        PERFORM qa._cfg_salvar('{"cfg.consolidacao_ocupacao_max_pct":50}');
        PERFORM qa._abast_como(ADM);
        a1 := rpc_movimentacao_consolidacao_sugerir(ARM, '{}')->'dados';
        PERFORM qa._abast_como(NULL);
        PERFORM qa._cfg_salvar('{"cfg.consolidacao_ocupacao_max_pct":10}');
        PERFORM qa._abast_como(ADM);
        a2 := rpc_movimentacao_consolidacao_sugerir(ARM, '{}')->'dados';
        PERFORM qa._abast_como(NULL);
        n1 := (SELECT count(*) FROM jsonb_array_elements(a1->'grupos') g WHERE g->'hu_destino'->>'hu_id' IN (h1::text, h2::text)
                 OR EXISTS (SELECT 1 FROM jsonb_array_elements(g->'hus_origem') o WHERE o->>'hu_id' IN (h1::text, h2::text)));
        n2 := (SELECT count(*) FROM jsonb_array_elements(a2->'grupos') g WHERE g->'hu_destino'->>'hu_id' IN (h1::text, h2::text)
                 OR EXISTS (SELECT 1 FROM jsonb_array_elements(g->'hus_origem') o WHERE o->>'hu_id' IN (h1::text, h2::text)));
        v_det := jsonb_build_object('limite_50', jsonb_build_object('usa', a1->'ocupacao_max_pct', 'grupos_com_as_hus', n1),
                                    'limite_10', jsonb_build_object('usa', a2->'ocupacao_max_pct', 'grupos_com_as_hus', n2));
        v_ok := (a1->>'ocupacao_max_pct')::numeric = 50 AND n1 = 1 AND (a2->>'ocupacao_max_pct')::numeric = 10 AND n2 = 0;
      WHEN 33 THEN
        v_nome := '33 · Consolidação › HU que fica ao juntar: mais cheia, nível mais baixo e mais perto do picking';
        UPDATE produto SET lastro = 1, camada = 10, fator_caixa = 1 WHERE id = AP;
        a4 := '[]'::jsonb;
        FOREACH cv IN ARRAY ARRAY['MAIS_CHEIA', 'NIVEL_MAIS_BAIXO', 'PERTO_PICKING'] LOOP
          PERFORM qa._cfg_salvar(jsonb_build_object('cfg.consolidacao_hu_fica', cv, 'cfg.consolidacao_ocupacao_max_pct', 50));
          PERFORM qa._abast_como(ADM);
          a1 := (SELECT g FROM jsonb_array_elements(rpc_movimentacao_consolidacao_sugerir(ARM, '{}')->'dados'->'grupos') g
                  WHERE g->'hu_destino'->>'hu_id' IN (h1::text, h2::text)
                     OR EXISTS (SELECT 1 FROM jsonb_array_elements(g->'hus_origem') o WHERE o->>'hu_id' IN (h1::text, h2::text)) LIMIT 1);
          PERFORM qa._abast_como(NULL);
          -- esperado: entre as HUs do grupo, a primeira pela regra (empate: a mais cheia, depois o código)
          a2 := (SELECT to_jsonb(q.id) FROM (
                   SELECT h.id, h.codigo_hu, sum(hi.quantidade) / 10.0 AS fr, e.nivel,
                          (SELECT min(abs(COALESCE(pe.rua, 0) - COALESCE(e.rua, 0)) * 1000 + abs(COALESCE(pe.predio, 0) - COALESCE(e.predio, 0)))
                             FROM picking_produto pk JOIN endereco pe ON pe.id = pk.endereco_id
                            WHERE pk.tenant_id = TEN AND pk.armazem_id = ARM AND pk.produto_id = AP AND pk.ativo) AS dist
                     FROM hu h JOIN endereco e ON e.id = h.endereco_id JOIN hu_item hi ON hi.hu_id = h.id
                    WHERE h.id::text IN (SELECT a1->'hu_destino'->>'hu_id' UNION ALL SELECT o->>'hu_id' FROM jsonb_array_elements(a1->'hus_origem') o)
                    GROUP BY h.id, h.codigo_hu, e.nivel, e.rua, e.predio) q
                  ORDER BY CASE cv WHEN 'NIVEL_MAIS_BAIXO' THEN q.nivel::numeric WHEN 'PERTO_PICKING' THEN q.dist::numeric ELSE -q.fr END NULLS LAST, -q.fr, q.codigo_hu
                  LIMIT 1);
          a4 := a4 || jsonb_build_object('regra', cv, 'destino', a1->'hu_destino'->'codigo_hu', 'certo', a1->'hu_destino'->'hu_id' = a2);
        END LOOP;
        v_det := jsonb_build_object('por_regra', a4);
        v_ok := (SELECT bool_and((c->>'certo')::boolean) FROM jsonb_array_elements(a4) c) AND jsonb_array_length(a4) = 3;
      -- ───── Picking ─────
      WHEN 34 THEN
        v_nome := '34 · Picking › Mistura no endereço de picking: produtos, lotes e validades com tolerância';
        UPDATE produto SET tipo_controle = 'VALIDADE' WHERE id = AP;
        v1 := COALESCE((SELECT min(data_validade) FROM estoque_geral WHERE endereco_id = AE AND quantidade_total > 0 AND data_validade <> DATE '1900-01-01'), DATE '2027-01-01');
        PERFORM qa._cfg_credito(EMP, AP, AE, 'QA-P1', v1, 1);
        PERFORM qa._cfg_salvar('{"regra.PICKING.permite_mistura_sku":false,"regra.PICKING.permite_mistura_lote":false,"regra.PICKING.permite_mistura_validade":false,"regra.PICKING.tolerancia_validade_dias":10,"regra.PICKING.ativo":true}');
        a1 := _fn_picking_aceita(TEN, ARM, BP, AE, NULL, NULL, 1)->'codigos';
        a2 := _fn_picking_aceita(TEN, ARM, AP, AE, 'QA-P2', v1 + 20, 1)->'codigos';
        PERFORM qa._cfg_salvar('{"regra.PICKING.permite_mistura_sku":true,"regra.PICKING.permite_mistura_lote":true}');
        a3 := jsonb_build_object('outro_produto', _fn_picking_aceita(TEN, ARM, BP, AE, NULL, NULL, 1)->'codigos',
                                 'tol_10', _fn_picking_aceita(TEN, ARM, AP, AE, 'QA-P2', v1 + 20, 1)->'codigos');
        PERFORM qa._cfg_salvar('{"regra.PICKING.tolerancia_validade_dias":30}');
        a3 := a3 || jsonb_build_object('tol_30', _fn_picking_aceita(TEN, ARM, AP, AE, 'QA-P2', v1 + 20, 1)->'codigos');
        v_det := jsonb_build_object('bloqueado_produto', a1, 'bloqueado_lote_validade', a2, 'permitido', a3);
        v_ok := (a1 ? 'MISTURA_PRODUTO' OR a1 ? 'PICKING_OUTRO_PRODUTO') AND a2 ? 'MISTURA_LOTE'
                AND NOT (a3->'outro_produto' ? 'MISTURA_PRODUTO' OR a3->'outro_produto' ? 'PICKING_OUTRO_PRODUTO')
                AND a3->'tol_10' ? 'MISTURA_VALIDADE' AND NOT a3->'tol_10' ? 'MISTURA_LOTE' AND NOT a3->'tol_30' ? 'MISTURA_VALIDADE';
      WHEN 35 THEN
        v_nome := '35 · Picking › Sugestão de picking: curva e prioridade de consolidação mudam a nota do endereço';
        UPDATE produto SET curva_venda = 'A' WHERE id = AP;
        x := (SELECT e.id FROM endereco e JOIN setor st ON st.id = e.setor_id
               WHERE e.armazem_id = ARM AND e.tipo_endereco = 'PICKING' AND e.ativo AND NOT COALESCE(e.coringa, false) AND e.situacao::text = 'LIVRE'
                 AND st.tipo::text = 'PICKING' AND COALESCE(e.capacidade_unidades, 999) >= 1
                 AND NOT EXISTS (SELECT 1 FROM estoque_geral eg WHERE eg.endereco_id = e.id AND eg.quantidade_total > 0)
                 AND NOT EXISTS (SELECT 1 FROM picking_produto pp WHERE pp.endereco_id = e.id AND pp.ativo)
               ORDER BY e.rua, e.predio, e.nivel, e.apto LIMIT 1);
        UPDATE endereco SET curva_acesso = 'A' WHERE id = x;
        PERFORM qa._cfg_salvar('{"regra.PICKING.usar_cruzamento_curvas":true,"regra.PICKING.priorizar_consolidacao":true,"regra.PICKING.ativo":true}');
        PERFORM qa._abast_como(ADM);
        SELECT to_jsonb(s0) INTO a1 FROM rpc_sugerir_endereco_picking(TEN, ARM, AP, NULL, NULL, 1, 2000) s0 WHERE s0.endereco_id = x;
        SELECT to_jsonb(s0) INTO a3 FROM rpc_sugerir_endereco_picking(TEN, ARM, AP, NULL, NULL, 1, 2000) s0 WHERE s0.endereco_id = AE;
        PERFORM qa._abast_como(NULL);
        PERFORM qa._cfg_salvar('{"regra.PICKING.priorizar_consolidacao":false}');
        PERFORM qa._abast_como(ADM);
        SELECT to_jsonb(s0) INTO a4 FROM rpc_sugerir_endereco_picking(TEN, ARM, AP, NULL, NULL, 1, 2000) s0 WHERE s0.endereco_id = AE;
        PERFORM qa._abast_como(NULL);
        PERFORM qa._cfg_salvar('{"regra.PICKING.usar_cruzamento_curvas":false}');
        PERFORM qa._abast_como(ADM);
        SELECT to_jsonb(s0) INTO a2 FROM rpc_sugerir_endereco_picking(TEN, ARM, AP, NULL, NULL, 1, 2000) s0 WHERE s0.endereco_id = x;
        PERFORM qa._abast_como(NULL);
        v_det := jsonb_build_object('endereco_curva_A', jsonb_build_object('curva_ligada', a1->'tipo_sugestao', 'nota', a1->'score', 'curva_desligada', a2->'tipo_sugestao', 'nota_sem', a2->'score'),
                   'picking_do_produto', jsonb_build_object('consolidar_ligado', a3->'score', 'consolidar_desligado', a4->'score', 'tipo', a3->'tipo_sugestao'));
        v_ok := x IS NOT NULL AND a1->>'tipo_sugestao' = 'CURVA_MATCH' AND (a1->>'score')::numeric = 100
                AND a2->>'tipo_sugestao' <> 'CURVA_MATCH' AND (a2->>'score')::numeric = 50
                AND (a3 IS NULL OR a3->>'tipo_sugestao' <> 'CONSOLIDACAO' OR (a3->>'score')::numeric - (a4->>'score')::numeric = 30);
      WHEN 36 THEN
        v_nome := '36 · Picking › Motor de sugestão ativo: desligado, o sistema não sugere picking';
        PERFORM qa._cfg_salvar('{"regra.PICKING.ativo":true}');
        PERFORM qa._abast_como(ADM);
        n1 := (SELECT count(*) FROM rpc_sugerir_endereco_picking(TEN, ARM, AP, NULL, NULL, 1, 50));
        PERFORM qa._abast_como(NULL);
        PERFORM qa._cfg_salvar('{"regra.PICKING.ativo":false}');
        PERFORM qa._abast_como(ADM);
        n2 := (SELECT count(*) FROM rpc_sugerir_endereco_picking(TEN, ARM, AP, NULL, NULL, 1, 50));
        PERFORM qa._abast_como(NULL);
        v_det := jsonb_build_object('sugestoes_ligado', n1, 'sugestoes_desligado', n2);
        v_ok := n1 > 0 AND n2 = 0;
      END CASE;
      RAISE EXCEPTION USING ERRCODE = 'QA001', MESSAGE = 'desfazer';
    EXCEPTION
      WHEN SQLSTATE 'QA001' THEN NULL;
      WHEN OTHERS THEN
        PERFORM qa._abast_como(NULL);
        v_ok := false; v_det := jsonb_build_object('erro', SQLERRM, 'estado', SQLSTATE, 'parcial', v_det);
    END;
    IF NOT v_ok THEN v_falhas := v_falhas + 1; END IF;
    v_casos := v_casos || jsonb_build_object('caso', v_nome, 'ok', v_ok, 'detalhe', v_det);
  END LOOP;
  RETURN jsonb_build_object('ok', v_falhas = 0, 'total', jsonb_array_length(v_casos), 'falhas', v_falhas, 'casos', v_casos);
END $function$;

-- ═══════════════ 3. Ordem das sugestões com dados que forçam resultados diferentes ═══════════════
CREATE OR REPLACE FUNCTION qa.fn_teste_cfg_regras_ordem()
RETURNS jsonb
LANGUAGE plpgsql
SET search_path TO 'public'
AS $function$
DECLARE
  ADM uuid := '7c937c97-e340-4598-a676-62f31f359a42'; TEN uuid := 'f89963dc-9afc-49be-8b70-3559c9fd80bd';
  ARM uuid := '156a8a02-683a-420c-9bf2-b647a1ee486d';
  m jsonb; A jsonb; AP uuid; AE uuid; EMP uuid; v_casos jsonb := '[]'::jsonb; v_falhas int := 0; v_nome text; v_ok boolean; v_det jsonb;
  s jsonb; r1 jsonb; r2 jsonb; r3 jsonb; h1 uuid; h2 uuid; h3 uuid; e1 uuid; e2 uuid; L uuid[]; F1 uuid; F2 uuid; F3 uuid;
  cfg jsonb; prim jsonb := '{}'::jsonb; a1 jsonb; a2 jsonb; a3 jsonb; a4 jsonb; pr int; pp int; v_dest jsonb := '{}'::jsonb; cv text;
BEGIN
  m := qa._mov_massa(); A := m->'a';
  AP := (A->>'produto_id')::uuid; AE := (A->>'endereco_id')::uuid;
  SELECT empresa_id INTO EMP FROM estoque_geral WHERE id = (A->>'id')::uuid;
  SELECT e.rua, COALESCE(e.predio, 0) INTO pr, pp FROM picking_produto k JOIN endereco e ON e.id = k.endereco_id
   WHERE k.tenant_id = TEN AND k.armazem_id = ARM AND k.produto_id = AP AND k.ativo ORDER BY e.rua, e.predio LIMIT 1;

  FOR i IN 1..3 LOOP
    v_ok := false; v_det := NULL;
    BEGIN
      CASE i
      WHEN 1 THEN
        v_nome := 'O1 · Pulmão › Sugestão de destino: cada opção muda o primeiro pulmão sugerido';
        L := qa._cfg_pulmoes_livres(3); F1 := L[1]; F2 := L[2]; F3 := L[3];
        -- F3: pulmão de 2 posições que já tem o produto; F2: pulmão com a curva de acesso do produto
        UPDATE endereco SET total_pallet = 2 WHERE id = F3;
        -- o picking do produto vai para a rua 900 e F1 fica ao lado dele: o mais perto do picking e o último pela ordem de rua
        UPDATE endereco SET rua = 900 WHERE id IN (SELECT endereco_id FROM picking_produto WHERE tenant_id = TEN AND armazem_id = ARM AND produto_id = AP AND ativo);
        UPDATE endereco SET rua = 900, predio = pp WHERE id = F1;
        PERFORM qa._cfg_credito(EMP, AP, F3, 'QA-O', DATE '1900-01-01', 1);
        UPDATE produto SET curva_acesso = 'A' WHERE id = AP;
        UPDATE endereco SET curva_acesso = 'A' WHERE id = F2;
        UPDATE endereco SET curva_acesso = NULL WHERE armazem_id = ARM AND tipo_endereco = 'PULMAO' AND id <> F2 AND curva_acesso = 'A';
        FOREACH cfg IN ARRAY ARRAY[
          '{"regra.PULMAO.priorizar_consolidacao":true,"regra.PULMAO.usar_cruzamento_curvas":true,"cfg.pulmao_priorizar_perto_picking":true}'::jsonb,
          '{"regra.PULMAO.priorizar_consolidacao":false,"regra.PULMAO.usar_cruzamento_curvas":true,"cfg.pulmao_priorizar_perto_picking":true}'::jsonb,
          '{"regra.PULMAO.priorizar_consolidacao":false,"regra.PULMAO.usar_cruzamento_curvas":false,"cfg.pulmao_priorizar_perto_picking":true}'::jsonb,
          '{"regra.PULMAO.priorizar_consolidacao":false,"regra.PULMAO.usar_cruzamento_curvas":false,"cfg.pulmao_priorizar_perto_picking":false}'::jsonb] LOOP
          PERFORM qa._cfg_salvar(cfg || '{"regra.PULMAO.permite_mistura_sku":true,"regra.PULMAO.permite_mistura_lote":true,"regra.PULMAO.permite_mistura_validade":true}');
          SELECT to_jsonb(c) INTO a1 FROM _fn_armz_sugerir_pulmao(TEN, ARM, NULL, AP, 1) s0
            JOIN _fn_armz_pulmao_candidatos(TEN, ARM, NULL, AP, NULL) c ON c.endereco_id = s0.endereco_id;
          prim := prim || jsonb_build_object((SELECT count(*) FROM jsonb_object_keys(prim))::text, jsonb_build_object('endereco', a1->>'descricao',
                    'mesmo_produto', a1->'mesmo_produto', 'curva', a1->'curva_igual', 'distancia', a1->'distancia', 'rua', a1->'rua'));
        END LOOP;
        a2 := (SELECT jsonb_build_object('min_dist', min(c.distancia)) FROM _fn_armz_pulmao_candidatos(TEN, ARM, NULL, AP, NULL) c
                WHERE c.codigo_basico IS NULL AND c.ok_posicao AND c.ok_estrutura AND c.ok_tamanho AND c.ok_altura AND c.ok_peso AND c.ok_m3);
        v_det := jsonb_build_object('primeiro_por_config', prim, 'menor_distancia', a2->'min_dist');
        v_ok := (prim->'0'->>'mesmo_produto')::boolean                                   -- tudo ligado: o que já tem o produto
                AND NOT (prim->'1'->>'mesmo_produto')::boolean AND (prim->'1'->>'curva')::boolean   -- sem "mesmo produto": a curva manda
                AND (prim->'2'->>'distancia')::int = (a2->>'min_dist')::int                -- só "perto do picking": o mais perto
                AND prim->'2' <> prim->'3';                                                 -- tudo desligado: outro critério (rua)
      WHEN 2 THEN
        v_nome := 'O2 · Consolidação › HU que fica ao juntar: cada opção escolhe uma HU diferente';
        UPDATE produto SET lastro = 1, camada = 10, fator_caixa = 1 WHERE id = AP;
        PERFORM qa._abast_como(ADM);
        s := rpc_coletor_mov_destinos(ARM, 'SUBIR', AE, NULL, jsonb_build_array(jsonb_build_object('estoque_geral_id', A->>'id', 'quantidade', 3)));
        r1 := rpc_coletor_mov_tirar_parte(AE, jsonb_build_array(jsonb_build_object('estoque_geral_id', A->>'id', 'quantidade', 3)), s->'dados'->'pulmoes'->0->>'endereco', 'NOVA', 'PALLET', NULL, NULL, NULL, false, gen_random_uuid());
        r2 := rpc_coletor_mov_tirar_parte(AE, jsonb_build_array(jsonb_build_object('estoque_geral_id', A->>'id', 'quantidade', 2)), s->'dados'->'pulmoes'->1->>'endereco', 'NOVA', 'PALLET', NULL, NULL, NULL, false, gen_random_uuid());
        r3 := rpc_coletor_mov_tirar_parte(AE, jsonb_build_array(jsonb_build_object('estoque_geral_id', A->>'id', 'quantidade', 1)), s->'dados'->'pulmoes'->2->>'endereco', 'NOVA', 'PALLET', NULL, NULL, NULL, false, gen_random_uuid());
        PERFORM qa._abast_como(NULL);
        h1 := (r1->'dados'->>'hu_id')::uuid; h2 := (r2->'dados'->>'hu_id')::uuid; h3 := (r3->'dados'->>'hu_id')::uuid;
        -- h1 é a mais cheia (30%); h3 fica no nível mais baixo; h2 fica na rua do picking do produto
        UPDATE endereco SET nivel = 9, rua = pr + 40 WHERE id = (SELECT endereco_id FROM hu WHERE id = h1);
        UPDATE endereco SET nivel = 9, rua = pr, predio = pp WHERE id = (SELECT endereco_id FROM hu WHERE id = h2);
        UPDATE endereco SET nivel = 0, rua = pr + 40 WHERE id = (SELECT endereco_id FROM hu WHERE id = h3);
        FOREACH cv IN ARRAY ARRAY['MAIS_CHEIA', 'NIVEL_MAIS_BAIXO', 'PERTO_PICKING'] LOOP
          PERFORM qa._cfg_salvar(jsonb_build_object('cfg.consolidacao_hu_fica', cv, 'cfg.consolidacao_ocupacao_max_pct', 50));
          PERFORM qa._abast_como(ADM);
          a1 := (SELECT g FROM jsonb_array_elements(rpc_movimentacao_consolidacao_sugerir(ARM, '{}')->'dados'->'grupos') g
                  WHERE g->'hu_destino'->>'hu_id' IN (h1::text, h2::text, h3::text) LIMIT 1);
          PERFORM qa._abast_como(NULL);
          v_dest := v_dest || jsonb_build_object(cv, a1->'hu_destino'->>'hu_id');
        END LOOP;
        v_det := jsonb_build_object('esperado', jsonb_build_object('MAIS_CHEIA', h1, 'NIVEL_MAIS_BAIXO', h3, 'PERTO_PICKING', h2), 'obtido', v_dest);
        v_ok := v_dest->>'MAIS_CHEIA' = h1::text AND v_dest->>'NIVEL_MAIS_BAIXO' = h3::text AND v_dest->>'PERTO_PICKING' = h2::text;
      WHEN 3 THEN
        v_nome := 'O3 · Picking › Priorizar endereço onde o produto já está: soma 30 pontos ao picking do produto';
        -- um picking mapeado, válido para sugestão (setor de picking, livre/ocupado) e sem outro produto mapeado
        SELECT pp.produto_id, pp.endereco_id INTO e1, e2
          FROM picking_produto pp JOIN produto p ON p.id = pp.produto_id
          JOIN endereco e ON e.id = pp.endereco_id JOIN setor st ON st.id = e.setor_id
         WHERE pp.tenant_id = TEN AND pp.armazem_id = ARM AND pp.ativo AND p.usa_picking
           AND e.ativo AND NOT e.coringa AND e.situacao::text IN ('LIVRE', 'OCUPADO') AND st.tipo::text = 'PICKING' AND e.tipo_endereco::text = 'PICKING'
           AND NOT EXISTS (SELECT 1 FROM picking_produto o WHERE o.endereco_id = pp.endereco_id AND o.produto_id <> pp.produto_id AND o.ativo)
         ORDER BY pp.created_at LIMIT 1;
        UPDATE picking_produto SET est_maximo = 1000 WHERE produto_id = e1 AND endereco_id = e2;
        AP := e1; AE := e2;
        PERFORM qa._cfg_salvar('{"regra.PICKING.priorizar_consolidacao":true,"regra.PICKING.usar_cruzamento_curvas":false,"regra.PICKING.ativo":true,"regra.PICKING.permite_mistura_sku":true}');
        PERFORM qa._abast_como(ADM);
        SELECT to_jsonb(s0) INTO a3 FROM rpc_sugerir_endereco_picking(TEN, ARM, AP, NULL, NULL, 1, 100000) s0 WHERE s0.endereco_id = AE;
        PERFORM qa._abast_como(NULL);
        PERFORM qa._cfg_salvar('{"regra.PICKING.priorizar_consolidacao":false}');
        PERFORM qa._abast_como(ADM);
        SELECT to_jsonb(s0) INTO a4 FROM rpc_sugerir_endereco_picking(TEN, ARM, AP, NULL, NULL, 1, 100000) s0 WHERE s0.endereco_id = AE;
        PERFORM qa._abast_como(NULL);
        v_det := jsonb_build_object('ligado', a3->'score', 'desligado', a4->'score', 'tipo', a3->'tipo_sugestao');
        v_ok := a3->>'tipo_sugestao' = 'CONSOLIDACAO' AND (a3->>'score')::numeric - (a4->>'score')::numeric = 30;
      END CASE;
      RAISE EXCEPTION USING ERRCODE = 'QA001', MESSAGE = 'desfazer';
    EXCEPTION
      WHEN SQLSTATE 'QA001' THEN NULL;
      WHEN OTHERS THEN
        PERFORM qa._abast_como(NULL);
        v_ok := false; v_det := jsonb_build_object('erro', SQLERRM, 'estado', SQLSTATE, 'parcial', v_det);
    END;
    v_ok := COALESCE(v_ok, false);
    IF NOT v_ok THEN v_falhas := v_falhas + 1; END IF;
    v_casos := v_casos || jsonb_build_object('caso', v_nome, 'ok', v_ok, 'detalhe', v_det);
  END LOOP;
  RETURN jsonb_build_object('ok', v_falhas = 0, 'total', jsonb_array_length(v_casos), 'falhas', v_falhas, 'casos', v_casos);
END $function$;
