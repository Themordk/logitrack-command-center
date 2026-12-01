-- Reversão de 20261201171000_drop_indices_duplicados (rodar comando a comando, fora de transação)
CREATE UNIQUE INDEX CONCURRENTLY IF NOT EXISTS idx_armazem_tv_token ON public.armazem USING btree (tv_token);
CREATE UNIQUE INDEX CONCURRENTLY IF NOT EXISTS uq_hu_codigo_tenant ON public.hu USING btree (tenant_id, codigo_hu);
CREATE INDEX CONCURRENTLY IF NOT EXISTS idx_mov_entrada_doc_doc ON public.movimento_entrada_documento USING btree (documento_entrada_id);
CREATE INDEX CONCURRENTLY IF NOT EXISTS idx_mov_entrada_doc_mov ON public.movimento_entrada_documento USING btree (movimento_entrada_id);
CREATE INDEX CONCURRENTLY IF NOT EXISTS idx_mov_entrada_item_mov ON public.movimento_entrada_item USING btree (movimento_entrada_id);
CREATE INDEX CONCURRENTLY IF NOT EXISTS idx_movimento_entrada_item_tenant ON public.movimento_entrada_item USING btree (tenant_id);
CREATE INDEX CONCURRENTLY IF NOT EXISTS idx_onda_item_tenant ON public.movimento_saida_item USING btree (tenant_id);
CREATE INDEX CONCURRENTLY IF NOT EXISTS idx_execucao_tarefa ON public.tarefa_execucao USING btree (tarefa_id);
