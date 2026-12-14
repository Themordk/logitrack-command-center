-- Bateria: HUs abertas encerradas ao finalizar a conferência. SÓ QA (nunca vai para produção).
-- Usa o movimento 331 do corelogitrack (HU-000000112 Aberta com item, deixada assim no teste de 09/12/2026)
-- e cria uma HU vazia para o mesmo movimento. Finaliza como o conferente (role authenticated) e desfaz tudo.
--   SELECT qa.fn_teste_recebimento_encerrar_hus();
CREATE OR REPLACE FUNCTION qa.fn_teste_recebimento_encerrar_hus()
RETURNS jsonb
LANGUAGE plpgsql
SET search_path TO 'public'
AS $function$
DECLARE
  v_casos jsonb := '[]'::jsonb; v_falhas int := 0; v_ok boolean; r jsonb;
  v_tenant uuid; v_mov uuid; v_auth uuid; v_usuario uuid; v_cheia uuid; v_vazia uuid; v_outra uuid;
BEGIN
  BEGIN
    SELECT id INTO v_tenant FROM public.tenant WHERE slug = 'corelogitrack';
    SELECT me.id, me.conferencia_iniciada_por INTO v_mov, v_usuario FROM public.movimento_entrada me
     WHERE me.tenant_id = v_tenant AND me.numero_movimento = 331;
    SELECT auth_user_id INTO v_auth FROM public.usuario WHERE id = v_usuario;
    SELECT h.id INTO v_cheia FROM public.hu h
     WHERE h.movimento_entrada_id = v_mov AND h.status = 'ABERTA' AND EXISTS (SELECT 1 FROM public.hu_item i WHERE i.hu_id = h.id)
     LIMIT 1;
    IF v_mov IS NULL OR v_auth IS NULL OR v_cheia IS NULL THEN
      RAISE EXCEPTION 'Massa do QA incompleta (movimento 331 com HU Aberta com item).';
    END IF;
    -- HU vazia do movimento e HU vazia sem movimento (essa não pode ser tocada)
    INSERT INTO public.hu (tenant_id, codigo_hu, tipo_hu, tamanho, empresa_id, armazem_id, movimento_entrada_id, status, disponibilidade, ativo)
    SELECT tenant_id, 'QA-HU-VAZIA', tipo_hu, tamanho, empresa_id, armazem_id, v_mov, 'ABERTA', disponibilidade, true
      FROM public.hu WHERE id = v_cheia RETURNING id INTO v_vazia;
    INSERT INTO public.hu (tenant_id, codigo_hu, tipo_hu, tamanho, empresa_id, armazem_id, movimento_entrada_id, status, disponibilidade, ativo)
    SELECT tenant_id, 'QA-HU-OUTRA', tipo_hu, tamanho, empresa_id, armazem_id, NULL, 'ABERTA', disponibilidade, true
      FROM public.hu WHERE id = v_cheia RETURNING id INTO v_outra;

    -- 1 · o resumo avisa o que a finalização vai fazer
    r := qa._rc(v_auth, format('SELECT public.rpc_coletor_recebimento_resumo(%L::uuid)', v_mov));
    v_ok := (r->'dados'->'hus_abertas'->>'com_itens')::int = 1 AND (r->'dados'->'hus_abertas'->>'vazias')::int = 1;
    v_casos := v_casos || jsonb_build_object('caso', '1 · resumo: 1 HU com itens e 1 vazia a encerrar', 'ok', v_ok, 'hus_abertas', r->'dados'->'hus_abertas');
    IF NOT v_ok THEN v_falhas := v_falhas + 1; END IF;

    -- 2 · finalizar fecha a HU com itens e descarta a vazia, com evento e motivo
    r := qa._rc(v_auth, format('SELECT public.finalizar_conferencia_entrada_movimento(%L::uuid, %L::uuid, %L::uuid)', v_tenant, v_mov, v_usuario));
    v_ok := (r->>'sucesso')::boolean
        AND (SELECT status::text FROM public.hu WHERE id = v_cheia) = 'FECHADA'
        AND (SELECT fechada_em IS NOT NULL FROM public.hu WHERE id = v_cheia)
        AND (SELECT status::text FROM public.hu WHERE id = v_vazia) = 'DESCARTADA'
        AND (SELECT NOT ativo FROM public.hu WHERE id = v_vazia)
        AND EXISTS (SELECT 1 FROM public.hu_evento e WHERE e.hu_id = v_cheia AND e.evento = 'FECHADA' AND e.dados->>'origem' = 'FINALIZAR_CONFERENCIA' AND e.usuario_id = v_usuario)
        AND EXISTS (SELECT 1 FROM public.hu_evento e WHERE e.hu_id = v_vazia AND e.evento = 'DESCARTADA' AND e.observacao LIKE 'Gerada e não usada%');
    v_casos := v_casos || jsonb_build_object('caso', '2 · finalizar fecha a HU com itens e descarta a vazia', 'ok', v_ok,
                 'resposta', CASE WHEN v_ok THEN NULL ELSE r END);
    IF NOT v_ok THEN v_falhas := v_falhas + 1; END IF;

    -- 3 · HU de fora do movimento não é tocada e o resumo fica sem pendência
    r := qa._rc(v_auth, format('SELECT public.rpc_coletor_recebimento_resumo(%L::uuid)', v_mov));
    v_ok := (SELECT status::text FROM public.hu WHERE id = v_outra) = 'ABERTA'
        AND (r->'dados'->'hus_abertas'->>'com_itens')::int = 0 AND (r->'dados'->'hus_abertas'->>'vazias')::int = 0;
    v_casos := v_casos || jsonb_build_object('caso', '3 · HU de outro recebimento intacta; nada pendente', 'ok', v_ok);
    IF NOT v_ok THEN v_falhas := v_falhas + 1; END IF;

    -- 4 · finalizar de novo (recontagem) não dá erro com as HUs já encerradas
    r := qa._rc(v_auth, format('SELECT public.finalizar_conferencia_entrada_movimento(%L::uuid, %L::uuid, %L::uuid)', v_tenant, v_mov, v_usuario));
    v_ok := (r->>'sucesso')::boolean AND (SELECT count(*) FROM public.hu_evento e WHERE e.hu_id = v_cheia AND e.evento = 'FECHADA') = 1;
    v_casos := v_casos || jsonb_build_object('caso', '4 · finalizar de novo não repete o fechamento', 'ok', v_ok);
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
