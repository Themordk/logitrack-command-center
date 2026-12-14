-- Movimentos verticais · parte 7: ajustes finais (caminho de busca fixo e índices).
-- Em PRODUÇÃO, os três índices de estoque_movimento devem ser criados fora de transação, com CONCURRENTLY
-- (ver README · passo 3), para não travar a gravação de estoque durante a criação.

ALTER FUNCTION public._fn_mistura_codigo(jsonb, jsonb, jsonb) SET search_path TO 'public';
ALTER FUNCTION public._fn_mistura_mensagem(text, text) SET search_path TO 'public';
ALTER FUNCTION public._fn_armazem_config_campos() SET search_path TO 'public';
ALTER FUNCTION public._fn_armazem_config_catalogo() SET search_path TO 'public';
ALTER FUNCTION public._fn_mov_falha(text, text, jsonb) SET search_path TO 'public';
ALTER FUNCTION public._fn_mov_erro_json(text, text) SET search_path TO 'public';
ALTER FUNCTION public._fn_mov_regra_motivo(jsonb, uuid, uuid, text) SET search_path TO 'public';
REVOKE ALL ON FUNCTION public._fn_mov_regra_motivo(jsonb, uuid, uuid, text) FROM PUBLIC, anon, authenticated;

-- Desfazer e indicadores consultam o ledger por endereço/HU e data
CREATE INDEX IF NOT EXISTS ix_estoque_movimento_end_origem_criado ON public.estoque_movimento (endereco_origem_id, criado_em);
CREATE INDEX IF NOT EXISTS ix_estoque_movimento_end_destino_criado ON public.estoque_movimento (endereco_destino_id, criado_em);
CREATE INDEX IF NOT EXISTS ix_estoque_movimento_hu_criado ON public.estoque_movimento (hu_id, criado_em)
  WHERE hu_id IS NOT NULL AND hu_id <> '00000000-0000-0000-0000-000000000000'::uuid;
CREATE INDEX IF NOT EXISTS ix_mov_operacao_armazem_criado ON public.mov_operacao (armazem_id, created_at);
CREATE INDEX IF NOT EXISTS ix_armazem_config_evento_armazem ON public.armazem_config_evento (armazem_id, alterado_em DESC);
CREATE INDEX IF NOT EXISTS ix_ordem_movimentacao_armazem ON public.ordem_movimentacao (armazem_id, numero DESC);
