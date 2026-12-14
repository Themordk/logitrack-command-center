-- =====================================================================
-- 2026-11-30 · Inventário por endereço · finalizar ao encerrar quando não há diferença
--
-- rpc_inventario_encerrar_contagem: se, ao encerrar, nenhum endereço espera recontagem nem decisão
-- do supervisor e não sobrou saldo do escopo sem contar, o inventário é finalizado na mesma hora
-- (pela mesma regra do botão Finalizar, com a permissão de quem encerrou). Se faltar permissão
-- de finalizar ou houver qualquer pendência, fica em apuração como antes.
-- rpc_inventario_alterar_status (FINALIZAR): a conferência de "saldo não contado" passa a valer
-- para todo inventário por endereço (antes só o geral), já filtrada pelo escopo; o geral antigo continua conferido.
-- Reversão: supabase/deploy/inventario_geral_enderecos/99_reversao.sql
-- =====================================================================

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
  d := pg_get_functiondef('public.rpc_inventario_encerrar_contagem(uuid,text)'::regprocedure);
  d := pg_temp.trocar_uma_vez(d,
    'v_abertos jsonb; v_qtd integer; v_totais jsonb;',
    'v_abertos jsonb; v_qtd integer; v_totais jsonb; v_fin jsonb;', 'encerrar (declare)');
  d := pg_temp.trocar_uma_vez(d,
    E'  RETURN jsonb_build_object(\'sucesso\', true, \'codigo\', \'CONTAGEM_ENCERRADA\',\n'
 || E'    \'mensagem\', \'Contagem encerrada. O inventário está em apuração com o supervisor.\',\n'
 || E'    \'dados\', v_totais);\n',
    E'  -- Nada para decidir e nenhum saldo do escopo sem contar: finaliza na hora (mesma regra do Finalizar)\n'
 || E'  IF coalesce((v_totais->>\'aguardando_recontagem\')::integer, 0) = 0\n'
 || E'     AND coalesce((v_totais->>\'em_apuracao\')::integer, 0) = 0\n'
 || E'     AND coalesce((to_jsonb(public._fn_inventario_cobertura_geral(v_tenant, p_inventario_id))->>\'pares_nao_visitados\')::integer, 0) = 0 THEN\n'
 || E'    v_fin := public.rpc_inventario_alterar_status(p_inventario_id, \'FINALIZAR\',\n'
 || E'               \'Finalizado ao encerrar a contagem: nenhuma diferença para apurar.\');\n'
 || E'    IF coalesce((v_fin->>\'sucesso\')::boolean, false) THEN\n'
 || E'      RETURN jsonb_build_object(\'sucesso\', true, \'codigo\', \'CONTAGEM_ENCERRADA\',\n'
 || E'        \'mensagem\', \'Contagem encerrada sem diferenças. O inventário foi finalizado.\',\n'
 || E'        \'dados\', v_totais || jsonb_build_object(\'finalizado\', true));\n'
 || E'    END IF;\n'
 || E'  END IF;\n\n'
 || E'  RETURN jsonb_build_object(\'sucesso\', true, \'codigo\', \'CONTAGEM_ENCERRADA\',\n'
 || E'    \'mensagem\', \'Contagem encerrada. O inventário está em apuração com o supervisor.\',\n'
 || E'    \'dados\', v_totais || jsonb_build_object(\'finalizado\', false));\n',
    'encerrar (finalizar sem diferença)');
  EXECUTE d;

  d := pg_get_functiondef('public.rpc_inventario_alterar_status(uuid,text,text)'::regprocedure);
  d := pg_temp.trocar_uma_vez(d,
    E'  IF v_inv.tipo_inventario = \'GERAL\' THEN\n    v_cob := public._fn_inventario_cobertura_geral(v_tenant, p_inventario_id);',
    E'  IF v_por_endereco OR v_inv.tipo_inventario = \'GERAL\' THEN\n    v_cob := public._fn_inventario_cobertura_geral(v_tenant, p_inventario_id);',
    'alterar_status (cobertura em todo inventário por endereço)');
  d := pg_temp.trocar_uma_vez(d,
    'SKU(s) não foram contados neste inventário geral. O saldo deles não muda.',
    'SKU(s) do inventário não foram contados. O saldo deles não muda.',
    'alterar_status (texto da cobertura)');
  EXECUTE d;
END
$do$;
