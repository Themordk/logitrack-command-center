/**
 * Abastecimento de picking com HU.
 * Toda regra (origem sugerida, HU inteira × caixa, modo direto/staging/misto, reservas, mistura no picking,
 * permissão por etapa, devolução e juntar HU) vive nas RPCs rpc_abastecimento_* (web) e rpc_coletor_abast_* (coletor).
 * Este serviço só chama e tipa o retorno; a tela não lê abastecimento, abast_tarefa, estoque_geral nem hu direto.
 */
import { supabase } from "@/integrations/supabase/client";

export type TipoAbastecimento = "CORRETIVO" | "PREVENTIVO" | "REATIVO";
export type StatusAbastecimento = "GERADO" | "EM_EXECUCAO" | "FINALIZADO" | "CANCELADO";
export type EtapaAbastTarefa = "AGUARDANDO_DESCIDA" | "PRONTA" | "AGUARDANDO_DEVOLUCAO" | "CONCLUIDA" | "CANCELADA";
export type EtapaColetor = "DESCER" | "ABASTECER" | "DEVOLVER";
export type Caminho = "INTEIRA" | "NO_LUGAR" | "DESCER";
export type UnidadeAbast = "HU_INTEIRA" | "CAIXA" | "UNIDADE";
export type ModoAbast = "DIRETO" | "STAGING" | "MISTO";
export type Prioridade = "URGENTE" | "ALTA" | "NORMAL" | "BAIXA";
export type TamanhoHU = "P" | "M" | "G" | "GG" | "EG";

export class AbastRpcError extends Error {
  /** A mensagem do banco (endereço, HU, quantidade) vira o detalhe do erro no errorMapper. */
  mensagem: string;
  constructor(public codigo: string, message: string, public dados?: unknown) {
    super(message);
    this.name = "AbastRpcError";
    this.mensagem = message;
  }
}

type Retorno<D = unknown> = { sucesso: boolean; codigo?: string; mensagem?: string; dados: D };

async function chamar<D>(fn: string, args: Record<string, unknown>): Promise<Retorno<D>> {
  // eslint-disable-next-line @typescript-eslint/no-explicit-any -- RPCs novas ainda fora de types.ts
  const { data, error } = await (supabase.rpc as any).call(supabase, fn, args);
  if (error) throw error;
  const r = (typeof data === "string" ? JSON.parse(data) : data) as Retorno<D>;
  if (!r?.sucesso) throw new AbastRpcError(r?.codigo || "ERRO", r?.mensagem || "Não foi possível concluir o abastecimento.", r?.dados);
  return r;
}

/** Id de operação: repetir a mesma chamada (rede caiu, toque duplo) devolve a mesma resposta sem gravar de novo. */
export function novoIdOperacao(): string {
  return crypto.randomUUID();
}

// ───────────── Web ─────────────

export interface ItemSimulado {
  ordem: number;
  produto_id: string;
  sku: string;
  descricao: string;
  picking_endereco_id: string;
  picking: string;
  prioridade: Prioridade;
  saldo_picking: number;
  est_minimo: number | null;
  est_maximo: number | null;
  a_caminho: number;
  demanda: number;
  alvo: number;
  origem_endereco_id: string;
  origem: string;
  origem_nivel: number | null;
  hu_id: string | null;
  hu: string | null;
  lote: string | null;
  validade: string | null;
  quantidade: number;
  unidade: UnidadeAbast;
  fator: number;
  caixas: number | null;
  caminho: Caminho;
  exige_empilhadeira: boolean;
  modo_execucao: "DIRETO" | "STAGING";
  motivo: string | null;
}

export interface SemOrigem {
  produto_id: string;
  picking_endereco_id: string;
  sku: string;
  descricao?: string;
  picking: string;
  quantidade: number;
  motivo: string;
}

export interface ResumoSimulacao {
  pickings: number;
  tarefas: number;
  unidades: number;
  hu_inteira: number;
  com_empilhadeira: number;
  sem_origem: number;
}

export interface ConfigAbast {
  modo: ModoAbast;
  staging: string | null;
  prazo_staging_min: number;
}

export interface Simulacao {
  itens: ItemSimulado[];
  sem_origem: SemOrigem[];
  resumo: ResumoSimulacao;
  config: ConfigAbast;
}

/** Item de tarefa como o banco monta (_fn_abast_item_json). */
export interface ItemTarefa {
  tarefa_id: string;
  status: string;
  prioridade: Prioridade;
  produto_id: string;
  sku: string;
  descricao: string;
  picking_endereco_id: string;
  picking: string;
  origem_endereco_id: string;
  origem: string;
  atual_endereco_id: string;
  atual: string;
  hu_id: string | null;
  hu: string | null;
  quantidade: number;
  entregue: number;
  /** Peso variável ou METROS: aceita quantidade fracionada (decidido no banco). */
  aceita_fracao?: boolean;
  unidade: UnidadeAbast;
  fator: number;
  caixas: number | null;
  caminho: Caminho;
  modo_config: ModoAbast;
  modo_execucao: "DIRETO" | "STAGING";
  exige_empilhadeira: boolean;
  etapa: EtapaAbastTarefa;
  motivo: string | null;
  tarefa_descer_id: string | null;
  tarefa_devolver_id: string | null;
  staging_desde: string | null;
}

export interface Mudanca { picking_endereco_id: string; picking: string; simulado: number; gerado: number }

export interface ResultadoGerar {
  codigo: "ABASTECIMENTO_GERADO" | "ABASTECIMENTO_SEM_ORIGEM" | "NADA_A_ABASTECER" | string;
  mensagem: string;
  abastecimento_id: string | null;
  total_tarefas: number;
  itens: ItemTarefa[];
  sem_origem: SemOrigem[];
  mudancas: Mudanca[];
}

export interface LinhaFila {
  picking_endereco_id: string;
  produto_id: string;
  prioridade: Prioridade;
  saldo: number;
  minimo: number | null;
  maximo: number | null;
  a_caminho: number;
  alvo: number;
  demanda: number;
  com_origem: boolean;
  sem_origem: boolean;
  origens: number;
  hu_inteira: boolean;
  motivo_sem_origem: string | null;
  motivo: string | null;
  sku: string;
  descricao: string;
  picking: string;
}

export interface IndicadoresAbast {
  documentos_abertos: number;
  tarefas_abertas: number;
  aguardando_descida: number;
  prontas: number;
  aguardando_devolucao: number;
  hus_staging: number;
  hus_staging_atencao: number;
  hus_staging_atrasadas: number;
  pct_hu_inteira_7d: number | null;
  posicoes_liberadas_hoje: number;
  necessidades: number;
  hus_abertas_pulmao: number;
  modo: ModoAbast;
  staging: string | null;
  prazo_staging_min: number;
}

export interface DocumentoAbast {
  id: string;
  tipo: TipoAbastecimento;
  status: StatusAbastecimento;
  criado_em: string;
  criado_por: string | null;
  finalizado_em: string | null;
  observacao: string | null;
  total_itens: number;
  tarefas: number;
  concluidas: number;
  abertas: number;
  aguardando_devolucao: number;
}

export interface Painel { indicadores: IndicadoresAbast; total: number; documentos: DocumentoAbast[] }

export interface ExecucaoAbast {
  execucao_id: string;
  etapa: string;
  concluido_em: string | null;
  usuario: string | null;
  quantidade: number | null;
  sku: string | null;
  de: string | null;
  para: string | null;
  hu: string | null;
  sistema: boolean;
}

export interface SubTarefa { tarefa_id: string; status: string; responsavel: string | null }

export interface TarefaDetalhe extends ItemTarefa {
  responsavel: string | null;
  descer: SubTarefa | null;
  devolver: SubTarefa | null;
  execucoes: ExecucaoAbast[];
}

export interface TarefaAntiga {
  tarefa_id: string; status: string; sku: string; descricao: string; origem: string | null; picking: string | null;
  quantidade: number; executada: number | null;
}

export interface DetalheAbast {
  documento: {
    id: string; tipo: TipoAbastecimento; status: StatusAbastecimento; criado_em: string; criado_por: string | null;
    finalizado_em: string | null; observacao: string | null; armazem_id: string; armazem: string;
    total_tarefas: number; total_itens: number; origem_tarefa_id: string | null;
  };
  tarefas: TarefaDetalhe[];
  tarefas_antigas: TarefaAntiga[];
}

export interface ResultadoCancelar { codigo: string; mensagem: string; canceladas: number; aguardando_devolucao: number }

/** Resumo para o painel: o que a geração consegue atender, o que falta no pulmão e o que a regra do picking barra. */
export interface Necessidades {
  prontos: number;
  sem_saldo_pulmao: number;
  por_regra: { motivo: string; pickings: number }[];
}

export interface OperadorAbast { id: string; nome: string; descer_hu: boolean; abastecer: boolean; devolver_hu: boolean }

// ───────────── Coletor ─────────────

export interface ItemColetor extends ItemTarefa {
  etapa_coletor: EtapaColetor;
  /** Tarefa a passar nas ações do coletor (principal, descida ou devolução). */
  tarefa_acao_id: string;
  com_voce: boolean;
  com: string | null;
  disponivel: boolean;
  estava_em: string | null;
  sugere_direto: boolean | null;
  pode_escolher_modo: boolean;
  staging_atrasada: boolean;
  origem_rua: string | null;
  origem_predio: string | null;
  origem_nivel: number | null;
}

export interface PermissoesColetor { descer_hu: boolean; abastecer: boolean; devolver_hu: boolean }

export interface ListaColetor {
  itens: ItemColetor[];
  contagem: { descer: number; abastecer: number; devolver: number };
  permissoes: PermissoesColetor;
  config: ConfigAbast;
}

export interface ResultadoConferir {
  codigo: "HU_CONFIRMADA" | "ORIGEM_CONFIRMADA" | "HU_TROCADA" | string;
  mensagem: string;
  item: ItemTarefa & { etapa_coletor: EtapaColetor; tarefa_acao_id: string; hu_confirmada: boolean; precisa_hu?: boolean; staging?: string | null };
}

export interface ResultadoDescer {
  codigo: "HU_NO_STAGING" | "HU_COM_VOCE" | string;
  mensagem: string;
  item: ItemTarefa & { proximo: "ABASTECER" | null; tarefa_acao_id: string | null };
}

export interface ResultadoEntregar {
  mensagem: string;
  tarefa_id: string;
  entregue: number;
  planejado: number;
  falta: number;
  hu_encerrada: boolean;
  proximo: "DEVOLVER" | null;
  tarefa_devolver_id: string | null;
}

export interface EnderecoDevolver {
  endereco_id: string;
  endereco: string;
  codigo_endereco: number | null;
  livres: number | null;
  tamanho_max: string | null;
  mesmo_produto?: boolean;
}

export interface OpcoesDevolver extends ItemTarefa {
  tarefa_acao_id: string;
  tamanho_atual: TamanhoHU | null;
  tamanhos: TamanhoHU[];
  conteudo: { sku: string; descricao: string; quantidade: number; lote: string | null; validade: string | null }[];
  estava_em: (EnderecoDevolver & { aceito: boolean; mesmo_lugar: boolean; motivo?: string | null }) | null;
  sugestoes: EnderecoDevolver[];
  juntar_com: { hu_id: string; hu: string; endereco: string; quantidade: number }[];
}

export interface ResultadoDevolver {
  codigo: "HU_DEVOLVIDA" | "HU_JUNTADA" | string;
  mensagem: string;
  endereco: string;
  quantidade: number;
  destino_trocado: boolean;
  juntou: boolean;
}

const lista = <T>(v: unknown): T[] => (Array.isArray(v) ? (v as T[]) : []);

export const abastecimentoService = {
  async simular(p: { armazemId: string; tipo: "CORRETIVO" | "PREVENTIVO"; pickings?: string[] | null }): Promise<Simulacao> {
    const r = await chamar<Simulacao>("rpc_abastecimento_simular", {
      p_armazem_id: p.armazemId, p_tipo: p.tipo, p_pickings: p.pickings?.length ? p.pickings : null,
    });
    return { ...r.dados, itens: lista(r.dados?.itens), sem_origem: lista(r.dados?.sem_origem) };
  },

  async gerar(p: {
    armazemId: string; tipo: TipoAbastecimento; pickings?: string[] | null; idOperacao: string;
    atribuirA?: string | null; observacao?: string | null; esperado?: { picking_endereco_id: string; quantidade: number }[] | null;
    quantidadeMinima?: number | null;
  }): Promise<ResultadoGerar> {
    let r: Retorno<Partial<ResultadoGerar>>;
    try {
      r = await chamar<Partial<ResultadoGerar>>("rpc_abastecimento_gerar", {
        p_armazem_id: p.armazemId, p_tipo: p.tipo, p_pickings: p.pickings?.length ? p.pickings : null,
        p_id_operacao: p.idOperacao, p_atribuir_a: p.atribuirA || null, p_observacao: p.observacao?.trim() || null,
        p_esperado: p.esperado ?? null, p_quantidade_minima: p.quantidadeMinima ?? null,
      });
    } catch (e) {
      // Sem tarefa gerada não é erro de tela: o resultado traz a lista de pickings sem origem.
      if (e instanceof AbastRpcError && (e.codigo === "ABASTECIMENTO_SEM_ORIGEM" || e.codigo === "NADA_A_ABASTECER")) {
        r = { sucesso: false, codigo: e.codigo, mensagem: e.mensagem, dados: (e.dados ?? {}) as Partial<ResultadoGerar> };
      } else throw e;
    }
    const d = r.dados ?? {};
    return {
      codigo: r.codigo ?? "", mensagem: r.mensagem ?? "", abastecimento_id: d.abastecimento_id ?? null,
      total_tarefas: Number(d.total_tarefas ?? 0), itens: lista(d.itens), sem_origem: lista(d.sem_origem), mudancas: lista(d.mudancas),
    };
  },

  async fila(p: { armazemId: string; tipo?: "CORRETIVO" | "PREVENTIVO" | null; busca?: string; limit?: number; offset?: number }) {
    const r = await chamar<{ total: number; linhas: LinhaFila[] }>("rpc_abastecimento_fila", {
      p_armazem_id: p.armazemId, p_tipo: p.tipo ?? null, p_busca: p.busca?.trim() || null,
      p_limit: p.limit ?? 50, p_offset: p.offset ?? 0,
    });
    return { total: Number(r.dados?.total ?? 0), linhas: lista<LinhaFila>(r.dados?.linhas) };
  },

  async painel(p: {
    armazemId: string; status?: StatusAbastecimento[] | null; tipo?: TipoAbastecimento | null;
    dataDe?: string | null; dataAte?: string | null; limit?: number; offset?: number;
  }): Promise<Painel> {
    const r = await chamar<Painel>("rpc_abastecimento_painel", {
      p_armazem_id: p.armazemId, p_status: p.status?.length ? p.status : null, p_tipo: p.tipo ?? null,
      p_data_de: p.dataDe || null, p_data_ate: p.dataAte || null, p_limit: p.limit ?? 50, p_offset: p.offset ?? 0,
    });
    return { indicadores: r.dados.indicadores, total: Number(r.dados.total ?? 0), documentos: lista(r.dados.documentos) };
  },

  async necessidades(armazemId: string): Promise<Necessidades> {
    const r = await chamar<Necessidades>("rpc_abastecimento_necessidades", { p_armazem_id: armazemId });
    return { prontos: Number(r.dados?.prontos ?? 0), sem_saldo_pulmao: Number(r.dados?.sem_saldo_pulmao ?? 0), por_regra: lista(r.dados?.por_regra) };
  },

  async detalhe(abastecimentoId: string): Promise<DetalheAbast> {
    const r = await chamar<DetalheAbast>("rpc_abastecimento_detalhe", { p_abastecimento_id: abastecimentoId });
    return { ...r.dados, tarefas: lista(r.dados.tarefas), tarefas_antigas: lista(r.dados.tarefas_antigas) };
  },

  async cancelar(abastecimentoId: string, motivo?: string | null): Promise<ResultadoCancelar> {
    const r = await chamar<{ canceladas?: number; aguardando_devolucao?: number }>("rpc_abastecimento_cancelar", {
      p_abastecimento_id: abastecimentoId, p_motivo: motivo?.trim() || null,
    });
    return { codigo: r.codigo ?? "", mensagem: r.mensagem ?? "", canceladas: Number(r.dados?.canceladas ?? 0), aguardando_devolucao: Number(r.dados?.aguardando_devolucao ?? 0) };
  },

  async cancelarTarefa(tarefaId: string): Promise<ResultadoCancelar> {
    const r = await chamar<{ canceladas?: number; aguardando_devolucao?: number }>("rpc_abastecimento_cancelar_tarefa", { p_tarefa_id: tarefaId });
    return { codigo: r.codigo ?? "", mensagem: r.mensagem ?? "", canceladas: Number(r.dados?.canceladas ?? 0), aguardando_devolucao: Number(r.dados?.aguardando_devolucao ?? 0) };
  },

  async operadores(): Promise<OperadorAbast[]> {
    const r = await chamar<OperadorAbast[]>("rpc_abastecimento_operadores", {});
    return lista(r.dados);
  },

  // ───── coletor ─────
  async listarColetor(armazemId: string): Promise<ListaColetor> {
    const r = await chamar<ListaColetor>("rpc_coletor_abast_listar", { p_armazem_id: armazemId, p_etapa: null });
    return { ...r.dados, itens: lista(r.dados.itens) };
  },

  async assumir(tarefaId: string) {
    return chamar<unknown>("rpc_coletor_abast_assumir", { p_tarefa_id: tarefaId });
  },

  async sair(tarefaId: string) {
    return chamar<unknown>("rpc_coletor_abast_sair", { p_tarefa_id: tarefaId });
  },

  async conferirOrigem(tarefaId: string, codigo: string): Promise<ResultadoConferir> {
    const r = await chamar<ResultadoConferir["item"]>("rpc_coletor_abast_conferir_origem", { p_tarefa_id: tarefaId, p_codigo: codigo.trim() });
    return { codigo: r.codigo ?? "", mensagem: r.mensagem ?? "", item: r.dados };
  },

  async descer(p: { tarefaId: string; codigoStaging?: string | null; direto?: boolean; idOperacao: string }): Promise<ResultadoDescer> {
    const r = await chamar<ResultadoDescer["item"]>("rpc_coletor_abast_descer", {
      p_tarefa_id: p.tarefaId, p_codigo_staging: p.codigoStaging?.trim() || null,
      p_modo: p.direto ? "DIRETO" : null, p_id_operacao: p.idOperacao,
    });
    return { codigo: r.codigo ?? "", mensagem: r.mensagem ?? "", item: r.dados };
  },

  async entregar(p: { tarefaId: string; codigoPicking: string; quantidade: number; idOperacao: string }): Promise<ResultadoEntregar> {
    const r = await chamar<Omit<ResultadoEntregar, "mensagem">>("rpc_coletor_abast_entregar", {
      p_tarefa_id: p.tarefaId, p_codigo_picking: p.codigoPicking.trim(), p_quantidade: p.quantidade, p_id_operacao: p.idOperacao,
    });
    return { ...r.dados, mensagem: r.mensagem ?? "" };
  },

  async opcoesDevolver(tarefaId: string, tamanho?: TamanhoHU | null): Promise<OpcoesDevolver> {
    const r = await chamar<OpcoesDevolver>("rpc_coletor_abast_devolver_opcoes", { p_tarefa_id: tarefaId, p_tamanho: tamanho ?? null });
    return { ...r.dados, tamanhos: lista(r.dados.tamanhos), conteudo: lista(r.dados.conteudo), sugestoes: lista(r.dados.sugestoes), juntar_com: lista(r.dados.juntar_com) };
  },

  async devolver(p: { tarefaId: string; codigo: string; tamanho?: TamanhoHU | null; idOperacao: string }): Promise<ResultadoDevolver> {
    const r = await chamar<Omit<ResultadoDevolver, "codigo" | "mensagem">>("rpc_coletor_abast_devolver", {
      p_tarefa_id: p.tarefaId, p_codigo: p.codigo.trim(), p_tamanho: p.tamanho ?? null, p_id_operacao: p.idOperacao,
    });
    return { ...r.dados, codigo: r.codigo ?? "", mensagem: r.mensagem ?? "" };
  },
};

export const abastecimentoKeys = {
  todas: ["abastecimento"] as const,
  painel: (armazemId: string, filtros: unknown) => ["abastecimento", "painel", armazemId, filtros] as const,
  fila: (armazemId: string, filtros: unknown) => ["abastecimento", "fila", armazemId, filtros] as const,
  necessidades: (armazemId: string) => ["abastecimento", "necessidades", armazemId] as const,
  detalhe: (id: string) => ["abastecimento", "detalhe", id] as const,
  operadores: () => ["abastecimento", "operadores"] as const,
  coletor: (armazemId: string) => ["abastecimento", "coletor", armazemId] as const,
};
