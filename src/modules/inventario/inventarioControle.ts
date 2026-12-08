/**
 * Lote, validade e fabricação na apuração do inventário por endereço (08/12/2026).
 *
 * O banco classifica a diferença de cada produto no endereço (_fn_inv_end_resumo_produtos):
 * QUANTIDADE quando o total contado difere do sistema; LOTE, VALIDADE, FABRICACAO ou HU quando
 * linhas perderam e outras ganharam com valores diferentes daquele campo. Aqui ficam só rótulos e textos.
 * O Resolver do produto inteiro grava por rpc_inventario_resolver_produto (o banco confere tudo).
 */
import { supabase } from "@/integrations/supabase/client";
import type { Tone } from "@/components/ds/tones";
import { formatDate } from "@/utils/dateTime";

export type MotivoDiferenca = "QUANTIDADE" | "LOTE" | "VALIDADE" | "FABRICACAO" | "HU";
export type CampoControle = Exclude<MotivoDiferenca, "QUANTIDADE">;
export type TipoControle = "UNIDADE" | "LOTE" | "VALIDADE" | "SERIE" | "METROS" | string;

export interface MudancaControle {
  campo: CampoControle;
  de: (string | null)[] | null;
  para: (string | null)[] | null;
}

/** Um produto no endereço, como o banco resume (painel do endereço e fila "Precisa de você"). */
export interface ProdutoResumo {
  produto_id: string;
  sku: string;
  descricao: string | null;
  tipo_controle: TipoControle | null;
  saldo_sistema: number;
  contado: number | null;
  diferenca: number | null;
  valor: number;
  linhas: number;
  linhas_divergentes: number;
  completo: boolean;
  motivos: MotivoDiferenca[];
  mudancas: MudancaControle[];
}

export const MOTIVO_DIFERENCA: Record<MotivoDiferenca, { rotulo: string; tom: Tone }> = {
  QUANTIDADE: { rotulo: "Quantidade diferente", tom: "danger" },
  LOTE: { rotulo: "Lote diferente", tom: "warning" },
  VALIDADE: { rotulo: "Validade diferente", tom: "warning" },
  FABRICACAO: { rotulo: "Fabricação diferente", tom: "warning" },
  HU: { rotulo: "HU diferente", tom: "warning" },
};

const NOME_CAMPO: Record<CampoControle, { nome: string; sem: string; data: boolean }> = {
  LOTE: { nome: "lote", sem: "sem lote", data: false },
  VALIDADE: { nome: "validade", sem: "sem validade", data: true },
  FABRICACAO: { nome: "fabricação", sem: "sem fabricação", data: true },
  HU: { nome: "HU", sem: "sem HU", data: false },
};

const qtd = (v: number | null | undefined) => Number(v ?? 0).toLocaleString("pt-BR", { maximumFractionDigits: 3 });
const dif = (v: number) => (v > 0 ? `+${qtd(v)}` : v < 0 ? `−${qtd(Math.abs(v))}` : "0");

/** Produto que guarda lote ou validade: Resolver pede o produto inteiro e aceita linha nova. */
export function controlaLoteOuValidade(tipo: TipoControle | null | undefined): boolean {
  return tipo === "LOTE" || tipo === "VALIDADE";
}

/** "lote L1 · fab. 01/01/2026 · val. 01/01/2027" — vazio quando a linha não tem nenhum desses dados. */
export function rotuloControle(l: { lote?: string | null; fabricacao?: string | null; validade?: string | null; hu?: string | null }): string {
  const partes: string[] = [];
  if (l.lote) partes.push(`lote ${l.lote}`);
  if (l.fabricacao) partes.push(`fab. ${formatDate(l.fabricacao)}`);
  if (l.validade) partes.push(`val. ${formatDate(l.validade)}`);
  if (l.hu) partes.push(`HU ${l.hu}`);
  return partes.join(" · ");
}

function valorCampo(campo: CampoControle, v: string | null): string {
  const c = NOME_CAMPO[campo];
  if (!v) return c.sem;
  return c.data ? formatDate(v) : v;
}

/** "validade 01/01/2027 → 01/05/2027" · "lote L1 → sem lote" */
export function textoMudanca(m: MudancaControle): string {
  const de = (m.de ?? []).map((v) => valorCampo(m.campo, v)).join(", ") || "—";
  const para = (m.para ?? []).map((v) => valorCampo(m.campo, v)).join(", ") || "—";
  return `${NOME_CAMPO[m.campo].nome} ${de} → ${para}`;
}

/**
 * Frase do produto para o supervisor:
 * "Mesma quantidade (1.000); validade 01/01/2027 → 01/05/2027"
 * "Sistema 5 · contado 3 (−2)"
 */
export function resumoProduto(p: ProdutoResumo): string {
  const mud = (p.mudancas ?? []).map(textoMudanca);
  const quantidade = (p.motivos ?? []).includes("QUANTIDADE");
  if (!p.completo) return "Ainda em contagem";
  if (!quantidade && mud.length === 0) return `Sem diferença (${qtd(p.saldo_sistema)})`;
  const base = quantidade
    ? `Sistema ${qtd(p.saldo_sistema)} · contado ${qtd(p.contado)} (${dif(Number(p.diferenca ?? 0))})`
    : `Mesma quantidade (${qtd(p.contado)})`;
  return mud.length ? `${base}; ${mud.join("; ")}` : base;
}

/** Primeiro motivo que explica a diferença (para o selo): quantidade antes dos controles. */
export function motivoPrincipal(p: Pick<ProdutoResumo, "motivos">): MotivoDiferenca | null {
  return (p.motivos ?? [])[0] ?? null;
}

export function normalizarProduto(p: Partial<ProdutoResumo> & { produto_id: string; sku: string }): ProdutoResumo {
  return {
    produto_id: p.produto_id,
    sku: p.sku,
    descricao: p.descricao ?? null,
    tipo_controle: p.tipo_controle ?? null,
    saldo_sistema: Number(p.saldo_sistema ?? 0),
    contado: p.contado == null ? null : Number(p.contado),
    diferenca: p.diferenca == null ? null : Number(p.diferenca),
    valor: Number(p.valor ?? 0),
    linhas: Number(p.linhas ?? 0),
    linhas_divergentes: Number(p.linhas_divergentes ?? 0),
    completo: p.completo !== false,
    motivos: (p.motivos ?? []) as MotivoDiferenca[],
    mudancas: (p.mudancas ?? []) as MudancaControle[],
  };
}

// ---------------------------------------------------------------- Resolver do produto

/** Linha do diálogo: existente (tarefa_id) ou nova (lote/fabricação/validade digitados). */
export interface LinhaResolver {
  chave: string;
  tarefa_id?: string;
  lote: string;
  fabricacao: string;
  validade: string;
  quantidade: string;
}

export interface RetornoResolverProduto {
  sucesso: boolean;
  codigo: string;
  mensagem: string;
  dados?: { linhas: number; linhas_novas: number; inventario_finalizado: boolean };
}

const numero = (s: string) => Number(s.trim().replace(",", "."));

/** Conferência rápida antes de enviar (o banco confere de novo e devolve a mensagem). */
export function conferirLinhasResolver(linhas: LinhaResolver[], tipo: TipoControle | null): string | null {
  for (const l of linhas) {
    const q = numero(l.quantidade);
    if (l.quantidade.trim() === "" || !Number.isFinite(q) || q < 0) return "Informe em cada linha uma quantidade igual ou maior que zero.";
    if (!l.tarefa_id) {
      if (tipo === "LOTE" && !l.lote.trim()) return "Informe o lote da nova linha.";
      if (!l.fabricacao || !l.validade) return "Informe fabricação e validade da nova linha.";
      if (l.fabricacao > l.validade) return "A fabricação não pode ser depois da validade.";
      if (q <= 0) return "A nova linha precisa de quantidade maior que zero.";
    }
  }
  return null;
}

/** Total final digitado (para mostrar contra o sistema antes de gravar). */
export function totalLinhas(linhas: LinhaResolver[]): number {
  return linhas.reduce((s, l) => {
    const q = numero(l.quantidade);
    return s + (Number.isFinite(q) ? q : 0);
  }, 0);
}

export function argsResolverProduto(linhas: LinhaResolver[]) {
  return linhas.map((l) =>
    l.tarefa_id
      ? { tarefa_id: l.tarefa_id, quantidade: numero(l.quantidade) }
      : { lote: l.lote.trim(), fabricacao: l.fabricacao, validade: l.validade, quantidade: numero(l.quantidade) },
  );
}

export async function resolverProduto(
  inventarioId: string, enderecoId: string, produtoId: string, linhas: LinhaResolver[], motivo: string,
): Promise<RetornoResolverProduto> {
  const { data, error } = await supabase.rpc("rpc_inventario_resolver_produto", {
    p_inventario_id: inventarioId,
    p_endereco_id: enderecoId,
    p_produto_id: produtoId,
    p_linhas: argsResolverProduto(linhas),
    p_motivo: motivo.trim(),
  });
  if (error) throw error;
  const r = (data ?? {}) as Partial<RetornoResolverProduto>;
  return { sucesso: !!r.sucesso, codigo: String(r.codigo ?? ""), mensagem: String(r.mensagem ?? ""), dados: r.dados };
}
