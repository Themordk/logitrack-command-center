/**
 * Movimentos verticais do pulmão e configurações do armazém por etapa.
 * Toda regra (disponível × reservado, uma HU num endereço só, picking sem HU, mistura no pulmão e na HU,
 * capacidade, FEFO, idempotência, desfazer) vive nas RPCs rpc_coletor_mov_*, rpc_coletor_abast_avulso,
 * rpc_movimentacao_* e rpc_armazem_config_*. Este serviço só chama e tipa o retorno; nenhuma tela lê
 * endereco, estoque_geral, hu, hu_item ou regra_armazenagem direto.
 */
import { supabase } from "@/integrations/supabase/client";

export class MovRpcError extends Error {
  /** A mensagem do banco (endereço, HU, quantidade) vira o detalhe do erro no errorMapper. */
  mensagem: string;
  constructor(public codigo: string, message: string, public extra?: Record<string, unknown>) {
    super(message);
    this.name = "MovRpcError";
    this.mensagem = message;
  }
  /** O banco marca recusas que o operador pode confirmar (pallet acima do padrão, FEFO em modo aviso). */
  get podeConfirmar(): boolean {
    return this.extra?.pode_confirmar === true;
  }
}

type Retorno<D> = { sucesso: boolean; codigo?: string; mensagem?: string; dados: D; repetida?: boolean } & Record<string, unknown>;

async function chamar<D>(fn: string, args: Record<string, unknown>): Promise<Retorno<D>> {
  // eslint-disable-next-line @typescript-eslint/no-explicit-any -- RPCs novas ainda fora de types.ts
  const { data, error } = await (supabase.rpc as any).call(supabase, fn, args);
  if (error) throw error;
  const r = (typeof data === "string" ? JSON.parse(data) : data) as Retorno<D>;
  if (!r?.sucesso) {
    const { sucesso: _s, codigo, mensagem, ...extra } = r ?? ({} as Retorno<D>);
    throw new MovRpcError(codigo || "ERRO", mensagem || "Não foi possível concluir o movimento.", extra);
  }
  return r;
}

/** Id de operação gerado no clique: repetir a chamada (rede caiu, toque duplo) devolve a mesma resposta sem gravar de novo. */
export function novoIdOperacao(): string {
  return crypto.randomUUID();
}

// ───────────── Configurações do armazém ─────────────

export type TipoCampoConfig = "booleano" | "inteiro" | "opcao" | "endereco";
export type ValorConfig = boolean | number | string | null;

export interface CampoConfig {
  chave: string;
  rotulo: string;
  tipo: TipoCampoConfig;
  padrao: ValorConfig;
  valor: ValorConfig;
  alterado: boolean;
  min?: number;
  max?: number;
  unidade?: string;
  ajuda?: string;
  opcoes?: { valor: string; rotulo: string }[];
  endereco?: { descricao: string | null; codigo_endereco: number | null } | null;
}

export interface CartaoConfig {
  codigo: string;
  titulo: string;
  descricao?: string;
  vale_em: string[];
  campos: CampoConfig[];
}

export interface EtapaConfig {
  codigo: string;
  titulo: string;
  descricao: string;
  diferentes_do_padrao: number;
  cartoes: CartaoConfig[];
}

export interface ConfigArmazem {
  armazem: { id: string; descricao: string };
  ultima_alteracao: { em: string; por: string | null } | null;
  pode_editar: boolean;
  etapas: EtapaConfig[];
}

export interface AvisoImpacto {
  chave: string;
  quantidade: number;
  nivel: "info" | "atencao";
  mensagem: string;
}

export interface ItemHistoricoConfig {
  alterado_em: string;
  usuario: string | null;
  etapa: string;
  chave: string;
  rotulo: string | null;
  valor_anterior: ValorConfig;
  valor_novo: ValorConfig;
}

export type AlteracoesConfig = Record<string, ValorConfig>;

// ───────────── Coletor ─────────────

export type AcaoMov = "MOVER_HU" | "JUNTAR" | "TIRAR_PARTE" | "PALETIZAR" | "DESCER" | "SUBIR";
export type TamanhoHU = "P" | "M" | "G" | "GG" | "EG";
export type TipoHU = "PALLET" | "CAIXA" | "VOLUME" | "OUTRO";

export interface ItemOrigem {
  estoque_geral_id: string;
  produto_id: string;
  sku: string;
  produto: string;
  lote: string | null;
  data_validade: string | null;
  quantidade: number;
  disponivel: number;
  reservado: number;
  un_por_caixa: number | null;
}

export interface HUOrigem {
  hu_id: string;
  codigo_hu: string;
  tipo_hu: TipoHU | null;
  tamanho: TamanhoHU | null;
  status: string;
  disponibilidade: string;
  ocupacao_pct: number;
  itens: ItemOrigem[];
}

export interface Pendencia {
  tarefa_id: string;
  tipo_tarefa: string;
  categoria: string;
  status: string;
  endereco: string | null;
}

export interface OrigemLida {
  tipo_leitura: "HU" | "ENDERECO";
  hu_id: string | null;
  endereco: { id: string; descricao: string; codigo_endereco: number | null; tipo: "PULMAO" | "PICKING"; situacao: string };
  hus: HUOrigem[];
  solto: ItemOrigem[];
  pendencias: Pendencia[];
  acoes: AcaoMov[];
  aviso: string | null;
  regras: { exige_motivo: boolean; destino_diferente: "PERMITIR" | "PERMITIR_COM_MOTIVO" | "BLOQUEAR"; excesso_pallet: "AVISAR" | "BLOQUEAR" };
}

export interface PulmaoSugerido {
  endereco_id: string;
  endereco: string;
  codigo_endereco: number | null;
  motivo: string;
  falta_medida: boolean;
}

export interface HUCandidata {
  hu_id: string;
  codigo_hu: string;
  endereco_id: string;
  endereco: string;
  ocupacao_pct: number | null;
  ocupacao_depois_pct: number | null;
  aviso: string | null;
}

export interface PickingSugerido {
  endereco_id: string;
  endereco: string;
  codigo_endereco: number | null;
  saldo: number;
  minimo: number | null;
  maximo: number | null;
}

export interface Destinos {
  pulmoes: PulmaoSugerido[];
  hus: HUCandidata[];
  pickings: PickingSugerido[];
  reservado: string | null;
  reservado_min: number | null;
}

export interface ConferenciaDestino {
  aceito: boolean;
  codigo: string;
  mensagem: string;
  endereco?: string;
  endereco_id?: string;
  hu_destino_id?: string | null;
  codigo_hu_destino?: string | null;
  aviso?: string | null;
  ocupacao_antes?: number;
  ocupacao_depois?: number;
}

/** Item escolhido para mover: a linha de estoque e quantas unidades. */
export interface ItemEscolhido {
  estoque_geral_id: string;
  quantidade: number;
}

export interface ResultadoMov {
  codigo: string;
  mensagem: string;
  repetida: boolean;
  operacao?: string;
  tarefa_id?: string | null;
  hu_id?: string | null;
  codigo_hu?: string | null;
  hu_nova?: boolean;
  de?: string;
  para?: string;
  quantidade?: number;
  desfazer_ate?: string | null;
  origens_desmontadas?: string[];
  etiqueta?: { hu_id: string; codigo_hu: string; armazem_id: string } | null;
  abastecimento_id?: string;
}

// ───────────── Ordens (web) e tarefas (coletor) ─────────────

export type EtapaOrdemTarefa = "AGUARDANDO" | "EM_MOVIMENTO" | "CONCLUIDA" | "CANCELADA";
export type StatusOrdem = "GERADA" | "EM_EXECUCAO" | "CONCLUIDA" | "CANCELADA";
export type TipoOrdem = "CONSOLIDACAO" | "REALOCACAO" | "ESVAZIAR_ENDERECO";
export type AcaoOrdem = "MOVER_HU" | "JUNTAR";

export interface ResumoPulmao {
  pulmoes: number;
  posicoes: number;
  hus_armazenadas: number;
  pulmoes_com_saldo: number;
  pulmoes_com_saldo_solto: number;
  hus_abaixo_pct: number;
  ocupacao_max_pct: number;
  skus_fragmentados: number;
  posicoes_liberaveis: number;
  hus_em_movimento: number;
  hus_com_divergencia: number;
  tarefas_abertas: number;
}

export interface HUGrupo {
  hu_id: string;
  codigo_hu: string;
  endereco: string;
  endereco_id: string;
  ocupacao_pct: number;
  quantidade?: number;
}

export interface GrupoConsolidacao {
  produto_id: string;
  sku: string;
  produto: string;
  lote: string | null;
  data_validade: string | null;
  hu_destino: HUGrupo;
  hus_origem: HUGrupo[];
  ocupacao_final_pct: number;
  posicoes_liberadas: number;
}

export interface Sugestao {
  grupos: GrupoConsolidacao[];
  ocupacao_max_pct: number;
  posicoes_liberaveis: number;
}

export interface ItemOrdemNovo {
  acao: AcaoOrdem;
  hu_origem_id: string;
  hu_destino_id?: string;
  endereco_destino_id?: string;
}

export interface OrdemGerada {
  ordem_id?: string;
  numero?: number;
  tarefas?: { tarefa_id: string; acao: AcaoOrdem; hu_origem: string; hu_destino: string | null; destino: string; quantidade: number }[];
  recusados: { item: ItemOrdemNovo; codigo: string; mensagem: string }[];
}

export interface OrdemPainel {
  ordem_id: string;
  numero: number;
  tipo: TipoOrdem;
  status: StatusOrdem;
  origem: "SUGESTAO" | "MANUAL";
  prioridade: "NORMAL" | "ALTA" | "URGENTE";
  criada_em: string;
  criada_por: string | null;
  concluida_em: string | null;
  tarefas: number;
  concluidas: number;
  em_movimento: number;
  canceladas: number;
}

export interface TarefaOrdemDetalhe {
  tarefa_id: string;
  acao: AcaoOrdem;
  etapa: EtapaOrdemTarefa;
  hu_origem: string | null;
  hu_destino: string | null;
  origem: string | null;
  destino: string | null;
  sku: string | null;
  produto: string | null;
  quantidade_planejada: number;
  quantidade_executada: number;
  coletada_em: string | null;
  motivo: string | null;
  status_tarefa: string;
  operador: string | null;
  eventos: { evento: string; em: string; observacao: string | null }[];
}

export interface OrdemDetalhe {
  ordem: { id: string; numero: number; tipo: TipoOrdem; status: StatusOrdem; observacao: string | null; created_at: string; motivo_cancelamento: string | null };
  tarefas: TarefaOrdemDetalhe[];
}

export interface Operador { id: string; nome: string; mover_hu: boolean; juntar: boolean }

export interface Indicadores {
  movimentos: Record<string, number>;
  desfeitos: number;
  recusas_por_codigo: Record<string, number>;
  destino_trocado: number;
  posicoes_liberadas: number;
  hus_em_movimento_agora: number;
  reconciliacao: { hus_com_divergencia: number; em: string } | null;
}

export interface TarefaColetor {
  tarefa_id: string;
  ordem: number;
  acao: AcaoOrdem;
  etapa: EtapaOrdemTarefa;
  prioridade: string;
  hu_origem: string;
  hu_destino: string | null;
  origem: string;
  destino: string;
  sku: string | null;
  produto: string | null;
  quantidade: number;
  minha: boolean;
  com: string | null;
}

export interface ColetaTarefa {
  codigo: "HU_COLETADA" | "DESTINO_MUDOU";
  mensagem: string;
  tarefa_id: string;
  acao: AcaoOrdem;
  hu: string;
  destino: string;
  hu_destino: string | null;
  alternativas: PulmaoSugerido[] | null;
}

const resultado = (r: Retorno<Record<string, unknown>>): ResultadoMov => ({
  ...(r.dados as Partial<ResultadoMov>),
  codigo: r.codigo ?? "OK",
  mensagem: r.mensagem ?? "",
  repetida: !!r.repetida,
});

export const movimentacaoService = {
  // Configurações do armazém
  async obterConfig(armazemId: string): Promise<ConfigArmazem> {
    return (await chamar<ConfigArmazem>("rpc_armazem_config_obter", { p_armazem_id: armazemId })).dados;
  },
  async impactoConfig(armazemId: string, alteracoes: AlteracoesConfig): Promise<AvisoImpacto[]> {
    return (await chamar<{ avisos: AvisoImpacto[] }>("rpc_armazem_config_impacto", { p_armazem_id: armazemId, p_alteracoes: alteracoes })).dados.avisos ?? [];
  },
  async salvarConfig(armazemId: string, alteracoes: AlteracoesConfig, idOperacao: string) {
    const r = await chamar<{ alteradas: number; avisos: AvisoImpacto[] }>("rpc_armazem_config_salvar",
      { p_armazem_id: armazemId, p_alteracoes: alteracoes, p_id_operacao: idOperacao });
    return { codigo: r.codigo ?? "", mensagem: r.mensagem ?? "", alteradas: r.dados.alteradas, avisos: r.dados.avisos ?? [] };
  },
  async historicoConfig(armazemId: string, limite = 100): Promise<ItemHistoricoConfig[]> {
    return (await chamar<{ itens: ItemHistoricoConfig[] }>("rpc_armazem_config_historico", { p_armazem_id: armazemId, p_limite: limite })).dados.itens ?? [];
  },

  // Coletor · Movimentar pulmão
  async lerOrigem(armazemId: string, codigo: string): Promise<OrigemLida> {
    return (await chamar<OrigemLida>("rpc_coletor_mov_ler_origem", { p_armazem_id: armazemId, p_codigo: codigo.trim() })).dados;
  },
  async destinos(p: { armazemId: string; acao: AcaoMov; origemId: string; huId?: string | null; itens?: ItemEscolhido[] | null }): Promise<Destinos> {
    return (await chamar<Destinos>("rpc_coletor_mov_destinos", {
      p_armazem_id: p.armazemId, p_acao: p.acao, p_endereco_origem_id: p.origemId, p_hu_id: p.huId ?? null, p_itens: p.itens ?? null,
    })).dados;
  },
  async conferirDestino(p: { armazemId: string; acao: AcaoMov; origemId: string; codigo: string; huId?: string | null; itens?: ItemEscolhido[] | null; huDestino?: string | null }): Promise<ConferenciaDestino> {
    return (await chamar<ConferenciaDestino>("rpc_coletor_mov_conferir_destino", {
      p_armazem_id: p.armazemId, p_acao: p.acao, p_endereco_origem_id: p.origemId, p_codigo: p.codigo.trim(),
      p_hu_id: p.huId ?? null, p_itens: p.itens ?? null, p_hu_destino: p.huDestino ?? null,
    })).dados;
  },
  async moverHU(p: { huId: string; codigoDestino: string; sugeridoId?: string | null; motivo?: string | null; idOperacao: string }) {
    return resultado(await chamar("rpc_coletor_mov_hu", {
      p_hu_id: p.huId, p_codigo_destino: p.codigoDestino.trim(), p_destino_sugerido_id: p.sugeridoId ?? null,
      p_motivo: p.motivo ?? null, p_id_operacao: p.idOperacao,
    }));
  },
  async paletizar(p: { enderecoId: string; linhas: ItemEscolhido[]; tipoHu: TipoHU; tamanho: TamanhoHU | null; idOperacao: string }) {
    return resultado(await chamar("rpc_coletor_mov_paletizar", {
      p_endereco_id: p.enderecoId, p_linhas: p.linhas, p_tipo_hu: p.tipoHu, p_tamanho: p.tamanho, p_id_operacao: p.idOperacao,
    }));
  },
  async tirarParte(p: { origemId: string; itens: ItemEscolhido[]; codigoDestino: string; huDestino: string; tipoHu: TipoHU; tamanho: TamanhoHU | null;
    sugeridoId?: string | null; motivo?: string | null; confirmarExcesso?: boolean; idOperacao: string }) {
    return resultado(await chamar("rpc_coletor_mov_tirar_parte", {
      p_endereco_origem_id: p.origemId, p_itens: p.itens, p_codigo_destino: p.codigoDestino.trim(), p_hu_destino: p.huDestino,
      p_tipo_hu: p.tipoHu, p_tamanho: p.tamanho, p_destino_sugerido_id: p.sugeridoId ?? null, p_motivo: p.motivo ?? null,
      p_confirmar_excesso: !!p.confirmarExcesso, p_id_operacao: p.idOperacao,
    }));
  },
  async juntar(p: { huOrigemId: string; codigoHuDestino: string; confirmarExcesso?: boolean; idOperacao: string }) {
    return resultado(await chamar("rpc_coletor_mov_juntar", {
      p_hu_origem_id: p.huOrigemId, p_codigo_hu_destino: p.codigoHuDestino.trim(), p_confirmar_excesso: !!p.confirmarExcesso, p_id_operacao: p.idOperacao,
    }));
  },
  async descer(p: { origemId: string; itens: ItemEscolhido[]; codigoPicking: string; confirmarFefo?: boolean; idOperacao: string }) {
    return resultado(await chamar("rpc_coletor_abast_avulso", {
      p_endereco_origem_id: p.origemId, p_itens: p.itens, p_codigo_picking: p.codigoPicking.trim(),
      p_confirmar_fefo: !!p.confirmarFefo, p_id_operacao: p.idOperacao,
    }));
  },
  async desfazer(tarefaId: string, idOperacao: string) {
    return resultado(await chamar("rpc_coletor_mov_desfazer", { p_tarefa_id: tarefaId, p_id_operacao: idOperacao }));
  },

  // Coletor · tarefas planejadas
  async listarTarefas(armazemId: string): Promise<TarefaColetor[]> {
    return (await chamar<TarefaColetor[]>("rpc_coletor_mov_tarefas_listar", { p_armazem_id: armazemId })).dados ?? [];
  },
  async assumirTarefa(tarefaId: string) {
    await chamar("rpc_coletor_mov_tarefa_assumir", { p_tarefa_id: tarefaId });
  },
  async sairTarefa(tarefaId: string) {
    await chamar("rpc_coletor_mov_tarefa_sair", { p_tarefa_id: tarefaId });
  },
  async coletarTarefa(tarefaId: string, codigoHu: string): Promise<ColetaTarefa> {
    const r = await chamar<Omit<ColetaTarefa, "codigo" | "mensagem">>("rpc_coletor_mov_tarefa_coletar", { p_tarefa_id: tarefaId, p_codigo_hu: codigoHu.trim() });
    return { ...r.dados, codigo: (r.codigo ?? "HU_COLETADA") as ColetaTarefa["codigo"], mensagem: r.mensagem ?? "" };
  },
  async entregarTarefa(p: { tarefaId: string; codigoDestino: string; motivo?: string | null; confirmarExcesso?: boolean; idOperacao: string }) {
    return resultado(await chamar("rpc_coletor_mov_tarefa_entregar", {
      p_tarefa_id: p.tarefaId, p_codigo_destino: p.codigoDestino.trim(), p_motivo: p.motivo ?? null,
      p_confirmar_excesso: !!p.confirmarExcesso, p_id_operacao: p.idOperacao,
    }));
  },

  // Web · Movimentação de pulmão
  async resumo(armazemId: string): Promise<ResumoPulmao> {
    return (await chamar<ResumoPulmao>("rpc_movimentacao_ocupacao_resumo", { p_armazem_id: armazemId })).dados;
  },
  async sugerir(armazemId: string, filtros: { ocupacao_max_pct?: number; produto_id?: string } = {}): Promise<Sugestao> {
    return (await chamar<Sugestao>("rpc_movimentacao_consolidacao_sugerir", { p_armazem_id: armazemId, p_filtros: filtros })).dados;
  },
  /** Gerar não lança erro quando nada passa: devolve os recusados para a tela mostrar. */
  async gerar(p: { armazemId: string; tipo: TipoOrdem; itens: ItemOrdemNovo[]; atribuirA?: string | null; observacao?: string | null;
    prioridade?: "NORMAL" | "ALTA" | "URGENTE"; idOperacao: string }): Promise<OrdemGerada & { mensagem: string }> {
    try {
      const r = await chamar<OrdemGerada>("rpc_movimentacao_gerar", {
        p_armazem_id: p.armazemId, p_tipo: p.tipo, p_itens: p.itens, p_id_operacao: p.idOperacao,
        p_atribuir_a: p.atribuirA ?? null, p_observacao: p.observacao ?? null, p_prioridade: p.prioridade ?? "NORMAL", p_origem: "SUGESTAO",
      });
      return { ...r.dados, recusados: r.dados.recusados ?? [], mensagem: r.mensagem ?? "" };
    } catch (e) {
      if (e instanceof MovRpcError && e.codigo === "NADA_GERADO") {
        const dados = (e.extra?.dados ?? {}) as Partial<OrdemGerada>;
        return { recusados: dados.recusados ?? [], mensagem: e.mensagem };
      }
      throw e;
    }
  },
  async painel(armazemId: string, status: StatusOrdem | null, pagina = 1, tamanho = 50) {
    return (await chamar<{ total: number; pagina: number; tamanho: number; itens: OrdemPainel[] }>("rpc_movimentacao_painel",
      { p_armazem_id: armazemId, p_status: status, p_pagina: pagina, p_tamanho: tamanho })).dados;
  },
  async detalhe(ordemId: string): Promise<OrdemDetalhe> {
    return (await chamar<OrdemDetalhe>("rpc_movimentacao_detalhe", { p_ordem_id: ordemId })).dados;
  },
  async cancelar(ordemId: string, motivo: string, idOperacao: string) {
    const r = await chamar<{ canceladas: number }>("rpc_movimentacao_cancelar", { p_ordem_id: ordemId, p_motivo: motivo, p_id_operacao: idOperacao });
    return { mensagem: r.mensagem ?? "", canceladas: r.dados.canceladas };
  },
  async cancelarTarefa(tarefaId: string, motivo: string) {
    return (await chamar("rpc_movimentacao_cancelar_tarefa", { p_tarefa_id: tarefaId, p_motivo: motivo })).mensagem ?? "";
  },
  async devolverOrigem(tarefaId: string, motivo: string) {
    return (await chamar("rpc_movimentacao_hu_devolver_origem", { p_tarefa_id: tarefaId, p_motivo: motivo })).mensagem ?? "";
  },
  async operadores(): Promise<Operador[]> {
    return (await chamar<Operador[]>("rpc_movimentacao_operadores", {})).dados ?? [];
  },
  async indicadores(armazemId: string, de: string, ate: string): Promise<Indicadores> {
    return (await chamar<Indicadores>("rpc_movimentacao_indicadores", { p_armazem_id: armazemId, p_data_de: de, p_data_ate: ate })).dados;
  },
};

export const movimentacaoKeys = {
  todas: ["movimentacao"] as const,
  config: (armazemId: string) => ["movimentacao", "config", armazemId] as const,
  historicoConfig: (armazemId: string) => ["movimentacao", "config-historico", armazemId] as const,
  resumo: (armazemId: string) => ["movimentacao", "resumo", armazemId] as const,
  sugestao: (armazemId: string, filtros: unknown) => ["movimentacao", "sugestao", armazemId, filtros] as const,
  painel: (armazemId: string, status: unknown, pagina: number) => ["movimentacao", "painel", armazemId, status, pagina] as const,
  detalhe: (ordemId: string) => ["movimentacao", "detalhe", ordemId] as const,
  operadores: () => ["movimentacao", "operadores"] as const,
  indicadores: (armazemId: string, de: string, ate: string) => ["movimentacao", "indicadores", armazemId, de, ate] as const,
  tarefasColetor: (armazemId: string) => ["movimentacao", "tarefas-coletor", armazemId] as const,
};
