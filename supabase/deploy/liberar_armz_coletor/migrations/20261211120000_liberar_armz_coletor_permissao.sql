-- Liberar armazenagem pelo coletor no fim da conferência (plano auxiliar de 11/12/2026) · parte 1: permissão.
-- Módulo novo do coletor coletor.recebimento.liberar-armazenagem (EXECUTE). Ninguém recebe ao ser criada:
-- só os perfis de acesso total, pelo gatilho trg_permissao_conceder_acesso_total. O supervisor liga por perfil
-- em Perfis de Acesso › Coletor › Entrada.

CREATE OR REPLACE FUNCTION public.fn_seed_permissoes_coletor_acoes(p_tenant_id uuid)
RETURNS integer
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public'
AS $function$
DECLARE
  v_mod    record;
  v_mod_id uuid;
  v_cnt    integer := 0;
BEGIN
  IF p_tenant_id IS NULL THEN RAISE EXCEPTION 'tenant_id obrigatório'; END IF;

  FOR v_mod IN
    SELECT * FROM (VALUES
      ('coletor.recebimento.liberar-armazenagem', 'Recebimento - Liberar armazenagem no fim da conferência')
    ) AS m(codigo, descricao)
  LOOP
    INSERT INTO public.modulo (tenant_id, codigo, descricao, ambiente, ativo)
    VALUES (p_tenant_id, v_mod.codigo, v_mod.descricao, 'COLETOR'::enum_ambiente_modulo, true)
    ON CONFLICT (tenant_id, codigo) DO NOTHING;

    SELECT id INTO v_mod_id FROM public.modulo WHERE tenant_id = p_tenant_id AND codigo = v_mod.codigo;

    -- Sem perfil_permissao: a permissão nasce desligada (acesso total recebe pelo gatilho da tabela permissao)
    INSERT INTO public.permissao (tenant_id, modulo_id, acao, descricao)
    VALUES (p_tenant_id, v_mod_id, 'EXECUTE', v_mod.descricao || ' - EXECUTE')
    ON CONFLICT (tenant_id, modulo_id, acao) DO NOTHING;
    v_cnt := v_cnt + 1;
  END LOOP;
  RETURN v_cnt;
END;
$function$;

REVOKE ALL ON FUNCTION public.fn_seed_permissoes_coletor_acoes(uuid) FROM PUBLIC, anon, authenticated;

-- Tenants que já existem
SELECT public.fn_seed_permissoes_coletor_acoes(t.id) FROM public.tenant t;

-- Tenants novos: o provisionamento chama o seed logo depois das permissões por ação da Operação
DO $$
DECLARE
  v_def  text := pg_get_functiondef('public.fn_provisionar_tenant_completo(uuid)'::regprocedure);
  v_alvo text := 'PERFORM public.fn_seed_permissoes_acoes_operacao(p_tenant_id);';
BEGIN
  IF position('fn_seed_permissoes_coletor_acoes' IN v_def) > 0 THEN
    RETURN; -- já aplicado
  END IF;
  IF position(v_alvo IN v_def) = 0 THEN
    RAISE EXCEPTION 'fn_provisionar_tenant_completo mudou: linha do seed das ações da Operação não encontrada.';
  END IF;
  EXECUTE replace(v_def, v_alvo,
    v_alvo || E'\n  PERFORM public.fn_seed_permissoes_coletor_acoes(p_tenant_id); -- liberar armazenagem pelo coletor');
END $$;
