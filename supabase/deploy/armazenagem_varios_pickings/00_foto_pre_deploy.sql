-- Foto da PRODUÇÃO antes do deploy (somente leitura). Se algum ok = false, PARAR.
-- Hashes tirados de produção em 10/12/2026 ~14:40 (America/Fortaleza).

select f, md5(pg_get_functiondef(f::regprocedure)) as hash, e as esperado,
       md5(pg_get_functiondef(f::regprocedure)) = e as ok
from (values
  ('public.finalizar_armazenagem(uuid,uuid,uuid,uuid,numeric,uuid,text,date,date,uuid,enum_tipo_picking,numeric,numeric)', '8f841d83152842251aa1a3e9e8ed7195'),
  ('public.finalizar_armazenagem_cancelamento(uuid,uuid,uuid,numeric,uuid,enum_tipo_picking,numeric,numeric)',            'f1fc4d1535255cc147daaf2f4fb41f88'),
  ('public.rpc_coletor_armazenagem_destino(uuid,uuid,uuid,uuid,uuid,numeric)',                                             '2e89b16498ea89a8955210afce858091')
) v(f, e);

-- Esperado: picking_adicional = 0 (coluna ainda não existe), restricao_tipo = 1, bkps = 0, helper = 0.
-- Em 10/12/2026: ultima_migration 20261205141627, 8.487 pickings (todos ativos).
select json_build_object(
  'ultima_migration', (select max(version) from supabase_migrations.schema_migrations),
  'picking_adicional', (select count(*) from information_schema.columns
                         where table_schema = 'public' and table_name = 'picking_produto' and column_name = 'picking_adicional'),
  'restricao_tipo', (select count(*) from pg_constraint where conname = 'picking_produto_unq_tipo_por_produto' and contype = 'u'),
  'bkps', (select count(*) from pg_proc where proname ~ '_bkp_20261210$'),
  'helper', (select count(*) from pg_proc where proname = '_fn_armz_destino_picking'),
  'pickings', (select count(*) from picking_produto),
  'pickings_ativos', (select count(*) from picking_produto where ativo)
);
