/**
 * Cards da lista de inventários do coletor.
 *
 * Quais inventários aparecem: v_inventario_iniciar. O que cada card mostra (tipo de execução,
 * escopo, modalidade, andamento) vem numa chamada só de rpc_coletor_inventario_cards; aqui só
 * ficam rótulos e frases. Contagem às cegas: nenhum saldo do sistema chega ao card.
 */
import { supabase } from "@/integrations/supabase/client";
import type { Tone } from "@/components/ds";
import { formatDate } from "@/utils/dateTime";
import { CRITERIO_LABELS } from "./criterios";
import { MODALIDADE_ROTULO, type ModalidadeApuracao } from "./inventarioEndereco.service";

export interface InventarioListaColetor {
  id: string;
  numero_inventario: number;
  tipo_inventario: string;
  origem: string;
  status: string;
}

export interface DadosCardInventario {
  id: string;
  tipo_execucao: "ATUALIZACAO" | "AUDITORIA" | string | null;
  descricao: string | null;
  data_planejada: string | null;
  criterio_selecao: string | null;
  curva: string | null;
  modalidade_apuracao: ModalidadeApuracao | null;
  escopo: string | null;
  itens_total: number;
  itens_concluidos: number;
  itens_divergentes: number;
  pendentes_1: number;
  pendentes_2: number;
  pendentes_3: number;
  enderecos: { concluidos: number; para_recontar: number; em_contagem: number; com_supervisor: number } | null;
  /** Produto, grupo e subgrupo: quantos endereços a lista sugere (saldo + picking do escopo). */
  enderecos_sugeridos?: number | null;
}

export type InventarioCardColetor = InventarioListaColetor & { card?: DadosCardInventario };

/** Uma chamada para a lista inteira (sem consulta por card). */
export async function fetchCardsInventario(ids: string[]): Promise<Record<string, DadosCardInventario>> {
  if (ids.length === 0) return {};
  const { data, error } = await supabase.rpc("rpc_coletor_inventario_cards", { p_inventario_ids: ids });
  if (error) throw error;
  const raw = (typeof data === "string" ? JSON.parse(data) : data) as { sucesso?: boolean; mensagem?: string; dados?: DadosCardInventario[] } | null;
  if (!raw?.sucesso) throw new Error(raw?.mensagem || "Não foi possível carregar os dados dos inventários.");
  return Object.fromEntries((raw.dados ?? []).map((d) => [d.id, d]));
}

export const STATUS_INVENTARIO_COLETOR: Record<string, { rotulo: string; tom: Tone }> = {
  CRIADO: { rotulo: "Criado", tom: "neutral" },
  GERANDO_TAREFAS: { rotulo: "Gerando tarefas", tom: "neutral" },
  EM_CONTAGEM: { rotulo: "Em contagem", tom: "info" },
  AGUARDANDO_RECONTAGEM: { rotulo: "Em recontagem", tom: "warning" },
  EM_ANALISE: { rotulo: "Pausado", tom: "neutral" },
  EM_APURACAO: { rotulo: "Em apuração", tom: "warning" },
};

export function statusColetor(status: string): { rotulo: string; tom: Tone } {
  return STATUS_INVENTARIO_COLETOR[status] ?? { rotulo: status, tom: "neutral" };
}

export const EXECUCAO_COLETOR: Record<string, { rotulo: string; efeito: string }> = {
  ATUALIZACAO: { rotulo: "Atualização", efeito: "A contagem ajusta o estoque." },
  AUDITORIA: { rotulo: "Auditoria", efeito: "Só confere: o estoque não muda." },
};

export const TIPO_INVENTARIO_COLETOR: Record<string, string> = {
  GERAL: "Geral",
  LIVRE: "Livre",
  ROTATIVO: "Rotativo",
  ZONA: "Por zona",
  ENDERECO: "Por endereço",
  PRODUTO: "Por produto",
  GRUPO_PRODUTO: "Por grupo de produto",
  SUBGRUPO_PRODUTO: "Por subgrupo de produto",
};

/** "Geral · Contagem × saldo", "Por produto · 123456 · FILTRO AR GOL", "Rotativo · Saídas do período". */
export function linhaEscopo(inv: InventarioListaColetor, d?: DadosCardInventario): string {
  const tipo = TIPO_INVENTARIO_COLETOR[inv.tipo_inventario] ?? inv.tipo_inventario;
  if (!d) return tipo;
  let detalhe: string | null = null;
  if (inv.tipo_inventario === "GERAL") detalhe = d.modalidade_apuracao ? MODALIDADE_ROTULO[d.modalidade_apuracao] : "Contagem sem endereço";
  else if (inv.tipo_inventario === "LIVRE") detalhe = "Qualquer endereço · só os itens lidos";
  else if (inv.tipo_inventario === "ROTATIVO") {
    const criterio = d.criterio_selecao ? CRITERIO_LABELS[d.criterio_selecao] ?? d.criterio_selecao : null;
    detalhe = [criterio, d.curva ? `curva ${d.curva}` : null].filter(Boolean).join(" · ") || null;
  } else detalhe = d.escopo;
  return detalhe ? `${tipo} · ${detalhe}` : tipo;
}

const plural = (n: number, um: string, varios: string) => `${n.toLocaleString("pt-BR")} ${n === 1 ? um : varios}`;

/** Andamento sem saldo: endereços (por endereço), itens contados (livre) ou itens por contagem (dirigido). */
export function linhaAndamento(inv: InventarioListaColetor, d?: DadosCardInventario): string | null {
  if (!d) return null;
  if (d.enderecos) {
    const e = d.enderecos;
    const total = d.enderecos_sugeridos;
    const partes = [
      total ? `${e.concluidos.toLocaleString("pt-BR")} de ${plural(total, "endereço concluído", "endereços concluídos")}`
        : e.concluidos > 0 ? plural(e.concluidos, "endereço concluído", "endereços concluídos") : null,
      e.para_recontar > 0 ? `${e.para_recontar.toLocaleString("pt-BR")} para recontar` : null,
      e.em_contagem > 0 ? `${e.em_contagem.toLocaleString("pt-BR")} em contagem` : null,
      e.com_supervisor > 0 ? `${e.com_supervisor.toLocaleString("pt-BR")} com o supervisor` : null,
    ].filter(Boolean);
    if (total && e.concluidos === 0 && partes.length === 1) return `${plural(total, "endereço a contar", "endereços a contar")}`;
    return partes.length ? partes.join(" · ") : "Nenhum endereço contado ainda";
  }
  if (inv.tipo_inventario === "GERAL") {
    return d.itens_total > 0 ? `${plural(d.itens_concluidos, "item contado", "itens contados")}` : "Nenhum item contado ainda";
  }
  if (d.itens_total === 0) return "Sem itens para contar";
  const partes = [`${d.itens_concluidos.toLocaleString("pt-BR")} de ${plural(d.itens_total, "item contado", "itens contados")}`];
  if (d.pendentes_2 > 0) partes.push(`${d.pendentes_2.toLocaleString("pt-BR")} na 2ª contagem`);
  if (d.pendentes_3 > 0) partes.push(`${d.pendentes_3.toLocaleString("pt-BR")} na divergência`);
  return partes.join(" · ");
}

function hojeFortaleza(): string {
  return new Intl.DateTimeFormat("en-CA", { timeZone: "America/Fortaleza" }).format(new Date());
}

/** Data planejada só quando não é hoje ("Planejado para 02/12/2026"). */
export function textoPlanejado(d?: DadosCardInventario, hoje = hojeFortaleza()): string | null {
  if (!d?.data_planejada || d.data_planejada === hoje) return null;
  return `Planejado para ${formatDate(d.data_planejada)}`;
}
