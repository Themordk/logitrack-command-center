-- Abastecimento de picking com HU · parte 8: resumo das necessidades para o painel (revisão de usabilidade, 11/12/2026).
-- O painel deixa de listar os pickings um a um. Mostra só:
--   prontos          = pickings no mínimo ou abaixo que a geração consegue atender (têm origem no pulmão)
--   sem_saldo_pulmao = pickings que precisam, mas não há saldo no pulmão (decisão de compras/reposição, não do abastecimento)
--   por_regra        = pickings barrados por regra do picking, em que o supervisor pode agir (lote, validade, outro produto,
--                      bloqueado, inativo, sem capacidade), agrupados por motivo
-- Mesma sugestão da geração (_fn_abast_sugerir, tipo CORRETIVO), então os números batem com o que "Gerar" vai criar.

CREATE OR REPLACE FUNCTION public.rpc_abastecimento_necessidades(p_armazem_id uuid)
RETURNS jsonb
LANGUAGE plpgsql
STABLE SECURITY DEFINER
SET search_path TO 'public'
AS $function$
DECLARE v_ctx jsonb; v_tenant uuid; v_empresa uuid; v_r jsonb;
BEGIN
  v_ctx := public._fn_abast_contexto(ARRAY['web.atividades.abastecimento:READ']);
  IF NOT (v_ctx->>'sucesso')::boolean THEN RETURN v_ctx; END IF;
  v_tenant := (v_ctx->>'tenant_id')::uuid;
  v_empresa := public._fn_abast_armazem(v_tenant, p_armazem_id);
  IF v_empresa IS NULL THEN
    RETURN jsonb_build_object('sucesso', false, 'codigo', 'ARMAZEM_NAO_ENCONTRADO', 'mensagem', 'Armazém não encontrado.');
  END IF;

  WITH s AS (SELECT * FROM public._fn_abast_sugerir(v_tenant, v_empresa, p_armazem_id, 'CORRETIVO')),
  pk AS (
    SELECT s.picking_endereco_id, s.produto_id,
           bool_or(NOT s.sem_origem) AS com_origem,
           (array_agg(s.motivo ORDER BY s.ordem) FILTER (WHERE s.sem_origem))[1] AS motivo
      FROM s GROUP BY 1, 2),
  cls AS (
    SELECT pk.*, CASE WHEN pk.com_origem THEN 'PRONTO'
                      WHEN COALESCE(pk.motivo, '') LIKE 'Sem saldo no pulmão%' THEN 'SEM_SALDO'
                      ELSE 'REGRA' END AS classe
      FROM pk)
  SELECT jsonb_build_object(
    'prontos', count(*) FILTER (WHERE classe = 'PRONTO'),
    'sem_saldo_pulmao', count(*) FILTER (WHERE classe = 'SEM_SALDO'),
    'por_regra', COALESCE((SELECT jsonb_agg(jsonb_build_object('motivo', m.motivo, 'pickings', m.n) ORDER BY m.n DESC, m.motivo)
                             FROM (SELECT COALESCE(c2.motivo, 'Sem origem') AS motivo, count(*) AS n FROM cls c2
                                    WHERE c2.classe = 'REGRA' GROUP BY 1) m), '[]'::jsonb))
    INTO v_r
    FROM cls;

  RETURN jsonb_build_object('sucesso', true, 'dados', v_r);
END $function$;
REVOKE ALL ON FUNCTION public.rpc_abastecimento_necessidades(uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.rpc_abastecimento_necessidades(uuid) TO authenticated;
