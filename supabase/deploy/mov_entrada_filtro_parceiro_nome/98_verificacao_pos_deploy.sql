-- =====================================================================
-- Verificação pós-deploy (somente leitura). Valor esperado ao lado.
-- =====================================================================
select json_build_object(
  'migration_registrada', (select count(*) from supabase_migrations.schema_migrations
                            where name = 'movimentos_entrada_filtro_parceiro_nome'),                            -- 1
  'overloads',            (select count(*) from pg_proc where proname = 'listar_movimentos_entrada'),         -- 1
  'tem_p_parceiro_nome',  (select position('p_parceiro_nome' in pg_get_functiondef(
                             'public.listar_movimentos_entrada(uuid,uuid,text,date,date,numeric,text,uuid,text,uuid,text,integer,integer,text,text)'::regprocedure)) > 0), -- true
  'anon_executa',         has_function_privilege('anon',
                             'public.listar_movimentos_entrada(uuid,uuid,text,date,date,numeric,text,uuid,text,uuid,text,integer,integer,text,text)', 'execute'), -- false
  'authenticated_executa', has_function_privilege('authenticated',
                             'public.listar_movimentos_entrada(uuid,uuid,text,date,date,numeric,text,uuid,text,uuid,text,integer,integer,text,text)', 'execute') -- true
);
