-- Bateria: montagem da HU pelo padrão do pallet. SÓ QA (nunca vai para produção).
-- Produtos do corelogitrack: 5050328 (lastro 5, camada 10, caixa 8 un., 2,3 kg → 50 cx / 400 un. / 920 kg),
-- 101010 (6 × 10, caixa 12 → 720 un.) e 3200711 (sem padrão). Cria uma HU Aberta, põe itens e chama a RPC como o
-- usuário Izaias (role authenticated). Desfaz tudo no fim.
--   SELECT qa.fn_teste_hu_montagem();
CREATE OR REPLACE FUNCTION qa.fn_teste_hu_montagem()
RETURNS jsonb
LANGUAGE plpgsql
SET search_path TO 'public'
AS $function$
DECLARE
  v_casos jsonb := '[]'::jsonb; v_falhas int := 0; v_ok boolean; r jsonb; d jsonb;
  v_tenant uuid; v_auth uuid := '7c937c97-e340-4598-a676-62f31f359a42'; v_usuario uuid;
  v_hu uuid; v_base uuid; p1 uuid; p2 uuid; p3 uuid; v_item uuid; v_ev int;
BEGIN
  BEGIN
    SELECT id INTO v_tenant FROM public.tenant WHERE slug = 'corelogitrack';
    SELECT id INTO v_usuario FROM public.usuario WHERE auth_user_id = v_auth AND tenant_id = v_tenant;
    SELECT id INTO p1 FROM public.produto WHERE tenant_id = v_tenant AND sku = '5050328';
    SELECT id INTO p2 FROM public.produto WHERE tenant_id = v_tenant AND sku = '101010';
    SELECT id INTO p3 FROM public.produto WHERE tenant_id = v_tenant AND sku = '3200711';
    SELECT id INTO v_base FROM public.hu WHERE tenant_id = v_tenant AND codigo_hu = 'HU-000000113';
    IF v_usuario IS NULL OR p1 IS NULL OR p2 IS NULL OR p3 IS NULL OR v_base IS NULL THEN
      RAISE EXCEPTION 'Massa do QA incompleta (produtos 5050328, 101010, 3200711 e HU-000000113).';
    END IF;
    INSERT INTO public.hu SELECT (jsonb_populate_record(NULL::public.hu, to_jsonb(h) || jsonb_build_object(
      'id', gen_random_uuid(), 'codigo_hu', 'QA-HU-MONTAGEM', 'status', 'ABERTA', 'endereco_id', NULL,
      'fechada_em', NULL, 'encerrada_em', NULL, 'ativo', true))).* FROM public.hu h WHERE h.id = v_base RETURNING id INTO v_hu;

    -- 1 · sem HU: só o padrão do produto (para a conversão)
    r := qa._rc(v_auth, format('SELECT public.rpc_coletor_hu_montagem(NULL, %L::uuid)', p1)); d := r->'dados';
    v_ok := (r->>'sucesso')::boolean AND (d->'produto'->>'tem_padrao')::boolean
        AND (d->'produto'->>'cx_por_pallet')::int = 50 AND (d->'produto'->>'un_por_pallet')::numeric = 400
        AND (d->'produto'->>'un_por_caixa')::numeric = 8 AND d->'hu' = 'null'::jsonb AND d->'ocupacao' = 'null'::jsonb;
    v_casos := v_casos || jsonb_build_object('caso', '1 · sem HU: 5050328 = 50 cx / 400 un.', 'ok', v_ok, 'produto', d->'produto');
    IF NOT v_ok THEN v_falhas := v_falhas + 1; END IF;

    -- 2 · HU com 136 un.: 17 cx = 3 camadas + 2 cx, cabe 264, 34%, 312,8 de 920 kg
    INSERT INTO public.hu_item (tenant_id, hu_id, produto_id, quantidade, lote, data_validade, data_fabricacao)
    VALUES (v_tenant, v_hu, p1, 136, '', '1900-01-01', '1900-01-01') RETURNING id INTO v_item;
    r := qa._rc(v_auth, format('SELECT public.rpc_coletor_hu_montagem(%L::uuid, %L::uuid)', v_hu, p1)); d := r->'dados';
    v_ok := (d->'na_hu'->>'caixas')::int = 17 AND (d->'na_hu'->>'camadas_completas')::int = 3
        AND (d->'na_hu'->>'caixas_na_camada')::int = 2 AND (d->'na_hu'->>'ainda_cabe_un')::numeric = 264
        AND (d->'ocupacao'->>'fracao')::numeric = 0.34 AND NOT (d->'ocupacao'->>'mista')::boolean
        AND (d->'peso'->>'estimado_kg')::numeric = 312.8 AND (d->'peso'->>'pallet_kg')::numeric = 920;
    v_casos := v_casos || jsonb_build_object('caso', '2 · 136 un.: 3 camadas + 2 cx, cabe 264 un., 34%', 'ok', v_ok, 'dados', d);
    IF NOT v_ok THEN v_falhas := v_falhas + 1; END IF;

    -- 3 · produto sem padrão: não compara
    r := qa._rc(v_auth, format('SELECT public.rpc_coletor_hu_montagem(%L::uuid, %L::uuid)', v_hu, p3)); d := r->'dados';
    v_ok := NOT (d->'produto'->>'tem_padrao')::boolean AND d->'na_hu'->'ainda_cabe_un' = 'null'::jsonb
        AND (d->'ocupacao'->>'mista')::boolean;
    v_casos := v_casos || jsonb_build_object('caso', '3 · 3200711 sem padrão: sem "ainda cabe"', 'ok', v_ok);
    IF NOT v_ok THEN v_falhas := v_falhas + 1; END IF;

    -- 4 · pallet misto: + 360 un. do 101010 (metade de 720) = 34% + 50% = 84%, sem evento
    INSERT INTO public.hu_item (tenant_id, hu_id, produto_id, quantidade, lote, data_validade, data_fabricacao)
    VALUES (v_tenant, v_hu, p2, 360, '', '1900-01-01', '1900-01-01');
    r := qa._rc(v_auth, format('SELECT public.rpc_coletor_hu_montagem(%L::uuid, %L::uuid)', v_hu, p1)); d := r->'dados';
    SELECT count(*) INTO v_ev FROM public.hu_evento WHERE hu_id = v_hu AND evento = 'ACIMA_DO_PALLET';
    v_ok := (d->'ocupacao'->>'fracao')::numeric = 0.84 AND (d->'ocupacao'->>'mista')::boolean AND v_ev = 0;
    v_casos := v_casos || jsonb_build_object('caso', '4 · misto 84%: sem evento', 'ok', v_ok, 'ocupacao', d->'ocupacao');
    IF NOT v_ok THEN v_falhas := v_falhas + 1; END IF;

    -- 5 · passar do pallet grava ACIMA_DO_PALLET (+100 un. do 5050328 → 59% + 50% = 109%, 36 un. acima)
    UPDATE public.hu_item SET quantidade = 236 WHERE id = v_item;
    SELECT count(*) INTO v_ev FROM public.hu_evento WHERE hu_id = v_hu AND evento = 'ACIMA_DO_PALLET'
       AND (dados->>'excesso_un')::numeric = 36 AND (dados->>'excesso_cx')::numeric = 4.5 AND (dados->>'adicionado_un')::numeric = 100;
    v_ok := v_ev = 1;
    v_casos := v_casos || jsonb_build_object('caso', '5 · 109%: evento com 36 un. (4,5 cx) acima', 'ok', v_ok);
    IF NOT v_ok THEN v_falhas := v_falhas + 1; END IF;

    -- 6 · tirar quantidade não gera evento; HU Fechada também não
    UPDATE public.hu_item SET quantidade = 200 WHERE id = v_item;
    UPDATE public.hu SET status = 'FECHADA' WHERE id = v_hu;
    UPDATE public.hu_item SET quantidade = 300 WHERE id = v_item;
    SELECT count(*) INTO v_ev FROM public.hu_evento WHERE hu_id = v_hu AND evento = 'ACIMA_DO_PALLET';
    v_ok := v_ev = 1;
    v_casos := v_casos || jsonb_build_object('caso', '6 · retirada e HU Fechada: nenhum evento novo', 'ok', v_ok);
    IF NOT v_ok THEN v_falhas := v_falhas + 1; END IF;

    -- 7 · HU e produto inexistentes; login desconhecido
    r := qa._rc(v_auth, format('SELECT public.rpc_coletor_hu_montagem(%L::uuid, %L::uuid)', gen_random_uuid(), p1));
    v_ok := r->>'codigo' = 'NAO_ENCONTRADO';
    r := qa._rc(v_auth, format('SELECT public.rpc_coletor_hu_montagem(NULL, %L::uuid)', gen_random_uuid()));
    v_ok := v_ok AND r->>'codigo' = 'PRODUTO_NAO_ENCONTRADO';
    r := qa._rc(gen_random_uuid(), format('SELECT public.rpc_coletor_hu_montagem(NULL, %L::uuid)', p1));
    v_ok := v_ok AND NOT COALESCE((r->>'sucesso')::boolean, false);
    v_casos := v_casos || jsonb_build_object('caso', '7 · HU/produto inexistente e login desconhecido recusados', 'ok', v_ok);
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
