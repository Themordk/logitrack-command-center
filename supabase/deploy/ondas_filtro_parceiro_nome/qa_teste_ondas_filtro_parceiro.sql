-- =====================================================================
-- Bateria QA · Ondas de Carregamento › filtro "Parceiro" por nome (03/12/2026)
-- SÓ QA (pwynobnbftqcqygjtrdk). NÃO vai para produção.
--
-- Uso:  select qa.fn_teste_ondas_filtro_parceiro();            -- tenant corelogitrack, login admin
--       select qa.fn_teste_ondas_filtro_parceiro('<slug>', '<login>');
--
-- Arranjo (desfeito no fim): cria um parceiro INVENTADO com acento, nome
-- fantasia e código ERP com "%"/"_", e o liga como 2º pedido de uma onda do
-- tenant (o 1º cliente da onda continua outro). As chamadas à RPC da tela
-- rodam como role authenticated com request.jwt.claims do usuário (nunca como
-- superusuário). Tudo é desfeito por RAISE 'QA_DESFAZER'.
-- =====================================================================
create schema if not exists qa;

create or replace function qa.fn_teste_ondas_filtro_parceiro(
  p_slug  text default 'corelogitrack',
  p_login text default 'admin'
)
returns jsonb
language plpgsql
set search_path to 'public'
as $function$
declare
  v_casos   jsonb := '[]'::jsonb;
  v_falhas  int   := 0;
  v_tenant  uuid;
  v_auth    uuid;
  v_onda    record;     -- onda que recebe o 2º pedido
  v_doc     record;     -- pedido de OUTRA onda, ligado como 2º pedido
  v_par     uuid;
  v_ids     uuid[];
  v_total   bigint;
  v_nome1   text;
  v_esperado bigint;
  v_ok      boolean;
  v_err     text;
begin
  select t.id into v_tenant from public.tenant t where t.slug = p_slug;
  select u.auth_user_id into v_auth from public.usuario u
   where u.tenant_id = v_tenant and u.login = p_login and u.auth_user_id is not null;
  if v_tenant is null or v_auth is null then
    return jsonb_build_object('ok', false, 'erro', 'tenant/usuário de teste não encontrado');
  end if;

  begin
    -- ── arranjo (como dono, sem contexto auth) ──
    select ms.id, ms.numero_onda, ms.empresa_id into v_onda
      from public.movimento_saida ms
     where ms.tenant_id = v_tenant
       and exists (select 1 from public.movimento_saida_documento m where m.movimento_saida_id = ms.id)
     order by ms.numero_onda limit 1;

    select ds.id, msd.movimento_saida_id as onda_origem into v_doc
      from public.movimento_saida_documento msd
      join public.documento_saida ds on ds.id = msd.documento_saida_id
     where msd.tenant_id = v_tenant and msd.movimento_saida_id <> v_onda.id
     order by msd.created_at limit 1;

    insert into public.parceiro (tenant_id, empresa_id, cnpj, razaosocial, nome_fantasia, codigo_erp,
                                 endereco, bairro, cidade, estado, tipo_parceiro)
    values (v_tenant, v_onda.empresa_id, '00000000000191', 'Distribuição  Ação Teste QA LTDA',
            'Fantasia Úmida QA', 'QA%_ERP-77', 'Rua QA', 'Centro', 'Fortaleza', 'CE', 'CLIENTE')
    returning id into v_par;

    update public.documento_saida set parceiro_id = v_par where id = v_doc.id;

    insert into public.movimento_saida_documento (tenant_id, movimento_saida_id, documento_saida_id, ordem)
    values (v_tenant, v_onda.id,  v_doc.id,
            (select coalesce(max(ordem), 0) + 100 from public.movimento_saida_documento where movimento_saida_id = v_onda.id));

    -- ── sessão do usuário real ──
    execute 'set local role authenticated';
    perform set_config('request.jwt.claims',
      json_build_object('sub', v_auth::text, 'role', 'authenticated')::text, true);

    v_ok := public.get_current_tenant() = v_tenant;
    v_casos := v_casos || jsonb_build_object('caso', '0 · sessão do usuário resolve o tenant de teste', 'ok', v_ok);
    if not v_ok then v_falhas := v_falhas + 1; end if;

    -- 1 · sem filtro = filtro vazio/espaços (nada muda para quem não usa o campo)
    select max(l.total_registros) into v_total
      from public.rpc_ondas_carregamento_lista(p_empresa_id => v_onda.empresa_id, p_page_size => 500) l;
    select max(l.total_registros) into v_esperado
      from public.rpc_ondas_carregamento_lista(p_empresa_id => v_onda.empresa_id, p_page_size => 500, p_parceiro_nome => '   ') l;
    v_ok := v_total is not null and v_total = v_esperado;
    v_casos := v_casos || jsonb_build_object('caso', '1 · termo vazio/espaços = sem filtro', 'ok', v_ok, 'sem_filtro', v_total, 'espacos', v_esperado);
    if not v_ok then v_falhas := v_falhas + 1; end if;

    -- 2 · razão social parcial, minúsculas, sem acento e espaços diferentes
    select array_agg(l.id) into v_ids
      from public.rpc_ondas_carregamento_lista(p_empresa_id => v_onda.empresa_id, p_page_size => 500,
                                               p_parceiro_nome => '  distribuicao acao ') l;
    v_ok := v_onda.id = any(coalesce(v_ids, '{}')) and v_doc.onda_origem = any(coalesce(v_ids, '{}'))
            and cardinality(v_ids) = 2;
    v_casos := v_casos || jsonb_build_object('caso', '2 · razão social contém (sem acento/caixa/espaços)', 'ok', v_ok, 'ondas', cardinality(v_ids));
    if not v_ok then v_falhas := v_falhas + 1; end if;

    -- 3 · nome fantasia parcial com acento diferente
    select array_agg(l.id) into v_ids
      from public.rpc_ondas_carregamento_lista(p_empresa_id => v_onda.empresa_id, p_page_size => 500,
                                               p_parceiro_nome => 'UMIDA q') l;
    v_ok := v_onda.id = any(coalesce(v_ids, '{}'));
    v_casos := v_casos || jsonb_build_object('caso', '3 · nome fantasia contém', 'ok', v_ok);
    if not v_ok then v_falhas := v_falhas + 1; end if;

    -- 4 · código ERP exato acha; parte do código não acha
    select array_agg(l.id) into v_ids
      from public.rpc_ondas_carregamento_lista(p_empresa_id => v_onda.empresa_id, p_page_size => 500,
                                               p_parceiro_nome => 'QA%_ERP-77') l;
    v_ok := v_onda.id = any(coalesce(v_ids, '{}'));
    select count(*) into v_total
      from public.rpc_ondas_carregamento_lista(p_empresa_id => v_onda.empresa_id, p_page_size => 500,
                                               p_parceiro_nome => 'ERP-77') l;
    v_ok := v_ok and v_total = 0;
    v_casos := v_casos || jsonb_build_object('caso', '4 · código ERP igual acha, parte do código não', 'ok', v_ok, 'parcial', v_total);
    if not v_ok then v_falhas := v_falhas + 1; end if;

    -- 5 · onda achada pelo 2º pedido; a linha continua mostrando o 1º cliente
    select l.parceiro_nome into v_nome1
      from public.rpc_ondas_carregamento_lista(p_empresa_id => v_onda.empresa_id, p_page_size => 500,
                                               p_parceiro_nome => 'fantasia umida') l
     where l.id = v_onda.id;
    v_ok := v_nome1 is not null and v_nome1 <> 'Distribuição  Ação Teste QA LTDA';
    v_casos := v_casos || jsonb_build_object('caso', '5 · acha pelo 2º pedido; parceiro_nome segue o 1º cliente', 'ok', v_ok, 'parceiro_nome', v_nome1);
    if not v_ok then v_falhas := v_falhas + 1; end if;

    -- 6 · "%" e "_" são literais (não viram curinga)
    select count(*) into v_esperado
      from public.movimento_saida ms
     where ms.tenant_id = v_tenant and ms.empresa_id = v_onda.empresa_id
       and exists (select 1 from public.movimento_saida_documento m
                     join public.documento_saida d on d.id = m.documento_saida_id
                     join public.parceiro p on p.id = d.parceiro_id
                    where m.movimento_saida_id = ms.id
                      and (strpos(p.razaosocial, '%') > 0 or strpos(coalesce(p.nome_fantasia, ''), '%') > 0 or p.codigo_erp = '%'));
    select count(*) into v_total
      from public.rpc_ondas_carregamento_lista(p_empresa_id => v_onda.empresa_id, p_page_size => 500, p_parceiro_nome => '%') l;
    v_ok := v_total = v_esperado;
    select count(*) into v_esperado
      from public.movimento_saida ms
     where ms.tenant_id = v_tenant and ms.empresa_id = v_onda.empresa_id
       and exists (select 1 from public.movimento_saida_documento m
                     join public.documento_saida d on d.id = m.documento_saida_id
                     join public.parceiro p on p.id = d.parceiro_id
                    where m.movimento_saida_id = ms.id
                      and (strpos(p.razaosocial, '_') > 0 or strpos(coalesce(p.nome_fantasia, ''), '_') > 0 or p.codigo_erp = '_'));
    select count(*) into v_total
      from public.rpc_ondas_carregamento_lista(p_empresa_id => v_onda.empresa_id, p_page_size => 500, p_parceiro_nome => '_') l;
    v_ok := v_ok and v_total = v_esperado;
    v_casos := v_casos || jsonb_build_object('caso', '6 · "%" e "_" literais', 'ok', v_ok);
    if not v_ok then v_falhas := v_falhas + 1; end if;

    -- 7 · termo inexistente → lista vazia
    select count(*) into v_total
      from public.rpc_ondas_carregamento_lista(p_empresa_id => v_onda.empresa_id, p_page_size => 500,
                                               p_parceiro_nome => 'zzz parceiro que nao existe qa') l;
    v_ok := v_total = 0;
    v_casos := v_casos || jsonb_build_object('caso', '7 · termo inexistente = vazio', 'ok', v_ok);
    if not v_ok then v_falhas := v_falhas + 1; end if;

    -- 8 · combina com outro filtro (nº da onda) e conta certo
    select count(*), max(l.total_registros) into v_total, v_esperado
      from public.rpc_ondas_carregamento_lista(p_empresa_id => v_onda.empresa_id, p_page_size => 500,
                                               p_numero_onda => v_onda.numero_onda, p_parceiro_nome => 'acao teste') l;
    v_ok := v_total = 1 and v_esperado = 1;
    v_casos := v_casos || jsonb_build_object('caso', '8 · combina com nº da onda; total_registros = 1', 'ok', v_ok);
    if not v_ok then v_falhas := v_falhas + 1; end if;

    -- 9 · compatibilidade: frontend antigo (p_parceiro_codigo_erp) continua funcionando
    select array_agg(l.id) into v_ids
      from public.rpc_ondas_carregamento_lista(p_empresa_id => v_onda.empresa_id, p_page_size => 500,
                                               p_parceiro_codigo_erp => 'QA%_ERP-77') l;
    v_ok := v_onda.id = any(coalesce(v_ids, '{}'));
    v_casos := v_casos || jsonb_build_object('caso', '9 · p_parceiro_codigo_erp (obsoleto) ainda filtra', 'ok', v_ok);
    if not v_ok then v_falhas := v_falhas + 1; end if;

    -- 10 · isolamento: a função base recusa outro tenant
    begin
      perform 1 from public.listar_ondas_carregamento(
        (select t.id from public.tenant t where t.id <> v_tenant limit 1),
        p_parceiro_nome => 'a');
      v_ok := false; v_err := 'não recusou';
    exception when others then
      if sqlerrm = 'QA_DESFAZER' then raise; end if;
      v_ok := true; v_err := sqlerrm;
    end;
    v_casos := v_casos || jsonb_build_object('caso', '10 · outro tenant é recusado', 'ok', v_ok, 'erro', v_err);
    if not v_ok then v_falhas := v_falhas + 1; end if;

    -- 11 · anon não executa a RPC
    v_ok := not has_function_privilege('anon',
      'public.rpc_ondas_carregamento_lista(uuid,text,date,date,bigint,bigint,uuid,text,text,text,integer,integer,text,text,text)', 'execute');
    v_casos := v_casos || jsonb_build_object('caso', '11 · anon sem EXECUTE', 'ok', v_ok);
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

revoke all on function qa.fn_teste_ondas_filtro_parceiro(text, text) from public, anon, authenticated;
