-- Reversão · Ocorrências Fase 2 (20261208160000_ocorrencias_f2)
-- Volta ao estado da Fase 1. Rodar numa transação só; o frontend da branch tem de voltar junto
-- (o coletor deixa de chamar fn_ocorrencia_disparar nas telas e o botão volta a aparecer sempre).
-- Ocorrências já abertas pelas 2 leituras novas continuam, com evento_codigo em texto.

begin;

drop function if exists public.rpc_coletor_ocorrencia_pontos(uuid);
drop function if exists public.rpc_ocorrencia_pontos_listar(uuid);
drop function if exists public.rpc_ocorrencia_ponto_salvar(text, uuid, boolean);
drop function if exists public.rpc_ocorrencia_ponto_restaurar(text, uuid);
drop function if exists public._fn_ocorrencia_pontos_efetivos(uuid, uuid);
drop table if exists public.ocorrencia_ponto_config;
drop table if exists public.ocorrencia_ponto_catalogo;
delete from public.ocorrencia_regra_historico where evento_codigo like 'PONTO:%';

-- Leituras novas: eventos e regras que apontam para elas saem antes do catálogo
delete from public.ocorrencia_evento where evento_codigo in ('ARMZ.PRODUTO_FORA_MOVIMENTO', 'INV.PRODUTO_INCORRETO');
delete from public.ocorrencia_regra where evento_codigo in ('ARMZ.PRODUTO_FORA_MOVIMENTO', 'INV.PRODUTO_INCORRETO');
delete from public.ocorrencia_evento_catalogo where codigo in ('ARMZ.PRODUTO_FORA_MOVIMENTO', 'INV.PRODUTO_INCORRETO');

select
  to_regclass('public.ocorrencia_ponto_config') is null                         as sem_pontos,
  to_regproc('public.rpc_coletor_ocorrencia_pontos') is null                    as sem_rpc_coletor,
  (select count(*) from public.ocorrencia_evento_catalogo) = 19                 as catalogo_fase1;

commit;
