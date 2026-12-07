-- Foto antes da publicação · Ocorrências Fase 0. Somente leitura. Guardar o resultado.
-- Todos os *_ok devem ser true para seguir.
select
  (select count(*) from public.ocorrencia_operacional)                                   as ocorrencias,
  (select count(*) from public.ocorrencia_historico)                                     as historico,
  (select count(*) from public.motivo_ocorrencia)                                        as motivos,
  (select count(*) from public.motivo_ocorrencia where permite_corte and etapa_ocorrencia::text <> 'SEPARACAO') as motivos_corte_fora_separacao,
  (select count(*) from public.motivo_ocorrencia where impede_entrega and etapa_ocorrencia::text <> 'ENTREGA')  as motivos_impede_fora_entrega,
  (select string_agg(coalesce(acao_automatica, 'null') || '=' || n, ', ') from
     (select acao_automatica, count(*) n from public.motivo_ocorrencia group by 1) x)   as acoes_automaticas,
  (select count(*) from public.estoque_geral where quantidade_bloqueada > 0)             as saldos_com_bloqueio,
  -- as duas funções de corte ainda têm o trecho que a migration troca (exatamente 1 vez)
  (select bool_and((length(pg_get_functiondef(p.oid)) - length(replace(pg_get_functiondef(p.oid),
          'WHERE id = p_motivo_ocorrencia AND tenant_id = p_tenant_id;', ''))) / 59 = 1)
     from pg_proc p join pg_namespace n on n.oid = p.pronamespace
    where n.nspname = 'public' and p.proname in ('_fn_cortar_item_separacao_core', 'cortar_item_onda_web')) as corte_trecho_ok,
  (select count(*) = 0 from pg_proc where proname like '%\_bkp\_20261207')             as sem_backup_anterior_ok,
  (select count(*) = 1 from pg_proc where proname = 'registrar_ocorrencia_operacional') as registrar_unico_ok;
