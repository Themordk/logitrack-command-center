-- Leituras da armazenagem pelo banco (plano de 11/12/2026) · parte 1: registro da sugestão.
-- O registro nunca gravou: a tela mandava tipo_sugestao 'RECOMENDACAO_DESTINO', que não existia no tipo, e às
-- vezes motivo vazio (NOT NULL); o erro era engolido. Aqui o tipo ganha o valor e a tabela ganha tarefa e
-- operação (para repetir o mesmo registro sem duplicar). Fica num arquivo próprio porque o valor novo do tipo
-- não pode ser usado na mesma transação em que é criado.

ALTER TYPE public.enum_tipo_sugestao_armazenagem ADD VALUE IF NOT EXISTS 'RECOMENDACAO_DESTINO';

ALTER TABLE public.log_sugestao_armazenagem
  ADD COLUMN IF NOT EXISTS tarefa_id uuid,
  ADD COLUMN IF NOT EXISTS operacao_id uuid;

CREATE UNIQUE INDEX IF NOT EXISTS ux_log_sugestao_operacao
  ON public.log_sugestao_armazenagem (tenant_id, operacao_id)
  WHERE operacao_id IS NOT NULL;

COMMENT ON COLUMN public.log_sugestao_armazenagem.operacao_id IS
  'Operação do coletor que gravou o registro (rpc_coletor_armz_registrar_sugestao): repetir a mesma operação não duplica.';
