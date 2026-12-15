-- Zerar item no inventário livre · reversão (volta as 4 funções da foto e a regra da tabela).
-- Endereços já fechados com leitura zero continuam como estão (o ajuste de estoque já foi feito).
-- Rodada aberta com leitura zero: feche ou descarte antes, senão o fechamento depois da reversão
-- só zeraria a linha sem lote do produto.
BEGIN;

DO $rev$
DECLARE r record; v_abertas int;
BEGIN
  SELECT count(*) INTO v_abertas FROM public.inventario_contagem_parte p
    JOIN public.inventario_endereco_rodada r ON r.id = p.rodada_id
   WHERE p.zerado AND p.desfeita_em IS NULL AND r.status = 'ABERTO';
  IF v_abertas > 0 THEN
    RAISE EXCEPTION 'Há % leitura(s) zero em endereço aberto. Feche ou descarte esses endereços antes de reverter.', v_abertas;
  END IF;
  IF (SELECT count(*) FROM deploy_inventario_livre_zerar.funcao) <> 4 THEN
    RAISE EXCEPTION 'Foto incompleta em deploy_inventario_livre_zerar.funcao';
  END IF;
  FOR r IN SELECT definicao FROM deploy_inventario_livre_zerar.funcao LOOP
    EXECUTE r.definicao;
  END LOOP;
END $rev$;

-- A regra antiga volta sem conferir as linhas antigas (leituras zero já gravadas ficam como histórico)
ALTER TABLE public.inventario_contagem_parte DROP CONSTRAINT IF EXISTS inventario_contagem_parte_quantidade_zerado_check;
ALTER TABLE public.inventario_contagem_parte
  ADD CONSTRAINT inventario_contagem_parte_quantidade_check CHECK (quantidade > 0::numeric) NOT VALID;
-- A coluna zerado fica (guarda o histórico das leituras zero); nenhuma função restaurada a usa.

SELECT count(*) AS funcoes_ainda_com_zero
  FROM pg_proc p JOIN pg_namespace n ON n.oid = p.pronamespace
 WHERE n.nspname = 'public' AND p.prosrc LIKE '%inv_livre_zero%';   -- esperado 0

COMMIT;
