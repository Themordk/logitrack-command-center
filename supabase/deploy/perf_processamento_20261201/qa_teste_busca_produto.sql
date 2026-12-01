-- Bateria de QA — busca de produto pelas RPCs com índice trigram (release perf_processamento_20261201).
-- Só QA (pwynobnbftqcqygjtrdk). Roda como usuário authenticated do tenant corelogitrack e desfaz tudo.
-- Uso: select qa.fn_teste_busca_produto();

create schema if not exists qa;

create or replace function qa.fn_teste_busca_produto()
returns jsonb language plpgsql set search_path to 'public' as $function$
declare
  v_casos   jsonb := '[]'::jsonb;
  v_falhas  int := 0;
  v_ok      boolean;
  v_auth    uuid;
  v_tenant  uuid;
  v_empresa uuid;
  v_termo   text;
  v_antigo  text[];
  v_novo    text[];
  v_ean     text;
  v_n       int;
  v_err     text;
  v_t0      timestamptz;
  v_ms      numeric;
begin
  begin
    select u.auth_user_id, u.tenant_id into v_auth, v_tenant
      from public.usuario u join public.tenant t on t.id = u.tenant_id
     where t.slug = 'corelogitrack' and u.ativo and u.auth_user_id is not null
     order by (u.login = 'admin') desc limit 1;
    select p.empresa_id into v_empresa from public.produto p
     where p.tenant_id = v_tenant group by 1 order by count(*) desc limit 1;
    -- um EAN real do tenant (os 6 primeiros dígitos viram termo de busca parcial)
    select pe.ean into v_ean from public.produto_embalagem pe join public.produto p on p.id = pe.produto_id
     where pe.tenant_id = v_tenant and p.empresa_id = v_empresa and p.ativo and length(pe.ean) >= 8 limit 1;

    perform set_config('request.jwt.claims', json_build_object('sub', v_auth::text, 'role', 'authenticated')::text, true);
    set local role authenticated;

    v_ok := public.get_current_tenant() = v_tenant;
    v_casos := v_casos || jsonb_build_object('caso', '0 · sessão do usuário authenticated no tenant corelogitrack', 'ok', v_ok);
    if not v_ok then v_falhas := v_falhas + 1; end if;

    -- 1..4: mesma lista da consulta antiga (select + ilike sob RLS), mesma ordem
    foreach v_termo in array array['pneu', 'oleo', 'filtro', 'abc'] loop
      select array_agg(x.id::text order by x.descricao, x.id) into v_antigo from (
        select p.id, p.descricao from public.produto p
         where p.tenant_id = v_tenant and p.empresa_id = v_empresa and p.ativo = true
           and (p.sku ilike '%'||v_termo||'%' or p.descricao ilike '%'||v_termo||'%' or p.referencia ilike '%'||v_termo||'%')
         order by p.descricao limit 30) x;
      v_t0 := clock_timestamp();
      select array_agg(r.id::text order by r.descricao, r.id) into v_novo
        from public.rpc_buscar_produto(v_empresa, v_termo, true, 30, 0) r;
      v_ms := round(extract(epoch from clock_timestamp() - v_t0) * 1000);
      -- compara o conjunto (empates de descrição podem trocar de lugar entre os dois planos)
      v_ok := coalesce((select array_agg(e order by e) from unnest(v_antigo) e), '{}')
            = coalesce((select array_agg(e order by e) from unnest(v_novo) e), '{}');
      v_casos := v_casos || jsonb_build_object('caso', format('busca "%s": mesmo resultado da consulta antiga', v_termo),
                   'ok', v_ok, 'qtd', coalesce(cardinality(v_novo), 0), 'ms', v_ms);
      if not v_ok then v_falhas := v_falhas + 1; end if;
    end loop;

    -- 5: EAN parcial acha o produto da embalagem
    if v_ean is not null then
      select count(*) into v_n from public.rpc_buscar_produto_por_ean(left(v_ean, 8), v_empresa, 10) r
       where r.ean = v_ean or r.ean like left(v_ean, 8) || '%';
      v_ok := v_n >= 1;
      v_casos := v_casos || jsonb_build_object('caso', '5 · EAN parcial (8 dígitos) acha a embalagem', 'ok', v_ok, 'qtd', v_n);
      if not v_ok then v_falhas := v_falhas + 1; end if;
    end if;

    -- 6: curinga digitado é literal (não vira "tudo")
    select count(*) into v_n from public.rpc_buscar_produto(v_empresa, '%%%', true, 30, 0);
    v_ok := v_n = 0;
    v_casos := v_casos || jsonb_build_object('caso', '6 · "%%%" não devolve o catálogo inteiro', 'ok', v_ok, 'qtd', v_n);
    if not v_ok then v_falhas := v_falhas + 1; end if;

    -- 7: termo curto é recusado com TERMO_CURTO
    v_err := null;
    begin
      perform * from public.rpc_buscar_produto(v_empresa, 'ab', true, 30, 0);
    exception when others then v_err := sqlerrm;
    end;
    v_ok := v_err like '%TERMO_CURTO%';
    v_casos := v_casos || jsonb_build_object('caso', '7 · termo com 2 caracteres → TERMO_CURTO', 'ok', v_ok);
    if not v_ok then v_falhas := v_falhas + 1; end if;

    -- 8: empresa que não é do tenant não devolve nada (filtro de tenant explícito)
    select count(*) into v_n from public.rpc_buscar_produto(gen_random_uuid(), 'pneu', true, 30, 0);
    v_ok := v_n = 0;
    v_casos := v_casos || jsonb_build_object('caso', '8 · empresa fora do tenant → vazio', 'ok', v_ok);
    if not v_ok then v_falhas := v_falhas + 1; end if;

    -- 9: sessão sem usuário → SESSAO_SEM_TENANT
    perform set_config('request.jwt.claims', json_build_object('sub', gen_random_uuid()::text, 'role', 'authenticated')::text, true);
    v_err := null;
    begin
      perform * from public.rpc_buscar_produto(v_empresa, 'pneu', true, 30, 0);
    exception when others then v_err := sqlerrm;
    end;
    v_ok := v_err like '%SESSAO_SEM_TENANT%';
    v_casos := v_casos || jsonb_build_object('caso', '9 · usuário sem tenant → SESSAO_SEM_TENANT', 'ok', v_ok);
    if not v_ok then v_falhas := v_falhas + 1; end if;

    -- 10: anon não executa
    reset role;
    v_ok := not has_function_privilege('anon', 'public.rpc_buscar_produto(uuid,text,boolean,integer,integer)', 'EXECUTE')
        and not has_function_privilege('anon', 'public.rpc_buscar_produto_por_ean(text,uuid,integer)', 'EXECUTE');
    v_casos := v_casos || jsonb_build_object('caso', '10 · anon sem EXECUTE nas duas RPCs', 'ok', v_ok);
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
