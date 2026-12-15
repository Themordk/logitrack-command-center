-- Zerar item no inventário livre · foto da PRODUÇÃO antes da migration (guarda o corpo das 4 funções).
-- Rodar uma vez antes da migration. Se algum "ok" vier false, PARAR.
CREATE SCHEMA IF NOT EXISTS deploy_inventario_livre_zerar;
REVOKE ALL ON SCHEMA deploy_inventario_livre_zerar FROM PUBLIC, anon, authenticated;
CREATE TABLE IF NOT EXISTS deploy_inventario_livre_zerar.funcao (
  assinatura text PRIMARY KEY, definicao text NOT NULL, hash text NOT NULL, foto_em timestamptz NOT NULL DEFAULT now());
REVOKE ALL ON deploy_inventario_livre_zerar.funcao FROM PUBLIC, anon, authenticated;

INSERT INTO deploy_inventario_livre_zerar.funcao (assinatura, definicao, hash)
SELECT p.oid::regprocedure::text, pg_get_functiondef(p.oid), md5(pg_get_functiondef(p.oid))
  FROM pg_proc p JOIN pg_namespace n ON n.oid = p.pronamespace
 WHERE n.nspname = 'public'
   AND p.proname IN ('rpc_coletor_inventario_endereco_parte', '_fn_inv_end_fechar_rodada',
                     'rpc_coletor_inventario_endereco_resumo', 'rpc_inventario_apuracao_endereco')
ON CONFLICT (assinatura) DO NOTHING;

SELECT json_build_object(
  'funcoes_na_foto', (SELECT count(*) FROM deploy_inventario_livre_zerar.funcao),                       -- 4
  'ok_sem_marcador', NOT EXISTS (SELECT 1 FROM deploy_inventario_livre_zerar.funcao WHERE definicao LIKE '%inv_livre_zero%'),
  'ok_sem_coluna', NOT EXISTS (SELECT 1 FROM information_schema.columns
                               WHERE table_schema = 'public' AND table_name = 'inventario_contagem_parte' AND column_name = 'zerado'),
  'ok_regra_antiga', EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'inventario_contagem_parte_quantidade_check'),
  'leituras', (SELECT count(*) FROM public.inventario_contagem_parte),
  'rodadas_abertas', (SELECT count(*) FROM public.inventario_endereco_rodada WHERE status = 'ABERTO'),
  'ultima_migration', (SELECT max(version) FROM supabase_migrations.schema_migrations)
) r;
