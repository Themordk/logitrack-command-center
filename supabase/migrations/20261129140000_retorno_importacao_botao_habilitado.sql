-- =============================================================================
-- Botão "Importar do ERP" só fica ativo quando há como importar (29/11/2026)
--
-- integracao_retorno_importacao_disponivel ganha:
--   importacao_padrao  a empresa tem conexão ativa com um ERP que a importação padrão
--                      (Edge Function sync-entidade) atende nesta tela — hoje só o Omie
--   habilitado         fluxos_ativos >= 1 OU importacao_padrao
--   motivo             null | 'SEM_FLUXO' (texto da tela em importacaoFluxo.ts)
-- Dois fluxos ativos continuam habilitando o botão: o diálogo avisa para deixar um só.
-- A importação padrão do Omie não muda (decisão do dono, 29/11): sem fluxo, ela segue.
-- Reversão: supabase/rollback/20261129_retorno_importacao_botao_habilitado_reverter.sql
-- =============================================================================

ALTER TABLE integracao.retorno_importacao_recurso
  ADD COLUMN IF NOT EXISTS importacao_padrao text[] NOT NULL DEFAULT '{}';
COMMENT ON COLUMN integracao.retorno_importacao_recurso.importacao_padrao IS
  'ERPs (erp_provedor_id) com importação padrão (sync-entidade) nesta tela. Sem fluxo ativo, o botão fica ativo só para empresas conectadas a um deles.';

UPDATE integracao.retorno_importacao_recurso
SET importacao_padrao = '{omie}'
WHERE evento IN ('importar.produto', 'importar.parceiro', 'importar.grupo_produto',
                 'importar.documento_entrada', 'importar.documento_saida')
  AND importacao_padrao = '{}';

CREATE OR REPLACE FUNCTION public.integracao_retorno_importacao_disponivel(p_tenant_id uuid, p_empresa_id uuid, p_evento text DEFAULT NULL::text)
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO 'public', 'integracao'
AS $function$
DECLARE
  v_erps text[];
BEGIN
  IF p_tenant_id IS NULL OR p_empresa_id IS NULL THEN
    RAISE EXCEPTION 'RETORNO_PARAMETROS: tenant_id e empresa_id são obrigatórios' USING ERRCODE = '22023';
  END IF;
  IF auth.uid() IS NULL THEN
    RAISE EXCEPTION 'RETORNO_NAO_AUTENTICADO' USING ERRCODE = '42501';
  END IF;
  IF NOT EXISTS (SELECT 1 FROM empresa e WHERE e.id = p_empresa_id AND e.tenant_id = p_tenant_id) THEN
    RAISE EXCEPTION 'RETORNO_EMPRESA_INVALIDA' USING ERRCODE = '42501';
  END IF;
  IF NOT is_platform_support(auth.uid()) AND p_tenant_id IS DISTINCT FROM get_current_tenant() THEN
    RAISE EXCEPTION 'RETORNO_ACESSO_NEGADO' USING ERRCODE = '42501';
  END IF;

  -- ERPs conectados e ativos da empresa (mesma condição de integracao_get_credenciais).
  SELECT coalesce(array_agg(DISTINCT c.erp_provedor_id), '{}') INTO v_erps
  FROM integracao.erp_conexao c
  WHERE c.tenant_id = p_tenant_id AND c.empresa_id = p_empresa_id AND c.ativo;

  RETURN (
    SELECT coalesce(jsonb_agg(jsonb_build_object(
             'evento', r.evento, 'entidade', r.entidade_wms, 'tela', r.tela,
             'fluxos_ativos', coalesce(x.qt, 0),
             'disponivel', coalesce(x.qt, 0) = 1,
             'fluxo_id', CASE WHEN x.qt = 1 THEN x.fluxo_id END,
             'fluxo_nome', CASE WHEN x.qt = 1 THEN x.fluxo_nome END,
             'tem_confirmacao', CASE WHEN x.qt = 1 THEN x.tem_confirmacao ELSE false END,
             'importacao_padrao', r.importacao_padrao && v_erps,
             'habilitado', coalesce(x.qt, 0) >= 1 OR r.importacao_padrao && v_erps,
             'motivo', CASE WHEN coalesce(x.qt, 0) >= 1 OR r.importacao_padrao && v_erps THEN NULL ELSE 'SEM_FLUXO' END
           ) ORDER BY r.ordem), '[]'::jsonb)
    FROM integracao.retorno_importacao_recurso r
    LEFT JOIN LATERAL (
      SELECT count(*) AS qt, (array_agg(f.id))[1] AS fluxo_id, (array_agg(f.nome))[1] AS fluxo_nome,
             bool_or(EXISTS (SELECT 1 FROM jsonb_array_elements(coalesce(f.definicao_publicada->'nos', '[]'::jsonb)) n
                             WHERE n->>'tipo' = 'logica.confirmar_usuario')) AS tem_confirmacao
      FROM integracao.retorno_fluxo f
      WHERE f.tenant_id = p_tenant_id AND f.empresa_id = p_empresa_id AND f.evento = r.evento
        AND f.ativo AND f.versao_publicada IS NOT NULL AND f.arquivado_em IS NULL
    ) x ON true
    WHERE p_evento IS NULL OR r.evento = p_evento);
END;
$function$;
