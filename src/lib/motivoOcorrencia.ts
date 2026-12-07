/**
 * Motivos de ocorrência: rótulos, gravação e escopo por armazém (Fase 0 do plano de Ocorrências, 07/12/2026).
 *
 * Regras que o banco aplica (migration 20261207200000_ocorrencias_f0):
 * - acao_automatica só aceita NENHUMA ou BLOQUEAR_ESTOQUE (bloqueio rastreado e liberado ao resolver/cancelar);
 * - natureza_padrao vazia = A tratar (Exclusão e Cancelamento são sempre informativas);
 * - "exige observação" vale em qualquer registro; "permite corte" é conferido em todo corte.
 * O armazém do motivo é escolha explícita: vazio vale para todos os armazéns.
 */
import type { Tone } from "@/components/ds";

export const ETAPAS_MOTIVO = [
  "RECEBIMENTO", "ARMAZENAGEM", "ABASTECIMENTO", "MOVIMENTACAO", "SEPARACAO", "CONFERENCIA",
  "EXPEDICAO", "ENTREGA", "INVENTARIO", "AUDITORIA", "EXCLUSAO", "CANCELAMENTO", "OUTROS",
] as const;

export const ETAPA_MOTIVO_LABEL: Record<string, string> = {
  RECEBIMENTO: "Recebimento",
  ARMAZENAGEM: "Armazenagem",
  ABASTECIMENTO: "Abastecimento",
  MOVIMENTACAO: "Movimentação",
  SEPARACAO: "Separação",
  CONFERENCIA: "Conferência",
  EXPEDICAO: "Expedição",
  ENTREGA: "Entrega",
  INVENTARIO: "Inventário",
  AUDITORIA: "Auditoria",
  EXCLUSAO: "Exclusão de documento",
  CANCELAMENTO: "Cancelamento de documento",
  OUTROS: "Outros",
};

export const TIPOS_OCORRENCIA_MOTIVO = [
  "FALTA", "SOBRA", "AVARIA", "DIVERGENCIA_INVENTARIO", "EXTRAVIO", "PRODUTO_INCORRETO",
  "VALIDADE_INCORRETA", "LOTE_INCORRETO", "EXCLUSAO_DOCUMENTO", "CANCELAMENTO_DOCUMENTO",
  "REMOCAO_DOCUMENTO_MOVIMENTO", "OUTROS",
] as const;

export const TIPO_OCORRENCIA_LABEL: Record<string, string> = {
  FALTA: "Falta",
  SOBRA: "Sobra",
  AVARIA: "Avaria",
  DIVERGENCIA_INVENTARIO: "Divergência de inventário",
  EXTRAVIO: "Extravio",
  PRODUTO_INCORRETO: "Produto incorreto",
  VALIDADE_INCORRETA: "Validade incorreta",
  LOTE_INCORRETO: "Lote incorreto",
  EXCLUSAO_DOCUMENTO: "Exclusão de documento",
  CANCELAMENTO_DOCUMENTO: "Cancelamento de documento",
  REMOCAO_DOCUMENTO_MOVIMENTO: "Remoção de documento do movimento",
  OUTROS: "Outros",
};

export const PRIORIDADE_LABEL: Record<string, string> = {
  BAIXA: "Baixa",
  NORMAL: "Normal",
  ALTA: "Alta",
  CRITICA: "Crítica",
};

/** Prioridade: só alta e crítica ganham cor (o normal não é verde). */
export const PRIORIDADE_TOM: Record<string, Tone> = {
  BAIXA: "neutral",
  NORMAL: "neutral",
  ALTA: "warning",
  CRITICA: "danger",
};

export const NATUREZA_LABEL: Record<string, string> = {
  "": "Padrão da etapa",
  TRATAR: "A tratar",
  INFORMATIVA: "Informativa",
};

export const ACAO_AUTOMATICA_LABEL: Record<string, string> = {
  NENHUMA: "Nenhuma",
  BLOQUEAR_ESTOQUE: "Bloquear o estoque divergente",
};

/** Campos que a tela não grava (o banco ainda tem as colunas; saem na Fase 1). */
const CAMPOS_FORA_DO_FORM = ["categoria_padrao", "sla_notificar_percentual"] as const;

/**
 * Monta o registro a gravar a partir do formulário: escopo explícito de armazém,
 * vazios viram nulo e flags que não se aplicam à etapa ficam desligadas.
 */
export function motivoParaGravar(form: Record<string, unknown>, armazemAtualId: string | null | undefined): Record<string, unknown> {
  const { somente_armazem, ...resto } = form;
  const dados: Record<string, unknown> = { ...resto };
  for (const c of CAMPOS_FORA_DO_FORM) delete dados[c];
  for (const c of ["id", "tenant_id", "created_at", "created_by"]) delete dados[c];

  dados.armazem_id = somente_armazem && armazemAtualId ? armazemAtualId : null;
  dados.tipo_ocorrencia_padrao = dados.tipo_ocorrencia_padrao || null;
  dados.natureza_padrao = dados.natureza_padrao || null;
  dados.acao_automatica = dados.acao_automatica || "NENHUMA";
  const sla = Number(dados.sla_horas);
  dados.sla_horas = dados.sla_horas === "" || dados.sla_horas == null || !Number.isFinite(sla) || sla <= 0 ? null : Math.round(sla);
  dados.exige_observacao = !!dados.exige_observacao;
  dados.permite_corte = dados.etapa_ocorrencia === "SEPARACAO" ? !!dados.permite_corte : false;
  dados.impede_entrega = dados.etapa_ocorrencia === "ENTREGA" ? !!dados.impede_entrega : false;
  return dados;
}

/**
 * Filtro PostgREST para listas de motivos: motivos de todos os armazéns (armazem_id nulo)
 * mais os do armazém atual. Sem armazém selecionado, só os de todos.
 */
export function filtroArmazemMotivo(armazemId: string | null | undefined): string {
  return armazemId ? `armazem_id.is.null,armazem_id.eq.${armazemId}` : "armazem_id.is.null";
}

/** Chave de idempotência do registro no coletor (uma por abertura do formulário). */
export function novaChaveOcorrencia(): string {
  if (typeof crypto !== "undefined" && typeof crypto.randomUUID === "function") return `coletor:${crypto.randomUUID()}`;
  return `coletor:${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 12)}`;
}
