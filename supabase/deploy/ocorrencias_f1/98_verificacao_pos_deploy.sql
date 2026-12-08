-- Verificação depois · Ocorrências Fase 1. Somente leitura. Todos os *_ok devem vir true.
select
  (select count(*) from public.ocorrencia_evento_catalogo) = 19                                                    as catalogo_ok,
  (select count(*) from public.ocorrencia_evento_catalogo where fonte = 'COLETOR' and not obrigatorio) = 7          as eventos_coletor_ok,
  exists (select 1 from pg_trigger where tgname = 'trg_ocorrencia_evento_log' and not tgenabled = 'D')             as gatilho_eventos_ok,
  position('PG_CONTEXT' in pg_get_functiondef('public._fn_ocorrencia_aplicar_padroes'::regproc)) > 0               as padroes_novos_ok,
  position('fn_seed_modulos_ocorrencias' in pg_get_functiondef('public.fn_provisionar_tenant_completo'::regproc)) > 0 as provisionamento_ok,
  (select count(*) from public.tenant t where not exists
     (select 1 from public.modulo m where m.tenant_id = t.id and m.codigo = 'web.ocorrencias.regras')) = 0          as modulo_em_todos_ok,
  not exists (select 1 from public.modulo where (codigo like 'web.atividades.ocorrencias%' or codigo in
     ('web.config.motivos-ocorrencia', 'web.config.ocorrencia-sla')) and menu_grupo <> 'ocorrencias')              as menu_ok,
  (select count(*) from pg_proc where proname like '%_bkp_20261208') = 2                                           as copias_ok,
  (select bool_and(relrowsecurity) from pg_class where relname in
     ('ocorrencia_evento_catalogo', 'ocorrencia_regra', 'ocorrencia_regra_historico', 'ocorrencia_evento'))        as rls_ok,
  not has_table_privilege('authenticated', 'public.ocorrencia_evento', 'INSERT')
    and not has_table_privilege('authenticated', 'public.ocorrencia_regra', 'UPDATE')
    and not has_table_privilege('anon', 'public.ocorrencia_evento', 'SELECT')                                      as escrita_fechada_ok,
  not has_function_privilege('authenticated', 'public._fn_ocorrencia_regra_efetiva(uuid, uuid, text)', 'EXECUTE')
    and has_function_privilege('authenticated', 'public.fn_ocorrencia_disparar(text, jsonb)', 'EXECUTE')
    and not has_function_privilege('anon', 'public.fn_ocorrencia_disparar(text, jsonb)', 'EXECUTE')                as funcoes_ok,
  (select count(*) from public.ocorrencia_operacional where evento_codigo is null)                                 as antigas_sem_evento_info;
