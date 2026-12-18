-- Endereço de pulmão exige "Maior HU aceita" (tamanho_max_hu), pedido do dono em 18/12/2026.
-- Sem esse dado, a conferência do pulmão na armazenagem e nos movimentos não confere o tamanho da HU.
--
-- O gatilho só roda quando o comando grava tipo_endereco ou tamanho_max_hu (cadastro e edição do endereço,
-- e a criação em lote). As rotinas do sistema que só mudam a situação do endereço (inventário, armazenagem)
-- não passam por ele, então os 425 pulmões que hoje estão sem o tamanho continuam operando; o tamanho passa
-- a ser exigido na próxima vez que alguém editar cada um.

CREATE OR REPLACE FUNCTION public._fn_endereco_validar_tamanho_hu()
RETURNS trigger
LANGUAGE plpgsql
SET search_path TO 'public'
AS $function$
BEGIN
  IF NEW.tipo_endereco::text = 'PULMAO' AND NEW.tamanho_max_hu IS NULL THEN
    RAISE EXCEPTION USING ERRCODE = 'P0001', MESSAGE = jsonb_build_object(
      'codigo', 'ENDERECO_PULMAO_SEM_TAMANHO_HU',
      'mensagem', format('O endereço %s é de pulmão e precisa da maior HU aceita. Escolha o tamanho em "Maior HU aceita".',
                         COALESCE(NEW.descricao, 'novo')))::text;
  END IF;
  RETURN NEW;
END $function$;

REVOKE ALL ON FUNCTION public._fn_endereco_validar_tamanho_hu() FROM PUBLIC, anon, authenticated;

DROP TRIGGER IF EXISTS trg_endereco_pulmao_tamanho_hu ON public.endereco;
CREATE TRIGGER trg_endereco_pulmao_tamanho_hu
  BEFORE INSERT OR UPDATE OF tipo_endereco, tamanho_max_hu ON public.endereco
  FOR EACH ROW EXECUTE FUNCTION public._fn_endereco_validar_tamanho_hu();
