import { CancelarExcluirDialog } from "@/components/cancelamento/CancelarExcluirDialog";
import { useTenant } from "@/contexts/TenantContext";
import {
  cancelarOndaExcluirPedidos,
  fetchPreviaOndaCancelarExcluir,
  ondaCancelarExcluirKeys,
  previaOndaParaComum,
  type ResultadoOndaCancelarExcluir,
} from "@/lib/ondaCancelarExcluirService";

interface Props {
  open: boolean;
  ondaId: string | null;
  onClose: () => void;
  onSuccess: (resultado: ResultadoOndaCancelarExcluir) => void;
}

/**
 * Cancela a onda e exclui (status 99) os pedidos dela numa transação só.
 * Prévia e bloqueios vêm do banco (rpc_onda_cancelar_excluir_previa);
 * a tela só envia motivo e observação.
 */
export function CancelarExcluirPedidosDialog({ open, ondaId, onClose, onSuccess }: Props) {
  const { tenantId } = useTenant();
  return (
    <CancelarExcluirDialog<ResultadoOndaCancelarExcluir>
      open={open}
      alvoId={ondaId}
      onClose={onClose}
      onSuccess={onSuccess}
      titulo="Cancelar onda e excluir pedidos"
      descricao="A onda é cancelada e os pedidos dela ficam como Excluído. Os pedidos podem ser importados do ERP de novo."
      rotuloAlvo="Onda"
      tituloDocumentos="Pedidos que serão excluídos"
      textoCiencia="Entendo que a onda e os pedidos não podem ser reativados. Para expedir de novo, importe o pedido e gere outra onda."
      contextoErro="cancelar-excluir-onda"
      queryKey={ondaCancelarExcluirKeys.previa(tenantId, ondaId)}
      habilitado={!!tenantId}
      carregarPrevia={async (id) => previaOndaParaComum(await fetchPreviaOndaCancelarExcluir(id))}
      executar={async ({ alvoId, motivoId, observacao }) => {
        const r = await cancelarOndaExcluirPedidos({ ondaId: alvoId, motivoId, observacao });
        return {
          mensagem: r.mensagem,
          ocorrencias: r.dados.documentos.map((d) => d.numero_ocorrencia).filter((o): o is string => !!o),
          resultado: r,
        };
      }}
    />
  );
}
