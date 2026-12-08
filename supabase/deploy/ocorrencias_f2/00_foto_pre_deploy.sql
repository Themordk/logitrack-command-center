-- Foto antes · Ocorrências Fase 2. Somente leitura. Pré-requisito: Fase 1 aplicada.
select
  to_regclass('public.ocorrencia_evento_catalogo') is not null      as ocorrencias_f1_ok,
  (select count(*) from public.ocorrencia_evento_catalogo)          as eventos_catalogo,
  to_regclass('public.ocorrencia_ponto_config') is null              as pontos_ainda_nao_existem,
  (select count(*) from public.ocorrencia_evento)                    as eventos_registrados;
