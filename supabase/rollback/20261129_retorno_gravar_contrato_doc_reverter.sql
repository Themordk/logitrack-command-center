-- Reverte 20261129120000_retorno_gravar_contrato_doc.sql
-- Volta a validação de 26/11, remove o contrato e desfaz os ajustes na documentação.
-- Fluxos com o Gravar em modo "campos" deixam de ser montados pelo dispatcher anterior: republique-os com um payload pronto antes.
BEGIN;

CREATE OR REPLACE FUNCTION integracao.fn_retorno_validar_extensoes(p_def jsonb)
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO 'public', 'integracao'
AS $function$
DECLARE
  v_erros  jsonb := '[]'::jsonb;
  v_avisos jsonb := '[]'::jsonb;
  v_nos    jsonb;
  v_lig    jsonb;
  v_gat    jsonb;
  v_ent    text;
  v_imp    boolean;
  v_grav   text;
  v_conf   text;
  r        record;
BEGIN
  IF p_def IS NULL OR jsonb_typeof(p_def) <> 'object' THEN
    RETURN jsonb_build_object('erros', v_erros, 'avisos', v_avisos);
  END IF;
  v_nos := CASE WHEN jsonb_typeof(p_def->'nos') = 'array' THEN p_def->'nos' ELSE '[]'::jsonb END;
  v_lig := CASE WHEN jsonb_typeof(p_def->'ligacoes') = 'array' THEN p_def->'ligacoes' ELSE '[]'::jsonb END;
  v_gat := fn_retorno_no_gatilho(p_def);
  IF v_gat->>'tipo' = 'gatilho.evento' THEN
    SELECT c.entidade INTO v_ent FROM retorno_evento_catalogo c WHERE c.codigo = v_gat #>> '{config,evento}';
  END IF;
  v_imp := v_ent = 'cadastro_importacao';

  FOR r IN SELECT n->>'id' AS id, n->>'tipo' AS tipo, coalesce(n->'config', '{}'::jsonb) AS cfg FROM jsonb_array_elements(v_nos) n LOOP
    IF r.tipo IN ('acao.gravar_logitrack', 'logica.confirmar_usuario') AND NOT coalesce(v_imp, false) THEN
      v_erros := v_erros || jsonb_build_object('codigo', 'NO_SO_IMPORTACAO', 'no_id', r.id,
        'mensagem', 'Este nó só pode ser usado com os eventos "Importar do ERP".');
    END IF;
    IF r.tipo = 'acao.gravar_logitrack' AND r.cfg ? 'corpo_de'
       AND NOT EXISTS (SELECT 1 FROM jsonb_array_elements(v_nos) n2 WHERE n2->>'id' = r.cfg->>'corpo_de' AND n2->>'tipo' = 'dados.payload') THEN
      v_erros := v_erros || jsonb_build_object('codigo', 'CORPO_DE_INVALIDO', 'no_id', r.id,
        'mensagem', '"corpo_de" deve apontar para um nó Montar payload.');
    END IF;
    IF r.tipo = 'logica.confirmar_usuario' THEN
      IF r.cfg ? 'expira_minutos' AND NOT coalesce((r.cfg->>'expira_minutos')::numeric, 0) BETWEEN 1 AND 60 THEN
        v_erros := v_erros || jsonb_build_object('codigo', 'CONFIRMAR_INVALIDO', 'no_id', r.id,
          'mensagem', 'A prévia expira entre 1 e 60 minutos.');
      END IF;
      IF coalesce(r.cfg->>'previa_de', '') <> ''
         AND NOT EXISTS (SELECT 1 FROM jsonb_array_elements(v_nos) n2 WHERE n2->>'id' = r.cfg->>'previa_de'
                         AND n2->>'tipo' IN ('dados.payload', 'acao.http', 'acao.webhook', 'acao.provedor')) THEN
        v_erros := v_erros || jsonb_build_object('codigo', 'CONFIRMAR_INVALIDO', 'no_id', r.id,
          'mensagem', '"previa_de" deve apontar para um nó Montar payload ou Requisição HTTP.');
      END IF;
    END IF;
    IF coalesce(v_imp, false) AND r.tipo = 'logica.aguardar' THEN
      v_erros := v_erros || jsonb_build_object('codigo', 'IMPORTACAO_SEM_AGUARDAR', 'no_id', r.id,
        'mensagem', 'O botão Importar do ERP roda com o usuário esperando: o nó Aguardar não pode ser usado.');
    END IF;
    IF coalesce(v_imp, false) AND r.tipo = 'acao.atualizar_documento' THEN
      v_avisos := v_avisos || jsonb_build_object('codigo', 'IMPORTACAO_SEM_DOCUMENTO', 'no_id', r.id,
        'mensagem', 'Na importação não há documento para atualizar: este nó não terá efeito.');
    END IF;
  END LOOP;

  IF coalesce(v_imp, false) THEN
    IF coalesce(v_gat #>> '{config,modo}', 'imediato') <> 'imediato' THEN
      v_erros := v_erros || jsonb_build_object('codigo', 'IMPORTACAO_MODO', 'no_id', v_gat->>'id',
        'mensagem', 'O botão Importar do ERP roda na hora: use o modo imediato.');
    END IF;
    IF (SELECT count(*) FROM jsonb_array_elements(v_nos) n WHERE n->>'tipo' = 'acao.gravar_logitrack') <> 1 THEN
      v_erros := v_erros || jsonb_build_object('codigo', 'IMPORTACAO_GRAVAR_UNICO',
        'mensagem', 'O fluxo de importação precisa de exatamente um nó "Gravar no LogiTrack".');
    END IF;
    IF (SELECT count(*) FROM jsonb_array_elements(v_nos) n WHERE n->>'tipo' = 'logica.confirmar_usuario') > 1 THEN
      v_erros := v_erros || jsonb_build_object('codigo', 'IMPORTACAO_CONFIRMAR_UNICO',
        'mensagem', 'Use no máximo um nó "Confirmar com o usuário".');
    END IF;
    SELECT n->>'id' INTO v_grav FROM jsonb_array_elements(v_nos) n WHERE n->>'tipo' = 'acao.gravar_logitrack' LIMIT 1;
    SELECT n->>'id' INTO v_conf FROM jsonb_array_elements(v_nos) n WHERE n->>'tipo' = 'logica.confirmar_usuario' LIMIT 1;
    IF v_grav IS NOT NULL AND v_conf IS NOT NULL AND NOT EXISTS (
      WITH RECURSIVE e AS (SELECT l->>'de' AS de, l->>'para' AS para FROM jsonb_array_elements(v_lig) l),
      alc(id, prof) AS (SELECT v_conf, 0 UNION SELECT e.para, alc.prof + 1 FROM alc JOIN e ON e.de = alc.id WHERE alc.prof < 25)
      SELECT 1 FROM alc WHERE alc.id = v_grav) THEN
      v_erros := v_erros || jsonb_build_object('codigo', 'IMPORTACAO_CONFIRMAR_DEPOIS', 'no_id', v_conf,
        'mensagem', 'O nó "Confirmar com o usuário" precisa vir antes do "Gravar no LogiTrack".');
    END IF;
  END IF;

  RETURN jsonb_build_object('erros', v_erros, 'avisos', v_avisos);
END;
$function$;
REVOKE ALL ON FUNCTION integracao.fn_retorno_validar_extensoes(jsonb) FROM public, anon, authenticated;

DROP FUNCTION IF EXISTS public.integracao_retorno_importacao_contrato(text);
DROP FUNCTION IF EXISTS integracao.fn_retorno_importacao_contrato(text);
DROP FUNCTION IF EXISTS integracao._fn_retorno_gravar_faltas(jsonb, jsonb, text);
DROP FUNCTION IF EXISTS integracao._fn_api_doc_campos_arvore(jsonb, text);
DROP FUNCTION IF EXISTS integracao._fn_api_doc_formato(text);

UPDATE integracao.api_doc d
SET campos = (
  SELECT jsonb_agg(c - 'obrigatorio_importacao' ORDER BY o)
  FROM jsonb_array_elements(d.campos) WITH ORDINALITY AS x(c, o)
  WHERE c->>'nome' NOT LIKE 'embalagens[].%'),
    atualizado_em = now()
WHERE d.metodo = 'POST' AND d.ativo AND d.endpoint = '/master-data/produtos';

COMMIT;
