-- =====================================================================
-- 2026-11-29 · Inventário · Onda 2 (6/6) · Funções fechadas para o usuário logado (ponto 10)
--
-- Antes: três funções sem uso nas telas podiam ser chamadas por qualquer usuário
-- logado pela API: fn_inventario_finalizar_conferencia_endereco (grava contagem
-- sem checar status), fn_criar_inventario (versão antiga) e
-- processar_movimento_estoque (grava ajuste de estoque a partir de qualquer execução).
-- Agora: só o próprio banco e o service_role as executam.
--
-- Cuidado tratado aqui: o gatilho trg_tarefa_execucao_estoque chama
-- processar_movimento_estoque com o papel de quem grava a execução — e a
-- conferência de entrada (finalizar_conferencia_entrada_item, SECURITY INVOKER)
-- grava como usuário logado. Por isso a função do gatilho passa a rodar como dona
-- (SECURITY DEFINER) antes do REVOKE; o corpo não muda. As demais chamadoras
-- (contagens, divergência, separação PDV, mudança de picking, cancelamento de
-- armazenagem) já são SECURITY DEFINER.
-- Reversão: supabase/deploy/inventario_onda2/99_reversao.sql
-- =====================================================================

ALTER FUNCTION public.trg_tarefa_execucao_estoque() SECURITY DEFINER;

REVOKE EXECUTE ON FUNCTION public.processar_movimento_estoque(uuid) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.processar_movimento_estoque(uuid) TO service_role;

REVOKE EXECUTE ON FUNCTION public.fn_inventario_finalizar_conferencia_endereco(uuid, uuid, uuid, numeric, text, date, date, uuid, uuid) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.fn_inventario_finalizar_conferencia_endereco(uuid, uuid, uuid, numeric, text, date, date, uuid, uuid) TO service_role;

REVOKE EXECUTE ON FUNCTION public.fn_criar_inventario(uuid, uuid, uuid, uuid, text, enum_tipo_inventario, enum_execucao_inventario, uuid, uuid, uuid, uuid, integer, uuid) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.fn_criar_inventario(uuid, uuid, uuid, uuid, text, enum_tipo_inventario, enum_execucao_inventario, uuid, uuid, uuid, uuid, integer, uuid) TO service_role;
