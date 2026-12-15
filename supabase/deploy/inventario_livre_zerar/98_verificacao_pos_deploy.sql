-- Zerar item no inventário livre · verificação depois da migration (somente leitura). Esperado ao lado.
SELECT json_build_object(
  'coluna_zerado', EXISTS (SELECT 1 FROM information_schema.columns WHERE table_schema = 'public'
                            AND table_name = 'inventario_contagem_parte' AND column_name = 'zerado'),            -- true
  'regra_nova', (SELECT pg_get_constraintdef(oid) FROM pg_constraint WHERE conname = 'inventario_contagem_parte_quantidade_zerado_check'),
                                                                                                              -- CHECK (... zerado ...)
  'regra_antiga_some', NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'inventario_contagem_parte_quantidade_check'), -- true
  'funcoes_com_marcador', (SELECT count(*) FROM pg_proc p JOIN pg_namespace n ON n.oid = p.pronamespace
                           WHERE n.nspname = 'public'
                             AND p.proname IN ('rpc_coletor_inventario_endereco_parte', '_fn_inv_end_fechar_rodada',
                                               'rpc_coletor_inventario_endereco_resumo', 'rpc_inventario_apuracao_endereco')
                             AND pg_get_functiondef(p.oid) LIKE '%inv_livre_zero%'),                         -- 4
  'leituras_zero', (SELECT count(*) FROM public.inventario_contagem_parte WHERE zerado),                      -- 0
  'migration', (SELECT json_agg(name) FROM supabase_migrations.schema_migrations WHERE name = 'inv_livre_zerar') -- ["inv_livre_zerar"]
) r;
