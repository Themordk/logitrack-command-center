-- =====================================================================
-- 2026-11-30 · Inventário · dados dos cards da lista do coletor
--
--   rpc_coletor_inventario_cards(p_inventario_ids)  uma chamada para a lista inteira:
--     tipo de execução (Atualização / Auditoria), descrição, data planejada, escopo
--     (produto, endereço, grupo, subgrupo ou zona), critério do rotativo, modalidade de apuração e
--     o andamento: por tarefa (itens contados e pendentes por contagem) ou, no inventário
--     por endereço, endereços concluídos / para recontar / em contagem / com o supervisor.
--   Contagem às cegas: nada aqui devolve saldo do sistema.
--   A lista continua vindo de v_inventario_iniciar (quais inventários aparecem); esta RPC
--   só enriquece, no tenant da sessão, e substitui a consulta separada do critério.
-- Permissão: coletor.inventario:EXECUTE.
-- Reversão: supabase/deploy/inventario_geral_enderecos/99_reversao.sql
-- =====================================================================

CREATE OR REPLACE FUNCTION public.rpc_coletor_inventario_cards(p_inventario_ids uuid[])
RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path TO 'public' AS $function$
DECLARE v_ctx jsonb; v_tenant uuid; v_lista jsonb;
BEGIN
  v_ctx := public._fn_inventario_contexto(ARRAY['coletor.inventario:EXECUTE']);
  IF NOT (v_ctx->>'sucesso')::boolean THEN RETURN v_ctx; END IF;
  v_tenant := (v_ctx->>'tenant_id')::uuid;
  IF coalesce(cardinality(p_inventario_ids), 0) = 0 THEN
    RETURN jsonb_build_object('sucesso', true, 'codigo', 'OK', 'dados', '[]'::jsonb);
  END IF;
  IF cardinality(p_inventario_ids) > 200 THEN
    RETURN jsonb_build_object('sucesso', false, 'codigo', 'LISTA_GRANDE', 'mensagem', 'Peça no máximo 200 inventários por vez.');
  END IF;

  WITH inv AS (
    SELECT i.* FROM public.inventario i
     WHERE i.tenant_id = v_tenant AND i.id = ANY (p_inventario_ids)
  ), tar AS (
    SELECT t.id_documento_origem AS inventario_id,
           count(*) AS total,
           count(*) FILTER (WHERE t.status = 'CONCLUIDA') AS concluidos,
           count(*) FILTER (WHERE t.status = 'DIVERGENTE') AS divergentes,
           count(*) FILTER (WHERE t.status IN ('CRIADA', 'ATRIBUIDA', 'EM_ANDAMENTO', 'PAUSADA')
                              AND coalesce(t.contagem_inventario::integer, 1) <= 1) AS pendentes_1,
           count(*) FILTER (WHERE t.status IN ('CRIADA', 'ATRIBUIDA', 'EM_ANDAMENTO', 'PAUSADA')
                              AND t.contagem_inventario::integer = 2) AS pendentes_2,
           count(*) FILTER (WHERE t.status IN ('CRIADA', 'ATRIBUIDA', 'EM_ANDAMENTO', 'PAUSADA')
                              AND t.contagem_inventario::integer >= 3) AS pendentes_3
      FROM public.tarefa t
     WHERE t.tenant_id = v_tenant AND t.tipo_documento_origem = 'INVENTARIO'
       AND t.id_documento_origem = ANY (p_inventario_ids) AND t.status <> 'CANCELADA'
     GROUP BY t.id_documento_origem
  )
  SELECT coalesce(jsonb_agg(jsonb_build_object(
           'id', inv.id,
           'tipo_execucao', inv.tipo_execucao,
           'descricao', nullif(btrim(coalesce(inv.descricao, '')), ''),
           'data_planejada', inv.data_planejada,
           'criterio_selecao', inv.criterio_selecao,
           'curva', inv.curva,
           'modalidade_apuracao', inv.modalidade_apuracao,
           'escopo', CASE inv.tipo_inventario::text
                       WHEN 'ENDERECO' THEN (SELECT public._fn_inv_end_rotulo(inv.endereco_id) WHERE inv.endereco_id IS NOT NULL)
                       WHEN 'ZONA' THEN (SELECT z.descricao FROM public.zona_atividade z WHERE z.id = inv.zona_atividade_id)
                       WHEN 'GERAL' THEN NULL
                       WHEN 'ROTATIVO' THEN NULL
                       ELSE public._fn_inv_escopo_json(inv.id)->>'rotulo'
                     END,
           'enderecos_sugeridos', CASE WHEN inv.modalidade_apuracao IS NOT NULL AND inv.tipo_inventario <> 'GERAL'
                                       THEN (SELECT count(*) FROM public._fn_inv_end_sugeridos(v_tenant, inv.id)) END,
           'itens_total', coalesce(tar.total, 0),
           'itens_concluidos', coalesce(tar.concluidos, 0),
           'itens_divergentes', coalesce(tar.divergentes, 0),
           'pendentes_1', coalesce(tar.pendentes_1, 0),
           'pendentes_2', coalesce(tar.pendentes_2, 0),
           'pendentes_3', coalesce(tar.pendentes_3, 0),
           'enderecos', CASE WHEN inv.modalidade_apuracao IS NOT NULL THEN (
               SELECT jsonb_build_object(
                        'concluidos', count(*) FILTER (WHERE s.situacao = 'CONCLUIDO'),
                        'para_recontar', count(*) FILTER (WHERE s.situacao = 'AGUARDANDO_RECONTAGEM'),
                        'em_contagem', count(*) FILTER (WHERE s.situacao = 'ABERTO'),
                        'com_supervisor', count(*) FILTER (WHERE s.situacao = 'EM_APURACAO'))
                 FROM public._fn_inv_end_enderecos(v_tenant, inv.id) s) END)
           ORDER BY inv.numero_inventario), '[]'::jsonb)
    INTO v_lista
    FROM inv LEFT JOIN tar ON tar.inventario_id = inv.id;

  RETURN jsonb_build_object('sucesso', true, 'codigo', 'OK', 'dados', v_lista);
END $function$;

REVOKE ALL ON FUNCTION public.rpc_coletor_inventario_cards(uuid[]) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.rpc_coletor_inventario_cards(uuid[]) TO authenticated, service_role;
