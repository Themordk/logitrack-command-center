-- 20261201175000_rpc_busca_produto_trigram
-- v1 (2026-12-01): RPCs de busca de produto (SKU/descrição/referência) e por EAN que usam os
-- índices trigram.
-- Problema: a busca era feita direto na tabela via PostgREST. Com RLS, o ILIKE (operador não
-- "leakproof") não pode usar índice antes do filtro de tenant: o banco varria todos os produtos do
-- tenant (53 mil no Tiaotruck) a cada tecla. Média de 827 ms (SKU/descrição) e 525 ms (EAN).
-- Estas RPCs são SECURITY DEFINER e filtram o tenant explicitamente por get_current_tenant() (JWT),
-- então o planejador usa os índices trigram: 501 ms -> ~25 ms medidos na mesma consulta.
-- Termo mínimo de 3 caracteres (abaixo disso o trigram não ajuda). Sem mudança de permissão:
-- a política atual de produto é só isolamento por tenant, e estas RPCs mantêm exatamente isso.
-- Plano de performance de processamento, Fase 1, item 5. Requer troca da chamada no frontend.
-- Reversão: supabase/rollback/20261201_rpc_busca_produto_trigram_reverter.sql

CREATE OR REPLACE FUNCTION public.rpc_buscar_produto(
  p_empresa_id      uuid,
  p_termo           text,
  p_somente_ativos  boolean DEFAULT true,
  p_limite          integer DEFAULT 20,
  p_offset          integer DEFAULT 0
)
RETURNS TABLE (id uuid, sku text, descricao text, referencia text, url_imagem text)
LANGUAGE plpgsql
STABLE
SECURITY DEFINER  -- o RLS não protege função definer: tenant filtrado explicitamente abaixo
SET search_path = public
AS $$
DECLARE
  v_tenant uuid := public.get_current_tenant();
  v_termo  text := btrim(coalesce(p_termo, ''));
  v_padrao text;
BEGIN
  IF v_tenant IS NULL THEN
    RAISE EXCEPTION USING ERRCODE = 'P0001', MESSAGE = jsonb_build_object(
      'codigo', 'SESSAO_SEM_TENANT', 'mensagem', 'Sessão sem empresa válida. Entre novamente.')::text;
  END IF;
  IF char_length(v_termo) < 3 THEN
    RAISE EXCEPTION USING ERRCODE = 'P0001', MESSAGE = jsonb_build_object(
      'codigo', 'TERMO_CURTO', 'mensagem', 'Digite ao menos 3 caracteres para buscar.')::text;
  END IF;

  -- termo literal: escapa curingas do LIKE
  v_padrao := '%' || replace(replace(replace(v_termo, '\', '\\'), '%', '\%'), '_', '\_') || '%';

  -- SQL dinâmico: plano feito com o termo real (custom plan), para o planejador escolher o trigram
  RETURN QUERY EXECUTE
    'SELECT p.id, p.sku, p.descricao, p.referencia, p.url_imagem
       FROM public.produto p
      WHERE p.tenant_id = $1
        AND p.empresa_id = $2
        AND ($3 = false OR p.ativo = true)
        AND (p.sku ILIKE $4 OR p.descricao ILIKE $4 OR p.referencia ILIKE $4)
      ORDER BY p.descricao
      LIMIT $5 OFFSET $6'
  USING v_tenant, p_empresa_id, coalesce(p_somente_ativos, true), v_padrao,
        least(greatest(coalesce(p_limite, 20), 1), 100), greatest(coalesce(p_offset, 0), 0);
END;
$$;

CREATE OR REPLACE FUNCTION public.rpc_buscar_produto_por_ean(
  p_termo      text,
  p_empresa_id uuid    DEFAULT NULL,
  p_limite     integer DEFAULT 20
)
RETURNS TABLE (produto_id uuid, ean text, sku text, descricao text, referencia text,
               url_imagem text, empresa_id uuid, ativo boolean)
LANGUAGE plpgsql
STABLE
SECURITY DEFINER  -- o RLS não protege função definer: tenant filtrado explicitamente abaixo
SET search_path = public
AS $$
DECLARE
  v_tenant uuid := public.get_current_tenant();
  v_termo  text := btrim(coalesce(p_termo, ''));
  v_padrao text;
BEGIN
  IF v_tenant IS NULL THEN
    RAISE EXCEPTION USING ERRCODE = 'P0001', MESSAGE = jsonb_build_object(
      'codigo', 'SESSAO_SEM_TENANT', 'mensagem', 'Sessão sem empresa válida. Entre novamente.')::text;
  END IF;
  IF char_length(v_termo) < 3 THEN
    RAISE EXCEPTION USING ERRCODE = 'P0001', MESSAGE = jsonb_build_object(
      'codigo', 'TERMO_CURTO', 'mensagem', 'Digite ao menos 3 caracteres para buscar.')::text;
  END IF;

  v_padrao := '%' || replace(replace(replace(v_termo, '\', '\\'), '%', '\%'), '_', '\_') || '%';

  RETURN QUERY EXECUTE
    'SELECT pe.produto_id, pe.ean, p.sku, p.descricao, p.referencia, p.url_imagem, p.empresa_id, p.ativo
       FROM public.produto_embalagem pe
       JOIN public.produto p ON p.id = pe.produto_id AND p.tenant_id = pe.tenant_id
      WHERE pe.tenant_id = $1
        AND ($2::uuid IS NULL OR p.empresa_id = $2)
        AND pe.ean ILIKE $3
      LIMIT $4'
  USING v_tenant, p_empresa_id, v_padrao, least(greatest(coalesce(p_limite, 20), 1), 100);
END;
$$;

REVOKE ALL ON FUNCTION public.rpc_buscar_produto(uuid, text, boolean, integer, integer) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.rpc_buscar_produto(uuid, text, boolean, integer, integer) TO authenticated, service_role;
REVOKE ALL ON FUNCTION public.rpc_buscar_produto_por_ean(text, uuid, integer) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.rpc_buscar_produto_por_ean(text, uuid, integer) TO authenticated, service_role;
