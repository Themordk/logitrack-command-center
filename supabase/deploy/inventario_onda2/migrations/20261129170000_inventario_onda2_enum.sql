-- =====================================================================
-- 2026-11-29 · Inventário · Onda 2 (1/6) · Status CANCELADO
--
-- Valor novo do enum, sozinho nesta migration: o Postgres não deixa usar um
-- valor de enum na mesma transação em que ele foi criado.
-- Reversão: valor de enum não se remove; sem uso depois da 99_reversao.sql.
-- =====================================================================

ALTER TYPE public.enum_status_inventario ADD VALUE IF NOT EXISTS 'CANCELADO';
