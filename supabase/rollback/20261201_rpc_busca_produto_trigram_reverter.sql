-- Reversão de 20261201175000_rpc_busca_produto_trigram (voltar o frontend para a consulta direta antes)
DROP FUNCTION IF EXISTS public.rpc_buscar_produto(uuid, text, boolean, integer, integer);
DROP FUNCTION IF EXISTS public.rpc_buscar_produto_por_ean(text, uuid, integer);
