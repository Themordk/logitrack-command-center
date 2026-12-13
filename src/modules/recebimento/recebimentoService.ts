/**
 * Recebimento no coletor: chamadas ao banco (Plano · RPCs do recebimento no coletor, 09/12/2026).
 * O banco decide status, volumes e permissão; a tela só mostra o que volta daqui.
 * Erros com código ({ codigo, mensagem }) seguem para o errorMapper.
 */
import { supabase } from "@/integrations/supabase/client";

type ChamadaRpc = (fn: string, args: Record<string, unknown>) => Promise<{ data: unknown; error: unknown }>;
/** RPCs ainda sem tipo gerado: chama sem `any`. */
const rpc: ChamadaRpc = (fn, args) => (supabase.rpc as unknown as ChamadaRpc).call(supabase, fn, args);

interface RespostaRpc<T> {
  sucesso: boolean;
  codigo: string;
  mensagem?: string;
  dados?: T;
}

/** Erro de negócio no formato que o errorMapper reconhece. */
export class ErroRecebimento extends Error {
  codigo: string;
  mensagem: string;
  constructor(codigo: string, mensagem: string) {
    super(mensagem);
    this.codigo = codigo;
    this.mensagem = mensagem;
  }
}

async function chamar<T>(fn: string, args: Record<string, unknown>, falha: string): Promise<RespostaRpc<T>> {
  const { data, error } = await rpc(fn, args);
  if (error) throw error;
  const r = (typeof data === "string" ? JSON.parse(data) : data) as RespostaRpc<T> | null;
  if (!r) throw new ErroRecebimento("ERRO", falha);
  if (!r.sucesso) throw new ErroRecebimento(r.codigo || "ERRO", r.mensagem || falha);
  return r;
}

/* ───────────── Iniciar ───────────── */

export interface TarefaConferencia {
  id: string;
  ordem_tarefa: number;
  sku: string;
  descricao: string;
  fator_caixa: number | null;
  quantidade_requerida: number;
  conferido: number;
  status: string;
}

export interface InicioConferencia {
  movimentoId: string;
  numero: number;
  armazemId: string | null;
  tarefas: TarefaConferencia[];
  documentos: string[];
  precisaConfirmarVolume: boolean;
}

/** Marca o início (só na 1ª vez), atribui as tarefas e diz se falta confirmar volumes. */
export async function iniciarConferencia(movimentoId: string): Promise<InicioConferencia> {
  const r = await chamar<{
    movimento_id: string;
    numero: number;
    armazem_id: string | null;
    tarefas: TarefaConferencia[] | null;
    documentos: string[] | null;
    precisa_confirmar_volume: boolean;
  }>("rpc_coletor_recebimento_iniciar", { p_movimento_entrada_id: movimentoId }, "Não foi possível iniciar a conferência. Tente de novo.");
  const d = r.dados!;
  return {
    movimentoId: d.movimento_id,
    numero: Number(d.numero),
    armazemId: d.armazem_id ?? null,
    tarefas: d.tarefas ?? [],
    documentos: d.documentos ?? [],
    precisaConfirmarVolume: !!d.precisa_confirmar_volume,
  };
}

/* ───────────── Volumes ───────────── */

export type ResultadoVolumes =
  | { situacao: "conferidos"; mensagem: string }
  | { situacao: "ja_confirmados"; mensagem: string }
  /** Contagem cega: o coletor recebe só o que o operador informou, nunca o esperado da NF. */
  | { situacao: "divergentes"; mensagem: string; contados: number };

/** Grava e compara os volumes no banco. Volumes diferentes da NF param o movimento para o supervisor. */
export async function confirmarVolumes(movimentoId: string, volumes: number, idOperacao: string): Promise<ResultadoVolumes> {
  const r = await chamar<{ contados: number }>(
    "rpc_coletor_recebimento_confirmar_volumes",
    { p_movimento_entrada_id: movimentoId, p_volumes: volumes, p_id_operacao: idOperacao },
    "Não foi possível gravar os volumes. Tente de novo.",
  );
  const mensagem = r.mensagem ?? "";
  if (r.codigo === "VOLUMES_DIVERGENTES") {
    return { situacao: "divergentes", mensagem, contados: Number(r.dados?.contados ?? volumes) };
  }
  if (r.codigo === "VOLUMES_JA_CONFIRMADOS") return { situacao: "ja_confirmados", mensagem };
  return { situacao: "conferidos", mensagem };
}

/* ───────────── Resumo ───────────── */

export interface ItemConferido {
  tarefa_execucao_id: string;
  tarefa_id: string;
  /** Tarefa já concluída (não aceita cancelar a leitura). DIVERGENTE não chega ao coletor: conferência cega. */
  tarefa_concluida: boolean;
  produto_id: string;
  sku: string;
  descricao: string;
  operador: string | null;
  codigo_hu: string | null;
  quantidade_executada: number;
  /** produto.fator_caixa: o coletor mostra caixas + unidades (padrão de 11/12/2026). */
  fator_caixa?: number | null;
  concluido_em: string | null;
  lote: string | null;
  status: string;
}

export interface ProdutoResumo {
  produto_id: string;
  sku: string;
  descricao: string;
  quantidade: number;
  fator_caixa?: number | null;
  lotes: string[];
  operadores: string[];
}

export interface GrupoResumo {
  codigo_hu: string | null;
  produtos: ProdutoResumo[];
}

export interface ResumoConferencia {
  numero: number;
  itens: ItemConferido[];
  grupos: GrupoResumo[];
  /** divergentes = quantos produtos do movimento ficaram diferentes da NF (só o número: conferência cega). */
  totais: { produtos: number; unidades: number; hus: number; divergentes: number };
  /** HUs Abertas do recebimento que a finalização vai encerrar: com itens = fechadas, vazias = descartadas. */
  husAbertas: { comItens: number; vazias: number };
  /** Se o operador pode liberar a armazenagem pelo coletor (decidido só no banco) e, se não, por quê. */
  liberarArmazenagem: LiberacaoArmazenagem;
  /** O operador tem a armazenagem do coletor (para oferecer "Armazenar agora"). */
  podeArmazenar: boolean;
}

export interface LiberacaoArmazenagem {
  pode: boolean;
  /** OK ou LIBERAR_* (SEM_PERMISSAO, COM_DIVERGENCIA, VOLUMES_DIVERGENTES, JA_LIBERADO, AUTOMATICA, STATUS_INVALIDO). */
  codigo: string;
  mensagem: string | null;
}

/** Itens conferidos, grupos por HU (Sem HU por último) e totais. Nunca traz esperado nem quais itens divergiram. */
export async function buscarResumoConferencia(movimentoId: string): Promise<ResumoConferencia> {
  const r = await chamar<Omit<ResumoConferencia, "husAbertas" | "liberarArmazenagem" | "podeArmazenar"> & {
    hus_abertas?: { com_itens?: number; vazias?: number };
    liberar_armazenagem?: { pode?: boolean; codigo?: string; mensagem?: string | null };
    pode_armazenar?: boolean;
  }>(
    "rpc_coletor_recebimento_resumo",
    { p_movimento_entrada_id: movimentoId },
    "Não foi possível carregar o resumo. Atualize a tela.",
  );
  const d = r.dados!;
  return {
    numero: Number(d.numero),
    itens: (d.itens ?? []).map((i) => ({ ...i, quantidade_executada: Number(i.quantidade_executada ?? 0) })),
    grupos: (d.grupos ?? []).map((g) => ({ ...g, produtos: g.produtos.map((p) => ({ ...p, quantidade: Number(p.quantidade ?? 0) })) })),
    totais: {
      produtos: Number(d.totais?.produtos ?? 0),
      unidades: Number(d.totais?.unidades ?? 0),
      hus: Number(d.totais?.hus ?? 0),
      divergentes: Number(d.totais?.divergentes ?? 0),
    },
    husAbertas: { comItens: Number(d.hus_abertas?.com_itens ?? 0), vazias: Number(d.hus_abertas?.vazias ?? 0) },
    // Sem o campo (banco antigo), o botão não aparece
    liberarArmazenagem: {
      pode: d.liberar_armazenagem?.pode === true,
      codigo: d.liberar_armazenagem?.codigo ?? "LIBERAR_STATUS_INVALIDO",
      mensagem: d.liberar_armazenagem?.mensagem ?? null,
    },
    podeArmazenar: d.pode_armazenar === true,
  };
}

/* ───────────── Liberar armazenagem ───────────── */

export interface ResultadoLiberacao {
  mensagem: string;
  statusMovimento: string;
  tarefasCriadas: number;
  podeArmazenar: boolean;
}

/**
 * Libera a armazenagem do movimento conferido sem diferença. O banco refaz a regra no toque e chama a mesma
 * liberação da web; repetir o mesmo idOperacao devolve a mesma resposta (toque duplo ou sinal ruim).
 */
export async function liberarArmazenagem(movimentoId: string, idOperacao: string): Promise<ResultadoLiberacao> {
  const r = await chamar<{ status_movimento?: string; tarefas_criadas?: number; pode_armazenar?: boolean }>(
    "rpc_coletor_recebimento_liberar_armazenagem",
    { p_movimento_entrada_id: movimentoId, p_id_operacao: idOperacao },
    "Não foi possível liberar a armazenagem. Tente de novo.",
  );
  return {
    mensagem: r.mensagem ?? "Armazenagem liberada.",
    statusMovimento: r.dados?.status_movimento ?? "",
    tarefasCriadas: Number(r.dados?.tarefas_criadas ?? 0),
    podeArmazenar: r.dados?.pode_armazenar === true,
  };
}
