-- =====================================================================
-- Inventário por endereço: a última decisão do supervisor finaliza o inventário
-- (07/12/2026, pedido do dono: inventário 435 ficou em apuração sem nada pendente).
--
-- Mesma regra do "encerrar sem diferença" (20261130090830): em apuração, sem item esperando
-- recontagem, sem divergência, sem endereço aberto no coletor e sem endereço do escopo com saldo
-- por contar, o inventário é finalizado na hora, pelo mesmo caminho do botão Finalizar
-- (rpc_inventario_alterar_status FINALIZAR, com a permissão de quem decidiu).
-- Com saldo sem contar continua em apuração: o Finalizar pede o motivo ao supervisor.
-- Vale para Aceitar (um ou vários endereços) e para Resolver item. Recontar não finaliza.
-- =====================================================================

CREATE OR REPLACE FUNCTION public._fn_inv_finalizar_se_pronto(p_inventario_id uuid)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
DECLARE v_inv record; v_abertas integer; v_div integer; v_rodadas integer; v_cob jsonb;
BEGIN
  SELECT id, tenant_id, status, modalidade_apuracao INTO v_inv FROM public.inventario WHERE id = p_inventario_id;
  IF NOT FOUND OR v_inv.modalidade_apuracao IS NULL OR v_inv.status <> 'EM_APURACAO' THEN RETURN NULL; END IF;

  SELECT count(*) FILTER (WHERE t.status NOT IN ('CONCLUIDA', 'DIVERGENTE', 'CANCELADA', 'AUDITADA')),
         count(*) FILTER (WHERE t.status = 'DIVERGENTE')
    INTO v_abertas, v_div
    FROM public.tarefa t
   WHERE t.id_documento_origem = p_inventario_id AND t.tipo_documento_origem = 'INVENTARIO' AND t.tenant_id = v_inv.tenant_id;
  SELECT count(*) INTO v_rodadas FROM public.inventario_endereco_rodada
   WHERE inventario_id = p_inventario_id AND status = 'ABERTO';
  IF v_abertas > 0 OR v_div > 0 OR v_rodadas > 0 THEN RETURN NULL; END IF;

  v_cob := public._fn_inventario_cobertura_geral(v_inv.tenant_id, p_inventario_id);
  IF coalesce((v_cob->>'pares_nao_visitados')::integer, 0) > 0 THEN RETURN NULL; END IF;

  RETURN public.rpc_inventario_alterar_status(p_inventario_id, 'FINALIZAR',
           'Finalizado ao decidir a última diferença: nada mais pendente na apuração.');
END $function$;

REVOKE ALL ON FUNCTION public._fn_inv_finalizar_se_pronto(uuid) FROM PUBLIC, anon, authenticated;

CREATE OR REPLACE FUNCTION pg_temp.trocar_uma_vez(p_texto text, p_ancora text, p_novo text, p_onde text)
RETURNS text LANGUAGE plpgsql AS $f$
DECLARE n integer := (length(p_texto) - length(replace(p_texto, p_ancora, ''))) / greatest(length(p_ancora), 1);
BEGIN
  IF n <> 1 THEN
    RAISE EXCEPTION 'Âncora % encontrada % vez(es) em %', left(p_ancora, 60), n, p_onde;
  END IF;
  RETURN replace(p_texto, p_ancora, p_novo);
END $f$;

DO $do$
DECLARE d text;
BEGIN
  -- Aceitar (um ou vários endereços)
  d := pg_get_functiondef('public.rpc_inventario_apuracao_decidir(uuid,text,text,uuid[])'::regprocedure);
  d := pg_temp.trocar_uma_vez(d,
    'v_voltou boolean := false; v_dados jsonb;',
    'v_voltou boolean := false; v_dados jsonb; v_fin jsonb; v_finalizou boolean := false;',
    'decidir (declare)');
  d := pg_temp.trocar_uma_vez(d,
    E'  RETURN jsonb_build_object(\'sucesso\', true, \'codigo\', \'APURACAO_DECIDIDA\',\n'
 || E'    \'mensagem\', CASE WHEN v_acao = \'ACEITAR\'\n'
 || E'                     THEN format(\'%s endereço(s) aceitos com a última contagem (%s item(ns)).\', v_enderecos, v_itens)',
    E'  -- Última decisão da apuração: sem nada pendente, finaliza (mesma regra do encerrar sem diferença)\n'
 || E'  IF v_acao = \'ACEITAR\' AND v_inv.status = \'EM_APURACAO\' THEN\n'
 || E'    v_fin := public._fn_inv_finalizar_se_pronto(p_inventario_id);\n'
 || E'    v_finalizou := coalesce((v_fin->>\'sucesso\')::boolean, false);\n'
 || E'  END IF;\n\n'
 || E'  RETURN jsonb_build_object(\'sucesso\', true, \'codigo\', \'APURACAO_DECIDIDA\',\n'
 || E'    \'mensagem\', CASE WHEN v_acao = \'ACEITAR\'\n'
 || E'                     THEN format(\'%s endereço(s) aceitos com a última contagem (%s item(ns)).%s\', v_enderecos, v_itens,\n'
 || E'                                 CASE WHEN v_finalizou THEN \' Nada mais para decidir: o inventário foi finalizado.\' ELSE \'\' END)',
    'decidir (finalizar ao aceitar)');
  d := pg_temp.trocar_uma_vez(d,
    E'\'dados\', v_dados || jsonb_build_object(\'inventario_voltou_para_contagem\', v_voltou));',
    E'\'dados\', v_dados || jsonb_build_object(\'inventario_voltou_para_contagem\', v_voltou, \'inventario_finalizado\', v_finalizou));',
    'decidir (dados)');
  EXECUTE d;

  -- Resolver item
  d := pg_get_functiondef('public.rpc_inventario_resolver_divergencia(uuid,numeric,text)'::regprocedure);
  d := pg_temp.trocar_uma_vez(d,
    E'      PERFORM public._fn_inv_end_liberar(v_tenant, v_inv.id, v_t.id_local_origem);\n    END IF;\n',
    E'      PERFORM public._fn_inv_end_liberar(v_tenant, v_inv.id, v_t.id_local_origem);\n    END IF;\n'
 || E'    -- Última divergência da apuração: sem nada pendente, finaliza\n'
 || E'    IF v_inv.status = \'EM_APURACAO\' THEN\n'
 || E'      v_finalizou := coalesce((public._fn_inv_finalizar_se_pronto(v_inv.id)->>\'sucesso\')::boolean, false);\n'
 || E'    END IF;\n',
    'resolver (finalizar)');
  d := pg_temp.trocar_uma_vez(d,
    E'                     ELSE format(\'Divergência resolvida. Estoque ajustado em %s.\', v_ajuste) END,',
    E'                     ELSE format(\'Divergência resolvida. Estoque ajustado em %s.\', v_ajuste) END\n'
 || E'               || CASE WHEN v_finalizou AND v_inv.modalidade_apuracao IS NOT NULL\n'
 || E'                       THEN \' Nada mais para decidir: o inventário foi finalizado.\' ELSE \'\' END,',
    'resolver (mensagem)');
  EXECUTE d;
END $do$;

-- Mensagem do ajuste sem casas sobrando ("Estoque ajustado em -1,5", não "-1.500000")
DO $do$
DECLARE d text;
BEGIN
  d := pg_get_functiondef('public.rpc_inventario_resolver_divergencia(uuid,numeric,text)'::regprocedure);
  d := pg_temp.trocar_uma_vez(d,
    E'format(\'Divergência resolvida. Estoque ajustado em %s.\', v_ajuste)',
    E'format(\'Divergência resolvida. Estoque ajustado em %s.\', replace(trim_scale(v_ajuste)::text, \'.\', \',\'))',
    'resolver (formato do ajuste)');
  EXECUTE d;
END $do$;
