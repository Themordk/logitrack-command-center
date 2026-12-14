-- Inventário livre · reversão (volta as funções ao corpo da foto 00_foto_pre_deploy.sql).
-- Antes: confirme que não há inventário LIVRE aberto (finalize ou cancele). Os já finalizados
-- continuam no histórico; os ajustes de estoque que fizeram continuam valendo.
-- O valor LIVRE do enum fica (o Postgres não remove valor de enum); sem as funções, não se cria mais.
BEGIN;

DO $rev$
DECLARE r record; v_abertos int;
BEGIN
  SELECT count(*) INTO v_abertos FROM public.inventario
   WHERE tipo_inventario::text = 'LIVRE' AND status NOT IN ('FINALIZADO', 'CANCELADO');
  IF v_abertos > 0 THEN
    RAISE EXCEPTION 'Há % inventário(s) livre(s) aberto(s). Finalize ou cancele antes de reverter.', v_abertos;
  END IF;
  IF (SELECT count(*) FROM deploy_inventario_livre.funcao) <> 13 THEN
    RAISE EXCEPTION 'Foto incompleta em deploy_inventario_livre.funcao';
  END IF;
  FOR r IN SELECT assinatura, definicao FROM deploy_inventario_livre.funcao LOOP
    EXECUTE r.definicao;
  END LOOP;
END $rev$;

-- Permissão e seed novos
DELETE FROM public.perfil_permissao pp USING public.permissao p, public.modulo m
 WHERE pp.permissao_id = p.id AND p.modulo_id = m.id AND m.codigo = 'web.atividades.inventario.criar-livre';
DELETE FROM public.permissao p USING public.modulo m
 WHERE p.modulo_id = m.id AND m.codigo = 'web.atividades.inventario.criar-livre';
DELETE FROM public.modulo WHERE codigo = 'web.atividades.inventario.criar-livre';
DROP FUNCTION IF EXISTS public.fn_seed_permissao_inventario_livre(uuid);

-- Conferência: nenhuma função com o marcador
SELECT count(*) AS funcoes_ainda_com_livre
  FROM pg_proc p JOIN pg_namespace n ON n.oid = p.pronamespace
 WHERE n.nspname = 'public' AND p.prosrc LIKE '%inv_livre%';   -- esperado 0

COMMIT;
