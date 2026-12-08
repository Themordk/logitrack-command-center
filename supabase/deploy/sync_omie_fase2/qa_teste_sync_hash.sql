-- qa_teste_sync_hash — bateria da Fase 2, Etapa 2 (pular o que não mudou).
-- Roda só no QA (pwynobnbftqcqygjtrdk). Nunca em produção. Desfaz tudo no fim (QA_DESFAZER).
--
-- Cobre:
--   * integracao_upsert_produto v4 x v3 (cópia _bkp_20261202): mesmo resultado final em atualização sem mudança,
--     com mudança, inserção, religação de SKU e regras de produto (SEMPRE / SE_VAZIO / SOMENTE_CRIACAO);
--     sem mudança a v4 não grava a linha (xmin igual).
--   * integracao_upsert_embalagem v3 x v2: idem.
--   * integracao_sync_hash_buscar / _gravar: grava só mapeamento existente com o mesmo id_interno, só quando a
--     marca muda ou passou o prazo de revalidação.
--   * integracao_sync_digest: muda com o que o sync grava e não muda com status da operação.
--   * Permissões: só service_role; cópias fechadas.
--
-- Uso: select qa.fn_teste_sync_hash();

create schema if not exists qa;

-- Chama a gravação de produto (v3 ou v4) e devolve o resultado, desfazendo a gravação.
create or replace function qa._sync_hash_prod_chamar(p_bkp boolean, p jsonb)
returns jsonb
language plpgsql
set search_path to 'public', 'integracao'
as $f$
declare
  v_res   jsonb;
  v_id    uuid;
  v_ins   boolean;
  v_alvo  uuid;
  v_xa    text;
  v_xd    text;
begin
  begin
    select x.id, x.xmin::text into v_alvo, v_xa
      from public.produto x
     where x.tenant_id = (p->>'t')::uuid and x.empresa_id = (p->>'e')::uuid and x.codigo_erp = p->>'codigo_erp'
     limit 1;
    if p_bkp then
      select u.produto_id, u.inserido into v_id, v_ins
        from public.integracao_upsert_produto_bkp_20261202(
          (p->>'t')::uuid, (p->>'e')::uuid, p->>'sku', p->>'descricao', p->>'referencia', p->>'marca',
          (p->>'preco_custo')::numeric, (p->>'peso_variavel')::boolean, (p->>'ativo')::boolean, p->>'codigo_erp',
          p->>'tipo_controle', p->>'tipo_separacao', (p->>'usa_picking')::boolean, (p->>'varios_pickings')::boolean,
          (p->>'parceiro_id')::uuid, (p->>'grupo_id')::uuid, (p->>'peso_bruto')::numeric, (p->>'peso_liquido')::numeric,
          p->>'url_imagem') u;
    else
      select u.produto_id, u.inserido into v_id, v_ins
        from public.integracao_upsert_produto(
          (p->>'t')::uuid, (p->>'e')::uuid, p->>'sku', p->>'descricao', p->>'referencia', p->>'marca',
          (p->>'preco_custo')::numeric, (p->>'peso_variavel')::boolean, (p->>'ativo')::boolean, p->>'codigo_erp',
          p->>'tipo_controle', p->>'tipo_separacao', (p->>'usa_picking')::boolean, (p->>'varios_pickings')::boolean,
          (p->>'parceiro_id')::uuid, (p->>'grupo_id')::uuid, (p->>'peso_bruto')::numeric, (p->>'peso_liquido')::numeric,
          p->>'url_imagem') u;
    end if;
    select x.xmin::text into v_xd from public.produto x where x.id = v_alvo;
    v_res := jsonb_build_object(
      'id', v_id, 'inserido', v_ins,
      'gravou', v_alvo is not null and v_xa is distinct from v_xd,
      'snap', (select to_jsonb(x) - array['id', 'updated_at', 'updated_by', 'created_at', 'created_by']
                 from public.produto x where x.id = v_id),
      'relink', (select count(*) from public.produto x
                  where x.tenant_id = (p->>'t')::uuid and x.empresa_id = (p->>'e')::uuid
                    and x.codigo_erp = p->>'codigo_erp'));
    raise exception 'QA_SUB';
  exception when others then
    if sqlerrm <> 'QA_SUB' then
      v_res := jsonb_build_object('erro', sqlerrm);
    end if;
  end;
  return v_res;
end;
$f$;

-- Chama a gravação de embalagem (v2 ou v3) e devolve o resultado, desfazendo a gravação.
create or replace function qa._sync_hash_emb_chamar(p_bkp boolean, p jsonb)
returns jsonb
language plpgsql
set search_path to 'public', 'integracao'
as $f$
declare
  v_res  jsonb;
  v_id   uuid;
  v_alvo uuid;
  v_xa   text;
  v_xd   text;
begin
  begin
    select x.id, x.xmin::text into v_alvo, v_xa
      from public.produto_embalagem x
     where x.tenant_id = (p->>'t')::uuid and x.empresa_id = (p->>'e')::uuid
       and x.produto_id = (p->>'produto_id')::uuid and x.ean = p->>'ean'
     limit 1;
    if p_bkp then
      v_id := public.integracao_upsert_embalagem_bkp_20261202(
        (p->>'t')::uuid, (p->>'e')::uuid, (p->>'produto_id')::uuid, p->>'ean', (p->>'fator')::numeric, p->>'embalagem',
        (p->>'altura')::numeric, (p->>'largura')::numeric, (p->>'comprimento')::numeric, (p->>'peso_bruto')::numeric,
        (p->>'peso_liquido')::numeric, (p->>'ativo')::boolean, p->>'codigo_erp');
    else
      v_id := public.integracao_upsert_embalagem(
        (p->>'t')::uuid, (p->>'e')::uuid, (p->>'produto_id')::uuid, p->>'ean', (p->>'fator')::numeric, p->>'embalagem',
        (p->>'altura')::numeric, (p->>'largura')::numeric, (p->>'comprimento')::numeric, (p->>'peso_bruto')::numeric,
        (p->>'peso_liquido')::numeric, (p->>'ativo')::boolean, p->>'codigo_erp');
    end if;
    select x.xmin::text into v_xd from public.produto_embalagem x where x.id = v_alvo;
    v_res := jsonb_build_object(
      'id', v_id,
      'gravou', v_alvo is not null and v_xa is distinct from v_xd,
      'snap', (select jsonb_agg(to_jsonb(x) - array['id', 'created_at', 'created_by', 'm3'] order by x.ean, x.id)
                 from public.produto_embalagem x
                where x.tenant_id = (p->>'t')::uuid and x.produto_id = (p->>'produto_id')::uuid));
    raise exception 'QA_SUB';
  exception when others then
    if sqlerrm <> 'QA_SUB' then
      v_res := jsonb_build_object('erro', sqlerrm);
    end if;
  end;
  return v_res;
end;
$f$;

create or replace function qa.fn_teste_sync_hash()
returns jsonb
language plpgsql
set search_path to 'public', 'integracao'
as $function$
declare
  v_casos  jsonb := '[]'::jsonb;
  v_falhas int := 0;
  v_ok     boolean;
  r        record;
  p        jsonb;
  a        jsonb;
  b        jsonb;
  v_n      int;
  v_dif    int;
  v_sem    int;
  v_exemplo jsonb;
  v_t      uuid;
  v_e      uuid;
  m        record;
  v_k      int;
  v_h      record;
  v_d1     text;
  v_d2     text;
  v_doc    uuid;
  v_item   uuid;
begin
  begin
    ------------------------------------------------------------------ produto: v4 x v3 (sem regras)
    v_n := 0; v_dif := 0; v_sem := 0; v_exemplo := null;
    for r in
      select x.* from public.produto x
       where x.codigo_erp is not null
         and not exists (select 1 from integracao.produto_regra_padrao g where g.tenant_id = x.tenant_id and g.empresa_id = x.empresa_id)
       order by x.id limit 40
    loop
      p := jsonb_build_object('t', r.tenant_id, 'e', r.empresa_id, 'sku', r.sku, 'descricao', r.descricao,
             'referencia', r.referencia, 'marca', r.marca, 'preco_custo', r.preco_custo, 'peso_variavel', r.peso_variavel,
             'ativo', r.ativo, 'codigo_erp', r.codigo_erp, 'tipo_controle', r.tipo_controle::text,
             'tipo_separacao', r.tipo_separacao::text, 'usa_picking', r.usa_picking, 'varios_pickings', r.varios_pickings,
             'parceiro_id', r.parceiro_id, 'grupo_id', r.grupo_id, 'peso_bruto', r.peso_bruto,
             'peso_liquido', r.peso_liquido, 'url_imagem', r.url_imagem);
      -- (a) sem mudança
      a := qa._sync_hash_prod_chamar(true, p);  b := qa._sync_hash_prod_chamar(false, p);
      v_n := v_n + 1;
      if (a - 'gravou') is distinct from (b - 'gravou') then v_dif := v_dif + 1; v_exemplo := coalesce(v_exemplo, jsonb_build_object('a', a, 'b', b)); end if;
      if not coalesce((b->>'gravou')::boolean, true) then v_sem := v_sem + 1; end if;
      -- (b) com mudança
      p := p || jsonb_build_object('descricao', coalesce(r.descricao, '') || ' QA', 'peso_bruto', coalesce(r.peso_bruto, 0) + 1.5,
                                   'marca', 'QA marca');
      a := qa._sync_hash_prod_chamar(true, p);  b := qa._sync_hash_prod_chamar(false, p);
      v_n := v_n + 1;
      if a is distinct from b then v_dif := v_dif + 1; v_exemplo := coalesce(v_exemplo, jsonb_build_object('a', a, 'b', b)); end if;
      -- (c) campos que preservam o valor atual (nulos/vazios) e ativo invertido
      p := p || jsonb_build_object('ativo', not r.ativo, 'parceiro_id', null, 'grupo_id', null, 'peso_bruto', 0,
                                   'url_imagem', '', 'tipo_controle', null, 'usa_picking', null);
      a := qa._sync_hash_prod_chamar(true, p);  b := qa._sync_hash_prod_chamar(false, p);
      v_n := v_n + 1;
      if a is distinct from b then v_dif := v_dif + 1; v_exemplo := coalesce(v_exemplo, jsonb_build_object('a', a, 'b', b)); end if;
    end loop;
    v_ok := v_n = 120 and v_dif = 0 and v_sem = 40;
    v_casos := v_casos || jsonb_build_object('caso', '1 · produto v4 = v3 (40 produtos × 3 variações); sem mudança não grava',
               'ok', v_ok, 'chamadas', v_n, 'diferentes', v_dif, 'sem_gravacao', v_sem, 'exemplo', v_exemplo);
    if not v_ok then v_falhas := v_falhas + 1; end if;

    ------------------------------------------------------------------ produto: inserção e religação de SKU
    select x.* into r from public.produto x where x.codigo_erp is not null and x.referencia is not null order by x.id limit 1;
    p := jsonb_build_object('t', r.tenant_id, 'e', r.empresa_id, 'sku', 'QA-SKU-NOVO-1', 'descricao', 'Produto QA novo',
           'referencia', 'QA-SKU-NOVO-1', 'marca', null, 'preco_custo', 10, 'peso_variavel', false, 'ativo', true,
           'codigo_erp', 'QA-COD-NOVO-1', 'tipo_controle', 'UNIDADE', 'tipo_separacao', 'FRACIONADO', 'usa_picking', true,
           'varios_pickings', false, 'parceiro_id', r.parceiro_id, 'grupo_id', null, 'peso_bruto', 2, 'peso_liquido', 1.8,
           'url_imagem', null);
    a := qa._sync_hash_prod_chamar(true, p);  b := qa._sync_hash_prod_chamar(false, p);
    v_ok := (a->>'inserido')::boolean and (b->>'inserido')::boolean and (a - 'id') = (b - 'id');
    -- religação: mesmo SKU/referência com código ERP novo
    p := p || jsonb_build_object('sku', r.sku, 'referencia', r.referencia, 'descricao', r.descricao, 'codigo_erp', 'QA-COD-RELINK-1');
    a := qa._sync_hash_prod_chamar(true, p);  b := qa._sync_hash_prod_chamar(false, p);
    v_ok := v_ok and a = b and a->>'id' = r.id::text and not (a->>'inserido')::boolean;
    v_casos := v_casos || jsonb_build_object('caso', '2 · produto v4 = v3 na inserção e na religação de SKU', 'ok', v_ok, 'a', a, 'b', b);
    if not v_ok then v_falhas := v_falhas + 1; end if;

    ------------------------------------------------------------------ produto: com regras de preenchimento
    select x.tenant_id, x.empresa_id into v_t, v_e from public.produto x where x.codigo_erp is not null order by x.id limit 1;
    insert into integracao.produto_regra_padrao (tenant_id, empresa_id, campo, valor, modo) values
      (v_t, v_e, 'tolerancia',    '5'::jsonb,        'SEMPRE'),
      (v_t, v_e, 'dias_shelf',    '30'::jsonb,       'SE_VAZIO'),
      (v_t, v_e, 'tipo_controle', '"LOTE"'::jsonb,   'SOMENTE_CRIACAO'),
      (v_t, v_e, 'fator_caixa',   '12'::jsonb,       'SEMPRE'),
      (v_t, v_e, 'usa_picking',   'false'::jsonb,    'SEMPRE');
    v_n := 0; v_dif := 0; v_exemplo := null;
    for r in
      select x.* from public.produto x where x.tenant_id = v_t and x.empresa_id = v_e and x.codigo_erp is not null
       order by x.id limit 15
    loop
      p := jsonb_build_object('t', r.tenant_id, 'e', r.empresa_id, 'sku', r.sku, 'descricao', r.descricao,
             'referencia', r.referencia, 'marca', r.marca, 'preco_custo', r.preco_custo, 'peso_variavel', r.peso_variavel,
             'ativo', r.ativo, 'codigo_erp', r.codigo_erp, 'tipo_controle', r.tipo_controle::text,
             'tipo_separacao', r.tipo_separacao::text, 'usa_picking', r.usa_picking, 'varios_pickings', r.varios_pickings,
             'parceiro_id', r.parceiro_id, 'grupo_id', r.grupo_id, 'peso_bruto', r.peso_bruto,
             'peso_liquido', r.peso_liquido, 'url_imagem', r.url_imagem);
      a := qa._sync_hash_prod_chamar(true, p);  b := qa._sync_hash_prod_chamar(false, p);
      v_n := v_n + 1;
      if (a - 'gravou') is distinct from (b - 'gravou') then v_dif := v_dif + 1; v_exemplo := coalesce(v_exemplo, jsonb_build_object('a', a, 'b', b)); end if;
      p := p || jsonb_build_object('descricao', coalesce(r.descricao, '') || ' QA', 'tipo_controle', 'UNIDADE');
      a := qa._sync_hash_prod_chamar(true, p);  b := qa._sync_hash_prod_chamar(false, p);
      v_n := v_n + 1;
      if a is distinct from b then v_dif := v_dif + 1; v_exemplo := coalesce(v_exemplo, jsonb_build_object('a', a, 'b', b)); end if;
    end loop;
    -- com regra SEMPRE diferente do valor atual, a v4 tem de gravar
    select x.* into r from public.produto x where x.tenant_id = v_t and x.empresa_id = v_e and x.codigo_erp is not null
       and x.fator_caixa is distinct from 12 order by x.id limit 1;
    if found then
      p := jsonb_build_object('t', r.tenant_id, 'e', r.empresa_id, 'sku', r.sku, 'descricao', r.descricao,
             'referencia', r.referencia, 'marca', r.marca, 'preco_custo', r.preco_custo, 'peso_variavel', r.peso_variavel,
             'ativo', r.ativo, 'codigo_erp', r.codigo_erp, 'tipo_controle', r.tipo_controle::text,
             'tipo_separacao', r.tipo_separacao::text, 'usa_picking', r.usa_picking, 'varios_pickings', r.varios_pickings,
             'parceiro_id', r.parceiro_id, 'grupo_id', r.grupo_id, 'peso_bruto', r.peso_bruto,
             'peso_liquido', r.peso_liquido, 'url_imagem', r.url_imagem);
      b := qa._sync_hash_prod_chamar(false, p);
      v_ok := (b->>'gravou')::boolean and (b->'snap'->>'fator_caixa')::int = 12;
    else
      v_ok := true;
    end if;
    v_ok := v_ok and v_n = 30 and v_dif = 0;
    v_casos := v_casos || jsonb_build_object('caso', '3 · produto v4 = v3 com regras SEMPRE/SE_VAZIO/SOMENTE_CRIACAO; regra nova é aplicada',
               'ok', v_ok, 'chamadas', v_n, 'diferentes', v_dif, 'exemplo', v_exemplo);
    if not v_ok then v_falhas := v_falhas + 1; end if;
    delete from integracao.produto_regra_padrao where tenant_id = v_t and empresa_id = v_e;

    ------------------------------------------------------------------ embalagem: v3 x v2
    v_n := 0; v_dif := 0; v_sem := 0; v_exemplo := null;
    for r in
      select x.* from public.produto_embalagem x where x.ean is not null and x.fator > 0 order by x.id limit 40
    loop
      p := jsonb_build_object('t', r.tenant_id, 'e', r.empresa_id, 'produto_id', r.produto_id, 'ean', r.ean,
             'fator', r.fator, 'embalagem', r.embalagem, 'altura', r.altura, 'largura', r.largura,
             'comprimento', r.comprimento, 'peso_bruto', r.peso_bruto, 'peso_liquido', r.peso_liquido,
             'ativo', r.ativo, 'codigo_erp', r.codigo_erp);
      a := qa._sync_hash_emb_chamar(true, p);  b := qa._sync_hash_emb_chamar(false, p);
      v_n := v_n + 1;
      if (a - 'gravou') is distinct from (b - 'gravou') then v_dif := v_dif + 1; v_exemplo := coalesce(v_exemplo, jsonb_build_object('a', a, 'b', b)); end if;
      if not coalesce((b->>'gravou')::boolean, true) then v_sem := v_sem + 1; end if;
      p := p || jsonb_build_object('altura', coalesce(r.altura, 0) + 1, 'ativo', not r.ativo);
      a := qa._sync_hash_emb_chamar(true, p);  b := qa._sync_hash_emb_chamar(false, p);
      v_n := v_n + 1;
      if (a - 'id') is distinct from (b - 'id') or a->>'id' is distinct from b->>'id' then v_dif := v_dif + 1; v_exemplo := coalesce(v_exemplo, jsonb_build_object('a', a, 'b', b)); end if;
      p := p || jsonb_build_object('ean', 'QA' || r.ean);
      a := qa._sync_hash_emb_chamar(true, p);  b := qa._sync_hash_emb_chamar(false, p);
      v_n := v_n + 1;
      if a->'snap' is distinct from b->'snap' then v_dif := v_dif + 1; v_exemplo := coalesce(v_exemplo, jsonb_build_object('a', a, 'b', b)); end if;
    end loop;
    v_ok := v_n = 120 and v_dif = 0 and v_sem = 40;
    v_casos := v_casos || jsonb_build_object('caso', '4 · embalagem v3 = v2 (40 embalagens × 3 variações); sem mudança não grava',
               'ok', v_ok, 'chamadas', v_n, 'diferentes', v_dif, 'sem_gravacao', v_sem, 'exemplo', v_exemplo);
    if not v_ok then v_falhas := v_falhas + 1; end if;

    ------------------------------------------------------------------ marcas: gravar e buscar
    select mm.* into m from integracao.id_map mm where mm.entidade = 'produto' order by mm.id limit 1;
    update integracao.id_map set hash_conteudo = null, hash_em = null where id = m.id;
    v_k := public.integracao_sync_hash_gravar(m.tenant_id, m.empresa_id, m.erp_provedor_id, m.entidade,
             jsonb_build_array(jsonb_build_object('id_externo', m.id_externo, 'id_interno', m.id_interno, 'hash', 'h1')), 60);
    select * into v_h from public.integracao_sync_hash_buscar(m.tenant_id, m.empresa_id, m.erp_provedor_id, m.entidade, array[m.id_externo, 'nao-existe']);
    v_ok := v_k = 1 and v_h.hash_conteudo = 'h1' and v_h.hash_em = now() and v_h.id_interno = m.id_interno
            and (select count(*) from public.integracao_sync_hash_buscar(m.tenant_id, m.empresa_id, m.erp_provedor_id, m.entidade, array[m.id_externo, 'nao-existe'])) = 1;
    -- mesma marca e ainda no prazo: não regrava
    v_k := public.integracao_sync_hash_gravar(m.tenant_id, m.empresa_id, m.erp_provedor_id, m.entidade,
             jsonb_build_array(jsonb_build_object('id_externo', m.id_externo, 'id_interno', m.id_interno, 'hash', 'h1')), 60);
    v_ok := v_ok and v_k = 0;
    -- marca diferente: grava
    v_k := public.integracao_sync_hash_gravar(m.tenant_id, m.empresa_id, m.erp_provedor_id, m.entidade,
             jsonb_build_array(jsonb_build_object('id_externo', m.id_externo, 'id_interno', m.id_interno, 'hash', 'h2')), 60);
    v_ok := v_ok and v_k = 1 and (select hash_conteudo from integracao.id_map where id = m.id) = 'h2';
    -- passou o prazo de revalidação: regrava a mesma marca
    update integracao.id_map set hash_em = now() - interval '61 minutes' where id = m.id;
    v_k := public.integracao_sync_hash_gravar(m.tenant_id, m.empresa_id, m.erp_provedor_id, m.entidade,
             jsonb_build_array(jsonb_build_object('id_externo', m.id_externo, 'id_interno', m.id_interno, 'hash', 'h2')), 60);
    v_ok := v_ok and v_k = 1 and (select hash_em from integracao.id_map where id = m.id) = now();
    -- id_interno diferente do mapeamento: não grava
    v_k := public.integracao_sync_hash_gravar(m.tenant_id, m.empresa_id, m.erp_provedor_id, m.entidade,
             jsonb_build_array(jsonb_build_object('id_externo', m.id_externo, 'id_interno', gen_random_uuid(), 'hash', 'h3')), 60);
    v_ok := v_ok and v_k = 0 and (select hash_conteudo from integracao.id_map where id = m.id) = 'h2';
    -- sem mapeamento: não cria
    v_k := public.integracao_sync_hash_gravar(m.tenant_id, m.empresa_id, m.erp_provedor_id, m.entidade,
             jsonb_build_array(jsonb_build_object('id_externo', 'QA-SEM-MAPA', 'id_interno', gen_random_uuid(), 'hash', 'h4')), 60);
    v_ok := v_ok and v_k = 0 and not exists (select 1 from integracao.id_map where id_externo = 'QA-SEM-MAPA');
    -- entrada vazia ou inválida
    v_ok := v_ok and public.integracao_sync_hash_gravar(m.tenant_id, m.empresa_id, m.erp_provedor_id, m.entidade, null, 60) = 0
                 and public.integracao_sync_hash_gravar(m.tenant_id, m.empresa_id, m.erp_provedor_id, m.entidade, '{}'::jsonb, 60) = 0
                 and public.integracao_sync_hash_gravar(m.tenant_id, m.empresa_id, m.erp_provedor_id, m.entidade, '[]'::jsonb, 60) = 0;
    -- outro tenant não enxerga a marca
    v_ok := v_ok and not exists (select 1 from public.integracao_sync_hash_buscar(gen_random_uuid(), m.empresa_id, m.erp_provedor_id, m.entidade, array[m.id_externo]));
    v_casos := v_casos || jsonb_build_object('caso', '5 · marcas: grava só mapeamento existente, só quando muda ou vence; busca por página', 'ok', v_ok);
    if not v_ok then v_falhas := v_falhas + 1; end if;

    ------------------------------------------------------------------ retrato (modo sombra)
    select d.id, d.tenant_id into v_doc, v_t from public.documento_saida d
     where exists (select 1 from public.documento_saida_item i where i.documento_saida_id = d.id) order by d.id limit 1;
    select i.id into v_item from public.documento_saida_item i where i.documento_saida_id = v_doc order by i.id limit 1;
    select g.marca into v_d1 from public.integracao_sync_digest(v_t, 'documento_saida', array[v_doc]) g;
    select g.marca into v_d2 from public.integracao_sync_digest(v_t, 'documento_saida', array[v_doc]) g;
    v_ok := v_d1 is not null and v_d1 = v_d2;
    update public.documento_saida set status = status where id = v_doc;  -- operação (sem mudança de campo do sync)
    update public.documento_saida set sincronizado_em = now() where id = v_doc;
    select g.marca into v_d2 from public.integracao_sync_digest(v_t, 'documento_saida', array[v_doc]) g;
    v_ok := v_ok and v_d1 = v_d2;
    update public.documento_saida_item set quantidade = quantidade + 1 where id = v_item;
    select g.marca into v_d2 from public.integracao_sync_digest(v_t, 'documento_saida', array[v_doc]) g;
    v_ok := v_ok and v_d1 <> v_d2;
    -- outro tenant não vê o documento
    v_ok := v_ok and not exists (select 1 from public.integracao_sync_digest(gen_random_uuid(), 'documento_saida', array[v_doc]));
    -- parceiro e produto
    select x.id, x.tenant_id into v_doc, v_t from public.parceiro x order by x.id limit 1;
    select g.marca into v_d1 from public.integracao_sync_digest(v_t, 'parceiro', array[v_doc]) g;
    update public.parceiro set razaosocial = razaosocial || ' QA' where id = v_doc;
    select g.marca into v_d2 from public.integracao_sync_digest(v_t, 'parceiro', array[v_doc]) g;
    v_ok := v_ok and v_d1 is not null and v_d1 <> v_d2;
    select x.produto_id, x.tenant_id, x.id into v_doc, v_t, v_item from public.produto_embalagem x order by x.id limit 1;
    select g.marca into v_d1 from public.integracao_sync_digest(v_t, 'produto', array[v_doc]) g;
    update public.produto_embalagem set altura = coalesce(altura, 0) + 1 where id = v_item;
    select g.marca into v_d2 from public.integracao_sync_digest(v_t, 'produto', array[v_doc]) g;
    v_ok := v_ok and v_d1 is not null and v_d1 <> v_d2;
    -- entidade sem retrato recusa
    begin
      perform public.integracao_sync_digest(v_t, 'qualquer', array[v_doc]);
      v_ok := false;
    exception when others then
      v_ok := v_ok and sqlerrm like '%entidade sem retrato%';
    end;
    v_casos := v_casos || jsonb_build_object('caso', '6 · retrato: muda com o que o sync grava, não muda com a operação', 'ok', v_ok);
    if not v_ok then v_falhas := v_falhas + 1; end if;

    ------------------------------------------------------------------ permissões
    v_ok := not has_function_privilege('authenticated', 'public.integracao_sync_hash_buscar(uuid,uuid,text,text,text[])', 'EXECUTE')
        and not has_function_privilege('anon', 'public.integracao_sync_hash_buscar(uuid,uuid,text,text,text[])', 'EXECUTE')
        and not has_function_privilege('authenticated', 'public.integracao_sync_hash_gravar(uuid,uuid,text,text,jsonb,integer)', 'EXECUTE')
        and not has_function_privilege('authenticated', 'public.integracao_sync_digest(uuid,text,uuid[])', 'EXECUTE')
        and has_function_privilege('service_role', 'public.integracao_sync_hash_buscar(uuid,uuid,text,text,text[])', 'EXECUTE')
        and has_function_privilege('service_role', 'public.integracao_sync_hash_gravar(uuid,uuid,text,text,jsonb,integer)', 'EXECUTE')
        and has_function_privilege('service_role', 'public.integracao_sync_digest(uuid,text,uuid[])', 'EXECUTE')
        and not has_function_privilege('service_role', 'public.integracao_upsert_produto_bkp_20261202(uuid,uuid,text,text,text,text,numeric,boolean,boolean,text,text,text,boolean,boolean,uuid,uuid,numeric,numeric,text)', 'EXECUTE')
        and not has_function_privilege('service_role', 'public.integracao_upsert_embalagem_bkp_20261202(uuid,uuid,uuid,text,numeric,text,numeric,numeric,numeric,numeric,numeric,boolean,text)', 'EXECUTE');
    v_casos := v_casos || jsonb_build_object('caso', '7 · permissões: só service_role; cópias fechadas', 'ok', v_ok);
    if not v_ok then v_falhas := v_falhas + 1; end if;

    raise exception 'QA_DESFAZER';
  exception when others then
    if sqlerrm <> 'QA_DESFAZER' then
      v_casos := v_casos || jsonb_build_object('caso', 'erro inesperado', 'ok', false, 'erro', sqlerrm);
      v_falhas := v_falhas + 1;
    end if;
  end;
  return jsonb_build_object('ok', v_falhas = 0, 'falhas', v_falhas, 'casos', v_casos);
end;
$function$;

revoke all on function qa.fn_teste_sync_hash() from public, anon, authenticated;
revoke all on function qa._sync_hash_prod_chamar(boolean, jsonb) from public, anon, authenticated;
revoke all on function qa._sync_hash_emb_chamar(boolean, jsonb) from public, anon, authenticated;
