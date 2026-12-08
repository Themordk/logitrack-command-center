/**
 * Ocorrências no coletor (Fase 2, 08/12/2026).
 *
 * 1. Leitura errada: a tela avisa o banco por fn_ocorrencia_disparar e o banco decide (regra do cliente,
 *    janela de repetição por operador, agrupamento). O aviso nunca bloqueia nem atrasa o operador:
 *    vai em segundo plano e, sem sinal, entra na fila offline com chave de idempotência.
 * 2. Pontos de registro: se o botão "Registrar ocorrência" aparece em cada área vem de
 *    rpc_coletor_ocorrencia_pontos. Sem resposta (offline, erro) o botão aparece: na dúvida,
 *    o operador não perde o caminho para registrar.
 */

/** Leituras erradas que o coletor envia (catálogo ocorrencia_evento_catalogo, fonte COLETOR). */
export const EVENTOS_LEITURA = [
  "RECEB.PRODUTO_FORA_MOVIMENTO",
  "ARMZ.PRODUTO_FORA_MOVIMENTO",
  "ARMZ.ENDERECO_INCORRETO",
  "SEP.ENDERECO_INCORRETO",
  "SEP.PRODUTO_INCORRETO",
  "CONF.PRODUTO_FORA_PEDIDO",
  "INV.ENDERECO_INCORRETO",
  "INV.PRODUTO_INCORRETO",
  "EMB.VOLUME_OUTRA_CARGA",
] as const;
export type EventoLeitura = (typeof EVENTOS_LEITURA)[number];

/** Áreas do coletor com o botão configurável (ocorrencia_ponto_catalogo). */
export const PONTOS_COLETOR = [
  "COLETOR.INICIO",
  "COLETOR.RECEBIMENTO",
  "COLETOR.ARMAZENAGEM",
  "COLETOR.CONFERENCIA",
  "COLETOR.ABASTECIMENTO",
  "COLETOR.INVENTARIO",
] as const;
export type PontoColetor = (typeof PONTOS_COLETOR)[number];

export interface ContextoLeitura {
  valorLido: string;
  valorEsperado?: string | null;
  tarefaId?: string | null;
  tarefaExecucaoId?: string | null;
  documentoOrigemId?: string | null;
  tipoDocumentoOrigem?: string | null;
  produtoId?: string | null;
  enderecoId?: string | null;
  quantidade?: number | null;
  dados?: Record<string, unknown>;
}

export interface BaseSessao {
  empresaId: string | null;
  armazemId: string | null;
}

export function novaChaveLeitura(): string {
  if (typeof crypto !== "undefined" && typeof crypto.randomUUID === "function") return `leitura:${crypto.randomUUID()}`;
  return `leitura:${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 12)}`;
}

const limpo = (v: string | null | undefined) => {
  const t = (v ?? "").trim();
  return t ? t : undefined;
};

/** p_contexto de fn_ocorrencia_disparar. A hora é a do bipe (a fila pode enviar depois). */
export function montarContextoLeitura(base: BaseSessao, ctx: ContextoLeitura, agora = new Date(), chave = novaChaveLeitura()) {
  const contexto: Record<string, unknown> = {
    empresa_id: base.empresaId,
    armazem_id: base.armazemId ?? undefined,
    ocorrido_em: agora.toISOString(),
    chave,
    valor_lido: limpo(ctx.valorLido)?.slice(0, 200),
    valor_esperado: limpo(ctx.valorEsperado)?.slice(0, 200),
    tarefa_id: limpo(ctx.tarefaId),
    tarefa_execucao_id: limpo(ctx.tarefaExecucaoId),
    documento_origem_id: limpo(ctx.documentoOrigemId),
    tipo_documento_origem: limpo(ctx.tipoDocumentoOrigem),
    produto_id: limpo(ctx.produtoId),
    endereco_id: limpo(ctx.enderecoId),
    quantidade: ctx.quantidade ?? undefined,
    dados: ctx.dados && Object.keys(ctx.dados).length ? ctx.dados : undefined,
  };
  return Object.fromEntries(Object.entries(contexto).filter(([, v]) => v !== undefined));
}

export interface RespostaDisparo {
  sucesso?: boolean;
  resultado?: string;
  numero_ocorrencia?: number | string;
  eventos_na_janela?: number;
}

/** Aviso ao operador só quando a repetição abre a ocorrência; nos demais casos, silêncio. */
export function avisoDoDisparo(r: RespostaDisparo | null | undefined): string | null {
  if (!r || r.resultado !== "OCORRENCIA_CRIADA") return null;
  const numero = r.numero_ocorrencia != null ? ` ${r.numero_ocorrencia}` : "";
  return `Ocorrência${numero} registrada por leituras erradas repetidas. Confira o item antes de seguir.`;
}

/** Visibilidade do botão: sem resposta do servidor, aparece. */
export function pontoVisivel(mapa: Record<string, boolean> | null | undefined, ponto: PontoColetor | null | undefined): boolean {
  if (!ponto || !mapa) return true;
  return mapa[ponto] !== false;
}

export const CHAVE_CACHE_PONTOS = "core_ocorrencia_pontos";

export function lerPontosCache(armazemId: string | null): Record<string, boolean> | null {
  try {
    const bruto = localStorage.getItem(CHAVE_CACHE_PONTOS);
    if (!bruto) return null;
    const c = JSON.parse(bruto) as { armazemId: string | null; mapa: Record<string, boolean> };
    return c.armazemId === armazemId ? c.mapa : null;
  } catch {
    return null;
  }
}

export function gravarPontosCache(armazemId: string | null, mapa: Record<string, boolean>) {
  try {
    localStorage.setItem(CHAVE_CACHE_PONTOS, JSON.stringify({ armazemId, mapa }));
  } catch {
    // armazenamento cheio ou bloqueado: segue sem cache
  }
}
