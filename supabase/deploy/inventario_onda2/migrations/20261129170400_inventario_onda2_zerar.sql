-- =====================================================================
-- 2026-11-29 · Inventário · Onda 2 (5/6) · Zerar não contados no servidor (ponto 9)
--
-- Antes: "Zerar não contados" rodava no navegador, 10 itens por vez, sem motivo
-- nem permissão própria; uma queda no meio deixava metade zerada.
-- Agora: rpc_inventario_zerar_nao_contados faz tudo numa chamada, tudo ou nada.
--   • permissão Inventário · Supervisão; motivo obrigatório;
--   • só com o inventário em contagem (EM_CONTAGEM ou AGUARDANDO_RECONTAGEM);
--   • 1ª contagem: itens ainda não contados; 2ª: itens à espera da recontagem;
--   • filtros opcionais de SKU e endereço (os mesmos da tela de itens);
--   • cada item passa pela regra normal (fn_inventario_registrar_contagem com 0);
--     se um recusar, nada é gravado (ZERAR_RECUSADO, com o item);
--   • registra ZERADOS_EM_LOTE no histórico (motivo, filtros, quantos convergiram).
-- Reversão: supabase/deploy/inventario_onda2/99_reversao.sql
-- =====================================================================

CREATE OR REPLACE FUNCTION public.rpc_inventario_zerar_nao_contados(
  p_inventario_id uuid, p_contagem integer, p_motivo text,
  p_sku text DEFAULT NULL, p_rua integer DEFAULT NULL, p_predio integer DEFAULT NULL,
  p_nivel integer DEFAULT NULL, p_apto integer DEFAULT NULL)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public' AS $function$
DECLARE
  c_limite constant integer := 5000;
  v_ctx jsonb; v_tenant uuid; v_usuario uuid; v_inv record; r record;
  v_motivo text := btrim(coalesce(p_motivo, '')); v_sku text := nullif(btrim(coalesce(p_sku, '')), '');
  v_ids uuid[]; v_total integer; v_ok integer := 0; v_ret jsonb; v_falha jsonb;
  v_convergiram integer; v_recontagem integer; v_divergentes integer; v_finalizou boolean;
BEGIN
  v_ctx := public._fn_inventario_contexto_acao('supervisao');
  IF NOT (v_ctx->>'sucesso')::boolean THEN RETURN v_ctx; END IF;
  v_tenant := (v_ctx->>'tenant_id')::uuid;
  v_usuario := (v_ctx->>'usuario_id')::uuid;

  SELECT * INTO v_inv FROM public.inventario WHERE id = p_inventario_id AND tenant_id = v_tenant FOR UPDATE;
  IF NOT FOUND THEN
    RETURN jsonb_build_object('sucesso', false, 'codigo', 'INVENTARIO_NAO_ENCONTRADO', 'mensagem', 'Inventário não encontrado.');
  END IF;
  IF v_inv.status NOT IN ('EM_CONTAGEM', 'AGUARDANDO_RECONTAGEM') THEN
    RETURN jsonb_build_object('sucesso', false, 'codigo', 'INVENTARIO_STATUS_INVALIDO',
      'mensagem', format('Só dá para zerar itens com o inventário em contagem. Status atual: %s.', v_inv.status));
  END IF;
  IF p_contagem IS NULL OR p_contagem NOT IN (1, 2) THEN
    RETURN jsonb_build_object('sucesso', false, 'codigo', 'CONTAGEM_INVALIDA', 'mensagem', 'Escolha a 1ª ou a 2ª contagem.');
  END IF;
  IF length(v_motivo) < 5 THEN
    RETURN jsonb_build_object('sucesso', false, 'codigo', 'MOTIVO_OBRIGATORIO',
      'mensagem', 'Descreva por que os itens vão com zero (mínimo de 5 caracteres).');
  END IF;

  SELECT array_agg(t.id ORDER BY e.descricao, p.sku), count(*)
    INTO v_ids, v_total
    FROM public.tarefa t
    LEFT JOIN public.endereco e ON e.id = t.id_local_origem
    LEFT JOIN public.produto p ON p.id = t.produto_id
   WHERE t.tenant_id = v_tenant AND t.id_documento_origem = p_inventario_id
     AND t.tipo_documento_origem = 'INVENTARIO'
     AND CASE p_contagem
           WHEN 1 THEN t.status IN ('CRIADA', 'ATRIBUIDA') AND coalesce(t.contagem_inventario, 1) = 1
           ELSE t.status = 'EM_ANDAMENTO' AND t.contagem_inventario = 2 END
     AND (v_sku IS NULL OR p.sku ILIKE '%' || v_sku || '%')
     AND (p_rua IS NULL OR e.rua = p_rua)
     AND (p_predio IS NULL OR e.predio = p_predio)
     AND (p_nivel IS NULL OR e.nivel = p_nivel)
     AND (p_apto IS NULL OR e.apto = p_apto);

  IF coalesce(v_total, 0) = 0 THEN
    RETURN jsonb_build_object('sucesso', false, 'codigo', 'NADA_PARA_ZERAR',
      'mensagem', format('Nenhum item sem contagem na %sª contagem com esses filtros.', p_contagem));
  END IF;
  IF v_total > c_limite THEN
    RETURN jsonb_build_object('sucesso', false, 'codigo', 'LIMITE_EXCEDIDO',
      'mensagem', format('São %s itens; o limite por vez é %s. Use os filtros de rua ou SKU para dividir.', v_total, c_limite),
      'dados', jsonb_build_object('itens', v_total, 'limite', c_limite));
  END IF;

  BEGIN
    FOR r IN SELECT t.id, t.id_local_origem, p.sku, coalesce(e.descricao, e.codigo_endereco::text) AS endereco
               FROM unnest(v_ids) WITH ORDINALITY AS u(id, ord)
               JOIN public.tarefa t ON t.id = u.id
               LEFT JOIN public.endereco e ON e.id = t.id_local_origem
               LEFT JOIN public.produto p ON p.id = t.produto_id
              ORDER BY u.ord LOOP
      v_ret := public.fn_inventario_registrar_contagem(v_tenant, r.id, v_usuario, p_contagem, 0, r.id_local_origem)::jsonb;
      IF NOT coalesce((v_ret->>'sucesso')::boolean, false) THEN
        v_falha := jsonb_build_object('tarefa_id', r.id, 'sku', r.sku, 'endereco', r.endereco,
                                      'codigo', v_ret->>'codigo', 'mensagem', v_ret->>'mensagem');
        RAISE EXCEPTION 'ZERAR_RECUSADO';
      END IF;
      v_ok := v_ok + 1;
    END LOOP;
  EXCEPTION WHEN raise_exception THEN
    IF SQLERRM = 'ZERAR_RECUSADO' THEN
      RETURN jsonb_build_object('sucesso', false, 'codigo', 'ZERAR_RECUSADO',
        'mensagem', format('Nada foi gravado. O SKU %s em %s recusou o zero: %s', coalesce(v_falha->>'sku', '—'),
                           coalesce(v_falha->>'endereco', '—'), coalesce(v_falha->>'mensagem', v_falha->>'codigo')),
        'dados', v_falha);
    END IF;
    RAISE;
  END;

  SELECT count(*) FILTER (WHERE t.status = 'CONCLUIDA'),
         count(*) FILTER (WHERE t.status = 'EM_ANDAMENTO'),
         count(*) FILTER (WHERE t.status = 'DIVERGENTE')
    INTO v_convergiram, v_recontagem, v_divergentes
    FROM public.tarefa t WHERE t.id = ANY (v_ids);

  INSERT INTO public.inventario_evento (tenant_id, inventario_id, evento, usuario_id, motivo, dados)
  VALUES (v_tenant, p_inventario_id, 'ZERADOS_EM_LOTE', v_usuario, v_motivo,
          jsonb_build_object('contagem', p_contagem, 'itens', v_ok, 'convergiram', v_convergiram,
                             'em_recontagem', v_recontagem, 'divergentes', v_divergentes,
                             'filtros', jsonb_strip_nulls(jsonb_build_object('sku', v_sku, 'rua', p_rua, 'predio', p_predio,
                                                                             'nivel', p_nivel, 'apto', p_apto))));

  SELECT status = 'FINALIZADO' INTO v_finalizou FROM public.inventario WHERE id = p_inventario_id;

  RETURN jsonb_build_object('sucesso', true, 'codigo', 'ZERADOS_EM_LOTE',
    'mensagem', format('%s item(ns) registrados com 0 na %sª contagem: %s fecharam, %s vão para recontagem.',
                       v_ok, p_contagem, v_convergiram, v_recontagem + v_divergentes),
    'dados', jsonb_build_object('itens', v_ok, 'convergiram', v_convergiram, 'em_recontagem', v_recontagem,
                                'divergentes', v_divergentes, 'inventario_finalizado', coalesce(v_finalizou, false)));
END $function$;

REVOKE ALL ON FUNCTION public.rpc_inventario_zerar_nao_contados(uuid, integer, text, text, integer, integer, integer, integer) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.rpc_inventario_zerar_nao_contados(uuid, integer, text, text, integer, integer, integer, integer) TO authenticated, service_role;
