/**
 * Armazenagem de entrada no coletor (Plano · Armazenagem de entrada com HU, 09/12/2026).
 * O banco separa o movimento em HUs (vão inteiras para um pulmão) e itens soltos (vão para o picking),
 * sugere e reserva o pulmão e confere o endereço lido. A tela só mostra o que volta daqui.
 */
import { supabase } from "@/integrations/supabase/client";
import { montarEanMap, type EanMapArmazenagem } from "@/lib/armazenagemService";

type ChamadaRpc = (fn: string, args: Record<string, unknown>) => Promise<{ data: unknown; error: unknown }>;
const rpc: ChamadaRpc = (fn, args) => (supabase.rpc as unknown as ChamadaRpc).call(supabase, fn, args);

/** Erro de negócio no formato que o errorMapper reconhece ({ codigo, mensagem }). */
export class ErroArmazenagem extends Error {
  codigo: string;
  mensagem: string;
  constructor(codigo: string, mensagem: string) {
    super(mensagem);
    this.codigo = codigo;
    this.mensagem = mensagem;
  }
}

export interface HUDoMovimento {
  hu_id: string;
  codigo_hu: string;
  status: string;
  tipo_hu: string | null;
  tamanho: string | null;
  produtos: number;
  unidades: number;
  pendentes: number;
  pode_armazenar: boolean;
  motivo: string | null;
}

/** Item solto: mesmos campos da lista antiga de itens (a tela /iniciar lê esses dados). */
export interface ItemSolto {
  tarefa_id: string;
  movimento_entrada_item_id: string;
  produto_id: string;
  sku: string;
  referencia: string | null;
  descricao: string;
  quantidade_requerida: number;
  quantidade_executada: number;
  /** Só o que está fora de HU. */
  qtd_restante: number;
  qtd_em_hu: number;
  lote: string;
  validade: string | null;
  fabricacao: string | null;
  varios_pickings: boolean;
  picking_endereco_id: string | null;
  picking_endereco_desc: string | null;
  picking_rua: number | null;
  picking_predio: number | null;
  picking_nivel: number | null;
  picking_apto: number | null;
  saldo_picking: number;
  picking_est_minimo: number;
  picking_est_maximo: number;
  picking_ok: boolean | null;
  fator_caixa: number | null;
}

export interface ArmazenagemMovimento {
  movimento: { id: string; numero: number; status: string; armazem_id: string | null };
  hus: HUDoMovimento[];
  soltos: ItemSolto[];
  eanMap: EanMapArmazenagem;
  armazenados: { hus: number; itens: number };
  totais: { hus: number; itens_soltos: number; unidades_hu: number; unidades_soltas: number };
}

interface RespostaMovimento {
  sucesso: boolean;
  codigo?: string;
  mensagem?: string;
  dados?: Omit<ArmazenagemMovimento, "eanMap"> & {
    eans: { produto_id: string; ean: string | null; fator: number | null; ativo?: boolean | null }[];
  };
}

export async function buscarArmazenagemMovimento(movimentoId: string): Promise<ArmazenagemMovimento> {
  const { data, error } = await rpc("rpc_coletor_armazenagem_movimento", { p_movimento_entrada_id: movimentoId });
  if (error) throw error;
  const r = (typeof data === "string" ? JSON.parse(data) : data) as RespostaMovimento | null;
  if (!r?.sucesso || !r.dados) {
    throw new ErroArmazenagem(r?.codigo || "ERRO", r?.mensagem || "Não foi possível carregar o movimento. Atualize a lista.");
  }
  const { eans, ...resto } = r.dados;
  return {
    ...resto,
    hus: resto.hus ?? [],
    soltos: (resto.soltos ?? []).map((s) => ({ ...s, qtd_restante: Number(s.qtd_restante || 0) })),
    eanMap: montarEanMap(eans ?? []),
  };
}

/* ───────────── Textos ───────────── */

const n = (v: number | null | undefined) => Number(v || 0).toLocaleString("pt-BR");

/** "2 HUs · 1 item solto" (lista de movimentos e painel). Vazio quando não há o que armazenar. */
export function textoPendenciasArmazenagem(hus: number | null | undefined, soltos: number | null | undefined): string {
  const h = Number(hus || 0);
  const s = Number(soltos || 0);
  const partes: string[] = [];
  if (h > 0) partes.push(`${n(h)} ${h === 1 ? "HU" : "HUs"}`);
  if (s > 0) partes.push(`${n(s)} ${s === 1 ? "item solto" : "itens soltos"}`);
  return partes.join(" · ");
}

/** "Pallet · tamanho M" */
export function descreverHU(tipo: string | null | undefined, tamanho: string | null | undefined): string {
  const t = tipo ? tipo.charAt(0) + tipo.slice(1).toLowerCase() : "HU";
  return tamanho ? `${t} · tamanho ${tamanho}` : t;
}

/** "1 produto · 38 un." */
export function descreverConteudoHU(produtos: number | null | undefined, unidades: number | null | undefined): string {
  const p = Number(produtos || 0);
  return `${n(p)} ${p === 1 ? "produto" : "produtos"} · ${n(unidades)} un.`;
}

/** Selo da HU na lista: Aberta = warning (ainda recebendo), Fechada = warning (aguardando armazenar). */
export function seloHU(status: string): { rotulo: string; tom: "warning" | "info" | "success" | "neutral" } {
  switch (status) {
    case "ABERTA": return { rotulo: "Aberta", tom: "warning" };
    case "FECHADA": return { rotulo: "Fechada", tom: "warning" };
    case "EM_TRANSITO": return { rotulo: "Em trânsito", tom: "info" };
    case "ARMAZENADA": return { rotulo: "Armazenada", tom: "success" };
    case "DESMONTADA": return { rotulo: "Desmontada", tom: "neutral" };
    case "DESCARTADA": return { rotulo: "Encerrada", tom: "neutral" };
    default: return { rotulo: status.charAt(0) + status.slice(1).toLowerCase(), tom: "neutral" };
  }
}

/** Minutos que faltam da reserva do pulmão ("Reservado para você por 10 min"). */
export function minutosReserva(reservadoAte: string | null | undefined, agora = Date.now()): number | null {
  if (!reservadoAte) return null;
  const fim = new Date(reservadoAte).getTime();
  if (!Number.isFinite(fim)) return null;
  return Math.max(0, Math.ceil((fim - agora) / 60000));
}

/* ───────────── Passagem entre telas ───────────── */

const CHAVE_RESULTADO_HU = "coletor_armazenagem_hu_resultado";

export interface ResultadoHUGravado {
  codigoHu: string;
  status: string;
  endereco: string;
  mensagem: string;
  destinoTrocado: boolean;
  sugerido: string | null;
  ficaSolto: number;
  produtos: number;
  unidades: number;
}

export function gravarResultadoHU(r: ResultadoHUGravado): void {
  try { sessionStorage.setItem(CHAVE_RESULTADO_HU, JSON.stringify(r)); } catch { /* sem storage: a tela mostra só o toast */ }
}

export function lerResultadoHU(): ResultadoHUGravado | null {
  try {
    const raw = sessionStorage.getItem(CHAVE_RESULTADO_HU);
    return raw ? (JSON.parse(raw) as ResultadoHUGravado) : null;
  } catch {
    return null;
  }
}

export function limparResultadoHU(): void {
  try { sessionStorage.removeItem(CHAVE_RESULTADO_HU); } catch { /* nada */ }
}
