-- Abastecimento de picking com HU (plano de 11/12/2026) · parte 1: tipo REATIVO.
-- Arquivo próprio: valor novo de enum não pode ser usado na mesma transação em que é criado.
ALTER TYPE public.enum_tipo_abastecimento ADD VALUE IF NOT EXISTS 'REATIVO';
