-- =====================================================================
-- Trava de ajustes após envio de itens ao ERP · 4/5 — Trava nas RPCs de limpeza e corte · 2026-12-11
--
-- Insere um bloco curto, marcado com [trava-exportacao-erp 2026-12-11], logo depois da checagem de
-- tenant de cada RPC. O resto de cada função continua exatamente como está em produção (o texto é
-- lido do próprio banco com pg_get_functiondef). Antes, cada função é copiada para <nome>_bkp_20261211.
--
-- O script PARA (e desfaz tudo) se a âncora não aparecer exatamente 1 vez em alguma função.
-- Se o bloco já existir, a função é pulada (pode rodar de novo sem duplicar).
--
-- | Função                                   | Ação na trava              | Onde entra
-- | separacao_limpar_item                    | LIMPEZA_SEPARACAO_ITEM     | após assert_tenant_match
-- | separacao_limpar_total                   | LIMPEZA_SEPARACAO_TOTAL    | após assert_tenant_match
-- | separacao_conferencia_limpar_item        | LIMPEZA_CONFERENCIA_ITEM   | após assert_tenant_match
-- | separacao_conferencia_limpar_total       | LIMPEZA_CONFERENCIA_TOTAL  | após assert_tenant_match
-- | cortar_item_onda_web                     | CORTE                      | após assert_tenant_match
-- | _fn_cortar_item_separacao_core (coletor) | CORTE                      | após localizar a tarefa
-- | fn_cancelar_saida_por_nf_cancelada       | isenção (decisão do ERP)   | antes do laço que cancela / antes do UPDATE final
-- =====================================================================

DO $do$
DECLARE
  c_marca constant text := '[trava-exportacao-erp 2026-12-11]';
  c_assert constant text := E'  PERFORM public.assert_tenant_match(p_tenant_id);\n';
  c_tarefa constant text := E'    RETURN public._fn_corte_ret(false, ''TAREFA_NAO_ENCONTRADA'', ''Tarefa não encontrada.'');\n  END IF;\n';
  c_loop   constant text := E'  FOR v_onda IN\n    SELECT ms.id, ms.numero_onda, ms.status::text AS status, ms.empresa_id\n    FROM movimento_saida_documento msd\n';
  c_fim    constant text := E'  UPDATE documento_saida\n  SET status = 9,\n';
  -- assinatura | âncora | texto a inserir | posição (DEPOIS / ANTES)
  r        record;
  v_def    text;
  v_bkp    text;
  v_nome   text;
  v_n      int;
  v_feitas int := 0;
BEGIN
  FOR r IN
    SELECT * FROM (VALUES
      (1, 'public.separacao_limpar_item(uuid,uuid,uuid,uuid,uuid)',            c_assert, public._fn_trava_exportacao_bloco('ONDA', 'LIMPEZA_SEPARACAO_ITEM'),    'DEPOIS'),
      (2, 'public.separacao_limpar_total(uuid,uuid,uuid,uuid)',                c_assert, public._fn_trava_exportacao_bloco('ONDA', 'LIMPEZA_SEPARACAO_TOTAL'),   'DEPOIS'),
      (3, 'public.separacao_conferencia_limpar_item(uuid,uuid,uuid,uuid)',     c_assert, public._fn_trava_exportacao_bloco('ONDA', 'LIMPEZA_CONFERENCIA_ITEM'),  'DEPOIS'),
      (4, 'public.separacao_conferencia_limpar_total(uuid,uuid,uuid)',         c_assert, public._fn_trava_exportacao_bloco('ONDA', 'LIMPEZA_CONFERENCIA_TOTAL'), 'DEPOIS'),
      (5, 'public.cortar_item_onda_web(uuid,uuid,uuid,uuid,text)',             c_assert, public._fn_trava_exportacao_bloco('ONDA', 'CORTE'),                     'DEPOIS'),
      (6, 'public._fn_cortar_item_separacao_core(uuid,uuid,uuid,text,text)',   c_tarefa, public._fn_trava_exportacao_bloco('TAREFA', 'CORTE'),                   'DEPOIS'),
      (7, 'public.fn_cancelar_saida_por_nf_cancelada(uuid,uuid,uuid,uuid,text)', c_loop, public._fn_trava_exportacao_bloco('ISENCAO'),                           'ANTES'),
      (8, 'public.fn_cancelar_saida_por_nf_cancelada(uuid,uuid,uuid,uuid,text)', c_fim,  public._fn_trava_exportacao_bloco('ISENCAO_FIM'),                       'ANTES')
    ) AS t(ordem, assinatura, ancora, bloco, posicao)
    ORDER BY ordem
  LOOP
    v_def := pg_get_functiondef(r.assinatura::regprocedure);

    IF position(r.bloco IN v_def) > 0 THEN
      RAISE NOTICE 'trava-exportacao-erp: % já tem o bloco %; pulada.', r.assinatura, r.ordem;
      CONTINUE;
    END IF;

    v_n := (length(v_def) - length(replace(v_def, r.ancora, ''))) / length(r.ancora);
    IF v_n <> 1 THEN
      RAISE EXCEPTION 'trava-exportacao-erp: âncora encontrada % vez(es) em % (esperado 1). Nada foi aplicado.',
        v_n, r.assinatura;
    END IF;

    -- Cópia de segurança (uma por função, antes do primeiro bloco)
    IF position(c_marca IN v_def) = 0 THEN
      v_nome := split_part(split_part(r.assinatura, '(', 1), '.', 2);
      IF to_regprocedure(replace(r.assinatura, v_nome || '(', v_nome || '_bkp_20261211(')) IS NULL THEN
        v_bkp := replace(v_def, 'FUNCTION public.' || v_nome || '(', 'FUNCTION public.' || v_nome || '_bkp_20261211(');
        EXECUTE v_bkp;
        EXECUTE format('REVOKE ALL ON FUNCTION %s FROM PUBLIC, anon, authenticated',
                       replace(r.assinatura, v_nome || '(', v_nome || '_bkp_20261211('));
      END IF;
    END IF;

    IF r.posicao = 'DEPOIS' THEN
      v_def := replace(v_def, r.ancora, r.ancora || r.bloco);
    ELSE
      v_def := replace(v_def, r.ancora, r.bloco || r.ancora);
    END IF;

    EXECUTE v_def;   -- CREATE OR REPLACE: mantém dono, GRANTs e SECURITY DEFINER/INVOKER
    v_feitas := v_feitas + 1;
  END LOOP;

  -- Conferência: as 7 funções têm a marca
  SELECT count(*) INTO v_n
    FROM unnest(ARRAY[
      'public.separacao_limpar_item(uuid,uuid,uuid,uuid,uuid)',
      'public.separacao_limpar_total(uuid,uuid,uuid,uuid)',
      'public.separacao_conferencia_limpar_item(uuid,uuid,uuid,uuid)',
      'public.separacao_conferencia_limpar_total(uuid,uuid,uuid)',
      'public.cortar_item_onda_web(uuid,uuid,uuid,uuid,text)',
      'public._fn_cortar_item_separacao_core(uuid,uuid,uuid,text,text)',
      'public.fn_cancelar_saida_por_nf_cancelada(uuid,uuid,uuid,uuid,text)']) a
   WHERE position(c_marca IN pg_get_functiondef(a::regprocedure)) > 0;
  IF v_n <> 7 THEN
    RAISE EXCEPTION 'trava-exportacao-erp: só % de 7 funções ficaram com a trava.', v_n;
  END IF;

  RAISE NOTICE 'trava-exportacao-erp: % bloco(s) inseridos; 7/7 funções com a trava.', v_feitas;
END
$do$;
