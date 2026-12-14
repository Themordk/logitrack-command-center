-- Abastecimento de picking com HU · parte 6: permissões de execução e limpeza.
-- EXECUTE padrão vem de PUBLIC: tira de todos e devolve só o que a tela chama, só para usuário logado.

ALTER FUNCTION public._fn_abast_motivo_mistura(jsonb) SET search_path TO 'public';
ALTER FUNCTION public._fn_abast_permissao_etapa(text, text, boolean) SET search_path TO 'public';

DO $$
DECLARE r record;
BEGIN
  FOR r IN
    SELECT p.oid::regprocedure AS fn, p.proname
      FROM pg_proc p
     WHERE p.pronamespace = 'public'::regnamespace
       AND (p.proname LIKE '\_fn\_abast\_%' OR p.proname LIKE 'rpc\_abastecimento\_%' OR p.proname LIKE 'rpc\_coletor\_abast\_%'
            OR p.proname IN ('_fn_endereco_eh_staging', '_fn_picking_aceita', 'tg_armazem_config_abast_validar',
                             'tg_tarefa_abastecimento_status', 'fn_seed_permissoes_abastecimento', 'fn_seed_tipos_tarefa_abastecimento'))
  LOOP
    EXECUTE format('REVOKE ALL ON FUNCTION %s FROM PUBLIC, anon', r.fn);
    IF r.proname LIKE 'rpc\_%' THEN
      EXECUTE format('GRANT EXECUTE ON FUNCTION %s TO authenticated', r.fn);
    ELSE
      EXECUTE format('REVOKE ALL ON FUNCTION %s FROM authenticated', r.fn);
    END IF;
  END LOOP;
END $$;

-- A tela antiga de geração agora passa pelo núcleo novo; a cópia antiga sai
DROP FUNCTION IF EXISTS public.fn_gerar_abastecimento_old(uuid, uuid, uuid, uuid, text, boolean);
