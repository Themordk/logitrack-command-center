-- =====================================================================
-- 2026-11-30 · Inventário por endereço com escopo (1/2) · novo tipo
--   Inventário por subgrupo de produto. Fica numa migration própria porque um
--   valor novo de enum só pode ser usado depois do commit em que foi criado.
-- Reversão: o Postgres não remove valor de enum; o valor fica sem uso.
-- =====================================================================
ALTER TYPE public.enum_tipo_inventario ADD VALUE IF NOT EXISTS 'SUBGRUPO_PRODUTO' AFTER 'GRUPO_PRODUTO';
