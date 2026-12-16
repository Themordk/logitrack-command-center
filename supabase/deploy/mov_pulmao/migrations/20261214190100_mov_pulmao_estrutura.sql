-- Movimentos verticais · parte 1: estrutura (14/12/2026)
-- Plano: Claude Doc "Plano · Movimentos verticais (pulmão ↔ picking, pulmão ↔ pulmão e consolidação de HU)".
-- Só acrescenta: colunas novas com padrão que reproduz o comportamento atual, tabelas novas, seeds e permissões.

-- ───────────── Ledger: HU de destino (troca de HU em dividir, juntar, paletizar, subir) ─────────────
ALTER TABLE public.estoque_movimento ADD COLUMN IF NOT EXISTS hu_destino_id uuid REFERENCES public.hu(id);
COMMENT ON COLUMN public.estoque_movimento.hu_destino_id IS
  'HU que recebeu o saldo quando é diferente da HU de origem (hu_id). Nulo = mesma HU ou destino sem HU (picking).';
CREATE INDEX IF NOT EXISTS ix_estoque_movimento_hu_destino ON public.estoque_movimento (hu_destino_id) WHERE hu_destino_id IS NOT NULL;

-- ───────────── Configuração do armazém: pulmão, consolidação e movimentação ─────────────
ALTER TABLE public.armazem_config
  ADD COLUMN IF NOT EXISTS pulmao_controle_hu text NOT NULL DEFAULT 'OPCIONAL',
  ADD COLUMN IF NOT EXISTS pulmao_solto_ocupa_posicao boolean NOT NULL DEFAULT true,
  ADD COLUMN IF NOT EXISTS pulmao_excesso_pallet text NOT NULL DEFAULT 'AVISAR',
  ADD COLUMN IF NOT EXISTS pulmao_exigir_medidas boolean NOT NULL DEFAULT false,
  ADD COLUMN IF NOT EXISTS pulmao_priorizar_perto_picking boolean NOT NULL DEFAULT true,
  ADD COLUMN IF NOT EXISTS pulmao_reserva_destino_min integer NOT NULL DEFAULT 10,
  ADD COLUMN IF NOT EXISTS consolidacao_ocupacao_max_pct integer NOT NULL DEFAULT 50,
  ADD COLUMN IF NOT EXISTS consolidacao_hu_fica text NOT NULL DEFAULT 'MAIS_CHEIA',
  ADD COLUMN IF NOT EXISTS mov_destino_diferente text NOT NULL DEFAULT 'PERMITIR',
  ADD COLUMN IF NOT EXISTS mov_avulso text NOT NULL DEFAULT 'PERMITIDO',
  ADD COLUMN IF NOT EXISTS mov_exige_motivo boolean NOT NULL DEFAULT false,
  ADD COLUMN IF NOT EXISTS mov_fefo_descida_avulsa text NOT NULL DEFAULT 'AVISAR',
  ADD COLUMN IF NOT EXISTS mov_prazo_hu_em_movimento_min integer NOT NULL DEFAULT 30;

DO $$ BEGIN
  ALTER TABLE public.armazem_config ADD CONSTRAINT ck_armazem_config_pulmao CHECK (
        pulmao_controle_hu IN ('OPCIONAL', 'OBRIGATORIO')
    AND pulmao_excesso_pallet IN ('AVISAR', 'BLOQUEAR')
    AND pulmao_reserva_destino_min BETWEEN 1 AND 60
    AND consolidacao_ocupacao_max_pct BETWEEN 0 AND 100
    AND consolidacao_hu_fica IN ('MAIS_CHEIA', 'NIVEL_MAIS_BAIXO', 'PERTO_PICKING')
    AND mov_destino_diferente IN ('PERMITIR', 'PERMITIR_COM_MOTIVO', 'BLOQUEAR')
    AND mov_avulso IN ('PERMITIDO', 'SO_ORDEM')
    AND mov_fefo_descida_avulsa IN ('AVISAR', 'BLOQUEAR', 'NAO_VERIFICAR')
    AND mov_prazo_hu_em_movimento_min BETWEEN 5 AND 240);
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

COMMENT ON COLUMN public.armazem_config.pulmao_controle_hu IS
  'OPCIONAL: a armazenagem de entrada pode deixar saldo sem HU no pulmão (decisão D1). OBRIGATORIO: não pode. Tirar parte e Subir sempre pedem HU (D3).';
COMMENT ON COLUMN public.armazem_config.pulmao_solto_ocupa_posicao IS 'Saldo sem HU no endereço de pulmão conta como uma posição ocupada.';
COMMENT ON COLUMN public.armazem_config.pulmao_excesso_pallet IS 'Ao passar do padrão do pallet numa HU existente: AVISAR (grava ACIMA_DO_PALLET) ou BLOQUEAR (HU_DESTINO_CHEIA).';
COMMENT ON COLUMN public.armazem_config.mov_fefo_descida_avulsa IS 'Descida avulsa com validade mais curta disponível em outro pulmão: AVISAR, BLOQUEAR ou NAO_VERIFICAR.';

-- ───────────── Regras de mistura por escopo (picking, endereço de pulmão, dentro da HU) ─────────────
-- As linhas atuais viram PICKING sem mudar valor. As linhas PULMAO e HU nascem na primeira gravação da tela nova;
-- até lá, _fn_armazem_regras devolve os padrões (pulmão: tudo permitido; HU: cópia da regra do picking).
ALTER TABLE public.regra_armazenagem ADD COLUMN IF NOT EXISTS escopo text NOT NULL DEFAULT 'PICKING';
DO $$ BEGIN
  ALTER TABLE public.regra_armazenagem ADD CONSTRAINT ck_regra_armazenagem_escopo CHECK (escopo IN ('PICKING', 'PULMAO', 'HU'));
EXCEPTION WHEN duplicate_object THEN NULL; END $$;
ALTER TABLE public.regra_armazenagem DROP CONSTRAINT IF EXISTS regra_armazenagem_uq_armazem;
DO $$ BEGIN
  ALTER TABLE public.regra_armazenagem ADD CONSTRAINT regra_armazenagem_uq_armazem_escopo UNIQUE (tenant_id, armazem_id, escopo);
EXCEPTION WHEN duplicate_object OR duplicate_table THEN NULL; END $$;
COMMENT ON COLUMN public.regra_armazenagem.escopo IS
  'PICKING = endereço de picking; PULMAO = o que divide o mesmo endereço de pulmão (priorizar_consolidacao = priorizar pulmão com o produto, usar_cruzamento_curvas = usar curva); HU = o que divide a mesma HU.';

-- ───────────── Histórico das configurações do armazém ─────────────
CREATE TABLE IF NOT EXISTS public.armazem_config_evento (
  id             uuid        NOT NULL DEFAULT gen_random_uuid(),
  tenant_id      uuid        NOT NULL REFERENCES public.tenant(id),
  armazem_id     uuid        NOT NULL REFERENCES public.armazem(id),
  usuario_id     uuid        REFERENCES public.usuario(id),
  alterado_em    timestamptz NOT NULL DEFAULT now(),
  etapa          text        NOT NULL,
  chave          text        NOT NULL,
  valor_anterior jsonb,
  valor_novo     jsonb,
  created_at     timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT armazem_config_evento_pkey PRIMARY KEY (id)
);
CREATE INDEX IF NOT EXISTS ix_armazem_config_evento_armazem ON public.armazem_config_evento (tenant_id, armazem_id, alterado_em DESC);
CREATE INDEX IF NOT EXISTS ix_armazem_config_evento_usuario ON public.armazem_config_evento (usuario_id);
ALTER TABLE public.armazem_config_evento ENABLE ROW LEVEL SECURITY;
DO $$ BEGIN
  CREATE POLICY armazem_config_evento_tenant_select ON public.armazem_config_evento FOR SELECT TO authenticated
    USING (tenant_id = (SELECT public.get_current_tenant()));
EXCEPTION WHEN duplicate_object THEN NULL; END $$;
REVOKE INSERT, UPDATE, DELETE ON public.armazem_config_evento FROM authenticated, anon;

-- ───────────── Idempotência e registro de recusas dos movimentos ─────────────
CREATE TABLE IF NOT EXISTS public.mov_operacao (
  tenant_id   uuid        NOT NULL REFERENCES public.tenant(id),
  id_operacao uuid        NOT NULL,
  rpc         text        NOT NULL,
  usuario_id  uuid        REFERENCES public.usuario(id),
  armazem_id  uuid        REFERENCES public.armazem(id),
  sucesso     boolean     NOT NULL,
  codigo      text,
  resposta    jsonb       NOT NULL,
  created_at  timestamptz NOT NULL DEFAULT now(),
  updated_at  timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT mov_operacao_pkey PRIMARY KEY (tenant_id, id_operacao)
);
CREATE INDEX IF NOT EXISTS ix_mov_operacao_periodo ON public.mov_operacao (tenant_id, armazem_id, created_at);
CREATE INDEX IF NOT EXISTS ix_mov_operacao_usuario ON public.mov_operacao (usuario_id);
ALTER TABLE public.mov_operacao ENABLE ROW LEVEL SECURITY;  -- sem política: só funções gravam e leem
REVOKE ALL ON public.mov_operacao FROM authenticated, anon;

-- ───────────── Ordem de movimentação (planejada pela web) ─────────────
CREATE TABLE IF NOT EXISTS public.ordem_movimentacao (
  id                  uuid        NOT NULL DEFAULT gen_random_uuid(),
  tenant_id           uuid        NOT NULL REFERENCES public.tenant(id),
  empresa_id          uuid        NOT NULL REFERENCES public.empresa(id),
  armazem_id          uuid        NOT NULL REFERENCES public.armazem(id),
  numero              bigint      NOT NULL,
  tipo                text        NOT NULL CHECK (tipo IN ('CONSOLIDACAO', 'REALOCACAO', 'ESVAZIAR_ENDERECO')),
  status              text        NOT NULL DEFAULT 'GERADA' CHECK (status IN ('GERADA', 'EM_EXECUCAO', 'CONCLUIDA', 'CANCELADA')),
  origem              text        NOT NULL DEFAULT 'MANUAL' CHECK (origem IN ('SUGESTAO', 'MANUAL')),
  prioridade          text        NOT NULL DEFAULT 'NORMAL' CHECK (prioridade IN ('NORMAL', 'ALTA', 'URGENTE')),
  observacao          text,
  concluida_em        timestamptz,
  cancelada_em        timestamptz,
  cancelada_por       uuid        REFERENCES public.usuario(id),
  motivo_cancelamento text,
  created_at          timestamptz NOT NULL DEFAULT now(),
  updated_at          timestamptz NOT NULL DEFAULT now(),
  created_by          uuid        REFERENCES public.usuario(id),
  updated_by          uuid        REFERENCES public.usuario(id),
  CONSTRAINT ordem_movimentacao_pkey PRIMARY KEY (id),
  CONSTRAINT ordem_movimentacao_numero_uq UNIQUE (tenant_id, numero)
);
CREATE INDEX IF NOT EXISTS ix_ordem_movimentacao_armazem ON public.ordem_movimentacao (tenant_id, armazem_id, status, created_at DESC);
CREATE INDEX IF NOT EXISTS ix_ordem_movimentacao_empresa ON public.ordem_movimentacao (empresa_id);
CREATE INDEX IF NOT EXISTS ix_ordem_movimentacao_created_by ON public.ordem_movimentacao (created_by);
CREATE INDEX IF NOT EXISTS ix_ordem_movimentacao_updated_by ON public.ordem_movimentacao (updated_by);
CREATE INDEX IF NOT EXISTS ix_ordem_movimentacao_cancelada_por ON public.ordem_movimentacao (cancelada_por);
DROP TRIGGER IF EXISTS trg_ordem_movimentacao_updated_at ON public.ordem_movimentacao;
CREATE TRIGGER trg_ordem_movimentacao_updated_at BEFORE UPDATE ON public.ordem_movimentacao
  FOR EACH ROW EXECUTE FUNCTION public.update_updated_at_column();

CREATE TABLE IF NOT EXISTS public.ordem_movimentacao_tarefa (
  tarefa_id            uuid        NOT NULL REFERENCES public.tarefa(id) ON DELETE CASCADE,
  tenant_id            uuid        NOT NULL REFERENCES public.tenant(id),
  ordem_id             uuid        NOT NULL REFERENCES public.ordem_movimentacao(id),
  acao                 text        NOT NULL CHECK (acao IN ('MOVER_HU', 'JUNTAR', 'TIRAR_PARTE')),
  hu_origem_id         uuid        REFERENCES public.hu(id),
  hu_destino_id        uuid        REFERENCES public.hu(id),
  endereco_origem_id   uuid        NOT NULL REFERENCES public.endereco(id),
  endereco_destino_id  uuid        REFERENCES public.endereco(id),
  produto_id           uuid        REFERENCES public.produto(id),
  lote                 text,
  data_validade        date,
  quantidade_planejada numeric     NOT NULL DEFAULT 0,
  quantidade_executada numeric     NOT NULL DEFAULT 0,
  etapa                text        NOT NULL DEFAULT 'AGUARDANDO' CHECK (etapa IN ('AGUARDANDO', 'EM_MOVIMENTO', 'CONCLUIDA', 'CANCELADA')),
  coletada_em          timestamptz,
  motivo               text,
  created_at           timestamptz NOT NULL DEFAULT now(),
  updated_at           timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT ordem_movimentacao_tarefa_pkey PRIMARY KEY (tarefa_id)
);
CREATE INDEX IF NOT EXISTS ix_omt_ordem ON public.ordem_movimentacao_tarefa (ordem_id);
CREATE INDEX IF NOT EXISTS ix_omt_aberta ON public.ordem_movimentacao_tarefa (tenant_id, etapa) WHERE etapa IN ('AGUARDANDO', 'EM_MOVIMENTO');
CREATE INDEX IF NOT EXISTS ix_omt_hu_origem ON public.ordem_movimentacao_tarefa (hu_origem_id);
CREATE INDEX IF NOT EXISTS ix_omt_hu_destino ON public.ordem_movimentacao_tarefa (hu_destino_id);
CREATE INDEX IF NOT EXISTS ix_omt_end_origem ON public.ordem_movimentacao_tarefa (endereco_origem_id);
CREATE INDEX IF NOT EXISTS ix_omt_end_destino ON public.ordem_movimentacao_tarefa (endereco_destino_id);
CREATE INDEX IF NOT EXISTS ix_omt_produto ON public.ordem_movimentacao_tarefa (produto_id);
DROP TRIGGER IF EXISTS trg_ordem_movimentacao_tarefa_updated_at ON public.ordem_movimentacao_tarefa;
CREATE TRIGGER trg_ordem_movimentacao_tarefa_updated_at BEFORE UPDATE ON public.ordem_movimentacao_tarefa
  FOR EACH ROW EXECUTE FUNCTION public.update_updated_at_column();

ALTER TABLE public.ordem_movimentacao ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.ordem_movimentacao_tarefa ENABLE ROW LEVEL SECURITY;
DO $$ BEGIN
  CREATE POLICY ordem_movimentacao_tenant_select ON public.ordem_movimentacao FOR SELECT TO authenticated
    USING (tenant_id = (SELECT public.get_current_tenant()));
EXCEPTION WHEN duplicate_object THEN NULL; END $$;
DO $$ BEGIN
  CREATE POLICY ordem_movimentacao_tarefa_tenant_select ON public.ordem_movimentacao_tarefa FOR SELECT TO authenticated
    USING (tenant_id = (SELECT public.get_current_tenant()));
EXCEPTION WHEN duplicate_object THEN NULL; END $$;
REVOKE INSERT, UPDATE, DELETE ON public.ordem_movimentacao, public.ordem_movimentacao_tarefa FROM authenticated, anon;

-- A reserva das ordens usa a mesma tabela do abastecimento (decisão D6): tipo MOVIMENTO
ALTER TABLE public.abast_reserva DROP CONSTRAINT IF EXISTS abast_reserva_tipo_check;
ALTER TABLE public.abast_reserva ADD CONSTRAINT abast_reserva_tipo_check CHECK (tipo IN ('PICKING', 'HU', 'MOVIMENTO'));

-- ───────────── Tipos de tarefa ─────────────
CREATE OR REPLACE FUNCTION public.fn_seed_tipos_tarefa_mov_pulmao(p_tenant_id uuid)
RETURNS integer
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public'
AS $function$
DECLARE v_base record; v_cnt integer := 0; v_t record;
BEGIN
  SELECT * INTO v_base FROM public.tipo_tarefa WHERE tenant_id = p_tenant_id AND codigo = 'TRANF' ORDER BY (empresa_id IS NULL) DESC LIMIT 1;
  FOR v_t IN SELECT * FROM (VALUES
      ('MOV-HU',    'MOVIMENTACAO - MOVER HU INTEIRA',        120, 'HU'),
      ('MOV-PALET', 'MOVIMENTACAO - PALETIZAR SALDO SOLTO',    90, 'HU'),
      ('MOV-PULM',  'MOVIMENTACAO - TIRAR PARTE DO PULMAO',   120, 'Unidade'),
      ('MOV-CONS',  'MOVIMENTACAO - JUNTAR HUS',              150, 'HU'),
      ('MOV-SUBIR', 'MOVIMENTACAO - SUBIR PARA O PULMAO',     120, 'Unidade')) AS x(codigo, descricao, tempo, unidade) LOOP
    IF NOT EXISTS (SELECT 1 FROM public.tipo_tarefa WHERE tenant_id = p_tenant_id AND codigo = v_t.codigo) THEN
      INSERT INTO public.tipo_tarefa (tenant_id, empresa_id, codigo, descricao, tempo_estimado_segundos, prioridade_padrao,
        gera_movimento_estoque, tipo_movimento, ativo, categoria, meta_tarefas_hora, unidade_medida, peso_produtividade,
        reserva_acao, reserva_expira_min, somente_sistema)
      VALUES (p_tenant_id, v_base.empresa_id, v_t.codigo, v_t.descricao, v_t.tempo, COALESCE(v_base.prioridade_padrao, 3),
        true, 3, true, 'MOVIMENTACAO', 3600 / v_t.tempo, v_t.unidade, COALESCE(v_base.peso_produtividade, 1),
        COALESCE(v_base.reserva_acao, 'LIBERAR_SEM_EXECUCAO'), COALESCE(v_base.reserva_expira_min, 240), false);
      v_cnt := v_cnt + 1;
    END IF;
  END LOOP;
  RETURN v_cnt;
END $function$;
REVOKE ALL ON FUNCTION public.fn_seed_tipos_tarefa_mov_pulmao(uuid) FROM PUBLIC, anon, authenticated;

-- LMS: o bipe da origem (rpc_contexto_iniciar, contexto MOVIMENTO_PULMAO) é o início real
INSERT INTO public.lms_captura_config (tipo_codigo, ativo, teto_ciclo_seg, contexto_tipo, ativado_em, observacao)
SELECT x.codigo, true, 600, 'MOVIMENTO_PULMAO', now(), x.obs
  FROM (VALUES ('MOV-HU', 'Pré-início: bipe da HU ou do endereço de origem (Movimentar pulmão)'),
               ('MOV-PALET', 'Pré-início: bipe do endereço de origem (Movimentar pulmão)'),
               ('MOV-PULM', 'Pré-início: bipe da HU ou do endereço de origem (Movimentar pulmão)'),
               ('MOV-CONS', 'Pré-início: bipe da HU de origem (Movimentar pulmão)'),
               ('MOV-SUBIR', 'Pré-início: bipe do picking de origem (Movimentar pulmão)')) AS x(codigo, obs)
 WHERE NOT EXISTS (SELECT 1 FROM public.lms_captura_config c WHERE c.tipo_codigo = x.codigo);

-- ───────────── Permissões ─────────────
-- Nascem desligadas: só os perfis de acesso total recebem (gatilho trg_permissao_conceder_acesso_total).
CREATE OR REPLACE FUNCTION public.fn_seed_permissoes_mov_pulmao(p_tenant_id uuid)
RETURNS integer
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public'
AS $function$
DECLARE v_mod record; v_mod_id uuid; v_acao text; v_cnt integer := 0;
BEGIN
  IF p_tenant_id IS NULL THEN RAISE EXCEPTION 'tenant_id obrigatório'; END IF;
  FOR v_mod IN SELECT * FROM (VALUES
      ('coletor.movimentos.pulmao',              'Movimentar pulmão',                         'COLETOR', ARRAY['READ']),
      ('coletor.movimentos.pulmao.mover-hu',     'Movimentar pulmão - Mover HU inteira',      'COLETOR', ARRAY['EXECUTE']),
      ('coletor.movimentos.pulmao.paletizar',    'Movimentar pulmão - Paletizar saldo solto', 'COLETOR', ARRAY['EXECUTE']),
      ('coletor.movimentos.pulmao.tirar-parte',  'Movimentar pulmão - Tirar parte',           'COLETOR', ARRAY['EXECUTE']),
      ('coletor.movimentos.pulmao.juntar',       'Movimentar pulmão - Juntar HUs',            'COLETOR', ARRAY['EXECUTE']),
      ('coletor.movimentos.pulmao.descer',       'Movimentar pulmão - Descer para o picking', 'COLETOR', ARRAY['EXECUTE']),
      ('coletor.movimentos.pulmao.subir',        'Movimentar pulmão - Subir para o pulmão',   'COLETOR', ARRAY['EXECUTE']),
      ('web.atividades.movimentacao',            'Movimentação de pulmão',                    'WEB',     ARRAY['READ']),
      ('web.atividades.movimentacao.gerar',      'Movimentação de pulmão · Gerar ordem',      'WEB',     ARRAY['EXECUTE']),
      ('web.atividades.movimentacao.cancelar',   'Movimentação de pulmão · Cancelar e devolver HU', 'WEB', ARRAY['EXECUTE'])
    ) AS m(codigo, descricao, ambiente, acoes) LOOP
    -- menu_grupo: as telas web ficam no grupo do menu (Operação) em Perfis de Acesso; sem ele caíam em "Outros".
    INSERT INTO public.modulo (tenant_id, codigo, descricao, ambiente, ativo, menu_grupo)
    VALUES (p_tenant_id, v_mod.codigo, v_mod.descricao, v_mod.ambiente::enum_ambiente_modulo, true,
            CASE WHEN v_mod.ambiente = 'WEB' THEN 'operacao' END)
    ON CONFLICT (tenant_id, codigo) DO UPDATE
      SET menu_grupo = EXCLUDED.menu_grupo, descricao = EXCLUDED.descricao
      WHERE public.modulo.menu_grupo IS DISTINCT FROM EXCLUDED.menu_grupo OR public.modulo.descricao IS DISTINCT FROM EXCLUDED.descricao;
    SELECT id INTO v_mod_id FROM public.modulo WHERE tenant_id = p_tenant_id AND codigo = v_mod.codigo;
    FOREACH v_acao IN ARRAY v_mod.acoes LOOP
      INSERT INTO public.permissao (tenant_id, modulo_id, acao, descricao)
      VALUES (p_tenant_id, v_mod_id, v_acao::enum_acao_permissao, v_mod.descricao || ' - ' || v_acao)
      ON CONFLICT (tenant_id, modulo_id, acao) DO UPDATE SET descricao = EXCLUDED.descricao
        WHERE public.permissao.descricao IS DISTINCT FROM EXCLUDED.descricao;
      v_cnt := v_cnt + 1;
    END LOOP;
  END LOOP;
  RETURN v_cnt;
END $function$;
REVOKE ALL ON FUNCTION public.fn_seed_permissoes_mov_pulmao(uuid) FROM PUBLIC, anon, authenticated;

SELECT public.fn_seed_tipos_tarefa_mov_pulmao(t.id), public.fn_seed_permissoes_mov_pulmao(t.id) FROM public.tenant t;

-- Tenants novos: o provisionamento chama os dois seeds logo depois dos do abastecimento com HU
DO $$
DECLARE
  v_def  text := pg_get_functiondef('public.fn_provisionar_tenant_completo(uuid)'::regprocedure);
  v_alvo text := 'PERFORM public.fn_seed_permissoes_abastecimento(p_tenant_id); -- abastecimento com HU';
BEGIN
  IF position('fn_seed_permissoes_mov_pulmao' IN v_def) > 0 THEN RETURN; END IF;
  IF position(v_alvo IN v_def) = 0 THEN
    RAISE EXCEPTION 'fn_provisionar_tenant_completo mudou: linha do seed do abastecimento com HU não encontrada.';
  END IF;
  EXECUTE replace(v_def, v_alvo, v_alvo
    || E'\n  PERFORM public.fn_seed_tipos_tarefa_mov_pulmao(p_tenant_id); -- movimentos verticais'
    || E'\n  PERFORM public.fn_seed_permissoes_mov_pulmao(p_tenant_id); -- movimentos verticais');
END $$;

-- ───────────── Eventos novos da HU ─────────────
ALTER TABLE public.hu_evento DROP CONSTRAINT IF EXISTS hu_evento_evento_check;
ALTER TABLE public.hu_evento ADD CONSTRAINT hu_evento_evento_check CHECK (evento = ANY (ARRAY[
  'CRIADA', 'EDITADA', 'ITEM_ADICIONADO', 'ITEM_REMOVIDO', 'FECHADA', 'REABERTA', 'ARMAZENADA', 'MOVIDA', 'DESMONTADA',
  'EXPEDIDA', 'DESCARTADA', 'IMPRESSA', 'VERIFICADA', 'DIVIDIDA', 'JUNTADA', 'ACIMA_DO_PALLET',
  'RETIRADA_ABASTECIMENTO', 'DESCIDA_STAGING', 'DESCIDA_DIRETO', 'DEVOLVIDA', 'RECEBEU_JUNCAO', 'TROCA_ABASTECIMENTO',
  -- movimentos verticais
  'PALETIZADA', 'PARTE_RETIRADA', 'PARTE_RECEBIDA', 'CONSOLIDADA', 'SUBIDA_PICKING', 'DESCIDA_AVULSA',
  'EM_MOVIMENTO', 'DEVOLVIDA_ORIGEM', 'MOVIMENTO_DESFEITO']::text[]));
