-- Verificação pós-deploy (somente leitura). Esperado ao lado de cada campo.
select json_build_object(
  'migration_registrada', (select count(*) from supabase_migrations.schema_migrations where name = 'fuso_listas_ondas_entrada'), -- 1
  'overloads', (select count(*) from pg_proc where proname in ('listar_ondas_carregamento', 'rpc_ondas_carregamento_lista', 'listar_movimentos_entrada')), -- 3
  'rpc_data_com_fuso', position('data_emissao timestamp with time zone' in pg_get_function_result('public.rpc_ondas_carregamento_lista'::regproc)) > 0, -- true
  'listar_data_com_fuso', position('data_emissao timestamp with time zone' in pg_get_function_result('public.listar_ondas_carregamento'::regproc)) > 0, -- true
  'ondas_filtro_fortaleza', position('AT TIME ZONE ''America/Fortaleza''' in pg_get_functiondef('public.listar_ondas_carregamento'::regproc)) > 0, -- true
  'entrada_filtro_fortaleza', position('AT TIME ZONE ''America/Fortaleza''' in pg_get_functiondef('public.listar_movimentos_entrada'::regproc)) > 0, -- true
  'rpc_anon', has_function_privilege('anon', 'public.rpc_ondas_carregamento_lista(uuid,text,date,date,bigint,bigint,uuid,text,text,text,integer,integer,text,text,text)', 'execute'), -- false
  'rpc_authenticated', has_function_privilege('authenticated', 'public.rpc_ondas_carregamento_lista(uuid,text,date,date,bigint,bigint,uuid,text,text,text,integer,integer,text,text,text)', 'execute'), -- true
  'listar_anon', has_function_privilege('anon', 'public.listar_ondas_carregamento(uuid,uuid,text,date,date,bigint,bigint,uuid,text,text,text,integer,integer,text,text,text)', 'execute') -- false
);
