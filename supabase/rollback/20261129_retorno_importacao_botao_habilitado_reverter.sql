-- Reverte 20261129140000_retorno_importacao_botao_habilitado.sql: volta a disponibilidade de 26/11 (sem habilitado/importacao_padrao).
-- O frontend trata habilitado ausente como ativo só com fluxo; publique o frontend anterior junto.
BEGIN;

CREATE OR REPLACE FUNCTION public.integracao_retorno_importacao_disponivel(p_tenant_id uuid, p_empresa_id uuid, p_evento text DEFAULT NULL)
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO 'public', 'integracao'
AS $function$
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

  RETURN (
    SELECT coalesce(jsonb_agg(jsonb_build_object(
             'evento', r.evento, 'entidade', r.entidade_wms, 'tela', r.tela,
             'fluxos_ativos', coalesce(x.qt, 0),
             'disponivel', coalesce(x.qt, 0) = 1,
             'fluxo_id', CASE WHEN x.qt = 1 THEN x.fluxo_id END,
             'fluxo_nome', CASE WHEN x.qt = 1 THEN x.fluxo_nome END,
             'tem_confirmacao', CASE WHEN x.qt = 1 THEN x.tem_confirmacao ELSE false END) ORDER BY r.ordem), '[]'::jsonb)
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

ALTER TABLE integracao.retorno_importacao_recurso DROP COLUMN IF EXISTS importacao_padrao;
COMMIT;
