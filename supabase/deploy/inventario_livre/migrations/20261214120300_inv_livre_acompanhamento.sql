-- Inventário livre · o acompanhamento libera "Finalizar" ainda em contagem
-- (rpc_inventario_alterar_status já aceita FINALIZAR em EM_CONTAGEM no livre, 20261214120100).
-- Continua exigindo nenhum endereço aberto no coletor, nenhuma diferença e nenhuma recontagem.
DO $mig$
DECLARE
  v_def text := pg_get_functiondef('public.rpc_inventario_acompanhamento'::regproc);
  v_ancora text := $a$'pode_finalizar', v_inv.status = 'EM_APURACAO' AND$a$;
BEGIN
  IF position('/* inv_livre */' in v_def) > 0 THEN
    RAISE NOTICE 'rpc_inventario_acompanhamento já tem o inventário livre';
    RETURN;
  END IF;
  IF (length(v_def) - length(replace(v_def, v_ancora, ''))) / length(v_ancora) <> 1 THEN
    RAISE EXCEPTION 'Âncora não encontrada uma única vez em rpc_inventario_acompanhamento';
  END IF;
  EXECUTE replace(v_def, v_ancora,
    $n$'pode_finalizar', (v_inv.status = 'EM_APURACAO' OR (v_inv.tipo_inventario::text = 'LIVRE' /* inv_livre */ AND v_inv.status = 'EM_CONTAGEM')) AND$n$);
END $mig$;
