-- Foto da PRODUÇÃO antes do deploy (somente leitura). Se algum *_ok = false, PARAR.
-- Hash conferido em 01/12/2026 (produção e QA iguais antes da release).
select json_build_object(
  'funcao_hash', md5(pg_get_functiondef('public.separacao_buscar_ondas(uuid,uuid,uuid)'::regprocedure)),
  'funcao_ok',   md5(pg_get_functiondef('public.separacao_buscar_ondas(uuid,uuid,uuid)'::regprocedure)) = '94713887c49ebf65018feac876035766',
  'sem_coluna_nova_ok', position('notas_fiscais' in pg_get_functiondef('public.separacao_buscar_ondas(uuid,uuid,uuid)'::regprocedure)) = 0,
  'grants_ok', has_function_privilege('authenticated', 'public.separacao_buscar_ondas(uuid,uuid,uuid)', 'EXECUTE')
           and has_function_privilege('service_role', 'public.separacao_buscar_ondas(uuid,uuid,uuid)', 'EXECUTE')
           and not has_function_privilege('anon', 'public.separacao_buscar_ondas(uuid,uuid,uuid)', 'EXECUTE'),
  'ultima_migration', (select max(version) from supabase_migrations.schema_migrations),
  'ondas_em_separacao', (select count(*) from movimento_saida where status::text in ('LIBERADO', 'EM_PICKING')),
  'nfs_validas', (select count(*) from documento_saida_nf
                   where data_cancelamento is null and situacao not in ('CANCELADA', 'DENEGADA', 'INUTILIZADA')));
