-- =====================================================================
-- Trava de ajustes após envio de itens ao ERP · 2/5 — Opção nos nós existentes · 2026-12-11
--
-- Grava config.travar_ajustes em TODOS os nós "Atualizar documento" que ainda não têm a chave
-- (rascunho, publicado e todas as versões, porque reprocessar usa a versão da execução):
--   'automatico' nos fluxos que enviam dados de itens (lista abaixo, aprovada em 11/12/2026);
--   'nao'        em todos os outros (mantém o comportamento de hoje: não travam).
-- Nós criados depois disso vêm com 'automatico' (padrão do editor e do banco).
-- Cópia das definições antes da mudança: integracao._bkp_trava_ajuste_20261211.
-- O updated_at dos fluxos não é tocado (a mudança não é uma edição do usuário).
-- =====================================================================

-- Fluxos que enviam dados de itens ao ERP e devem travar (Tiaotruck, confirmado pelo dono em 11/12/2026)
DROP TABLE IF EXISTS pg_temp._trava_fluxos_itens;
CREATE TEMP TABLE _trava_fluxos_itens (fluxo_id uuid PRIMARY KEY, nome text);
INSERT INTO _trava_fluxos_itens VALUES
  ('6a3e19b7-abb7-4fc3-8d13-a1ad68735315', 'Separação Finalizada (Corte Parcial)'),
  ('861c8c3e-df34-4c2c-a8f8-ca07b51ab845', 'Separação Finalizada (Corte Total)');

-- Confere os 2 fluxos pelo id; se não achar (ex.: banco de QA, ids diferentes), procura pelo nome.
-- Sem os 2 fluxos, para tudo — a não ser no QA, com: SET trava.permitir_sem_fluxos = 'on';
DO $do$
DECLARE v_n int;
BEGIN
  SELECT count(*) INTO v_n FROM _trava_fluxos_itens t JOIN integracao.retorno_fluxo f ON f.id = t.fluxo_id AND f.nome = t.nome;
  IF v_n = 2 THEN
    RETURN;
  END IF;
  DELETE FROM _trava_fluxos_itens;
  INSERT INTO _trava_fluxos_itens
  SELECT f.id, f.nome FROM integracao.retorno_fluxo f
   WHERE f.nome IN ('Separação Finalizada (Corte Parcial)', 'Separação Finalizada (Corte Total)') AND f.arquivado_em IS NULL;
  GET DIAGNOSTICS v_n = ROW_COUNT;
  IF v_n = 0 AND coalesce(current_setting('trava.permitir_sem_fluxos', true), '') <> 'on' THEN
    RAISE EXCEPTION 'trava-exportacao-erp: os fluxos de itens (Corte Parcial e Corte Total) não foram encontrados. Nada foi aplicado.';
  END IF;
  RAISE NOTICE 'trava-exportacao-erp: fluxos de itens localizados pelo nome: %.', v_n;
END
$do$;

-- Cópia de segurança
CREATE TABLE IF NOT EXISTS integracao._bkp_trava_ajuste_20261211 (
  tabela    text NOT NULL,
  id        uuid NOT NULL,
  coluna    text NOT NULL,
  definicao jsonb,
  copiado_em timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (tabela, id, coluna)
);
REVOKE ALL ON integracao._bkp_trava_ajuste_20261211 FROM PUBLIC, anon, authenticated;

INSERT INTO integracao._bkp_trava_ajuste_20261211 (tabela, id, coluna, definicao)
SELECT 'retorno_fluxo', f.id, 'definicao_rascunho', f.definicao_rascunho FROM integracao.retorno_fluxo f
UNION ALL SELECT 'retorno_fluxo', f.id, 'definicao_publicada', f.definicao_publicada FROM integracao.retorno_fluxo f
UNION ALL SELECT 'retorno_fluxo_versao', v.id, 'definicao', v.definicao FROM integracao.retorno_fluxo_versao v
ON CONFLICT DO NOTHING;

-- Acrescenta a chave nos nós "Atualizar documento" que ainda não a têm
CREATE OR REPLACE FUNCTION pg_temp.fn_def_com_trava(p_def jsonb, p_valor text)
RETURNS jsonb
LANGUAGE sql
IMMUTABLE
AS $function$
  SELECT CASE
    WHEN p_def IS NULL OR jsonb_typeof(p_def->'nos') IS DISTINCT FROM 'array' THEN p_def
    ELSE jsonb_set(p_def, '{nos}', (
      SELECT coalesce(jsonb_agg(
               CASE WHEN n->>'tipo' = 'acao.atualizar_documento'
                         AND NOT (coalesce(n->'config', '{}'::jsonb) ? 'travar_ajustes')
                    THEN jsonb_set(n, '{config}', coalesce(n->'config', '{}'::jsonb) || jsonb_build_object('travar_ajustes', p_valor))
                    ELSE n END
               ORDER BY o), '[]'::jsonb)
        FROM jsonb_array_elements(p_def->'nos') WITH ORDINALITY a(n, o)))
  END;
$function$;

ALTER TABLE integracao.retorno_fluxo DISABLE TRIGGER trg_retorno_fluxo_updated_at;

UPDATE integracao.retorno_fluxo f
   SET definicao_rascunho  = pg_temp.fn_def_com_trava(f.definicao_rascunho,
                               CASE WHEN f.id IN (SELECT fluxo_id FROM _trava_fluxos_itens) THEN 'automatico' ELSE 'nao' END),
       definicao_publicada = pg_temp.fn_def_com_trava(f.definicao_publicada,
                               CASE WHEN f.id IN (SELECT fluxo_id FROM _trava_fluxos_itens) THEN 'automatico' ELSE 'nao' END)
 WHERE f.definicao_rascunho::text LIKE '%acao.atualizar_documento%'
    OR f.definicao_publicada::text LIKE '%acao.atualizar_documento%';

ALTER TABLE integracao.retorno_fluxo ENABLE TRIGGER trg_retorno_fluxo_updated_at;

UPDATE integracao.retorno_fluxo_versao v
   SET definicao = pg_temp.fn_def_com_trava(v.definicao,
                     CASE WHEN v.fluxo_id IN (SELECT fluxo_id FROM _trava_fluxos_itens) THEN 'automatico' ELSE 'nao' END)
 WHERE v.definicao::text LIKE '%acao.atualizar_documento%';

-- Conferência: nenhum nó "Atualizar documento" ficou sem a chave
DO $do$
DECLARE v_sem int; v_auto int;
BEGIN
  SELECT count(*) INTO v_sem
    FROM (SELECT f.definicao_rascunho AS d FROM integracao.retorno_fluxo f
          UNION ALL SELECT f.definicao_publicada FROM integracao.retorno_fluxo f
          UNION ALL SELECT v.definicao FROM integracao.retorno_fluxo_versao v) x,
         jsonb_array_elements(CASE WHEN jsonb_typeof(x.d->'nos') = 'array' THEN x.d->'nos' ELSE '[]'::jsonb END) n
   WHERE n->>'tipo' = 'acao.atualizar_documento' AND NOT (coalesce(n->'config', '{}'::jsonb) ? 'travar_ajustes');
  IF v_sem > 0 THEN
    RAISE EXCEPTION 'trava-exportacao-erp: % nó(s) Atualizar documento ficaram sem travar_ajustes.', v_sem;
  END IF;

  SELECT count(*) INTO v_auto
    FROM integracao.retorno_fluxo f
   WHERE public._fn_trava_ajuste_definicao_trava(f.definicao_publicada);
  RAISE NOTICE 'trava-exportacao-erp: fluxos publicados que travam = % (esperado: 2, salvo se já houver nós novos com a opção).', v_auto;
END
$do$;

-- Catálogo do nó (descrição e exemplo)
UPDATE integracao.retorno_no_catalogo
   SET descricao = 'Declara o resultado da integração deste caminho, grava o marcador da regra no documento e, quando o caminho envia dados de itens, trava limpeza e corte da onda no WMS.',
       config_exemplo = '{"status_integracao": "retornado", "resultado_integracao": "integrado", "marcar_exportado": false, "travar_ajustes": "automatico"}'::jsonb
 WHERE tipo = 'acao.atualizar_documento';

DROP TABLE IF EXISTS pg_temp._trava_fluxos_itens;
