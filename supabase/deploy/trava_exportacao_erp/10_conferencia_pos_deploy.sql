-- =====================================================================
-- Conferência pós-publicação (SOMENTE LEITURA) — rodar logo depois das migrations 1 a 5.
-- =====================================================================

-- 1) Peças no lugar (esperado: 7 | 7 | 2 | 1 | 0)
--    O último número conta nós "Atualizar documento" publicados que travam: 0 na publicação (padrão "Não travar").
SELECT
  (SELECT count(*) FROM unnest(ARRAY[
     'public.separacao_limpar_item(uuid,uuid,uuid,uuid,uuid)',
     'public.separacao_limpar_total(uuid,uuid,uuid,uuid)',
     'public.separacao_conferencia_limpar_item(uuid,uuid,uuid,uuid)',
     'public.separacao_conferencia_limpar_total(uuid,uuid,uuid)',
     'public.cortar_item_onda_web(uuid,uuid,uuid,uuid,text)',
     'public._fn_cortar_item_separacao_core(uuid,uuid,uuid,text,text)',
     'public.fn_cancelar_saida_por_nf_cancelada(uuid,uuid,uuid,uuid,text)']) a
    WHERE position('[trava-exportacao-erp 2026-12-11]' IN pg_get_functiondef(a::regprocedure)) > 0) AS rpcs_com_trava,
  (SELECT count(*) FROM pg_proc p JOIN pg_namespace n ON n.oid = p.pronamespace
    WHERE n.nspname = 'public' AND p.proname LIKE '%\_bkp\_20261211') AS copias_rpcs,
  (SELECT count(*) FROM pg_trigger WHERE tgname IN ('trg_zz_retorno_execucao_trava_ajuste_ins', 'trg_zz_retorno_execucao_trava_ajuste_upd')) AS gatilhos_retorno,
  (SELECT count(*) FROM pg_trigger WHERE tgname = 'trg_tarefa_execucao_trava_exportacao_erp') AS gatilho_limpeza,
  (SELECT count(*)
     FROM integracao.retorno_fluxo f,
          jsonb_array_elements(CASE WHEN jsonb_typeof(f.definicao_publicada->'nos') = 'array' THEN f.definicao_publicada->'nos' ELSE '[]'::jsonb END) n
    WHERE n->>'tipo' = 'acao.atualizar_documento'
      AND public._fn_trava_ajuste_modo(coalesce(n->'config', '{}'::jsonb)) <> 'nao') AS nos_que_travam;

-- 2) Fluxos publicados que travam (esperado na publicação: nenhum; depois, os que forem ligados no editor)
SELECT t.nome AS tenant, f.nome AS fluxo, f.evento
  FROM integracao.retorno_fluxo f JOIN tenant t ON t.id = f.tenant_id
 WHERE public._fn_trava_ajuste_definicao_trava(f.definicao_publicada)
 ORDER BY 1, 2;

-- 3) Travas por origem e ondas travadas por status (esperado na publicação: nenhuma linha)
SELECT origem, count(*) AS pedidos_x_onda, count(DISTINCT movimento_saida_id) AS ondas
  FROM public.documento_saida_trava_ajuste GROUP BY 1;
SELECT ms.status::text AS status_onda, count(DISTINCT ms.id) AS ondas_travadas
  FROM public.documento_saida_trava_ajuste t JOIN movimento_saida ms ON ms.id = t.movimento_saida_id
 GROUP BY 1 ORDER BY 1;

-- 4) Permissões (esperado: f, f, t, t, f, t, f)
SELECT has_function_privilege('authenticated', 'public._fn_onda_exportacao_erp(uuid,uuid)', 'EXECUTE')         AS diag_authenticated,
       has_function_privilege('anon',          'public._fn_onda_trava_exportacao(uuid,uuid,text)', 'EXECUTE')  AS trava_anon,
       has_function_privilege('authenticated', 'public._fn_onda_trava_exportacao(uuid,uuid,text)', 'EXECUTE')  AS trava_authenticated,
       has_function_privilege('authenticated', 'public.rpc_onda_trava_exportacao(uuid)', 'EXECUTE')            AS rpc_authenticated,
       has_table_privilege('authenticated', 'public.documento_saida_trava_ajuste', 'INSERT')                   AS tabela_insert_authenticated,
       has_table_privilege('authenticated', 'public.documento_saida_trava_ajuste', 'SELECT')                   AS tabela_select_authenticated,
       has_function_privilege('authenticated', 'public._fn_retorno_execucao_aplicar_trava(uuid,text)', 'EXECUTE') AS aplicar_authenticated;

-- 5) Acompanhamento diário (a partir de amanhã)
-- 5a) Execuções de hoje que deviam travar e não travaram (esperado: 0 linhas)
SELECT x.id AS execucao_id, f.nome AS fluxo, x.status, x.finalizado_em
  FROM integracao.retorno_execucao x
  JOIN integracao.retorno_fluxo f ON f.id = x.fluxo_id
  JOIN integracao.retorno_fluxo_versao v ON v.fluxo_id = x.fluxo_id AND v.versao = x.fluxo_versao
 WHERE x.entidade = 'documento_saida' AND x.modo NOT IN ('teste', 'simulacao', 'lote')
   AND x.status IN ('sucesso', 'erro') AND x.finalizado_em >= date_trunc('day', now())
   AND public._fn_trava_ajuste_definicao_trava(v.definicao)
   AND EXISTS (SELECT 1 FROM integracao.retorno_execucao_passo p WHERE p.execucao_id = x.id AND p.no_tipo = 'acao.atualizar_documento' AND p.status = 'sucesso')
   AND EXISTS (SELECT 1 FROM integracao.retorno_execucao_passo p WHERE p.execucao_id = x.id AND p.status = 'sucesso' AND (p.no_tipo IN ('acao.provedor', 'acao.webhook') OR (p.no_tipo = 'acao.http' AND upper(coalesce(p.request->>'metodo', 'POST')) NOT IN ('GET', 'HEAD', 'OPTIONS'))))
   AND NOT EXISTS (SELECT 1 FROM public.documento_saida_trava_ajuste t WHERE t.execucao_id = x.id);

-- 5b) Limpezas e cortes feitos depois da trava, últimos 7 dias (esperado: 0, exceto NF cancelada no ERP)
WITH aj AS (
  SELECT msi.movimento_saida_id, te.cancelado_em AS em, te.cancelado_origem AS tipo
    FROM tarefa_execucao te JOIN tarefa tk ON tk.id = te.tarefa_id
    JOIN movimento_saida_item msi ON msi.id = tk.id_documento_origem
   WHERE te.cancelado_origem LIKE 'LIMPEZA%' AND te.cancelado_em >= date_trunc('day', now()) - interval '7 days'
  UNION ALL
  SELECT a.movimento_saida_id, a.utilizada_em, 'CORTE'
    FROM separacao_corte_autorizacao a
   WHERE a.status = 'UTILIZADA' AND a.utilizada_em >= date_trunc('day', now()) - interval '7 days')
SELECT (aj.em AT TIME ZONE 'America/Fortaleza')::date AS dia, aj.tipo, count(*) AS ajustes_depois_da_trava
  FROM aj
 WHERE EXISTS (SELECT 1 FROM public.documento_saida_trava_ajuste t WHERE t.movimento_saida_id = aj.movimento_saida_id AND t.travado_em < aj.em)
 GROUP BY 1, 2 ORDER BY 1 DESC, 2;
