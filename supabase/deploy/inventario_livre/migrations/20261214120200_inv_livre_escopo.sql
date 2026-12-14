-- Inventário livre · todo produto da empresa pode ser lido (como no geral).
-- Sem isto, rpc_coletor_inventario_endereco_parte recusava a leitura com PRODUTO_FORA_DO_ESCOPO
-- e _fn_inv_end_fechar_rodada ignorava os produtos lidos.
-- O que limita o livre ao que foi lido fica em _fn_inv_end_fechar_rodada (20261214120100).
DO $mig$
DECLARE
  v_def text := pg_get_functiondef('public._fn_inv_no_escopo(text,uuid,uuid,uuid,uuid,uuid,uuid)'::regprocedure);
  v_ancora text := $a$WHEN 'GERAL' THEN true$a$;
BEGIN
  IF position('/* inv_livre */' in v_def) > 0 THEN
    RAISE NOTICE '_fn_inv_no_escopo já tem o inventário livre';
    RETURN;
  END IF;
  IF (length(v_def) - length(replace(v_def, v_ancora, ''))) / length(v_ancora) <> 1 THEN
    RAISE EXCEPTION 'Âncora não encontrada uma única vez em _fn_inv_no_escopo';
  END IF;
  EXECUTE replace(v_def, v_ancora, $n$WHEN 'GERAL' THEN true
           WHEN 'LIVRE' THEN true /* inv_livre */$n$);
END $mig$;
