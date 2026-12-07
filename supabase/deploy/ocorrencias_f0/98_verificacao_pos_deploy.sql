-- Verificação depois da publicação · Ocorrências Fase 0. Somente leitura.
-- Todos os *_ok devem ser true. Comparar contagens com a foto (00).
select
  (select count(*) from public.ocorrencia_operacional)                                   as ocorrencias,
  (select count(*) from public.ocorrencia_historico)                                     as historico,
  (select count(*) = 0 from public.ocorrencia_operacional where natureza is null)        as natureza_preenchida_ok,
  (select string_agg(natureza || '=' || n, ', ') from
     (select natureza, count(*) n from public.ocorrencia_operacional group by 1) x)      as por_natureza,
  (select count(*) = 0 from public.motivo_ocorrencia where permite_corte and etapa_ocorrencia::text <> 'SEPARACAO') as corte_limpo_ok,
  (select count(*) = 0 from public.motivo_ocorrencia where impede_entrega and etapa_ocorrencia::text <> 'ENTREGA')  as entrega_limpo_ok,
  (select count(*) = 0 from public.motivo_ocorrencia where acao_automatica not in ('NENHUMA', 'BLOQUEAR_ESTOQUE')) as acao_valida_ok,
  (select count(*) = 5 from pg_proc where proname like '%\_bkp\_20261207')             as backups_ok,
  (select count(*) = 2 from pg_proc where proname in ('_fn_cortar_item_separacao_core', 'cortar_item_onda_web')
      and pg_get_functiondef(oid) like '%MOTIVO_INVALIDO_CORTE%')                         as corte_valida_motivo_ok,
  (select count(*) = 1 from pg_trigger where tgname = 'trg_ocorrencia_aplicar_padroes')  as gatilho_padroes_ok,
  (select count(*) = 1 from pg_proc where proname = 'registrar_ocorrencia_operacional'
      and pg_get_function_identity_arguments(oid) like '%p_chave_idempotencia%')         as registrar_novo_ok,
  (select not has_table_privilege('authenticated', 'public.ocorrencia_operacional', 'UPDATE')
      and not has_table_privilege('authenticated', 'public.ocorrencia_historico', 'DELETE')) as escrita_direta_fechada_ok,
  (select count(*) = 10 from pg_policies where tablename in ('ocorrencia_operacional', 'ocorrencia_historico',
      'ocorrencia_anexo', 'motivo_ocorrencia', 'ocorrencia_sla_config'))                  as politicas_ok;
