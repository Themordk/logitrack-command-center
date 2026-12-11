-- Reversão do pacote "Montagem da HU pelo padrão do pallet" (11/12/2026).
-- Eventos ACIMA_DO_PALLET já gravados são apagados antes de voltar a trava antiga do hu_evento.
BEGIN;
DROP TRIGGER IF EXISTS trg_hu_item_acima_pallet ON public.hu_item;
DROP FUNCTION IF EXISTS public._fn_hu_item_acima_pallet();
DROP FUNCTION IF EXISTS public.rpc_coletor_hu_montagem(uuid, uuid);
DROP FUNCTION IF EXISTS public._fn_hu_ocupacao(uuid, uuid);
DROP FUNCTION IF EXISTS public._fn_hu_padrao_pallet(uuid);
DELETE FROM public.hu_evento WHERE evento = 'ACIMA_DO_PALLET';
ALTER TABLE public.hu_evento DROP CONSTRAINT IF EXISTS hu_evento_evento_check;
ALTER TABLE public.hu_evento ADD CONSTRAINT hu_evento_evento_check CHECK (evento = ANY (ARRAY[
  'CRIADA', 'EDITADA', 'ITEM_ADICIONADO', 'ITEM_REMOVIDO', 'FECHADA', 'REABERTA', 'ARMAZENADA', 'MOVIDA',
  'DESMONTADA', 'EXPEDIDA', 'DESCARTADA', 'IMPRESSA', 'VERIFICADA', 'DIVIDIDA', 'JUNTADA']));
COMMIT;
