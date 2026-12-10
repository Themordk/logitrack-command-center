-- Reversão da release armazenagem_varios_pickings (10/12/2026)
-- Desfaz 20261210170100_armazenagem_varios_pickings e 20261210170000_picking_produto_picking_adicional.
--
-- Reverta o frontend junto: o frontend antigo funciona com as funções revertidas (ele não lê os
-- campos novos), mas o novo passaria a receber SEM_DESTINO em vez de OUTRO_PICKING.
--
-- Dados: pickings cadastrados na armazenagem como ADICIONAIS (mesmo tipo repetido) não cabem na
-- trava antiga de 1 picking por tipo. Eles são copiados para public.picking_produto_adicional_bkp_20261210
-- (sem acesso pela API) e apagados de picking_produto. O estoque nesses endereços continua onde está;
-- a separação de produto com vários pickings segue usando esses endereços, como antes da release.
-- Pickings principais cadastrados pela release (primeiro picking ou tipo novo) continuam: valem nas regras antigas.

BEGIN;

-- 1. Funções: volta as versões guardadas
DROP FUNCTION IF EXISTS public.finalizar_armazenagem(uuid, uuid, uuid, uuid, numeric, uuid, text, date, date, uuid, enum_tipo_picking, numeric, numeric);
ALTER FUNCTION public.finalizar_armazenagem_bkp_20261210(uuid, uuid, uuid, uuid, numeric, uuid, text, date, date, uuid, enum_tipo_picking, numeric, numeric)
  RENAME TO finalizar_armazenagem;
REVOKE ALL ON FUNCTION public.finalizar_armazenagem(uuid, uuid, uuid, uuid, numeric, uuid, text, date, date, uuid, enum_tipo_picking, numeric, numeric)
  FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.finalizar_armazenagem(uuid, uuid, uuid, uuid, numeric, uuid, text, date, date, uuid, enum_tipo_picking, numeric, numeric)
  TO authenticated, service_role;

DROP FUNCTION IF EXISTS public.finalizar_armazenagem_cancelamento(uuid, uuid, uuid, numeric, uuid, enum_tipo_picking, numeric, numeric);
ALTER FUNCTION public.finalizar_armazenagem_cancelamento_bkp_20261210(uuid, uuid, uuid, numeric, uuid, enum_tipo_picking, numeric, numeric)
  RENAME TO finalizar_armazenagem_cancelamento;
REVOKE ALL ON FUNCTION public.finalizar_armazenagem_cancelamento(uuid, uuid, uuid, numeric, uuid, enum_tipo_picking, numeric, numeric)
  FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.finalizar_armazenagem_cancelamento(uuid, uuid, uuid, numeric, uuid, enum_tipo_picking, numeric, numeric)
  TO authenticated, service_role;

DROP FUNCTION IF EXISTS public.rpc_coletor_armazenagem_destino(uuid, uuid, uuid, uuid, uuid, numeric);
ALTER FUNCTION public.rpc_coletor_armazenagem_destino_bkp_20261210(uuid, uuid, uuid, uuid, uuid, numeric)
  RENAME TO rpc_coletor_armazenagem_destino;
REVOKE ALL ON FUNCTION public.rpc_coletor_armazenagem_destino(uuid, uuid, uuid, uuid, uuid, numeric)
  FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.rpc_coletor_armazenagem_destino(uuid, uuid, uuid, uuid, uuid, numeric)
  TO authenticated, service_role;

DROP FUNCTION IF EXISTS public._fn_armz_destino_picking(uuid, uuid, uuid, uuid, uuid, numeric, enum_tipo_picking, numeric, numeric);

-- 2. Pickings adicionais: cópia e remoção (não cabem na trava antiga)
CREATE TABLE IF NOT EXISTS public.picking_produto_adicional_bkp_20261210 AS
  SELECT * FROM public.picking_produto WHERE false;
INSERT INTO public.picking_produto_adicional_bkp_20261210
  SELECT * FROM public.picking_produto WHERE picking_adicional;
REVOKE ALL ON TABLE public.picking_produto_adicional_bkp_20261210 FROM PUBLIC, anon, authenticated;
ALTER TABLE public.picking_produto_adicional_bkp_20261210 ENABLE ROW LEVEL SECURITY;

DELETE FROM public.picking_produto WHERE picking_adicional;

-- 3. Trava de 1 picking por tipo volta a ser restrição de tabela
DROP INDEX IF EXISTS public.picking_produto_unq_tipo_por_produto;
ALTER TABLE public.picking_produto
  ADD CONSTRAINT picking_produto_unq_tipo_por_produto UNIQUE (tenant_id, armazem_id, produto_id, tipo_picking);
ALTER TABLE public.picking_produto DROP COLUMN IF EXISTS picking_adicional;

COMMIT;

NOTIFY pgrst, 'reload schema';

-- Conferência (somente leitura), esperado: 3 funções com authenticated = true, nenhuma _bkp_20261210,
-- nenhuma _fn_armz_destino_picking, restrição de volta e coluna removida.
-- select p.oid::regprocedure, has_function_privilege('authenticated', p.oid, 'execute')
--   from pg_proc p where p.proname ~ '^(finalizar_armazenagem|rpc_coletor_armazenagem_destino|_fn_armz_destino_picking)';
-- select conname from pg_constraint where conname = 'picking_produto_unq_tipo_por_produto';
-- select count(*) from information_schema.columns where table_name = 'picking_produto' and column_name = 'picking_adicional';
