-- Armazenagem com vários pickings (10/12/2026) · parte 1 de 2: estrutura
-- Release armazenagem_varios_pickings. Reversão: supabase/rollback/20261210_armazenagem_varios_pickings_reverter.sql
--
-- Produto com "Vários pickings" pode ganhar, na armazenagem, mais de um picking do mesmo tipo
-- (ex.: dois FRACIONADO em endereços diferentes), cada um com mínimo e máximo próprios.
--
-- - Coluna nova picking_produto.picking_adicional (false = picking principal do tipo).
-- - A trava "1 picking por tipo" (picking_produto_unq_tipo_por_produto) passa a valer só para os
--   principais: vira índice único parcial com WHERE NOT picking_adicional.
--   Nada no banco nem no frontend usa ON CONFLICT nessa trava (conferido em 10/12/2026).
-- - A trava "1 mapeamento por endereço" (tenant, armazém, produto, endereço) continua igual.
-- - Só _fn_armz_destino_picking grava picking_adicional = true. Cadastro de produto, Mapear picking
--   e Mudança de picking continuam gravando o principal (false), com a trava de sempre.

ALTER TABLE public.picking_produto
  ADD COLUMN IF NOT EXISTS picking_adicional boolean NOT NULL DEFAULT false;

COMMENT ON COLUMN public.picking_produto.picking_adicional IS
  'true = picking a mais do mesmo tipo, cadastrado na armazenagem de produto com vários pickings. A trava de 1 picking por tipo vale só para os principais (false).';

ALTER TABLE public.picking_produto
  DROP CONSTRAINT IF EXISTS picking_produto_unq_tipo_por_produto;

CREATE UNIQUE INDEX IF NOT EXISTS picking_produto_unq_tipo_por_produto
  ON public.picking_produto (tenant_id, armazem_id, produto_id, tipo_picking)
  WHERE NOT picking_adicional;
