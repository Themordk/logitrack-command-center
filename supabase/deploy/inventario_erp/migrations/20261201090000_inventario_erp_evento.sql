-- =====================================================================
-- 2026-12-01 · Inventário → ERP (1/2) · evento inventario.finalizado
--
-- Quando um inventário de ATUALIZAÇÃO, por endereço, do tipo produto, grupo, subgrupo ou
-- rotativo (os que contam o produto por inteiro no armazém) chega a FINALIZADO:
--   1. o banco grava a foto do que vai para o ERP em inventario_erp_item (uma linha por
--      produto: saldo antes, contado, ajuste, saldo no WMS ao finalizar, detalhe por tipo de
--      estoque e lote, se foi contado por inteiro e, se não, o motivo);
--   2. emite o evento inventario.finalizado no motor de Retorno ao ERP (só se a empresa tem
--      fluxo ativo para ele; nunca bloqueia a finalização);
--   3. o status de integração do inventário (inventario_integracao) é recalculado a cada
--      execução, e cada produto enviado com sucesso fica marcado: o reenvio manda só os que
--      ainda não foram confirmados.
-- Os números saem da apuração (quantidade final da tarefa e o ajuste feito no estoque pela
-- própria tarefa), não do extrato. Produto contado pela metade (endereço com saldo sem
-- contagem, pendência, ajuste não aplicado) ou sem código do ERP não vai: fica em
-- nao_enviados com o motivo.
-- Reversão: supabase/deploy/inventario_erp/99_reversao.sql
-- =====================================================================

-- ---------- 0. entidade nova nas listas fechadas do motor ----------
DO $$
DECLARE t text;
BEGIN
  FOREACH t IN ARRAY ARRAY['retorno_evento_catalogo', 'retorno_evento', 'retorno_execucao'] LOOP
    EXECUTE format('ALTER TABLE integracao.%I DROP CONSTRAINT IF EXISTS %I', t, t || '_entidade_check');
    EXECUTE format('ALTER TABLE integracao.%I ADD CONSTRAINT %I CHECK (entidade = ANY (ARRAY[%L, %L, %L, %L, %L]))',
                   t, t || '_entidade_check', 'documento_entrada', 'documento_saida', 'movimentacao_interna',
                   'cadastro_importacao', 'inventario');
  END LOOP;
END $$;

-- ---------- 1. catálogo ----------
INSERT INTO integracao.retorno_evento_catalogo (codigo, entidade, origem_tabela, status_origem, nome, descricao, ordem, ativo) VALUES
 ('inventario.finalizado', 'inventario', 'inventario', 'FINALIZADO',
  'Inventário · Finalizado',
  'O supervisor finalizou um inventário de atualização por produto, grupo, subgrupo ou rotativo. itens[] traz, por produto contado por inteiro, saldo_antes, contado, ajuste (contado − saldo antes), movimento (ENTRADA, SAIDA ou SEM_DIFERENCA), saldo_wms_ao_finalizar e por_local (tipo de estoque e lote). Use chave para o ERP não aplicar o mesmo ajuste duas vezes. nao_enviados[] lista o que ficou de fora e o motivo. Quantidades na unidade base do produto.',
  500, true)
ON CONFLICT (codigo) DO UPDATE SET nome = EXCLUDED.nome, descricao = EXCLUDED.descricao, ordem = EXCLUDED.ordem,
  entidade = EXCLUDED.entidade, origem_tabela = EXCLUDED.origem_tabela, status_origem = EXCLUDED.status_origem, ativo = true;

-- ---------- 2. tabelas ----------
CREATE TABLE IF NOT EXISTS public.inventario_integracao (
  inventario_id   uuid PRIMARY KEY REFERENCES public.inventario(id) ON DELETE CASCADE,
  tenant_id       uuid NOT NULL REFERENCES public.tenant(id),
  empresa_id      uuid NOT NULL,
  status          text NOT NULL DEFAULT 'nao_enviado'
                  CHECK (status IN ('nao_enviado', 'pendente', 'integrado', 'erro', 'ignorado')),
  mensagem        text,
  foto_em         timestamptz NOT NULL DEFAULT now(),
  atualizado_em   timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS ix_inventario_integracao_tenant ON public.inventario_integracao (tenant_id, empresa_id, status);

CREATE TABLE IF NOT EXISTS public.inventario_erp_item (
  id                      uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id               uuid NOT NULL REFERENCES public.tenant(id),
  empresa_id              uuid NOT NULL,
  inventario_id           uuid NOT NULL REFERENCES public.inventario(id) ON DELETE CASCADE,
  produto_id              uuid NOT NULL REFERENCES public.produto(id),
  sku                     text,
  codigo_erp              text,
  descricao               text,
  saldo_antes             numeric NOT NULL DEFAULT 0,
  contado                 numeric NOT NULL DEFAULT 0,
  ajuste                  numeric NOT NULL DEFAULT 0,
  saldo_wms_ao_finalizar  numeric NOT NULL DEFAULT 0,
  enderecos               integer NOT NULL DEFAULT 0,
  por_local               jsonb NOT NULL DEFAULT '[]'::jsonb,
  integro                 boolean NOT NULL,
  motivo                  text,
  motivo_detalhe          jsonb,
  envio_status            text NOT NULL DEFAULT 'pendente'
                          CHECK (envio_status IN ('pendente', 'enviado', 'erro', 'nao_enviar')),
  envio_mensagem          text,
  enviado_em              timestamptz,
  execucao_id             uuid,
  criado_em               timestamptz NOT NULL DEFAULT now(),
  UNIQUE (inventario_id, produto_id)
);
CREATE INDEX IF NOT EXISTS ix_inventario_erp_item_tenant ON public.inventario_erp_item (tenant_id);
CREATE INDEX IF NOT EXISTS ix_inventario_erp_item_produto ON public.inventario_erp_item (produto_id);

ALTER TABLE public.inventario_integracao ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.inventario_erp_item ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS inventario_integracao_tenant_select ON public.inventario_integracao;
CREATE POLICY inventario_integracao_tenant_select ON public.inventario_integracao
  FOR SELECT TO authenticated USING (tenant_id = (SELECT public.get_current_tenant()));
DROP POLICY IF EXISTS inventario_erp_item_tenant_select ON public.inventario_erp_item;
CREATE POLICY inventario_erp_item_tenant_select ON public.inventario_erp_item
  FOR SELECT TO authenticated USING (tenant_id = (SELECT public.get_current_tenant()));
REVOKE ALL ON public.inventario_integracao, public.inventario_erp_item FROM anon;
REVOKE INSERT, UPDATE, DELETE, TRUNCATE ON public.inventario_integracao, public.inventario_erp_item FROM authenticated;
GRANT SELECT ON public.inventario_integracao, public.inventario_erp_item TO authenticated;
COMMENT ON TABLE public.inventario_erp_item IS
  'Inventário → ERP: foto por produto gravada ao finalizar (_fn_inventario_erp_montar). Só o banco grava; envio_status marca o que o ERP já confirmou.';
COMMENT ON TABLE public.inventario_integracao IS
  'Inventário → ERP: status de integração do inventário (recalculado a cada execução do motor de retorno).';

-- ---------- 3. regras ----------
-- Contam o produto por inteiro e mexem no estoque: produto, grupo, subgrupo e rotativo, de atualização, por endereço
CREATE OR REPLACE FUNCTION public._fn_inventario_erp_elegivel(p_inventario_id uuid)
RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path TO 'public' AS $function$
  SELECT coalesce((
    SELECT i.modalidade_apuracao IS NOT NULL AND i.tipo_execucao = 'ATUALIZACAO'
       AND i.tipo_inventario::text IN ('PRODUTO', 'GRUPO_PRODUTO', 'SUBGRUPO_PRODUTO', 'ROTATIVO')
      FROM public.inventario i WHERE i.id = p_inventario_id), false);
$function$;

-- Cálculo (só leitura): uma linha por produto contado ou do escopo com saldo no armazém
CREATE OR REPLACE FUNCTION public._fn_inventario_erp_calcular(p_inventario_id uuid)
RETURNS TABLE (produto_id uuid, sku text, codigo_erp text, descricao text, saldo_antes numeric, contado numeric,
               ajuste numeric, saldo_wms_ao_finalizar numeric, enderecos integer, por_local jsonb,
               integro boolean, motivo text, motivo_detalhe jsonb)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path TO 'public' AS $function$
  WITH inv AS (
    SELECT i.* FROM public.inventario i WHERE i.id = p_inventario_id
  ),
  it AS (
    -- itens vigentes da apuração: quantidade final da tarefa e o ajuste que ela fez no estoque
    -- lote vazio e validade 1900-01-01 são os "sem lote/sem validade" do estoque
    SELECT ii.produto_id, ii.endereco_id, nullif(btrim(ii.lote), '') AS lote,
           nullif(ii.validade, DATE '1900-01-01') AS validade, e.tipo_estoque_id,
           t.status::text AS tarefa_status, coalesce(t.quantidade_executada4, 0) AS contado,
           (SELECT sum(CASE WHEN em.endereco_destino_id IS NOT NULL THEN em.quantidade ELSE -em.quantidade END)
              FROM public.tarefa_execucao te
              JOIN public.estoque_movimento em ON em.tarefa_execucao_id = te.id AND em.tipo_documento_origem = 'INVENTARIO'
             WHERE te.tarefa_id = ii.tarefa_id) AS ajuste
      FROM inv
      JOIN public.inventario_endereco_item ii ON ii.inventario_id = inv.id AND ii.substituido_em IS NULL
      JOIN public.endereco e ON e.id = ii.endereco_id
      LEFT JOIN public.tarefa t ON t.id = ii.tarefa_id
  ),
  saldo AS (
    -- saldo de hoje no armazém dos produtos contados ou do escopo
    SELECT eg.produto_id, eg.endereco_id, eg.quantidade_total
      FROM inv
      JOIN public.estoque_geral eg ON eg.tenant_id = inv.tenant_id AND eg.empresa_id = inv.empresa_id AND eg.quantidade_total > 0
      JOIN public.endereco e ON e.id = eg.endereco_id AND e.armazem_id = inv.armazem_id
     WHERE eg.produto_id IN (SELECT it.produto_id FROM it)
        OR public._fn_inv_produto_no_escopo(inv.id, eg.produto_id)
  ),
  prods AS (
    SELECT produto_id FROM it UNION SELECT produto_id FROM saldo
  ),
  agg AS (
    SELECT it.produto_id,
           bool_and(it.tarefa_status = 'CONCLUIDA') AS concluido,
           bool_and(it.ajuste IS NOT NULL) AS ajustado,
           sum(it.contado) AS contado, sum(coalesce(it.ajuste, 0)) AS ajuste,
           count(DISTINCT it.endereco_id)::integer AS enderecos
      FROM it GROUP BY it.produto_id
  ),
  local AS (
    SELECT x.produto_id,
           jsonb_agg(jsonb_build_object(
             'tipo_estoque', CASE WHEN x.tipo_estoque_id IS NULL THEN NULL
                                  ELSE jsonb_build_object('codigo_erp', te.codigo_erp, 'sigla', te.sigla, 'descricao', te.descricao) END,
             'lote', x.lote, 'validade', x.validade,
             'saldo_antes', x.contado - x.ajuste, 'contado', x.contado, 'ajuste', x.ajuste,
             'enderecos', x.enderecos) ORDER BY te.sigla NULLS FIRST, x.lote NULLS FIRST) AS por_local
      FROM (
        SELECT it.produto_id, it.tipo_estoque_id, it.lote, min(it.validade) AS validade,
               sum(it.contado) AS contado, sum(coalesce(it.ajuste, 0)) AS ajuste,
               jsonb_agg(DISTINCT public._fn_inv_end_rotulo(it.endereco_id)) AS enderecos
          FROM it GROUP BY it.produto_id, it.tipo_estoque_id, it.lote
      ) x
      LEFT JOIN public.tipo_estoque te ON te.id = x.tipo_estoque_id
     GROUP BY x.produto_id
  ),
  faltas AS (
    -- endereços com saldo do produto que ninguém contou neste inventário
    SELECT s.produto_id, jsonb_agg(DISTINCT public._fn_inv_end_rotulo(s.endereco_id)) AS enderecos
      FROM saldo s
     WHERE NOT EXISTS (SELECT 1 FROM it WHERE it.produto_id = s.produto_id AND it.endereco_id = s.endereco_id)
     GROUP BY s.produto_id
  )
  SELECT p.id, p.sku, nullif(btrim(p.codigo_erp), ''), p.descricao,
         coalesce(a.contado, 0) - coalesce(a.ajuste, 0), coalesce(a.contado, 0), coalesce(a.ajuste, 0),
         coalesce((SELECT sum(s.quantidade_total) FROM saldo s WHERE s.produto_id = p.id), 0),
         coalesce(a.enderecos, 0), coalesce(l.por_local, '[]'::jsonb),
         (a.produto_id IS NOT NULL AND a.concluido AND a.ajustado AND f.produto_id IS NULL
          AND nullif(btrim(p.codigo_erp), '') IS NOT NULL),
         CASE WHEN a.produto_id IS NULL THEN 'NAO_CONTADO'
              WHEN NOT a.concluido THEN 'PENDENCIA_NA_APURACAO'
              WHEN NOT a.ajustado THEN 'AJUSTE_NAO_APLICADO'
              WHEN f.produto_id IS NOT NULL THEN 'ENDERECO_SEM_CONTAGEM'
              WHEN nullif(btrim(p.codigo_erp), '') IS NULL THEN 'PRODUTO_SEM_CODIGO_ERP' END,
         CASE WHEN f.produto_id IS NOT NULL THEN jsonb_build_object('enderecos', f.enderecos) END
    FROM prods
    JOIN public.produto p ON p.id = prods.produto_id
    LEFT JOIN agg a ON a.produto_id = p.id
    LEFT JOIN local l ON l.produto_id = p.id
    LEFT JOIN faltas f ON f.produto_id = p.id;
$function$;

CREATE OR REPLACE FUNCTION public._fn_inventario_erp_motivo_texto(p_motivo text)
RETURNS text LANGUAGE sql IMMUTABLE SET search_path TO 'public' AS $function$
  SELECT CASE p_motivo
    WHEN 'NAO_CONTADO' THEN 'Produto do inventário com saldo no armazém que não foi contado.'
    WHEN 'PENDENCIA_NA_APURACAO' THEN 'Ficou pendência na apuração (recontagem ou diferença sem decisão).'
    WHEN 'AJUSTE_NAO_APLICADO' THEN 'A contagem não ajustou o estoque do WMS.'
    WHEN 'ENDERECO_SEM_CONTAGEM' THEN 'Há endereço com saldo do produto que não foi contado.'
    WHEN 'PRODUTO_SEM_CODIGO_ERP' THEN 'O produto não tem código do ERP no cadastro.'
    ELSE p_motivo END;
$function$;

-- Foto do envio: gravada uma vez, ao finalizar (ou no primeiro envio de um inventário antigo)
CREATE OR REPLACE FUNCTION public._fn_inventario_erp_montar(p_inventario_id uuid)
RETURNS integer LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public' AS $function$
DECLARE v_inv record; v_n integer;
BEGIN
  SELECT * INTO v_inv FROM public.inventario WHERE id = p_inventario_id;
  IF NOT FOUND OR v_inv.status <> 'FINALIZADO' OR NOT public._fn_inventario_erp_elegivel(p_inventario_id) THEN
    RETURN 0;
  END IF;
  PERFORM pg_advisory_xact_lock(hashtextextended('inventario_erp:' || p_inventario_id::text, 0));
  IF EXISTS (SELECT 1 FROM public.inventario_integracao WHERE inventario_id = p_inventario_id) THEN
    RETURN 0;
  END IF;
  INSERT INTO public.inventario_erp_item (tenant_id, empresa_id, inventario_id, produto_id, sku, codigo_erp, descricao,
    saldo_antes, contado, ajuste, saldo_wms_ao_finalizar, enderecos, por_local, integro, motivo, motivo_detalhe, envio_status)
  SELECT v_inv.tenant_id, v_inv.empresa_id, p_inventario_id, c.produto_id, c.sku, c.codigo_erp, c.descricao,
         c.saldo_antes, c.contado, c.ajuste, c.saldo_wms_ao_finalizar, c.enderecos, c.por_local, c.integro, c.motivo,
         c.motivo_detalhe, CASE WHEN c.integro THEN 'pendente' ELSE 'nao_enviar' END
    FROM public._fn_inventario_erp_calcular(p_inventario_id) c;
  GET DIAGNOSTICS v_n = ROW_COUNT;
  INSERT INTO public.inventario_integracao (inventario_id, tenant_id, empresa_id)
  VALUES (p_inventario_id, v_inv.tenant_id, v_inv.empresa_id);
  RETURN v_n;
END $function$;

-- ---------- 4. contexto ----------
CREATE OR REPLACE FUNCTION integracao.fn_retorno_contexto_inventario(p_id uuid)
RETURNS jsonb LANGUAGE sql STABLE SECURITY DEFINER SET search_path TO 'public', 'integracao' AS $function$
  WITH inv AS (SELECT i.* FROM public.inventario i WHERE i.id = p_id),
  foto AS (
    -- a foto gravada; sem ela (inventário antigo, teste no editor) o cálculo de agora
    SELECT f.produto_id, f.sku, f.codigo_erp, f.descricao, f.saldo_antes, f.contado, f.ajuste, f.saldo_wms_ao_finalizar,
           f.enderecos, f.por_local, f.integro, f.motivo, f.motivo_detalhe, f.envio_status
      FROM public.inventario_erp_item f WHERE f.inventario_id = p_id
    UNION ALL
    SELECT c.produto_id, c.sku, c.codigo_erp, c.descricao, c.saldo_antes, c.contado, c.ajuste, c.saldo_wms_ao_finalizar,
           c.enderecos, c.por_local, c.integro, c.motivo, c.motivo_detalhe,
           CASE WHEN c.integro THEN 'pendente' ELSE 'nao_enviar' END
      FROM public._fn_inventario_erp_calcular(p_id) c
     WHERE NOT EXISTS (SELECT 1 FROM public.inventario_integracao g WHERE g.inventario_id = p_id)
  ),
  fmt AS (SELECT 'YYYY-MM-DD"T"HH24:MI:SS"-03:00"'::text AS f)
  SELECT jsonb_build_object(
    'inventario', jsonb_build_object(
      'id', inv.id,
      'numero', inv.numero_inventario::text,
      'descricao', inv.descricao,
      'tipo', inv.tipo_inventario,
      'escopo', public._fn_inv_escopo_json(inv.id) - 'por_endereco',
      'execucao', inv.tipo_execucao,
      'modalidade', inv.modalidade_apuracao,
      'armazem', (SELECT jsonb_build_object('id', a.id, 'descricao', a.descricao, 'codigo_erp', a.codigo_erp)
                    FROM public.armazem a WHERE a.id = inv.armazem_id),
      'criado_em', to_char(inv.criado_em AT TIME ZONE 'America/Fortaleza', (SELECT f FROM fmt)),
      'contagem_encerrada_em', to_char(inv.contagem_encerrada_em AT TIME ZONE 'America/Fortaleza', (SELECT f FROM fmt)),
      'finalizado_em', to_char(inv.finalizado_em AT TIME ZONE 'America/Fortaleza', (SELECT f FROM fmt)),
      'finalizado_por', (SELECT jsonb_build_object('id', u.id, 'login', u.login, 'nome', u.nome)
                           FROM public.usuario u WHERE u.id = inv.finalizado_por),
      'totais', jsonb_build_object(
        'produtos', (SELECT count(*) FROM foto WHERE foto.integro),
        'a_enviar', (SELECT count(*) FROM foto WHERE foto.integro AND foto.envio_status IN ('pendente', 'erro')),
        'ja_enviados', (SELECT count(*) FROM foto WHERE foto.envio_status = 'enviado'),
        'com_ajuste', (SELECT count(*) FROM foto WHERE foto.integro AND foto.ajuste <> 0),
        'entradas', (SELECT coalesce(sum(foto.ajuste), 0) FROM foto WHERE foto.integro AND foto.ajuste > 0),
        'saidas', (SELECT coalesce(sum(-foto.ajuste), 0) FROM foto WHERE foto.integro AND foto.ajuste < 0),
        'nao_enviados', (SELECT count(*) FROM foto WHERE NOT foto.integro))),
    'itens', coalesce((
      SELECT jsonb_agg(jsonb_build_object(
               'chave', 'INV' || inv.numero_inventario || '-' || coalesce(foto.codigo_erp, foto.sku),
               'produto', jsonb_build_object('id', foto.produto_id, 'sku', foto.sku, 'codigo_erp', foto.codigo_erp,
                                             'descricao', foto.descricao),
               'saldo_antes', foto.saldo_antes, 'contado', foto.contado, 'ajuste', foto.ajuste,
               'quantidade_ajuste', abs(foto.ajuste),
               'movimento', CASE WHEN foto.ajuste > 0 THEN 'ENTRADA' WHEN foto.ajuste < 0 THEN 'SAIDA' ELSE 'SEM_DIFERENCA' END,
               'saldo_wms_ao_finalizar', foto.saldo_wms_ao_finalizar,
               'enderecos', foto.enderecos,
               'por_local', foto.por_local) ORDER BY foto.sku)
        FROM foto WHERE foto.integro AND foto.envio_status IN ('pendente', 'erro')), '[]'::jsonb),
    'nao_enviados', coalesce((
      SELECT jsonb_agg(jsonb_build_object(
               'produto', jsonb_build_object('id', foto.produto_id, 'sku', foto.sku, 'codigo_erp', foto.codigo_erp,
                                             'descricao', foto.descricao),
               'motivo', foto.motivo, 'motivo_texto', public._fn_inventario_erp_motivo_texto(foto.motivo),
               'enderecos_sem_contagem', foto.motivo_detalhe->'enderecos') ORDER BY foto.sku)
        FROM foto WHERE NOT foto.integro), '[]'::jsonb))
    FROM inv;
$function$;

-- ---------- 5. emissão (no commit) ----------
CREATE OR REPLACE FUNCTION integracao.fn_retorno_inventario_emitir(p_id uuid, p_evento text DEFAULT 'inventario.finalizado')
RETURNS uuid LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public', 'integracao' AS $function$
DECLARE
  i           public.inventario;
  v_ctx       jsonb;
  v_evento_id uuid;
  v_gat       jsonb;
  v_ok        boolean;
  f           record;
BEGIN
  SELECT * INTO i FROM public.inventario WHERE id = p_id;
  IF NOT FOUND THEN RETURN NULL; END IF;
  IF NOT EXISTS (SELECT 1 FROM retorno_fluxo rf
                 WHERE rf.tenant_id = i.tenant_id AND rf.empresa_id = i.empresa_id AND rf.evento = p_evento
                   AND rf.ativo AND rf.versao_publicada IS NOT NULL) THEN
    RETURN NULL;
  END IF;
  BEGIN
    v_ctx := fn_retorno_contexto('inventario', p_id, p_evento, NULL);

    INSERT INTO retorno_evento (tenant_id, empresa_id, evento, entidade, documento_id, movimento_id, contexto, status, erro, disparado_por)
    VALUES (i.tenant_id, i.empresa_id, p_evento, 'inventario', p_id, NULL, v_ctx,
            CASE WHEN v_ctx IS NULL THEN 'erro_contexto' ELSE 'roteado' END,
            CASE WHEN v_ctx IS NULL THEN 'Inventário não encontrado ao montar o contexto' END,
            auth.uid())
    RETURNING id INTO v_evento_id;
    IF v_ctx IS NULL THEN RETURN v_evento_id; END IF;

    FOR f IN SELECT * FROM retorno_fluxo rf
             WHERE rf.tenant_id = i.tenant_id AND rf.empresa_id = i.empresa_id AND rf.evento = p_evento
               AND rf.ativo AND rf.versao_publicada IS NOT NULL
    LOOP
      v_gat := fn_retorno_no_gatilho(f.definicao_publicada);
      v_ok  := fn_retorno_avaliar_filtros(v_ctx, v_gat #> '{config,filtros}', v_gat #>> '{config,combinador}');
      INSERT INTO retorno_execucao (tenant_id, empresa_id, fluxo_id, fluxo_versao, evento_id, evento, entidade,
                                    documento_id, documento_numero, chave_ordenacao, modo, status, proximo_no,
                                    finalizado_em, erro, disparado_por)
      VALUES (i.tenant_id, i.empresa_id, f.id, f.versao_publicada, v_evento_id, p_evento, 'inventario',
              p_id, i.numero_inventario::text, f.id || ':inventario:' || p_id, 'automatico',
              CASE WHEN NOT v_ok THEN 'filtrado' WHEN f.modo_ativacao = 'agrupado' THEN 'agrupando' ELSE 'pendente' END,
              v_gat->>'id', CASE WHEN NOT v_ok THEN now() END,
              CASE WHEN NOT v_ok THEN 'Barrado pelos filtros do gatilho' END, 'evento')
      ON CONFLICT (evento_id, fluxo_id) WHERE evento_id IS NOT NULL DO NOTHING;
    END LOOP;
    RETURN v_evento_id;
  EXCEPTION WHEN OTHERS THEN
    BEGIN
      INSERT INTO retorno_evento (tenant_id, empresa_id, evento, entidade, documento_id, status, erro, disparado_por)
      VALUES (i.tenant_id, i.empresa_id, p_evento, 'inventario', p_id, 'erro_contexto',
              left(SQLSTATE || ': ' || SQLERRM, 1000), auth.uid());
    EXCEPTION WHEN OTHERS THEN
      RAISE WARNING '[retorno] falha ao registrar % (%): %', p_evento, p_id, SQLERRM;
    END;
    RETURN NULL;
  END;
END;
$function$;

CREATE OR REPLACE FUNCTION integracao.trg_retorno_inventario()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public', 'integracao' AS $function$
BEGIN
  IF NOT public._fn_inventario_erp_elegivel(NEW.id) THEN RETURN NULL; END IF;
  BEGIN
    PERFORM public._fn_inventario_erp_montar(NEW.id);
    PERFORM integracao.fn_retorno_inventario_emitir(NEW.id);
  EXCEPTION WHEN OTHERS THEN
    RAISE WARNING '[retorno] inventário %: %', NEW.id, SQLERRM;
  END;
  RETURN NULL;
END;
$function$;

DROP TRIGGER IF EXISTS trg_zz_retorno_inventario ON public.inventario;
CREATE CONSTRAINT TRIGGER trg_zz_retorno_inventario AFTER UPDATE OF status ON public.inventario
  DEFERRABLE INITIALLY DEFERRED FOR EACH ROW
  WHEN (NEW.status = 'FINALIZADO' AND OLD.status IS DISTINCT FROM NEW.status)
  EXECUTE FUNCTION integracao.trg_retorno_inventario();

-- ---------- 6. status de integração e itens confirmados ----------
CREATE OR REPLACE FUNCTION integracao._fn_inventario_integracao_recalcular(p_id uuid)
RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public', 'integracao' AS $function$
DECLARE v_status text; v_msg text;
BEGIN
  PERFORM public._fn_inventario_erp_montar(p_id);   -- inventário antigo enviado à mão: grava a foto agora
  WITH ult AS (
    SELECT DISTINCT ON (e.fluxo_id)
           e.status,
           coalesce(l.integracao_resultado, e.integracao_resultado) AS res,
           coalesce(l.integracao_mensagem, e.integracao_mensagem, e.erro) AS msg
      FROM integracao.retorno_execucao e
      LEFT JOIN integracao.retorno_execucao l ON l.id = e.lote_execucao_id
     WHERE e.entidade = 'inventario' AND e.documento_id = p_id
       AND e.modo NOT IN ('teste', 'simulacao') AND e.status <> 'descartado'   -- substituída por um envio manual
     ORDER BY e.fluxo_id, e.created_at DESC
  )
  SELECT CASE
           WHEN count(*) = 0 THEN 'nao_enviado'
           WHEN bool_or(status = 'erro' OR (status = 'sucesso' AND res = 'erro')) THEN 'erro'
           WHEN bool_or(status IN ('pendente', 'executando', 'aguardando_retry', 'agrupando', 'agrupado')) THEN 'pendente'
           WHEN bool_or(status = 'sucesso' AND coalesce(res, 'integrado') = 'integrado') THEN 'integrado'
           ELSE 'ignorado' END,
         max(msg) FILTER (WHERE status = 'erro' OR res = 'erro')
    INTO v_status, v_msg
    FROM ult;
  UPDATE public.inventario_integracao
     SET status = v_status, mensagem = left(v_msg, 1000), atualizado_em = now()
   WHERE inventario_id = p_id
     AND (status IS DISTINCT FROM v_status OR mensagem IS DISTINCT FROM left(v_msg, 1000));
END;
$function$;

-- Cada execução que termina marca os produtos que ela levou (itens[] do contexto dela)
CREATE OR REPLACE FUNCTION integracao._fn_inventario_marcar_itens(p_execucao_id uuid)
RETURNS integer LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public', 'integracao' AS $function$
DECLARE e integracao.retorno_execucao; v_ctx jsonb; v_res text; v_msg text; v_n integer := 0;
BEGIN
  SELECT * INTO e FROM integracao.retorno_execucao WHERE id = p_execucao_id;
  IF NOT FOUND OR e.entidade <> 'inventario' OR e.modo IN ('teste', 'simulacao', 'lote')
     OR e.status NOT IN ('sucesso', 'erro') THEN
    RETURN 0;
  END IF;
  v_ctx := coalesce(e.contexto, (SELECT ev.contexto FROM integracao.retorno_evento ev WHERE ev.id = e.evento_id));
  SELECT coalesce(l.integracao_resultado, e.integracao_resultado), coalesce(l.integracao_mensagem, e.integracao_mensagem, e.erro)
    INTO v_res, v_msg
    FROM (SELECT 1) x LEFT JOIN integracao.retorno_execucao l ON l.id = e.lote_execucao_id;

  IF e.status = 'sucesso' AND coalesce(v_res, 'integrado') = 'integrado' THEN
    UPDATE public.inventario_erp_item f
       SET envio_status = 'enviado', envio_mensagem = NULL, enviado_em = now(), execucao_id = e.id
     WHERE f.inventario_id = e.documento_id AND f.envio_status IN ('pendente', 'erro')
       AND f.produto_id IN (SELECT (x #>> '{produto,id}')::uuid FROM jsonb_array_elements(coalesce(v_ctx->'itens', '[]'::jsonb)) x);
    GET DIAGNOSTICS v_n = ROW_COUNT;
  ELSIF e.status = 'erro' OR v_res = 'erro' THEN
    UPDATE public.inventario_erp_item f
       SET envio_status = 'erro', envio_mensagem = left(v_msg, 1000), execucao_id = e.id
     WHERE f.inventario_id = e.documento_id AND f.envio_status IN ('pendente', 'erro')
       AND f.produto_id IN (SELECT (x #>> '{produto,id}')::uuid FROM jsonb_array_elements(coalesce(v_ctx->'itens', '[]'::jsonb)) x);
    GET DIAGNOSTICS v_n = ROW_COUNT;
  END IF;
  RETURN v_n;
END;
$function$;

CREATE OR REPLACE FUNCTION integracao.trg_retorno_execucao_inventario()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public', 'integracao' AS $function$
BEGIN
  BEGIN
    PERFORM integracao._fn_inventario_integracao_recalcular(NEW.documento_id);
    PERFORM integracao._fn_inventario_marcar_itens(NEW.id);
  EXCEPTION WHEN OTHERS THEN
    RAISE WARNING '[retorno] status do inventário % não recalculado: % %', NEW.documento_id, SQLSTATE, SQLERRM;
  END;
  RETURN NULL;
END;
$function$;

DROP TRIGGER IF EXISTS trg_zz_retorno_execucao_inventario ON integracao.retorno_execucao;
CREATE CONSTRAINT TRIGGER trg_zz_retorno_execucao_inventario AFTER INSERT OR UPDATE OF status ON integracao.retorno_execucao
  DEFERRABLE INITIALLY DEFERRED FOR EACH ROW
  WHEN (NEW.entidade = 'inventario' AND NEW.documento_id IS NOT NULL AND NEW.modo <> ALL (ARRAY['teste', 'simulacao', 'lote']))
  EXECUTE FUNCTION integracao.trg_retorno_execucao_inventario();

-- ---------- 7. leitura na tela ----------
CREATE OR REPLACE FUNCTION public.rpc_inventario_integracao(p_inventario_id uuid)
RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path TO 'public' AS $function$
DECLARE v_tenant uuid := public.get_current_tenant(); v_usuario uuid; v_inv record; v_int record;
BEGIN
  SELECT u.id INTO v_usuario FROM public.usuario u WHERE u.auth_user_id = auth.uid() AND u.tenant_id = v_tenant AND u.ativo;
  IF v_usuario IS NULL OR NOT public.fn_usuario_tem_permissao(v_usuario, 'web.atividades.inventario', 'READ') THEN
    RETURN jsonb_build_object('sucesso', false, 'codigo', 'SEM_PERMISSAO', 'mensagem', 'Você não tem acesso ao inventário.');
  END IF;
  SELECT * INTO v_inv FROM public.inventario WHERE id = p_inventario_id AND tenant_id = v_tenant;
  IF NOT FOUND THEN
    RETURN jsonb_build_object('sucesso', false, 'codigo', 'INVENTARIO_NAO_ENCONTRADO', 'mensagem', 'Inventário não encontrado.');
  END IF;
  SELECT * INTO v_int FROM public.inventario_integracao WHERE inventario_id = p_inventario_id;
  RETURN jsonb_build_object('sucesso', true, 'dados', jsonb_build_object(
    'elegivel', public._fn_inventario_erp_elegivel(p_inventario_id),
    'finalizado', v_inv.status = 'FINALIZADO',
    'status', coalesce(v_int.status, 'nao_enviado'),
    'mensagem', v_int.mensagem,
    'atualizado_em', v_int.atualizado_em,
    'foto_em', v_int.foto_em,
    'fluxos_ativos', (SELECT count(*) FROM integracao.retorno_fluxo rf
                       WHERE rf.tenant_id = v_tenant AND rf.empresa_id = v_inv.empresa_id
                         AND rf.evento = 'inventario.finalizado' AND rf.ativo AND rf.versao_publicada IS NOT NULL),
    'totais', jsonb_build_object(
      'enviados', (SELECT count(*) FROM public.inventario_erp_item WHERE inventario_id = p_inventario_id AND envio_status = 'enviado'),
      'a_enviar', (SELECT count(*) FROM public.inventario_erp_item WHERE inventario_id = p_inventario_id AND envio_status IN ('pendente', 'erro')),
      'com_erro', (SELECT count(*) FROM public.inventario_erp_item WHERE inventario_id = p_inventario_id AND envio_status = 'erro'),
      'nao_enviados', (SELECT count(*) FROM public.inventario_erp_item WHERE inventario_id = p_inventario_id AND envio_status = 'nao_enviar')),
    'itens', coalesce((SELECT jsonb_agg(jsonb_build_object(
               'produto_id', f.produto_id, 'sku', f.sku, 'codigo_erp', f.codigo_erp, 'descricao', f.descricao,
               'saldo_antes', f.saldo_antes, 'contado', f.contado, 'ajuste', f.ajuste,
               'envio_status', f.envio_status, 'envio_mensagem', f.envio_mensagem, 'enviado_em', f.enviado_em,
               'motivo', f.motivo, 'motivo_texto', public._fn_inventario_erp_motivo_texto(f.motivo),
               'enderecos_sem_contagem', f.motivo_detalhe->'enderecos')
             ORDER BY (f.envio_status = 'nao_enviar') DESC, (f.envio_status = 'erro') DESC, f.sku)
             FROM public.inventario_erp_item f WHERE f.inventario_id = p_inventario_id), '[]'::jsonb)));
END $function$;

-- ---------- 8. lista de inventários com o status de integração ----------
CREATE OR REPLACE VIEW public.vw_inventario_lista WITH (security_invoker = true) AS
 SELECT i.id,
    i.tenant_id,
    i.empresa_id,
    i.armazem_id,
    i.numero_inventario,
    i.tipo_inventario,
    i.descricao,
    i.status,
    i.criado_em,
    i.criado_por,
    i.total_itens,
    i.total_divergencias,
    i.acuracidade,
    i.origem,
    i.tipo_execucao,
    i.observacao,
    u.login AS criado_por_nome,
        CASE
            WHEN i.status = ANY (ARRAY['CRIADO'::enum_status_inventario, 'GERANDO_TAREFAS'::enum_status_inventario, 'EM_CONTAGEM'::enum_status_inventario, 'AGUARDANDO_RECONTAGEM'::enum_status_inventario, 'EM_ANALISE'::enum_status_inventario, 'EM_APURACAO'::enum_status_inventario]) THEN floor(EXTRACT(epoch FROM now() - COALESCE(i.iniciado_em, i.criado_em)) / 86400::numeric)::integer
            ELSE NULL::integer
        END AS dias_aberto,
    COALESCE(cfg.prazo, 7) AS prazo_alerta_dias,
    (i.status = ANY (ARRAY['CRIADO'::enum_status_inventario, 'GERANDO_TAREFAS'::enum_status_inventario, 'EM_CONTAGEM'::enum_status_inventario, 'AGUARDANDO_RECONTAGEM'::enum_status_inventario, 'EM_ANALISE'::enum_status_inventario, 'EM_APURACAO'::enum_status_inventario])) AND (now() - COALESCE(i.iniciado_em, i.criado_em)) > make_interval(days => COALESCE(cfg.prazo, 7)) AS prazo_excedido,
    i.modalidade_apuracao,
    ig.status AS integracao_status
   FROM inventario i
     LEFT JOIN usuario u ON u.id = i.criado_por
     LEFT JOIN LATERAL ( SELECT ac.inventario_prazo_alerta_dias AS prazo
           FROM armazem_config ac
          WHERE ac.armazem_id = i.armazem_id AND ac.tenant_id = i.tenant_id
          ORDER BY ac.ativo DESC, ac.updated_at DESC NULLS LAST
         LIMIT 1) cfg ON true
     LEFT JOIN inventario_integracao ig ON ig.inventario_id = i.id
  WHERE i.tenant_id = get_current_tenant();

-- ---------- 9. permissões das funções ----------
DO $$
DECLARE f text;
BEGIN
  FOREACH f IN ARRAY ARRAY[
    'public._fn_inventario_erp_elegivel(uuid)', 'public._fn_inventario_erp_calcular(uuid)',
    'public._fn_inventario_erp_motivo_texto(text)', 'public._fn_inventario_erp_montar(uuid)',
    'integracao.fn_retorno_contexto_inventario(uuid)', 'integracao.fn_retorno_inventario_emitir(uuid,text)',
    'integracao.trg_retorno_inventario()', 'integracao._fn_inventario_integracao_recalcular(uuid)',
    'integracao._fn_inventario_marcar_itens(uuid)', 'integracao.trg_retorno_execucao_inventario()'] LOOP
    EXECUTE format('REVOKE ALL ON FUNCTION %s FROM PUBLIC, anon, authenticated', f);
  END LOOP;
END $$;
REVOKE ALL ON FUNCTION public.rpc_inventario_integracao(uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.rpc_inventario_integracao(uuid) TO authenticated;
