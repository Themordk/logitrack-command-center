-- Reversão · Ocorrências Fase 0 (20261207200000_ocorrencias_f0)
-- Volta funções, regras de acesso e restrições ao estado anterior. Mantém as colunas novas
-- (só com dados) e a limpeza dos motivos (padrões de corte/entrega e ação automática),
-- que não mudam comportamento do sistema antigo.
-- Rodar numa transação só. Testado no QA em bloco desfeito.

begin;

-- 1. Funções novas e gatilho de padrões saem
drop trigger if exists trg_ocorrencia_aplicar_padroes on public.ocorrencia_operacional;
drop function if exists public._fn_ocorrencia_aplicar_padroes();
drop function if exists public.rpc_ocorrencia_comentar(uuid, text);
drop function if exists public.rpc_ocorrencia_complementar(uuid, jsonb, text);

-- 2. Funções alteradas voltam das cópias _bkp_20261207
drop function if exists public.registrar_ocorrencia_operacional(uuid, uuid, uuid, text, text, uuid, uuid, uuid, uuid, uuid, uuid, text, uuid, uuid, numeric, numeric, text, date, text, text, text, text);
do $$
declare
  r record;
  v_nome text;
begin
  for r in
    select p.oid, p.proname from pg_proc p join pg_namespace n on n.oid = p.pronamespace
     where n.nspname = 'public' and p.proname like '%\_bkp\_20261207'
  loop
    v_nome := replace(r.proname, '_bkp_20261207', '');
    execute replace(pg_get_functiondef(r.oid), 'FUNCTION public.' || r.proname || '(', 'FUNCTION public.' || v_nome || '(');
  end loop;
end $$;
grant execute on function public.registrar_ocorrencia_operacional(uuid, uuid, uuid, text, text, uuid, uuid, uuid, uuid, uuid, uuid, text, uuid, uuid, numeric, numeric, text, date, text, text, text) to authenticated, service_role;
grant execute on function public.rpc_ocorrencia_operacional_alterar_status(uuid, text, text) to authenticated, service_role;
grant execute on function public.cortar_item_onda_web(uuid, uuid, uuid, uuid, text) to authenticated;
-- o liberar bloqueio só existe na versão nova; as cópias ficam para nova tentativa
drop function if exists public._fn_ocorrencia_liberar_bloqueio(uuid, uuid);

-- 3. Restrições que o código antigo não preenche
alter table public.ocorrencia_operacional
  drop constraint if exists ocorrencia_operacional_natureza_chk,
  alter column natureza drop not null;
alter table public.motivo_ocorrencia
  drop constraint if exists motivo_ocorrencia_acao_automatica_chk,
  alter column acao_automatica drop not null,
  alter column acao_automatica drop default,
  alter column permite_corte set default true,
  alter column impede_entrega set default true;

-- 4. Regras de acesso como em produção antes da Fase 0
drop policy if exists ocorrencia_operacional_leitura on public.ocorrencia_operacional;
create policy ocorrencia_operacional_tenant_isolation on public.ocorrencia_operacional for all
  using (tenant_id = (select u.tenant_id from usuario u where u.auth_user_id = auth.uid()));
drop policy if exists ocorrencia_historico_leitura on public.ocorrencia_historico;
create policy ocorrencia_historico_tenant_isolation on public.ocorrencia_historico for all
  using (tenant_id = (select u.tenant_id from usuario u where u.auth_user_id = auth.uid()));
drop policy if exists ocorrencia_anexo_leitura on public.ocorrencia_anexo;
drop policy if exists ocorrencia_anexo_inclusao on public.ocorrencia_anexo;
create policy ocorrencia_anexo_tenant_isolation on public.ocorrencia_anexo for all
  using (tenant_id = (select u.tenant_id from usuario u where u.auth_user_id = auth.uid()))
  with check (tenant_id = (select u.tenant_id from usuario u where u.auth_user_id = auth.uid()));
drop policy if exists motivo_ocorrencia_leitura on public.motivo_ocorrencia;
drop policy if exists motivo_ocorrencia_inclusao on public.motivo_ocorrencia;
drop policy if exists motivo_ocorrencia_alteracao on public.motivo_ocorrencia;
drop policy if exists motivo_ocorrencia_exclusao on public.motivo_ocorrencia;
create policy tenant_full_access on public.motivo_ocorrencia for all
  using (tenant_id = get_current_tenant()) with check (tenant_id = get_current_tenant());
drop policy if exists ocorrencia_sla_config_leitura on public.ocorrencia_sla_config;
drop policy if exists ocorrencia_sla_config_escrita on public.ocorrencia_sla_config;
create policy ocorrencia_sla_config_tenant_isolation on public.ocorrencia_sla_config for all
  using (tenant_id = (select u.tenant_id from usuario u where u.auth_user_id = auth.uid()));

grant select, insert, update, delete on public.ocorrencia_operacional, public.ocorrencia_historico,
  public.ocorrencia_anexo, public.motivo_ocorrencia, public.ocorrencia_sla_config to authenticated;

commit;
