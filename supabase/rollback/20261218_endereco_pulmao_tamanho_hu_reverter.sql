-- Reversão de 20261218220000_endereco_pulmao_exige_tamanho_hu.sql (18/12/2026).
-- Tira a exigência de "Maior HU aceita" no banco. Nenhum dado é alterado.
BEGIN;
DROP TRIGGER IF EXISTS trg_endereco_pulmao_tamanho_hu ON public.endereco;
DROP FUNCTION IF EXISTS public._fn_endereco_validar_tamanho_hu();
COMMIT;
