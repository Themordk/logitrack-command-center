-- 20261202170000_sync_hash_conteudo
-- v1 (2026-12-02): Fase 2, Etapa 2 do sync Omie — pular o que não mudou.
-- O que entra (nada muda no comportamento até sync_config.opcoes->>'hash_modo' ser 'sombra' ou 'ativo'):
--   * integracao.id_map.hash_conteudo / hash_em — marca do último registro do Omie processado por completo.
--   * integracao_sync_hash_buscar  — marcas de uma página inteira numa chamada.
--   * integracao_sync_hash_gravar  — grava as marcas da página (só em mapeamento existente; só quando muda
--                                    ou quando passou do prazo de revalidação).
--   * integracao_sync_digest       — retrato dos dados do WMS que o sync grava, para o modo sombra medir divergência.
--   * integracao_upsert_produto v4 e integracao_upsert_embalagem v3 — só regravam quando algum valor muda.
-- Reversão: supabase/rollback/20261202_sync_hash_conteudo_reverter.sql

SET lock_timeout = '5s';

-- 1. Colunas da marca ----------------------------------------------------------------------------
ALTER TABLE integracao.id_map
  ADD COLUMN IF NOT EXISTS hash_conteudo text,
  ADD COLUMN IF NOT EXISTS hash_em       timestamptz;

COMMENT ON COLUMN integracao.id_map.hash_conteudo IS
  'Marca (SHA-256) do último registro do ERP processado por completo pelo sync (Fase 2, Etapa 2).';
COMMENT ON COLUMN integracao.id_map.hash_em IS
  'Quando a marca foi confirmada pela última vez. Passado o prazo de revalidação, o registro é reprocessado.';

-- 2. Buscar marcas de uma página -------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.integracao_sync_hash_buscar(
  p_tenant_id       uuid,
  p_empresa_id      uuid,
  p_erp_provedor_id text,
  p_entidade        text,
  p_ids_externos    text[]
)
RETURNS TABLE(id_externo text, id_interno uuid, hash_conteudo text, hash_em timestamptz)
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path TO 'public', 'integracao'
AS $$
  -- v1 (2026-12-02): Fase 2, Etapa 2. Usa o índice único do id_map.
  SELECT m.id_externo, m.id_interno, m.hash_conteudo, m.hash_em
    FROM integracao.id_map m
   WHERE m.tenant_id       = p_tenant_id
     AND m.empresa_id      = p_empresa_id
     AND m.erp_provedor_id = p_erp_provedor_id
     AND m.entidade        = p_entidade
     AND m.id_externo      = ANY (p_ids_externos);
$$;

-- 3. Gravar marcas de uma página -------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.integracao_sync_hash_gravar(
  p_tenant_id       uuid,
  p_empresa_id      uuid,
  p_erp_provedor_id text,
  p_entidade        text,
  p_itens           jsonb,
  p_revalidar_min   integer DEFAULT 60
)
RETURNS integer
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public', 'integracao'
AS $$
-- v1 (2026-12-02): Fase 2, Etapa 2. p_itens = [{id_externo, id_interno, hash}].
-- Só atualiza mapeamento que já existe e aponta para o mesmo id_interno (não cria mapeamento).
-- Só grava quando a marca muda, quando não havia marca ou quando passou o prazo de revalidação.
DECLARE
  v_n integer;
BEGIN
  IF p_tenant_id IS NULL THEN
    RAISE EXCEPTION 'tenant_id obrigatório';
  END IF;
  IF p_itens IS NULL OR jsonb_typeof(p_itens) <> 'array' THEN
    RETURN 0;
  END IF;

  UPDATE integracao.id_map m
     SET hash_conteudo = x.hash,
         hash_em       = now()
    FROM (SELECT DISTINCT ON (r.id_externo) r.id_externo, r.id_interno, r.hash
            FROM jsonb_to_recordset(p_itens) AS r(id_externo text, id_interno uuid, hash text)
           WHERE r.id_externo IS NOT NULL AND r.hash IS NOT NULL) x
   WHERE m.tenant_id       = p_tenant_id
     AND m.empresa_id      = p_empresa_id
     AND m.erp_provedor_id = p_erp_provedor_id
     AND m.entidade        = p_entidade
     AND m.id_externo      = x.id_externo
     AND m.id_interno      = x.id_interno
     AND (m.hash_conteudo IS DISTINCT FROM x.hash
          OR m.hash_em IS NULL
          OR m.hash_em < now() - make_interval(mins => greatest(coalesce(p_revalidar_min, 60), 1)));
  GET DIAGNOSTICS v_n = ROW_COUNT;
  RETURN v_n;
END;
$$;

-- 4. Retrato dos dados que o sync grava (modo sombra) --------------------------------------------
CREATE OR REPLACE FUNCTION public.integracao_sync_digest(
  p_tenant_id uuid,
  p_entidade  text,
  p_ids       uuid[]
)
RETURNS TABLE(ref_id uuid, marca text)
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path TO 'public', 'integracao'
AS $$
-- v1 (2026-12-02): Fase 2, Etapa 2. Só os campos que o sync grava: mudança feita pela operação
-- (status, etapa, onda) não conta como divergência.
BEGIN
  IF p_tenant_id IS NULL THEN
    RAISE EXCEPTION 'tenant_id obrigatório';
  END IF;
  IF p_ids IS NULL OR cardinality(p_ids) = 0 THEN
    RETURN;
  END IF;

  IF p_entidade = 'documento_saida' THEN
    RETURN QUERY
    SELECT d.id, md5(jsonb_build_object(
             'd', jsonb_build_object(
                    'parceiro_id', d.parceiro_id, 'tipo_pedido_id', d.tipo_pedido_id, 'rota_id', d.rota_id,
                    'numero_pedido', d.numero_pedido, 'data_emissao', d.data_emissao, 'valor_pedido', d.valor_pedido,
                    'observacao', d.observacao, 'transportador', d.transportador, 'codigo_erp', d.codigo_erp,
                    'sistema_origem', d.sistema_origem, 'vendedor', d.vendedor),
             'i', coalesce((SELECT jsonb_agg(jsonb_build_object(
                             'id', i.id, 'produto_id', i.produto_id, 'quantidade', i.quantidade,
                             'valor_unit', i.valor_unit, 'valor_total', i.valor_total,
                             'unidade_erp', i.unidade_erp, 'quantidade_erp', i.quantidade_erp) ORDER BY i.id)
                              FROM public.documento_saida_item i
                             WHERE i.documento_saida_id = d.id AND i.tenant_id = p_tenant_id), '[]'::jsonb))::text)
      FROM public.documento_saida d
     WHERE d.tenant_id = p_tenant_id AND d.id = ANY (p_ids);

  ELSIF p_entidade = 'documento_entrada' THEN
    RETURN QUERY
    SELECT d.id, md5(jsonb_build_object(
             'd', jsonb_build_object(
                    'parceiro_id', d.parceiro_id, 'tipo_entrada_id', d.tipo_entrada_id, 'numero_nota', d.numero_nota,
                    'data_emissao', d.data_emissao, 'data_entrada', d.data_entrada,
                    'valor_total_produtos', d.valor_total_produtos, 'valor_total_nota', d.valor_total_nota,
                    'codigo_erp', d.codigo_erp, 'chave_nfe', d.chave_nfe),
             'i', coalesce((SELECT jsonb_agg(jsonb_build_object(
                             'id', i.id, 'produto_id', i.produto_id, 'quantidade', i.quantidade,
                             'valor_unidade', i.valor_unidade, 'valor_total', i.valor_total) ORDER BY i.id)
                              FROM public.documento_entrada_item i
                             WHERE i.documento_entrada_id = d.id AND i.tenant_id = p_tenant_id), '[]'::jsonb))::text)
      FROM public.documento_entrada d
     WHERE d.tenant_id = p_tenant_id AND d.id = ANY (p_ids);

  ELSIF p_entidade = 'parceiro' THEN
    RETURN QUERY
    SELECT p.id, md5((to_jsonb(p) - ARRAY['updated_at', 'created_at', 'created_by'])::text)
      FROM public.parceiro p
     WHERE p.tenant_id = p_tenant_id AND p.id = ANY (p_ids);

  ELSIF p_entidade = 'produto' THEN
    RETURN QUERY
    SELECT p.id, md5(jsonb_build_object(
             'p', to_jsonb(p) - ARRAY['updated_at', 'updated_by', 'created_at', 'created_by'],
             'e', coalesce((SELECT jsonb_agg(to_jsonb(e) - ARRAY['created_at', 'created_by'] ORDER BY e.id)
                              FROM public.produto_embalagem e
                             WHERE e.produto_id = p.id AND e.tenant_id = p_tenant_id), '[]'::jsonb))::text)
      FROM public.produto p
     WHERE p.tenant_id = p_tenant_id AND p.id = ANY (p_ids);

  ELSIF p_entidade = 'grupo_produto' THEN
    RETURN QUERY
    SELECT g.id, md5((to_jsonb(g) - ARRAY['updated_at', 'created_at', 'created_by'])::text)
      FROM public.grupo_produto g
     WHERE g.tenant_id = p_tenant_id AND g.id = ANY (p_ids);

  ELSE
    RAISE EXCEPTION 'integracao_sync_digest: entidade sem retrato: %', p_entidade;
  END IF;
END;
$$;

REVOKE ALL ON FUNCTION public.integracao_sync_hash_buscar(uuid, uuid, text, text, text[])          FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.integracao_sync_hash_gravar(uuid, uuid, text, text, jsonb, integer)  FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.integracao_sync_digest(uuid, text, uuid[])                           FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.integracao_sync_hash_buscar(uuid, uuid, text, text, text[])         TO service_role;
GRANT EXECUTE ON FUNCTION public.integracao_sync_hash_gravar(uuid, uuid, text, text, jsonb, integer) TO service_role;
GRANT EXECUTE ON FUNCTION public.integracao_sync_digest(uuid, text, uuid[])                          TO service_role;

-- 5. Cópias de segurança (conferidas) das gravações de produto e embalagem -------------------------
DO $mig$
DECLARE
  c_prod constant text := 'public.integracao_upsert_produto(uuid,uuid,text,text,text,text,numeric,boolean,boolean,text,text,text,boolean,boolean,uuid,uuid,numeric,numeric,text)';
  c_emb  constant text := 'public.integracao_upsert_embalagem(uuid,uuid,uuid,text,numeric,text,numeric,numeric,numeric,numeric,numeric,boolean,text)';
  v_def  text;
BEGIN
  v_def := pg_get_functiondef(c_prod::regprocedure);
  IF v_def LIKE '%-- v4 (2026-12-02)%' THEN
    RAISE NOTICE 'integracao_upsert_produto já está na v4';
  ELSE
    IF md5(v_def) <> 'd0e760bb1d78cf4fe088a45e827756af' THEN
      RAISE EXCEPTION 'integracao_upsert_produto não está na v3 esperada (md5 %); migration abortada', md5(v_def);
    END IF;
    EXECUTE replace(v_def, 'FUNCTION public.integracao_upsert_produto(', 'FUNCTION public.integracao_upsert_produto_bkp_20261202(');
    EXECUTE 'REVOKE ALL ON FUNCTION public.integracao_upsert_produto_bkp_20261202(uuid,uuid,text,text,text,text,numeric,boolean,boolean,text,text,text,boolean,boolean,uuid,uuid,numeric,numeric,text) FROM PUBLIC, anon, authenticated, service_role';
  END IF;

  v_def := pg_get_functiondef(c_emb::regprocedure);
  IF v_def LIKE '%-- v3 (2026-12-02)%' THEN
    RAISE NOTICE 'integracao_upsert_embalagem já está na v3';
  ELSE
    -- mesmo corpo da v2 em produção (CRLF) e no QA (LF)
    IF md5(replace(v_def, E'\r', '')) <> '56635b6603add7d0de9d8d52bf09e595' THEN
      RAISE EXCEPTION 'integracao_upsert_embalagem não está na v2 esperada (md5 %); migration abortada', md5(v_def);
    END IF;
    EXECUTE replace(v_def, 'FUNCTION public.integracao_upsert_embalagem(', 'FUNCTION public.integracao_upsert_embalagem_bkp_20261202(');
    EXECUTE 'REVOKE ALL ON FUNCTION public.integracao_upsert_embalagem_bkp_20261202(uuid,uuid,uuid,text,numeric,text,numeric,numeric,numeric,numeric,numeric,boolean,text) FROM PUBLIC, anon, authenticated, service_role';
  END IF;
END
$mig$;

-- 6. integracao_upsert_produto v4 ------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.integracao_upsert_produto(p_tenant_id uuid, p_empresa_id uuid, p_sku text, p_descricao text, p_referencia text, p_marca text, p_preco_custo numeric, p_peso_variavel boolean, p_ativo boolean, p_codigo_erp text, p_tipo_controle text, p_tipo_separacao text, p_usa_picking boolean, p_varios_pickings boolean, p_parceiro_id uuid, p_grupo_id uuid DEFAULT NULL::uuid, p_peso_bruto numeric DEFAULT NULL::numeric, p_peso_liquido numeric DEFAULT NULL::numeric, p_url_imagem text DEFAULT NULL::text)
 RETURNS TABLE(produto_id uuid, inserido boolean)
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
-- v4 (2026-12-02): só regrava o produto quando algum valor muda (Fase 2, Etapa 2 do sync Omie).
--   Antes, cada sincronização regravava o produto inteiro mesmo sem mudança (~30 mil regravações/dia).
--   Sem mudança: devolve o id existente com inserido = false, como antes.
-- v3 (2026-10-07): codigo_erp novo para SKU ja cadastrado (produto recadastrado no ERP)
--   religa o produto existente ao novo codigo_erp em vez de tentar inserir outro
--   (antes violava produto_tenant_id_empresa_id_referencia_sku_key e o item do pedido era descartado).
--   Cada religacao fica registrada em integracao.evento_integracao (operacao 'update', payload.tipo = 'relink_sku').
-- v2 (2026-09-26): aplica integracao.produto_regra_padrao (regras de preenchimento padrao por tenant/empresa).
--   SEMPRE          -> valor da regra vence o ERP (criacao e atualizacao)
--   SE_VAZIO        -> usa o ERP/cadastro; aplica a regra quando o valor nao foi informado (NULL)
--   SOMENTE_CRIACAO -> aplica ao criar; na atualizacao nunca sobrescreve o valor existente
-- Sem regras cadastradas o comportamento e identico a v1.
DECLARE
  v_id      UUID;
  v_inseriu BOOLEAN := FALSE;
  r         jsonb;
  -- valores resolvidos dos campos enviados pela integracao
  v_tc text; v_ts text; v_pv boolean; v_up boolean; v_vp boolean;
  -- v3: religacao por SKU
  v_relink_id   uuid;
  v_cod_antigo  text;
  v_provedor    text;
BEGIN
  IF p_tenant_id IS NULL THEN
    RAISE EXCEPTION 'tenant_id obrigatório';
  END IF;

  r := integracao.fn_regras_produto(p_tenant_id, p_empresa_id);

  v_tc := CASE WHEN r->'tipo_controle'->>'modo' = 'SEMPRE' THEN r->'tipo_controle'->'valor' #>> '{}'
               WHEN nullif(p_tipo_controle,'') IS NULL AND r ? 'tipo_controle' THEN r->'tipo_controle'->'valor' #>> '{}'
               ELSE p_tipo_controle END;
  v_ts := CASE WHEN r->'tipo_separacao'->>'modo' = 'SEMPRE' THEN r->'tipo_separacao'->'valor' #>> '{}'
               WHEN nullif(p_tipo_separacao,'') IS NULL AND r ? 'tipo_separacao' THEN r->'tipo_separacao'->'valor' #>> '{}'
               ELSE p_tipo_separacao END;
  v_pv := CASE WHEN r->'peso_variavel'->>'modo' = 'SEMPRE' THEN (r->'peso_variavel'->'valor')::boolean
               WHEN p_peso_variavel IS NULL AND r ? 'peso_variavel' THEN (r->'peso_variavel'->'valor')::boolean
               ELSE p_peso_variavel END;
  v_up := CASE WHEN r->'usa_picking'->>'modo' = 'SEMPRE' THEN (r->'usa_picking'->'valor')::boolean
               WHEN p_usa_picking IS NULL AND r ? 'usa_picking' THEN (r->'usa_picking'->'valor')::boolean
               ELSE p_usa_picking END;
  v_vp := CASE WHEN r->'varios_pickings'->>'modo' = 'SEMPRE' THEN (r->'varios_pickings'->'valor')::boolean
               WHEN p_varios_pickings IS NULL AND r ? 'varios_pickings' THEN (r->'varios_pickings'->'valor')::boolean
               ELSE p_varios_pickings END;

  -- v3: nenhum produto com este codigo_erp, mas o SKU/referencia ja existe -> religa
  IF nullif(p_codigo_erp,'') IS NOT NULL AND NOT EXISTS (
       SELECT 1 FROM public.produto pr0
       WHERE pr0.tenant_id = p_tenant_id AND pr0.empresa_id = p_empresa_id AND pr0.codigo_erp = p_codigo_erp) THEN
    SELECT pr1.id, pr1.codigo_erp INTO v_relink_id, v_cod_antigo
    FROM public.produto pr1
    WHERE pr1.tenant_id = p_tenant_id AND pr1.empresa_id = p_empresa_id
      AND pr1.referencia = p_referencia AND pr1.sku = p_sku
    LIMIT 1;

    IF v_relink_id IS NOT NULL THEN
      UPDATE public.produto SET codigo_erp = p_codigo_erp WHERE id = v_relink_id;

      SELECT ec.erp_provedor_id INTO v_provedor
      FROM integracao.erp_conexao ec
      WHERE ec.tenant_id = p_tenant_id AND ec.empresa_id = p_empresa_id AND ec.ativo
      ORDER BY (ec.erp_provedor_id = 'omie') DESC
      LIMIT 1;

      BEGIN
        INSERT INTO integracao.evento_integracao
          (tenant_id, empresa_id, erp_provedor_id, entidade, id_externo, id_interno, operacao, payload)
        VALUES
          (p_tenant_id, p_empresa_id, coalesce(v_provedor, 'omie'), 'produto', p_codigo_erp, v_relink_id, 'update',
           jsonb_build_object('tipo', 'relink_sku', 'codigo_erp_anterior', v_cod_antigo, 'codigo_erp_novo', p_codigo_erp,
                              'sku', p_sku, 'origem', 'integracao_upsert_produto v3'));
      EXCEPTION WHEN OTHERS THEN
        RAISE WARNING '[integracao_upsert_produto] falha ao registrar relink_sku %: %', p_codigo_erp, SQLERRM;
      END;
    END IF;
  END IF;

  UPDATE public.produto pr SET
    sku             = p_sku,
    descricao       = p_descricao,
    referencia      = p_referencia,
    marca           = p_marca,
    preco_custo     = p_preco_custo,
    ativo           = p_ativo,
    peso_variavel   = CASE WHEN r->'peso_variavel'->>'modo'   = 'SOMENTE_CRIACAO' THEN pr.peso_variavel   ELSE coalesce(v_pv, pr.peso_variavel) END,
    tipo_controle   = CASE WHEN r->'tipo_controle'->>'modo'   = 'SOMENTE_CRIACAO' THEN pr.tipo_controle   ELSE coalesce(v_tc::enum_tipo_controle, pr.tipo_controle) END,
    tipo_separacao  = CASE WHEN r->'tipo_separacao'->>'modo'  = 'SOMENTE_CRIACAO' THEN pr.tipo_separacao  ELSE coalesce(v_ts::enum_tipo_separacao, pr.tipo_separacao) END,
    usa_picking     = CASE WHEN r->'usa_picking'->>'modo'     = 'SOMENTE_CRIACAO' THEN pr.usa_picking     ELSE coalesce(v_up, pr.usa_picking) END,
    varios_pickings = CASE WHEN r->'varios_pickings'->>'modo' = 'SOMENTE_CRIACAO' THEN pr.varios_pickings ELSE coalesce(v_vp, pr.varios_pickings) END,
    -- campos que o ERP nao informa: so mudam por regra
    tolerancia      = CASE r->'tolerancia'->>'modo'      WHEN 'SEMPRE' THEN (r->'tolerancia'->'valor')::numeric
                                                          WHEN 'SE_VAZIO' THEN coalesce(pr.tolerancia, (r->'tolerancia'->'valor')::numeric)
                                                          ELSE pr.tolerancia END,
    dias_shelf      = CASE r->'dias_shelf'->>'modo'      WHEN 'SEMPRE' THEN (r->'dias_shelf'->'valor')::numeric::int
                                                          WHEN 'SE_VAZIO' THEN coalesce(pr.dias_shelf, (r->'dias_shelf'->'valor')::numeric::int)
                                                          ELSE pr.dias_shelf END,
    shelf_entrada   = CASE r->'shelf_entrada'->>'modo'   WHEN 'SEMPRE' THEN (r->'shelf_entrada'->'valor')::numeric
                                                          WHEN 'SE_VAZIO' THEN coalesce(pr.shelf_entrada, (r->'shelf_entrada'->'valor')::numeric)
                                                          ELSE pr.shelf_entrada END,
    shelf_devolucao = CASE r->'shelf_devolucao'->>'modo' WHEN 'SEMPRE' THEN (r->'shelf_devolucao'->'valor')::numeric
                                                          WHEN 'SE_VAZIO' THEN coalesce(pr.shelf_devolucao, (r->'shelf_devolucao'->'valor')::numeric)
                                                          ELSE pr.shelf_devolucao END,
    lastro          = CASE r->'lastro'->>'modo'          WHEN 'SEMPRE' THEN (r->'lastro'->'valor')::numeric::int
                                                          WHEN 'SE_VAZIO' THEN coalesce(pr.lastro, (r->'lastro'->'valor')::numeric::int)
                                                          ELSE pr.lastro END,
    camada          = CASE r->'camada'->>'modo'          WHEN 'SEMPRE' THEN (r->'camada'->'valor')::numeric::int
                                                          WHEN 'SE_VAZIO' THEN coalesce(pr.camada, (r->'camada'->'valor')::numeric::int)
                                                          ELSE pr.camada END,
    fator_caixa     = CASE r->'fator_caixa'->>'modo'     WHEN 'SEMPRE' THEN (r->'fator_caixa'->'valor')::numeric::int
                                                          WHEN 'SE_VAZIO' THEN coalesce(pr.fator_caixa, (r->'fator_caixa'->'valor')::numeric::int)
                                                          ELSE pr.fator_caixa END,
    parceiro_id     = COALESCE(p_parceiro_id, pr.parceiro_id),
    grupo_id        = COALESCE(p_grupo_id, pr.grupo_id),
    peso_bruto      = COALESCE(NULLIF(p_peso_bruto, 0), pr.peso_bruto),
    peso_liquido    = COALESCE(NULLIF(p_peso_liquido, 0), pr.peso_liquido),
    url_imagem      = COALESCE(NULLIF(p_url_imagem, ''), pr.url_imagem)
  WHERE pr.tenant_id  = p_tenant_id
    AND pr.empresa_id = p_empresa_id
    AND pr.codigo_erp = p_codigo_erp
    -- v4: só grava se algum valor muda
    AND (pr.sku, pr.descricao, pr.referencia, pr.marca, pr.preco_custo, pr.ativo, pr.peso_variavel, pr.tipo_controle, pr.tipo_separacao, pr.usa_picking, pr.varios_pickings, pr.tolerancia, pr.dias_shelf, pr.shelf_entrada, pr.shelf_devolucao, pr.lastro, pr.camada, pr.fator_caixa, pr.parceiro_id, pr.grupo_id, pr.peso_bruto, pr.peso_liquido, pr.url_imagem)
        IS DISTINCT FROM (
      p_sku,
      p_descricao,
      p_referencia,
      p_marca,
      p_preco_custo,
      p_ativo,
      CASE WHEN r->'peso_variavel'->>'modo'   = 'SOMENTE_CRIACAO' THEN pr.peso_variavel   ELSE coalesce(v_pv, pr.peso_variavel) END,
      CASE WHEN r->'tipo_controle'->>'modo'   = 'SOMENTE_CRIACAO' THEN pr.tipo_controle   ELSE coalesce(v_tc::enum_tipo_controle, pr.tipo_controle) END,
      CASE WHEN r->'tipo_separacao'->>'modo'  = 'SOMENTE_CRIACAO' THEN pr.tipo_separacao  ELSE coalesce(v_ts::enum_tipo_separacao, pr.tipo_separacao) END,
      CASE WHEN r->'usa_picking'->>'modo'     = 'SOMENTE_CRIACAO' THEN pr.usa_picking     ELSE coalesce(v_up, pr.usa_picking) END,
      CASE WHEN r->'varios_pickings'->>'modo' = 'SOMENTE_CRIACAO' THEN pr.varios_pickings ELSE coalesce(v_vp, pr.varios_pickings) END,
      CASE r->'tolerancia'->>'modo'      WHEN 'SEMPRE' THEN (r->'tolerancia'->'valor')::numeric
                                                            WHEN 'SE_VAZIO' THEN coalesce(pr.tolerancia, (r->'tolerancia'->'valor')::numeric)
                                                            ELSE pr.tolerancia END,
      CASE r->'dias_shelf'->>'modo'      WHEN 'SEMPRE' THEN (r->'dias_shelf'->'valor')::numeric::int
                                                            WHEN 'SE_VAZIO' THEN coalesce(pr.dias_shelf, (r->'dias_shelf'->'valor')::numeric::int)
                                                            ELSE pr.dias_shelf END,
      CASE r->'shelf_entrada'->>'modo'   WHEN 'SEMPRE' THEN (r->'shelf_entrada'->'valor')::numeric
                                                            WHEN 'SE_VAZIO' THEN coalesce(pr.shelf_entrada, (r->'shelf_entrada'->'valor')::numeric)
                                                            ELSE pr.shelf_entrada END,
      CASE r->'shelf_devolucao'->>'modo' WHEN 'SEMPRE' THEN (r->'shelf_devolucao'->'valor')::numeric
                                                            WHEN 'SE_VAZIO' THEN coalesce(pr.shelf_devolucao, (r->'shelf_devolucao'->'valor')::numeric)
                                                            ELSE pr.shelf_devolucao END,
      CASE r->'lastro'->>'modo'          WHEN 'SEMPRE' THEN (r->'lastro'->'valor')::numeric::int
                                                            WHEN 'SE_VAZIO' THEN coalesce(pr.lastro, (r->'lastro'->'valor')::numeric::int)
                                                            ELSE pr.lastro END,
      CASE r->'camada'->>'modo'          WHEN 'SEMPRE' THEN (r->'camada'->'valor')::numeric::int
                                                            WHEN 'SE_VAZIO' THEN coalesce(pr.camada, (r->'camada'->'valor')::numeric::int)
                                                            ELSE pr.camada END,
      CASE r->'fator_caixa'->>'modo'     WHEN 'SEMPRE' THEN (r->'fator_caixa'->'valor')::numeric::int
                                                            WHEN 'SE_VAZIO' THEN coalesce(pr.fator_caixa, (r->'fator_caixa'->'valor')::numeric::int)
                                                            ELSE pr.fator_caixa END,
      COALESCE(p_parceiro_id, pr.parceiro_id),
      COALESCE(p_grupo_id, pr.grupo_id),
      COALESCE(NULLIF(p_peso_bruto, 0), pr.peso_bruto),
      COALESCE(NULLIF(p_peso_liquido, 0), pr.peso_liquido),
      COALESCE(NULLIF(p_url_imagem, ''), pr.url_imagem)
      )
  RETURNING pr.id INTO v_id;

  -- v4: nada mudou -> devolve o produto existente sem regravar
  IF v_id IS NULL THEN
    SELECT pr.id INTO v_id
    FROM public.produto pr
    WHERE pr.tenant_id  = p_tenant_id
      AND pr.empresa_id = p_empresa_id
      AND pr.codigo_erp = p_codigo_erp
    LIMIT 1;
    IF v_id IS NOT NULL THEN
      RETURN QUERY SELECT v_id, FALSE;
      RETURN;
    END IF;
  END IF;

  IF v_id IS NULL THEN
    INSERT INTO public.produto (
      tenant_id, empresa_id, sku, descricao, referencia, marca,
      preco_custo, peso_variavel, ativo, codigo_erp,
      tipo_controle, tipo_separacao, usa_picking, varios_pickings,
      parceiro_id, grupo_id, peso_bruto, peso_liquido, url_imagem,
      tolerancia, dias_shelf, shelf_entrada, shelf_devolucao, lastro, camada, fator_caixa
    ) VALUES (
      p_tenant_id, p_empresa_id, p_sku, p_descricao, p_referencia, p_marca,
      p_preco_custo,
      coalesce(CASE WHEN r->'peso_variavel'->>'modo' = 'SOMENTE_CRIACAO' THEN (r->'peso_variavel'->'valor')::boolean   END, v_pv, false),
      p_ativo, p_codigo_erp,
      coalesce(CASE WHEN r->'tipo_controle'->>'modo' = 'SOMENTE_CRIACAO' THEN r->'tipo_controle'->'valor'  #>> '{}' END, v_tc, 'UNIDADE')::enum_tipo_controle,
      coalesce(CASE WHEN r->'tipo_separacao'->>'modo' = 'SOMENTE_CRIACAO' THEN r->'tipo_separacao'->'valor' #>> '{}' END, v_ts, 'FRACIONADO')::enum_tipo_separacao,
      coalesce(CASE WHEN r->'usa_picking'->>'modo' = 'SOMENTE_CRIACAO' THEN (r->'usa_picking'->'valor')::boolean     END, v_up, true),
      coalesce(CASE WHEN r->'varios_pickings'->>'modo' = 'SOMENTE_CRIACAO' THEN (r->'varios_pickings'->'valor')::boolean END, v_vp, false),
      p_parceiro_id, p_grupo_id,
      NULLIF(p_peso_bruto, 0), NULLIF(p_peso_liquido, 0), NULLIF(p_url_imagem, ''),
      (r->'tolerancia'->'valor')::numeric,
      (r->'dias_shelf'->'valor')::numeric::int,
      (r->'shelf_entrada'->'valor')::numeric,
      (r->'shelf_devolucao'->'valor')::numeric,
      (r->'lastro'->'valor')::numeric::int,
      (r->'camada'->'valor')::numeric::int,
      (r->'fator_caixa'->'valor')::numeric::int
    )
    RETURNING id INTO v_id;
    v_inseriu := TRUE;
  END IF;

  RETURN QUERY SELECT v_id, v_inseriu;
END;
$function$;

-- 7. integracao_upsert_embalagem v3 ----------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.integracao_upsert_embalagem(p_tenant_id uuid, p_empresa_id uuid, p_produto_id uuid, p_ean text, p_fator numeric, p_embalagem text, p_altura numeric, p_largura numeric, p_comprimento numeric, p_peso_bruto numeric, p_peso_liq numeric, p_ativo boolean, p_codigo_erp text)
 RETURNS uuid
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
-- v3 (2026-12-02): só regrava a embalagem quando algum valor muda (Fase 2, Etapa 2 do sync Omie).
-- v2 (2026-10-26): p_fator numeric (embalagem com fator fracionado). Fator <= 0 é recusado.
DECLARE v_id UUID;
BEGIN
  IF p_tenant_id IS NULL THEN
    RAISE EXCEPTION 'tenant_id obrigatório';
  END IF;
  IF p_fator IS NULL OR p_fator <= 0 THEN
    RAISE EXCEPTION 'fator da embalagem deve ser maior que zero (recebido: %)', p_fator;
  END IF;

  UPDATE public.produto_embalagem SET
    fator       = p_fator,
    embalagem   = p_embalagem,
    altura      = p_altura,
    largura     = p_largura,
    comprimento = p_comprimento,
    peso_bruto  = p_peso_bruto,
    peso_liquido = p_peso_liq,
    ativo       = p_ativo,
    codigo_erp  = p_codigo_erp
  WHERE tenant_id  = p_tenant_id
    AND empresa_id = p_empresa_id
    AND produto_id = p_produto_id
    AND ean        = p_ean
    -- v3: só grava se algum valor muda
    AND (fator, embalagem, altura, largura, comprimento, peso_bruto, peso_liquido, ativo, codigo_erp)
        IS DISTINCT FROM
        (p_fator, p_embalagem, p_altura, p_largura, p_comprimento, p_peso_bruto, p_peso_liq, p_ativo, p_codigo_erp)
  RETURNING id INTO v_id;

  -- v3: nada mudou -> devolve a embalagem existente sem regravar
  IF v_id IS NULL THEN
    SELECT id INTO v_id
    FROM public.produto_embalagem
    WHERE tenant_id  = p_tenant_id
      AND empresa_id = p_empresa_id
      AND produto_id = p_produto_id
      AND ean        = p_ean
    LIMIT 1;
  END IF;

  IF v_id IS NULL THEN
    INSERT INTO public.produto_embalagem (
      tenant_id, empresa_id, produto_id, ean, fator, embalagem,
      altura, largura, comprimento, peso_bruto, peso_liquido, ativo, codigo_erp
    ) VALUES (
      p_tenant_id, p_empresa_id, p_produto_id, p_ean, p_fator, p_embalagem,
      p_altura, p_largura, p_comprimento, p_peso_bruto, p_peso_liq, p_ativo, p_codigo_erp
    )
    RETURNING id INTO v_id;
  END IF;

  RETURN v_id;
END;
$function$;
