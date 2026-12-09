/**
 * HU na conferência de entrada do coletor (plano "HU na conferência de entrada", 09/12/2026).
 *
 * A regra (HU só Aberta, mesma empresa/armazém, de um recebimento só; criar com SSCC; fechar só com itens)
 * vive no banco: buscar_hu_por_codigo (aceita_itens), criar_hu_recebimento, finalizar_conferencia_entrada_item
 * (p_hu) e rpc_hu_fechar. Este módulo só guarda qual HU está em uso em cada recebimento, chama as RPCs
 * e monta os textos que a tela mostra.
 */
import { useCallback, useState } from "react";
import { supabase } from "@/integrations/supabase/client";
import { huService } from "@/lib/huService";

export interface HuEmUso {
  id: string;
  codigo: string;
  tipo: string | null;
  tamanho: string | null;
}

/** Item conferido do movimento, como vem de vw_movimento_entrada_conferencia_detalhe. */
export interface ItemConferidoHU {
  sku: string;
  codigo_hu: string | null;
  quantidade_executada: number;
}

/** Resposta de buscar_hu_por_codigo. */
interface BuscaHU {
  encontrada: boolean;
  disponivel?: boolean;
  aceita_itens?: boolean;
  hu_id?: string;
  codigo_hu?: string;
  tipo_hu?: string | null;
  tamanho?: string | null;
  status?: string;
  qtd_itens?: number;
  mensagem?: string;
}

export type ResultadoBuscaHU =
  | { ok: true; hu: HuEmUso; status: string; qtdItens: number }
  | { ok: false; mensagem: string };

export const TIPOS_HU = ["PALLET", "CAIXA", "VOLUME", "OUTRO"] as const;
export const TAMANHOS_HU = ["P", "M", "G", "GG", "EG"] as const;
export type TipoHU = (typeof TIPOS_HU)[number];
export type TamanhoHU = (typeof TAMANHOS_HU)[number];

export const ROTULO_TIPO_HU: Record<string, string> = {
  PALLET: "Pallet", CAIXA: "Caixa", VOLUME: "Volume", OUTRO: "Outro",
};

const ROTULO_STATUS_HU: Record<string, string> = {
  ABERTA: "Aberta", FECHADA: "Fechada", EM_TRANSITO: "Em trânsito", ARMAZENADA: "Armazenada",
  EXPEDIDA: "Expedida", DESCARTADA: "Descartada", DESMONTADA: "Desmontada",
};

export const rotuloStatusHU = (s: string | null | undefined) => (s ? ROTULO_STATUS_HU[s] ?? s : "");

/* ───────────── HU em uso, guardada por movimento ───────────── */

const CHAVES_ANTIGAS = ["coletor_hu_id", "coletor_hu_codigo", "coletor_hu_tipo", "coletor_hu_tamanho"];
const chave = (movimentoId: string) => `coletor_hu_conferencia:${movimentoId}`;

/** HU em uso neste recebimento. Cada recebimento começa sem HU (decisão de 09/12/2026). */
export function lerHUEmUso(movimentoId: string): HuEmUso | null {
  if (!movimentoId) return null;
  try {
    const bruto = sessionStorage.getItem(chave(movimentoId));
    const hu = bruto ? (JSON.parse(bruto) as HuEmUso) : null;
    return hu?.id && hu?.codigo ? hu : null;
  } catch {
    return null;
  }
}

export function gravarHUEmUso(movimentoId: string, hu: HuEmUso | null) {
  if (!movimentoId) return;
  // As chaves antigas valiam para qualquer recebimento; saem para não ligar a HU de um movimento a outro.
  CHAVES_ANTIGAS.forEach((k) => sessionStorage.removeItem(k));
  if (hu) sessionStorage.setItem(chave(movimentoId), JSON.stringify(hu));
  else sessionStorage.removeItem(chave(movimentoId));
}

/** Estado da HU em uso na tela de conferência. */
export function useHUConferencia(movimentoId: string) {
  const [hu, setHu] = useState<HuEmUso | null>(() => {
    CHAVES_ANTIGAS.forEach((k) => sessionStorage.removeItem(k));
    return lerHUEmUso(movimentoId);
  });
  const usar = useCallback((novo: HuEmUso | null) => {
    gravarHUEmUso(movimentoId, novo);
    setHu(novo);
  }, [movimentoId]);
  return { hu, usar, soltar: useCallback(() => usar(null), [usar]) };
}

/* ───────────── Textos ───────────── */

/** "HU-000000123" já diz que é HU; o SSCC (só números) ganha o prefixo: "HU 178912340000000012". */
export function rotuloHU(codigo: string): string {
  return /^HU[-\s]/i.test(codigo) ? codigo : `HU ${codigo}`;
}

/** "Pallet · tamanho M" */
export function descreverHU(hu: Pick<HuEmUso, "tipo" | "tamanho">): string {
  return [hu.tipo ? ROTULO_TIPO_HU[hu.tipo] ?? hu.tipo : null, hu.tamanho ? `tamanho ${hu.tamanho}` : null]
    .filter(Boolean)
    .join(" · ");
}

/** Conteúdo da HU neste recebimento, a partir dos itens conferidos: produtos distintos e unidades. */
export function conteudoHU(codigo: string, itens: ItemConferidoHU[]) {
  const daHU = itens.filter((i) => i.codigo_hu === codigo);
  return {
    produtos: new Set(daHU.map((i) => i.sku)).size,
    unidades: daHU.reduce((s, i) => s + Number(i.quantidade_executada || 0), 0),
  };
}

const n = (v: number) => v.toLocaleString("pt-BR");

/** "2 produtos · 64 un." ou "Vazia" */
export function textoConteudoHU(c: { produtos: number; unidades: number }): string {
  if (c.produtos === 0) return "Vazia";
  return `${n(c.produtos)} ${c.produtos === 1 ? "produto" : "produtos"} · ${n(c.unidades)} un.`;
}

/* ───────────── Chamadas ───────────── */

type ChamadaRpc = (fn: string, args: Record<string, unknown>) => Promise<{ data: unknown; error: unknown }>;
/** RPCs sem tipo gerado com estes argumentos: chama sem `any`. */
const rpc: ChamadaRpc = (fn, args) => (supabase.rpc as unknown as ChamadaRpc).call(supabase, fn, args);

function json<T>(data: unknown): T {
  return (typeof data === "string" ? JSON.parse(data) : data) as T;
}

/** Lê a HU pelo código ou SSCC. Só devolve ok quando o banco diz que ela aceita itens. */
export async function buscarHUParaConferencia(tenantId: string, codigo: string): Promise<ResultadoBuscaHU> {
  const { data, error } = await rpc("buscar_hu_por_codigo", {
    p_tenant_id: tenantId,
    p_codigo_hu: codigo,
  });
  if (error) throw error;
  const r = json<BuscaHU>(data);
  if (!r?.encontrada) return { ok: false, mensagem: `HU não encontrada: ${codigo}. Confira a etiqueta ou crie uma HU nova.` };
  if (!r.disponivel) return { ok: false, mensagem: `${r.mensagem ?? "HU indisponível."} Leia outra HU ou crie uma nova.` };
  if (r.aceita_itens === false) {
    return {
      ok: false,
      mensagem: `A HU ${r.codigo_hu} está ${rotuloStatusHU(r.status).toLowerCase()} e não aceita itens. Leia outra HU ou crie uma nova.`,
    };
  }
  return {
    ok: true,
    hu: { id: r.hu_id!, codigo: r.codigo_hu!, tipo: r.tipo_hu ?? null, tamanho: r.tamanho ?? null },
    status: r.status ?? "ABERTA",
    qtdItens: Number(r.qtd_itens ?? 0),
  };
}

export interface ResultadoCriarHU {
  hu: HuEmUso;
  ssccFornecedor: boolean;
}

/**
 * Armazém do movimento, para criar a HU quando o aparelho não tem armazém escolhido.
 * Leitura direta provisória: sai quando criar_hu_recebimento passar a usar o armazém do movimento
 * (Plano · RPCs do recebimento no coletor).
 */
export async function armazemDoMovimento(movimentoEntradaId: string): Promise<string | null> {
  if (!movimentoEntradaId) return null;
  const { data } = await supabase
    .from("movimento_entrada").select("armazem_id").eq("id", movimentoEntradaId).maybeSingle();
  return data?.armazem_id ?? null;
}

/** Cria a HU no recebimento (o banco gera o código ou usa o SSCC do fornecedor). */
export async function criarHURecebimento(p: {
  tenantId: string;
  empresaId: string | null;
  armazemId: string | null;
  usuarioId: string | null;
  movimentoEntradaId: string;
  tipo: TipoHU;
  tamanho: TamanhoHU;
  sscc: string;
}): Promise<ResultadoCriarHU> {
  const { data, error } = await rpc("criar_hu_recebimento", {
    p_tenant_id: p.tenantId,
    p_empresa_id: p.empresaId,
    p_armazem_id: p.armazemId,
    p_tipo_hu: p.tipo,
    p_tamanho: p.tamanho,
    p_movimento_entrada_id: p.movimentoEntradaId || null,
    p_usuario_id: p.usuarioId,
    p_codigo_externo: p.sscc.trim() || null,
  });
  if (error) throw error;
  const r = json<{ sucesso: boolean; mensagem?: string; hu_id: string; codigo_hu: string; tipo_hu?: string; tamanho?: string; sscc_fornecedor?: boolean }>(data);
  if (!r?.sucesso) throw new Error(r?.mensagem || "Não foi possível criar a HU. Tente de novo.");
  return {
    hu: { id: r.hu_id, codigo: r.codigo_hu, tipo: r.tipo_hu ?? p.tipo, tamanho: r.tamanho ?? p.tamanho },
    ssccFornecedor: !!r.sscc_fornecedor,
  };
}

/** Fecha a HU (rpc_hu_fechar aceita a permissão do recebimento no coletor). */
export async function fecharHU(huId: string): Promise<string> {
  const r = await huService.fechar(huId);
  return (r as { mensagem?: string })?.mensagem ?? "HU fechada.";
}
