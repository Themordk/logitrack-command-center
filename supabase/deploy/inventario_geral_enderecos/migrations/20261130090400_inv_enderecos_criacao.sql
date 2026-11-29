-- =====================================================================
-- 2026-11-30 · Inventário geral por endereço (5/6) · Criação e convivência
--
--   • fn_criar_inventario_v2 ganha 4 parâmetros (todos com padrão, chamadas
--     antigas continuam iguais): p_modalidade_apuracao (SALDO | CONTAGENS | UNICA,
--     só no GERAL), p_tolerancia_pct, p_tolerancia_unidades (padrão 0; valem
--     para SALDO e CONTAGENS) e p_permite_mesmo_operador_recontagem (padrão não);
--   • contagem livre (as duas assinaturas), contagem por tarefa e zerar em lote
--     recusam inventário por endereço (CONTAGEM_POR_ENDERECO): o que não foi lido
--     num endereço fechado já vale zero e ninguém conta "por fora" do endereço.
-- As funções são alteradas por trecho (âncora conferida: cada trecho precisa
-- aparecer uma vez), para não sobrescrever mudanças paralelas do QA.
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

-- 1. fn_criar_inventario_v2 com a modalidade de apuração
DO $do$
DECLARE
  v_ass text := 'public.fn_criar_inventario_v2(uuid,uuid,uuid,uuid,text,enum_tipo_inventario,enum_execucao_inventario,boolean,date,uuid,uuid,uuid,uuid,enum_criterio_selecao_inventario,enum_curva,integer,boolean,date,date)';
  d text;
BEGIN
  d := pg_get_functiondef(v_ass::regprocedure);
  d := pg_temp.trocar_uma_vez(d, 'p_data_fim_analise date DEFAULT NULL::date)',
         'p_data_fim_analise date DEFAULT NULL::date, p_modalidade_apuracao text DEFAULT NULL::text, p_tolerancia_pct numeric DEFAULT 0, p_tolerancia_unidades numeric DEFAULT 0, p_permite_mesmo_operador_recontagem boolean DEFAULT false)',
         'criar_v2 (assinatura)');
  d := pg_temp.trocar_uma_vez(d, E'DECLARE\n  v_inventario_id uuid;',
         E'DECLARE\n  v_modalidade text := nullif(upper(btrim(coalesce(p_modalidade_apuracao, \'\'))), \'\');\n  v_inventario_id uuid;',
         'criar_v2 (declare)');
  d := pg_temp.trocar_uma_vez(d, E'  IF p_tipo_inventario=\'ZONA\' AND p_zona_atividade_id IS NULL',
         E'  -- Inventário geral por endereço: modalidade de apuração e tolerância\n'
      || E'  IF v_modalidade IS NOT NULL AND v_modalidade NOT IN (\'SALDO\', \'CONTAGENS\', \'UNICA\') THEN\n'
      || E'    RETURN json_build_object(\'sucesso\', false, \'codigo\', \'MODALIDADE_INVALIDA\',\n'
      || E'      \'mensagem\', \'Escolha como apurar as diferenças: contagem × saldo, contagem × contagem ou contagem única.\');\n'
      || E'  END IF;\n'
      || E'  IF v_modalidade IS NOT NULL AND p_tipo_inventario <> \'GERAL\' THEN\n'
      || E'    RETURN json_build_object(\'sucesso\', false, \'codigo\', \'MODALIDADE_SO_GERAL\',\n'
      || E'      \'mensagem\', \'A contagem por endereço com apuração vale só para o inventário geral.\');\n'
      || E'  END IF;\n'
      || E'  IF coalesce(p_tolerancia_pct, 0) < 0 OR coalesce(p_tolerancia_pct, 0) > 100 OR coalesce(p_tolerancia_unidades, 0) < 0 THEN\n'
      || E'    RETURN json_build_object(\'sucesso\', false, \'codigo\', \'TOLERANCIA_INVALIDA\',\n'
      || E'      \'mensagem\', \'A tolerância vai de 0 a 100% e, em unidades, não pode ser negativa.\');\n'
      || E'  END IF;\n\n'
      || E'  IF p_tipo_inventario=\'ZONA\' AND p_zona_atividade_id IS NULL',
         'criar_v2 (validação)');
  d := pg_temp.trocar_uma_vez(d, 'priorizar_picking,data_inicio_analise,data_fim_analise,total_itens,cursor_processamento,iniciado_em',
         'priorizar_picking,data_inicio_analise,data_fim_analise,total_itens,cursor_processamento,iniciado_em,'
      || 'modalidade_apuracao,tolerancia_pct,tolerancia_unidades,permite_mesmo_operador_recontagem',
         'criar_v2 (colunas)');
  d := pg_temp.trocar_uma_vez(d, E'    0,0,now()\n  ) RETURNING id INTO v_inventario_id;',
         E'    0,0,now(),\n'
      || E'    v_modalidade,\n'
      || E'    CASE WHEN v_modalidade IN (\'SALDO\', \'CONTAGENS\') THEN coalesce(p_tolerancia_pct, 0) ELSE 0 END,\n'
      || E'    CASE WHEN v_modalidade IN (\'SALDO\', \'CONTAGENS\') THEN coalesce(p_tolerancia_unidades, 0) ELSE 0 END,\n'
      || E'    CASE WHEN v_modalidade IS NOT NULL THEN coalesce(p_permite_mesmo_operador_recontagem, false) ELSE false END\n'
      || E'  ) RETURNING id INTO v_inventario_id;',
         'criar_v2 (valores)');
  EXECUTE 'DROP FUNCTION ' || v_ass;
  EXECUTE d;
END
$do$;
REVOKE ALL ON FUNCTION public.fn_criar_inventario_v2(uuid,uuid,uuid,uuid,text,enum_tipo_inventario,enum_execucao_inventario,boolean,date,uuid,uuid,uuid,uuid,enum_criterio_selecao_inventario,enum_curva,integer,boolean,date,date,text,numeric,numeric,boolean) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.fn_criar_inventario_v2(uuid,uuid,uuid,uuid,text,enum_tipo_inventario,enum_execucao_inventario,boolean,date,uuid,uuid,uuid,uuid,enum_criterio_selecao_inventario,enum_curva,integer,boolean,date,date,text,numeric,numeric,boolean) TO authenticated, service_role;

-- 2. Contagem livre (duas assinaturas): recusa inventário por endereço
DO $do$
DECLARE f text; d text;
BEGIN
  FOREACH f IN ARRAY ARRAY[
    'public.fn_inventario_contagem_livre(uuid,uuid,uuid,numeric,text,numeric,text,date,date,uuid)',
    'public.fn_inventario_contagem_livre(uuid,uuid,uuid,numeric,text,numeric)'] LOOP
    d := pg_get_functiondef(f::regprocedure);
    d := pg_temp.trocar_uma_vez(d, E'    IF v_inv.status <> \'EM_CONTAGEM\' THEN',
           E'    IF EXISTS (SELECT 1 FROM public.inventario i2 WHERE i2.id = p_inventario_id AND i2.modalidade_apuracao IS NOT NULL) THEN\n'
        || E'        RETURN json_build_object(\'sucesso\', false, \'codigo\', \'CONTAGEM_POR_ENDERECO\',\n'
        || E'               \'mensagem\', \'Este inventário é contado por endereço. Volte e abra o inventário de novo no coletor.\');\n'
        || E'    END IF;\n'
        || E'    IF v_inv.status <> \'EM_CONTAGEM\' THEN', f);
    EXECUTE d;
  END LOOP;
END
$do$;

-- 3. Contagem por tarefa: recusa item de inventário por endereço
DO $do$
DECLARE d text;
BEGIN
  d := pg_get_functiondef('public.fn_inventario_registrar_contagem(uuid,uuid,uuid,integer,numeric,uuid,text,date,date,uuid,uuid)'::regprocedure);
  d := pg_temp.trocar_uma_vez(d, E'  SELECT status INTO v_inv_status FROM public.inventario',
         E'  IF EXISTS (SELECT 1 FROM public.inventario i2 WHERE i2.id = v_tarefa.id_documento_origem AND i2.modalidade_apuracao IS NOT NULL) THEN\n'
      || E'    RETURN jsonb_build_object(\'sucesso\', false, \'codigo\', \'CONTAGEM_POR_ENDERECO\',\n'
      || E'      \'mensagem\', \'Este inventário é contado por endereço. Abra o endereço no coletor para contar.\');\n'
      || E'  END IF;\n\n'
      || E'  SELECT status INTO v_inv_status FROM public.inventario', 'registrar_contagem');
  EXECUTE d;
END
$do$;

-- 4. Zerar em lote: no inventário por endereço o zero já é automático
DO $do$
DECLARE d text;
BEGIN
  d := pg_get_functiondef('public.rpc_inventario_zerar_nao_contados(uuid,integer,text,text,integer,integer,integer,integer)'::regprocedure);
  d := pg_temp.trocar_uma_vez(d, E'  IF p_contagem IS NULL OR p_contagem NOT IN (1, 2) THEN',
         E'  IF v_inv.modalidade_apuracao IS NOT NULL THEN\n'
      || E'    RETURN jsonb_build_object(\'sucesso\', false, \'codigo\', \'CONTAGEM_POR_ENDERECO\',\n'
      || E'      \'mensagem\', \'No inventário por endereço, o produto com saldo que não foi lido num endereço fechado já conta como zero.\');\n'
      || E'  END IF;\n'
      || E'  IF p_contagem IS NULL OR p_contagem NOT IN (1, 2) THEN', 'zerar');
  EXECUTE d;
END
$do$;
