export type DestinoRecomendado = "PICKING" | "DIVIDIR" | "PULMAO" | "SEM_PICKING" | "SEM_DESTINO" | "OUTRO_PICKING";

/** NAO_MAPEADO: endereço de picking com saldo do produto que ainda não é picking dele (só produto com vários pickings). */
export type StatusPicking = "SEM_LIMITE" | "ABAIXO_MINIMO" | "NORMAL" | "CHEIO" | "ACIMA_MAXIMO" | "NAO_MAPEADO";

export interface PickingDestino {
  endereco_id: string;
  endereco: string;
  situacao: string;
  saldo: number;
  est_minimo: number | null;
  est_maximo: number | null;
  cabe: number | null;
  status: StatusPicking;
  /** false = endereço com saldo do produto que ainda não é picking dele (cadastrar ao armazenar). */
  mapeado?: boolean;
  tipo_picking?: string | null;
}

export interface EanEmbalagemDestino { ean: string; fator: number; embalagem?: string | null; }
export interface DocumentoTarefaArmazenagem { id: string; numero_nf: string | null; status: number; cancelado: boolean; }

export type DestinoArmazenagem = {
  sucesso: boolean;
  codigo?: "PARAMETRO_OBRIGATORIO" | "PRODUTO_NAO_ENCONTRADO" | "TAREFA_NAO_ENCONTRADA";
  mensagem?: string;
  produto: {
    produto_id: string; sku: string; descricao: string; usa_picking: boolean; varios_pickings: boolean; fator_caixa: number;
    /** Peso variável ou METROS: aceita quantidade fracionada (rpc_coletor_armazenagem_destino, 11/12/2026). */
    aceita_fracao?: boolean;
    /** usa_picking e varios_pickings: aceita armazenar em outro endereço de picking (com mínimo e máximo). */
    permite_outro_picking?: boolean;
    /** EANs das embalagens ativas (11/12/2026): a tela confere o EAN bipado e guarda no aparelho. */
    eans?: EanEmbalagemDestino[];
  };
  /**
   * restante já desconta o que está em HU (em_hu): a HU se armazena pela tela da HU.
   * movimento_entrada_id e documentos (todas as NFs do movimento) vêm daqui para a tela Armazenar não ler tabelas.
   */
  tarefa: {
    tarefa_id: string; requerida: number; executada: number; restante: number; em_hu?: number;
    movimento_entrada_id?: string | null;
    documentos?: DocumentoTarefaArmazenagem[];
  } | null;
  quantidade: number;
  pickings: PickingDestino[];
  pulmao: {
    saldo: number; enderecos: number; habilitado: boolean; enderecos_disponiveis: number;
    /** Pulmão livre indicado para a parte que vai para o pulmão (mesma regra da HU). */
    sugerido?: { endereco_id: string; endereco: string; motivo: string } | null;
  };
  recomendacao: {
    destino: DestinoRecomendado;
    endereco_id: string | null;
    endereco: string | null;
    quantidade_picking: number;
    quantidade_pulmao: number;
    quantidade_sem_destino: number;
    /** Quanto vai para outro endereço de picking do produto (vários pickings). */
    quantidade_outro_picking?: number;
    pulmao_endereco_id?: string | null;
    pulmao_endereco?: string | null;
    motivo: string;
  };
};

/** Dados de PICKING_NAO_CADASTRADO devolvidos por finalizar_armazenagem(_cancelamento). */
export interface PickingNaoCadastradoDados {
  produto_id?: string;
  endereco_id?: string;
  /** true = o produto já tem picking em outro endereço (vários pickings): este será mais um. */
  adicional?: boolean;
  pickings_existentes?: { endereco: string; tipo_picking: string; est_minimo: number; est_maximo: number }[];
  tipos_disponiveis?: string[];
}
