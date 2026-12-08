-- Testes no QA · Ocorrências Fase 1 (20261208120000_ocorrencias_f1)
-- NUNCA rodar em produção. Um bloco só (begin … rollback): nada fica gravado.
-- Enviar como UM comando (rpc_ocorrencia_operacional_alterar_status usa _fn_exigir_acao, que lê current_query()).
--
-- Ids do QA (pwynobnbftqcqygjtrdk), tenant corelogitrack:
--   JOSE (SUPERVISOR: lê regras, não altera) · PAULO (OPERADOR: sem acesso às regras) · admin (acesso total)
--   empresa 2f27f355… · armazém 156a8a02…
-- Isolamento: evento e empresa do tenant qa-lms-alfa.

begin;
create temp table r(n int, caso text, ok boolean, obs text) on commit drop;
create temp table ctx(k text primary key, id uuid, txt text) on commit drop;
grant all on r, ctx to authenticated;

-- Arranjo (dono do banco): ocorrência gerada por rotina do banco + dados do outro cliente
do $$
declare
  t uuid := 'f89963dc-9afc-49be-8b70-3559c9fd80bd';
  e uuid := '2f27f355-5bf3-4cbc-84b5-186101d348c8';
  a uuid := '156a8a02-683a-420c-9bf2-b647a1ee486d';
  u uuid := 'b7abd988-36a0-49ad-a09a-2fcdddadf10c';
  t_alfa uuid := '0a000000-0000-4000-a000-000000000001';
  e_alfa uuid;
  o record; n int; n2 int;
begin
  -- 1 · rotina do banco que chama a função central: evento descoberto pela pilha
  perform public._fn_registrar_divergencia_volume_nf(
    jsonb_build_object('numero_pedido', 'QA-F1-1', 'nota_fiscal', '123', 'wms_volumes', 3, 'nf_qtd_volumes', 4, 'regra', 'AVISAR'),
    t, e, a, u, 'teste F1', false);
  select * into o from ocorrencia_operacional where tenant_id = t and observacao like 'Volumes do pedido QA-F1-1%' order by criado_em desc limit 1;
  insert into ctx values ('oc_vol', o.id, null);
  select count(*) into n from ocorrencia_evento where ocorrencia_id = o.id and evento_codigo = 'EXP.VOLUME_NF_DIVERGENTE';
  insert into r values (1, 'rotina do banco: evento EXP.VOLUME_NF_DIVERGENTE pela pilha, origem AUTOMATICA e registrado no log',
    o.evento_codigo = 'EXP.VOLUME_NF_DIVERGENTE' and o.origem = 'AUTOMATICA' and o.natureza = 'TRATAR' and n = 1,
    coalesce(o.evento_codigo, 'nulo') || ' / ' || coalesce(o.origem, 'nulo') || ' / log ' || n);

  -- 2 · leitura da pilha: formato de função SQL, função mais interna vence, desconhecida = OUTRO.SISTEMA
  insert into r values (2, 'pilha: função SQL entre aspas, mais interna vence, desconhecida vira OUTRO.SISTEMA',
    public._fn_ocorrencia_evento_do_contexto('SQL function "fn_excluir_documento_saida" statement 1') = 'DOC.EXCLUSAO'
    and public._fn_ocorrencia_evento_do_contexto(E'PL/pgSQL function _fn_ocorrencia_aplicar_padroes() line 9 at GET DIAGNOSTICS\nPL/pgSQL function registrar_ocorrencia_operacional(uuid) line 40 at SQL statement\nPL/pgSQL function fn_cancelar_volume_expedicao(uuid) line 3 at SQL statement\nPL/pgSQL function rpc_onda_cancelar_excluir(uuid) line 8 at PERFORM') = 'EXP.VOLUME_AJUSTE'
    and public._fn_ocorrencia_evento_do_contexto(E'PL/pgSQL function registrar_ocorrencia_operacional(uuid) line 40\nPL/pgSQL function zz_qualquer(uuid) line 1') = 'OUTRO.SISTEMA'
    and public._fn_ocorrencia_evento_do_contexto('PL/pgSQL function registrar_ocorrencia_operacional(uuid) line 40') = 'MANUAL',
    null);

  -- 3 · seed idempotente
  select count(*) into n from modulo where tenant_id = t and menu_grupo = 'ocorrencias';
  perform public.fn_seed_modulos_ocorrencias(t);
  select count(*) into n2 from modulo where tenant_id = t and menu_grupo = 'ocorrencias';
  insert into r values (3, 'seed do módulo pode rodar de novo sem duplicar', n = n2 and n >= 7, n || ' → ' || n2);

  -- isolamento: evento do outro cliente
  select id into e_alfa from empresa where tenant_id = t_alfa limit 1;
  insert into ctx values ('e_alfa', e_alfa, null);
  insert into ocorrencia_evento (tenant_id, empresa_id, evento_codigo, resultado) values (t_alfa, e_alfa, 'SEP.ENDERECO_INCORRETO', 'SO_EVENTO');
end $$;

-- Casos como JOSE (supervisor)
set local role authenticated;
select set_config('request.jwt.claims', json_build_object('sub', 'e03fe221-c0fc-4316-b2ee-d0a86a30df27', 'role', 'authenticated')::text, true);
do $$
declare
  t uuid := 'f89963dc-9afc-49be-8b70-3559c9fd80bd';
  e uuid := '2f27f355-5bf3-4cbc-84b5-186101d348c8';
  a uuid := '156a8a02-683a-420c-9bf2-b647a1ee486d';
  u uuid := 'b7abd988-36a0-49ad-a09a-2fcdddadf10c';
  v jsonb; o record; n int;
begin
  -- 4 · registro direto pela tela = MANUAL
  v := public.registrar_ocorrencia_operacional(p_tenant_id => t, p_empresa_id => e, p_armazem_id => a, p_etapa_ocorrencia => 'ARMAZENAGEM',
        p_tipo_ocorrencia => 'AVARIA', p_usuario_criador_id => u, p_observacao => 'QA F1 manual');
  select * into o from ocorrencia_operacional where id = (v->>'ocorrencia_id')::uuid;
  insert into r values (4, 'registro feito na tela fica como evento MANUAL, origem MANUAL',
    o.evento_codigo = 'MANUAL' and o.origem = 'MANUAL', coalesce(o.evento_codigo, 'nulo') || ' / ' || coalesce(o.origem, 'nulo'));

  -- 5 · supervisor lista as regras (sem OUTRO.SISTEMA) e não altera
  v := public.rpc_ocorrencia_regras_listar(a);
  insert into r values (5, 'supervisor lista as regras do catálogo',
    jsonb_array_length(v) = 18 and not (v @> '[{"codigo":"OUTRO.SISTEMA"}]'), jsonb_array_length(v) || ' eventos');
  begin
    perform public.rpc_ocorrencia_regra_salvar('SEP.ENDERECO_INCORRETO', null, 'SO_EVENTO');
    insert into r values (6, 'supervisor não altera regra', false, 'passou');
  exception when others then insert into r values (6, 'supervisor não altera regra', sqlerrm like '%SEM_PERMISSAO_MODULO%', sqlerrm); end;

  -- 7 · isolamento: não vê evento do outro cliente; empresa do outro cliente é recusada
  select count(*) into n from ocorrencia_evento where tenant_id <> t;
  begin
    perform public.fn_ocorrencia_disparar('SEP.ENDERECO_INCORRETO',
      jsonb_build_object('empresa_id', (select id from ctx where k = 'e_alfa'), 'valor_lido', 'X'));
    insert into r values (7, 'outro cliente: não vê eventos e não grava com empresa alheia', false, 'passou');
  exception when others then
    insert into r values (7, 'outro cliente: não vê eventos e não grava com empresa alheia', n = 0 and sqlerrm like '%OCORRENCIA_EMPRESA_INVALIDA%', n || ' / ' || sqlerrm);
  end;

  -- 8 · disparo só aceita evento do coletor
  begin
    perform public.fn_ocorrencia_disparar('SEP.CORTE', jsonb_build_object('empresa_id', e));
    insert into r values (8, 'disparo recusa evento que não é do coletor', false, 'passou');
  exception when others then insert into r values (8, 'disparo recusa evento que não é do coletor', sqlerrm like '%OCORRENCIA_EVENTO_INVALIDO%', sqlerrm); end;

  -- 9 · evento do supervisor (para provar contagem por operador) e evento antigo fora da janela
  v := public.fn_ocorrencia_disparar('SEP.ENDERECO_INCORRETO',
        jsonb_build_object('empresa_id', e, 'armazem_id', a, 'valor_lido', 'A-01', 'valor_esperado', 'A-02',
                           'ocorrido_em', (now() - interval '2 hours')::text));
  insert into ctx values ('jose_antigo', (v->>'evento_id')::uuid, v->>'resultado');
end $$;
reset role;

-- Casos como PAULO (operador)
set local role authenticated;
select set_config('request.jwt.claims', json_build_object('sub', 'be362e52-0d85-4877-b7ba-fa6a35d0d2d4', 'role', 'authenticated')::text, true);
do $$
declare
  e uuid := '2f27f355-5bf3-4cbc-84b5-186101d348c8';
  a uuid := '156a8a02-683a-420c-9bf2-b647a1ee486d';
  v1 jsonb; v2 jsonb; v3 jsonb; vd jsonb; o record; n int;
begin
  begin
    perform public.rpc_ocorrencia_regras_listar(null);
    insert into r values (10, 'operador não abre as regras', false, 'passou');
  exception when others then insert into r values (10, 'operador não abre as regras', sqlerrm like '%SEM_PERMISSAO_MODULO%', sqlerrm); end;

  -- 11–13 · padrão do catálogo: 2 na janela de 60 min, contado por operador
  v1 := public.fn_ocorrencia_disparar('SEP.ENDERECO_INCORRETO',
        jsonb_build_object('empresa_id', e, 'armazem_id', a, 'valor_lido', 'B-01', 'valor_esperado', 'B-02', 'chave', 'qa-f1-ev-1'));
  insert into r values (11, '1ª leitura errada do operador aguarda repetição (não conta o evento do supervisor)',
    v1->>'resultado' = 'AGUARDANDO_REPETICAO' and (v1->>'eventos_na_janela')::int = 1, v1::text);

  v2 := public.fn_ocorrencia_disparar('SEP.ENDERECO_INCORRETO',
        jsonb_build_object('empresa_id', e, 'armazem_id', a, 'valor_lido', 'B-03', 'valor_esperado', 'B-04'));
  select * into o from ocorrencia_operacional where id = (v2->>'ocorrencia_id')::uuid;
  select count(*) into n from ocorrencia_evento where ocorrencia_id = o.id;
  insert into r values (12, '2ª na janela abre a ocorrência com os 2 eventos ligados, origem COLETOR',
    v2->>'resultado' = 'OCORRENCIA_CRIADA' and o.qtd_eventos_agrupados = 2 and n = 2 and o.origem = 'COLETOR'
    and o.evento_codigo = 'SEP.ENDERECO_INCORRETO' and o.chave_agrupamento like 'OPERADOR:%' and o.natureza = 'TRATAR'
    and o.etapa_ocorrencia::text = 'SEPARACAO',
    v2::text || ' / eventos ' || n);
  insert into ctx values ('oc_janela', o.id, null);

  v3 := public.fn_ocorrencia_disparar('SEP.ENDERECO_INCORRETO',
        jsonb_build_object('empresa_id', e, 'armazem_id', a, 'valor_lido', 'B-05', 'valor_esperado', 'B-06'));
  select * into o from ocorrencia_operacional where id = (select id from ctx where k = 'oc_janela');
  insert into r values (13, '3ª na janela soma na mesma ocorrência aberta',
    v3->>'resultado' = 'OCORRENCIA_AGRUPADA' and v3->>'ocorrencia_id' = o.id::text and o.qtd_eventos_agrupados = 3, v3::text);

  -- 14 · reenvio da fila offline
  vd := public.fn_ocorrencia_disparar('SEP.ENDERECO_INCORRETO',
        jsonb_build_object('empresa_id', e, 'armazem_id', a, 'valor_lido', 'B-01', 'chave', 'qa-f1-ev-1'));
  select count(*) into n from ocorrencia_evento where chave_idempotencia = 'qa-f1-ev-1';
  insert into r values (14, 'reenvio com a mesma chave devolve o já decidido sem novo evento',
    (vd->>'duplicado')::boolean and vd->>'evento_id' = v1->>'evento_id' and n = 1, vd::text);

  -- 15 · operador não escreve direto nas tabelas
  begin
    insert into ocorrencia_evento (tenant_id, evento_codigo, resultado) values ('f89963dc-9afc-49be-8b70-3559c9fd80bd', 'MANUAL', 'X');
    insert into r values (15, 'gravação direta em eventos e regras é negada', false, 'passou');
  exception when others then
    begin
      insert into ocorrencia_regra (tenant_id, evento_codigo, resultado) values ('f89963dc-9afc-49be-8b70-3559c9fd80bd', 'MANUAL', 'TRATAR');
      insert into r values (15, 'gravação direta em eventos e regras é negada', false, 'regra passou');
    exception when others then
      insert into r values (15, 'gravação direta em eventos e regras é negada', sqlerrm like '%permission denied%', sqlerrm);
    end;
  end;
end $$;
reset role;

-- Supervisor: o evento antigo dele ficou fora da janela; outro agora só conta 1
set local role authenticated;
select set_config('request.jwt.claims', json_build_object('sub', 'e03fe221-c0fc-4316-b2ee-d0a86a30df27', 'role', 'authenticated')::text, true);
do $$
declare v jsonb;
begin
  v := public.fn_ocorrencia_disparar('SEP.ENDERECO_INCORRETO',
        jsonb_build_object('empresa_id', '2f27f355-5bf3-4cbc-84b5-186101d348c8', 'armazem_id', '156a8a02-683a-420c-9bf2-b647a1ee486d', 'valor_lido', 'A-09'));
  insert into r values (16, 'evento de 2 h atrás não entra na janela de 60 min',
    (select txt from ctx where k = 'jose_antigo') = 'AGUARDANDO_REPETICAO' and v->>'resultado' = 'AGUARDANDO_REPETICAO'
    and (v->>'eventos_na_janela')::int = 1, v::text);

  -- 17 · resolver a ocorrência fecha o ciclo: a próxima leitura errada recomeça a contagem
  perform public.rpc_ocorrencia_operacional_alterar_status((select id from ctx where k = 'oc_janela'), 'RESOLVIDA', 'Operador orientado');
end $$;
reset role;

set local role authenticated;
select set_config('request.jwt.claims', json_build_object('sub', 'be362e52-0d85-4877-b7ba-fa6a35d0d2d4', 'role', 'authenticated')::text, true);
do $$
declare v jsonb;
begin
  v := public.fn_ocorrencia_disparar('SEP.ENDERECO_INCORRETO',
        jsonb_build_object('empresa_id', '2f27f355-5bf3-4cbc-84b5-186101d348c8', 'armazem_id', '156a8a02-683a-420c-9bf2-b647a1ee486d', 'valor_lido', 'B-07'));
  insert into r values (17, 'depois de resolvida, nova leitura errada recomeça a contagem',
    v->>'resultado' = 'AGUARDANDO_REPETICAO' and (v->>'eventos_na_janela')::int = 1, v::text);
end $$;
reset role;

-- Casos como admin (configura regras)
set local role authenticated;
select set_config('request.jwt.claims', json_build_object('sub', '76b3e2a3-ba8d-4571-9c4f-4dcd058ebb92', 'role', 'authenticated')::text, true);
do $$
declare
  t uuid := 'f89963dc-9afc-49be-8b70-3559c9fd80bd';
  e uuid := '2f27f355-5bf3-4cbc-84b5-186101d348c8';
  a uuid := '156a8a02-683a-420c-9bf2-b647a1ee486d';
  v jsonb; v2 jsonb; n int; n0 int;
begin
  -- 18 · evento obrigatório não pode ser desligado
  begin
    perform public.rpc_ocorrencia_regra_salvar('SEP.CORTE', null, 'DESLIGADO');
    insert into r values (18, 'evento obrigatório recusa Desligado', false, 'passou');
  exception when others then insert into r values (18, 'evento obrigatório recusa Desligado', sqlerrm like '%OCORRENCIA_EVENTO_OBRIGATORIO%', sqlerrm); end;

  -- 19 · validação da janela; evento do banco ignora repetição
  begin
    perform public.rpc_ocorrencia_regra_salvar('ARMZ.ENDERECO_INCORRETO', null, 'TRATAR', 3, null);
    insert into r values (19, 'repetição sem janela é recusada; evento do banco fica com 1 por ocorrência', false, 'passou');
  exception when others then
    v := public.rpc_ocorrencia_regra_salvar('EXP.VOLUME_NF_DIVERGENTE', null, 'INFORMATIVA', 5, 30, 'OPERADOR');
    insert into r values (19, 'repetição sem janela é recusada; evento do banco fica com 1 por ocorrência',
      sqlerrm like '%OCORRENCIA_REGRA_INVALIDA%' and (v->'regra'->>'limite_ocorrencias')::int = 1 and v->'regra'->>'janela_minutos' is null,
      sqlerrm || ' / ' || v::text);
  end;

  perform public.rpc_ocorrencia_regra_salvar('EXP.VOLUME_NF_DIVERGENTE', a, 'TRATAR', 1, null, null, null, 'ALTA', 2);

  -- 21 · Só evento: registra, não abre ocorrência
  perform public.rpc_ocorrencia_regra_salvar('SEP.PRODUTO_INCORRETO', null, 'SO_EVENTO');
  v := public.fn_ocorrencia_disparar('SEP.PRODUTO_INCORRETO', jsonb_build_object('empresa_id', e, 'armazem_id', a, 'valor_lido', '789'));
  v2 := public.fn_ocorrencia_disparar('SEP.PRODUTO_INCORRETO', jsonb_build_object('empresa_id', e, 'armazem_id', a, 'valor_lido', '789'));
  insert into r values (21, 'regra "Só registrar": eventos gravados, nenhuma ocorrência',
    v->>'resultado' = 'SO_EVENTO' and v2->>'resultado' = 'SO_EVENTO'
    and not exists (select 1 from ocorrencia_operacional where evento_codigo = 'SEP.PRODUTO_INCORRETO'), v2::text);

  -- 22 · Desligado: nada é gravado
  perform public.rpc_ocorrencia_regra_salvar('INV.ENDERECO_INCORRETO', null, 'DESLIGADO');
  select count(*) into n0 from ocorrencia_evento where evento_codigo = 'INV.ENDERECO_INCORRETO';
  v := public.fn_ocorrencia_disparar('INV.ENDERECO_INCORRETO', jsonb_build_object('empresa_id', e, 'valor_lido', 'C-01'));
  select count(*) into n from ocorrencia_evento where evento_codigo = 'INV.ENDERECO_INCORRETO';
  insert into r values (22, 'regra "Desligado": não grava evento', v->>'resultado' = 'DESLIGADO' and n = n0, v::text);

  -- 23 · 3 vezes em 120 min
  perform public.rpc_ocorrencia_regra_salvar('ARMZ.ENDERECO_INCORRETO', null, 'TRATAR', 3, 120, 'OPERADOR', null, null, null);
  v := public.fn_ocorrencia_disparar('ARMZ.ENDERECO_INCORRETO', jsonb_build_object('empresa_id', e, 'armazem_id', a, 'valor_lido', 'D-01'));
  v := public.fn_ocorrencia_disparar('ARMZ.ENDERECO_INCORRETO', jsonb_build_object('empresa_id', e, 'armazem_id', a, 'valor_lido', 'D-02',
         'ocorrido_em', (now() - interval '90 minutes')::text));
  v2 := public.fn_ocorrencia_disparar('ARMZ.ENDERECO_INCORRETO', jsonb_build_object('empresa_id', e, 'armazem_id', a, 'valor_lido', 'D-03'));
  insert into r values (23, 'regra 3 em 120 min: 2 aguardam, a 3ª abre a ocorrência',
    v->>'resultado' = 'AGUARDANDO_REPETICAO' and v2->>'resultado' = 'OCORRENCIA_CRIADA' and (v2->>'eventos_na_janela')::int = 3, v2::text);

  -- 24 · restaurar o padrão apaga a regra e guarda o histórico
  v := public.rpc_ocorrencia_regra_restaurar('ARMZ.ENDERECO_INCORRETO', null);
  select count(*) into n from ocorrencia_regra_historico where evento_codigo = 'ARMZ.ENDERECO_INCORRETO';
  insert into r values (24, 'restaurar o padrão remove a regra e registra antes/depois',
    (v->>'restaurada')::boolean and n = 2 and not exists (select 1 from ocorrencia_regra where evento_codigo = 'ARMZ.ENDERECO_INCORRETO'),
    v::text || ' / histórico ' || n);
end $$;
reset role;

-- 20 · (dono do banco: a rotina é interna) regra de todos os armazéns × regra do armazém
do $$
declare
  t uuid := 'f89963dc-9afc-49be-8b70-3559c9fd80bd';
  e uuid := '2f27f355-5bf3-4cbc-84b5-186101d348c8';
  a uuid := '156a8a02-683a-420c-9bf2-b647a1ee486d';
  u uuid := 'b7abd988-36a0-49ad-a09a-2fcdddadf10c';
begin
  perform public._fn_registrar_divergencia_volume_nf(
    jsonb_build_object('numero_pedido', 'QA-F1-2', 'wms_volumes', 1, 'nf_qtd_volumes', 2, 'regra', 'AVISAR'), t, e, null, u, 'teste F1', false);
  perform public._fn_registrar_divergencia_volume_nf(
    jsonb_build_object('numero_pedido', 'QA-F1-3', 'wms_volumes', 1, 'nf_qtd_volumes', 2, 'regra', 'AVISAR'), t, e, a, u, 'teste F1', false);
  insert into r values (20, 'regra de todos os armazéns = informativa; regra do armazém = a tratar, ALTA, 2 h',
    exists (select 1 from ocorrencia_operacional where observacao like 'Volumes do pedido QA-F1-2%' and natureza = 'INFORMATIVA'
              and vencimento_sla_em is null and regra_id is not null)
    and exists (select 1 from ocorrencia_operacional where observacao like 'Volumes do pedido QA-F1-3%' and natureza = 'TRATAR'
              and prioridade::text = 'ALTA' and abs(extract(epoch from vencimento_sla_em - criado_em) - 7200) < 5),
    (select string_agg(observacao || ' → ' || natureza || ' ' || prioridade || ' ' || coalesce(vencimento_sla_em::text, 'sem prazo'), ' | ')
       from ocorrencia_operacional where observacao like 'Volumes do pedido QA-F1-%'));
end $$;

select json_agg(r order by n) from r;
rollback;
