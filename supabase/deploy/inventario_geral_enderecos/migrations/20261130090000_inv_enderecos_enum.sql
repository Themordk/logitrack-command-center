-- =====================================================================
-- 2026-11-30 · Inventário geral por endereço (1/6) · Status "Em apuração"
-- Valor novo do enum em migration própria (o Postgres não deixa usar o valor
-- na mesma transação em que ele é criado).
-- Reversão: não há como remover valor de enum; o valor fica sem uso.
-- =====================================================================
ALTER TYPE public.enum_status_inventario ADD VALUE IF NOT EXISTS 'EM_APURACAO' AFTER 'EM_ANALISE';
