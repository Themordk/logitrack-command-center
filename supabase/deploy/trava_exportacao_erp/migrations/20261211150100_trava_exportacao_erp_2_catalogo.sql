-- =====================================================================
-- Trava de ajustes após envio de itens ao ERP · 2/5 — Catálogo do nó · 2026-12-11 (revisada em 14/12/2026)
--
-- Decisão do dono (14/12/2026): o padrão é "Não travar". Nenhum fluxo existente é alterado: nó sem a
-- opção travar_ajustes = não trava (_fn_trava_ajuste_modo). Quem configura a exportação liga
-- "Automático" ou "Sempre" no nó dos fluxos que devem travar, e a trava vale das execuções seguintes
-- em diante.
-- Esta migration só atualiza a descrição e o exemplo do nó no catálogo do editor.
-- =====================================================================

UPDATE integracao.retorno_no_catalogo
   SET descricao = 'Declara o resultado da integração deste caminho e grava o marcador da regra no documento. Se escolhido, trava limpeza e corte da onda no WMS depois do envio de itens.',
       config_exemplo = '{"status_integracao": "retornado", "resultado_integracao": "integrado", "marcar_exportado": false, "travar_ajustes": "nao"}'::jsonb
 WHERE tipo = 'acao.atualizar_documento';
