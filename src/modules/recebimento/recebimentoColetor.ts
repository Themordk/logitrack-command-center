/**
 * Textos e contexto do fluxo de conferência de entrada no coletor (redesenho de 09/12/2026).
 * Só exibição: as regras continuam nas RPCs do recebimento.
 */

export interface ContextoMovimento {
  id: string;
  numero: number;
  parceiro: string | null;
  notas: string | null;
  /** Armazém do movimento, devolvido por rpc_coletor_recebimento_iniciar (para criar HU). */
  armazemId?: string | null;
  /** Documentos de entrada do movimento (ids), devolvidos pela mesma RPC. */
  documentos?: string[];
}

const CHAVE = "coletor_movimento_contexto";

/** Guarda número, parceiro e NF do movimento escolhido, para as telas seguintes mostrarem. */
export function gravarContextoMovimento(c: ContextoMovimento) {
  sessionStorage.setItem(CHAVE, JSON.stringify(c));
}

/** Contexto do movimento em conferência (só se for o mesmo movimento). */
export function lerContextoMovimento(movimentoId: string): ContextoMovimento | null {
  try {
    const c = JSON.parse(sessionStorage.getItem(CHAVE) || "null") as ContextoMovimento | null;
    return c && c.id === movimentoId ? c : null;
  } catch {
    return null;
  }
}

/** "Distribuidora Norte · NF 171717" */
export function linhaParceiroNF(c: Pick<ContextoMovimento, "parceiro" | "notas">): string {
  return [c.parceiro, c.notas ? `NF ${c.notas}` : null].filter(Boolean).join(" · ");
}

const n = (v: number) => Number(v || 0).toLocaleString("pt-BR");

/** Resultado da finalização, levado para a tela final. */
export interface ResultadoFinalizacao {
  movimentoId: string;
  numero: number | null;
  produtos: number;
  unidades: number;
  hus: number;
  /** Quantos produtos ficaram diferentes da NF. Só o número: a conferência é cega. */
  divergentes: number;
  /** O banco finalizou com divergência (vale mesmo sem o número). */
  divergencia?: boolean;
  /** HUs que a finalização fechou (com itens) e descartou (vazias), lidas do resumo antes de finalizar. */
  husFechadas?: number;
  husDescartadas?: number;
  armazenagemAutomatica: boolean;
  offline: boolean;
  /** O banco deixou liberar a armazenagem pelo coletor (sem diferença com a NF e com a permissão). */
  podeLiberarArmazenagem?: boolean;
  /** O operador também armazena pelo coletor (oferece "Armazenar agora" depois de liberar). */
  podeArmazenar?: boolean;
  /** A armazenagem foi liberada nesta tela, e quantas tarefas o banco criou. */
  armazenagemLiberada?: boolean;
  tarefasLiberadas?: number;
}

/** "3 tarefas de armazenagem criadas." depois de liberar pelo coletor. */
export function textoTarefasLiberadas(qtd: number): string {
  if (qtd <= 0) return "A armazenagem foi liberada.";
  return qtd === 1 ? "1 tarefa de armazenagem criada." : `${qtd} tarefas de armazenagem criadas.`;
}

const CHAVE_FIM = "coletor_recebimento_resultado";

export function gravarResultadoFinalizacao(r: ResultadoFinalizacao) {
  sessionStorage.setItem(CHAVE_FIM, JSON.stringify(r));
}

export function lerResultadoFinalizacao(): ResultadoFinalizacao | null {
  try {
    return JSON.parse(sessionStorage.getItem(CHAVE_FIM) || "null");
  } catch {
    return null;
  }
}

/** "1 produto ficou diferente da NF." / "2 produtos ficaram diferentes da NF." / sem número quando não se sabe quantos */
export function textoDivergencia(qtd: number): string {
  if (!qtd) return "Há produtos diferentes da NF.";
  return qtd === 1 ? "1 produto ficou diferente da NF." : `${n(qtd)} produtos ficaram diferentes da NF.`;
}

/**
 * Aviso antes de finalizar e confirmação depois: "1 HU aberta será fechada e 1 HU vazia será descartada."
 * Vazio quando não há HU aberta.
 */
export function textoEncerrarHUs(comItens: number, vazias: number, feito = false): string {
  const partes: string[] = [];
  if (comItens > 0) {
    partes.push(feito
      ? `${n(comItens)} ${comItens === 1 ? "HU foi fechada" : "HUs foram fechadas"}`
      : `${n(comItens)} ${comItens === 1 ? "HU aberta será fechada" : "HUs abertas serão fechadas"}`);
  }
  if (vazias > 0) {
    partes.push(feito
      ? `${n(vazias)} ${vazias === 1 ? "HU vazia foi descartada" : "HUs vazias foram descartadas"}`
      : `${n(vazias)} ${vazias === 1 ? "HU vazia será descartada" : "HUs vazias serão descartadas"}`);
  }
  if (!partes.length) return "";
  const frase = partes.join(" e ");
  return `${frase.charAt(0).toUpperCase()}${frase.slice(1)}.`;
}

/** "3 produtos · 100 un. · 1 HU" */
export function textoTotais(t: { produtos: number; unidades: number; hus: number }): string {
  const partes = [
    `${n(t.produtos)} ${t.produtos === 1 ? "produto" : "produtos"}`,
    `${n(t.unidades)} un.`,
  ];
  if (t.hus > 0) partes.push(`${n(t.hus)} ${t.hus === 1 ? "HU" : "HUs"}`);
  return partes.join(" · ");
}

export interface ItemResumoConferencia {
  sku: string;
  codigo_hu: string | null;
  quantidade_executada: number;
  divergente?: boolean;
}

/** Totais do resumo: produtos distintos, unidades, HUs e itens com divergência. */
export function totaisResumo(itens: ItemResumoConferencia[]) {
  return {
    produtos: new Set(itens.map((i) => i.sku)).size,
    unidades: itens.reduce((s, i) => s + Number(i.quantidade_executada || 0), 0),
    hus: new Set(itens.map((i) => i.codigo_hu).filter(Boolean)).size,
    divergentes: itens.filter((i) => i.divergente).length,
  };
}
