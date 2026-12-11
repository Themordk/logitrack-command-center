-- Reversão do abastecimento com HU. Rodar só com o abastecimento novo parado (sem tarefa aberta nem HU no staging).
-- Antes: confira que não há HU no staging e que nenhuma reserva está ativa:
--   SELECT count(*) FROM public.abast_tarefa WHERE etapa IN ('AGUARDANDO_DESCIDA','PRONTA','AGUARDANDO_DEVOLUCAO');  -- precisa ser 0
--   SELECT count(*) FROM public.abast_reserva WHERE ativa;                                                          -- precisa ser 0
-- Não volta: o valor REATIVO de enum_tipo_abastecimento (Postgres não remove valor de enum; fica sem uso)
-- e fn_gerar_abastecimento_old (cópia antiga sem uso por nenhuma tela).

BEGIN;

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
\i 00_snapshot_producao.sql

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
  'EXPEDIDA', 'DESCARTADA', 'IMPRESSA', 'VERIFICADA', 'DIVIDIDA', 'JUNTADA', 'ACIMA_DO_PALLET']::text[]));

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

COMMIT;
