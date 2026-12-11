-- Abastecimento de picking com HU · parte 2: configuração do armazém, tabelas do plano, reserva com dono,
-- idempotência, tipos de tarefa e permissões do coletor.

-- ───────────── Configuração do armazém ─────────────
ALTER TABLE public.armazem_config
  ADD COLUMN IF NOT EXISTS abast_modo text NOT NULL DEFAULT 'DIRETO',
  ADD COLUMN IF NOT EXISTS endereco_staging_id uuid REFERENCES public.endereco(id),
  ADD COLUMN IF NOT EXISTS abast_prazo_staging_min integer NOT NULL DEFAULT 60,
  ADD COLUMN IF NOT EXISTS abast_nivel_sem_empilhadeira integer NOT NULL DEFAULT 1,
  ADD COLUMN IF NOT EXISTS abast_tolerancia_hu_pct numeric NOT NULL DEFAULT 10;

DO $$ BEGIN
  ALTER TABLE public.armazem_config ADD CONSTRAINT ck_armazem_config_abast_modo
    CHECK (abast_modo IN ('DIRETO', 'STAGING', 'MISTO'));
EXCEPTION WHEN duplicate_object THEN NULL; END $$;
DO $$ BEGIN
  ALTER TABLE public.armazem_config ADD CONSTRAINT ck_armazem_config_abast_valores
    CHECK (abast_prazo_staging_min > 0 AND abast_nivel_sem_empilhadeira >= 0
           AND abast_tolerancia_hu_pct >= 0 AND abast_tolerancia_hu_pct <= 100);
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

COMMENT ON COLUMN public.armazem_config.abast_modo IS
  'Modo do abastecimento: DIRETO (empilhador leva ao picking), STAGING (desce ao staging, abastecedor leva) ou MISTO (empilhador escolhe).';
COMMENT ON COLUMN public.armazem_config.endereco_staging_id IS
  'Endereço de staging do abastecimento (obrigatório em STAGING e MISTO). Saldo nele fica sempre bloqueado.';

-- ───────────── Plano por tarefa de abastecimento ─────────────
CREATE TABLE IF NOT EXISTS public.abast_tarefa (
  tarefa_id            uuid PRIMARY KEY REFERENCES public.tarefa(id) ON DELETE CASCADE,
  tenant_id            uuid NOT NULL,
  empresa_id           uuid NOT NULL,
  armazem_id           uuid NOT NULL,
  abastecimento_id     uuid NOT NULL REFERENCES public.abastecimento(id),
  produto_id           uuid NOT NULL,
  picking_endereco_id  uuid NOT NULL REFERENCES public.endereco(id),
  hu_id                uuid NOT NULL,                     -- hu_padrao() = saldo solto
  linha_origem_id      uuid,                              -- estoque_geral escolhido na geração
  endereco_origem_id   uuid NOT NULL REFERENCES public.endereco(id),  -- pulmão de origem ("Estava em")
  endereco_atual_id    uuid NOT NULL REFERENCES public.endereco(id),  -- onde a HU está agora (pulmão ou staging)
  modo_config          text NOT NULL CHECK (modo_config IN ('DIRETO', 'STAGING', 'MISTO')),
  modo_execucao        text NOT NULL CHECK (modo_execucao IN ('DIRETO', 'STAGING')),
  caminho              text NOT NULL CHECK (caminho IN ('INTEIRA', 'NO_LUGAR', 'DESCER')),
  unidade              text NOT NULL CHECK (unidade IN ('HU_INTEIRA', 'CAIXA', 'UNIDADE')),
  fator                numeric NOT NULL DEFAULT 1,
  exige_empilhadeira   boolean NOT NULL,
  etapa                text NOT NULL CHECK (etapa IN ('AGUARDANDO_DESCIDA', 'PRONTA', 'AGUARDANDO_DEVOLUCAO', 'CONCLUIDA', 'CANCELADA')),
  quantidade_planejada numeric NOT NULL,
  quantidade_entregue  numeric NOT NULL DEFAULT 0,
  tarefa_descer_id     uuid REFERENCES public.tarefa(id),
  tarefa_devolver_id   uuid REFERENCES public.tarefa(id),
  staging_desde        timestamptz,
  motivo               text,
  created_at           timestamptz NOT NULL DEFAULT now(),
  updated_at           timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS ix_abast_tarefa_doc ON public.abast_tarefa (abastecimento_id);
CREATE INDEX IF NOT EXISTS ix_abast_tarefa_aberta ON public.abast_tarefa (tenant_id, armazem_id, etapa)
  WHERE etapa IN ('AGUARDANDO_DESCIDA', 'PRONTA', 'AGUARDANDO_DEVOLUCAO');
CREATE INDEX IF NOT EXISTS ix_abast_tarefa_hu ON public.abast_tarefa (hu_id)
  WHERE etapa IN ('AGUARDANDO_DESCIDA', 'PRONTA', 'AGUARDANDO_DEVOLUCAO');
CREATE INDEX IF NOT EXISTS ix_abast_tarefa_descer ON public.abast_tarefa (tarefa_descer_id) WHERE tarefa_descer_id IS NOT NULL;
CREATE INDEX IF NOT EXISTS ix_abast_tarefa_devolver ON public.abast_tarefa (tarefa_devolver_id) WHERE tarefa_devolver_id IS NOT NULL;

-- ───────────── Reserva com dono (R4) ─────────────
-- Toda quantidade bloqueada pelo abastecimento tem uma linha aqui. PICKING = parte que vai ao picking;
-- HU = resto da HU travado enquanto ela está fora da posição (staging ou com o empilhador).
CREATE TABLE IF NOT EXISTS public.abast_reserva (
  id               uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id        uuid NOT NULL,
  tarefa_id        uuid NOT NULL REFERENCES public.tarefa(id) ON DELETE CASCADE,
  estoque_geral_id uuid NOT NULL REFERENCES public.estoque_geral(id),
  hu_id            uuid NOT NULL,
  produto_id       uuid NOT NULL,
  tipo             text NOT NULL CHECK (tipo IN ('PICKING', 'HU')),
  quantidade       numeric NOT NULL CHECK (quantidade >= 0),
  ativa            boolean NOT NULL DEFAULT true,
  criado_em        timestamptz NOT NULL DEFAULT now(),
  baixada_em       timestamptz
);
CREATE INDEX IF NOT EXISTS ix_abast_reserva_tarefa ON public.abast_reserva (tarefa_id) WHERE ativa;
CREATE INDEX IF NOT EXISTS ix_abast_reserva_linha ON public.abast_reserva (estoque_geral_id) WHERE ativa;

-- ───────────── Idempotência das ações (R7) ─────────────
CREATE TABLE IF NOT EXISTS public.abast_operacao (
  tenant_id   uuid NOT NULL,
  id_operacao uuid NOT NULL,
  rpc         text NOT NULL,
  resposta    jsonb NOT NULL,
  created_at  timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (tenant_id, id_operacao)
);

ALTER TABLE public.abastecimento ADD COLUMN IF NOT EXISTS origem_tarefa_id uuid;  -- tarefa de separação do pedido reativo

-- RLS: leitura só do próprio tenant; escrita só pelas funções do abastecimento (SECURITY DEFINER)
ALTER TABLE public.abast_tarefa ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.abast_reserva ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.abast_operacao ENABLE ROW LEVEL SECURITY;
DO $$ BEGIN
  CREATE POLICY abast_tarefa_tenant_select ON public.abast_tarefa FOR SELECT TO authenticated USING (tenant_id = public.get_current_tenant());
EXCEPTION WHEN duplicate_object THEN NULL; END $$;
DO $$ BEGIN
  CREATE POLICY abast_reserva_tenant_select ON public.abast_reserva FOR SELECT TO authenticated USING (tenant_id = public.get_current_tenant());
EXCEPTION WHEN duplicate_object THEN NULL; END $$;
REVOKE INSERT, UPDATE, DELETE ON public.abast_tarefa, public.abast_reserva FROM authenticated, anon;
REVOKE ALL ON public.abast_operacao FROM authenticated, anon;

-- ───────────── Validação da configuração ─────────────
CREATE OR REPLACE FUNCTION public.tg_armazem_config_abast_validar()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public'
AS $function$
DECLARE v_e record; v_n integer; v_lista text;
  erro CONSTANT text := 'P0001';
BEGIN
  IF NEW.abast_modo IN ('STAGING', 'MISTO') AND NEW.endereco_staging_id IS NULL THEN
    RAISE EXCEPTION USING ERRCODE = erro, MESSAGE = jsonb_build_object('codigo', 'ABAST_STAGING_OBRIGATORIO',
      'mensagem', 'Os modos Via staging e Misto precisam de um endereço de staging. Escolha o endereço ou use o modo Direto ao picking.')::text;
  END IF;

  IF NEW.endereco_staging_id IS NOT NULL THEN
    SELECT e.* INTO v_e FROM public.endereco e WHERE e.id = NEW.endereco_staging_id;
    IF v_e.id IS NULL OR v_e.armazem_id IS DISTINCT FROM NEW.armazem_id THEN
      RAISE EXCEPTION USING ERRCODE = erro, MESSAGE = jsonb_build_object('codigo', 'ABAST_STAGING_OUTRO_ARMAZEM',
        'mensagem', 'O endereço de staging precisa ser deste armazém.')::text;
    END IF;
    IF v_e.tipo_endereco::text = 'PICKING' OR EXISTS (SELECT 1 FROM public.picking_produto pp
         WHERE pp.endereco_id = NEW.endereco_staging_id AND pp.ativo) THEN
      RAISE EXCEPTION USING ERRCODE = erro, MESSAGE = jsonb_build_object('codigo', 'ABAST_STAGING_PICKING',
        'mensagem', format('O endereço %s é de picking e não pode ser o staging. Escolha um endereço de pulmão sem uso.', v_e.descricao))::text;
    END IF;
    IF NEW.endereco_staging_id IN (NEW.endereco_quarentena_id, NEW.endereco_avaria_id, NEW.endereco_cancelamento_id,
                                   NEW.endereco_armazenagem_automatica_id) THEN
      RAISE EXCEPTION USING ERRCODE = erro, MESSAGE = jsonb_build_object('codigo', 'ABAST_STAGING_REPETIDO',
        'mensagem', format('O endereço %s já é usado como quarentena, avaria, cancelamento ou armazenagem automática.', v_e.descricao))::text;
    END IF;
  END IF;

  IF TG_OP = 'UPDATE' AND (NEW.abast_modo IS DISTINCT FROM OLD.abast_modo
                           OR NEW.endereco_staging_id IS DISTINCT FROM OLD.endereco_staging_id) THEN
    SELECT count(*), string_agg(DISTINCT h.codigo_hu, ', ') INTO v_n, v_lista
      FROM public.abast_tarefa a JOIN public.hu h ON h.id = a.hu_id
     WHERE a.armazem_id = NEW.armazem_id AND a.etapa IN ('PRONTA', 'AGUARDANDO_DEVOLUCAO')
       AND a.endereco_atual_id = OLD.endereco_staging_id;
    IF v_n > 0 THEN
      RAISE EXCEPTION USING ERRCODE = erro, MESSAGE = jsonb_build_object('codigo', 'ABAST_HU_NO_STAGING',
        'mensagem', format('Há %s HU no staging (%s). Devolva antes de trocar o modo ou o endereço de staging.', v_n, v_lista))::text;
    END IF;
  END IF;
  RETURN NEW;
END $function$;

DROP TRIGGER IF EXISTS trg_armazem_config_abast_validar ON public.armazem_config;
CREATE TRIGGER trg_armazem_config_abast_validar
  BEFORE INSERT OR UPDATE OF abast_modo, endereco_staging_id, endereco_quarentena_id, endereco_avaria_id,
                             endereco_cancelamento_id, endereco_armazenagem_automatica_id
  ON public.armazem_config FOR EACH ROW EXECUTE FUNCTION public.tg_armazem_config_abast_validar();

-- ───────────── Tipos de tarefa novos ─────────────
CREATE OR REPLACE FUNCTION public.fn_seed_tipos_tarefa_abastecimento(p_tenant_id uuid)
RETURNS integer
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public'
AS $function$
DECLARE v_base record; v_cnt integer := 0; v_t record;
BEGIN
  SELECT * INTO v_base FROM public.tipo_tarefa WHERE tenant_id = p_tenant_id AND codigo = 'ABAST' LIMIT 1;
  FOR v_t IN SELECT * FROM (VALUES
      ('ABAST-DESC', 'ABASTECIMENTO - DESCER HU AO STAGING', 90),
      ('ABAST-DEV',  'ABASTECIMENTO - DEVOLVER HU AO PULMAO', 90)) AS x(codigo, descricao, tempo) LOOP
    IF NOT EXISTS (SELECT 1 FROM public.tipo_tarefa WHERE tenant_id = p_tenant_id AND codigo = v_t.codigo) THEN
      INSERT INTO public.tipo_tarefa (tenant_id, empresa_id, codigo, descricao, tempo_estimado_segundos,
        gera_movimento_estoque, tipo_movimento, ativo, categoria, meta_tarefas_hora, unidade_medida, peso_produtividade,
        reserva_acao, reserva_expira_min, somente_sistema)
      VALUES (p_tenant_id, v_base.empresa_id, v_t.codigo, v_t.descricao, v_t.tempo, true, 3, true,
        COALESCE(v_base.categoria, 'ABASTECIMENTO'), 30, 'HU', COALESCE(v_base.peso_produtividade, 1),
        COALESCE(v_base.reserva_acao, 'LIBERAR_SEM_EXECUCAO'), COALESCE(v_base.reserva_expira_min, 240), false);
      v_cnt := v_cnt + 1;
    END IF;
  END LOOP;
  RETURN v_cnt;
END $function$;
REVOKE ALL ON FUNCTION public.fn_seed_tipos_tarefa_abastecimento(uuid) FROM PUBLIC, anon, authenticated;

INSERT INTO public.lms_captura_config (tipo_codigo, ativo, teto_ciclo_seg, contexto_tipo, ativado_em, observacao)
SELECT x.codigo, true, 600, NULL, now(), x.obs
  FROM (VALUES ('ABAST-DESC', 'Início: bipe do pulmão de origem (descida da HU)'),
               ('ABAST-DEV', 'Início: bipe da HU no staging (devolução)')) AS x(codigo, obs)
 WHERE NOT EXISTS (SELECT 1 FROM public.lms_captura_config c WHERE c.tipo_codigo = x.codigo);

-- ───────────── Permissões do coletor ─────────────
-- coletor.abastecimento (READ = vê o menu) e uma ação por etapa (EXECUTE). Nascem desligadas: só os perfis de
-- acesso total recebem, pelo gatilho trg_permissao_conceder_acesso_total.
CREATE OR REPLACE FUNCTION public.fn_seed_permissoes_abastecimento(p_tenant_id uuid)
RETURNS integer
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public'
AS $function$
DECLARE v_mod record; v_mod_id uuid; v_acao text; v_cnt integer := 0;
BEGIN
  IF p_tenant_id IS NULL THEN RAISE EXCEPTION 'tenant_id obrigatório'; END IF;
  FOR v_mod IN SELECT * FROM (VALUES
      ('coletor.abastecimento', 'Abastecimento', ARRAY['READ']),
      ('coletor.abastecimento.descer-hu', 'Abastecimento - Descer HU (empilhador)', ARRAY['EXECUTE']),
      ('coletor.abastecimento.abastecer', 'Abastecimento - Abastecer picking (abastecedor)', ARRAY['EXECUTE']),
      ('coletor.abastecimento.devolver-hu', 'Abastecimento - Devolver HU (empilhador)', ARRAY['EXECUTE'])
    ) AS m(codigo, descricao, acoes) LOOP
    INSERT INTO public.modulo (tenant_id, codigo, descricao, ambiente, ativo)
    VALUES (p_tenant_id, v_mod.codigo, v_mod.descricao, 'COLETOR'::enum_ambiente_modulo, true)
    ON CONFLICT (tenant_id, codigo) DO NOTHING;
    SELECT id INTO v_mod_id FROM public.modulo WHERE tenant_id = p_tenant_id AND codigo = v_mod.codigo;
    FOREACH v_acao IN ARRAY v_mod.acoes LOOP
      INSERT INTO public.permissao (tenant_id, modulo_id, acao, descricao)
      VALUES (p_tenant_id, v_mod_id, v_acao::enum_acao_permissao, v_mod.descricao || ' - ' || v_acao)
      ON CONFLICT (tenant_id, modulo_id, acao) DO NOTHING;
      v_cnt := v_cnt + 1;
    END LOOP;
  END LOOP;
  RETURN v_cnt;
END $function$;
REVOKE ALL ON FUNCTION public.fn_seed_permissoes_abastecimento(uuid) FROM PUBLIC, anon, authenticated;

-- Tenants que já existem
SELECT public.fn_seed_tipos_tarefa_abastecimento(t.id), public.fn_seed_permissoes_abastecimento(t.id) FROM public.tenant t;

-- Tenants novos: o provisionamento chama os dois seeds logo depois das permissões por ação da Operação
DO $$
DECLARE
  v_def  text := pg_get_functiondef('public.fn_provisionar_tenant_completo(uuid)'::regprocedure);
  v_alvo text := 'PERFORM public.fn_seed_permissoes_acoes_operacao(p_tenant_id);';
BEGIN
  IF position('fn_seed_permissoes_abastecimento' IN v_def) > 0 THEN RETURN; END IF;
  IF position(v_alvo IN v_def) = 0 THEN
    RAISE EXCEPTION 'fn_provisionar_tenant_completo mudou: linha do seed das ações da Operação não encontrada.';
  END IF;
  EXECUTE replace(v_def, v_alvo, v_alvo
    || E'\n  PERFORM public.fn_seed_tipos_tarefa_abastecimento(p_tenant_id); -- abastecimento com HU'
    || E'\n  PERFORM public.fn_seed_permissoes_abastecimento(p_tenant_id); -- abastecimento com HU');
END $$;

-- ───────────── Eventos novos da HU ─────────────
ALTER TABLE public.hu_evento DROP CONSTRAINT IF EXISTS hu_evento_evento_check;
ALTER TABLE public.hu_evento ADD CONSTRAINT hu_evento_evento_check CHECK (evento = ANY (ARRAY[
  'CRIADA', 'EDITADA', 'ITEM_ADICIONADO', 'ITEM_REMOVIDO', 'FECHADA', 'REABERTA', 'ARMAZENADA', 'MOVIDA', 'DESMONTADA',
  'EXPEDIDA', 'DESCARTADA', 'IMPRESSA', 'VERIFICADA', 'DIVIDIDA', 'JUNTADA', 'ACIMA_DO_PALLET',
  -- abastecimento com HU
  'RETIRADA_ABASTECIMENTO', 'DESCIDA_STAGING', 'DESCIDA_DIRETO', 'DEVOLVIDA', 'RECEBEU_JUNCAO', 'TROCA_ABASTECIMENTO']::text[]));
