-- Foto antes · Ocorrências Fase 1. Somente leitura. Guardar o resultado junto da release.
-- Pré-requisito: Fase 0 aplicada (ocorrencias_f0_ok = true).
select
  exists (select 1 from information_schema.columns where table_name = 'ocorrencia_operacional' and column_name = 'natureza')       as ocorrencias_f0_ok,
  (select count(*) from public.ocorrencia_operacional)                                                                          as ocorrencias,
  (select count(*) from public.tenant)                                                                                          as tenants,
  (select count(*) from public.modulo where codigo like '%ocorrencia%')                                                         as modulos_ocorrencia,
  (select count(*) from public.perfil_menu_config where menu_grupo in ('operacao', 'configuracoes') and not visivel)            as perfis_escondendo_grupos,
  md5(pg_get_functiondef('public._fn_ocorrencia_aplicar_padroes'::regproc))                                                     as hash_padroes,
  md5(pg_get_functiondef('public.fn_provisionar_tenant_completo'::regproc))                                                     as hash_provisionamento,
  (select count(*) from pg_proc where proname like '%_bkp_20261208')                                                            as copias_existentes,
  position('PERFORM public.fn_seed_modulos_lms(p_tenant_id); -- módulo LMS (fase 6)'
           in pg_get_functiondef('public.fn_provisionar_tenant_completo'::regproc)) > 0                                         as ancora_provisionamento_ok;
