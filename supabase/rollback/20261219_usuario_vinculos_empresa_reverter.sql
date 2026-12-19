-- Reversão de 20261219120000_usuario_vinculos_empresa.sql (19/12/2026).
-- Tira a conferência de armazém, turno e zona no cadastro de usuário. Nenhum dado é alterado.
BEGIN;
DROP TRIGGER IF EXISTS trg_usuario_vinculos_empresa ON public.usuario;
DROP FUNCTION IF EXISTS public._fn_usuario_validar_vinculos();
COMMIT;
