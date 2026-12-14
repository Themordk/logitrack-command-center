-- =====================================================================
-- Conferência prévia (SOMENTE LEITURA) — rodar em produção ANTES das migrations 1 a 5.
-- Tudo deve voltar "ok" e a parte 3 deve vir vazia. Se alguma âncora não estiver com 1 ocorrência, PARE: alguém mudou a função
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

-- 3) Nenhum nó "Atualizar documento" já tem a opção travar_ajustes (esperado: 0 linhas).
--    Padrão "Não travar" (14/12/2026): o pacote não altera fluxos e nada trava na publicação.
SELECT t.nome AS tenant, f.nome AS fluxo, n->'config'->>'travar_ajustes' AS travar_ajustes
  FROM integracao.retorno_fluxo f JOIN tenant t ON t.id = f.tenant_id,
       jsonb_array_elements(CASE WHEN jsonb_typeof(f.definicao_publicada->'nos') = 'array' THEN f.definicao_publicada->'nos' ELSE '[]'::jsonb END) n
 WHERE n->>'tipo' = 'acao.atualizar_documento' AND (n->'config') ? 'travar_ajustes'
 ORDER BY 1, 2;

-- 4) Fluxos com o nó "Atualizar documento" (informativo: são os candidatos a ligar a trava pelo editor
--    depois da publicação; em 13/12/2026, os que enviam itens eram "Separação Finalizada (Corte Parcial)"
--    e "Separação Finalizada (Corte Total)", da Tiaotruck)
SELECT t.nome AS tenant, f.nome AS fluxo, f.evento, f.ativo
  FROM integracao.retorno_fluxo f JOIN tenant t ON t.id = f.tenant_id
 WHERE f.arquivado_em IS NULL
   AND (f.definicao_publicada::text LIKE '%acao.atualizar_documento%' OR f.definicao_rascunho::text LIKE '%acao.atualizar_documento%')
 ORDER BY 1, 2;
