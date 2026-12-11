/**
 * Rótulos, cores e textos do abastecimento. Só exibe o que as RPCs devolvem; nenhuma regra é decidida aqui.
 * Cores por etapa (src/AGENTS.md): esperando alguém = warning, executando = info, terminou = success,
 * erro = danger, saiu do fluxo = neutral.
 */
import type { Tone } from "@/components/ds";
import type {
  Caminho, SemOrigem, EtapaAbastTarefa, EtapaColetor, ItemColetor, ItemSimulado, ItemTarefa, ModoAbast, Prioridade,
  StatusAbastecimento, TipoAbastecimento, UnidadeAbast,
} from "@/lib/abastecimentoService";

const fmt = (n: number | null | undefined) => (n == null ? "—" : Number(n).toLocaleString("pt-BR"));

export const TIPO_ABAST: Record<TipoAbastecimento, string> = {
  CORRETIVO: "Corretivo",
  PREVENTIVO: "Preventivo",
  REATIVO: "Falta na separação",
};

export const STATUS_ABAST: Record<StatusAbastecimento, { label: string; tone: Tone }> = {
  GERADO: { label: "Gerado", tone: "warning" },
  EM_EXECUCAO: { label: "Em execução", tone: "info" },
  FINALIZADO: { label: "Finalizado", tone: "success" },
  CANCELADO: { label: "Cancelado", tone: "neutral" },
};

export const ETAPA_TAREFA: Record<EtapaAbastTarefa, { label: string; tone: Tone }> = {
  AGUARDANDO_DESCIDA: { label: "Aguardando descida", tone: "warning" },
  PRONTA: { label: "Pronta para abastecer", tone: "warning" },
  AGUARDANDO_DEVOLUCAO: { label: "Aguardando devolução", tone: "warning" },
  CONCLUIDA: { label: "Concluída", tone: "success" },
  CANCELADA: { label: "Cancelada", tone: "neutral" },
};

/** Etapa da tarefa vista pelo gestor: "em execução" quando a tarefa da etapa já começou. */
export function seloEtapaTarefa(etapa: EtapaAbastTarefa, statusTarefaEtapa?: string | null): { label: string; tone: Tone } {
  if (statusTarefaEtapa === "EM_ANDAMENTO" || statusTarefaEtapa === "PAUSADA") {
    if (etapa === "AGUARDANDO_DESCIDA") return { label: "Descendo", tone: "info" };
    if (etapa === "PRONTA") return { label: "Abastecendo", tone: "info" };
    if (etapa === "AGUARDANDO_DEVOLUCAO") return { label: "Devolvendo", tone: "info" };
  }
  return ETAPA_TAREFA[etapa] ?? { label: etapa, tone: "neutral" };
}

export const ETAPA_COLETOR: Record<EtapaColetor, { label: string; acao: string }> = {
  DESCER: { label: "Descer HU", acao: "Descer" },
  ABASTECER: { label: "Abastecer", acao: "Abastecer" },
  DEVOLVER: { label: "Devolver HU", acao: "Devolver" },
};

/** Só prioridades fora do normal ganham selo. */
export function seloPrioridade(p: Prioridade | null | undefined): { label: string; tone: Tone } | null {
  if (p === "URGENTE") return { label: "Urgente", tone: "danger" };
  if (p === "ALTA") return { label: "Alta", tone: "warning" };
  return null;
}

export const CAMINHO: Record<Caminho, string> = {
  INTEIRA: "HU inteira ao picking",
  NO_LUGAR: "Tirar no lugar",
  DESCER: "Descer a HU",
};

export const MODO: Record<ModoAbast, string> = {
  DIRETO: "Direto ao picking",
  STAGING: "Via staging",
  MISTO: "Misto",
};

export const MODO_DESCRICAO: Record<ModoAbast, string> = {
  DIRETO: "Quem desce a HU leva ao picking e devolve a sobra.",
  STAGING: "A HU desce para o staging; outro operador abastece e devolve.",
  MISTO: "O operador da empilhadeira escolhe, em cada HU, levar ao picking ou deixar no staging.",
};

/**
 * Caixas + unidades pelo fator de caixa do produto (dono, 11/12/2026): 18 un. com fator 8 = "2 cx + 2 un.".
 * Sem fator (ou abaixo de uma caixa) fica só em unidades.
 */
export function textoCaixas(quantidade: number, fator: number | null | undefined): string {
  const q = Number(quantidade) || 0;
  const f = Number(fator) || 0;
  if (f <= 1 || q < f) return `${fmt(q)} un.`;
  const cx = Math.floor(q / f);
  const resto = Math.round((q - cx * f) * 1000) / 1000;
  return resto > 0 ? `${fmt(cx)} cx + ${fmt(resto)} un.` : `${fmt(cx)} cx`;
}

/** Quantidade como o operador conta, com o total em unidades: "2 cx + 2 un. (18 un.)", "HU inteira · 2 cx (16 un.)", "7 un.". */
export function textoQuantidade(p: { quantidade: number; unidade: UnidadeAbast; fator: number; caixas?: number | null }): string {
  const q = Number(p.quantidade) || 0;
  const emCaixas = Number(p.fator) > 1 && q >= Number(p.fator);
  const base = emCaixas ? `${textoCaixas(q, p.fator)} (${fmt(q)} un.)` : `${fmt(q)} un.`;
  return p.unidade === "HU_INTEIRA" ? `HU inteira · ${base}` : base;
}

/** Como a HU sai do pulmão: com empilhadeira, inteira, ou retirada no lugar. */
export function textoComoRetirar(p: Pick<ItemSimulado, "caminho" | "exige_empilhadeira" | "modo_execucao">): string {
  if (p.caminho === "INTEIRA") return p.exige_empilhadeira ? "Empilhadeira · HU inteira" : "HU inteira";
  if (p.caminho === "DESCER") return p.modo_execucao === "STAGING" ? "Empilhadeira · pelo staging" : "Empilhadeira · direto";
  return "Tirar no lugar";
}

/** Saldo do picking com mínimo e máximo: "4 de 10–40". */
export function textoSaldoPicking(saldo: number, minimo: number | null, maximo: number | null): string {
  if (minimo == null && maximo == null) return fmt(saldo);
  return `${fmt(saldo)} de ${fmt(minimo)}–${fmt(maximo)}`;
}

/** Quem está com a tarefa no coletor, como nas outras listas do coletor. */
export function textoResponsavel(i: Pick<ItemColetor, "com_voce" | "com" | "disponivel">): { texto: string; tone: "success" | "muted" } {
  if (i.com_voce) return { texto: `Com você`, tone: "success" };
  if (i.com) return { texto: `Com: ${i.com}`, tone: "muted" };
  return { texto: "Disponível para assumir", tone: "muted" };
}

/** Rua/prédio/nível da origem, para o operador planejar o caminho. */
export function textoLocalOrigem(i: Pick<ItemColetor, "origem_rua" | "origem_predio" | "origem_nivel">): string | null {
  const partes = [
    i.origem_rua ? `Rua ${i.origem_rua}` : null,
    i.origem_predio ? `Prédio ${i.origem_predio}` : null,
    i.origem_nivel != null ? `Nível ${i.origem_nivel}` : null,
  ].filter(Boolean);
  return partes.length ? partes.join(" · ") : null;
}

/** Quantas caixas o operador digita e quantas unidades isso dá. */
export function unidadesDaEntrada(valor: number, item: Pick<ItemTarefa, "unidade" | "fator">): number {
  if (!Number.isFinite(valor) || valor <= 0) return 0;
  return item.unidade === "CAIXA" && item.fator > 1 ? valor * item.fator : valor;
}

/** Valor inicial da entrada (em caixas para CAIXA). */
export function entradaInicial(item: Pick<ItemTarefa, "unidade" | "fator" | "quantidade" | "entregue">): number {
  const falta = Math.max(item.quantidade - (item.entregue ?? 0), 0);
  return item.unidade === "CAIXA" && item.fator > 1 ? Math.floor(falta / item.fator) : falta;
}

/** Etapas que o coletor mostra para o perfil, na ordem do processo. */
export function etapasVisiveis(perm: { descer_hu: boolean; abastecer: boolean; devolver_hu: boolean }, modo: ModoAbast): EtapaColetor[] {
  const r: EtapaColetor[] = [];
  if (perm.descer_hu && modo !== "DIRETO") r.push("DESCER");
  if (perm.abastecer || perm.descer_hu) r.push("ABASTECER");
  if (perm.devolver_hu || perm.descer_hu) r.push("DEVOLVER");
  return r;
}

/** Texto curto do resultado da geração, para o toast/diálogo. */
export function resumoGeracao(r: { codigo: string; total_tarefas: number; sem_origem: SemOrigem[]; mudancas: unknown[]; itens?: { picking_endereco_id: string }[] }): string {
  const c = classificarSemOrigem(r.sem_origem, (r.itens ?? []).map((i) => i.picking_endereco_id));
  const regra = c.porRegra.reduce((s, x) => s + x.pickings.length, 0);
  const partes: string[] = [];
  if (r.total_tarefas > 0) partes.push(r.total_tarefas === 1 ? "1 tarefa gerada" : `${fmt(r.total_tarefas)} tarefas geradas`);
  if (r.mudancas.length) partes.push(r.mudancas.length === 1 ? "1 picking mudou desde a simulação" : `${fmt(r.mudancas.length)} pickings mudaram desde a simulação`);
  if (regra) partes.push(regra === 1 ? "1 barrado por regra do picking" : `${fmt(regra)} barrados por regra do picking`);
  if (c.semSaldo) partes.push(c.semSaldo === 1 ? "1 sem saldo no pulmão" : `${fmt(c.semSaldo)} sem saldo no pulmão`);
  if (!partes.length) return "Nenhum picking precisa de abastecimento agora.";
  return partes.join(" · ") + ".";
}

export const ETAPA_EXECUCAO: Record<string, string> = {
  "ABAST": "Abastecer",
  "ABAST-DESC": "Descer HU",
  "ABAST-DEV": "Devolver HU",
};

// ───── Pedido de geração (painel → tela de geração) ─────
const CHAVE_PEDIDO = "abast_pedido_geracao";
export interface PedidoGeracao { tipo: "CORRETIVO" | "PREVENTIVO"; pickings: string[] }

export function guardarPedidoGeracao(p: PedidoGeracao): void {
  try { sessionStorage.setItem(CHAVE_PEDIDO, JSON.stringify(p)); } catch { /* sem armazenamento: abre com o padrão */ }
}

/** Lê e apaga o pedido (a tela de geração usa uma vez). */
export function lerPedidoGeracao(): PedidoGeracao {
  try {
    const raw = sessionStorage.getItem(CHAVE_PEDIDO);
    sessionStorage.removeItem(CHAVE_PEDIDO);
    const p = raw ? (JSON.parse(raw) as Partial<PedidoGeracao>) : {};
    return { tipo: p.tipo === "PREVENTIVO" ? "PREVENTIVO" : "CORRETIVO", pickings: Array.isArray(p.pickings) ? p.pickings.filter((x) => typeof x === "string") : [] };
  } catch {
    return { tipo: "CORRETIVO", pickings: [] };
  }
}

export const STATUS_TAREFA: Record<string, string> = {
  CRIADA: "Criada", ATRIBUIDA: "Atribuída", EM_ANDAMENTO: "Em andamento", PAUSADA: "Pausada",
  CONCLUIDA: "Concluída", CANCELADA: "Cancelada", AUDITADA: "Auditada", DIVERGENTE: "Divergente",
};

// ───── Filtros da lista de documentos ─────
export const POR_PAGINA_DOCS = 50;

export type FiltroStatus = "ABERTOS" | "TODOS" | StatusAbastecimento;
export interface FiltrosDocumentos {
  status: FiltroStatus;
  tipo: TipoAbastecimento | "TODOS";
  dataDe: string;
  dataAte: string;
  pagina: number;
}

export function statusDoFiltro(s: FiltroStatus): StatusAbastecimento[] | null {
  if (s === "TODOS") return null;
  if (s === "ABERTOS") return ["GERADO", "EM_EXECUCAO"];
  return [s];
}


// ───── Pickings sem origem: o que o supervisor decide × o que é falta de saldo ─────
/** Falta de saldo no pulmão não é decisão do abastecimento (compras/reposição): vira só um número. */
export const ehSemSaldoPulmao = (motivo: string | null | undefined) => (motivo ?? "").startsWith("Sem saldo no pulmão");

export interface MotivoRegra { motivo: string; pickings: SemOrigem[] }

/**
 * Separa os pickings sem origem da simulação/geração: os sem saldo no pulmão viram só a contagem; os barrados por regra
 * do picking (lote, validade, outro produto, bloqueado, inativo, sem capacidade) ficam agrupados por motivo, porque o
 * supervisor pode agir neles. Picking que também tem tarefa (atendido em parte) não conta.
 */
export function classificarSemOrigem(semOrigem: SemOrigem[], pickingsComTarefa: Iterable<string> = []): { semSaldo: number; porRegra: MotivoRegra[] } {
  const atendidos = new Set(pickingsComTarefa);
  const semSaldo = new Set<string>();
  const regra = new Map<string, Map<string, SemOrigem>>();
  for (const s of semOrigem) {
    if (atendidos.has(s.picking_endereco_id)) continue;
    if (ehSemSaldoPulmao(s.motivo)) { semSaldo.add(s.picking_endereco_id); continue; }
    const motivo = s.motivo || "Sem origem";
    if (!regra.has(motivo)) regra.set(motivo, new Map());
    regra.get(motivo)!.set(s.picking_endereco_id, s);
  }
  const porRegra = [...regra.entries()]
    .map(([motivo, m]) => ({ motivo, pickings: [...m.values()] }))
    .sort((a, b) => b.pickings.length - a.pickings.length || a.motivo.localeCompare(b.motivo));
  return { semSaldo: semSaldo.size, porRegra };
}

/** "3 pickings não entram por regra do picking: 2 lote diferente do picking, 1 picking bloqueado". */
export function textoRegras(porRegra: { motivo: string; pickings: number | unknown[] }[]): string | null {
  const itens = porRegra.map((r) => ({ motivo: r.motivo, n: Array.isArray(r.pickings) ? r.pickings.length : Number(r.pickings) }));
  const total = itens.reduce((s, r) => s + r.n, 0);
  if (!total) return null;
  const partes = itens.map((r) => `${fmt(r.n)} ${r.motivo.charAt(0).toLowerCase()}${r.motivo.slice(1)}`).join(", ");
  return `${total === 1 ? "1 picking não entra" : `${fmt(total)} pickings não entram`} por regra do picking: ${partes}.`;
}
