-- =====================================================================
-- Verificação pós-deploy · somente leitura. Valor esperado ao lado de cada campo.
-- =====================================================================
select json_build_object(
  'migration_registrada', (select count(*) from supabase_migrations.schema_migrations where name = 'ondas_filtro_parceiro_nome'),                    -- 1
  'listar_nova',          to_regprocedure('public.listar_ondas_carregamento(uuid,uuid,text,date,date,bigint,bigint,uuid,text,text,text,integer,integer,text,text,text)') is not null, -- true
  'listar_antiga',        to_regprocedure('public.listar_ondas_carregamento(uuid,uuid,text,date,date,bigint,bigint,uuid,text,text,text,integer,integer,text,text)') is not null,      -- false
  'rpc_nova',             to_regprocedure('public.rpc_ondas_carregamento_lista(uuid,text,date,date,bigint,bigint,uuid,text,text,text,integer,integer,text,text,text)') is not null,  -- true
  'rpc_antiga',           to_regprocedure('public.rpc_ondas_carregamento_lista(uuid,text,date,date,bigint,bigint,uuid,text,text,text,integer,integer,text,text)') is not null,       -- false
  'overloads',            (select count(*) from pg_proc where proname in ('listar_ondas_carregamento','rpc_ondas_carregamento_lista')),                                    -- 2
  'marcador_filtro',      position('_fn_normalizar_marca(par_pn.razaosocial)' in pg_get_functiondef('public.listar_ondas_carregamento(uuid,uuid,text,date,date,bigint,bigint,uuid,text,text,text,integer,integer,text,text,text)'::regprocedure)) > 0, -- true
  'rpc_repassa_nome',     position('p_numero_nf, p_parceiro_nome) l' in pg_get_functiondef('public.rpc_ondas_carregamento_lista(uuid,text,date,date,bigint,bigint,uuid,text,text,text,integer,integer,text,text,text)'::regprocedure)) > 0,  -- true
  'rpc_tem_entrega_erro', position('integracao_docs_erro' in pg_get_functiondef('public.rpc_ondas_carregamento_lista(uuid,text,date,date,bigint,bigint,uuid,text,text,text,integer,integer,text,text,text)'::regprocedure)) > 0,  -- true (S2.6 preservada)
  'anon_exec_rpc',        has_function_privilege('anon', 'public.rpc_ondas_carregamento_lista(uuid,text,date,date,bigint,bigint,uuid,text,text,text,integer,integer,text,text,text)', 'execute'),  -- false
  'auth_exec_rpc',        has_function_privilege('authenticated', 'public.rpc_ondas_carregamento_lista(uuid,text,date,date,bigint,bigint,uuid,text,text,text,integer,integer,text,text,text)', 'execute'), -- true
  'anon_exec_listar',     has_function_privilege('anon', 'public.listar_ondas_carregamento(uuid,uuid,text,date,date,bigint,bigint,uuid,text,text,text,integer,integer,text,text,text)', 'execute'), -- false
  'schema_qa_ausente',    (select count(*) from pg_proc p join pg_namespace n on n.oid = p.pronamespace where n.nspname = 'qa' and p.proname = 'fn_teste_ondas_filtro_parceiro') -- 0 (bateria é só QA)
);
