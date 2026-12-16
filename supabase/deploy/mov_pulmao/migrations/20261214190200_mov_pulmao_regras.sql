-- Movimentos verticais · parte 2: regras do armazém por escopo (picking, endereço de pulmão, dentro da HU).
-- Com os padrões, a resposta das rotinas existentes é idêntica à de hoje:
--   picking = linha PICKING de regra_armazenagem (as linhas atuais);
--   pulmão  = tudo permitido enquanto não houver linha PULMAO (hoje o pulmão não confere mistura);
--   HU      = linha HU ou, sem ela, a do picking (é o que a devolução do abastecimento usa hoje para juntar HU).

-- ───────────── Leitura única da configuração do armazém ─────────────
CREATE OR REPLACE FUNCTION public._fn_armazem_regras(p_tenant uuid, p_armazem uuid)
RETURNS jsonb
LANGUAGE plpgsql
STABLE SECURITY DEFINER
SET search_path TO 'public'
AS $function$
DECLARE c record; rp record; rpu record; rh record;
BEGIN
  SELECT * INTO c FROM public.armazem_config WHERE tenant_id = p_tenant AND armazem_id = p_armazem;
  SELECT * INTO rp FROM public.regra_armazenagem WHERE tenant_id = p_tenant AND armazem_id = p_armazem AND escopo = 'PICKING' AND ativo;
  SELECT * INTO rpu FROM public.regra_armazenagem WHERE tenant_id = p_tenant AND armazem_id = p_armazem AND escopo = 'PULMAO' AND ativo;
  SELECT * INTO rh FROM public.regra_armazenagem WHERE tenant_id = p_tenant AND armazem_id = p_armazem AND escopo = 'HU' AND ativo;
  RETURN jsonb_build_object(
    'picking', jsonb_build_object(
      'mistura_sku', COALESCE(rp.permite_mistura_sku, false), 'mistura_lote', COALESCE(rp.permite_mistura_lote, false),
      'mistura_validade', COALESCE(rp.permite_mistura_validade, false), 'tolerancia_dias', COALESCE(rp.tolerancia_validade_dias, 0),
      'usar_curvas', COALESCE(rp.usar_cruzamento_curvas, false), 'priorizar_consolidacao', COALESCE(rp.priorizar_consolidacao, true),
      'motor_ativo', COALESCE(rp.ativo, true), 'existe', rp.id IS NOT NULL),
    'pulmao', jsonb_build_object(
      'mistura_sku', COALESCE(rpu.permite_mistura_sku, true), 'mistura_lote', COALESCE(rpu.permite_mistura_lote, true),
      'mistura_validade', COALESCE(rpu.permite_mistura_validade, true), 'tolerancia_dias', COALESCE(rpu.tolerancia_validade_dias, 0),
      'priorizar_mesmo_produto', COALESCE(rpu.priorizar_consolidacao, true), 'usar_curva', COALESCE(rpu.usar_cruzamento_curvas, true),
      'priorizar_perto_picking', COALESCE(c.pulmao_priorizar_perto_picking, true),
      'controle_hu', COALESCE(c.pulmao_controle_hu, 'OPCIONAL'), 'solto_ocupa_posicao', COALESCE(c.pulmao_solto_ocupa_posicao, true),
      'exigir_medidas', COALESCE(c.pulmao_exigir_medidas, false), 'reserva_destino_min', COALESCE(c.pulmao_reserva_destino_min, 10),
      'existe', rpu.id IS NOT NULL),
    'hu', jsonb_build_object(
      'mistura_sku', COALESCE(rh.permite_mistura_sku, rp.permite_mistura_sku, false),
      'mistura_lote', COALESCE(rh.permite_mistura_lote, rp.permite_mistura_lote, false),
      'mistura_validade', COALESCE(rh.permite_mistura_validade, rp.permite_mistura_validade, false),
      'tolerancia_dias', COALESCE(rh.tolerancia_validade_dias, rp.tolerancia_validade_dias, 0),
      'excesso_pallet', COALESCE(c.pulmao_excesso_pallet, 'AVISAR'), 'existe', rh.id IS NOT NULL),
    'consolidacao', jsonb_build_object(
      'ocupacao_max_pct', COALESCE(c.consolidacao_ocupacao_max_pct, 50), 'hu_fica', COALESCE(c.consolidacao_hu_fica, 'MAIS_CHEIA')),
    'movimentacao', jsonb_build_object(
      'destino_diferente', COALESCE(c.mov_destino_diferente, 'PERMITIR'), 'avulso', COALESCE(c.mov_avulso, 'PERMITIDO'),
      'exige_motivo', COALESCE(c.mov_exige_motivo, false), 'fefo_descida_avulsa', COALESCE(c.mov_fefo_descida_avulsa, 'AVISAR'),
      'prazo_hu_em_movimento_min', COALESCE(c.mov_prazo_hu_em_movimento_min, 30)));
END $function$;
REVOKE ALL ON FUNCTION public._fn_armazem_regras(uuid, uuid) FROM PUBLIC, anon, authenticated;

-- ───────────── Mistura: compara o que chega com o que já está ─────────────
-- p_existentes / p_novos: [{produto_id, lote, data_validade}]. Cada item novo é comparado com o que já está e com os
-- outros novos. Validade 1900-01-01 (ou nula) = produto sem validade, não entra na comparação.
CREATE OR REPLACE FUNCTION public._fn_mistura_codigo(p_regra jsonb, p_existentes jsonb, p_novos jsonb)
RETURNS text
LANGUAGE sql
IMMUTABLE
AS $function$
  WITH n AS (SELECT (x->>'produto_id')::uuid AS produto, COALESCE(x->>'lote', '') AS lote,
                    nullif(COALESCE(x->>'data_validade', '1900-01-01'), '1900-01-01')::date AS validade
               FROM jsonb_array_elements(COALESCE(p_novos, '[]'::jsonb)) x),
       t AS (SELECT (x->>'produto_id')::uuid AS produto, COALESCE(x->>'lote', '') AS lote,
                    nullif(COALESCE(x->>'data_validade', '1900-01-01'), '1900-01-01')::date AS validade
               FROM jsonb_array_elements(COALESCE(p_existentes, '[]'::jsonb) || COALESCE(p_novos, '[]'::jsonb)) x)
  SELECT CASE
    WHEN NOT COALESCE((p_regra->>'mistura_sku')::boolean, true)
         AND EXISTS (SELECT 1 FROM n, t WHERE t.produto <> n.produto) THEN 'MISTURA_PRODUTO'
    WHEN NOT COALESCE((p_regra->>'mistura_lote')::boolean, true)
         AND EXISTS (SELECT 1 FROM n, t WHERE t.produto = n.produto AND t.lote <> n.lote) THEN 'MISTURA_LOTE'
    WHEN NOT COALESCE((p_regra->>'mistura_validade')::boolean, true)
         AND EXISTS (SELECT 1 FROM n, t WHERE t.produto = n.produto AND t.validade IS NOT NULL AND n.validade IS NOT NULL
                       AND abs(t.validade - n.validade) > COALESCE((p_regra->>'tolerancia_dias')::int, 0)) THEN 'MISTURA_VALIDADE'
  END;
$function$;
REVOKE ALL ON FUNCTION public._fn_mistura_codigo(jsonb, jsonb, jsonb) FROM PUBLIC, anon, authenticated;

CREATE OR REPLACE FUNCTION public._fn_mistura_mensagem(p_codigo text, p_onde text)
RETURNS text
LANGUAGE sql
IMMUTABLE
AS $function$
  SELECT CASE p_codigo
    WHEN 'MISTURA_PRODUTO' THEN format('Regra do armazém: produtos diferentes não podem ficar juntos em %s.', p_onde)
    WHEN 'MISTURA_LOTE' THEN format('Regra do armazém: lotes diferentes do mesmo produto não podem ficar juntos em %s.', p_onde)
    WHEN 'MISTURA_VALIDADE' THEN format('Regra do armazém: validades diferentes do mesmo produto não podem ficar juntas em %s (fora da tolerância).', p_onde)
  END;
$function$;
REVOKE ALL ON FUNCTION public._fn_mistura_mensagem(text, text) FROM PUBLIC, anon, authenticated;

-- Conteúdo da HU no formato da comparação
CREATE OR REPLACE FUNCTION public._fn_hu_itens_json(p_hu uuid)
RETURNS jsonb
LANGUAGE sql
STABLE SECURITY DEFINER
SET search_path TO 'public'
AS $function$
  SELECT COALESCE(jsonb_agg(jsonb_build_object('produto_id', hi.produto_id, 'lote', hi.lote, 'data_validade', hi.data_validade,
                                               'quantidade', hi.quantidade)), '[]'::jsonb)
    FROM public.hu_item hi WHERE hi.hu_id = p_hu;
$function$;
REVOKE ALL ON FUNCTION public._fn_hu_itens_json(uuid) FROM PUBLIC, anon, authenticated;

-- Mistura no endereço de pulmão: o que chega × o saldo que já está (menos a própria HU que está sendo movida)
CREATE OR REPLACE FUNCTION public._fn_pulmao_mistura(p_tenant uuid, p_armazem uuid, p_endereco uuid, p_novos jsonb, p_ignorar_hu uuid DEFAULT NULL)
RETURNS text
LANGUAGE sql
STABLE SECURITY DEFINER
SET search_path TO 'public'
AS $function$
  SELECT public._fn_mistura_codigo(public._fn_armazem_regras(p_tenant, p_armazem)->'pulmao',
           (SELECT COALESCE(jsonb_agg(jsonb_build_object('produto_id', eg.produto_id, 'lote', eg.lote, 'data_validade', eg.data_validade)), '[]'::jsonb)
              FROM public.estoque_geral eg
             WHERE eg.tenant_id = p_tenant AND eg.endereco_id = p_endereco AND eg.quantidade_total > 0
               AND eg.hu_id IS DISTINCT FROM p_ignorar_hu),
           p_novos);
$function$;
REVOKE ALL ON FUNCTION public._fn_pulmao_mistura(uuid, uuid, uuid, jsonb, uuid) FROM PUBLIC, anon, authenticated;

-- ───────────── HU de destino aceita o que chega? ─────────────
-- Regras de dentro da HU (mistura e padrão do pallet). Não confere empresa (quem chama compara com a origem).
CREATE OR REPLACE FUNCTION public._fn_hu_aceita(p_tenant uuid, p_armazem uuid, p_hu uuid, p_novos jsonb)
RETURNS jsonb
LANGUAGE plpgsql
STABLE SECURITY DEFINER
SET search_path TO 'public'
AS $function$
DECLARE h record; v_reg jsonb; v_cod text; v_antes numeric; v_mais numeric; v_depois numeric; v_aviso text;
BEGIN
  SELECT * INTO h FROM public.hu WHERE id = p_hu AND tenant_id = p_tenant AND id <> public.hu_padrao();
  IF NOT FOUND THEN
    RETURN jsonb_build_object('aceito', false, 'codigo', 'HU_NAO_ENCONTRADA', 'mensagem', 'HU de destino não encontrada.');
  END IF;
  IF h.status <> 'ARMAZENADA' THEN
    RETURN jsonb_build_object('aceito', false, 'codigo', 'HU_NAO_ARMAZENADA',
      'mensagem', format('A HU %s está %s. Só HU armazenada recebe parte de outra.', h.codigo_hu, lower(h.status::text)));
  END IF;
  IF h.armazem_id IS DISTINCT FROM p_armazem THEN
    RETURN jsonb_build_object('aceito', false, 'codigo', 'HU_OUTRO_ARMAZEM', 'mensagem', format('A HU %s é de outro armazém.', h.codigo_hu));
  END IF;
  IF h.disponibilidade IN ('EM_MOVIMENTO', 'BLOQUEADA', 'DESCARTADA') THEN
    RETURN jsonb_build_object('aceito', false, 'codigo', 'HU_EM_MOVIMENTO',
      'mensagem', format('A HU %s está %s. Espere a outra tarefa terminar.', h.codigo_hu, lower(replace(h.disponibilidade::text, '_', ' '))));
  END IF;
  v_reg := public._fn_armazem_regras(p_tenant, p_armazem);
  v_cod := public._fn_mistura_codigo(v_reg->'hu', public._fn_hu_itens_json(p_hu), p_novos);
  IF v_cod IS NOT NULL THEN
    RETURN jsonb_build_object('aceito', false, 'codigo', v_cod, 'regra', 'hu', 'mensagem', public._fn_mistura_mensagem(v_cod, 'a HU ' || h.codigo_hu));
  END IF;

  SELECT COALESCE(sum(o.fracao), 0) INTO v_antes FROM public._fn_hu_ocupacao(p_tenant, p_hu) o;
  SELECT COALESCE(sum((x->>'quantidade')::numeric / pp.un_por_pallet), 0) INTO v_mais
    FROM jsonb_array_elements(COALESCE(p_novos, '[]'::jsonb)) x
    CROSS JOIN LATERAL public._fn_hu_padrao_pallet((x->>'produto_id')::uuid) pp
   WHERE pp.tem_padrao;
  v_depois := v_antes + v_mais;
  IF v_depois > 1.0001 THEN
    IF v_reg->'hu'->>'excesso_pallet' = 'BLOQUEAR' THEN
      RETURN jsonb_build_object('aceito', false, 'codigo', 'HU_DESTINO_CHEIA', 'regra', 'hu',
        'mensagem', format('Regra do armazém: a HU %s ficaria com %s%% do pallet. Escolha outra HU ou crie uma nova.',
                           h.codigo_hu, round(v_depois * 100)),
        'ocupacao_antes', round(v_antes * 100), 'ocupacao_depois', round(v_depois * 100));
    END IF;
    v_aviso := 'ACIMA_DO_PALLET';
  END IF;
  RETURN jsonb_build_object('aceito', true, 'codigo', 'HU_ACEITA', 'hu_id', h.id, 'codigo_hu', h.codigo_hu, 'endereco_id', h.endereco_id,
    'aviso', v_aviso, 'ocupacao_antes', round(v_antes * 100), 'ocupacao_depois', round(v_depois * 100));
END $function$;
REVOKE ALL ON FUNCTION public._fn_hu_aceita(uuid, uuid, uuid, jsonb) FROM PUBLIC, anon, authenticated;

-- ───────────── Posições do pulmão: saldo solto conta conforme a configuração ─────────────
DO $$
DECLARE
  v_def text := pg_get_functiondef('public._fn_armz_pulmao_candidatos(uuid, uuid, uuid, uuid, uuid)'::regprocedure);
  v_alvo text := '+ CASE WHEN EXISTS (SELECT 1 FROM public.estoque_geral eg';
  v_novo text := '+ CASE WHEN COALESCE((SELECT ac.pulmao_solto_ocupa_posicao FROM public.armazem_config ac WHERE ac.tenant_id = p_tenant AND ac.armazem_id = p_armazem), true) AND EXISTS (SELECT 1 FROM public.estoque_geral eg';
BEGIN
  IF position('pulmao_solto_ocupa_posicao' IN v_def) > 0 THEN RETURN; END IF;
  IF (length(v_def) - length(replace(v_def, v_alvo, ''))) / length(v_alvo) <> 1 THEN
    RAISE EXCEPTION '_fn_armz_pulmao_candidatos mudou: trecho do saldo solto não encontrado uma única vez.';
  END IF;
  EXECUTE replace(v_def, v_alvo, v_novo);
END $$;

-- ───────────── Avaliação de um pulmão para uma HU (Armazenar HU, devolução, movimentos) ─────────────
-- Igual à anterior + medidas exigidas (configuração) + mistura no endereço (escopo PULMAO).
CREATE OR REPLACE FUNCTION public._fn_armz_pulmao_avaliar(p_tenant uuid, p_armazem uuid, p_hu uuid, p_endereco uuid)
RETURNS jsonb
LANGUAGE plpgsql
STABLE SECURITY DEFINER
SET search_path TO 'public'
AS $function$
DECLARE c record; v_cod text; v_msg text; v_reg jsonb; v_novos jsonb;
  fmt_num CONSTANT text := 'FM999G990D99';
BEGIN
  SELECT * INTO c FROM public._fn_armz_pulmao_candidatos(p_tenant, p_armazem, p_hu, NULL, p_endereco) LIMIT 1;
  IF NOT FOUND THEN
    RETURN jsonb_build_object('aceito', false, 'codigo', 'ENDERECO_NAO_ENCONTRADO', 'mensagem', 'Endereço não encontrado.');
  END IF;
  IF c.codigo_basico IS NOT NULL THEN
    v_cod := c.codigo_basico;
    v_msg := CASE v_cod
      WHEN 'ENDERECO_OUTRO_ARMAZEM' THEN format('O endereço %s é de outro armazém.', c.descricao)
      WHEN 'ENDERECO_INATIVO' THEN format('O endereço %s está inativo.', c.descricao)
      WHEN 'ENDERECO_BLOQUEADO' THEN format('O endereço %s está bloqueado.', c.descricao)
      WHEN 'ENDERECO_STAGING' THEN format('O endereço %s é o staging do abastecimento e não guarda HU.', c.descricao)
      WHEN 'ENDERECO_NAO_PULMAO' THEN format('O endereço %s não é de pulmão.', c.descricao)
      ELSE format('O endereço %s não fica num setor de pulmão.', c.descricao) END;
  ELSIF NOT c.ok_posicao THEN
    v_cod := 'ENDERECO_OCUPADO';
    v_msg := format('O endereço %s não tem posição livre (%s de %s ocupadas).', c.descricao,
                    LEAST(c.posicoes - c.livres, c.posicoes), c.posicoes);
  ELSIF NOT c.ok_estrutura THEN
    v_cod := 'ESTRUTURA_INCOMPATIVEL';
    v_msg := format('HU do tipo %s não vai em %s (%s).', lower(c.hu_tipo), lower(c.estrutura), c.descricao);
  ELSIF NOT c.ok_tamanho THEN
    v_cod := 'HU_NAO_CABE';
    v_msg := format('A HU é tamanho %s e o endereço %s comporta até %s.', c.hu_tamanho, c.descricao, c.tamanho_max);
  ELSIF NOT c.ok_altura THEN
    v_cod := 'HU_NAO_CABE';
    v_msg := format('A HU tem %s m de altura e o endereço %s, %s m.', trim(to_char(c.hu_altura, fmt_num)), c.descricao, trim(to_char(c.e_altura, fmt_num)));
  ELSIF NOT c.ok_peso THEN
    v_cod := 'HU_NAO_CABE';
    v_msg := format('A HU pesa %s kg e o endereço %s aguenta %s kg.', trim(to_char(c.hu_peso, fmt_num)), c.descricao, trim(to_char(c.e_peso, fmt_num)));
  ELSIF NOT c.ok_m3 THEN
    v_cod := 'HU_NAO_CABE';
    v_msg := format('A HU ocupa %s m³ e o endereço %s comporta %s m³.', trim(to_char(c.hu_m3, fmt_num)), c.descricao, trim(to_char(c.e_m3, fmt_num)));
  END IF;
  IF v_cod IS NOT NULL THEN
    RETURN jsonb_build_object('aceito', false, 'codigo', v_cod, 'mensagem', v_msg, 'endereco', c.descricao);
  END IF;

  IF p_hu IS NOT NULL THEN
    v_reg := public._fn_armazem_regras(p_tenant, p_armazem);
    IF (v_reg->'pulmao'->>'exigir_medidas')::boolean
       AND ((c.e_altura IS NOT NULL AND c.hu_altura IS NULL) OR (c.e_peso IS NOT NULL AND c.hu_peso IS NULL)
            OR (c.e_m3 IS NOT NULL AND c.hu_m3 IS NULL)) THEN
      RETURN jsonb_build_object('aceito', false, 'codigo', 'HU_SEM_MEDIDA', 'regra', 'pulmao', 'endereco', c.descricao,
        'mensagem', format('Regra do armazém: o endereço %s tem limite de medida e a HU não tem altura, peso ou m³ informados. Edite a HU antes.', c.descricao));
    END IF;
    v_novos := public._fn_hu_itens_json(p_hu);
    v_cod := public._fn_pulmao_mistura(p_tenant, p_armazem, p_endereco, v_novos, p_hu);
    IF v_cod IS NOT NULL THEN
      RETURN jsonb_build_object('aceito', false, 'codigo', v_cod, 'regra', 'pulmao', 'endereco', c.descricao,
        'mensagem', public._fn_mistura_mensagem(v_cod, 'o pulmão ' || c.descricao));
    END IF;
  END IF;
  RETURN jsonb_build_object('aceito', true, 'codigo', 'ENDERECO_ACEITO', 'endereco', c.descricao,
    'mensagem', format('Pulmão %s aceito.', c.descricao), 'falta_medida', c.falta_medida,
    'livres', c.livres, 'posicoes', c.posicoes);
END $function$;

-- ───────────── Sugestão de pulmão: ordem configurável e sem pulmão que quebre a mistura ─────────────
CREATE OR REPLACE FUNCTION public._fn_armz_sugerir_pulmao(p_tenant uuid, p_armazem uuid, p_hu uuid, p_produto uuid, p_limite integer DEFAULT 3)
RETURNS TABLE(endereco_id uuid, endereco text, codigo_endereco numeric, motivo text, falta_medida boolean)
LANGUAGE sql
STABLE SECURITY DEFINER
SET search_path TO 'public'
AS $function$
  WITH r AS (SELECT public._fn_armazem_regras(p_tenant, p_armazem)->'pulmao' AS p),
       novos AS (SELECT CASE WHEN p_hu IS NOT NULL THEN public._fn_hu_itens_json(p_hu)
                             WHEN p_produto IS NOT NULL THEN jsonb_build_array(jsonb_build_object('produto_id', p_produto))
                             ELSE '[]'::jsonb END AS j)
  SELECT c.endereco_id, c.descricao, c.codigo_endereco,
         concat_ws(' · ',
           CASE WHEN c.livres <= 0 THEN 'Já tem o produto solto'
                WHEN c.livres >= c.posicoes THEN 'Livre'
                ELSE format('%s de %s posições livres', c.livres, c.posicoes) END,
           lower(c.estrutura),
           CASE WHEN c.tamanho_max IS NOT NULL THEN 'comporta HU até ' || c.tamanho_max END,
           CASE WHEN c.mesmo_produto AND c.livres > 0 THEN 'já tem o produto' END,
           CASE WHEN c.distancia IS NOT NULL AND c.distancia < 1000 THEN 'mesma rua do picking do produto' END,
           CASE WHEN c.curva_igual THEN 'curva de acesso do produto' END),
         c.falta_medida
    FROM public._fn_armz_pulmao_candidatos(p_tenant, p_armazem, p_hu, p_produto) c, r, novos
   WHERE c.codigo_basico IS NULL AND c.ok_posicao AND c.ok_estrutura AND c.ok_tamanho
     AND c.ok_altura AND c.ok_peso AND c.ok_m3
     AND NOT ((r.p->>'exigir_medidas')::boolean AND p_hu IS NOT NULL
              AND ((c.e_altura IS NOT NULL AND c.hu_altura IS NULL) OR (c.e_peso IS NOT NULL AND c.hu_peso IS NULL)
                   OR (c.e_m3 IS NOT NULL AND c.hu_m3 IS NULL)))
     AND (jsonb_array_length(novos.j) = 0
          OR ((r.p->>'mistura_sku')::boolean AND (r.p->>'mistura_lote')::boolean AND (r.p->>'mistura_validade')::boolean)
          OR public._fn_mistura_codigo(r.p,
               (SELECT COALESCE(jsonb_agg(jsonb_build_object('produto_id', eg.produto_id, 'lote', eg.lote, 'data_validade', eg.data_validade)), '[]'::jsonb)
                  FROM public.estoque_geral eg
                 WHERE eg.tenant_id = p_tenant AND eg.endereco_id = c.endereco_id AND eg.quantidade_total > 0
                   AND eg.hu_id IS DISTINCT FROM p_hu), novos.j) IS NULL)
   ORDER BY c.falta_medida,
            CASE WHEN (r.p->>'priorizar_mesmo_produto')::boolean THEN c.mesmo_produto END DESC,
            CASE WHEN (r.p->>'usar_curva')::boolean THEN c.curva_igual END DESC,
            CASE WHEN (r.p->>'priorizar_perto_picking')::boolean THEN c.distancia END NULLS LAST,
            c.sobra NULLS LAST, c.rua, c.predio, c.nivel, c.apto
   LIMIT GREATEST(p_limite, 1);
$function$;

-- ───────────── Funções do picking passam a ler só o escopo PICKING; devolução do abastecimento lê o escopo HU ─────────────
DO $$
DECLARE
  v_f record; v_def text; v_n int;
  c_picking CONSTANT text := '(SELECT * FROM public.regra_armazenagem WHERE escopo = ''PICKING'') ra';
  c_hu CONSTANT text := '(SELECT rx_.* FROM public.regra_armazenagem rx_ WHERE rx_.escopo = ''HU'' OR (rx_.escopo = ''PICKING'' AND NOT EXISTS (SELECT 1 FROM public.regra_armazenagem hx_ WHERE hx_.tenant_id = rx_.tenant_id AND hx_.armazem_id = rx_.armazem_id AND hx_.escopo = ''HU'' AND hx_.ativo))) ra'; -- apelidos rx_/hx_: a função de devolução tem variável r
BEGIN
  FOR v_f IN SELECT p.oid, p.proname,
                    CASE WHEN p.proname IN ('rpc_coletor_abast_devolver', 'rpc_coletor_abast_devolver_opcoes') THEN 'HU' ELSE 'PICKING' END AS escopo
               FROM pg_proc p
              WHERE p.pronamespace = 'public'::regnamespace
                AND p.proname IN ('_fn_picking_aceita', '_fn_armz_destino_picking', '_fn_abast_sugerir', 'rpc_mapear_picking',
                                  'rpc_mudanca_picking_executar', 'rpc_sugerir_endereco_picking',
                                  'rpc_coletor_abast_devolver', 'rpc_coletor_abast_devolver_opcoes') LOOP
    v_def := pg_get_functiondef(v_f.oid);
    IF position('escopo' IN v_def) > 0 THEN CONTINUE; END IF;
    v_def := replace(v_def, 'public.regra_armazenagem ra', 'regra_armazenagem ra');
    v_n := (length(v_def) - length(replace(v_def, 'regra_armazenagem ra', ''))) / length('regra_armazenagem ra');
    IF v_n <> 1 THEN
      RAISE EXCEPTION '% mudou: esperado 1 uso de regra_armazenagem ra, achado %.', v_f.proname, v_n;
    END IF;
    v_def := replace(v_def, 'regra_armazenagem ra', CASE v_f.escopo WHEN 'HU' THEN c_hu ELSE c_picking END);
    EXECUTE v_def;
  END LOOP;
END $$;
