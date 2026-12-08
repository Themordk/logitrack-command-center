-- Verificação depois · Ocorrências Fase 2. Somente leitura. Todos os *_ok devem vir true.
select
  (select count(*) from public.ocorrencia_evento_catalogo) = 21                                         as catalogo_ok,
  (select count(*) from public.ocorrencia_evento_catalogo where fonte = 'COLETOR') = 9                  as leituras_coletor_ok,
  (select count(*) from public.ocorrencia_ponto_catalogo where ativo) = 6                               as pontos_ok,
  (select bool_and(relrowsecurity) from pg_class where relname in ('ocorrencia_ponto_catalogo', 'ocorrencia_ponto_config')) as rls_ok,
  not has_table_privilege('authenticated', 'public.ocorrencia_ponto_config', 'INSERT')
    and not has_table_privilege('anon', 'public.ocorrencia_ponto_config', 'SELECT')                     as escrita_fechada_ok,
  has_function_privilege('authenticated', 'public.rpc_coletor_ocorrencia_pontos(uuid)', 'EXECUTE')
    and not has_function_privilege('authenticated', 'public._fn_ocorrencia_pontos_efetivos(uuid, uuid)', 'EXECUTE')
    and not has_function_privilege('anon', 'public.rpc_ocorrencia_ponto_salvar(text, uuid, boolean)', 'EXECUTE') as funcoes_ok;
