-- Reversão · Ocorrências Fase 1 (20261208120000_ocorrencias_f1)
-- Volta ao estado da Fase 0. Rodar numa transação só. A Fase 0 continua aplicada.
-- Mantém as colunas novas de ocorrencia_operacional (evento_codigo, regra_id, origem, chave_agrupamento,
-- qtd_eventos_agrupados, ultimo_evento_em, perfil_responsavel_id): ninguém mais as preenche e não atrapalham.
-- Apaga as regras e o registro de eventos (dados criados só por esta fase).
-- O frontend da branch feat/ocorrencias-operacionais tem de voltar junto (menu "Ocorrências" e tela de regras).

begin;

-- 1. Gatilho de eventos e funções novas
drop trigger if exists trg_ocorrencia_evento_log on public.ocorrencia_operacional;
drop function if exists public._fn_ocorrencia_evento_log();
drop function if exists public.fn_ocorrencia_disparar(text, jsonb);
drop function if exists public.rpc_ocorrencia_regras_listar(uuid);
drop function if exists public.rpc_ocorrencia_regra_salvar(text, uuid, text, integer, integer, text, uuid, text, integer, uuid);
drop function if exists public.rpc_ocorrencia_regra_restaurar(text, uuid);

-- 2. Gatilho de padrões e provisionamento voltam às cópias de 08/12/2026
do $$
declare r record;
begin
  for r in select p.oid, p.proname from pg_proc p join pg_namespace n on n.oid = p.pronamespace
            where n.nspname = 'public' and p.proname in ('_fn_ocorrencia_aplicar_padroes_bkp_20261208', 'fn_provisionar_tenant_completo_bkp_20261208')
  loop
    execute replace(pg_get_functiondef(r.oid), '_bkp_20261208(', '(');
  end loop;
end $$;
revoke all on function public._fn_ocorrencia_aplicar_padroes() from public, anon, authenticated;

drop function if exists public._fn_ocorrencia_evento_do_contexto(text);
drop function if exists public._fn_ocorrencia_regra_efetiva(uuid, uuid, text);
drop function if exists public.fn_seed_modulos_ocorrencias(uuid);
drop function if exists public.fn_ocorrencia_acesso(uuid, text[], text);

-- 3. Menu: telas voltam aos grupos antigos; módulo de regras sai
update public.modulo set menu_grupo = 'operacao'
 where codigo = 'web.atividades.ocorrencias' or codigo like 'web.atividades.ocorrencias.%';
update public.modulo set menu_grupo = 'configuracoes'
 where codigo in ('web.config.motivos-ocorrencia', 'web.config.ocorrencia-sla');
delete from public.perfil_permissao pp using public.permissao p, public.modulo m
 where pp.permissao_id = p.id and p.modulo_id = m.id and m.codigo like 'web.ocorrencias.%';
delete from public.permissao p using public.modulo m where p.modulo_id = m.id and m.codigo like 'web.ocorrencias.%';
delete from public.modulo where codigo like 'web.ocorrencias.%';
delete from public.perfil_menu_config where menu_grupo = 'ocorrencias';

-- 4. Tabelas novas
drop table if exists public.ocorrencia_evento;
drop table if exists public.ocorrencia_regra_historico;
drop table if exists public.ocorrencia_regra;
drop table if exists public.ocorrencia_evento_catalogo;
drop index if exists public.ix_ocorrencia_operacional_agrupamento;

-- 5. Conferência (deve devolver tudo true antes do commit)
select
  not exists (select 1 from pg_trigger where tgname = 'trg_ocorrencia_evento_log')                       as sem_gatilho_eventos,
  position('PG_CONTEXT' in pg_get_functiondef('public._fn_ocorrencia_aplicar_padroes'::regproc)) = 0      as padroes_fase0,
  position('fn_seed_modulos_ocorrencias' in pg_get_functiondef('public.fn_provisionar_tenant_completo'::regproc)) = 0 as provisionamento_antigo,
  not exists (select 1 from public.modulo where menu_grupo = 'ocorrencias')                               as menu_antigo,
  to_regclass('public.ocorrencia_regra') is null                                                          as sem_regras;

commit;
