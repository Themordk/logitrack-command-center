-- Verificação pós-deploy (somente leitura). Esperado ao lado de cada campo.
select json_build_object(
  'migration_registrada', (select count(*) from supabase_migrations.schema_migrations where name = 'referencia_relatorios_curva_cortes'), -- 1
  'cortes_tem_referencia', position('referencia text' in pg_get_function_result('public.fn_relatorio_cortes(uuid,uuid,date,date,uuid[],uuid,text,text)'::regprocedure)) > 0, -- true
  'curva_tem_referencia', position('x.referencia' in pg_get_functiondef('public.rpc_relatorio_curva_abc(uuid,uuid,date,date,text,uuid,numeric,numeric,uuid,uuid,text,text,text,text,numeric,numeric)'::regprocedure)) > 0, -- true
  'overloads_cortes', (select count(*) from pg_proc where proname = 'fn_relatorio_cortes'), -- 1
  'cortes_anon', has_function_privilege('anon', 'public.fn_relatorio_cortes(uuid,uuid,date,date,uuid[],uuid,text,text)', 'execute'), -- false
  'cortes_authenticated', has_function_privilege('authenticated', 'public.fn_relatorio_cortes(uuid,uuid,date,date,uuid[],uuid,text,text)', 'execute'), -- true
  'curva_anon', has_function_privilege('anon', 'public.rpc_relatorio_curva_abc(uuid,uuid,date,date,text,uuid,numeric,numeric,uuid,uuid,text,text,text,text,numeric,numeric)', 'execute') -- false
);
