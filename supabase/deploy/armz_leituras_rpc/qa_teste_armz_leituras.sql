-- Bateria: leituras da armazenagem pelo banco (plano de 11/12/2026). SÓ QA (nunca vai para produção).
-- Usa a tarefa de armazenagem aberta mais recente do corelogitrack e o usuário de acesso total (Izaias),
-- chama como role authenticated (qa._rc) e desfaz tudo no fim.
--   SELECT qa.fn_teste_armz_leituras();
CREATE OR REPLACE FUNCTION qa.fn_teste_armz_leituras()
RETURNS jsonb
LANGUAGE plpgsql
SET search_path TO 'public'
AS $function$
DECLARE
  v_casos jsonb := '[]'::jsonb; v_falhas int := 0; v_ok boolean; r jsonb;
  v_tenant uuid; v_auth uuid := '7c937c97-e340-4598-a676-62f31f359a42'; v_outro_auth uuid := gen_random_uuid();
  v_tarefa uuid; v_produto uuid; v_empresa uuid; v_armazem uuid; v_mov uuid;
  v_end uuid; v_end_cod numeric; v_end_tipo text; v_end2 uuid; v_end2_cod numeric; v_doc2 uuid; v_op uuid := gen_random_uuid();
  c_ler text := 'SELECT public.rpc_coletor_armz_ler_endereco(%L, %L::uuid, %L, %L::uuid)';
BEGIN
  BEGIN
    SELECT id INTO v_tenant FROM public.tenant WHERE slug = 'corelogitrack';
    SELECT ta.id, ta.produto_id, ta.empresa_id, ta.armazem_id, mei.movimento_entrada_id
      INTO v_tarefa, v_produto, v_empresa, v_armazem, v_mov
      FROM public.tarefa ta
      JOIN public.tipo_tarefa tt ON tt.id = ta.tipo_tarefa_id AND tt.codigo = 'ENTR-ARMZ'
      JOIN public.movimento_entrada_item mei ON mei.id = ta.id_documento_origem
     WHERE ta.tenant_id = v_tenant AND ta.status IN ('CRIADA', 'ATRIBUIDA')
     ORDER BY ta.criado_em DESC LIMIT 1;
    SELECT e.id, e.codigo_endereco, e.tipo_endereco::text INTO v_end, v_end_cod, v_end_tipo
      FROM public.endereco e
     WHERE e.armazem_id = v_armazem AND e.ativo AND e.situacao IN ('LIVRE', 'OCUPADO') AND e.codigo_endereco IS NOT NULL
     ORDER BY e.codigo_endereco LIMIT 1;
    SELECT e.id, e.codigo_endereco INTO v_end2, v_end2_cod
      FROM public.endereco e
     WHERE e.armazem_id = v_armazem AND e.id <> v_end AND e.codigo_endereco IS NOT NULL
     ORDER BY e.codigo_endereco DESC LIMIT 1;
    IF v_tarefa IS NULL OR v_end IS NULL OR v_end2 IS NULL THEN
      RAISE EXCEPTION 'Massa do QA incompleta (tarefa ENTR-ARMZ aberta e dois endereços no armazém).';
    END IF;

    -- 1 · destino traz EANs, movimento e as NFs da tarefa
    r := qa._rc(v_auth, format('SELECT public.rpc_coletor_armazenagem_destino(%L::uuid, %L::uuid, %L::uuid, %L::uuid, %L::uuid, NULL)',
                               v_tenant, v_empresa, v_armazem, v_produto, v_tarefa));
    v_ok := (r->>'sucesso')::boolean AND jsonb_typeof(r->'produto'->'eans') = 'array'
        AND (r->'tarefa'->>'movimento_entrada_id')::uuid = v_mov
        AND jsonb_array_length(r->'tarefa'->'documentos') = (SELECT count(*) FROM public.movimento_entrada_documento WHERE movimento_entrada_id = v_mov)
        AND jsonb_array_length(r->'pickings') >= 0 AND r->'recomendacao' ? 'destino';
    v_casos := v_casos || jsonb_build_object('caso', '1 · destino com EANs, movimento e NFs', 'ok', v_ok,
                 'eans', r->'produto'->'eans', 'documentos', r->'tarefa'->'documentos');
    IF NOT v_ok THEN v_falhas := v_falhas + 1; END IF;

    -- 2 · endereço do armazém: OK, e aviso quando o tipo é o contrário do escolhido
    r := qa._rc(v_auth, format(c_ler, v_end_cod::text, v_tarefa, v_end_tipo, NULL));
    v_ok := r->>'codigo' = 'OK' AND (r->'dados'->'endereco'->>'id')::uuid = v_end AND r->'dados'->>'aviso' IS NULL;
    r := qa._rc(v_auth, format(c_ler, v_end_cod::text, v_tarefa, CASE v_end_tipo WHEN 'PICKING' THEN 'PULMAO' ELSE 'PICKING' END, NULL));
    v_ok := v_ok AND r->>'codigo' = 'OK' AND r->'dados'->>'aviso' = 'TIPO_DIFERENTE';
    v_casos := v_casos || jsonb_build_object('caso', '2 · endereço do armazém OK; tipo contrário avisa', 'ok', v_ok, 'resposta', r);
    IF NOT v_ok THEN v_falhas := v_falhas + 1; END IF;

    -- 3 · código que não existe e código com letras
    r := qa._rc(v_auth, format(c_ler, '999999999', v_tarefa, NULL, NULL));
    v_ok := r->>'codigo' = 'ENDERECO_NAO_ENCONTRADO' AND NOT (r->>'sucesso')::boolean;
    r := qa._rc(v_auth, format(c_ler, 'R01-P02', v_tarefa, NULL, NULL));
    v_ok := v_ok AND r->>'codigo' = 'ENDERECO_NAO_ENCONTRADO';
    v_casos := v_casos || jsonb_build_object('caso', '3 · endereço inexistente recusado', 'ok', v_ok);
    IF NOT v_ok THEN v_falhas := v_falhas + 1; END IF;

    -- 4 · endereço de outro armazém recusado na leitura
    BEGIN
      UPDATE public.endereco SET armazem_id = (SELECT a.id FROM public.armazem a WHERE a.tenant_id = v_tenant AND a.id <> v_armazem LIMIT 1) WHERE id = v_end2;
      r := qa._rc(v_auth, format(c_ler, v_end2_cod::text, v_tarefa, NULL, NULL));
      v_ok := r->>'codigo' = 'ENDERECO_OUTRO_ARMAZEM' AND NOT (r->>'sucesso')::boolean;
      v_casos := v_casos || jsonb_build_object('caso', '4 · endereço de outro armazém recusado', 'ok', v_ok, 'resposta', r);
      IF NOT v_ok THEN v_falhas := v_falhas + 1; END IF;
      RAISE EXCEPTION 'QA_SUB';
    EXCEPTION WHEN others THEN IF SQLERRM <> 'QA_SUB' THEN RAISE; END IF;
    END;

    -- 5 · endereço bloqueado e endereço de cancelamento
    BEGIN
      UPDATE public.endereco SET situacao = 'BLOQUEADO' WHERE id = v_end2;
      r := qa._rc(v_auth, format(c_ler, v_end2_cod::text, v_tarefa, NULL, NULL));
      v_ok := r->>'codigo' = 'ENDERECO_BLOQUEADO' AND r->>'mensagem' LIKE '%bloqueado%';
      r := qa._rc(v_auth, format(c_ler, v_end_cod::text, v_tarefa, NULL, v_end));
      v_ok := v_ok AND r->>'codigo' = 'DESTINO_IGUAL_ORIGEM';
      v_casos := v_casos || jsonb_build_object('caso', '5 · bloqueado e endereço de cancelamento recusados', 'ok', v_ok, 'resposta', r);
      IF NOT v_ok THEN v_falhas := v_falhas + 1; END IF;
      RAISE EXCEPTION 'QA_SUB';
    EXCEPTION WHEN others THEN IF SQLERRM <> 'QA_SUB' THEN RAISE; END IF;
    END;

    -- 6 · cancelamento na 2ª NF do movimento é visto (antes só a 1ª era vigiada)
    BEGIN
      r := qa._rc(v_auth, format('SELECT public.rpc_coletor_armz_documento_cancelado(%L::uuid)', v_tarefa));
      v_ok := (r->>'sucesso')::boolean AND NOT (r->'dados'->>'cancelado')::boolean;
      SELECT de.id INTO v_doc2 FROM public.documento_entrada de
       WHERE de.tenant_id = v_tenant
         AND NOT EXISTS (SELECT 1 FROM public.movimento_entrada_documento med WHERE med.documento_entrada_id = de.id AND med.movimento_entrada_id = v_mov)
       ORDER BY de.created_at DESC LIMIT 1;
      INSERT INTO public.movimento_entrada_documento (id, movimento_entrada_id, documento_entrada_id, tenant_id)
      VALUES (gen_random_uuid(), v_mov, v_doc2, v_tenant);
      UPDATE public.documento_entrada SET status = 9, cancelamento_motivo = 'QA: NF cancelada', cancelamento_origem = 'ERP' WHERE id = v_doc2;
      r := qa._rc(v_auth, format('SELECT public.rpc_coletor_armz_documento_cancelado(%L::uuid)', v_tarefa));
      v_ok := v_ok AND (r->'dados'->>'cancelado')::boolean AND (r->'dados'->>'documento_entrada_id')::uuid = v_doc2
          AND r->'dados'->>'motivo' = 'QA: NF cancelada';
      r := qa._rc(v_auth, format('SELECT public.rpc_coletor_armazenagem_destino(%L::uuid, %L::uuid, %L::uuid, %L::uuid, %L::uuid, NULL)',
                                 v_tenant, v_empresa, v_armazem, v_produto, v_tarefa));
      v_ok := v_ok AND EXISTS (SELECT 1 FROM jsonb_array_elements(r->'tarefa'->'documentos') d WHERE (d->>'id')::uuid = v_doc2 AND (d->>'cancelado')::boolean);
      v_casos := v_casos || jsonb_build_object('caso', '6 · cancelamento na 2ª NF aparece no aviso e no destino', 'ok', v_ok);
      IF NOT v_ok THEN v_falhas := v_falhas + 1; END IF;
      RAISE EXCEPTION 'QA_SUB';
    EXCEPTION WHEN others THEN IF SQLERRM <> 'QA_SUB' THEN RAISE; END IF;
    END;

    -- 7 · registro da sugestão grava (antes nunca gravava) e não duplica com a mesma operação
    r := qa._rc(v_auth, format('SELECT public.rpc_coletor_armz_registrar_sugestao(%L::uuid, %L::uuid, %L::uuid, NULL, %L, 10, NULL, %L::uuid)',
                               v_tarefa, v_end, v_end2, 'PICKING', v_op));
    v_ok := r->>'codigo' = 'OK';
    r := qa._rc(v_auth, format('SELECT public.rpc_coletor_armz_registrar_sugestao(%L::uuid, %L::uuid, %L::uuid, NULL, %L, 10, NULL, %L::uuid)',
                               v_tarefa, v_end, v_end2, 'PICKING', v_op));
    v_ok := v_ok AND r->>'codigo' = 'JA_REGISTRADO'
        AND (SELECT count(*) FROM public.log_sugestao_armazenagem WHERE operacao_id = v_op) = 1
        AND (SELECT NOT aceita AND tipo_sugestao::text = 'RECOMENDACAO_DESTINO' AND tarefa_id = v_tarefa
               FROM public.log_sugestao_armazenagem WHERE operacao_id = v_op);
    r := qa._rc(v_auth, format('SELECT public.rpc_coletor_armz_registrar_sugestao(%L::uuid, %L::uuid, NULL, NULL, NULL, 5, NULL, NULL)', v_tarefa, v_end));
    v_ok := v_ok AND r->>'codigo' = 'OK'
        AND (SELECT motivo_sugestao = 'SEM_RECOMENDACAO' AND aceita IS NULL FROM public.log_sugestao_armazenagem WHERE id = (r->'dados'->>'id')::uuid);
    v_casos := v_casos || jsonb_build_object('caso', '7 · sugestão grava, sem duplicar, motivo vazio aceito', 'ok', v_ok, 'resposta', r);
    IF NOT v_ok THEN v_falhas := v_falhas + 1; END IF;

    -- 8 · sem permissão de armazenagem: recusa
    BEGIN
      DELETE FROM public.perfil_permissao pp USING public.permissao p, public.modulo m
       WHERE pp.permissao_id = p.id AND p.modulo_id = m.id AND m.tenant_id = v_tenant AND m.codigo = 'coletor.armazenagem';
      r := qa._rc(v_auth, format(c_ler, v_end_cod::text, v_tarefa, NULL, NULL));
      v_ok := r->>'codigo' = 'SEM_PERMISSAO';
      r := qa._rc(v_auth, format('SELECT public.rpc_coletor_armz_registrar_sugestao(%L::uuid, %L::uuid)', v_tarefa, v_end));
      v_ok := v_ok AND r->>'codigo' = 'SEM_PERMISSAO';
      v_casos := v_casos || jsonb_build_object('caso', '8 · sem permissão recusa', 'ok', v_ok, 'resposta', r);
      IF NOT v_ok THEN v_falhas := v_falhas + 1; END IF;
      RAISE EXCEPTION 'QA_SUB';
    EXCEPTION WHEN others THEN IF SQLERRM <> 'QA_SUB' THEN RAISE; END IF;
    END;

    -- 9 · usuário de outro tenant não lê endereço nem cancelamento desta tarefa
    BEGIN
      UPDATE public.usuario SET auth_user_id = v_outro_auth
       WHERE id = (SELECT u.id FROM public.usuario u JOIN public.tenant t ON t.id = u.tenant_id
                    WHERE t.slug = 'qa-lms-alfa' AND u.ativo ORDER BY u.id LIMIT 1);
      r := qa._rc(v_outro_auth, format(c_ler, v_end_cod::text, v_tarefa, NULL, NULL));
      v_ok := NOT coalesce((r->>'sucesso')::boolean, false);
      r := qa._rc(v_outro_auth, format('SELECT public.rpc_coletor_armz_documento_cancelado(%L::uuid)', v_tarefa));
      v_ok := v_ok AND NOT coalesce((r->>'sucesso')::boolean, false);
      v_casos := v_casos || jsonb_build_object('caso', '9 · outro tenant não enxerga', 'ok', v_ok, 'resposta', r);
      IF NOT v_ok THEN v_falhas := v_falhas + 1; END IF;
      RAISE EXCEPTION 'QA_SUB';
    EXCEPTION WHEN others THEN IF SQLERRM <> 'QA_SUB' THEN RAISE; END IF;
    END;

    RAISE EXCEPTION 'QA_DESFAZER';
  EXCEPTION WHEN others THEN
    IF SQLERRM <> 'QA_DESFAZER' THEN
      v_casos := v_casos || jsonb_build_object('caso', 'erro inesperado', 'ok', false, 'erro', SQLERRM);
      v_falhas := v_falhas + 1;
    END IF;
  END;
  RETURN jsonb_build_object('ok', v_falhas = 0, 'falhas', v_falhas, 'casos', v_casos);
END $function$;
