-- =====================================================================
-- Conferência prévia (SOMENTE LEITURA) — rodar em produção ANTES das migrations 1 a 5.
-- Tudo deve voltar "ok". Se alguma âncora não estiver com 1 ocorrência, PARE: alguém mudou a função
-- desde 11/12/2026 e o pacote precisa ser revisto.
-- =====================================================================

-- 1) Âncoras (esperado: ocorrencias = 1 em todas) e impressão digital do texto atual
WITH alvo(assinatura, ancora, md5_11_12) AS (VALUES
 ('public.separacao_limpar_item(uuid,uuid,uuid,uuid,uuid)',            E'  PERFORM public.assert_tenant_match(p_tenant_id);\n', '440ef54c773f40908077072c2e7a6892'),
 ('public.separacao_limpar_total(uuid,uuid,uuid,uuid)',                E'  PERFORM public.assert_tenant_match(p_tenant_id);\n', '5980e6e7b423a28b612c3926c8a0544b'),
 ('public.separacao_conferencia_limpar_item(uuid,uuid,uuid,uuid)',     E'  PERFORM public.assert_tenant_match(p_tenant_id);\n', '559007dc9d91d7b92168aa0b9bb6a03f'),
 ('public.separacao_conferencia_limpar_total(uuid,uuid,uuid)',         E'  PERFORM public.assert_tenant_match(p_tenant_id);\n', '3db973eabb6e2250dad91a061c95f687'),
 ('public.cortar_item_onda_web(uuid,uuid,uuid,uuid,text)',             E'  PERFORM public.assert_tenant_match(p_tenant_id);\n', '029c8edc4ced0db0b874792ec9e35508'),
 ('public._fn_cortar_item_separacao_core(uuid,uuid,uuid,text,text)',   E'    RETURN public._fn_corte_ret(false, ''TAREFA_NAO_ENCONTRADA'', ''Tarefa não encontrada.'');\n  END IF;\n', '06d702a289a0b6d2087442eba45c1176'),
 ('public.fn_cancelar_saida_por_nf_cancelada(uuid,uuid,uuid,uuid,text)', E'  FOR v_onda IN\n    SELECT ms.id, ms.numero_onda, ms.status::text AS status, ms.empresa_id\n    FROM movimento_saida_documento msd\n', '4c13a24f0896b1946735e186bba8e3a5'),
 ('public.fn_cancelar_saida_por_nf_cancelada(uuid,uuid,uuid,uuid,text)', E'  UPDATE documento_saida\n  SET status = 9,\n', '4c13a24f0896b1946735e186bba8e3a5')
)
SELECT a.assinatura,
       (length(d) - length(replace(d, a.ancora, ''))) / length(a.ancora) AS ocorrencias,
       md5(d) = a.md5_11_12 AS igual_a_11_12,
       CASE WHEN (length(d) - length(replace(d, a.ancora, ''))) / length(a.ancora) = 1 THEN 'ok' ELSE 'PARE' END AS situacao
  FROM alvo a CROSS JOIN LATERAL (SELECT pg_get_functiondef(a.assinatura::regprocedure) d) x;
-- "igual_a_11_12 = false" com ocorrencias = 1 não impede a publicação: só avisa que a função mudou
-- depois da análise. Vale ler o que mudou antes de seguir.

-- 2) Ninguém mais chama as RPCs de limpeza/corte além do que foi mapeado em 11/12
--    (esperado: só fn_cancelar_saida_por_nf_cancelada e as próprias funções de limpeza)
SELECT n.nspname, p.proname
  FROM pg_proc p JOIN pg_namespace n ON n.oid = p.pronamespace
 WHERE n.nspname IN ('public', 'integracao') AND p.prokind = 'f' AND p.proname !~ '_bkp_'
   AND p.prosrc ~ '(separacao_limpar_item|separacao_conferencia_limpar_item|separacao_limpar_total|separacao_conferencia_limpar_total|_fn_cortar_item_separacao_core|cortar_item_onda_web)\('
 ORDER BY 1, 2;

-- 3) Os 2 fluxos que enviam itens existem com esse id e nome (esperado: 2 linhas, ativo = true)
SELECT f.id, f.nome, f.evento, f.ativo, f.versao_publicada
  FROM integracao.retorno_fluxo f
 WHERE (f.id, f.nome) IN (('6a3e19b7-abb7-4fc3-8d13-a1ad68735315'::uuid, 'Separação Finalizada (Corte Parcial)'),
                          ('861c8c3e-df34-4c2c-a8f8-ca07b51ab845'::uuid, 'Separação Finalizada (Corte Total)'));

-- 4) Nós "Atualizar documento" por fluxo e o valor que a migration 2/5 vai gravar
SELECT t.nome AS tenant, f.nome AS fluxo, f.evento, f.ativo,
       CASE WHEN f.id IN ('6a3e19b7-abb7-4fc3-8d13-a1ad68735315', '861c8c3e-df34-4c2c-a8f8-ca07b51ab845') THEN 'automatico' ELSE 'nao' END AS travar_ajustes
  FROM integracao.retorno_fluxo f JOIN tenant t ON t.id = f.tenant_id
 WHERE f.definicao_publicada::text LIKE '%acao.atualizar_documento%' OR f.definicao_rascunho::text LIKE '%acao.atualizar_documento%'
 ORDER BY 1, 2;

-- 5) Prévia da carga inicial: ondas que ficarão travadas, por status (só leitura, mesma regra da trava:
--    nó Atualizar documento executado + algum envio com sucesso, nos 2 fluxos)
WITH tr AS (
  SELECT DISTINCT re.movimento_id
    FROM integracao.retorno_execucao x
    JOIN integracao.retorno_evento re ON re.id = x.evento_id
   WHERE x.fluxo_id IN ('6a3e19b7-abb7-4fc3-8d13-a1ad68735315', '861c8c3e-df34-4c2c-a8f8-ca07b51ab845')
     AND x.modo NOT IN ('teste', 'simulacao') AND x.status IN ('sucesso', 'erro')
     AND EXISTS (SELECT 1 FROM integracao.retorno_execucao_passo p WHERE p.execucao_id = x.id AND p.no_tipo = 'acao.atualizar_documento' AND p.status = 'sucesso')
     AND EXISTS (SELECT 1 FROM integracao.retorno_execucao_passo p WHERE p.execucao_id = x.id AND p.status = 'sucesso' AND (p.no_tipo IN ('acao.provedor', 'acao.webhook') OR (p.no_tipo = 'acao.http' AND upper(coalesce(p.request->>'metodo', 'POST')) NOT IN ('GET', 'HEAD', 'OPTIONS')))))
SELECT ms.status::text AS status_onda, count(*) AS ondas_travadas
  FROM movimento_saida ms JOIN tr ON tr.movimento_id = ms.id
 GROUP BY 1 ORDER BY 1;
-- Referência em 13/12/2026 (consulta GET não conta como envio): 874 ondas no total; abertas: Criada 1, Separado 7,
-- Em conferência 11, Conferido 26. Diferença grande no dia da publicação = PARAR e entender antes da migration 3.
