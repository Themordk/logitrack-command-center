-- Reversão de 20261204125243_curva_abc_filtro_saldo
-- Remove a versão com filtro de saldo e devolve a versão anterior (guardada como _bkp_20261204).
-- O frontend antigo funciona com a função revertida; o novo deixa de aceitar o filtro de saldo
-- (a chamada com p_saldo_min/p_saldo_max falha), então reverta o frontend junto.

DROP FUNCTION IF EXISTS public.rpc_relatorio_curva_abc(uuid, uuid, date, date, text, uuid, numeric, numeric, uuid, uuid, text, text, text, text, numeric, numeric);

ALTER FUNCTION public.rpc_relatorio_curva_abc_bkp_20261204(uuid, uuid, date, date, text, uuid, numeric, numeric, uuid, uuid, text, text, text, text)
  RENAME TO rpc_relatorio_curva_abc;

REVOKE ALL ON FUNCTION public.rpc_relatorio_curva_abc(uuid, uuid, date, date, text, uuid, numeric, numeric, uuid, uuid, text, text, text, text)
  FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.rpc_relatorio_curva_abc(uuid, uuid, date, date, text, uuid, numeric, numeric, uuid, uuid, text, text, text, text)
  TO authenticated, service_role;

NOTIFY pgrst, 'reload schema';
