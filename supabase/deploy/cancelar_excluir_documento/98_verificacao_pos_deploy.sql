-- Conferência somente leitura depois do deploy. Esperado ao lado de cada campo.
select json_build_object(
  'migration_registrada', (select count(*) from supabase_migrations.schema_migrations
                            where name = 'movimento_entrada_cancelar_excluir_documento'),            -- 1
  'funcoes',  (select count(*) from pg_proc p where p.pronamespace = 'public'::regnamespace and p.prosecdef
                and p.proname in ('rpc_movimento_entrada_cancelar_excluir', 'rpc_movimento_entrada_cancelar_excluir_previa',
                                  '_fn_mov_entrada_canc_excl_analise')),                             -- 3
  'hashes', (select json_object_agg(f, md5(pg_get_functiondef(to_regprocedure(f)))) from (values
              ('public.fn_seed_permissoes_acoes_operacao(uuid)'),                                    -- 9ec46ced2f281499467340e292afd490
              ('public._fn_mov_entrada_canc_excl_analise(uuid,uuid)'),                               -- 6bf2fccb71ebb29b169d5de8eae5004d
              ('public.rpc_movimento_entrada_cancelar_excluir_previa(uuid)'),                        -- 3ed6a561775c11d2c55ce279046e3cb1
              ('public.rpc_movimento_entrada_cancelar_excluir(uuid,uuid,text)')) v(f)),              -- e75adec5e55daa079eb40edfe6dca572
  'analise_sem_authenticated', not has_function_privilege('authenticated',
                                 'public._fn_mov_entrada_canc_excl_analise(uuid,uuid)', 'EXECUTE'),  -- true
  'rpc_sem_anon', not has_function_privilege('anon',
                    'public.rpc_movimento_entrada_cancelar_excluir(uuid,uuid,text)', 'EXECUTE'),     -- true
  'modulos_criados', (select count(*) from modulo where codigo = 'web.atividades.movimentos.cancelar-excluir-documento'),  -- = nº de tenants com a tela Movimento de Entrada
  'perfis_com_nova', (select count(distinct pp.perfil_id) from perfil_permissao pp join permissao p on p.id = pp.permissao_id
                       join modulo m on m.id = p.modulo_id where m.codigo = 'web.atividades.movimentos.cancelar-excluir-documento'), -- = perfis_com_cancelar da foto
  'movimentos_ativos', (select count(*) from movimento_entrada where status::text <> 'CANCELADO'),   -- igual à foto
  'docs_99', (select count(*) from documento_entrada where status = 99));                           -- igual à foto
