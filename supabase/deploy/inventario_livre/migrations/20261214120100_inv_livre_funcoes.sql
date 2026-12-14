-- Inventário livre (14/12/2026). Plano: Claude Doc "Plano · Inventário livre".
-- Regra: contagem única; só os itens lidos (produto, lote, validade, HU) viram item e ficam com o contado,
-- para mais ou para menos; produto não lido e endereço não contado nunca mudam. Sem escopo, sem bloqueio
-- do endereço, sem "Falta contar", finaliza direto da contagem, fora do envio ao ERP (como o geral).
-- Cada troca usa uma âncora que precisa aparecer uma vez; a migration inteira volta se alguma faltar.
-- O marcador /* inv_livre */ torna a migration repetível.

CREATE OR REPLACE FUNCTION pg_temp.trocar_uma_vez(d text, ancora text, novo text, onde text)
RETURNS text LANGUAGE plpgsql AS $f$
DECLARE n integer := (length(d) - length(replace(d, ancora, ''))) / length(ancora);
BEGIN
  IF n <> 1 THEN
    RAISE EXCEPTION 'Âncora "%" encontrada % vez(es) em %', left(ancora, 70), n, onde;
  END IF;
  RETURN replace(d, ancora, novo);
END $f$;

-- 1. Permissão própria, desligada por padrão (o gatilho de acesso total concede a quem tem acesso total)
CREATE OR REPLACE FUNCTION public.fn_seed_permissao_inventario_livre(p_tenant_id uuid)
RETURNS integer
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public'
AS $function$
DECLARE v_pai record; v_mod_id uuid; v_perm_id uuid;
BEGIN
  IF p_tenant_id IS NULL THEN RAISE EXCEPTION 'tenant_id obrigatório'; END IF;
  SELECT id, menu_grupo, ambiente INTO v_pai
    FROM public.modulo WHERE tenant_id = p_tenant_id AND codigo = 'web.atividades.inventario';
  IF NOT FOUND THEN RETURN 0; END IF;

  INSERT INTO public.modulo (tenant_id, codigo, descricao, ambiente, ativo, menu_grupo)
  VALUES (p_tenant_id, 'web.atividades.inventario.criar_livre', 'Inventário · Criar inventário livre', v_pai.ambiente, true,
          coalesce(v_pai.menu_grupo, 'operacao'))
  ON CONFLICT (tenant_id, codigo) DO NOTHING;
  SELECT id INTO v_mod_id FROM public.modulo
   WHERE tenant_id = p_tenant_id AND codigo = 'web.atividades.inventario.criar_livre';

  INSERT INTO public.permissao (tenant_id, modulo_id, acao, descricao)
  VALUES (p_tenant_id, v_mod_id, 'EXECUTE',
          'Inventário · Criar inventário livre - EXECUTE (ajusta o saldo dos itens lidos sem recontagem)')
  ON CONFLICT (tenant_id, modulo_id, acao) DO NOTHING
  RETURNING id INTO v_perm_id;
  RETURN CASE WHEN v_perm_id IS NULL THEN 0 ELSE 1 END;
END $function$;
REVOKE ALL ON FUNCTION public.fn_seed_permissao_inventario_livre(uuid) FROM PUBLIC, anon, authenticated;

SELECT public.fn_seed_permissao_inventario_livre(t.id) FROM public.tenant t;

DO $$
DECLARE d text := pg_get_functiondef('public.fn_provisionar_tenant_completo(uuid)'::regprocedure);
  v_alvo text := 'PERFORM public.fn_seed_permissoes_acoes_operacao(p_tenant_id);';
BEGIN
  IF position('fn_seed_permissao_inventario_livre' IN d) > 0 THEN RETURN; END IF;
  d := pg_temp.trocar_uma_vez(d, v_alvo,
         v_alvo || E'\n  PERFORM public.fn_seed_permissao_inventario_livre(p_tenant_id); /* inv_livre */', 'provisionar');
  EXECUTE d;
END $$;

-- 2. Criação: contagem única, permissão própria, sem escopo, sem checagem de sobreposição;
--    um livre aberto não trava a criação de outros inventários
DO $$
DECLARE d text := pg_get_functiondef('public.fn_criar_inventario_v2(uuid,uuid,uuid,uuid,text,enum_tipo_inventario,enum_execucao_inventario,boolean,date,uuid,uuid,uuid,uuid,enum_criterio_selecao_inventario,enum_curva,integer,boolean,date,date,text,numeric,numeric,boolean,uuid)'::regprocedure);
BEGIN
  IF position('inv_livre' IN d) > 0 THEN RETURN; END IF;
  d := pg_temp.trocar_uma_vez(d,
    E'  IF v_modalidade IS NULL AND p_tipo_inventario <> ''GERAL'' THEN\n',
    E'  IF p_tipo_inventario = ''LIVRE'' THEN /* inv_livre */\n'
    || E'    IF NOT public.fn_usuario_tem_permissao(p_usuario_id, ''web.atividades.inventario.criar_livre'', ''EXECUTE'') THEN\n'
    || E'      RETURN json_build_object(''sucesso'', false, ''codigo'', ''SEM_PERMISSAO_INVENTARIO_LIVRE'',\n'
    || E'        ''mensagem'', ''Seu perfil não pode criar inventário livre. Peça ao administrador em Perfis de Acesso.'');\n'
    || E'    END IF;\n'
    || E'    v_modalidade := ''UNICA'';\n'
    || E'  END IF;\n'
    || E'  IF v_modalidade IS NULL AND p_tipo_inventario <> ''GERAL'' THEN\n', 'criar: modalidade');
  d := pg_temp.trocar_uma_vez(d,
    E'  ELSIF p_tipo_inventario <> ''GERAL'' AND NOT EXISTS (\n',
    E'  ELSIF p_tipo_inventario NOT IN (''GERAL'', ''LIVRE'') AND NOT EXISTS (\n', 'criar: elegíveis');
  d := pg_temp.trocar_uma_vez(d,
    E'  IF p_tipo_execucao = ''ATUALIZACAO'' THEN\n',
    E'  IF p_tipo_execucao = ''ATUALIZACAO'' AND p_tipo_inventario <> ''LIVRE'' THEN\n', 'criar: sobreposição');
  d := pg_temp.trocar_uma_vez(d,
    E'AND i.modalidade_apuracao IS NOT NULL AND i.tipo_inventario <> ''GERAL''\n',
    E'AND i.modalidade_apuracao IS NOT NULL AND i.tipo_inventario NOT IN (''GERAL'', ''LIVRE'')\n', 'criar: outro por endereço');
  d := pg_temp.trocar_uma_vez(d,
    E'AND i.tipo_execucao = ''ATUALIZACAO''\n                                    AND i.status IN',
    E'AND i.tipo_execucao = ''ATUALIZACAO'' AND i.tipo_inventario <> ''LIVRE''\n                                    AND i.status IN', 'criar: tarefas em comum');
  EXECUTE d;
END $$;

CREATE OR REPLACE FUNCTION public._fn_inventario_aberto_no_armazem(p_tenant_id uuid, p_armazem_id uuid, p_excluir uuid, p_so_geral boolean)
 RETURNS bigint
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
  SELECT i.numero_inventario FROM public.inventario i
   WHERE i.tenant_id = p_tenant_id AND i.armazem_id = p_armazem_id
     AND i.id IS DISTINCT FROM p_excluir
     AND i.tipo_execucao = 'ATUALIZACAO'
     AND i.tipo_inventario::text <> 'LIVRE' /* inv_livre */
     AND i.status IN ('CRIADO', 'GERANDO_TAREFAS', 'EM_CONTAGEM', 'AGUARDANDO_RECONTAGEM', 'EM_ANALISE', 'EM_APURACAO')
     AND (NOT p_so_geral OR i.tipo_inventario = 'GERAL')
   ORDER BY i.numero_inventario LIMIT 1;
$function$;

-- 3. Rótulo do escopo
DO $$
DECLARE d text := pg_get_functiondef('public._fn_inv_escopo_json(uuid)'::regprocedure);
BEGIN
  IF position('inv_livre' IN d) > 0 THEN RETURN; END IF;
  d := pg_temp.trocar_uma_vez(d,
    E'WHEN ''ROTATIVO'' THEN concat_ws(',
    E'WHEN ''LIVRE'' THEN ''Livre · qualquer endereço do armazém'' /* inv_livre */\n                       WHEN ''ROTATIVO'' THEN concat_ws(', 'escopo_json');
  EXECUTE d;
END $$;

-- 4. Abrir endereço: aceita ciclo novo em endereço já concluído; não bloqueia o endereço;
--    recusa endereço bloqueado ou aberto em outro inventário
DO $$
DECLARE d text := pg_get_functiondef('public._fn_inv_end_abrir_rodada(uuid,uuid,uuid,numeric)'::regprocedure);
BEGIN
  IF position('inv_livre' IN d) > 0 THEN RETURN; END IF;
  d := pg_temp.trocar_uma_vez(d,
    E'  SELECT * INTO v_sit FROM public._fn_inv_end_enderecos(v_tenant, p_inventario_id, v_end.id);\n',
    E'  IF v_inv.tipo_inventario::text = ''LIVRE'' THEN /* inv_livre */\n'
    || E'    IF v_end.situacao::text IN (''BLOQUEADO'', ''BLOQUEADO_INVENTARIO'') THEN\n'
    || E'      RETURN jsonb_build_object(''sucesso'', false, ''codigo'', ''ENDERECO_BLOQUEADO'',\n'
    || E'        ''mensagem'', format(''O endereço %s está bloqueado%s. Escolha outro endereço ou fale com o supervisor.'', v_rotulo,\n'
    || E'                           CASE WHEN v_end.situacao::text = ''BLOQUEADO_INVENTARIO'' THEN '' por outro inventário'' ELSE '''' END));\n'
    || E'    END IF;\n'
    || E'    IF EXISTS (SELECT 1 FROM public.inventario_endereco_rodada r2\n'
    || E'                WHERE r2.endereco_id = v_end.id AND r2.status = ''ABERTO'' AND r2.inventario_id <> p_inventario_id) THEN\n'
    || E'      RETURN jsonb_build_object(''sucesso'', false, ''codigo'', ''ENDERECO_EM_OUTRO_INVENTARIO'',\n'
    || E'        ''mensagem'', format(''O endereço %s está sendo contado em outro inventário. Escolha outro endereço.'', v_rotulo));\n'
    || E'    END IF;\n'
    || E'  END IF;\n'
    || E'  SELECT * INTO v_sit FROM public._fn_inv_end_enderecos(v_tenant, p_inventario_id, v_end.id);\n', 'abrir: bloqueio');
  d := pg_temp.trocar_uma_vez(d,
    E'  ELSIF v_sit.situacao = ''CONCLUIDO'' THEN\n',
    E'  ELSIF v_sit.situacao = ''CONCLUIDO'' AND v_inv.tipo_inventario::text = ''LIVRE'' THEN\n'
    || E'    v_rodada := 1;\n'
    || E'    SELECT coalesce(max(r.ciclo), 0) + 1 INTO v_ciclo FROM public.inventario_endereco_rodada r\n'
    || E'     WHERE r.inventario_id = p_inventario_id AND r.endereco_id = v_end.id;\n'
    || E'  ELSIF v_sit.situacao = ''CONCLUIDO'' THEN\n', 'abrir: ciclo novo');
  d := pg_temp.trocar_uma_vez(d,
    E'  IF v_inv.tipo_execucao = ''ATUALIZACAO'' AND v_end.situacao IN (''LIVRE'', ''OCUPADO'') THEN\n',
    E'  IF v_inv.tipo_execucao = ''ATUALIZACAO'' AND v_end.situacao IN (''LIVRE'', ''OCUPADO'') AND v_inv.tipo_inventario::text <> ''LIVRE'' THEN\n', 'abrir: situação');
  d := pg_temp.trocar_uma_vez(d,
    E'NOT IN (''GERAL'', ''ZONA'', ''ENDERECO'')\n',
    E'NOT IN (''GERAL'', ''ZONA'', ''ENDERECO'', ''LIVRE'')\n', 'abrir: fora da lista');
  EXECUTE d;
END $$;

-- 5. Fechar endereço: só os lidos viram item, e o saldo é lido só dos produtos lidos
DO $$
DECLARE d text := pg_get_functiondef('public._fn_inv_end_fechar_rodada(uuid,uuid,uuid,text,text)'::regprocedure);
BEGIN
  IF position('inv_livre' IN d) > 0 THEN RETURN; END IF;
  d := pg_temp.trocar_uma_vez(d,
    E'         AND public._fn_inv_produto_no_escopo(v_inv.id, pz.id)\n',
    E'         AND public._fn_inv_produto_no_escopo(v_inv.id, pz.id)\n'
    || E'         AND (v_inv.tipo_inventario::text <> ''LIVRE'' OR eg.produto_id IN (SELECT l.produto_id FROM lidos l)) /* inv_livre */\n', 'fechar: saldo');
  d := pg_temp.trocar_uma_vez(d,
    E'FROM saldo WHERE v_r = 1 AND qtd > 0\n',
    E'FROM saldo WHERE v_r = 1 AND qtd > 0 AND v_inv.tipo_inventario::text <> ''LIVRE''\n', 'fechar: não lidos');
  EXECUTE d;
END $$;

-- 6. Sem "Falta contar" e cobertura zero (finalizar não pede motivo)
DO $$
DECLARE d text := pg_get_functiondef('public._fn_inv_acomp_faltando(uuid,uuid)'::regprocedure);
BEGIN
  IF position('inv_livre' IN d) > 0 THEN RETURN; END IF;
  d := pg_temp.trocar_uma_vez(d,
    E'  IF NOT FOUND THEN RETURN; END IF;\n',
    E'  IF NOT FOUND THEN RETURN; END IF;\n  IF v_inv.tipo_inventario::text = ''LIVRE'' THEN RETURN; END IF; /* inv_livre */\n', 'faltando');
  EXECUTE d;
END $$;

DO $$
DECLARE d text := pg_get_functiondef('public._fn_inventario_cobertura_geral(uuid,uuid)'::regprocedure);
BEGIN
  IF position('inv_livre' IN d) > 0 THEN RETURN; END IF;
  d := pg_temp.trocar_uma_vez(d,
    E'  IF NOT FOUND THEN RETURN NULL; END IF;\n',
    E'  IF NOT FOUND THEN RETURN NULL; END IF;\n'
    || E'  IF v_inv.tipo_inventario::text = ''LIVRE'' THEN /* inv_livre */\n'
    || E'    RETURN jsonb_build_object(''pares_com_saldo'', 0, ''pares_nao_visitados'', 0, ''enderecos_nao_visitados'', 0,\n'
    || E'                              ''skus_nao_visitados'', 0, ''unidades_nao_visitadas'', 0, ''amostra'', ''[]''::jsonb);\n'
    || E'  END IF;\n', 'cobertura');
  EXECUTE d;
END $$;

-- 7. Coletor: sem lista de endereços (lê qualquer um), cartão sem "endereços sugeridos"
DO $$
DECLARE d text := pg_get_functiondef('public.rpc_coletor_inventario_enderecos_a_contar(uuid)'::regprocedure);
BEGIN
  IF position('inv_livre' IN d) > 0 THEN RETURN; END IF;
  d := pg_temp.trocar_uma_vez(d,
    E'  IF v_inv.modalidade_apuracao IS NULL OR v_inv.tipo_inventario = ''GERAL'' THEN\n',
    E'  IF v_inv.modalidade_apuracao IS NULL OR v_inv.tipo_inventario::text IN (''GERAL'', ''LIVRE'') THEN /* inv_livre */\n', 'a_contar');
  EXECUTE d;
END $$;

DO $$
DECLARE d text := pg_get_functiondef('public.rpc_coletor_inventario_cards(uuid[])'::regprocedure);
BEGIN
  IF position('inv_livre' IN d) > 0 THEN RETURN; END IF;
  d := pg_temp.trocar_uma_vez(d,
    E'CASE WHEN inv.modalidade_apuracao IS NOT NULL AND inv.tipo_inventario <> ''GERAL''\n',
    E'CASE WHEN inv.modalidade_apuracao IS NOT NULL AND inv.tipo_inventario::text NOT IN (''GERAL'', ''LIVRE'') /* inv_livre */\n', 'cards');
  EXECUTE d;
END $$;

-- 8. Finalizar direto da contagem (sem passar por Em apuração)
DO $$
DECLARE d text := pg_get_functiondef('public.rpc_inventario_alterar_status(uuid,text,text)'::regprocedure);
BEGIN
  IF position('inv_livre' IN d) > 0 THEN RETURN; END IF;
  d := pg_temp.trocar_uma_vez(d,
    E'  IF v_acao = ''FINALIZAR'' AND v_por_endereco AND v_inv.status <> ''EM_APURACAO'' THEN\n',
    E'  IF v_acao = ''FINALIZAR'' AND v_por_endereco AND v_inv.status <> ''EM_APURACAO''\n'
    || E'     AND v_inv.tipo_inventario::text <> ''LIVRE'' THEN /* inv_livre */\n', 'alterar_status');
  EXECUTE d;
END $$;

-- _fn_inventario_erp_elegivel não muda: o livre fica fora do envio ao ERP, como o geral
-- (o ERP confere o produto em todos os endereços do armazém; o livre conta só parte deles).
