-- =====================================================================
-- 2026-11-30 · Inventário geral por endereço (2/6) · Estrutura e regras
--
-- Plano aprovado em 29/11/2026 ("Plano contagem por endereço").
-- Só para inventário GERAL criado com uma modalidade de apuração:
--   SALDO     = contagem × saldo (1ª contagem; divergência → supervisor decide
--               aceitar ou recontar, até 3 contagens);
--   CONTAGENS = contagem × contagem (dupla contagem às cegas: a 2ª é sempre
--               feita; 3ª só se a 1ª e a 2ª não baterem);
--   UNICA     = contagem única (o que foi contado vale).
-- Inventário GERAL sem modalidade (os antigos) continua na contagem livre.
--
-- Esta migration cria:
--   • cópia das funções que o pacote troca (reversão);
--   • colunas de configuração em inventario (modalidade e tolerância não
--     mudam depois de criadas; "mesmo operador reconta" muda com registro);
--   • inventario_endereco_rodada (cada vez que um operador abre um endereço),
--     inventario_contagem_parte (cada leitura, pode repetir o produto) e
--     inventario_endereco_item (endereço × produto × lote × validade × HU →
--     tarefa, com o saldo da 1ª contagem);
--   • regra de apuração (_fn_inv_end_regra) e funções internas de abrir,
--     fechar, descartar e liberar endereço.
-- As partes não geram estoque nem LMS: só o fechamento do endereço grava uma
-- execução por item (como a contagem por tarefa) e o ajuste sai quando o
-- valor final é decidido.
-- Reversão: supabase/deploy/inventario_geral_enderecos/99_reversao.sql
-- =====================================================================

-- 1. Cópia das definições atuais (reversão)
INSERT INTO integracao.bkp_funcao_definicao (id, funcao, definicao, motivo, criado_em)
SELECT gen_random_uuid(), f, pg_get_functiondef(f::regprocedure), 'Antes de inventario_geral_enderecos', now()
  FROM unnest(ARRAY[
    'public.fn_criar_inventario_v2(uuid,uuid,uuid,uuid,text,enum_tipo_inventario,enum_execucao_inventario,boolean,date,uuid,uuid,uuid,uuid,enum_criterio_selecao_inventario,enum_curva,integer,boolean,date,date)',
    'public.fn_inventario_contagem_livre(uuid,uuid,uuid,numeric,text,numeric,text,date,date,uuid)',
    'public.fn_inventario_contagem_livre(uuid,uuid,uuid,numeric,text,numeric)',
    'public.fn_inventario_registrar_contagem(uuid,uuid,uuid,integer,numeric,uuid,text,date,date,uuid,uuid)',
    'public.rpc_inventario_zerar_nao_contados(uuid,integer,text,text,integer,integer,integer,integer)',
    'public.rpc_inventario_alterar_status(uuid,text,text)',
    'public.rpc_inventario_resolver_divergencia(uuid,numeric,text)',
    'public._fn_inventario_transicao_permitida(text,text)',
    'public._fn_inventario_fechar(uuid,uuid,uuid)'
  ]) AS f
 WHERE to_regprocedure(f) IS NOT NULL;

-- 2. Configuração do inventário
ALTER TABLE public.inventario
  ADD COLUMN IF NOT EXISTS modalidade_apuracao text,
  ADD COLUMN IF NOT EXISTS tolerancia_pct numeric(6,2) NOT NULL DEFAULT 0,
  ADD COLUMN IF NOT EXISTS tolerancia_unidades numeric(14,3) NOT NULL DEFAULT 0,
  ADD COLUMN IF NOT EXISTS permite_mesmo_operador_recontagem boolean NOT NULL DEFAULT false,
  ADD COLUMN IF NOT EXISTS contagem_encerrada_em timestamptz,
  ADD COLUMN IF NOT EXISTS contagem_encerrada_por uuid REFERENCES public.usuario(id);

ALTER TABLE public.inventario DROP CONSTRAINT IF EXISTS inventario_modalidade_apuracao_check;
ALTER TABLE public.inventario ADD CONSTRAINT inventario_modalidade_apuracao_check
  CHECK (modalidade_apuracao IS NULL OR (modalidade_apuracao IN ('SALDO', 'CONTAGENS', 'UNICA') AND tipo_inventario = 'GERAL'));
ALTER TABLE public.inventario DROP CONSTRAINT IF EXISTS inventario_tolerancia_check;
ALTER TABLE public.inventario ADD CONSTRAINT inventario_tolerancia_check
  CHECK (tolerancia_pct BETWEEN 0 AND 100 AND tolerancia_unidades >= 0);

COMMENT ON COLUMN public.inventario.modalidade_apuracao IS
  'Inventário GERAL por endereço: SALDO (contagem × saldo), CONTAGENS (dupla contagem) ou UNICA. NULL = contagem livre antiga. Não muda depois de criado.';
COMMENT ON COLUMN public.inventario.tolerancia_pct IS 'Diferença aceita sem recontagem, em % do valor comparado. Não muda depois de criado.';
COMMENT ON COLUMN public.inventario.tolerancia_unidades IS 'Diferença aceita sem recontagem, em unidades. Não muda depois de criado.';
COMMENT ON COLUMN public.inventario.permite_mesmo_operador_recontagem IS
  'Se o operador que já contou um endereço pode recontá-lo. O supervisor muda com o inventário aberto (fica no histórico).';

CREATE OR REPLACE FUNCTION public.tg_inventario_apuracao_imutavel()
RETURNS trigger LANGUAGE plpgsql SET search_path TO 'public' AS $function$
BEGIN
  IF NEW.modalidade_apuracao IS DISTINCT FROM OLD.modalidade_apuracao
     OR NEW.tolerancia_pct IS DISTINCT FROM OLD.tolerancia_pct
     OR NEW.tolerancia_unidades IS DISTINCT FROM OLD.tolerancia_unidades THEN
    RAISE EXCEPTION '%', json_build_object(
      'codigo', 'INVENTARIO_CONFIG_IMUTAVEL',
      'mensagem', 'A modalidade de apuração e a tolerância são definidas na criação do inventário e não mudam depois.')::text
      USING ERRCODE = 'P0001';
  END IF;
  RETURN NEW;
END $function$;
REVOKE ALL ON FUNCTION public.tg_inventario_apuracao_imutavel() FROM PUBLIC, anon, authenticated;
DROP TRIGGER IF EXISTS trg_inventario_apuracao_imutavel ON public.inventario;
CREATE TRIGGER trg_inventario_apuracao_imutavel
  BEFORE UPDATE OF modalidade_apuracao, tolerancia_pct, tolerancia_unidades ON public.inventario
  FOR EACH ROW EXECUTE FUNCTION public.tg_inventario_apuracao_imutavel();

-- 3. Rodadas: cada abertura de endereço por um operador
--    ciclo = sobe quando o supervisor reabre um endereço concluído
--    SUBSTITUIDO = rodada fechada de um ciclo que o supervisor reabriu
CREATE TABLE IF NOT EXISTS public.inventario_endereco_rodada (
  id                uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id         uuid NOT NULL,
  inventario_id     uuid NOT NULL REFERENCES public.inventario(id) ON DELETE CASCADE,
  endereco_id       uuid NOT NULL REFERENCES public.endereco(id),
  ciclo             smallint NOT NULL DEFAULT 1 CHECK (ciclo >= 1),
  rodada            smallint NOT NULL CHECK (rodada BETWEEN 1 AND 3),
  status            text NOT NULL DEFAULT 'ABERTO' CHECK (status IN ('ABERTO', 'FECHADO', 'DESCARTADO', 'SUBSTITUIDO')),
  operador_id       uuid NOT NULL REFERENCES public.usuario(id),
  aberto_em         timestamptz NOT NULL DEFAULT now(),
  fechado_em        timestamptz,
  fechado_por       uuid REFERENCES public.usuario(id),
  fechamento_origem text CHECK (fechamento_origem IN ('OPERADOR', 'SUPERVISOR')),
  motivo            text,
  resultado         jsonb,
  CHECK ((status = 'ABERTO') = (fechado_em IS NULL))
);
CREATE UNIQUE INDEX IF NOT EXISTS uq_inv_end_rodada_endereco_aberto
  ON public.inventario_endereco_rodada (inventario_id, endereco_id) WHERE status = 'ABERTO';
CREATE UNIQUE INDEX IF NOT EXISTS uq_inv_end_rodada_operador_aberto
  ON public.inventario_endereco_rodada (inventario_id, operador_id) WHERE status = 'ABERTO';
CREATE UNIQUE INDEX IF NOT EXISTS uq_inv_end_rodada_numero
  ON public.inventario_endereco_rodada (inventario_id, endereco_id, ciclo, rodada) WHERE status IN ('ABERTO', 'FECHADO');
CREATE INDEX IF NOT EXISTS ix_inv_end_rodada_inventario
  ON public.inventario_endereco_rodada (tenant_id, inventario_id, endereco_id);
CREATE INDEX IF NOT EXISTS ix_inv_end_rodada_endereco_aberto
  ON public.inventario_endereco_rodada (endereco_id) WHERE status = 'ABERTO';

-- 4. Partes: cada leitura dentro de uma rodada (o mesmo produto pode aparecer várias vezes)
CREATE TABLE IF NOT EXISTS public.inventario_contagem_parte (
  id                   uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id            uuid NOT NULL,
  inventario_id        uuid NOT NULL REFERENCES public.inventario(id) ON DELETE CASCADE,
  rodada_id            uuid NOT NULL REFERENCES public.inventario_endereco_rodada(id) ON DELETE CASCADE,
  produto_id           uuid NOT NULL REFERENCES public.produto(id),
  ean                  text,
  embalagem            text,
  fator                numeric NOT NULL DEFAULT 1,
  quantidade_informada numeric NOT NULL,
  quantidade           numeric NOT NULL CHECK (quantidade > 0),
  lote                 text NOT NULL DEFAULT '',
  validade             date NOT NULL DEFAULT DATE '1900-01-01',
  fabricacao           date NOT NULL DEFAULT DATE '1900-01-01',
  hu_id                uuid NOT NULL DEFAULT '00000000-0000-0000-0000-000000000000'::uuid,
  usuario_id           uuid NOT NULL REFERENCES public.usuario(id),
  criado_em            timestamptz NOT NULL DEFAULT now(),
  id_operacao          uuid,
  desfeita_em          timestamptz,
  desfeita_por         uuid REFERENCES public.usuario(id)
);
CREATE UNIQUE INDEX IF NOT EXISTS uq_inv_contagem_parte_operacao
  ON public.inventario_contagem_parte (tenant_id, id_operacao) WHERE id_operacao IS NOT NULL;
CREATE INDEX IF NOT EXISTS ix_inv_contagem_parte_rodada
  ON public.inventario_contagem_parte (rodada_id) WHERE desfeita_em IS NULL;

-- 5. Itens: endereço × produto × lote × validade × fabricação × HU → tarefa
CREATE TABLE IF NOT EXISTS public.inventario_endereco_item (
  id              uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id       uuid NOT NULL,
  inventario_id   uuid NOT NULL REFERENCES public.inventario(id) ON DELETE CASCADE,
  endereco_id     uuid NOT NULL REFERENCES public.endereco(id),
  ciclo           smallint NOT NULL DEFAULT 1,
  produto_id      uuid NOT NULL REFERENCES public.produto(id),
  lote            text NOT NULL DEFAULT '',
  validade        date NOT NULL DEFAULT DATE '1900-01-01',
  fabricacao      date NOT NULL DEFAULT DATE '1900-01-01',
  hu_id           uuid NOT NULL DEFAULT '00000000-0000-0000-0000-000000000000'::uuid,
  tarefa_id       uuid NOT NULL UNIQUE REFERENCES public.tarefa(id),
  saldo_sistema   numeric NOT NULL DEFAULT 0,
  criado_rodada   smallint NOT NULL DEFAULT 1,
  criado_em       timestamptz NOT NULL DEFAULT now(),
  substituido_em  timestamptz,
  substituido_por uuid REFERENCES public.usuario(id)
);
CREATE UNIQUE INDEX IF NOT EXISTS uq_inv_endereco_item_chave
  ON public.inventario_endereco_item (inventario_id, endereco_id, ciclo, produto_id, lote, validade, fabricacao, hu_id);
CREATE INDEX IF NOT EXISTS ix_inv_endereco_item_endereco
  ON public.inventario_endereco_item (tenant_id, inventario_id, endereco_id) WHERE substituido_em IS NULL;

-- Leitura só do próprio tenant; gravação só pelas funções do banco
DO $$
DECLARE t text;
BEGIN
  FOREACH t IN ARRAY ARRAY['inventario_endereco_rodada', 'inventario_contagem_parte', 'inventario_endereco_item'] LOOP
    EXECUTE format('ALTER TABLE public.%I ENABLE ROW LEVEL SECURITY', t);
    EXECUTE format('DROP POLICY IF EXISTS %I ON public.%I', t || '_select_tenant', t);
    EXECUTE format('CREATE POLICY %I ON public.%I FOR SELECT TO authenticated USING (tenant_id = public.get_current_tenant())',
                   t || '_select_tenant', t);
    EXECUTE format('REVOKE ALL ON public.%I FROM PUBLIC, anon, authenticated', t);
    EXECUTE format('GRANT SELECT ON public.%I TO authenticated', t);
    EXECUTE format('GRANT ALL ON public.%I TO service_role', t);
  END LOOP;
END $$;

-- 6. Histórico e idempotência aceitam os eventos novos
ALTER TABLE public.inventario_evento DROP CONSTRAINT IF EXISTS inventario_evento_evento_check;
ALTER TABLE public.inventario_evento ADD CONSTRAINT inventario_evento_evento_check
  CHECK (evento IN ('STATUS_ALTERADO', 'DIVERGENCIA_RESOLVIDA', 'ZERADOS_EM_LOTE',
                    'APURACAO_DECIDIDA', 'ENDERECO_SUPERVISOR', 'CONFIG_ALTERADA'));
ALTER TABLE public.inventario_operacao DROP CONSTRAINT IF EXISTS inventario_operacao_origem_check;
ALTER TABLE public.inventario_operacao ADD CONSTRAINT inventario_operacao_origem_check
  CHECK (origem IN ('registrar_contagem', 'contagem_livre', 'endereco_abrir', 'endereco_fechar'));

-- 7. Transições de status com "Em apuração"
CREATE OR REPLACE FUNCTION public._fn_inventario_transicao_permitida(p_de text, p_para text)
RETURNS boolean LANGUAGE sql IMMUTABLE SET search_path TO 'public' AS $function$
  SELECT p_de = p_para OR (p_de, p_para) IN (
    ('CRIADO', 'GERANDO_TAREFAS'), ('CRIADO', 'EM_CONTAGEM'), ('CRIADO', 'CANCELADO'),
    ('GERANDO_TAREFAS', 'EM_CONTAGEM'), ('GERANDO_TAREFAS', 'CRIADO'), ('GERANDO_TAREFAS', 'CANCELADO'),
    ('EM_CONTAGEM', 'AGUARDANDO_RECONTAGEM'), ('EM_CONTAGEM', 'EM_ANALISE'), ('EM_CONTAGEM', 'FINALIZADO'), ('EM_CONTAGEM', 'CANCELADO'),
    ('EM_CONTAGEM', 'EM_APURACAO'),
    ('AGUARDANDO_RECONTAGEM', 'EM_CONTAGEM'), ('AGUARDANDO_RECONTAGEM', 'EM_ANALISE'), ('AGUARDANDO_RECONTAGEM', 'FINALIZADO'), ('AGUARDANDO_RECONTAGEM', 'CANCELADO'),
    ('AGUARDANDO_RECONTAGEM', 'EM_APURACAO'),
    ('EM_ANALISE', 'EM_CONTAGEM'), ('EM_ANALISE', 'FINALIZADO'), ('EM_ANALISE', 'CANCELADO'),
    ('EM_APURACAO', 'EM_CONTAGEM'), ('EM_APURACAO', 'FINALIZADO'), ('EM_APURACAO', 'CANCELADO'));
$function$;

-- 8. Fechamento: conta "Em apuração" e ignora itens de endereço reaberto
CREATE OR REPLACE FUNCTION public._fn_inventario_fechar(p_tenant_id uuid, p_inventario_id uuid, p_usuario_id uuid)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public' AS $function$
DECLARE v_total integer; v_div integer; v_acur numeric;
BEGIN
  SELECT count(*), count(*) FILTER (WHERE t.quantidade_executada4 IS DISTINCT FROM t.quantidade_requerida)
    INTO v_total, v_div
    FROM public.tarefa t
   WHERE t.id_documento_origem = p_inventario_id AND t.tipo_documento_origem = 'INVENTARIO'
     AND t.tenant_id = p_tenant_id AND t.status = 'CONCLUIDA'
     AND NOT EXISTS (SELECT 1 FROM public.inventario_endereco_item i
                      WHERE i.tarefa_id = t.id AND i.substituido_em IS NOT NULL);
  v_acur := CASE WHEN v_total > 0 THEN round(((v_total - v_div)::numeric / v_total) * 100, 2) ELSE 0 END;

  UPDATE public.inventario
     SET status = 'FINALIZADO', total_itens = v_total, total_divergencias = v_div, acuracidade = v_acur,
         finalizado_em = now(), finalizado_por = p_usuario_id, updated_at = now(), updated_by = p_usuario_id
   WHERE id = p_inventario_id AND tenant_id = p_tenant_id
     AND status IN ('EM_CONTAGEM', 'AGUARDANDO_RECONTAGEM', 'EM_ANALISE', 'EM_APURACAO');
  RETURN jsonb_build_object('fechou', FOUND, 'total_itens', v_total, 'total_divergencias', v_div, 'acuracidade', v_acur);
END $function$;
REVOKE ALL ON FUNCTION public._fn_inventario_fechar(uuid, uuid, uuid) FROM PUBLIC, anon, authenticated;

-- 9. Regra de apuração (pura, testável)
--    acao: FINAL (valor decidido), AGUARDAR (próxima contagem automática) ou
--    DIVERGENTE (supervisor decide). Comparações usam a tolerância.
CREATE OR REPLACE FUNCTION public._fn_inv_end_dentro(p_a numeric, p_b numeric, p_pct numeric, p_un numeric)
RETURNS boolean LANGUAGE sql IMMUTABLE SET search_path TO 'public' AS $function$
  SELECT p_a IS NOT NULL AND p_b IS NOT NULL
     AND (abs(p_a - p_b) <= coalesce(p_un, 0)
          OR (p_b <> 0 AND abs(p_a - p_b) * 100 / abs(p_b) <= coalesce(p_pct, 0)));
$function$;

CREATE OR REPLACE FUNCTION public._fn_inv_end_regra(
  p_modalidade text, p_rodada integer, p_saldo numeric,
  p_c1 numeric, p_c2 numeric, p_c3 numeric, p_pct numeric, p_un numeric,
  OUT acao text, OUT valor_final numeric)
LANGUAGE plpgsql IMMUTABLE SET search_path TO 'public' AS $function$
DECLARE c numeric := CASE p_rodada WHEN 1 THEN p_c1 WHEN 2 THEN p_c2 ELSE p_c3 END;
BEGIN
  IF p_modalidade = 'UNICA' THEN
    acao := 'FINAL'; valor_final := c; RETURN;
  END IF;
  IF p_modalidade = 'SALDO' THEN
    IF public._fn_inv_end_dentro(c, p_saldo, p_pct, p_un)
       OR (p_rodada >= 2 AND public._fn_inv_end_dentro(c, p_c1, p_pct, p_un))
       OR (p_rodada = 3 AND public._fn_inv_end_dentro(c, p_c2, p_pct, p_un)) THEN
      acao := 'FINAL'; valor_final := c;
    ELSE
      acao := 'DIVERGENTE';
    END IF;
    RETURN;
  END IF;
  IF p_rodada = 1 THEN
    acao := 'AGUARDAR';
  ELSIF p_rodada = 2 THEN
    IF public._fn_inv_end_dentro(c, p_c1, p_pct, p_un) THEN acao := 'FINAL'; valor_final := c;
    ELSE acao := 'AGUARDAR'; END IF;
  ELSE
    IF public._fn_inv_end_dentro(c, p_c1, p_pct, p_un) OR public._fn_inv_end_dentro(c, p_c2, p_pct, p_un) THEN
      acao := 'FINAL'; valor_final := c;
    ELSE
      acao := 'DIVERGENTE';
    END IF;
  END IF;
END $function$;

-- 10. Situação dos endereços do inventário (um ou todos)
--     ABERTO > AGUARDANDO_RECONTAGEM > EM_APURACAO > CONCLUIDO
CREATE OR REPLACE FUNCTION public._fn_inv_end_enderecos(p_tenant_id uuid, p_inventario_id uuid, p_endereco_id uuid DEFAULT NULL)
RETURNS TABLE (
  endereco_id uuid, ciclo smallint, situacao text, rodada_aberta_id uuid, operador_aberto_id uuid,
  aberto_em timestamptz, rodada_atual smallint, proxima_rodada smallint, operadores uuid[],
  itens integer, itens_concluidos integer, itens_pendentes integer, itens_divergentes integer,
  ultimo_fechamento timestamptz)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path TO 'public' AS $function$
  WITH r AS (
    SELECT rr.endereco_id, rr.ciclo, rr.rodada, rr.status, rr.id, rr.operador_id, rr.aberto_em, rr.fechado_em
      FROM public.inventario_endereco_rodada rr
     WHERE rr.tenant_id = p_tenant_id AND rr.inventario_id = p_inventario_id
       AND rr.status IN ('ABERTO', 'FECHADO')
       AND (p_endereco_id IS NULL OR rr.endereco_id = p_endereco_id)
  ), ra AS (
    SELECT r.endereco_id, max(r.ciclo) AS ciclo,
           (array_agg(r.id) FILTER (WHERE r.status = 'ABERTO'))[1] AS rodada_aberta_id,
           (array_agg(r.operador_id) FILTER (WHERE r.status = 'ABERTO'))[1] AS operador_aberto_id,
           max(r.aberto_em) FILTER (WHERE r.status = 'ABERTO') AS aberto_em,
           max(r.rodada) AS rodada_atual,
           max(r.rodada) FILTER (WHERE r.status = 'FECHADO') AS ultima_fechada,
           array_agg(DISTINCT r.operador_id) AS operadores,
           max(r.fechado_em) AS ultimo_fechamento
      FROM r GROUP BY r.endereco_id
  ), it AS (
    SELECT i.endereco_id, count(*)::integer AS itens,
           count(*) FILTER (WHERE t.status = 'CONCLUIDA')::integer AS conc,
           count(*) FILTER (WHERE t.status IN ('CRIADA', 'ATRIBUIDA', 'EM_ANDAMENTO', 'PAUSADA'))::integer AS pend,
           count(*) FILTER (WHERE t.status = 'DIVERGENTE')::integer AS div
      FROM public.inventario_endereco_item i
      JOIN public.tarefa t ON t.id = i.tarefa_id
     WHERE i.tenant_id = p_tenant_id AND i.inventario_id = p_inventario_id AND i.substituido_em IS NULL
       AND (p_endereco_id IS NULL OR i.endereco_id = p_endereco_id)
     GROUP BY i.endereco_id
  )
  SELECT ra.endereco_id, ra.ciclo::smallint,
         CASE WHEN ra.rodada_aberta_id IS NOT NULL THEN 'ABERTO'
              WHEN coalesce(it.pend, 0) > 0 THEN 'AGUARDANDO_RECONTAGEM'
              WHEN coalesce(it.div, 0) > 0 THEN 'EM_APURACAO'
              ELSE 'CONCLUIDO' END,
         ra.rodada_aberta_id, ra.operador_aberto_id, ra.aberto_em, ra.rodada_atual::smallint,
         CASE WHEN ra.rodada_aberta_id IS NULL AND coalesce(it.pend, 0) > 0
              THEN (ra.ultima_fechada + 1)::smallint END,
         ra.operadores, coalesce(it.itens, 0), coalesce(it.conc, 0), coalesce(it.pend, 0), coalesce(it.div, 0),
         ra.ultimo_fechamento
    FROM ra LEFT JOIN it ON it.endereco_id = ra.endereco_id;
$function$;

-- 11. Libera o endereço bloqueado quando ele termina neste inventário
CREATE OR REPLACE FUNCTION public._fn_inv_end_liberar(p_tenant_id uuid, p_inventario_id uuid, p_endereco_id uuid)
RETURNS boolean LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public' AS $function$
DECLARE v_sit text;
BEGIN
  SELECT s.situacao INTO v_sit FROM public._fn_inv_end_enderecos(p_tenant_id, p_inventario_id, p_endereco_id) s;
  IF v_sit IS NOT NULL AND v_sit <> 'CONCLUIDO' THEN RETURN false; END IF;
  UPDATE public.endereco
     SET situacao = (CASE WHEN EXISTS (SELECT 1 FROM public.estoque_geral eg
                                        WHERE eg.endereco_id = p_endereco_id AND eg.quantidade_total > 0)
                          THEN 'OCUPADO' ELSE 'LIVRE' END)::enum_situacao_endereco
   WHERE id = p_endereco_id AND tenant_id = p_tenant_id AND situacao = 'BLOQUEADO_INVENTARIO'
     AND NOT EXISTS (SELECT 1 FROM public.inventario_endereco_rodada r
                      WHERE r.endereco_id = p_endereco_id AND r.status = 'ABERTO')
     AND NOT EXISTS (SELECT 1 FROM public.tarefa t2
                      WHERE t2.id_local_origem = p_endereco_id AND t2.tipo_documento_origem = 'INVENTARIO'
                        AND t2.tenant_id = p_tenant_id
                        AND (t2.status IN ('CRIADA', 'ATRIBUIDA', 'EM_ANDAMENTO', 'PAUSADA')
                             OR (t2.status = 'DIVERGENTE' AND t2.id_documento_origem = p_inventario_id)));
  RETURN FOUND;
END $function$;

-- 12. Atribuição da tarefa para o operador da rodada (uma aberta por tarefa)
CREATE OR REPLACE FUNCTION public._fn_inv_end_atribuir(p_tenant_id uuid, p_empresa_id uuid, p_tarefa_id uuid, p_usuario_id uuid)
RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public' AS $function$
BEGIN
  IF EXISTS (SELECT 1 FROM public.tarefa_atribuicao ta
              WHERE ta.tarefa_id = p_tarefa_id AND ta.liberado_em IS NULL AND ta.usuario_id = p_usuario_id) THEN
    RETURN;
  END IF;
  UPDATE public.tarefa_atribuicao
     SET status = 'LIBERADA', liberado_em = now(), liberado_por = p_usuario_id, motivo_liberacao = 'REATRIBUICAO'
   WHERE tarefa_id = p_tarefa_id AND liberado_em IS NULL;
  INSERT INTO public.tarefa_atribuicao (tenant_id, empresa_id, tarefa_id, usuario_id, tipo_convocacao, status)
  VALUES (p_tenant_id, p_empresa_id, p_tarefa_id, p_usuario_id, 'AUTO_CONVOCADO', 'ATRIBUIDA');
END $function$;

-- 13. Valor final de um item: conclui a tarefa e ajusta o estoque (atualização)
CREATE OR REPLACE FUNCTION public._fn_inv_end_finalizar_item(p_tarefa_id uuid, p_valor numeric, p_execucao_id uuid, p_atualiza boolean)
RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public' AS $function$
BEGIN
  UPDATE public.tarefa SET status = 'CONCLUIDA', quantidade_executada4 = p_valor, concluido_em = now()
   WHERE id = p_tarefa_id;
  IF p_atualiza THEN
    PERFORM public.processar_movimento_estoque(p_execucao_id);
  END IF;
END $function$;

-- 14. Fecha uma rodada aberta: grava a contagem de cada item e aplica a regra
CREATE OR REPLACE FUNCTION public._fn_inv_end_fechar_rodada(
  p_tenant_id uuid, p_rodada_id uuid, p_usuario_id uuid, p_origem text, p_motivo text DEFAULT NULL)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public' AS $function$
DECLARE
  v_rod record; v_inv record; v_tipo_tarefa uuid; v_r integer; it record; v_tarefa uuid; v_exec uuid;
  v_c numeric; v_regra record; v_c1 numeric; v_c2 numeric; v_c3 numeric;
  v_final integer := 0; v_aguardar integer := 0; v_div integer := 0; v_ignorados integer := 0; v_itens integer := 0;
  v_sit record; v_res jsonb;
BEGIN
  SELECT * INTO v_rod FROM public.inventario_endereco_rodada
   WHERE id = p_rodada_id AND tenant_id = p_tenant_id FOR UPDATE;
  IF NOT FOUND OR v_rod.status <> 'ABERTO' THEN
    RETURN jsonb_build_object('sucesso', false, 'codigo', 'RODADA_NAO_ABERTA',
      'mensagem', 'Este endereço não está mais aberto para contagem. Atualize a tela.');
  END IF;
  SELECT * INTO v_inv FROM public.inventario WHERE id = v_rod.inventario_id AND tenant_id = p_tenant_id;
  v_r := v_rod.rodada;

  SELECT itt.tipo_tarefa_id INTO v_tipo_tarefa
    FROM public.inventario_tipo_tarefa itt
    JOIN public.tipo_tarefa tt ON tt.id = itt.tipo_tarefa_id AND tt.tenant_id = itt.tenant_id AND tt.ativo
   WHERE itt.tenant_id = p_tenant_id AND itt.tipo_execucao = v_inv.tipo_execucao
   LIMIT 1;
  IF v_tipo_tarefa IS NULL THEN
    RETURN jsonb_build_object('sucesso', false, 'codigo', 'TIPO_TAREFA_NAO_CONFIGURADO',
      'mensagem', 'O tipo de tarefa de inventário não está configurado. Fale com o administrador.');
  END IF;

  FOR it IN
    WITH lidos AS (
      SELECT p.produto_id, p.lote, p.validade, p.fabricacao, p.hu_id
        FROM public.inventario_contagem_parte p
       WHERE p.rodada_id = p_rodada_id AND p.desfeita_em IS NULL
       GROUP BY 1, 2, 3, 4, 5
    ), saldo AS (
      SELECT eg.produto_id, eg.lote, eg.data_validade AS validade, eg.data_fabricacao AS fabricacao, eg.hu_id,
             sum(eg.quantidade_total) AS qtd
        FROM public.estoque_geral eg
       WHERE eg.tenant_id = p_tenant_id AND eg.empresa_id = v_inv.empresa_id AND eg.endereco_id = v_rod.endereco_id
       GROUP BY 1, 2, 3, 4, 5
    ), chaves AS (
      SELECT produto_id, lote, validade, fabricacao, hu_id FROM lidos
      UNION
      SELECT produto_id, lote, validade, fabricacao, hu_id FROM saldo WHERE v_r = 1 AND qtd > 0
    )
    SELECT c.*, coalesce(s.qtd, 0) AS saldo
      FROM chaves c
      LEFT JOIN saldo s USING (produto_id, lote, validade, fabricacao, hu_id)
     WHERE NOT EXISTS (SELECT 1 FROM public.inventario_endereco_item i
                        WHERE i.inventario_id = v_rod.inventario_id AND i.endereco_id = v_rod.endereco_id
                          AND i.ciclo = v_rod.ciclo AND i.produto_id = c.produto_id AND i.lote = c.lote
                          AND i.validade = c.validade AND i.fabricacao = c.fabricacao AND i.hu_id = c.hu_id)
  LOOP
    INSERT INTO public.tarefa (
      tenant_id, empresa_id, armazem_id, tipo_documento_origem, tipo_tarefa_id, id_local_origem, produto_id,
      quantidade_requerida, id_documento_origem, ordem_tarefa, contagem_inventario, status, criado_em, criado_por,
      quantidade_executada, quantidade_executada2)
    VALUES (
      p_tenant_id, v_inv.empresa_id, v_inv.armazem_id, 'INVENTARIO', v_tipo_tarefa, v_rod.endereco_id, it.produto_id,
      it.saldo, v_rod.inventario_id, 0, v_r, (CASE WHEN v_r = 1 THEN 'ATRIBUIDA' ELSE 'EM_ANDAMENTO' END)::enum_status_tarefa,
      now(), v_rod.operador_id,
      0, CASE WHEN v_r = 3 THEN 0 END)
    RETURNING id INTO v_tarefa;
    INSERT INTO public.inventario_endereco_item (
      tenant_id, inventario_id, endereco_id, ciclo, produto_id, lote, validade, fabricacao, hu_id,
      tarefa_id, saldo_sistema, criado_rodada)
    VALUES (p_tenant_id, v_rod.inventario_id, v_rod.endereco_id, v_rod.ciclo, it.produto_id, it.lote, it.validade,
            it.fabricacao, it.hu_id, v_tarefa, it.saldo, v_r);
  END LOOP;

  SELECT count(*) INTO v_ignorados
    FROM (SELECT DISTINCT p.produto_id, p.lote, p.validade, p.fabricacao, p.hu_id
            FROM public.inventario_contagem_parte p
           WHERE p.rodada_id = p_rodada_id AND p.desfeita_em IS NULL) l
    JOIN public.inventario_endereco_item i
      ON i.inventario_id = v_rod.inventario_id AND i.endereco_id = v_rod.endereco_id AND i.ciclo = v_rod.ciclo
     AND i.produto_id = l.produto_id AND i.lote = l.lote AND i.validade = l.validade
     AND i.fabricacao = l.fabricacao AND i.hu_id = l.hu_id AND i.substituido_em IS NULL
    JOIN public.tarefa t ON t.id = i.tarefa_id
   WHERE NOT (t.status IN ('CRIADA', 'ATRIBUIDA', 'EM_ANDAMENTO', 'PAUSADA') AND coalesce(t.contagem_inventario, 1) = v_r);

  FOR it IN
    SELECT i.*, t.quantidade_executada AS q1, t.quantidade_executada2 AS q2,
           coalesce((SELECT sum(p.quantidade) FROM public.inventario_contagem_parte p
                      WHERE p.rodada_id = p_rodada_id AND p.desfeita_em IS NULL
                        AND p.produto_id = i.produto_id AND p.lote = i.lote AND p.validade = i.validade
                        AND p.fabricacao = i.fabricacao AND p.hu_id = i.hu_id), 0) AS contado
      FROM public.inventario_endereco_item i
      JOIN public.tarefa t ON t.id = i.tarefa_id
     WHERE i.inventario_id = v_rod.inventario_id AND i.endereco_id = v_rod.endereco_id
       AND i.ciclo = v_rod.ciclo AND i.substituido_em IS NULL
       AND t.status IN ('CRIADA', 'ATRIBUIDA', 'EM_ANDAMENTO', 'PAUSADA')
       AND coalesce(t.contagem_inventario, 1) = v_r
     ORDER BY i.criado_em, i.id
     FOR UPDATE OF t
  LOOP
    v_itens := v_itens + 1;
    v_c := it.contado;
    PERFORM public._fn_inv_end_atribuir(p_tenant_id, v_inv.empresa_id, it.tarefa_id, v_rod.operador_id);

    INSERT INTO public.tarefa_execucao (
      tenant_id, tarefa_id, usuario_id, status, atribuido_em, iniciado_em, concluido_em,
      quantidade_executada, endereco_origem_id, lote, validade, fabricacao, hu, contagem)
    VALUES (
      p_tenant_id, it.tarefa_id, v_rod.operador_id, 'CONCLUIDA', v_rod.aberto_em, v_rod.aberto_em, now(),
      v_c, v_rod.endereco_id, nullif(it.lote, ''), nullif(it.validade, DATE '1900-01-01'),
      nullif(it.fabricacao, DATE '1900-01-01'), nullif(it.hu_id, '00000000-0000-0000-0000-000000000000'::uuid), v_r)
    RETURNING id INTO v_exec;

    v_c1 := CASE WHEN v_r = 1 THEN v_c ELSE coalesce(it.q1, 0) END;
    v_c2 := CASE WHEN v_r = 2 THEN v_c WHEN v_r = 3 THEN coalesce(it.q2, 0) END;
    v_c3 := CASE WHEN v_r = 3 THEN v_c END;
    UPDATE public.tarefa
       SET quantidade_executada = v_c1, quantidade_executada2 = v_c2, quantidade_executada3 = v_c3
     WHERE id = it.tarefa_id;

    SELECT * INTO v_regra FROM public._fn_inv_end_regra(v_inv.modalidade_apuracao, v_r, it.saldo_sistema,
                                                          v_c1, v_c2, v_c3, v_inv.tolerancia_pct, v_inv.tolerancia_unidades);
    IF v_regra.acao = 'FINAL' THEN
      PERFORM public._fn_inv_end_finalizar_item(it.tarefa_id, v_regra.valor_final, v_exec, v_inv.tipo_execucao = 'ATUALIZACAO');
      v_final := v_final + 1;
    ELSIF v_regra.acao = 'AGUARDAR' AND v_r < 3 THEN
      UPDATE public.tarefa SET status = 'EM_ANDAMENTO', contagem_inventario = v_r + 1 WHERE id = it.tarefa_id;
      v_aguardar := v_aguardar + 1;
    ELSE
      UPDATE public.tarefa SET status = 'DIVERGENTE', quantidade_executada4 = v_c WHERE id = it.tarefa_id;
      v_div := v_div + 1;
    END IF;
  END LOOP;

  v_res := jsonb_build_object('itens', v_itens, 'finalizados', v_final, 'aguardando_recontagem', v_aguardar,
                              'divergentes', v_div, 'lidos_em_item_decidido', v_ignorados,
                              'partes', (SELECT count(*) FROM public.inventario_contagem_parte p
                                          WHERE p.rodada_id = p_rodada_id AND p.desfeita_em IS NULL));
  UPDATE public.inventario_endereco_rodada
     SET status = 'FECHADO', fechado_em = now(), fechado_por = p_usuario_id, fechamento_origem = p_origem,
         motivo = nullif(btrim(coalesce(p_motivo, '')), ''), resultado = v_res
   WHERE id = p_rodada_id;

  SELECT * INTO v_sit FROM public._fn_inv_end_enderecos(p_tenant_id, v_rod.inventario_id, v_rod.endereco_id);
  IF v_sit.situacao = 'CONCLUIDO' THEN
    PERFORM public._fn_inv_end_liberar(p_tenant_id, v_rod.inventario_id, v_rod.endereco_id);
  END IF;

  RETURN jsonb_build_object('sucesso', true, 'codigo', 'ENDERECO_FECHADO',
    'situacao', v_sit.situacao, 'proxima_rodada', v_sit.proxima_rodada, 'rodada', v_r, 'resumo', v_res);
END $function$;

-- 15. Descarta uma rodada aberta (as partes ficam no histórico)
CREATE OR REPLACE FUNCTION public._fn_inv_end_descartar_rodada(p_tenant_id uuid, p_rodada_id uuid, p_usuario_id uuid, p_motivo text)
RETURNS boolean LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public' AS $function$
DECLARE v_rod record;
BEGIN
  UPDATE public.inventario_endereco_rodada
     SET status = 'DESCARTADO', fechado_em = now(), fechado_por = p_usuario_id, fechamento_origem = 'SUPERVISOR',
         motivo = nullif(btrim(coalesce(p_motivo, '')), '')
   WHERE id = p_rodada_id AND tenant_id = p_tenant_id AND status = 'ABERTO'
   RETURNING * INTO v_rod;
  IF NOT FOUND THEN RETURN false; END IF;
  PERFORM public._fn_inv_end_liberar(p_tenant_id, v_rod.inventario_id, v_rod.endereco_id);
  RETURN true;
END $function$;

-- 16. Aceita a última contagem de um item divergente (valor final = última contagem)
CREATE OR REPLACE FUNCTION public._fn_inv_end_aceitar_item(p_tenant_id uuid, p_tarefa_id uuid, p_usuario_id uuid)
RETURNS numeric LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public' AS $function$
DECLARE v_t record; v_i record; v_inv record; v_exec uuid; v_valor numeric;
BEGIN
  SELECT * INTO v_t FROM public.tarefa WHERE id = p_tarefa_id AND tenant_id = p_tenant_id AND status = 'DIVERGENTE' FOR UPDATE;
  IF NOT FOUND THEN RETURN NULL; END IF;
  SELECT * INTO v_i FROM public.inventario_endereco_item WHERE tarefa_id = p_tarefa_id;
  SELECT * INTO v_inv FROM public.inventario WHERE id = v_t.id_documento_origem;
  v_valor := coalesce(v_t.quantidade_executada4, v_t.quantidade_executada3, v_t.quantidade_executada2, v_t.quantidade_executada, 0);
  INSERT INTO public.tarefa_execucao (
    tenant_id, tarefa_id, usuario_id, status, atribuido_em, iniciado_em, concluido_em,
    quantidade_executada, endereco_origem_id, lote, validade, fabricacao, hu, contagem)
  VALUES (
    p_tenant_id, p_tarefa_id, p_usuario_id, 'CONCLUIDA', now(), now(), now(), v_valor, v_t.id_local_origem,
    nullif(v_i.lote, ''), nullif(v_i.validade, DATE '1900-01-01'), nullif(v_i.fabricacao, DATE '1900-01-01'),
    nullif(v_i.hu_id, '00000000-0000-0000-0000-000000000000'::uuid), 4)
  RETURNING id INTO v_exec;
  PERFORM public._fn_inv_end_finalizar_item(p_tarefa_id, v_valor, v_exec, v_inv.tipo_execucao = 'ATUALIZACAO');
  RETURN v_valor;
END $function$;

DO $$
DECLARE f text;
BEGIN
  FOREACH f IN ARRAY ARRAY[
    'public._fn_inv_end_dentro(numeric,numeric,numeric,numeric)',
    'public._fn_inv_end_regra(text,integer,numeric,numeric,numeric,numeric,numeric,numeric)',
    'public._fn_inv_end_enderecos(uuid,uuid,uuid)',
    'public._fn_inv_end_liberar(uuid,uuid,uuid)',
    'public._fn_inv_end_atribuir(uuid,uuid,uuid,uuid)',
    'public._fn_inv_end_finalizar_item(uuid,numeric,uuid,boolean)',
    'public._fn_inv_end_fechar_rodada(uuid,uuid,uuid,text,text)',
    'public._fn_inv_end_descartar_rodada(uuid,uuid,uuid,text)',
    'public._fn_inv_end_aceitar_item(uuid,uuid,uuid)'] LOOP
    EXECUTE format('REVOKE ALL ON FUNCTION %s FROM PUBLIC, anon, authenticated', f);
  END LOOP;
END $$;
