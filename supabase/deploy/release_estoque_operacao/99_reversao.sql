-- Release estoque-operacao · reversão única (uma transação). Volta o banco ao estado da foto (00_foto_pre_deploy.sql).
-- Ordem: pacotes do mais novo para o mais antigo, depois remove as funções criadas pela release e restaura da foto
-- o corpo e as permissões de cada função de produção. Antes, volte o front para o deploy anterior na Vercel.
-- Perde: registros novos (HU armazenada pelo fluxo novo, tarefas de abastecimento com HU, contagens por endereço,
-- integração do inventário, sugestões gravadas). Ajustes de estoque já feitos ficam.
-- Não volta: valores novos de enum (Postgres não remove) e eventos novos já gravados em hu_evento (trava NOT VALID).

BEGIN;

-- 1 · quantidade_inteira
DROP TRIGGER IF EXISTS trg_tarefa_execucao_000_quantidade_inteira ON public.tarefa_execucao;
DROP FUNCTION IF EXISTS public.tg_tarefa_execucao_quantidade_inteira();
DROP FUNCTION IF EXISTS public._fn_produto_aceita_fracao(uuid);

-- 2 · abastecimento_hu (de abastecimento_hu/99_reversao.sql, sem BEGIN/COMMIT)
-- Reversão do abastecimento com HU. Rodar só com o abastecimento novo parado (sem tarefa aberta nem HU no staging).
-- Antes: confira que não há HU no staging e que nenhuma reserva está ativa:
--   SELECT count(*) FROM public.abast_tarefa WHERE etapa IN ('AGUARDANDO_DESCIDA','PRONTA','AGUARDANDO_DEVOLUCAO');  -- precisa ser 0
--   SELECT count(*) FROM public.abast_reserva WHERE ativa;                                                          -- precisa ser 0
-- Não volta: o valor REATIVO de enum_tipo_abastecimento (Postgres não remove valor de enum; fica sem uso)
-- e fn_gerar_abastecimento_old (cópia antiga sem uso por nenhuma tela).


DROP TRIGGER IF EXISTS trg_tarefa_abastecimento_status ON public.tarefa;
DROP TRIGGER IF EXISTS trg_armazem_config_abast_validar ON public.armazem_config;

-- RPCs novas
DROP FUNCTION IF EXISTS public.rpc_abastecimento_simular(uuid, text, uuid[], uuid[]);
DROP FUNCTION IF EXISTS public.rpc_abastecimento_gerar(uuid, text, uuid[], uuid, uuid, text, jsonb);
DROP FUNCTION IF EXISTS public.rpc_abastecimento_fila(uuid, text, text, integer, integer);
DROP FUNCTION IF EXISTS public.rpc_abastecimento_painel(uuid, text[], text, date, date, integer, integer);
DROP FUNCTION IF EXISTS public.rpc_abastecimento_detalhe(uuid);
DROP FUNCTION IF EXISTS public.rpc_abastecimento_cancelar_tarefa(uuid);
DROP FUNCTION IF EXISTS public.rpc_coletor_abast_listar(uuid, text);
DROP FUNCTION IF EXISTS public.rpc_coletor_abast_assumir(uuid);
DROP FUNCTION IF EXISTS public.rpc_coletor_abast_sair(uuid);
DROP FUNCTION IF EXISTS public.rpc_coletor_abast_conferir_origem(uuid, text);
DROP FUNCTION IF EXISTS public.rpc_coletor_abast_descer(uuid, text, text, uuid);
DROP FUNCTION IF EXISTS public.rpc_coletor_abast_entregar(uuid, text, numeric, uuid);
DROP FUNCTION IF EXISTS public.rpc_coletor_abast_devolver_opcoes(uuid, text);
DROP FUNCTION IF EXISTS public.rpc_coletor_abast_devolver(uuid, text, text, uuid);

-- Funções que existiam antes: voltam ao corpo anterior
DROP FUNCTION IF EXISTS public.rpc_abastecimento_cancelar(uuid, text);
CREATE OR REPLACE FUNCTION public.rpc_abastecimento_cancelar(p_abastecimento_id uuid)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public'
AS $function$
DECLARE
  v_tenant uuid := public.get_current_tenant();
  v_status text;
BEGIN
  IF v_tenant IS NULL THEN
    RAISE EXCEPTION USING ERRCODE = 'P0001', MESSAGE = jsonb_build_object('codigo', 'SESSAO_SEM_TENANT', 'mensagem', 'Sessão sem empresa válida. Entre novamente.')::text;
  END IF;
  PERFORM public._fn_exigir_acao('rpc_abastecimento_cancelar',
    ARRAY['web.atividades.abastecimento.cancelar:EXECUTE'], 'cancelar o abastecimento');
  SELECT status::text INTO v_status FROM abastecimento WHERE id = p_abastecimento_id AND tenant_id = v_tenant FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION USING ERRCODE = 'P0001', MESSAGE = jsonb_build_object('codigo', 'ABASTECIMENTO_NAO_ENCONTRADO', 'mensagem', 'Abastecimento não encontrado.')::text;
  END IF;
  IF v_status <> 'GERADO' THEN
    RAISE EXCEPTION USING ERRCODE = 'P0001', MESSAGE = jsonb_build_object('codigo', 'ABASTECIMENTO_STATUS_INVALIDO',
      'mensagem', 'Só abastecimentos com status Gerado podem ser cancelados.')::text;
  END IF;
  UPDATE abastecimento SET status = 'CANCELADO' WHERE id = p_abastecimento_id AND tenant_id = v_tenant;
  RETURN jsonb_build_object('sucesso', true);
END;
$function$;
GRANT EXECUTE ON FUNCTION public.rpc_abastecimento_cancelar(uuid) TO authenticated;

CREATE OR REPLACE FUNCTION public.rpc_validar_endereco_picking(p_tenant_id uuid, p_armazem_id uuid, p_produto_id uuid, p_endereco_id uuid,
  p_lote text DEFAULT NULL::text, p_validade date DEFAULT NULL::date, p_quantidade numeric DEFAULT 1)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER
AS $function$
DECLARE
  v_regra RECORD; v_endereco RECORD; v_produto RECORD; v_saldo RECORD; v_picking_outro RECORD;
  v_erros jsonb := '[]'::jsonb; v_valido boolean := true;
BEGIN
  PERFORM public.assert_tenant_access(p_tenant_id);
  IF p_tenant_id IS NULL OR p_armazem_id IS NULL OR p_produto_id IS NULL OR p_endereco_id IS NULL THEN
    RETURN jsonb_build_object('valido', false,
      'erros', '["Parâmetros obrigatórios não informados (tenant_id, armazem_id, produto_id, endereco_id)"]'::jsonb);
  END IF;
  SELECT p.tipo_controle::text AS tipo_controle, p.usa_picking, p.sku, p.descricao INTO v_produto
    FROM public.produto p WHERE p.id = p_produto_id AND p.tenant_id = p_tenant_id;
  IF NOT FOUND THEN RETURN jsonb_build_object('valido', false, 'erros', '["Produto não encontrado"]'::jsonb); END IF;
  SELECT e.tipo_endereco::text, e.situacao::text, e.ativo, e.descricao, e.capacidade_unidades INTO v_endereco
    FROM public.endereco e WHERE e.id = p_endereco_id AND e.tenant_id = p_tenant_id;
  IF NOT FOUND THEN RETURN jsonb_build_object('valido', false, 'erros', '["Endereço não encontrado"]'::jsonb); END IF;
  SELECT * INTO v_regra FROM public.regra_armazenagem ra WHERE ra.tenant_id = p_tenant_id AND ra.armazem_id = p_armazem_id AND ra.ativo = true;
  IF NOT FOUND THEN
    v_regra.permite_mistura_sku := false; v_regra.permite_mistura_lote := false;
    v_regra.permite_mistura_validade := false; v_regra.tolerancia_validade_dias := 0;
  END IF;
  SELECT COALESCE(SUM(eg.quantidade_total), 0) AS saldo_total,
         COUNT(DISTINCT eg.produto_id) FILTER (WHERE eg.quantidade_total > 0) AS qtd_skus,
         BOOL_OR(eg.produto_id != p_produto_id AND eg.quantidade_total > 0) AS tem_outro_sku,
         COUNT(DISTINCT eg.lote) FILTER (WHERE eg.lote IS NOT NULL AND eg.lote != '' AND eg.quantidade_total > 0) AS qtd_lotes,
         MIN(eg.data_validade) FILTER (WHERE eg.data_validade IS NOT NULL AND eg.data_validade != '1900-01-01' AND eg.quantidade_total > 0) AS menor_validade
    INTO v_saldo FROM public.estoque_geral eg WHERE eg.tenant_id = p_tenant_id AND eg.endereco_id = p_endereco_id;
  IF v_endereco.tipo_endereco != 'PICKING' THEN v_valido := false; v_erros := v_erros || '"Este endereço não é do tipo PICKING"'::jsonb; END IF;
  IF NOT v_endereco.ativo THEN v_valido := false; v_erros := v_erros || '"Endereço inativo"'::jsonb; END IF;
  IF v_endereco.situacao IN ('BLOQUEADO', 'BLOQUEADO_INVENTARIO') THEN
    v_valido := false; v_erros := v_erros || to_jsonb('Endereço bloqueado (situação: ' || v_endereco.situacao || ')');
  END IF;
  IF NOT v_regra.permite_mistura_sku AND COALESCE(v_saldo.tem_outro_sku, false) THEN
    v_valido := false; v_erros := v_erros || '"Este endereço não permite mistura de produtos diferentes (outro SKU já presente)"'::jsonb;
  END IF;
  IF v_produto.tipo_controle IN ('LOTE', 'VALIDADE', 'SERIE') AND NOT v_regra.permite_mistura_lote AND p_lote IS NOT NULL
     AND COALESCE(v_saldo.qtd_lotes, 0) > 0 AND COALESCE(v_saldo.saldo_total, 0) > 0 THEN
    IF EXISTS (SELECT 1 FROM public.estoque_geral eg WHERE eg.tenant_id = p_tenant_id AND eg.endereco_id = p_endereco_id
                AND eg.produto_id = p_produto_id AND eg.lote != p_lote AND eg.lote IS NOT NULL AND eg.lote != '' AND eg.quantidade_total > 0) THEN
      v_valido := false; v_erros := v_erros || '"Este endereço não permite mistura de lotes diferentes do mesmo produto"'::jsonb;
    END IF;
  END IF;
  IF v_produto.tipo_controle = 'VALIDADE' AND NOT v_regra.permite_mistura_validade AND p_validade IS NOT NULL
     AND v_saldo.menor_validade IS NOT NULL AND COALESCE(v_saldo.saldo_total, 0) > 0 THEN
    IF v_regra.tolerancia_validade_dias > 0 THEN
      IF ABS(p_validade - v_saldo.menor_validade) > v_regra.tolerancia_validade_dias THEN
        v_valido := false;
        v_erros := v_erros || to_jsonb('Diferença de validade (' || ABS(p_validade - v_saldo.menor_validade) ||
          ' dias) excede a tolerância configurada (' || v_regra.tolerancia_validade_dias || ' dias)');
      END IF;
    ELSE
      IF p_validade != v_saldo.menor_validade THEN
        v_valido := false; v_erros := v_erros || '"Endereço não permite validades diferentes (tolerância = 0 dias)"'::jsonb;
      END IF;
    END IF;
  END IF;
  IF NOT v_regra.permite_mistura_sku THEN
    SELECT pp.produto_id, pr.sku, pr.descricao INTO v_picking_outro
      FROM public.picking_produto pp INNER JOIN public.produto pr ON pr.id = pp.produto_id
     WHERE pp.tenant_id = p_tenant_id AND pp.armazem_id = p_armazem_id AND pp.endereco_id = p_endereco_id
       AND pp.produto_id != p_produto_id AND pp.ativo = true LIMIT 1;
    IF FOUND THEN
      v_valido := false;
      v_erros := v_erros || to_jsonb('Endereço mapeado para o produto ' || v_picking_outro.sku || ' - ' || v_picking_outro.descricao ||
        '. Mistura de SKU não permitida neste armazém.');
    END IF;
  END IF;
  IF v_endereco.capacidade_unidades IS NOT NULL THEN
    IF (COALESCE(v_saldo.saldo_total, 0) + p_quantidade) > v_endereco.capacidade_unidades THEN
      v_valido := false;
      v_erros := v_erros || to_jsonb('Capacidade insuficiente (disponível: ' ||
        (v_endereco.capacidade_unidades - COALESCE(v_saldo.saldo_total, 0))::text || ', necessário: ' || p_quantidade::text || ')');
    END IF;
  END IF;
  RETURN jsonb_build_object('valido', v_valido, 'erros', v_erros,
    'endereco', jsonb_build_object('descricao', v_endereco.descricao, 'tipo_endereco', v_endereco.tipo_endereco,
      'situacao', v_endereco.situacao, 'saldo_atual', COALESCE(v_saldo.saldo_total, 0), 'capacidade', v_endereco.capacidade_unidades));
END;
$function$;

-- fn_gerar_abastecimento, rpc_coletor_abastecimento_confirmar_coleta, rpc_coletor_abastecimento_confirmar_entrega e
-- rpc_separacao_solicitar_abastecimento: restaurar os corpos de produção guardados antes da release
-- (supabase/deploy/abastecimento_hu/00_snapshot_producao.sql, gerado no dia do deploy pela consulta do README).
-- (corpos de produção: restaurados da foto no passo final)

-- Remendos em funções da armazenagem e da lista antiga
DO $$
DECLARE v_def text;
BEGIN
  v_def := pg_get_functiondef('public._fn_armz_pulmao_candidatos(uuid,uuid,uuid,uuid,uuid)'::regprocedure);
  EXECUTE replace(v_def, $x$WHEN public._fn_endereco_eh_staging(e.id) THEN 'ENDERECO_STAGING'
              WHEN e.tipo_endereco::text <> 'PULMAO' THEN 'ENDERECO_NAO_PULMAO'$x$,
    $x$WHEN e.tipo_endereco::text <> 'PULMAO' THEN 'ENDERECO_NAO_PULMAO'$x$);
  v_def := pg_get_functiondef('public._fn_armz_pulmao_avaliar(uuid,uuid,uuid,uuid)'::regprocedure);
  EXECUTE replace(v_def, $x$WHEN 'ENDERECO_STAGING' THEN format('O endereço %s é o staging do abastecimento e não guarda HU.', c.descricao)
      WHEN 'ENDERECO_NAO_PULMAO' THEN$x$, $x$WHEN 'ENDERECO_NAO_PULMAO' THEN$x$);
  v_def := pg_get_functiondef('public.rpc_coletor_abastecimento_listar_tarefas(uuid,uuid)'::regprocedure);
  EXECUTE replace(v_def, $x$
      AND NOT EXISTS (SELECT 1 FROM abast_tarefa x WHERE x.tarefa_id = t.id AND x.etapa <> 'PRONTA')$x$, '');
  v_def := pg_get_functiondef('public.fn_provisionar_tenant_completo(uuid)'::regprocedure);
  v_def := replace(v_def, E'\n  PERFORM public.fn_seed_tipos_tarefa_abastecimento(p_tenant_id); -- abastecimento com HU', '');
  v_def := replace(v_def, E'\n  PERFORM public.fn_seed_permissoes_abastecimento(p_tenant_id); -- abastecimento com HU', '');
  EXECUTE v_def;
END $$;

-- Funções internas novas
DO $$
DECLARE r record;
BEGIN
  FOR r IN SELECT p.oid::regprocedure AS fn FROM pg_proc p
            WHERE p.pronamespace = 'public'::regnamespace
              AND (p.proname LIKE '\_fn\_abast\_%' OR p.proname IN ('_fn_endereco_eh_staging', '_fn_picking_aceita',
                   'tg_armazem_config_abast_validar', 'tg_tarefa_abastecimento_status',
                   'fn_seed_permissoes_abastecimento', 'fn_seed_tipos_tarefa_abastecimento')) LOOP
    EXECUTE format('DROP FUNCTION %s', r.fn);
  END LOOP;
END $$;

-- Eventos da HU: volta a lista anterior (eventos já gravados com os nomes novos precisam ser apagados antes)
ALTER TABLE public.hu_evento DROP CONSTRAINT IF EXISTS hu_evento_evento_check;
ALTER TABLE public.hu_evento ADD CONSTRAINT hu_evento_evento_check CHECK (evento = ANY (ARRAY[
  'CRIADA', 'EDITADA', 'ITEM_ADICIONADO', 'ITEM_REMOVIDO', 'FECHADA', 'REABERTA', 'ARMAZENADA', 'MOVIDA', 'DESMONTADA',
  'EXPEDIDA', 'DESCARTADA', 'IMPRESSA', 'VERIFICADA', 'DIVIDIDA', 'JUNTADA', 'ACIMA_DO_PALLET']::text[])) NOT VALID;

-- Tabelas, colunas, tipos de tarefa e permissões
DROP TABLE IF EXISTS public.abast_operacao;
DROP TABLE IF EXISTS public.abast_reserva;
DROP TABLE IF EXISTS public.abast_tarefa;
ALTER TABLE public.abastecimento DROP COLUMN IF EXISTS origem_tarefa_id;
DROP INDEX IF EXISTS public.ix_armazem_config_staging;
ALTER TABLE public.armazem_config DROP CONSTRAINT IF EXISTS ck_armazem_config_abast_modo,
  DROP CONSTRAINT IF EXISTS ck_armazem_config_abast_valores,
  DROP COLUMN IF EXISTS abast_modo, DROP COLUMN IF EXISTS endereco_staging_id, DROP COLUMN IF EXISTS abast_prazo_staging_min,
  DROP COLUMN IF EXISTS abast_nivel_sem_empilhadeira, DROP COLUMN IF EXISTS abast_tolerancia_hu_pct;
DELETE FROM public.lms_captura_config WHERE tipo_codigo IN ('ABAST-DESC', 'ABAST-DEV');
UPDATE public.tipo_tarefa SET ativo = false WHERE codigo IN ('ABAST-DESC', 'ABAST-DEV');  -- tarefas já gravadas apontam para eles
DELETE FROM public.perfil_permissao WHERE permissao_id IN (
  SELECT p.id FROM public.permissao p JOIN public.modulo m ON m.id = p.modulo_id WHERE m.codigo LIKE 'coletor.abastecimento%');
DELETE FROM public.permissao WHERE modulo_id IN (SELECT id FROM public.modulo WHERE codigo LIKE 'coletor.abastecimento%');
DELETE FROM public.modulo WHERE codigo LIKE 'coletor.abastecimento%';



-- 3 · armz_leituras_rpc (de armz_leituras_rpc/99_reversao.sql, sem BEGIN/COMMIT)
-- Reversão de armz_leituras_rpc (11/12/2026). Rodar o arquivo inteiro.
-- O destino volta à versão do QA anterior (vários pickings 10/12 + HU 09/12), sem eans/movimento/documentos.
-- O valor RECOMENDACAO_DESTINO do tipo enum_tipo_sugestao_armazenagem fica (Postgres não remove valor de enum);
-- registros gravados por rpc_coletor_armz_registrar_sugestao continuam na tabela.

DROP FUNCTION IF EXISTS public.rpc_coletor_armz_registrar_sugestao(uuid, uuid, uuid, uuid, text, numeric, text, uuid);
DROP FUNCTION IF EXISTS public.rpc_coletor_armz_documento_cancelado(uuid);
DROP FUNCTION IF EXISTS public.rpc_coletor_armz_ler_endereco(text, uuid, text, uuid);
DROP FUNCTION IF EXISTS public._fn_armz_coletor_recusa_contexto(jsonb);

DROP INDEX IF EXISTS public.ux_log_sugestao_operacao;
ALTER TABLE public.log_sugestao_armazenagem DROP COLUMN IF EXISTS operacao_id, DROP COLUMN IF EXISTS tarefa_id;

CREATE OR REPLACE FUNCTION public.rpc_coletor_armazenagem_destino(p_tenant_id uuid, p_empresa_id uuid, p_armazem_id uuid, p_produto_id uuid, p_tarefa_id uuid DEFAULT NULL::uuid, p_quantidade numeric DEFAULT NULL::numeric)
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
DECLARE
  v_produto     record;
  v_requerida   numeric;
  v_executada   numeric;
  v_restante    numeric;
  v_em_hu       numeric := 0;
  v_mei         uuid;
  v_pul_id      uuid;
  v_pul_end     text;
  v_pul_motivo  text;
  v_qtd         numeric;
  v_pickings    jsonb;
  v_nao_mapeados jsonb;
  v_tem_picking boolean;
  v_m_id        uuid;
  v_m_desc      text;
  v_m_cabe      numeric;
  v_m_status    text;
  v_pulmao_sld  numeric;
  v_pulmao_end  integer;
  v_pulmao_disp integer;
  v_tem_pulmao  boolean;
  v_permite_outro boolean;
  v_qtd_sem_dest numeric := 0;
  v_qtd_outro   numeric := 0;
  v_destino     text;
  v_motivo      text;
  v_qtd_picking numeric := 0;
  v_qtd_pulmao  numeric := 0;
BEGIN
  PERFORM public.assert_tenant_access(p_tenant_id);
  IF p_tenant_id IS NULL OR p_empresa_id IS NULL OR p_armazem_id IS NULL OR p_produto_id IS NULL THEN
    RETURN jsonb_build_object('sucesso', false, 'codigo', 'PARAMETRO_OBRIGATORIO',
      'mensagem', 'Informe tenant, empresa, armazém e produto.');
  END IF;

  SELECT p.id, p.sku, p.descricao, COALESCE(p.usa_picking, false) AS usa_picking,
         COALESCE(p.varios_pickings, false) AS varios_pickings, COALESCE(p.fator_caixa, 1) AS fator_caixa
    INTO v_produto
  FROM produto p
  WHERE p.id = p_produto_id AND p.tenant_id = p_tenant_id;

  IF NOT FOUND THEN
    RETURN jsonb_build_object('sucesso', false, 'codigo', 'PRODUTO_NAO_ENCONTRADO',
      'mensagem', 'Produto não encontrado.');
  END IF;

  v_permite_outro := v_produto.usa_picking AND v_produto.varios_pickings;

  IF p_tarefa_id IS NOT NULL THEN
    SELECT t.quantidade_requerida,
           COALESCE(t.quantidade_executada, 0),
           GREATEST(t.quantidade_requerida - COALESCE(t.quantidade_executada, 0), 0),
           t.id_documento_origem
      INTO v_requerida, v_executada, v_restante, v_mei
    FROM tarefa t
    WHERE t.id = p_tarefa_id AND t.tenant_id = p_tenant_id AND t.produto_id = p_produto_id;

    IF NOT FOUND THEN
      RETURN jsonb_build_object('sucesso', false, 'codigo', 'TAREFA_NAO_ENCONTRADA',
        'mensagem', 'Tarefa de armazenagem não encontrada para este produto.');
    END IF;
    -- Armazenagem com HU (09/12/2026): a quantidade em HU Aberta/Fechada vai com a HU;
    -- o destino aqui é só do que está solto
    v_em_hu := public._fn_armz_qtd_em_hu(p_tenant_id, v_mei);
    v_restante := GREATEST(v_restante - v_em_hu, 0);

  END IF;

  v_qtd := COALESCE(p_quantidade, v_restante, 0);

  -- Pickings mapeados do produto neste armazém (um por endereço), com saldo do produto
  WITH pp AS (
    SELECT DISTINCT ON (pp0.endereco_id) pp0.endereco_id, pp0.est_minimo, pp0.est_maximo, pp0.tipo_picking
    FROM picking_produto pp0
    WHERE pp0.tenant_id  = p_tenant_id
      AND pp0.armazem_id = p_armazem_id
      AND pp0.produto_id = p_produto_id
      AND pp0.ativo      = true
      AND (pp0.empresa_id IS NULL OR pp0.empresa_id = p_empresa_id)
    ORDER BY pp0.endereco_id, (pp0.empresa_id = p_empresa_id) DESC NULLS LAST
  ),
  linhas AS (
    SELECT pp.endereco_id, e.descricao, e.situacao::text AS situacao, e.rua, e.predio, e.nivel, e.apto,
           pp.tipo_picking::text AS tipo_picking,
           s.saldo,
           COALESCE(pp.est_minimo, 0) AS est_minimo,
           NULLIF(pp.est_maximo, 0)   AS est_maximo,
           CASE WHEN COALESCE(pp.est_maximo, 0) > 0 THEN GREATEST(pp.est_maximo - s.saldo, 0) END AS cabe,
           CASE
             WHEN COALESCE(pp.est_maximo, 0) <= 0     THEN 'SEM_LIMITE'
             WHEN s.saldo > pp.est_maximo              THEN 'ACIMA_MAXIMO'
             WHEN s.saldo = pp.est_maximo              THEN 'CHEIO'
             WHEN s.saldo < COALESCE(pp.est_minimo, 0) THEN 'ABAIXO_MINIMO'
             ELSE 'NORMAL'
           END AS status
    FROM pp
    JOIN endereco e ON e.id = pp.endereco_id AND e.tenant_id = p_tenant_id
    CROSS JOIN LATERAL (
      SELECT COALESCE(SUM(eg.quantidade_disponivel), 0) AS saldo
      FROM estoque_geral eg
      WHERE eg.tenant_id   = p_tenant_id
        AND eg.empresa_id  = p_empresa_id
        AND eg.produto_id  = p_produto_id
        AND eg.endereco_id = pp.endereco_id
    ) s
  )
  SELECT COALESCE(jsonb_agg(jsonb_build_object(
           'endereco_id', endereco_id, 'endereco', descricao, 'situacao', situacao,
           'saldo', saldo, 'est_minimo', est_minimo, 'est_maximo', est_maximo,
           'cabe', cabe, 'status', status, 'mapeado', true, 'tipo_picking', tipo_picking)
         ORDER BY rua, predio, nivel, apto), '[]'::jsonb)
    INTO v_pickings
  FROM linhas;

  v_tem_picking := jsonb_array_length(v_pickings) > 0;

  -- Melhor picking mapeado para receber: endereço utilizável; sem limite primeiro, depois quem cabe mais
  SELECT x.endereco_id, x.endereco, x.cabe, x.status
    INTO v_m_id, v_m_desc, v_m_cabe, v_m_status
  FROM jsonb_to_recordset(v_pickings)
       AS x(endereco_id uuid, endereco text, situacao text, cabe numeric, status text)
  WHERE x.situacao IN ('LIVRE', 'OCUPADO')
  ORDER BY (x.cabe IS NULL) DESC, x.cabe DESC NULLS LAST
  LIMIT 1;

  -- Vários pickings: endereços de picking com saldo do produto que ainda não são picking dele
  -- (candidatos naturais para cadastrar; só orientação, até 10)
  IF v_permite_outro THEN
    SELECT COALESCE(jsonb_agg(jsonb_build_object(
             'endereco_id', n.endereco_id, 'endereco', n.descricao, 'situacao', n.situacao,
             'saldo', n.saldo, 'est_minimo', NULL, 'est_maximo', NULL,
             'cabe', NULL, 'status', 'NAO_MAPEADO', 'mapeado', false, 'tipo_picking', NULL)
           ORDER BY n.rua, n.predio, n.nivel, n.apto), '[]'::jsonb)
      INTO v_nao_mapeados
    FROM (
      SELECT e.id AS endereco_id, e.descricao, e.situacao::text AS situacao, e.rua, e.predio, e.nivel, e.apto,
             SUM(eg.quantidade_disponivel) AS saldo
      FROM estoque_geral eg
      JOIN endereco e ON e.id = eg.endereco_id AND e.tenant_id = p_tenant_id
      WHERE eg.tenant_id    = p_tenant_id
        AND eg.empresa_id   = p_empresa_id
        AND eg.produto_id   = p_produto_id
        AND e.armazem_id    = p_armazem_id
        AND e.tipo_endereco = 'PICKING'
        AND e.ativo         = true
        AND NOT EXISTS (
          SELECT 1 FROM picking_produto pp
          WHERE pp.tenant_id   = p_tenant_id
            AND pp.produto_id  = p_produto_id
            AND pp.endereco_id = e.id
            AND pp.ativo       = true)
        AND NOT EXISTS (
          SELECT 1 FROM armazem_config ac
          WHERE ac.tenant_id = p_tenant_id
            AND ac.endereco_cancelamento_id = e.id)
      GROUP BY e.id, e.descricao, e.situacao, e.rua, e.predio, e.nivel, e.apto
      HAVING SUM(eg.quantidade_disponivel) > 0
      ORDER BY e.rua, e.predio, e.nivel, e.apto
      LIMIT 10
    ) n;
    v_pickings := v_pickings || v_nao_mapeados;
  END IF;

  -- Pulmão: saldo do produto em endereços de pulmão deste armazém
  SELECT COALESCE(SUM(eg.quantidade_disponivel), 0),
         COUNT(DISTINCT eg.endereco_id) FILTER (WHERE eg.quantidade_disponivel > 0)
    INTO v_pulmao_sld, v_pulmao_end
  FROM estoque_geral eg
  JOIN endereco e ON e.id = eg.endereco_id AND e.tenant_id = p_tenant_id
  WHERE eg.tenant_id    = p_tenant_id
    AND eg.empresa_id   = p_empresa_id
    AND eg.produto_id   = p_produto_id
    AND e.armazem_id    = p_armazem_id
    AND e.tipo_endereco = 'PULMAO';

  -- O armazém tem endereço de pulmão utilizável? (ativo, livre ou ocupado, em setor PULMAO)
  SELECT COUNT(*) INTO v_pulmao_disp
  FROM endereco e
  JOIN setor s ON s.id = e.setor_id AND s.tenant_id = p_tenant_id
  WHERE e.tenant_id     = p_tenant_id
    AND e.armazem_id    = p_armazem_id
    AND e.tipo_endereco = 'PULMAO'
    AND e.ativo         = true
    AND e.situacao IN ('LIVRE', 'OCUPADO')
    AND s.tipo          = 'PULMAO';
  v_tem_pulmao := v_pulmao_disp > 0;

  -- Recomendação
  IF NOT v_produto.usa_picking THEN
    IF v_tem_pulmao THEN
      v_destino := 'PULMAO';  v_qtd_pulmao := v_qtd;
      v_motivo  := 'Produto não usa picking.';
    ELSE
      v_destino := 'SEM_DESTINO';  v_qtd_sem_dest := v_qtd;
      v_motivo  := 'Produto não usa picking e o armazém não tem endereço de pulmão. Registre uma ocorrência.';
    END IF;
  ELSIF v_m_id IS NULL THEN
    IF v_tem_picking THEN
      IF v_tem_pulmao THEN
        v_destino := 'PULMAO';  v_qtd_pulmao := v_qtd;
        v_motivo  := 'Picking do produto bloqueado.';
      ELSIF v_permite_outro THEN
        v_destino := 'OUTRO_PICKING';  v_qtd_outro := v_qtd;
        v_motivo  := 'Picking do produto bloqueado. Este produto aceita vários pickings: bipe outro endereço de picking.';
      ELSE
        v_destino := 'SEM_DESTINO';  v_qtd_sem_dest := v_qtd;
        v_motivo  := 'Picking do produto bloqueado e o armazém não tem endereço de pulmão. Registre uma ocorrência.';
      END IF;
    ELSE
      v_destino := 'SEM_PICKING';
      IF v_tem_pulmao THEN
        v_qtd_pulmao := v_qtd;
        v_motivo  := 'Produto sem picking cadastrado.';
      ELSE
        v_motivo  := 'Produto sem picking cadastrado. Bipe um endereço de picking para cadastrá-lo.';
      END IF;
    END IF;
  ELSIF v_m_cabe IS NULL OR v_m_cabe >= v_qtd THEN
    v_destino := 'PICKING';  v_qtd_picking := v_qtd;
    v_motivo  := CASE WHEN v_m_cabe IS NULL
                   THEN 'Picking sem máximo configurado.'
                   ELSE 'Cabe tudo no picking.' END;
  ELSIF v_m_cabe > 0 THEN
    v_qtd_picking := v_m_cabe;
    IF v_tem_pulmao THEN
      v_destino := 'DIVIDIR';
      v_qtd_pulmao := v_qtd - v_m_cabe;
      v_motivo  := 'Picking tem espaço só para parte. O restante vai para o pulmão.';
    ELSIF v_permite_outro THEN
      v_destino := 'PICKING';
      v_qtd_outro := v_qtd - v_m_cabe;
      v_motivo  := 'Picking tem espaço só para parte. O restante vai para outro endereço de picking deste produto.';
    ELSE
      v_destino := 'PICKING';
      v_qtd_sem_dest := v_qtd - v_m_cabe;
      v_motivo  := 'Picking tem espaço só para parte e o armazém não tem pulmão. Registre uma ocorrência para o restante.';
    END IF;
  ELSE
    IF v_tem_pulmao THEN
      v_destino := 'PULMAO';  v_qtd_pulmao := v_qtd;
      v_motivo  := CASE v_m_status WHEN 'ACIMA_MAXIMO' THEN 'Picking acima do máximo.' ELSE 'Picking cheio.' END;
    ELSIF v_permite_outro THEN
      v_destino := 'OUTRO_PICKING';  v_qtd_outro := v_qtd;
      v_motivo  := CASE v_m_status WHEN 'ACIMA_MAXIMO' THEN 'Picking acima do máximo' ELSE 'Picking cheio' END
                   || '. Este produto aceita vários pickings: bipe outro endereço de picking.';
    ELSE
      v_destino := 'SEM_DESTINO';  v_qtd_sem_dest := v_qtd;
      v_motivo  := CASE v_m_status WHEN 'ACIMA_MAXIMO' THEN 'Picking acima do máximo' ELSE 'Picking cheio' END
                   || ' e o armazém não tem endereço de pulmão. Registre uma ocorrência.';
    END IF;
  END IF;

  -- Pulmão indicado para a parte solta que vai para o pulmão (mesma regra da HU, sem tamanho de HU)
  IF v_qtd_pulmao > 0 THEN
    SELECT s.endereco_id, s.endereco, s.motivo INTO v_pul_id, v_pul_end, v_pul_motivo
      FROM public._fn_armz_sugerir_pulmao(p_tenant_id, p_armazem_id, NULL, p_produto_id, 1) s;
  END IF;

  RETURN jsonb_build_object(
    'sucesso', true,
    'produto', jsonb_build_object(
      'produto_id', v_produto.id, 'sku', v_produto.sku, 'descricao', v_produto.descricao,
      'usa_picking', v_produto.usa_picking, 'varios_pickings', v_produto.varios_pickings,
      'permite_outro_picking', v_permite_outro,
      'fator_caixa', v_produto.fator_caixa),
    'tarefa', CASE WHEN p_tarefa_id IS NULL THEN NULL ELSE jsonb_build_object(
      'tarefa_id', p_tarefa_id, 'requerida', v_requerida,
      'executada', v_executada, 'restante', v_restante, 'em_hu', v_em_hu) END,
    'quantidade', v_qtd,
    'pickings', v_pickings,
    'pulmao', jsonb_build_object('saldo', v_pulmao_sld, 'enderecos', v_pulmao_end,
                                 'habilitado', v_tem_pulmao, 'enderecos_disponiveis', v_pulmao_disp,
                                 'sugerido', CASE WHEN v_pul_id IS NOT NULL THEN jsonb_build_object(
                                   'endereco_id', v_pul_id, 'endereco', v_pul_end, 'motivo', v_pul_motivo) END),
    'recomendacao', jsonb_build_object(
      'destino', v_destino,
      'endereco_id', CASE WHEN v_destino IN ('PICKING', 'DIVIDIR') THEN v_m_id END,
      'endereco', CASE WHEN v_destino IN ('PICKING', 'DIVIDIR') THEN v_m_desc END,
      'quantidade_picking', v_qtd_picking,
      'quantidade_pulmao', v_qtd_pulmao,
      'quantidade_sem_destino', v_qtd_sem_dest,
      'quantidade_outro_picking', v_qtd_outro,
      'pulmao_endereco_id', v_pul_id,
      'pulmao_endereco', v_pul_end,
      'motivo', v_motivo)
  );
END;
$function$;


-- 4 · liberar_armz_coletor (de liberar_armz_coletor/99_reversao.sql, sem BEGIN/COMMIT)
-- Reversão de liberar_armz_coletor (11/12/2026). Rodar arquivo inteiro, em ordem.
-- O resumo volta ao de 09/12/2026 (recebimento_encerrar_hus). As colunas armazenagem_liberada_* saem
-- (perde o registro de quem liberou pelo coletor). Módulo e permissão saem de todos os tenants.

DROP FUNCTION IF EXISTS public.rpc_coletor_recebimento_liberar_armazenagem(uuid, uuid);

CREATE OR REPLACE FUNCTION public.rpc_coletor_recebimento_resumo(p_movimento_entrada_id uuid)
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
DECLARE v_ctx jsonb; v_tenant uuid; v_mov record; v_dados jsonb;
BEGIN
  v_ctx := public._fn_recebimento_coletor_contexto();
  IF NOT (v_ctx->>'sucesso')::boolean THEN RETURN v_ctx; END IF;
  v_tenant := (v_ctx->>'tenant_id')::uuid;

  SELECT me.id, me.numero_movimento INTO v_mov
    FROM public.movimento_entrada me WHERE me.id = p_movimento_entrada_id AND me.tenant_id = v_tenant;
  IF NOT FOUND THEN
    RETURN jsonb_build_object('sucesso', false, 'codigo', 'MOVIMENTO_NAO_ENCONTRADO',
      'mensagem', 'Movimento não encontrado. Atualize a lista.');
  END IF;

  WITH ex AS (
    SELECT te.id AS tarefa_execucao_id, t.id AS tarefa_id, t.status::text = 'CONCLUIDA' AS tarefa_concluida, p.id AS produto_id,
           p.sku, p.descricao, u.nome AS operador, h.codigo_hu, coalesce(te.quantidade_executada, 0) AS quantidade,
           te.concluido_em, nullif(te.lote, '') AS lote, te.status::text AS status
      FROM public.tarefa t
      JOIN public.tipo_tarefa tt ON tt.id = t.tipo_tarefa_id AND tt.descricao = 'CONFERENCIA_ENTRADA'
      JOIN public.tarefa_execucao te ON te.tarefa_id = t.id AND te.status <> 'CANCELADA'
      JOIN public.usuario u ON u.id = te.usuario_id
      LEFT JOIN public.hu h ON h.id = te.hu
      JOIN public.produto p ON p.id = t.produto_id
      JOIN public.movimento_entrada_item mei ON mei.id = t.id_documento_origem AND mei.movimento_entrada_id = v_mov.id
     WHERE t.tenant_id = v_tenant
  ), por_produto AS (
    SELECT e.codigo_hu, e.produto_id, e.sku, e.descricao, sum(e.quantidade) AS quantidade,
           coalesce(jsonb_agg(DISTINCT e.lote) FILTER (WHERE e.lote IS NOT NULL), '[]'::jsonb) AS lotes,
           coalesce(jsonb_agg(DISTINCT e.operador) FILTER (WHERE e.operador IS NOT NULL), '[]'::jsonb) AS operadores,
           min(e.concluido_em) AS primeiro
      FROM ex e
     GROUP BY e.codigo_hu, e.produto_id, e.sku, e.descricao
  ), grupos AS (
    SELECT x.codigo_hu, min(x.primeiro) AS primeiro,
           jsonb_agg(jsonb_build_object('produto_id', x.produto_id, 'sku', x.sku, 'descricao', x.descricao,
                                        'quantidade', x.quantidade, 'lotes', x.lotes, 'operadores', x.operadores)
                                        ORDER BY x.primeiro NULLS LAST, x.sku) AS produtos
      FROM por_produto x
     GROUP BY x.codigo_hu
  )
  , div AS (
    SELECT DISTINCT mei.produto_id
      FROM public.movimento_entrada_item mei
     WHERE mei.movimento_entrada_id = v_mov.id AND mei.tenant_id = v_tenant
       AND mei.status_item_movimento::text = 'DIVERGENTE'
  )
  SELECT jsonb_build_object(
    'movimento_id', v_mov.id, 'numero', v_mov.numero_movimento,
    'itens', (SELECT coalesce(jsonb_agg(jsonb_build_object(
                'tarefa_execucao_id', tarefa_execucao_id, 'tarefa_id', tarefa_id, 'tarefa_concluida', tarefa_concluida,
                'produto_id', produto_id, 'sku', sku, 'descricao', descricao, 'operador', operador, 'codigo_hu', codigo_hu,
                'quantidade_executada', quantidade, 'concluido_em', concluido_em, 'lote', lote, 'status', status)
                ORDER BY concluido_em DESC NULLS FIRST, sku), '[]'::jsonb) FROM ex),
    'grupos', (SELECT coalesce(jsonb_agg(jsonb_build_object('codigo_hu', g.codigo_hu, 'produtos', g.produtos)
                                ORDER BY (g.codigo_hu IS NULL), g.primeiro NULLS LAST, g.codigo_hu), '[]'::jsonb) FROM grupos g),
    'totais', (SELECT jsonb_build_object('produtos', count(DISTINCT produto_id), 'unidades', coalesce(sum(quantidade), 0),
                                         'hus', count(DISTINCT codigo_hu),
                                         'divergentes', (SELECT count(*) FROM div)) FROM ex),
    'hus_abertas', (SELECT jsonb_build_object(
                       'com_itens', count(*) FILTER (WHERE a.qtd_itens > 0),
                       'vazias', count(*) FILTER (WHERE a.qtd_itens = 0 AND a.criada_no_movimento))
                     FROM public._fn_recebimento_hus_abertas(v_tenant, v_mov.id) a))
    INTO v_dados;

  RETURN jsonb_build_object('sucesso', true, 'codigo', 'OK', 'dados', v_dados);
END $function$;


DROP FUNCTION IF EXISTS public._fn_recebimento_liberar_armz_avaliar(uuid, uuid, uuid);

ALTER TABLE public.movimento_entrada DROP CONSTRAINT IF EXISTS movimento_entrada_armz_liberada_origem_chk;
ALTER TABLE public.movimento_entrada
  DROP COLUMN IF EXISTS armazenagem_liberacao_operacao_id,
  DROP COLUMN IF EXISTS armazenagem_liberada_origem,
  DROP COLUMN IF EXISTS armazenagem_liberada_por,
  DROP COLUMN IF EXISTS armazenagem_liberada_em;

DO $$
DECLARE
  v_def text := pg_get_functiondef('public.fn_provisionar_tenant_completo(uuid)'::regprocedure);
BEGIN
  IF position('fn_seed_permissoes_coletor_acoes' IN v_def) > 0 THEN
    EXECUTE replace(v_def,
      E'\n  PERFORM public.fn_seed_permissoes_coletor_acoes(p_tenant_id); -- liberar armazenagem pelo coletor', '');
  END IF;
END $$;

DELETE FROM public.perfil_permissao pp USING public.permissao p, public.modulo m
 WHERE pp.permissao_id = p.id AND p.modulo_id = m.id AND m.codigo = 'coletor.recebimento.liberar-armazenagem';
DELETE FROM public.permissao p USING public.modulo m
 WHERE p.modulo_id = m.id AND m.codigo = 'coletor.recebimento.liberar-armazenagem';
DELETE FROM public.modulo WHERE codigo = 'coletor.recebimento.liberar-armazenagem';

DROP FUNCTION IF EXISTS public.fn_seed_permissoes_coletor_acoes(uuid);


-- 5 · montagem_pallet_hu (de montagem_pallet_hu/99_reversao.sql, sem BEGIN/COMMIT)
-- Reversão do pacote "Montagem da HU pelo padrão do pallet" (11/12/2026).
-- Eventos ACIMA_DO_PALLET já gravados são apagados antes de voltar a trava antiga do hu_evento.
DROP TRIGGER IF EXISTS trg_hu_item_acima_pallet ON public.hu_item;
DROP FUNCTION IF EXISTS public._fn_hu_item_acima_pallet();
DROP FUNCTION IF EXISTS public.rpc_coletor_hu_montagem(uuid, uuid);
DROP FUNCTION IF EXISTS public._fn_hu_ocupacao(uuid, uuid);
DROP FUNCTION IF EXISTS public._fn_hu_padrao_pallet(uuid);
-- eventos ACIMA_DO_PALLET ficam no histórico (trava volta com NOT VALID)
ALTER TABLE public.hu_evento DROP CONSTRAINT IF EXISTS hu_evento_evento_check;
ALTER TABLE public.hu_evento ADD CONSTRAINT hu_evento_evento_check CHECK (evento = ANY (ARRAY[
  'CRIADA', 'EDITADA', 'ITEM_ADICIONADO', 'ITEM_REMOVIDO', 'FECHADA', 'REABERTA', 'ARMAZENADA', 'MOVIDA',
  'DESMONTADA', 'EXPEDIDA', 'DESCARTADA', 'IMPRESSA', 'VERIFICADA', 'DIVIDIDA', 'JUNTADA'])) NOT VALID;


-- 6 · armazenagem_hu_coletor (de armazenagem_hu_coletor/99_reversao.sql, sem BEGIN/COMMIT)
-- Reversão do pacote "Armazenagem de entrada com HU (coletor)" — 09/12/2026.
-- Definições copiadas do QA (pwynobnbftqcqygjtrdk) ANTES de aplicar 20261209170100 e 20261209170200
-- (o destino foi atualizado em 11/12/2026 para a versão de vários pickings, que entrou no QA em 10/12).
-- Ordem: tira as RPCs novas, volta as 5 RPCs antigas, depois tira a base (20261209170000).
-- O campo endereco.tamanho_max_hu só sai no fim e apaga o que foi cadastrado nele.


-- 1 · RPCs novas
DROP FUNCTION IF EXISTS public.rpc_coletor_armz_hu_conferir_endereco(uuid, text);
DROP FUNCTION IF EXISTS public.rpc_coletor_armazenagem_movimento(uuid);
DROP FUNCTION IF EXISTS public._fn_armz_hu_armazem(uuid);

-- 2 · RPCs antigas (as listas mudaram de retorno: precisam de DROP antes)
DROP FUNCTION IF EXISTS public.rpc_coletor_armazenagem_dashboard(uuid, uuid);
CREATE FUNCTION public.rpc_coletor_armazenagem_dashboard(p_tenant_id uuid, p_empresa_id uuid)
 RETURNS TABLE(documentos_pendentes integer, produtos_pendentes integer, total_a_armazenar numeric, total_armazenado numeric, percentual_concluido numeric)
 LANGUAGE plpgsql
 SET search_path TO 'public'
AS $function$BEGIN

RETURN QUERY
SELECT
    -- 1. Traz o COUNT DISTINCT do ID do Movimento de Entrada (cabeçalho)
    COUNT(DISTINCT mei.movimento_entrada_id)::integer,
    COUNT(DISTINCT t.produto_id)::integer,
    COALESCE(SUM(t.quantidade_requerida), 0),
    COALESCE(SUM(te.quantidade_executada), 0),
    ROUND(
        COALESCE(SUM(te.quantidade_executada), 0)
        / NULLIF(SUM(t.quantidade_requerida), 0) * 100
    , 2)
FROM tarefa t
LEFT JOIN tarefa_execucao te ON te.tarefa_id = t.id
-- 2. Adiciona o JOIN com a tabela de itens
LEFT JOIN movimento_entrada_item mei ON mei.id = t.id_documento_origem
WHERE
    t.tipo_tarefa_id = (
        SELECT id
        FROM tipo_tarefa
        WHERE codigo = 'ENTR-ARMZ'
          AND tenant_id = p_tenant_id
        LIMIT 1
    )
    AND t.tenant_id = p_tenant_id
    AND t.empresa_id = p_empresa_id
    AND t.status IN ('CRIADA', 'EM_ANDAMENTO');

END;$function$;

DROP FUNCTION IF EXISTS public.rpc_coletor_armazenagem_listar_movimentos(uuid, uuid, uuid);
CREATE FUNCTION public.rpc_coletor_armazenagem_listar_movimentos(p_tenant_id uuid, p_empresa_id uuid, p_armazem_id uuid DEFAULT NULL::uuid)
 RETURNS TABLE(movimento_entrada_id uuid, numero_movimento numeric, status_movimento text, created_at timestamp with time zone, box_descricao text, total_itens integer, itens_armazenados integer, itens_pendentes integer, qtd_total_requerida numeric, qtd_total_executada numeric, percentual_concluido numeric, parceiro_nome text, tipo_entrada_id uuid, tipo_entrada text, prioridade text, devolucao boolean, crossdocking boolean, parceiro text, parceiro_busca text, notas text, qtd_documentos integer, placa_veiculo text)
 LANGUAGE plpgsql
 STABLE
 SET search_path TO 'public'
AS $function$
DECLARE
  v_tipo_armz uuid;
BEGIN
  IF p_tenant_id IS NULL THEN
    RAISE EXCEPTION 'tenant_id obrigatório';
  END IF;

  PERFORM public.assert_tenant_access(p_tenant_id);

  SELECT tt.id
    INTO v_tipo_armz
    FROM public.tipo_tarefa tt
   WHERE tt.tenant_id = p_tenant_id
     AND tt.codigo = 'ENTR-ARMZ'
   LIMIT 1;

  IF v_tipo_armz IS NULL THEN
    RETURN;   -- tenant sem tipo de tarefa de armazenagem: lista vazia
  END IF;

  RETURN QUERY
  SELECT
    me.id,
    me.numero_movimento::numeric,
    me.status::text,
    me.created_at::timestamptz,
    b.descricao::text,
    tp.total_itens,
    tp.itens_armz,
    tp.itens_pend,
    tp.qtd_req,
    tp.qtd_exec,
    ROUND(tp.qtd_exec / NULLIF(tp.qtd_req, 0) * 100, 1),
    docs.parceiro::text,
    me.tipo_entrada_id,
    te.descricao::text,
    COALESCE(te.prioridade::text, 'NORMAL'),
    COALESCE(te.devolucao, false),
    COALESCE(me.crossdocking, false),
    docs.parceiro::text,
    docs.parceiro_busca::text,
    docs.notas::text,
    COALESCE(docs.qtd_documentos, 0),
    me.placa_veiculo::text
  FROM public.movimento_entrada me
  LEFT JOIN public.box b
         ON b.id = me.box_id
        AND b.tenant_id = me.tenant_id
  LEFT JOIN public.tipo_entrada te
         ON te.id = me.tipo_entrada_id
        AND te.tenant_id = me.tenant_id
  -- Tarefas de armazenagem: 1 linha agregada por movimento
  CROSS JOIN LATERAL (
    SELECT
      count(t.id) FILTER (WHERE t.status <> 'CANCELADA')::int                                   AS total_itens,
      count(t.id) FILTER (WHERE t.status IN ('CONCLUIDA', 'AUDITADA'))::int                     AS itens_armz,
      count(t.id) FILTER (WHERE t.status IN ('CRIADA', 'ATRIBUIDA', 'EM_ANDAMENTO', 'PAUSADA'))::int AS itens_pend,
      COALESCE(sum(t.quantidade_requerida) FILTER (WHERE t.status <> 'CANCELADA'), 0)::numeric  AS qtd_req,
      COALESCE(sum(t.quantidade_executada) FILTER (WHERE t.status <> 'CANCELADA'), 0)::numeric  AS qtd_exec
    FROM public.movimento_entrada_item mei
    JOIN public.tarefa t
      ON t.id_documento_origem = mei.id
     AND t.tipo_tarefa_id = v_tipo_armz
     AND t.tenant_id = me.tenant_id
    WHERE mei.movimento_entrada_id = me.id
  ) tp
  -- Documentos / parceiros / notas: 1 linha agregada por movimento
  LEFT JOIN LATERAL (
    SELECT
      string_agg(DISTINCT COALESCE(NULLIF(trim(p.nome_fantasia), ''), p.razaosocial), ' / ')       AS parceiro,
      lower(string_agg(DISTINCT concat_ws(' ', p.razaosocial, p.nome_fantasia), ' | '))           AS parceiro_busca,
      string_agg(DISTINCT de.numero_nota::text, ', ')                                              AS notas,
      count(DISTINCT de.id)::int                                                                   AS qtd_documentos
    FROM public.movimento_entrada_documento med
    JOIN public.documento_entrada de
      ON de.id = med.documento_entrada_id
     AND de.tenant_id = me.tenant_id
     AND de.status <> 9
     AND de.excluido_em IS NULL
    LEFT JOIN public.parceiro p
      ON p.id = de.parceiro_id
    WHERE med.movimento_entrada_id = me.id
  ) docs ON true
  WHERE me.tenant_id  = p_tenant_id
    AND me.empresa_id = p_empresa_id
    AND me.status IN ('LIB_ARMAZENAGEM', 'ARMAZENAGEM_PARCIAL', 'LIBERADO', 'EM_CONFERENCIA', 'DIVERGENCIA', 'CONFERIDO')
    AND (p_armazem_id IS NULL OR me.armazem_id = p_armazem_id)
    AND tp.itens_pend > 0
  ORDER BY
    COALESCE(te.prioridade, 'NORMAL'::enum_prioridade_onda),   -- URGENTE > ALTA > NORMAL > BAIXA
    me.created_at;                                              -- mais antigo primeiro (como hoje)
END;
$function$;

-- destino: versão de vários pickings (20261210170100), a que estava no QA em 11/12/2026
CREATE OR REPLACE FUNCTION public.rpc_coletor_armazenagem_destino(p_tenant_id uuid, p_empresa_id uuid, p_armazem_id uuid, p_produto_id uuid, p_tarefa_id uuid DEFAULT NULL::uuid, p_quantidade numeric DEFAULT NULL::numeric)
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE
 SET search_path TO 'public'
AS $function$
DECLARE
  v_produto     record;
  v_requerida   numeric;
  v_executada   numeric;
  v_restante    numeric;
  v_qtd         numeric;
  v_pickings    jsonb;
  v_nao_mapeados jsonb;
  v_tem_picking boolean;
  v_m_id        uuid;
  v_m_desc      text;
  v_m_cabe      numeric;
  v_m_status    text;
  v_pulmao_sld  numeric;
  v_pulmao_end  integer;
  v_pulmao_disp integer;
  v_tem_pulmao  boolean;
  v_permite_outro boolean;
  v_qtd_sem_dest numeric := 0;
  v_qtd_outro   numeric := 0;
  v_destino     text;
  v_motivo      text;
  v_qtd_picking numeric := 0;
  v_qtd_pulmao  numeric := 0;
BEGIN
  PERFORM public.assert_tenant_access(p_tenant_id);
  IF p_tenant_id IS NULL OR p_empresa_id IS NULL OR p_armazem_id IS NULL OR p_produto_id IS NULL THEN
    RETURN jsonb_build_object('sucesso', false, 'codigo', 'PARAMETRO_OBRIGATORIO',
      'mensagem', 'Informe tenant, empresa, armazém e produto.');
  END IF;

  SELECT p.id, p.sku, p.descricao, COALESCE(p.usa_picking, false) AS usa_picking,
         COALESCE(p.varios_pickings, false) AS varios_pickings, COALESCE(p.fator_caixa, 1) AS fator_caixa
    INTO v_produto
  FROM produto p
  WHERE p.id = p_produto_id AND p.tenant_id = p_tenant_id;

  IF NOT FOUND THEN
    RETURN jsonb_build_object('sucesso', false, 'codigo', 'PRODUTO_NAO_ENCONTRADO',
      'mensagem', 'Produto não encontrado.');
  END IF;

  v_permite_outro := v_produto.usa_picking AND v_produto.varios_pickings;

  IF p_tarefa_id IS NOT NULL THEN
    SELECT t.quantidade_requerida,
           COALESCE(t.quantidade_executada, 0),
           GREATEST(t.quantidade_requerida - COALESCE(t.quantidade_executada, 0), 0)
      INTO v_requerida, v_executada, v_restante
    FROM tarefa t
    WHERE t.id = p_tarefa_id AND t.tenant_id = p_tenant_id AND t.produto_id = p_produto_id;

    IF NOT FOUND THEN
      RETURN jsonb_build_object('sucesso', false, 'codigo', 'TAREFA_NAO_ENCONTRADA',
        'mensagem', 'Tarefa de armazenagem não encontrada para este produto.');
    END IF;
  END IF;

  v_qtd := COALESCE(p_quantidade, v_restante, 0);

  -- Pickings mapeados do produto neste armazém (um por endereço), com saldo do produto
  WITH pp AS (
    SELECT DISTINCT ON (pp0.endereco_id) pp0.endereco_id, pp0.est_minimo, pp0.est_maximo, pp0.tipo_picking
    FROM picking_produto pp0
    WHERE pp0.tenant_id  = p_tenant_id
      AND pp0.armazem_id = p_armazem_id
      AND pp0.produto_id = p_produto_id
      AND pp0.ativo      = true
      AND (pp0.empresa_id IS NULL OR pp0.empresa_id = p_empresa_id)
    ORDER BY pp0.endereco_id, (pp0.empresa_id = p_empresa_id) DESC NULLS LAST
  ),
  linhas AS (
    SELECT pp.endereco_id, e.descricao, e.situacao::text AS situacao, e.rua, e.predio, e.nivel, e.apto,
           pp.tipo_picking::text AS tipo_picking,
           s.saldo,
           COALESCE(pp.est_minimo, 0) AS est_minimo,
           NULLIF(pp.est_maximo, 0)   AS est_maximo,
           CASE WHEN COALESCE(pp.est_maximo, 0) > 0 THEN GREATEST(pp.est_maximo - s.saldo, 0) END AS cabe,
           CASE
             WHEN COALESCE(pp.est_maximo, 0) <= 0     THEN 'SEM_LIMITE'
             WHEN s.saldo > pp.est_maximo              THEN 'ACIMA_MAXIMO'
             WHEN s.saldo = pp.est_maximo              THEN 'CHEIO'
             WHEN s.saldo < COALESCE(pp.est_minimo, 0) THEN 'ABAIXO_MINIMO'
             ELSE 'NORMAL'
           END AS status
    FROM pp
    JOIN endereco e ON e.id = pp.endereco_id AND e.tenant_id = p_tenant_id
    CROSS JOIN LATERAL (
      SELECT COALESCE(SUM(eg.quantidade_disponivel), 0) AS saldo
      FROM estoque_geral eg
      WHERE eg.tenant_id   = p_tenant_id
        AND eg.empresa_id  = p_empresa_id
        AND eg.produto_id  = p_produto_id
        AND eg.endereco_id = pp.endereco_id
    ) s
  )
  SELECT COALESCE(jsonb_agg(jsonb_build_object(
           'endereco_id', endereco_id, 'endereco', descricao, 'situacao', situacao,
           'saldo', saldo, 'est_minimo', est_minimo, 'est_maximo', est_maximo,
           'cabe', cabe, 'status', status, 'mapeado', true, 'tipo_picking', tipo_picking)
         ORDER BY rua, predio, nivel, apto), '[]'::jsonb)
    INTO v_pickings
  FROM linhas;

  v_tem_picking := jsonb_array_length(v_pickings) > 0;

  -- Melhor picking mapeado para receber: endereço utilizável; sem limite primeiro, depois quem cabe mais
  SELECT x.endereco_id, x.endereco, x.cabe, x.status
    INTO v_m_id, v_m_desc, v_m_cabe, v_m_status
  FROM jsonb_to_recordset(v_pickings)
       AS x(endereco_id uuid, endereco text, situacao text, cabe numeric, status text)
  WHERE x.situacao IN ('LIVRE', 'OCUPADO')
  ORDER BY (x.cabe IS NULL) DESC, x.cabe DESC NULLS LAST
  LIMIT 1;

  -- Vários pickings: endereços de picking com saldo do produto que ainda não são picking dele
  -- (candidatos naturais para cadastrar; só orientação, até 10)
  IF v_permite_outro THEN
    SELECT COALESCE(jsonb_agg(jsonb_build_object(
             'endereco_id', n.endereco_id, 'endereco', n.descricao, 'situacao', n.situacao,
             'saldo', n.saldo, 'est_minimo', NULL, 'est_maximo', NULL,
             'cabe', NULL, 'status', 'NAO_MAPEADO', 'mapeado', false, 'tipo_picking', NULL)
           ORDER BY n.rua, n.predio, n.nivel, n.apto), '[]'::jsonb)
      INTO v_nao_mapeados
    FROM (
      SELECT e.id AS endereco_id, e.descricao, e.situacao::text AS situacao, e.rua, e.predio, e.nivel, e.apto,
             SUM(eg.quantidade_disponivel) AS saldo
      FROM estoque_geral eg
      JOIN endereco e ON e.id = eg.endereco_id AND e.tenant_id = p_tenant_id
      WHERE eg.tenant_id    = p_tenant_id
        AND eg.empresa_id   = p_empresa_id
        AND eg.produto_id   = p_produto_id
        AND e.armazem_id    = p_armazem_id
        AND e.tipo_endereco = 'PICKING'
        AND e.ativo         = true
        AND NOT EXISTS (
          SELECT 1 FROM picking_produto pp
          WHERE pp.tenant_id   = p_tenant_id
            AND pp.produto_id  = p_produto_id
            AND pp.endereco_id = e.id
            AND pp.ativo       = true)
        AND NOT EXISTS (
          SELECT 1 FROM armazem_config ac
          WHERE ac.tenant_id = p_tenant_id
            AND ac.endereco_cancelamento_id = e.id)
      GROUP BY e.id, e.descricao, e.situacao, e.rua, e.predio, e.nivel, e.apto
      HAVING SUM(eg.quantidade_disponivel) > 0
      ORDER BY e.rua, e.predio, e.nivel, e.apto
      LIMIT 10
    ) n;
    v_pickings := v_pickings || v_nao_mapeados;
  END IF;

  -- Pulmão: saldo do produto em endereços de pulmão deste armazém
  SELECT COALESCE(SUM(eg.quantidade_disponivel), 0),
         COUNT(DISTINCT eg.endereco_id) FILTER (WHERE eg.quantidade_disponivel > 0)
    INTO v_pulmao_sld, v_pulmao_end
  FROM estoque_geral eg
  JOIN endereco e ON e.id = eg.endereco_id AND e.tenant_id = p_tenant_id
  WHERE eg.tenant_id    = p_tenant_id
    AND eg.empresa_id   = p_empresa_id
    AND eg.produto_id   = p_produto_id
    AND e.armazem_id    = p_armazem_id
    AND e.tipo_endereco = 'PULMAO';

  -- O armazém tem endereço de pulmão utilizável? (ativo, livre ou ocupado, em setor PULMAO)
  SELECT COUNT(*) INTO v_pulmao_disp
  FROM endereco e
  JOIN setor s ON s.id = e.setor_id AND s.tenant_id = p_tenant_id
  WHERE e.tenant_id     = p_tenant_id
    AND e.armazem_id    = p_armazem_id
    AND e.tipo_endereco = 'PULMAO'
    AND e.ativo         = true
    AND e.situacao IN ('LIVRE', 'OCUPADO')
    AND s.tipo          = 'PULMAO';
  v_tem_pulmao := v_pulmao_disp > 0;

  -- Recomendação
  IF NOT v_produto.usa_picking THEN
    IF v_tem_pulmao THEN
      v_destino := 'PULMAO';  v_qtd_pulmao := v_qtd;
      v_motivo  := 'Produto não usa picking.';
    ELSE
      v_destino := 'SEM_DESTINO';  v_qtd_sem_dest := v_qtd;
      v_motivo  := 'Produto não usa picking e o armazém não tem endereço de pulmão. Registre uma ocorrência.';
    END IF;
  ELSIF v_m_id IS NULL THEN
    IF v_tem_picking THEN
      IF v_tem_pulmao THEN
        v_destino := 'PULMAO';  v_qtd_pulmao := v_qtd;
        v_motivo  := 'Picking do produto bloqueado.';
      ELSIF v_permite_outro THEN
        v_destino := 'OUTRO_PICKING';  v_qtd_outro := v_qtd;
        v_motivo  := 'Picking do produto bloqueado. Este produto aceita vários pickings: bipe outro endereço de picking.';
      ELSE
        v_destino := 'SEM_DESTINO';  v_qtd_sem_dest := v_qtd;
        v_motivo  := 'Picking do produto bloqueado e o armazém não tem endereço de pulmão. Registre uma ocorrência.';
      END IF;
    ELSE
      v_destino := 'SEM_PICKING';
      IF v_tem_pulmao THEN
        v_qtd_pulmao := v_qtd;
        v_motivo  := 'Produto sem picking cadastrado.';
      ELSE
        v_motivo  := 'Produto sem picking cadastrado. Bipe um endereço de picking para cadastrá-lo.';
      END IF;
    END IF;
  ELSIF v_m_cabe IS NULL OR v_m_cabe >= v_qtd THEN
    v_destino := 'PICKING';  v_qtd_picking := v_qtd;
    v_motivo  := CASE WHEN v_m_cabe IS NULL
                   THEN 'Picking sem máximo configurado.'
                   ELSE 'Cabe tudo no picking.' END;
  ELSIF v_m_cabe > 0 THEN
    v_qtd_picking := v_m_cabe;
    IF v_tem_pulmao THEN
      v_destino := 'DIVIDIR';
      v_qtd_pulmao := v_qtd - v_m_cabe;
      v_motivo  := 'Picking tem espaço só para parte. O restante vai para o pulmão.';
    ELSIF v_permite_outro THEN
      v_destino := 'PICKING';
      v_qtd_outro := v_qtd - v_m_cabe;
      v_motivo  := 'Picking tem espaço só para parte. O restante vai para outro endereço de picking deste produto.';
    ELSE
      v_destino := 'PICKING';
      v_qtd_sem_dest := v_qtd - v_m_cabe;
      v_motivo  := 'Picking tem espaço só para parte e o armazém não tem pulmão. Registre uma ocorrência para o restante.';
    END IF;
  ELSE
    IF v_tem_pulmao THEN
      v_destino := 'PULMAO';  v_qtd_pulmao := v_qtd;
      v_motivo  := CASE v_m_status WHEN 'ACIMA_MAXIMO' THEN 'Picking acima do máximo.' ELSE 'Picking cheio.' END;
    ELSIF v_permite_outro THEN
      v_destino := 'OUTRO_PICKING';  v_qtd_outro := v_qtd;
      v_motivo  := CASE v_m_status WHEN 'ACIMA_MAXIMO' THEN 'Picking acima do máximo' ELSE 'Picking cheio' END
                   || '. Este produto aceita vários pickings: bipe outro endereço de picking.';
    ELSE
      v_destino := 'SEM_DESTINO';  v_qtd_sem_dest := v_qtd;
      v_motivo  := CASE v_m_status WHEN 'ACIMA_MAXIMO' THEN 'Picking acima do máximo' ELSE 'Picking cheio' END
                   || ' e o armazém não tem endereço de pulmão. Registre uma ocorrência.';
    END IF;
  END IF;

  RETURN jsonb_build_object(
    'sucesso', true,
    'produto', jsonb_build_object(
      'produto_id', v_produto.id, 'sku', v_produto.sku, 'descricao', v_produto.descricao,
      'usa_picking', v_produto.usa_picking, 'varios_pickings', v_produto.varios_pickings,
      'permite_outro_picking', v_permite_outro,
      'fator_caixa', v_produto.fator_caixa),
    'tarefa', CASE WHEN p_tarefa_id IS NULL THEN NULL ELSE jsonb_build_object(
      'tarefa_id', p_tarefa_id, 'requerida', v_requerida,
      'executada', v_executada, 'restante', v_restante) END,
    'quantidade', v_qtd,
    'pickings', v_pickings,
    'pulmao', jsonb_build_object('saldo', v_pulmao_sld, 'enderecos', v_pulmao_end,
                                 'habilitado', v_tem_pulmao, 'enderecos_disponiveis', v_pulmao_disp),
    'recomendacao', jsonb_build_object(
      'destino', v_destino,
      'endereco_id', CASE WHEN v_destino IN ('PICKING', 'DIVIDIR') THEN v_m_id END,
      'endereco', CASE WHEN v_destino IN ('PICKING', 'DIVIDIR') THEN v_m_desc END,
      'quantidade_picking', v_qtd_picking,
      'quantidade_pulmao', v_qtd_pulmao,
      'quantidade_sem_destino', v_qtd_sem_dest,
      'quantidade_outro_picking', v_qtd_outro,
      'motivo', v_motivo)
  );
END;
$function$;

CREATE OR REPLACE FUNCTION public.rpc_coletor_armazenar_hu(p_hu_id uuid, p_endereco_destino_id uuid, p_picking_tipo enum_tipo_picking DEFAULT NULL::enum_tipo_picking, p_picking_est_minimo numeric DEFAULT NULL::numeric, p_picking_est_maximo numeric DEFAULT NULL::numeric)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
DECLARE v_ctx jsonb; v_tenant uuid; v_usuario uuid; v_hu record; v_end record; v_i record; v_r jsonb;
        v_n int := 0; v_picking boolean; v_hu_estoque uuid; v_novo text; v_itens jsonb := '[]'::jsonb;
BEGIN
  v_ctx := public._fn_hu_contexto(ARRAY['coletor.armazenagem:EXECUTE']);
  IF NOT (v_ctx->>'sucesso')::boolean THEN RETURN v_ctx; END IF;
  v_tenant := (v_ctx->>'tenant_id')::uuid; v_usuario := (v_ctx->>'usuario_id')::uuid;

  SELECT h.* INTO v_hu FROM public.hu h WHERE h.id = p_hu_id AND h.tenant_id = v_tenant AND h.id <> public.hu_padrao() FOR UPDATE;
  IF NOT FOUND THEN RETURN jsonb_build_object('sucesso', false, 'codigo', 'NAO_ENCONTRADO', 'mensagem', 'HU não encontrada.'); END IF;
  IF v_hu.status NOT IN ('ABERTA', 'FECHADA') THEN
    RETURN jsonb_build_object('sucesso', false, 'codigo', 'HU_JA_ARMAZENADA',
      'mensagem', format('A HU %s já está %s.', v_hu.codigo_hu, lower(v_hu.status::text)));
  END IF;

  SELECT e.id, e.descricao, e.tipo_endereco, e.armazem_id INTO v_end
    FROM public.endereco e WHERE e.id = p_endereco_destino_id AND e.tenant_id = v_tenant;
  IF NOT FOUND THEN
    RETURN jsonb_build_object('sucesso', false, 'codigo', 'ENDERECO_NAO_ENCONTRADO', 'mensagem', 'Endereço destino não encontrado.');
  END IF;
  IF v_hu.armazem_id IS NOT NULL AND v_end.armazem_id IS DISTINCT FROM v_hu.armazem_id THEN
    RETURN jsonb_build_object('sucesso', false, 'codigo', 'HU_OUTRO_ARMAZEM',
      'mensagem', format('O endereço %s é de outro armazém.', v_end.descricao));
  END IF;
  v_picking := v_end.tipo_endereco = 'PICKING';
  v_hu_estoque := CASE WHEN v_picking THEN public.hu_padrao() ELSE v_hu.id END;

  IF NOT EXISTS (SELECT 1 FROM public.hu_item WHERE hu_id = v_hu.id) THEN
    RETURN jsonb_build_object('sucesso', false, 'codigo', 'HU_VAZIA', 'mensagem', 'A HU está vazia.');
  END IF;
  IF EXISTS (SELECT 1 FROM public._fn_hu_itens_armazenagem(v_tenant, v_hu.id) i
              WHERE i.tarefa_armz_id IS NULL OR i.armz_restante < i.quantidade) THEN
    RETURN jsonb_build_object('sucesso', false, 'codigo', 'HU_ITEM_NAO_LIBERADO',
      'mensagem', 'Há item da HU ainda não liberado para armazenagem. Finalize a conferência e libere a armazenagem.');
  END IF;

  IF v_hu.status = 'ABERTA' THEN
    UPDATE public.hu SET status = 'FECHADA', fechada_em = now(), updated_by = v_usuario WHERE id = v_hu.id;
    PERFORM public._fn_hu_evento(v_tenant, v_hu.id, 'FECHADA', 'ABERTA', 'FECHADA', v_usuario, 'Fechada na armazenagem');
  END IF;

  PERFORM set_config('logitrack.hu_armazenando', v_hu.id::text, true);
  FOR v_i IN SELECT * FROM public._fn_hu_itens_armazenagem(v_tenant, v_hu.id) LOOP
    v_r := public.finalizar_armazenagem(v_tenant, v_i.tarefa_armz_id, v_i.movimento_entrada_id, v_usuario,
             v_i.quantidade, p_endereco_destino_id, v_i.lote, v_i.validade, v_i.fabricacao, v_hu_estoque,
             p_picking_tipo, p_picking_est_minimo, p_picking_est_maximo);
    IF NOT COALESCE((v_r->>'sucesso')::boolean, false) THEN
      PERFORM set_config('logitrack.hu_armazenando', '', true);
      RAISE EXCEPTION '%', json_build_object('codigo', COALESCE(v_r->>'codigo', 'ERRO'),
        'mensagem', format('%s: %s', v_i.sku, COALESCE(v_r->>'mensagem', 'não foi possível armazenar.')),
        'dados', v_r->'dados')::text USING ERRCODE = 'P0001';
    END IF;
    v_n := v_n + 1;
    v_itens := v_itens || jsonb_build_object('sku', v_i.sku, 'quantidade', v_i.quantidade, 'lote', v_i.lote);
  END LOOP;
  PERFORM set_config('logitrack.hu_armazenando', '', true);

  v_novo := CASE WHEN v_picking THEN 'DESMONTADA' ELSE 'ARMAZENADA' END;
  UPDATE public.hu SET status = v_novo::enum_status_hu, endereco_id = p_endereco_destino_id,
         armazem_id = COALESCE(armazem_id, v_end.armazem_id), updated_by = v_usuario,
         encerrada_em = CASE WHEN v_picking THEN now() ELSE encerrada_em END
   WHERE id = v_hu.id;
  PERFORM public._fn_hu_evento(v_tenant, v_hu.id, v_novo, 'FECHADA', v_novo, v_usuario,
    CASE WHEN v_picking THEN 'Armazenada em picking: o estoque fica sem HU' END,
    jsonb_build_object('endereco_id', p_endereco_destino_id, 'endereco', v_end.descricao, 'itens', v_itens));

  RETURN jsonb_build_object('sucesso', true, 'status', v_novo, 'endereco', v_end.descricao, 'itens', v_n,
    'resultado', v_r->>'resultado',
    'mensagem', CASE WHEN v_picking
      THEN format('HU %s armazenada no picking %s (%s item(ns)); a HU foi desmontada.', v_hu.codigo_hu, v_end.descricao, v_n)
      ELSE format('HU %s armazenada em %s (%s item(ns)).', v_hu.codigo_hu, v_end.descricao, v_n) END);
END $function$;

CREATE OR REPLACE FUNCTION public.rpc_coletor_hu_armazenagem(p_codigo_hu text)
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
DECLARE v_ctx jsonb; v_tenant uuid; v_hu record; v_itens jsonb; v_pend int; v_end text;
BEGIN
  v_ctx := public._fn_hu_contexto(ARRAY['coletor.armazenagem:EXECUTE','coletor.armazenagem:READ']);
  IF NOT (v_ctx->>'sucesso')::boolean THEN RETURN v_ctx; END IF;
  v_tenant := (v_ctx->>'tenant_id')::uuid;
  SELECT h.* INTO v_hu FROM public.hu h
   WHERE h.tenant_id = v_tenant AND h.codigo_hu = public._fn_hu_normalizar_codigo(p_codigo_hu) AND h.id <> public.hu_padrao();
  IF NOT FOUND THEN
    RETURN jsonb_build_object('sucesso', false, 'codigo', 'NAO_ENCONTRADO', 'mensagem', 'HU não encontrada: ' || p_codigo_hu);
  END IF;
  SELECT e.descricao INTO v_end FROM public.endereco e WHERE e.id = v_hu.endereco_id;
  SELECT COALESCE(jsonb_agg(jsonb_build_object('hu_item_id', i.hu_item_id, 'produto_id', i.produto_id, 'sku', i.sku,
           'descricao', i.descricao, 'quantidade', i.quantidade, 'lote', i.lote, 'validade', i.validade,
           'liberado', i.tarefa_armz_id IS NOT NULL AND i.armz_restante >= i.quantidade)), '[]'::jsonb),
         count(*) FILTER (WHERE i.tarefa_armz_id IS NULL OR i.armz_restante < i.quantidade)
    INTO v_itens, v_pend
  FROM public._fn_hu_itens_armazenagem(v_tenant, v_hu.id) i;

  RETURN jsonb_build_object('sucesso', true,
    'hu', jsonb_build_object('hu_id', v_hu.id, 'codigo_hu', v_hu.codigo_hu, 'tipo_hu', v_hu.tipo_hu,
                             'tamanho', v_hu.tamanho, 'status', v_hu.status, 'endereco', v_end),
    'itens', v_itens,
    'pode_armazenar', v_hu.status IN ('ABERTA','FECHADA') AND jsonb_array_length(v_itens) > 0 AND v_pend = 0,
    'motivo', CASE
      WHEN v_hu.status NOT IN ('ABERTA','FECHADA') THEN format('A HU já está %s%s.', lower(v_hu.status::text),
             CASE WHEN v_end IS NOT NULL THEN ' em ' || v_end ELSE '' END)
      WHEN jsonb_array_length(v_itens) = 0 THEN 'A HU está vazia.'
      WHEN v_pend > 0 THEN format('%s item(ns) da HU ainda não foram liberados para armazenagem.', v_pend)
    END);
END $function$;

-- Grants como estavam antes
REVOKE ALL ON FUNCTION public.rpc_coletor_armazenagem_dashboard(uuid, uuid) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.rpc_coletor_armazenagem_listar_movimentos(uuid, uuid, uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.rpc_coletor_armazenagem_dashboard(uuid, uuid) TO authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.rpc_coletor_armazenagem_listar_movimentos(uuid, uuid, uuid) TO authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.rpc_coletor_armazenagem_destino(uuid, uuid, uuid, uuid, uuid, numeric) TO authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.rpc_coletor_armazenar_hu(uuid, uuid, enum_tipo_picking, numeric, numeric) TO authenticated;
GRANT EXECUTE ON FUNCTION public.rpc_coletor_hu_armazenagem(text) TO authenticated;

-- 3 · Base (20261209170000)
DROP FUNCTION IF EXISTS public._fn_armz_hu_picking(uuid, uuid, uuid);
DROP FUNCTION IF EXISTS public._fn_armz_reservar(uuid, uuid, uuid, uuid);
DROP FUNCTION IF EXISTS public._fn_armz_pulmao_avaliar(uuid, uuid, uuid, uuid);
DROP FUNCTION IF EXISTS public._fn_armz_sugerir_pulmao(uuid, uuid, uuid, uuid, integer);
DROP FUNCTION IF EXISTS public._fn_armz_pulmao_candidatos(uuid, uuid, uuid, uuid, uuid);
DROP FUNCTION IF EXISTS public._fn_armz_hu_perfil(uuid, uuid);
DROP FUNCTION IF EXISTS public._fn_armz_qtd_em_hu(uuid, uuid);
DROP TABLE IF EXISTS public.armz_reserva_endereco;
ALTER TABLE public.endereco DROP COLUMN IF EXISTS tamanho_max_hu;



-- 7 · recebimento_coletor_rpc (de recebimento_coletor_rpc/99_reversao.sql, sem BEGIN/COMMIT)
-- Reversão do pacote recebimento_coletor_rpc (só se precisar voltar).
-- As telas da versão anterior gravam direto em movimento_entrada; publique o frontend anterior junto.
DROP TRIGGER IF EXISTS trg_mov_entrada_encerrar_hus ON public.movimento_entrada;
DROP FUNCTION IF EXISTS public.trg_fn_mov_entrada_encerrar_hus();
DROP FUNCTION IF EXISTS public._fn_recebimento_encerrar_hus(uuid, uuid, uuid);
DROP FUNCTION IF EXISTS public.rpc_coletor_recebimento_resumo(uuid);
DROP FUNCTION IF EXISTS public._fn_recebimento_hus_abertas(uuid, uuid);
DROP FUNCTION IF EXISTS public.rpc_coletor_recebimento_confirmar_volumes(uuid, numeric, uuid);
DROP FUNCTION IF EXISTS public.rpc_coletor_recebimento_iniciar(uuid);
DROP FUNCTION IF EXISTS public._fn_recebimento_status_texto(text);
DROP FUNCTION IF EXISTS public._fn_recebimento_coletor_contexto();
ALTER TABLE public.movimento_entrada
  DROP COLUMN IF EXISTS total_volume_operacao_id,
  DROP COLUMN IF EXISTS total_volume_conferido_em,
  DROP COLUMN IF EXISTS total_volume_conferido_por;


-- 8 · inventario_geral_enderecos (de inventario_geral_enderecos/99_reversao.sql, sem BEGIN/COMMIT)
-- Reversão do inventário por endereço (migrations 20261130090000 … 20261208090000).
-- Uma transação. Recusa se houver inventário por endereço ainda aberto: finalize,
-- encerre com pendências ou cancele antes (o código antigo não conhece "Em apuração").
-- Devolve as treze funções à definição guardada em integracao.bkp_funcao_definicao
-- (estado da Onda 2), tira as RPCs e funções novas e o gatilho de configuração.
-- Ficam, sem uso: os valores EM_APURACAO e SUBGRUPO_PRODUTO dos enums (Postgres não
-- remove valor de enum), as colunas novas de inventario (inclusive subgrupo_produto_id e
-- os checks de modalidade/subgrupo), as tabelas inventario_endereco_rodada,
-- inventario_contagem_parte e inventario_endereco_item (histórico das contagens, com a coluna origem),
-- os eventos/origens novos aceitos nos checks e a permissão "Inventário · Encerrar
-- contagem". Ajustes de estoque feitos nesse período continuam no estoque e no ledger.


-- 0) Nada aberto no modo por endereço
DO $do$
DECLARE n int;
BEGIN
  SELECT count(*) INTO n FROM public.inventario
   WHERE modalidade_apuracao IS NOT NULL
     AND status IN ('CRIADO', 'GERANDO_TAREFAS', 'EM_CONTAGEM', 'AGUARDANDO_RECONTAGEM', 'EM_ANALISE', 'EM_APURACAO');
  IF n > 0 THEN
    RAISE EXCEPTION 'Reversão: % inventário(s) por endereço ainda abertos. Finalize, encerre ou cancele antes.', n;
  END IF;
END
$do$;

-- 1) Funções novas
DROP FUNCTION IF EXISTS public.rpc_inventario_resolver_produto(uuid, uuid, uuid, jsonb, text);
DROP FUNCTION IF EXISTS public._fn_inv_end_resumo_produtos(uuid, uuid, uuid, boolean);
DROP FUNCTION IF EXISTS public._fn_inv_ctrl_rotulo(text, date, date);
DROP FUNCTION IF EXISTS public._fn_inv_fmt_qtd(numeric);
DROP FUNCTION IF EXISTS public._fn_inv_finalizar_se_pronto(uuid);
DROP FUNCTION IF EXISTS public.rpc_inventario_acompanhamento(uuid, text);
DROP FUNCTION IF EXISTS public._fn_inv_acomp_faltando(uuid, uuid);
DO $do$
BEGIN
  IF EXISTS (SELECT 1 FROM pg_publication_tables
              WHERE pubname = 'supabase_realtime' AND schemaname = 'public' AND tablename = 'inventario_endereco_rodada') THEN
    ALTER PUBLICATION supabase_realtime DROP TABLE public.inventario_endereco_rodada;
  END IF;
END $do$;
DROP FUNCTION IF EXISTS public.rpc_coletor_inventario_cards(uuid[]);
DROP FUNCTION IF EXISTS public.rpc_coletor_inventario_enderecos_a_contar(uuid);
DROP FUNCTION IF EXISTS public.rpc_inventario_preview_escopo(uuid, text, uuid, uuid, uuid);
DROP FUNCTION IF EXISTS public.rpc_coletor_inventario_enderecos_situacao(uuid);
DROP FUNCTION IF EXISTS public.rpc_coletor_inventario_endereco_abrir(uuid, numeric, uuid);
DROP FUNCTION IF EXISTS public.rpc_coletor_inventario_endereco_parte(uuid, text, numeric, text, date, date, uuid);
DROP FUNCTION IF EXISTS public.rpc_coletor_inventario_endereco_desfazer_parte(uuid);
DROP FUNCTION IF EXISTS public.rpc_coletor_inventario_endereco_resumo(uuid);
DROP FUNCTION IF EXISTS public.rpc_coletor_inventario_endereco_fechar(uuid, uuid);
DROP FUNCTION IF EXISTS public.rpc_inventario_encerrar_contagem(uuid, text);
DROP FUNCTION IF EXISTS public.rpc_inventario_apuracao(uuid, text, text, integer, integer);
DROP FUNCTION IF EXISTS public.rpc_inventario_apuracao_endereco(uuid, uuid);
DROP FUNCTION IF EXISTS public.rpc_inventario_apuracao_decidir(uuid, text, text, uuid[]);
DROP FUNCTION IF EXISTS public.rpc_inventario_endereco_supervisor(uuid, uuid, text, text);
DROP FUNCTION IF EXISTS public.rpc_inventario_endereco_supervisor_abrir(uuid, numeric, boolean);
DROP FUNCTION IF EXISTS public.rpc_inventario_config_recontagem(uuid, boolean, text);
DROP FUNCTION IF EXISTS public._fn_inv_end_abrir_rodada(uuid, uuid, uuid, numeric);
DROP FUNCTION IF EXISTS public._fn_inv_end_sugeridos(uuid, uuid);
DROP FUNCTION IF EXISTS public._fn_inv_end_esperados(uuid, uuid, uuid);
DROP FUNCTION IF EXISTS public._fn_inv_end_sugeridos_escopo(uuid, uuid, uuid, text, uuid, uuid, uuid);
DROP FUNCTION IF EXISTS public._fn_inv_escopo_json(uuid);
DROP FUNCTION IF EXISTS public._fn_inv_escopo_ok(uuid, uuid, uuid);
DROP FUNCTION IF EXISTS public._fn_inv_endereco_no_escopo(uuid, uuid);
DROP TABLE IF EXISTS public.inventario_escopo_produto;
DROP FUNCTION IF EXISTS public._fn_inv_produto_no_escopo(uuid, uuid);
DROP FUNCTION IF EXISTS public._fn_inv_no_escopo(text, uuid, uuid, uuid, uuid, uuid, uuid);
DROP FUNCTION IF EXISTS public._fn_inv_end_descartar_abertos(uuid, uuid, uuid, text);
DROP FUNCTION IF EXISTS public._fn_inv_end_liberar_todos(uuid, uuid);
DROP FUNCTION IF EXISTS public._fn_inv_end_aceitar_item(uuid, uuid, uuid);
DROP FUNCTION IF EXISTS public._fn_inv_end_descartar_rodada(uuid, uuid, uuid, text);
DROP FUNCTION IF EXISTS public._fn_inv_end_fechar_rodada(uuid, uuid, uuid, text, text);
DROP FUNCTION IF EXISTS public._fn_inv_end_finalizar_item(uuid, numeric, uuid, boolean);
DROP FUNCTION IF EXISTS public._fn_inv_end_atribuir(uuid, uuid, uuid, uuid);
DROP FUNCTION IF EXISTS public._fn_inv_end_liberar(uuid, uuid, uuid);
DROP FUNCTION IF EXISTS public._fn_inv_end_rotulo(uuid);
DROP FUNCTION IF EXISTS public._fn_inv_end_enderecos(uuid, uuid, uuid);
DROP FUNCTION IF EXISTS public._fn_inv_end_regra(text, integer, numeric, numeric, numeric, numeric, numeric, numeric);
DROP FUNCTION IF EXISTS public._fn_inv_end_dentro(numeric, numeric, numeric, numeric);
DROP FUNCTION IF EXISTS public.fn_seed_permissao_inventario_encerrar_contagem(uuid);
DROP TRIGGER IF EXISTS trg_inventario_apuracao_imutavel ON public.inventario;
DROP FUNCTION IF EXISTS public.tg_inventario_apuracao_imutavel();

-- 2) fn_criar_inventario_v2 volta para a assinatura de 19 parâmetros
DROP FUNCTION IF EXISTS public.fn_criar_inventario_v2(uuid,uuid,uuid,uuid,text,enum_tipo_inventario,enum_execucao_inventario,boolean,date,uuid,uuid,uuid,uuid,enum_criterio_selecao_inventario,enum_curva,integer,boolean,date,date,text,numeric,numeric,boolean,uuid);
DROP FUNCTION IF EXISTS public.fn_criar_inventario_v2(uuid,uuid,uuid,uuid,text,enum_tipo_inventario,enum_execucao_inventario,boolean,date,uuid,uuid,uuid,uuid,enum_criterio_selecao_inventario,enum_curva,integer,boolean,date,date,text,numeric,numeric,boolean);

-- 3) Funções trocadas: volta ao que estava antes deste pacote
DO $do$
DECLARE r record; n int := 0;
BEGIN
  FOR r IN SELECT DISTINCT ON (funcao) funcao, definicao
             FROM integracao.bkp_funcao_definicao
            WHERE motivo = 'Antes de inventario_geral_enderecos'
            ORDER BY funcao, criado_em DESC LOOP
    EXECUTE r.definicao;
    n := n + 1;
  END LOOP;
  IF n <> 13 THEN
    RAISE EXCEPTION 'Reversão: esperadas 13 definições guardadas, encontradas %', n;
  END IF;
END
$do$;
REVOKE ALL ON FUNCTION public.fn_criar_inventario_v2(uuid,uuid,uuid,uuid,text,enum_tipo_inventario,enum_execucao_inventario,boolean,date,uuid,uuid,uuid,uuid,enum_criterio_selecao_inventario,enum_curva,integer,boolean,date,date) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.fn_criar_inventario_v2(uuid,uuid,uuid,uuid,text,enum_tipo_inventario,enum_execucao_inventario,boolean,date,uuid,uuid,uuid,uuid,enum_criterio_selecao_inventario,enum_curva,integer,boolean,date,date) TO authenticated, service_role;

-- 4) Lista de inventários como a Onda 2 deixou (sem modalidade; "Em apuração" não existia)
DROP VIEW IF EXISTS public.vw_inventario_lista;
CREATE VIEW public.vw_inventario_lista WITH (security_invoker = true) AS
 SELECT i.id, i.tenant_id, i.empresa_id, i.armazem_id, i.numero_inventario, i.tipo_inventario, i.descricao, i.status,
    i.criado_em, i.criado_por, i.total_itens, i.total_divergencias, i.acuracidade, i.origem, i.tipo_execucao, i.observacao,
    u.login AS criado_por_nome,
        CASE
            WHEN i.status = ANY (ARRAY['CRIADO'::enum_status_inventario, 'GERANDO_TAREFAS'::enum_status_inventario, 'EM_CONTAGEM'::enum_status_inventario, 'AGUARDANDO_RECONTAGEM'::enum_status_inventario, 'EM_ANALISE'::enum_status_inventario]) THEN floor(EXTRACT(epoch FROM now() - COALESCE(i.iniciado_em, i.criado_em)) / 86400::numeric)::integer
            ELSE NULL::integer
        END AS dias_aberto,
    COALESCE(cfg.prazo, 7) AS prazo_alerta_dias,
    (i.status = ANY (ARRAY['CRIADO'::enum_status_inventario, 'GERANDO_TAREFAS'::enum_status_inventario, 'EM_CONTAGEM'::enum_status_inventario, 'AGUARDANDO_RECONTAGEM'::enum_status_inventario, 'EM_ANALISE'::enum_status_inventario])) AND (now() - COALESCE(i.iniciado_em, i.criado_em)) > make_interval(days => COALESCE(cfg.prazo, 7)) AS prazo_excedido
   FROM inventario i
     LEFT JOIN usuario u ON u.id = i.criado_por
     LEFT JOIN LATERAL ( SELECT ac.inventario_prazo_alerta_dias AS prazo
           FROM armazem_config ac
          WHERE ac.armazem_id = i.armazem_id AND ac.tenant_id = i.tenant_id
          ORDER BY ac.ativo DESC, ac.updated_at DESC NULLS LAST
         LIMIT 1) cfg ON true
  WHERE i.tenant_id = get_current_tenant();
GRANT SELECT, INSERT, UPDATE, DELETE, TRUNCATE, REFERENCES, TRIGGER ON public.vw_inventario_lista TO anon, authenticated, service_role;


-- Limpeza opcional (apaga o histórico das contagens por endereço; rode à parte se quiser):
-- DROP TABLE public.inventario_contagem_parte, public.inventario_endereco_item, public.inventario_endereco_rodada;
-- ALTER TABLE public.inventario DROP CONSTRAINT inventario_modalidade_apuracao_check, DROP CONSTRAINT inventario_tolerancia_check,
--   DROP COLUMN modalidade_apuracao, DROP COLUMN tolerancia_pct, DROP COLUMN tolerancia_unidades,
--   DROP COLUMN permite_mesmo_operador_recontagem, DROP COLUMN contagem_encerrada_em, DROP COLUMN contagem_encerrada_por;


-- 9 · inventario_erp (de inventario_erp/99_reversao.sql, sem BEGIN/COMMIT)
-- =====================================================================
-- Reversão · Inventário → ERP (migrations 20261201090000 e 20261201090100)
-- Volta as funções do motor às cópias guardadas em integracao.bkp_funcao_definicao
-- (motivo 'Antes de inventario_erp'), remove o evento, as tabelas e a coluna da lista.
-- Apaga os eventos e execuções da entidade inventario (sem eles as listas fechadas voltam).
-- =====================================================================

DROP TRIGGER IF EXISTS trg_zz_retorno_inventario ON public.inventario;
DROP TRIGGER IF EXISTS trg_zz_retorno_execucao_inventario ON integracao.retorno_execucao;

DO $$
DECLARE b record; n integer := 0;
BEGIN
  FOR b IN SELECT DISTINCT ON (funcao) funcao, definicao FROM integracao.bkp_funcao_definicao
            WHERE motivo = 'Antes de inventario_erp' ORDER BY funcao, criado_em LOOP
    EXECUTE b.definicao;
    n := n + 1;
  END LOOP;
  IF n <> 6 THEN RAISE EXCEPTION 'Esperava 6 funções guardadas, achei %', n; END IF;
END $$;

DELETE FROM integracao.retorno_execucao WHERE entidade = 'inventario';
DELETE FROM integracao.retorno_evento WHERE entidade = 'inventario';
DELETE FROM integracao.retorno_fluxo WHERE evento = 'inventario.finalizado';
DELETE FROM integracao.retorno_evento_catalogo WHERE codigo = 'inventario.finalizado';

DO $$
DECLARE t text;
BEGIN
  FOREACH t IN ARRAY ARRAY['retorno_evento_catalogo', 'retorno_evento', 'retorno_execucao'] LOOP
    EXECUTE format('ALTER TABLE integracao.%I DROP CONSTRAINT IF EXISTS %I', t, t || '_entidade_check');
    EXECUTE format('ALTER TABLE integracao.%I ADD CONSTRAINT %I CHECK (entidade = ANY (ARRAY[%L, %L, %L, %L]))',
                   t, t || '_entidade_check', 'documento_entrada', 'documento_saida', 'movimentacao_interna', 'cadastro_importacao');
  END LOOP;
END $$;

DROP VIEW IF EXISTS public.vw_inventario_lista;
CREATE VIEW public.vw_inventario_lista WITH (security_invoker = true) AS
 SELECT i.id, i.tenant_id, i.empresa_id, i.armazem_id, i.numero_inventario, i.tipo_inventario, i.descricao, i.status,
    i.criado_em, i.criado_por, i.total_itens, i.total_divergencias, i.acuracidade, i.origem, i.tipo_execucao, i.observacao,
    u.login AS criado_por_nome,
        CASE
            WHEN i.status = ANY (ARRAY['CRIADO'::enum_status_inventario, 'GERANDO_TAREFAS'::enum_status_inventario, 'EM_CONTAGEM'::enum_status_inventario, 'AGUARDANDO_RECONTAGEM'::enum_status_inventario, 'EM_ANALISE'::enum_status_inventario, 'EM_APURACAO'::enum_status_inventario]) THEN floor(EXTRACT(epoch FROM now() - COALESCE(i.iniciado_em, i.criado_em)) / 86400::numeric)::integer
            ELSE NULL::integer
        END AS dias_aberto,
    COALESCE(cfg.prazo, 7) AS prazo_alerta_dias,
    (i.status = ANY (ARRAY['CRIADO'::enum_status_inventario, 'GERANDO_TAREFAS'::enum_status_inventario, 'EM_CONTAGEM'::enum_status_inventario, 'AGUARDANDO_RECONTAGEM'::enum_status_inventario, 'EM_ANALISE'::enum_status_inventario, 'EM_APURACAO'::enum_status_inventario])) AND (now() - COALESCE(i.iniciado_em, i.criado_em)) > make_interval(days => COALESCE(cfg.prazo, 7)) AS prazo_excedido,
    i.modalidade_apuracao
   FROM inventario i
     LEFT JOIN usuario u ON u.id = i.criado_por
     LEFT JOIN LATERAL ( SELECT ac.inventario_prazo_alerta_dias AS prazo
           FROM armazem_config ac
          WHERE ac.armazem_id = i.armazem_id AND ac.tenant_id = i.tenant_id
          ORDER BY ac.ativo DESC, ac.updated_at DESC NULLS LAST
         LIMIT 1) cfg ON true
  WHERE i.tenant_id = get_current_tenant();
GRANT SELECT ON public.vw_inventario_lista TO authenticated;

DROP FUNCTION IF EXISTS public.rpc_inventario_integracao(uuid);
DROP FUNCTION IF EXISTS integracao.trg_retorno_execucao_inventario();
DROP FUNCTION IF EXISTS integracao._fn_inventario_marcar_itens(uuid);
DROP FUNCTION IF EXISTS integracao._fn_inventario_integracao_recalcular(uuid);
DROP FUNCTION IF EXISTS integracao.trg_retorno_inventario();
DROP FUNCTION IF EXISTS integracao.fn_retorno_inventario_emitir(uuid, text);
DROP FUNCTION IF EXISTS integracao.fn_retorno_contexto_inventario(uuid);
DROP FUNCTION IF EXISTS public._fn_inventario_erp_montar(uuid);
DROP FUNCTION IF EXISTS public._fn_inventario_erp_motivo_texto(text);
DROP FUNCTION IF EXISTS public._fn_inventario_erp_calcular(uuid);
DROP FUNCTION IF EXISTS public._fn_inventario_erp_elegivel(uuid);
DROP TABLE IF EXISTS public.inventario_erp_item;
DROP TABLE IF EXISTS public.inventario_integracao;



-- 10 · inventario_onda2 (de inventario_onda2/99_reversao.sql, sem BEGIN/COMMIT)
-- Reversão da Onda 2 do inventário (migrations 20261129170000 … 20261129170500).
-- Uma transação. Devolve as nove funções à definição guardada em
-- integracao.bkp_funcao_definicao (estado da Onda 1), reabre as três funções
-- fechadas para o usuário logado e remove o que a Onda 2 criou.
-- Fica: o valor CANCELADO do enum (Postgres não remove valor de enum) e os
-- inventários já cancelados, que continuam CANCELADO (a Onda 1 não tem saída
-- desse status). A coluna armazem_config.inventario_prazo_alerta_dias e a
-- permissão "Inventário · Supervisão" ficam sem uso (remova à parte se quiser).
-- Ajustes de estoque feitos nesse período continuam no estoque e no ledger.


-- 1) Funções novas
DROP FUNCTION IF EXISTS public.rpc_inventario_zerar_nao_contados(uuid, integer, text, text, integer, integer, integer, integer);

-- 2) Funções trocadas: volta ao que estava antes da Onda 2
DO $do$
DECLARE r record; n int := 0;
BEGIN
  FOR r IN SELECT DISTINCT ON (funcao) funcao, definicao
             FROM integracao.bkp_funcao_definicao
            WHERE motivo = 'Antes de inventario_onda2'
            ORDER BY funcao, criado_em DESC LOOP
    EXECUTE r.definicao;
    n := n + 1;
  END LOOP;
  IF n <> 9 THEN
    RAISE EXCEPTION 'Reversão: esperadas 9 definições guardadas, encontradas %', n;
  END IF;
END
$do$;
-- (pg_get_functiondef guarda SECURITY INVOKER/DEFINER: trg_tarefa_execucao_estoque e
--  tg_inventario_validar_status voltam como estavam)

-- 3) Lista de inventários como antes (sem dias em aberto nem alerta de prazo)
DROP VIEW IF EXISTS public.vw_inventario_lista;
CREATE VIEW public.vw_inventario_lista WITH (security_invoker = true) AS
 SELECT i.id, i.tenant_id, i.empresa_id, i.armazem_id, i.numero_inventario, i.tipo_inventario,
    i.descricao, i.status, i.criado_em, i.criado_por, i.total_itens, i.total_divergencias,
    i.acuracidade, i.origem, i.tipo_execucao, i.observacao, u.login AS criado_por_nome
   FROM inventario i
     LEFT JOIN usuario u ON u.id = i.criado_por
  WHERE i.tenant_id = get_current_tenant();
GRANT SELECT, INSERT, UPDATE, DELETE, TRUNCATE, REFERENCES, TRIGGER ON public.vw_inventario_lista TO anon, authenticated, service_role;

-- 4) Funções auxiliares
DROP FUNCTION IF EXISTS public._fn_inventario_contexto_acao(text);
DROP FUNCTION IF EXISTS public._fn_inventario_itens_ajustados(uuid, uuid);
DROP FUNCTION IF EXISTS public._fn_inventario_fechar(uuid, uuid, uuid);
DROP FUNCTION IF EXISTS public._fn_inventario_cancelar_tarefas(uuid, uuid, text);
DROP FUNCTION IF EXISTS public._fn_inventario_cobertura_geral(uuid, uuid);
DROP FUNCTION IF EXISTS public._fn_inventario_aberto_no_armazem(uuid, uuid, uuid, boolean);
DROP FUNCTION IF EXISTS public._fn_inventario_par_em_outro(uuid, uuid, uuid, uuid);
DROP FUNCTION IF EXISTS public.fn_seed_permissao_inventario_supervisao(uuid);

-- 5) Histórico: volta a aceitar só os eventos da Onda 1
DELETE FROM public.inventario_evento WHERE evento = 'ZERADOS_EM_LOTE';
ALTER TABLE public.inventario_evento DROP CONSTRAINT IF EXISTS inventario_evento_evento_check;
ALTER TABLE public.inventario_evento ADD CONSTRAINT inventario_evento_evento_check
  CHECK (evento IN ('STATUS_ALTERADO', 'DIVERGENCIA_RESOLVIDA'));

-- 6) Reabre as três funções como estavam
GRANT EXECUTE ON FUNCTION public.processar_movimento_estoque(uuid) TO authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.fn_inventario_finalizar_conferencia_endereco(uuid, uuid, uuid, numeric, text, date, date, uuid, uuid) TO authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.fn_criar_inventario(uuid, uuid, uuid, uuid, text, enum_tipo_inventario, enum_execucao_inventario, uuid, uuid, uuid, uuid, integer, uuid) TO authenticated, service_role;

NOTIFY pgrst, 'reload schema';


-- 11 · inventario_onda1 (de inventario_onda1/99_reversao.sql, sem BEGIN/COMMIT)
-- Reversão da Onda 1 do inventário (migrations 20261129130000 … 20261129130300).
-- Uma transação. Devolve as três funções de contagem à definição guardada em
-- integracao.bkp_funcao_definicao e remove o que a Onda 1 criou.
-- Descarta: histórico de status/divergência (inventario_evento), chaves de operação
-- (inventario_operacao) e a coluna tarefa_execucao.contagem. Ajustes de estoque feitos por
-- resolução de divergência continuam no estoque e no ledger (são movimentos normais tipo 6).


-- 1) RPCs e gatilhos novos
DROP FUNCTION IF EXISTS public.rpc_inventario_itens(uuid, text, integer, integer, integer, integer, text, text, boolean, integer, integer);
DROP FUNCTION IF EXISTS public.rpc_inventario_resolver_divergencia(uuid, numeric, text);
DROP FUNCTION IF EXISTS public.rpc_inventario_alterar_status(uuid, text, text);
DROP TRIGGER IF EXISTS trg_inventario_validar_status ON public.inventario;
DROP TRIGGER IF EXISTS trg_inventario_registrar_status ON public.inventario;
DROP FUNCTION IF EXISTS public.tg_inventario_validar_status();
DROP FUNCTION IF EXISTS public.tg_inventario_registrar_status();

-- 2) Funções de contagem: tira as novas assinaturas e recria as antigas
DROP FUNCTION IF EXISTS public.fn_inventario_registrar_contagem(uuid, uuid, uuid, integer, numeric, uuid, text, date, date, uuid, uuid);
DROP FUNCTION IF EXISTS public.fn_inventario_contagem_livre(uuid, uuid, uuid, numeric, text, numeric, text, date, date, uuid);

DO $do$
DECLARE r record; n int := 0;
BEGIN
  FOR r IN SELECT DISTINCT ON (funcao) funcao, definicao
             FROM integracao.bkp_funcao_definicao
            WHERE motivo = 'Antes de inventario_onda1'
            ORDER BY funcao, criado_em DESC LOOP
    EXECUTE r.definicao;
    n := n + 1;
  END LOOP;
  IF n <> 3 THEN
    RAISE EXCEPTION 'Reversão: esperadas 3 definições guardadas, encontradas %', n;
  END IF;
END
$do$;

REVOKE ALL ON FUNCTION public.fn_inventario_registrar_contagem(uuid, uuid, uuid, integer, numeric, uuid, text, date, date, uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.fn_inventario_registrar_contagem(uuid, uuid, uuid, integer, numeric, uuid, text, date, date, uuid) TO authenticated, service_role;
REVOKE ALL ON FUNCTION public.fn_inventario_contagem_livre(uuid, uuid, uuid, numeric, text, numeric, text, date, date) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.fn_inventario_contagem_livre(uuid, uuid, uuid, numeric, text, numeric, text, date, date) TO authenticated, service_role;

-- 3) Auxiliares e estrutura
DROP FUNCTION IF EXISTS public._fn_inventario_tentar_finalizar(uuid, uuid, uuid);
DROP FUNCTION IF EXISTS public._fn_inventario_liberar_endereco(uuid, uuid, uuid);
DROP FUNCTION IF EXISTS public._fn_inventario_transicao_permitida(text, text);
DROP FUNCTION IF EXISTS public._fn_inventario_contexto(text[]);
DROP TABLE IF EXISTS public.inventario_operacao;
DROP TABLE IF EXISTS public.inventario_evento;
ALTER TABLE public.tarefa_execucao DROP COLUMN IF EXISTS contagem;



-- 12 · funções criadas pela release que sobraram
DO $rev$
DECLARE s text;
BEGIN
  FOREACH s IN ARRAY ARRAY['integracao._fn_inventario_integracao_recalcular(p_id uuid)', 'integracao._fn_inventario_marcar_itens(p_execucao_id uuid)', 'integracao.fn_retorno_contexto_inventario(p_id uuid)', 'integracao.fn_retorno_inventario_emitir(p_id uuid, p_evento text)', 'integracao.trg_retorno_execucao_inventario()', 'integracao.trg_retorno_inventario()', 'public._fn_abast_ao_cancelar(p_tarefa uuid)', 'public._fn_abast_armazem(p_tenant uuid, p_armazem uuid)', 'public._fn_abast_assumir(p_tarefa uuid, p_usuario uuid)', 'public._fn_abast_cancelar_tarefas(p_tenant uuid, p_tarefas uuid[], p_usuario uuid)', 'public._fn_abast_config(p_tenant uuid, p_armazem uuid)', 'public._fn_abast_contexto(p_permissoes text[])', 'public._fn_abast_criar_tarefa_devolver(p_tarefa uuid, p_usuario uuid)', 'public._fn_abast_endereco_por_codigo(p_tenant uuid, p_armazem uuid, p_codigo text)', 'public._fn_abast_entregar(p_tarefa uuid, p_usuario uuid, p_picking uuid, p_qtd numeric)', 'public._fn_abast_gerar(p_tenant uuid, p_empresa uuid, p_armazem uuid, p_tipo text, p_pickings uuid[], p_usuario uuid, p_quantidade_minima numeric, p_origem_tarefa uuid, p_observacao text, p_atribuir_a uuid)', 'public._fn_abast_hu_item_baixar(p_hu uuid, p_produto uuid, p_lote text, p_validade date, p_fabricacao date, p_qtd numeric)', 'public._fn_abast_hu_por_codigo(p_tenant uuid, p_codigo text)', 'public._fn_abast_item_json(p_tarefa uuid)', 'public._fn_abast_liberar(p_tarefa uuid, p_tipo text, p_linha uuid)', 'public._fn_abast_motivo_mistura(p_codigos jsonb)', 'public._fn_abast_mover(p_tarefa_exec uuid, p_tarefa_reserva uuid, p_usuario uuid, p_linha uuid, p_qtd numeric, p_destino uuid, p_hu_destino uuid, p_bloquear_destino boolean, p_sistema boolean, OUT execucao_id uuid, OUT linha_destino_id uuid)', 'public._fn_abast_op_gravar(p_tenant uuid, p_id_operacao uuid, p_rpc text, p_resposta jsonb)', 'public._fn_abast_op_ler(p_tenant uuid, p_id_operacao uuid)', 'public._fn_abast_permissao_etapa(p_etapa text, p_modo_execucao text, p_exige boolean)', 'public._fn_abast_recalcular(p_abastecimento uuid)', 'public._fn_abast_reservar(p_tarefa uuid, p_linha uuid, p_tipo text, p_qtd numeric)', 'public._fn_abast_reservar_hu_resto(p_tarefa uuid, p_somente_conferir boolean)', 'public._fn_abast_resolver(p_tenant uuid, p_tarefa uuid, OUT tarefa_principal uuid, OUT etapa_coletor text)', 'public._fn_abast_sugerir(p_tenant uuid, p_empresa uuid, p_armazem uuid, p_tipo text, p_pickings uuid[], p_produtos uuid[], p_quantidade_minima numeric)', 'public._fn_armz_coletor_recusa_contexto(p_ctx jsonb)', 'public._fn_armz_hu_armazem(p_hu uuid)', 'public._fn_armz_hu_perfil(p_tenant uuid, p_hu uuid)', 'public._fn_armz_hu_picking(p_tenant uuid, p_hu uuid, p_endereco uuid)', 'public._fn_armz_pulmao_avaliar(p_tenant uuid, p_armazem uuid, p_hu uuid, p_endereco uuid)', 'public._fn_armz_pulmao_candidatos(p_tenant uuid, p_armazem uuid, p_hu uuid, p_produto uuid, p_endereco uuid)', 'public._fn_armz_qtd_em_hu(p_tenant uuid, p_mei uuid)', 'public._fn_armz_reservar(p_tenant uuid, p_endereco uuid, p_hu uuid, p_usuario uuid)', 'public._fn_armz_sugerir_pulmao(p_tenant uuid, p_armazem uuid, p_hu uuid, p_produto uuid, p_limite integer)', 'public._fn_endereco_eh_staging(p_endereco uuid)', 'public._fn_hu_item_acima_pallet()', 'public._fn_hu_ocupacao(p_tenant uuid, p_hu uuid)', 'public._fn_hu_padrao_pallet(p_produto uuid)', 'public._fn_inv_acomp_faltando(p_tenant_id uuid, p_inventario_id uuid)', 'public._fn_inv_ctrl_rotulo(p_lote text, p_validade date, p_fabricacao date)', 'public._fn_inv_end_abrir_rodada(p_tenant_id uuid, p_usuario_id uuid, p_inventario_id uuid, p_endereco_codigo numeric)', 'public._fn_inv_end_aceitar_item(p_tenant_id uuid, p_tarefa_id uuid, p_usuario_id uuid)', 'public._fn_inv_end_atribuir(p_tenant_id uuid, p_empresa_id uuid, p_tarefa_id uuid, p_usuario_id uuid)', 'public._fn_inv_end_dentro(p_a numeric, p_b numeric, p_pct numeric, p_un numeric)', 'public._fn_inv_end_descartar_abertos(p_tenant_id uuid, p_inventario_id uuid, p_usuario_id uuid, p_motivo text)', 'public._fn_inv_end_descartar_rodada(p_tenant_id uuid, p_rodada_id uuid, p_usuario_id uuid, p_motivo text)', 'public._fn_inv_end_enderecos(p_tenant_id uuid, p_inventario_id uuid, p_endereco_id uuid)', 'public._fn_inv_end_esperados(p_tenant_id uuid, p_inventario_id uuid, p_endereco_id uuid)', 'public._fn_inv_end_fechar_rodada(p_tenant_id uuid, p_rodada_id uuid, p_usuario_id uuid, p_origem text, p_motivo text)', 'public._fn_inv_end_finalizar_item(p_tarefa_id uuid, p_valor numeric, p_execucao_id uuid, p_atualiza boolean)', 'public._fn_inv_end_liberar(p_tenant_id uuid, p_inventario_id uuid, p_endereco_id uuid)', 'public._fn_inv_end_liberar_todos(p_tenant_id uuid, p_inventario_id uuid)', 'public._fn_inv_end_regra(p_modalidade text, p_rodada integer, p_saldo numeric, p_c1 numeric, p_c2 numeric, p_c3 numeric, p_pct numeric, p_un numeric, OUT acao text, OUT valor_final numeric)', 'public._fn_inv_end_resumo_produtos(p_tenant_id uuid, p_inventario_id uuid, p_endereco_id uuid, p_so_com_divergencia boolean)', 'public._fn_inv_end_rotulo(p_endereco_id uuid)', 'public._fn_inv_end_sugeridos(p_tenant_id uuid, p_inventario_id uuid)', 'public._fn_inv_end_sugeridos_escopo(p_tenant_id uuid, p_empresa_id uuid, p_armazem_id uuid, p_tipo text, p_produto_id uuid, p_grupo_id uuid, p_subgrupo_id uuid)', 'public._fn_inv_endereco_no_escopo(p_inventario_id uuid, p_endereco_id uuid)', 'public._fn_inv_escopo_json(p_inventario_id uuid)', 'public._fn_inv_escopo_ok(p_inventario_id uuid, p_endereco_id uuid, p_produto_id uuid)', 'public._fn_inv_finalizar_se_pronto(p_inventario_id uuid)', 'public._fn_inv_fmt_qtd(p numeric)', 'public._fn_inv_no_escopo(p_tipo text, p_esc_produto uuid, p_esc_grupo uuid, p_esc_subgrupo uuid, p_produto uuid, p_grupo uuid, p_subgrupo uuid)', 'public._fn_inv_produto_no_escopo(p_inventario_id uuid, p_produto_id uuid)', 'public._fn_inventario_aberto_no_armazem(p_tenant_id uuid, p_armazem_id uuid, p_excluir uuid, p_so_geral boolean)', 'public._fn_inventario_cancelar_tarefas(p_tenant_id uuid, p_inventario_id uuid, p_origem text)', 'public._fn_inventario_cobertura_geral(p_tenant_id uuid, p_inventario_id uuid)', 'public._fn_inventario_contexto(p_permissoes text[])', 'public._fn_inventario_contexto_acao(p_sufixo text)', 'public._fn_inventario_erp_calcular(p_inventario_id uuid)', 'public._fn_inventario_erp_elegivel(p_inventario_id uuid)', 'public._fn_inventario_erp_montar(p_inventario_id uuid)', 'public._fn_inventario_erp_motivo_texto(p_motivo text)', 'public._fn_inventario_fechar(p_tenant_id uuid, p_inventario_id uuid, p_usuario_id uuid)', 'public._fn_inventario_itens_ajustados(p_tenant_id uuid, p_inventario_id uuid)', 'public._fn_inventario_liberar_endereco(p_tenant_id uuid, p_endereco_id uuid, p_tarefa_id uuid)', 'public._fn_inventario_par_em_outro(p_tenant_id uuid, p_endereco_id uuid, p_produto_id uuid, p_excluir uuid)', 'public._fn_inventario_tentar_finalizar(p_tenant_id uuid, p_inventario_id uuid, p_usuario_id uuid)', 'public._fn_inventario_transicao_permitida(p_de text, p_para text)', 'public._fn_picking_aceita(p_tenant_id uuid, p_armazem_id uuid, p_produto_id uuid, p_endereco_id uuid, p_lote text, p_validade date, p_quantidade numeric)', 'public._fn_produto_aceita_fracao(p_produto uuid)', 'public._fn_recebimento_coletor_contexto()', 'public._fn_recebimento_encerrar_hus(p_tenant uuid, p_movimento uuid, p_usuario uuid)', 'public._fn_recebimento_hus_abertas(p_tenant uuid, p_movimento uuid)', 'public._fn_recebimento_liberar_armz_avaliar(p_tenant_id uuid, p_movimento_entrada_id uuid, p_usuario_id uuid)', 'public._fn_recebimento_status_texto(p_status text)', 'public.fn_criar_inventario_v2(p_tenant_id uuid, p_empresa_id uuid, p_armazem_id uuid, p_usuario_id uuid, p_descricao text, p_tipo_inventario enum_tipo_inventario, p_tipo_execucao enum_execucao_inventario, p_bloquear_movimentacao boolean, p_data_planejada date, p_zona_atividade_id uuid, p_endereco_id uuid, p_produto_id uuid, p_grupo_produto_id uuid, p_criterio_selecao enum_criterio_selecao_inventario, p_curva enum_curva, p_max_enderecos_dia integer, p_priorizar_picking boolean, p_data_inicio_analise date, p_data_fim_analise date, p_modalidade_apuracao text, p_tolerancia_pct numeric, p_tolerancia_unidades numeric, p_permite_mesmo_operador_recontagem boolean, p_subgrupo_produto_id uuid)', 'public.fn_inventario_contagem_livre(p_tenant_id uuid, p_inventario_id uuid, p_usuario_id uuid, p_endereco_codigo numeric, p_ean text, p_quantidade numeric, p_lote text, p_validade date, p_fabricacao date, p_id_operacao uuid)', 'public.fn_inventario_registrar_contagem(p_tenant_id uuid, p_tarefa_id uuid, p_usuario uuid, p_contagem integer, p_quantidade numeric, p_endereco_origem_id uuid, p_lote text, p_validade date, p_fabricacao date, p_hu uuid, p_id_operacao uuid)', 'public.fn_seed_permissao_inventario_encerrar_contagem(p_tenant_id uuid)', 'public.fn_seed_permissao_inventario_supervisao(p_tenant_id uuid)', 'public.fn_seed_permissoes_abastecimento(p_tenant_id uuid)', 'public.fn_seed_permissoes_coletor_acoes(p_tenant_id uuid)', 'public.fn_seed_tipos_tarefa_abastecimento(p_tenant_id uuid)', 'public.rpc_abastecimento_cancelar(p_abastecimento_id uuid, p_motivo text)', 'public.rpc_abastecimento_cancelar_tarefa(p_tarefa_id uuid)', 'public.rpc_abastecimento_detalhe(p_abastecimento_id uuid)', 'public.rpc_abastecimento_fila(p_armazem_id uuid, p_tipo text, p_busca text, p_limit integer, p_offset integer)', 'public.rpc_abastecimento_gerar(p_armazem_id uuid, p_tipo text, p_pickings uuid[], p_id_operacao uuid, p_atribuir_a uuid, p_observacao text, p_esperado jsonb, p_quantidade_minima numeric)', 'public.rpc_abastecimento_necessidades(p_armazem_id uuid)', 'public.rpc_abastecimento_operadores()', 'public.rpc_abastecimento_painel(p_armazem_id uuid, p_status text[], p_tipo text, p_data_de date, p_data_ate date, p_limit integer, p_offset integer)', 'public.rpc_abastecimento_simular(p_armazem_id uuid, p_tipo text, p_produtos uuid[], p_pickings uuid[])', 'public.rpc_coletor_abast_assumir(p_tarefa_id uuid)', 'public.rpc_coletor_abast_conferir_origem(p_tarefa_id uuid, p_codigo text)', 'public.rpc_coletor_abast_descer(p_tarefa_id uuid, p_codigo_staging text, p_modo text, p_id_operacao uuid)', 'public.rpc_coletor_abast_devolver(p_tarefa_id uuid, p_codigo text, p_tamanho text, p_id_operacao uuid)', 'public.rpc_coletor_abast_devolver_opcoes(p_tarefa_id uuid, p_tamanho text)', 'public.rpc_coletor_abast_entregar(p_tarefa_id uuid, p_codigo_picking text, p_quantidade numeric, p_id_operacao uuid)', 'public.rpc_coletor_abast_listar(p_armazem_id uuid, p_etapa text)', 'public.rpc_coletor_abast_sair(p_tarefa_id uuid)', 'public.rpc_coletor_armazenagem_movimento(p_movimento_entrada_id uuid)', 'public.rpc_coletor_armz_documento_cancelado(p_tarefa_id uuid)', 'public.rpc_coletor_armz_hu_conferir_endereco(p_hu_id uuid, p_codigo text)', 'public.rpc_coletor_armz_ler_endereco(p_codigo text, p_tarefa_id uuid, p_destino_tipo text, p_origem_cancelamento_id uuid)', 'public.rpc_coletor_armz_registrar_sugestao(p_tarefa_id uuid, p_endereco_escolhido_id uuid, p_endereco_recomendado_id uuid, p_endereco_destino_id uuid, p_motivo text, p_quantidade numeric, p_lote text, p_id_operacao uuid)', 'public.rpc_coletor_hu_montagem(p_hu_id uuid, p_produto_id uuid)', 'public.rpc_coletor_inventario_cards(p_inventario_ids uuid[])', 'public.rpc_coletor_inventario_endereco_abrir(p_inventario_id uuid, p_endereco_codigo numeric, p_id_operacao uuid)', 'public.rpc_coletor_inventario_endereco_desfazer_parte(p_parte_id uuid)', 'public.rpc_coletor_inventario_endereco_fechar(p_rodada_id uuid, p_id_operacao uuid)', 'public.rpc_coletor_inventario_endereco_parte(p_rodada_id uuid, p_ean text, p_quantidade numeric, p_lote text, p_validade date, p_fabricacao date, p_id_operacao uuid)', 'public.rpc_coletor_inventario_endereco_resumo(p_rodada_id uuid)', 'public.rpc_coletor_inventario_enderecos_a_contar(p_inventario_id uuid)', 'public.rpc_coletor_inventario_enderecos_situacao(p_inventario_id uuid)', 'public.rpc_coletor_recebimento_confirmar_volumes(p_movimento_entrada_id uuid, p_volumes numeric, p_id_operacao uuid)', 'public.rpc_coletor_recebimento_iniciar(p_movimento_entrada_id uuid)', 'public.rpc_coletor_recebimento_liberar_armazenagem(p_movimento_entrada_id uuid, p_id_operacao uuid)', 'public.rpc_coletor_recebimento_resumo(p_movimento_entrada_id uuid)', 'public.rpc_inventario_acompanhamento(p_inventario_id uuid, p_ordem text)', 'public.rpc_inventario_alterar_status(p_inventario_id uuid, p_acao text, p_motivo text)', 'public.rpc_inventario_apuracao(p_inventario_id uuid, p_situacao text, p_busca text, p_limite integer, p_offset integer)', 'public.rpc_inventario_apuracao_decidir(p_inventario_id uuid, p_acao text, p_motivo text, p_endereco_ids uuid[])', 'public.rpc_inventario_apuracao_endereco(p_inventario_id uuid, p_endereco_id uuid)', 'public.rpc_inventario_config_recontagem(p_inventario_id uuid, p_permite boolean, p_motivo text)', 'public.rpc_inventario_encerrar_contagem(p_inventario_id uuid, p_motivo text)', 'public.rpc_inventario_endereco_supervisor(p_inventario_id uuid, p_endereco_id uuid, p_acao text, p_motivo text)', 'public.rpc_inventario_endereco_supervisor_abrir(p_inventario_id uuid, p_endereco_codigo numeric, p_abrir boolean)', 'public.rpc_inventario_integracao(p_inventario_id uuid)', 'public.rpc_inventario_itens(p_inventario_id uuid, p_sku text, p_rua integer, p_predio integer, p_nivel integer, p_apto integer, p_resultado text, p_ordenar text, p_desc boolean, p_limit integer, p_offset integer)', 'public.rpc_inventario_preview_escopo(p_armazem_id uuid, p_tipo text, p_produto_id uuid, p_grupo_id uuid, p_subgrupo_id uuid)', 'public.rpc_inventario_resolver_divergencia(p_tarefa_id uuid, p_quantidade numeric, p_motivo text)', 'public.rpc_inventario_resolver_produto(p_inventario_id uuid, p_endereco_id uuid, p_produto_id uuid, p_linhas jsonb, p_motivo text)', 'public.rpc_inventario_zerar_nao_contados(p_inventario_id uuid, p_contagem integer, p_motivo text, p_sku text, p_rua integer, p_predio integer, p_nivel integer, p_apto integer)', 'public.tg_armazem_config_abast_validar()', 'public.tg_inventario_apuracao_imutavel()', 'public.tg_inventario_registrar_status()', 'public.tg_inventario_validar_status()', 'public.tg_tarefa_abastecimento_status()', 'public.tg_tarefa_execucao_quantidade_inteira()', 'public.trg_fn_mov_entrada_encerrar_hus()']::text[] LOOP
    EXECUTE 'DROP FUNCTION IF EXISTS ' || s;
  END LOOP;
END $rev$;

-- 13 · funções de produção: corpo e permissões da foto
DO $rev$
DECLARE r record;
BEGIN
  FOR r IN SELECT * FROM deploy_estoque_operacao.funcao LOOP
    BEGIN
      EXECUTE r.definicao;
    EXCEPTION WHEN invalid_function_definition OR duplicate_function THEN
      EXECUTE 'DROP FUNCTION ' || r.assinatura;
      EXECUTE r.definicao;
    END;
    EXECUTE format('REVOKE ALL ON FUNCTION %s FROM PUBLIC, anon, authenticated, service_role', r.assinatura);
    IF 'PUBLIC' = ANY (r.executam) THEN EXECUTE format('GRANT EXECUTE ON FUNCTION %s TO PUBLIC', r.assinatura); END IF;
    IF 'anon' = ANY (r.executam) THEN EXECUTE format('GRANT EXECUTE ON FUNCTION %s TO anon', r.assinatura); END IF;
    IF 'authenticated' = ANY (r.executam) THEN EXECUTE format('GRANT EXECUTE ON FUNCTION %s TO authenticated', r.assinatura); END IF;
    IF 'service_role' = ANY (r.executam) THEN EXECUTE format('GRANT EXECUTE ON FUNCTION %s TO service_role', r.assinatura); END IF;
  END LOOP;
END $rev$;

-- 14 · registro das migrations da release
DELETE FROM supabase_migrations.schema_migrations WHERE version > '20261213' AND name IN ('inventario_onda1_base', 'inventario_onda1_status', 'inventario_onda1_contagem', 'inventario_onda1_divergencia', 'inventario_onda1_itens', 'inventario_onda2_enum', 'inventario_onda2_base', 'inventario_onda2_status', 'inventario_onda2_escopo', 'inventario_onda2_zerar', 'inventario_onda2_permissoes', 'inv_enderecos_enum', 'inv_enderecos_estrutura', 'inv_enderecos_coletor', 'inv_enderecos_supervisor', 'inv_enderecos_criacao', 'inv_enderecos_permissao', 'inv_enderecos_web', 'inv_coletor_lista_cards', 'inv_escopo_enum', 'inv_escopo_produto_grupo', 'inv_escopo_zona_endereco_rotativo', 'inv_finalizar_sem_diferenca', 'inventario_erp_evento', 'inventario_erp_motor', 'inv_acompanhamento', 'inv_finalizar_ao_decidir', 'inv_controle_lote_validade', 'recebimento_coletor_rpc', 'recebimento_encerrar_hus', 'armz_hu_base', 'armz_hu_rpcs', 'armz_hu_destino_listas', 'hu_montagem_pallet', 'hu_montagem_pallet_texto', 'liberar_armz_coletor_permissao', 'liberar_armz_coletor_rpc', 'armz_leituras_log_sugestao', 'armz_leituras_destino', 'armz_leituras_rpcs', 'abast_enum_reativo', 'abast_estrutura', 'abast_funcoes_base', 'abast_rpcs_web', 'abast_rpcs_coletor', 'abast_grants_limpeza', 'abast_apoio_front', 'abast_necessidades', 'recebimento_fator_caixa', 'quantidade_inteira', 'recebimento_resumo_final');

COMMIT;
