-- 20261201171000_drop_indices_duplicados
-- v1 (2026-12-01): remove 8 índices idênticos a outro índice da mesma tabela
-- (advisor duplicate_index). Mantido sempre o índice da constraint ou o mais usado.
-- Plano de performance de processamento, Fase 0, item 3.
-- Aplicado em produção comando a comando (DROP INDEX CONCURRENTLY não roda em transação).
-- Reversão: supabase/rollback/20261201_drop_indices_duplicados_reverter.sql

DROP INDEX CONCURRENTLY IF EXISTS public.idx_armazem_tv_token;              -- fica armazem_tv_token_key (constraint)
DROP INDEX CONCURRENTLY IF EXISTS public.uq_hu_codigo_tenant;               -- fica hu_tenant_id_codigo_hu_key (constraint)
DROP INDEX CONCURRENTLY IF EXISTS public.idx_mov_entrada_doc_doc;           -- fica idx_mov_entrada_doc_documento
DROP INDEX CONCURRENTLY IF EXISTS public.idx_mov_entrada_doc_mov;           -- fica idx_mov_entrada_doc_movimento
DROP INDEX CONCURRENTLY IF EXISTS public.idx_mov_entrada_item_mov;          -- fica idx_mov_entrada_item_movimento
DROP INDEX CONCURRENTLY IF EXISTS public.idx_movimento_entrada_item_tenant; -- fica idx_mov_entrada_item_tenant
DROP INDEX CONCURRENTLY IF EXISTS public.idx_onda_item_tenant;              -- fica idx_mov_saida_item_tenant
DROP INDEX CONCURRENTLY IF EXISTS public.idx_execucao_tarefa;               -- fica idx_tarefa_execucao_tarefa
