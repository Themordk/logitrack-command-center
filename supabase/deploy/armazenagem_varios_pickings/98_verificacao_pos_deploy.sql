-- Conferência depois do deploy (somente leitura). Valor esperado ao lado de cada campo.
-- Os hashes normalizados (sem comentários e espaços) são os do arquivo da migration, iguais aos do QA em 10/12/2026.

select json_build_object(
  'migrations',          (select count(*) from supabase_migrations.schema_migrations
                           where name in ('picking_produto_picking_adicional', 'armazenagem_varios_pickings')), -- 2
  'coluna_adicional',    (select count(*) from information_schema.columns
                           where table_schema = 'public' and table_name = 'picking_produto'
                             and column_name = 'picking_adicional'),                                  -- 1
  'indice_parcial',      (select count(*) from pg_indexes
                           where indexname = 'picking_produto_unq_tipo_por_produto'
                             and indexdef ilike '%WHERE (NOT picking_adicional)%'),                    -- 1
  'restricao_antiga',    (select count(*) from pg_constraint
                           where conname = 'picking_produto_unq_tipo_por_produto' and contype = 'u'), -- 0
  'pickings',            (select count(*) from picking_produto),                                       -- igual à foto
  'pickings_adicionais', (select count(*) from picking_produto where picking_adicional),               -- 0 logo após o deploy
  'bkps_sem_api',        (select bool_and(not has_function_privilege('authenticated', p.oid, 'execute'))
                            from pg_proc p where p.proname ~ '_bkp_20261210$'),                       -- true (3 funções)
  'helper_sem_api',      (select not has_function_privilege('authenticated', p.oid, 'execute')
                                 and not has_function_privilege('anon', p.oid, 'execute')
                            from pg_proc p where p.proname = '_fn_armz_destino_picking'),              -- true
  'rpcs_authenticated',  (select bool_and(has_function_privilege('authenticated', p.oid, 'execute')
                                      and not has_function_privilege('anon', p.oid, 'execute'))
                            from pg_proc p where p.pronamespace = 'public'::regnamespace
                             and p.proname in ('finalizar_armazenagem', 'finalizar_armazenagem_cancelamento',
                                               'rpc_coletor_armazenagem_destino')),                    -- true
  'corpos',              (select json_object_agg(p.proname,
                             md5(btrim(regexp_replace(regexp_replace(replace(p.prosrc, E'\r', ''), '--[^\n]*', '', 'g'), '\s+', ' ', 'g'))))
                            from pg_proc p where p.pronamespace = 'public'::regnamespace
                             and p.proname in ('_fn_armz_destino_picking', 'finalizar_armazenagem',
                                               'finalizar_armazenagem_cancelamento', 'rpc_coletor_armazenagem_destino'))
  -- corpos esperados:
  --   _fn_armz_destino_picking           1b72a403d17976da892cae91a367c626
  --   finalizar_armazenagem              601e10e4574977a6ef39233e860c8387
  --   finalizar_armazenagem_cancelamento 7f7332bd58169c0dd28f48e7a962c1ad
  --   rpc_coletor_armazenagem_destino    1e6d51881fb73980c83431cd9fbc1dfa
);
