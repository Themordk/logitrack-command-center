-- Passo 1 do release em produção: rodar SOZINHO, fora de transação (CONCURRENTLY não roda dentro de BEGIN).
-- Não trava a gravação do ledger. Depois disso, o CREATE INDEX IF NOT EXISTS da migration não faz nada.
CREATE INDEX CONCURRENTLY IF NOT EXISTS ix_estoque_movimento_lote_criado
  ON public.estoque_movimento (tenant_id, lower(btrim(lote)), criado_em DESC)
  WHERE lote IS NOT NULL AND btrim(lote) <> '';

-- Conferência: o índice precisa estar válido (indisvalid = true). Se ficar inválido, apagar e criar de novo.
SELECT c.relname, i.indisvalid, pg_size_pretty(pg_relation_size(c.oid)) tamanho
  FROM pg_index i JOIN pg_class c ON c.oid = i.indexrelid
 WHERE c.relname = 'ix_estoque_movimento_lote_criado';
