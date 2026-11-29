-- =============================================================================
-- Retorno ao ERP · nó "Gravar no LogiTrack" com os campos do cadastro (29/11/2026)
--
-- Fonte única do contrato = documentação da API (integracao.api_doc / api_doc_enum),
-- a mesma que alimenta a página de documentação para desenvolvedores. Nada é copiado:
--   integracao._fn_api_doc_campos_arvore  campos "itens[].lotes[].lote" -> árvore
--   integracao_retorno_importacao_contrato  contrato do evento importar.* (editor e dispatcher)
--   integracao._fn_retorno_gravar_faltas  obrigatórios sem mapeamento no nó
--   integracao.fn_retorno_validar_extensoes  + GRAVAR_CAMPO_OBRIGATORIO / GRAVAR_SEM_CONTRATO
--
-- Chaves opcionais aceitas em cada item de api_doc.campos (a página ignora o que não conhece):
--   obrigatorio_importacao  true = obrigatório no botão Importar do ERP, mesmo opcional na API
--   enum                    categoria de api_doc_enum (padrão: o próprio nome quando tipo = enum)
--   padrao                  valor sugerido no editor
--
-- Documentação (dados): tipo_controle obrigatório no Importar do ERP; embalagens[] com
-- subcampos estruturados (antes só no texto da descrição).
-- Reversão: supabase/rollback/20261129_retorno_gravar_contrato_doc_reverter.sql
-- =============================================================================

-- ---------- 1. árvore de campos a partir da documentação ----------
CREATE OR REPLACE FUNCTION integracao._fn_api_doc_formato(p_tipo text)
 RETURNS text
 LANGUAGE sql
 IMMUTABLE
 SET search_path TO 'public', 'integracao'
AS $function$
  SELECT CASE
    WHEN lower(coalesce(p_tipo, '')) IN ('decimal', 'number', 'numeric', 'numero') THEN 'numero'
    WHEN lower(coalesce(p_tipo, '')) IN ('integer', 'int', 'inteiro') THEN 'inteiro'
    WHEN lower(coalesce(p_tipo, '')) IN ('boolean', 'bool', 'booleano') THEN 'booleano'
    WHEN lower(coalesce(p_tipo, '')) IN ('array', 'object', 'objeto') THEN NULL
    ELSE 'texto'
  END;
$function$;

CREATE OR REPLACE FUNCTION integracao._fn_api_doc_campos_arvore(p_campos jsonb, p_prefixo text DEFAULT '')
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE
 SET search_path TO 'public', 'integracao'
AS $function$
DECLARE
  v_out jsonb := '[]'::jsonb;
  r     record;
  v_cat text;
  v_lista boolean;
BEGIN
  IF p_campos IS NULL OR jsonb_typeof(p_campos) <> 'array' THEN
    RETURN v_out;
  END IF;
  FOR r IN
    SELECT x.c, x.ord, x.c->>'nome' AS nome, substr(x.c->>'nome', length(p_prefixo) + 1) AS local,
           lower(coalesce(x.c->>'tipo', 'string')) AS tipo
    FROM jsonb_array_elements(p_campos) WITH ORDINALITY AS x(c, ord)
    WHERE coalesce(x.c->>'nome', '') <> ''
      AND left(x.c->>'nome', length(p_prefixo)) = p_prefixo
      AND length(x.c->>'nome') > length(p_prefixo)
      AND position('[].' IN substr(x.c->>'nome', length(p_prefixo) + 1)) = 0
      AND position('.' IN substr(x.c->>'nome', length(p_prefixo) + 1)) = 0
    ORDER BY x.ord
  LOOP
    v_lista := r.tipo = 'array' OR EXISTS (
      SELECT 1 FROM jsonb_array_elements(p_campos) y WHERE left(y->>'nome', length(r.nome) + 3) = r.nome || '[].');
    v_cat := coalesce(r.c->>'enum', CASE WHEN r.tipo = 'enum' THEN r.local END);
    v_out := v_out || jsonb_build_object(
      'nome', r.local,
      'caminho', r.nome,
      'tipo', r.c->>'tipo',
      'formato', CASE WHEN v_lista THEN NULL ELSE integracao._fn_api_doc_formato(r.tipo) END,
      'descricao', r.c->>'descricao',
      'obrigatorio', coalesce((r.c->>'obrigatorio')::boolean, false),
      'obrigatorio_importacao', coalesce((r.c->>'obrigatorio_importacao')::boolean, false),
      'obrigatorio_efetivo', coalesce((r.c->>'obrigatorio')::boolean, false) OR coalesce((r.c->>'obrigatorio_importacao')::boolean, false),
      'padrao', r.c->'padrao',
      'valores', CASE WHEN v_cat IS NULL THEN '[]'::jsonb ELSE (
        SELECT coalesce(jsonb_agg(jsonb_build_object('valor', e.valor, 'descricao', e.descricao) ORDER BY e.ordem, e.valor), '[]'::jsonb)
        FROM integracao.api_doc_enum e WHERE e.ativo AND e.categoria = v_cat) END,
      'lista', v_lista,
      'campos', CASE WHEN v_lista THEN integracao._fn_api_doc_campos_arvore(p_campos, r.nome || '[].') ELSE '[]'::jsonb END);
  END LOOP;
  RETURN v_out;
END;
$function$;
REVOKE ALL ON FUNCTION integracao._fn_api_doc_formato(text) FROM public, anon, authenticated;
REVOKE ALL ON FUNCTION integracao._fn_api_doc_campos_arvore(jsonb, text) FROM public, anon, authenticated;

-- ---------- 2. contrato do evento (editor e dispatcher) ----------
CREATE OR REPLACE FUNCTION integracao.fn_retorno_importacao_contrato(p_evento text)
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO 'public', 'integracao'
AS $function$
DECLARE
  v_rec record;
  v_doc record;
BEGIN
  SELECT r.evento, r.rota, r.tela INTO v_rec FROM integracao.retorno_importacao_recurso r WHERE r.evento = p_evento;
  IF NOT FOUND THEN
    RETURN NULL;
  END IF;
  SELECT d.id, d.campos, d.atualizado_em, d.versao_desde INTO v_doc
  FROM integracao.api_doc d
  WHERE d.ativo AND d.metodo = 'POST' AND d.endpoint = '/' || v_rec.rota
  ORDER BY d.ordem NULLS LAST, d.id
  LIMIT 1;
  RETURN jsonb_build_object(
    'evento', v_rec.evento, 'rota', v_rec.rota, 'endpoint', '/' || v_rec.rota, 'tela', v_rec.tela,
    'documentado', v_doc.id IS NOT NULL, 'doc_atualizado_em', v_doc.atualizado_em, 'versao_desde', v_doc.versao_desde,
    'campos', CASE WHEN v_doc.id IS NULL THEN '[]'::jsonb ELSE integracao._fn_api_doc_campos_arvore(v_doc.campos, '') END);
END;
$function$;
REVOKE ALL ON FUNCTION integracao.fn_retorno_importacao_contrato(text) FROM public, anon, authenticated;

-- RPC: a documentação da API é a mesma para todos os clientes (sem dado de tenant).
CREATE OR REPLACE FUNCTION public.integracao_retorno_importacao_contrato(p_evento text)
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO 'public', 'integracao'
AS $function$
DECLARE
  v jsonb;
BEGIN
  IF coalesce(auth.role(), '') <> 'service_role' AND public.get_current_tenant() IS NULL THEN
    RAISE EXCEPTION USING ERRCODE = 'P0001', MESSAGE = 'SESSAO_SEM_TENANT: Sessão sem empresa válida. Entre novamente.';
  END IF;
  v := integracao.fn_retorno_importacao_contrato(p_evento);
  IF v IS NULL THEN
    RAISE EXCEPTION USING ERRCODE = 'P0001', MESSAGE = 'RETORNO_IMPORTACAO_EVENTO_INVALIDO: ' || coalesce(p_evento, '(vazio)') || ' não é um evento Importar do ERP.';
  END IF;
  RETURN v;
END;
$function$;
REVOKE ALL ON FUNCTION public.integracao_retorno_importacao_contrato(text) FROM public, anon;
GRANT EXECUTE ON FUNCTION public.integracao_retorno_importacao_contrato(text) TO authenticated, service_role;

-- ---------- 3. obrigatórios sem mapeamento ----------
CREATE OR REPLACE FUNCTION integracao._fn_retorno_gravar_faltas(p_map jsonb, p_contrato jsonb, p_prefixo text DEFAULT '')
 RETURNS text[]
 LANGUAGE plpgsql
 IMMUTABLE
 SET search_path TO 'public', 'integracao'
AS $function$
DECLARE
  c      jsonb;
  m      jsonb;
  v_tipo text;
  v_ok   boolean;
  v_out  text[] := '{}';
BEGIN
  FOR c IN SELECT x FROM jsonb_array_elements(CASE WHEN jsonb_typeof(p_contrato) = 'array' THEN p_contrato ELSE '[]'::jsonb END) x LOOP
    m := NULL;
    SELECT x INTO m FROM jsonb_array_elements(CASE WHEN jsonb_typeof(p_map) = 'array' THEN p_map ELSE '[]'::jsonb END) x
    WHERE x->>'campo' = c->>'nome' LIMIT 1;
    v_tipo := coalesce(m->>'tipo', 'caminho');
    v_ok := m IS NOT NULL AND CASE
      WHEN v_tipo = 'fixo' THEN coalesce(m->'valor', 'null'::jsonb) <> 'null'::jsonb AND coalesce(m->>'valor', '') <> ''
      WHEN v_tipo = 'objeto' THEN true
      ELSE btrim(coalesce(m->>'valor', '')) <> ''
    END;
    IF coalesce((c->>'obrigatorio_efetivo')::boolean, false) AND NOT v_ok THEN
      v_out := v_out || (p_prefixo || (c->>'nome'));
    END IF;
    IF coalesce((c->>'lista')::boolean, false) AND v_ok AND v_tipo = 'lista' THEN
      v_out := v_out || integracao._fn_retorno_gravar_faltas(m->'campos', c->'campos', p_prefixo || (c->>'nome') || '[].');
    END IF;
  END LOOP;
  RETURN v_out;
END;
$function$;
REVOKE ALL ON FUNCTION integracao._fn_retorno_gravar_faltas(jsonb, jsonb, text) FROM public, anon, authenticated;

-- ---------- 4. validação dos fluxos (recria a versão de 26/11 com os itens novos) ----------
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
  v_contr  jsonb;
  v_falta  text;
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
    IF r.tipo = 'acao.gravar_logitrack' AND coalesce(r.cfg->>'modo', CASE WHEN r.cfg ? 'campos' THEN 'campos' ELSE 'payload' END) = 'payload'
       AND r.cfg ? 'corpo_de'
       AND NOT EXISTS (SELECT 1 FROM jsonb_array_elements(v_nos) n2 WHERE n2->>'id' = r.cfg->>'corpo_de' AND n2->>'tipo' = 'dados.payload') THEN
      v_erros := v_erros || jsonb_build_object('codigo', 'CORPO_DE_INVALIDO', 'no_id', r.id,
        'mensagem', '"corpo_de" deve apontar para um nó Montar payload.');
    END IF;
    -- 29/11: campos do cadastro vindos da documentação da API
    IF r.tipo = 'acao.gravar_logitrack' AND coalesce(v_imp, false)
       AND coalesce(r.cfg->>'modo', CASE WHEN r.cfg ? 'campos' THEN 'campos' ELSE 'payload' END) = 'campos' THEN
      v_contr := integracao.fn_retorno_importacao_contrato(v_gat #>> '{config,evento}');
      IF v_contr IS NULL OR jsonb_array_length(coalesce(v_contr->'campos', '[]'::jsonb)) = 0 THEN
        v_erros := v_erros || jsonb_build_object('codigo', 'GRAVAR_SEM_CONTRATO', 'no_id', r.id,
          'mensagem', 'A documentação da API não tem os campos desta rota. Cadastre-os na documentação ou use um payload pronto.');
      ELSE
        FOREACH v_falta IN ARRAY integracao._fn_retorno_gravar_faltas(r.cfg->'campos', v_contr->'campos') LOOP
          v_erros := v_erros || jsonb_build_object('codigo', 'GRAVAR_CAMPO_OBRIGATORIO', 'no_id', r.id, 'campo', v_falta,
            'mensagem', format('Preencha o campo obrigatório "%s" no nó Gravar no LogiTrack.', v_falta));
        END LOOP;
      END IF;
    END IF;
    IF r.tipo = 'logica.confirmar_usuario' THEN
      IF r.cfg ? 'expira_minutos' AND NOT coalesce((r.cfg->>'expira_minutos')::numeric, 0) BETWEEN 1 AND 60 THEN
        v_erros := v_erros || jsonb_build_object('codigo', 'CONFIRMAR_INVALIDO', 'no_id', r.id,
          'mensagem', 'A prévia expira entre 1 e 60 minutos.');
      END IF;
      IF coalesce(r.cfg->>'previa_de', '') <> ''
         AND NOT EXISTS (SELECT 1 FROM jsonb_array_elements(v_nos) n2 WHERE n2->>'id' = r.cfg->>'previa_de'
                         AND n2->>'tipo' IN ('dados.payload', 'acao.http', 'acao.webhook', 'acao.provedor', 'acao.gravar_logitrack')) THEN
        v_erros := v_erros || jsonb_build_object('codigo', 'CONFIRMAR_INVALIDO', 'no_id', r.id,
          'mensagem', '"previa_de" deve apontar para um nó Montar payload, Requisição HTTP ou Gravar no LogiTrack.');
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

-- ---------- 5. documentação (dados) ----------
-- tipo_controle: obrigatório no Importar do ERP (a API segue aceitando sem ele, v1.12).
UPDATE integracao.api_doc d
SET campos = (
  SELECT jsonb_agg(CASE WHEN c->>'nome' = 'tipo_controle' THEN c || '{"obrigatorio_importacao": true}'::jsonb ELSE c END ORDER BY o)
  FROM jsonb_array_elements(d.campos) WITH ORDINALITY AS x(c, o)),
    atualizado_em = now()
WHERE d.metodo = 'POST' AND d.ativo AND d.endpoint = '/master-data/produtos'
  AND EXISTS (SELECT 1 FROM jsonb_array_elements(d.campos) c WHERE c->>'nome' = 'tipo_controle'
              AND NOT coalesce((c->>'obrigatorio_importacao')::boolean, false));

-- embalagens[]: subcampos estruturados (antes só no texto da descrição de "embalagens").
UPDATE integracao.api_doc d
SET campos = d.campos || (
  SELECT jsonb_agg(n.c ORDER BY n.o)
  FROM (VALUES
    (1, '{"nome": "embalagens[].codigo_erp", "tipo": "string", "descricao": "Código da embalagem no ERP. Se ausente, o EAN é usado.", "obrigatorio": false}'::jsonb),
    (2, '{"nome": "embalagens[].ean", "tipo": "string", "descricao": "Código de barras (EAN/GTIN) da embalagem.", "obrigatorio": true}'::jsonb),
    (3, '{"nome": "embalagens[].fator", "tipo": "decimal", "descricao": "Quantas unidades base a embalagem contém (UN = 1).", "obrigatorio": true}'::jsonb),
    (4, '{"nome": "embalagens[].embalagem", "tipo": "string", "descricao": "Sigla da embalagem, ex.: UN, CX, FD, PCT, PL.", "obrigatorio": true}'::jsonb),
    (5, '{"nome": "embalagens[].peso_bruto", "tipo": "decimal", "descricao": "Peso bruto em kg.", "obrigatorio": false}'::jsonb),
    (6, '{"nome": "embalagens[].peso_liquido", "tipo": "decimal", "descricao": "Peso líquido em kg.", "obrigatorio": false}'::jsonb),
    (7, '{"nome": "embalagens[].altura", "tipo": "decimal", "descricao": "Altura.", "obrigatorio": false}'::jsonb),
    (8, '{"nome": "embalagens[].largura", "tipo": "decimal", "descricao": "Largura.", "obrigatorio": false}'::jsonb),
    (9, '{"nome": "embalagens[].comprimento", "tipo": "decimal", "descricao": "Comprimento.", "obrigatorio": false}'::jsonb)
  ) AS n(o, c)),
    atualizado_em = now()
WHERE d.metodo = 'POST' AND d.ativo AND d.endpoint = '/master-data/produtos'
  AND NOT EXISTS (SELECT 1 FROM jsonb_array_elements(d.campos) c WHERE c->>'nome' LIKE 'embalagens[].%');
