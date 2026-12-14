-- =====================================================================
-- Trava de ajustes após envio de itens ao ERP · 1/5 — Estrutura e funções · 2026-12-11
--
-- Quem decide a trava é o fluxo de retorno ao ERP: o nó "Atualizar documento" ganha a opção
-- config.travar_ajustes:
--   'nao'       (padrão, também quando a chave não existe; decisão do dono em 14/12/2026): não trava;
--   'automatico': trava se algum envio deste caminho deu certo na execução (Ação do ERP, Webhook ou
--                 Requisição HTTP que grava: PUT, PATCH, POST, DELETE; consulta GET não conta);
--   'sempre'    : trava sempre que o nó for executado.
-- Quem configura a exportação escolhe, fluxo a fluxo, onde travar. Nada trava na publicação.
-- A trava é gravada em documento_saida_trava_ajuste quando a execução termina (passos já gravados)
-- e vale para a onda do evento. Enquanto um fluxo que trava está na fila para um pedido da onda, a
-- onda também fica travada ("envio em andamento").
-- Nenhuma mudança no retorno-dispatcher: o banco lê a configuração do nó na versão do fluxo da
-- execução e os passos que o próprio dispatcher já grava.
-- Esta migration NÃO liga nada sozinha: os gatilhos entram na 3/5.
-- =====================================================================

-- 1) Registro da trava (uma linha por pedido × onda) --------------------------------------------
CREATE TABLE IF NOT EXISTS public.documento_saida_trava_ajuste (
  id                 uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id          uuid NOT NULL REFERENCES public.tenant(id),
  empresa_id         uuid,
  documento_saida_id uuid NOT NULL REFERENCES public.documento_saida(id) ON DELETE CASCADE,
  movimento_saida_id uuid REFERENCES public.movimento_saida(id) ON DELETE CASCADE,
  execucao_id        uuid,             -- integracao.retorno_execucao (sem FK: execuções podem ser expurgadas)
  fluxo_id           uuid,
  fluxo_nome         text,
  no_id              text,
  evento             text,
  modo_trava         text NOT NULL CHECK (modo_trava IN ('automatico', 'sempre')),
  origem             text NOT NULL DEFAULT 'FLUXO' CHECK (origem IN ('FLUXO', 'CARGA_INICIAL')),
  travado_em         timestamptz NOT NULL DEFAULT now(),
  created_at         timestamptz NOT NULL DEFAULT now()
);

CREATE UNIQUE INDEX IF NOT EXISTS uq_doc_saida_trava_ajuste
  ON public.documento_saida_trava_ajuste (documento_saida_id, (coalesce(movimento_saida_id, '00000000-0000-0000-0000-000000000000'::uuid)));
CREATE INDEX IF NOT EXISTS idx_doc_saida_trava_ajuste_mov
  ON public.documento_saida_trava_ajuste (movimento_saida_id);

COMMENT ON TABLE public.documento_saida_trava_ajuste IS
  'Pedidos cujos dados de itens já foram enviados ao ERP por um fluxo de retorno (nó Atualizar documento com travar_ajustes). Com linha aqui, a onda não aceita limpeza de separação/conferência nem corte.';

ALTER TABLE public.documento_saida_trava_ajuste ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS doc_saida_trava_ajuste_select ON public.documento_saida_trava_ajuste;
CREATE POLICY doc_saida_trava_ajuste_select ON public.documento_saida_trava_ajuste
  FOR SELECT TO authenticated USING (tenant_id = public.get_current_tenant());
REVOKE ALL ON public.documento_saida_trava_ajuste FROM PUBLIC, anon, authenticated;
GRANT SELECT ON public.documento_saida_trava_ajuste TO authenticated;
GRANT ALL ON public.documento_saida_trava_ajuste TO service_role;

-- 2) Opção do nó, lida da definição do fluxo ------------------------------------------------------
-- Sem a chave (ou valor desconhecido) = 'nao': o padrão é não travar; só trava o que foi escolhido no nó.
CREATE OR REPLACE FUNCTION public._fn_trava_ajuste_modo(p_config jsonb)
RETURNS text
LANGUAGE sql
IMMUTABLE
SET search_path TO 'public'
AS $function$
  SELECT CASE WHEN p_config->>'travar_ajustes' IN ('automatico', 'sempre') THEN p_config->>'travar_ajustes' ELSE 'nao' END;
$function$;

-- A definição tem algum "Atualizar documento" que trava?
CREATE OR REPLACE FUNCTION public._fn_trava_ajuste_definicao_trava(p_definicao jsonb)
RETURNS boolean
LANGUAGE sql
IMMUTABLE
SET search_path TO 'public'
AS $function$
  SELECT EXISTS (
    SELECT 1 FROM jsonb_array_elements(CASE WHEN jsonb_typeof(p_definicao->'nos') = 'array' THEN p_definicao->'nos' ELSE '[]'::jsonb END) n
     WHERE n->>'tipo' = 'acao.atualizar_documento'
       AND public._fn_trava_ajuste_modo(coalesce(n->'config', '{}'::jsonb)) <> 'nao');
$function$;

REVOKE ALL ON FUNCTION public._fn_trava_ajuste_modo(jsonb) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public._fn_trava_ajuste_definicao_trava(jsonb) FROM PUBLIC, anon, authenticated;

-- 3) Aplica a trava de uma execução concluída. Devolve quantos pedidos foram travados agora.
CREATE OR REPLACE FUNCTION public._fn_retorno_execucao_aplicar_trava(p_execucao_id uuid, p_origem text DEFAULT 'FLUXO')
RETURNS integer
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public', 'integracao'
AS $function$
DECLARE
  e        integracao.retorno_execucao;
  v_def    jsonb;
  v_modo   text;
  v_no     text;
  v_nome   text;
  v_em     timestamptz;
  v_mov    uuid;
  v_n      int;
  v_total  int := 0;
  r        record;
BEGIN
  SELECT * INTO e FROM integracao.retorno_execucao WHERE id = p_execucao_id;
  IF NOT FOUND OR e.entidade IS DISTINCT FROM 'documento_saida'
     OR e.modo IN ('teste', 'simulacao') OR e.status NOT IN ('sucesso', 'erro') THEN
    RETURN 0;
  END IF;

  v_def := coalesce(e.definicao_teste,
                    (SELECT v.definicao FROM integracao.retorno_fluxo_versao v
                      WHERE v.fluxo_id = e.fluxo_id AND v.versao = e.fluxo_versao));

  -- Nós "Atualizar documento" que rodaram de verdade nesta execução; vence o mais forte
  SELECT x.modo, x.no_id INTO v_modo, v_no
    FROM (
      SELECT public._fn_trava_ajuste_modo(coalesce(n.cfg, '{}'::jsonb)) AS modo, p.no_id
        FROM integracao.retorno_execucao_passo p
        LEFT JOIN LATERAL (
          SELECT nd->'config' AS cfg
            FROM jsonb_array_elements(CASE WHEN jsonb_typeof(v_def->'nos') = 'array' THEN v_def->'nos' ELSE '[]'::jsonb END) nd
           WHERE nd->>'id' = p.no_id LIMIT 1) n ON true
       WHERE p.execucao_id = e.id
         AND p.no_tipo = 'acao.atualizar_documento'
         AND p.status = 'sucesso'
    ) x
   ORDER BY CASE x.modo WHEN 'sempre' THEN 2 WHEN 'automatico' THEN 1 ELSE 0 END DESC
   LIMIT 1;

  IF v_modo IS NULL OR v_modo = 'nao' THEN
    RETURN 0;
  END IF;
  -- "Envio" = gravação no ERP: Ação do ERP, Webhook ou Requisição HTTP que não seja só consulta.
  -- Um GET (ex.: buscar o pedido ou a posição da OS) não leva dados ao ERP e não trava.
  IF v_modo = 'automatico' AND NOT EXISTS (
       SELECT 1 FROM integracao.retorno_execucao_passo p
        WHERE p.execucao_id = e.id
          AND p.status = 'sucesso'
          AND (p.no_tipo IN ('acao.provedor', 'acao.webhook')
               OR (p.no_tipo = 'acao.http'
                   AND upper(coalesce(p.request->>'metodo', 'POST')) NOT IN ('GET', 'HEAD', 'OPTIONS')))) THEN
    RETURN 0;
  END IF;

  SELECT f.nome INTO v_nome FROM integracao.retorno_fluxo f WHERE f.id = e.fluxo_id;
  v_em := coalesce(e.finalizado_em, e.updated_at, now());

  FOR r IN
    SELECT x.documento_id, x.evento, re.movimento_id
      FROM integracao.retorno_execucao x
      LEFT JOIN integracao.retorno_evento re ON re.id = x.evento_id
     WHERE x.documento_id IS NOT NULL
       AND ((e.modo <> 'lote' AND x.id = e.id) OR (e.modo = 'lote' AND x.lote_execucao_id = e.id))
  LOOP
    v_mov := r.movimento_id;
    IF v_mov IS NULL THEN   -- evento sem onda (ex.: envio manual): onda ativa mais recente do pedido
      SELECT msd.movimento_saida_id INTO v_mov
        FROM movimento_saida_documento msd
        JOIN movimento_saida ms ON ms.id = msd.movimento_saida_id
       WHERE msd.documento_saida_id = r.documento_id AND msd.tenant_id = e.tenant_id
         AND ms.status::text <> 'CANCELADA'
       ORDER BY ms.created_at DESC NULLS LAST
       LIMIT 1;
    END IF;

    INSERT INTO public.documento_saida_trava_ajuste
      (tenant_id, empresa_id, documento_saida_id, movimento_saida_id, execucao_id, fluxo_id, fluxo_nome,
       no_id, evento, modo_trava, origem, travado_em)
    SELECT d.tenant_id, d.empresa_id, d.id, v_mov, e.id, e.fluxo_id, v_nome,
           v_no, r.evento, v_modo, p_origem, v_em
      FROM documento_saida d
     WHERE d.id = r.documento_id AND d.tenant_id = e.tenant_id
    ON CONFLICT (documento_saida_id, (coalesce(movimento_saida_id, '00000000-0000-0000-0000-000000000000'::uuid))) DO NOTHING;
    GET DIAGNOSTICS v_n = ROW_COUNT;
    v_total := v_total + v_n;
  END LOOP;

  RETURN v_total;
END;
$function$;

REVOKE ALL ON FUNCTION public._fn_retorno_execucao_aplicar_trava(uuid, text) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public._fn_retorno_execucao_aplicar_trava(uuid, text) TO service_role;

-- 4) Diagnóstico da onda (somente leitura). Interno: não é executável pela API.
--    NULL = pode ajustar; senão jsonb com o motivo, os pedidos e a regra que travou.
CREATE OR REPLACE FUNCTION public._fn_onda_exportacao_erp(p_tenant_id uuid, p_movimento_saida_id uuid)
RETURNS jsonb
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path TO 'public', 'integracao'
AS $function$
DECLARE
  c_fila constant text[] := ARRAY['pendente', 'executando', 'aguardando_retry', 'agrupando', 'agrupado', 'aguardando_confirmacao'];
  v_ms     record;
  v_travas jsonb;
  v_fila   jsonb;
BEGIN
  IF p_tenant_id IS NULL OR p_movimento_saida_id IS NULL THEN
    RETURN NULL;
  END IF;

  SELECT ms.id, ms.numero_onda, ms.status::text AS status INTO v_ms
    FROM movimento_saida ms
   WHERE ms.id = p_movimento_saida_id AND ms.tenant_id = p_tenant_id;
  IF NOT FOUND THEN
    RETURN NULL;
  END IF;

  -- Dados de itens já enviados (trava gravada pelo fluxo)
  SELECT jsonb_agg(jsonb_build_object('documento_saida_id', d.id, 'numero_pedido', d.numero_pedido,
                                      'regra', t.fluxo_nome, 'travado_em', t.travado_em, 'origem', t.origem)
                   ORDER BY t.travado_em)
    INTO v_travas
    FROM movimento_saida_documento msd
    JOIN documento_saida d ON d.id = msd.documento_saida_id AND d.tenant_id = p_tenant_id
    JOIN public.documento_saida_trava_ajuste t ON t.documento_saida_id = d.id
                                              AND (t.movimento_saida_id = p_movimento_saida_id OR t.movimento_saida_id IS NULL)
   WHERE msd.movimento_saida_id = p_movimento_saida_id
     AND msd.tenant_id = p_tenant_id
     AND d.status NOT IN (9, 99);

  -- Envio em andamento por um fluxo que trava
  SELECT jsonb_agg(jsonb_build_object('documento_saida_id', z.id, 'numero_pedido', z.numero_pedido,
                                      'regra', z.regra, 'situacao_envio', z.status) ORDER BY z.numero_pedido)
    INTO v_fila
    FROM (
      SELECT DISTINCT ON (d.id) d.id, d.numero_pedido, f.nome AS regra, x.status
        FROM movimento_saida_documento msd
        JOIN documento_saida d               ON d.id = msd.documento_saida_id AND d.tenant_id = p_tenant_id
        JOIN integracao.retorno_execucao x   ON x.documento_id = d.id AND x.entidade = 'documento_saida'
                                            AND x.tenant_id = p_tenant_id
        LEFT JOIN integracao.retorno_evento re ON re.id = x.evento_id
        LEFT JOIN integracao.retorno_fluxo f   ON f.id = x.fluxo_id
        LEFT JOIN integracao.retorno_fluxo_versao v ON v.fluxo_id = x.fluxo_id AND v.versao = x.fluxo_versao
       WHERE msd.movimento_saida_id = p_movimento_saida_id
         AND msd.tenant_id = p_tenant_id
         AND d.status NOT IN (9, 99)
         AND (x.evento_id IS NULL OR re.movimento_id = p_movimento_saida_id)
         AND x.modo NOT IN ('teste', 'simulacao')
         AND x.status = ANY (c_fila)
         AND public._fn_trava_ajuste_definicao_trava(coalesce(x.definicao_teste, v.definicao))
       ORDER BY d.id, x.created_at
    ) z;

  IF v_travas IS NULL AND v_fila IS NULL THEN
    RETURN NULL;
  END IF;

  RETURN jsonb_build_object(
    'movimento_saida_id',  v_ms.id,
    'numero_onda',         v_ms.numero_onda,
    'status_onda',         v_ms.status,
    'motivo',              CASE WHEN v_travas IS NOT NULL THEN 'DADOS_ENVIADOS' ELSE 'ENVIO_EM_ANDAMENTO' END,
    'travas',              coalesce(v_travas, '[]'::jsonb),
    'envios_em_andamento', coalesce(v_fila, '[]'::jsonb));
END;
$function$;

REVOKE ALL ON FUNCTION public._fn_onda_exportacao_erp(uuid, uuid) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public._fn_onda_exportacao_erp(uuid, uuid) TO service_role;

-- 5) Trava chamada pelas RPCs de limpeza e corte. NULL (pode seguir) ou o erro padrão
--    {sucesso:false, codigo:'ONDA_EXPORTADA_ERP', mensagem, dados}.
CREATE OR REPLACE FUNCTION public._fn_onda_trava_exportacao(p_tenant_id uuid, p_movimento_saida_id uuid, p_acao text)
RETURNS jsonb
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path TO 'public'
AS $function$
DECLARE
  v      jsonb;
  v_acao text;
  v_peds text;
  v_t    jsonb;
  v_msg  text;
BEGIN
  IF nullif(current_setting('logitrack.trava_exportacao_isenta', true), '') IS NOT NULL THEN
    RETURN NULL;
  END IF;
  IF p_movimento_saida_id IS NULL THEN
    RETURN NULL;
  END IF;

  PERFORM public.assert_tenant_match(p_tenant_id);

  v := public._fn_onda_exportacao_erp(p_tenant_id, p_movimento_saida_id);
  IF v IS NULL THEN
    RETURN NULL;
  END IF;

  v_acao := CASE p_acao
              WHEN 'LIMPEZA_SEPARACAO_ITEM'    THEN 'limpar a separação do item'
              WHEN 'LIMPEZA_SEPARACAO_TOTAL'   THEN 'limpar a separação da onda'
              WHEN 'LIMPEZA_CONFERENCIA_ITEM'  THEN 'limpar a conferência do item'
              WHEN 'LIMPEZA_CONFERENCIA_TOTAL' THEN 'limpar a conferência da onda'
              WHEN 'CORTE'                     THEN 'cortar o item'
              ELSE 'ajustar a onda' END;

  IF v->>'motivo' = 'DADOS_ENVIADOS' THEN
    v_t := v->'travas'->0;
    SELECT string_agg(DISTINCT e->>'numero_pedido', ', ') INTO v_peds FROM jsonb_array_elements(v->'travas') e;
    v_msg := format('Não é possível %s: os itens da onda #%s já foram enviados ao ERP (pedido %s, regra "%s", %s). '
                    'Depois desse envio, qualquer ajuste deve ser feito pela alteração do pedido no ERP.',
                    v_acao, v->>'numero_onda', coalesce(v_peds, '-'), coalesce(v_t->>'regra', 'retorno ao ERP'),
                    to_char((v_t->>'travado_em')::timestamptz AT TIME ZONE 'America/Fortaleza', 'DD/MM/YYYY HH24:MI'));
  ELSE
    v_t := v->'envios_em_andamento'->0;
    SELECT string_agg(DISTINCT e->>'numero_pedido', ', ') INTO v_peds FROM jsonb_array_elements(v->'envios_em_andamento') e;
    v_msg := format('Não é possível %s: a onda #%s está com envio ao ERP em andamento (pedido %s, regra "%s"). '
                    'Aguarde o fim do envio. Se o envio falhar ou não mandar itens, o ajuste volta a ser permitido.',
                    v_acao, v->>'numero_onda', coalesce(v_peds, '-'), coalesce(v_t->>'regra', 'retorno ao ERP'));
  END IF;

  RETURN jsonb_build_object('sucesso', false, 'codigo', 'ONDA_EXPORTADA_ERP', 'mensagem', v_msg,
                            'dados', v || jsonb_build_object('acao', p_acao));
END;
$function$;

REVOKE ALL ON FUNCTION public._fn_onda_trava_exportacao(uuid, uuid, text) FROM PUBLIC, anon;
-- As RPCs de limpeza são SECURITY INVOKER: o usuário autenticado precisa executar a trava.
-- A trava confere o tenant da sessão antes de responder (não serve para consultar outro tenant).
GRANT EXECUTE ON FUNCTION public._fn_onda_trava_exportacao(uuid, uuid, text) TO authenticated, service_role;

-- 6) Leitura para a tela (esconder botões e mostrar o selo "Itens enviados ao ERP").
CREATE OR REPLACE FUNCTION public.rpc_onda_trava_exportacao(p_movimento_saida_id uuid)
RETURNS jsonb
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path TO 'public'
AS $function$
DECLARE
  v_tenant uuid := public.get_current_tenant();
  v        jsonb;
BEGIN
  IF v_tenant IS NULL THEN
    RAISE EXCEPTION 'Sessão sem tenant válido' USING ERRCODE = '42501';
  END IF;
  v := public._fn_onda_exportacao_erp(v_tenant, p_movimento_saida_id);
  RETURN jsonb_build_object('bloqueada', v IS NOT NULL, 'dados', v);
END;
$function$;

REVOKE ALL ON FUNCTION public.rpc_onda_trava_exportacao(uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.rpc_onda_trava_exportacao(uuid) TO authenticated, service_role;

-- 7) Texto do bloco inserido nas RPCs (4/5). Numa função para a inserção e a reversão usarem
--    exatamente o mesmo texto.
CREATE OR REPLACE FUNCTION public._fn_trava_exportacao_bloco(p_tipo text, p_acao text DEFAULT NULL)
RETURNS text
LANGUAGE sql
IMMUTABLE
SET search_path TO 'public'
AS $function$
  SELECT CASE p_tipo
    WHEN 'ONDA' THEN
      E'  -- [trava-exportacao-erp 2026-12-11] ajuste bloqueado depois da exportação ao ERP\n'
   || E'  DECLARE v_trava_exportacao jsonb; BEGIN\n'
   || E'    v_trava_exportacao := public._fn_onda_trava_exportacao(p_tenant_id, p_movimento_saida_id, ''' || p_acao || E''');\n'
   || E'    IF v_trava_exportacao IS NOT NULL THEN RETURN v_trava_exportacao; END IF;\n'
   || E'  END;\n'
   || E'  -- [/trava-exportacao-erp]\n'
    WHEN 'TAREFA' THEN
      E'  -- [trava-exportacao-erp 2026-12-11] ajuste bloqueado depois da exportação ao ERP\n'
   || E'  DECLARE v_trava_exportacao jsonb; BEGIN\n'
   || E'    v_trava_exportacao := public._fn_onda_trava_exportacao(p_tenant_id,\n'
   || E'      (SELECT msi.movimento_saida_id FROM public.movimento_saida_item msi\n'
   || E'        WHERE msi.id = v_movimento_saida_item_id AND msi.tenant_id = p_tenant_id), ''' || p_acao || E''');\n'
   || E'    IF v_trava_exportacao IS NOT NULL THEN RETURN v_trava_exportacao; END IF;\n'
   || E'  END;\n'
   || E'  -- [/trava-exportacao-erp]\n'
    WHEN 'ISENCAO' THEN
      E'  -- [trava-exportacao-erp 2026-12-11] cancelamento decidido pelo ERP (NF cancelada) não passa pela trava\n'
   || E'  PERFORM set_config(''logitrack.trava_exportacao_isenta'', ''NF_CANCELADA_ERP'', true);\n'
   || E'  -- [/trava-exportacao-erp]\n'
    WHEN 'ISENCAO_FIM' THEN
      E'  -- [trava-exportacao-erp 2026-12-11] fim da isenção\n'
   || E'  PERFORM set_config(''logitrack.trava_exportacao_isenta'', '''', true);\n'
   || E'  -- [/trava-exportacao-erp]\n'
  END;
$function$;

REVOKE ALL ON FUNCTION public._fn_trava_exportacao_bloco(text, text) FROM PUBLIC, anon, authenticated;
