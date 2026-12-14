-- Inventário livre · foto da PRODUÇÃO logo antes de aplicar as migrations.
-- Guarda o corpo atual das 13 funções que o pacote altera, para o 99_reversao.sql.
-- Rodar uma vez, com execute_sql, antes da 1ª migration. Se algum "ok" vier false, PARAR.

CREATE SCHEMA IF NOT EXISTS deploy_inventario_livre;
REVOKE ALL ON SCHEMA deploy_inventario_livre FROM PUBLIC, anon, authenticated;

CREATE TABLE IF NOT EXISTS deploy_inventario_livre.funcao (
  assinatura text PRIMARY KEY,
  definicao  text NOT NULL,
  hash       text NOT NULL,
  foto_em    timestamptz NOT NULL DEFAULT now()
);
REVOKE ALL ON deploy_inventario_livre.funcao FROM PUBLIC, anon, authenticated;

INSERT INTO deploy_inventario_livre.funcao (assinatura, definicao, hash)
SELECT f, pg_get_functiondef(f::regprocedure), md5(pg_get_functiondef(f::regprocedure))
  FROM unnest(ARRAY[
    'public.fn_provisionar_tenant_completo(uuid)',
    'public.fn_criar_inventario_v2(uuid,uuid,uuid,uuid,text,enum_tipo_inventario,enum_execucao_inventario,boolean,date,uuid,uuid,uuid,uuid,enum_criterio_selecao_inventario,enum_curva,integer,boolean,date,date,text,numeric,numeric,boolean,uuid)',
    'public._fn_inventario_aberto_no_armazem(uuid,uuid,uuid,boolean)',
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
  ]) AS f
ON CONFLICT (assinatura) DO NOTHING;   -- rodar de novo não troca a foto

-- Conferência: 13 funções, nenhuma já com o marcador do livre, enum ainda sem LIVRE
SELECT json_build_object(
  'funcoes_na_foto', (SELECT count(*) FROM deploy_inventario_livre.funcao),
  'ok_sem_marcador', NOT EXISTS (SELECT 1 FROM deploy_inventario_livre.funcao WHERE definicao LIKE '%inv_livre%'),
  'ok_enum_sem_livre', NOT EXISTS (SELECT 1 FROM pg_enum e JOIN pg_type t ON t.oid = e.enumtypid
                                    WHERE t.typname = 'enum_tipo_inventario' AND e.enumlabel = 'LIVRE'),
  'ultima_migration', (SELECT max(version) FROM supabase_migrations.schema_migrations),
  'inventarios_abertos', (SELECT count(*) FROM public.inventario
                           WHERE status IN ('CRIADO','GERANDO_TAREFAS','EM_CONTAGEM','AGUARDANDO_RECONTAGEM','EM_ANALISE','EM_APURACAO'))
);
