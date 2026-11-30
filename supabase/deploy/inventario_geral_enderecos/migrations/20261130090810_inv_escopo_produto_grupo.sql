-- =====================================================================
-- 2026-11-30 · Inventário por endereço com escopo (2/2) · produto, grupo e subgrupo
--
-- Produto, grupo e subgrupo de produto passam a ser contados por endereço, com o
-- mesmo motor do geral. O escopo do inventário só diz o que vale no endereço:
--   • _fn_inv_no_escopo / _fn_inv_produto_no_escopo  regra única de "produto no escopo"
--   • _fn_inv_end_sugeridos(_escopo)  endereços a contar: saldo dos produtos do escopo
--                                     + picking mapeado deles, na ordem do percurso
--   • leitura (parte) recusa produto fora do escopo (PRODUTO_FORA_DO_ESCOPO);
--   • fechar o endereço só zera produto do escopo (os outros produtos do endereço
--     não entram no inventário);
--   • abrir endereço fora da lista é permitido, com aviso (dados.fora_da_lista);
--   • cobertura ("saldo não contado") só olha produtos do escopo;
--   • fn_criar_inventario_v2 ganha p_subgrupo_produto_id; produto, grupo e subgrupo
--     nascem por endereço (padrão: contagem × saldo, tolerância 0, outro operador
--     reconta), em contagem e sem tarefas prévias; sobreposição checada por produto;
--   • rpc_inventario_preview_escopo (web) e rpc_coletor_inventario_enderecos_a_contar
--     (coletor); a situação do coletor devolve o escopo;
--   • contagem por tarefa (fn_inventario_buscar_tarefas) não entrega inventário por
--     endereço; um inventário geral em apuração também bloqueia a criação de outro;
--   • o resumo do endereço aberto devolve os produtos esperados nele (sem quantidade).
-- Inventários antigos (sem modalidade) seguem no fluxo de tarefas até terminarem.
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

-- 0. Proteção: criar_v2 como o passo 5/6 deixou
DO $$
BEGIN
  IF md5(pg_get_functiondef('public.fn_criar_inventario_v2(uuid,uuid,uuid,uuid,text,enum_tipo_inventario,enum_execucao_inventario,boolean,date,uuid,uuid,uuid,uuid,enum_criterio_selecao_inventario,enum_curva,integer,boolean,date,date,text,numeric,numeric,boolean)'::regprocedure))
     <> '638724b13774641874e5f57012941d12' THEN
    RAISE EXCEPTION 'fn_criar_inventario_v2 mudou depois do passo 5/6. Revise antes de aplicar.';
  END IF;
END $$;

-- 1. Cópia das funções de fora deste pacote que mudam aqui (reversão)
INSERT INTO integracao.bkp_funcao_definicao (id, funcao, definicao, motivo, criado_em)
SELECT gen_random_uuid(), f, pg_get_functiondef(f::regprocedure), 'Antes de inventario_geral_enderecos', now()
  FROM unnest(ARRAY[
    'public._fn_inventario_cobertura_geral(uuid,uuid)',
    'public._fn_inventario_aberto_no_armazem(uuid,uuid,uuid,boolean)',
    'public.fn_inventario_buscar_tarefas(uuid,uuid,uuid,uuid,integer)'
  ]) AS f
 WHERE to_regprocedure(f) IS NOT NULL
   AND NOT EXISTS (SELECT 1 FROM integracao.bkp_funcao_definicao b
                    WHERE b.funcao = f AND b.motivo = 'Antes de inventario_geral_enderecos');

-- 2. Escopo por subgrupo e modalidade para produto, grupo e subgrupo
ALTER TABLE public.inventario ADD COLUMN IF NOT EXISTS subgrupo_produto_id uuid REFERENCES public.subgrupo_produto(id);
ALTER TABLE public.inventario DROP CONSTRAINT IF EXISTS inventario_modalidade_apuracao_check;
ALTER TABLE public.inventario ADD CONSTRAINT inventario_modalidade_apuracao_check
  CHECK (modalidade_apuracao IS NULL OR (modalidade_apuracao IN ('SALDO', 'CONTAGENS', 'UNICA')
         AND tipo_inventario IN ('GERAL', 'PRODUTO', 'GRUPO_PRODUTO', 'SUBGRUPO_PRODUTO')));
ALTER TABLE public.inventario DROP CONSTRAINT IF EXISTS inventario_subgrupo_check;
ALTER TABLE public.inventario ADD CONSTRAINT inventario_subgrupo_check
  CHECK (tipo_inventario <> 'SUBGRUPO_PRODUTO' OR (subgrupo_produto_id IS NOT NULL AND modalidade_apuracao IS NOT NULL));
COMMENT ON COLUMN public.inventario.modalidade_apuracao IS
  'Inventário por endereço (geral, produto, grupo ou subgrupo): SALDO, CONTAGENS ou UNICA. NULL = fluxo antigo (contagem livre ou por tarefa). Não muda depois de criado.';
COMMENT ON COLUMN public.inventario.subgrupo_produto_id IS 'Escopo do inventário por subgrupo de produto.';

-- 3. Regra única de escopo
CREATE OR REPLACE FUNCTION public._fn_inv_no_escopo(
  p_tipo text, p_esc_produto uuid, p_esc_grupo uuid, p_esc_subgrupo uuid,
  p_produto uuid, p_grupo uuid, p_subgrupo uuid)
RETURNS boolean LANGUAGE sql IMMUTABLE SET search_path TO 'public' AS $function$
  SELECT coalesce(CASE p_tipo
           WHEN 'GERAL' THEN true
           WHEN 'PRODUTO' THEN p_produto = p_esc_produto
           WHEN 'GRUPO_PRODUTO' THEN p_grupo = p_esc_grupo
           WHEN 'SUBGRUPO_PRODUTO' THEN p_subgrupo = p_esc_subgrupo
         END, false);
$function$;

CREATE OR REPLACE FUNCTION public._fn_inv_produto_no_escopo(p_inventario_id uuid, p_produto_id uuid)
RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path TO 'public' AS $function$
  SELECT coalesce((
    SELECT public._fn_inv_no_escopo(i.tipo_inventario::text, i.produto_id, i.grupo_produto_id, i.subgrupo_produto_id,
                                    p.id, p.grupo_id, p.subgrupo_id)
      FROM public.inventario i
      JOIN public.produto p ON p.id = p_produto_id AND p.tenant_id = i.tenant_id
     WHERE i.id = p_inventario_id), false);
$function$;

-- Rótulo do escopo para telas ("123456 · FILTRO AR GOL", "Filtros", "Filtros › Ar")
CREATE OR REPLACE FUNCTION public._fn_inv_escopo_json(p_inventario_id uuid)
RETURNS jsonb LANGUAGE sql STABLE SECURITY DEFINER SET search_path TO 'public' AS $function$
  SELECT jsonb_build_object(
           'tipo', i.tipo_inventario,
           'produto_id', i.produto_id, 'grupo_id', i.grupo_produto_id, 'subgrupo_id', i.subgrupo_produto_id,
           'rotulo', CASE i.tipo_inventario::text
                       WHEN 'PRODUTO' THEN (SELECT concat_ws(' · ', p.sku, p.descricao) FROM public.produto p WHERE p.id = i.produto_id)
                       WHEN 'GRUPO_PRODUTO' THEN (SELECT g.descricao FROM public.grupo_produto g WHERE g.id = i.grupo_produto_id)
                       WHEN 'SUBGRUPO_PRODUTO' THEN (SELECT concat_ws(' › ', g.descricao, s.descricao)
                                                      FROM public.subgrupo_produto s
                                                      LEFT JOIN public.grupo_produto g ON g.id = s.grupo_id
                                                     WHERE s.id = i.subgrupo_produto_id)
                     END)
    FROM public.inventario i WHERE i.id = p_inventario_id;
$function$;

-- 4. Endereços a contar: saldo dos produtos do escopo + picking mapeado deles, na ordem do percurso
CREATE OR REPLACE FUNCTION public._fn_inv_end_sugeridos_escopo(
  p_tenant_id uuid, p_empresa_id uuid, p_armazem_id uuid, p_tipo text,
  p_produto_id uuid, p_grupo_id uuid, p_subgrupo_id uuid)
RETURNS TABLE (endereco_id uuid, com_saldo boolean, picking boolean, ordem numeric)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path TO 'public' AS $function$
  WITH prods AS (
    SELECT p.id FROM public.produto p
     WHERE p.tenant_id = p_tenant_id AND p.empresa_id = p_empresa_id AND p_tipo <> 'GERAL'
       AND public._fn_inv_no_escopo(p_tipo, p_produto_id, p_grupo_id, p_subgrupo_id, p.id, p.grupo_id, p.subgrupo_id)
  ), s AS (
    SELECT DISTINCT eg.endereco_id FROM public.estoque_geral eg
     WHERE eg.tenant_id = p_tenant_id AND eg.empresa_id = p_empresa_id AND eg.quantidade_total > 0
       AND eg.produto_id IN (SELECT id FROM prods)
  ), pk AS (
    SELECT DISTINCT pp.endereco_id FROM public.picking_produto pp
     WHERE pp.tenant_id = p_tenant_id AND pp.armazem_id = p_armazem_id AND pp.ativo
       AND pp.produto_id IN (SELECT id FROM prods)
  )
  SELECT e.id, e.id IN (SELECT endereco_id FROM s), e.id IN (SELECT endereco_id FROM pk),
         (coalesce(oe.sequencia, 999) * 1000000 + coalesce(e.predio, 0) * 10000
          + coalesce(e.nivel, 0) * 100 + coalesce(e.apto, 0))::numeric
    FROM public.endereco e
    LEFT JOIN LATERAL (
      SELECT o.sequencia FROM public.ordem_expedicao o
       WHERE o.tenant_id = e.tenant_id AND o.rua = e.rua AND (o.armazem_id = e.armazem_id OR o.armazem_id IS NULL)
       ORDER BY (o.armazem_id IS NULL), o.sequencia LIMIT 1) oe ON true
   WHERE e.tenant_id = p_tenant_id AND e.armazem_id = p_armazem_id AND e.ativo
     AND (e.id IN (SELECT endereco_id FROM s) OR e.id IN (SELECT endereco_id FROM pk));
$function$;

CREATE OR REPLACE FUNCTION public._fn_inv_end_sugeridos(p_tenant_id uuid, p_inventario_id uuid)
RETURNS TABLE (endereco_id uuid, com_saldo boolean, picking boolean, ordem numeric)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path TO 'public' AS $function$
  SELECT s.* FROM public.inventario i
   CROSS JOIN LATERAL public._fn_inv_end_sugeridos_escopo(i.tenant_id, i.empresa_id, i.armazem_id, i.tipo_inventario::text,
                                                          i.produto_id, i.grupo_produto_id, i.subgrupo_produto_id) s
   WHERE i.id = p_inventario_id AND i.tenant_id = p_tenant_id;
$function$;

DO $$
DECLARE f text;
BEGIN
  FOREACH f IN ARRAY ARRAY[
    'public._fn_inv_no_escopo(text,uuid,uuid,uuid,uuid,uuid,uuid)',
    'public._fn_inv_produto_no_escopo(uuid,uuid)',
    'public._fn_inv_escopo_json(uuid)',
    'public._fn_inv_end_sugeridos_escopo(uuid,uuid,uuid,text,uuid,uuid,uuid)',
    'public._fn_inv_end_sugeridos(uuid,uuid)'] LOOP
    EXECUTE format('REVOKE ALL ON FUNCTION %s FROM PUBLIC, anon, authenticated', f);
  END LOOP;
END $$;

-- 5. Motor por endereço respeitando o escopo
DO $do$
DECLARE d text;
BEGIN
  -- Fechar: só produto do escopo com saldo entra (os outros produtos do endereço ficam fora)
  d := pg_get_functiondef('public._fn_inv_end_fechar_rodada(uuid,uuid,uuid,text,text)'::regprocedure);
  d := pg_temp.trocar_uma_vez(d,
    E'        FROM public.estoque_geral eg\n       WHERE eg.tenant_id = p_tenant_id AND eg.empresa_id = v_inv.empresa_id AND eg.endereco_id = v_rod.endereco_id\n',
    E'        FROM public.estoque_geral eg\n        JOIN public.produto pz ON pz.id = eg.produto_id\n'
 || E'       WHERE eg.tenant_id = p_tenant_id AND eg.empresa_id = v_inv.empresa_id AND eg.endereco_id = v_rod.endereco_id\n'
 || E'         AND public._fn_inv_no_escopo(v_inv.tipo_inventario::text, v_inv.produto_id, v_inv.grupo_produto_id,\n'
 || E'                                      v_inv.subgrupo_produto_id, pz.id, pz.grupo_id, pz.subgrupo_id)\n',
    'fechar_rodada');
  EXECUTE d;

  -- Abrir: endereço fora da lista do inventário abre com aviso
  d := pg_get_functiondef('public._fn_inv_end_abrir_rodada(uuid,uuid,uuid,numeric)'::regprocedure);
  d := pg_temp.trocar_uma_vez(d, E'  RETURN v_ret;\nEXCEPTION WHEN unique_violation THEN',
    E'  IF v_inv.tipo_inventario <> \'GERAL\'\n'
 || E'     AND NOT EXISTS (SELECT 1 FROM public._fn_inv_end_sugeridos(v_tenant, p_inventario_id) s WHERE s.endereco_id = v_end.id) THEN\n'
 || E'    v_ret := jsonb_set(v_ret, \'{dados,fora_da_lista}\', \'true\'::jsonb)\n'
 || E'          || jsonb_build_object(\'mensagem\', format(\'Endereço %s aberto. Ele está fora da lista deste inventário: leia só os produtos do inventário.\', v_rotulo));\n'
 || E'  END IF;\n'
 || E'  RETURN v_ret;\nEXCEPTION WHEN unique_violation THEN',
    'abrir_rodada');
  EXECUTE d;

  -- Leitura: produto fora do escopo é recusado
  d := pg_get_functiondef('public.rpc_coletor_inventario_endereco_parte(uuid,text,numeric,text,date,date,uuid)'::regprocedure);
  d := pg_temp.trocar_uma_vez(d, E'  INSERT INTO public.inventario_contagem_parte (',
    E'  IF NOT public._fn_inv_produto_no_escopo(v_rod.inventario_id, v_emb.produto_id) THEN\n'
 || E'    RETURN jsonb_build_object(\'sucesso\', false, \'codigo\', \'PRODUTO_FORA_DO_ESCOPO\',\n'
 || E'      \'mensagem\', format(\'O produto %s não faz parte deste inventário. A leitura não foi registrada.\', v_emb.sku),\n'
 || E'      \'dados\', jsonb_build_object(\'produto\', jsonb_build_object(\'id\', v_emb.produto_id, \'sku\', v_emb.sku, \'descricao\', v_emb.descricao)));\n'
 || E'  END IF;\n\n'
 || E'  INSERT INTO public.inventario_contagem_parte (',
    'parte');
  EXECUTE d;

  -- Situação do coletor: devolve o escopo (o aparelho recusa produto fora dele antes de enviar)
  d := pg_get_functiondef('public.rpc_coletor_inventario_enderecos_situacao(uuid)'::regprocedure);
  d := pg_temp.trocar_uma_vez(d,
    E'\'permite_mesmo_operador_recontagem\', v_inv.permite_mesmo_operador_recontagem),',
    E'\'permite_mesmo_operador_recontagem\', v_inv.permite_mesmo_operador_recontagem,\n'
 || E'                                     \'escopo\', public._fn_inv_escopo_json(v_inv.id)),',
    'situacao');
  EXECUTE d;

  -- Cobertura ("saldo não contado"): só produtos do escopo
  d := pg_get_functiondef('public._fn_inventario_cobertura_geral(uuid,uuid)'::regprocedure);
  d := pg_temp.trocar_uma_vez(d, 'SELECT id, empresa_id, armazem_id INTO v_inv FROM public.inventario',
    'SELECT id, empresa_id, armazem_id, tipo_inventario, produto_id, grupo_produto_id, subgrupo_produto_id INTO v_inv FROM public.inventario',
    'cobertura (inventário)');
  d := pg_temp.trocar_uma_vez(d,
    E'      JOIN public.endereco e ON e.id = eg.endereco_id AND e.tenant_id = p_tenant_id\n',
    E'      JOIN public.endereco e ON e.id = eg.endereco_id AND e.tenant_id = p_tenant_id\n'
 || E'      JOIN public.produto pz ON pz.id = eg.produto_id\n',
    'cobertura (join)');
  d := pg_temp.trocar_uma_vez(d, E'       AND e.armazem_id = v_inv.armazem_id AND e.ativo\n',
    E'       AND e.armazem_id = v_inv.armazem_id AND e.ativo\n'
 || E'       AND public._fn_inv_no_escopo(v_inv.tipo_inventario::text, v_inv.produto_id, v_inv.grupo_produto_id,\n'
 || E'                                    v_inv.subgrupo_produto_id, pz.id, pz.grupo_id, pz.subgrupo_id)\n',
    'cobertura (escopo)');
  EXECUTE d;

  -- Geral em apuração também está aberto
  d := pg_get_functiondef('public._fn_inventario_aberto_no_armazem(uuid,uuid,uuid,boolean)'::regprocedure);
  d := pg_temp.trocar_uma_vez(d, E'\'AGUARDANDO_RECONTAGEM\', \'EM_ANALISE\')',
    E'\'AGUARDANDO_RECONTAGEM\', \'EM_ANALISE\', \'EM_APURACAO\')', 'aberto_no_armazem');
  EXECUTE d;

  -- Contagem por tarefa não entrega inventário por endereço
  d := pg_get_functiondef('public.fn_inventario_buscar_tarefas(uuid,uuid,uuid,uuid,integer)'::regprocedure);
  d := pg_temp.trocar_uma_vez(d, E'    -- GERAL: contagem livre\n',
    E'    IF EXISTS (SELECT 1 FROM public.inventario i2 WHERE i2.id = p_inventario_id AND i2.modalidade_apuracao IS NOT NULL) THEN\n'
 || E'        RETURN;\n'
 || E'    END IF;\n\n'
 || E'    -- GERAL: contagem livre\n',
    'buscar_tarefas');
  EXECUTE d;
END
$do$;

-- 6. Criação: produto, grupo e subgrupo por endereço
DROP FUNCTION public.fn_criar_inventario_v2(uuid,uuid,uuid,uuid,text,enum_tipo_inventario,enum_execucao_inventario,boolean,date,uuid,uuid,uuid,uuid,enum_criterio_selecao_inventario,enum_curva,integer,boolean,date,date,text,numeric,numeric,boolean);
CREATE FUNCTION public.fn_criar_inventario_v2(
  p_tenant_id uuid, p_empresa_id uuid, p_armazem_id uuid, p_usuario_id uuid, p_descricao text,
  p_tipo_inventario enum_tipo_inventario, p_tipo_execucao enum_execucao_inventario,
  p_bloquear_movimentacao boolean DEFAULT true, p_data_planejada date DEFAULT NULL::date,
  p_zona_atividade_id uuid DEFAULT NULL::uuid, p_endereco_id uuid DEFAULT NULL::uuid,
  p_produto_id uuid DEFAULT NULL::uuid, p_grupo_produto_id uuid DEFAULT NULL::uuid,
  p_criterio_selecao enum_criterio_selecao_inventario DEFAULT NULL::enum_criterio_selecao_inventario,
  p_curva enum_curva DEFAULT NULL::enum_curva, p_max_enderecos_dia integer DEFAULT NULL::integer,
  p_priorizar_picking boolean DEFAULT false, p_data_inicio_analise date DEFAULT NULL::date,
  p_data_fim_analise date DEFAULT NULL::date, p_modalidade_apuracao text DEFAULT NULL::text,
  p_tolerancia_pct numeric DEFAULT 0, p_tolerancia_unidades numeric DEFAULT 0,
  p_permite_mesmo_operador_recontagem boolean DEFAULT false, p_subgrupo_produto_id uuid DEFAULT NULL::uuid)
RETURNS json LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public' AS $function$
DECLARE
  v_modalidade text := nullif(upper(btrim(coalesce(p_modalidade_apuracao, ''))), '');
  v_escopo boolean;
  v_inventario_id uuid;
  v_considerar_saldo boolean;
  v_status_inicial public.enum_status_inventario;
  v_bloquear boolean;
  v_proximo_passo text;
  v_auth_tenant uuid;
  v_conflito bigint;
  v_qtd_conflito integer;
  v_amostra json;
BEGIN
  v_auth_tenant := public.get_current_tenant();
  IF auth.uid() IS NULL OR v_auth_tenant IS NULL OR v_auth_tenant <> p_tenant_id THEN
    RETURN json_build_object('sucesso', false, 'codigo', 'CONTEXTO_TENANT_INVALIDO');
  END IF;
  IF NOT EXISTS (SELECT 1 FROM public.empresa e WHERE e.id=p_empresa_id AND e.tenant_id=p_tenant_id AND e.ativo=true) THEN
    RETURN json_build_object('sucesso', false, 'codigo', 'EMPRESA_INVALIDA');
  END IF;
  IF NOT EXISTS (SELECT 1 FROM public.armazem a WHERE a.id=p_armazem_id AND a.tenant_id=p_tenant_id AND a.empresa_id=p_empresa_id AND a.ativo=true) THEN
    RETURN json_build_object('sucesso', false, 'codigo', 'ARMAZEM_INVALIDO');
  END IF;
  IF p_usuario_id IS NULL OR NOT EXISTS (
    SELECT 1 FROM public.usuario u
    WHERE u.id=p_usuario_id AND u.auth_user_id=auth.uid()
      AND u.tenant_id=p_tenant_id AND u.empresa_id=p_empresa_id AND u.ativo=true
  ) THEN
    RETURN json_build_object('sucesso', false, 'codigo', 'USUARIO_INVALIDO');
  END IF;
  IF NOT EXISTS (
    SELECT 1 FROM public.inventario_tipo_tarefa itt
    JOIN public.tipo_tarefa tt ON tt.id=itt.tipo_tarefa_id
    WHERE itt.tenant_id=p_tenant_id AND itt.tipo_execucao=p_tipo_execucao
      AND tt.tenant_id=p_tenant_id AND tt.ativo=true
  ) THEN
    RETURN json_build_object('sucesso', false, 'codigo', 'TIPO_TAREFA_NAO_CONFIGURADO');
  END IF;

  -- Produto, grupo e subgrupo são sempre por endereço (padrão: contagem × saldo)
  IF v_modalidade IS NULL AND p_tipo_inventario IN ('PRODUTO', 'GRUPO_PRODUTO', 'SUBGRUPO_PRODUTO') THEN
    v_modalidade := 'SALDO';
  END IF;
  IF v_modalidade IS NOT NULL AND v_modalidade NOT IN ('SALDO', 'CONTAGENS', 'UNICA') THEN
    RETURN json_build_object('sucesso', false, 'codigo', 'MODALIDADE_INVALIDA',
      'mensagem', 'Escolha como apurar as diferenças: contagem × saldo, contagem × contagem ou contagem única.');
  END IF;
  IF v_modalidade IS NOT NULL AND p_tipo_inventario NOT IN ('GERAL', 'PRODUTO', 'GRUPO_PRODUTO', 'SUBGRUPO_PRODUTO') THEN
    RETURN json_build_object('sucesso', false, 'codigo', 'MODALIDADE_NAO_PERMITIDA',
      'mensagem', 'A contagem por endereço vale para o inventário geral, por produto, por grupo e por subgrupo de produto.');
  END IF;
  IF coalesce(p_tolerancia_pct, 0) < 0 OR coalesce(p_tolerancia_pct, 0) > 100 OR coalesce(p_tolerancia_unidades, 0) < 0 THEN
    RETURN json_build_object('sucesso', false, 'codigo', 'TOLERANCIA_INVALIDA',
      'mensagem', 'A tolerância vai de 0 a 100% e, em unidades, não pode ser negativa.');
  END IF;
  v_escopo := v_modalidade IS NOT NULL AND p_tipo_inventario <> 'GERAL';

  IF p_tipo_inventario='ZONA' AND p_zona_atividade_id IS NULL THEN RETURN json_build_object('sucesso',false,'codigo','ESCOPO_ZONA_OBRIGATORIO'); END IF;
  IF p_tipo_inventario='ENDERECO' AND p_endereco_id IS NULL THEN RETURN json_build_object('sucesso',false,'codigo','ESCOPO_ENDERECO_OBRIGATORIO'); END IF;
  IF p_tipo_inventario='PRODUTO' AND p_produto_id IS NULL THEN RETURN json_build_object('sucesso',false,'codigo','ESCOPO_PRODUTO_OBRIGATORIO'); END IF;
  IF p_tipo_inventario='GRUPO_PRODUTO' AND p_grupo_produto_id IS NULL THEN RETURN json_build_object('sucesso',false,'codigo','ESCOPO_GRUPO_OBRIGATORIO'); END IF;
  IF p_tipo_inventario='SUBGRUPO_PRODUTO' AND p_subgrupo_produto_id IS NULL THEN
    RETURN json_build_object('sucesso',false,'codigo','ESCOPO_SUBGRUPO_OBRIGATORIO', 'mensagem', 'Escolha o subgrupo de produto.');
  END IF;

  IF p_tipo_inventario='ROTATIVO' THEN
    IF p_criterio_selecao IS NULL THEN
      RETURN json_build_object('sucesso',false,'codigo','CRITERIO_ROTATIVO_OBRIGATORIO');
    END IF;
    IF p_criterio_selecao NOT IN ('SAIDAS','CORTES','ESTORNOS','DEVOLUCOES') THEN
      RETURN json_build_object('sucesso',false,'codigo','CRITERIO_DESCONTINUADO');
    END IF;
    IF p_data_inicio_analise IS NULL OR p_data_fim_analise IS NULL THEN
      RETURN json_build_object('sucesso',false,'codigo','PERIODO_OBRIGATORIO');
    END IF;
    IF p_data_inicio_analise > p_data_fim_analise THEN
      RETURN json_build_object('sucesso',false,'codigo','PERIODO_INVALIDO');
    END IF;
  END IF;

  IF v_escopo THEN
    IF NOT EXISTS (SELECT 1 FROM public._fn_inv_end_sugeridos_escopo(p_tenant_id, p_empresa_id, p_armazem_id,
                     p_tipo_inventario::text, p_produto_id, p_grupo_produto_id, p_subgrupo_produto_id)) THEN
      RETURN json_build_object('sucesso',false,'codigo','SEM_ITENS_ELEGIVEIS',
        'mensagem','Nenhum endereço deste armazém tem saldo ou picking dos produtos escolhidos.');
    END IF;
  ELSIF p_tipo_inventario <> 'GERAL' AND NOT EXISTS (
    SELECT 1 FROM public.fn_inventario_itens_elegiveis(
      p_tenant_id, p_empresa_id, p_armazem_id, p_tipo_inventario,
      p_zona_atividade_id, p_endereco_id, p_produto_id, p_grupo_produto_id,
      CASE WHEN p_tipo_inventario='ROTATIVO' THEN p_criterio_selecao END, NULL,
      p_data_inicio_analise, p_data_fim_analise)
  ) THEN
    RETURN json_build_object('sucesso',false,'codigo','SEM_ITENS_ELEGIVEIS',
      'mensagem','Nenhum endereço com saldo atende aos critérios do inventário.');
  END IF;

  -- Um produto só fica em um inventário de ATUALIZAÇÃO aberto por vez no armazém
  IF p_tipo_execucao = 'ATUALIZACAO' THEN
    PERFORM pg_advisory_xact_lock(hashtextextended('inventario_escopo:' || p_armazem_id::text, 0));
    IF p_tipo_inventario = 'GERAL' THEN
      v_conflito := public._fn_inventario_aberto_no_armazem(p_tenant_id, p_armazem_id, NULL, false);
      IF v_conflito IS NOT NULL THEN
        RETURN json_build_object('sucesso', false, 'codigo', 'INVENTARIO_SOBREPOSTO',
          'mensagem', format('O inventário nº %s, de atualização, está aberto neste armazém. Finalize, encerre ou cancele esse inventário antes de abrir um geral.', v_conflito),
          'dados', json_build_object('inventario_numero', v_conflito, 'total', NULL));
      END IF;
    ELSE
      v_conflito := public._fn_inventario_aberto_no_armazem(p_tenant_id, p_armazem_id, NULL, true);
      IF v_conflito IS NOT NULL THEN
        RETURN json_build_object('sucesso', false, 'codigo', 'INVENTARIO_SOBREPOSTO',
          'mensagem', format('O inventário geral nº %s está aberto neste armazém e já cobre estes endereços. Finalize, encerre ou cancele o geral antes.', v_conflito),
          'dados', json_build_object('inventario_numero', v_conflito, 'total', NULL));
      END IF;

      -- Outro inventário por endereço (produto, grupo ou subgrupo) com produto em comum
      SELECT i.numero_inventario INTO v_conflito
        FROM public.inventario i
       WHERE i.tenant_id = p_tenant_id AND i.armazem_id = p_armazem_id AND i.tipo_execucao = 'ATUALIZACAO'
         AND i.modalidade_apuracao IS NOT NULL AND i.tipo_inventario <> 'GERAL'
         AND i.status IN ('CRIADO', 'GERANDO_TAREFAS', 'EM_CONTAGEM', 'AGUARDANDO_RECONTAGEM', 'EM_ANALISE', 'EM_APURACAO')
         AND EXISTS (
           SELECT 1 FROM public.produto p
            WHERE p.tenant_id = p_tenant_id AND p.empresa_id = p_empresa_id
              AND public._fn_inv_no_escopo(i.tipo_inventario::text, i.produto_id, i.grupo_produto_id, i.subgrupo_produto_id,
                                           p.id, p.grupo_id, p.subgrupo_id)
              AND ((v_escopo AND public._fn_inv_no_escopo(p_tipo_inventario::text, p_produto_id, p_grupo_produto_id,
                                                          p_subgrupo_produto_id, p.id, p.grupo_id, p.subgrupo_id))
                OR (NOT v_escopo AND p.id IN (
                      SELECT el.produto_id FROM public.fn_inventario_itens_elegiveis(
                        p_tenant_id, p_empresa_id, p_armazem_id, p_tipo_inventario,
                        p_zona_atividade_id, p_endereco_id, p_produto_id, p_grupo_produto_id,
                        CASE WHEN p_tipo_inventario='ROTATIVO' THEN p_criterio_selecao END, NULL,
                        p_data_inicio_analise, p_data_fim_analise) el))))
       ORDER BY i.numero_inventario LIMIT 1;
      IF v_conflito IS NOT NULL THEN
        RETURN json_build_object('sucesso', false, 'codigo', 'INVENTARIO_SOBREPOSTO',
          'mensagem', format('O inventário nº %s, ainda aberto, já conta produtos deste escopo neste armazém. Finalize, encerre ou cancele aquele inventário antes, ou mude o escopo.', v_conflito),
          'dados', json_build_object('inventario_numero', v_conflito, 'total', NULL));
      END IF;

      IF v_escopo THEN
        -- Inventário antigo (por tarefa) com tarefa aberta de produto do escopo
        SELECT count(DISTINCT (t.id_local_origem, t.produto_id))::integer, min(i.numero_inventario)
          INTO v_qtd_conflito, v_conflito
          FROM public.tarefa t
          JOIN public.inventario i ON i.id = t.id_documento_origem AND i.tenant_id = p_tenant_id
          JOIN public.produto p ON p.id = t.produto_id
         WHERE t.tenant_id = p_tenant_id AND t.tipo_documento_origem = 'INVENTARIO' AND t.status <> 'CANCELADA'
           AND i.armazem_id = p_armazem_id AND i.tipo_execucao = 'ATUALIZACAO' AND i.modalidade_apuracao IS NULL
           AND i.status IN ('CRIADO', 'GERANDO_TAREFAS', 'EM_CONTAGEM', 'AGUARDANDO_RECONTAGEM', 'EM_ANALISE')
           AND public._fn_inv_no_escopo(p_tipo_inventario::text, p_produto_id, p_grupo_produto_id, p_subgrupo_produto_id,
                                        p.id, p.grupo_id, p.subgrupo_id);
        IF v_qtd_conflito > 0 THEN
          RETURN json_build_object('sucesso', false, 'codigo', 'INVENTARIO_SOBREPOSTO',
            'mensagem', format('%s endereço × SKU deste escopo já estão no inventário nº %s, ainda aberto. Finalize, encerre ou cancele aquele inventário antes, ou mude o escopo.', v_qtd_conflito, v_conflito),
            'dados', json_build_object('inventario_numero', v_conflito, 'total', v_qtd_conflito));
        END IF;
      ELSE
        WITH conflitos AS (
          SELECT DISTINCT el.endereco_id, el.produto_id, i.numero_inventario AS numero
            FROM public.fn_inventario_itens_elegiveis(
                   p_tenant_id, p_empresa_id, p_armazem_id, p_tipo_inventario,
                   p_zona_atividade_id, p_endereco_id, p_produto_id, p_grupo_produto_id,
                   CASE WHEN p_tipo_inventario='ROTATIVO' THEN p_criterio_selecao END, NULL,
                   p_data_inicio_analise, p_data_fim_analise) el
            JOIN public.tarefa t ON t.tenant_id = p_tenant_id AND t.tipo_documento_origem = 'INVENTARIO'
                                AND t.id_local_origem = el.endereco_id AND t.produto_id = el.produto_id
                                AND t.status <> 'CANCELADA'
            JOIN public.inventario i ON i.id = t.id_documento_origem AND i.tenant_id = p_tenant_id
                                    AND i.tipo_execucao = 'ATUALIZACAO'
                                    AND i.status IN ('CRIADO', 'GERANDO_TAREFAS', 'EM_CONTAGEM', 'AGUARDANDO_RECONTAGEM', 'EM_ANALISE')
        )
        SELECT count(*)::integer,
               (SELECT json_agg(x) FROM (
                  SELECT coalesce(e.descricao, e.codigo_endereco::text) AS endereco, p.sku, c2.numero AS inventario
                    FROM conflitos c2
                    JOIN public.endereco e ON e.id = c2.endereco_id
                    JOIN public.produto p ON p.id = c2.produto_id
                   ORDER BY e.descricao, p.sku LIMIT 20) x),
               min(numero)
          INTO v_qtd_conflito, v_amostra, v_conflito
          FROM conflitos;
        IF v_qtd_conflito > 0 THEN
          RETURN json_build_object('sucesso', false, 'codigo', 'INVENTARIO_SOBREPOSTO',
            'mensagem', format('%s endereço × SKU deste inventário já estão no inventário nº %s, ainda aberto. Finalize, encerre ou cancele aquele inventário antes, ou mude o escopo.', v_qtd_conflito, v_conflito),
            'dados', json_build_object('inventario_numero', v_conflito, 'total', v_qtd_conflito, 'amostra', v_amostra));
        END IF;
      END IF;
    END IF;
  END IF;

  v_considerar_saldo := (p_tipo_execucao='ATUALIZACAO');
  IF p_tipo_inventario='GERAL' OR v_escopo THEN
    v_status_inicial := 'EM_CONTAGEM'; v_bloquear := false; v_proximo_passo := 'PRONTO';
  ELSE
    v_status_inicial := 'CRIADO'; v_bloquear := p_bloquear_movimentacao; v_proximo_passo := 'fn_gerar_tarefas_inventario';
  END IF;

  INSERT INTO public.inventario (
    tenant_id,empresa_id,armazem_id,descricao,tipo_inventario,tipo_execucao,origem,status,
    criado_por,bloquear_movimentacao,considerar_saldo_atual,data_planejada,zona_atividade_id,
    endereco_id,produto_id,grupo_produto_id,subgrupo_produto_id,criterio_selecao,curva,max_enderecos_dia,
    priorizar_picking,data_inicio_analise,data_fim_analise,total_itens,cursor_processamento,iniciado_em,
    modalidade_apuracao,tolerancia_pct,tolerancia_unidades,permite_mesmo_operador_recontagem
  ) VALUES (
    p_tenant_id,p_empresa_id,p_armazem_id,p_descricao,p_tipo_inventario,p_tipo_execucao,'MANUAL',v_status_inicial,
    p_usuario_id,v_bloquear,v_considerar_saldo,p_data_planejada,p_zona_atividade_id,p_endereco_id,
    p_produto_id,p_grupo_produto_id,
    CASE WHEN p_tipo_inventario='SUBGRUPO_PRODUTO' THEN p_subgrupo_produto_id END,
    CASE WHEN p_tipo_inventario='ROTATIVO' THEN p_criterio_selecao END,
    NULL,
    p_max_enderecos_dia,p_priorizar_picking,
    CASE WHEN p_tipo_inventario='ROTATIVO' THEN p_data_inicio_analise END,
    CASE WHEN p_tipo_inventario='ROTATIVO' THEN p_data_fim_analise END,
    0,0,now(),
    v_modalidade,
    CASE WHEN v_modalidade IN ('SALDO', 'CONTAGENS') THEN coalesce(p_tolerancia_pct, 0) ELSE 0 END,
    CASE WHEN v_modalidade IN ('SALDO', 'CONTAGENS') THEN coalesce(p_tolerancia_unidades, 0) ELSE 0 END,
    CASE WHEN v_modalidade IS NOT NULL THEN coalesce(p_permite_mesmo_operador_recontagem, false) ELSE false END
  ) RETURNING id INTO v_inventario_id;

  RETURN json_build_object('sucesso',true,'inventario_id',v_inventario_id,'proximo_passo',v_proximo_passo,
                           'modalidade_apuracao', v_modalidade);
END;
$function$;
REVOKE ALL ON FUNCTION public.fn_criar_inventario_v2(uuid,uuid,uuid,uuid,text,enum_tipo_inventario,enum_execucao_inventario,boolean,date,uuid,uuid,uuid,uuid,enum_criterio_selecao_inventario,enum_curva,integer,boolean,date,date,text,numeric,numeric,boolean,uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.fn_criar_inventario_v2(uuid,uuid,uuid,uuid,text,enum_tipo_inventario,enum_execucao_inventario,boolean,date,uuid,uuid,uuid,uuid,enum_criterio_selecao_inventario,enum_curva,integer,boolean,date,date,text,numeric,numeric,boolean,uuid) TO authenticated, service_role;

-- 7. Prévia na criação (web): endereços e produtos do escopo
CREATE OR REPLACE FUNCTION public.rpc_inventario_preview_escopo(
  p_armazem_id uuid, p_tipo text, p_produto_id uuid DEFAULT NULL, p_grupo_id uuid DEFAULT NULL, p_subgrupo_id uuid DEFAULT NULL)
RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path TO 'public' AS $function$
DECLARE v_ctx jsonb; v_tenant uuid; v_empresa uuid; v_tipo text := upper(btrim(coalesce(p_tipo, ''))); v_res jsonb;
BEGIN
  v_ctx := public._fn_inventario_contexto(ARRAY['web.atividades.inventario:READ']);
  IF NOT (v_ctx->>'sucesso')::boolean THEN RETURN v_ctx; END IF;
  v_tenant := (v_ctx->>'tenant_id')::uuid;
  SELECT a.empresa_id INTO v_empresa FROM public.armazem a WHERE a.id = p_armazem_id AND a.tenant_id = v_tenant AND a.ativo;
  IF v_empresa IS NULL THEN
    RETURN jsonb_build_object('sucesso', false, 'codigo', 'ARMAZEM_INVALIDO', 'mensagem', 'Armazém não encontrado ou inativo.');
  END IF;
  IF v_tipo NOT IN ('PRODUTO', 'GRUPO_PRODUTO', 'SUBGRUPO_PRODUTO') THEN
    RETURN jsonb_build_object('sucesso', false, 'codigo', 'TIPO_INVALIDO', 'mensagem', 'A prévia por escopo vale para produto, grupo e subgrupo.');
  END IF;

  SELECT jsonb_build_object(
           'enderecos', count(*),
           'enderecos_com_saldo', count(*) FILTER (WHERE s.com_saldo),
           'enderecos_picking', count(*) FILTER (WHERE s.picking),
           'skus_escopo', (SELECT count(*) FROM public.produto p
                            WHERE p.tenant_id = v_tenant AND p.empresa_id = v_empresa AND p.ativo
                              AND public._fn_inv_no_escopo(v_tipo, p_produto_id, p_grupo_id, p_subgrupo_id, p.id, p.grupo_id, p.subgrupo_id)),
           'skus_com_saldo', (SELECT count(DISTINCT eg.produto_id) FROM public.estoque_geral eg
                                JOIN public.endereco e ON e.id = eg.endereco_id AND e.armazem_id = p_armazem_id
                                JOIN public.produto p ON p.id = eg.produto_id
                               WHERE eg.tenant_id = v_tenant AND eg.empresa_id = v_empresa AND eg.quantidade_total > 0
                                 AND public._fn_inv_no_escopo(v_tipo, p_produto_id, p_grupo_id, p_subgrupo_id, p.id, p.grupo_id, p.subgrupo_id)))
    INTO v_res
    FROM public._fn_inv_end_sugeridos_escopo(v_tenant, v_empresa, p_armazem_id, v_tipo, p_produto_id, p_grupo_id, p_subgrupo_id) s;

  RETURN jsonb_build_object('sucesso', true, 'codigo', CASE WHEN (v_res->>'enderecos')::int = 0 THEN 'SEM_ESTOQUE' ELSE 'OK' END,
                            'dados', v_res);
END $function$;

-- 8. Coletor: endereços a contar do inventário (lista sugerida + os já abertos fora dela). Sem saldo.
CREATE OR REPLACE FUNCTION public.rpc_coletor_inventario_enderecos_a_contar(p_inventario_id uuid)
RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path TO 'public' AS $function$
DECLARE v_ctx jsonb; v_tenant uuid; v_usuario uuid; v_inv record; v_lista jsonb; v_tot jsonb;
BEGIN
  v_ctx := public._fn_inventario_contexto(ARRAY['coletor.inventario:EXECUTE', 'coletor.inventario:READ']);
  IF NOT (v_ctx->>'sucesso')::boolean THEN RETURN v_ctx; END IF;
  v_tenant := (v_ctx->>'tenant_id')::uuid;
  v_usuario := (v_ctx->>'usuario_id')::uuid;

  SELECT * INTO v_inv FROM public.inventario WHERE id = p_inventario_id AND tenant_id = v_tenant;
  IF NOT FOUND THEN
    RETURN jsonb_build_object('sucesso', false, 'codigo', 'INVENTARIO_NAO_ENCONTRADO', 'mensagem', 'Inventário não encontrado.');
  END IF;
  IF v_inv.modalidade_apuracao IS NULL OR v_inv.tipo_inventario = 'GERAL' THEN
    RETURN jsonb_build_object('sucesso', true, 'codigo', 'SEM_LISTA', 'mensagem', 'Este inventário não tem lista de endereços.',
                              'dados', jsonb_build_object('escopo', public._fn_inv_escopo_json(v_inv.id), 'enderecos', '[]'::jsonb));
  END IF;

  WITH sug AS (
    SELECT * FROM public._fn_inv_end_sugeridos(v_tenant, p_inventario_id)
  ), sit AS (
    SELECT * FROM public._fn_inv_end_enderecos(v_tenant, p_inventario_id)
  ), base AS (
    SELECT e.id, e.codigo_endereco, e.descricao, sug.endereco_id IS NULL AS fora_da_lista,
           coalesce(sit.situacao, 'NAO_CONTADO') AS situacao, sit.operador_aberto_id, sit.proxima_rodada, sit.operadores,
           coalesce(sug.ordem, 999999999) AS ordem
      FROM public.endereco e
      LEFT JOIN sug ON sug.endereco_id = e.id
      LEFT JOIN sit ON sit.endereco_id = e.id
     WHERE e.tenant_id = v_tenant AND (sug.endereco_id IS NOT NULL OR sit.endereco_id IS NOT NULL)
  )
  SELECT coalesce(jsonb_agg(jsonb_build_object(
           'endereco_id', b.id, 'codigo', b.codigo_endereco, 'descricao', b.descricao,
           'situacao', b.situacao, 'fora_da_lista', b.fora_da_lista,
           'proxima_rodada', b.proxima_rodada,
           'operador_aberto', (SELECT u.nome FROM public.usuario u WHERE u.id = b.operador_aberto_id),
           'aberto_por_mim', b.operador_aberto_id IS NOT DISTINCT FROM v_usuario AND b.operador_aberto_id IS NOT NULL,
           'posso_recontar', b.situacao <> 'AGUARDANDO_RECONTAGEM' OR v_inv.permite_mesmo_operador_recontagem
                             OR NOT (v_usuario = ANY (coalesce(b.operadores, ARRAY[]::uuid[]))))
           ORDER BY CASE b.situacao WHEN 'ABERTO' THEN 0 WHEN 'NAO_CONTADO' THEN 1 WHEN 'AGUARDANDO_RECONTAGEM' THEN 1
                                    WHEN 'EM_APURACAO' THEN 2 ELSE 3 END, b.ordem, b.descricao), '[]'::jsonb),
         jsonb_build_object(
           'total', count(*) FILTER (WHERE NOT b.fora_da_lista),
           'concluidos', count(*) FILTER (WHERE b.situacao = 'CONCLUIDO'),
           'a_contar', count(*) FILTER (WHERE b.situacao IN ('NAO_CONTADO', 'AGUARDANDO_RECONTAGEM')),
           'fora_da_lista', count(*) FILTER (WHERE b.fora_da_lista))
    INTO v_lista, v_tot
    FROM (SELECT * FROM base ORDER BY ordem LIMIT 1000) b;

  RETURN jsonb_build_object('sucesso', true, 'codigo', 'OK', 'dados', jsonb_build_object(
    'escopo', public._fn_inv_escopo_json(v_inv.id), 'totais', v_tot, 'enderecos', v_lista));
END $function$;

DO $$
DECLARE f text;
BEGIN
  FOREACH f IN ARRAY ARRAY[
    'public.rpc_inventario_preview_escopo(uuid,text,uuid,uuid,uuid)',
    'public.rpc_coletor_inventario_enderecos_a_contar(uuid)'] LOOP
    EXECUTE format('REVOKE ALL ON FUNCTION %s FROM PUBLIC, anon', f);
    EXECUTE format('GRANT EXECUTE ON FUNCTION %s TO authenticated, service_role', f);
  END LOOP;
END $$;

-- 9. Contagem do endereço: produtos esperados no endereço (sem quantidade: contagem às cegas)
--    Produto: sempre o produto do inventário. Grupo/subgrupo: os do escopo com saldo ou picking
--    no endereço. Geral: nenhum (o operador lê o que achar).
CREATE OR REPLACE FUNCTION public._fn_inv_end_esperados(p_tenant_id uuid, p_inventario_id uuid, p_endereco_id uuid)
RETURNS jsonb LANGUAGE sql STABLE SECURITY DEFINER SET search_path TO 'public' AS $function$
  SELECT coalesce((
    SELECT jsonb_agg(jsonb_build_object('produto_id', x.id, 'sku', x.sku, 'referencia', x.referencia, 'descricao', x.descricao) ORDER BY x.sku)
      FROM (
        SELECT p.id, p.sku, nullif(btrim(p.referencia), '') AS referencia, p.descricao
          FROM public.inventario i
          JOIN public.produto p ON p.tenant_id = i.tenant_id AND p.empresa_id = i.empresa_id
         WHERE i.id = p_inventario_id AND i.tenant_id = p_tenant_id AND i.tipo_inventario <> 'GERAL'
           AND public._fn_inv_no_escopo(i.tipo_inventario::text, i.produto_id, i.grupo_produto_id, i.subgrupo_produto_id,
                                        p.id, p.grupo_id, p.subgrupo_id)
           AND (i.tipo_inventario = 'PRODUTO'
                OR EXISTS (SELECT 1 FROM public.estoque_geral eg
                            WHERE eg.tenant_id = p_tenant_id AND eg.empresa_id = i.empresa_id
                              AND eg.endereco_id = p_endereco_id AND eg.produto_id = p.id AND eg.quantidade_total > 0)
                OR EXISTS (SELECT 1 FROM public.picking_produto pp
                            WHERE pp.tenant_id = p_tenant_id AND pp.endereco_id = p_endereco_id AND pp.produto_id = p.id AND pp.ativo))
         ORDER BY p.sku LIMIT 50) x), '[]'::jsonb);
$function$;
REVOKE ALL ON FUNCTION public._fn_inv_end_esperados(uuid, uuid, uuid) FROM PUBLIC, anon, authenticated;

DO $do$
DECLARE d text;
BEGIN
  d := pg_get_functiondef('public.rpc_coletor_inventario_endereco_resumo(uuid)'::regprocedure);
  d := pg_temp.trocar_uma_vez(d, E'    \'produtos\', v_prod,\n',
    E'    \'produtos\', v_prod,\n'
 || E'    \'esperados\', public._fn_inv_end_esperados(v_tenant, v_rod.inventario_id, v_rod.endereco_id),\n',
    'resumo (esperados)');
  EXECUTE d;
END
$do$;
