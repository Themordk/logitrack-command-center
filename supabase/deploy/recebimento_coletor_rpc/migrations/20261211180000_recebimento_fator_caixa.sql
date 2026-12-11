-- Caixas + unidades no coletor (padrão do dono, 11/12/2026): a busca do produto na conferência de entrada passa a
-- devolver produto.fator_caixa, para o coletor mostrar a quantidade contada em caixas + unidades e o total.
-- Função anterior ao plano (existe em produção): só acrescenta a chave 'fator_caixa' na resposta; o resto fica igual.
-- Reversão: guardar o corpo de produção em 00_snapshot_producao.sql antes do deploy (ver README).
-- (rpc_coletor_recebimento_resumo também passou a trazer fator_caixa: ajuste feito no arquivo 20261209120000.)

CREATE OR REPLACE FUNCTION public.fn_conferencia_buscar_produto_por_barcode(p_tenant_id uuid, p_movimento_entrada_id uuid, p_codigo_barras text)
RETURNS jsonb
LANGUAGE plpgsql
STABLE
SET search_path TO 'public'
AS $function$
DECLARE
  v_result record;
BEGIN
  SELECT p.id, p.sku, p.descricao, p.referencia, p.lastro, p.camada, p.tipo_controle::text AS tipo_controle,
         p.peso_variavel, p.fator_caixa, t.id AS tarefa_id, pe.fator, pe.embalagem
    INTO v_result
    FROM produto_embalagem pe
    JOIN produto p ON p.id = pe.produto_id AND p.tenant_id = p_tenant_id
    JOIN movimento_entrada_item mei ON mei.produto_id = p.id AND mei.movimento_entrada_id = p_movimento_entrada_id
                                   AND mei.tenant_id = p_tenant_id
    LEFT JOIN tarefa t ON t.id_documento_origem = mei.id AND t.produto_id = p.id
   WHERE pe.ean = p_codigo_barras AND pe.tenant_id = p_tenant_id
   LIMIT 1;

  IF NOT FOUND THEN
    RETURN jsonb_build_object('success', false, 'code', 'PRODUTO_NAO_ENCONTRADO',
      'message', 'Código de barras não localizado', 'data', null);
  END IF;

  RETURN jsonb_build_object('success', true, 'code', 'OK', 'message', 'Produto localizado',
    'data', jsonb_build_object(
      'id', v_result.id, 'sku', v_result.sku, 'descricao', v_result.descricao, 'referencia', v_result.referencia,
      'lastro', v_result.lastro, 'camada', v_result.camada, 'tipo_controle', v_result.tipo_controle,
      'peso_variavel', v_result.peso_variavel, 'Fator_embalagem', v_result.fator, 'Embalagem', v_result.embalagem,
      'fator_caixa', v_result.fator_caixa, 'tarefa_id', v_result.tarefa_id));
END $function$;
