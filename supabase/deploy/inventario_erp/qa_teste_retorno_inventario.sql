-- Bateria do evento inventario.finalizado (Inventário → ERP) — SÓ QA. Tudo é desfeito no fim.
-- Uso: SELECT qa.fn_teste_retorno_inventario();   → {ok, falhas, casos[]} (esperado: 0 falhas)
-- Depende dos ajudantes qa._ie_* de inventario_geral_enderecos/qa_teste_inventario_geral_enderecos.sql.
-- Massa: E1 P1 10 · E2 P1 5 + P3 4 · E3 P2 7. P1 e P2 no grupo G (códigos do ERP QA-P1/QA-P2); P3 fora.
-- Roda como usuários reais (papel authenticated): administrador para o fluxo, supervisor e operador.

CREATE SCHEMA IF NOT EXISTS qa;

CREATE OR REPLACE FUNCTION qa.fn_teste_retorno_inventario()
RETURNS jsonb
LANGUAGE plpgsql
SET search_path TO 'public'
AS $function$
DECLARE
  v_casos jsonb := '[]'::jsonb;
  v_falhas int := 0;
  t uuid; emp uuid; arm uuid; sup uuid; sup_auth uuid; adm_auth uuid; o1 uuid; o1a uuid;
  tb uuid; ub uuid; uba uuid;
  g uuid; prods uuid[]; ends uuid[]; cods numeric[]; eans text[];
  inv_g uuid; inv_p uuid; inv_a uuid; v_fluxo uuid; v_ex uuid; v_ex2 uuid;
  r jsonb; r2 jsonb; ok boolean; v_ctx jsonb; v_n int;
BEGIN
  BEGIN
    SET CONSTRAINTS ALL IMMEDIATE;   -- os gatilhos de fim de transação rodam a cada comando

    -- ======================= arranjo =======================
    SELECT id INTO t FROM tenant WHERE slug = 'corelogitrack';
    SELECT u.id, u.auth_user_id, u.empresa_id INTO sup, sup_auth, emp
      FROM usuario u
     WHERE u.tenant_id = t AND u.auth_user_id IS NOT NULL AND u.ativo
       AND fn_usuario_tem_permissao(u.id, 'web.atividades.inventario.supervisao', 'EXECUTE')
       AND fn_usuario_tem_permissao(u.id, 'web.atividades.inventario.encerrar_contagem', 'EXECUTE')
       AND fn_usuario_tem_permissao(u.id, 'web.atividades.inventario.finalizar', 'EXECUTE')
     ORDER BY u.login LIMIT 1;
    SELECT u.auth_user_id INTO adm_auth FROM usuario u
      JOIN usuario_perfil up ON up.usuario_id = u.id JOIN perfil p ON p.id = up.perfil_id
     WHERE u.tenant_id = t AND u.empresa_id = emp AND u.ativo AND u.auth_user_id IS NOT NULL AND p.nome = 'ADMINISTRADOR'
     ORDER BY u.login LIMIT 1;
    SELECT u.id, u.auth_user_id INTO o1, o1a
      FROM usuario u
     WHERE u.tenant_id = t AND u.empresa_id = emp AND u.auth_user_id IS NOT NULL AND u.ativo
       AND fn_usuario_tem_permissao(u.id, 'coletor.inventario', 'EXECUTE')
       AND NOT fn_usuario_tem_permissao(u.id, 'web.atividades.inventario.supervisao', 'EXECUTE')
     ORDER BY u.login LIMIT 1;
    IF sup IS NULL OR o1 IS NULL OR adm_auth IS NULL THEN
      RAISE EXCEPTION 'QA: precisa de supervisor, operador e administrador';
    END IF;

    SELECT a.id INTO arm FROM armazem a
     WHERE a.empresa_id = emp AND a.ativo
     ORDER BY (SELECT count(*) FROM endereco e WHERE e.armazem_id = a.id AND e.ativo AND e.situacao = 'LIVRE') DESC LIMIT 1;
    UPDATE inventario SET armazem_id = NULL
     WHERE tenant_id = t AND armazem_id = arm AND tipo_execucao = 'ATUALIZACAO'
       AND status IN ('CRIADO', 'GERANDO_TAREFAS', 'EM_CONTAGEM', 'AGUARDANDO_RECONTAGEM', 'EM_ANALISE', 'EM_APURACAO');
    -- fluxos já existentes deste evento ficam fora do teste
    UPDATE integracao.retorno_fluxo SET ativo = false WHERE tenant_id = t AND evento = 'inventario.finalizado';

    SELECT array_agg(x.id ORDER BY x.id) INTO prods FROM (
      SELECT p.id FROM produto p
       WHERE p.empresa_id = emp AND p.ativo
         AND NOT EXISTS (SELECT 1 FROM estoque_geral eg WHERE eg.produto_id = p.id)
         AND NOT EXISTS (SELECT 1 FROM picking_produto pp WHERE pp.produto_id = p.id)
         AND (SELECT count(*) FROM produto_embalagem pe WHERE pe.produto_id = p.id AND pe.ativo AND pe.fator = 1 AND coalesce(pe.ean, '') <> '') >= 1
         AND NOT EXISTS (SELECT 1 FROM produto_embalagem pe JOIN produto_embalagem pe2 ON pe2.ean = pe.ean AND pe2.id <> pe.id
                          WHERE pe.produto_id = p.id AND pe.tenant_id = t)
       ORDER BY p.id LIMIT 3) x;
    SELECT array_agg(x.id ORDER BY x.codigo_endereco), array_agg(x.codigo_endereco ORDER BY x.codigo_endereco) INTO ends, cods FROM (
      SELECT e.id, e.codigo_endereco FROM endereco e
       WHERE e.armazem_id = arm AND e.ativo AND e.situacao = 'LIVRE' AND e.codigo_endereco IS NOT NULL
         AND NOT EXISTS (SELECT 1 FROM estoque_geral eg WHERE eg.endereco_id = e.id)
         AND NOT EXISTS (SELECT 1 FROM picking_produto pp WHERE pp.endereco_id = e.id AND pp.ativo)
         AND (SELECT count(*) FROM endereco e2 WHERE e2.tenant_id = t AND e2.codigo_endereco = e.codigo_endereco) = 1
       ORDER BY e.codigo_endereco LIMIT 3) x;
    IF coalesce(array_length(prods, 1), 0) < 3 OR coalesce(array_length(ends, 1), 0) < 3 THEN
      RAISE EXCEPTION 'QA: massa insuficiente (3 produtos sem estoque, 3 endereços livres)';
    END IF;
    eans := ARRAY(SELECT (SELECT pe.ean FROM produto_embalagem pe
                           WHERE pe.produto_id = u.p AND pe.ativo AND pe.fator = 1 AND coalesce(pe.ean, '') <> '' ORDER BY pe.ean LIMIT 1)
                    FROM unnest(prods) WITH ORDINALITY AS u(p, o) ORDER BY u.o);

    INSERT INTO grupo_produto (tenant_id, empresa_id, descricao) VALUES (t, emp, 'QA grupo ERP') RETURNING id INTO g;
    UPDATE produto SET grupo_id = g, subgrupo_id = NULL, codigo_erp = 'QA-P1' WHERE id = prods[1];
    UPDATE produto SET grupo_id = g, subgrupo_id = NULL, codigo_erp = 'QA-P2' WHERE id = prods[2];
    UPDATE produto SET grupo_id = NULL, subgrupo_id = NULL WHERE id = prods[3];
    INSERT INTO estoque_geral (tenant_id, empresa_id, produto_id, endereco_id, quantidade_disponivel, quantidade_total)
    VALUES (t, emp, prods[1], ends[1], 10, 10), (t, emp, prods[1], ends[2], 5, 5), (t, emp, prods[3], ends[2], 4, 4),
           (t, emp, prods[2], ends[3], 7, 7);
    UPDATE endereco SET situacao = 'OCUPADO' WHERE id = ANY (ends);

    SELECT id INTO tb FROM tenant WHERE slug = 'qa-lms-alfa';
    SELECT u.id INTO ub FROM usuario u WHERE u.tenant_id = tb ORDER BY u.login LIMIT 1;
    uba := gen_random_uuid();
    UPDATE usuario SET auth_user_id = uba, ativo = true WHERE id = ub;

    -- ======================= fluxo =======================
    r := qa._ie_sql(adm_auth, format($q$SELECT public.integracao_retorno_salvar_fluxo(%L, %L, %L::jsonb)$q$, t, emp,
           jsonb_build_object('nome', 'QA · inventário finalizado', 'definicao', jsonb_build_object('versao_schema', 1,
             'nos', jsonb_build_array(
               jsonb_build_object('id', 'g', 'tipo', 'gatilho.evento', 'config', jsonb_build_object('evento', 'inventario.finalizado', 'modo', 'imediato')),
               jsonb_build_object('id', 'p', 'tipo', 'dados.payload', 'config', jsonb_build_object('modo', 'jsonata', 'expressao', '{"itens": itens}'))),
             'ligacoes', jsonb_build_array(jsonb_build_object('de', 'g', 'para', 'p'))))));
    v_fluxo := (r->>'id')::uuid;
    r := qa._ie_sql(adm_auth, format('SELECT public.integracao_retorno_publicar_fluxo(%L, true)', v_fluxo));
    ok := (r->>'ativo')::boolean IS TRUE;
    v_casos := v_casos || jsonb_build_object('caso', '01 · fluxo inventario.finalizado salvo, publicado e ativo (administrador)', 'ok', ok, 'retorno', r);
    IF NOT ok THEN v_falhas := v_falhas + 1; END IF;

    -- ======================= grupo: contar, aceitar e finalizar =======================
    r := qa._ie_sql(sup_auth, format($q$SELECT public.fn_criar_inventario_v2(%L, %L, %L, %L, 'QA ERP · grupo', 'GRUPO_PRODUTO', 'ATUALIZACAO',
           false, NULL, NULL, NULL, NULL, %L)::jsonb$q$, t, emp, arm, sup, g));
    inv_g := (r->>'inventario_id')::uuid;
    r := qa._ie_contar(o1a, inv_g, cods[1], ARRAY[eans[1]], ARRAY[8]);
    r := qa._ie_contar(o1a, inv_g, cods[2], ARRAY[eans[1]], ARRAY[5]);
    r := qa._ie_contar(o1a, inv_g, cods[3], ARRAY[eans[2]], ARRAY[7]);
    r := qa._ie_sql(sup_auth, format('SELECT public.rpc_inventario_encerrar_contagem(%L)', inv_g));
    r2 := qa._ie_sql(sup_auth, format($q$SELECT public.rpc_inventario_apuracao_decidir(%L, 'ACEITAR', 'QA conferido')$q$, inv_g));
    r := qa._ie_sql(sup_auth, format($q$SELECT public.rpc_inventario_alterar_status(%L, 'FINALIZAR', 'QA fecha')$q$, inv_g));
    ok := (SELECT status::text FROM inventario WHERE id = inv_g) = 'FINALIZADO'
          AND (SELECT count(*) FROM inventario_erp_item WHERE inventario_id = inv_g) = 2
          AND (SELECT contado = 13 AND ajuste = -2 AND saldo_antes = 15 AND integro AND envio_status = 'pendente'
                 FROM inventario_erp_item WHERE inventario_id = inv_g AND produto_id = prods[1])
          AND (SELECT contado = 7 AND ajuste = 0 AND integro FROM inventario_erp_item WHERE inventario_id = inv_g AND produto_id = prods[2])
          AND NOT EXISTS (SELECT 1 FROM inventario_erp_item WHERE inventario_id = inv_g AND produto_id = prods[3])
          AND (SELECT count(*) FROM integracao.retorno_evento WHERE documento_id = inv_g AND evento = 'inventario.finalizado') = 1
          AND (SELECT count(*) FROM integracao.retorno_execucao WHERE documento_id = inv_g AND fluxo_id = v_fluxo AND status = 'pendente') = 1
          AND (SELECT status FROM inventario_integracao WHERE inventario_id = inv_g) = 'pendente';
    v_casos := v_casos || jsonb_build_object('caso', '02 · grupo finalizado: foto com P1 (15 → 13, ajuste −2) e P2 (sem diferença), sem P3; 1 evento e 1 execução pendente', 'ok', ok,
                                             'retorno', jsonb_build_array(r->>'codigo', r2->>'codigo'));
    IF NOT ok THEN v_falhas := v_falhas + 1; END IF;

    SELECT contexto, id INTO v_ctx, v_ex FROM integracao.retorno_evento WHERE documento_id = inv_g AND evento = 'inventario.finalizado';
    SELECT id INTO v_ex FROM integracao.retorno_execucao WHERE documento_id = inv_g AND fluxo_id = v_fluxo;
    ok := jsonb_array_length(v_ctx->'itens') = 2
          AND (SELECT x->>'chave' = 'INV' || (SELECT numero_inventario FROM inventario WHERE id = inv_g) || '-QA-P1'
                      AND x->>'movimento' = 'SAIDA' AND (x->>'quantidade_ajuste')::numeric = 2
                      AND (x->>'saldo_wms_ao_finalizar')::numeric = 13
                 FROM jsonb_array_elements(v_ctx->'itens') x WHERE x #>> '{produto,id}' = prods[1]::text)
          AND jsonb_array_length(v_ctx->'nao_enviados') = 0
          AND v_ctx #>> '{inventario,tipo}' = 'GRUPO_PRODUTO' AND (v_ctx #>> '{inventario,totais,saidas}')::numeric = 2;
    v_casos := v_casos || jsonb_build_object('caso', '03 · contexto: 2 itens com chave INV<nº>-<código ERP>, P1 SAIDA de 2, saldo no WMS 13; nada em não enviados', 'ok', ok,
                                             'retorno', v_ctx->'inventario'->'totais');
    IF NOT ok THEN v_falhas := v_falhas + 1; END IF;

    -- ======================= erro, reenvio e confirmação =======================
    UPDATE integracao.retorno_execucao SET status = 'erro', erro = 'QA: ERP fora do ar', finalizado_em = now() WHERE id = v_ex;
    ok := (SELECT status FROM inventario_integracao WHERE inventario_id = inv_g) = 'erro'
          AND (SELECT count(*) FROM inventario_erp_item WHERE inventario_id = inv_g AND envio_status = 'erro') = 2;
    r := qa._ie_sql(adm_auth, format('SELECT public.integracao_retorno_executar(%L, %L, %L, false, true)', v_fluxo, inv_g, 'manual'));
    v_ex2 := (r->>'execucao_id')::uuid;
    ok := ok AND v_ex2 IS NOT NULL
          AND jsonb_array_length((SELECT contexto FROM integracao.retorno_execucao WHERE id = v_ex2)->'itens') = 2
          AND (SELECT documento_numero FROM integracao.retorno_execucao WHERE id = v_ex2) = (SELECT numero_inventario::text FROM inventario WHERE id = inv_g);
    UPDATE integracao.retorno_execucao SET status = 'sucesso', finalizado_em = now() WHERE id = v_ex2;
    ok := ok AND (SELECT status FROM inventario_integracao WHERE inventario_id = inv_g) = 'integrado'
          AND (SELECT count(*) FROM inventario_erp_item WHERE inventario_id = inv_g AND envio_status = 'enviado' AND execucao_id = v_ex2) = 2;
    v_casos := v_casos || jsonb_build_object('caso', '04 · erro marca os 2 produtos; "Enviar ao ERP" (descartando o erro) leva os 2 de novo; sucesso marca enviados e o inventário fica Integrado', 'ok', ok,
                                             'retorno', r);
    IF NOT ok THEN v_falhas := v_falhas + 1; END IF;

    r := qa._ie_sql(adm_auth, format('SELECT public.integracao_retorno_executar(%L, %L, %L, false, true)', v_fluxo, inv_g, 'manual'));
    v_ctx := (SELECT contexto FROM integracao.retorno_execucao WHERE id = (r->>'execucao_id')::uuid);
    ok := jsonb_array_length(v_ctx->'itens') = 0 AND (v_ctx #>> '{inventario,totais,ja_enviados}')::int = 2;
    UPDATE integracao.retorno_execucao SET status = 'descartado', finalizado_em = now() WHERE id = (r->>'execucao_id')::uuid;
    v_casos := v_casos || jsonb_build_object('caso', '05 · reenvio depois de confirmado não repete produto: itens vazio, ja_enviados 2', 'ok', ok,
                                             'retorno', v_ctx->'inventario'->'totais');
    IF NOT ok THEN v_falhas := v_falhas + 1; END IF;

    UPDATE estoque_geral SET quantidade_total = quantidade_total + 50, quantidade_disponivel = quantidade_disponivel + 50
     WHERE produto_id = prods[1] AND endereco_id = ends[1];
    v_ctx := integracao.fn_retorno_contexto_inventario(inv_g);
    ok := (SELECT (saldo_wms_ao_finalizar = 13 AND contado = 13) FROM inventario_erp_item WHERE inventario_id = inv_g AND produto_id = prods[1]);
    UPDATE estoque_geral SET quantidade_total = quantidade_total - 50, quantidade_disponivel = quantidade_disponivel - 50
     WHERE produto_id = prods[1] AND endereco_id = ends[1];
    v_casos := v_casos || jsonb_build_object('caso', '06 · a foto não muda quando o estoque muda depois de finalizar', 'ok', ok);
    IF NOT ok THEN v_falhas := v_falhas + 1; END IF;

    -- ======================= produto contado pela metade =======================
    r := qa._ie_sql(sup_auth, format($q$SELECT public.fn_criar_inventario_v2(%L, %L, %L, %L, 'QA ERP · P1', 'PRODUTO', 'ATUALIZACAO',
           false, NULL, NULL, NULL, %L)::jsonb$q$, t, emp, arm, sup, prods[1]));
    inv_p := (r->>'inventario_id')::uuid;
    r := qa._ie_contar(o1a, inv_p, cods[1], ARRAY[eans[1]], ARRAY[8]);
    r := qa._ie_sql(sup_auth, format('SELECT public.rpc_inventario_encerrar_contagem(%L)', inv_p));
    r := qa._ie_sql(sup_auth, format($q$SELECT public.rpc_inventario_alterar_status(%L, 'FINALIZAR', NULL)$q$, inv_p));
    ok := r->>'codigo' = 'COBERTURA_INCOMPLETA';
    r := qa._ie_sql(sup_auth, format($q$SELECT public.rpc_inventario_alterar_status(%L, 'FINALIZAR', 'QA E2 fica para depois')$q$, inv_p));
    SELECT contexto INTO v_ctx FROM integracao.retorno_evento WHERE documento_id = inv_p AND evento = 'inventario.finalizado';
    ok := ok AND (SELECT status::text FROM inventario WHERE id = inv_p) = 'FINALIZADO'
          AND (SELECT NOT integro AND motivo = 'ENDERECO_SEM_CONTAGEM' AND envio_status = 'nao_enviar'
                      AND motivo_detalhe->'enderecos' ? public._fn_inv_end_rotulo(ends[2])
                 FROM inventario_erp_item WHERE inventario_id = inv_p AND produto_id = prods[1])
          AND jsonb_array_length(v_ctx->'itens') = 0
          AND v_ctx #>> '{nao_enviados,0,motivo}' = 'ENDERECO_SEM_CONTAGEM';
    v_casos := v_casos || jsonb_build_object('caso', '07 · produto com endereço sem contagem (finalizado com motivo): não vai em itens; vai em não enviados com o endereço', 'ok', ok,
                                             'retorno', v_ctx->'nao_enviados');
    IF NOT ok THEN v_falhas := v_falhas + 1; END IF;

    -- ======================= fora do escopo do envio =======================
    r := qa._ie_sql(sup_auth, format($q$SELECT public.fn_criar_inventario_v2(%L, %L, %L, %L, 'QA ERP · auditoria', 'PRODUTO', 'AUDITORIA',
           false, NULL, NULL, NULL, %L)::jsonb$q$, t, emp, arm, sup, prods[3]));
    inv_a := (r->>'inventario_id')::uuid;
    ok := NOT public._fn_inventario_erp_elegivel(inv_a) AND public._fn_inventario_erp_elegivel(inv_g)
          AND public._fn_inventario_erp_montar(inv_a) = 0;
    UPDATE integracao.retorno_fluxo SET ativo = false WHERE id = v_fluxo;
    SELECT count(*) INTO v_n FROM integracao.retorno_evento WHERE documento_id = inv_g;
    ok := ok AND integracao.fn_retorno_inventario_emitir(inv_g) IS NULL
          AND (SELECT count(*) FROM integracao.retorno_evento WHERE documento_id = inv_g) = v_n;
    v_casos := v_casos || jsonb_build_object('caso', '08 · auditoria não é elegível; sem fluxo ativo nada é emitido', 'ok', ok);
    IF NOT ok THEN v_falhas := v_falhas + 1; END IF;

    -- ======================= leitura na tela e isolamento =======================
    r := qa._ie_sql(sup_auth, format('SELECT public.rpc_inventario_integracao(%L)', inv_g));
    r2 := qa._ie_sql(uba, format('SELECT public.rpc_inventario_integracao(%L)', inv_g));
    ok := (r->>'sucesso')::boolean AND r#>>'{dados,status}' = 'integrado' AND (r#>>'{dados,totais,enviados}')::int = 2
          AND jsonb_array_length(r#>'{dados,itens}') = 2
          AND r2->>'codigo' IN ('INVENTARIO_NAO_ENCONTRADO', 'SEM_PERMISSAO');
    v_casos := v_casos || jsonb_build_object('caso', '09 · tela lê status, totais e produtos; outro cliente não vê', 'ok', ok,
                                             'retorno', jsonb_build_array(r#>'{dados,totais}', r2->>'codigo'));
    IF NOT ok THEN v_falhas := v_falhas + 1; END IF;

    RAISE EXCEPTION 'QA_DESFAZER';
  EXCEPTION WHEN others THEN
    IF SQLERRM <> 'QA_DESFAZER' THEN
      v_casos := v_casos || jsonb_build_object('caso', 'erro inesperado', 'ok', false, 'erro', SQLERRM);
      v_falhas := v_falhas + 1;
    END IF;
  END;
  RETURN jsonb_build_object('ok', v_falhas = 0, 'falhas', v_falhas, 'casos', v_casos);
END;
$function$;

REVOKE ALL ON FUNCTION qa.fn_teste_retorno_inventario() FROM PUBLIC, anon, authenticated;
