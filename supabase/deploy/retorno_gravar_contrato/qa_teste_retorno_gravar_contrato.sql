-- =====================================================================
-- QA · Retorno ao ERP · Gravar no LogiTrack com os campos do cadastro (29/11/2026)
-- Bateria qa.fn_teste_retorno_gravar_contrato(): roda como usuário real
-- (role authenticated + request.jwt.claims) e desfaz tudo no fim (QA_DESFAZER).
-- NUNCA rodar em produção.
--   select qa.fn_teste_retorno_gravar_contrato();
-- =====================================================================
CREATE SCHEMA IF NOT EXISTS qa;

CREATE OR REPLACE FUNCTION qa.fn_teste_retorno_gravar_contrato(p_tenant_nome text DEFAULT 'CORE LogiTrack')
 RETURNS jsonb
 LANGUAGE plpgsql
 SET search_path TO 'public', 'integracao'
AS $function$
DECLARE
  v_casos  jsonb := '[]'::jsonb;
  v_falhas int := 0;
  v_t      uuid;
  v_emp    uuid;
  v_auth   uuid;
  v_c      jsonb;
  v_val    jsonb;
  v_err    text;
  v_ok     boolean;
  v_campos jsonb;
  v_cod    text;
BEGIN
  BEGIN
    -- ---------- arranjo: administrador do tenant, como na tela ----------
    SELECT id INTO v_t FROM tenant WHERE nome = p_tenant_nome;
    SELECT u.auth_user_id, u.empresa_id INTO v_auth, v_emp FROM usuario u
      JOIN usuario_perfil up ON up.usuario_id = u.id JOIN perfil p ON p.id = up.perfil_id
     WHERE u.tenant_id = v_t AND u.ativo AND u.auth_user_id IS NOT NULL AND p.nome = 'ADMINISTRADOR' LIMIT 1;
    PERFORM set_config('request.jwt.claims', json_build_object('sub', v_auth, 'role', 'authenticated')::text, true);
    SET LOCAL ROLE authenticated;

    -- 1 · contrato do produto vem da documentação, com obrigatórios, opções e lista de embalagens
    v_c := public.integracao_retorno_importacao_contrato('importar.produto');
    v_ok := (v_c->>'documentado')::boolean
      AND (SELECT string_agg(x->>'nome', ',' ORDER BY o) FROM jsonb_array_elements(v_c->'campos') WITH ORDINALITY AS y(x, o)
           WHERE (x->>'obrigatorio_efetivo')::boolean) = 'codigo_erp,sku,descricao,referencia,parceiro_codigo_erp,tipo_controle'
      AND jsonb_path_exists(v_c, '$.campos[*] ? (@.nome == "tipo_controle" && @.obrigatorio == false && @.obrigatorio_importacao == true)')
      AND jsonb_path_query_first(v_c, '$.campos[*] ? (@.nome == "tipo_controle").valores.size()')::int = 5
      AND jsonb_path_exists(v_c, '$.campos[*] ? (@.nome == "embalagens" && @.lista == true).campos[*] ? (@.nome == "ean" && @.obrigatorio_efetivo == true)');
    v_casos := v_casos || jsonb_build_object('caso', '1 · contrato do produto lido da documentação', 'ok', v_ok);
    IF NOT v_ok THEN v_falhas := v_falhas + 1; END IF;

    -- 2 · listas aninhadas (NF de entrada: itens[].lotes[].lote)
    v_c := public.integracao_retorno_importacao_contrato('importar.documento_entrada');
    v_ok := jsonb_path_exists(v_c, '$.campos[*] ? (@.nome == "itens" && @.obrigatorio_efetivo == true).campos[*] ? (@.nome == "lotes").campos[*] ? (@.nome == "lote" && @.caminho == "itens[].lotes[].lote")')
      AND jsonb_path_query_first(v_c, '$.campos[*] ? (@.nome == "itens").campos[*] ? (@.nome == "quantidade").formato') #>> '{}' = 'numero';
    v_casos := v_casos || jsonb_build_object('caso', '2 · listas aninhadas e formato numérico', 'ok', v_ok);
    IF NOT v_ok THEN v_falhas := v_falhas + 1; END IF;

    -- 3 · evento que não é de importação é recusado com código
    BEGIN
      PERFORM public.integracao_retorno_importacao_contrato('saida.pedido_expedido');
      v_ok := false;
    EXCEPTION WHEN OTHERS THEN
      v_err := SQLERRM;
      v_ok := v_err LIKE 'RETORNO_IMPORTACAO_EVENTO_INVALIDO:%';
    END;
    v_casos := v_casos || jsonb_build_object('caso', '3 · evento inválido → RETORNO_IMPORTACAO_EVENTO_INVALIDO', 'ok', v_ok, 'erro', v_err);
    IF NOT v_ok THEN v_falhas := v_falhas + 1; END IF;

    -- 4 · validação: Gravar com campos vazios aponta cada obrigatório
    v_campos := '[{"campo":"codigo_erp","tipo":"caminho","valor":"importacao.valor"},{"campo":"sku","tipo":"caminho","valor":""}]'::jsonb;
    v_val := public.integracao_retorno_validar_fluxo(v_t, v_emp, jsonb_build_object(
      'nos', jsonb_build_array(
        jsonb_build_object('id', 'gatilho', 'tipo', 'gatilho.evento', 'config', jsonb_build_object('evento', 'importar.produto', 'modo', 'imediato', 'filtros', '[]'::jsonb)),
        jsonb_build_object('id', 'gravar_1', 'tipo', 'acao.gravar_logitrack', 'config', jsonb_build_object('modo', 'campos', 'campos', v_campos))),
      'ligacoes', jsonb_build_array(jsonb_build_object('de', 'gatilho', 'para', 'gravar_1'))));
    SELECT string_agg(e->>'campo', ',' ORDER BY e->>'campo') INTO v_cod FROM jsonb_array_elements(v_val->'erros') e WHERE e->>'codigo' = 'GRAVAR_CAMPO_OBRIGATORIO';
    v_ok := v_cod = 'descricao,parceiro_codigo_erp,referencia,sku,tipo_controle';
    v_casos := v_casos || jsonb_build_object('caso', '4 · publicar com obrigatórios vazios → GRAVAR_CAMPO_OBRIGATORIO por campo', 'ok', v_ok, 'obtido', v_cod);
    IF NOT v_ok THEN v_falhas := v_falhas + 1; END IF;

    -- 5 · validação: tudo preenchido (inclui lista com obrigatório interno) → sem erro do Gravar
    v_campos := '[
      {"campo":"codigo_erp","tipo":"caminho","valor":"importacao.valor"},
      {"campo":"sku","tipo":"caminho","valor":"saidas.http_1.corpo.codigo"},
      {"campo":"descricao","tipo":"caminho","valor":"saidas.http_1.corpo.descricao"},
      {"campo":"referencia","tipo":"fixo","valor":"REF"},
      {"campo":"parceiro_codigo_erp","tipo":"fixo","valor":"F1"},
      {"campo":"tipo_controle","tipo":"fixo","valor":"UNIDADE"},
      {"campo":"embalagens","tipo":"lista","valor":"saidas.http_1.corpo.eans","campos":[
        {"campo":"ean","tipo":"caminho","valor":"ean"},{"campo":"fator","tipo":"fixo","valor":1}]}]'::jsonb;
    v_val := public.integracao_retorno_validar_fluxo(v_t, v_emp, jsonb_build_object(
      'nos', jsonb_build_array(
        jsonb_build_object('id', 'gatilho', 'tipo', 'gatilho.evento', 'config', jsonb_build_object('evento', 'importar.produto', 'modo', 'imediato', 'filtros', '[]'::jsonb)),
        jsonb_build_object('id', 'gravar_1', 'tipo', 'acao.gravar_logitrack', 'config', jsonb_build_object('modo', 'campos', 'campos', v_campos))),
      'ligacoes', jsonb_build_array(jsonb_build_object('de', 'gatilho', 'para', 'gravar_1'))));
    SELECT string_agg(e->>'campo', ',') INTO v_cod FROM jsonb_array_elements(v_val->'erros') e WHERE e->>'codigo' LIKE 'GRAVAR_%';
    v_ok := v_cod = 'embalagens[].embalagem';
    v_casos := v_casos || jsonb_build_object('caso', '5 · lista mapeada cobra o obrigatório interno (embalagens[].embalagem)', 'ok', v_ok, 'obtido', v_cod);
    IF NOT v_ok THEN v_falhas := v_falhas + 1; END IF;

    -- 6 · modo payload (corpo pronto) não passa pela checagem de campos
    v_val := public.integracao_retorno_validar_fluxo(v_t, v_emp, jsonb_build_object(
      'nos', jsonb_build_array(
        jsonb_build_object('id', 'gatilho', 'tipo', 'gatilho.evento', 'config', jsonb_build_object('evento', 'importar.produto', 'modo', 'imediato', 'filtros', '[]'::jsonb)),
        jsonb_build_object('id', 'payload_1', 'tipo', 'dados.payload', 'config', jsonb_build_object('modo', 'jsonata', 'expressao', '{"codigo_erp": importacao.valor}')),
        jsonb_build_object('id', 'gravar_1', 'tipo', 'acao.gravar_logitrack', 'config', jsonb_build_object('modo', 'payload', 'corpo_de', 'payload_1'))),
      'ligacoes', jsonb_build_array(jsonb_build_object('de', 'gatilho', 'para', 'payload_1'), jsonb_build_object('de', 'payload_1', 'para', 'gravar_1'))));
    v_ok := NOT EXISTS (SELECT 1 FROM jsonb_array_elements(v_val->'erros') e WHERE e->>'codigo' LIKE 'GRAVAR_%' OR e->>'codigo' = 'CORPO_DE_INVALIDO');
    v_casos := v_casos || jsonb_build_object('caso', '6 · modo payload continua aceito', 'ok', v_ok);
    IF NOT v_ok THEN v_falhas := v_falhas + 1; END IF;

    -- 7 · prévia do Confirmar pode apontar para o próprio Gravar
    v_val := public.integracao_retorno_validar_fluxo(v_t, v_emp, jsonb_build_object(
      'nos', jsonb_build_array(
        jsonb_build_object('id', 'gatilho', 'tipo', 'gatilho.evento', 'config', jsonb_build_object('evento', 'importar.grupo_produto', 'modo', 'imediato', 'filtros', '[]'::jsonb)),
        jsonb_build_object('id', 'confirmar_1', 'tipo', 'logica.confirmar_usuario', 'config', jsonb_build_object('previa_de', 'gravar_1')),
        jsonb_build_object('id', 'gravar_1', 'tipo', 'acao.gravar_logitrack', 'config', jsonb_build_object('modo', 'campos', 'campos',
          '[{"campo":"codigo_erp","tipo":"caminho","valor":"importacao.valor"},{"campo":"descricao","tipo":"fixo","valor":"Grupo QA"}]'::jsonb))),
      'ligacoes', jsonb_build_array(jsonb_build_object('de', 'gatilho', 'para', 'confirmar_1'), jsonb_build_object('de', 'confirmar_1', 'para', 'gravar_1'))));
    v_ok := NOT EXISTS (SELECT 1 FROM jsonb_array_elements(v_val->'erros') e WHERE e->>'codigo' IN ('CONFIRMAR_INVALIDO', 'GRAVAR_CAMPO_OBRIGATORIO'));
    v_casos := v_casos || jsonb_build_object('caso', '7 · Confirmar com prévia do Gravar e grupo completo', 'ok', v_ok, 'erros', v_val->'erros');
    IF NOT v_ok THEN v_falhas := v_falhas + 1; END IF;

    RESET ROLE;
    -- 8 · anon não chama o contrato
    SET LOCAL ROLE anon;
    BEGIN
      PERFORM public.integracao_retorno_importacao_contrato('importar.produto');
      v_ok := false;
    EXCEPTION WHEN insufficient_privilege THEN
      v_ok := true;
    END;
    RESET ROLE;
    v_casos := v_casos || jsonb_build_object('caso', '8 · anon sem acesso ao contrato', 'ok', v_ok);
    IF NOT v_ok THEN v_falhas := v_falhas + 1; END IF;

    RAISE EXCEPTION 'QA_DESFAZER';
  EXCEPTION WHEN OTHERS THEN
    IF SQLERRM <> 'QA_DESFAZER' THEN
      v_casos := v_casos || jsonb_build_object('caso', 'erro inesperado', 'ok', false, 'erro', SQLERRM);
      v_falhas := v_falhas + 1;
    END IF;
  END;
  RETURN jsonb_build_object('ok', v_falhas = 0, 'falhas', v_falhas, 'casos', v_casos);
END;
$function$;
REVOKE ALL ON FUNCTION qa.fn_teste_retorno_gravar_contrato(text) FROM public, anon, authenticated;
