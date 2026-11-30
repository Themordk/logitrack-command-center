-- =====================================================================
-- Reversão · Inventário → ERP (migrations 20261201090000 e 20261201090100)
-- Volta as funções do motor às cópias guardadas em integracao.bkp_funcao_definicao
-- (motivo 'Antes de inventario_erp'), remove o evento, as tabelas e a coluna da lista.
-- Apaga os eventos e execuções da entidade inventario (sem eles as listas fechadas voltam).
-- =====================================================================
BEGIN;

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

COMMIT;
