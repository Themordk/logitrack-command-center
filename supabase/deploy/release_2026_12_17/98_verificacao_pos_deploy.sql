-- Release 17/12/2026 · conferência depois da Fase 1 (somente leitura). Esperado ao lado de cada campo.
SELECT json_build_object(
  -- 1. Migrations registradas (10)
  'migrations', (SELECT count(*) FROM supabase_migrations.schema_migrations WHERE name IN (
      'historico_movimentos_busca_sku_hu_lote', 'hu_consulta_coletor_situacao',
      'mov_pulmao_enum_avulso', 'mov_pulmao_estrutura', 'mov_pulmao_regras', 'mov_pulmao_config_rpcs',
      'mov_pulmao_motor', 'mov_pulmao_coletor', 'mov_pulmao_ordens', 'mov_pulmao_ajustes')),            -- 10

  -- 2. Histórico de movimentações
  'historico_rpc', (SELECT json_build_object('definer', p.prosecdef,
                       'anon', has_function_privilege('anon', p.oid, 'execute'),
                       'auth', has_function_privilege('authenticated', p.oid, 'execute'))
                      FROM pg_proc p WHERE p.proname = 'rpc_relatorio_historico_movimentos'),              -- definer t, anon f, auth t
  'historico_rpc_antiga_intacta', (SELECT md5(pg_get_functiondef(p.oid)) = '41125084053d3d2e946a61b7d087ef6a'
                      FROM pg_proc p WHERE p.proname = 'rpc_historico_movimento_com_saldo'),              -- true

  -- 3. Consulta de HU
  'hu_consulta_nova', (SELECT position('ESVAZIADA_NO_PICKING' IN pg_get_functiondef('public.rpc_coletor_hu_consulta(text)'::regprocedure)) > 0), -- true
  'hu_verificar_lido', (SELECT json_build_object('anon', has_function_privilege('anon', p.oid, 'execute'),
                          'auth', has_function_privilege('authenticated', p.oid, 'execute'))
                         FROM pg_proc p WHERE p.proname = 'rpc_coletor_hu_verificar_local_lido'),         -- anon f, auth t

  -- 4. Movimentos do pulmão: estrutura e dados iniciais
  'tabelas_novas', (SELECT count(*) FROM pg_class WHERE relnamespace = 'public'::regnamespace
                      AND relname IN ('ordem_movimentacao', 'ordem_movimentacao_tarefa', 'mov_operacao', 'armazem_config_evento')
                      AND relrowsecurity),                                                                -- 4 (todas com RLS)
  'enum_avulso', (SELECT count(*) FROM pg_enum e JOIN pg_type t ON t.oid = e.enumtypid
                   WHERE t.typname = 'enum_tipo_abastecimento' AND e.enumlabel = 'AVULSO'),               -- 1
  'tipos_tarefa_mov', (SELECT count(*) FROM public.tipo_tarefa WHERE codigo IN ('MOV-HU','MOV-PALET','MOV-PULM','MOV-CONS','MOV-SUBIR')), -- 5 × tenants (30)
  'modulos_web_em_operacao', (SELECT count(*) FROM public.modulo WHERE codigo LIKE 'web.atividades.movimentacao%' AND menu_grupo = 'operacao'), -- 3 × tenants (18)
  'modulos_coletor', (SELECT count(*) FROM public.modulo WHERE codigo LIKE 'coletor.movimentos.pulmao%'),  -- 7 × tenants (42)
  'regras_novas_escopo', (SELECT count(*) FROM public.regra_armazenagem WHERE escopo <> 'PICKING'),       -- 0
  'cron', (SELECT json_agg(jobname ORDER BY jobname) FROM cron.job WHERE jobname IN ('mov-reconciliar-hu', 'mov-hu-em-movimento')), -- os dois
  'indices_ledger_validos', (SELECT count(*) FROM pg_index i JOIN pg_class c ON c.oid = i.indexrelid
                              WHERE c.relname IN ('ix_estoque_movimento_lote_criado', 'ix_estoque_movimento_end_origem_criado',
                                                  'ix_estoque_movimento_end_destino_criado', 'ix_estoque_movimento_hu_criado')
                                AND i.indisvalid),                                                        -- 4

  -- 5. Funções de produção alteradas pelo pacote: marcador novo presente
  'marcadores', json_build_object(
     'provisionar', position('fn_seed_permissoes_mov_pulmao' IN pg_get_functiondef('public.fn_provisionar_tenant_completo(uuid)'::regprocedure)) > 0,
     'candidatos',  position('pulmao_solto_ocupa_posicao' IN pg_get_functiondef('public._fn_armz_pulmao_candidatos(uuid,uuid,uuid,uuid,uuid)'::regprocedure)) > 0,
     'transferencia', position('USE_MOVIMENTO_PULMAO' IN pg_get_functiondef('public.rpc_transferencia_confirmar(uuid,uuid,uuid,uuid,numeric,uuid,uuid,text,date,date,uuid)'::regprocedure)) > 0,
     'credito_pulmao', position('PULMAO_EXIGE_HU' IN pg_get_functiondef('public.fn_pme_creditar_estoque_destino(uuid,uuid,uuid,uuid,uuid,date,date,text,numeric)'::regprocedure)) > 0,
     'hu_dividir', position('USE_MOVIMENTO_PULMAO' IN pg_get_functiondef('public.rpc_hu_dividir(uuid,jsonb,text)'::regprocedure)) > 0,
     'hu_juntar',  position('USE_MOVIMENTO_PULMAO' IN pg_get_functiondef('public.rpc_hu_juntar(uuid,text,text)'::regprocedure)) > 0,
     'hu_detalhe', position('mover_pulmao' IN pg_get_functiondef('public.rpc_hu_detalhe(uuid)'::regprocedure)) > 0,
     'picking_por_escopo', (SELECT count(*) FROM pg_proc p WHERE p.pronamespace = 'public'::regnamespace
                              AND p.proname IN ('_fn_picking_aceita','_fn_armz_destino_picking','_fn_abast_sugerir','rpc_mapear_picking',
                                                'rpc_mudanca_picking_executar','rpc_sugerir_endereco_picking',
                                                'rpc_coletor_abast_devolver','rpc_coletor_abast_devolver_opcoes')
                              AND position('escopo' IN pg_get_functiondef(p.oid)) > 0)),                 -- todos true; picking_por_escopo 8

  -- 6. Nada de estoque mudou com o deploy (comparar com a foto)
  'ledger_igual_foto', (SELECT count(*) FROM public.estoque_movimento)
                        = (SELECT valor FROM deploy_rel_20261217.contagem WHERE chave = 'ledger_linhas'),  -- true (se a operação parou)
  'estoque_igual_foto', (SELECT coalesce(sum(quantidade_total), 0) FROM public.estoque_geral)
                        = (SELECT valor FROM deploy_rel_20261217.contagem WHERE chave = 'estoque_geral_soma'), -- true (se a operação parou)
  'hus_armazenadas_conferem', (SELECT json_object_agg(coalesce(ok, 'null'), n) FROM (
                        SELECT public._fn_mov_hu_reconciliar(id)->>'ok' AS ok, count(*) n
                          FROM public.hu WHERE status = 'ARMAZENADA' GROUP BY 1) x)                       -- só "true"
);
