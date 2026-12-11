/**
 * Montagem da HU pelo padrão do pallet do produto (plano aprovado em 11/12/2026, fase 1).
 * O padrão (lastro × camada caixas, caixa = produto.fator_caixa), o que já está na HU e a ocupação vêm só de
 * rpc_coletor_hu_montagem. Aqui ficam a chamada, o cache para trabalhar sem sinal e as contas de exibição
 * sobre a resposta do banco: conversão em caixas e camadas, aviso de "passa do pallet" e o que muda depois
 * de uma confirmação feita offline. Passar do pallet só avisa: o banco grava ACIMA_DO_PALLET no histórico.
 */
import { supabase } from "@/integrations/supabase/client";
import * as OfflineStore from "@/lib/offlineStore";

type ChamadaRpc = (fn: string, args: Record<string, unknown>) => Promise<{ data: unknown; error: unknown }>;
const rpc: ChamadaRpc = (fn, args) => (supabase.rpc as unknown as ChamadaRpc).call(supabase, fn, args);

export interface PadraoPallet {
  produto_id: string;
  tem_padrao: boolean;
  /** Caixas por camada. */
  lastro: number | null;
  /** Camadas por pallet. */
  camada: number | null;
  un_por_caixa: number;
  cx_por_pallet: number | null;
  un_por_pallet: number | null;
  peso_un: number | null;
}

export interface MontagemHU {
  produto: PadraoPallet;
  hu: { hu_id: string; codigo_hu: string; status: string; tipo_hu: string | null; produtos: number; unidades: number } | null;
  na_hu: {
    unidades: number;
    caixas: number;
    sobra_un: number;
    camadas_completas: number | null;
    caixas_na_camada: number | null;
    ainda_cabe_un: number | null;
  } | null;
  ocupacao: { fracao: number; mista: boolean; produtos_sem_padrao: number } | null;
  peso: { estimado_kg: number | null; pallet_kg: number | null } | null;
}

export class ErroMontagem extends Error {
  codigo: string;
  mensagem: string;
  constructor(codigo: string, mensagem: string) {
    super(mensagem);
    this.codigo = codigo;
    this.mensagem = mensagem;
  }
}

const chaveCache = (huId: string | null, produtoId: string) => `hu_montagem_${huId ?? "sem_hu"}_${produtoId}`;

const num = (v: unknown): number | null => (v === null || v === undefined || v === "" ? null : Number(v));

function normalizar(d: Record<string, unknown>): MontagemHU {
  const p = (d.produto ?? {}) as Record<string, unknown>;
  const na = d.na_hu as Record<string, unknown> | null;
  const oc = d.ocupacao as Record<string, unknown> | null;
  const pe = d.peso as Record<string, unknown> | null;
  const hu = d.hu as Record<string, unknown> | null;
  return {
    produto: {
      produto_id: String(p.produto_id ?? ""),
      tem_padrao: Boolean(p.tem_padrao),
      lastro: num(p.lastro),
      camada: num(p.camada),
      un_por_caixa: Math.max(num(p.un_por_caixa) ?? 1, 1),
      cx_por_pallet: num(p.cx_por_pallet),
      un_por_pallet: num(p.un_por_pallet),
      peso_un: num(p.peso_un),
    },
    hu: hu ? {
      hu_id: String(hu.hu_id), codigo_hu: String(hu.codigo_hu), status: String(hu.status),
      tipo_hu: (hu.tipo_hu as string) ?? null, produtos: Number(hu.produtos ?? 0), unidades: Number(hu.unidades ?? 0),
    } : null,
    na_hu: na ? {
      unidades: Number(na.unidades ?? 0), caixas: Number(na.caixas ?? 0), sobra_un: Number(na.sobra_un ?? 0),
      camadas_completas: num(na.camadas_completas), caixas_na_camada: num(na.caixas_na_camada), ainda_cabe_un: num(na.ainda_cabe_un),
    } : null,
    ocupacao: oc ? { fracao: Number(oc.fracao ?? 0), mista: Boolean(oc.mista), produtos_sem_padrao: Number(oc.produtos_sem_padrao ?? 0) } : null,
    peso: pe ? { estimado_kg: num(pe.estimado_kg), pallet_kg: num(pe.pallet_kg) } : null,
  };
}

/** Busca a montagem no banco; sem sinal (ou erro de rede) devolve a última guardada no aparelho. */
export async function buscarMontagem(huId: string | null, produtoId: string, online = true): Promise<MontagemHU | null> {
  const chave = chaveCache(huId, produtoId);
  if (online) {
    try {
      const { data, error } = await rpc("rpc_coletor_hu_montagem", { p_hu_id: huId, p_produto_id: produtoId });
      if (error) throw error;
      const r = (typeof data === "string" ? JSON.parse(data) : data) as { sucesso?: boolean; codigo?: string; mensagem?: string; dados?: Record<string, unknown> } | null;
      if (!r?.sucesso || !r.dados) throw new ErroMontagem(r?.codigo || "ERRO", r?.mensagem || "Não foi possível ler o padrão do pallet.");
      const m = normalizar(r.dados);
      OfflineStore.cacheData(chave, m, 480).catch(() => {});
      return m;
    } catch (err) {
      if (err instanceof ErroMontagem) throw err;
      // falha de rede: segue para o cache
    }
  }
  try {
    return (await OfflineStore.getCachedData<MontagemHU>(chave)) ?? null;
  } catch {
    return null;
  }
}

/** Depois de uma confirmação sem sinal: soma ao que o aparelho sabe e guarda, até o banco responder de novo. */
export async function registrarConfirmacaoLocal(m: MontagemHU, qtdUn: number): Promise<MontagemHU> {
  const nova = somarNaHU(m, qtdUn);
  if (nova.hu) OfflineStore.cacheData(chaveCache(nova.hu.hu_id, nova.produto.produto_id), nova, 480).catch(() => {});
  return nova;
}

/* ───────────── Contas de exibição (sobre a resposta do banco) ───────────── */

const n = (v: number) => v.toLocaleString("pt-BR", { maximumFractionDigits: 2 });
const plural = (v: number, um: string, varios: string) => `${n(v)} ${v === 1 ? um : varios}`;

/** Quanto uma quantidade dá em caixas e camadas: "= 40 cx = 8 camadas", "= 2 camadas + 3 cx + 4 un.", "= 5 cx". */
export function converterQuantidade(qtdUn: number, p: PadraoPallet): string {
  if (!(qtdUn > 0)) return "";
  const upc = Math.max(p.un_por_caixa || 1, 1);
  if (upc === 1 && !p.tem_padrao) return "";
  const cx = Math.floor(qtdUn / upc);
  const sobra = Math.round((qtdUn - cx * upc) * 100) / 100;
  const lastro = p.tem_padrao ? p.lastro ?? 0 : 0;
  if (lastro > 0 && cx >= lastro) {
    const camadas = Math.floor(cx / lastro);
    const resto = cx % lastro;
    if (resto === 0 && sobra === 0) {
      return upc === 1
        ? `= ${plural(camadas, "camada", "camadas")}`
        : `= ${n(cx)} cx = ${plural(camadas, "camada", "camadas")}`;
    }
    const partes = [plural(camadas, "camada", "camadas")];
    if (resto > 0) partes.push(`${n(resto)} cx`);
    if (sobra > 0) partes.push(`${n(sobra)} un.`);
    return `= ${partes.join(" + ")}`;
  }
  if (cx === 0) return "";
  return sobra > 0 ? `= ${n(cx)} cx + ${n(sobra)} un.` : `= ${n(cx)} cx`;
}

export interface AvaliacaoPallet {
  /** Ocupação do pallet depois de gravar (1 = completo). */
  depois: number;
  excede: boolean;
  /** Unidades deste produto acima do pallet. */
  excessoUn: number;
  excessoCx: number;
  /** Total deste produto na HU depois de gravar. */
  naHuDepoisUn: number;
}

/** Compara a HU depois da quantidade digitada com o pallet. Sem HU ou sem padrão: não compara (null). */
export function avaliarMontagem(m: MontagemHU | null, qtdUn: number): AvaliacaoPallet | null {
  if (!m?.hu || !m.ocupacao || !m.na_hu || !m.produto.tem_padrao || !m.produto.un_por_pallet || !(qtdUn > 0)) return null;
  const pallet = m.produto.un_por_pallet;
  const depois = m.ocupacao.fracao + qtdUn / pallet;
  const excede = depois > 1 + 1e-9;
  const excessoUn = excede ? Math.min(Math.round((depois - 1) * pallet * 100) / 100, qtdUn) : 0;
  return {
    depois,
    excede,
    excessoUn,
    excessoCx: Math.round((excessoUn / m.produto.un_por_caixa) * 100) / 100,
    naHuDepoisUn: m.na_hu.unidades + qtdUn,
  };
}

/** A montagem como fica depois de somar uma quantidade deste produto na HU. */
export function somarNaHU(m: MontagemHU, qtdUn: number): MontagemHU {
  if (!m.hu || !m.na_hu || !(qtdUn > 0)) return m;
  const p = m.produto;
  const unidades = m.na_hu.unidades + qtdUn;
  const caixas = Math.floor(unidades / p.un_por_caixa);
  const lastro = p.tem_padrao ? p.lastro ?? 0 : 0;
  return {
    ...m,
    hu: { ...m.hu, unidades: m.hu.unidades + qtdUn, produtos: m.na_hu.unidades > 0 ? m.hu.produtos : m.hu.produtos + 1 },
    na_hu: {
      unidades,
      caixas,
      sobra_un: Math.round((unidades - caixas * p.un_por_caixa) * 100) / 100,
      camadas_completas: lastro > 0 ? Math.floor(caixas / lastro) : null,
      caixas_na_camada: lastro > 0 ? caixas % lastro : null,
      ainda_cabe_un: p.tem_padrao && p.un_por_pallet ? Math.max(p.un_por_pallet - unidades, 0) : null,
    },
    ocupacao: m.ocupacao
      ? { ...m.ocupacao, fracao: m.ocupacao.fracao + (p.tem_padrao && p.un_por_pallet ? qtdUn / p.un_por_pallet : 0) }
      : m.ocupacao,
    peso: m.peso && p.peso_un
      ? { ...m.peso, estimado_kg: Math.round(((m.peso.estimado_kg ?? 0) + qtdUn * p.peso_un) * 10) / 10 }
      : m.peso,
  };
}

/** "3 camadas + 2 cx" (ou "2 cx" / "pallet completo"); vazio quando não há nada na HU. */
export function textoCamadasNaHU(m: MontagemHU): string {
  const na = m.na_hu;
  if (!na || na.unidades <= 0) return "";
  const camadas = na.camadas_completas ?? 0;
  const resto = na.caixas_na_camada ?? 0;
  if (m.produto.tem_padrao && m.produto.cx_por_pallet && na.caixas >= m.produto.cx_por_pallet && na.sobra_un === 0) {
    return na.caixas === m.produto.cx_por_pallet ? "pallet completo" : "acima do pallet";
  }
  const partes: string[] = [];
  if (camadas > 0) partes.push(plural(camadas, "camada", "camadas"));
  if (resto > 0 || camadas === 0) partes.push(`${n(resto)} cx`);
  if (na.sobra_un > 0) partes.push(`${n(na.sobra_un)} un.`);
  return partes.join(" + ");
}

/** Caixas preenchidas no desenho das camadas (até o pallet completo). */
export function caixasNoDesenho(m: MontagemHU): number {
  if (!m.na_hu || !m.produto.cx_por_pallet) return 0;
  return Math.min(m.na_hu.caixas, m.produto.cx_por_pallet);
}

/** Camada em que o conferente está (1 = de baixo); null quando o pallet já fechou. */
export function camadaAtual(m: MontagemHU): number | null {
  const camadas = m.produto.camada ?? 0;
  const lastro = m.produto.lastro ?? 0;
  if (!m.produto.tem_padrao || !lastro || !camadas || !m.na_hu) return null;
  const atual = Math.floor(m.na_hu.caixas / lastro) + 1;
  return atual > camadas ? null : atual;
}

export const percentual = (fracao: number) =>
  `${(Math.round(fracao * 1000) / 10).toLocaleString("pt-BR", { maximumFractionDigits: 1 })}%`;

export const formatarNum = n;
