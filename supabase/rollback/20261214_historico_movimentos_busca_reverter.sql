-- Reversão de 20261214213000_historico_movimentos_busca_sku_hu_lote.sql
-- Antes: voltar o frontend para a versão que chama rpc_historico_movimento_com_saldo (ela não foi alterada).
-- Em produção, o índice sai fora de transação: DROP INDEX CONCURRENTLY IF EXISTS public.ix_estoque_movimento_lote_criado;
DROP FUNCTION IF EXISTS public.rpc_relatorio_historico_movimentos(date, date, text, text, uuid, smallint, uuid, integer, integer, integer, integer);
DROP INDEX IF EXISTS public.ix_estoque_movimento_lote_criado;
