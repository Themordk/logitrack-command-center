/**
 * Apuração do inventário geral por endereço (web, supervisor).
 *
 * Fonte única: rpc_inventario_apuracao (lista, cards, filtros e página no servidor),
 * rpc_inventario_apuracao_endereco (rodadas, itens e partes), rpc_inventario_apuracao_decidir
 * (aceitar / recontar), rpc_inventario_endereco_supervisor (fechar / fechar e aceitar / descartar /
 * reabrir), rpc_inventario_endereco_supervisor_abrir (o supervisor confere o código e abre com o próprio usuário),
 * rpc_inventario_config_recontagem e rpc_inventario_encerrar_contagem. A tela não recalcula
 * situação, diferença nem tolerância.
 */
import { supabase } from "@/integrations/supabase/client";
import type { Tone } from "@/components/ds";
import type { EscopoInventario, ModalidadeApuracao, SituacaoEndereco } from "./inventarioEndereco.service";
import { normalizarProduto, type ProdutoResumo, type TipoControle } from "./inventarioControle";

export { MODALIDADE_ROTULO, MODALIDADE_DICA } from "./inventarioEndereco.service";
export type { ModalidadeApuracao, SituacaoEndereco };

export interface RetornoApuracao<T = Record<string, unknown>> {
  sucesso: boolean;
  codigo: string;
  mensagem: string;
  dados?: T;
}

export interface ApuracaoCards {
  abertos: number;
  aguardando_recontagem: number;
  em_apuracao: number;
  concluidos: number;
  itens_divergentes: number;
  enderecos_com_saldo_nao_contados: number;
}

export interface ApuracaoEndereco {
  endereco_id: string;
  codigo: number | null;
  descricao: string | null;
  situacao: SituacaoEndereco;
  rodada_atual: number | null;
  proxima_rodada: number | null;
  operador_aberto: string | null;
  aberto_em: string | null;
  /** A contagem aberta é do usuário logado (o supervisor abriu na web). */
  aberto_por_mim?: boolean;
  /** Leituras válidas na contagem aberta (null quando não há contagem aberta). */
  partes_abertas?: number | null;
  operadores: string[];
  itens: number;
  itens_divergentes: number;
  itens_pendentes: number;
  ultimo_fechamento: string | null;
  pode_aceitar: boolean;
  pode_recontar: boolean;
  pode_fechar: boolean;
  pode_reabrir: boolean;
}

export interface ApuracaoInventario {
  /** Geral ou escopo de produto (produto, grupo, subgrupo). */
  tipo_inventario?: string;
  escopo?: EscopoInventario | null;
  id: string;
  numero: number;
  status: string;
  tipo_execucao: string;
  modalidade_apuracao: ModalidadeApuracao;
  tolerancia_pct: number;
  tolerancia_unidades: number;
  permite_mesmo_operador_recontagem: boolean;
  contagem_encerrada_em: string | null;
}

export interface Apuracao {
  inventario: ApuracaoInventario;
  cards: ApuracaoCards;
  enderecos: ApuracaoEndereco[];
  total: number;
  limite: number;
  offset: number;
}

export interface ParteDetalhe {
  parte_id: string;
  sku: string;
  descricao: string | null;
  embalagem: string | null;
  quantidade_informada: number;
  quantidade: number;
  /** Inventário livre: leitura com 0 (o produto não estava no endereço). */
  zerado?: boolean;
  lote: string | null;
  validade: string | null;
  fabricacao?: string | null;
  criado_em: string;
  desfeita: boolean;
}

export interface RodadaDetalhe {
  rodada_id: string;
  ciclo: number;
  rodada: number;
  status: "ABERTO" | "FECHADO" | "DESCARTADO" | "SUBSTITUIDO";
  operador: string | null;
  aberto_em: string;
  fechado_em: string | null;
  fechado_por: string | null;
  fechamento_origem: "OPERADOR" | "SUPERVISOR" | null;
  motivo: string | null;
  partes: ParteDetalhe[];
}

export interface ItemDetalhe {
  tarefa_id: string;
  produto_id: string;
  sku: string;
  descricao: string | null;
  lote: string | null;
  validade: string | null;
  fabricacao?: string | null;
  hu: string | null;
  tipo_controle?: TipoControle | null;
  /** CONTAGEM = da contagem ou do saldo; SUPERVISOR = incluída ao resolver o produto. */
  origem?: "CONTAGEM" | "SUPERVISOR";
  ciclo: number;
  substituido: boolean;
  saldo_sistema: number;
  contagem_1: number | null;
  contagem_2: number | null;
  contagem_3: number | null;
  status: string;
  proxima_contagem: number | null;
  valor_final: number | null;
  ultima_contagem: number | null;
  diferenca: number | null;
}

export interface DetalheEndereco {
  endereco: { id: string; codigo: number | null; descricao: string | null; situacao_endereco: string | null };
  situacao: SituacaoEndereco;
  rodada_atual: number | null;
  proxima_rodada: number | null;
  modalidade_apuracao: ModalidadeApuracao;
  tolerancia_pct: number;
  tolerancia_unidades: number;
  pode_aceitar: boolean;
  pode_recontar: boolean;
  rodadas: RodadaDetalhe[];
  itens: ItemDetalhe[];
  /** Resumo por produto com o motivo da diferença (quantidade, lote, validade…), decidido no banco. */
  produtos: ProdutoResumo[];
}

export interface FiltroApuracao {
  situacao?: SituacaoEndereco | "";
  busca?: string;
  pagina: number;
}

export const TAMANHO_PAGINA_APURACAO = 50;

export const apuracaoKeys = {
  todos: ["inventario-apuracao"] as const,
  lista: (inventarioId: string, f: FiltroApuracao) => ["inventario-apuracao", inventarioId, "lista", f] as const,
  endereco: (inventarioId: string, enderecoId: string) => ["inventario-apuracao", inventarioId, "endereco", enderecoId] as const,
};

export const SITUACAO_ENDERECO: Record<SituacaoEndereco, { rotulo: string; tom: Tone }> = {
  EM_APURACAO: { rotulo: "Com diferença", tom: "danger" },
  AGUARDANDO_RECONTAGEM: { rotulo: "Para recontar", tom: "warning" },
  ABERTO: { rotulo: "Em contagem", tom: "info" },
  CONCLUIDO: { rotulo: "Concluído", tom: "success" },
  NAO_CONTADO: { rotulo: "Não contado", tom: "neutral" },
  FALTA_CONTAR: { rotulo: "Falta contar", tom: "neutral" },
};

export const STATUS_ITEM: Record<string, { rotulo: string; tom: Tone }> = {
  CONCLUIDA: { rotulo: "Final", tom: "success" },
  DIVERGENTE: { rotulo: "Divergente", tom: "danger" },
  EM_ANDAMENTO: { rotulo: "Esperando recontagem", tom: "warning" },
  ATRIBUIDA: { rotulo: "Contando", tom: "neutral" },
  CRIADA: { rotulo: "Contando", tom: "neutral" },
  CANCELADA: { rotulo: "Cancelado", tom: "neutral" },
};

export const STATUS_RODADA: Record<RodadaDetalhe["status"], { rotulo: string; tom: Tone }> = {
  ABERTO: { rotulo: "Aberta", tom: "info" },
  FECHADO: { rotulo: "Fechada", tom: "neutral" },
  DESCARTADO: { rotulo: "Descartada", tom: "neutral" },
  SUBSTITUIDO: { rotulo: "Substituída", tom: "neutral" },
};

export type AcaoEndereco = "ACEITAR" | "RECONTAR" | "FECHAR" | "FECHAR_ACEITAR" | "DESCARTAR" | "REABRIR";

export const TEXTO_ACAO_ENDERECO: Record<AcaoEndereco, { titulo: string; corpo: string; botao: string; destrutiva?: boolean }> = {
  ACEITAR: {
    titulo: "Aceitar a última contagem",
    corpo: "Os itens divergentes ficam com a última contagem como valor final e o estoque é ajustado. O endereço é liberado.",
    botao: "Aceitar contagem",
  },
  RECONTAR: {
    titulo: "Pedir recontagem",
    corpo: "Os itens divergentes voltam para o coletor na próxima contagem, feita por outro operador (salvo se o mesmo operador puder recontar).",
    botao: "Pedir recontagem",
  },
  FECHAR: {
    titulo: "Fechar endereço pelo operador",
    corpo: "Fecha a contagem aberta com o que já foi lido. Produto com saldo que não foi lido conta como zero.",
    botao: "Fechar endereço",
  },
  FECHAR_ACEITAR: {
    titulo: "Fechar e aceitar",
    corpo: "Fecha a contagem e o que foi lido vira o saldo do endereço agora. Produto com saldo que não foi lido fica com zero.",
    botao: "Fechar e aceitar",
  },
  DESCARTAR: {
    titulo: "Descartar contagem aberta",
    corpo: "As leituras desta contagem são descartadas (ficam no histórico) e o endereço pode ser contado de novo.",
    botao: "Descartar contagem",
    destrutiva: true,
  },
  REABRIR: {
    titulo: "Reabrir endereço",
    corpo: "O endereço volta a ser contado do zero. O valor da nova contagem substitui o anterior e ajusta o estoque de novo.",
    botao: "Reabrir endereço",
    destrutiva: true,
  },
};

function ler<T>(data: unknown): RetornoApuracao<T> {
  const raw = (typeof data === "string" ? JSON.parse(data) : data) as Record<string, unknown> | null;
  return {
    sucesso: raw?.sucesso === true,
    codigo: String(raw?.codigo ?? (raw?.sucesso ? "OK" : "ERRO")),
    mensagem: String(raw?.mensagem ?? ""),
    dados: (raw?.dados as T | undefined) ?? undefined,
  };
}

async function chamar<T>(nome: string, args: Record<string, unknown>): Promise<RetornoApuracao<T>> {
  const { data, error } = await supabase.rpc(nome as never, args as never);
  if (error) throw error;
  return ler<T>(data);
}

export async function fetchApuracao(inventarioId: string, f: FiltroApuracao): Promise<Apuracao> {
  const r = await chamar<Apuracao>("rpc_inventario_apuracao", {
    p_inventario_id: inventarioId,
    p_situacao: f.situacao || null,
    p_busca: f.busca?.trim() || null,
    p_limite: TAMANHO_PAGINA_APURACAO,
    p_offset: (f.pagina - 1) * TAMANHO_PAGINA_APURACAO,
  });
  if (!r.sucesso || !r.dados) throw Object.assign(new Error(r.mensagem || "Não foi possível carregar a apuração."), { codigo: r.codigo });
  return r.dados;
}

export async function fetchDetalheEndereco(inventarioId: string, enderecoId: string): Promise<DetalheEndereco> {
  const r = await chamar<DetalheEndereco>("rpc_inventario_apuracao_endereco", { p_inventario_id: inventarioId, p_endereco_id: enderecoId });
  if (!r.sucesso || !r.dados) throw Object.assign(new Error(r.mensagem || "Não foi possível carregar o endereço."), { codigo: r.codigo });
  return { ...r.dados, produtos: (r.dados.produtos ?? []).map(normalizarProduto) };
}

/** ACEITAR / RECONTAR (lista de endereços ou todos os que estão com o supervisor) e ações do endereço. */
export function executarAcaoEndereco(inventarioId: string, acao: AcaoEndereco, motivo: string, enderecoIds: string[] | null) {
  if (acao === "ACEITAR" || acao === "RECONTAR") {
    return chamar("rpc_inventario_apuracao_decidir", {
      p_inventario_id: inventarioId, p_acao: acao, p_motivo: motivo.trim(), p_endereco_ids: enderecoIds,
    });
  }
  return chamar("rpc_inventario_endereco_supervisor", {
    p_inventario_id: inventarioId, p_endereco_id: enderecoIds?.[0], p_acao: acao, p_motivo: motivo.trim(),
  });
}

/** Endereço conferido pelo supervisor antes de abrir (rpc_inventario_endereco_supervisor_abrir, p_abrir = false). */
export interface ConferenciaEndereco {
  endereco: { id: string; codigo: number; descricao: string | null; rotulo: string };
  situacao: SituacaoEndereco | "NAO_CONTADO";
  operador_aberto: string | null;
  aberto_por_mim: boolean;
  saldo_produtos: number;
  saldo_quantidade: number;
  rodada_id?: string;
  rodada?: number;
}

/** Só dígitos: o código do endereço é numérico (endereco.codigo_endereco). */
export function lerCodigoEndereco(texto: string): number | null {
  const limpo = texto.trim();
  if (!/^\d{1,15}$/.test(limpo)) return null;
  return Number(limpo);
}

export function conferirEnderecoSupervisor(inventarioId: string, codigo: number) {
  return chamar<ConferenciaEndereco>("rpc_inventario_endereco_supervisor_abrir", {
    p_inventario_id: inventarioId, p_endereco_codigo: codigo, p_abrir: false,
  });
}

export function abrirEnderecoSupervisor(inventarioId: string, codigo: number) {
  return chamar<ConferenciaEndereco>("rpc_inventario_endereco_supervisor_abrir", {
    p_inventario_id: inventarioId, p_endereco_codigo: codigo, p_abrir: true,
  });
}

/** Fechar a própria contagem: "só fechar" não pede motivo; "fechar e aceitar" pede. */
export function fecharMinhaContagem(inventarioId: string, enderecoId: string, aceitar: boolean, motivo: string) {
  return chamar<{ situacao: SituacaoEndereco; itens_aceitos: number }>("rpc_inventario_endereco_supervisor", {
    p_inventario_id: inventarioId, p_endereco_id: enderecoId, p_acao: aceitar ? "FECHAR_ACEITAR" : "FECHAR",
    p_motivo: motivo.trim() || null,
  });
}

export function alterarMesmoOperador(inventarioId: string, permite: boolean, motivo: string) {
  return chamar("rpc_inventario_config_recontagem", { p_inventario_id: inventarioId, p_permite: permite, p_motivo: motivo.trim() });
}

export function encerrarContagem(inventarioId: string, motivo?: string) {
  return chamar("rpc_inventario_encerrar_contagem", { p_inventario_id: inventarioId, p_motivo: motivo?.trim() || null });
}

export function resolverItem(tarefaId: string, quantidade: number, motivo: string) {
  return chamar("rpc_inventario_resolver_divergencia", { p_tarefa_id: tarefaId, p_quantidade: quantidade, p_motivo: motivo.trim() });
}

/** "Tolerância 10% ou 1 un" · "Sem tolerância" · "—" (contagem única não usa). */
export function textoTolerancia(modalidade: ModalidadeApuracao | null | undefined, pct: number, un: number): string {
  if (modalidade === "UNICA") return "Contagem única não usa tolerância";
  const partes: string[] = [];
  if (pct > 0) partes.push(`${pct.toLocaleString("pt-BR")}%`);
  if (un > 0) partes.push(`${un.toLocaleString("pt-BR")} un`);
  return partes.length ? `Tolerância ${partes.join(" ou ")}` : "Sem tolerância";
}

export function rotuloEnderecoApuracao(e: { descricao: string | null; codigo: number | null }): string {
  return (e.descricao && e.descricao.trim()) || (e.codigo != null ? String(e.codigo) : "—");
}

/** Permissões: ler = Inventário · Ver; agir = Supervisão (ou Alterar, se o tenant não tem o módulo). */
export function podeSupervisionar(can: (m: string, a: string) => boolean): boolean {
  return can("web.atividades.inventario.supervisao", "EXECUTE") || can("web.atividades.inventario", "UPDATE");
}
export function podeEncerrarContagem(can: (m: string, a: string) => boolean): boolean {
  return can("web.atividades.inventario.encerrar_contagem", "EXECUTE") || can("web.atividades.inventario", "UPDATE");
}
