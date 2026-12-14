/**
 * Ações de status e de supervisão do inventário (Onda 2, 2026-11-29).
 *
 * Toda regra vive no banco: rpc_inventario_alterar_status (PAUSAR, RETOMAR, FINALIZAR,
 * ENCERRAR, CANCELAR) e rpc_inventario_zerar_nao_contados. A tela só envia a ação e o
 * motivo e mostra o que o servidor devolveu — inclusive quando ele pede motivo
 * (COBERTURA_INCOMPLETA no GERAL) ou sugere outra ação (INVENTARIO_COM_PENDENCIAS →
 * Encerrar com pendências; INVENTARIO_COM_AJUSTE → não dá para cancelar).
 *
 * `acoesDoStatus` só decide quais botões aparecem; o servidor confere status e
 * permissão de novo em cada chamada.
 */
import { supabase } from "@/integrations/supabase/client";
import type { AcaoStatusInventario } from "@/lib/inventarioOperacao";

export interface ResultadoAcaoInventario {
  sucesso: boolean;
  codigo: string;
  mensagem: string;
  dados?: Record<string, unknown>;
}

export interface CoberturaGeral {
  pares_nao_visitados: number;
  enderecos_nao_visitados: number;
  skus_nao_visitados: number;
  unidades_nao_visitadas: number;
  amostra: { endereco: string; sku: string; descricao: string | null; saldo: number }[];
}

export const MOTIVO_MINIMO = 5;

const ABERTOS = ["CRIADO", "GERANDO_TAREFAS", "EM_CONTAGEM", "AGUARDANDO_RECONTAGEM", "EM_ANALISE", "EM_APURACAO"];

/**
 * Ações oferecidas na tela para cada status (o servidor decide de novo).
 * Inventário por endereço só finaliza em apuração (depois de encerrar a contagem);
 * em apuração ele também pode retomar a contagem para os operadores abrirem outros endereços.
 * O livre (sem lista de endereços) finaliza direto da contagem.
 */
export function acoesDoStatus(status: string | null | undefined, porEndereco = false, livre = false): AcaoStatusInventario[] {
  if (porEndereco && livre && status === "EM_CONTAGEM") return ["PAUSAR", "FINALIZAR", "ENCERRAR", "CANCELAR"];
  if (porEndereco && (status === "EM_CONTAGEM" || status === "AGUARDANDO_RECONTAGEM")) return ["PAUSAR", "ENCERRAR", "CANCELAR"];
  if (porEndereco && status === "EM_ANALISE") return ["RETOMAR", "ENCERRAR", "CANCELAR"];
  if (porEndereco && status === "EM_APURACAO") return ["RETOMAR", "FINALIZAR", "ENCERRAR", "CANCELAR"];
  switch (status) {
    case "EM_APURACAO":
      return ["FINALIZAR", "ENCERRAR", "CANCELAR"];
    case "CRIADO":
    case "GERANDO_TAREFAS":
      return ["CANCELAR"];
    case "EM_CONTAGEM":
    case "AGUARDANDO_RECONTAGEM":
      return ["PAUSAR", "FINALIZAR", "ENCERRAR", "CANCELAR"];
    case "EM_ANALISE":
      return ["RETOMAR", "FINALIZAR", "ENCERRAR", "CANCELAR"];
    default:
      return [];
  }
}

export function inventarioEmAberto(status: string | null | undefined): boolean {
  return !!status && ABERTOS.includes(status);
}

export const ROTULO_ACAO: Record<AcaoStatusInventario, string> = {
  PAUSAR: "Pausar",
  RETOMAR: "Retomar",
  FINALIZAR: "Finalizar",
  ENCERRAR: "Encerrar com pendências",
  CANCELAR: "Cancelar inventário",
};

/** Módulo de permissão da ação (EXECUTE). Sem ele no tenant, o servidor aceita Inventário · Alterar. */
export const MODULO_ACAO: Record<AcaoStatusInventario, string> = {
  PAUSAR: "web.atividades.inventario.pausar",
  RETOMAR: "web.atividades.inventario.liberar",
  FINALIZAR: "web.atividades.inventario.finalizar",
  ENCERRAR: "web.atividades.inventario.supervisao",
  CANCELAR: "web.atividades.inventario.supervisao",
};

/** Mostra o botão se o perfil tem a ação ou Inventário · Alterar (o servidor confere de novo). */
export function podeExecutarAcao(can: (modulo: string, acao: string) => boolean, acao: AcaoStatusInventario): boolean {
  return can(MODULO_ACAO[acao], "EXECUTE") || can("web.atividades.inventario", "UPDATE");
}

/** Ações que sempre pedem motivo antes de enviar. */
export function acaoExigeMotivo(acao: AcaoStatusInventario): boolean {
  return acao === "ENCERRAR" || acao === "CANCELAR";
}

/** Ações que só a Supervisão de inventário faz (para esconder botões; o servidor confere). */
export function acaoDeSupervisao(acao: AcaoStatusInventario): boolean {
  return acao === "ENCERRAR" || acao === "CANCELAR";
}

function lerResultado(data: unknown): ResultadoAcaoInventario {
  const raw = (typeof data === "string" ? JSON.parse(data) : data) as Record<string, unknown> | null;
  return {
    sucesso: raw?.sucesso === true,
    codigo: String(raw?.codigo ?? (raw?.sucesso ? "OK" : "ERRO")),
    mensagem: String(raw?.mensagem ?? ""),
    dados: (raw?.dados as Record<string, unknown> | undefined) ?? undefined,
  };
}

export async function alterarStatusInventario(
  inventarioId: string,
  acao: AcaoStatusInventario,
  motivo?: string,
): Promise<ResultadoAcaoInventario> {
  const { data, error } = await supabase.rpc("rpc_inventario_alterar_status", {
    p_inventario_id: inventarioId,
    p_acao: acao,
    p_motivo: motivo?.trim() || undefined,
  });
  if (error) throw error;
  return lerResultado(data);
}

export interface ZerarFiltro {
  inventarioId: string;
  contagem: 1 | 2;
  motivo: string;
  sku?: string;
  rua?: number;
  predio?: number;
  nivel?: number;
  apto?: number;
}

export async function zerarNaoContados(f: ZerarFiltro): Promise<ResultadoAcaoInventario> {
  const { data, error } = await supabase.rpc("rpc_inventario_zerar_nao_contados", {
    p_inventario_id: f.inventarioId,
    p_contagem: f.contagem,
    p_motivo: f.motivo.trim(),
    p_sku: f.sku?.trim() || undefined,
    p_rua: f.rua,
    p_predio: f.predio,
    p_nivel: f.nivel,
    p_apto: f.apto,
  });
  if (error) throw error;
  return lerResultado(data);
}

/** Lê a cobertura que o servidor devolve em COBERTURA_INCOMPLETA. */
export function lerCobertura(dados: Record<string, unknown> | undefined): CoberturaGeral | null {
  if (!dados) return null;
  const n = (v: unknown) => Number(v ?? 0);
  return {
    pares_nao_visitados: n(dados.pares_nao_visitados),
    enderecos_nao_visitados: n(dados.enderecos_nao_visitados),
    skus_nao_visitados: n(dados.skus_nao_visitados),
    unidades_nao_visitadas: n(dados.unidades_nao_visitadas),
    amostra: ((dados.amostra ?? []) as Record<string, unknown>[]).map((a) => ({
      endereco: String(a.endereco ?? "—"),
      sku: String(a.sku ?? "—"),
      descricao: (a.descricao as string | null) ?? null,
      saldo: n(a.saldo),
    })),
  };
}

/** "Aberto há 9 dias (prazo 7)" — só para inventário aberto. */
export function textoPrazo(dias: number | null | undefined, prazo: number | null | undefined): string | null {
  if (dias == null) return null;
  const d = dias === 1 ? "1 dia" : `${dias} dias`;
  return prazo ? `Aberto há ${d} · prazo ${prazo}` : `Aberto há ${d}`;
}
