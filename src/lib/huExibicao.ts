/** Rótulos, cores e textos da tela Atividades › HU (H5). Nenhuma regra: só exibição do que o banco devolve. */
import type { EncerramentoHU, HULinha, ResumoHUs, SituacaoHU, StatusHU } from "./huService";
import { toneSubtle, type Tone } from "@/components/ds/tones";

/**
 * Status da HU com as cores por etapa do design system (16/12/2026): Aberta (recebendo itens) e Em trânsito = info;
 * Fechada (aguardando armazenagem) = warning; Armazenada = success; Expedida, Desmontada e Descartada saíram do ciclo = neutral.
 */
export const STATUS_HU: Record<StatusHU, { label: string; tom: Tone; cls: string }> = {
  ABERTA: { label: "Aberta", tom: "info", cls: toneSubtle.info },
  FECHADA: { label: "Fechada", tom: "warning", cls: toneSubtle.warning },
  EM_TRANSITO: { label: "Em trânsito", tom: "info", cls: toneSubtle.info },
  ARMAZENADA: { label: "Armazenada", tom: "success", cls: toneSubtle.success },
  EXPEDIDA: { label: "Expedida", tom: "neutral", cls: toneSubtle.neutral },
  DESMONTADA: { label: "Desmontada", tom: "neutral", cls: toneSubtle.neutral },
  DESCARTADA: { label: "Descartada", tom: "neutral", cls: toneSubtle.neutral },
};

/**
 * Como a HU encerrada saiu do ciclo, para a consulta no coletor. A HU que o abastecimento levou inteira ao picking
 * fica DESCARTADA no banco, mas para o operador ela foi esvaziada no picking (dono, 16/12/2026): selo "Encerrada".
 */
export const ENCERRAMENTO_HU: Record<EncerramentoHU, { selo: string; frase: string }> = {
  ESVAZIADA_NO_PICKING: { selo: "Encerrada", frase: "Esvaziada no picking" },
  DESCARTADA: { selo: "Descartada", frase: "Descartada" },
  DESMONTADA: { selo: "Desmontada", frase: "Desmontada" },
  EXPEDIDA: { selo: "Expedida", frase: "Expedida" },
};

export const SITUACAO_HU_LABEL: Record<SituacaoHU, string> = {
  AGUARDANDO_ARMAZENAGEM: "Aguardando armazenagem",
  VAZIA: "Vazia",
  DIVERGENTE: "Divergente do estoque",
  NUNCA_IMPRESSA: "Nunca impressa",
  PARADA: "Parada há mais de 24 h",
};

export const EVENTO_HU_LABEL: Record<string, string> = {
  CRIADA: "Criada", EDITADA: "Editada", ITEM_ADICIONADO: "Item adicionado", ITEM_REMOVIDO: "Item retirado",
  FECHADA: "Fechada", REABERTA: "Reaberta", ARMAZENADA: "Armazenada", MOVIDA: "Mudou de endereço",
  DESMONTADA: "Desmontada", EXPEDIDA: "Expedida", DESCARTADA: "Descartada", IMPRESSA: "Etiqueta enviada",
  VERIFICADA: "Local verificado", DIVIDIDA: "Dividida", JUNTADA: "Juntada",
  ACIMA_DO_PALLET: "Passou do pallet do produto", ESVAZIADA_NO_PICKING: "Esvaziada no picking",
  // Movimentos do pulmão
  PALETIZADA: "Paletizada no pulmão", PARTE_RETIRADA: "Parte retirada", PARTE_RECEBIDA: "Parte recebida",
  CONSOLIDADA: "Consolidada", SUBIDA_PICKING: "Subiu do picking", DESCIDA_AVULSA: "Desceu para o picking",
  EM_MOVIMENTO: "Em movimento", DEVOLVIDA_ORIGEM: "Devolvida à origem", MOVIMENTO_DESFEITO: "Movimento desfeito",
  RECEBEU_JUNCAO: "Recebeu outra HU",
};

const numUn = (v: number) => `${Number(v).toLocaleString("pt-BR", { maximumFractionDigits: 3 })} un.`;

/** Uma linha do histórico da HU na consulta do coletor: "Armazenada em R05-P01-N01-A01", "Item adicionado · 9 un.". */
export function textoEventoHU(e: { evento: string; endereco: string | null; quantidade: number | null; confere: boolean | null }): string {
  const rotulo = EVENTO_HU_LABEL[e.evento] ?? e.evento;
  switch (e.evento) {
    case "ARMAZENADA": return e.endereco ? `Armazenada em ${e.endereco}` : rotulo;
    case "MOVIDA": return e.endereco ? `Mudou para ${e.endereco}` : rotulo;
    case "ESVAZIADA_NO_PICKING": return e.endereco ? `Esvaziada no picking ${e.endereco}` : rotulo;
    case "VERIFICADA":
      return `${rotulo}${e.endereco ? ` em ${e.endereco}` : ""}${e.confere == null ? "" : e.confere ? " · conferiu" : " · não conferiu"}`;
    default:
      return [rotulo, e.endereco, e.quantidade != null ? numUn(e.quantidade) : null].filter(Boolean).join(" · ");
  }
}

export interface CardResumoHU {
  chave: keyof ResumoHUs;
  label: string;
  hint: string;
  situacao?: SituacaoHU;
  status?: StatusHU;
  alerta?: string;
}

export const CARDS_RESUMO_HU: CardResumoHU[] = [
  { chave: "abertas", label: "Abertas", hint: "HUs abertas, recebendo itens", status: "ABERTA" },
  { chave: "aguardando_armazenagem", label: "Aguardando armazenagem", hint: "Com itens, ainda não armazenadas", situacao: "AGUARDANDO_ARMAZENAGEM" },
  { chave: "armazenadas", label: "Armazenadas", hint: "No estoque, num endereço", status: "ARMAZENADA" },
  { chave: "vazias", label: "Vazias", hint: "Abertas sem nenhum item", situacao: "VAZIA" },
  { chave: "divergentes", label: "Divergentes", hint: "Estoque da HU não bate com o status (sem saldo ou em mais de um endereço)", situacao: "DIVERGENTE", alerta: "text-red-400" },
  { chave: "nunca_impressas", label: "Nunca impressas", hint: "Sem etiqueta enviada para a impressora", situacao: "NUNCA_IMPRESSA", alerta: "text-yellow-400" },
  { chave: "paradas", label: "Paradas +24 h", hint: "Com itens, sem movimento há mais de 24 horas", situacao: "PARADA", alerta: "text-yellow-400" },
  { chave: "encerradas", label: "Encerradas", hint: "Expedidas, desmontadas ou descartadas (filtre pelo status)" },
];

const num = (v: number | null | undefined) => Number(v ?? 0).toLocaleString("pt-BR", { maximumFractionDigits: 3 });

/** "1 SKU · 150 un." ou "3 SKUs · 420 un." */
export function textoConteudo(h: Pick<HULinha, "qtd_skus" | "qtd_total">): string {
  if (!h.qtd_skus) return "Vazia";
  return `${h.qtd_skus} SKU${h.qtd_skus === 1 ? "" : "s"} · ${num(h.qtd_total)} un.`;
}

/** Idade desde o último evento, em texto curto. */
export function textoIdade(horas: number | null | undefined): string {
  const h = Number(horas ?? 0);
  if (h < 1) return `${Math.max(0, Math.round(h * 60))} min`;
  if (h < 24) return `${Math.floor(h)} h`;
  return `${Math.floor(h / 24)} d ${Math.floor(h % 24)} h`;
}

export function textoEtiquetaHU(h: Pick<HULinha, "etiqueta_impressoes" | "etiqueta_ultimo_status">): { texto: string; cls: string } {
  if (!h.etiqueta_impressoes) return { texto: "Nunca impressa", cls: "text-yellow-400" };
  const erro = h.etiqueta_ultimo_status === "ERRO";
  return {
    texto: `${h.etiqueta_impressoes}x${erro ? " · último com erro" : ""}`,
    cls: erro ? "text-red-400" : "text-foreground",
  };
}

/** Por que a HU está divergente (texto para o supervisor). */
export function motivoDivergencia(h: Pick<HULinha, "status" | "estoque_enderecos" | "estoque_total">): string | null {
  if (h.status === "ARMAZENADA" && h.estoque_enderecos === 0) return "Armazenada, mas sem saldo no estoque";
  if (h.status === "ARMAZENADA" && h.estoque_enderecos > 1) return `Saldo em ${h.estoque_enderecos} endereços`;
  if ((h.status === "ABERTA" || h.status === "FECHADA") && h.estoque_total > 0) return "Tem saldo no estoque sem ter sido armazenada";
  return null;
}
