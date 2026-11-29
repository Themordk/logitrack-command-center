-- Reverte 20261129160000_permissao_cadastro_manual.sql
-- Remove os submódulos <modulo>.cadastro-manual (e concessões), tira a chamada do
-- provisionamento e apaga o seed. Depois disso o frontend volta a não esconder o botão
-- apenas se o código também for revertido (sem a permissão, can() devolve false).

DO $$
DECLARE
  v_def text := pg_get_functiondef('public.fn_provisionar_tenant_completo(uuid)'::regprocedure);
BEGIN
  v_def := replace(v_def,
    E'\n  PERFORM public.fn_seed_permissoes_cadastro_manual(p_tenant_id); -- botões de cadastro manual', '');
  EXECUTE v_def;
END $$;

DELETE FROM public.perfil_permissao pp
 USING public.permissao p, public.modulo m
 WHERE pp.permissao_id = p.id AND p.modulo_id = m.id AND m.codigo LIKE '%.cadastro-manual';

DELETE FROM public.permissao p
 USING public.modulo m
 WHERE p.modulo_id = m.id AND m.codigo LIKE '%.cadastro-manual';

DELETE FROM public.modulo WHERE codigo LIKE '%.cadastro-manual';

DROP FUNCTION IF EXISTS public.fn_seed_permissoes_cadastro_manual(uuid);
