-- Reversão do pacote recebimento_coletor_rpc (só se precisar voltar).
-- As telas da versão anterior gravam direto em movimento_entrada; publique o frontend anterior junto.
DROP TRIGGER IF EXISTS trg_mov_entrada_encerrar_hus ON public.movimento_entrada;
DROP FUNCTION IF EXISTS public.trg_fn_mov_entrada_encerrar_hus();
DROP FUNCTION IF EXISTS public._fn_recebimento_encerrar_hus(uuid, uuid, uuid);
DROP FUNCTION IF EXISTS public.rpc_coletor_recebimento_resumo(uuid);
DROP FUNCTION IF EXISTS public._fn_recebimento_hus_abertas(uuid, uuid);
DROP FUNCTION IF EXISTS public.rpc_coletor_recebimento_confirmar_volumes(uuid, numeric, uuid);
DROP FUNCTION IF EXISTS public.rpc_coletor_recebimento_iniciar(uuid);
DROP FUNCTION IF EXISTS public._fn_recebimento_status_texto(text);
DROP FUNCTION IF EXISTS public._fn_recebimento_coletor_contexto();
ALTER TABLE public.movimento_entrada
  DROP COLUMN IF EXISTS total_volume_operacao_id,
  DROP COLUMN IF EXISTS total_volume_conferido_em,
  DROP COLUMN IF EXISTS total_volume_conferido_por;
