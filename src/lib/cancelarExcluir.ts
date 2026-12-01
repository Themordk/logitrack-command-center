/**
 * Base comum das ações "cancelar e excluir documento" (Movimento de Entrada e Ondas de
 * Carregamento). A regra vive no banco; aqui só o formato que o diálogo comum exibe e o que
 * falta para o botão de confirmar ficar ativo.
 */

export interface BloqueioCancelarExcluir {
  codigo: string;
  mensagem: string;
}

export interface MotivoExclusao {
  id: string;
  descricao: string;
  exige_observacao: boolean;
}

/** Formato que o CancelarExcluirDialog exibe; cada tela adapta a prévia do banco para ele. */
export interface PreviaCancelarExcluirComum {
  numero: number | string;
  status: string;
  rotuloStatus: string;
  pode: boolean;
  bloqueios: BloqueioCancelarExcluir[];
  documentos: { id: string; rotulo: string; parceiro: string | null }[];
  /** Linhas de "o que vai acontecer", já escritas. */
  avisos: string[];
  motivos: MotivoExclusao[];
}

export const fmtQtd = (v: number | string | null | undefined) => (v == null ? "—" : Number(v).toLocaleString("pt-BR"));

/** O que falta para o botão de confirmar ficar ativo (null = pode confirmar). */
export function pendenciaConfirmacao(
  previa: Pick<PreviaCancelarExcluirComum, "pode" | "motivos"> | undefined,
  motivoId: string,
  observacao: string,
  ciente: boolean,
): string | null {
  if (!previa) return "Carregando a análise.";
  if (!previa.pode) return "A ação não pode ser feita na situação atual.";
  if (!motivoId) return "Selecione o motivo.";
  const motivo = previa.motivos.find((m) => m.id === motivoId);
  if (motivo?.exige_observacao && !observacao.trim()) return "Este motivo exige observação.";
  if (!ciente) return "Confirme que a ação não pode ser desfeita.";
  return null;
}
