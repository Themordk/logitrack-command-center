-- =====================================================================================
-- Ocorrências Operacionais · Fase 0 — correções do módulo atual
-- Plano aprovado pelo dono em 07/12/2026 (doc "Plano — Módulo de Ocorrências Operacionais").
--
-- O que muda
--   1. Natureza da ocorrência (INFORMATIVA × TRATAR) e prazo de SLA gravado na ocorrência.
--   2. Gatilho único de padrões (antes de gravar): tipo e prioridade do motivo, natureza e
--      vencimento do SLA valem para TODA ocorrência, inclusive as 3 funções que gravam direto.
--   3. registrar_ocorrencia_operacional: chave de idempotência (fila offline do coletor),
--      "exige observação" do motivo, ação automática com grafia única e bloqueio rastreado.
--   4. Corte (coletor e web): o banco confere motivo ativo, da Separação e que permite corte.
--   5. Tratamento só por função: alterar status (inclui CANCELADA), comentar e complementar,
--      sem sobrescrever a observação original; o comentário vai para o histórico.
--   6. Segurança: leitura pelo tenant; escrita em ocorrência/histórico só por função;
--      motivos e SLA só para quem tem a permissão da tela.
--   7. Cadastro de motivos: natureza padrão, padrões de corte/entrega corrigidos,
--      ação automática com lista fechada.
--
-- Cópias das funções alteradas ficam como <nome>_bkp_20261207 (reversão: 99_reversao.sql).
-- =====================================================================================

-- -------------------------------------------------------------------------------------
-- 0. Cópias de segurança das funções que serão alteradas
-- -------------------------------------------------------------------------------------
DO $$
DECLARE
  r     record;
  v_def text;
BEGIN
  FOR r IN
    SELECT p.oid, p.proname
      FROM pg_proc p JOIN pg_namespace n ON n.oid = p.pronamespace
     WHERE n.nspname = 'public'
       AND p.proname IN ('registrar_ocorrencia_operacional', '_fn_cortar_item_separacao_core',
                         'cortar_item_onda_web', 'rpc_ocorrencia_operacional_alterar_status',
                         'trg_fn_ocorrencia_historico')
  LOOP
    IF NOT EXISTS (SELECT 1 FROM pg_proc p2 JOIN pg_namespace n2 ON n2.oid = p2.pronamespace
                    WHERE n2.nspname = 'public' AND p2.proname = r.proname || '_bkp_20261207') THEN
      v_def := replace(pg_get_functiondef(r.oid),
                       'FUNCTION public.' || r.proname || '(',
                       'FUNCTION public.' || r.proname || '_bkp_20261207(');
      EXECUTE v_def;
      EXECUTE format('REVOKE ALL ON FUNCTION public.%I FROM public, anon, authenticated', r.proname || '_bkp_20261207');
    END IF;
  END LOOP;
END $$;

-- -------------------------------------------------------------------------------------
-- 1. Colunas novas
-- -------------------------------------------------------------------------------------
ALTER TABLE public.ocorrencia_operacional
  ADD COLUMN IF NOT EXISTS natureza                     text,
  ADD COLUMN IF NOT EXISTS vencimento_sla_em            timestamptz,
  ADD COLUMN IF NOT EXISTS chave_idempotencia           text,
  ADD COLUMN IF NOT EXISTS estoque_bloqueio_id          uuid,
  ADD COLUMN IF NOT EXISTS estoque_bloqueio_qtd         numeric,
  ADD COLUMN IF NOT EXISTS estoque_bloqueio_liberado_em timestamptz;

COMMENT ON COLUMN public.ocorrencia_operacional.natureza IS
  'INFORMATIVA = registro (cancelamento, exclusão, remoção de documento); TRATAR = desvio que entra na fila de tratamento.';
COMMENT ON COLUMN public.ocorrencia_operacional.vencimento_sla_em IS
  'Prazo de tratamento gravado na abertura: SLA do motivo, senão SLA por prioridade do armazém (ocorrencia_sla_config).';
COMMENT ON COLUMN public.ocorrencia_operacional.chave_idempotencia IS
  'Chave enviada pelo coletor (fila offline): o mesmo registro reenviado não duplica a ocorrência.';
COMMENT ON COLUMN public.ocorrencia_operacional.estoque_bloqueio_qtd IS
  'Quantidade bloqueada em estoque_geral (estoque_bloqueio_id) pela ação automática BLOQUEAR_ESTOQUE; liberada ao resolver ou cancelar.';

-- Natureza das ocorrências já gravadas (sem mexer em updated_at)
ALTER TABLE public.ocorrencia_operacional DISABLE TRIGGER trg_ocorrencia_operacional_updated_at;
UPDATE public.ocorrencia_operacional
   SET natureza = CASE
         WHEN tipo_ocorrencia::text IN ('EXCLUSAO_DOCUMENTO', 'CANCELAMENTO_DOCUMENTO', 'REMOCAO_DOCUMENTO_MOVIMENTO')
           OR etapa_ocorrencia::text IN ('EXCLUSAO', 'CANCELAMENTO') THEN 'INFORMATIVA'
         ELSE 'TRATAR' END
 WHERE natureza IS NULL;
ALTER TABLE public.ocorrencia_operacional ENABLE TRIGGER trg_ocorrencia_operacional_updated_at;

ALTER TABLE public.ocorrencia_operacional
  ALTER COLUMN natureza SET NOT NULL,
  DROP CONSTRAINT IF EXISTS ocorrencia_operacional_natureza_chk,
  ADD CONSTRAINT ocorrencia_operacional_natureza_chk CHECK (natureza IN ('INFORMATIVA', 'TRATAR'));

CREATE UNIQUE INDEX IF NOT EXISTS ux_ocorrencia_operacional_idempotencia
  ON public.ocorrencia_operacional (tenant_id, chave_idempotencia)
  WHERE chave_idempotencia IS NOT NULL;

CREATE INDEX IF NOT EXISTS ix_ocorrencia_operacional_fila
  ON public.ocorrencia_operacional (tenant_id, natureza, status, vencimento_sla_em);

-- Motivos
ALTER TABLE public.motivo_ocorrencia
  ADD COLUMN IF NOT EXISTS natureza_padrao text;
ALTER TABLE public.motivo_ocorrencia
  DROP CONSTRAINT IF EXISTS motivo_ocorrencia_natureza_padrao_chk,
  ADD CONSTRAINT motivo_ocorrencia_natureza_padrao_chk CHECK (natureza_padrao IS NULL OR natureza_padrao IN ('INFORMATIVA', 'TRATAR'));
COMMENT ON COLUMN public.motivo_ocorrencia.natureza_padrao IS
  'Natureza das ocorrências com este motivo (vazio = TRATAR, exceto etapas Exclusão/Cancelamento, que são INFORMATIVA).';

UPDATE public.motivo_ocorrencia SET permite_corte = false
 WHERE permite_corte AND etapa_ocorrencia::text <> 'SEPARACAO';
UPDATE public.motivo_ocorrencia SET impede_entrega = false
 WHERE impede_entrega AND etapa_ocorrencia::text <> 'ENTREGA';
UPDATE public.motivo_ocorrencia
   SET acao_automatica = CASE WHEN acao_automatica IN ('BLOQUEAR_ESTOQUE', 'BLOQUEIO_ESTOQUE') THEN 'BLOQUEAR_ESTOQUE' ELSE 'NENHUMA' END
 WHERE acao_automatica IS NULL OR acao_automatica NOT IN ('NENHUMA', 'BLOQUEAR_ESTOQUE');

ALTER TABLE public.motivo_ocorrencia
  ALTER COLUMN permite_corte SET DEFAULT false,
  ALTER COLUMN impede_entrega SET DEFAULT false,
  ALTER COLUMN acao_automatica SET DEFAULT 'NENHUMA',
  ALTER COLUMN acao_automatica SET NOT NULL,
  DROP CONSTRAINT IF EXISTS motivo_ocorrencia_acao_automatica_chk,
  ADD CONSTRAINT motivo_ocorrencia_acao_automatica_chk CHECK (acao_automatica IN ('NENHUMA', 'BLOQUEAR_ESTOQUE'));

-- -------------------------------------------------------------------------------------
-- 2. Padrões aplicados a toda ocorrência gravada (inclusive inserts diretos)
-- -------------------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public._fn_ocorrencia_aplicar_padroes()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public'
AS $function$
DECLARE
  -- Variáveis simples (não record): sem motivo elas ficam nulas e podem ser lidas.
  v_tipo     public.enum_tipo_ocorrencia;
  v_prio     public.enum_prioridade_ocorrencia;
  v_sla      integer;
  v_natureza text;
  v_horas    numeric;
BEGIN
  IF NEW.motivo_ocorrencia_id IS NOT NULL THEN
    SELECT tipo_ocorrencia_padrao, prioridade_padrao, sla_horas, natureza_padrao
      INTO v_tipo, v_prio, v_sla, v_natureza
      FROM public.motivo_ocorrencia
     WHERE id = NEW.motivo_ocorrencia_id AND tenant_id = NEW.tenant_id;
  END IF;

  -- Tipo e prioridade do motivo quando quem gravou não definiu (OUTROS / NORMAL)
  IF (NEW.tipo_ocorrencia IS NULL OR NEW.tipo_ocorrencia::text = 'OUTROS') AND v_tipo IS NOT NULL THEN
    NEW.tipo_ocorrencia := v_tipo;
  END IF;
  IF (NEW.prioridade IS NULL OR NEW.prioridade::text = 'NORMAL') AND v_prio IS NOT NULL THEN
    NEW.prioridade := v_prio;
  END IF;

  -- Natureza
  IF NEW.natureza IS NULL THEN
    IF NEW.tipo_ocorrencia::text IN ('EXCLUSAO_DOCUMENTO', 'CANCELAMENTO_DOCUMENTO', 'REMOCAO_DOCUMENTO_MOVIMENTO')
       OR NEW.etapa_ocorrencia::text IN ('EXCLUSAO', 'CANCELAMENTO') THEN
      NEW.natureza := 'INFORMATIVA';
    ELSE
      NEW.natureza := coalesce(v_natureza, 'TRATAR');
    END IF;
  END IF;

  -- Prazo (só para o que precisa de tratamento)
  IF NEW.vencimento_sla_em IS NULL AND NEW.natureza = 'TRATAR' THEN
    IF v_sla IS NOT NULL AND v_sla > 0 THEN
      v_horas := v_sla;
    ELSE
      SELECT c.sla_horas INTO v_horas
        FROM public.ocorrencia_sla_config c
       WHERE c.tenant_id = NEW.tenant_id
         AND c.prioridade = NEW.prioridade
         AND c.ativo = true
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

DROP TRIGGER IF EXISTS trg_ocorrencia_aplicar_padroes ON public.ocorrencia_operacional;
CREATE TRIGGER trg_ocorrencia_aplicar_padroes
  BEFORE INSERT ON public.ocorrencia_operacional
  FOR EACH ROW EXECUTE FUNCTION public._fn_ocorrencia_aplicar_padroes();

-- -------------------------------------------------------------------------------------
-- 3. Histórico: o comentário de quem mudou o status vai para a linha do histórico
-- -------------------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.trg_fn_ocorrencia_historico()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public'
AS $function$
DECLARE
  v_comentario text := nullif(btrim(coalesce(current_setting('logitrack.ocorrencia_comentario', true), '')), '');
BEGIN
  IF OLD.status IS DISTINCT FROM NEW.status THEN
    INSERT INTO public.ocorrencia_historico (
      tenant_id, ocorrencia_id, status_anterior, status_novo, usuario_id, observacao
    ) VALUES (
      NEW.tenant_id, NEW.id, OLD.status, NEW.status, NEW.updated_by,
      coalesce(v_comentario,
        CASE
          WHEN NEW.status = 'RESOLVIDA' THEN coalesce(NEW.resolucao, 'Ocorrência resolvida')
          WHEN NEW.status = 'CANCELADA' THEN coalesce(NEW.resolucao, 'Ocorrência cancelada')
          ELSE NULL
        END)
    );
  END IF;
  RETURN NEW;
END;
$function$;

REVOKE ALL ON FUNCTION public.trg_fn_ocorrencia_historico() FROM public, anon, authenticated;

-- -------------------------------------------------------------------------------------
-- 4. Bloqueio de estoque da ação automática: liberar
-- -------------------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public._fn_ocorrencia_liberar_bloqueio(p_ocorrencia_id uuid, p_usuario_id uuid)
RETURNS numeric
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public'
AS $function$
DECLARE
  v_oc       record;
  v_liberado numeric := 0;
BEGIN
  SELECT id, tenant_id, status, estoque_bloqueio_id, estoque_bloqueio_qtd
    INTO v_oc
    FROM public.ocorrencia_operacional
   WHERE id = p_ocorrencia_id
     AND estoque_bloqueio_qtd > 0
     AND estoque_bloqueio_liberado_em IS NULL
   FOR UPDATE;
  IF NOT FOUND THEN
    RETURN 0;
  END IF;

  SELECT least(v_oc.estoque_bloqueio_qtd, g.quantidade_bloqueada) INTO v_liberado
    FROM public.estoque_geral g
   WHERE g.id = v_oc.estoque_bloqueio_id AND g.tenant_id = v_oc.tenant_id
   FOR UPDATE;
  IF FOUND AND v_liberado > 0 THEN
    UPDATE public.estoque_geral
       SET quantidade_bloqueada  = quantidade_bloqueada - v_liberado,
           quantidade_disponivel = quantidade_disponivel + v_liberado
     WHERE id = v_oc.estoque_bloqueio_id;
  END IF;

  UPDATE public.ocorrencia_operacional
     SET estoque_bloqueio_liberado_em = now()
   WHERE id = p_ocorrencia_id;

  INSERT INTO public.ocorrencia_historico (tenant_id, ocorrencia_id, status_anterior, status_novo, usuario_id, observacao)
  VALUES (v_oc.tenant_id, v_oc.id, v_oc.status, v_oc.status, p_usuario_id,
          CASE WHEN v_liberado IS NULL
               THEN 'Bloqueio de estoque encerrado: o saldo do endereço não existe mais.'
               ELSE 'Bloqueio de estoque liberado: ' || replace(v_liberado::float8::text, '.', ',') || ' un.' END);

  RETURN coalesce(v_liberado, 0);
END;
$function$;

REVOKE ALL ON FUNCTION public._fn_ocorrencia_liberar_bloqueio(uuid, uuid) FROM public, anon, authenticated;
GRANT EXECUTE ON FUNCTION public._fn_ocorrencia_liberar_bloqueio(uuid, uuid) TO service_role;

-- -------------------------------------------------------------------------------------
-- 5. Função central de registro (assinatura nova: + p_chave_idempotencia)
-- -------------------------------------------------------------------------------------
DROP FUNCTION IF EXISTS public.registrar_ocorrencia_operacional(uuid, uuid, uuid, text, text, uuid, uuid, uuid, uuid, uuid, uuid, text, uuid, uuid, numeric, numeric, text, date, text, text, text);

CREATE OR REPLACE FUNCTION public.registrar_ocorrencia_operacional(
  p_tenant_id uuid, p_empresa_id uuid, p_armazem_id uuid, p_etapa_ocorrencia text, p_tipo_ocorrencia text,
  p_motivo_ocorrencia_id uuid DEFAULT NULL::uuid, p_produto_id uuid DEFAULT NULL::uuid, p_endereco_id uuid DEFAULT NULL::uuid,
  p_tarefa_id uuid DEFAULT NULL::uuid, p_tarefa_execucao_id uuid DEFAULT NULL::uuid, p_documento_origem_id uuid DEFAULT NULL::uuid,
  p_tipo_documento_origem text DEFAULT NULL::text, p_usuario_criador_id uuid DEFAULT NULL::uuid, p_usuario_causador_id uuid DEFAULT NULL::uuid,
  p_quantidade_esperada numeric DEFAULT 0, p_quantidade_real numeric DEFAULT 0, p_lote text DEFAULT NULL::text,
  p_validade date DEFAULT NULL::date, p_observacao text DEFAULT NULL::text, p_prioridade text DEFAULT NULL::text,
  p_categoria text DEFAULT NULL::text, p_chave_idempotencia text DEFAULT NULL::text)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public'
AS $function$
DECLARE
  v_ocorrencia_id   uuid;
  v_numero          numeric;
  v_prioridade      public.enum_prioridade_ocorrencia;
  v_categoria       public.enum_categoria_ocorrencia;
  v_tipo_ocorrencia public.enum_tipo_ocorrencia;
  v_qtd_divergente  numeric;
  v_vencimento_sla  timestamptz;
  v_natureza        text;
  v_chave           text := nullif(btrim(coalesce(p_chave_idempotencia, '')), '');
  v_mot_achado      boolean := false;
  v_mot_prioridade  public.enum_prioridade_ocorrencia := NULL;
  v_mot_categoria   public.enum_categoria_ocorrencia := NULL;
  v_mot_tipo        public.enum_tipo_ocorrencia := NULL;
  v_mot_acao        text := 'NENHUMA';
  v_mot_exige_obs   boolean := false;
  v_est             record;
  v_bloqueado       numeric := 0;
BEGIN
  PERFORM public.assert_tenant_access(p_tenant_id);

  IF p_tenant_id IS NULL THEN
    RETURN jsonb_build_object('sucesso', false, 'codigo', 'OCORRENCIA_CAMPO_OBRIGATORIO', 'mensagem', 'tenant_id é obrigatório');
  END IF;
  IF p_empresa_id IS NULL THEN
    RETURN jsonb_build_object('sucesso', false, 'codigo', 'OCORRENCIA_CAMPO_OBRIGATORIO', 'mensagem', 'empresa_id é obrigatório');
  END IF;
  IF p_etapa_ocorrencia IS NULL THEN
    RETURN jsonb_build_object('sucesso', false, 'codigo', 'OCORRENCIA_CAMPO_OBRIGATORIO', 'mensagem', 'etapa_ocorrencia é obrigatório');
  END IF;

  -- Reenvio da fila offline: devolve a ocorrência já gravada
  IF v_chave IS NOT NULL THEN
    SELECT id, numero_ocorrencia INTO v_ocorrencia_id, v_numero
      FROM public.ocorrencia_operacional
     WHERE tenant_id = p_tenant_id AND chave_idempotencia = v_chave;
    IF FOUND THEN
      RETURN jsonb_build_object('sucesso', true, 'duplicada', true,
        'mensagem', 'Ocorrência #' || v_numero || ' já estava registrada',
        'ocorrencia_id', v_ocorrencia_id, 'numero_ocorrencia', v_numero);
    END IF;
  END IF;

  v_qtd_divergente := abs(coalesce(p_quantidade_esperada, 0) - coalesce(p_quantidade_real, 0));

  IF p_motivo_ocorrencia_id IS NOT NULL THEN
    SELECT prioridade_padrao, categoria_padrao, tipo_ocorrencia_padrao,
           coalesce(acao_automatica, 'NENHUMA'), coalesce(exige_observacao, false)
      INTO v_mot_prioridade, v_mot_categoria, v_mot_tipo, v_mot_acao, v_mot_exige_obs
      FROM public.motivo_ocorrencia
     WHERE id = p_motivo_ocorrencia_id
       AND tenant_id = p_tenant_id
       AND ativo = true;
    v_mot_achado := FOUND;
  END IF;

  IF v_mot_achado AND v_mot_exige_obs AND length(btrim(coalesce(p_observacao, ''))) < 3 THEN
    RETURN jsonb_build_object('sucesso', false, 'codigo', 'MOTIVO_EXIGE_OBSERVACAO',
      'mensagem', 'Informe a observação para este motivo.');
  END IF;

  -- Tipo: parâmetro explícito > padrão do motivo > OUTROS
  IF p_tipo_ocorrencia IS NOT NULL AND p_tipo_ocorrencia <> 'OUTROS' THEN
    v_tipo_ocorrencia := p_tipo_ocorrencia::public.enum_tipo_ocorrencia;
  ELSIF v_mot_tipo IS NOT NULL THEN
    v_tipo_ocorrencia := v_mot_tipo;
  ELSE
    v_tipo_ocorrencia := 'OUTROS'::public.enum_tipo_ocorrencia;
  END IF;

  -- Prioridade: parâmetro explícito > padrão do motivo > NORMAL
  IF p_prioridade IS NOT NULL AND p_prioridade <> 'NORMAL' THEN
    v_prioridade := p_prioridade::public.enum_prioridade_ocorrencia;
  ELSIF v_mot_prioridade IS NOT NULL THEN
    v_prioridade := v_mot_prioridade;
  ELSE
    v_prioridade := 'NORMAL'::public.enum_prioridade_ocorrencia;
  END IF;

  -- Categoria: parâmetro explícito > padrão do motivo > CORRETIVA
  IF p_categoria IS NOT NULL AND p_categoria <> 'CORRETIVA' THEN
    v_categoria := p_categoria::public.enum_categoria_ocorrencia;
  ELSIF v_mot_categoria IS NOT NULL THEN
    v_categoria := v_mot_categoria;
  ELSE
    v_categoria := 'CORRETIVA'::public.enum_categoria_ocorrencia;
  END IF;

  BEGIN
    INSERT INTO public.ocorrencia_operacional (
      tenant_id, empresa_id, armazem_id,
      etapa_ocorrencia, tipo_ocorrencia, motivo_ocorrencia_id,
      produto_id, endereco_id, tarefa_id, tarefa_execucao_id,
      documento_origem_id, tipo_documento_origem,
      criado_por, usuario_causador_id,
      quantidade_esperada, quantidade_real, quantidade_divergente,
      lote, validade, observacao,
      prioridade, categoria, status, chave_idempotencia
    ) VALUES (
      p_tenant_id, p_empresa_id, p_armazem_id,
      p_etapa_ocorrencia::public.enum_etapa_ocorrencia, v_tipo_ocorrencia, p_motivo_ocorrencia_id,
      p_produto_id, p_endereco_id, p_tarefa_id, p_tarefa_execucao_id,
      p_documento_origem_id, p_tipo_documento_origem,
      p_usuario_criador_id, p_usuario_causador_id,
      coalesce(p_quantidade_esperada, 0), coalesce(p_quantidade_real, 0), v_qtd_divergente,
      p_lote, p_validade, p_observacao,
      v_prioridade, v_categoria, 'ABERTA'::public.enum_status_ocorrencia, v_chave
    )
    RETURNING id, numero_ocorrencia, vencimento_sla_em, natureza
      INTO v_ocorrencia_id, v_numero, v_vencimento_sla, v_natureza;
  EXCEPTION WHEN unique_violation THEN
    -- Dois envios da mesma chave ao mesmo tempo
    SELECT id, numero_ocorrencia INTO v_ocorrencia_id, v_numero
      FROM public.ocorrencia_operacional
     WHERE tenant_id = p_tenant_id AND chave_idempotencia = v_chave;
    IF FOUND THEN
      RETURN jsonb_build_object('sucesso', true, 'duplicada', true,
        'mensagem', 'Ocorrência #' || v_numero || ' já estava registrada',
        'ocorrencia_id', v_ocorrencia_id, 'numero_ocorrencia', v_numero);
    END IF;
    RAISE;
  END;

  INSERT INTO public.ocorrencia_historico (tenant_id, ocorrencia_id, status_anterior, status_novo, observacao, usuario_id)
  VALUES (p_tenant_id, v_ocorrencia_id, NULL, 'ABERTA'::public.enum_status_ocorrencia,
          coalesce(p_observacao, 'Ocorrência registrada'), p_usuario_criador_id);

  -- Ação automática: bloqueia a diferença num único saldo do endereço e guarda o que bloqueou
  IF v_mot_acao = 'BLOQUEAR_ESTOQUE' AND p_produto_id IS NOT NULL AND p_endereco_id IS NOT NULL AND v_qtd_divergente > 0 THEN
    SELECT g.id, g.quantidade_disponivel INTO v_est
      FROM public.estoque_geral g
     WHERE g.tenant_id = p_tenant_id
       AND g.produto_id = p_produto_id
       AND g.endereco_id = p_endereco_id
       AND g.quantidade_disponivel > 0
       AND (p_lote IS NULL OR g.lote IS NOT DISTINCT FROM p_lote)
     ORDER BY g.quantidade_disponivel DESC
     LIMIT 1
     FOR UPDATE;
    IF FOUND THEN
      v_bloqueado := least(v_qtd_divergente, v_est.quantidade_disponivel);
      UPDATE public.estoque_geral
         SET quantidade_bloqueada  = quantidade_bloqueada + v_bloqueado,
             quantidade_disponivel = quantidade_disponivel - v_bloqueado
       WHERE id = v_est.id;
      UPDATE public.ocorrencia_operacional
         SET estoque_bloqueio_id = v_est.id, estoque_bloqueio_qtd = v_bloqueado
       WHERE id = v_ocorrencia_id;
      INSERT INTO public.ocorrencia_historico (tenant_id, ocorrencia_id, status_anterior, status_novo, observacao, usuario_id)
      VALUES (p_tenant_id, v_ocorrencia_id, 'ABERTA', 'ABERTA',
              'Estoque bloqueado pelo motivo: ' || replace(v_bloqueado::float8::text, '.', ',') || ' un. Será liberado ao resolver ou cancelar.',
              p_usuario_criador_id);
    END IF;
  END IF;

  RETURN jsonb_build_object(
    'sucesso', true,
    'mensagem', 'Ocorrência #' || v_numero || ' registrada com sucesso',
    'ocorrencia_id', v_ocorrencia_id,
    'numero_ocorrencia', v_numero,
    'prioridade', v_prioridade::text,
    'categoria', v_categoria::text,
    'tipo_ocorrencia', v_tipo_ocorrencia::text,
    'natureza', v_natureza,
    'vencimento_sla', v_vencimento_sla,
    'acao_automatica', v_mot_acao,
    'estoque_bloqueado', v_bloqueado
  );

EXCEPTION WHEN OTHERS THEN
  RETURN jsonb_build_object('sucesso', false, 'codigo', 'OCORRENCIA_ERRO',
    'mensagem', 'Erro ao registrar ocorrência: ' || SQLERRM);
END;
$function$;

REVOKE ALL ON FUNCTION public.registrar_ocorrencia_operacional(uuid, uuid, uuid, text, text, uuid, uuid, uuid, uuid, uuid, uuid, text, uuid, uuid, numeric, numeric, text, date, text, text, text, text) FROM public, anon;
GRANT EXECUTE ON FUNCTION public.registrar_ocorrencia_operacional(uuid, uuid, uuid, text, text, uuid, uuid, uuid, uuid, uuid, uuid, text, uuid, uuid, numeric, numeric, text, date, text, text, text, text) TO authenticated, service_role;

-- -------------------------------------------------------------------------------------
-- 6. Corte: o banco confere o motivo (ativo, Separação, permite corte)
-- -------------------------------------------------------------------------------------
DO $$
DECLARE
  v_fn     text;
  v_def    text;
  v_velho  constant text := 'WHERE id = p_motivo_ocorrencia AND tenant_id = p_tenant_id;';
  v_novo   constant text := 'WHERE id = p_motivo_ocorrencia AND tenant_id = p_tenant_id' || E'\n'
    || '     AND ativo AND permite_corte AND etapa_ocorrencia = ''SEPARACAO'';' || E'\n'
    || '  IF NOT FOUND THEN' || E'\n'
    || '    RETURN public._fn_corte_ret(false, ''MOTIVO_INVALIDO_CORTE'', ''Este motivo não permite corte. Escolha um motivo de corte ativo da separação.'');' || E'\n'
    || '  END IF;';
BEGIN
  FOREACH v_fn IN ARRAY ARRAY['_fn_cortar_item_separacao_core', 'cortar_item_onda_web'] LOOP
    SELECT pg_get_functiondef(p.oid) INTO v_def
      FROM pg_proc p JOIN pg_namespace n ON n.oid = p.pronamespace
     WHERE n.nspname = 'public' AND p.proname = v_fn;
    IF position('MOTIVO_INVALIDO_CORTE' IN v_def) > 0 THEN
      CONTINUE;  -- já aplicado
    END IF;
    IF (length(v_def) - length(replace(v_def, v_velho, ''))) / length(v_velho) <> 1 THEN
      RAISE EXCEPTION 'ocorrencias_f0: trecho do motivo não encontrado exatamente uma vez em %', v_fn;
    END IF;
    EXECUTE replace(v_def, v_velho, v_novo);
  END LOOP;
END $$;

-- -------------------------------------------------------------------------------------
-- 7. Tratamento: alterar status, comentar, complementar
-- -------------------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.rpc_ocorrencia_operacional_alterar_status(p_ocorrencia_id uuid, p_status text, p_texto text DEFAULT NULL)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public'
AS $function$
DECLARE
  v_tenant    uuid := public.get_current_tenant();
  v_usuario   uuid;
  v_atual     text;
  v_texto     text := nullif(btrim(coalesce(p_texto, '')), '');
  v_liberado  numeric := 0;
BEGIN
  IF v_tenant IS NULL THEN
    RAISE EXCEPTION USING ERRCODE = 'P0001', MESSAGE = jsonb_build_object('codigo', 'SESSAO_SEM_TENANT', 'mensagem', 'Sessão sem empresa válida. Entre novamente.')::text;
  END IF;
  IF p_status = 'EM_INVESTIGACAO' THEN
    PERFORM public._fn_exigir_acao('rpc_ocorrencia_operacional_alterar_status', ARRAY['web.atividades.ocorrencias.investigar:EXECUTE'], 'iniciar a investigação');
  ELSIF p_status = 'EM_TRATAMENTO' THEN
    PERFORM public._fn_exigir_acao('rpc_ocorrencia_operacional_alterar_status', ARRAY['web.atividades.ocorrencias.tratar:EXECUTE'], 'iniciar o tratamento');
  ELSIF p_status = 'RESOLVIDA' THEN
    PERFORM public._fn_exigir_acao('rpc_ocorrencia_operacional_alterar_status', ARRAY['web.atividades.ocorrencias.resolver:EXECUTE'], 'resolver a ocorrência');
    IF v_texto IS NULL THEN
      RAISE EXCEPTION USING ERRCODE = 'P0001', MESSAGE = jsonb_build_object('codigo', 'OCORRENCIA_RESOLUCAO_OBRIGATORIA',
        'mensagem', 'Descreva como a ocorrência foi resolvida.')::text;
    END IF;
  ELSIF p_status = 'CANCELADA' THEN
    PERFORM public._fn_exigir_acao('rpc_ocorrencia_operacional_alterar_status', ARRAY['web.atividades.ocorrencias.resolver:EXECUTE'], 'cancelar a ocorrência');
    IF v_texto IS NULL THEN
      RAISE EXCEPTION USING ERRCODE = 'P0001', MESSAGE = jsonb_build_object('codigo', 'OCORRENCIA_JUSTIFICATIVA_OBRIGATORIA',
        'mensagem', 'Explique por que a ocorrência está sendo cancelada.')::text;
    END IF;
  ELSE
    RAISE EXCEPTION USING ERRCODE = 'P0001', MESSAGE = jsonb_build_object('codigo', 'OCORRENCIA_STATUS_INVALIDO', 'mensagem', 'Situação inválida para a ocorrência.')::text;
  END IF;

  SELECT u.id INTO v_usuario FROM usuario u WHERE u.auth_user_id = auth.uid() AND u.tenant_id = v_tenant;

  SELECT status::text INTO v_atual FROM ocorrencia_operacional
   WHERE id = p_ocorrencia_id AND tenant_id = v_tenant FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION USING ERRCODE = 'P0001', MESSAGE = jsonb_build_object('codigo', 'OCORRENCIA_NAO_ENCONTRADA', 'mensagem', 'Ocorrência não encontrada.')::text;
  END IF;
  IF v_atual NOT IN ('ABERTA', 'EM_INVESTIGACAO', 'EM_TRATAMENTO')
     OR (p_status = 'EM_INVESTIGACAO' AND v_atual <> 'ABERTA')
     OR (p_status = 'EM_TRATAMENTO' AND v_atual NOT IN ('ABERTA', 'EM_INVESTIGACAO')) THEN
    RAISE EXCEPTION USING ERRCODE = 'P0001', MESSAGE = jsonb_build_object('codigo', 'OCORRENCIA_STATUS_INVALIDO',
      'mensagem', 'A situação da ocorrência mudou. Atualize a lista e tente de novo.')::text;
  END IF;

  -- O comentário vai para a linha do histórico (gatilho); a observação original não muda.
  PERFORM set_config('logitrack.ocorrencia_comentario', coalesce(v_texto, ''), true);

  IF p_status = 'RESOLVIDA' THEN
    UPDATE ocorrencia_operacional
       SET status = 'RESOLVIDA', updated_by = v_usuario, resolvido_por = v_usuario, resolvido_em = now(), resolucao = v_texto
     WHERE id = p_ocorrencia_id AND tenant_id = v_tenant;
  ELSIF p_status = 'CANCELADA' THEN
    UPDATE ocorrencia_operacional
       SET status = 'CANCELADA', updated_by = v_usuario, resolvido_por = v_usuario, resolvido_em = now(), resolucao = v_texto
     WHERE id = p_ocorrencia_id AND tenant_id = v_tenant;
  ELSE
    UPDATE ocorrencia_operacional
       SET status = p_status::public.enum_status_ocorrencia, updated_by = v_usuario
     WHERE id = p_ocorrencia_id AND tenant_id = v_tenant;
  END IF;

  PERFORM set_config('logitrack.ocorrencia_comentario', '', true);

  IF p_status IN ('RESOLVIDA', 'CANCELADA') THEN
    v_liberado := public._fn_ocorrencia_liberar_bloqueio(p_ocorrencia_id, v_usuario);
  END IF;

  RETURN jsonb_build_object('sucesso', true, 'estoque_liberado', v_liberado);
END;
$function$;

REVOKE ALL ON FUNCTION public.rpc_ocorrencia_operacional_alterar_status(uuid, text, text) FROM public, anon;
GRANT EXECUTE ON FUNCTION public.rpc_ocorrencia_operacional_alterar_status(uuid, text, text) TO authenticated, service_role;

CREATE OR REPLACE FUNCTION public.rpc_ocorrencia_comentar(p_ocorrencia_id uuid, p_texto text)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public'
AS $function$
DECLARE
  v_tenant  uuid := public.get_current_tenant();
  v_usuario uuid;
  v_status  public.enum_status_ocorrencia;
  v_texto   text := nullif(btrim(coalesce(p_texto, '')), '');
  v_hist    uuid;
BEGIN
  IF v_tenant IS NULL THEN
    RAISE EXCEPTION USING ERRCODE = 'P0001', MESSAGE = jsonb_build_object('codigo', 'SESSAO_SEM_TENANT', 'mensagem', 'Sessão sem empresa válida. Entre novamente.')::text;
  END IF;
  PERFORM public._fn_exigir_acao('rpc_ocorrencia_comentar',
    ARRAY['web.atividades.ocorrencias.investigar:EXECUTE', 'web.atividades.ocorrencias.tratar:EXECUTE', 'web.atividades.ocorrencias.resolver:EXECUTE'],
    'comentar a ocorrência');
  IF v_texto IS NULL THEN
    RAISE EXCEPTION USING ERRCODE = 'P0001', MESSAGE = jsonb_build_object('codigo', 'OCORRENCIA_COMENTARIO_OBRIGATORIO',
      'mensagem', 'Escreva o comentário.')::text;
  END IF;

  SELECT u.id INTO v_usuario FROM usuario u WHERE u.auth_user_id = auth.uid() AND u.tenant_id = v_tenant;
  SELECT status INTO v_status FROM ocorrencia_operacional WHERE id = p_ocorrencia_id AND tenant_id = v_tenant;
  IF NOT FOUND THEN
    RAISE EXCEPTION USING ERRCODE = 'P0001', MESSAGE = jsonb_build_object('codigo', 'OCORRENCIA_NAO_ENCONTRADA', 'mensagem', 'Ocorrência não encontrada.')::text;
  END IF;

  INSERT INTO ocorrencia_historico (tenant_id, ocorrencia_id, status_anterior, status_novo, observacao, usuario_id)
  VALUES (v_tenant, p_ocorrencia_id, v_status, v_status, v_texto, v_usuario)
  RETURNING id INTO v_hist;

  RETURN jsonb_build_object('sucesso', true, 'historico_id', v_hist);
END;
$function$;

REVOKE ALL ON FUNCTION public.rpc_ocorrencia_comentar(uuid, text) FROM public, anon;
GRANT EXECUTE ON FUNCTION public.rpc_ocorrencia_comentar(uuid, text) TO authenticated, service_role;

CREATE OR REPLACE FUNCTION public.rpc_ocorrencia_complementar(p_ocorrencia_id uuid, p_campos jsonb, p_comentario text DEFAULT NULL)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public'
AS $function$
DECLARE
  v_tenant    uuid := public.get_current_tenant();
  v_usuario   uuid;
  v_oc        public.ocorrencia_operacional%ROWTYPE;
  v_campos    jsonb := coalesce(p_campos, '{}'::jsonb);
  v_chave     text;
  v_alterados text[] := ARRAY[]::text[];
  v_esp       numeric;
  v_real      numeric;
  v_coment    text := nullif(btrim(coalesce(p_comentario, '')), '');
  v_rotulos   constant jsonb := jsonb_build_object(
    'tipo_ocorrencia', 'tipo', 'prioridade', 'prioridade', 'categoria', 'categoria',
    'quantidade_esperada', 'quantidade esperada', 'quantidade_real', 'quantidade real',
    'lote', 'lote', 'validade', 'validade');
BEGIN
  IF v_tenant IS NULL THEN
    RAISE EXCEPTION USING ERRCODE = 'P0001', MESSAGE = jsonb_build_object('codigo', 'SESSAO_SEM_TENANT', 'mensagem', 'Sessão sem empresa válida. Entre novamente.')::text;
  END IF;
  PERFORM public._fn_exigir_acao('rpc_ocorrencia_complementar',
    ARRAY['web.atividades.ocorrencias.investigar:EXECUTE', 'web.atividades.ocorrencias.tratar:EXECUTE', 'web.atividades.ocorrencias.resolver:EXECUTE'],
    'complementar a ocorrência');

  IF jsonb_typeof(v_campos) <> 'object' THEN
    RAISE EXCEPTION USING ERRCODE = 'P0001', MESSAGE = jsonb_build_object('codigo', 'OCORRENCIA_CAMPO_INVALIDO', 'mensagem', 'Campos inválidos.')::text;
  END IF;
  FOR v_chave IN SELECT jsonb_object_keys(v_campos) LOOP
    IF NOT v_rotulos ? v_chave THEN
      RAISE EXCEPTION USING ERRCODE = 'P0001', MESSAGE = jsonb_build_object('codigo', 'OCORRENCIA_CAMPO_INVALIDO',
        'mensagem', format('O campo %s não pode ser alterado.', v_chave))::text;
    END IF;
    v_alterados := v_alterados || (v_rotulos ->> v_chave);
  END LOOP;
  IF cardinality(v_alterados) = 0 AND v_coment IS NULL THEN
    RAISE EXCEPTION USING ERRCODE = 'P0001', MESSAGE = jsonb_build_object('codigo', 'OCORRENCIA_SEM_ALTERACAO', 'mensagem', 'Nenhuma alteração informada.')::text;
  END IF;

  SELECT u.id INTO v_usuario FROM usuario u WHERE u.auth_user_id = auth.uid() AND u.tenant_id = v_tenant;
  SELECT * INTO v_oc FROM ocorrencia_operacional WHERE id = p_ocorrencia_id AND tenant_id = v_tenant FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION USING ERRCODE = 'P0001', MESSAGE = jsonb_build_object('codigo', 'OCORRENCIA_NAO_ENCONTRADA', 'mensagem', 'Ocorrência não encontrada.')::text;
  END IF;
  IF v_oc.status::text NOT IN ('ABERTA', 'EM_INVESTIGACAO', 'EM_TRATAMENTO') THEN
    RAISE EXCEPTION USING ERRCODE = 'P0001', MESSAGE = jsonb_build_object('codigo', 'OCORRENCIA_ENCERRADA',
      'mensagem', 'Ocorrência encerrada não pode ser alterada.')::text;
  END IF;

  BEGIN
    v_esp  := CASE WHEN v_campos ? 'quantidade_esperada' THEN coalesce((v_campos ->> 'quantidade_esperada')::numeric, 0) ELSE v_oc.quantidade_esperada END;
    v_real := CASE WHEN v_campos ? 'quantidade_real' THEN coalesce((v_campos ->> 'quantidade_real')::numeric, 0) ELSE v_oc.quantidade_real END;

    UPDATE ocorrencia_operacional o
       SET tipo_ocorrencia       = CASE WHEN v_campos ? 'tipo_ocorrencia' THEN (v_campos ->> 'tipo_ocorrencia')::public.enum_tipo_ocorrencia ELSE o.tipo_ocorrencia END,
           prioridade            = CASE WHEN v_campos ? 'prioridade' THEN (v_campos ->> 'prioridade')::public.enum_prioridade_ocorrencia ELSE o.prioridade END,
           categoria             = CASE WHEN v_campos ? 'categoria' THEN nullif(v_campos ->> 'categoria', '')::public.enum_categoria_ocorrencia ELSE o.categoria END,
           quantidade_esperada   = v_esp,
           quantidade_real       = v_real,
           quantidade_divergente = abs(coalesce(v_esp, 0) - coalesce(v_real, 0)),
           lote                  = CASE WHEN v_campos ? 'lote' THEN nullif(btrim(v_campos ->> 'lote'), '') ELSE o.lote END,
           validade              = CASE WHEN v_campos ? 'validade' THEN nullif(v_campos ->> 'validade', '')::date ELSE o.validade END,
           updated_by            = v_usuario
     WHERE o.id = p_ocorrencia_id AND o.tenant_id = v_tenant;
  EXCEPTION
    WHEN invalid_text_representation OR invalid_datetime_format OR datetime_field_overflow OR numeric_value_out_of_range THEN
      RAISE EXCEPTION USING ERRCODE = 'P0001', MESSAGE = jsonb_build_object('codigo', 'OCORRENCIA_CAMPO_INVALIDO',
        'mensagem', 'Um dos valores informados é inválido. Confira tipo, prioridade, quantidades e validade.')::text;
  END;

  INSERT INTO ocorrencia_historico (tenant_id, ocorrencia_id, status_anterior, status_novo, observacao, usuario_id)
  VALUES (v_tenant, p_ocorrencia_id, v_oc.status, v_oc.status,
          concat_ws(' ',
            CASE WHEN cardinality(v_alterados) > 0 THEN 'Informações complementadas: ' || array_to_string(v_alterados, ', ') || '.' END,
            v_coment),
          v_usuario);

  RETURN jsonb_build_object('sucesso', true, 'campos', to_jsonb(v_alterados));
END;
$function$;

REVOKE ALL ON FUNCTION public.rpc_ocorrencia_complementar(uuid, jsonb, text) FROM public, anon;
GRANT EXECUTE ON FUNCTION public.rpc_ocorrencia_complementar(uuid, jsonb, text) TO authenticated, service_role;

-- -------------------------------------------------------------------------------------
-- 8. Segurança das tabelas
-- -------------------------------------------------------------------------------------
ALTER TABLE public.ocorrencia_operacional ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.ocorrencia_historico   ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.ocorrencia_anexo       ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.motivo_ocorrencia      ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.ocorrencia_sla_config  ENABLE ROW LEVEL SECURITY;

-- Ocorrência e histórico: leitura pelo tenant; escrita só pelas funções do banco
DROP POLICY IF EXISTS ocorrencia_operacional_tenant_isolation ON public.ocorrencia_operacional;
DROP POLICY IF EXISTS ocorrencia_operacional_leitura ON public.ocorrencia_operacional;
CREATE POLICY ocorrencia_operacional_leitura ON public.ocorrencia_operacional
  FOR SELECT TO authenticated
  USING (tenant_id = (SELECT public.get_current_tenant()));

DROP POLICY IF EXISTS ocorrencia_historico_tenant_isolation ON public.ocorrencia_historico;
DROP POLICY IF EXISTS ocorrencia_historico_leitura ON public.ocorrencia_historico;
CREATE POLICY ocorrencia_historico_leitura ON public.ocorrencia_historico
  FOR SELECT TO authenticated
  USING (tenant_id = (SELECT public.get_current_tenant()));

REVOKE INSERT, UPDATE, DELETE, TRUNCATE, REFERENCES, TRIGGER ON public.ocorrencia_operacional FROM authenticated, anon;
REVOKE INSERT, UPDATE, DELETE, TRUNCATE, REFERENCES, TRIGGER ON public.ocorrencia_historico   FROM authenticated, anon;

-- Anexos: leitura e inclusão pelo tenant (a tela envia o arquivo); nada de alterar ou apagar
DROP POLICY IF EXISTS ocorrencia_anexo_tenant_isolation ON public.ocorrencia_anexo;
DROP POLICY IF EXISTS ocorrencia_anexo_leitura ON public.ocorrencia_anexo;
DROP POLICY IF EXISTS ocorrencia_anexo_inclusao ON public.ocorrencia_anexo;
CREATE POLICY ocorrencia_anexo_leitura ON public.ocorrencia_anexo
  FOR SELECT TO authenticated
  USING (tenant_id = (SELECT public.get_current_tenant()));
CREATE POLICY ocorrencia_anexo_inclusao ON public.ocorrencia_anexo
  FOR INSERT TO authenticated
  WITH CHECK (tenant_id = (SELECT public.get_current_tenant())
              AND EXISTS (SELECT 1 FROM public.ocorrencia_operacional o
                           WHERE o.id = ocorrencia_id AND o.tenant_id = (SELECT public.get_current_tenant())));
REVOKE UPDATE, DELETE, TRUNCATE, REFERENCES, TRIGGER ON public.ocorrencia_anexo FROM authenticated, anon;

-- Motivos: todos leem; criar/editar/excluir só com a permissão da tela
DROP POLICY IF EXISTS tenant_full_access ON public.motivo_ocorrencia;
DROP POLICY IF EXISTS motivo_ocorrencia_leitura ON public.motivo_ocorrencia;
DROP POLICY IF EXISTS motivo_ocorrencia_inclusao ON public.motivo_ocorrencia;
DROP POLICY IF EXISTS motivo_ocorrencia_alteracao ON public.motivo_ocorrencia;
DROP POLICY IF EXISTS motivo_ocorrencia_exclusao ON public.motivo_ocorrencia;
CREATE POLICY motivo_ocorrencia_leitura ON public.motivo_ocorrencia
  FOR SELECT TO authenticated
  USING (tenant_id = (SELECT public.get_current_tenant()));
CREATE POLICY motivo_ocorrencia_inclusao ON public.motivo_ocorrencia
  FOR INSERT TO authenticated
  WITH CHECK (tenant_id = (SELECT public.get_current_tenant())
              AND public.fn_usuario_tem_permissao(public.fn_audit_usuario_atual(), 'web.config.motivos-ocorrencia', 'CREATE'));
CREATE POLICY motivo_ocorrencia_alteracao ON public.motivo_ocorrencia
  FOR UPDATE TO authenticated
  USING (tenant_id = (SELECT public.get_current_tenant())
         AND public.fn_usuario_tem_permissao(public.fn_audit_usuario_atual(), 'web.config.motivos-ocorrencia', 'UPDATE'))
  WITH CHECK (tenant_id = (SELECT public.get_current_tenant()));
CREATE POLICY motivo_ocorrencia_exclusao ON public.motivo_ocorrencia
  FOR DELETE TO authenticated
  USING (tenant_id = (SELECT public.get_current_tenant())
         AND public.fn_usuario_tem_permissao(public.fn_audit_usuario_atual(), 'web.config.motivos-ocorrencia', 'DELETE'));
REVOKE TRUNCATE, REFERENCES, TRIGGER ON public.motivo_ocorrencia FROM authenticated, anon;

-- SLA: todos leem; gravar só com a permissão da tela de SLA
DROP POLICY IF EXISTS ocorrencia_sla_config_tenant_isolation ON public.ocorrencia_sla_config;
DROP POLICY IF EXISTS ocorrencia_sla_config_leitura ON public.ocorrencia_sla_config;
DROP POLICY IF EXISTS ocorrencia_sla_config_escrita ON public.ocorrencia_sla_config;
CREATE POLICY ocorrencia_sla_config_leitura ON public.ocorrencia_sla_config
  FOR SELECT TO authenticated
  USING (tenant_id = (SELECT public.get_current_tenant()));
CREATE POLICY ocorrencia_sla_config_escrita ON public.ocorrencia_sla_config
  FOR ALL TO authenticated
  USING (tenant_id = (SELECT public.get_current_tenant())
         AND public.fn_usuario_tem_permissao(public.fn_audit_usuario_atual(), 'web.config.ocorrencia-sla', 'UPDATE'))
  WITH CHECK (tenant_id = (SELECT public.get_current_tenant())
              AND public.fn_usuario_tem_permissao(public.fn_audit_usuario_atual(), 'web.config.ocorrencia-sla', 'UPDATE'));
REVOKE TRUNCATE, REFERENCES, TRIGGER ON public.ocorrencia_sla_config FROM authenticated, anon;
REVOKE ALL ON public.ocorrencia_operacional, public.ocorrencia_historico, public.ocorrencia_anexo,
              public.motivo_ocorrencia, public.ocorrencia_sla_config FROM anon;
