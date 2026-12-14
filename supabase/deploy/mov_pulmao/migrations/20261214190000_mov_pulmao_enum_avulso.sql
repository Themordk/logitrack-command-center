-- Movimentos verticais · parte 0: tipo AVULSO do abastecimento (decisão D2: descida avulsa pulmão → picking é um abastecimento).
-- Arquivo próprio: valor novo de enum não pode ser usado na mesma transação em que é criado.
ALTER TYPE public.enum_tipo_abastecimento ADD VALUE IF NOT EXISTS 'AVULSO';
