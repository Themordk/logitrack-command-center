import { CancelarExcluirDialog } from "@/components/cancelamento/CancelarExcluirDialog";
import { useTenant } from "@/contexts/TenantContext";
import {
  cancelarExcluirKeys,
  cancelarMovimentoExcluirDocumento,
  fetchPreviaCancelarExcluir,
  previaEntradaParaComum,
  type ResultadoCancelarExcluir,
} from "@/lib/movimentoEntradaCancelarExcluirService";

interface Props {
  open: boolean;
  movimentoId: string | null;
  onClose: () => void;
  onSuccess: (resultado: ResultadoCancelarExcluir) => void;
}

/**
 * Cancela o movimento de entrada e exclui (status 99) as NFs dele numa transação só.
 * Prévia e bloqueios vêm do banco (rpc_movimento_entrada_cancelar_excluir_previa);
 * a tela só envia motivo e observação.
 */
export function CancelarExcluirDocumentoDialog({ open, movimentoId, onClose, onSuccess }: Props) {
  const { tenantId } = useTenant();
  return (
    <CancelarExcluirDialog<ResultadoCancelarExcluir>
      open={open}
      alvoId={movimentoId}
      onClose={onClose}
      onSuccess={onSuccess}
      titulo="Cancelar movimento e excluir documento"
      descricao="O movimento é cancelado e as NFs dele ficam como Excluída. As NFs podem ser importadas do ERP de novo."
      rotuloAlvo="Movimento"
      tituloDocumentos="Documentos que serão excluídos"
      textoCiencia="Entendo que o movimento e as NFs não podem ser reativados. Para receber de novo, importe a NF e gere outro movimento."
      contextoErro="cancelar-excluir-documento"
      queryKey={cancelarExcluirKeys.previa(tenantId, movimentoId)}
      habilitado={!!tenantId}
      carregarPrevia={async (id) => previaEntradaParaComum(await fetchPreviaCancelarExcluir(id))}
      executar={async ({ alvoId, motivoId, observacao }) => {
        const r = await cancelarMovimentoExcluirDocumento({ movimentoId: alvoId, motivoId, observacao });
        return {
          mensagem: r.mensagem,
          ocorrencias: r.dados.documentos.map((d) => d.numero_ocorrencia).filter((o): o is string => !!o),
          resultado: r,
        };
      }}
    />
  );
}
