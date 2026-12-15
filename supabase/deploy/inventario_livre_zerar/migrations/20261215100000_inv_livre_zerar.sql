-- Inventário livre · zerar um item lendo com quantidade 0 (15/12/2026). Plano: Claude Doc "Plano · Zerar item no inventário livre".
-- Regra: no livre, ler um produto com 0 = o produto não está no endereço. Ao fechar, todas as linhas de saldo
-- dele no endereço fora de HU vão para 0 (todos os lotes e validades); o resto não muda. Não mistura 0 e
-- quantidade do mesmo produto no mesmo endereço aberto. Os outros tipos de inventário continuam recusando 0.
-- Cada troca usa uma âncora que precisa aparecer uma vez; o marcador /* inv_livre_zero */ torna a migration repetível.

CREATE OR REPLACE FUNCTION pg_temp.trocar_uma_vez(d text, ancora text, novo text, onde text)
RETURNS text LANGUAGE plpgsql AS $f$
DECLARE n integer := (length(d) - length(replace(d, ancora, ''))) / length(ancora);
BEGIN
  IF n <> 1 THEN
    RAISE EXCEPTION 'Âncora "%" encontrada % vez(es) em %', left(ancora, 70), n, onde;
  END IF;
  RETURN replace(d, ancora, novo);
END $f$;

-- 1. Leitura zero: coluna própria e a regra da tabela passa a aceitar 0 só nela
ALTER TABLE public.inventario_contagem_parte ADD COLUMN IF NOT EXISTS zerado boolean NOT NULL DEFAULT false;
COMMENT ON COLUMN public.inventario_contagem_parte.zerado IS
  'Leitura com quantidade 0 no inventário livre: o produto não está no endereço (zera as linhas dele fora de HU ao fechar).';
ALTER TABLE public.inventario_contagem_parte DROP CONSTRAINT IF EXISTS inventario_contagem_parte_quantidade_check;
ALTER TABLE public.inventario_contagem_parte DROP CONSTRAINT IF EXISTS inventario_contagem_parte_quantidade_zerado_check;
ALTER TABLE public.inventario_contagem_parte ADD CONSTRAINT inventario_contagem_parte_quantidade_zerado_check
  CHECK ((NOT zerado AND quantidade > 0) OR (zerado AND quantidade = 0));

-- 2. Registrar leitura: no livre aceita 0
DO $$
DECLARE d text := pg_get_functiondef('public.rpc_coletor_inventario_endereco_parte(uuid,text,numeric,text,date,date,uuid)'::regprocedure);
BEGIN
  IF position('inv_livre_zero' IN d) > 0 THEN RETURN; END IF;
  d := pg_temp.trocar_uma_vez(d,
    E'  v_ean text := btrim(coalesce(p_ean, ''''));\n',
    E'  v_ean text := btrim(coalesce(p_ean, ''''));\n  v_zero boolean := false; /* inv_livre_zero */\n', 'parte: declare');
  d := pg_temp.trocar_uma_vez(d,
    E'  SELECT id, status, empresa_id INTO v_inv FROM public.inventario WHERE id = v_rod.inventario_id;\n',
    E'  SELECT id, status, empresa_id, tipo_inventario::text AS tipo INTO v_inv FROM public.inventario WHERE id = v_rod.inventario_id;\n'
    || E'  v_zero := p_quantidade = 0 AND v_inv.tipo = ''LIVRE'';\n', 'parte: inventário');
  d := pg_temp.trocar_uma_vez(d,
    E'  IF p_quantidade IS NULL OR p_quantidade <= 0 THEN\n',
    E'  IF p_quantidade IS NULL OR p_quantidade < 0 OR (p_quantidade = 0 AND NOT v_zero) THEN\n', 'parte: quantidade');
  d := pg_temp.trocar_uma_vez(d,
    E'  SELECT tipo_controle::text INTO v_controle FROM public.produto WHERE id = v_emb.produto_id;\n',
    E'  IF v_zero THEN\n'
    || E'    IF EXISTS (SELECT 1 FROM public.inventario_contagem_parte p WHERE p.rodada_id = p_rodada_id AND p.desfeita_em IS NULL\n'
    || E'                  AND p.produto_id = v_emb.produto_id AND NOT p.zerado) THEN\n'
    || E'      RETURN jsonb_build_object(''sucesso'', false, ''codigo'', ''PRODUTO_JA_CONTADO'',\n'
    || E'        ''mensagem'', format(''O produto %s já tem quantidade lida neste endereço. Desfaça essas leituras para zerar.'', v_emb.sku));\n'
    || E'    END IF;\n'
    || E'    SELECT * INTO v_parte FROM public.inventario_contagem_parte p\n'
    || E'     WHERE p.rodada_id = p_rodada_id AND p.desfeita_em IS NULL AND p.produto_id = v_emb.produto_id AND p.zerado\n'
    || E'     ORDER BY p.criado_em LIMIT 1;\n'
    || E'    IF NOT FOUND THEN\n'
    || E'      INSERT INTO public.inventario_contagem_parte (\n'
    || E'        tenant_id, inventario_id, rodada_id, produto_id, ean, embalagem, fator, quantidade_informada, quantidade,\n'
    || E'        lote, validade, fabricacao, usuario_id, id_operacao, zerado)\n'
    || E'      VALUES (v_tenant, v_rod.inventario_id, p_rodada_id, v_emb.produto_id, v_ean, v_emb.embalagem, coalesce(v_emb.fator, 1),\n'
    || E'              0, 0, '''', DATE ''1900-01-01'', DATE ''1900-01-01'', v_usuario, p_id_operacao, true)\n'
    || E'      RETURNING * INTO v_parte;\n'
    || E'    END IF;\n'
    || E'    RETURN jsonb_build_object(''sucesso'', true, ''codigo'', ''PARTE_REGISTRADA'', ''mensagem'', ''Produto zerado neste endereço.'',\n'
    || E'      ''dados'', jsonb_build_object(\n'
    || E'        ''parte_id'', v_parte.id, ''zerado'', true,\n'
    || E'        ''produto'', jsonb_build_object(''id'', v_emb.produto_id, ''sku'', v_emb.sku, ''descricao'', v_emb.descricao),\n'
    || E'        ''embalagem'', v_emb.embalagem, ''fator'', coalesce(v_emb.fator, 1),\n'
    || E'        ''quantidade_informada'', 0, ''quantidade'', 0, ''total_produto'', 0, ''partes_produto'', 1,\n'
    || E'        ''total_partes'', (SELECT count(*) FROM public.inventario_contagem_parte p\n'
    || E'                          WHERE p.rodada_id = p_rodada_id AND p.desfeita_em IS NULL)));\n'
    || E'  END IF;\n'
    || E'  IF EXISTS (SELECT 1 FROM public.inventario_contagem_parte p WHERE p.rodada_id = p_rodada_id AND p.desfeita_em IS NULL\n'
    || E'              AND p.produto_id = v_emb.produto_id AND p.zerado) THEN\n'
    || E'    RETURN jsonb_build_object(''sucesso'', false, ''codigo'', ''PRODUTO_LIDO_COM_ZERO'',\n'
    || E'      ''mensagem'', format(''O produto %s foi lido com 0 neste endereço. Desfaça a leitura zero para contar.'', v_emb.sku));\n'
    || E'  END IF;\n'
    || E'  SELECT tipo_controle::text INTO v_controle FROM public.produto WHERE id = v_emb.produto_id;\n', 'parte: zero');
  EXECUTE d;
END $$;

-- 3. Fechar endereço: produto lido com 0 cria item para cada linha de saldo dele fora de HU (contado 0)
DO $$
DECLARE d text := pg_get_functiondef('public._fn_inv_end_fechar_rodada(uuid,uuid,uuid,text,text)'::regprocedure);
BEGIN
  IF position('inv_livre_zero' IN d) > 0 THEN RETURN; END IF;
  d := pg_temp.trocar_uma_vez(d,
    E'FROM saldo WHERE v_r = 1 AND qtd > 0 AND v_inv.tipo_inventario::text <> ''LIVRE''\n',
    E'FROM saldo WHERE v_r = 1 AND qtd > 0 AND v_inv.tipo_inventario::text <> ''LIVRE''\n'
    || E'      UNION\n'
    || E'      SELECT s.produto_id, s.lote, s.validade, s.fabricacao, s.hu_id FROM saldo s /* inv_livre_zero */\n'
    || E'       WHERE v_inv.tipo_inventario::text = ''LIVRE'' AND s.qtd > 0\n'
    || E'         AND s.hu_id = ''00000000-0000-0000-0000-000000000000''::uuid\n'
    || E'         AND s.produto_id IN (SELECT z.produto_id FROM public.inventario_contagem_parte z\n'
    || E'                               WHERE z.rodada_id = p_rodada_id AND z.desfeita_em IS NULL AND z.zerado)\n', 'fechar: zerados');
  EXECUTE d;
END $$;

-- 4. Resumo do endereço no coletor e detalhe na apuração devolvem a marca da leitura zero
DO $$
DECLARE d text := pg_get_functiondef('public.rpc_coletor_inventario_endereco_resumo(uuid)'::regprocedure);
BEGIN
  IF position('inv_livre_zero' IN d) > 0 THEN RETURN; END IF;
  d := pg_temp.trocar_uma_vez(d,
    E'''quantidade'', sum(p.quantidade),\n',
    E'''quantidade'', sum(p.quantidade), ''zerado'', bool_or(p.zerado), /* inv_livre_zero */\n', 'resumo: produto');
  d := pg_temp.trocar_uma_vez(d,
    E'''quantidade'', p.quantidade, ''criado_em'', p.criado_em)',
    E'''quantidade'', p.quantidade, ''zerado'', p.zerado, ''criado_em'', p.criado_em)', 'resumo: partes');
  EXECUTE d;
END $$;

DO $$
DECLARE f regprocedure;
  d text;
BEGIN
  SELECT p.oid::regprocedure INTO f FROM pg_proc p JOIN pg_namespace n ON n.oid = p.pronamespace
   WHERE n.nspname = 'public' AND p.proname = 'rpc_inventario_apuracao_endereco';
  d := pg_get_functiondef(f);
  IF position('inv_livre_zero' IN d) > 0 THEN RETURN; END IF;
  d := pg_temp.trocar_uma_vez(d,
    E'''quantidade_informada'', p.quantidade_informada, ''quantidade'', p.quantidade,',
    E'''quantidade_informada'', p.quantidade_informada, ''quantidade'', p.quantidade, ''zerado'', p.zerado, /* inv_livre_zero */', 'apuração: partes');
  EXECUTE d;
END $$;
