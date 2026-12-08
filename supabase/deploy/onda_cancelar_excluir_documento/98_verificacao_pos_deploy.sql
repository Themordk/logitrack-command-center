-- Conferência somente leitura depois do deploy. Esperado ao lado de cada campo.
select json_build_object(
  'migration_registrada', (select count(*) from supabase_migrations.schema_migrations
                            where name = 'onda_cancelar_excluir_documento'),                          -- 1
  'hashes', (select json_object_agg(f, md5(pg_get_functiondef(to_regprocedure(f)))) from (values
              ('public.fn_seed_permissoes_acoes_operacao(uuid)'),                                    -- 0648159bf59939d8b5be53c1b2c439d2
              ('public._fn_onda_canc_excl_analise(uuid,uuid)'),                                      -- b213e36db8231af0b3a7380a11a9ca86
              ('public.rpc_onda_cancelar_excluir_previa(uuid)'),                                     -- b34eaaf1db05d0484768ea3a2035eab5
              ('public.rpc_onda_cancelar_excluir(uuid,uuid,text)')) v(f)),                           -- b9f4b132d949b49050909e97f0026d7b
  'analise_sem_authenticated', not has_function_privilege('authenticated',
                                 'public._fn_onda_canc_excl_analise(uuid,uuid)', 'EXECUTE'),         -- true
  'rpc_sem_anon', not has_function_privilege('anon', 'public.rpc_onda_cancelar_excluir(uuid,uuid,text)', 'EXECUTE')
              and not has_function_privilege('anon', 'public.rpc_onda_cancelar_excluir_previa(uuid)', 'EXECUTE'), -- true
  'modulos_criados', (select count(*) from modulo where codigo = 'web.atividades.mov-saida.cancelar-excluir-documento'), -- = nº de tenants com a tela de Ondas
  'perfis_com_nova', (select count(distinct pp.perfil_id) from perfil_permissao pp join permissao p on p.id = pp.permissao_id
                       join modulo m on m.id = p.modulo_id where m.codigo = 'web.atividades.mov-saida.cancelar-excluir-documento'), -- = perfis_com_cancelar_onda da foto
  'acao_entrada_intacta', (select count(*) from modulo where codigo = 'web.atividades.movimentos.cancelar-excluir-documento') > 0, -- true
  'ondas_criada_liberado', (select count(*) from movimento_saida where status::text in ('CRIADA', 'LIBERADO')),       -- igual à foto
  'pedidos_99', (select count(*) from documento_saida where status = 99),                                             -- igual à foto
  'volumes_cancelados', (select count(*) from volume_expedicao_cancelado));                                           -- igual à foto
