-- =====================================================================================
-- Ocorrências Operacionais · Fase 1 — fundação do módulo
-- Plano aprovado em 07/12/2026; decisão 2 ajustada pelo dono: bipagem errada vira evento e
-- só vira ocorrência quando se repete N vezes dentro de uma janela de tempo configurável,
-- contando por operador ao longo de várias tarefas.
--
-- O que entra
--   1. Módulo próprio: grupo de menu "ocorrencias", módulo web.ocorrencias.regras e
--      fn_ocorrencia_acesso (ponto único onde a licença vai entrar, como fn_lms_acesso).
--   2. Catálogo de eventos (global, mantido pelo desenvolvimento) com o padrão de cada evento.
--   3. Regras por cliente (todos os armazéns ou um armazém) + histórico de alterações.
--   4. Registro de eventos (ocorrencia_evento): todo evento detectado, imutável.
--   5. As 22 funções que já gravam ocorrência NÃO mudam: o gatilho de padrões descobre a
--      origem pela pilha de chamadas (PG_CONTEXT) e aplica a regra do evento.
--   6. fn_ocorrencia_disparar: entrada única dos eventos do coletor (Fase 2), com repetição
--      em janela de tempo, agrupamento e idempotência.
--
-- Comportamento no dia 1: sem regra cadastrada vale o padrão do catálogo, igual ao da Fase 0.
-- Cópias: _fn_ocorrencia_aplicar_padroes_bkp_20261208, fn_provisionar_tenant_completo_bkp_20261208.
-- =====================================================================================

-- -------------------------------------------------------------------------------------
-- 0. Cópias de segurança
-- -------------------------------------------------------------------------------------
DO $$
DECLARE r record;
BEGIN
  FOR r IN SELECT p.oid, p.proname FROM pg_proc p JOIN pg_namespace n ON n.oid = p.pronamespace
            WHERE n.nspname = 'public' AND p.proname IN ('_fn_ocorrencia_aplicar_padroes', 'fn_provisionar_tenant_completo')
  LOOP
    IF NOT EXISTS (SELECT 1 FROM pg_proc WHERE proname = r.proname || '_bkp_20261208') THEN
      EXECUTE replace(pg_get_functiondef(r.oid), 'FUNCTION public.' || r.proname || '(', 'FUNCTION public.' || r.proname || '_bkp_20261208(');
      EXECUTE format('REVOKE ALL ON FUNCTION public.%I FROM public, anon, authenticated', r.proname || '_bkp_20261208');
    END IF;
  END LOOP;
END $$;

-- -------------------------------------------------------------------------------------
-- 1. Catálogo de eventos (global; só leitura para o usuário)
-- -------------------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.ocorrencia_evento_catalogo (
  codigo                text PRIMARY KEY,
  etapa                 text NOT NULL,
  descricao             text NOT NULL,
  fonte                 text NOT NULL CHECK (fonte IN ('BANCO', 'COLETOR', 'MANUAL')),
  obrigatorio           boolean NOT NULL DEFAULT false,
  resultado_padrao      text NOT NULL CHECK (resultado_padrao IN ('DESLIGADO', 'SO_EVENTO', 'INFORMATIVA', 'TRATAR')),
  limite_padrao         integer NOT NULL DEFAULT 1 CHECK (limite_padrao >= 1),
  janela_padrao_min     integer CHECK (janela_padrao_min IS NULL OR janela_padrao_min BETWEEN 1 AND 1440),
  contar_por_padrao     text CHECK (contar_por_padrao IS NULL OR contar_por_padrao IN ('OPERADOR', 'TAREFA', 'ENDERECO', 'PRODUTO', 'DOCUMENTO')),
  tipo_padrao           text,
  funcoes_origem        text[] NOT NULL DEFAULT '{}',
  ordem                 integer NOT NULL DEFAULT 100,
  ativo                 boolean NOT NULL DEFAULT true,
  CONSTRAINT ocorrencia_evento_catalogo_obrigatorio_chk
    CHECK (NOT obrigatorio OR resultado_padrao IN ('INFORMATIVA', 'TRATAR'))
);
COMMENT ON TABLE public.ocorrencia_evento_catalogo IS
  'Situações que o sistema sabe detectar. Mantido pelo desenvolvimento; o cliente configura em ocorrencia_regra. '
  'obrigatorio = gerado por rotina do banco que sempre grava a ocorrência: só pode ser INFORMATIVA ou TRATAR.';

INSERT INTO public.ocorrencia_evento_catalogo
  (codigo, etapa, descricao, fonte, obrigatorio, resultado_padrao, limite_padrao, janela_padrao_min, contar_por_padrao, tipo_padrao, funcoes_origem, ordem)
VALUES
  -- Leituras erradas no coletor (capturadas a partir da Fase 2)
  ('RECEB.PRODUTO_FORA_MOVIMENTO', 'RECEBIMENTO', 'Produto lido não pertence ao movimento de entrada', 'COLETOR', false, 'TRATAR', 2, 60, 'OPERADOR', 'PRODUTO_INCORRETO', '{}', 10),
  ('ARMZ.ENDERECO_INCORRETO',      'ARMAZENAGEM', 'Endereço lido diferente do esperado na armazenagem', 'COLETOR', false, 'TRATAR', 2, 60, 'OPERADOR', 'OUTROS', '{}', 20),
  ('SEP.ENDERECO_INCORRETO',       'SEPARACAO',   'Endereço lido diferente do esperado na separação', 'COLETOR', false, 'TRATAR', 2, 60, 'OPERADOR', 'OUTROS', '{}', 30),
  ('SEP.PRODUTO_INCORRETO',        'SEPARACAO',   'Produto lido diferente do esperado na separação', 'COLETOR', false, 'TRATAR', 2, 60, 'OPERADOR', 'PRODUTO_INCORRETO', '{}', 31),
  ('CONF.PRODUTO_FORA_PEDIDO',     'CONFERENCIA', 'Produto lido não pertence ao movimento de saída', 'COLETOR', false, 'TRATAR', 2, 60, 'OPERADOR', 'PRODUTO_INCORRETO', '{}', 40),
  ('INV.ENDERECO_INCORRETO',       'INVENTARIO',  'Endereço lido diferente do esperado no inventário', 'COLETOR', false, 'TRATAR', 2, 60, 'OPERADOR', 'OUTROS', '{}', 50),
  ('EMB.VOLUME_OUTRA_CARGA',       'EXPEDICAO',   'Volume lido pertence a outra carga no embarque', 'COLETOR', false, 'TRATAR', 2, 60, 'OPERADOR', 'OUTROS', '{}', 60),
  -- Rotinas do banco que já gravam ocorrência (sempre gravam)
  ('RECEB.DIVERGENCIA_QTD',        'RECEBIMENTO', 'Falta ou sobra ao liberar a armazenagem', 'BANCO', true, 'TRATAR', 1, NULL, NULL, NULL, '{fn_liberar_armz_processar_divergentes}', 110),
  ('RECEB.ERRO_TRANSPORTE',        'RECEBIMENTO', 'Recebimento liberado com erro de transporte', 'BANCO', true, 'TRATAR', 1, NULL, NULL, NULL, '{liberar_recebimento_erro_transporte}', 111),
  ('SEP.CORTE',                    'SEPARACAO',   'Corte de item na separação (coletor ou web)', 'BANCO', true, 'TRATAR', 1, NULL, NULL, NULL, '{_fn_cortar_item_separacao_core,cortar_item_onda_web}', 130),
  ('CONF.ONDA_SEM_CONFERENCIA',    'CONFERENCIA', 'Onda concluída sem conferência', 'BANCO', true, 'TRATAR', 1, NULL, NULL, NULL, '{tg_mov_saida_concluida_sem_conferencia}', 140),
  ('EXP.VOLUME_NF_DIVERGENTE',     'EXPEDICAO',   'Quantidade de volumes diferente da NF', 'BANCO', true, 'TRATAR', 1, NULL, NULL, NULL, '{_fn_registrar_divergencia_volume_nf}', 160),
  ('EXP.VOLUME_AJUSTE',            'EXPEDICAO',   'Volume gerado no embarque, acrescentado, religado, cancelado ou excluído', 'BANCO', true, 'TRATAR', 1, NULL, NULL, NULL,
     '{embarque_gerar_volumes,rpc_volume_acrescentar,rpc_volume_vincular_pedido,fn_cancelar_volume_expedicao,fn_excluir_volume_expedicao}', 161),
  ('ENT.OCORRENCIA_PARADA',        'ENTREGA',     'Ocorrência registrada na parada de entrega', 'BANCO', true, 'TRATAR', 1, NULL, NULL, NULL, '{entrega_parada_ocorrencia}', 170),
  ('DOC.CANCELAMENTO',             'CANCELAMENTO','Cancelamento de documento (ERP ou usuário)', 'BANCO', true, 'INFORMATIVA', 1, NULL, NULL, NULL,
     '{fn_cancelar_documento_entrada,fn_cancelar_documento_saida,fn_cancelar_saida_por_nf_cancelada,separacao_confirmar_entrega_cancelamento}', 180),
  ('DOC.EXCLUSAO',                 'EXCLUSAO',    'Exclusão de documento', 'BANCO', true, 'INFORMATIVA', 1, NULL, NULL, NULL,
     '{fn_excluir_documento_entrada,fn_excluir_documento_saida,rpc_movimento_entrada_cancelar_excluir,rpc_onda_cancelar_excluir}', 181),
  ('DOC.REMOCAO_MOVIMENTO',        'OUTROS',      'Documento removido do movimento de entrada ou da onda', 'BANCO', true, 'INFORMATIVA', 1, NULL, NULL, NULL,
     '{_fn_remocao_doc_entrada_core,_fn_remocao_doc_saida_core,fn_interceptar_retorno_saida}', 182),
  ('MANUAL',                       'OUTROS',      'Registro manual do operador ou do gestor', 'MANUAL', true, 'TRATAR', 1, NULL, NULL, NULL, '{}', 900),
  ('OUTRO.SISTEMA',                'OUTROS',      'Gerada por outra rotina do sistema', 'BANCO', true, 'TRATAR', 1, NULL, NULL, NULL, '{}', 990)
ON CONFLICT (codigo) DO UPDATE SET
  etapa = EXCLUDED.etapa, descricao = EXCLUDED.descricao, fonte = EXCLUDED.fonte, obrigatorio = EXCLUDED.obrigatorio,
  resultado_padrao = EXCLUDED.resultado_padrao, limite_padrao = EXCLUDED.limite_padrao,
  janela_padrao_min = EXCLUDED.janela_padrao_min, contar_por_padrao = EXCLUDED.contar_por_padrao,
  tipo_padrao = EXCLUDED.tipo_padrao, funcoes_origem = EXCLUDED.funcoes_origem, ordem = EXCLUDED.ordem;

-- -------------------------------------------------------------------------------------
-- 2. Regras por cliente + histórico
-- -------------------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.ocorrencia_regra (
  id                     uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id              uuid NOT NULL REFERENCES public.tenant(id),
  armazem_id             uuid REFERENCES public.armazem(id),
  evento_codigo          text NOT NULL REFERENCES public.ocorrencia_evento_catalogo(codigo),
  resultado              text NOT NULL CHECK (resultado IN ('DESLIGADO', 'SO_EVENTO', 'INFORMATIVA', 'TRATAR')),
  limite_ocorrencias     integer NOT NULL DEFAULT 1 CHECK (limite_ocorrencias BETWEEN 1 AND 100),
  janela_minutos         integer CHECK (janela_minutos IS NULL OR janela_minutos BETWEEN 1 AND 1440),
  contar_por             text CHECK (contar_por IS NULL OR contar_por IN ('OPERADOR', 'TAREFA', 'ENDERECO', 'PRODUTO', 'DOCUMENTO')),
  motivo_ocorrencia_id   uuid REFERENCES public.motivo_ocorrencia(id),
  prioridade             public.enum_prioridade_ocorrencia,
  sla_horas              integer CHECK (sla_horas IS NULL OR sla_horas > 0),
  perfil_responsavel_id  uuid REFERENCES public.perfil(id),
  ativo                  boolean NOT NULL DEFAULT true,
  created_at             timestamptz NOT NULL DEFAULT now(),
  created_by             uuid,
  updated_at             timestamptz NOT NULL DEFAULT now(),
  updated_by             uuid,
  CONSTRAINT ocorrencia_regra_janela_chk CHECK (limite_ocorrencias = 1 OR janela_minutos IS NOT NULL)
);
CREATE UNIQUE INDEX IF NOT EXISTS ux_ocorrencia_regra_escopo
  ON public.ocorrencia_regra (tenant_id, evento_codigo, coalesce(armazem_id, '00000000-0000-0000-0000-000000000000'::uuid));
COMMENT ON TABLE public.ocorrencia_regra IS
  'Configuração do cliente por evento. armazem_id nulo = vale para todos os armazéns; a regra do armazém vence. '
  'Sem regra vale o padrão do catálogo. Gravação só por rpc_ocorrencia_regra_salvar / _restaurar.';

CREATE TABLE IF NOT EXISTS public.ocorrencia_regra_historico (
  id             uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id      uuid NOT NULL,
  evento_codigo  text NOT NULL,
  armazem_id     uuid,
  antes          jsonb,
  depois         jsonb,
  usuario_id     uuid,
  criado_em      timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS ix_ocorrencia_regra_historico ON public.ocorrencia_regra_historico (tenant_id, evento_codigo, criado_em DESC);

-- -------------------------------------------------------------------------------------
-- 3. Registro de eventos (imutável)
-- -------------------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.ocorrencia_evento (
  id                   uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id            uuid NOT NULL,
  empresa_id           uuid,
  armazem_id           uuid,
  evento_codigo        text NOT NULL REFERENCES public.ocorrencia_evento_catalogo(codigo),
  ocorrido_em          timestamptz NOT NULL DEFAULT now(),
  registrado_em        timestamptz NOT NULL DEFAULT now(),
  usuario_id           uuid,
  tarefa_id            uuid,
  tarefa_execucao_id   uuid,
  documento_origem_id  uuid,
  tipo_documento_origem text,
  produto_id           uuid,
  endereco_id          uuid,
  valor_lido           text,
  valor_esperado       text,
  quantidade           numeric,
  dados                jsonb,
  resultado            text NOT NULL,
  regra_id             uuid,
  ocorrencia_id        uuid,
  chave_idempotencia   text
);
CREATE UNIQUE INDEX IF NOT EXISTS ux_ocorrencia_evento_idempotencia
  ON public.ocorrencia_evento (tenant_id, chave_idempotencia) WHERE chave_idempotencia IS NOT NULL;
CREATE INDEX IF NOT EXISTS ix_ocorrencia_evento_janela_operador
  ON public.ocorrencia_evento (tenant_id, evento_codigo, usuario_id, ocorrido_em DESC);
CREATE INDEX IF NOT EXISTS ix_ocorrencia_evento_periodo
  ON public.ocorrencia_evento (tenant_id, ocorrido_em DESC);
CREATE INDEX IF NOT EXISTS ix_ocorrencia_evento_ocorrencia
  ON public.ocorrencia_evento (ocorrencia_id) WHERE ocorrencia_id IS NOT NULL;
COMMENT ON TABLE public.ocorrencia_evento IS
  'Todo evento detectado (leitura errada no coletor, rotina do banco, registro manual). Imutável para o usuário; '
  'resultado = o que a regra decidiu (SO_EVENTO, AGUARDANDO_REPETICAO, OCORRENCIA_CRIADA, OCORRENCIA_AGRUPADA, INFORMATIVA, TRATAR).';

-- -------------------------------------------------------------------------------------
-- 4. Colunas novas na ocorrência
-- -------------------------------------------------------------------------------------
ALTER TABLE public.ocorrencia_operacional
  ADD COLUMN IF NOT EXISTS evento_codigo          text,
  ADD COLUMN IF NOT EXISTS regra_id               uuid,
  ADD COLUMN IF NOT EXISTS origem                 text,
  ADD COLUMN IF NOT EXISTS chave_agrupamento      text,
  ADD COLUMN IF NOT EXISTS qtd_eventos_agrupados  integer NOT NULL DEFAULT 1,
  ADD COLUMN IF NOT EXISTS ultimo_evento_em       timestamptz,
  ADD COLUMN IF NOT EXISTS perfil_responsavel_id  uuid;
COMMENT ON COLUMN public.ocorrencia_operacional.evento_codigo IS 'Evento do catálogo que gerou a ocorrência (nulo nas anteriores a 08/12/2026 sem correspondência).';
COMMENT ON COLUMN public.ocorrencia_operacional.chave_agrupamento IS 'Contagem da repetição (ex.: OPERADOR:<id>): eventos iguais na janela somam nesta ocorrência.';

CREATE INDEX IF NOT EXISTS ix_ocorrencia_operacional_agrupamento
  ON public.ocorrencia_operacional (tenant_id, evento_codigo, chave_agrupamento, status)
  WHERE chave_agrupamento IS NOT NULL;

-- Evento das ocorrências já gravadas (melhor correspondência; sem mexer em updated_at)
ALTER TABLE public.ocorrencia_operacional DISABLE TRIGGER trg_ocorrencia_operacional_updated_at;
UPDATE public.ocorrencia_operacional
   SET evento_codigo = CASE
         WHEN tipo_ocorrencia::text = 'CANCELAMENTO_DOCUMENTO' THEN 'DOC.CANCELAMENTO'
         WHEN tipo_ocorrencia::text = 'EXCLUSAO_DOCUMENTO' THEN 'DOC.EXCLUSAO'
         WHEN tipo_ocorrencia::text = 'REMOCAO_DOCUMENTO_MOVIMENTO' THEN 'DOC.REMOCAO_MOVIMENTO'
         WHEN etapa_ocorrencia::text = 'SEPARACAO' AND tipo_documento_origem = 'MOVIMENTO_SAIDA' AND quantidade_divergente > 0 THEN 'SEP.CORTE'
         WHEN etapa_ocorrencia::text = 'RECEBIMENTO' AND tipo_documento_origem = 'MOVIMENTO_ENTRADA_ITEM'
              AND tipo_ocorrencia::text IN ('FALTA', 'SOBRA') THEN 'RECEB.DIVERGENCIA_QTD'
         WHEN etapa_ocorrencia::text = 'ENTREGA' THEN 'ENT.OCORRENCIA_PARADA'
         ELSE NULL END,
       origem = coalesce(origem, 'AUTOMATICA'),
       ultimo_evento_em = coalesce(ultimo_evento_em, criado_em)
 WHERE evento_codigo IS NULL;
ALTER TABLE public.ocorrencia_operacional ENABLE TRIGGER trg_ocorrencia_operacional_updated_at;

-- -------------------------------------------------------------------------------------
-- 5. Acesso ao módulo (ponto único da licença futura)
-- -------------------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.fn_ocorrencia_acesso(p_tenant_id uuid, p_modulos text[], p_acao text)
RETURNS boolean
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path TO 'public'
AS $function$
DECLARE
  v_role text := nullif(current_setting('request.jwt.claims', true), '')::jsonb ->> 'role';
BEGIN
  -- Licença: quando existir, entra aqui (tenant sem o módulo = false), sem mudar telas nem RPCs.
  IF v_role IS NULL OR v_role = 'service_role' THEN
    RETURN true;
  END IF;
  RETURN EXISTS (
    SELECT 1
      FROM usuario u
      JOIN usuario_perfil up   ON up.usuario_id = u.id AND up.tenant_id = u.tenant_id
      JOIN perfil per          ON per.id = up.perfil_id AND per.ativo = true
      JOIN perfil_permissao pp ON pp.perfil_id = up.perfil_id AND pp.tenant_id = up.tenant_id
      JOIN permissao p         ON p.id = pp.permissao_id
      JOIN modulo m            ON m.id = p.modulo_id AND m.tenant_id = u.tenant_id AND m.ativo = true
     WHERE u.auth_user_id = auth.uid()
       AND u.tenant_id = p_tenant_id
       AND u.ativo = true
       AND m.codigo = ANY (p_modulos)
       AND p.acao::text = upper(p_acao)
       AND NOT EXISTS (SELECT 1 FROM perfil_menu_config c
                        WHERE c.perfil_id = up.perfil_id AND c.menu_grupo = m.menu_grupo AND c.visivel = false));
END;
$function$;
REVOKE ALL ON FUNCTION public.fn_ocorrencia_acesso(uuid, text[], text) FROM public, anon;
GRANT EXECUTE ON FUNCTION public.fn_ocorrencia_acesso(uuid, text[], text) TO authenticated, service_role;

-- Módulos e grupo de menu "ocorrencias"
CREATE OR REPLACE FUNCTION public.fn_seed_modulos_ocorrencias(p_tenant_id uuid)
RETURNS integer
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public'
AS $function$
DECLARE
  v_def record; v_mod_id uuid; v_perm_id uuid; v_acao text; v_perfil text; v_cnt integer := 0;
BEGIN
  IF p_tenant_id IS NULL THEN RAISE EXCEPTION 'tenant_id obrigatório'; END IF;

  FOR v_def IN
    SELECT * FROM (VALUES
      ('web.ocorrencias.regras', 'Ocorrências - Regras automáticas', 'WEB',
         ARRAY['READ', 'UPDATE'],
         jsonb_build_object('ADMINISTRADOR', ARRAY['READ', 'UPDATE'], 'SUPERVISOR', ARRAY['READ']))
    ) AS d(codigo, descricao, ambiente, acoes, grants)
  LOOP
    INSERT INTO public.modulo (tenant_id, codigo, descricao, ambiente, ativo, menu_grupo)
    VALUES (p_tenant_id, v_def.codigo, v_def.descricao, v_def.ambiente::enum_ambiente_modulo, true, 'ocorrencias')
    ON CONFLICT (tenant_id, codigo) DO NOTHING;
    SELECT id INTO v_mod_id FROM public.modulo WHERE tenant_id = p_tenant_id AND codigo = v_def.codigo;

    FOREACH v_acao IN ARRAY v_def.acoes LOOP
      INSERT INTO public.permissao (tenant_id, modulo_id, acao, descricao)
      VALUES (p_tenant_id, v_mod_id, v_acao::enum_acao_permissao, v_def.descricao || ' - ' || v_acao)
      ON CONFLICT (tenant_id, modulo_id, acao) DO NOTHING;
      SELECT id INTO v_perm_id FROM public.permissao
       WHERE tenant_id = p_tenant_id AND modulo_id = v_mod_id AND acao = v_acao::enum_acao_permissao;
      FOR v_perfil IN SELECT jsonb_object_keys(v_def.grants) LOOP
        IF (v_def.grants -> v_perfil) ? v_acao THEN
          INSERT INTO public.perfil_permissao (tenant_id, perfil_id, permissao_id)
          SELECT p_tenant_id, pf.id, v_perm_id FROM public.perfil pf
           WHERE pf.tenant_id = p_tenant_id AND upper(pf.nome) = v_perfil
          ON CONFLICT (tenant_id, perfil_id, permissao_id) DO NOTHING;
        END IF;
      END LOOP;
    END LOOP;
    v_cnt := v_cnt + 1;
  END LOOP;

  -- Telas que já existiam saem de Operação/Configurações e vão para o grupo próprio (códigos mantidos).
  UPDATE public.modulo SET menu_grupo = 'ocorrencias'
   WHERE tenant_id = p_tenant_id
     AND (codigo IN ('web.atividades.ocorrencias', 'web.config.motivos-ocorrencia', 'web.config.ocorrencia-sla')
          OR codigo LIKE 'web.atividades.ocorrencias.%'
          OR codigo LIKE 'web.ocorrencias.%')
     AND menu_grupo IS DISTINCT FROM 'ocorrencias';

  RETURN v_cnt;
END;
$function$;
REVOKE ALL ON FUNCTION public.fn_seed_modulos_ocorrencias(uuid) FROM public, anon, authenticated;

-- Perfil que escondia Operação ou Configurações não passa a ver as telas de ocorrência
-- (nenhum perfil de produção escondia esses grupos em 08/12/2026; regra só para não ampliar acesso)
INSERT INTO public.perfil_menu_config (tenant_id, perfil_id, menu_grupo, visivel)
SELECT DISTINCT c.tenant_id, c.perfil_id, 'ocorrencias', false
  FROM public.perfil_menu_config c
 WHERE c.menu_grupo IN ('operacao', 'configuracoes') AND c.visivel = false
ON CONFLICT (tenant_id, perfil_id, menu_grupo) DO NOTHING;

DO $$
DECLARE t record;
BEGIN
  FOR t IN SELECT id FROM public.tenant LOOP
    PERFORM public.fn_seed_modulos_ocorrencias(t.id);
  END LOOP;
END $$;

-- Cliente novo já nasce com o módulo
DO $$
DECLARE
  v_def   text;
  v_velho constant text := 'PERFORM public.fn_seed_modulos_lms(p_tenant_id); -- módulo LMS (fase 6)';
BEGIN
  SELECT pg_get_functiondef(p.oid) INTO v_def FROM pg_proc p JOIN pg_namespace n ON n.oid = p.pronamespace
   WHERE n.nspname = 'public' AND p.proname = 'fn_provisionar_tenant_completo';
  IF position('fn_seed_modulos_ocorrencias' IN v_def) > 0 THEN RETURN; END IF;
  IF (length(v_def) - length(replace(v_def, v_velho, ''))) / length(v_velho) <> 1 THEN
    RAISE EXCEPTION 'ocorrencias_f1: chamada do seed do LMS não encontrada exatamente uma vez no provisionamento';
  END IF;
  EXECUTE replace(v_def, v_velho, v_velho || E'\n  PERFORM public.fn_seed_modulos_ocorrencias(p_tenant_id); -- módulo Ocorrências (fase 1)');
END $$;

-- -------------------------------------------------------------------------------------
-- 6. Regra efetiva e origem do evento
-- -------------------------------------------------------------------------------------
-- Regra do armazém > regra de todos os armazéns > padrão do catálogo.
CREATE OR REPLACE FUNCTION public._fn_ocorrencia_regra_efetiva(p_tenant_id uuid, p_armazem_id uuid, p_evento_codigo text)
RETURNS TABLE (
  regra_id uuid, personalizada boolean, resultado text, limite_ocorrencias integer, janela_minutos integer,
  contar_por text, motivo_ocorrencia_id uuid, prioridade public.enum_prioridade_ocorrencia,
  sla_horas integer, perfil_responsavel_id uuid
)
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path TO 'public'
AS $function$
  SELECT x.regra_id, x.personalizada, x.resultado, x.limite_ocorrencias, x.janela_minutos, x.contar_por,
         x.motivo_ocorrencia_id, x.prioridade, x.sla_horas, x.perfil_responsavel_id
    FROM (
      SELECT r.id AS regra_id, true AS personalizada, r.resultado, r.limite_ocorrencias, r.janela_minutos, r.contar_por,
             r.motivo_ocorrencia_id, r.prioridade, r.sla_horas, r.perfil_responsavel_id,
             CASE WHEN r.armazem_id IS NULL THEN 2 ELSE 1 END AS ordem
        FROM ocorrencia_regra r
       WHERE r.tenant_id = p_tenant_id AND r.evento_codigo = p_evento_codigo AND r.ativo
         AND (r.armazem_id = p_armazem_id OR r.armazem_id IS NULL)
      UNION ALL
      SELECT NULL::uuid, false, c.resultado_padrao, c.limite_padrao, c.janela_padrao_min, c.contar_por_padrao,
             NULL::uuid, NULL::public.enum_prioridade_ocorrencia, NULL::integer, NULL::uuid, 3
        FROM ocorrencia_evento_catalogo c
       WHERE c.codigo = p_evento_codigo
    ) x
   ORDER BY x.ordem
   LIMIT 1;
$function$;
REVOKE ALL ON FUNCTION public._fn_ocorrencia_regra_efetiva(uuid, uuid, text) FROM public, anon, authenticated;

-- Descobre o evento pela pilha de chamadas: a 1ª função (mais interna) que está no catálogo.
-- Só a função central na pilha = registro manual; outra função fora do catálogo = OUTRO.SISTEMA.
CREATE OR REPLACE FUNCTION public._fn_ocorrencia_evento_do_contexto(p_contexto text)
RETURNS text
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path TO 'public'
AS $function$
DECLARE
  v_nome     text;
  v_codigo   text;
  v_central  boolean := false;
  v_outra    boolean := false;
BEGIN
  FOR v_nome IN
    SELECT m[1] FROM regexp_matches(coalesce(p_contexto, ''), 'function "?(?:public\.)?([A-Za-z0-9_]+)', 'g') AS m
  LOOP
    -- inline_code_block = bloco DO avulso (console/teste), não é rotina do sistema
    IF v_nome IN ('_fn_ocorrencia_aplicar_padroes', '_fn_ocorrencia_evento_do_contexto', 'inline_code_block') THEN CONTINUE; END IF;
    IF v_nome = 'registrar_ocorrencia_operacional' THEN v_central := true; CONTINUE; END IF;
    SELECT c.codigo INTO v_codigo FROM ocorrencia_evento_catalogo c WHERE v_nome = ANY (c.funcoes_origem) LIMIT 1;
    IF v_codigo IS NOT NULL THEN RETURN v_codigo; END IF;
    v_outra := true;
  END LOOP;
  RETURN CASE WHEN v_central AND NOT v_outra THEN 'MANUAL' ELSE 'OUTRO.SISTEMA' END;
END;
$function$;
REVOKE ALL ON FUNCTION public._fn_ocorrencia_evento_do_contexto(text) FROM public, anon, authenticated;

-- -------------------------------------------------------------------------------------
-- 7. Gatilho de padrões (substitui o da Fase 0): evento, regra, motivo, natureza, prazo
-- -------------------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public._fn_ocorrencia_aplicar_padroes()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public'
AS $function$
DECLARE
  v_ctx       text;
  v_marcado   text := nullif(current_setting('logitrack.ocorrencia_evento_codigo', true), '');
  v_pers      boolean := false;   -- há regra do cliente (não só o padrão do catálogo)
  v_res       text;               -- resultado da regra efetiva
  v_r_id      uuid;
  v_r_motivo  uuid;
  v_r_prio    public.enum_prioridade_ocorrencia;
  v_r_sla     integer;
  v_r_perfil  uuid;
  v_tipo      public.enum_tipo_ocorrencia;
  v_prio      public.enum_prioridade_ocorrencia;
  v_sla       integer;
  v_natureza  text;
  v_horas     numeric;
BEGIN
  -- Evento e regra. Falha aqui nunca bloqueia quem grava a ocorrência: volta ao comportamento da Fase 0.
  BEGIN
    -- Evento: informado > marcado por fn_ocorrencia_disparar > pilha de chamadas
    IF NEW.evento_codigo IS NULL THEN
      IF v_marcado IS NOT NULL THEN
        NEW.evento_codigo := v_marcado;
      ELSE
        GET DIAGNOSTICS v_ctx = PG_CONTEXT;
        NEW.evento_codigo := public._fn_ocorrencia_evento_do_contexto(v_ctx);
      END IF;
    END IF;
    -- Regra do cliente (ou padrão do catálogo)
    SELECT r.personalizada, r.resultado, r.regra_id, r.motivo_ocorrencia_id, r.prioridade, r.sla_horas, r.perfil_responsavel_id
      INTO v_pers, v_res, v_r_id, v_r_motivo, v_r_prio, v_r_sla, v_r_perfil
      FROM public._fn_ocorrencia_regra_efetiva(NEW.tenant_id, NEW.armazem_id, NEW.evento_codigo) r;
    v_pers := coalesce(v_pers, false);
  EXCEPTION WHEN OTHERS THEN
    RAISE WARNING 'ocorrencia: regra não aplicada (%)', SQLERRM;
    NEW.evento_codigo := coalesce(NEW.evento_codigo, 'OUTRO.SISTEMA');
    v_pers := false; v_res := NULL;
  END;
  NEW.origem := coalesce(NEW.origem, CASE
    WHEN current_setting('logitrack.ocorrencia_via_disparo', true) = '1' THEN 'COLETOR'
    WHEN NEW.evento_codigo = 'MANUAL' THEN 'MANUAL'
    ELSE 'AUTOMATICA' END);
  NEW.ultimo_evento_em := coalesce(NEW.ultimo_evento_em, NEW.criado_em, now());
  IF v_pers THEN
    NEW.regra_id := coalesce(NEW.regra_id, v_r_id);
    NEW.perfil_responsavel_id := coalesce(NEW.perfil_responsavel_id, v_r_perfil);
    IF NEW.motivo_ocorrencia_id IS NULL THEN NEW.motivo_ocorrencia_id := v_r_motivo; END IF;
    IF (NEW.prioridade IS NULL OR NEW.prioridade::text = 'NORMAL') AND v_r_prio IS NOT NULL THEN
      NEW.prioridade := v_r_prio;
    END IF;
  END IF;

  -- Padrões do motivo
  IF NEW.motivo_ocorrencia_id IS NOT NULL THEN
    SELECT tipo_ocorrencia_padrao, prioridade_padrao, sla_horas, natureza_padrao
      INTO v_tipo, v_prio, v_sla, v_natureza
      FROM public.motivo_ocorrencia
     WHERE id = NEW.motivo_ocorrencia_id AND tenant_id = NEW.tenant_id;
  END IF;
  IF (NEW.tipo_ocorrencia IS NULL OR NEW.tipo_ocorrencia::text = 'OUTROS') AND v_tipo IS NOT NULL THEN
    NEW.tipo_ocorrencia := v_tipo;
  END IF;
  IF (NEW.prioridade IS NULL OR NEW.prioridade::text = 'NORMAL') AND v_prio IS NOT NULL THEN
    NEW.prioridade := v_prio;
  END IF;

  -- Natureza: regra do cliente > documento (cancelamento/exclusão/remoção) > motivo > catálogo
  IF NEW.natureza IS NULL THEN
    IF v_pers AND v_res IN ('INFORMATIVA', 'TRATAR') THEN
      NEW.natureza := v_res;
    ELSIF NEW.tipo_ocorrencia::text IN ('EXCLUSAO_DOCUMENTO', 'CANCELAMENTO_DOCUMENTO', 'REMOCAO_DOCUMENTO_MOVIMENTO')
       OR NEW.etapa_ocorrencia::text IN ('EXCLUSAO', 'CANCELAMENTO') THEN
      NEW.natureza := 'INFORMATIVA';
    ELSIF v_natureza IS NOT NULL THEN
      NEW.natureza := v_natureza;
    ELSIF v_res = 'INFORMATIVA' THEN
      NEW.natureza := 'INFORMATIVA';
    ELSE
      NEW.natureza := 'TRATAR';
    END IF;
  END IF;

  -- Prazo: regra > motivo > prioridade do armazém (só o que precisa de tratamento)
  IF NEW.vencimento_sla_em IS NULL AND NEW.natureza = 'TRATAR' THEN
    IF v_pers AND v_r_sla IS NOT NULL THEN
      v_horas := v_r_sla;
    ELSIF v_sla IS NOT NULL AND v_sla > 0 THEN
      v_horas := v_sla;
    ELSE
      SELECT c.sla_horas INTO v_horas
        FROM public.ocorrencia_sla_config c
       WHERE c.tenant_id = NEW.tenant_id AND c.prioridade = NEW.prioridade AND c.ativo = true
         AND (c.armazem_id = NEW.armazem_id OR c.armazem_id IS NULL)
       ORDER BY c.armazem_id NULLS LAST
       LIMIT 1;
    END IF;
    IF v_horas IS NOT NULL AND v_horas > 0 THEN
      NEW.vencimento_sla_em := coalesce(NEW.criado_em, now()) + make_interval(hours => v_horas::int);
    END IF;
  END IF;

  RETURN NEW;
END;
$function$;
REVOKE ALL ON FUNCTION public._fn_ocorrencia_aplicar_padroes() FROM public, anon, authenticated;

-- Toda ocorrência gravada fora de fn_ocorrencia_disparar também entra no registro de eventos
CREATE OR REPLACE FUNCTION public._fn_ocorrencia_evento_log()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public'
AS $function$
BEGIN
  IF coalesce(current_setting('logitrack.ocorrencia_via_disparo', true), '') = '1' THEN
    RETURN NEW;
  END IF;
  BEGIN
    INSERT INTO public.ocorrencia_evento (
      tenant_id, empresa_id, armazem_id, evento_codigo, ocorrido_em, usuario_id, tarefa_id, tarefa_execucao_id,
      documento_origem_id, tipo_documento_origem, produto_id, endereco_id, quantidade, resultado, regra_id, ocorrencia_id)
    VALUES (
      NEW.tenant_id, NEW.empresa_id, NEW.armazem_id, coalesce(NEW.evento_codigo, 'OUTRO.SISTEMA'), NEW.criado_em,
      coalesce(NEW.criado_por, NEW.usuario_causador_id), NEW.tarefa_id, NEW.tarefa_execucao_id,
      NEW.documento_origem_id, NEW.tipo_documento_origem, NEW.produto_id, NEW.endereco_id, NEW.quantidade_divergente,
      NEW.natureza, NEW.regra_id, NEW.id);
  EXCEPTION WHEN OTHERS THEN
    RAISE WARNING 'ocorrencia: evento não registrado (%)', SQLERRM;  -- o registro de eventos nunca bloqueia a operação
  END;
  RETURN NEW;
END;
$function$;
REVOKE ALL ON FUNCTION public._fn_ocorrencia_evento_log() FROM public, anon, authenticated;

DROP TRIGGER IF EXISTS trg_ocorrencia_evento_log ON public.ocorrencia_operacional;
CREATE TRIGGER trg_ocorrencia_evento_log
  AFTER INSERT ON public.ocorrencia_operacional
  FOR EACH ROW EXECUTE FUNCTION public._fn_ocorrencia_evento_log();

-- -------------------------------------------------------------------------------------
-- 8. Entrada única dos eventos do coletor (repetição em janela, agrupamento, idempotência)
-- -------------------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.fn_ocorrencia_disparar(p_evento_codigo text, p_contexto jsonb)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public'
AS $function$
DECLARE
  v_tenant    uuid := public.get_current_tenant();
  v_usuario   uuid := public.fn_audit_usuario_atual();
  v_ctx       jsonb := coalesce(p_contexto, '{}'::jsonb);
  v_cat       public.ocorrencia_evento_catalogo%ROWTYPE;
  v_regra     record;
  v_empresa   uuid;
  v_armazem   uuid;
  v_chave     text := nullif(btrim(coalesce(v_ctx ->> 'chave', '')), '');
  v_quando    timestamptz;
  v_valor_chave uuid;
  v_agrup     text;
  v_evento    uuid;
  v_ja        record;
  v_oc        record;
  v_qtd       integer;
  v_res       jsonb;
  v_nome      text;
  v_obs       text;
BEGIN
  IF v_tenant IS NULL OR v_usuario IS NULL THEN
    RAISE EXCEPTION USING ERRCODE = 'P0001', MESSAGE = jsonb_build_object('codigo', 'SESSAO_SEM_TENANT', 'mensagem', 'Sessão sem empresa válida. Entre novamente.')::text;
  END IF;

  SELECT * INTO v_cat FROM ocorrencia_evento_catalogo WHERE codigo = p_evento_codigo AND ativo;
  IF NOT FOUND OR v_cat.fonte <> 'COLETOR' THEN
    RAISE EXCEPTION USING ERRCODE = 'P0001', MESSAGE = jsonb_build_object('codigo', 'OCORRENCIA_EVENTO_INVALIDO', 'mensagem', 'Evento de ocorrência desconhecido.')::text;
  END IF;

  -- Reenvio (fila offline): devolve o que já foi decidido
  IF v_chave IS NOT NULL THEN
    SELECT id, resultado, ocorrencia_id INTO v_ja FROM ocorrencia_evento WHERE tenant_id = v_tenant AND chave_idempotencia = v_chave;
    IF FOUND THEN
      RETURN jsonb_build_object('sucesso', true, 'duplicado', true, 'evento_id', v_ja.id, 'resultado', v_ja.resultado, 'ocorrencia_id', v_ja.ocorrencia_id);
    END IF;
  END IF;

  -- Empresa e armazém do contexto têm de ser do cliente da sessão
  v_empresa := nullif(v_ctx ->> 'empresa_id', '')::uuid;
  v_armazem := nullif(v_ctx ->> 'armazem_id', '')::uuid;
  IF v_empresa IS NULL OR NOT EXISTS (SELECT 1 FROM empresa WHERE id = v_empresa AND tenant_id = v_tenant) THEN
    RAISE EXCEPTION USING ERRCODE = 'P0001', MESSAGE = jsonb_build_object('codigo', 'OCORRENCIA_EMPRESA_INVALIDA', 'mensagem', 'Empresa inválida para o registro do evento.')::text;
  END IF;
  IF v_armazem IS NOT NULL AND NOT EXISTS (SELECT 1 FROM armazem WHERE id = v_armazem AND tenant_id = v_tenant) THEN
    v_armazem := NULL;
  END IF;

  -- Hora do aparelho (eventos offline chegam depois); fora de faixa vale a do servidor
  v_quando := nullif(v_ctx ->> 'ocorrido_em', '')::timestamptz;
  IF v_quando IS NULL OR v_quando > now() + interval '5 minutes' OR v_quando < now() - interval '7 days' THEN
    v_quando := now();
  END IF;

  SELECT * INTO v_regra FROM public._fn_ocorrencia_regra_efetiva(v_tenant, v_armazem, p_evento_codigo);
  IF v_regra.resultado = 'DESLIGADO' THEN
    RETURN jsonb_build_object('sucesso', true, 'resultado', 'DESLIGADO');
  END IF;

  INSERT INTO ocorrencia_evento (
    tenant_id, empresa_id, armazem_id, evento_codigo, ocorrido_em, usuario_id, tarefa_id, tarefa_execucao_id,
    documento_origem_id, tipo_documento_origem, produto_id, endereco_id, valor_lido, valor_esperado, quantidade,
    dados, resultado, regra_id, chave_idempotencia)
  VALUES (
    v_tenant, v_empresa, v_armazem, p_evento_codigo, v_quando, v_usuario,
    nullif(v_ctx ->> 'tarefa_id', '')::uuid, nullif(v_ctx ->> 'tarefa_execucao_id', '')::uuid,
    nullif(v_ctx ->> 'documento_origem_id', '')::uuid, nullif(v_ctx ->> 'tipo_documento_origem', ''),
    nullif(v_ctx ->> 'produto_id', '')::uuid, nullif(v_ctx ->> 'endereco_id', '')::uuid,
    left(nullif(v_ctx ->> 'valor_lido', ''), 200), left(nullif(v_ctx ->> 'valor_esperado', ''), 200),
    nullif(v_ctx ->> 'quantidade', '')::numeric, v_ctx -> 'dados',
    'SO_EVENTO', v_regra.regra_id, v_chave)
  RETURNING id INTO v_evento;

  IF v_regra.resultado = 'SO_EVENTO' THEN
    RETURN jsonb_build_object('sucesso', true, 'evento_id', v_evento, 'resultado', 'SO_EVENTO');
  END IF;

  -- Chave da contagem: por operador (padrão), tarefa, endereço, produto ou documento
  SELECT CASE coalesce(v_regra.contar_por, 'OPERADOR')
           WHEN 'OPERADOR' THEN e.usuario_id WHEN 'TAREFA' THEN e.tarefa_id WHEN 'ENDERECO' THEN e.endereco_id
           WHEN 'PRODUTO' THEN e.produto_id ELSE e.documento_origem_id END
    INTO v_valor_chave FROM ocorrencia_evento e WHERE e.id = v_evento;
  v_agrup := coalesce(v_regra.contar_por, 'OPERADOR') || ':' || coalesce(v_valor_chave::text, '-');

  -- Uma decisão por vez para a mesma chave (dois aparelhos ao mesmo tempo)
  PERFORM pg_advisory_xact_lock(hashtextextended(v_tenant::text || '|' || p_evento_codigo || '|' || v_agrup, 0));

  -- Ocorrência aberta da mesma chave, com evento dentro da janela: soma nela
  SELECT o.id, o.numero_ocorrencia INTO v_oc
    FROM ocorrencia_operacional o
   WHERE o.tenant_id = v_tenant AND o.evento_codigo = p_evento_codigo AND o.chave_agrupamento = v_agrup
     AND o.status::text IN ('ABERTA', 'EM_INVESTIGACAO', 'EM_TRATAMENTO')
     AND (v_regra.janela_minutos IS NULL OR o.ultimo_evento_em >= v_quando - make_interval(mins => v_regra.janela_minutos))
   ORDER BY o.ultimo_evento_em DESC
   LIMIT 1
   FOR UPDATE;
  IF FOUND THEN
    UPDATE ocorrencia_operacional
       SET qtd_eventos_agrupados = qtd_eventos_agrupados + 1,
           ultimo_evento_em = greatest(ultimo_evento_em, v_quando)
     WHERE id = v_oc.id;
    UPDATE ocorrencia_evento SET resultado = 'OCORRENCIA_AGRUPADA', ocorrencia_id = v_oc.id WHERE id = v_evento;
    RETURN jsonb_build_object('sucesso', true, 'evento_id', v_evento, 'resultado', 'OCORRENCIA_AGRUPADA',
                              'ocorrencia_id', v_oc.id, 'numero_ocorrencia', v_oc.numero_ocorrencia);
  END IF;

  -- Quantos eventos iguais, da mesma chave e ainda sem ocorrência, há na janela
  SELECT count(*) INTO v_qtd
    FROM ocorrencia_evento e
   WHERE e.tenant_id = v_tenant AND e.evento_codigo = p_evento_codigo AND e.ocorrencia_id IS NULL
     AND e.resultado IN ('SO_EVENTO', 'AGUARDANDO_REPETICAO')
     AND (CASE coalesce(v_regra.contar_por, 'OPERADOR')
            WHEN 'OPERADOR' THEN e.usuario_id WHEN 'TAREFA' THEN e.tarefa_id WHEN 'ENDERECO' THEN e.endereco_id
            WHEN 'PRODUTO' THEN e.produto_id ELSE e.documento_origem_id END) IS NOT DISTINCT FROM v_valor_chave
     AND (v_regra.janela_minutos IS NULL OR e.ocorrido_em BETWEEN v_quando - make_interval(mins => v_regra.janela_minutos) AND v_quando);

  IF v_qtd < v_regra.limite_ocorrencias THEN
    UPDATE ocorrencia_evento SET resultado = 'AGUARDANDO_REPETICAO' WHERE id = v_evento;
    RETURN jsonb_build_object('sucesso', true, 'evento_id', v_evento, 'resultado', 'AGUARDANDO_REPETICAO',
                              'eventos_na_janela', v_qtd, 'limite', v_regra.limite_ocorrencias, 'janela_minutos', v_regra.janela_minutos);
  END IF;

  -- Chegou ao limite: abre a ocorrência pela função central, já com o evento marcado
  SELECT coalesce(nome, login) INTO v_nome FROM usuario WHERE id = v_usuario;
  v_obs := format('%s: %s vez(es)%s. Último: lido "%s", esperado "%s". Operador: %s.',
                  v_cat.descricao, v_qtd,
                  CASE WHEN v_regra.janela_minutos IS NOT NULL THEN format(' em %s min', v_regra.janela_minutos) ELSE '' END,
                  coalesce(v_ctx ->> 'valor_lido', '—'), coalesce(v_ctx ->> 'valor_esperado', '—'), coalesce(v_nome, '—'));

  PERFORM set_config('logitrack.ocorrencia_evento_codigo', p_evento_codigo, true);
  PERFORM set_config('logitrack.ocorrencia_via_disparo', '1', true);
  v_res := public.registrar_ocorrencia_operacional(
    p_tenant_id => v_tenant, p_empresa_id => v_empresa, p_armazem_id => v_armazem,
    p_etapa_ocorrencia => v_cat.etapa, p_tipo_ocorrencia => coalesce(v_cat.tipo_padrao, 'OUTROS'),
    p_motivo_ocorrencia_id => v_regra.motivo_ocorrencia_id,
    p_produto_id => nullif(v_ctx ->> 'produto_id', '')::uuid, p_endereco_id => nullif(v_ctx ->> 'endereco_id', '')::uuid,
    p_tarefa_id => nullif(v_ctx ->> 'tarefa_id', '')::uuid, p_tarefa_execucao_id => nullif(v_ctx ->> 'tarefa_execucao_id', '')::uuid,
    p_documento_origem_id => nullif(v_ctx ->> 'documento_origem_id', '')::uuid,
    p_tipo_documento_origem => nullif(v_ctx ->> 'tipo_documento_origem', ''),
    p_usuario_criador_id => v_usuario, p_usuario_causador_id => v_usuario,
    p_observacao => v_obs, p_prioridade => v_regra.prioridade::text);
  PERFORM set_config('logitrack.ocorrencia_evento_codigo', '', true);
  PERFORM set_config('logitrack.ocorrencia_via_disparo', '', true);

  IF NOT coalesce((v_res ->> 'sucesso')::boolean, false) THEN
    RAISE EXCEPTION USING ERRCODE = 'P0001', MESSAGE = jsonb_build_object('codigo', coalesce(v_res ->> 'codigo', 'OCORRENCIA_ERRO'),
      'mensagem', coalesce(v_res ->> 'mensagem', 'Não foi possível registrar a ocorrência.'))::text;
  END IF;

  UPDATE ocorrencia_operacional
     SET chave_agrupamento = v_agrup, qtd_eventos_agrupados = v_qtd, ultimo_evento_em = v_quando,
         regra_id = coalesce(regra_id, v_regra.regra_id)
   WHERE id = (v_res ->> 'ocorrencia_id')::uuid;

  UPDATE ocorrencia_evento e
     SET resultado = CASE WHEN e.id = v_evento THEN 'OCORRENCIA_CRIADA' ELSE 'OCORRENCIA_AGRUPADA' END,
         ocorrencia_id = (v_res ->> 'ocorrencia_id')::uuid
   WHERE e.tenant_id = v_tenant AND e.evento_codigo = p_evento_codigo AND e.ocorrencia_id IS NULL
     AND e.resultado IN ('SO_EVENTO', 'AGUARDANDO_REPETICAO')
     AND (CASE coalesce(v_regra.contar_por, 'OPERADOR')
            WHEN 'OPERADOR' THEN e.usuario_id WHEN 'TAREFA' THEN e.tarefa_id WHEN 'ENDERECO' THEN e.endereco_id
            WHEN 'PRODUTO' THEN e.produto_id ELSE e.documento_origem_id END) IS NOT DISTINCT FROM v_valor_chave
     AND (v_regra.janela_minutos IS NULL OR e.ocorrido_em BETWEEN v_quando - make_interval(mins => v_regra.janela_minutos) AND v_quando);

  RETURN jsonb_build_object('sucesso', true, 'evento_id', v_evento, 'resultado', 'OCORRENCIA_CRIADA',
                            'ocorrencia_id', v_res ->> 'ocorrencia_id', 'numero_ocorrencia', v_res -> 'numero_ocorrencia',
                            'eventos_na_janela', v_qtd);
END;
$function$;
REVOKE ALL ON FUNCTION public.fn_ocorrencia_disparar(text, jsonb) FROM public, anon;
GRANT EXECUTE ON FUNCTION public.fn_ocorrencia_disparar(text, jsonb) TO authenticated, service_role;

-- -------------------------------------------------------------------------------------
-- 9. Tela de regras: listar, salvar, restaurar o padrão
-- -------------------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.rpc_ocorrencia_regras_listar(p_armazem_id uuid DEFAULT NULL)
RETURNS jsonb
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path TO 'public'
AS $function$
DECLARE
  v_tenant uuid := public.get_current_tenant();
BEGIN
  IF v_tenant IS NULL OR NOT public.fn_ocorrencia_acesso(v_tenant, ARRAY['web.ocorrencias.regras'], 'READ') THEN
    RAISE EXCEPTION USING ERRCODE = 'P0001', MESSAGE = jsonb_build_object('codigo', 'SEM_PERMISSAO_MODULO',
      'mensagem', 'Seu perfil não tem acesso às regras de ocorrência. Fale com o administrador.')::text;
  END IF;

  RETURN coalesce((
    SELECT jsonb_agg(jsonb_build_object(
      'codigo', c.codigo, 'etapa', c.etapa, 'descricao', c.descricao, 'fonte', c.fonte, 'obrigatorio', c.obrigatorio,
      'padrao', jsonb_build_object('resultado', c.resultado_padrao, 'limite_ocorrencias', c.limite_padrao,
                                   'janela_minutos', c.janela_padrao_min, 'contar_por', c.contar_por_padrao),
      'regra_todos', (SELECT to_jsonb(r) - 'tenant_id' FROM ocorrencia_regra r
                       WHERE r.tenant_id = v_tenant AND r.evento_codigo = c.codigo AND r.armazem_id IS NULL),
      'regra_armazem', CASE WHEN p_armazem_id IS NULL THEN NULL ELSE
                         (SELECT to_jsonb(r) - 'tenant_id' FROM ocorrencia_regra r
                           WHERE r.tenant_id = v_tenant AND r.evento_codigo = c.codigo AND r.armazem_id = p_armazem_id) END,
      'eventos_7d', (SELECT count(*) FROM ocorrencia_evento e
                      WHERE e.tenant_id = v_tenant AND e.evento_codigo = c.codigo AND e.ocorrido_em >= now() - interval '7 days'
                        AND (p_armazem_id IS NULL OR e.armazem_id = p_armazem_id)),
      'ocorrencias_7d', (SELECT count(*) FROM ocorrencia_operacional o
                          WHERE o.tenant_id = v_tenant AND o.evento_codigo = c.codigo AND o.criado_em >= now() - interval '7 days'
                            AND (p_armazem_id IS NULL OR o.armazem_id = p_armazem_id))
    ) ORDER BY c.ordem, c.codigo)
      FROM ocorrencia_evento_catalogo c
     WHERE c.ativo AND c.codigo <> 'OUTRO.SISTEMA'), '[]'::jsonb);
END;
$function$;
REVOKE ALL ON FUNCTION public.rpc_ocorrencia_regras_listar(uuid) FROM public, anon;
GRANT EXECUTE ON FUNCTION public.rpc_ocorrencia_regras_listar(uuid) TO authenticated, service_role;

CREATE OR REPLACE FUNCTION public.rpc_ocorrencia_regra_salvar(
  p_evento_codigo text, p_armazem_id uuid, p_resultado text,
  p_limite_ocorrencias integer DEFAULT 1, p_janela_minutos integer DEFAULT NULL, p_contar_por text DEFAULT NULL,
  p_motivo_ocorrencia_id uuid DEFAULT NULL, p_prioridade text DEFAULT NULL, p_sla_horas integer DEFAULT NULL,
  p_perfil_responsavel_id uuid DEFAULT NULL)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public'
AS $function$
DECLARE
  v_tenant  uuid := public.get_current_tenant();
  v_usuario uuid := public.fn_audit_usuario_atual();
  v_cat     public.ocorrencia_evento_catalogo%ROWTYPE;
  v_antes   jsonb;
  v_regra   public.ocorrencia_regra%ROWTYPE;
  v_limite  integer := coalesce(p_limite_ocorrencias, 1);
  v_janela  integer := p_janela_minutos;
  v_contar  text := nullif(p_contar_por, '');
BEGIN
  IF v_tenant IS NULL OR NOT public.fn_ocorrencia_acesso(v_tenant, ARRAY['web.ocorrencias.regras'], 'UPDATE') THEN
    RAISE EXCEPTION USING ERRCODE = 'P0001', MESSAGE = jsonb_build_object('codigo', 'SEM_PERMISSAO_MODULO',
      'mensagem', 'Seu perfil não pode alterar regras de ocorrência. Fale com o administrador.')::text;
  END IF;

  SELECT * INTO v_cat FROM ocorrencia_evento_catalogo WHERE codigo = p_evento_codigo AND ativo;
  IF NOT FOUND THEN
    RAISE EXCEPTION USING ERRCODE = 'P0001', MESSAGE = jsonb_build_object('codigo', 'OCORRENCIA_EVENTO_INVALIDO', 'mensagem', 'Evento de ocorrência desconhecido.')::text;
  END IF;
  IF p_resultado NOT IN ('DESLIGADO', 'SO_EVENTO', 'INFORMATIVA', 'TRATAR') THEN
    RAISE EXCEPTION USING ERRCODE = 'P0001', MESSAGE = jsonb_build_object('codigo', 'OCORRENCIA_REGRA_INVALIDA', 'mensagem', 'Resultado inválido.')::text;
  END IF;
  IF v_cat.obrigatorio AND p_resultado NOT IN ('INFORMATIVA', 'TRATAR') THEN
    RAISE EXCEPTION USING ERRCODE = 'P0001', MESSAGE = jsonb_build_object('codigo', 'OCORRENCIA_EVENTO_OBRIGATORIO',
      'mensagem', 'Este evento sempre gera ocorrência. Escolha entre "A tratar" e "Informativa".')::text;
  END IF;
  IF p_armazem_id IS NOT NULL AND NOT EXISTS (SELECT 1 FROM armazem WHERE id = p_armazem_id AND tenant_id = v_tenant) THEN
    RAISE EXCEPTION USING ERRCODE = 'P0001', MESSAGE = jsonb_build_object('codigo', 'OCORRENCIA_REGRA_INVALIDA', 'mensagem', 'Armazém inválido.')::text;
  END IF;

  -- Repetição só se aplica a eventos do coletor; nos demais cada evento é uma ocorrência
  IF v_cat.fonte <> 'COLETOR' THEN
    v_limite := 1; v_janela := NULL; v_contar := NULL;
  END IF;
  IF v_limite < 1 OR v_limite > 100 THEN
    RAISE EXCEPTION USING ERRCODE = 'P0001', MESSAGE = jsonb_build_object('codigo', 'OCORRENCIA_REGRA_INVALIDA',
      'mensagem', 'A quantidade de repetições vai de 1 a 100.')::text;
  END IF;
  IF v_limite > 1 AND (v_janela IS NULL OR v_janela < 1 OR v_janela > 1440) THEN
    RAISE EXCEPTION USING ERRCODE = 'P0001', MESSAGE = jsonb_build_object('codigo', 'OCORRENCIA_REGRA_INVALIDA',
      'mensagem', 'Com mais de uma repetição, informe a janela de tempo (1 a 1440 minutos).')::text;
  END IF;
  IF v_contar IS NOT NULL AND v_contar NOT IN ('OPERADOR', 'TAREFA', 'ENDERECO', 'PRODUTO', 'DOCUMENTO') THEN
    RAISE EXCEPTION USING ERRCODE = 'P0001', MESSAGE = jsonb_build_object('codigo', 'OCORRENCIA_REGRA_INVALIDA', 'mensagem', 'Forma de contagem inválida.')::text;
  END IF;
  IF p_motivo_ocorrencia_id IS NOT NULL AND NOT EXISTS (
       SELECT 1 FROM motivo_ocorrencia WHERE id = p_motivo_ocorrencia_id AND tenant_id = v_tenant AND ativo) THEN
    RAISE EXCEPTION USING ERRCODE = 'P0001', MESSAGE = jsonb_build_object('codigo', 'OCORRENCIA_REGRA_INVALIDA', 'mensagem', 'Motivo inválido ou inativo.')::text;
  END IF;
  IF p_perfil_responsavel_id IS NOT NULL AND NOT EXISTS (
       SELECT 1 FROM perfil WHERE id = p_perfil_responsavel_id AND tenant_id = v_tenant AND ativo) THEN
    RAISE EXCEPTION USING ERRCODE = 'P0001', MESSAGE = jsonb_build_object('codigo', 'OCORRENCIA_REGRA_INVALIDA', 'mensagem', 'Perfil responsável inválido.')::text;
  END IF;
  IF p_sla_horas IS NOT NULL AND (p_sla_horas < 1 OR p_sla_horas > 8760) THEN
    RAISE EXCEPTION USING ERRCODE = 'P0001', MESSAGE = jsonb_build_object('codigo', 'OCORRENCIA_REGRA_INVALIDA', 'mensagem', 'Prazo deve ficar entre 1 e 8760 horas.')::text;
  END IF;

  SELECT to_jsonb(r) INTO v_antes FROM ocorrencia_regra r
   WHERE r.tenant_id = v_tenant AND r.evento_codigo = p_evento_codigo AND r.armazem_id IS NOT DISTINCT FROM p_armazem_id;

  BEGIN
    INSERT INTO ocorrencia_regra AS r (tenant_id, armazem_id, evento_codigo, resultado, limite_ocorrencias, janela_minutos,
      contar_por, motivo_ocorrencia_id, prioridade, sla_horas, perfil_responsavel_id, ativo, created_by, updated_by)
    VALUES (v_tenant, p_armazem_id, p_evento_codigo, p_resultado, v_limite, v_janela, v_contar, p_motivo_ocorrencia_id,
      nullif(p_prioridade, '')::public.enum_prioridade_ocorrencia, p_sla_horas, p_perfil_responsavel_id, true, v_usuario, v_usuario)
    ON CONFLICT (tenant_id, evento_codigo, coalesce(armazem_id, '00000000-0000-0000-0000-000000000000'::uuid)) DO UPDATE SET
      resultado = EXCLUDED.resultado, limite_ocorrencias = EXCLUDED.limite_ocorrencias, janela_minutos = EXCLUDED.janela_minutos,
      contar_por = EXCLUDED.contar_por, motivo_ocorrencia_id = EXCLUDED.motivo_ocorrencia_id, prioridade = EXCLUDED.prioridade,
      sla_horas = EXCLUDED.sla_horas, perfil_responsavel_id = EXCLUDED.perfil_responsavel_id, ativo = true,
      updated_at = now(), updated_by = v_usuario
    RETURNING * INTO v_regra;
  EXCEPTION WHEN invalid_text_representation THEN
    RAISE EXCEPTION USING ERRCODE = 'P0001', MESSAGE = jsonb_build_object('codigo', 'OCORRENCIA_REGRA_INVALIDA', 'mensagem', 'Prioridade inválida.')::text;
  END;

  INSERT INTO ocorrencia_regra_historico (tenant_id, evento_codigo, armazem_id, antes, depois, usuario_id)
  VALUES (v_tenant, p_evento_codigo, p_armazem_id, v_antes, to_jsonb(v_regra), v_usuario);

  RETURN jsonb_build_object('sucesso', true, 'regra', to_jsonb(v_regra) - 'tenant_id');
END;
$function$;
REVOKE ALL ON FUNCTION public.rpc_ocorrencia_regra_salvar(text, uuid, text, integer, integer, text, uuid, text, integer, uuid) FROM public, anon;
GRANT EXECUTE ON FUNCTION public.rpc_ocorrencia_regra_salvar(text, uuid, text, integer, integer, text, uuid, text, integer, uuid) TO authenticated, service_role;

CREATE OR REPLACE FUNCTION public.rpc_ocorrencia_regra_restaurar(p_evento_codigo text, p_armazem_id uuid DEFAULT NULL)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public'
AS $function$
DECLARE
  v_tenant  uuid := public.get_current_tenant();
  v_usuario uuid := public.fn_audit_usuario_atual();
  v_antes   jsonb;
BEGIN
  IF v_tenant IS NULL OR NOT public.fn_ocorrencia_acesso(v_tenant, ARRAY['web.ocorrencias.regras'], 'UPDATE') THEN
    RAISE EXCEPTION USING ERRCODE = 'P0001', MESSAGE = jsonb_build_object('codigo', 'SEM_PERMISSAO_MODULO',
      'mensagem', 'Seu perfil não pode alterar regras de ocorrência. Fale com o administrador.')::text;
  END IF;
  DELETE FROM ocorrencia_regra r
   WHERE r.tenant_id = v_tenant AND r.evento_codigo = p_evento_codigo AND r.armazem_id IS NOT DISTINCT FROM p_armazem_id
  RETURNING to_jsonb(r) INTO v_antes;
  IF v_antes IS NOT NULL THEN
    -- Ocorrências antigas continuam apontando para a regra apagada só como histórico
    INSERT INTO ocorrencia_regra_historico (tenant_id, evento_codigo, armazem_id, antes, depois, usuario_id)
    VALUES (v_tenant, p_evento_codigo, p_armazem_id, v_antes, NULL, v_usuario);
  END IF;
  RETURN jsonb_build_object('sucesso', true, 'restaurada', v_antes IS NOT NULL);
END;
$function$;
REVOKE ALL ON FUNCTION public.rpc_ocorrencia_regra_restaurar(text, uuid) FROM public, anon;
GRANT EXECUTE ON FUNCTION public.rpc_ocorrencia_regra_restaurar(text, uuid) TO authenticated, service_role;

-- -------------------------------------------------------------------------------------
-- 10. Segurança das tabelas novas
-- -------------------------------------------------------------------------------------
ALTER TABLE public.ocorrencia_evento_catalogo ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.ocorrencia_regra           ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.ocorrencia_regra_historico ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.ocorrencia_evento          ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS ocorrencia_evento_catalogo_leitura ON public.ocorrencia_evento_catalogo;
CREATE POLICY ocorrencia_evento_catalogo_leitura ON public.ocorrencia_evento_catalogo
  FOR SELECT TO authenticated USING (true);
DROP POLICY IF EXISTS ocorrencia_regra_leitura ON public.ocorrencia_regra;
CREATE POLICY ocorrencia_regra_leitura ON public.ocorrencia_regra
  FOR SELECT TO authenticated USING (tenant_id = (SELECT public.get_current_tenant()));
DROP POLICY IF EXISTS ocorrencia_regra_historico_leitura ON public.ocorrencia_regra_historico;
CREATE POLICY ocorrencia_regra_historico_leitura ON public.ocorrencia_regra_historico
  FOR SELECT TO authenticated USING (tenant_id = (SELECT public.get_current_tenant()));
DROP POLICY IF EXISTS ocorrencia_evento_leitura ON public.ocorrencia_evento;
CREATE POLICY ocorrencia_evento_leitura ON public.ocorrencia_evento
  FOR SELECT TO authenticated USING (tenant_id = (SELECT public.get_current_tenant()));

REVOKE ALL ON public.ocorrencia_evento_catalogo, public.ocorrencia_regra, public.ocorrencia_regra_historico,
              public.ocorrencia_evento FROM anon;
REVOKE INSERT, UPDATE, DELETE, TRUNCATE, REFERENCES, TRIGGER
    ON public.ocorrencia_evento_catalogo, public.ocorrencia_regra, public.ocorrencia_regra_historico,
       public.ocorrencia_evento FROM authenticated;
GRANT SELECT ON public.ocorrencia_evento_catalogo, public.ocorrencia_regra, public.ocorrencia_regra_historico,
               public.ocorrencia_evento TO authenticated;
