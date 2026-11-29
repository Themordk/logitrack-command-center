-- Testes no QA · permissões por ação da Operação (20261129180000_permissoes_acoes_operacao)
-- NUNCA rodar em produção. Cada bloco roda sozinho (begin … rollback) e não grava nada.
--
-- A checagem (_fn_exigir_acao) olha o texto do comando do cliente (current_query()):
-- por isso cada bloco precisa ser enviado como um comando separado, e o bloco de
-- "chamada aninhada" não pode citar o nome da ação no próprio texto.
--
-- Ajuste os ids abaixo para registros do tenant de teste. Resultado de 29/11/2026
-- (QA, tenant corelogitrack, usuário JOSE · perfil SUPERVISOR): 13 de 13 casos ok.

-- Bloco 1 · chamada direta sem permissão é recusada; com permissão grava
begin;
create temp table r(caso text, ok boolean, obs text) on commit drop;
grant all on r to authenticated;
delete from perfil_permissao pp using permissao p, modulo m, perfil pf, tenant t
 where pp.permissao_id = p.id and p.modulo_id = m.id and pp.perfil_id = pf.id and pf.tenant_id = t.id
   and t.slug = 'corelogitrack' and pf.nome = 'SUPERVISOR'
   and m.codigo in ('web.atividades.mov-saida.prioridade', 'web.atividades.inventario.pausar',
                    'web.atividades.mov-saida.retirar', 'web.atividades.mov-saida.abastecer',
                    'web.atividades.abastecimento.gerar');
set local role authenticated;
select set_config('request.jwt.claims', json_build_object('sub', '<auth_user_id do supervisor>', 'role', 'authenticated')::text, true);
do $$
declare v jsonb;
begin
  begin perform public.rpc_onda_definir_prioridade('<onda>', 'ALTA');
    insert into r values ('prioridade sem permissão é recusada', false, 'passou');
  exception when others then insert into r values ('prioridade sem permissão é recusada', sqlerrm like '%ACAO_SEM_PERMISSAO%', sqlerrm); end;

  begin perform public.retirar_onda_separacao((select tenant_id from movimento_saida where id = '<onda>'), '<onda>', '<usuario_id>');
    insert into r values ('retirar onda (função existente) sem permissão é recusada', false, 'passou');
  exception when others then insert into r values ('retirar onda (função existente) sem permissão é recusada', sqlerrm like '%ACAO_SEM_PERMISSAO%', sqlerrm); end;

  begin perform public.rpc_inventario_liberar_ou_pausar('<inventario>', 'EM_ANALISE');
    insert into r values ('pausar inventário sem permissão é recusado', false, 'passou');
  exception when others then insert into r values ('pausar inventário sem permissão é recusado', sqlerrm like '%ACAO_SEM_PERMISSAO%', sqlerrm); end;

  v := public.rpc_inventario_liberar_ou_pausar('<inventario>', 'EM_CONTAGEM');
  insert into r values ('liberar inventário com permissão grava', (v->>'sucesso')::boolean, v::text);

  begin perform public.rpc_ocorrencia_operacional_alterar_status('<ocorrencia ABERTA>', 'EM_INVESTIGACAO', 'teste QA');
    insert into r values ('investigar ocorrência com permissão grava',
      (select status::text = 'EM_INVESTIGACAO' from ocorrencia_operacional where id = '<ocorrencia ABERTA>'), 'ok');
  exception when others then insert into r values ('investigar ocorrência com permissão grava', false, sqlerrm); end;

  -- simular abastecimento (p_simular = true) não exige permissão; gerar exige.
  -- fn_gerar_abastecimento captura a exceção e devolve {sucesso:false, codigo:ERRO_INTERNO, mensagem:'{"codigo":"ACAO_SEM_PERMISSAO",…}'}
  v := public.fn_gerar_abastecimento((select tenant_id from movimento_saida where id = '<onda>'), (select empresa_id from movimento_saida where id = '<onda>'),
                                     null, 'CORRETIVO', '<usuario_id>', false, '[]'::jsonb);
  insert into r values ('gerar abastecimento sem permissão é recusado', v->>'mensagem' like '%ACAO_SEM_PERMISSAO%', v::text);

  begin perform public.rpc_abastecimento_cancelar(gen_random_uuid());
    insert into r values ('cancelar abastecimento com permissão chega na regra', false, 'passou');
  exception when others then insert into r values ('cancelar abastecimento com permissão chega na regra', sqlerrm like '%ABASTECIMENTO_NAO_ENCONTRADO%', sqlerrm); end;

  begin perform public.rpc_movimento_entrada_retirar_conferencia(gen_random_uuid());
    insert into r values ('retirar conferência com permissão chega na regra', false, 'passou');
  exception when others then insert into r values ('retirar conferência com permissão chega na regra', sqlerrm like '%MOVIMENTO_NAO_ENCONTRADO%', sqlerrm); end;
end $$;
select json_agg(r) from r;
rollback;

-- Bloco 2 · sem usuário (cron / service_role) não exige permissão
begin;
do $$ begin perform public._fn_exigir_acao('rpc_onda_definir_prioridade', array['x:EXECUTE'], 'teste'); raise notice 'ok: sem usuário não exige'; end $$;
rollback;

-- Bloco 3 · chamada aninhada (outra função chama a ação) não exige permissão
create schema if not exists qa;
create or replace function qa.fn_teste_acao_aninhada(p_onda uuid) returns jsonb
language plpgsql security definer set search_path to public as $$
begin
  return public.rpc_onda_definir_prioridade(p_onda, 'ALTA');
end $$;
grant usage on schema qa to authenticated;
grant execute on function qa.fn_teste_acao_aninhada(uuid) to authenticated;
-- (enviar como comando separado: o texto não pode citar a ação)
begin;
delete from perfil_permissao pp using permissao p, modulo m, perfil pf, tenant t
 where pp.permissao_id = p.id and p.modulo_id = m.id and pp.perfil_id = pf.id and pf.tenant_id = t.id
   and t.slug = 'corelogitrack' and pf.nome = 'SUPERVISOR' and m.codigo = 'web.atividades.mov-saida.prioridade';
set local role authenticated;
select set_config('request.jwt.claims', json_build_object('sub', '<auth_user_id do supervisor>', 'role', 'authenticated')::text, true);
select qa.fn_teste_acao_aninhada('<onda>') as aninhada_sem_permissao;  -- esperado {"sucesso": true}
rollback;
