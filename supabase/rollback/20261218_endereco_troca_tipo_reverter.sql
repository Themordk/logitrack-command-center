-- Reversão de 20261218233000_endereco_troca_tipo_trava.sql (18/12/2026).
-- Tira a trava na troca do tipo do endereço. Nenhum dado é alterado. Volte o frontend antes:
-- a tela nova chama rpc_endereco_troca_tipo_verificar ao trocar o tipo.
BEGIN;
DROP TRIGGER IF EXISTS trg_endereco_troca_tipo ON public.endereco;
DROP FUNCTION IF EXISTS public._fn_endereco_validar_troca_tipo();
DROP FUNCTION IF EXISTS public.rpc_endereco_troca_tipo_verificar(uuid, text);
DROP FUNCTION IF EXISTS public._fn_endereco_troca_tipo_analise(uuid, uuid, text);
COMMIT;
