-- =====================================================================
-- Foto da PRODUÇÃO (dcpmykhxysvxnpgmlyli) antes do deploy · somente leitura.
-- Hashes tirados em 04/12/2026. Se algum ok = false, PARAR: a função mudou
-- desde a montagem do pacote e a migration sobrescreveria essa mudança.
-- =====================================================================
select f, md5(pg_get_functiondef(f::regprocedure)) as hash, e as esperado,
       md5(pg_get_functiondef(f::regprocedure)) = e as ok
from (values
  ('public.listar_movimentos_entrada(uuid,uuid,text,date,date,numeric,text,uuid,text,uuid,text,integer,integer,text)', '2d78a033204d3a9af488aa32342d523a'),
  ('public._fn_normalizar_marca(text)',                                                                                  'ea855b81b31e37ec7d671b9a893c3e53')
) v(f, e);

select json_build_object(
  'ultima_migration',      (select max(version) from supabase_migrations.schema_migrations),   -- 04/12: 20261204125243
  'migration_ja_aplicada', (select count(*) from supabase_migrations.schema_migrations where name = 'movimentos_entrada_filtro_parceiro_nome'), -- esperado 0
  'overloads',             (select count(*) from pg_proc where proname = 'listar_movimentos_entrada')  -- esperado 1
);
