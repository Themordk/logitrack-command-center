-- Bateria da trava de ajustes após envio de itens ao ERP — SÓ QA. Tudo roda numa subtransação e é desfeito no fim.
-- Simula execuções do retorno ao ERP com a definição do nó na própria execução (definicao_teste em modo real)
-- e dispara os gatilhos de fim de transação com SET CONSTRAINTS ALL IMMEDIATE.
-- Uso: SELECT qa.fn_teste_trava_exportacao_erp();   → {ok, falhas, casos[]} (esperado: 20 ok, 0 falhas; T18 é pulado se não houver 3ª onda livre)

CREATE SCHEMA IF NOT EXISTS qa;

CREATE OR REPLACE FUNCTION qa.fn_teste_trava_exportacao_erp()
RETURNS jsonb
LANGUAGE plpgsql
SET search_path TO 'public'
AS $function$
DECLARE
  v_res jsonb := '[]'::jsonb;
  t uuid; emp uuid; ms uuid; ms2 uuid; ms_livre uuid; d uuid; d2 uuid; prod uuid; prod_livre uuid; tar uuid; te_id uuid;
  u_auth uuid; u_id uuid; t_outro uuid; fl uuid; fv int;
  r jsonb; ok boolean; v_txt text; v_n int;
  c_def_auto  constant jsonb := '{"nos":[{"id":"http_qa","tipo":"acao.http","config":{}},{"id":"atualizar_qa","tipo":"acao.atualizar_documento","config":{"travar_ajustes":"automatico"}}]}';
  c_def_nao   constant jsonb := '{"nos":[{"id":"http_qa","tipo":"acao.http","config":{}},{"id":"atualizar_qa","tipo":"acao.atualizar_documento","config":{"travar_ajustes":"nao"}}]}';
BEGIN
  BEGIN
    -- Massa: três ondas SEPARADO/EM_PICKING do mesmo tenant com separação registrada e sem trava
    SELECT o.tenant_id INTO t FROM movimento_saida o
     WHERE o.status::text IN ('SEPARADO', 'EM_PICKING') AND public._fn_onda_exportacao_erp(o.tenant_id, o.id) IS NULL
     GROUP BY o.tenant_id HAVING count(*) >= 2 ORDER BY count(*) DESC LIMIT 1;
    IF t IS NULL THEN RAISE EXCEPTION 'QA: sem tenant com 2 ondas livres SEPARADO/EM_PICKING'; END IF;

    -- QA sem separação em andamento: cria execuções ATRIBUIDA para as tarefas de separação dessas ondas
    -- (desfeitas no fim, como todo o resto)
    INSERT INTO tarefa_execucao (tenant_id, tarefa_id, usuario_id, status)
    SELECT tk.tenant_id, tk.id,
           (SELECT u.id FROM usuario u WHERE u.tenant_id = t AND u.auth_user_id IS NOT NULL AND u.ativo = true ORDER BY u.id LIMIT 1),
           'ATRIBUIDA'
      FROM movimento_saida o
      JOIN movimento_saida_item msi ON msi.movimento_saida_id = o.id
      JOIN tarefa tk ON tk.id_documento_origem = msi.id
      JOIN tipo_tarefa tt ON tt.id = tk.tipo_tarefa_id AND tt.codigo = 'SEP'
     WHERE o.tenant_id = t AND o.status::text IN ('SEPARADO', 'EM_PICKING')
       AND NOT EXISTS (SELECT 1 FROM tarefa_execucao te WHERE te.tarefa_id = tk.id AND te.status <> 'CANCELADA');

    SELECT o.id, o.empresa_id INTO ms, emp FROM movimento_saida o
     WHERE o.tenant_id = t AND o.status::text IN ('SEPARADO', 'EM_PICKING') AND public._fn_onda_exportacao_erp(t, o.id) IS NULL
       AND EXISTS (SELECT 1 FROM movimento_saida_item msi JOIN tarefa tk ON tk.id_documento_origem = msi.id
                     JOIN tipo_tarefa tt ON tt.id = tk.tipo_tarefa_id AND tt.codigo = 'SEP'
                     JOIN tarefa_execucao te ON te.tarefa_id = tk.id AND te.status <> 'CANCELADA'
                    WHERE msi.movimento_saida_id = o.id)
     ORDER BY o.created_at DESC NULLS LAST LIMIT 1;
    SELECT o.id INTO ms2 FROM movimento_saida o
     WHERE o.tenant_id = t AND o.id <> ms AND o.status::text IN ('SEPARADO', 'EM_PICKING') AND public._fn_onda_exportacao_erp(t, o.id) IS NULL
     ORDER BY o.created_at DESC NULLS LAST LIMIT 1;
    SELECT o.id INTO ms_livre FROM movimento_saida o
     WHERE o.tenant_id = t AND o.id NOT IN (ms, ms2) AND o.status::text IN ('SEPARADO', 'EM_PICKING') AND public._fn_onda_exportacao_erp(t, o.id) IS NULL
       AND EXISTS (SELECT 1 FROM movimento_saida_item msi JOIN tarefa tk ON tk.id_documento_origem = msi.id
                     JOIN tipo_tarefa tt ON tt.id = tk.tipo_tarefa_id AND tt.codigo = 'SEP'
                     JOIN tarefa_execucao te ON te.tarefa_id = tk.id AND te.status <> 'CANCELADA'
                    WHERE msi.movimento_saida_id = o.id)
     ORDER BY o.created_at DESC NULLS LAST LIMIT 1;
    IF ms IS NULL OR ms2 IS NULL THEN RAISE EXCEPTION 'QA: massa insuficiente (ondas)'; END IF;
    IF emp IS NULL THEN SELECT o.empresa_id INTO emp FROM movimento_saida o WHERE o.id = ms; END IF;

    SELECT msd.documento_saida_id INTO d FROM movimento_saida_documento msd JOIN documento_saida ds ON ds.id = msd.documento_saida_id
     WHERE msd.movimento_saida_id = ms AND ds.status NOT IN (9, 99) LIMIT 1;
    SELECT msd.documento_saida_id INTO d2 FROM movimento_saida_documento msd JOIN documento_saida ds ON ds.id = msd.documento_saida_id
     WHERE msd.movimento_saida_id = ms2 AND ds.status NOT IN (9, 99) LIMIT 1;
    SELECT tk.id, tk.produto_id, te.id INTO tar, prod, te_id
      FROM movimento_saida_item msi JOIN tarefa tk ON tk.id_documento_origem = msi.id
      JOIN tipo_tarefa tt ON tt.id = tk.tipo_tarefa_id AND tt.codigo = 'SEP'
      JOIN tarefa_execucao te ON te.tarefa_id = tk.id AND te.status <> 'CANCELADA'
     WHERE msi.movimento_saida_id = ms LIMIT 1;
    SELECT tk.produto_id INTO prod_livre
      FROM movimento_saida_item msi JOIN tarefa tk ON tk.id_documento_origem = msi.id
      JOIN tipo_tarefa tt ON tt.id = tk.tipo_tarefa_id AND tt.codigo = 'SEP'
      JOIN tarefa_execucao te ON te.tarefa_id = tk.id AND te.status <> 'CANCELADA'
     WHERE msi.movimento_saida_id = ms_livre LIMIT 1;
    -- Fluxo de teste (criado aqui e desfeito no fim): o QA pode não ter fluxos de retorno
    INSERT INTO integracao.retorno_fluxo (tenant_id, empresa_id, nome, evento, ativo, definicao_rascunho, definicao_publicada, versao_publicada)
    VALUES (t, emp, '[QA] trava de ajustes', 'saida.separacao_finalizada', false, c_def_auto, c_def_auto, 1)
    RETURNING id INTO fl;
    INSERT INTO integracao.retorno_fluxo_versao (tenant_id, fluxo_id, versao, definicao) VALUES (t, fl, 1, c_def_auto);
    fv := 1;
    SELECT x.id INTO t_outro FROM tenant x WHERE x.id <> t LIMIT 1;
    SELECT u.auth_user_id, u.id INTO u_auth, u_id FROM usuario u WHERE u.tenant_id = t AND u.auth_user_id IS NOT NULL AND u.ativo = true ORDER BY u.id LIMIT 1;
    PERFORM set_config('request.jwt.claims', json_build_object('sub', u_auth, 'role', 'authenticated')::text, true);

    -- T01 privilégios
    ok := NOT has_function_privilege('authenticated', 'public._fn_onda_exportacao_erp(uuid,uuid)', 'EXECUTE')
      AND NOT has_function_privilege('anon', 'public._fn_onda_trava_exportacao(uuid,uuid,text)', 'EXECUTE')
      AND has_function_privilege('authenticated', 'public._fn_onda_trava_exportacao(uuid,uuid,text)', 'EXECUTE')
      AND has_function_privilege('authenticated', 'public.rpc_onda_trava_exportacao(uuid)', 'EXECUTE')
      AND NOT has_function_privilege('authenticated', 'public._fn_retorno_execucao_aplicar_trava(uuid,text)', 'EXECUTE')
      AND NOT has_table_privilege('authenticated', 'public.documento_saida_trava_ajuste', 'INSERT')
      AND NOT has_table_privilege('authenticated', 'public.documento_saida_trava_ajuste', 'DELETE')
      AND NOT has_function_privilege('authenticated', 'public.separacao_limpar_item_bkp_20261211(uuid,uuid,uuid,uuid,uuid)', 'EXECUTE');
    v_res := v_res || jsonb_build_object('caso', 'T01 privilégios', 'ok', ok);

    -- T02 onda sem envio de itens: livre
    v_res := v_res || jsonb_build_object('caso', 'T02 onda sem envio de itens livre',
      'ok', public._fn_onda_trava_exportacao(t, ms, 'LIMPEZA_SEPARACAO_ITEM') IS NULL);

    -- T03 execução em andamento de um fluxo que trava → envio em andamento
    INSERT INTO integracao.retorno_evento (id, tenant_id, empresa_id, evento, entidade, documento_id, movimento_id, contexto, status)
    VALUES ('00000000-0000-4000-8000-0000000000e1', t, emp, 'saida.separacao_finalizada', 'documento_saida', d, ms, '{}'::jsonb, 'roteado');
    INSERT INTO integracao.retorno_execucao (id, tenant_id, empresa_id, fluxo_id, fluxo_versao, definicao_teste, evento_id, evento, entidade, documento_id, modo, status)
    VALUES ('00000000-0000-4000-8000-0000000000a1', t, emp, fl, fv, c_def_auto, '00000000-0000-4000-8000-0000000000e1',
            'saida.separacao_finalizada', 'documento_saida', d, 'automatico', 'executando');
    r := public._fn_onda_trava_exportacao(t, ms, 'LIMPEZA_SEPARACAO_TOTAL');
    v_res := v_res || jsonb_build_object('caso', 'T03 envio em andamento trava', 'ok', r->'dados'->>'motivo' = 'ENVIO_EM_ANDAMENTO', 'retorno', r->>'mensagem');

    -- T04 o dispatcher conclui: passos + status → gatilho grava a trava
    INSERT INTO integracao.retorno_execucao_passo (tenant_id, execucao_id, no_id, no_tipo, tentativa, status)
    VALUES (t, '00000000-0000-4000-8000-0000000000a1', 'http_qa', 'acao.http', 1, 'sucesso'),
           (t, '00000000-0000-4000-8000-0000000000a1', 'atualizar_qa', 'acao.atualizar_documento', 1, 'sucesso');
    UPDATE integracao.retorno_execucao SET status = 'sucesso', finalizado_em = now() WHERE id = '00000000-0000-4000-8000-0000000000a1';
    SET CONSTRAINTS ALL IMMEDIATE;
    SET CONSTRAINTS ALL DEFERRED;
    SELECT count(*) INTO v_n FROM public.documento_saida_trava_ajuste WHERE execucao_id = '00000000-0000-4000-8000-0000000000a1' AND movimento_saida_id = ms AND origem = 'FLUXO';
    v_res := v_res || jsonb_build_object('caso', 'T04 conclusão grava a trava', 'ok', v_n = 1);

    -- T05..T10 as seis ações recusadas
    r := public.separacao_limpar_item(t, emp, u_id, ms, prod);
    v_res := v_res || jsonb_build_object('caso', 'T05 limpar separação do item', 'ok', r->>'codigo' = 'ONDA_EXPORTADA_ERP', 'retorno', r->>'mensagem');
    r := public.separacao_limpar_total(t, emp, u_id, ms);
    v_res := v_res || jsonb_build_object('caso', 'T06 limpar separação da onda', 'ok', r->>'codigo' = 'ONDA_EXPORTADA_ERP');
    r := public.separacao_conferencia_limpar_item(t, ms, prod, u_id);
    v_res := v_res || jsonb_build_object('caso', 'T07 limpar conferência do item', 'ok', r->>'codigo' = 'ONDA_EXPORTADA_ERP');
    r := public.separacao_conferencia_limpar_total(t, ms, u_id);
    v_res := v_res || jsonb_build_object('caso', 'T08 limpar conferência da onda', 'ok', r->>'codigo' = 'ONDA_EXPORTADA_ERP');
    r := public.cortar_item_onda_web(t, ms, prod, NULL, NULL);
    v_res := v_res || jsonb_build_object('caso', 'T09 corte pela web', 'ok', r->>'codigo' = 'ONDA_EXPORTADA_ERP');
    r := public.cortar_item_separacao(t, tar, NULL::uuid, NULL::text, NULL::text);
    v_res := v_res || jsonb_build_object('caso', 'T10 corte pelo coletor', 'ok', r->>'codigo' = 'ONDA_EXPORTADA_ERP');

    -- T11 gatilho de limpeza
    BEGIN
      PERFORM set_config('app.cancelamento_origem', 'LIMPEZA_SEPARACAO_ITEM', true);
      UPDATE tarefa_execucao SET status = 'CANCELADA' WHERE id = te_id;
      v_txt := 'passou';
    EXCEPTION WHEN raise_exception THEN
      v_txt := SQLERRM;
    END;
    PERFORM set_config('app.cancelamento_origem', '', true);
    v_res := v_res || jsonb_build_object('caso', 'T11 gatilho recusa limpeza', 'ok', v_txt LIKE 'ONDA_EXPORTADA_ERP:%', 'retorno', v_txt);

    -- T12 tela
    r := public.rpc_onda_trava_exportacao(ms);
    v_res := v_res || jsonb_build_object('caso', 'T12 leitura para a tela', 'ok',
      (r->>'bloqueada')::boolean AND r->'dados'->>'motivo' = 'DADOS_ENVIADOS' AND jsonb_array_length(r->'dados'->'travas') >= 1);

    -- T13 isenção (NF cancelada no ERP)
    PERFORM set_config('logitrack.trava_exportacao_isenta', 'QA', true);
    ok := public._fn_onda_trava_exportacao(t, ms, 'LIMPEZA_SEPARACAO_ITEM') IS NULL;
    PERFORM set_config('logitrack.trava_exportacao_isenta', '', true);
    v_res := v_res || jsonb_build_object('caso', 'T13 isenção libera', 'ok', ok);

    -- T14 isolamento
    BEGIN
      PERFORM public._fn_onda_trava_exportacao(t_outro, ms, 'CORTE');
      v_txt := 'passou';
    EXCEPTION WHEN insufficient_privilege THEN
      v_txt := 'recusado';
    END;
    v_res := v_res || jsonb_build_object('caso', 'T14 isolamento entre tenants', 'ok', v_txt = 'recusado' OR t_outro IS NULL);

    -- T15 "Não travar" com envio, e "Automático" sem envio, não travam (onda 2; um evento por execução, como o dispatcher)
    INSERT INTO integracao.retorno_evento (id, tenant_id, empresa_id, evento, entidade, documento_id, movimento_id, contexto, status)
    VALUES ('00000000-0000-4000-8000-0000000000e2', t, emp, 'saida.separacao_finalizada', 'documento_saida', d2, ms2, '{}'::jsonb, 'roteado'),
           ('00000000-0000-4000-8000-0000000000e3', t, emp, 'saida.separacao_finalizada', 'documento_saida', d2, ms2, '{}'::jsonb, 'roteado');
    INSERT INTO integracao.retorno_execucao (id, tenant_id, empresa_id, fluxo_id, fluxo_versao, definicao_teste, evento_id, evento, entidade, documento_id, modo, status)
    VALUES ('00000000-0000-4000-8000-0000000000a2', t, emp, fl, fv, c_def_nao, '00000000-0000-4000-8000-0000000000e2', 'saida.separacao_finalizada', 'documento_saida', d2, 'automatico', 'executando'),
           ('00000000-0000-4000-8000-0000000000a3', t, emp, fl, fv, c_def_auto, '00000000-0000-4000-8000-0000000000e3', 'saida.separacao_finalizada', 'documento_saida', d2, 'automatico', 'executando');
    INSERT INTO integracao.retorno_execucao_passo (tenant_id, execucao_id, no_id, no_tipo, tentativa, status)
    VALUES (t, '00000000-0000-4000-8000-0000000000a2', 'http_qa', 'acao.http', 1, 'sucesso'),
           (t, '00000000-0000-4000-8000-0000000000a2', 'atualizar_qa', 'acao.atualizar_documento', 1, 'sucesso'),
           (t, '00000000-0000-4000-8000-0000000000a3', 'atualizar_qa', 'acao.atualizar_documento', 1, 'sucesso');
    UPDATE integracao.retorno_execucao SET status = 'sucesso', finalizado_em = now()
     WHERE id IN ('00000000-0000-4000-8000-0000000000a2', '00000000-0000-4000-8000-0000000000a3');
    SET CONSTRAINTS ALL IMMEDIATE;
    SET CONSTRAINTS ALL DEFERRED;
    v_res := v_res || jsonb_build_object('caso', 'T15 "Não travar" e "Automático" sem envio não travam',
      'ok', NOT EXISTS (SELECT 1 FROM public.documento_saida_trava_ajuste WHERE movimento_saida_id = ms2));

    -- T16 envio com erro antes do nó (nó não rodou) não trava
    UPDATE integracao.retorno_execucao SET status = 'executando' WHERE id = '00000000-0000-4000-8000-0000000000a3';
    DELETE FROM integracao.retorno_execucao_passo WHERE execucao_id = '00000000-0000-4000-8000-0000000000a3';
    INSERT INTO integracao.retorno_execucao_passo (tenant_id, execucao_id, no_id, no_tipo, tentativa, status)
    VALUES (t, '00000000-0000-4000-8000-0000000000a3', 'http_qa', 'acao.http', 1, 'erro');
    UPDATE integracao.retorno_execucao SET status = 'erro', finalizado_em = now() WHERE id = '00000000-0000-4000-8000-0000000000a3';
    SET CONSTRAINTS ALL IMMEDIATE;
    SET CONSTRAINTS ALL DEFERRED;
    v_res := v_res || jsonb_build_object('caso', 'T16 envio com erro não trava',
      'ok', NOT EXISTS (SELECT 1 FROM public.documento_saida_trava_ajuste WHERE movimento_saida_id = ms2)
            AND public._fn_onda_trava_exportacao(t, ms2, 'CORTE') IS NULL);

    -- T16b só consulta (GET) antes do nó não trava
    UPDATE integracao.retorno_execucao SET status = 'executando' WHERE id = '00000000-0000-4000-8000-0000000000a3';
    DELETE FROM integracao.retorno_execucao_passo WHERE execucao_id = '00000000-0000-4000-8000-0000000000a3';
    INSERT INTO integracao.retorno_execucao_passo (tenant_id, execucao_id, no_id, no_tipo, tentativa, status, request)
    VALUES (t, '00000000-0000-4000-8000-0000000000a3', 'http_qa', 'acao.http', 1, 'sucesso', '{"metodo":"GET"}'::jsonb),
           (t, '00000000-0000-4000-8000-0000000000a3', 'atualizar_qa', 'acao.atualizar_documento', 1, 'sucesso', NULL);
    UPDATE integracao.retorno_execucao SET status = 'sucesso', finalizado_em = now() WHERE id = '00000000-0000-4000-8000-0000000000a3';
    SET CONSTRAINTS ALL IMMEDIATE;
    SET CONSTRAINTS ALL DEFERRED;
    v_res := v_res || jsonb_build_object('caso', 'T16b consulta GET não conta como envio',
      'ok', NOT EXISTS (SELECT 1 FROM public.documento_saida_trava_ajuste WHERE movimento_saida_id = ms2));

    -- T16c nó sem a opção (padrão "Não travar", 14/12/2026) não trava, mesmo com envio que grava
    INSERT INTO integracao.retorno_evento (id, tenant_id, empresa_id, evento, entidade, documento_id, movimento_id, contexto, status)
    VALUES ('00000000-0000-4000-8000-0000000000e4', t, emp, 'saida.separacao_finalizada', 'documento_saida', d2, ms2, '{}'::jsonb, 'roteado');
    INSERT INTO integracao.retorno_execucao (id, tenant_id, empresa_id, fluxo_id, fluxo_versao, definicao_teste, evento_id, evento, entidade, documento_id, modo, status)
    VALUES ('00000000-0000-4000-8000-0000000000a4', t, emp, fl, fv,
            '{"nos":[{"id":"http_qa","tipo":"acao.http","config":{}},{"id":"atualizar_qa","tipo":"acao.atualizar_documento","config":{}}]}'::jsonb,
            '00000000-0000-4000-8000-0000000000e4', 'saida.separacao_finalizada', 'documento_saida', d2, 'automatico', 'executando');
    INSERT INTO integracao.retorno_execucao_passo (tenant_id, execucao_id, no_id, no_tipo, tentativa, status, request)
    VALUES (t, '00000000-0000-4000-8000-0000000000a4', 'http_qa', 'acao.http', 1, 'sucesso', '{"metodo":"PUT"}'::jsonb),
           (t, '00000000-0000-4000-8000-0000000000a4', 'atualizar_qa', 'acao.atualizar_documento', 1, 'sucesso', NULL);
    UPDATE integracao.retorno_execucao SET status = 'sucesso', finalizado_em = now() WHERE id = '00000000-0000-4000-8000-0000000000a4';
    SET CONSTRAINTS ALL IMMEDIATE;
    SET CONSTRAINTS ALL DEFERRED;
    v_res := v_res || jsonb_build_object('caso', 'T16c nó sem a opção não trava (padrão)',
      'ok', NOT EXISTS (SELECT 1 FROM public.documento_saida_trava_ajuste WHERE movimento_saida_id = ms2)
            AND public._fn_trava_ajuste_modo('{}'::jsonb) = 'nao');

    -- T17 reaplicar não duplica
    v_res := v_res || jsonb_build_object('caso', 'T17 reaplicar não duplica',
      'ok', public._fn_retorno_execucao_aplicar_trava('00000000-0000-4000-8000-0000000000a1') = 0);

    -- T18 limpeza de verdade em onda livre continua funcionando (e o gatilho não atrapalha)
    IF ms_livre IS NOT NULL THEN
      r := public.separacao_limpar_item(t, emp, u_id, ms_livre, prod_livre);
      v_res := v_res || jsonb_build_object('caso', 'T18 limpeza liberada sem envio de itens', 'ok',
        coalesce(r->>'codigo', '') NOT IN ('ONDA_EXPORTADA_ERP', 'ERRO_INTERNO'), 'retorno', r->>'codigo');
    ELSE
      v_res := v_res || jsonb_build_object('caso', 'T18 limpeza liberada sem envio de itens', 'ok', true, 'retorno', 'sem 3ª onda livre: caso pulado');
    END IF;

    RAISE EXCEPTION 'QA_ROLLBACK';
  EXCEPTION
    WHEN raise_exception THEN
      IF SQLERRM <> 'QA_ROLLBACK' THEN
        v_res := v_res || jsonb_build_object('caso', 'ERRO', 'ok', false, 'retorno', SQLERRM);
      END IF;
    WHEN OTHERS THEN
      v_res := v_res || jsonb_build_object('caso', 'ERRO', 'ok', false, 'retorno', SQLSTATE || ' ' || SQLERRM);
  END;

  PERFORM set_config('request.jwt.claims', '', true);
  PERFORM set_config('logitrack.trava_exportacao_ok', '', true);
  RETURN jsonb_build_object(
    'ok',     (SELECT count(*) FROM jsonb_array_elements(v_res) x WHERE COALESCE((x->>'ok')::boolean, false)),
    'falhas', (SELECT count(*) FROM jsonb_array_elements(v_res) x WHERE NOT COALESCE((x->>'ok')::boolean, false)),
    'casos',  v_res);
END;
$function$;

REVOKE ALL ON FUNCTION qa.fn_teste_trava_exportacao_erp() FROM PUBLIC, anon, authenticated;
