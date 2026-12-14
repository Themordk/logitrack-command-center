-- =====================================================================
-- Inventário por endereço: lote, validade e fabricação na apuração (08/12/2026, inventário 512)
--
-- A contagem separa o produto por lote × validade × fabricação × HU. Contar a mesma quantidade
-- com outra validade gera duas linhas (−1.000 numa, +1.000 na outra) e a tela não mostrava o porquê.
--
--   _fn_inv_end_resumo_produtos        por produto no endereço: totais, valor e o motivo da diferença
--                                      (QUANTIDADE, LOTE, VALIDADE, FABRICACAO, HU) com "de → para"
--   rpc_inventario_apuracao_endereco   itens com fabricação, tipo de controle e origem; HU interno vira nulo;
--                                      resumo "produtos"
--   rpc_inventario_acompanhamento      fila "Precisa de você" por produto (motivo e mudanças), não por linha
--   rpc_inventario_resolver_produto    Resolver do produto inteiro no endereço (linhas com diferença + linha
--                                      nova com lote/validade), numa gravação só, com um motivo
--   rpc_coletor_inventario_endereco_parte  recusa leitura sem os campos que o tipo de controle exige
--                                      (LOTE: lote, fabricação e validade; VALIDADE: fabricação e validade);
--                                      produto só por unidade ou metros ignora lote e datas
--   inventario_endereco_item.origem    CONTAGEM | SUPERVISOR (linha incluída ao resolver)
--
-- Reversão: 99_reversao.sql (as três funções alteradas voltam à cópia guardada aqui).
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

-- Cópias para a reversão
INSERT INTO integracao.bkp_funcao_definicao (funcao, definicao, motivo)
SELECT p.oid::regprocedure::text, pg_get_functiondef(p.oid), 'Antes de inv_controle_lote_validade'
  FROM pg_proc p
 WHERE p.oid IN ('public.rpc_inventario_apuracao_endereco(uuid,uuid)'::regprocedure,
                 'public.rpc_inventario_acompanhamento(uuid,text)'::regprocedure,
                 'public.rpc_coletor_inventario_endereco_parte(uuid,text,numeric,text,date,date,uuid)'::regprocedure)
   AND NOT EXISTS (SELECT 1 FROM integracao.bkp_funcao_definicao b
                    WHERE b.funcao = p.oid::regprocedure::text AND b.motivo = 'Antes de inv_controle_lote_validade');

-- 1. Origem da linha
ALTER TABLE public.inventario_endereco_item
  ADD COLUMN IF NOT EXISTS origem text NOT NULL DEFAULT 'CONTAGEM';
DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'inventario_endereco_item_origem_check') THEN
    ALTER TABLE public.inventario_endereco_item ADD CONSTRAINT inventario_endereco_item_origem_check
      CHECK (origem IN ('CONTAGEM', 'SUPERVISOR'));
  END IF;
END $$;
COMMENT ON COLUMN public.inventario_endereco_item.origem IS
  'CONTAGEM = nasceu da contagem ou do saldo do endereço; SUPERVISOR = incluída pelo supervisor ao resolver o produto (lote/validade que não estava na lista).';

-- 2. Textos curtos (quantidade em pt-BR e rótulo do lote/validade)
CREATE OR REPLACE FUNCTION public._fn_inv_fmt_qtd(p numeric)
RETURNS text LANGUAGE sql IMMUTABLE SET search_path TO 'public' AS $function$
  SELECT translate(rtrim(to_char(p, 'FM999G999G999G990D999'), '.,'), ',.', '.,')
$function$;

CREATE OR REPLACE FUNCTION public._fn_inv_ctrl_rotulo(p_lote text, p_validade date, p_fabricacao date)
RETURNS text LANGUAGE sql IMMUTABLE SET search_path TO 'public' AS $function$
  SELECT coalesce(nullif(concat_ws(' · ',
           CASE WHEN coalesce(p_lote, '') <> '' THEN 'lote ' || p_lote END,
           CASE WHEN p_fabricacao IS NOT NULL AND p_fabricacao <> DATE '1900-01-01' THEN 'fab. ' || to_char(p_fabricacao, 'DD/MM/YYYY') END,
           CASE WHEN p_validade IS NOT NULL AND p_validade <> DATE '1900-01-01' THEN 'val. ' || to_char(p_validade, 'DD/MM/YYYY') END), ''),
         'sem lote e validade')
$function$;

-- 3. Resumo por produto no endereço
--    contado da linha = final (concluída) ou a última contagem; diferença de controle = linhas que perderam
--    e linhas que ganharam com valores diferentes daquele campo
--    ordem: o que mais mexe (soma das diferenças das linhas × custo), para a troca de validade não ficar por último
CREATE OR REPLACE FUNCTION public._fn_inv_end_resumo_produtos(
  p_tenant_id uuid, p_inventario_id uuid, p_endereco_id uuid, p_so_com_divergencia boolean DEFAULT false)
RETURNS jsonb LANGUAGE sql STABLE SECURITY DEFINER SET search_path TO 'public' AS $function$
  WITH l AS (
    SELECT i.produto_id, i.saldo_sistema AS saldo, t.status,
           CASE WHEN t.status IN ('CONCLUIDA', 'DIVERGENTE') THEN t.quantidade_executada4
                ELSE coalesce(t.quantidade_executada3, t.quantidade_executada2,
                              CASE WHEN t.status <> 'ATRIBUIDA' THEN t.quantidade_executada END) END AS contado,
           nullif(i.lote, '') AS lote,
           nullif(i.validade, DATE '1900-01-01')::text AS validade,
           nullif(i.fabricacao, DATE '1900-01-01')::text AS fabricacao,
           CASE WHEN i.hu_id <> '00000000-0000-0000-0000-000000000000'::uuid THEN h.codigo_hu END AS hu
      FROM public.inventario_endereco_item i
      JOIN public.tarefa t ON t.id = i.tarefa_id
      LEFT JOIN public.hu h ON h.id = i.hu_id
     WHERE i.tenant_id = p_tenant_id AND i.inventario_id = p_inventario_id AND i.endereco_id = p_endereco_id
       AND i.substituido_em IS NULL
  ), d AS (
    SELECT l.*, l.contado - l.saldo AS dif FROM l
  ), p AS (
    SELECT d.produto_id,
           sum(d.saldo) AS saldo, sum(d.contado) AS contado, count(*) AS linhas,
           count(*) FILTER (WHERE d.contado IS NULL) AS sem_contagem,
           count(*) FILTER (WHERE d.status = 'DIVERGENTE') AS divergentes,
           coalesce(sum(abs(d.dif)), 0) AS dif_abs,
           coalesce(bool_or(d.dif < 0), false) AND coalesce(bool_or(d.dif > 0), false) AS troca,
           count(DISTINCT coalesce(d.lote, '-')) FILTER (WHERE d.dif <> 0) AS n_lote,
           count(DISTINCT coalesce(d.validade, '-')) FILTER (WHERE d.dif <> 0) AS n_validade,
           count(DISTINCT coalesce(d.fabricacao, '-')) FILTER (WHERE d.dif <> 0) AS n_fabricacao,
           count(DISTINCT coalesce(d.hu, '-')) FILTER (WHERE d.dif <> 0) AS n_hu,
           to_jsonb(array_agg(DISTINCT d.lote) FILTER (WHERE d.dif < 0)) AS lote_de,
           to_jsonb(array_agg(DISTINCT d.lote) FILTER (WHERE d.dif > 0)) AS lote_para,
           to_jsonb(array_agg(DISTINCT d.validade) FILTER (WHERE d.dif < 0)) AS validade_de,
           to_jsonb(array_agg(DISTINCT d.validade) FILTER (WHERE d.dif > 0)) AS validade_para,
           to_jsonb(array_agg(DISTINCT d.fabricacao) FILTER (WHERE d.dif < 0)) AS fabricacao_de,
           to_jsonb(array_agg(DISTINCT d.fabricacao) FILTER (WHERE d.dif > 0)) AS fabricacao_para,
           to_jsonb(array_agg(DISTINCT d.hu) FILTER (WHERE d.dif < 0)) AS hu_de,
           to_jsonb(array_agg(DISTINCT d.hu) FILTER (WHERE d.dif > 0)) AS hu_para
      FROM d
     GROUP BY d.produto_id
  ), x AS (
    SELECT pr.sku, p.dif_abs AS dif, p.dif_abs * coalesce(pr.preco_custo, 0) AS val,
           jsonb_build_object(
             'produto_id', p.produto_id, 'sku', pr.sku, 'descricao', pr.descricao,
             'tipo_controle', pr.tipo_controle,
             'saldo_sistema', p.saldo, 'contado', p.contado, 'diferenca', p.contado - p.saldo,
             'valor', round((p.contado - p.saldo) * coalesce(pr.preco_custo, 0), 2),
             'linhas', p.linhas, 'linhas_divergentes', p.divergentes, 'completo', p.sem_contagem = 0,
             'motivos', to_jsonb(array_remove(ARRAY[
                 CASE WHEN p.sem_contagem = 0 AND p.contado <> p.saldo THEN 'QUANTIDADE' END,
                 CASE WHEN p.troca AND p.n_lote > 1 THEN 'LOTE' END,
                 CASE WHEN p.troca AND p.n_validade > 1 THEN 'VALIDADE' END,
                 CASE WHEN p.troca AND p.n_fabricacao > 1 THEN 'FABRICACAO' END,
                 CASE WHEN p.troca AND p.n_hu > 1 THEN 'HU' END], NULL)),
             'mudancas', (SELECT coalesce(jsonb_agg(jsonb_build_object('campo', v.campo, 'de', v.de, 'para', v.para) ORDER BY v.ordem), '[]'::jsonb)
                            FROM (VALUES (1, 'LOTE', p.n_lote, p.lote_de, p.lote_para),
                                         (2, 'VALIDADE', p.n_validade, p.validade_de, p.validade_para),
                                         (3, 'FABRICACAO', p.n_fabricacao, p.fabricacao_de, p.fabricacao_para),
                                         (4, 'HU', p.n_hu, p.hu_de, p.hu_para)) v(ordem, campo, n, de, para)
                           WHERE p.troca AND v.n > 1)) AS obj
      FROM p
      JOIN public.produto pr ON pr.id = p.produto_id
     WHERE NOT p_so_com_divergencia OR p.divergentes > 0
  )
  SELECT coalesce(jsonb_agg(x.obj ORDER BY abs(x.val) DESC NULLS LAST, abs(x.dif) DESC NULLS LAST, x.sku), '[]'::jsonb) FROM x
$function$;

-- 4. Painel do endereço: itens com fabricação, controle e origem; resumo por produto
CREATE OR REPLACE FUNCTION public.rpc_inventario_apuracao_endereco(p_inventario_id uuid, p_endereco_id uuid)
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
DECLARE v_ctx jsonb; v_tenant uuid; v_inv record; v_end record; v_sit record; v_rod jsonb; v_itens jsonb;
BEGIN
  v_ctx := public._fn_inventario_contexto(ARRAY['web.atividades.inventario:READ']);
  IF NOT (v_ctx->>'sucesso')::boolean THEN RETURN v_ctx; END IF;
  v_tenant := (v_ctx->>'tenant_id')::uuid;

  SELECT * INTO v_inv FROM public.inventario WHERE id = p_inventario_id AND tenant_id = v_tenant;
  IF NOT FOUND THEN
    RETURN jsonb_build_object('sucesso', false, 'codigo', 'INVENTARIO_NAO_ENCONTRADO', 'mensagem', 'Inventário não encontrado.');
  END IF;
  SELECT id, codigo_endereco, descricao, situacao INTO v_end FROM public.endereco WHERE id = p_endereco_id AND tenant_id = v_tenant;
  IF NOT FOUND THEN
    RETURN jsonb_build_object('sucesso', false, 'codigo', 'ENDERECO_NAO_ENCONTRADO', 'mensagem', 'Endereço não encontrado.');
  END IF;
  SELECT * INTO v_sit FROM public._fn_inv_end_enderecos(v_tenant, p_inventario_id, p_endereco_id);

  SELECT coalesce(jsonb_agg(jsonb_build_object(
           'rodada_id', r.id, 'ciclo', r.ciclo, 'rodada', r.rodada, 'status', r.status,
           'operador', uo.nome, 'aberto_em', r.aberto_em, 'fechado_em', r.fechado_em,
           'fechado_por', uf.nome, 'fechamento_origem', r.fechamento_origem, 'motivo', r.motivo,
           'partes', coalesce((SELECT jsonb_agg(jsonb_build_object(
                                 'parte_id', p.id, 'sku', pr.sku, 'descricao', pr.descricao, 'embalagem', p.embalagem,
                                 'quantidade_informada', p.quantidade_informada, 'quantidade', p.quantidade,
                                 'lote', nullif(p.lote, ''), 'validade', nullif(p.validade, DATE '1900-01-01'),
                                 'fabricacao', nullif(p.fabricacao, DATE '1900-01-01'),
                                 'criado_em', p.criado_em, 'desfeita', p.desfeita_em IS NOT NULL) ORDER BY p.criado_em)
                                FROM public.inventario_contagem_parte p JOIN public.produto pr ON pr.id = p.produto_id
                               WHERE p.rodada_id = r.id), '[]'::jsonb))
           ORDER BY r.ciclo, r.rodada, r.aberto_em), '[]'::jsonb)
    INTO v_rod
    FROM public.inventario_endereco_rodada r
    LEFT JOIN public.usuario uo ON uo.id = r.operador_id
    LEFT JOIN public.usuario uf ON uf.id = r.fechado_por
   WHERE r.tenant_id = v_tenant AND r.inventario_id = p_inventario_id AND r.endereco_id = p_endereco_id;

  SELECT coalesce(jsonb_agg(jsonb_build_object(
           'tarefa_id', t.id, 'produto_id', pr.id, 'sku', pr.sku, 'descricao', pr.descricao,
           'tipo_controle', pr.tipo_controle,
           'lote', nullif(i.lote, ''), 'validade', nullif(i.validade, DATE '1900-01-01'),
           'fabricacao', nullif(i.fabricacao, DATE '1900-01-01'),
           'hu', CASE WHEN i.hu_id <> '00000000-0000-0000-0000-000000000000'::uuid THEN h.codigo_hu END,
           'origem', i.origem,
           'ciclo', i.ciclo, 'substituido', i.substituido_em IS NOT NULL,
           'saldo_sistema', i.saldo_sistema,
           'contagem_1', t.quantidade_executada, 'contagem_2', t.quantidade_executada2, 'contagem_3', t.quantidade_executada3,
           'status', t.status, 'proxima_contagem', CASE WHEN t.status IN ('CRIADA', 'ATRIBUIDA', 'EM_ANDAMENTO') THEN t.contagem_inventario END,
           'valor_final', CASE WHEN t.status = 'CONCLUIDA' THEN t.quantidade_executada4 END,
           'ultima_contagem', coalesce(CASE WHEN t.status = 'DIVERGENTE' THEN t.quantidade_executada4 END,
                                       t.quantidade_executada3, t.quantidade_executada2,
                                       CASE WHEN t.status <> 'ATRIBUIDA' THEN t.quantidade_executada END),
           'diferenca', coalesce(CASE WHEN t.status = 'CONCLUIDA' THEN t.quantidade_executada4 END,
                                 CASE WHEN t.status = 'DIVERGENTE' THEN t.quantidade_executada4 END,
                                 t.quantidade_executada3, t.quantidade_executada2, t.quantidade_executada) - i.saldo_sistema)
           ORDER BY i.substituido_em NULLS FIRST, pr.sku, i.validade, i.fabricacao, i.lote), '[]'::jsonb)
    INTO v_itens
    FROM public.inventario_endereco_item i
    JOIN public.tarefa t ON t.id = i.tarefa_id
    JOIN public.produto pr ON pr.id = i.produto_id
    LEFT JOIN public.hu h ON h.id = i.hu_id
   WHERE i.tenant_id = v_tenant AND i.inventario_id = p_inventario_id AND i.endereco_id = p_endereco_id;

  RETURN jsonb_build_object('sucesso', true, 'codigo', 'OK', 'dados', jsonb_build_object(
    'endereco', jsonb_build_object('id', v_end.id, 'codigo', v_end.codigo_endereco, 'descricao', v_end.descricao,
                                   'situacao_endereco', v_end.situacao),
    'situacao', coalesce(v_sit.situacao, 'NAO_CONTADO'), 'rodada_atual', v_sit.rodada_atual, 'proxima_rodada', v_sit.proxima_rodada,
    'modalidade_apuracao', v_inv.modalidade_apuracao,
    'tolerancia_pct', v_inv.tolerancia_pct, 'tolerancia_unidades', v_inv.tolerancia_unidades,
    'pode_aceitar', v_sit.situacao = 'EM_APURACAO',
    'pode_recontar', v_sit.situacao = 'EM_APURACAO' AND v_inv.modalidade_apuracao = 'SALDO' AND v_sit.rodada_atual < 3,
    'rodadas', v_rod, 'itens', v_itens,
    'produtos', public._fn_inv_end_resumo_produtos(v_tenant, p_inventario_id, p_endereco_id, false)));
END $function$;

-- 5. Acompanhamento: a fila "Precisa de você" mostra o produto (com o motivo), não cada linha
DO $do$
DECLARE d text; i_ini integer; i_fim integer; v_fim_txt text := E'    FROM ord o;\n';
BEGIN
  d := pg_get_functiondef('public.rpc_inventario_acompanhamento(uuid,text)'::regprocedure);
  IF (length(d) - length(replace(d, E'  WITH ends AS (\n', ''))) / length(E'  WITH ends AS (\n') <> 1
     OR (length(d) - length(replace(d, v_fim_txt, ''))) / length(v_fim_txt) <> 1 THEN
    RAISE EXCEPTION 'rpc_inventario_acompanhamento: trecho da fila não encontrado uma única vez';
  END IF;
  i_ini := position(E'  WITH ends AS (\n' IN d);
  i_fim := position(v_fim_txt IN d) + length(v_fim_txt);
  d := left(d, i_ini - 1)
    || E'  WITH ends AS (\n'
    || E'    SELECT s.endereco_id, s.rodada_atual FROM public._fn_inv_end_enderecos(v_tenant, p_inventario_id) s\n'
    || E'     WHERE s.situacao = \'EM_APURACAO\'\n'
    || E'  ), por_end AS (\n'
    || E'    SELECT e.endereco_id, e.rodada_atual, en.descricao, en.codigo_endereco, en.rua, en.predio, en.nivel, en.apto,\n'
    || E'           jsonb_array_length(rp.lista) AS itens,\n'
    || E'           coalesce((SELECT sum((x->>\'valor\')::numeric) FROM jsonb_array_elements(rp.lista) x), 0) AS valor,\n'
    || E'           coalesce((SELECT sum(abs((x->>\'valor\')::numeric)) FROM jsonb_array_elements(rp.lista) x), 0) AS valor_abs,\n'
    || E'           coalesce((SELECT sum(abs((x->>\'diferenca\')::numeric)) FROM jsonb_array_elements(rp.lista) x), 0) AS unidades_abs,\n'
    || E'           rp.lista\n'
    || E'      FROM ends e\n'
    || E'      JOIN public.endereco en ON en.id = e.endereco_id\n'
    || E'      CROSS JOIN LATERAL (SELECT public._fn_inv_end_resumo_produtos(v_tenant, p_inventario_id, e.endereco_id, true) AS lista) rp\n'
    || E'  ), ord AS (\n'
    || E'    SELECT p.*, count(*) OVER () AS total, sum(p.itens) OVER () AS total_itens,\n'
    || E'           row_number() OVER (ORDER BY CASE WHEN v_ordem = \'VALOR\' THEN p.valor_abs END DESC NULLS LAST,\n'
    || E'                                       CASE WHEN v_ordem = \'VALOR\' THEN p.unidades_abs END DESC NULLS LAST,\n'
    || E'                                       p.rua, p.predio, p.nivel, p.apto, p.descricao) AS pos\n'
    || E'      FROM por_end p\n'
    || E'  )\n'
    || E'  SELECT coalesce(jsonb_agg(jsonb_build_object(\n'
    || E'           \'endereco_id\', o.endereco_id, \'rotulo\', public._fn_inv_end_rotulo(o.endereco_id),\n'
    || E'           \'rodada_atual\', o.rodada_atual,\n'
    || E'           \'ultimo_operador\', (SELECT u.nome FROM public.inventario_endereco_rodada r JOIN public.usuario u ON u.id = r.operador_id\n'
    || E'                                WHERE r.inventario_id = p_inventario_id AND r.endereco_id = o.endereco_id AND r.status = \'FECHADO\'\n'
    || E'                                ORDER BY r.fechado_em DESC NULLS LAST LIMIT 1),\n'
    || E'           \'itens\', o.itens, \'valor\', round(o.valor, 2),\n'
    || E'           \'pode_recontar\', v_inv.modalidade_apuracao = \'SALDO\' AND o.rodada_atual < 3,\n'
    || E'           \'itens_lista\', (SELECT coalesce(jsonb_agg(x), \'[]\'::jsonb) FROM (SELECT x FROM jsonb_array_elements(o.lista) x LIMIT 3) y))\n'
    || E'           ORDER BY o.pos) FILTER (WHERE o.pos <= 20), \'[]\'::jsonb),\n'
    || E'         coalesce(max(o.total), 0), coalesce(max(o.total_itens), 0)\n'
    || E'    INTO v_fila, v_fila_total, v_fila_itens\n'
    || v_fim_txt
    || substr(d, i_fim);
  EXECUTE d;
END
$do$;

-- 6. Resolver o produto inteiro no endereço
CREATE OR REPLACE FUNCTION public.rpc_inventario_resolver_produto(
  p_inventario_id uuid, p_endereco_id uuid, p_produto_id uuid, p_linhas jsonb, p_motivo text)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
DECLARE
  v_ctx jsonb; v_tenant uuid; v_usuario uuid; v_inv record; v_prod record; v_motivo text := btrim(coalesce(p_motivo, ''));
  v_l jsonb; v_div uuid[]; v_ids uuid[] := '{}'; v_tid uuid; v_q numeric; v_lote text; v_val date; v_fab date;
  v_chaves text[] := '{}'; v_chave text; v_ciclo smallint; v_rodada smallint; v_tipo_tarefa uuid; v_saldo numeric;
  v_exec uuid; v_i record; v_aj numeric; v_partes text[] := '{}'; v_finalizou boolean := false;
  v_n integer := 0; v_novas integer := 0; v_atualiza boolean; v_nova boolean;
  c_zero CONSTANT uuid := '00000000-0000-0000-0000-000000000000';
BEGIN
  v_ctx := public._fn_inventario_contexto_acao('supervisao');
  IF NOT (v_ctx->>'sucesso')::boolean THEN RETURN v_ctx; END IF;
  v_tenant := (v_ctx->>'tenant_id')::uuid;
  v_usuario := (v_ctx->>'usuario_id')::uuid;

  SELECT * INTO v_inv FROM public.inventario WHERE id = p_inventario_id AND tenant_id = v_tenant FOR UPDATE;
  IF NOT FOUND THEN
    RETURN jsonb_build_object('sucesso', false, 'codigo', 'INVENTARIO_NAO_ENCONTRADO', 'mensagem', 'Inventário não encontrado.');
  END IF;
  IF v_inv.modalidade_apuracao IS NULL THEN
    RETURN jsonb_build_object('sucesso', false, 'codigo', 'CONTAGEM_LIVRE',
      'mensagem', 'Este inventário não é contado por endereço. Resolva cada item na tela de itens.');
  END IF;
  IF v_inv.status NOT IN ('EM_CONTAGEM', 'AGUARDANDO_RECONTAGEM', 'EM_ANALISE', 'EM_APURACAO') THEN
    RETURN jsonb_build_object('sucesso', false, 'codigo', 'INVENTARIO_STATUS_INVALIDO',
      'mensagem', format('O inventário não aceita resolução neste status (%s).', v_inv.status));
  END IF;
  SELECT id, sku, tipo_controle::text AS controle INTO v_prod
    FROM public.produto WHERE id = p_produto_id AND tenant_id = v_tenant;
  IF NOT FOUND THEN
    RETURN jsonb_build_object('sucesso', false, 'codigo', 'PRODUTO_NAO_ENCONTRADO', 'mensagem', 'Produto não encontrado.');
  END IF;
  IF length(v_motivo) < 5 THEN
    RETURN jsonb_build_object('sucesso', false, 'codigo', 'MOTIVO_OBRIGATORIO',
      'mensagem', 'Descreva o motivo da quantidade final (mínimo de 5 caracteres).');
  END IF;
  IF p_linhas IS NULL OR jsonb_typeof(p_linhas) <> 'array' OR jsonb_array_length(p_linhas) = 0 THEN
    RETURN jsonb_build_object('sucesso', false, 'codigo', 'LINHAS_OBRIGATORIAS',
      'mensagem', 'Informe a quantidade final das linhas do produto.');
  END IF;

  SELECT array_agg(t.id ORDER BY t.id), max(i.ciclo) INTO v_div, v_ciclo
    FROM public.inventario_endereco_item i
    JOIN public.tarefa t ON t.id = i.tarefa_id
   WHERE i.tenant_id = v_tenant AND i.inventario_id = p_inventario_id AND i.endereco_id = p_endereco_id
     AND i.produto_id = p_produto_id AND i.substituido_em IS NULL AND t.status = 'DIVERGENTE';
  IF v_div IS NULL THEN
    RETURN jsonb_build_object('sucesso', false, 'codigo', 'PRODUTO_SEM_DIVERGENCIA',
      'mensagem', format('O produto %s não tem diferença aberta neste endereço. Atualize a tela.', v_prod.sku));
  END IF;
  PERFORM 1 FROM public.tarefa WHERE id = ANY (v_div) FOR UPDATE;

  -- Conferência de todas as linhas antes de gravar
  FOR v_l IN SELECT value FROM jsonb_array_elements(p_linhas) LOOP
    BEGIN
      v_q := (v_l->>'quantidade')::numeric;
    EXCEPTION WHEN others THEN v_q := NULL;
    END;
    IF v_q IS NULL OR v_q < 0 THEN
      RETURN jsonb_build_object('sucesso', false, 'codigo', 'QUANTIDADE_INVALIDA',
        'mensagem', 'Informe em cada linha uma quantidade igual ou maior que zero.');
    END IF;
    IF nullif(v_l->>'tarefa_id', '') IS NOT NULL THEN
      BEGIN
        v_tid := (v_l->>'tarefa_id')::uuid;
      EXCEPTION WHEN others THEN v_tid := NULL;
      END;
      IF v_tid IS NULL OR NOT (v_tid = ANY (v_div)) OR v_tid = ANY (v_ids) THEN
        RETURN jsonb_build_object('sucesso', false, 'codigo', 'LINHA_INVALIDA',
          'mensagem', 'Uma das linhas não está mais com diferença aberta. Atualize a tela e confira de novo.');
      END IF;
      v_ids := v_ids || v_tid;
    ELSE
      IF v_prod.controle NOT IN ('LOTE', 'VALIDADE') THEN
        RETURN jsonb_build_object('sucesso', false, 'codigo', 'NOVA_LINHA_SEM_CONTROLE',
          'mensagem', format('O produto %s não controla lote nem validade. Informe só a quantidade das linhas da lista.', v_prod.sku));
      END IF;
      v_lote := btrim(coalesce(v_l->>'lote', ''));
      BEGIN
        v_val := nullif(v_l->>'validade', '')::date;
        v_fab := nullif(v_l->>'fabricacao', '')::date;
      EXCEPTION WHEN others THEN
        RETURN jsonb_build_object('sucesso', false, 'codigo', 'DATA_INVALIDA', 'mensagem', 'Confira as datas da nova linha.');
      END;
      IF (v_prod.controle = 'LOTE' AND v_lote = '') OR v_val IS NULL OR v_fab IS NULL THEN
        RETURN jsonb_build_object('sucesso', false, 'codigo', 'CONTROLE_OBRIGATORIO',
          'mensagem', CASE WHEN v_prod.controle = 'LOTE'
                           THEN format('O produto %s controla lote: informe lote, fabricação e validade da nova linha.', v_prod.sku)
                           ELSE format('O produto %s controla validade: informe fabricação e validade da nova linha.', v_prod.sku) END);
      END IF;
      IF v_fab > v_val THEN
        RETURN jsonb_build_object('sucesso', false, 'codigo', 'DATAS_INVALIDAS',
          'mensagem', 'A fabricação não pode ser depois da validade.');
      END IF;
      IF v_q <= 0 THEN
        RETURN jsonb_build_object('sucesso', false, 'codigo', 'QUANTIDADE_INVALIDA',
          'mensagem', 'A nova linha precisa de quantidade maior que zero.');
      END IF;
      v_chave := v_lote || '|' || v_val || '|' || v_fab;
      IF v_chave = ANY (v_chaves) OR EXISTS (
           SELECT 1 FROM public.inventario_endereco_item i
            WHERE i.inventario_id = p_inventario_id AND i.endereco_id = p_endereco_id AND i.produto_id = p_produto_id
              AND i.substituido_em IS NULL AND i.lote = v_lote AND i.validade = v_val AND i.fabricacao = v_fab
              AND i.hu_id = c_zero) THEN
        RETURN jsonb_build_object('sucesso', false, 'codigo', 'LINHA_DUPLICADA',
          'mensagem', format('O %s já está na lista. Informe a quantidade na linha dele.', public._fn_inv_ctrl_rotulo(v_lote, v_val, v_fab)));
      END IF;
      v_chaves := v_chaves || v_chave;
    END IF;
  END LOOP;
  IF cardinality(v_ids) <> cardinality(v_div) THEN
    RETURN jsonb_build_object('sucesso', false, 'codigo', 'LINHAS_INCOMPLETAS',
      'mensagem', 'Informe a quantidade final de todas as linhas com diferença deste produto.');
  END IF;

  v_atualiza := v_inv.tipo_execucao = 'ATUALIZACAO';
  IF cardinality(v_chaves) > 0 THEN
    SELECT itt.tipo_tarefa_id INTO v_tipo_tarefa
      FROM public.inventario_tipo_tarefa itt
      JOIN public.tipo_tarefa tt ON tt.id = itt.tipo_tarefa_id AND tt.tenant_id = itt.tenant_id AND tt.ativo
     WHERE itt.tenant_id = v_tenant AND itt.tipo_execucao = v_inv.tipo_execucao
     LIMIT 1;
    IF v_tipo_tarefa IS NULL THEN
      RETURN jsonb_build_object('sucesso', false, 'codigo', 'TIPO_TAREFA_NAO_CONFIGURADO',
        'mensagem', 'O tipo de tarefa de inventário não está configurado. Fale com o administrador.');
    END IF;
    SELECT s.rodada_atual INTO v_rodada FROM public._fn_inv_end_enderecos(v_tenant, p_inventario_id, p_endereco_id) s;
  END IF;

  -- Gravação
  FOR v_l IN SELECT value FROM jsonb_array_elements(p_linhas) LOOP
    v_q := (v_l->>'quantidade')::numeric;
    v_nova := nullif(v_l->>'tarefa_id', '') IS NULL;
    IF NOT v_nova THEN
      v_tid := (v_l->>'tarefa_id')::uuid;
      SELECT * INTO v_i FROM public.inventario_endereco_item WHERE tarefa_id = v_tid;
      v_lote := v_i.lote; v_val := v_i.validade; v_fab := v_i.fabricacao;
    ELSE
      v_lote := btrim(coalesce(v_l->>'lote', ''));
      v_val := (v_l->>'validade')::date;
      v_fab := (v_l->>'fabricacao')::date;
      SELECT coalesce(sum(eg.quantidade_total), 0) INTO v_saldo
        FROM public.estoque_geral eg
       WHERE eg.tenant_id = v_tenant AND eg.empresa_id = v_inv.empresa_id AND eg.endereco_id = p_endereco_id
         AND eg.produto_id = p_produto_id AND coalesce(eg.lote, '') = v_lote
         AND coalesce(eg.data_validade, DATE '1900-01-01') = v_val
         AND coalesce(eg.data_fabricacao, DATE '1900-01-01') = v_fab
         AND coalesce(eg.hu_id, c_zero) = c_zero;
      INSERT INTO public.tarefa (
        tenant_id, empresa_id, armazem_id, tipo_documento_origem, tipo_tarefa_id, id_local_origem, produto_id,
        quantidade_requerida, id_documento_origem, ordem_tarefa, contagem_inventario, status, criado_em, criado_por,
        quantidade_executada)
      VALUES (
        v_tenant, v_inv.empresa_id, v_inv.armazem_id, 'INVENTARIO', v_tipo_tarefa, p_endereco_id, p_produto_id,
        v_saldo, p_inventario_id, 0, coalesce(v_rodada, 1), 'ATRIBUIDA', now(), v_usuario, 0)
      RETURNING id INTO v_tid;
      INSERT INTO public.inventario_endereco_item (
        tenant_id, inventario_id, endereco_id, ciclo, produto_id, lote, validade, fabricacao, hu_id,
        tarefa_id, saldo_sistema, criado_rodada, origem)
      VALUES (v_tenant, p_inventario_id, p_endereco_id, coalesce(v_ciclo, 1), p_produto_id, v_lote, v_val, v_fab, c_zero,
              v_tid, v_saldo, coalesce(v_rodada, 1), 'SUPERVISOR');
      v_novas := v_novas + 1;
    END IF;

    INSERT INTO public.tarefa_execucao (
      tenant_id, tarefa_id, usuario_id, status, atribuido_em, iniciado_em, concluido_em,
      quantidade_executada, endereco_origem_id, lote, validade, fabricacao, hu, contagem)
    VALUES (
      v_tenant, v_tid, v_usuario, 'CONCLUIDA', now(), now(), now(), v_q, p_endereco_id,
      nullif(v_lote, ''), nullif(v_val, DATE '1900-01-01'), nullif(v_fab, DATE '1900-01-01'),
      CASE WHEN v_nova THEN NULL ELSE nullif(v_i.hu_id, c_zero) END, 4)
    RETURNING id INTO v_exec;
    PERFORM public._fn_inv_end_finalizar_item(v_tid, v_q, v_exec, v_atualiza);

    SELECT sum(CASE WHEN em.endereco_destino_id IS NOT NULL THEN em.quantidade ELSE -em.quantidade END)
      INTO v_aj FROM public.estoque_movimento em WHERE em.tarefa_execucao_id = v_exec;
    IF coalesce(v_aj, 0) <> 0 THEN
      v_partes := v_partes || (CASE WHEN v_aj > 0 THEN '+' ELSE '−' END || public._fn_inv_fmt_qtd(abs(v_aj))
                               || CASE WHEN v_prod.controle IN ('LOTE', 'VALIDADE')
                                       THEN ' em ' || public._fn_inv_ctrl_rotulo(v_lote, v_val, v_fab) ELSE '' END);
    END IF;

    INSERT INTO public.inventario_evento (tenant_id, inventario_id, tarefa_id, evento, usuario_id, motivo, dados)
    VALUES (v_tenant, p_inventario_id, v_tid, 'DIVERGENCIA_RESOLVIDA', v_usuario, v_motivo,
            jsonb_build_object('resolucao', 'PRODUTO', 'endereco_id', p_endereco_id, 'produto_id', p_produto_id,
                               'linha_nova', v_nova, 'lote', nullif(v_lote, ''),
                               'validade', nullif(v_val, DATE '1900-01-01'), 'fabricacao', nullif(v_fab, DATE '1900-01-01'),
                               'quantidade_final', v_q, 'ajuste', v_aj, 'execucao_id', v_exec));
    v_n := v_n + 1;
  END LOOP;

  PERFORM public._fn_inv_end_liberar(v_tenant, p_inventario_id, p_endereco_id);
  IF v_inv.status = 'EM_APURACAO' THEN
    v_finalizou := coalesce((public._fn_inv_finalizar_se_pronto(p_inventario_id)->>'sucesso')::boolean, false);
  END IF;

  RETURN jsonb_build_object('sucesso', true, 'codigo', 'PRODUTO_RESOLVIDO',
    'mensagem', format('Produto %s resolvido. ', v_prod.sku)
             || CASE WHEN NOT v_atualiza THEN 'Inventário de auditoria: o estoque não muda.'
                     WHEN cardinality(v_partes) = 0 THEN 'O estoque já estava com essas quantidades.'
                     ELSE 'Estoque ajustado: ' || array_to_string(v_partes, '; ') || '.' END
             || CASE WHEN v_finalizou THEN ' Nada mais para decidir: o inventário foi finalizado.' ELSE '' END,
    'dados', jsonb_build_object('linhas', v_n, 'linhas_novas', v_novas, 'inventario_finalizado', v_finalizou));
END $function$;

REVOKE ALL ON FUNCTION public._fn_inv_end_resumo_produtos(uuid, uuid, uuid, boolean) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public._fn_inv_fmt_qtd(numeric) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public._fn_inv_ctrl_rotulo(text, date, date) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.rpc_inventario_resolver_produto(uuid, uuid, uuid, jsonb, text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.rpc_inventario_resolver_produto(uuid, uuid, uuid, jsonb, text) TO authenticated, service_role;

-- 7. Coletor: campos obrigatórios pelo tipo de controle do produto
DO $do$
DECLARE d text;
BEGIN
  d := pg_get_functiondef('public.rpc_coletor_inventario_endereco_parte(uuid,text,numeric,text,date,date,uuid)'::regprocedure);
  d := pg_temp.trocar_uma_vez(d,
    E'  v_ean text := btrim(coalesce(p_ean, \'\'));\n',
    E'  v_ean text := btrim(coalesce(p_ean, \'\'));\n'
 || E'  v_controle text; v_lote text := btrim(coalesce(p_lote, \'\'));\n'
 || E'  v_val date := nullif(p_validade, DATE \'1900-01-01\'); v_fab date := nullif(p_fabricacao, DATE \'1900-01-01\');\n',
    'parte (declarações)');
  d := pg_temp.trocar_uma_vez(d,
    E'  INSERT INTO public.inventario_contagem_parte (\n',
    E'  -- Campos que o tipo de controle do produto exige (a tela do coletor já pede; o banco confere)\n'
 || E'  SELECT tipo_controle::text INTO v_controle FROM public.produto WHERE id = v_emb.produto_id;\n'
 || E'  IF v_controle IN (\'UNIDADE\', \'METROS\') THEN\n'
 || E'    v_lote := \'\'; v_val := NULL; v_fab := NULL;\n'
 || E'  ELSIF v_controle = \'LOTE\' AND (v_lote = \'\' OR v_val IS NULL OR v_fab IS NULL) THEN\n'
 || E'    RETURN jsonb_build_object(\'sucesso\', false, \'codigo\', \'CONTROLE_OBRIGATORIO\',\n'
 || E'      \'mensagem\', format(\'O produto %s controla lote: informe lote, fabricação e validade.\', v_emb.sku));\n'
 || E'  ELSIF v_controle = \'VALIDADE\' AND (v_val IS NULL OR v_fab IS NULL) THEN\n'
 || E'    RETURN jsonb_build_object(\'sucesso\', false, \'codigo\', \'CONTROLE_OBRIGATORIO\',\n'
 || E'      \'mensagem\', format(\'O produto %s controla validade: informe fabricação e validade.\', v_emb.sku));\n'
 || E'  END IF;\n'
 || E'  IF v_val IS NOT NULL AND v_fab IS NOT NULL AND v_fab > v_val THEN\n'
 || E'    RETURN jsonb_build_object(\'sucesso\', false, \'codigo\', \'DATAS_INVALIDAS\',\n'
 || E'      \'mensagem\', \'A fabricação não pode ser depois da validade. Confira a etiqueta.\');\n'
 || E'  END IF;\n'
 || E'\n'
 || E'  INSERT INTO public.inventario_contagem_parte (\n',
    'parte (validação)');
  d := pg_temp.trocar_uma_vez(d,
    E'    coalesce(nullif(btrim(coalesce(p_lote, \'\')), \'\'), \'\'), coalesce(p_validade, DATE \'1900-01-01\'),\n'
 || E'    coalesce(p_fabricacao, DATE \'1900-01-01\'), v_usuario, p_id_operacao)',
    E'    v_lote, coalesce(v_val, DATE \'1900-01-01\'),\n'
 || E'    coalesce(v_fab, DATE \'1900-01-01\'), v_usuario, p_id_operacao)',
    'parte (valores)');
  EXECUTE d;
END
$do$;
