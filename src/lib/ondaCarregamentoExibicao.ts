import type { Tone } from "@/components/ds/tones";

/**
 * Exibição das Ondas de Carregamento (web e celular): rótulos e tons dos selos,
 * situação de cada item, filtros rápidos de itens e ação principal por status.
 * Mesmo molde de movimentoEntradaExibicao. A regra de negócio continua nas RPCs
 * (liberar_onda_separacao, retirar_onda_separacao, fn_cancelar_onda_carregamento,
 * separacao_limpar_*…); aqui só se decide o que mostrar e em que ordem.
 */

export interface SeloStatus {
  rotulo: string;
  tom: Tone;
}

/** Status da onda, na ordem do fluxo (é a ordem dos filtros). */
export const STATUS_ONDA: Record<string, SeloStatus> = {
  CRIADA: { rotulo: "Criada", tom: "neutral" },
  LIBERADO: { rotulo: "Liberada", tom: "neutral" },
  EM_PICKING: { rotulo: "Em separação", tom: "info" },
  SEPARADO: { rotulo: "Separada", tom: "neutral" },
  EM_CONFERENCIA: { rotulo: "Em conferência", tom: "info" },
  CONFERIDO: { rotulo: "Conferida", tom: "neutral" },
  EM_CARREGAMENTO: { rotulo: "Em carregamento", tom: "info" },
  CONCLUIDA: { rotulo: "Concluída", tom: "success" },
  /** Histórico: não é mais gravado (a integração fica em integracao_*). */
  EXPORTADA_ERP: { rotulo: "Concluída", tom: "success" },
  CANCELADA: { rotulo: "Cancelada", tom: "neutral" },
};

export const FILTRO_STATUS_ONDA: string[] = [
  "CRIADA", "LIBERADO", "EM_PICKING", "SEPARADO", "EM_CONFERENCIA", "CONFERIDO", "EM_CARREGAMENTO", "CONCLUIDA", "CANCELADA",
];

export function normalizarStatusOnda(status: string | null | undefined): string {
  return (status ?? "").trim().toUpperCase();
}

export function seloStatusOnda(status: string | null | undefined): SeloStatus {
  const s = normalizarStatusOnda(status);
  return STATUS_ONDA[s] ?? { rotulo: status || "—", tom: "neutral" };
}

/** Prioridade só vira selo quando foge do normal. */
export function seloPrioridade(prioridade: string | null | undefined): SeloStatus | null {
  switch ((prioridade ?? "").trim().toUpperCase()) {
    case "URGENTE": return { rotulo: "Urgente", tom: "danger" };
    case "ALTA": return { rotulo: "Prioridade alta", tom: "warning" };
    case "BAIXA": return { rotulo: "Prioridade baixa", tom: "neutral" };
    default: return null;
  }
}

export const PRIORIDADES_ONDA = ["URGENTE", "ALTA", "NORMAL", "BAIXA"] as const;
export const ROTULO_PRIORIDADE: Record<string, string> = { URGENTE: "Urgente", ALTA: "Alta", NORMAL: "Normal", BAIXA: "Baixa" };

/* ─────────────────────────── Itens ─────────────────────────── */

export const STATUS_ITEM_ONDA: Record<string, SeloStatus> = {
  PENDENTE: { rotulo: "Pendente", tom: "neutral" },
  EM_PICKING: { rotulo: "Em separação", tom: "info" },
  EM_SEPARACAO: { rotulo: "Em separação", tom: "info" },
  SEPARADO: { rotulo: "Separado", tom: "neutral" },
  EM_CONFERENCIA: { rotulo: "Em conferência", tom: "info" },
  CONFERIDO: { rotulo: "Conferido", tom: "success" },
  EMBARCADO: { rotulo: "Embarcado", tom: "success" },
  CORTE_TOTAL: { rotulo: "Cortado", tom: "warning" },
  CANCELADO: { rotulo: "Cancelado", tom: "neutral" },
  CANCELADA: { rotulo: "Cancelado", tom: "neutral" },
};

export function seloStatusItemOnda(status: string | null | undefined): SeloStatus {
  const s = (status ?? "").trim().toUpperCase();
  return STATUS_ITEM_ONDA[s] ?? { rotulo: status ? fraseDeCodigo(status) : "—", tom: "neutral" };
}

export type SituacaoItemOnda = "aguardando_separacao" | "aguardando_conferencia" | "concluido" | "cortado" | "cancelado";

export function situacaoItemOnda(status: string | null | undefined): SituacaoItemOnda {
  switch ((status ?? "").trim().toUpperCase()) {
    case "SEPARADO":
    case "EM_CONFERENCIA":
      return "aguardando_conferencia";
    case "CONFERIDO":
    case "EMBARCADO":
      return "concluido";
    case "CORTE_TOTAL":
      return "cortado";
    case "CANCELADO":
    case "CANCELADA":
      return "cancelado";
    default:
      // PENDENTE, EM_PICKING e qualquer valor novo: ainda falta separar.
      return "aguardando_separacao";
  }
}

export interface ItemExibicaoOnda {
  id: string;
  movimento_item_id: string;
  sku: string;
  descricao: string;
  qtd_esperada: number;
  qtd_separada: number;
  qtd_conferida: number;
  qtd_cortada: number;
  status: string;
  auto_separacao: boolean;
}

/** Itens com pendência de saldo/picking (pendências da RPC do detalhe, por item). */
export type ItensSemSaldo = ReadonlySet<string>;

export const itemSemSaldo = (item: Pick<ItemExibicaoOnda, "id" | "movimento_item_id">, semSaldo: ItensSemSaldo) =>
  semSaldo.has(item.movimento_item_id) || semSaldo.has(item.id);

export const itemComCorte = (item: Pick<ItemExibicaoOnda, "qtd_cortada" | "status">) =>
  Number(item.qtd_cortada || 0) > 0 || situacaoItemOnda(item.status) === "cortado";

export type FiltroItensOnda = "todos" | "sem_saldo" | "cortados" | "aguardando_separacao" | "aguardando_conferencia";

export const ROTULO_FILTRO_ITENS_ONDA: Record<FiltroItensOnda, string> = {
  todos: "Todos",
  sem_saldo: "Sem saldo",
  cortados: "Com corte",
  aguardando_separacao: "Aguardando separação",
  aguardando_conferencia: "Aguardando conferência",
};

const ORDEM_FILTROS: FiltroItensOnda[] = ["todos", "sem_saldo", "cortados", "aguardando_separacao", "aguardando_conferencia"];

export function itemOndaAtendeFiltro(item: ItemExibicaoOnda, filtro: FiltroItensOnda, semSaldo: ItensSemSaldo): boolean {
  switch (filtro) {
    case "todos": return true;
    case "sem_saldo": return itemSemSaldo(item, semSaldo);
    case "cortados": return itemComCorte(item);
    case "aguardando_separacao": return situacaoItemOnda(item.status) === "aguardando_separacao";
    case "aguardando_conferencia": return situacaoItemOnda(item.status) === "aguardando_conferencia";
  }
}

export function contarFiltrosItensOnda(itens: ItemExibicaoOnda[], semSaldo: ItensSemSaldo): Record<FiltroItensOnda, number> {
  const c = { todos: itens.length, sem_saldo: 0, cortados: 0, aguardando_separacao: 0, aguardando_conferencia: 0 };
  for (const it of itens) {
    for (const f of ORDEM_FILTROS.slice(1)) if (itemOndaAtendeFiltro(it, f, semSaldo)) c[f] += 1;
  }
  return c;
}

/** "Todos" sempre; os demais só com itens (ou quando ativos). */
export function filtrosItensOndaVisiveis(cont: Record<FiltroItensOnda, number>, ativo: FiltroItensOnda): FiltroItensOnda[] {
  return ORDEM_FILTROS.filter((f) => f === "todos" || f === ativo || cont[f] > 0);
}

/** Falta separar = esperado − separado − cortado (nunca negativo). */
export function faltaSepararItem(item: Pick<ItemExibicaoOnda, "qtd_esperada" | "qtd_separada" | "qtd_cortada">): number {
  return Math.max(0, Number(item.qtd_esperada || 0) - Number(item.qtd_separada || 0) - Number(item.qtd_cortada || 0));
}

export type OrdemItensOnda = "situacao" | "sku" | "corte";

export const ROTULO_ORDEM_ITENS_ONDA: Record<OrdemItensOnda, string> = { situacao: "Situação", sku: "SKU", corte: "Corte" };

const PESO: Record<SituacaoItemOnda, number> = {
  aguardando_separacao: 1, aguardando_conferencia: 2, cortado: 3, concluido: 4, cancelado: 5,
};

/** Situação: sem saldo → aguardando separação → aguardando conferência → concluídos. */
export function ordenarItensOnda<T extends ItemExibicaoOnda>(itens: T[], ordem: OrdemItensOnda, semSaldo: ItensSemSaldo): T[] {
  const porSku = (a: T, b: T) => (a.sku ?? "").localeCompare(b.sku ?? "", "pt-BR", { numeric: true });
  const copia = [...itens];
  if (ordem === "sku") return copia.sort(porSku);
  if (ordem === "corte") return copia.sort((a, b) => Number(b.qtd_cortada || 0) - Number(a.qtd_cortada || 0) || porSku(a, b));
  const peso = (i: T) => (itemSemSaldo(i, semSaldo) ? 0 : PESO[situacaoItemOnda(i.status)]);
  return copia.sort((a, b) => peso(a) - peso(b) || porSku(a, b));
}

/** Status de execução das abas Separação e Conferência. */
export function seloExecucaoOnda(status: string | null | undefined): SeloStatus {
  switch ((status ?? "").trim().toUpperCase()) {
    case "CONCLUIDA":
    case "CONCLUIDO":
    case "FINALIZADA":
      return { rotulo: "Concluída", tom: "success" };
    case "EM_ANDAMENTO":
    case "EM_SEPARACAO":
      return { rotulo: "Em andamento", tom: "info" };
    case "PAUSADA":
      return { rotulo: "Pausada", tom: "warning" };
    case "CANCELADA":
    case "CANCELADO":
      return { rotulo: "Cancelada", tom: "neutral" };
    default:
      return { rotulo: status ? fraseDeCodigo(status) : "—", tom: "neutral" };
  }
}

/** "SEM_SALDO_PICKING" → "Sem saldo picking". */
export function fraseDeCodigo(codigo: string): string {
  const t = codigo.replace(/_/g, " ").trim().toLowerCase();
  return t ? t.charAt(0).toUpperCase() + t.slice(1) : "";
}

/* ─────────────────────────── Ações ─────────────────────────── */

export type AcaoOnda =
  | "liberar"
  | "retirar"
  | "responsaveis"
  | "prioridade"
  | "limpar_separacao"
  | "limpar_conferencia"
  | "cancelar"
  | "cancelar_excluir";

export const ROTULO_ACAO_ONDA: Record<AcaoOnda, string> = {
  liberar: "Liberar para separação",
  retirar: "Retirar da separação",
  responsaveis: "Responsáveis",
  prioridade: "Prioridade",
  limpar_separacao: "Limpar separação",
  limpar_conferencia: "Limpar conferência",
  cancelar: "Cancelar onda",
  cancelar_excluir: "Cancelar e excluir pedidos",
};

/** Irreversíveis: sempre no "Mais ações", separadas e com confirmação. */
export const ACAO_ONDA_DESTRUTIVA: Record<AcaoOnda, boolean> = {
  liberar: false,
  retirar: false,
  responsaveis: false,
  prioridade: false,
  limpar_separacao: true,
  limpar_conferencia: true,
  cancelar: true,
  cancelar_excluir: true,
};

const FINAIS = new Set(["CONCLUIDA", "EXPORTADA_ERP", "CANCELADA"]);
const COM_RESPONSAVEIS = new Set(["CRIADA", "LIBERADO", "EM_PICKING", "SEPARADO", "EM_CONFERENCIA"]);

function acaoVale(acao: AcaoOnda, s: string): boolean {
  if (FINAIS.has(s)) return false;
  switch (acao) {
    case "liberar": return s === "CRIADA";
    case "retirar": return s === "LIBERADO" || s === "EM_PICKING";
    case "responsaveis": return COM_RESPONSAVEIS.has(s);
    case "limpar_separacao": return ["LIBERADO", "EM_PICKING", "SEPARADO", "EM_CONFERENCIA", "CONFERIDO"].includes(s);
    case "limpar_conferencia": return ["EM_CONFERENCIA", "CONFERIDO"].includes(s);
    default: return true;
  }
}

const PRINCIPAL: Record<string, AcaoOnda> = {
  CRIADA: "liberar",
  LIBERADO: "responsaveis",
  EM_PICKING: "responsaveis",
  SEPARADO: "responsaveis",
  EM_CONFERENCIA: "responsaveis",
};

const ORDEM_ACOES: AcaoOnda[] = [
  "liberar", "retirar", "responsaveis", "prioridade", "limpar_separacao", "limpar_conferencia", "cancelar", "cancelar_excluir",
];

export interface AcoesOnda {
  principal: AcaoOnda | null;
  demais: AcaoOnda[];
}

/** Ações da onda: uma principal (nunca destrutiva) e as demais no "Mais ações". */
export function acoesOnda(status: string | null | undefined, permitida: (a: AcaoOnda) => boolean = () => true): AcoesOnda {
  const s = normalizarStatusOnda(status);
  const validas = ORDEM_ACOES.filter((a) => acaoVale(a, s) && permitida(a));
  const sugerida = PRINCIPAL[s];
  const principal = sugerida && validas.includes(sugerida) ? sugerida : null;
  return { principal, demais: validas.filter((a) => a !== principal) };
}

/* ─────────────────────────── Progresso ─────────────────────────── */

export function progressoOnda(esperado: unknown, separado: unknown, conferido: unknown) {
  const e = Math.max(0, Number(esperado) || 0);
  const s = Math.max(0, Number(separado) || 0);
  const c = Math.max(0, Number(conferido) || 0);
  const frac = (v: number) => (e > 0 ? Math.min(1, v / e) : 0);
  return { esperado: e, separado: s, conferido: c, fracSeparado: frac(s), fracConferido: frac(c) };
}

export const fmtQtdOnda = (n: number | null | undefined) => Number(n ?? 0).toLocaleString("pt-BR");

export function textoProgressoOnda(esperado: unknown, separado: unknown, conferido: unknown): string {
  const p = progressoOnda(esperado, separado, conferido);
  return `Separado ${fmtQtdOnda(p.separado)}/${fmtQtdOnda(p.esperado)} · Conferido ${fmtQtdOnda(p.conferido)}/${fmtQtdOnda(p.esperado)}`;
}
