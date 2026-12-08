-- Testes no QA · Ocorrências Fase 2 (20261208160000_ocorrencias_f2)
-- NUNCA rodar em produção. Um bloco só (begin … rollback): nada fica gravado.
-- QA (pwynobnbftqcqygjtrdk), tenant corelogitrack: JOSE (supervisor) · PAULO (operador) · admin.

begin;
create temp table r(n int, caso text, ok boolean, obs text) on commit drop;
create temp table ctx(k text primary key, id uuid) on commit drop;
grant all on r, ctx to authenticated;

do $$
begin
  insert into ctx values ('armazem_alfa', (select id from armazem where tenant_id = '0a000000-0000-4000-a000-000000000001' limit 1));
  insert into r values (1, 'catálogo com as 2 leituras erradas novas (21 situações, 9 do coletor)',
    (select count(*) from ocorrencia_evento_catalogo) = 21
    and (select count(*) from ocorrencia_evento_catalogo where fonte = 'COLETOR') = 9, null);
end $$;

-- Operador
set local role authenticated;
select set_config('request.jwt.claims', json_build_object('sub', 'be362e52-0d85-4877-b7ba-fa6a35d0d2d4', 'role', 'authenticated')::text, true);
do $$
declare v jsonb; v1 jsonb; v2 jsonb;
begin
  v := public.rpc_coletor_ocorrencia_pontos('156a8a02-683a-420c-9bf2-b647a1ee486d');
  insert into r values (2, 'operador lê os pontos do coletor: 6 áreas, todas visíveis por padrão',
    (select count(*) from jsonb_object_keys(v)) = 6 and not exists (select 1 from jsonb_each(v) e where e.value = 'false'::jsonb), v::text);
  begin
    perform public.rpc_ocorrencia_pontos_listar(null);
    insert into r values (3, 'operador não abre a configuração dos pontos', false, 'passou');
  exception when others then insert into r values (3, 'operador não abre a configuração dos pontos', sqlerrm like '%SEM_PERMISSAO_MODULO%', sqlerrm); end;
  begin
    insert into ocorrencia_ponto_config (tenant_id, ponto_codigo, visivel) values ('f89963dc-9afc-49be-8b70-3559c9fd80bd', 'COLETOR.INICIO', false);
    insert into r values (4, 'gravação direta na configuração é negada', false, 'passou');
  exception when others then insert into r values (4, 'gravação direta na configuração é negada', sqlerrm like '%permission denied%', sqlerrm); end;

  v1 := public.fn_ocorrencia_disparar('ARMZ.PRODUTO_FORA_MOVIMENTO', jsonb_build_object('empresa_id', '2f27f355-5bf3-4cbc-84b5-186101d348c8',
          'armazem_id', '156a8a02-683a-420c-9bf2-b647a1ee486d', 'valor_lido', '7890001'));
  v2 := public.fn_ocorrencia_disparar('ARMZ.PRODUTO_FORA_MOVIMENTO', jsonb_build_object('empresa_id', '2f27f355-5bf3-4cbc-84b5-186101d348c8',
          'armazem_id', '156a8a02-683a-420c-9bf2-b647a1ee486d', 'valor_lido', '7890002'));
  insert into r values (5, 'produto fora do movimento na armazenagem: 2ª leitura abre ocorrência de armazenagem',
    v1->>'resultado' = 'AGUARDANDO_REPETICAO' and v2->>'resultado' = 'OCORRENCIA_CRIADA'
    and (select etapa_ocorrencia::text = 'ARMAZENAGEM' and tipo_ocorrencia::text = 'PRODUTO_INCORRETO'
           from ocorrencia_operacional where id = (v2->>'ocorrencia_id')::uuid), v2::text);
  v := public.fn_ocorrencia_disparar('INV.PRODUTO_INCORRETO', jsonb_build_object('empresa_id', '2f27f355-5bf3-4cbc-84b5-186101d348c8', 'valor_lido', '7890003'));
  insert into r values (6, 'produto errado no inventário é aceito e aguarda repetição', v->>'resultado' = 'AGUARDANDO_REPETICAO', v::text);
end $$;
reset role;

-- Supervisor: lê, não altera
set local role authenticated;
select set_config('request.jwt.claims', json_build_object('sub', 'e03fe221-c0fc-4316-b2ee-d0a86a30df27', 'role', 'authenticated')::text, true);
do $$
declare v jsonb;
begin
  v := public.rpc_ocorrencia_pontos_listar('156a8a02-683a-420c-9bf2-b647a1ee486d');
  insert into r values (7, 'supervisor lista os pontos com padrão, geral e do armazém',
    jsonb_array_length(v) = 6 and v->0 ? 'visivel_padrao' and v->0 ? 'todos' and v->0 ? 'armazem', jsonb_array_length(v)::text);
  begin
    perform public.rpc_ocorrencia_ponto_salvar('COLETOR.INICIO', null, false);
    insert into r values (8, 'supervisor não altera ponto', false, 'passou');
  exception when others then insert into r values (8, 'supervisor não altera ponto', sqlerrm like '%SEM_PERMISSAO_MODULO%', sqlerrm); end;
  v := public.rpc_ocorrencia_regras_listar(null);
  insert into r values (9, 'tela de regras passa a mostrar 20 situações', jsonb_array_length(v) = 20, jsonb_array_length(v)::text);
end $$;
reset role;

-- Admin configura
set local role authenticated;
select set_config('request.jwt.claims', json_build_object('sub', '76b3e2a3-ba8d-4571-9c4f-4dcd058ebb92', 'role', 'authenticated')::text, true);
do $$
declare v jsonb;
begin
  perform public.rpc_ocorrencia_ponto_salvar('COLETOR.INVENTARIO', null, false);
  perform public.rpc_ocorrencia_ponto_salvar('COLETOR.INVENTARIO', '156a8a02-683a-420c-9bf2-b647a1ee486d', true);
  begin
    perform public.rpc_ocorrencia_ponto_salvar('COLETOR.SEPARACAO', null, false);
    insert into r values (10, 'área fora do catálogo é recusada (corte da separação não é configurável)', false, 'passou');
  exception when others then insert into r values (10, 'área fora do catálogo é recusada (corte da separação não é configurável)', sqlerrm like '%OCORRENCIA_REGRA_INVALIDA%', sqlerrm); end;
  begin
    perform public.rpc_ocorrencia_ponto_salvar('COLETOR.INICIO', (select id from ctx where k = 'armazem_alfa'), false);
    insert into r values (11, 'armazém de outro cliente é recusado', (select id from ctx where k = 'armazem_alfa') is null, 'sem armazém no outro cliente');
  exception when others then insert into r values (11, 'armazém de outro cliente é recusado', sqlerrm like '%OCORRENCIA_REGRA_INVALIDA%', sqlerrm); end;
end $$;
reset role;

-- Operador vê o efeito
set local role authenticated;
select set_config('request.jwt.claims', json_build_object('sub', 'be362e52-0d85-4877-b7ba-fa6a35d0d2d4', 'role', 'authenticated')::text, true);
do $$
declare v_arm jsonb; v_todos jsonb; v_alheio jsonb;
begin
  v_arm := public.rpc_coletor_ocorrencia_pontos('156a8a02-683a-420c-9bf2-b647a1ee486d');
  v_todos := public.rpc_coletor_ocorrencia_pontos(null);
  v_alheio := public.rpc_coletor_ocorrencia_pontos((select id from ctx where k = 'armazem_alfa'));
  insert into r values (12, 'regra do armazém vence a geral; sem armazém vale a geral; armazém alheio é ignorado',
    (v_arm->>'COLETOR.INVENTARIO')::boolean = true and (v_todos->>'COLETOR.INVENTARIO')::boolean = false
    and (v_alheio->>'COLETOR.INVENTARIO')::boolean = false and (v_arm->>'COLETOR.INICIO')::boolean = true,
    v_arm::text || ' | ' || v_todos::text);
end $$;
reset role;

-- Admin restaura
set local role authenticated;
select set_config('request.jwt.claims', json_build_object('sub', '76b3e2a3-ba8d-4571-9c4f-4dcd058ebb92', 'role', 'authenticated')::text, true);
do $$
declare v jsonb; n int;
begin
  v := public.rpc_ocorrencia_ponto_restaurar('COLETOR.INVENTARIO', null);
  select count(*) into n from ocorrencia_regra_historico where evento_codigo = 'PONTO:COLETOR.INVENTARIO';
  insert into r values (13, 'restaurar o padrão remove a configuração e guarda o histórico (3 registros)',
    (v->>'restaurada')::boolean and n = 3
    and (public.rpc_coletor_ocorrencia_pontos(null)->>'COLETOR.INVENTARIO')::boolean = true, n::text);
end $$;
reset role;

select json_agg(r order by n) from r;
rollback;
