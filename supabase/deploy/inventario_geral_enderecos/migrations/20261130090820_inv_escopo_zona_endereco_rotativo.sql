-- =====================================================================
-- 2026-11-30 · Inventário por endereço com escopo (3/3) · zona, endereço e rotativo
--
-- Zona, endereço e rotativo por critério passam para o mesmo motor por endereço do
-- geral, do produto e do grupo: mesmas telas no coletor, apuração na web, encerrar e
-- finalizar pelo supervisor. O que muda por tipo é só o escopo:
--   • zona e endereço limitam ENDEREÇOS (qualquer produto do endereço vale); endereço
--     fora deles é recusado ao abrir (ENDERECO_FORA_DO_ESCOPO);
--   • rotativo limita PRODUTOS: os produtos do critério (saídas, cortes, cancelamentos,
--     devoluções no período) são congelados na criação em inventario_escopo_produto;
--     endereço fora da lista abre com aviso, como no produto e no grupo;
--   • endereços a contar = endereços com saldo no WMS dentro do escopo, na ordem do
--     percurso (rotativo com "priorizar picking": picking primeiro);
--   • _fn_inv_escopo_ok: regra única de endereço × produto no escopo, usada ao fechar,
--     na cobertura ("saldo não contado") e na sobreposição entre inventários;
--   • fn_criar_inventario_v2: todo tipo com escopo nasce por endereço (contagem × saldo);
--     sobreposição checada por endereço × produto com saldo.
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

-- 1. Produtos congelados do rotativo
CREATE TABLE IF NOT EXISTS public.inventario_escopo_produto (
  tenant_id uuid NOT NULL REFERENCES public.tenant(id),
  inventario_id uuid NOT NULL REFERENCES public.inventario(id) ON DELETE CASCADE,
  produto_id uuid NOT NULL REFERENCES public.produto(id),
  criado_em timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (inventario_id, produto_id)
);
CREATE INDEX IF NOT EXISTS ix_inventario_escopo_produto_tenant ON public.inventario_escopo_produto (tenant_id);
CREATE INDEX IF NOT EXISTS ix_inventario_escopo_produto_produto ON public.inventario_escopo_produto (produto_id);
ALTER TABLE public.inventario_escopo_produto ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS inventario_escopo_produto_select ON public.inventario_escopo_produto;
CREATE POLICY inventario_escopo_produto_select ON public.inventario_escopo_produto
  FOR SELECT TO authenticated USING (tenant_id = public.get_current_tenant());
REVOKE ALL ON public.inventario_escopo_produto FROM anon;
REVOKE INSERT, UPDATE, DELETE ON public.inventario_escopo_produto FROM authenticated;
COMMENT ON TABLE public.inventario_escopo_produto IS
  'Inventário rotativo por endereço: produtos do critério, congelados na criação (fn_criar_inventario_v2). Só o banco grava.';

-- Todo tipo pode ser por endereço (antes: só geral, produto, grupo e subgrupo)
ALTER TABLE public.inventario DROP CONSTRAINT IF EXISTS inventario_modalidade_apuracao_check;
ALTER TABLE public.inventario ADD CONSTRAINT inventario_modalidade_apuracao_check
  CHECK (modalidade_apuracao IS NULL OR modalidade_apuracao = ANY (ARRAY['SALDO', 'CONTAGENS', 'UNICA']));

-- 2. Regra única de escopo (endereço e produto)
CREATE OR REPLACE FUNCTION public._fn_inv_endereco_no_escopo(p_inventario_id uuid, p_endereco_id uuid)
RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path TO 'public' AS $function$
  SELECT coalesce((
    SELECT CASE i.tipo_inventario::text
             WHEN 'ZONA' THEN EXISTS (SELECT 1 FROM public.endereco_zona_atividade eza
                                       WHERE eza.tenant_id = i.tenant_id AND eza.endereco_id = p_endereco_id
                                         AND eza.zona_atividade_id = i.zona_atividade_id)
             WHEN 'ENDERECO' THEN p_endereco_id = i.endereco_id
             ELSE true
           END
      FROM public.inventario i WHERE i.id = p_inventario_id), false);
$function$;

CREATE OR REPLACE FUNCTION public._fn_inv_produto_no_escopo(p_inventario_id uuid, p_produto_id uuid)
RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path TO 'public' AS $function$
  SELECT coalesce((
    SELECT CASE i.tipo_inventario::text
             WHEN 'ZONA' THEN true
             WHEN 'ENDERECO' THEN true
             WHEN 'ROTATIVO' THEN EXISTS (SELECT 1 FROM public.inventario_escopo_produto ep
                                           WHERE ep.inventario_id = i.id AND ep.produto_id = p.id)
             ELSE public._fn_inv_no_escopo(i.tipo_inventario::text, i.produto_id, i.grupo_produto_id, i.subgrupo_produto_id,
                                           p.id, p.grupo_id, p.subgrupo_id)
           END
      FROM public.inventario i
      JOIN public.produto p ON p.id = p_produto_id AND p.tenant_id = i.tenant_id
     WHERE i.id = p_inventario_id), false);
$function$;

CREATE OR REPLACE FUNCTION public._fn_inv_escopo_ok(p_inventario_id uuid, p_endereco_id uuid, p_produto_id uuid)
RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path TO 'public' AS $function$
  SELECT public._fn_inv_endereco_no_escopo(p_inventario_id, p_endereco_id)
     AND public._fn_inv_produto_no_escopo(p_inventario_id, p_produto_id);
$function$;

-- Rótulo do escopo: "Zona A", "R01-P01-N01-A01", "Saídas · 01/11/2026 a 30/11/2026"
CREATE OR REPLACE FUNCTION public._fn_inv_escopo_json(p_inventario_id uuid)
RETURNS jsonb LANGUAGE sql STABLE SECURITY DEFINER SET search_path TO 'public' AS $function$
  SELECT jsonb_build_object(
           'tipo', i.tipo_inventario,
           'produto_id', i.produto_id, 'grupo_id', i.grupo_produto_id, 'subgrupo_id', i.subgrupo_produto_id,
           'zona_id', i.zona_atividade_id, 'endereco_id', i.endereco_id,
           'por_endereco', i.tipo_inventario::text IN ('ZONA', 'ENDERECO'),
           'rotulo', CASE i.tipo_inventario::text
                       WHEN 'PRODUTO' THEN (SELECT concat_ws(' · ', p.sku, p.descricao) FROM public.produto p WHERE p.id = i.produto_id)
                       WHEN 'GRUPO_PRODUTO' THEN (SELECT g.descricao FROM public.grupo_produto g WHERE g.id = i.grupo_produto_id)
                       WHEN 'SUBGRUPO_PRODUTO' THEN (SELECT concat_ws(' › ', g.descricao, s.descricao)
                                                      FROM public.subgrupo_produto s
                                                      LEFT JOIN public.grupo_produto g ON g.id = s.grupo_id
                                                     WHERE s.id = i.subgrupo_produto_id)
                       WHEN 'ZONA' THEN (SELECT z.descricao FROM public.zona_atividade z WHERE z.id = i.zona_atividade_id)
                       WHEN 'ENDERECO' THEN (SELECT public._fn_inv_end_rotulo(i.endereco_id) WHERE i.endereco_id IS NOT NULL)
                       WHEN 'ROTATIVO' THEN concat_ws(' · ',
                         CASE i.criterio_selecao::text WHEN 'SAIDAS' THEN 'Saídas' WHEN 'CORTES' THEN 'Cortes'
                              WHEN 'ESTORNOS' THEN 'Cancelamentos' WHEN 'DEVOLUCOES' THEN 'Devoluções'
                              ELSE i.criterio_selecao::text END,
                         CASE WHEN i.data_inicio_analise IS NOT NULL
                              THEN to_char(i.data_inicio_analise, 'DD/MM/YYYY') || ' a ' || to_char(i.data_fim_analise, 'DD/MM/YYYY') END)
                     END)
    FROM public.inventario i WHERE i.id = p_inventario_id;
$function$;

-- 3. Endereços a contar: com saldo no WMS dentro do escopo, na ordem do percurso
CREATE OR REPLACE FUNCTION public._fn_inv_end_sugeridos(p_tenant_id uuid, p_inventario_id uuid)
RETURNS TABLE (endereco_id uuid, com_saldo boolean, picking boolean, ordem numeric)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path TO 'public' AS $function$
  WITH i AS (
    SELECT inv.* FROM public.inventario inv WHERE inv.id = p_inventario_id AND inv.tenant_id = p_tenant_id
  )
  SELECT s.* FROM i
   CROSS JOIN LATERAL public._fn_inv_end_sugeridos_escopo(i.tenant_id, i.empresa_id, i.armazem_id, i.tipo_inventario::text,
                                                          i.produto_id, i.grupo_produto_id, i.subgrupo_produto_id) s
   WHERE i.tipo_inventario::text IN ('PRODUTO', 'GRUPO_PRODUTO', 'SUBGRUPO_PRODUTO')
  UNION ALL
  SELECT e.id, true, pk.picking,
         (CASE WHEN i.tipo_inventario::text = 'ROTATIVO' AND i.priorizar_picking AND pk.picking THEN 0 ELSE 1000000000000 END
          + coalesce(oe.sequencia, 999) * 1000000 + coalesce(e.predio, 0) * 10000
          + coalesce(e.nivel, 0) * 100 + coalesce(e.apto, 0))::numeric
    FROM i
    JOIN public.endereco e ON e.tenant_id = i.tenant_id AND e.armazem_id = i.armazem_id AND e.ativo
    LEFT JOIN LATERAL (
      SELECT o.sequencia FROM public.ordem_expedicao o
       WHERE o.tenant_id = e.tenant_id AND o.rua = e.rua AND (o.armazem_id = e.armazem_id OR o.armazem_id IS NULL)
       ORDER BY (o.armazem_id IS NULL), o.sequencia LIMIT 1) oe ON true
    CROSS JOIN LATERAL (
      SELECT EXISTS (SELECT 1 FROM public.picking_produto pp
                      WHERE pp.tenant_id = i.tenant_id AND pp.endereco_id = e.id AND pp.ativo
                        AND (i.tipo_inventario::text <> 'ROTATIVO'
                             OR EXISTS (SELECT 1 FROM public.inventario_escopo_produto ep
                                         WHERE ep.inventario_id = i.id AND ep.produto_id = pp.produto_id))) AS picking) pk
   WHERE i.tipo_inventario::text IN ('ZONA', 'ENDERECO', 'ROTATIVO')
     AND (i.tipo_inventario::text <> 'ENDERECO' OR e.id = i.endereco_id)
     AND (i.tipo_inventario::text <> 'ZONA' OR EXISTS (
           SELECT 1 FROM public.endereco_zona_atividade eza
            WHERE eza.tenant_id = i.tenant_id AND eza.endereco_id = e.id AND eza.zona_atividade_id = i.zona_atividade_id))
     AND EXISTS (
           SELECT 1 FROM public.estoque_geral eg
            WHERE eg.tenant_id = i.tenant_id AND eg.empresa_id = i.empresa_id AND eg.endereco_id = e.id
              AND eg.quantidade_total > 0
              AND (i.tipo_inventario::text <> 'ROTATIVO'
                   OR EXISTS (SELECT 1 FROM public.inventario_escopo_produto ep
                               WHERE ep.inventario_id = i.id AND ep.produto_id = eg.produto_id)));
$function$;

-- 4. Produtos esperados no endereço aberto (sem quantidade), para o operador identificar o que contar.
--    Produto: sempre o do inventário. Grupo, subgrupo e rotativo: os do escopo com saldo no WMS neste
--    endereço. Zona e endereço: todos os produtos com saldo no WMS neste endereço. Geral: nenhum.
CREATE OR REPLACE FUNCTION public._fn_inv_end_esperados(p_tenant_id uuid, p_inventario_id uuid, p_endereco_id uuid)
RETURNS jsonb LANGUAGE sql STABLE SECURITY DEFINER SET search_path TO 'public' AS $function$
  SELECT coalesce((
    SELECT jsonb_agg(jsonb_build_object('produto_id', x.id, 'sku', x.sku, 'referencia', x.referencia, 'descricao', x.descricao) ORDER BY x.sku)
      FROM (
        SELECT y.* FROM (
          SELECT p.id, p.sku, nullif(btrim(p.referencia), '') AS referencia, p.descricao
            FROM public.inventario i
            JOIN public.produto p ON p.id = i.produto_id
           WHERE i.id = p_inventario_id AND i.tenant_id = p_tenant_id AND i.tipo_inventario = 'PRODUTO'
          UNION
          SELECT p.id, p.sku, nullif(btrim(p.referencia), '') AS referencia, p.descricao
            FROM public.inventario i
            JOIN public.estoque_geral eg ON eg.tenant_id = i.tenant_id AND eg.empresa_id = i.empresa_id
                                        AND eg.endereco_id = p_endereco_id AND eg.quantidade_total > 0
            JOIN public.produto p ON p.id = eg.produto_id
           WHERE i.id = p_inventario_id AND i.tenant_id = p_tenant_id
             AND i.tipo_inventario::text IN ('GRUPO_PRODUTO', 'SUBGRUPO_PRODUTO', 'ROTATIVO', 'ZONA', 'ENDERECO')
             AND public._fn_inv_produto_no_escopo(i.id, p.id)) y
         ORDER BY y.sku LIMIT 50) x), '[]'::jsonb);
$function$;

DO $$
DECLARE f text;
BEGIN
  FOREACH f IN ARRAY ARRAY[
    'public._fn_inv_endereco_no_escopo(uuid,uuid)',
    'public._fn_inv_produto_no_escopo(uuid,uuid)',
    'public._fn_inv_escopo_ok(uuid,uuid,uuid)',
    'public._fn_inv_escopo_json(uuid)',
    'public._fn_inv_end_sugeridos(uuid,uuid)',
    'public._fn_inv_end_esperados(uuid,uuid,uuid)'] LOOP
    EXECUTE format('REVOKE ALL ON FUNCTION %s FROM PUBLIC, anon, authenticated', f);
  END LOOP;
END $$;

-- 5. Motor por endereço respeitando endereço e produto do escopo
DO $do$
DECLARE d text;
BEGIN
  -- Abrir: endereço fora da zona/endereço do inventário é recusado; "fora da lista" só nos escopos de produto
  d := pg_get_functiondef('public._fn_inv_end_abrir_rodada(uuid,uuid,uuid,numeric)'::regprocedure);
  d := pg_temp.trocar_uma_vez(d,
    E'  v_rotulo := coalesce(nullif(btrim(v_end.descricao), \'\'), v_end.codigo_endereco::text);\n',
    E'  v_rotulo := coalesce(nullif(btrim(v_end.descricao), \'\'), v_end.codigo_endereco::text);\n'
 || E'  IF NOT public._fn_inv_endereco_no_escopo(p_inventario_id, v_end.id) THEN\n'
 || E'    RETURN jsonb_build_object(\'sucesso\', false, \'codigo\', \'ENDERECO_FORA_DO_ESCOPO\',\n'
 || E'      \'mensagem\', format(\'O endereço %s não faz parte deste inventário (%s). Leia um endereço da lista.\', v_rotulo,\n'
 || E'                         coalesce(public._fn_inv_escopo_json(p_inventario_id)->>\'rotulo\', \'escopo do inventário\')));\n'
 || E'  END IF;\n',
    'abrir_rodada (escopo de endereço)');
  d := pg_temp.trocar_uma_vez(d, E'  IF v_inv.tipo_inventario <> \'GERAL\'\n',
    E'  IF v_inv.tipo_inventario::text NOT IN (\'GERAL\', \'ZONA\', \'ENDERECO\')\n', 'abrir_rodada (fora da lista)');
  EXECUTE d;

  -- Fechar: só produto do escopo com saldo entra
  d := pg_get_functiondef('public._fn_inv_end_fechar_rodada(uuid,uuid,uuid,text,text)'::regprocedure);
  d := pg_temp.trocar_uma_vez(d,
    E'         AND public._fn_inv_no_escopo(v_inv.tipo_inventario::text, v_inv.produto_id, v_inv.grupo_produto_id,\n'
 || E'                                      v_inv.subgrupo_produto_id, pz.id, pz.grupo_id, pz.subgrupo_id)\n',
    E'         AND public._fn_inv_produto_no_escopo(v_inv.id, pz.id)\n',
    'fechar_rodada');
  EXECUTE d;

  -- Cobertura ("saldo não contado"): endereço e produto do escopo
  d := pg_get_functiondef('public._fn_inventario_cobertura_geral(uuid,uuid)'::regprocedure);
  d := pg_temp.trocar_uma_vez(d,
    E'       AND public._fn_inv_no_escopo(v_inv.tipo_inventario::text, v_inv.produto_id, v_inv.grupo_produto_id,\n'
 || E'                                    v_inv.subgrupo_produto_id, pz.id, pz.grupo_id, pz.subgrupo_id)\n',
    E'       AND (CASE WHEN v_inv.tipo_inventario::text IN (\'ZONA\', \'ENDERECO\', \'ROTATIVO\')\n'
 || E'                 THEN public._fn_inv_escopo_ok(v_inv.id, e.id, pz.id)\n'
 || E'                 ELSE public._fn_inv_no_escopo(v_inv.tipo_inventario::text, v_inv.produto_id, v_inv.grupo_produto_id,\n'
 || E'                                               v_inv.subgrupo_produto_id, pz.id, pz.grupo_id, pz.subgrupo_id) END)\n',
    'cobertura');
  EXECUTE d;
END
$do$;

-- 6. Criação: zona, endereço e rotativo também nascem por endereço
CREATE OR REPLACE FUNCTION public.fn_criar_inventario_v2(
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

  -- Todo tipo com escopo é por endereço (padrão: contagem × saldo); só o geral pode vir sem modalidade
  IF v_modalidade IS NULL AND p_tipo_inventario <> 'GERAL' THEN
    v_modalidade := 'SALDO';
  END IF;
  IF v_modalidade IS NOT NULL AND v_modalidade NOT IN ('SALDO', 'CONTAGENS', 'UNICA') THEN
    RETURN json_build_object('sucesso', false, 'codigo', 'MODALIDADE_INVALIDA',
      'mensagem', 'Escolha como apurar as diferenças: contagem × saldo, contagem × contagem ou contagem única.');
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

  IF v_escopo AND p_tipo_inventario IN ('PRODUTO', 'GRUPO_PRODUTO', 'SUBGRUPO_PRODUTO') THEN
    IF NOT EXISTS (SELECT 1 FROM public._fn_inv_end_sugeridos_escopo(p_tenant_id, p_empresa_id, p_armazem_id,
                     p_tipo_inventario::text, p_produto_id, p_grupo_produto_id, p_subgrupo_produto_id)) THEN
      RETURN json_build_object('sucesso',false,'codigo','SEM_ITENS_ELEGIVEIS',
        'mensagem','Nenhum endereço deste armazém tem saldo dos produtos escolhidos.');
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

      -- Outro inventário por endereço com endereço × produto em comum (saldo de hoje no armazém)
      WITH cand AS (
        SELECT eg.endereco_id, eg.produto_id
          FROM public.estoque_geral eg
          JOIN public.endereco e ON e.id = eg.endereco_id AND e.armazem_id = p_armazem_id AND e.ativo
          JOIN public.produto p ON p.id = eg.produto_id
         WHERE p_tipo_inventario IN ('PRODUTO', 'GRUPO_PRODUTO', 'SUBGRUPO_PRODUTO')
           AND eg.tenant_id = p_tenant_id AND eg.empresa_id = p_empresa_id AND eg.quantidade_total > 0
           AND public._fn_inv_no_escopo(p_tipo_inventario::text, p_produto_id, p_grupo_produto_id,
                                        p_subgrupo_produto_id, p.id, p.grupo_id, p.subgrupo_id)
        UNION
        SELECT el.endereco_id, el.produto_id
          FROM public.fn_inventario_itens_elegiveis(
                 p_tenant_id, p_empresa_id, p_armazem_id, p_tipo_inventario,
                 p_zona_atividade_id, p_endereco_id, p_produto_id, p_grupo_produto_id,
                 CASE WHEN p_tipo_inventario='ROTATIVO' THEN p_criterio_selecao END, NULL,
                 p_data_inicio_analise, p_data_fim_analise) el
         WHERE p_tipo_inventario IN ('ZONA', 'ENDERECO', 'ROTATIVO')
      )
      SELECT i.numero_inventario INTO v_conflito
        FROM public.inventario i
       WHERE i.tenant_id = p_tenant_id AND i.armazem_id = p_armazem_id AND i.tipo_execucao = 'ATUALIZACAO'
         AND i.modalidade_apuracao IS NOT NULL AND i.tipo_inventario <> 'GERAL'
         AND i.status IN ('CRIADO', 'GERANDO_TAREFAS', 'EM_CONTAGEM', 'AGUARDANDO_RECONTAGEM', 'EM_ANALISE', 'EM_APURACAO')
         AND EXISTS (SELECT 1 FROM cand c
                      WHERE public._fn_inv_endereco_no_escopo(i.id, c.endereco_id)
                        AND public._fn_inv_produto_no_escopo(i.id, c.produto_id))
       ORDER BY i.numero_inventario LIMIT 1;
      IF v_conflito IS NOT NULL THEN
        RETURN json_build_object('sucesso', false, 'codigo', 'INVENTARIO_SOBREPOSTO',
          'mensagem', format('O inventário nº %s, ainda aberto, já conta produtos deste escopo neste armazém. Finalize, encerre ou cancele aquele inventário antes, ou mude o escopo.', v_conflito),
          'dados', json_build_object('inventario_numero', v_conflito, 'total', NULL));
      END IF;

      IF v_escopo AND p_tipo_inventario IN ('PRODUTO', 'GRUPO_PRODUTO', 'SUBGRUPO_PRODUTO') THEN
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

  -- Rotativo: os produtos do critério são congelados na criação (o período não muda depois)
  IF v_escopo AND p_tipo_inventario = 'ROTATIVO' THEN
    INSERT INTO public.inventario_escopo_produto (tenant_id, inventario_id, produto_id)
    SELECT DISTINCT p_tenant_id, v_inventario_id, el.produto_id
      FROM public.fn_inventario_itens_elegiveis(
             p_tenant_id, p_empresa_id, p_armazem_id, p_tipo_inventario, NULL, NULL, NULL, NULL,
             p_criterio_selecao, NULL, p_data_inicio_analise, p_data_fim_analise) el;
  END IF;

  RETURN json_build_object('sucesso',true,'inventario_id',v_inventario_id,'proximo_passo',v_proximo_passo,
                           'modalidade_apuracao', v_modalidade);
END;
$function$;

COMMENT ON COLUMN public.inventario.modalidade_apuracao IS
  'Inventário por endereço (todos os tipos novos): SALDO, CONTAGENS ou UNICA. NULL = fluxo antigo (contagem livre ou por tarefa). Não muda depois de criado.';
