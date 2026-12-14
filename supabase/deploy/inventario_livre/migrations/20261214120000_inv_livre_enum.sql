-- Inventário livre (14/12/2026): tipo novo. Vai sozinha: o valor novo do enum só pode ser usado depois do commit.
ALTER TYPE public.enum_tipo_inventario ADD VALUE IF NOT EXISTS 'LIVRE';
