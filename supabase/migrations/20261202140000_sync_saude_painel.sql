-- 20261202140000_sync_saude_painel
-- v1 (2026-12-02): painel de acompanhamento do sync com o ERP (Fase 2, Etapa 0).
-- Uma linha por tenant/empresa/entidade com as últimas 24 h de integracao.sync_log:
-- execuções, sobreposições (execução que começou antes da anterior terminar), erros,
-- parciais, registros lidos e gravados, última conclusão e se há execução em andamento.
-- Somente leitura. Sem mudança de comportamento.
-- Reversão: supabase/rollback/20261202_sync_saude_painel_reverter.sql

CREATE OR REPLACE VIEW integracao.vw_sync_saude
WITH (security_invoker = true) AS
WITH log24 AS (
  SELECT l.tenant_id, l.empresa_id, l.entidade, l.status,
         l.registros_buscados, l.registros_inseridos, l.registros_atualizados, l.registros_erro,
         l.duracao_ms, l.mensagem_erro,
         l.criado_em AS fim,
         l.criado_em - make_interval(secs => coalesce(l.duracao_ms, 0) / 1000.0) AS inicio
  FROM integracao.sync_log l
  WHERE l.criado_em > now() - interval '24 hours'
    AND coalesce(l.disparado_por, 'cron') = 'cron'
),
agg AS (
  SELECT a.tenant_id, a.empresa_id, a.entidade,
         count(*)                                         AS execucoes_24h,
         count(*) FILTER (WHERE EXISTS (
           SELECT 1 FROM log24 b
           WHERE b.tenant_id = a.tenant_id AND b.empresa_id = a.empresa_id AND b.entidade = a.entidade
             AND b.inicio < a.fim AND b.fim > a.inicio AND b.fim <> a.fim))  AS sobrepostas_24h,
         count(*) FILTER (WHERE a.status = 'erro')        AS erros_24h,
         count(*) FILTER (WHERE a.status = 'parcial')     AS parciais_24h,
         count(*) FILTER (WHERE a.mensagem_erro ILIKE '%sendo executada%') AS erros_concorrencia_omie_24h,
         sum(a.registros_buscados)                        AS lidos_24h,
         sum(a.registros_inseridos + a.registros_atualizados) AS processados_24h,
         round(avg(a.duracao_ms) / 1000.0, 1)             AS duracao_media_s,
         max(a.fim)                                       AS ultima_execucao_em
  FROM log24 a
  GROUP BY 1, 2, 3
)
SELECT sc.tenant_id, t.nome AS tenant, sc.empresa_id, sc.modulo, sc.entidade, sc.intervalo_minutos,
       sc.ativo,
       sc.ultimo_sync_em,
       round(extract(epoch FROM now() - sc.ultimo_sync_em) / 60.0, 1) AS minutos_desde_ultimo_sync,
       sc.cursor_state,
       coalesce(a.execucoes_24h, 0)                 AS execucoes_24h,
       coalesce(a.sobrepostas_24h, 0)               AS sobrepostas_24h,
       coalesce(a.erros_24h, 0)                     AS erros_24h,
       coalesce(a.parciais_24h, 0)                  AS parciais_24h,
       coalesce(a.erros_concorrencia_omie_24h, 0)   AS erros_concorrencia_omie_24h,
       coalesce(a.lidos_24h, 0)                     AS lidos_24h,
       coalesce(a.processados_24h, 0)               AS processados_24h,
       a.duracao_media_s,
       a.ultima_execucao_em
FROM integracao.sync_config sc
JOIN public.tenant t ON t.id = sc.tenant_id
LEFT JOIN agg a ON a.tenant_id = sc.tenant_id AND a.empresa_id = sc.empresa_id AND a.entidade = sc.entidade;

COMMENT ON VIEW integracao.vw_sync_saude IS
  'Saúde do sync com o ERP nas últimas 24 h por tenant/empresa/entidade (Fase 2 do plano de performance).';

REVOKE ALL ON integracao.vw_sync_saude FROM PUBLIC, anon, authenticated;
GRANT SELECT ON integracao.vw_sync_saude TO service_role;
