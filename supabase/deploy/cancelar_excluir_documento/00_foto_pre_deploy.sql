-- Foto da PRODUÇÃO antes do deploy (somente leitura). Se algum *_ok = false, PARAR.
select json_build_object(
  'seed_hash',  md5(pg_get_functiondef('public.fn_seed_permissoes_acoes_operacao(uuid)'::regprocedure)),
  'seed_ok',    md5(pg_get_functiondef('public.fn_seed_permissoes_acoes_operacao(uuid)'::regprocedure)) = '05ceaaeb5adf3f45f8ccd569547e3be7',
  'funcoes_novas_ok', (select count(*) from pg_proc where proname in ('rpc_movimento_entrada_cancelar_excluir',
                         'rpc_movimento_entrada_cancelar_excluir_previa', '_fn_mov_entrada_canc_excl_analise')) = 0,
  'modulo_ok',  (select count(*) from modulo where codigo = 'web.atividades.movimentos.cancelar-excluir-documento') = 0,
  'ultima_migration', (select max(version) from supabase_migrations.schema_migrations),
  'perfis_com_cancelar', (select count(distinct pp.perfil_id) from perfil_permissao pp join permissao p on p.id = pp.permissao_id
                           join modulo m on m.id = p.modulo_id where m.codigo = 'web.atividades.movimentos.cancelar' and p.acao::text = 'EXECUTE'),
  'movimentos_ativos', (select count(*) from movimento_entrada where status::text <> 'CANCELADO'),
  'docs_99', (select count(*) from documento_entrada where status = 99));
