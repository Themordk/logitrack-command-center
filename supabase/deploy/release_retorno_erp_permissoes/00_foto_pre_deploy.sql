-- =====================================================================
-- FOTO PRÉ-DEPLOY · release Retorno ao ERP + Permissões · PRODUÇÃO (dcpmykhxysvxnpgmlyli)
-- Somente leitura. Rodar logo antes da Fase 1.
-- Se QUALQUER linha vier ok = false, ou o resumo não bater com o esperado: PARAR.
-- Hashes e contagens tirados em 29/11/2026 ~13:40 (America/Fortaleza).
-- =====================================================================

-- 1. Funções que o pacote altera. Precisam estar como hoje:
--    · as 12 primeiras são recriadas inteiras (o corpo bate com a versão "anterior" dos rollbacks);
--    · fn_provisionar_tenant_completo e as 15 de ação recebem uma linha inserida (o resto é preservado).
select f, md5(pg_get_functiondef(f::regprocedure)) as hash, e as esperado,
       md5(pg_get_functiondef(f::regprocedure)) = e as ok
from (values
  ('integracao.fn_retorno_contexto(text,uuid,text,uuid)', '2cccbf3681adeede425a5fcd14210dc4'),
  ('integracao.fn_retorno_validar_definicao(jsonb,uuid,uuid)', 'd48da2dfb449682333c5a1c44631a444'),
  ('public._fn_usuario_pode_convocar(uuid)', '729af813fed4cc98ae53545a06f9435c'),
  ('public._fn_usuario_pode_convocar_entrada(uuid)', 'ad0dc11123bc5dcf3a4a874e92be2134'),
  ('public.integracao_retorno_contexto_documento(uuid,uuid,text,uuid,text)', '3c6d7166a316ddc52afe0d467aff430b'),
  ('public.integracao_retorno_documentos_recentes(uuid,uuid,text,jsonb,text,integer,text)', 'e8a3aa20cfa703fdef0c66fcf537a33a'),
  ('public.integracao_retorno_executar(uuid,uuid,text,boolean,boolean)', 'f1b11086a0665aaacc6fece71940bc39'),
  ('public.integracao_retorno_reprocessar(uuid,text)', '7e470a2675cc6bf2e82a94c5c037a1f4'),
  ('public.integracao_retorno_svc_atualizar_documento(uuid,text,boolean,text,text)', '4681ad9d14ed02769cdcc1526a6f5a80'),
  ('public.integracao_retorno_svc_concluir(uuid,jsonb)', '0f04bf7d53d8f63614b1571e12ec9f2c'),
  ('public.integracao_retorno_svc_reservar(integer,uuid)', '0c7198b9bef07c792c19c6bd04a554df'),
  ('public.integracao_retorno_verificar_envio(uuid,uuid)', 'ad9c4a1f36da5a90aed844a2577ad6ea'),
  ('public.fn_provisionar_tenant_completo(uuid)', '1361dca014c59512d29be147cae27aa6'),
  ('public.gerar_movimento_entrada(uuid,uuid,uuid[],uuid,uuid,character varying,numeric,boolean,boolean,text,text)', '0624084aebeade09d8f569449d8c66b6'),
  ('public.gerar_onda_separacao(uuid,uuid,uuid,uuid[],uuid,uuid,uuid,enum_prioridade_onda,text)', '9c7ac53b4a148e63d05dcaabdf2f9142'),
  ('public.gerar_tarefas_conferencia_entrada(uuid,uuid,uuid)', '37e001e8bd2708fd068a1baa743bc07d'),
  ('public.liberar_armazenagem(uuid,uuid,uuid,text,jsonb,uuid[])', '69143e589b2f795e2e00e80c54ad49d8'),
  ('public.liberar_recebimento_erro_transporte(uuid,uuid,uuid,uuid,text)', '8486693ab2868218131cb09c19fe1f33'),
  ('public.fn_cancelar_movimento_entrada(uuid,uuid)', '41269e2fae84ecb14de3e2ac07481e60'),
  ('public.liberar_onda_separacao(uuid,uuid,uuid,uuid,boolean)', '20af125b15a8bdea287a5743027bec34'),
  ('public.retirar_onda_separacao(uuid,uuid,uuid)', '1d8d7e1efb4344fd5e99a92c208adb71'),
  ('public.fn_cancelar_onda_carregamento(uuid,uuid)', '81d50fdf6fb3c5407f0e0dfd7e7318b9'),
  ('public.separacao_limpar_total(uuid,uuid,uuid,uuid)', '06543c10b5ce6e92746821cae4ab22d5'),
  ('public.separacao_limpar_item(uuid,uuid,uuid,uuid,uuid)', '3e704be293a30f12e18c361f17f12b43'),
  ('public.separacao_conferencia_limpar_total(uuid,uuid,uuid)', 'fcdda78f63782b48e93dfc49cbc7b34f'),
  ('public.separacao_conferencia_limpar_item(uuid,uuid,uuid,uuid)', 'd5e1f33ae7e30de3ddffb9981f1f9efa'),
  ('public.fn_gerar_abastecimento(uuid,uuid,uuid,text,uuid,boolean,jsonb)', '1fdce4c96f9de830c42ba791115f48dd'),
  ('public.fn_inventario_finalizar_geral(uuid,uuid,uuid)', '3ffe9f8de2856e1c758d72b3181cdd3e')
) v(f, e)
order by ok, f;

-- 2. Resumo. Esperado (29/11/2026):
--    ultima_migration 20261127133122 · modulos 452 · permissoes 1494 · perfil_permissao 2565
--    eventos_catalogo 29 · nos_catalogo 11 · api_doc_md5 a7d7dcc03411b953f67fb62acdfe1e3a
--    tabelas_novas_ja_existem 0 · funcoes_novas_ja_existem 0 · sobrecargas_das_acoes 15
--    (se modulos/permissoes/perfil_permissao mudaram por cadastro de perfil no meio tempo, recalcular
--     o esperado do 98 antes de seguir: +156 módulos, +156 permissões, +419 concessões em 29/11)
select json_build_object(
  'ultima_migration', (select max(version) from supabase_migrations.schema_migrations),
  'modulos', (select count(*) from public.modulo),
  'permissoes', (select count(*) from public.permissao),
  'perfil_permissao', (select count(*) from public.perfil_permissao),
  'eventos_catalogo', (select count(*) from integracao.retorno_evento_catalogo),
  'nos_catalogo', (select count(*) from integracao.retorno_no_catalogo),
  'api_doc_md5', (select md5(string_agg(endpoint || metodo || campos::text, '|' order by endpoint, metodo)) from integracao.api_doc),
  'tabelas_novas_ja_existem', (select count(*) from unnest(array['public.movimentacao_interna','public.movimentacao_interna_item',
      'integracao.retorno_importacao','integracao.retorno_importacao_recurso']) t where to_regclass(t) is not null),
  'funcoes_novas_ja_existem', (select count(*) from pg_proc where pronamespace in ('public'::regnamespace, 'integracao'::regnamespace)
      and proname in ('_fn_exigir_acao','fn_seed_permissoes_acoes_operacao','rpc_movimento_entrada_retirar_conferencia',
        'rpc_onda_definir_prioridade','rpc_abastecimento_cancelar','rpc_inventario_liberar_ou_pausar',
        'rpc_ocorrencia_operacional_alterar_status','integracao_retorno_importacao_contrato','fn_retorno_validar_extensoes',
        'integracao_retorno_importacao_disponivel','fn_retorno_movimentacao_emitir')),
  'sobrecargas_das_acoes', (select count(*) from pg_proc where pronamespace = 'public'::regnamespace and proname in (
      'gerar_movimento_entrada','gerar_onda_separacao','gerar_tarefas_conferencia_entrada','liberar_armazenagem',
      'liberar_recebimento_erro_transporte','fn_cancelar_movimento_entrada','liberar_onda_separacao','retirar_onda_separacao',
      'fn_cancelar_onda_carregamento','separacao_limpar_total','separacao_limpar_item','separacao_conferencia_limpar_total',
      'separacao_conferencia_limpar_item','fn_gerar_abastecimento','fn_inventario_finalizar_geral'))
) as resumo;
