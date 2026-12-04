-- Bateria de QA — Curva ABC com filtro de Saldo Atual (release curva_abc_filtro_saldo, 04/12/2026).
-- Só QA (pwynobnbftqcqygjtrdk). Nunca rodar em produção.
-- Arranjo: ajusta o saldo de 5 produtos da curva do tenant corelogitrack para valores conhecidos
-- (0 · 1 · 2 · 2,5 · 1 no armazém + 5 fora dele) e desfaz tudo no fim (raise QA_DESFAZER).
-- As chamadas da RPC nova rodam como usuário authenticated do tenant, igual à tela.
-- Uso: select qa.fn_teste_curva_abc_filtro_saldo();

create schema if not exists qa;

create or replace function qa.fn_teste_curva_abc_filtro_saldo()
returns jsonb language plpgsql set search_path to 'public' as $function$
declare
  v_casos    jsonb := '[]'::jsonb;
  v_falhas   int := 0;
  v_ok       boolean;
  v_auth     uuid;
  v_tenant   uuid;
  v_outro    uuid;
  v_empresa  uuid;
  v_armazem  uuid;
  v_end      uuid;
  v_ini      date;
  v_fim      date;
  v_ids      uuid[];
  p0 text; p1 text; p2 text; p25 text; pa text;
  v_antigo   jsonb;
  v_todos    jsonb;
  v_todos_arm jsonb;
  v_r        jsonb;
  v_got      text[];
  v_esp      text[];
  v_caso     jsonb;
  v_min      numeric;
  v_max      numeric;
  v_err      text;
  v_n        int;
  v_t0       timestamptz;
  v_ms       numeric;
begin
  begin
    -- ---------------- Arranjo (como postgres, antes de assumir o usuário) ----------------
    select t.id into v_tenant from public.tenant t where t.slug = 'corelogitrack';
    select t.id into v_outro  from public.tenant t where t.id <> v_tenant order by t.slug limit 1;
    select u.auth_user_id into v_auth from public.usuario u
     where u.tenant_id = v_tenant and u.ativo and u.auth_user_id is not null
     order by (u.login = 'admin') desc limit 1;

    select em.empresa_id, min((em.criado_em at time zone 'America/Fortaleza')::date),
           max((em.criado_em at time zone 'America/Fortaleza')::date)
      into v_empresa, v_ini, v_fim
      from public.estoque_movimento em
     where em.tenant_id = v_tenant and em.tipo_movimento = 2
     group by em.empresa_id order by count(*) desc limit 1;

    select e.armazem_id into v_armazem from public.estoque_movimento em
      join public.endereco e on e.id = em.endereco_origem_id
     where em.tenant_id = v_tenant and em.empresa_id = v_empresa and em.tipo_movimento = 2
     group by e.armazem_id order by count(*) desc limit 1;
    select e.id into v_end from public.endereco e
     where e.tenant_id = v_tenant and e.armazem_id = v_armazem order by e.id limit 1;

    -- 5 produtos que aparecem na curva filtrada pelo armazém (logo, também na curva geral)
    v_r := public.rpc_relatorio_curva_abc(v_tenant, v_empresa, v_ini, v_fim, 'QUANTIDADE', v_armazem);
    select array_agg((i->>'produto_id')::uuid order by (i->>'posicao')::int) into v_ids
      from (select i from jsonb_array_elements(v_r->'itens') i
             order by (i->>'posicao')::int limit 5) x(i);
    if coalesce(cardinality(v_ids), 0) < 5 then
      raise exception 'QA_SEM_MASSA: precisa de 5 produtos com saída no armazém, achou %', coalesce(cardinality(v_ids), 0);
    end if;
    p0 := v_ids[1]; p1 := v_ids[2]; p2 := v_ids[3]; p25 := v_ids[4]; pa := v_ids[5];

    -- zera as posições atuais e cria uma posição de saldo conhecido (lote próprio: não colide com a chave única)
    update public.estoque_geral set quantidade_total = 0, quantidade_disponivel = 0, quantidade_bloqueada = 0
     where tenant_id = v_tenant and empresa_id = v_empresa and produto_id = any (v_ids);
    insert into public.estoque_geral (tenant_id, empresa_id, produto_id, lote, endereco_id,
                                      quantidade_total, quantidade_disponivel)
    values (v_tenant, v_empresa, p1::uuid,  'QA_CURVA_ABC', v_end, 1,   1),
           (v_tenant, v_empresa, p2::uuid,  'QA_CURVA_ABC', v_end, 2,   2),
           (v_tenant, v_empresa, p25::uuid, 'QA_CURVA_ABC', v_end, 2.5, 2.5),
           (v_tenant, v_empresa, pa::uuid,  'QA_CURVA_ABC', v_end, 1,   1),
           (v_tenant, v_empresa, pa::uuid,  'QA_CURVA_ABC_FORA', null, 5, 5);  -- fora de qualquer armazém

    -- versão anterior (sem filtro de saldo), para provar que nada mudou sem o filtro
    v_antigo := public.rpc_relatorio_curva_abc_bkp_20261204(v_tenant, v_empresa, v_ini, v_fim, 'QUANTIDADE');

    -- ---------------- Daqui em diante: usuário real do tenant ----------------
    perform set_config('request.jwt.claims', json_build_object('sub', v_auth::text, 'role', 'authenticated')::text, true);
    set local role authenticated;

    v_ok := public.get_current_tenant() = v_tenant;
    v_casos := v_casos || jsonb_build_object('caso', '00 · sessão authenticated no tenant corelogitrack', 'ok', v_ok,
                 'periodo', v_ini || ' → ' || v_fim);
    if not v_ok then v_falhas := v_falhas + 1; end if;

    v_t0 := clock_timestamp();
    v_todos := public.rpc_relatorio_curva_abc(v_tenant, v_empresa, v_ini, v_fim, 'QUANTIDADE');
    v_ms := round(extract(epoch from clock_timestamp() - v_t0) * 1000);

    -- 01 · sem filtro de saldo: resposta idêntica à versão anterior
    v_ok := v_todos = v_antigo;
    v_casos := v_casos || jsonb_build_object('caso', '01 · sem filtro de saldo = versão anterior (byte a byte)', 'ok', v_ok,
                 'skus', jsonb_array_length(v_todos->'itens'), 'ms', v_ms);
    if not v_ok then v_falhas := v_falhas + 1; end if;

    -- 02 · arranjo visível pela tela
    select array_agg(s::text order by o) into v_got from (
      select (i->>'saldo_atual')::numeric s, array_position(array[p0,p1,p2,p25,pa], i->>'produto_id') o
        from jsonb_array_elements(v_todos->'itens') i where i->>'produto_id' = any (array[p0,p1,p2,p25,pa])) q;
    v_ok := (select array_agg(x::numeric) from unnest(v_got) x) = array[0, 1, 2, 2.5, 6]::numeric[];
    v_casos := v_casos || jsonb_build_object('caso', '02 · saldos arranjados aparecem no relatório (0, 1, 2, 2.5, 6)', 'ok', v_ok, 'obtido', v_got);
    if not v_ok then v_falhas := v_falhas + 1; end if;

    -- 03..07 · faixas: resultado = itens da curva inteira cujo saldo está na faixa (inclusiva)
    for v_caso in select * from jsonb_array_elements(jsonb_build_array(
        jsonb_build_object('nome', '03 · só zerados (0 a 0)',          'min', 0,    'max', 0,    'tem', jsonb_build_array(p0),         'nao', jsonb_build_array(p1, p2, p25, pa)),
        jsonb_build_object('nome', '04 · 1 ou 2 unidades (1 a 2)',     'min', 1,    'max', 2,    'tem', jsonb_build_array(p1, p2),     'nao', jsonb_build_array(p0, p25, pa)),
        jsonb_build_object('nome', '05 · só mínimo (≥ 2,5)',           'min', 2.5,  'max', null, 'tem', jsonb_build_array(p25, pa),    'nao', jsonb_build_array(p0, p1, p2)),
        jsonb_build_object('nome', '06 · só máximo (≤ 2)',             'min', null, 'max', 2,    'tem', jsonb_build_array(p0, p1, p2), 'nao', jsonb_build_array(p25, pa)),
        jsonb_build_object('nome', '07 · fracionado (2,5 a 2,5)',      'min', 2.5,  'max', 2.5,  'tem', jsonb_build_array(p25),        'nao', jsonb_build_array(p0, p1, p2, pa))
      ))
    loop
      v_min := (v_caso->>'min')::numeric;
      v_max := (v_caso->>'max')::numeric;
      v_r := public.rpc_relatorio_curva_abc(v_tenant, v_empresa, v_ini, v_fim, 'QUANTIDADE',
               p_saldo_min => v_min, p_saldo_max => v_max);
      select coalesce(array_agg(i->>'produto_id' order by i->>'produto_id'), '{}') into v_got
        from jsonb_array_elements(v_r->'itens') i;
      select coalesce(array_agg(i->>'produto_id' order by i->>'produto_id'), '{}') into v_esp
        from jsonb_array_elements(v_todos->'itens') i
       where (v_min is null or (i->>'saldo_atual')::numeric >= v_min)
         and (v_max is null or (i->>'saldo_atual')::numeric <= v_max);
      v_ok := v_got = v_esp
          and v_got @> (select array_agg(x) from jsonb_array_elements_text(v_caso->'tem') x)
          and not v_got && (select array_agg(x) from jsonb_array_elements_text(v_caso->'nao') x)
          -- resumo e classificação continuam sendo da curva inteira
          and (v_r->'resumo'->'classes') = (v_todos->'resumo'->'classes')
          and (v_r->'resumo'->'total_skus') = (v_todos->'resumo'->'total_skus')
          and (v_r->'resumo'->>'skus_exibidos')::int = jsonb_array_length(v_r->'itens')
          -- cada item filtrado é exatamente o mesmo item (posição, classe, % acumulado) da curva inteira
          and not exists (select 1 from jsonb_array_elements(v_r->'itens') f
                           where not (v_todos->'itens') @> jsonb_build_array(f));
      v_casos := v_casos || jsonb_build_object('caso', v_caso->>'nome', 'ok', v_ok,
                   'qtd', cardinality(v_got), 'esperado', cardinality(v_esp));
      if not v_ok then v_falhas := v_falhas + 1; end if;
    end loop;

    -- 08 · combinado com filtro de classe
    select i->>'classe' into v_err from jsonb_array_elements(v_todos->'itens') i where i->>'produto_id' = p1;
    v_r := public.rpc_relatorio_curva_abc(v_tenant, v_empresa, v_ini, v_fim, 'QUANTIDADE',
             p_classe => v_err, p_saldo_min => 0, p_saldo_max => 2);
    select coalesce(array_agg(i->>'produto_id' order by i->>'produto_id'), '{}') into v_got from jsonb_array_elements(v_r->'itens') i;
    select coalesce(array_agg(i->>'produto_id' order by i->>'produto_id'), '{}') into v_esp from jsonb_array_elements(v_todos->'itens') i
     where i->>'classe' = v_err and (i->>'saldo_atual')::numeric between 0 and 2;
    v_ok := v_got = v_esp and p1 = any (v_got);
    v_casos := v_casos || jsonb_build_object('caso', '08 · saldo 0 a 2 + classe ' || v_err, 'ok', v_ok, 'qtd', cardinality(v_got));
    if not v_ok then v_falhas := v_falhas + 1; end if;
    v_err := null;

    -- 09 · armazém: o saldo considerado é só o do armazém (pa = 1 no armazém, 6 no total)
    v_todos_arm := public.rpc_relatorio_curva_abc(v_tenant, v_empresa, v_ini, v_fim, 'QUANTIDADE', v_armazem);
    v_r := public.rpc_relatorio_curva_abc(v_tenant, v_empresa, v_ini, v_fim, 'QUANTIDADE', v_armazem,
             p_saldo_min => 1, p_saldo_max => 1);
    select coalesce(array_agg(i->>'produto_id' order by i->>'produto_id'), '{}') into v_got from jsonb_array_elements(v_r->'itens') i;
    select coalesce(array_agg(i->>'produto_id' order by i->>'produto_id'), '{}') into v_esp from jsonb_array_elements(v_todos_arm->'itens') i
     where (i->>'saldo_atual')::numeric = 1;
    v_ok := v_got = v_esp and pa = any (v_got) and p1 = any (v_got);
    v_casos := v_casos || jsonb_build_object('caso', '09 · com armazém, saldo 1 a 1 inclui o produto com 1 no armazém e 5 fora', 'ok', v_ok, 'qtd', cardinality(v_got));
    if not v_ok then v_falhas := v_falhas + 1; end if;

    v_r := public.rpc_relatorio_curva_abc(v_tenant, v_empresa, v_ini, v_fim, 'QUANTIDADE',
             p_saldo_min => 1, p_saldo_max => 1);
    v_ok := not exists (select 1 from jsonb_array_elements(v_r->'itens') i where i->>'produto_id' = pa);
    v_casos := v_casos || jsonb_build_object('caso', '10 · sem armazém, o mesmo produto (saldo 6) fica fora de 1 a 1', 'ok', v_ok);
    if not v_ok then v_falhas := v_falhas + 1; end if;

    -- 11 · faixa que não pega ninguém devolve lista vazia, sem erro
    v_r := public.rpc_relatorio_curva_abc(v_tenant, v_empresa, v_ini, v_fim, 'QUANTIDADE',
             p_saldo_min => 999999999, p_saldo_max => 999999999);
    v_ok := jsonb_array_length(v_r->'itens') = 0 and (v_r->'resumo'->>'skus_exibidos')::int = 0
            and (v_r->'resumo'->'total_skus') = (v_todos->'resumo'->'total_skus');
    v_casos := v_casos || jsonb_build_object('caso', '11 · faixa sem itens → lista vazia, resumo da curva mantido', 'ok', v_ok);
    if not v_ok then v_falhas := v_falhas + 1; end if;

    -- 12..14 · erros de validação → CURVA_ABC_SALDO_INVALIDO
    for v_caso in select * from jsonb_array_elements(jsonb_build_array(
        jsonb_build_object('nome', '12 · mínimo maior que máximo (3 a 1)', 'min', 3,  'max', 1),
        jsonb_build_object('nome', '13 · mínimo negativo (-1)',            'min', -1, 'max', null),
        jsonb_build_object('nome', '14 · máximo negativo (-1)',            'min', null, 'max', -1)
      ))
    loop
      v_err := null;
      begin
        perform public.rpc_relatorio_curva_abc(v_tenant, v_empresa, v_ini, v_fim, 'QUANTIDADE',
                  p_saldo_min => (v_caso->>'min')::numeric, p_saldo_max => (v_caso->>'max')::numeric);
      exception when others then
        get stacked diagnostics v_err = pg_exception_hint;
      end;
      v_ok := v_err = 'CURVA_ABC_SALDO_INVALIDO';
      v_casos := v_casos || jsonb_build_object('caso', (v_caso->>'nome') || ' → CURVA_ABC_SALDO_INVALIDO', 'ok', v_ok, 'hint', v_err);
      if not v_ok then v_falhas := v_falhas + 1; end if;
    end loop;

    -- 15 · outro tenant: recusado mesmo com filtro de saldo
    v_err := null;
    begin
      perform public.rpc_relatorio_curva_abc(v_outro, v_empresa, v_ini, v_fim, 'QUANTIDADE',
                p_saldo_min => 0, p_saldo_max => 0);
    exception when others then
      v_err := sqlerrm;
    end;
    v_ok := v_err is not null;
    v_casos := v_casos || jsonb_build_object('caso', '15 · usuário do corelogitrack pedindo outro tenant é recusado', 'ok', v_ok, 'erro', v_err);
    if not v_ok then v_falhas := v_falhas + 1; end if;

    -- 16 · usuário logado não executa a cópia de segurança
    v_err := null;
    begin
      perform public.rpc_relatorio_curva_abc_bkp_20261204(v_tenant, v_empresa, v_ini, v_fim, 'QUANTIDADE');
    exception when insufficient_privilege then
      v_err := 'sem permissão';
    end;
    v_ok := v_err = 'sem permissão';
    v_casos := v_casos || jsonb_build_object('caso', '16 · authenticated não executa rpc_relatorio_curva_abc_bkp_20261204', 'ok', v_ok);
    if not v_ok then v_falhas := v_falhas + 1; end if;

    raise exception 'QA_DESFAZER';
  exception when others then
    if sqlerrm <> 'QA_DESFAZER' then
      v_casos := v_casos || jsonb_build_object('caso', 'erro inesperado', 'ok', false, 'erro', sqlerrm);
      v_falhas := v_falhas + 1;
    end if;
  end;

  -- 17..19 · permissões e unicidade (catálogo, fora do bloco desfeito)
  v_ok := not has_function_privilege('anon',
            'public.rpc_relatorio_curva_abc(uuid,uuid,date,date,text,uuid,numeric,numeric,uuid,uuid,text,text,text,text,numeric,numeric)', 'execute')
      and has_function_privilege('authenticated',
            'public.rpc_relatorio_curva_abc(uuid,uuid,date,date,text,uuid,numeric,numeric,uuid,uuid,text,text,text,text,numeric,numeric)', 'execute');
  v_casos := v_casos || jsonb_build_object('caso', '17 · anon não executa; authenticated executa', 'ok', v_ok);
  if not v_ok then v_falhas := v_falhas + 1; end if;

  select count(*) into v_n from pg_proc p join pg_namespace n on n.oid = p.pronamespace
   where n.nspname = 'public' and p.proname = 'rpc_relatorio_curva_abc';
  v_ok := v_n = 1;
  v_casos := v_casos || jsonb_build_object('caso', '18 · uma única rpc_relatorio_curva_abc (sem sobrecarga ambígua na API)', 'ok', v_ok, 'qtd', v_n);
  if not v_ok then v_falhas := v_falhas + 1; end if;

  select count(*) into v_n from public.estoque_geral where lote like 'QA_CURVA_ABC%';
  v_ok := v_n = 0;
  v_casos := v_casos || jsonb_build_object('caso', '19 · arranjo desfeito (nenhuma posição QA_CURVA_ABC ficou gravada)', 'ok', v_ok);
  if not v_ok then v_falhas := v_falhas + 1; end if;

  return jsonb_build_object('ok', v_falhas = 0, 'falhas', v_falhas, 'casos', v_casos);
end;
$function$;
