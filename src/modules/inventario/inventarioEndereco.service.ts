/**
 * Inventário geral por endereço (coletor).
 *
 * Regras (abrir, fechar, valor final, recontagem, bloqueio) vivem só no banco:
 * rpc_coletor_inventario_* e rpc_inventario_encerrar_contagem. Aqui ficam as
 * chamadas tipadas, os rótulos e o controle das leituras que ainda estão na fila
 * do aparelho (sem sinal).
 */
import { supabase } from "@/integrations/supabase/client";
import { OfflineStore } from "@/lib/offlineStore";

export type ModalidadeApuracao = "SALDO" | "CONTAGENS" | "UNICA";
export type SituacaoEndereco = "ABERTO" | "AGUARDANDO_RECONTAGEM" | "EM_APURACAO" | "CONCLUIDO" | "NAO_CONTADO";

export const RPC_PARTE = "rpc_coletor_inventario_endereco_parte";

export const MODALIDADE_ROTULO: Record<ModalidadeApuracao, string> = {
  SALDO: "Contagem × saldo",
  CONTAGENS: "Contagem × contagem",
  UNICA: "Contagem única",
};

export const MODALIDADE_DICA: Record<ModalidadeApuracao, string> = {
  SALDO: "Diferença do saldo vai para o supervisor decidir.",
  CONTAGENS: "Cada endereço é contado duas vezes, por operadores diferentes.",
  UNICA: "O que você contar é o valor final.",
};

export interface RetornoRpc<T = unknown> {
  sucesso: boolean;
  codigo?: string;
  mensagem?: string;
  reprocessado?: boolean;
  dados?: T;
}

export interface EnderecoRef { id: string; codigo: number | null; descricao: string | null }

export interface RodadaAberta {
  rodada_id: string;
  rodada: number;
  ciclo?: number;
  recontagem?: boolean;
  aberto_em?: string;
  endereco: EnderecoRef;
  partes?: number;
  produtos?: number;
}

export interface SituacaoInventario {
  inventario: {
    id: string;
    numero: number;
    status: string;
    tipo_inventario: string;
    tipo_execucao: string;
    modalidade_apuracao: ModalidadeApuracao | null;
    permite_mesmo_operador_recontagem: boolean;
  };
  modo: "LIVRE" | "ENDERECO";
  minha_rodada: RodadaAberta | null;
  totais: { abertos: number; aguardando_recontagem: number; em_apuracao: number; concluidos: number };
  recontagens: Array<{ endereco_id: string; codigo: number | null; descricao: string | null; proxima_rodada: number; posso_recontar: boolean }>;
  pode_encerrar: boolean;
}

export interface ParteRegistrada {
  parte_id: string;
  produto?: { id: string; sku: string; descricao: string };
  embalagem?: string;
  fator?: number;
  quantidade_informada?: number;
  quantidade: number;
  total_produto?: number;
  partes_produto?: number;
  total_partes?: number;
}

export interface ResumoRodada {
  rodada_id: string;
  rodada: number;
  status: string;
  endereco: EnderecoRef;
  produtos: Array<{
    produto_id: string;
    sku: string;
    descricao: string;
    lote: string | null;
    validade: string | null;
    quantidade: number;
    partes: Array<{ parte_id: string; embalagem: string | null; fator: number; quantidade_informada: number; quantidade: number; criado_em: string }>;
  }>;
  total_produtos: number;
  total_partes: number;
}

export interface FechamentoEndereco { situacao: SituacaoEndereco; rodada: number; proxima_rodada: number | null; itens: number; partes: number }

function normalizar<T>(data: unknown): RetornoRpc<T> {
  let r: unknown = data;
  if (typeof r === "string") {
    try { r = JSON.parse(r); } catch { /* mantém */ }
  }
  if (r && typeof r === "object") return r as RetornoRpc<T>;
  return { sucesso: false, codigo: "RESPOSTA_INVALIDA", mensagem: "Resposta inesperada do servidor." };
}

async function chamar<T>(nome: string, args: Record<string, unknown>): Promise<RetornoRpc<T>> {
  const { data, error } = await supabase.rpc(nome as never, args as never);
  if (error) throw error;
  return normalizar<T>(data);
}

export const inventarioEnderecoService = {
  situacao: (inventarioId: string) =>
    chamar<SituacaoInventario>("rpc_coletor_inventario_enderecos_situacao", { p_inventario_id: inventarioId }),
  abrir: (inventarioId: string, enderecoCodigo: number, idOperacao: string) =>
    chamar<RodadaAberta>("rpc_coletor_inventario_endereco_abrir", {
      p_inventario_id: inventarioId, p_endereco_codigo: enderecoCodigo, p_id_operacao: idOperacao,
    }),
  desfazerParte: (parteId: string) =>
    chamar<{ parte_id: string; total_produto: number }>("rpc_coletor_inventario_endereco_desfazer_parte", { p_parte_id: parteId }),
  resumo: (rodadaId: string) => chamar<ResumoRodada>("rpc_coletor_inventario_endereco_resumo", { p_rodada_id: rodadaId }),
  fechar: (rodadaId: string, idOperacao: string) =>
    chamar<FechamentoEndereco>("rpc_coletor_inventario_endereco_fechar", { p_rodada_id: rodadaId, p_id_operacao: idOperacao }),
  encerrarContagem: (inventarioId: string) =>
    chamar<{ aguardando_recontagem: number; em_apuracao: number; concluidos: number }>("rpc_inventario_encerrar_contagem", {
      p_inventario_id: inventarioId,
    }),
};

/** Parâmetros da leitura (a mesma chave de operação protege o reenvio da fila). */
export function paramsParte(p: {
  rodadaId: string; ean: string; quantidade: number; lote?: string; validade?: string; fabricacao?: string; idOperacao: string;
}) {
  return {
    p_rodada_id: p.rodadaId,
    p_ean: p.ean,
    p_quantidade: p.quantidade,
    p_lote: p.lote || null,
    p_validade: p.validade || null,
    p_fabricacao: p.fabricacao || null,
    p_id_operacao: p.idOperacao,
  };
}

/** Leituras desta rodada que ainda esperam sinal no aparelho. */
export async function leiturasNaFila(rodadaId: string): Promise<number> {
  const pendentes = await OfflineStore.getPendingActions().catch(() => []);
  return pendentes.filter((a) => a.action === RPC_PARTE && a.params?.p_rodada_id === rodadaId).length;
}

/**
 * Etiqueta do endereço: número (codigo_endereco) ou descrição (R01-P01-N01-A01).
 * Devolve o número que o banco usa para abrir; null se não achar.
 */
export async function resolverCodigoEndereco(lido: string): Promise<number | null> {
  const codigo = lido.trim();
  if (!codigo) return null;
  if (/^\d+$/.test(codigo)) return Number(codigo);
  const { data, error } = await supabase.from("endereco").select("codigo_endereco").eq("descricao", codigo).eq("ativo", true).limit(1);
  if (error) throw error;
  const n = data?.[0]?.codigo_endereco;
  return n == null ? null : Number(n);
}

export function rotuloRodada(rodada: number): string {
  return rodada > 1 ? `Recontagem · ${rodada}ª contagem` : "1ª contagem";
}

export function rotuloEndereco(e: EnderecoRef | null | undefined): string {
  if (!e) return "—";
  return (e.descricao && e.descricao.trim()) || (e.codigo != null ? String(e.codigo) : "—");
}

// Sessão do coletor: inventário e endereço aberto
const CHAVE_RODADA = "coletor_inv_end_rodada";

export function guardarRodada(r: RodadaAberta | null) {
  if (r) sessionStorage.setItem(CHAVE_RODADA, JSON.stringify(r));
  else sessionStorage.removeItem(CHAVE_RODADA);
}

export function lerRodada(): RodadaAberta | null {
  try {
    const raw = sessionStorage.getItem(CHAVE_RODADA);
    return raw ? (JSON.parse(raw) as RodadaAberta) : null;
  } catch {
    return null;
  }
}

/** Cache da situação por inventário (abre a tela sem sinal com o último retrato). */
export const chaveCacheSituacao = (inventarioId: string) => `inv_end_situacao_${inventarioId}`;
