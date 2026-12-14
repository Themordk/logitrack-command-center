/**
 * Itens do inventário (tela Atividades › Inventário › itens).
 *
 * Fonte única: `rpc_inventario_itens` (Onda 1, 2026-11-29). O banco decide contagens
 * existentes, quantidade final, diferença, resultado do item, indicadores, filtros,
 * ordenação e página; a tela só formata e exibe. Antes a tela lia a view
 * `inventario_item_resumo`, que chamava de "divergência" a 3ª contagem.
 */
import { supabase } from "@/integrations/supabase/client";
import type { Tone } from "@/components/ds";

export type ResultadoItem =
  | "PENDENTE" | "EM_RECONTAGEM" | "A_RESOLVER" | "CONFORME" | "SOBRA" | "FALTA" | "CANCELADO";

/** Filtro de resultado: um resultado ou DIVERGENTES (sobra + falta + a resolver). */
export type FiltroResultado = ResultadoItem | "DIVERGENTES";
export type OrdenacaoItens = "endereco" | "sku" | "esperado" | "diferenca" | "resultado";

export interface InventarioCabecalho {
  id: string;
  numero: number;
  descricao: string | null;
  tipo: string;
  execucao: string;
  status: string;
  criado_em: string | null;
  criado_por: string | null;
  iniciado_em: string | null;
  finalizado_em: string | null;
  finalizado_por: string | null;
  bloqueia_enderecos: boolean | null;
  /** Inventário geral por endereço: SALDO | CONTAGENS | UNICA (null = contagem sem endereço ou por tarefa). */
  modalidade_apuracao?: string | null;
}

export interface InventarioKpis {
  itens: number;
  conformes: number;
  sobras: number;
  faltas: number;
  a_resolver: number;
  pendentes: number;
  em_recontagem: number;
  cancelados: number;
  acuracidade: number | null;
  unidades_sobra: number;
  unidades_falta: number;
}

export interface InventarioItem {
  id: string;
  rua: number | null;
  predio: number | null;
  nivel: number | null;
  apto: number | null;
  endereco_descricao: string | null;
  produto_id: string;
  sku: string | null;
  referencia: string | null;
  descricao: string | null;
  esperado: number | null;
  c1: number | null;
  c2: number | null;
  c3: number | null;
  final: number | null;
  diferenca: number | null;
  resultado: ResultadoItem;
  status_tarefa: string;
  proxima_contagem: number | null;
  contado_por: string | null;
  contado_em: string | null;
}

export interface InventarioItensResposta {
  inventario: InventarioCabecalho;
  kpis: InventarioKpis;
  total: number;
  itens: InventarioItem[];
}

export interface InventarioItensFiltro {
  inventarioId: string;
  sku?: string;
  rua?: number;
  predio?: number;
  nivel?: number;
  apto?: number;
  resultado?: FiltroResultado;
  ordenar?: OrdenacaoItens;
  desc?: boolean;
  pagina: number; // começa em 0
  tamanho: number;
}

export class InventarioItensErro extends Error {
  constructor(public codigo: string, mensagem: string) {
    super(mensagem);
  }
}

const num = (v: unknown): number | null => (v == null || v === "" ? null : Number(v));

/** Converte números que o PostgREST manda como texto (numeric) e preenche defaults. */
export function normalizarResposta(raw: Record<string, unknown>): InventarioItensResposta {
  const k = (raw.kpis ?? {}) as Record<string, unknown>;
  const itens = ((raw.itens ?? []) as Record<string, unknown>[]).map((i) => ({
    ...(i as unknown as InventarioItem),
    esperado: num(i.esperado),
    c1: num(i.c1),
    c2: num(i.c2),
    c3: num(i.c3),
    final: num(i.final),
    diferenca: num(i.diferenca),
    proxima_contagem: num(i.proxima_contagem),
  }));
  return {
    inventario: raw.inventario as InventarioCabecalho,
    kpis: {
      itens: Number(k.itens ?? 0),
      conformes: Number(k.conformes ?? 0),
      sobras: Number(k.sobras ?? 0),
      faltas: Number(k.faltas ?? 0),
      a_resolver: Number(k.a_resolver ?? 0),
      pendentes: Number(k.pendentes ?? 0),
      em_recontagem: Number(k.em_recontagem ?? 0),
      cancelados: Number(k.cancelados ?? 0),
      acuracidade: num(k.acuracidade),
      unidades_sobra: Number(k.unidades_sobra ?? 0),
      unidades_falta: Number(k.unidades_falta ?? 0),
    },
    total: Number(raw.total ?? 0),
    itens,
  };
}

export async function fetchInventarioItens(f: InventarioItensFiltro): Promise<InventarioItensResposta> {
  const { data, error } = await supabase.rpc("rpc_inventario_itens", {
    p_inventario_id: f.inventarioId,
    p_sku: f.sku || undefined,
    p_rua: f.rua,
    p_predio: f.predio,
    p_nivel: f.nivel,
    p_apto: f.apto,
    p_resultado: f.resultado,
    p_ordenar: f.ordenar ?? "endereco",
    p_desc: f.desc ?? false,
    p_limit: f.tamanho,
    p_offset: f.pagina * f.tamanho,
  });
  if (error) throw error;
  const raw = (typeof data === "string" ? JSON.parse(data) : data) as Record<string, unknown>;
  if (!raw || raw.sucesso === false) {
    throw new InventarioItensErro(String(raw?.codigo ?? "ERRO"), String(raw?.mensagem ?? "Não foi possível carregar os itens."));
  }
  return normalizarResposta(raw);
}

// ---------------------------------------------------------------------------
// Exibição
// ---------------------------------------------------------------------------

export const RESULTADO_ITEM: Record<ResultadoItem, { rotulo: string; tom: Tone }> = {
  PENDENTE: { rotulo: "Não contado", tom: "neutral" },
  EM_RECONTAGEM: { rotulo: "Em recontagem", tom: "info" },
  A_RESOLVER: { rotulo: "Divergência a resolver", tom: "warning" },
  CONFORME: { rotulo: "Conforme", tom: "success" },
  SOBRA: { rotulo: "Sobra", tom: "danger" },
  FALTA: { rotulo: "Falta", tom: "danger" },
  CANCELADO: { rotulo: "Cancelado", tom: "neutral" },
};

export const OPCOES_FILTRO_RESULTADO: { valor: FiltroResultado; rotulo: string }[] = [
  { valor: "DIVERGENTES", rotulo: "Com diferença ou a resolver" },
  { valor: "A_RESOLVER", rotulo: "Divergência a resolver" },
  { valor: "SOBRA", rotulo: "Sobra" },
  { valor: "FALTA", rotulo: "Falta" },
  { valor: "CONFORME", rotulo: "Conforme" },
  { valor: "PENDENTE", rotulo: "Não contado" },
  { valor: "EM_RECONTAGEM", rotulo: "Em recontagem" },
];

export const STATUS_INVENTARIO: Record<string, { rotulo: string; tom: Tone }> = {
  // Cores por etapa (src/AGENTS.md): parado esperando alguém = warning, executando = info
  CRIADO: { rotulo: "Criado", tom: "warning" },
  GERANDO_TAREFAS: { rotulo: "Gerando tarefas", tom: "info" },
  EM_CONTAGEM: { rotulo: "Em contagem", tom: "info" },
  AGUARDANDO_RECONTAGEM: { rotulo: "Aguardando recontagem", tom: "warning" },
  EM_ANALISE: { rotulo: "Pausado", tom: "warning" },
  EM_APURACAO: { rotulo: "Em apuração", tom: "warning" },
  FINALIZADO: { rotulo: "Finalizado", tom: "success" },
  CANCELADO: { rotulo: "Cancelado", tom: "neutral" },
};

export const TIPO_INVENTARIO: Record<string, string> = {
  GERAL: "Geral",
  LIVRE: "Livre",
  ROTATIVO: "Rotativo",
  ENDERECO: "Por endereço",
  PRODUTO: "Por produto",
  ZONA: "Por zona",
  GRUPO_PRODUTO: "Por grupo de produto",
  SUBGRUPO_PRODUTO: "Por subgrupo de produto",
};

export const EXECUCAO_INVENTARIO: Record<string, string> = {
  AUDITORIA: "auditoria",
  ATUALIZACAO: "atualização de estoque",
};

/** "Por produto · atualização de estoque" */
export function descreverTipo(tipo: string, execucao: string): string {
  return `${TIPO_INVENTARIO[tipo] ?? tipo} · ${EXECUCAO_INVENTARIO[execucao] ?? execucao.toLowerCase()}`;
}

/** Inventário aberto para contagem (as ações de contagem só fazem sentido nele). */
export function inventarioAberto(status: string | undefined): boolean {
  return status === "EM_CONTAGEM" || status === "AGUARDANDO_RECONTAGEM";
}

/** Endereço como o cadastro descreve; sem descrição, monta R-P-N-A. */
export function formatarEndereco(i: Pick<InventarioItem, "endereco_descricao" | "rua" | "predio" | "nivel" | "apto">): string {
  if (i.endereco_descricao) return i.endereco_descricao;
  const p = (v: number | null, n: number) => (v == null ? "—" : String(v).padStart(n, "0"));
  return `R${p(i.rua, 2)}-P${p(i.predio, 2)}-N${p(i.nivel, 2)}-A${p(i.apto, 3)}`;
}

/** Quantidade em pt-BR; ausente vira "—" (nunca 0 inventado). */
export function formatarQtd(v: number | null): string {
  if (v == null || Number.isNaN(v)) return "—";
  return v.toLocaleString("pt-BR", { maximumFractionDigits: 3 });
}

/** Diferença com sinal: "+5", "−2", "0"; ausente vira "—". */
export function formatarDiferenca(v: number | null): string {
  if (v == null || Number.isNaN(v)) return "—";
  if (v === 0) return "0";
  const abs = Math.abs(v).toLocaleString("pt-BR", { maximumFractionDigits: 3 });
  return v > 0 ? `+${abs}` : `−${abs}`;
}
