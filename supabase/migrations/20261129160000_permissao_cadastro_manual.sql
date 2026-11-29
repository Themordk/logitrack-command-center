-- 29/11/2026 · Permissão "Cadastro manual" nas telas de cadastro e documentos
--
-- Cria, para cada tela com botão de cadastro manual (Novo produto, Novo parceiro,
-- Novo documento…), um submódulo <modulo>.cadastro-manual com a ação EXECUTE.
-- Nenhum perfil recebe a permissão (fica desmarcada por padrão): o botão some da tela
-- até o administrador marcar em Perfis de Acesso. Perfis com acesso total recebem pelo
-- gatilho trg_permissao_conceder_acesso_total, como toda permissão nova.
-- A permissão só controla o botão; gravação continua decidida por RLS/RPC do cadastro.
--
-- Tenants novos: fn_provisionar_tenant_completo passa a chamar o seed logo após o do corte.
-- Reversão: supabase/rollback/20261129_permissao_cadastro_manual_reverter.sql

CREATE OR REPLACE FUNCTION public.fn_seed_permissoes_cadastro_manual(p_tenant_id uuid)
RETURNS integer
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public'
AS $function$
DECLARE
  v_mod    record;
  v_pai    record;
  v_mod_id uuid;
  v_cnt    integer := 0;
BEGIN
  IF p_tenant_id IS NULL THEN RAISE EXCEPTION 'tenant_id obrigatório'; END IF;

  FOR v_mod IN
    SELECT * FROM (VALUES
      ('web.dados-mestres.produtos',      'Produtos · Cadastro manual'),
      ('web.dados-mestres.parceiros',     'Parceiros · Cadastro manual'),
      ('web.dados-mestres.grupos',        'Grupos de produtos · Cadastro manual'),
      ('web.dados-mestres.subgrupos',     'Subgrupos · Cadastro manual'),
      ('web.dados-mestres.rotas',         'Rotas · Cadastro manual'),
      ('web.dados-mestres.tipos-entrada', 'Tipos de entrada · Cadastro manual'),
      ('web.dados-mestres.tipos-saida',   'Tipos de saída · Cadastro manual'),
      ('web.atividades.entradas',         'Documentos de entrada · Cadastro manual'),
      ('web.atividades.saidas',           'Documentos de saída · Cadastro manual')
    ) AS m(pai, descricao)
  LOOP
    -- Só cria o submódulo quando a tela existe no tenant (herda grupo de menu e ambiente).
    SELECT id, menu_grupo, ambiente INTO v_pai
      FROM public.modulo
     WHERE tenant_id = p_tenant_id AND codigo = v_mod.pai;
    IF NOT FOUND THEN CONTINUE; END IF;

    INSERT INTO public.modulo (tenant_id, codigo, descricao, ambiente, ativo, menu_grupo)
    VALUES (p_tenant_id, v_mod.pai || '.cadastro-manual', v_mod.descricao, v_pai.ambiente, true,
            coalesce(v_pai.menu_grupo,
                     CASE WHEN v_mod.pai LIKE 'web.atividades.%' THEN 'operacao' ELSE 'cadastros' END))
    ON CONFLICT (tenant_id, codigo) DO NOTHING;

    SELECT id INTO v_mod_id FROM public.modulo
     WHERE tenant_id = p_tenant_id AND codigo = v_mod.pai || '.cadastro-manual';

    -- Sem perfil_permissao: desmarcada por padrão.
    INSERT INTO public.permissao (tenant_id, modulo_id, acao, descricao)
    VALUES (p_tenant_id, v_mod_id, 'EXECUTE', v_mod.descricao || ' - EXECUTE')
    ON CONFLICT (tenant_id, modulo_id, acao) DO NOTHING;

    v_cnt := v_cnt + 1;
  END LOOP;
  RETURN v_cnt;
END;
$function$;

REVOKE ALL ON FUNCTION public.fn_seed_permissoes_cadastro_manual(uuid) FROM public, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.fn_seed_permissoes_cadastro_manual(uuid) TO service_role;

-- Tenants existentes
DO $$
DECLARE v_t uuid;
BEGIN
  FOR v_t IN SELECT id FROM public.tenant LOOP
    PERFORM public.fn_seed_permissoes_cadastro_manual(v_t);
  END LOOP;
END $$;

-- Tenants novos: acrescenta a chamada no provisionamento, logo após o seed do corte.
-- Edita a definição atual (em vez de reescrever a função inteira) para não perder
-- diferenças entre ambientes; falha se a linha de referência não existir.
DO $$
DECLARE
  v_def  text := pg_get_functiondef('public.fn_provisionar_tenant_completo(uuid)'::regprocedure);
  v_ref  text := 'PERFORM public.fn_seed_permissoes_corte(p_tenant_id);';
BEGIN
  IF position('fn_seed_permissoes_cadastro_manual' IN v_def) > 0 THEN RETURN; END IF;
  IF position(v_ref IN v_def) = 0 THEN
    RAISE EXCEPTION 'fn_provisionar_tenant_completo sem a chamada de fn_seed_permissoes_corte; ajuste a migration';
  END IF;
  v_def := replace(v_def, v_ref,
    v_ref || E'\n  PERFORM public.fn_seed_permissoes_cadastro_manual(p_tenant_id); -- botões de cadastro manual');
  EXECUTE v_def;
END $$;
