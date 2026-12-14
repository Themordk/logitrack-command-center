-- =====================================================================
-- 2026-11-30 · Inventário geral por endereço (7/7) · Dados para a web
--
--   • vw_inventario_lista ganha modalidade_apuracao (no fim) e conta "Em apuração"
--     como inventário aberto (dias em aberto e alerta de prazo);
--   • rpc_inventario_itens devolve inventario.modalidade_apuracao (a tela de itens
--     leva o supervisor para a apuração por endereço). Troca por trecho, com âncora.
-- Reversão: supabase/deploy/inventario_geral_enderecos/99_reversao.sql
-- =====================================================================

INSERT INTO integracao.bkp_funcao_definicao (id, funcao, definicao, motivo, criado_em)
SELECT gen_random_uuid(), f, pg_get_functiondef(f::regprocedure), 'Antes de inventario_geral_enderecos', now()
  FROM unnest(ARRAY['public.rpc_inventario_itens(uuid,text,integer,integer,integer,integer,text,text,boolean,integer,integer)']) AS f
 WHERE to_regprocedure(f) IS NOT NULL;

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
    i.modalidade_apuracao
   FROM inventario i
     LEFT JOIN usuario u ON u.id = i.criado_por
     LEFT JOIN LATERAL ( SELECT ac.inventario_prazo_alerta_dias AS prazo
           FROM armazem_config ac
          WHERE ac.armazem_id = i.armazem_id AND ac.tenant_id = i.tenant_id
          ORDER BY ac.ativo DESC, ac.updated_at DESC NULLS LAST
         LIMIT 1) cfg ON true
  WHERE i.tenant_id = get_current_tenant();

DO $do$
DECLARE d text; a text := E'\'bloqueia_enderecos\', v_inv.bloquear_movimentacao),';
BEGIN
  d := pg_get_functiondef('public.rpc_inventario_itens(uuid,text,integer,integer,integer,integer,text,text,boolean,integer,integer)'::regprocedure);
  IF (length(d) - length(replace(d, a, ''))) / length(a) <> 1 THEN
    RAISE EXCEPTION 'Âncora de rpc_inventario_itens não encontrada uma vez';
  END IF;
  d := replace(d, a, E'\'bloqueia_enderecos\', v_inv.bloquear_movimentacao,\n'
                  || E'      \'modalidade_apuracao\', (SELECT i2.modalidade_apuracao FROM public.inventario i2 WHERE i2.id = v_inv.id)),');
  EXECUTE d;
END
$do$;
