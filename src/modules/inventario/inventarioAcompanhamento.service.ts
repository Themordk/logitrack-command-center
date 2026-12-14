/**
 * Tela de acompanhamento do inventário (plano UI/UX aprovado em 07/12/2026).
 *
 * A parte de cima da tela vem de uma chamada só, rpc_inventario_acompanhamento: progresso,
 * fila "Precisa de você" (diferenças com valor em R$), quem está no coletor, o que falta para
 * finalizar, resultado e ERP. Tudo é decidido no banco; aqui só ficam rótulos, textos e formatos.
 * A lista completa de endereços continua em rpc_inventario_apuracao (inventarioApuracao.service).
 */
import { supabase } from "@/integrations/supabase/client";
import type { Tone } from "@/components/ds/tones";
import type { EscopoInventario } from "./inventarioEndereco.service";
import type { ModalidadeApuracao } from "./inventarioApuracao.service";
import { textoMudanca, type MotivoDiferenca, type MudancaControle, type TipoControle } from "./inventarioControle";

export type OrdemFila = "VALOR" | "RUA";

/** Um produto do endereço na fila (o banco já soma as linhas de lote/validade e diz o motivo). */
export interface ItemDiferenca {
  sku: string;
  descricao: string | null;
  saldo_sistema: number;
  contado: number;
  diferenca: number;
  valor: number;
  tipo_controle?: TipoControle | null;
  motivos?: MotivoDiferenca[];
  mudancas?: MudancaControle[];
}

export interface EnderecoDecisao {
  endereco_id: string;
  rotulo: string;
  rodada_atual: number;
  ultimo_operador: string | null;
  itens: number;
  valor: number;
  pode_recontar: boolean;
  itens_lista: ItemDiferenca[];
}

export interface EnderecoNoColetor {
  endereco_id: string;
  rotulo: string;
  operador: string | null;
  aberto_por_mim: boolean;
  aberto_em: string;
  rodada: number;
  leituras: number;
}

export interface ProgressoInventario {
  esperados: number;
  concluidos: number;
  em_contagem: number;
  para_recontar: number;
  com_diferenca: number;
  falta_contar: number;
  pct_concluido: number;
}

export interface ParaFinalizar {
  diferencas_enderecos: number;
  diferencas_itens: number;
  esperando_recontagem_enderecos: number;
  esperando_recontagem_itens: number;
  abertos_no_coletor: number;
  saldo_sem_contar_enderecos: number;
  saldo_sem_contar_skus: number;
  pede_motivo: boolean;
  pode_finalizar: boolean;
}

export interface ResultadoInventario {
  itens_contados: number;
  itens_com_ajuste: number;
  unidades_sobra: number;
  unidades_falta: number;
  valor_sobra: number;
  valor_falta: number;
  acuracidade: number | null;
}

export interface CabecalhoInventario {
  id: string;
  numero: number;
  descricao: string | null;
  status: string;
  tipo_inventario: string;
  tipo_execucao: string;
  escopo: EscopoInventario | null;
  armazem: string | null;
  modalidade_apuracao: ModalidadeApuracao;
  tolerancia_pct: number;
  tolerancia_unidades: number;
  permite_mesmo_operador_recontagem: boolean;
  criado_em: string;
  criado_por: string | null;
  iniciado_em: string | null;
  contagem_encerrada_em: string | null;
  contagem_encerrada_por: string | null;
  observacao: string | null;
}

export interface EstadoInventario {
  recebendo_contagem: boolean;
  em_contagem: boolean;
  em_apuracao: boolean;
  aberto: boolean;
  finalizado: boolean;
}

export interface Acompanhamento {
  inventario: CabecalhoInventario;
  progresso: ProgressoInventario;
  fila: { ordem: OrdemFila; total: number; itens: number; enderecos: EnderecoDecisao[] };
  coletor: EnderecoNoColetor[];
  para_finalizar: ParaFinalizar;
  resultado: ResultadoInventario | null;
  erp: { elegivel: boolean; status: string | null; mensagem: string | null; atualizado_em: string | null } | null;
  estado: EstadoInventario;
  gerado_em: string;
}

export const acompanhamentoKeys = {
  todos: ["inventario-acompanhamento"] as const,
  detalhe: (inventarioId: string, ordem: OrdemFila) => ["inventario-acompanhamento", inventarioId, ordem] as const,
};

const num = (v: unknown) => Number(v ?? 0);

export async function fetchAcompanhamento(inventarioId: string, ordem: OrdemFila): Promise<Acompanhamento> {
  const { data, error } = await supabase.rpc("rpc_inventario_acompanhamento", { p_inventario_id: inventarioId, p_ordem: ordem });
  if (error) throw error;
  const r = (data ?? {}) as { sucesso?: boolean; codigo?: string; mensagem?: string; dados?: Acompanhamento };
  if (!r.sucesso || !r.dados) {
    throw Object.assign(new Error(r.mensagem || "Não foi possível carregar o inventário."), { codigo: r.codigo });
  }
  const d = r.dados;
  return {
    ...d,
    fila: {
      ...d.fila,
      enderecos: (d.fila?.enderecos ?? []).map((e) => ({
        ...e,
        valor: num(e.valor),
        itens_lista: (e.itens_lista ?? []).map((i) => ({
          ...i, saldo_sistema: num(i.saldo_sistema), contado: num(i.contado), diferenca: num(i.diferenca), valor: num(i.valor),
        })),
      })),
    },
    coletor: d.coletor ?? [],
  };
}

// ---------------------------------------------------------------- fase e ação principal

export type Fase = "CONTAGEM" | "APURACAO" | "FINALIZADO" | "OUTRO";

export function faseDoInventario(e: EstadoInventario | undefined): Fase {
  if (!e) return "OUTRO";
  if (e.em_contagem) return "CONTAGEM";
  if (e.em_apuracao) return "APURACAO";
  if (e.finalizado) return "FINALIZADO";
  return "OUTRO";
}

export type AcaoPrincipal = "ENCERRAR" | "FINALIZAR" | "ENVIAR_ERP" | null;

/**
 * Inventário livre: conta só o que o operador ler, em qualquer endereço. Não tem lista
 * de endereços (sem "falta contar") e finaliza direto da contagem (o banco libera em
 * rpc_inventario_acompanhamento.para_finalizar e em rpc_inventario_alterar_status).
 */
export function ehInventarioLivre(d: { inventario?: { tipo_inventario?: string } } | undefined): boolean {
  return d?.inventario?.tipo_inventario === "LIVRE";
}

/** A única ação principal da fase. A permissão do perfil é conferida fora (can) e de novo no banco. */
export function acaoPrincipal(
  d: Acompanhamento | undefined,
  pode: { encerrar: boolean; finalizar: boolean; erp: boolean },
): AcaoPrincipal {
  const fase = faseDoInventario(d?.estado);
  if (fase === "CONTAGEM" && ehInventarioLivre(d) && pode.finalizar) return "FINALIZAR";
  if (fase === "CONTAGEM" && pode.encerrar) return "ENCERRAR";
  if (fase === "APURACAO" && pode.finalizar) return "FINALIZAR";
  if (fase === "FINALIZADO" && pode.erp && d?.erp?.elegivel && (d.erp.status === "nao_enviado" || d.erp.status === "erro")) return "ENVIAR_ERP";
  return null;
}

export const ROTULO_ACAO_PRINCIPAL: Record<Exclude<AcaoPrincipal, null>, string> = {
  ENCERRAR: "Encerrar contagem",
  FINALIZAR: "Finalizar",
  ENVIAR_ERP: "Enviar ao ERP",
};

/** Por que "Finalizar" está desativado (o banco recusa nos mesmos casos). */
export function motivoNaoFinaliza(p: ParaFinalizar | undefined): string | null {
  if (!p || p.pode_finalizar) return null;
  if (p.diferencas_enderecos > 0) return "Decida as diferenças para liberar.";
  if (p.esperando_recontagem_enderecos > 0) return "Há endereços esperando recontagem.";
  if (p.abertos_no_coletor > 0) return "Feche ou descarte os endereços abertos no coletor.";
  return "O inventário não pode ser finalizado agora.";
}

// ---------------------------------------------------------------- progresso

export type ParteProgresso = "concluidos" | "em_contagem" | "para_recontar" | "com_diferenca" | "falta_contar";

/** Partes da barra de progresso, na ordem, com o filtro da lista que cada uma abre. */
export const PARTES_PROGRESSO: { chave: ParteProgresso; rotulo: string; tom: Tone; situacao: string }[] = [
  { chave: "concluidos", rotulo: "Concluídos", tom: "success", situacao: "CONCLUIDO" },
  { chave: "em_contagem", rotulo: "Em contagem", tom: "info", situacao: "ABERTO" },
  { chave: "para_recontar", rotulo: "Para recontar", tom: "warning", situacao: "AGUARDANDO_RECONTAGEM" },
  { chave: "com_diferenca", rotulo: "Com diferença", tom: "danger", situacao: "EM_APURACAO" },
  { chave: "falta_contar", rotulo: "Falta contar", tom: "neutral", situacao: "FALTA_CONTAR" },
];

/** Partes que a tela mostra: o livre não tem lista, então não tem "falta contar". */
export function partesProgresso(livre = false) {
  return livre ? PARTES_PROGRESSO.filter((p) => p.chave !== "falta_contar") : PARTES_PROGRESSO;
}

/** Largura de cada parte da barra (0–100), só das partes com valor. */
export function larguraPartes(p: ProgressoInventario): { chave: ParteProgresso; pct: number }[] {
  const total = PARTES_PROGRESSO.reduce((s, x) => s + num(p[x.chave]), 0);
  if (total <= 0) return [];
  return PARTES_PROGRESSO.filter((x) => num(p[x.chave]) > 0).map((x) => ({ chave: x.chave, pct: (100 * num(p[x.chave])) / total }));
}

export function textoProgresso(p: ProgressoInventario, livre = false): string {
  if (livre) {
    const contados = p.concluidos + p.com_diferenca + p.para_recontar;
    const abertos = p.em_contagem > 0 ? ` · ${fmtInt(p.em_contagem)} em contagem` : "";
    return contados || p.em_contagem
      ? `${fmtInt(contados)} ${contados === 1 ? "endereço contado" : "endereços contados"}${abertos}`
      : "Nenhum endereço contado ainda";
  }
  if (!p.esperados) return "Nenhum endereço com saldo no escopo";
  return `${fmtInt(p.concluidos)} de ${fmtInt(p.esperados)} endereços concluídos · ${fmtPct(p.pct_concluido)}`;
}

// ---------------------------------------------------------------- formatos

export const fmtInt = (v: number) => Number(v ?? 0).toLocaleString("pt-BR");
export const fmtQtd = (v: number) => Number(v ?? 0).toLocaleString("pt-BR", { maximumFractionDigits: 3 });
export const fmtPct = (v: number) => `${Number(v ?? 0).toLocaleString("pt-BR", { maximumFractionDigits: 1 })}%`;

export function fmtDif(v: number): string {
  if (v > 0) return `+${fmtQtd(v)}`;
  if (v < 0) return `−${fmtQtd(Math.abs(v))}`;
  return "0";
}

export function fmtMoeda(v: number): string {
  const abs = Math.abs(Number(v ?? 0)).toLocaleString("pt-BR", { style: "currency", currency: "BRL" });
  return v < 0 ? `−${abs}` : v > 0 ? `+${abs}` : abs;
}

/** "há 6 min" a partir da hora do servidor (gerado_em), para não depender do relógio do aparelho. */
export function haQuantoTempo(desde: string, agora: string): string {
  const min = Math.max(0, Math.floor((Date.parse(agora) - Date.parse(desde)) / 60000));
  if (min < 1) return "agora";
  if (min < 60) return `há ${min} min`;
  const h = Math.floor(min / 60);
  return `há ${h} h${min % 60 ? ` ${min % 60} min` : ""}`;
}

/**
 * "4800094 Parafuso · sistema 40 · contado 34 · −6"
 * "101111 Parabrisa · mesma quantidade (1.000) · validade 01/01/2027 → 01/05/2027"
 */
export function linhaItem(i: ItemDiferenca): string {
  const nome = `${i.sku} ${i.descricao ?? ""}`.trim();
  const mud = (i.mudancas ?? []).map(textoMudanca);
  const soControle = mud.length > 0 && !(i.motivos ?? []).includes("QUANTIDADE");
  const base = soControle
    ? `mesma quantidade (${fmtQtd(i.contado)})`
    : `sistema ${fmtQtd(i.saldo_sistema)} · contado ${fmtQtd(i.contado)} · ${fmtDif(i.diferenca)}`;
  return [nome, base, ...mud].join(" · ");
}

export function linhaDecisao(e: EnderecoDecisao): string {
  const partes = [];
  if (e.valor !== 0) partes.push(fmtMoeda(e.valor));
  partes.push(`${e.rodada_atual}ª contagem`);
  if (e.ultimo_operador) partes.push(e.ultimo_operador);
  return partes.join(" · ");
}

export function linhaColetor(c: EnderecoNoColetor, agora: string): string {
  const quem = c.aberto_por_mim ? "Com você" : c.operador ?? "Operador";
  return `${quem} · ${haQuantoTempo(c.aberto_em, agora)} · ${fmtInt(c.leituras)} ${c.leituras === 1 ? "leitura" : "leituras"}`;
}

/** Linhas do bloco "Para finalizar": o que impede, o que pede motivo e o que está resolvido. */
export function itensParaFinalizar(p: ParaFinalizar): { chave: string; rotulo: string; valor: number; texto: string; tom: Tone }[] {
  return [
    {
      chave: "diferencas", rotulo: "Diferenças para decidir", valor: p.diferencas_enderecos,
      texto: p.diferencas_enderecos > 0 ? "Impede finalizar" : "Nada para decidir", tom: p.diferencas_enderecos > 0 ? "danger" : "neutral",
    },
    {
      chave: "recontagem", rotulo: "Esperando recontagem", valor: p.esperando_recontagem_enderecos,
      texto: p.esperando_recontagem_enderecos > 0 ? "Impede finalizar" : "Nada esperando", tom: p.esperando_recontagem_enderecos > 0 ? "danger" : "neutral",
    },
    {
      chave: "coletor", rotulo: "Abertos no coletor", valor: p.abertos_no_coletor,
      texto: p.abertos_no_coletor > 0 ? "Impede finalizar" : "Nada a fechar", tom: p.abertos_no_coletor > 0 ? "danger" : "neutral",
    },
    {
      chave: "saldo", rotulo: "Saldo sem contar", valor: p.saldo_sem_contar_enderecos,
      texto: p.saldo_sem_contar_enderecos > 0 ? "Pede motivo ao finalizar" : "Todo o saldo foi contado", tom: p.saldo_sem_contar_enderecos > 0 ? "warning" : "neutral",
    },
  ];
}
