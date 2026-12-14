-- Bateria do pacote recebimento_coletor_rpc. SÓ QA (nunca vai para produção).
-- Usa o tenant corelogitrack do QA: um movimento já iniciado (posto EM_CONFERENCIA no arranjo), um ARMAZENADO e
-- operadores com coletor.recebimento. Chama as RPCs como role authenticated (qa._ie_sql) e desfaz tudo.
--   SELECT qa.fn_teste_recebimento_coletor();
CREATE SCHEMA IF NOT EXISTS qa;

CREATE OR REPLACE FUNCTION qa._rc(p_auth uuid, p_sql text)
RETURNS jsonb LANGUAGE sql AS $f$ SELECT qa._ie_sql(p_auth, p_sql); $f$;

CREATE OR REPLACE FUNCTION qa.fn_teste_recebimento_coletor()
RETURNS jsonb
LANGUAGE plpgsql
SET search_path TO 'public'
AS $function$
DECLARE
  v_casos jsonb := '[]'::jsonb; v_falhas int := 0; v_ok boolean; r jsonb; r2 jsonb;
  v_tenant uuid; v_mov uuid; v_arm uuid; v_conf_auth uuid; v_conf_id uuid; v_out_auth uuid; v_out_id uuid;
  v_ini_em timestamptz; v_ini_por uuid; v_op uuid := gen_random_uuid(); v_outro_tenant uuid; v_qtd_view numeric;
  v_me record;
BEGIN
  BEGIN
    SELECT id INTO v_tenant FROM public.tenant WHERE slug = 'corelogitrack';
    -- movimento já conferido por alguém (o mais recente fora de armazenado/cancelado); o arranjo o põe EM_CONFERENCIA
    SELECT me.id, me.conferencia_iniciada_por INTO v_mov, v_conf_id FROM public.movimento_entrada me
     WHERE me.tenant_id = v_tenant AND me.conferencia_iniciada_por IS NOT NULL
       AND me.status::text NOT IN ('ARMAZENADO', 'EXPORTADO', 'CANCELADO')
     ORDER BY (me.status::text = 'EM_CONFERENCIA') DESC, me.numero_movimento DESC LIMIT 1;
    SELECT me.id INTO v_arm FROM public.movimento_entrada me
     WHERE me.tenant_id = v_tenant AND me.status = 'ARMAZENADO' ORDER BY me.numero_movimento DESC LIMIT 1;
    -- conferente: quem iniciou o movimento (já está convocado/atribuído)
    SELECT u.auth_user_id INTO v_conf_auth FROM public.usuario u WHERE u.id = v_conf_id;
    -- outro operador com permissão, da mesma empresa
    SELECT u.id, u.auth_user_id INTO v_out_id, v_out_auth FROM public.usuario u
      JOIN public.movimento_entrada me ON me.id = v_mov AND me.empresa_id = u.empresa_id
     WHERE u.tenant_id = v_tenant AND u.ativo AND u.auth_user_id IS NOT NULL AND u.id <> v_conf_id
       AND public.fn_usuario_tem_permissao(u.id, 'coletor.recebimento', 'EXECUTE')
     ORDER BY u.login LIMIT 1;
    SELECT id INTO v_outro_tenant FROM public.tenant WHERE id <> v_tenant ORDER BY slug LIMIT 1;
    IF v_mov IS NULL OR v_conf_auth IS NULL OR v_out_id IS NULL OR v_arm IS NULL THEN
      RAISE EXCEPTION 'Massa do QA incompleta (movimento EM_CONFERENCIA, ARMAZENADO e dois operadores).';
    END IF;

    -- Arranjo: movimento com confirmação de volume, 3 volumes na NF, sem volume informado
    UPDATE public.movimento_entrada
       SET status = 'EM_CONFERENCIA', confirma_volume = true, total_volume = 3, total_volume_conferido = NULL,
           total_volume_conferido_por = NULL, total_volume_conferido_em = NULL, total_volume_operacao_id = NULL
     WHERE id = v_mov;
    SELECT conferencia_iniciada_em, conferencia_iniciada_por INTO v_ini_em, v_ini_por FROM public.movimento_entrada WHERE id = v_mov;

    -- 1 · iniciar devolve as tarefas, os documentos e pede volume
    r := qa._rc(v_conf_auth, format('SELECT public.rpc_coletor_recebimento_iniciar(%L::uuid)', v_mov));
    v_ok := (r->>'sucesso')::boolean AND r->>'codigo' = 'CONFERENCIA_INICIADA'
            AND jsonb_typeof(r->'dados'->'tarefas') = 'array' AND jsonb_typeof(r->'dados'->'documentos') = 'array'
            AND (r->'dados'->>'precisa_confirmar_volume')::boolean
            AND (SELECT status::text FROM public.movimento_entrada WHERE id = v_mov) = 'EM_CONFERENCIA';
    v_casos := v_casos || jsonb_build_object('caso', '1 · iniciar: tarefas, documentos e pede volume', 'ok', v_ok,
                 'tarefas', jsonb_array_length(coalesce(r->'dados'->'tarefas', '[]')), 'resposta', CASE WHEN v_ok THEN NULL ELSE r END);
    IF NOT v_ok THEN v_falhas := v_falhas + 1; END IF;

    -- 2 · segundo conferente não troca quem iniciou nem quando
    r := qa._rc(v_out_auth, format('SELECT public.rpc_coletor_recebimento_iniciar(%L::uuid)', v_mov));
    SELECT * INTO v_me FROM public.movimento_entrada WHERE id = v_mov;
    v_ok := r->>'codigo' IN ('CONFERENCIA_INICIADA', 'EXCECAO')
            AND v_me.conferencia_iniciada_por IS NOT DISTINCT FROM coalesce(v_ini_por, v_conf_id)
            AND (v_ini_em IS NULL OR v_me.conferencia_iniciada_em = v_ini_em);
    v_casos := v_casos || jsonb_build_object('caso', '2 · 2º conferente não troca o início', 'ok', v_ok,
                 'resposta_codigo', r->>'codigo', 'erro', r->>'erro');
    IF NOT v_ok THEN v_falhas := v_falhas + 1; END IF;

    -- 2b · início nulo: a 1ª chamada grava quem e quando
    UPDATE public.movimento_entrada SET conferencia_iniciada_em = NULL, conferencia_iniciada_por = NULL WHERE id = v_mov;
    r := qa._rc(v_conf_auth, format('SELECT public.rpc_coletor_recebimento_iniciar(%L::uuid)', v_mov));
    SELECT * INTO v_me FROM public.movimento_entrada WHERE id = v_mov;
    v_ok := (r->>'sucesso')::boolean AND v_me.conferencia_iniciada_por = v_conf_id AND v_me.conferencia_iniciada_em IS NOT NULL;
    v_casos := v_casos || jsonb_build_object('caso', '2b · início vazio é gravado na 1ª chamada', 'ok', v_ok);
    IF NOT v_ok THEN v_falhas := v_falhas + 1; END IF;

    -- 3 · volumes inválidos
    r  := qa._rc(v_conf_auth, format('SELECT public.rpc_coletor_recebimento_confirmar_volumes(%L::uuid, 0)', v_mov));
    r2 := qa._rc(v_conf_auth, format('SELECT public.rpc_coletor_recebimento_confirmar_volumes(%L::uuid, 1.5)', v_mov));
    v_ok := r->>'codigo' = 'VOLUMES_INVALIDOS' AND r2->>'codigo' = 'VOLUMES_INVALIDOS'
            AND (SELECT total_volume_conferido FROM public.movimento_entrada WHERE id = v_mov) IS NULL;
    v_casos := v_casos || jsonb_build_object('caso', '3 · zero e fração: VOLUMES_INVALIDOS sem gravar', 'ok', v_ok);
    IF NOT v_ok THEN v_falhas := v_falhas + 1; END IF;

    -- 4 · volumes iguais: grava quem, quando e a operação; repetir a operação devolve o mesmo; outra operação = já confirmados
    r := qa._rc(v_conf_auth, format('SELECT public.rpc_coletor_recebimento_confirmar_volumes(%L::uuid, 3, %L::uuid)', v_mov, v_op));
    SELECT * INTO v_me FROM public.movimento_entrada WHERE id = v_mov;
    v_ok := r->>'codigo' = 'VOLUMES_CONFERIDOS' AND v_me.total_volume_conferido = 3 AND v_me.total_volume_conferido_por = v_conf_id
            AND v_me.total_volume_conferido_em IS NOT NULL AND v_me.total_volume_operacao_id = v_op
            AND v_me.status::text = 'EM_CONFERENCIA' AND NOT (r ? 'dados');
    r  := qa._rc(v_conf_auth, format('SELECT public.rpc_coletor_recebimento_confirmar_volumes(%L::uuid, 3, %L::uuid)', v_mov, v_op));
    r2 := qa._rc(v_out_auth, format('SELECT public.rpc_coletor_recebimento_confirmar_volumes(%L::uuid, 5, %L::uuid)', v_mov, gen_random_uuid()));
    v_ok := v_ok AND r->>'codigo' = 'VOLUMES_CONFERIDOS' AND r2->>'codigo' = 'VOLUMES_JA_CONFIRMADOS'
            AND (SELECT total_volume_conferido FROM public.movimento_entrada WHERE id = v_mov) = 3;
    -- e o iniciar deixa de pedir volume
    r := qa._rc(v_conf_auth, format('SELECT public.rpc_coletor_recebimento_iniciar(%L::uuid)', v_mov));
    v_ok := v_ok AND NOT (r->'dados'->>'precisa_confirmar_volume')::boolean;
    v_casos := v_casos || jsonb_build_object('caso', '4 · volumes iguais, repetição e já confirmados', 'ok', v_ok);
    IF NOT v_ok THEN v_falhas := v_falhas + 1; END IF;

    -- 5 · volumes diferentes: ERRO_TRANSPORTADOR só com os contados (contagem cega: sem esperados); iniciar e confirmar ficam bloqueados
    UPDATE public.movimento_entrada SET total_volume_conferido = NULL, total_volume_operacao_id = NULL WHERE id = v_mov;
    v_op := gen_random_uuid();
    r := qa._rc(v_conf_auth, format('SELECT public.rpc_coletor_recebimento_confirmar_volumes(%L::uuid, 2, %L::uuid)', v_mov, v_op));
    v_ok := r->>'codigo' = 'VOLUMES_DIVERGENTES' AND NOT (r->'dados' ? 'esperados') AND (r->'dados'->>'contados')::numeric = 2
            AND (SELECT status::text FROM public.movimento_entrada WHERE id = v_mov) = 'ERRO_TRANSPORTADOR';
    r  := qa._rc(v_conf_auth, format('SELECT public.rpc_coletor_recebimento_confirmar_volumes(%L::uuid, 2, %L::uuid)', v_mov, v_op));
    v_ok := v_ok AND r->>'codigo' = 'VOLUMES_DIVERGENTES';
    r  := qa._rc(v_conf_auth, format('SELECT public.rpc_coletor_recebimento_iniciar(%L::uuid)', v_mov));
    r2 := qa._rc(v_conf_auth, format('SELECT public.rpc_coletor_recebimento_confirmar_volumes(%L::uuid, 3)', v_mov));
    v_ok := v_ok AND r->>'codigo' = 'MOVIMENTO_AGUARDANDO_LIBERACAO' AND r2->>'codigo' = 'MOVIMENTO_AGUARDANDO_LIBERACAO';
    v_casos := v_casos || jsonb_build_object('caso', '5 · volumes divergentes param o movimento para o supervisor', 'ok', v_ok,
                 'resposta', CASE WHEN v_ok THEN NULL ELSE r END);
    IF NOT v_ok THEN v_falhas := v_falhas + 1; END IF;
    UPDATE public.movimento_entrada SET status = 'EM_CONFERENCIA' WHERE id = v_mov;

    -- 6 · movimento armazenado não aceita conferência
    r := qa._rc(v_conf_auth, format('SELECT public.rpc_coletor_recebimento_iniciar(%L::uuid)', v_arm));
    v_ok := r->>'codigo' = 'STATUS_NAO_PERMITE_CONFERENCIA' AND r->>'mensagem' LIKE '%armazenado%';
    v_casos := v_casos || jsonb_build_object('caso', '6 · ARMAZENADO: STATUS_NAO_PERMITE_CONFERENCIA', 'ok', v_ok, 'mensagem', r->>'mensagem');
    IF NOT v_ok THEN v_falhas := v_falhas + 1; END IF;

    -- 7 · resumo bate com a view antiga (quantidade e execuções)
    r := qa._rc(v_conf_auth, format('SELECT public.rpc_coletor_recebimento_resumo(%L::uuid)', v_mov));
    SELECT coalesce(sum(quantidade_executada), 0) INTO v_qtd_view FROM public.vw_movimento_entrada_conferencia_detalhe WHERE movimento_id = v_mov;
    v_ok := (r->>'sucesso')::boolean AND (r->'dados'->'totais'->>'unidades')::numeric = v_qtd_view
            AND jsonb_array_length(r->'dados'->'itens') = (SELECT count(*) FROM public.vw_movimento_entrada_conferencia_detalhe WHERE movimento_id = v_mov)
            AND (jsonb_array_length(r->'dados'->'grupos') = 0
                 OR (r->'dados'->'grupos'->-1->>'codigo_hu') IS NULL
                 OR NOT EXISTS (SELECT 1 FROM jsonb_array_elements(r->'dados'->'grupos') g WHERE g->>'codigo_hu' IS NULL));
    v_casos := v_casos || jsonb_build_object('caso', '7 · resumo: itens e unidades iguais à view, Sem HU no fim', 'ok', v_ok,
                 'totais', r->'dados'->'totais', 'unidades_view', v_qtd_view);
    IF NOT v_ok THEN v_falhas := v_falhas + 1; END IF;

    -- 8 · sem permissão: as três RPCs recusam sem gravar
    DELETE FROM public.usuario_perfil WHERE usuario_id = v_out_id;
    r  := qa._rc(v_out_auth, format('SELECT public.rpc_coletor_recebimento_iniciar(%L::uuid)', v_mov));
    r2 := qa._rc(v_out_auth, format('SELECT public.rpc_coletor_recebimento_resumo(%L::uuid)', v_mov));
    v_ok := r->>'codigo' = 'SEM_PERMISSAO' AND r2->>'codigo' = 'SEM_PERMISSAO';
    r := qa._rc(v_out_auth, format('SELECT public.rpc_coletor_recebimento_confirmar_volumes(%L::uuid, 3)', v_mov));
    v_ok := v_ok AND r->>'codigo' = 'SEM_PERMISSAO';
    v_casos := v_casos || jsonb_build_object('caso', '8 · sem coletor.recebimento: SEM_PERMISSAO', 'ok', v_ok);
    IF NOT v_ok THEN v_falhas := v_falhas + 1; END IF;

    -- 9 · outro tenant não enxerga: o movimento passa a ser de outro tenant e some para o operador
    IF v_outro_tenant IS NOT NULL THEN
      UPDATE public.movimento_entrada SET tenant_id = v_outro_tenant WHERE id = v_arm;
      r  := qa._rc(v_conf_auth, format('SELECT public.rpc_coletor_recebimento_resumo(%L::uuid)', v_arm));
      r2 := qa._rc(v_conf_auth, format('SELECT public.rpc_coletor_recebimento_confirmar_volumes(%L::uuid, 1)', v_arm));
      v_ok := r->>'codigo' = 'MOVIMENTO_NAO_ENCONTRADO' AND r2->>'codigo' = 'MOVIMENTO_NAO_ENCONTRADO';
      v_casos := v_casos || jsonb_build_object('caso', '9 · movimento de outro tenant: MOVIMENTO_NAO_ENCONTRADO', 'ok', v_ok,
                   'resposta', CASE WHEN v_ok THEN NULL ELSE jsonb_build_array(r, r2) END);
      IF NOT v_ok THEN v_falhas := v_falhas + 1; END IF;
    END IF;

    -- 10 · anon não executa e a função de contexto não é exposta
    v_ok := NOT has_function_privilege('anon', 'public.rpc_coletor_recebimento_iniciar(uuid)', 'EXECUTE')
        AND NOT has_function_privilege('anon', 'public.rpc_coletor_recebimento_confirmar_volumes(uuid, numeric, uuid)', 'EXECUTE')
        AND NOT has_function_privilege('authenticated', 'public._fn_recebimento_coletor_contexto()', 'EXECUTE')
        AND has_function_privilege('authenticated', 'public.rpc_coletor_recebimento_resumo(uuid)', 'EXECUTE');
    v_casos := v_casos || jsonb_build_object('caso', '10 · grants: anon fora, contexto interno', 'ok', v_ok);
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
