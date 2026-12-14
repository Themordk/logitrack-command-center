-- =====================================================================
-- 2026-11-29 · Inventário · Onda 2 (2/6) · Base
--
-- Correções dos pontos 6 a 10 do levantamento "Correções pré-integração".
-- Depende da Onda 1 (supabase/deploy/inventario_onda1).
-- Esta migration só cria estrutura e funções auxiliares:
--   • guarda a definição atual das funções que a Onda 2 troca (reversão);
--   • inventario_evento aceita ZERADOS_EM_LOTE;
--   • armazem_config.inventario_prazo_alerta_dias (padrão 7): alerta de
--     inventário aberto além do prazo (decisão 3 do plano);
--   • permissão nova "Inventário · Supervisão" (decisão 4): resolver
--     divergência, cancelar, encerrar com pendências e zerar em lote. Vai para
--     os perfis que hoje têm Inventário · Alterar, para ninguém perder acesso;
--   • funções auxiliares: contexto por ação, ajuste aplicado, fechamento,
--     cobertura do GERAL e sobreposição de escopo;
--   • vw_inventario_lista ganha dias em aberto e o alerta de prazo.
-- Reversão: supabase/deploy/inventario_onda2/99_reversao.sql
-- =====================================================================

-- 1. Cópia das definições atuais (reversão)
INSERT INTO integracao.bkp_funcao_definicao (id, funcao, definicao, motivo, criado_em)
SELECT gen_random_uuid(), f, pg_get_functiondef(f::regprocedure), 'Antes de inventario_onda2', now()
  FROM unnest(ARRAY[
    'public.fn_criar_inventario_v2(uuid,uuid,uuid,uuid,text,enum_tipo_inventario,enum_execucao_inventario,boolean,date,uuid,uuid,uuid,uuid,enum_criterio_selecao_inventario,enum_curva,integer,boolean,date,date)',
    'public.fn_gerar_tarefas_inventario_internal(uuid,uuid,integer)',
    'public.fn_inventario_contagem_livre(uuid,uuid,uuid,numeric,text,numeric,text,date,date,uuid)',
    'public.rpc_inventario_alterar_status(uuid,text,text)',
    'public.rpc_inventario_resolver_divergencia(uuid,numeric,text)',
    'public._fn_inventario_transicao_permitida(text,text)',
    'public.tg_inventario_validar_status()',
    'public.tg_inventario_registrar_status()',
    'public.trg_tarefa_execucao_estoque()'
  ]) AS f
 WHERE to_regprocedure(f) IS NOT NULL;

-- 2. Evento de zerar em lote no histórico
DO $$
DECLARE v_nome text;
BEGIN
  SELECT c.conname INTO v_nome FROM pg_constraint c
   WHERE c.conrelid = 'public.inventario_evento'::regclass AND c.contype = 'c'
     AND pg_get_constraintdef(c.oid) ILIKE '%evento%STATUS_ALTERADO%';
  IF v_nome IS NOT NULL THEN
    EXECUTE format('ALTER TABLE public.inventario_evento DROP CONSTRAINT %I', v_nome);
  END IF;
END $$;
ALTER TABLE public.inventario_evento ADD CONSTRAINT inventario_evento_evento_check
  CHECK (evento IN ('STATUS_ALTERADO', 'DIVERGENCIA_RESOLVIDA', 'ZERADOS_EM_LOTE'));

-- 3. Prazo para alertar inventário aberto (por armazém; sem linha de configuração vale 7)
ALTER TABLE public.armazem_config
  ADD COLUMN IF NOT EXISTS inventario_prazo_alerta_dias integer NOT NULL DEFAULT 7;
DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'armazem_config_inventario_prazo_alerta_dias_check') THEN
    ALTER TABLE public.armazem_config ADD CONSTRAINT armazem_config_inventario_prazo_alerta_dias_check
      CHECK (inventario_prazo_alerta_dias BETWEEN 1 AND 365);
  END IF;
END $$;
COMMENT ON COLUMN public.armazem_config.inventario_prazo_alerta_dias IS
  'Dias que um inventário pode ficar aberto antes de a lista mostrar o alerta de prazo. Padrão 7.';

-- 4. Permissão "Inventário · Supervisão" (mesmo molde de fn_seed_permissoes_acoes_operacao)
CREATE OR REPLACE FUNCTION public.fn_seed_permissao_inventario_supervisao(p_tenant_id uuid)
RETURNS integer LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public' AS $function$
DECLARE v_pai record; v_mod_id uuid; v_perm_id uuid;
BEGIN
  IF p_tenant_id IS NULL THEN RAISE EXCEPTION 'tenant_id obrigatório'; END IF;
  SELECT id, menu_grupo, ambiente INTO v_pai
    FROM public.modulo WHERE tenant_id = p_tenant_id AND codigo = 'web.atividades.inventario';
  IF NOT FOUND THEN RETURN 0; END IF;

  INSERT INTO public.modulo (tenant_id, codigo, descricao, ambiente, ativo, menu_grupo)
  VALUES (p_tenant_id, 'web.atividades.inventario.supervisao', 'Inventário · Supervisão', v_pai.ambiente, true,
          coalesce(v_pai.menu_grupo, 'operacao'))
  ON CONFLICT (tenant_id, codigo) DO NOTHING;
  SELECT id INTO v_mod_id FROM public.modulo
   WHERE tenant_id = p_tenant_id AND codigo = 'web.atividades.inventario.supervisao';

  INSERT INTO public.permissao (tenant_id, modulo_id, acao, descricao)
  VALUES (p_tenant_id, v_mod_id, 'EXECUTE',
          'Inventário · Supervisão - EXECUTE (resolver divergência, cancelar, encerrar com pendências, zerar em lote)')
  ON CONFLICT (tenant_id, modulo_id, acao) DO NOTHING
  RETURNING id INTO v_perm_id;
  IF v_perm_id IS NULL THEN RETURN 0; END IF;

  -- Quem hoje altera inventário continua podendo (inclusive resolver divergência, da Onda 1)
  INSERT INTO public.perfil_permissao (tenant_id, perfil_id, permissao_id)
  SELECT DISTINCT p_tenant_id, pp.perfil_id, v_perm_id
    FROM public.perfil_permissao pp
    JOIN public.permissao pe ON pe.id = pp.permissao_id
    JOIN public.modulo m ON m.id = pe.modulo_id
   WHERE pp.tenant_id = p_tenant_id AND m.codigo = 'web.atividades.inventario' AND pe.acao = 'UPDATE'
  ON CONFLICT (tenant_id, perfil_id, permissao_id) DO NOTHING;
  RETURN 1;
END $function$;
REVOKE ALL ON FUNCTION public.fn_seed_permissao_inventario_supervisao(uuid) FROM PUBLIC, anon, authenticated;

SELECT public.fn_seed_permissao_inventario_supervisao(t.id) FROM public.tenant t;

-- 5. Contexto da sessão por ação: usa a permissão da ação quando ela existe no tenant;
--    sem ela (tenant ainda sem as permissões por ação), vale Inventário · Alterar.
CREATE OR REPLACE FUNCTION public._fn_inventario_contexto_acao(p_sufixo text)
RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path TO 'public' AS $function$
DECLARE v_tenant uuid := public.get_current_tenant(); v_codigo text := 'web.atividades.inventario.' || p_sufixo;
BEGIN
  IF v_tenant IS NOT NULL AND EXISTS (
       SELECT 1 FROM public.modulo m JOIN public.permissao p ON p.modulo_id = m.id AND p.acao = 'EXECUTE'
        WHERE m.tenant_id = v_tenant AND m.codigo = v_codigo AND m.ativo) THEN
    RETURN public._fn_inventario_contexto(ARRAY[v_codigo || ':EXECUTE']);
  END IF;
  RETURN public._fn_inventario_contexto(ARRAY['web.atividades.inventario:UPDATE']);
END $function$;
REVOKE ALL ON FUNCTION public._fn_inventario_contexto_acao(text) FROM PUBLIC, anon, authenticated;

-- 6. Itens com ajuste de estoque já gravado (movimento diferente de zero)
CREATE OR REPLACE FUNCTION public._fn_inventario_itens_ajustados(p_tenant_id uuid, p_inventario_id uuid)
RETURNS integer LANGUAGE sql STABLE SECURITY DEFINER SET search_path TO 'public' AS $function$
  SELECT count(DISTINCT t.id)::integer
    FROM public.tarefa t
    JOIN public.tarefa_execucao te ON te.tarefa_id = t.id
    JOIN public.estoque_movimento em ON em.tarefa_execucao_id = te.id
   WHERE t.tenant_id = p_tenant_id AND t.id_documento_origem = p_inventario_id
     AND t.tipo_documento_origem = 'INVENTARIO'
     AND em.tipo_documento_origem = 'INVENTARIO' AND em.quantidade <> 0;
$function$;
REVOKE ALL ON FUNCTION public._fn_inventario_itens_ajustados(uuid, uuid) FROM PUBLIC, anon, authenticated;

-- 7. Fecha o documento (FINALIZADO) com os totais; não olha pendências (quem chama já tratou)
CREATE OR REPLACE FUNCTION public._fn_inventario_fechar(p_tenant_id uuid, p_inventario_id uuid, p_usuario_id uuid)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public' AS $function$
DECLARE v_total integer; v_div integer; v_acur numeric;
BEGIN
  SELECT count(*), count(*) FILTER (WHERE t.quantidade_executada4 IS DISTINCT FROM t.quantidade_requerida)
    INTO v_total, v_div
    FROM public.tarefa t
   WHERE t.id_documento_origem = p_inventario_id AND t.tipo_documento_origem = 'INVENTARIO'
     AND t.tenant_id = p_tenant_id AND t.status = 'CONCLUIDA';
  v_acur := CASE WHEN v_total > 0 THEN round(((v_total - v_div)::numeric / v_total) * 100, 2) ELSE 0 END;

  UPDATE public.inventario
     SET status = 'FINALIZADO', total_itens = v_total, total_divergencias = v_div, acuracidade = v_acur,
         finalizado_em = now(), finalizado_por = p_usuario_id, updated_at = now(), updated_by = p_usuario_id
   WHERE id = p_inventario_id AND tenant_id = p_tenant_id
     AND status IN ('EM_CONTAGEM', 'AGUARDANDO_RECONTAGEM', 'EM_ANALISE');
  RETURN jsonb_build_object('fechou', FOUND, 'total_itens', v_total, 'total_divergencias', v_div, 'acuracidade', v_acur);
END $function$;
REVOKE ALL ON FUNCTION public._fn_inventario_fechar(uuid, uuid, uuid) FROM PUBLIC, anon, authenticated;

-- 8. Cancela as tarefas ainda abertas (inclui DIVERGENTE) e libera os endereços bloqueados
CREATE OR REPLACE FUNCTION public._fn_inventario_cancelar_tarefas(p_tenant_id uuid, p_inventario_id uuid, p_origem text)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public' AS $function$
DECLARE v_ids uuid[]; v_div integer; r record;
BEGIN
  SELECT array_agg(t.id), count(*) FILTER (WHERE t.status = 'DIVERGENTE')
    INTO v_ids, v_div
    FROM public.tarefa t
   WHERE t.tenant_id = p_tenant_id AND t.id_documento_origem = p_inventario_id
     AND t.tipo_documento_origem = 'INVENTARIO'
     AND t.status NOT IN ('CONCLUIDA', 'CANCELADA', 'AUDITADA');
  IF v_ids IS NULL THEN
    RETURN jsonb_build_object('tarefas_canceladas', 0, 'divergencias_canceladas', 0);
  END IF;

  -- cancelado_em/por/origem: gatilho trg_tarefa_registrar_cancelamento; atribuição: trg_tarefa_encerrar_atribuicao
  PERFORM set_config('app.cancelamento_origem', p_origem, true);
  UPDATE public.tarefa SET status = 'CANCELADA' WHERE id = ANY (v_ids);
  PERFORM set_config('app.cancelamento_origem', '', true);

  FOR r IN SELECT DISTINCT ON (t.id_local_origem) t.id_local_origem AS endereco_id, t.id
             FROM public.tarefa t
            WHERE t.id = ANY (v_ids) AND t.id_local_origem IS NOT NULL LOOP
    PERFORM public._fn_inventario_liberar_endereco(p_tenant_id, r.endereco_id, r.id);
  END LOOP;
  RETURN jsonb_build_object('tarefas_canceladas', cardinality(v_ids), 'divergencias_canceladas', v_div);
END $function$;
REVOKE ALL ON FUNCTION public._fn_inventario_cancelar_tarefas(uuid, uuid, text) FROM PUBLIC, anon, authenticated;

-- 9. Cobertura do GERAL: endereço × SKU com saldo no armazém que o inventário não visitou
CREATE OR REPLACE FUNCTION public._fn_inventario_cobertura_geral(p_tenant_id uuid, p_inventario_id uuid)
RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path TO 'public' AS $function$
DECLARE v_inv record; v_res jsonb;
BEGIN
  SELECT id, empresa_id, armazem_id INTO v_inv FROM public.inventario
   WHERE id = p_inventario_id AND tenant_id = p_tenant_id;
  IF NOT FOUND THEN RETURN NULL; END IF;

  WITH saldo AS (
    SELECT eg.endereco_id, eg.produto_id, sum(eg.quantidade_total) AS qtd
      FROM public.estoque_geral eg
      JOIN public.endereco e ON e.id = eg.endereco_id AND e.tenant_id = p_tenant_id
     WHERE eg.tenant_id = p_tenant_id AND eg.empresa_id = v_inv.empresa_id
       AND e.armazem_id = v_inv.armazem_id AND e.ativo
     GROUP BY eg.endereco_id, eg.produto_id
    HAVING sum(eg.quantidade_total) > 0
  ), faltando AS (
    SELECT s.* FROM saldo s
     WHERE NOT EXISTS (SELECT 1 FROM public.tarefa t
                        WHERE t.tenant_id = p_tenant_id AND t.id_documento_origem = p_inventario_id
                          AND t.tipo_documento_origem = 'INVENTARIO'
                          AND t.id_local_origem = s.endereco_id AND t.produto_id = s.produto_id
                          AND t.status <> 'CANCELADA')
  )
  SELECT jsonb_build_object(
           'pares_com_saldo', (SELECT count(*) FROM saldo),
           'pares_nao_visitados', count(*),
           'enderecos_nao_visitados', count(DISTINCT f.endereco_id),
           'skus_nao_visitados', count(DISTINCT f.produto_id),
           'unidades_nao_visitadas', coalesce(sum(f.qtd), 0),
           'amostra', coalesce((
             SELECT jsonb_agg(a ORDER BY a.endereco, a.sku) FROM (
               SELECT coalesce(e.descricao, e.codigo_endereco::text) AS endereco, p.sku, p.descricao, f2.qtd AS saldo
                 FROM faltando f2
                 JOIN public.endereco e ON e.id = f2.endereco_id
                 JOIN public.produto p ON p.id = f2.produto_id
                ORDER BY e.descricao, p.sku LIMIT 30) a), '[]'::jsonb))
    INTO v_res
    FROM faltando f;
  RETURN v_res;
END $function$;
REVOKE ALL ON FUNCTION public._fn_inventario_cobertura_geral(uuid, uuid) FROM PUBLIC, anon, authenticated;

-- 10. Sobreposição de escopo: outro inventário de ATUALIZAÇÃO aberto
--     (só ele mexe no estoque; dois ao mesmo tempo no mesmo endereço × SKU ajustam duas vezes)
CREATE OR REPLACE FUNCTION public._fn_inventario_aberto_no_armazem(p_tenant_id uuid, p_armazem_id uuid, p_excluir uuid, p_so_geral boolean)
RETURNS bigint LANGUAGE sql STABLE SECURITY DEFINER SET search_path TO 'public' AS $function$
  SELECT i.numero_inventario FROM public.inventario i
   WHERE i.tenant_id = p_tenant_id AND i.armazem_id = p_armazem_id
     AND i.id IS DISTINCT FROM p_excluir
     AND i.tipo_execucao = 'ATUALIZACAO'
     AND i.status IN ('CRIADO', 'GERANDO_TAREFAS', 'EM_CONTAGEM', 'AGUARDANDO_RECONTAGEM', 'EM_ANALISE')
     AND (NOT p_so_geral OR i.tipo_inventario = 'GERAL')
   ORDER BY i.numero_inventario LIMIT 1;
$function$;
REVOKE ALL ON FUNCTION public._fn_inventario_aberto_no_armazem(uuid, uuid, uuid, boolean) FROM PUBLIC, anon, authenticated;

CREATE OR REPLACE FUNCTION public._fn_inventario_par_em_outro(p_tenant_id uuid, p_endereco_id uuid, p_produto_id uuid, p_excluir uuid)
RETURNS bigint LANGUAGE sql STABLE SECURITY DEFINER SET search_path TO 'public' AS $function$
  SELECT i.numero_inventario
    FROM public.tarefa t
    JOIN public.inventario i ON i.id = t.id_documento_origem AND i.tenant_id = t.tenant_id
   WHERE t.tenant_id = p_tenant_id AND t.tipo_documento_origem = 'INVENTARIO'
     AND t.id_local_origem = p_endereco_id AND t.produto_id = p_produto_id
     AND t.status <> 'CANCELADA'
     AND i.id IS DISTINCT FROM p_excluir
     AND i.tipo_execucao = 'ATUALIZACAO'
     AND i.status IN ('CRIADO', 'GERANDO_TAREFAS', 'EM_CONTAGEM', 'AGUARDANDO_RECONTAGEM', 'EM_ANALISE')
   ORDER BY i.numero_inventario LIMIT 1;
$function$;
REVOKE ALL ON FUNCTION public._fn_inventario_par_em_outro(uuid, uuid, uuid, uuid) FROM PUBLIC, anon, authenticated;

-- 11. Lista de inventários: dias em aberto e alerta de prazo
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
    CASE WHEN i.status IN ('CRIADO', 'GERANDO_TAREFAS', 'EM_CONTAGEM', 'AGUARDANDO_RECONTAGEM', 'EM_ANALISE')
         THEN floor(extract(epoch FROM now() - coalesce(i.iniciado_em, i.criado_em)) / 86400)::integer END AS dias_aberto,
    coalesce(cfg.prazo, 7) AS prazo_alerta_dias,
    (i.status IN ('CRIADO', 'GERANDO_TAREFAS', 'EM_CONTAGEM', 'AGUARDANDO_RECONTAGEM', 'EM_ANALISE')
      AND now() - coalesce(i.iniciado_em, i.criado_em) > make_interval(days => coalesce(cfg.prazo, 7))) AS prazo_excedido
   FROM inventario i
     LEFT JOIN usuario u ON u.id = i.criado_por
     LEFT JOIN LATERAL (SELECT ac.inventario_prazo_alerta_dias AS prazo FROM armazem_config ac
                         WHERE ac.armazem_id = i.armazem_id AND ac.tenant_id = i.tenant_id
                         ORDER BY ac.ativo DESC, ac.updated_at DESC NULLS LAST LIMIT 1) cfg ON true
  WHERE i.tenant_id = get_current_tenant();
