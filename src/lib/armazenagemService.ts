import { supabase } from "@/integrations/supabase/client";
import type { EanEmbalagemDestino, DocumentoTarefaArmazenagem, DestinoArmazenagem, DestinoRecomendado } from "@/types/armazenagem";
import type { DashboardCancelamento, RespostaArmazenagemCancelamento } from "@/types/armazenagemCancelamento";

export function lerPulmaoHabilitado(armazemId: string | null): boolean {
  try {
    return !armazemId || localStorage.getItem(`coletor_armazem_tem_pulmao_${armazemId}`) !== "N";
  } catch {
    return true;
  }
}

export function guardarPulmaoHabilitado(armazemId: string | null, habilitado: boolean): void {
  try {
    if (armazemId) localStorage.setItem(`coletor_armazem_tem_pulmao_${armazemId}`, habilitado ? "S" : "N");
  } catch { /* O destino online continua disponível mesmo sem armazenamento local. */ }
}

export function preSelecionarDestino(destino: DestinoRecomendado, pulmaoHabilitado: boolean): "PICKING" | "PULMAO" | null {
  if (destino === "SEM_DESTINO") return null;
  if (destino === "PICKING" || destino === "DIVIDIR" || destino === "OUTRO_PICKING" || (destino === "SEM_PICKING" && !pulmaoHabilitado)) return "PICKING";
  return "PULMAO";
}

/**
 * Quantidade que a execução já propõe. `outroEndereco` = o operador vai para um endereço de picking
 * que não é o recomendado (vários pickings): propõe a parte que o banco destinou a outro picking.
 */
export function quantidadeSugerida(destino: DestinoArmazenagem | null, escolha: "PICKING" | "PULMAO", restante: number, outroEndereco = false): number {
  const rec = destino?.recomendacao;
  if (escolha === "PICKING" && outroEndereco && (rec?.quantidade_outro_picking ?? 0) > 0) return rec!.quantidade_outro_picking!;
  const sobra = (rec?.quantidade_sem_destino ?? 0) + (rec?.quantidade_outro_picking ?? 0);
  return escolha === "PICKING" && rec && (rec.destino === "DIVIDIR" || (rec.destino === "PICKING" && sobra > 0))
    ? rec.quantidade_picking
    : (destino?.quantidade ?? restante);
}

/* ── Vários pickings: armazenar em outro endereço de picking do produto ── */

/** Sessão: produto aceita outro endereço de picking (vem de rpc_coletor_armazenagem_destino). */
export const CHAVE_PERMITE_OUTRO_PICKING = "coletor_armazenagem_permite_outro_picking";

/** O produto aceita outro endereço de picking? (decidido pelo banco: usa_picking e varios_pickings) */
export const permiteOutroPicking = (destino: DestinoArmazenagem | null | undefined): boolean =>
  !!destino?.produto.permite_outro_picking;

/**
 * Picking que a tela 2 já deixa escolhido: o recomendado; sem recomendação, o primeiro mapeado.
 * Em OUTRO_PICKING nenhum fica escolhido: o operador bipa o endereço novo na execução.
 */
export function pickingInicial(destino: DestinoArmazenagem | null | undefined): string | null {
  if (!destino) return null;
  if (destino.recomendacao.endereco_id) return destino.recomendacao.endereco_id;
  if (destino.recomendacao.destino === "OUTRO_PICKING") return null;
  return destino.pickings.find((p) => p.mapeado !== false)?.endereco_id ?? null;
}

export const TIPOS_PICKING = ["FRACIONADO", "MASTER", "PDV"] as const;
export type TipoPicking = (typeof TIPOS_PICKING)[number];
export const ROTULO_TIPO_PICKING: Record<TipoPicking, string> = { FRACIONADO: "Fracionado", MASTER: "Master", PDV: "PDV" };

/** Tipos aceitos no cadastro do picking novo (o banco manda tipos_disponiveis; sem a lista, todos). */
export function tiposPickingDisponiveis(tipos: string[] | null | undefined): TipoPicking[] {
  if (!tipos || tipos.length === 0) return [...TIPOS_PICKING];
  return TIPOS_PICKING.filter((t) => tipos.includes(t));
}

/**
 * Mesma regra do banco (PICKING_PARAMETROS_INVALIDOS): valores a partir de zero e, com máximo,
 * mínimo menor ou igual ao máximo. Devolve a mensagem para o operador ou null se estiver ok.
 */
export function validarMinMaxPicking(minimoTexto: string, maximoTexto: string): string | null {
  if (minimoTexto.trim() === "" || maximoTexto.trim() === "") return "Preencha estoque mínimo e máximo.";
  const minimo = Number(minimoTexto);
  const maximo = Number(maximoTexto);
  if (!Number.isFinite(minimo) || !Number.isFinite(maximo) || minimo < 0 || maximo < 0) return "Mínimo e máximo devem ser números a partir de zero.";
  if (maximo > 0 && minimo > maximo) return "O mínimo não pode ser maior que o máximo.";
  return null;
}

type RpcFn = (fn: string, args: Record<string, unknown>) => Promise<{ data: unknown; error: { message: string } | null }>;
const rpc = (supabase as unknown as { rpc: RpcFn }).rpc.bind(supabase);

export async function chamarRpcArmazenagem<T>(nome: string, parametros: Record<string, unknown>): Promise<T> {
  const { data, error } = await rpc(nome, parametros);
  if (error) throw error;
  return (typeof data === "string" ? JSON.parse(data) : data) as T;
}
export const buscarDashboardCancelamento = (tenantId: string, empresaId: string, armazemId: string | null) => chamarRpcArmazenagem<DashboardCancelamento>("rpc_coletor_armz_cancelamento_dashboard", { p_tenant_id: tenantId, p_empresa_id: empresaId, p_armazem_id: armazemId });
export const enderecoCancelamentoComTarefa = (tenantId: string, enderecoId: string) => chamarRpcArmazenagem<boolean>("fn_endereco_cancelamento_com_tarefa", { p_tenant_id: tenantId, p_endereco_id: enderecoId });
export const finalizarArmazenagemCancelamento = (parametros: Record<string, unknown>) => chamarRpcArmazenagem<RespostaArmazenagemCancelamento>("finalizar_armazenagem_cancelamento", parametros);

export async function buscarDestinoArmazenagem(params: {
  produtoId: string;
  tarefaId?: string | null;
  quantidade?: number | null;
}): Promise<DestinoArmazenagem> {
  const { data, error } = await rpc("rpc_coletor_armazenagem_destino", {
    p_tenant_id: localStorage.getItem("core_tenant_id"),
    p_empresa_id: localStorage.getItem("core_empresa_id"),
    p_armazem_id: localStorage.getItem("core_armazem_id"),
    p_produto_id: params.produtoId,
    p_tarefa_id: params.tarefaId ?? null,
    p_quantidade: params.quantidade ?? null,
  });
  if (error) throw new Error(error.message);
  const parsed = (typeof data === "string" ? JSON.parse(data) : data) as DestinoArmazenagem;
  if (!parsed || parsed.sucesso === false) {
    throw new Error(parsed?.mensagem || "Não foi possível calcular o destino.");
  }
  return parsed;
}

/* ───────────── Telas Conferir produto e Armazenar: leituras pelo banco (11/12/2026) ───────────── */

interface RespostaColetorArmz<T> { sucesso: boolean; codigo: string; mensagem?: string; dados?: T; }

/** Recusa de negócio das RPCs da armazenagem no formato que o errorMapper reconhece ({codigo, mensagem}). */
export class ErroArmazenagem extends Error {
  codigo: string;
  mensagem: string;
  constructor(codigo: string, mensagem: string) {
    super(mensagem);
    this.codigo = codigo;
    this.mensagem = mensagem;
  }
}

async function chamarColetorArmz<T>(nome: string, parametros: Record<string, unknown>, falha: string): Promise<RespostaColetorArmz<T>> {
  const r = await chamarRpcArmazenagem<RespostaColetorArmz<T> | null>(nome, parametros);
  if (!r) throw new ErroArmazenagem("ERRO", falha);
  if (!r.sucesso) throw new ErroArmazenagem(r.codigo || "ERRO", r.mensagem || falha);
  return r;
}

export interface EnderecoLidoArmazenagem { id: string; descricao: string; tipo: string; situacao: string; codigo: number; }

/**
 * Endereço lido na tela Armazenar (rpc_coletor_armz_ler_endereco): o banco recusa com código o que não serve
 * (não encontrado, outro armazém, bloqueado, endereço de cancelamento) e avisa TIPO_DIFERENTE.
 */
export async function lerEnderecoArmazenagem(p: {
  codigo: string; tarefaId: string; destinoTipo?: "PICKING" | "PULMAO" | null; origemCancelamentoId?: string | null;
}): Promise<{ endereco: EnderecoLidoArmazenagem; aviso: "TIPO_DIFERENTE" | null }> {
  const r = await chamarColetorArmz<{ endereco: EnderecoLidoArmazenagem; aviso: "TIPO_DIFERENTE" | null }>(
    "rpc_coletor_armz_ler_endereco",
    { p_codigo: p.codigo, p_tarefa_id: p.tarefaId, p_destino_tipo: p.destinoTipo ?? null, p_origem_cancelamento_id: p.origemCancelamentoId || null },
    "Não foi possível ler o endereço. Tente de novo.",
  );
  return { endereco: r.dados!.endereco, aviso: r.dados?.aviso ?? null };
}

export interface DocumentoCanceladoTarefa {
  cancelado: boolean;
  documentoEntradaId: string | null;
  numeroNf: string;
  motivo: string;
  origem: string;
}

/** Alguma NF do movimento da tarefa foi cancelada? (rpc_coletor_armz_documento_cancelado, olha todas as NFs) */
export async function documentoCanceladoNaTarefa(tarefaId: string): Promise<DocumentoCanceladoTarefa> {
  const r = await chamarColetorArmz<{ cancelado: boolean; documento_entrada_id: string | null; numero_nf: string | null; motivo: string | null; origem: string | null }>(
    "rpc_coletor_armz_documento_cancelado", { p_tarefa_id: tarefaId }, "Não foi possível conferir o documento.",
  );
  const d = r.dados;
  return {
    cancelado: d?.cancelado === true,
    documentoEntradaId: d?.documento_entrada_id ?? null,
    numeroNf: d?.numero_nf ?? "",
    motivo: d?.motivo ?? "Cancelamento solicitado",
    origem: d?.origem ?? "ERP",
  };
}

/** Registro da sugestão de destino depois de armazenar (não crítico; repetir a mesma operação não duplica). */
export async function registrarSugestaoArmazenagem(p: {
  tarefaId: string; enderecoEscolhidoId: string; enderecoRecomendadoId?: string | null; enderecoDestinoId?: string | null;
  motivo?: string | null; quantidade: number; lote?: string | null; idOperacao: string;
}): Promise<void> {
  await chamarColetorArmz<{ id: string | null }>("rpc_coletor_armz_registrar_sugestao", {
    p_tarefa_id: p.tarefaId,
    p_endereco_escolhido_id: p.enderecoEscolhidoId,
    p_endereco_recomendado_id: p.enderecoRecomendadoId || null,
    p_endereco_destino_id: p.enderecoDestinoId || null,
    p_motivo: p.motivo || null,
    p_quantidade: p.quantidade,
    p_lote: p.lote || null,
    p_id_operacao: p.idOperacao,
  }, "Não foi possível registrar a sugestão.");
}

/** NFs do movimento da tarefa escolhida, guardadas pela Conferir produto para a Armazenar vigiar o cancelamento. */
export const CHAVE_DOCUMENTOS_TAREFA = "coletor_armazenagem_documentos";

export function guardarDocumentosTarefa(docs: DocumentoTarefaArmazenagem[] | null | undefined): void {
  try { sessionStorage.setItem(CHAVE_DOCUMENTOS_TAREFA, JSON.stringify(docs ?? [])); } catch { /* sem storage: a checagem antes de armazenar continua */ }
}

export function lerDocumentosTarefa(): DocumentoTarefaArmazenagem[] {
  try {
    const v = JSON.parse(sessionStorage.getItem(CHAVE_DOCUMENTOS_TAREFA) || "[]");
    return Array.isArray(v) ? v : [];
  } catch {
    return [];
  }
}

/** EANs do destino no formato guardado no aparelho (chave ean_emb_produto_<produto>, como antes). */
export const eansParaConferencia = (eans: EanEmbalagemDestino[] | null | undefined): { ean: string; fator: number }[] =>
  (eans ?? []).map((e) => ({ ean: normalizarCodigoLido(e.ean), fator: Number(e.fator) || 1 }));

/* ───────────── Leitura de EAN na lista de itens da armazenagem ───────────── */

export interface EmbalagemEan { produto_id: string; fator: number; }
/** EAN normalizado → embalagens que o usam (mais de uma em caso de cadastro duplicado). */
export type EanMapArmazenagem = Record<string, EmbalagemEan[]>;

export const normalizarCodigoLido = (codigo: string): string => String(codigo ?? "").trim().toUpperCase();

/** Monta o mapa de EANs a partir das linhas de produto_embalagem, ignorando inativas e sem EAN. */
export function montarEanMap(
  linhas: { produto_id: string; ean: string | null; fator: number | null; ativo?: boolean | null }[],
): EanMapArmazenagem {
  const mapa: EanMapArmazenagem = {};
  for (const l of linhas || []) {
    const ean = normalizarCodigoLido(l.ean ?? "");
    if (!ean || !l.produto_id || l.ativo === false) continue;
    const lista = (mapa[ean] ||= []);
    if (!lista.some((e) => e.produto_id === l.produto_id)) {
      lista.push({ produto_id: l.produto_id, fator: Number(l.fator) > 0 ? Number(l.fator) : 1 });
    }
  }
  return mapa;
}

/** Embalagens de um produto no formato do cache `ean_emb_produto_${produto_id}` usado na conferência. */
export function embalagensDoProduto(mapa: EanMapArmazenagem, produtoId: string): { ean: string; fator: number }[] {
  const out: { ean: string; fator: number }[] = [];
  for (const [ean, lista] of Object.entries(mapa)) {
    const emb = lista.find((e) => e.produto_id === produtoId);
    if (emb) out.push({ ean, fator: emb.fator });
  }
  return out;
}

export type ResultadoLeituraArmazenagem =
  /** EAN de embalagem: confirma o produto. `fatorPorProduto` traz o fator do EAN lido. */
  | { tipo: "EAN"; codigo: string; tarefaIds: string[]; fatorPorProduto: Record<string, number> }
  /** HU: apenas localiza a tarefa; a conferência do EAN continua obrigatória. */
  | { tipo: "HU"; codigo: string; tarefaIds: string[] }
  /** EAN cadastrado em embalagem, mas sem tarefa pendente neste movimento. */
  | { tipo: "FORA_DO_MOVIMENTO"; codigo: string }
  | { tipo: "NAO_ENCONTRADO"; codigo: string };

/**
 * Identifica qual(is) tarefa(s) pendente(s) do movimento correspondem ao código lido.
 * Somente EAN de embalagem confirma o produto; SKU e referência não são aceitos.
 */
export function resolverLeituraArmazenagem(
  codigoBruto: string,
  itens: { tarefa_id: string; produto_id: string }[],
  eanMap: EanMapArmazenagem,
  huMap: Record<string, { codigo_hu: string }>,
): ResultadoLeituraArmazenagem {
  const codigo = normalizarCodigoLido(codigoBruto);
  if (!codigo) return { tipo: "NAO_ENCONTRADO", codigo };

  const tarefasPendentes = new Set(itens.map((i) => i.tarefa_id));
  const tarefasHu = Object.entries(huMap || {})
    .filter(([tid, hu]) => tarefasPendentes.has(tid) && normalizarCodigoLido(hu?.codigo_hu ?? "") === codigo)
    .map(([tid]) => tid);
  if (tarefasHu.length > 0) return { tipo: "HU", codigo, tarefaIds: tarefasHu };

  const embalagens = eanMap[codigo];
  if (!embalagens || embalagens.length === 0) return { tipo: "NAO_ENCONTRADO", codigo };

  const fatorPorProduto: Record<string, number> = {};
  for (const e of embalagens) fatorPorProduto[e.produto_id] = e.fator;
  const tarefaIds = itens.filter((i) => i.produto_id in fatorPorProduto).map((i) => i.tarefa_id);
  if (tarefaIds.length === 0) return { tipo: "FORA_DO_MOVIMENTO", codigo };
  return { tipo: "EAN", codigo, tarefaIds, fatorPorProduto };
}

/* ── Passagem da conferência de EAN da lista de itens para a tela /iniciar ── */

const CHAVE_EAN_CONFIRMADO = "coletor_armazenagem_ean_confirmado";

/** Registra que o EAN da tarefa já foi conferido na lista (vale só para essa tarefa). */
export function registrarEanConfirmado(tarefaId: string, codigo: string): void {
  try { sessionStorage.setItem(CHAVE_EAN_CONFIRMADO, JSON.stringify({ tarefa_id: tarefaId, codigo })); } catch { /* sem storage: a conferência volta a ser pedida */ }
}

/** Lê a conferência registrada; só é válida para a mesma tarefa. Não remove a chave. */
export function lerEanConfirmado(tarefaId: string | null | undefined): { codigo: string } | null {
  if (!tarefaId) return null;
  try {
    const raw = sessionStorage.getItem(CHAVE_EAN_CONFIRMADO);
    if (!raw) return null;
    const v = JSON.parse(raw) as { tarefa_id?: string; codigo?: string };
    return v?.tarefa_id === tarefaId && v.codigo ? { codigo: v.codigo } : null;
  } catch {
    return null;
  }
}

export function limparEanConfirmado(): void {
  try { sessionStorage.removeItem(CHAVE_EAN_CONFIRMADO); } catch { /* nada a limpar */ }
}
