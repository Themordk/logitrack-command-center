/**
 * Ondas de Carregamento › "Cancelar onda e excluir pedidos".
 *
 * A regra (status CRIADA/LIBERADO, sem item separado, o que bloqueia, o que é cancelado,
 * motivos) vive só no banco: rpc_onda_cancelar_excluir_previa (somente leitura) e
 * rpc_onda_cancelar_excluir (atômica; recalcula os bloqueios com as linhas travadas).
 * A tela só exibe a prévia e envia motivo e observação.
 */
import { supabase } from "@/integrations/supabase/client";
import {
  fmtQtd,
  type BloqueioCancelarExcluir,
  type MotivoExclusao,
  type PreviaCancelarExcluirComum,
} from "@/lib/cancelarExcluir";

export interface PreviaOndaCancelarExcluir {
  movimento_saida_id: string;
  numero_onda: number | string;
  status: string;
  pode: boolean;
  bloqueios: BloqueioCancelarExcluir[];
  documentos: {
    id: string;
    numero_pedido: number | string;
    parceiro: string | null;
    status: number;
    integracao_estado: string | null;
  }[];
  volumes: string[];
  resumo: {
    itens: number;
    itens_com_corte: number;
    tarefas_a_cancelar: number;
    volumes_a_cancelar: number;
    documentos_integrados: number;
  };
  motivos: MotivoExclusao[];
}

export interface ResultadoOndaCancelarExcluir {
  sucesso: true;
  codigo: "ONDA_CANCELADA_DOCUMENTOS_EXCLUIDOS";
  mensagem: string;
  dados: {
    movimento_saida_id: string;
    numero_onda: number | string;
    status_anterior: string;
    documentos: { documento_saida_id: string; numero_pedido: number | string; ocorrencia_id: string | null; numero_ocorrencia: string | null }[];
    tarefas_canceladas: number;
    execucoes_canceladas: number;
    volumes_cancelados: number;
    jobs_cancelados: number;
  };
}

// Ponto único de cast: as RPCs novas ainda não estão em types.ts.
// eslint-disable-next-line @typescript-eslint/no-explicit-any
const db = supabase as any;

export const ondaCancelarExcluirKeys = {
  previa: (tenantId: string | null | undefined, ondaId: string | null | undefined) =>
    ["ondas", "cancelar-excluir-previa", tenantId ?? null, ondaId ?? null] as const,
};

export async function fetchPreviaOndaCancelarExcluir(ondaId: string): Promise<PreviaOndaCancelarExcluir> {
  const { data, error } = await db.rpc("rpc_onda_cancelar_excluir_previa", { p_movimento_saida_id: ondaId });
  if (error) throw error;
  return data as PreviaOndaCancelarExcluir;
}

export async function cancelarOndaExcluirPedidos(params: {
  ondaId: string;
  motivoId: string;
  observacao: string;
}): Promise<ResultadoOndaCancelarExcluir> {
  const { data, error } = await db.rpc("rpc_onda_cancelar_excluir", {
    p_movimento_saida_id: params.ondaId,
    p_motivo_ocorrencia_id: params.motivoId,
    p_observacao: params.observacao.trim() || null,
  });
  if (error) throw error;
  return data as ResultadoOndaCancelarExcluir;
}

const ROTULO_STATUS_ONDA: Record<string, string> = {
  CRIADA: "Criada",
  LIBERADO: "Liberada",
  EM_PICKING: "Em separação",
  SEPARADO: "Separada",
  EM_CONFERENCIA: "Em conferência",
  CONFERIDO: "Conferida",
  EM_CARREGAMENTO: "Em carregamento",
  CONCLUIDA: "Concluída",
  CANCELADA: "Cancelada",
  EXPORTADA_ERP: "Exportada",
};

export function rotuloStatusOnda(status: string | null | undefined): string {
  if (!status) return "—";
  return ROTULO_STATUS_ONDA[status] ?? status;
}

/** Adapta a prévia do banco para o diálogo comum (textos de "o que vai acontecer"). */
export function previaOndaParaComum(p: PreviaOndaCancelarExcluir): PreviaCancelarExcluirComum {
  const avisos = [
    `${fmtQtd(p.resumo.tarefas_a_cancelar)} tarefa(s) de separação em aberto serão canceladas. O saldo comprometido volta a ficar livre.`,
  ];
  if (p.resumo.volumes_a_cancelar > 0) {
    const lista = p.volumes.slice(0, 5).join(", ") + (p.volumes.length > 5 ? "…" : "");
    avisos.push(`${fmtQtd(p.resumo.volumes_a_cancelar)} volume(s) da onda serão cancelados (${lista}). Etiquetas ainda na fila de impressão também.`);
  }
  if (p.resumo.itens_com_corte > 0) {
    avisos.push(`${fmtQtd(p.resumo.itens_com_corte)} item(ns) com corte. O registro do corte fica no histórico.`);
  }
  if (p.resumo.documentos_integrados > 0) {
    avisos.push(`${fmtQtd(p.resumo.documentos_integrados)} pedido(s) já tiveram etapas enviadas ao ERP. Confira o ERP depois da exclusão.`);
  }
  return {
    numero: p.numero_onda,
    status: p.status,
    rotuloStatus: rotuloStatusOnda(p.status),
    pode: p.pode,
    bloqueios: p.bloqueios,
    documentos: p.documentos.map((d) => ({ id: d.id, rotulo: `Pedido ${d.numero_pedido}`, parceiro: d.parceiro })),
    avisos,
    motivos: p.motivos,
  };
}
