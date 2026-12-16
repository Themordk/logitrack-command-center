-- Release 17/12/2026 · Fase 0 · foto da PRODUÇÃO antes do deploy.
-- Rodar logo antes da Fase 1. Guarda o corpo atual das 18 funções que o pacote altera (a reversão usa esta cópia)
-- e confere se elas são as mesmas de 16/12/2026. Se algum "ok" vier false, PARAR: alguém mudou a produção depois do plano.

CREATE SCHEMA IF NOT EXISTS deploy_rel_20261217;
REVOKE ALL ON SCHEMA deploy_rel_20261217 FROM PUBLIC, anon, authenticated;

CREATE TABLE IF NOT EXISTS deploy_rel_20261217.funcao (
  assinatura text PRIMARY KEY,
  definicao  text NOT NULL,
  md5        text NOT NULL,
  esperado   text NOT NULL,
  salvo_em   timestamptz NOT NULL DEFAULT now()
);
CREATE TABLE IF NOT EXISTS deploy_rel_20261217.contagem (
  chave text PRIMARY KEY,
  valor numeric NOT NULL,
  salvo_em timestamptz NOT NULL DEFAULT now()
);
REVOKE ALL ON ALL TABLES IN SCHEMA deploy_rel_20261217 FROM PUBLIC, anon, authenticated;

INSERT INTO deploy_rel_20261217.funcao (assinatura, definicao, md5, esperado)
SELECT v.f, pg_get_functiondef(v.f::regprocedure), md5(pg_get_functiondef(v.f::regprocedure)), v.e
  FROM (VALUES
  -- Movimentos do pulmão (alteradas por texto ou recriadas)
  ('public._fn_abast_sugerir(uuid,uuid,uuid,text,uuid[],uuid[],numeric)', 'aa85afe189c03b2dd88c50bc07bb4bb8'),
  ('public._fn_armz_destino_picking(uuid,uuid,uuid,uuid,uuid,numeric,enum_tipo_picking,numeric,numeric)', '3e466dea824b1b89dcabea38011f3a8b'),
  ('public._fn_armz_pulmao_avaliar(uuid,uuid,uuid,uuid)', '619a58e0ba3490bc93163c8d484542c8'),
  ('public._fn_armz_pulmao_candidatos(uuid,uuid,uuid,uuid,uuid)', '4af71853d72195c81c97212724ba6983'),
  ('public._fn_armz_sugerir_pulmao(uuid,uuid,uuid,uuid,integer)', 'bd9c89f8fda10dbf9dbb87e78aeeffcb'),
  ('public._fn_picking_aceita(uuid,uuid,uuid,uuid,text,date,numeric)', '9ef2b76e5cd588287d854a3dd07cdffe'),
  ('public.fn_pme_creditar_estoque_destino(uuid,uuid,uuid,uuid,uuid,date,date,text,numeric)', 'cf7826beb94447f59e06998846456fc4'),
  ('public.fn_provisionar_tenant_completo(uuid)', 'eb8f98964b20d85d9bcdefbbf4918d78'),
  ('public.rpc_coletor_abast_devolver_opcoes(uuid,text)', '2b587f7180c2a27bfb1815319d29fcaa'),
  ('public.rpc_coletor_abast_devolver(uuid,text,text,uuid)', '822bf5ee7d54c2b2b581e333574eaeee'),
  ('public.rpc_hu_detalhe(uuid)', 'df590e0677bd45b0b8a7e0e692b2fc8a'),
  ('public.rpc_hu_dividir(uuid,jsonb,text)', '161b86ddd075c7e11cd333398ebe45fd'),
  ('public.rpc_hu_juntar(uuid,text,text)', '541e83132bbb102580547317b5d82f3e'),
  ('public.rpc_mapear_picking(uuid,uuid,uuid,uuid,uuid,enum_tipo_picking,numeric,numeric)', '4bd37cfa627c8d6fe8edcf23fdb2e140'),
  ('public.rpc_mudanca_picking_executar(uuid,uuid,uuid,uuid,jsonb)', '874563088e30ab293ecfd330ddef3f59'),
  ('public.rpc_sugerir_endereco_picking(uuid,uuid,uuid,text,date,numeric,integer)', '1e0de4eb7728e0681b3e44bc56638baa'),
  ('public.rpc_transferencia_confirmar(uuid,uuid,uuid,uuid,numeric,uuid,uuid,text,date,date,uuid)', '9bfeb680ec9102066bd2ca2b9b2687ac'),
  -- Consulta de HU
  ('public.rpc_coletor_hu_consulta(text)', '7bec967094f2a5779a94d3f3638c3cfc')
  ) AS v(f, e)
ON CONFLICT (assinatura) DO NOTHING;  -- rodar de novo não troca a foto já tirada

INSERT INTO deploy_rel_20261217.contagem (chave, valor)
VALUES ('ledger_linhas', (SELECT count(*) FROM public.estoque_movimento)),
       ('estoque_geral_soma', (SELECT coalesce(sum(quantidade_total), 0) FROM public.estoque_geral)),
       ('hu_item_soma', (SELECT coalesce(sum(quantidade), 0) FROM public.hu_item)),
       ('tenants', (SELECT count(*) FROM public.tenant))
ON CONFLICT (chave) DO NOTHING;

-- Resultado: as 18 funções precisam vir com ok = true
SELECT assinatura, md5 = esperado AS ok FROM deploy_rel_20261217.funcao ORDER BY 1;

SELECT json_build_object(
  'ultima_migration', (SELECT max(version) FROM supabase_migrations.schema_migrations),   -- esperado 20261215102448
  'objetos_novos_ja_existem', (SELECT count(*) FROM pg_class WHERE relnamespace = 'public'::regnamespace
                                 AND relname IN ('ordem_movimentacao', 'ordem_movimentacao_tarefa', 'mov_operacao', 'armazem_config_evento')), -- 0
  'rpcs_novas_ja_existem', (SELECT count(*) FROM pg_proc WHERE pronamespace = 'public'::regnamespace
                              AND proname IN ('rpc_relatorio_historico_movimentos', 'rpc_coletor_hu_verificar_local_lido', 'rpc_coletor_mov_ler_origem')), -- 0
  'hu_evento_fora_da_lista_nova', (SELECT count(*) FROM public.hu_evento WHERE evento NOT IN (
      'CRIADA','EDITADA','ITEM_ADICIONADO','ITEM_REMOVIDO','FECHADA','REABERTA','ARMAZENADA','MOVIDA','DESMONTADA','EXPEDIDA',
      'DESCARTADA','IMPRESSA','VERIFICADA','DIVIDIDA','JUNTADA','ACIMA_DO_PALLET','RETIRADA_ABASTECIMENTO','DESCIDA_STAGING',
      'DESCIDA_DIRETO','DEVOLVIDA','RECEBEU_JUNCAO','TROCA_ABASTECIMENTO')),                                    -- 0
  'abast_reserva_tipo_fora', (SELECT count(*) FROM public.abast_reserva WHERE tipo NOT IN ('PICKING', 'HU')),  -- 0
  'regra_armazenagem_duplicada', (SELECT count(*) FROM (SELECT 1 FROM public.regra_armazenagem
                                    GROUP BY tenant_id, armazem_id HAVING count(*) > 1) x),                     -- 0
  'contagens', (SELECT json_object_agg(chave, valor) FROM deploy_rel_20261217.contagem)
);
