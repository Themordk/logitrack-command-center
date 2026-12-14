-- Inventário livre · verificação depois das 4 migrations (somente leitura).
-- Esperado ao lado de cada campo.
SELECT json_build_object(
  'enum_livre', EXISTS (SELECT 1 FROM pg_enum e JOIN pg_type t ON t.oid = e.enumtypid
                         WHERE t.typname = 'enum_tipo_inventario' AND e.enumlabel = 'LIVRE'),               -- true
  'funcoes_com_marcador', (SELECT count(*) FROM unnest(ARRAY[
      'public.fn_criar_inventario_v2(uuid,uuid,uuid,uuid,text,enum_tipo_inventario,enum_execucao_inventario,boolean,date,uuid,uuid,uuid,uuid,enum_criterio_selecao_inventario,enum_curva,integer,boolean,date,date,text,numeric,numeric,boolean,uuid)',
      'public._fn_inv_escopo_json(uuid)',
      'public._fn_inv_end_abrir_rodada(uuid,uuid,uuid,numeric)',
      'public._fn_inv_end_fechar_rodada(uuid,uuid,uuid,text,text)',
      'public._fn_inv_acomp_faltando(uuid,uuid)',
      'public._fn_inventario_cobertura_geral(uuid,uuid)',
      'public.rpc_coletor_inventario_enderecos_a_contar(uuid)',
      'public.rpc_coletor_inventario_cards(uuid[])',
      'public.rpc_inventario_alterar_status(uuid,text,text)',
      'public._fn_inv_no_escopo(text,uuid,uuid,uuid,uuid,uuid,uuid)',
      'public.rpc_inventario_acompanhamento(uuid,text)'
    ]) f WHERE pg_get_functiondef(f::regprocedure) LIKE '%inv_livre%'),                                      -- 11
  'aberto_no_armazem_ignora_livre', position($$'LIVRE'$$ in pg_get_functiondef('public._fn_inventario_aberto_no_armazem(uuid,uuid,uuid,boolean)'::regprocedure)) > 0, -- true
  'provisionamento_chama_seed', position('fn_seed_permissao_inventario_livre' in pg_get_functiondef('public.fn_provisionar_tenant_completo(uuid)'::regprocedure)) > 0, -- true
  'tenants_com_inventario', (SELECT count(DISTINCT tenant_id) FROM public.modulo
                              WHERE codigo = 'web.atividades.inventario'),                                    -- n
  'tenants_com_modulo', (SELECT count(DISTINCT tenant_id) FROM public.modulo
                          WHERE codigo = 'web.atividades.inventario.criar-livre'),                            -- = n
  'concessoes', (SELECT count(*) FROM public.perfil_permissao pp JOIN public.permissao p ON p.id = pp.permissao_id
                  JOIN public.modulo m ON m.id = p.modulo_id WHERE m.codigo = 'web.atividades.inventario.criar-livre'), -- só perfis de acesso total
  'concessoes_fora_acesso_total', (SELECT count(*) FROM public.perfil_permissao pp JOIN public.permissao p ON p.id = pp.permissao_id
                  JOIN public.modulo m ON m.id = p.modulo_id JOIN public.perfil pf ON pf.id = pp.perfil_id
                  WHERE m.codigo = 'web.atividades.inventario.criar-livre' AND NOT pf.acesso_total),         -- 0
  'seed_sem_execucao_publica', NOT has_function_privilege('authenticated', 'public.fn_seed_permissao_inventario_livre(uuid)', 'EXECUTE'), -- true
  'inventarios_livres', (SELECT count(*) FROM public.inventario WHERE tipo_inventario::text = 'LIVRE'),      -- 0
  'migrations', (SELECT json_agg(name ORDER BY version) FROM supabase_migrations.schema_migrations
                  WHERE name LIKE 'inv_livre%')                                                               -- 4 nomes
);
