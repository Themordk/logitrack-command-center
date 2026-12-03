-- =====================================================================
-- Foto da PRODUÇÃO (dcpmykhxysvxnpgmlyli) antes do deploy · somente leitura.
-- Hashes tirados em 03/12/2026. Se algum ok = false, PARAR: a função mudou
-- desde a montagem do pacote e a migration sobrescreveria essa mudança.
-- =====================================================================
select f, md5(pg_get_functiondef(f::regprocedure)) as hash, e as esperado,
       md5(pg_get_functiondef(f::regprocedure)) = e as ok
from (values
  ('public.listar_ondas_carregamento(uuid,uuid,text,date,date,bigint,bigint,uuid,text,text,text,integer,integer,text,text)', '1dc311e308dc8e226976a7f8af04e5a9'),
  ('public.rpc_ondas_carregamento_lista(uuid,text,date,date,bigint,bigint,uuid,text,text,text,integer,integer,text,text)',   '68878fde0f472a7f3c6865bc19bf4025'),
  ('public._fn_normalizar_marca(text)',                                                                                      'ea855b81b31e37ec7d671b9a893c3e53')
) v(f, e);

select json_build_object(
  'ultima_migration',      (select max(version) from supabase_migrations.schema_migrations),   -- 03/12: 20261203140408
  'migration_ja_aplicada', (select count(*) from supabase_migrations.schema_migrations where name = 'ondas_filtro_parceiro_nome'), -- esperado 0
  'overloads',             (select count(*) from pg_proc where proname in ('listar_ondas_carregamento','rpc_ondas_carregamento_lista'))  -- esperado 2
);
