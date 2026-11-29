-- =====================================================================
-- 2026-11-30 · Inventário geral por endereço (6/6) · Permissão "Encerrar contagem"
--
-- Decisão 3 do plano: botão "Encerrar contagem do inventário" no coletor leva o
-- inventário para "Em apuração". Permissão nova Inventário · Encerrar contagem
-- (web.atividades.inventario.encerrar_contagem, EXECUTE), dada aos perfis que
-- já têm Inventário · Supervisão. Perfis com acesso total recebem pelo gatilho
-- trg_permissao_conceder_acesso_total. Tenant sem o módulo cai na regra antiga
-- (Inventário · Alterar), como as outras ações do inventário.
-- Reversão: supabase/deploy/inventario_geral_enderecos/99_reversao.sql
-- =====================================================================

CREATE OR REPLACE FUNCTION public.fn_seed_permissao_inventario_encerrar_contagem(p_tenant_id uuid)
RETURNS integer LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public' AS $function$
DECLARE v_pai record; v_mod_id uuid; v_perm_id uuid;
BEGIN
  IF p_tenant_id IS NULL THEN RAISE EXCEPTION 'tenant_id obrigatório'; END IF;
  SELECT id, menu_grupo, ambiente INTO v_pai
    FROM public.modulo WHERE tenant_id = p_tenant_id AND codigo = 'web.atividades.inventario';
  IF NOT FOUND THEN RETURN 0; END IF;

  INSERT INTO public.modulo (tenant_id, codigo, descricao, ambiente, ativo, menu_grupo)
  VALUES (p_tenant_id, 'web.atividades.inventario.encerrar_contagem', 'Inventário · Encerrar contagem', v_pai.ambiente, true,
          coalesce(v_pai.menu_grupo, 'operacao'))
  ON CONFLICT (tenant_id, codigo) DO NOTHING;
  SELECT id INTO v_mod_id FROM public.modulo
   WHERE tenant_id = p_tenant_id AND codigo = 'web.atividades.inventario.encerrar_contagem';

  INSERT INTO public.permissao (tenant_id, modulo_id, acao, descricao)
  VALUES (p_tenant_id, v_mod_id, 'EXECUTE',
          'Inventário · Encerrar contagem - EXECUTE (leva o inventário por endereço para Em apuração)')
  ON CONFLICT (tenant_id, modulo_id, acao) DO NOTHING
  RETURNING id INTO v_perm_id;
  IF v_perm_id IS NULL THEN RETURN 0; END IF;

  INSERT INTO public.perfil_permissao (tenant_id, perfil_id, permissao_id)
  SELECT DISTINCT p_tenant_id, pp.perfil_id, v_perm_id
    FROM public.perfil_permissao pp
    JOIN public.permissao pe ON pe.id = pp.permissao_id
    JOIN public.modulo m ON m.id = pe.modulo_id
   WHERE pp.tenant_id = p_tenant_id
     AND ((m.codigo = 'web.atividades.inventario.supervisao' AND pe.acao = 'EXECUTE')
          OR (m.codigo = 'web.atividades.inventario' AND pe.acao = 'UPDATE'
              AND NOT EXISTS (SELECT 1 FROM public.modulo ms
                               WHERE ms.tenant_id = p_tenant_id AND ms.codigo = 'web.atividades.inventario.supervisao')))
  ON CONFLICT (tenant_id, perfil_id, permissao_id) DO NOTHING;
  RETURN 1;
END $function$;
REVOKE ALL ON FUNCTION public.fn_seed_permissao_inventario_encerrar_contagem(uuid) FROM PUBLIC, anon, authenticated;

SELECT public.fn_seed_permissao_inventario_encerrar_contagem(t.tenant_id)
  FROM (SELECT DISTINCT tenant_id FROM public.modulo WHERE codigo = 'web.atividades.inventario') t;
