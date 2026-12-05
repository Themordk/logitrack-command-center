-- =====================================================================
-- Bateria QA · Movimento de Entrada › filtro "Parceiro" por nome (04/12/2026)
-- SÓ QA (pwynobnbftqcqygjtrdk). NÃO vai para produção.
--
-- Uso:  select qa.fn_teste_mov_entrada_filtro_parceiro();          -- tenant corelogitrack, login admin
--       select qa.fn_teste_mov_entrada_filtro_parceiro('<slug>', '<login>');
--
-- Arranjo (desfeito no fim): cria um fornecedor INVENTADO com acento, nome
-- fantasia e código ERP com "%"/"_" e o põe numa NF de um movimento do tenant
-- (de preferência a 2ª NF de um movimento com mais de uma). As chamadas rodam
-- como role authenticated com request.jwt.claims do usuário (nunca como
-- superusuário). Tudo é desfeito por RAISE 'QA_DESFAZER'.
-- =====================================================================
create schema if not exists qa;

create or replace function qa.fn_teste_mov_entrada_filtro_parceiro(
  p_slug  text default 'corelogitrack',
  p_login text default 'admin'
)
returns jsonb
language plpgsql
set search_path to 'public'
as $function$
declare
  v_casos    jsonb := '[]'::jsonb;
  v_falhas   int   := 0;
  v_tenant   uuid;
  v_auth     uuid;
  v_mov      record;
  v_doc      uuid;
  v_par      uuid;
  v_ids      uuid[];
  v_total    bigint;
  v_esperado bigint;
  v_ok       boolean;
  v_err      text;
begin
  select t.id into v_tenant from public.tenant t where t.slug = p_slug;
  select u.auth_user_id into v_auth from public.usuario u
   where u.tenant_id = v_tenant and u.login = p_login and u.auth_user_id is not null;
  if v_tenant is null or v_auth is null then
    return jsonb_build_object('ok', false, 'erro', 'tenant/usuário de teste não encontrado');
  end if;

  begin
    -- ── arranjo (como dono, sem contexto auth): movimento com mais NFs primeiro ──
    select me.id, me.numero_movimento, me.empresa_id,
           (select count(*) from public.movimento_entrada_documento d where d.movimento_entrada_id = me.id) as docs
      into v_mov
      from public.movimento_entrada me
     where me.tenant_id = v_tenant
       and exists (select 1 from public.movimento_entrada_documento d where d.movimento_entrada_id = me.id)
     order by 4 desc, me.numero_movimento desc limit 1;

    select d.documento_entrada_id into v_doc
      from public.movimento_entrada_documento d
     where d.movimento_entrada_id = v_mov.id
     order by d.created_at desc, d.id desc limit 1;

    insert into public.parceiro (tenant_id, empresa_id, cnpj, razaosocial, nome_fantasia, codigo_erp,
                                 endereco, bairro, cidade, estado, tipo_parceiro)
    values (v_tenant, v_mov.empresa_id, '00000000000191', 'Distribuição  Ação Fornecedor QA LTDA',
            'Fantasia Úmida QA', 'QA%_ERP-88', 'Rua QA', 'Centro', 'Fortaleza', 'CE', 'FORNECEDOR')
    returning id into v_par;

    update public.documento_entrada set parceiro_id = v_par where id = v_doc;

    -- ── sessão do usuário real ──
    execute 'set local role authenticated';
    perform set_config('request.jwt.claims',
      json_build_object('sub', v_auth::text, 'role', 'authenticated')::text, true);

    v_ok := public.get_current_tenant() = v_tenant;
    v_casos := v_casos || jsonb_build_object('caso', '0 · sessão do usuário resolve o tenant de teste', 'ok', v_ok);
    if not v_ok then v_falhas := v_falhas + 1; end if;

    -- 1 · termo vazio/espaços = sem filtro
    select max(l.total_registros) into v_total
      from public.listar_movimentos_entrada(v_tenant, p_empresa_id => v_mov.empresa_id, p_page_size => 500) l;
    select max(l.total_registros) into v_esperado
      from public.listar_movimentos_entrada(v_tenant, p_empresa_id => v_mov.empresa_id, p_page_size => 500, p_parceiro_nome => '   ') l;
    v_ok := v_total is not null and v_total = v_esperado;
    v_casos := v_casos || jsonb_build_object('caso', '1 · termo vazio/espaços = sem filtro', 'ok', v_ok, 'sem_filtro', v_total, 'espacos', v_esperado);
    if not v_ok then v_falhas := v_falhas + 1; end if;

    -- 2 · razão social parcial, minúsculas, sem acento e espaços diferentes
    select array_agg(l.id) into v_ids
      from public.listar_movimentos_entrada(v_tenant, p_empresa_id => v_mov.empresa_id, p_page_size => 500,
                                            p_parceiro_nome => '  distribuicao acao fornecedor ') l;
    v_ok := v_ids = array[v_mov.id];
    v_casos := v_casos || jsonb_build_object('caso', '2 · razão social contém (sem acento/caixa/espaços)', 'ok', v_ok, 'movimentos', cardinality(v_ids));
    if not v_ok then v_falhas := v_falhas + 1; end if;

    -- 3 · nome fantasia parcial com acento diferente
    select array_agg(l.id) into v_ids
      from public.listar_movimentos_entrada(v_tenant, p_empresa_id => v_mov.empresa_id, p_page_size => 500,
                                            p_parceiro_nome => 'UMIDA q') l;
    v_ok := v_mov.id = any(coalesce(v_ids, '{}'));
    v_casos := v_casos || jsonb_build_object('caso', '3 · nome fantasia contém', 'ok', v_ok);
    if not v_ok then v_falhas := v_falhas + 1; end if;

    -- 4 · código ERP exato acha; parte do código não acha
    select array_agg(l.id) into v_ids
      from public.listar_movimentos_entrada(v_tenant, p_empresa_id => v_mov.empresa_id, p_page_size => 500,
                                            p_parceiro_nome => 'QA%_ERP-88') l;
    v_ok := v_mov.id = any(coalesce(v_ids, '{}'));
    select count(*) into v_total
      from public.listar_movimentos_entrada(v_tenant, p_empresa_id => v_mov.empresa_id, p_page_size => 500,
                                            p_parceiro_nome => 'ERP-88') l;
    v_ok := v_ok and v_total = 0;
    v_casos := v_casos || jsonb_build_object('caso', '4 · código ERP igual acha, parte do código não', 'ok', v_ok, 'parcial', v_total);
    if not v_ok then v_falhas := v_falhas + 1; end if;

    -- 5 · "%" e "_" são literais (não viram curinga)
    select count(*) into v_esperado
      from public.movimento_entrada me
     where me.tenant_id = v_tenant and me.empresa_id = v_mov.empresa_id
       and exists (select 1 from public.movimento_entrada_documento m
                     join public.documento_entrada d on d.id = m.documento_entrada_id
                     join public.parceiro p on p.id = d.parceiro_id
                    where m.movimento_entrada_id = me.id
                      and (strpos(p.razaosocial, '%') > 0 or strpos(coalesce(p.nome_fantasia, ''), '%') > 0 or p.codigo_erp = '%'));
    select count(*) into v_total
      from public.listar_movimentos_entrada(v_tenant, p_empresa_id => v_mov.empresa_id, p_page_size => 500, p_parceiro_nome => '%') l;
    v_ok := v_total = v_esperado;
    v_casos := v_casos || jsonb_build_object('caso', '5 · "%" literal', 'ok', v_ok, 'obtido', v_total, 'esperado', v_esperado);
    if not v_ok then v_falhas := v_falhas + 1; end if;

    -- 6 · termo inexistente → lista vazia
    select count(*) into v_total
      from public.listar_movimentos_entrada(v_tenant, p_empresa_id => v_mov.empresa_id, p_page_size => 500,
                                            p_parceiro_nome => 'zzz fornecedor que nao existe qa') l;
    v_ok := v_total = 0;
    v_casos := v_casos || jsonb_build_object('caso', '6 · termo inexistente = vazio', 'ok', v_ok);
    if not v_ok then v_falhas := v_falhas + 1; end if;

    -- 7 · combina com nº do movimento e conta certo
    select count(*), max(l.total_registros) into v_total, v_esperado
      from public.listar_movimentos_entrada(v_tenant, p_empresa_id => v_mov.empresa_id, p_page_size => 500,
                                            p_numero_movimento => v_mov.numero_movimento, p_parceiro_nome => 'acao fornecedor') l;
    v_ok := v_total = 1 and v_esperado = 1;
    v_casos := v_casos || jsonb_build_object('caso', '7 · combina com nº do movimento; total_registros = 1', 'ok', v_ok);
    if not v_ok then v_falhas := v_falhas + 1; end if;

    -- 8 · compatibilidade: frontend antigo (p_parceiro_codigo_erp) continua funcionando
    select array_agg(l.id) into v_ids
      from public.listar_movimentos_entrada(v_tenant, p_empresa_id => v_mov.empresa_id, p_page_size => 500,
                                            p_parceiro_codigo_erp => 'QA%_ERP-88') l;
    v_ok := v_mov.id = any(coalesce(v_ids, '{}'));
    v_casos := v_casos || jsonb_build_object('caso', '8 · p_parceiro_codigo_erp (obsoleto) ainda filtra', 'ok', v_ok);
    if not v_ok then v_falhas := v_falhas + 1; end if;

    -- 9 · isolamento: outro tenant é recusado
    begin
      perform 1 from public.listar_movimentos_entrada(
        (select t.id from public.tenant t where t.id <> v_tenant limit 1),
        p_parceiro_nome => 'a');
      v_ok := false; v_err := 'não recusou';
    exception when others then
      if sqlerrm = 'QA_DESFAZER' then raise; end if;
      v_ok := true; v_err := sqlerrm;
    end;
    v_casos := v_casos || jsonb_build_object('caso', '9 · outro tenant é recusado', 'ok', v_ok, 'erro', v_err);
    if not v_ok then v_falhas := v_falhas + 1; end if;

    -- 10 · anon não executa
    v_ok := not has_function_privilege('anon',
      'public.listar_movimentos_entrada(uuid,uuid,text,date,date,numeric,text,uuid,text,uuid,text,integer,integer,text,text)', 'execute');
    v_casos := v_casos || jsonb_build_object('caso', '10 · anon sem EXECUTE', 'ok', v_ok);
    if not v_ok then v_falhas := v_falhas + 1; end if;

    raise exception 'QA_DESFAZER';
  exception when others then
    if sqlerrm <> 'QA_DESFAZER' then
      v_casos := v_casos || jsonb_build_object('caso', 'erro inesperado', 'ok', false, 'erro', sqlerrm);
      v_falhas := v_falhas + 1;
    end if;
  end;
  return jsonb_build_object('ok', v_falhas = 0, 'falhas', v_falhas, 'movimento', v_mov.numero_movimento, 'nfs', v_mov.docs, 'casos', v_casos);
end;
$function$;

revoke all on function qa.fn_teste_mov_entrada_filtro_parceiro(text, text) from public, anon, authenticated;
