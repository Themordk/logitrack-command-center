/**
 * Movimento de Entrada › "Cancelar movimento e excluir documento".
 *
 * A regra (o que bloqueia, o que é cancelado, motivos disponíveis) vive só no banco:
 * rpc_movimento_entrada_cancelar_excluir_previa (somente leitura) e
 * rpc_movimento_entrada_cancelar_excluir (atômica; recalcula os bloqueios com as linhas
 * travadas). A tela só exibe a prévia e envia motivo e observação.
 */
import { supabase } from "@/integrations/supabase/client";

export interface BloqueioCancelarExcluir {
  codigo: string;
  mensagem: string;
}

export interface DocumentoCancelarExcluir {
  id: string;
  numero_nota: string;
  parceiro: string | null;
  status: number;
  integracao_estado: string | null;
}

export interface MotivoExclusao {
  id: string;
  descricao: string;
  exige_observacao: boolean;
}

export interface PreviaCancelarExcluir {
  movimento_entrada_id: string;
  numero_movimento: number | string;
  status: string;
  pode: boolean;
  bloqueios: BloqueioCancelarExcluir[];
  documentos: DocumentoCancelarExcluir[];
  resumo: {
    itens: number;
    itens_conferidos: number;
    qtd_conferida: number;
    tarefas_a_cancelar: number;
    hus_a_descartar: number;
    documentos_integrados: number;
  };
  motivos: MotivoExclusao[];
}

export interface ResultadoCancelarExcluir {
  sucesso: true;
  codigo: "MOVIMENTO_CANCELADO_DOCUMENTOS_EXCLUIDOS";
  mensagem: string;
  dados: {
    movimento_entrada_id: string;
    numero_movimento: number | string;
    status_anterior: string;
    documentos: { documento_entrada_id: string; numero_nota: string; ocorrencia_id: string | null; numero_ocorrencia: string | null }[];
    tarefas_canceladas: number;
    execucoes_canceladas: number;
    hus_descartadas: number;
  };
}

// Ponto único de cast: as RPCs novas ainda não estão em types.ts.
// eslint-disable-next-line @typescript-eslint/no-explicit-any
const db = supabase as any;

export const cancelarExcluirKeys = {
  previa: (tenantId: string | null | undefined, movimentoId: string | null | undefined) =>
    ["movimento-entrada", "cancelar-excluir-previa", tenantId ?? null, movimentoId ?? null] as const,
};

export async function fetchPreviaCancelarExcluir(movimentoId: string): Promise<PreviaCancelarExcluir> {
  const { data, error } = await db.rpc("rpc_movimento_entrada_cancelar_excluir_previa", {
    p_movimento_entrada_id: movimentoId,
  });
  if (error) throw error;
  return data as PreviaCancelarExcluir;
}

export async function cancelarMovimentoExcluirDocumento(params: {
  movimentoId: string;
  motivoId: string;
  observacao: string;
}): Promise<ResultadoCancelarExcluir> {
  const { data, error } = await db.rpc("rpc_movimento_entrada_cancelar_excluir", {
    p_movimento_entrada_id: params.movimentoId,
    p_motivo_ocorrencia_id: params.motivoId,
    p_observacao: params.observacao.trim() || null,
  });
  if (error) throw error;
  return data as ResultadoCancelarExcluir;
}

const ROTULO_STATUS: Record<string, string> = {
  GERADO: "Gerado",
  LIBERADO: "Liberado",
  ERRO_TRANSPORTADOR: "Erro no transporte",
  EM_CONFERENCIA: "Em conferência",
  CONFERIDO: "Conferido",
  DIVERGENCIA: "Divergência",
  LIB_ARMAZENAGEM: "Liberado para armazenagem",
  ARMAZENAGEM_PARCIAL: "Armazenagem parcial",
  ARMAZENADO: "Armazenado",
  EXPORTADO: "Exportado",
  CANCELADO: "Cancelado",
};

export function rotuloStatusMovimento(status: string | null | undefined): string {
  if (!status) return "—";
  return ROTULO_STATUS[status] ?? status;
}

/** O que falta para o botão de confirmar ficar ativo (null = pode confirmar). */
export function pendenciaConfirmacao(
  previa: PreviaCancelarExcluir | undefined,
  motivoId: string,
  observacao: string,
  ciente: boolean,
): string | null {
  if (!previa) return "Carregando a análise do movimento.";
  if (!previa.pode) return "O movimento não pode ser cancelado com exclusão do documento.";
  if (!motivoId) return "Selecione o motivo.";
  const motivo = previa.motivos.find((m) => m.id === motivoId);
  if (motivo?.exige_observacao && !observacao.trim()) return "Este motivo exige observação.";
  if (!ciente) return "Confirme que a ação não pode ser desfeita.";
  return null;
}
