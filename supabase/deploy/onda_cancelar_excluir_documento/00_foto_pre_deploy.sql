-- Foto da PRODUÇÃO antes do deploy (somente leitura). Se algum *_ok = false, PARAR.
select json_build_object(
  'seed_hash', md5(pg_get_functiondef('public.fn_seed_permissoes_acoes_operacao(uuid)'::regprocedure)),
  'seed_ok',   md5(pg_get_functiondef('public.fn_seed_permissoes_acoes_operacao(uuid)'::regprocedure)) = '9ec46ced2f281499467340e292afd490',
  'funcoes_novas_ok', (select count(*) from pg_proc where proname in ('rpc_onda_cancelar_excluir',
                         'rpc_onda_cancelar_excluir_previa', '_fn_onda_canc_excl_analise')) = 0,
  'dependencia_ok', to_regprocedure('public._fn_execucao_saldo_a_estornar(uuid)') is not null,
  'modulo_ok', (select count(*) from modulo where codigo = 'web.atividades.mov-saida.cancelar-excluir-documento') = 0,
  'ultima_migration', (select max(version) from supabase_migrations.schema_migrations),
  'perfis_com_cancelar_onda', (select count(distinct pp.perfil_id) from perfil_permissao pp join permissao p on p.id = pp.permissao_id
                                join modulo m on m.id = p.modulo_id where m.codigo = 'web.atividades.mov-saida.cancelar' and p.acao::text = 'EXECUTE'),
  'ondas_criada_liberado', (select count(*) from movimento_saida where status::text in ('CRIADA', 'LIBERADO')),
  'ondas_canceladas', (select count(*) from movimento_saida where status::text = 'CANCELADA'),
  'pedidos_99', (select count(*) from documento_saida where status = 99),
  'volumes_cancelados', (select count(*) from volume_expedicao_cancelado));
