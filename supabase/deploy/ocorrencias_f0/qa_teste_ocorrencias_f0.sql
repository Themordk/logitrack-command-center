-- Testes no QA · Ocorrências Fase 0 (20261207200000_ocorrencias_f0)
-- NUNCA rodar em produção. Um bloco só (begin … rollback): nada fica gravado.
-- Enviar como UM comando: _fn_exigir_acao lê current_query(), então o texto precisa citar as RPCs.
--
-- Ids do QA (pwynobnbftqcqygjtrdk), tenant corelogitrack:
--   JOSE (SUPERVISOR, pode resolver, não edita motivo) · PAULO (OPERADOR) · admin (acesso total)
--   empresa 2f27f355… · armazém 156a8a02… · produto 157a0843… no endereço 6aaa698a… (estoque 64891453…)
-- Isolamento: ocorrência criada no tenant qa-lms-alfa.

begin;
create temp table r(n int, caso text, ok boolean, obs text) on commit drop;
create temp table ctx(k text primary key, id uuid) on commit drop;
grant all on r, ctx to authenticated;

-- Arranjo (como dono do banco)
do $$
declare
  t uuid := 'f89963dc-9afc-49be-8b70-3559c9fd80bd';
  e uuid := '2f27f355-5bf3-4cbc-84b5-186101d348c8';
  v uuid;
  t_alfa uuid := '0a000000-0000-4000-a000-000000000001';
  e_alfa uuid;
begin
  insert into motivo_ocorrencia (tenant_id, empresa_id, descricao, etapa_ocorrencia, ativo, exige_observacao, tipo_ocorrencia_padrao, prioridade_padrao, categoria_padrao, sla_horas)
  values (t, e, 'QA F0 exige observação', 'RECEBIMENTO', true, true, 'FALTA', 'ALTA', 'CORRETIVA', 4) returning id into v;
  insert into ctx values ('m_obs', v);
  insert into motivo_ocorrencia (tenant_id, empresa_id, descricao, etapa_ocorrencia, ativo, acao_automatica, tipo_ocorrencia_padrao, prioridade_padrao, categoria_padrao)
  values (t, e, 'QA F0 bloqueia estoque', 'ARMAZENAGEM', true, 'BLOQUEAR_ESTOQUE', 'AVARIA', 'NORMAL', 'CORRETIVA') returning id into v;
  insert into ctx values ('m_bloq', v);
  insert into motivo_ocorrencia (tenant_id, empresa_id, descricao, etapa_ocorrencia, ativo, natureza_padrao, prioridade_padrao, categoria_padrao)
  values (t, e, 'QA F0 informativa', 'OUTROS', true, 'INFORMATIVA', 'NORMAL', 'CORRETIVA') returning id into v;
  insert into ctx values ('m_inf', v);
  insert into motivo_ocorrencia (tenant_id, empresa_id, descricao, etapa_ocorrencia, ativo, permite_corte, prioridade_padrao, categoria_padrao)
  values (t, e, 'QA F0 separação sem corte', 'SEPARACAO', true, false, 'NORMAL', 'CORRETIVA') returning id into v;
  insert into ctx values ('m_sem_corte', v);

  delete from ocorrencia_sla_config where tenant_id = t;
  insert into ocorrencia_sla_config (tenant_id, prioridade, sla_horas, ativo) values (t, 'NORMAL', 24, true);

  select id into e_alfa from empresa where tenant_id = t_alfa limit 1;
  insert into ocorrencia_operacional (tenant_id, empresa_id, etapa_ocorrencia, tipo_ocorrencia, status, prioridade, observacao)
  values (t_alfa, e_alfa, 'OUTROS', 'OUTROS', 'ABERTA', 'NORMAL', 'QA F0 outro cliente') returning id into v;
  insert into ctx values ('oc_alfa', v);
  insert into ctx values ('onda', (select id from movimento_saida where tenant_id = t limit 1));
end $$;

-- Casos como JOSE (supervisor)
set local role authenticated;
select set_config('request.jwt.claims', json_build_object('sub', 'e03fe221-c0fc-4316-b2ee-d0a86a30df27', 'role', 'authenticated')::text, true);
do $$
declare
  t uuid := 'f89963dc-9afc-49be-8b70-3559c9fd80bd';
  e uuid := '2f27f355-5bf3-4cbc-84b5-186101d348c8';
  a uuid := '156a8a02-683a-420c-9bf2-b647a1ee486d';
  p uuid := '157a0843-6702-4ce8-b626-6c9dacb025e6';
  en uuid := '6aaa698a-d2a3-403a-ade2-54af07964db0';
  est uuid := '64891453-0b98-4c02-a9cb-92e577aa1c75';
  u uuid := 'b7abd988-36a0-49ad-a09a-2fcdddadf10c';
  v jsonb; v2 jsonb; o record; id1 uuid; id_bloq uuid; disp0 numeric; bloq0 numeric; n int;
begin
  -- 1 · motivo exige observação
  v := public.registrar_ocorrencia_operacional(p_tenant_id => t, p_empresa_id => e, p_armazem_id => a, p_etapa_ocorrencia => 'RECEBIMENTO',
        p_tipo_ocorrencia => null, p_motivo_ocorrencia_id => (select id from ctx where k = 'm_obs'), p_usuario_criador_id => u);
  insert into r values (1, 'motivo que exige observação recusa sem texto', v->>'codigo' = 'MOTIVO_EXIGE_OBSERVACAO', v::text);

  -- 2 · padrões do motivo + prazo do motivo
  v := public.registrar_ocorrencia_operacional(p_tenant_id => t, p_empresa_id => e, p_armazem_id => a, p_etapa_ocorrencia => 'RECEBIMENTO',
        p_tipo_ocorrencia => null, p_motivo_ocorrencia_id => (select id from ctx where k = 'm_obs'), p_usuario_criador_id => u,
        p_observacao => 'Caixa chegou amassada');
  id1 := (v->>'ocorrencia_id')::uuid;
  select * into o from ocorrencia_operacional where id = id1;
  insert into r values (2, 'tipo/prioridade do motivo, natureza TRATAR e SLA de 4 h gravado',
    o.tipo_ocorrencia::text = 'FALTA' and o.prioridade::text = 'ALTA' and o.natureza = 'TRATAR'
    and abs(extract(epoch from o.vencimento_sla_em - o.criado_em) - 4*3600) < 5, v::text);

  -- 3 · idempotência
  v := public.registrar_ocorrencia_operacional(p_tenant_id => t, p_empresa_id => e, p_armazem_id => a, p_etapa_ocorrencia => 'SEPARACAO',
        p_tipo_ocorrencia => 'OUTROS', p_usuario_criador_id => u, p_chave_idempotencia => 'qa-f0-chave-1');
  v2 := public.registrar_ocorrencia_operacional(p_tenant_id => t, p_empresa_id => e, p_armazem_id => a, p_etapa_ocorrencia => 'SEPARACAO',
        p_tipo_ocorrencia => 'OUTROS', p_usuario_criador_id => u, p_chave_idempotencia => 'qa-f0-chave-1');
  select count(*) into n from ocorrencia_operacional where chave_idempotencia = 'qa-f0-chave-1';
  insert into r values (3, 'reenvio com a mesma chave não duplica', (v2->>'duplicada')::boolean and v->>'ocorrencia_id' = v2->>'ocorrencia_id' and n = 1, v2::text);

  -- 4 · SLA por prioridade (sem motivo) = 24 h
  select * into o from ocorrencia_operacional where id = (v->>'ocorrencia_id')::uuid;
  insert into r values (4, 'sem motivo usa SLA da prioridade NORMAL (24 h)',
    abs(extract(epoch from o.vencimento_sla_em - o.criado_em) - 24*3600) < 5, coalesce(o.vencimento_sla_em::text, 'sem prazo'));

  -- 5 · cancelamento de documento é informativo e sem prazo
  v := public.registrar_ocorrencia_operacional(p_tenant_id => t, p_empresa_id => e, p_armazem_id => a, p_etapa_ocorrencia => 'CANCELAMENTO',
        p_tipo_ocorrencia => 'CANCELAMENTO_DOCUMENTO', p_usuario_criador_id => u);
  select * into o from ocorrencia_operacional where id = (v->>'ocorrencia_id')::uuid;
  insert into r values (5, 'cancelamento de documento nasce INFORMATIVA, sem prazo', o.natureza = 'INFORMATIVA' and o.vencimento_sla_em is null, v::text);

  -- 6 · natureza padrão do motivo
  v := public.registrar_ocorrencia_operacional(p_tenant_id => t, p_empresa_id => e, p_armazem_id => a, p_etapa_ocorrencia => 'OUTROS',
        p_tipo_ocorrencia => null, p_motivo_ocorrencia_id => (select id from ctx where k = 'm_inf'), p_usuario_criador_id => u);
  insert into r values (6, 'natureza padrão do motivo (INFORMATIVA)', v->>'natureza' = 'INFORMATIVA', v::text);

  -- 7 · ação automática bloqueia num saldo só e guarda o que bloqueou
  select quantidade_disponivel, quantidade_bloqueada into disp0, bloq0 from estoque_geral where id = est;
  v := public.registrar_ocorrencia_operacional(p_tenant_id => t, p_empresa_id => e, p_armazem_id => a, p_etapa_ocorrencia => 'ARMAZENAGEM',
        p_tipo_ocorrencia => null, p_motivo_ocorrencia_id => (select id from ctx where k = 'm_bloq'), p_usuario_criador_id => u,
        p_produto_id => p, p_endereco_id => en, p_quantidade_esperada => 10, p_quantidade_real => 7);
  id_bloq := (v->>'ocorrencia_id')::uuid;
  insert into r values (7, 'BLOQUEAR_ESTOQUE bloqueia 3 un e registra na ocorrência',
    (select quantidade_disponivel = disp0 - 3 and quantidade_bloqueada = bloq0 + 3 from estoque_geral where id = est)
    and (select estoque_bloqueio_qtd = 3 and estoque_bloqueio_id = est from ocorrencia_operacional where id = id_bloq), v::text);

  -- 8 · mudar status não sobrescreve a observação; comentário vai ao histórico
  v := public.rpc_ocorrencia_operacional_alterar_status(id1, 'EM_INVESTIGACAO', 'Conferindo com o transportador');
  insert into r values (8, 'investigar mantém a observação original e grava o comentário no histórico',
    (select observacao = 'Caixa chegou amassada' from ocorrencia_operacional where id = id1)
    and exists (select 1 from ocorrencia_historico where ocorrencia_id = id1 and status_novo = 'EM_INVESTIGACAO' and observacao = 'Conferindo com o transportador'), v::text);

  -- 9 · comentar e complementar
  v := public.rpc_ocorrencia_comentar(id1, 'Fotos pedidas ao fornecedor');
  v2 := public.rpc_ocorrencia_complementar(id1, jsonb_build_object('lote', 'L-QA', 'quantidade_real', 8), 'Recontado');
  insert into r values (9, 'comentar e complementar gravam e deixam histórico',
    (v->>'sucesso')::boolean and (v2->>'sucesso')::boolean
    and (select lote = 'L-QA' and quantidade_real = 8 and quantidade_divergente = abs(quantidade_esperada - 8) from ocorrencia_operacional where id = id1)
    and (select count(*) from ocorrencia_historico where ocorrencia_id = id1 and (observacao = 'Fotos pedidas ao fornecedor' or observacao like 'Informações complementadas: %Recontado')) = 2,
    v2::text);

  -- 10 · campo não permitido
  begin perform public.rpc_ocorrencia_complementar(id1, jsonb_build_object('status', 'RESOLVIDA'), null);
    insert into r values (10, 'complementar recusa campo fora da lista', false, 'passou');
  exception when others then insert into r values (10, 'complementar recusa campo fora da lista', sqlerrm like '%OCORRENCIA_CAMPO_INVALIDO%', sqlerrm); end;

  -- 11 · cancelar exige justificativa
  begin perform public.rpc_ocorrencia_operacional_alterar_status(id1, 'CANCELADA', null);
    insert into r values (11, 'cancelar sem justificativa é recusado', false, 'passou');
  exception when others then insert into r values (11, 'cancelar sem justificativa é recusado', sqlerrm like '%OCORRENCIA_JUSTIFICATIVA_OBRIGATORIA%', sqlerrm); end;

  -- 12 · resolver libera o bloqueio
  v := public.rpc_ocorrencia_operacional_alterar_status(id_bloq, 'RESOLVIDA', 'Avaria descartada e saldo conferido');
  insert into r values (12, 'resolver libera o estoque bloqueado',
    (v->>'estoque_liberado')::numeric = 3
    and (select quantidade_disponivel = disp0 and quantidade_bloqueada = bloq0 from estoque_geral where id = est)
    and (select estoque_bloqueio_liberado_em is not null from ocorrencia_operacional where id = id_bloq), v::text);

  -- 13 · ocorrência encerrada não se altera
  begin perform public.rpc_ocorrencia_complementar(id_bloq, jsonb_build_object('lote', 'X'), null);
    insert into r values (13, 'complementar ocorrência resolvida é recusado', false, 'passou');
  exception when others then insert into r values (13, 'complementar ocorrência resolvida é recusado', sqlerrm like '%OCORRENCIA_ENCERRADA%', sqlerrm); end;

  -- 14, 15, 16 · escrita direta bloqueada
  begin update ocorrencia_operacional set observacao = 'x' where id = id1;
    insert into r values (14, 'update direto na ocorrência é negado', false, 'passou');
  exception when others then insert into r values (14, 'update direto na ocorrência é negado', sqlstate = '42501', sqlerrm); end;
  begin delete from ocorrencia_historico where ocorrencia_id = id1;
    insert into r values (15, 'apagar histórico é negado', false, 'passou');
  exception when others then insert into r values (15, 'apagar histórico é negado', sqlstate = '42501', sqlerrm); end;
  begin insert into ocorrencia_historico (tenant_id, ocorrencia_id, status_novo, observacao) values (t, id1, 'RESOLVIDA', 'forjado');
    insert into r values (16, 'inserir histórico direto é negado', false, 'passou');
  exception when others then insert into r values (16, 'inserir histórico direto é negado', sqlstate = '42501', sqlerrm); end;

  -- 17 · supervisor sem permissão de motivo não altera motivo
  update motivo_ocorrencia set descricao = 'alterado' where id = (select id from ctx where k = 'm_obs');
  get diagnostics n = row_count;
  insert into r values (17, 'supervisor sem permissão da tela não altera motivo', n = 0, n || ' linha(s)');

  -- 18 · isolamento
  select count(*) into n from ocorrencia_operacional where id = (select id from ctx where k = 'oc_alfa');
  insert into r values (18, 'não enxerga ocorrência de outro cliente', n = 0, n || ' linha(s)');

  -- 23 · anexo em ocorrência de outro cliente
  begin insert into ocorrencia_anexo (tenant_id, ocorrencia_id, storage_path, nome_arquivo, tipo_arquivo)
        values (t, (select id from ctx where k = 'oc_alfa'), 'x/y.jpg', 'y.jpg', 'image/jpeg');
    insert into r values (23, 'anexo em ocorrência de outro cliente é negado', false, 'passou');
  exception when others then insert into r values (23, 'anexo em ocorrência de outro cliente é negado', true, sqlerrm); end;
end $$;
reset role;

-- 20 · insert direto (como as 3 funções que não usam a função central) recebe os padrões
do $$
declare o record;
begin
  insert into ocorrencia_operacional (tenant_id, empresa_id, armazem_id, etapa_ocorrencia, tipo_ocorrencia, motivo_ocorrencia_id, status, prioridade, observacao)
  values ('f89963dc-9afc-49be-8b70-3559c9fd80bd', '2f27f355-5bf3-4cbc-84b5-186101d348c8', '156a8a02-683a-420c-9bf2-b647a1ee486d',
          'RECEBIMENTO', 'OUTROS', (select id from ctx where k = 'm_obs'), 'ABERTA', 'NORMAL', 'insert direto')
  returning * into o;
  insert into r values (20, 'insert direto recebe tipo, prioridade, natureza e prazo do motivo',
    o.tipo_ocorrencia::text = 'FALTA' and o.prioridade::text = 'ALTA' and o.natureza = 'TRATAR' and o.vencimento_sla_em is not null, o.tipo_ocorrencia || '/' || o.prioridade);
end $$;

-- Casos como PAULO (operador)
set local role authenticated;
select set_config('request.jwt.claims', json_build_object('sub', 'be362e52-0d85-4877-b7ba-fa6a35d0d2d4', 'role', 'authenticated')::text, true);
do $$
declare id1 uuid := (select id from ocorrencia_operacional where observacao = 'insert direto' limit 1);
begin
  begin perform public.rpc_ocorrencia_operacional_alterar_status(id1, 'RESOLVIDA', 'resolvido');
    insert into r values (21, 'operador não resolve ocorrência', false, 'passou');
  exception when others then insert into r values (21, 'operador não resolve ocorrência', sqlerrm like '%ACAO_SEM_PERMISSAO%', sqlerrm); end;
  begin perform public.rpc_ocorrencia_comentar(id1, 'comentário');
    insert into r values (21, 'operador não comenta no tratamento', false, 'passou');
  exception when others then insert into r values (21, 'operador não comenta no tratamento', sqlerrm like '%ACAO_SEM_PERMISSAO%', sqlerrm); end;
end $$;
reset role;

-- Casos como admin (acesso total)
set local role authenticated;
select set_config('request.jwt.claims', json_build_object('sub', '76b3e2a3-ba8d-4571-9c4f-4dcd058ebb92', 'role', 'authenticated')::text, true);
do $$
declare v jsonb; n int;
begin
  update motivo_ocorrencia set descricao = 'QA F0 exige observação (editado)' where id = (select id from ctx where k = 'm_obs');
  get diagnostics n = row_count;
  insert into r values (22, 'quem tem a permissão da tela altera motivo', n = 1, n || ' linha(s)');

  v := public.cortar_item_onda_web('f89963dc-9afc-49be-8b70-3559c9fd80bd', (select id from ctx where k = 'onda'),
        '157a0843-6702-4ce8-b626-6c9dacb025e6', (select id from ctx where k = 'm_sem_corte'), 'teste');
  insert into r values (19, 'corte pela web recusa motivo que não permite corte', v::text like '%MOTIVO_INVALIDO_CORTE%', v::text);
end $$;
reset role;

select json_agg(r order by n) from r;
rollback;
