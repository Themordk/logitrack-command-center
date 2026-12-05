-- Foto da PRODUÇÃO antes do deploy (somente leitura). Se algum ok = false, PARAR.
select f, md5(pg_get_functiondef(f::regprocedure)) = e as ok
from (values
  ('public.listar_ondas_carregamento(uuid,uuid,text,date,date,bigint,bigint,uuid,text,text,text,integer,integer,text,text,text)', '8761f86153f0ee51b3f7ca61aeb6bc15'),
  ('public.rpc_ondas_carregamento_lista(uuid,text,date,date,bigint,bigint,uuid,text,text,text,integer,integer,text,text,text)', 'fcbeb94b64c2164623620a915943d327'),
  ('public.listar_movimentos_entrada(uuid,uuid,text,date,date,numeric,text,uuid,text,uuid,text,integer,integer,text,text)', '333e1e83b8df65ed48eb2fd803475db1')
) v(f, e);

select json_build_object(
  'ultima_migration', (select max(version) from supabase_migrations.schema_migrations),
  'migration_ja_aplicada', (select count(*) from supabase_migrations.schema_migrations where name = 'fuso_listas_ondas_entrada'),
  'overloads', (select count(*) from pg_proc where proname in ('listar_ondas_carregamento', 'rpc_ondas_carregamento_lista', 'listar_movimentos_entrada'))
);
-- Esperado: migration_ja_aplicada = 0, overloads = 3.
