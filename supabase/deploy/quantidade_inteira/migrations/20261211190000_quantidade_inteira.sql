-- Quantidade fracionada só para produto que aceita (decisão do dono, 11/12/2026).
-- Regra: produto.peso_variavel = false e tipo_controle <> 'METROS' → toda quantidade movimentada por tarefa é inteira.
-- Trava única no banco, em tarefa_execucao (por onde passam conferência de entrada, armazenagem, armazenagem de
-- cancelamento, abastecimento e as demais tarefas). As telas também conferem antes de enviar; esta é a garantia.

-- 1. Regra num lugar só
CREATE OR REPLACE FUNCTION public._fn_produto_aceita_fracao(p_produto uuid)
RETURNS boolean
LANGUAGE sql
STABLE
SET search_path TO 'public'
AS $function$
  SELECT COALESCE(p.peso_variavel, false) OR p.tipo_controle::text = 'METROS'
    FROM public.produto p WHERE p.id = p_produto;
$function$;
REVOKE ALL ON FUNCTION public._fn_produto_aceita_fracao(uuid) FROM PUBLIC, anon, authenticated;

-- 2. Gatilho: recusa quantidade fracionada (com o código para o errorMapper)
CREATE OR REPLACE FUNCTION public.tg_tarefa_execucao_quantidade_inteira()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public'
AS $function$
DECLARE v_produto uuid; v_sku text;
BEGIN
  IF NEW.quantidade_executada IS NULL OR NEW.quantidade_executada = trunc(NEW.quantidade_executada) THEN
    RETURN NEW;
  END IF;
  IF TG_OP = 'UPDATE' AND NEW.quantidade_executada IS NOT DISTINCT FROM OLD.quantidade_executada THEN
    RETURN NEW;
  END IF;
  SELECT t.produto_id INTO v_produto FROM public.tarefa t WHERE t.id = NEW.tarefa_id;
  IF v_produto IS NULL OR COALESCE(public._fn_produto_aceita_fracao(v_produto), false) THEN
    RETURN NEW;
  END IF;
  SELECT sku INTO v_sku FROM public.produto WHERE id = v_produto;
  RAISE EXCEPTION USING ERRCODE = 'P0001', MESSAGE = jsonb_build_object('codigo', 'QUANTIDADE_FRACIONADA',
    'mensagem', format('O produto %s não aceita quantidade fracionada (%s). Informe um número inteiro.',
                       COALESCE(v_sku, ''), replace(trim(trailing '0' from NEW.quantidade_executada::text), '.', ',')))::text;
END $function$;
REVOKE ALL ON FUNCTION public.tg_tarefa_execucao_quantidade_inteira() FROM PUBLIC, anon, authenticated;

DROP TRIGGER IF EXISTS trg_tarefa_execucao_000_quantidade_inteira ON public.tarefa_execucao;
CREATE TRIGGER trg_tarefa_execucao_000_quantidade_inteira
  BEFORE INSERT OR UPDATE OF quantidade_executada ON public.tarefa_execucao
  FOR EACH ROW EXECUTE FUNCTION public.tg_tarefa_execucao_quantidade_inteira();

-- 3. As telas precisam saber se o produto aceita fração (para o teclado e a conferência antes de enviar):
--    rpc_coletor_armazenagem_destino.produto ganha 'aceita_fracao'. Troca de trecho com conferência: se o trecho não
--    existir mais, a migration falha em vez de aplicar pela metade.
DO $do$
DECLARE d text := pg_get_functiondef('public.rpc_coletor_armazenagem_destino'::regproc); n text;
BEGIN
  IF position('aceita_fracao' in d) > 0 THEN RETURN; END IF;
  n := replace(d, $a$'fator_caixa', v_produto.fator_caixa,$a$,
                  $b$'fator_caixa', v_produto.fator_caixa, 'aceita_fracao', COALESCE(public._fn_produto_aceita_fracao(v_produto.id), false),$b$);
  IF n = d THEN RAISE EXCEPTION 'rpc_coletor_armazenagem_destino: trecho do produto não encontrado'; END IF;
  EXECUTE n;
END $do$;
