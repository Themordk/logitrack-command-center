import type { Tone } from "@/components/ds/tones";

/**
 * Exibição do Movimento de Entrada (web e celular): rótulos e tons dos selos,
 * situação de cada item, filtros rápidos de itens e ação principal por status.
 *
 * A regra de negócio continua no banco (as RPCs recusam o que não vale); aqui só
 * se decide o que mostrar e em que ordem. Ondas de Carregamento segue o mesmo molde.
 */

export interface SeloStatus {
  rotulo: string;
  tom: Tone;
}

/** Status do movimento, na ordem do fluxo (é a ordem dos filtros). */
export const STATUS_MOVIMENTO_ENTRADA: Record<string, SeloStatus> = {
  GERADO: { rotulo: "Gerado", tom: "warning" },
  LIBERADO: { rotulo: "Liberado", tom: "warning" },
  ERRO_TRANSPORTADOR: { rotulo: "Erro no transporte", tom: "danger" },
  EM_CONFERENCIA: { rotulo: "Em conferência", tom: "info" },
  CONFERIDO: { rotulo: "Conferido", tom: "warning" },
  DIVERGENCIA: { rotulo: "Divergência", tom: "danger" },
  LIB_ARMAZENAGEM: { rotulo: "Liberado p/ armazenagem", tom: "warning" },
  ARMAZENAGEM_PARCIAL: { rotulo: "Armazenagem parcial", tom: "info" },
  ARMAZENADO: { rotulo: "Armazenado", tom: "success" },
  EXPORTADO: { rotulo: "Exportado", tom: "success" },
  CANCELADO: { rotulo: "Cancelado", tom: "neutral" },
};

/** Grafias antigas que ainda aparecem em registros e na view legada. */
const ALIAS_STATUS: Record<string, string> = {
  "EM CONFERENCIA": "EM_CONFERENCIA",
  "LIB. ARMAZENAGEM": "LIB_ARMAZENAGEM",
};

export function normalizarStatusMovimento(status: string | null | undefined): string {
  const s = (status ?? "").trim().toUpperCase();
  return ALIAS_STATUS[s] ?? s;
}

export function seloStatusMovimento(status: string | null | undefined): SeloStatus {
  const s = normalizarStatusMovimento(status);
  return STATUS_MOVIMENTO_ENTRADA[s] ?? { rotulo: status || "—", tom: "neutral" };
}

/** Status oferecidos no filtro, do mais urgente para o concluído (chips do celular). */
export const FILTRO_STATUS_MOVIMENTO: string[] = [
  "DIVERGENCIA",
  "ERRO_TRANSPORTADOR",
  "GERADO",
  "LIBERADO",
  "EM_CONFERENCIA",
  "CONFERIDO",
  "LIB_ARMAZENAGEM",
  "ARMAZENAGEM_PARCIAL",
  "ARMAZENADO",
  "EXPORTADO",
  "CANCELADO",
];

/* ─────────────────────────── Itens ─────────────────────────── */

export const STATUS_ITEM_ENTRADA: Record<string, SeloStatus> = {
  PENDENTE: { rotulo: "Pendente", tom: "warning" },
  EM_ANDAMENTO: { rotulo: "Em conferência", tom: "info" },
  CONFERIDO: { rotulo: "Conferido", tom: "warning" },
  DIVERGENTE: { rotulo: "Divergente", tom: "danger" },
  CONCLUIDO: { rotulo: "Armazenado", tom: "success" },
  ARMAZENADO: { rotulo: "Armazenado", tom: "success" },
  CANCELADO: { rotulo: "Cancelado", tom: "neutral" },
};

/** Armazenagem pela metade (11/12/2026). */
export const SELO_ARMAZENAGEM_PARCIAL_ITEM: SeloStatus = { rotulo: "Armazenagem parcial", tom: "info" };

/**
 * O banco grava EM_ANDAMENTO tanto na conferência em andamento quanto na armazenagem parcial
 * (finalizar_armazenagem com parte guardada). Com quantidade armazenada, é armazenagem parcial.
 */
export function emArmazenagemParcial(status: string | null | undefined, qtdArmazenada?: number | null): boolean {
  return (status ?? "").trim().toUpperCase() === "EM_ANDAMENTO" && Number(qtdArmazenada ?? 0) > 0;
}

export function seloStatusItem(status: string | null | undefined, qtdArmazenada?: number | null): SeloStatus {
  if (emArmazenagemParcial(status, qtdArmazenada)) return SELO_ARMAZENAGEM_PARCIAL_ITEM;
  const s = (status ?? "").trim().toUpperCase();
  return STATUS_ITEM_ENTRADA[s] ?? { rotulo: status || "—", tom: "neutral" };
}

export type SituacaoItemEntrada =
  | "divergente"
  | "aguardando_conferencia"
  | "aguardando_armazenagem"
  | "armazenado"
  | "cancelado";

/** Situação do item pelo status gravado no banco (status_item_movimento). */
export function situacaoItemEntrada(status: string | null | undefined, qtdArmazenada?: number | null): SituacaoItemEntrada {
  if (emArmazenagemParcial(status, qtdArmazenada)) return "aguardando_armazenagem";
  switch ((status ?? "").trim().toUpperCase()) {
    case "DIVERGENTE":
      return "divergente";
    case "CONFERIDO":
      return "aguardando_armazenagem";
    case "ARMAZENADO":
    case "CONCLUIDO":
      return "armazenado";
    case "CANCELADO":
      return "cancelado";
    default:
      // PENDENTE, EM_ANDAMENTO sem nada armazenado e qualquer valor novo: ainda falta conferir.
      return "aguardando_conferencia";
  }
}

export interface ItemExibicaoEntrada {
  sku: string;
  descricao: string;
  qtd_esperada: number;
  qtd_conferida: number;
  qtd_armazenada: number | null;
  status_item_movimento: string;
  sem_picking: boolean;
  sem_ean: boolean;
}

export function itemTemAlerta(item: Pick<ItemExibicaoEntrada, "sem_picking" | "sem_ean">): boolean {
  return !!item.sem_picking || !!item.sem_ean;
}

/** Alertas do item em texto (no toque não há tooltip). */
export function alertasItem(item: Pick<ItemExibicaoEntrada, "sem_picking" | "sem_ean">): string[] {
  const a: string[] = [];
  if (item.sem_picking) a.push("Sem picking");
  if (item.sem_ean) a.push("Sem EAN");
  return a;
}

/**
 * Diferença conferida − esperada, só depois que a conferência do item terminou
 * (antes disso "faltar" é só o que ainda não foi lido). null = não se aplica.
 */
export function diferencaItem(
  item: Pick<ItemExibicaoEntrada, "qtd_esperada" | "qtd_conferida" | "status_item_movimento"> & Partial<Pick<ItemExibicaoEntrada, "qtd_armazenada">>,
): number | null {
  const sit = situacaoItemEntrada(item.status_item_movimento, item.qtd_armazenada);
  if (sit === "aguardando_conferencia" || sit === "cancelado") return null;
  const d = Number(item.qtd_conferida ?? 0) - Number(item.qtd_esperada ?? 0);
  return d === 0 ? null : d;
}

export function textoDiferenca(d: number): string {
  const n = Math.abs(d).toLocaleString("pt-BR");
  return d < 0 ? `Faltam ${n}` : `Sobram ${n}`;
}

export type FiltroItensEntrada = "todos" | "divergentes" | "aguardando_conferencia" | "aguardando_armazenagem" | "com_alerta";

export const ROTULO_FILTRO_ITENS: Record<FiltroItensEntrada, string> = {
  todos: "Todos",
  divergentes: "Divergentes",
  aguardando_conferencia: "Aguardando conferência",
  aguardando_armazenagem: "Aguardando armazenagem",
  com_alerta: "Com alerta",
};

export function itemAtendeFiltro(item: ItemExibicaoEntrada, filtro: FiltroItensEntrada): boolean {
  switch (filtro) {
    case "todos":
      return true;
    case "divergentes":
      return situacaoItemEntrada(item.status_item_movimento, item.qtd_armazenada) === "divergente";
    case "aguardando_conferencia":
      return situacaoItemEntrada(item.status_item_movimento, item.qtd_armazenada) === "aguardando_conferencia";
    case "aguardando_armazenagem":
      return situacaoItemEntrada(item.status_item_movimento, item.qtd_armazenada) === "aguardando_armazenagem";
    case "com_alerta":
      return itemTemAlerta(item) && situacaoItemEntrada(item.status_item_movimento, item.qtd_armazenada) !== "cancelado";
  }
}

export function contarFiltrosItens(itens: ItemExibicaoEntrada[]): Record<FiltroItensEntrada, number> {
  const c: Record<FiltroItensEntrada, number> = {
    todos: itens.length, divergentes: 0, aguardando_conferencia: 0, aguardando_armazenagem: 0, com_alerta: 0,
  };
  for (const it of itens) {
    for (const f of ["divergentes", "aguardando_conferencia", "aguardando_armazenagem", "com_alerta"] as const) {
      if (itemAtendeFiltro(it, f)) c[f] += 1;
    }
  }
  return c;
}

/** Filtros rápidos que aparecem: "Todos" sempre; os demais só com contagem > 0 (ou se estiver ativo). */
export function filtrosItensVisiveis(cont: Record<FiltroItensEntrada, number>, ativo: FiltroItensEntrada): FiltroItensEntrada[] {
  const ordem: FiltroItensEntrada[] = ["todos", "divergentes", "aguardando_conferencia", "aguardando_armazenagem", "com_alerta"];
  return ordem.filter((f) => f === "todos" || f === ativo || cont[f] > 0);
}

/** Busca por SKU ou descrição, sem acento e sem caixa. */
export function itemAtendeBusca(item: Pick<ItemExibicaoEntrada, "sku" | "descricao">, busca: string): boolean {
  const termo = semAcento(busca.trim());
  if (!termo) return true;
  return semAcento(item.sku ?? "").includes(termo) || semAcento(item.descricao ?? "").includes(termo);
}

function semAcento(s: string): string {
  return s.normalize("NFD").replace(/\p{M}/gu, "").toLowerCase();
}

const PESO_SITUACAO: Record<SituacaoItemEntrada, number> = {
  divergente: 0,
  aguardando_conferencia: 1,
  aguardando_armazenagem: 2,
  armazenado: 3,
  cancelado: 4,
};

export type OrdemItensEntrada = "situacao" | "sku" | "diferenca";

export const ROTULO_ORDEM_ITENS: Record<OrdemItensEntrada, string> = {
  situacao: "Situação",
  sku: "SKU",
  diferenca: "Diferença",
};

/** Ordena sem mexer no array original. Situação: divergentes → pendentes → concluídos. */
export function ordenarItensEntrada<T extends ItemExibicaoEntrada>(itens: T[], ordem: OrdemItensEntrada): T[] {
  const porSku = (a: T, b: T) => (a.sku ?? "").localeCompare(b.sku ?? "", "pt-BR", { numeric: true });
  const copia = [...itens];
  if (ordem === "sku") return copia.sort(porSku);
  if (ordem === "diferenca") {
    return copia.sort((a, b) => Math.abs(diferencaItem(b) ?? 0) - Math.abs(diferencaItem(a) ?? 0) || porSku(a, b));
  }
  return copia.sort((a, b) =>
    PESO_SITUACAO[situacaoItemEntrada(a.status_item_movimento, a.qtd_armazenada)] - PESO_SITUACAO[situacaoItemEntrada(b.status_item_movimento, b.qtd_armazenada)]
    || Number(itemTemAlerta(b)) - Number(itemTemAlerta(a))
    || porSku(a, b));
}

/** Status de uma execução (linha das abas Conferência e Armazenagem). */
export function seloExecucao(status: string | null | undefined): SeloStatus {
  switch ((status ?? "").trim().toUpperCase()) {
    case "CONCLUIDA":
    case "CONCLUIDO":
      return { rotulo: "Concluída", tom: "success" };
    case "EM_ANDAMENTO":
      return { rotulo: "Em andamento", tom: "info" };
    case "PAUSADA":
      return { rotulo: "Pausada", tom: "warning" };
    case "CANCELADA":
    case "CANCELADO":
      return { rotulo: "Cancelada", tom: "neutral" };
    default: {
      const t = (status ?? "").replace(/_/g, " ").toLowerCase();
      return { rotulo: t ? t.charAt(0).toUpperCase() + t.slice(1) : "—", tom: "neutral" };
    }
  }
}

/* ─────────────────────────── Ações ─────────────────────────── */

export type AcaoMovimentoEntrada =
  | "liberar_conferencia"
  | "retirar_conferencia"
  | "liberar_armazenagem"
  | "liberar_erro_transporte"
  | "responsaveis"
  | "cancelar"
  | "cancelar_excluir";

export const ROTULO_ACAO_MOVIMENTO: Record<AcaoMovimentoEntrada, string> = {
  liberar_conferencia: "Liberar conferência",
  retirar_conferencia: "Retirar da conferência",
  liberar_armazenagem: "Liberar armazenagem",
  liberar_erro_transporte: "Liberar com erro no transporte",
  responsaveis: "Responsáveis",
  cancelar: "Cancelar movimento",
  cancelar_excluir: "Cancelar e excluir documento",
};

export const ACAO_DESTRUTIVA: Record<AcaoMovimentoEntrada, boolean> = {
  liberar_conferencia: false,
  retirar_conferencia: false,
  liberar_armazenagem: false,
  liberar_erro_transporte: false,
  responsaveis: false,
  cancelar: true,
  cancelar_excluir: true,
};

const FINAIS = new Set(["ARMAZENADO", "EXPORTADO", "CANCELADO"]);

/** Ação que resolve a etapa atual (a primária da barra do celular). */
const PRINCIPAL: Record<string, AcaoMovimentoEntrada> = {
  GERADO: "liberar_conferencia",
  LIBERADO: "responsaveis",
  EM_CONFERENCIA: "responsaveis",
  CONFERIDO: "liberar_armazenagem",
  DIVERGENCIA: "liberar_armazenagem",
  ERRO_TRANSPORTADOR: "liberar_erro_transporte",
  LIB_ARMAZENAGEM: "responsaveis",
  ARMAZENAGEM_PARCIAL: "responsaveis",
};

/** Em quais status cada ação aparece no celular (o banco continua decidindo se pode). */
function acaoVale(acao: AcaoMovimentoEntrada, s: string): boolean {
  if (FINAIS.has(s)) return false;
  switch (acao) {
    case "liberar_conferencia":
      return s === "GERADO";
    case "retirar_conferencia":
      return s === "LIBERADO" || s === "EM_CONFERENCIA";
    case "liberar_armazenagem":
      return s !== "GERADO";
    case "liberar_erro_transporte":
      return s !== "GERADO";
    default:
      return true;
  }
}

const ORDEM_ACOES: AcaoMovimentoEntrada[] = [
  "liberar_conferencia",
  "liberar_armazenagem",
  "liberar_erro_transporte",
  "retirar_conferencia",
  "responsaveis",
  "cancelar",
  "cancelar_excluir",
];

export interface AcoesDoStatus {
  principal: AcaoMovimentoEntrada | null;
  demais: AcaoMovimentoEntrada[];
}

/**
 * Ações do movimento no celular: uma principal (nunca destrutiva) e as demais no
 * "Mais ações". `permitida` filtra pela permissão do usuário (usePodeExecutar).
 */
export function acoesMovimentoEntrada(
  status: string | null | undefined,
  permitida: (acao: AcaoMovimentoEntrada) => boolean = () => true,
): AcoesDoStatus {
  const s = normalizarStatusMovimento(status);
  const validas = ORDEM_ACOES.filter((a) => acaoVale(a, s) && permitida(a));
  const sugerida = PRINCIPAL[s];
  const principal = sugerida && validas.includes(sugerida) ? sugerida : null;
  return { principal, demais: validas.filter((a) => a !== principal) };
}

/* ─────────────────────────── Progresso ─────────────────────────── */

export interface ProgressoMovimento {
  esperado: number;
  conferido: number;
  armazenado: number;
  /** Frações 0–1 para a barra (limitadas a 1: sobra não estoura a barra). */
  fracConferido: number;
  fracArmazenado: number;
}

export function progressoMovimento(esperado: unknown, conferido: unknown, armazenado: unknown): ProgressoMovimento {
  const e = Math.max(0, Number(esperado) || 0);
  const c = Math.max(0, Number(conferido) || 0);
  const a = Math.max(0, Number(armazenado) || 0);
  const frac = (v: number) => (e > 0 ? Math.min(1, v / e) : 0);
  return { esperado: e, conferido: c, armazenado: a, fracConferido: frac(c), fracArmazenado: frac(a) };
}

export const fmtQtd = (n: number | null | undefined) => Number(n ?? 0).toLocaleString("pt-BR");
