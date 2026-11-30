/**
 * Inventário → ERP (retorno da contagem).
 *
 * Tudo é decidido no banco: quem é elegível (_fn_inventario_erp_elegivel), a foto por produto ao
 * finalizar (inventario_erp_item), o motivo de cada produto que não vai ao ERP e a situação da
 * integração (inventario_integracao). A tela lê por rpc_inventario_integracao e só exibe; o envio
 * manual passa por useEnviarAoErp + ConfirmarEnvioErpDialog, como nos documentos.
 */
import { supabase } from "@/integrations/supabase/client";
import type { Tone } from "@/components/ds/tones";

export const EVENTO_INVENTARIO_FINALIZADO = "inventario.finalizado";

export type SituacaoIntegracaoInventario = "nao_enviado" | "pendente" | "integrado" | "erro" | "ignorado";
export type EnvioItemInventario = "pendente" | "enviado" | "erro" | "nao_enviar";

export interface ItemInventarioErp {
  produto_id: string;
  sku: string;
  codigo_erp: string | null;
  descricao: string | null;
  saldo_antes: number;
  contado: number;
  ajuste: number;
  envio_status: EnvioItemInventario;
  envio_mensagem: string | null;
  enviado_em: string | null;
  motivo: string | null;
  motivo_texto: string | null;
  enderecos_sem_contagem: string[] | null;
}

export interface IntegracaoInventario {
  elegivel: boolean;
  finalizado: boolean;
  status: SituacaoIntegracaoInventario;
  mensagem: string | null;
  atualizado_em: string | null;
  foto_em: string | null;
  fluxos_ativos: number;
  totais: { enviados: number; a_enviar: number; com_erro: number; nao_enviados: number };
  itens: ItemInventarioErp[];
}

export const inventarioErpKeys = {
  todos: ["inventario-erp"] as const,
  detalhe: (inventarioId: string) => ["inventario-erp", inventarioId] as const,
};

export async function fetchIntegracaoInventario(inventarioId: string): Promise<IntegracaoInventario> {
  const { data, error } = await supabase.rpc("rpc_inventario_integracao", { p_inventario_id: inventarioId });
  if (error) throw error;
  const r = (data ?? {}) as { sucesso?: boolean; codigo?: string; mensagem?: string; dados?: IntegracaoInventario };
  if (!r.sucesso || !r.dados) {
    throw Object.assign(new Error(r.mensagem || "Não foi possível carregar a integração com o ERP."), { codigo: r.codigo });
  }
  const d = r.dados;
  return {
    ...d,
    fluxos_ativos: Number(d.fluxos_ativos ?? 0),
    itens: (d.itens ?? []).map((i) => ({
      ...i,
      saldo_antes: Number(i.saldo_antes ?? 0),
      contado: Number(i.contado ?? 0),
      ajuste: Number(i.ajuste ?? 0),
    })),
  };
}

/** Situação do inventário com o ERP (mesmos rótulos dos documentos: "Não enviado" junta ignorado). */
export const SITUACAO_INTEGRACAO_INVENTARIO: Record<SituacaoIntegracaoInventario, { rotulo: string; tom: Tone }> = {
  integrado: { rotulo: "Integrado", tom: "success" },
  pendente: { rotulo: "Aguardando envio", tom: "warning" },
  erro: { rotulo: "Erro no ERP", tom: "danger" },
  nao_enviado: { rotulo: "Não enviado", tom: "neutral" },
  ignorado: { rotulo: "Não enviado", tom: "neutral" },
};

export function situacaoIntegracaoInventario(v: unknown) {
  return typeof v === "string" && v in SITUACAO_INTEGRACAO_INVENTARIO
    ? SITUACAO_INTEGRACAO_INVENTARIO[v as SituacaoIntegracaoInventario]
    : null;
}

export const ENVIO_ITEM: Record<EnvioItemInventario, { rotulo: string; tom: Tone }> = {
  enviado: { rotulo: "Enviado", tom: "success" },
  pendente: { rotulo: "A enviar", tom: "warning" },
  erro: { rotulo: "Erro no ERP", tom: "danger" },
  nao_enviar: { rotulo: "Não vai ao ERP", tom: "neutral" },
};

export type FiltroItemErp = "" | EnvioItemInventario;

export function filtrarItensErp(itens: ItemInventarioErp[], filtro: FiltroItemErp): ItemInventarioErp[] {
  if (!filtro) return itens;
  // "A enviar" mostra também os que deram erro: os dois vão no próximo envio
  if (filtro === "pendente") return itens.filter((i) => i.envio_status === "pendente" || i.envio_status === "erro");
  return itens.filter((i) => i.envio_status === filtro);
}

/** Observação da linha: por que não vai ao ERP, o erro do ERP ou nada. */
export function observacaoItemErp(i: ItemInventarioErp): string | null {
  if (i.envio_status === "nao_enviar") {
    const ends = i.enderecos_sem_contagem ?? [];
    if (ends.length > 0) {
      const lista = ends.slice(0, 3).join(", ");
      return `${i.motivo_texto ?? "Endereço sem contagem"}: ${lista}${ends.length > 3 ? ` e mais ${ends.length - 3}` : ""}`;
    }
    return i.motivo_texto ?? i.motivo;
  }
  if (i.envio_status === "erro") return i.envio_mensagem;
  return null;
}

/** Mostra o botão "Enviar ao ERP": há fluxo publicado e ativo e ainda há produto a enviar. */
export function podeEnviarInventario(d: IntegracaoInventario | undefined): boolean {
  return !!d && d.elegivel && d.finalizado && d.fluxos_ativos > 0 && d.totais.a_enviar > 0;
}

/** Texto curto do resumo: "12 enviados · 3 a enviar · 1 não vai ao ERP". */
export function resumoTotaisErp(t: IntegracaoInventario["totais"]): string {
  const partes: string[] = [];
  const n = (x: number) => x.toLocaleString("pt-BR");
  if (t.enviados > 0) partes.push(`${n(t.enviados)} ${t.enviados === 1 ? "enviado" : "enviados"}`);
  if (t.a_enviar > 0) partes.push(`${n(t.a_enviar)} a enviar${t.com_erro > 0 ? ` (${n(t.com_erro)} com erro)` : ""}`);
  if (t.nao_enviados > 0) partes.push(`${n(t.nao_enviados)} não ${t.nao_enviados === 1 ? "vai" : "vão"} ao ERP`);
  return partes.join(" · ") || "Nenhum produto";
}

/** Quantidade na unidade base (pode ter casas, ex.: kg). */
export const fmtQtdErp = (v: number) => Number(v).toLocaleString("pt-BR", { maximumFractionDigits: 3 });

export function fmtAjusteErp(v: number): string {
  return v > 0 ? `+${fmtQtdErp(v)}` : fmtQtdErp(v);
}

/** Selo na lista de inventários: "Não enviado" não aparece, para não poluir quem não integra. */
export function seloErpInventario(status: string | null | undefined): { rotulo: string; tom: Tone } | null {
  if (status !== "integrado" && status !== "pendente" && status !== "erro") return null;
  const rotulo = { integrado: "Integrado ao ERP", pendente: "Aguardando envio ao ERP", erro: "Erro no ERP" }[status];
  return { rotulo, tom: SITUACAO_INTEGRACAO_INVENTARIO[status].tom };
}

export type FiltroErpInventario = "" | "integrado" | "pendente" | "erro" | "nao_enviado";

export const OPCOES_FILTRO_ERP_INVENTARIO: { valor: Exclude<FiltroErpInventario, "">; rotulo: string }[] = [
  { valor: "erro", rotulo: "Erro no ERP" },
  { valor: "pendente", rotulo: "Aguardando envio" },
  { valor: "integrado", rotulo: "Integrado" },
  { valor: "nao_enviado", rotulo: "Não enviado" },
];

/** Valores de integracao_status (vw_inventario_lista) para o filtro; "Não enviado" junta ignorado. */
export function valoresFiltroErpInventario(f: FiltroErpInventario): string[] | null {
  if (!f) return null;
  return f === "nao_enviado" ? ["nao_enviado", "ignorado"] : [f];
}
