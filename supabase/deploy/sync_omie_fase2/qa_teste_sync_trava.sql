-- qa_teste_sync_trava — bateria da Fase 2, Etapa 1 (uma execução do sync por vez).
-- Roda só no QA (pwynobnbftqcqygjtrdk). Nunca em produção.
-- Cria uma sync_config de teste e desfaz tudo no fim (QA_DESFAZER).
-- Não chama cron_disparar_sync_entidade: no QA ele aponta para a URL das funções de PRODUÇÃO.
-- O filtro do disparador é conferido pela definição e pelo mesmo predicado aplicado à linha de teste.
--
-- Uso: select qa.fn_teste_sync_trava();

create schema if not exists qa;

create or replace function qa.fn_teste_sync_trava()
returns jsonb
language plpgsql
set search_path to 'public', 'integracao'
as $function$
declare
  v_casos  jsonb := '[]'::jsonb;
  v_falhas int := 0;
  v_ok     boolean;
  v_cfg    uuid;
  v_ten    uuid;
  v_emp    uuid;
  v_con    uuid;
  r        jsonb;
  r2       jsonb;
  v_exec   uuid;
  v_exec2  uuid;
  v_ate    timestamptz;
  v_b      boolean;
  v_def    text;
begin
  begin
    -- Arranjo: conexão ERP existente do QA (nenhum envio é feito; o disparador não é chamado).
    select ec.id, ec.tenant_id, ec.empresa_id into v_con, v_ten, v_emp
      from integracao.erp_conexao ec order by ec.id limit 1;
    if v_con is null then
      raise exception 'QA sem erp_conexao para o arranjo';
    end if;

    insert into integracao.sync_config (tenant_id, empresa_id, erp_conexao_id, modulo, entidade, ativo, intervalo_minutos)
    values (v_ten, v_emp, v_con, 'cadastros', 'qa_trava_teste', true, 1)
    returning id into v_cfg;

    -- 1 · trava desligada: permite e não grava nada
    r := public.integracao_sync_iniciar(v_ten, v_emp, 'qa_trava_teste');
    v_ok := (r->>'permitido')::boolean and not (r->>'trava')::boolean
            and (select em_execucao_ate is null and execucao_id is null from integracao.sync_config where id = v_cfg);
    v_casos := v_casos || jsonb_build_object('caso', '1 · trava desligada: permite e não grava', 'ok', v_ok, 'r', r);
    if not v_ok then v_falhas := v_falhas + 1; end if;

    -- 2 · trava ligada: pega a vez com TTL padrão de 300 s
    update integracao.sync_config set opcoes = '{"trava": true}' where id = v_cfg;
    r := public.integracao_sync_iniciar(v_ten, v_emp, 'qa_trava_teste');
    v_exec := (r->>'execucao_id')::uuid;
    select em_execucao_ate into v_ate from integracao.sync_config where id = v_cfg;
    v_ok := (r->>'permitido')::boolean and (r->>'trava')::boolean and v_exec is not null
            and (r->>'ttl_s')::int = 300 and v_ate = now() + interval '300 seconds';
    v_casos := v_casos || jsonb_build_object('caso', '2 · trava ligada: pega a vez (TTL 300 s)', 'ok', v_ok, 'r', r);
    if not v_ok then v_falhas := v_falhas + 1; end if;

    -- 3 · segunda execução com a vez ocupada: recusa EM_EXECUCAO
    r2 := public.integracao_sync_iniciar(v_ten, v_emp, 'qa_trava_teste');
    v_ok := not (r2->>'permitido')::boolean and r2->>'motivo' = 'EM_EXECUCAO'
            and (select execucao_id from integracao.sync_config where id = v_cfg) = v_exec;
    v_casos := v_casos || jsonb_build_object('caso', '3 · vez ocupada: recusa EM_EXECUCAO e mantém o dono', 'ok', v_ok, 'r', r2);
    if not v_ok then v_falhas := v_falhas + 1; end if;

    -- 4 · disparador v3 pula a configuração em execução
    v_def := pg_get_functiondef('public.cron_disparar_sync_entidade()'::regprocedure);
    v_ok := v_def like '%AND (sc.em_execucao_ate IS NULL OR sc.em_execucao_ate < now())%'
            and not exists (select 1 from integracao.sync_config sc
                             where sc.id = v_cfg and sc.ativo
                               and (sc.em_execucao_ate is null or sc.em_execucao_ate < now()));
    v_casos := v_casos || jsonb_build_object('caso', '4 · disparador v3 não dispara configuração em execução', 'ok', v_ok);
    if not v_ok then v_falhas := v_falhas + 1; end if;

    -- 5 · renovar: id alheio não renova; o dono renova com TTL pedido
    v_b := public.integracao_sync_renovar(gen_random_uuid(), 120);
    v_ok := not v_b;
    v_b := public.integracao_sync_renovar(v_exec, 120);
    v_ok := v_ok and v_b and (select em_execucao_ate from integracao.sync_config where id = v_cfg) = now() + interval '120 seconds';
    v_casos := v_casos || jsonb_build_object('caso', '5 · renovar: só o dono renova', 'ok', v_ok);
    if not v_ok then v_falhas := v_falhas + 1; end if;

    -- 6 · TTL fica entre 60 e 900 s
    perform public.integracao_sync_renovar(v_exec, 5);
    v_ok := (select em_execucao_ate from integracao.sync_config where id = v_cfg) = now() + interval '60 seconds';
    perform public.integracao_sync_renovar(v_exec, 5000);
    v_ok := v_ok and (select em_execucao_ate from integracao.sync_config where id = v_cfg) = now() + interval '900 seconds';
    v_casos := v_casos || jsonb_build_object('caso', '6 · TTL limitado a 60–900 s', 'ok', v_ok);
    if not v_ok then v_falhas := v_falhas + 1; end if;

    -- 7 · finalizar: id alheio não solta; o dono solta e a próxima pega
    v_b := public.integracao_sync_finalizar(gen_random_uuid());
    v_ok := not v_b and (select execucao_id from integracao.sync_config where id = v_cfg) = v_exec;
    v_b := public.integracao_sync_finalizar(v_exec);
    v_ok := v_ok and v_b
            and (select em_execucao_ate is null and execucao_id is null from integracao.sync_config where id = v_cfg);
    r := public.integracao_sync_iniciar(v_ten, v_emp, 'qa_trava_teste');
    v_ok := v_ok and (r->>'permitido')::boolean and (r->>'execucao_id')::uuid is distinct from v_exec;
    v_exec := (r->>'execucao_id')::uuid;
    v_casos := v_casos || jsonb_build_object('caso', '7 · finalizar: só o dono solta; a próxima pega', 'ok', v_ok);
    if not v_ok then v_falhas := v_falhas + 1; end if;

    -- 8 · execução derrubada (546): a vez vence sozinha; a antiga não renova nem solta a nova
    update integracao.sync_config set em_execucao_ate = now() - interval '1 second' where id = v_cfg;
    r := public.integracao_sync_iniciar(v_ten, v_emp, 'qa_trava_teste');
    v_exec2 := (r->>'execucao_id')::uuid;
    v_ok := (r->>'permitido')::boolean and v_exec2 is not null and v_exec2 <> v_exec
            and not public.integracao_sync_renovar(v_exec, 300)
            and not public.integracao_sync_finalizar(v_exec)
            and (select execucao_id from integracao.sync_config where id = v_cfg) = v_exec2;
    v_casos := v_casos || jsonb_build_object('caso', '8 · vez vencida é retomada; a execução antiga não interfere', 'ok', v_ok);
    if not v_ok then v_falhas := v_falhas + 1; end if;
    perform public.integracao_sync_finalizar(v_exec2);

    -- 9 · TTL pela configuração (opcoes.ttl_trava_s)
    update integracao.sync_config set opcoes = '{"trava": true, "ttl_trava_s": 180, "orcamento_ms": 90000}' where id = v_cfg;
    r := public.integracao_sync_iniciar(v_ten, v_emp, 'qa_trava_teste');
    v_ok := (r->>'ttl_s')::int = 180 and (r->'opcoes'->>'orcamento_ms')::int = 90000
            and (select em_execucao_ate from integracao.sync_config where id = v_cfg) = now() + interval '180 seconds';
    v_casos := v_casos || jsonb_build_object('caso', '9 · TTL e opções vêm de sync_config.opcoes', 'ok', v_ok, 'r', r);
    if not v_ok then v_falhas := v_falhas + 1; end if;
    perform public.integracao_sync_finalizar((r->>'execucao_id')::uuid);

    -- 10 · sem configuração: permite (a função de sync decide como hoje)
    r := public.integracao_sync_iniciar(v_ten, v_emp, 'qa_entidade_inexistente');
    v_ok := (r->>'permitido')::boolean and r->>'motivo' = 'SEM_CONFIG';
    v_casos := v_casos || jsonb_build_object('caso', '10 · sem configuração: permite (SEM_CONFIG)', 'ok', v_ok);
    if not v_ok then v_falhas := v_falhas + 1; end if;

    -- 11 · só service_role executa; o backup do disparador não é executável
    v_ok := not has_function_privilege('authenticated', 'public.integracao_sync_iniciar(uuid,uuid,text,integer)', 'EXECUTE')
        and not has_function_privilege('anon', 'public.integracao_sync_iniciar(uuid,uuid,text,integer)', 'EXECUTE')
        and not has_function_privilege('authenticated', 'public.integracao_sync_renovar(uuid,integer)', 'EXECUTE')
        and not has_function_privilege('authenticated', 'public.integracao_sync_finalizar(uuid)', 'EXECUTE')
        and has_function_privilege('service_role', 'public.integracao_sync_iniciar(uuid,uuid,text,integer)', 'EXECUTE')
        and has_function_privilege('service_role', 'public.integracao_sync_renovar(uuid,integer)', 'EXECUTE')
        and has_function_privilege('service_role', 'public.integracao_sync_finalizar(uuid)', 'EXECUTE')
        and not has_function_privilege('service_role', 'public.cron_disparar_sync_entidade_bkp_20261202()', 'EXECUTE')
        and not has_function_privilege('authenticated', 'public.cron_disparar_sync_entidade_bkp_20261202()', 'EXECUTE');
    v_casos := v_casos || jsonb_build_object('caso', '11 · permissões: só service_role; backup fechado', 'ok', v_ok);
    if not v_ok then v_falhas := v_falhas + 1; end if;

    -- 12 · usuário conectado (authenticated) é recusado pelo banco
    begin
      execute 'set local role authenticated';
      perform public.integracao_sync_iniciar(v_ten, v_emp, 'qa_trava_teste');
      v_ok := false;
      raise exception 'QA_SUB';
    exception
      when insufficient_privilege then v_ok := true;
      when others then if sqlerrm <> 'QA_SUB' then v_ok := false; end if;
    end;
    execute 'reset role';
    v_casos := v_casos || jsonb_build_object('caso', '12 · authenticated recebe permissão negada', 'ok', v_ok);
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

revoke all on function qa.fn_teste_sync_trava() from public, anon, authenticated;
