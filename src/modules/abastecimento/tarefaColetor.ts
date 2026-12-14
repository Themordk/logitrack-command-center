/**
 * Tarefa de abastecimento aberta no coletor: guardada na sessão entre a lista e a execução.
 * Só leva o que a lista do banco já devolveu (rpc_coletor_abast_listar); a regra continua nas RPCs.
 */
import type { EtapaColetor, ItemColetor, ItemTarefa } from "@/lib/abastecimentoService";

export const CHAVE_TAREFA_ABAST = "coletor_abast_tarefa";
export const CHAVE_ETAPA_LISTA = "coletor_abast_etapa";
export const ROTA_LISTA_ABAST = "/coletor/movimentos/abastecimento";
export const ROTA_TAREFA_ABAST = "/coletor/movimentos/abastecimento/tarefa";

export type ItemAberto = ItemTarefa & Partial<Pick<ItemColetor,
  "estava_em" | "sugere_direto" | "pode_escolher_modo" | "staging_atrasada" | "origem_nivel">>;

export interface TarefaAberta {
  etapa: EtapaColetor;
  /** Tarefa que vai nas chamadas (principal, descida ou devolução). */
  tarefaId: string;
  item: ItemAberto;
  /** A HU já está com o operador (desceu direto ou acabou de abastecer): não precisa ler a origem. */
  huEmMaos: boolean;
  /** Staging do armazém, para mostrar na descida. */
  staging?: string | null;
}

export function guardarTarefa(t: TarefaAberta): void {
  try { sessionStorage.setItem(CHAVE_TAREFA_ABAST, JSON.stringify(t)); } catch { /* sem armazenamento: a tela volta à lista */ }
}

export function lerTarefa(): TarefaAberta | null {
  try {
    const raw = sessionStorage.getItem(CHAVE_TAREFA_ABAST);
    if (!raw) return null;
    const t = JSON.parse(raw) as TarefaAberta;
    return t?.tarefaId && t?.etapa && t?.item ? t : null;
  } catch {
    return null;
  }
}

export function limparTarefa(): void {
  try { sessionStorage.removeItem(CHAVE_TAREFA_ABAST); } catch { /* nada */ }
}

/** Da lista para a execução. */
export function tarefaDaLista(i: ItemColetor, staging: string | null): TarefaAberta {
  return { etapa: i.etapa_coletor, tarefaId: i.tarefa_acao_id, item: i, huEmMaos: false, staging };
}

/** Onde o operador vai primeiro em cada etapa. */
export function enderecoInicial(t: Pick<TarefaAberta, "etapa" | "item">): string {
  return t.etapa === "DESCER" ? t.item.origem : t.item.atual;
}

/** Texto do campo de leitura da origem. */
export function rotuloLeituraOrigem(item: Pick<ItemTarefa, "hu" | "caminho">, etapa: EtapaColetor, precisaHu: boolean): string {
  if (precisaHu || etapa !== "ABASTECER") return "Leia a etiqueta da HU";
  if (!item.hu) return "Leia o endereço de origem";
  return item.caminho === "NO_LUGAR" ? "Leia a HU ou o endereço" : "Leia a etiqueta da HU";
}
