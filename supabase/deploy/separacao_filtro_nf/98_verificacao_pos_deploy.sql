-- Conferência somente leitura depois do deploy. Esperado ao lado de cada campo.
select json_build_object(
  'migration_registrada', (select count(*) from supabase_migrations.schema_migrations
                            where name = 'separacao_buscar_ondas_notas_fiscais'),                          -- 1
  'funcao_hash', md5(pg_get_functiondef('public.separacao_buscar_ondas(uuid,uuid,uuid)'::regprocedure)),   -- fbb23ca4049bd50267002b8ad104be1e
  'coluna_nova', position('notas_fiscais jsonb' in pg_get_functiondef('public.separacao_buscar_ondas(uuid,uuid,uuid)'::regprocedure)) > 0, -- true
  'uma_versao_so', (select count(*) from pg_proc p join pg_namespace n on n.oid = p.pronamespace
                     where n.nspname = 'public' and p.proname = 'separacao_buscar_ondas'),                  -- 1
  'authenticated_executa', has_function_privilege('authenticated', 'public.separacao_buscar_ondas(uuid,uuid,uuid)', 'EXECUTE'), -- true
  'service_role_executa', has_function_privilege('service_role', 'public.separacao_buscar_ondas(uuid,uuid,uuid)', 'EXECUTE'),   -- true
  'anon_executa', has_function_privilege('anon', 'public.separacao_buscar_ondas(uuid,uuid,uuid)', 'EXECUTE'),                   -- false
  'ondas_em_separacao', (select count(*) from movimento_saida where status::text in ('LIBERADO', 'EM_PICKING')),             -- igual à foto (salvo operação no intervalo)
  'nfs_validas', (select count(*) from documento_saida_nf
                   where data_cancelamento is null and situacao not in ('CANCELADA', 'DENEGADA', 'INUTILIZADA'))); -- igual à foto (salvo sync no intervalo)
