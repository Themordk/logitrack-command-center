import type { AvisoLiberacao } from "@/lib/pendenciasPicking.types";

/**
 * Resultado de liberar_onda_separacao (jsonb) e helpers de exibição do diálogo de
 * pendências da liberação. A decisão (liberar, liberar com avisos, recusar) é do banco.
 */

export interface OcorrenciaLiberacao {
  sku?: string;
  tipo?: string;
  descricao?: string;
  produto_id?: string;
  qtd_esperada?: number;
  saldo_picking?: number;
  endereco_picking?: string;
  endereco_picking_id?: string | null;
  qtd_faltante?: number;
  abastecimento_id?: string | null;
  saldo_pulmao?: number;
  enderecos_bloqueados?: Array<{ endereco_id: string; codigo: string; situacao: string; saldo_disponivel: number }>;
  shelf_exigido?: number;
  shelf_disponivel?: number;
  lotes_disponiveis?: Array<{ lote: string; validade: string; dias_rest: number; qtd_disp: number; endereco: string }>;
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  [key: string]: any;
}

export interface LiberarOndaResultado {
  sucesso: boolean;
  codigo?: string;
  avisos?: AvisoLiberacao[];
  libera_sem_saldo_picking?: boolean;
  itens_ja_cobertos?: number;
  mensagem: string;
  tipo_ocorrencia?: string;
  itens?: OcorrenciaLiberacao[];
  ocorrencias?: OcorrenciaLiberacao[];
  pdv?: { total_itens_pdv: number; total_auto_separados: number; total_parciais: number; total_sem_saldo: number; mensagem?: string };
  todas_separadas?: boolean;
}

export const normalizarTipoOcorrencia = (tipo?: string | null) => (tipo || "").trim().toUpperCase();
export const ehSaldoInsuficientePicking = (tipo?: string | null) =>
  ["SALDO_PICKING_INSUFICIENTE", "SEM_SALDO_PICKING"].includes(normalizarTipoOcorrencia(tipo));
export const ehSemPickingMapeado = (tipo?: string | null) => normalizarTipoOcorrencia(tipo) === "SEM_PICKING_MAPEADO";
export const ehEnderecoBloqueado = (tipo?: string | null) => normalizarTipoOcorrencia(tipo) === "ESTOQUE_ENDERECO_BLOQUEADO";
export const ehShelfLifeInsuficiente = (tipo?: string | null) => normalizarTipoOcorrencia(tipo) === "SHELF_LIFE_INSUFICIENTE";

/** Rótulo em caixa de frase do tipo de ocorrência ("SHELF_LIFE_INSUFICIENTE" → "Shelf life insuficiente"). */
export function rotuloOcorrencia(tipo?: string | null): string {
  const t = normalizarTipoOcorrencia(tipo);
  const fixos: Record<string, string> = {
    SALDO_PICKING_INSUFICIENTE: "Saldo insuficiente no picking",
    SEM_SALDO_PICKING: "Sem saldo no picking",
    SEM_PICKING_MAPEADO: "Sem picking",
    ESTOQUE_ENDERECO_BLOQUEADO: "Endereço bloqueado",
    SHELF_LIFE_INSUFICIENTE: "Shelf life insuficiente",
    SEM_ESTOQUE_DISPONIVEL: "Sem estoque disponível",
    PICKING_INVALIDO: "Picking inválido",
  };
  if (fixos[t]) return fixos[t];
  const frase = t.replace(/_/g, " ").toLowerCase();
  return frase ? frase.charAt(0).toUpperCase() + frase.slice(1) : "—";
}

/** Bloqueio de endereço e shelf life pedem atenção; falta de saldo impede a separação. */
export const tomOcorrencia = (tipo?: string | null): "warning" | "danger" =>
  ehEnderecoBloqueado(tipo) || ehShelfLifeInsuficiente(tipo) ? "warning" : "danger";

/** Toast de sucesso da liberação, com o resumo de PDV e itens já cobertos. */
export function textoLiberacao(r: LiberarOndaResultado, numeroOnda?: number | null): { texto: string; comAvisos: boolean } {
  const pdv = r.pdv;
  const cobertos = Number(r.itens_ja_cobertos || 0);
  const sufixoCobertos = cobertos > 0 ? ` ${cobertos === 1 ? "1 item já estava coberto" : `${cobertos} itens já estavam cobertos`} por tarefas existentes.` : "";
  const resumoPdv = pdv && pdv.total_itens_pdv > 0
    ? ` PDV: ${pdv.total_auto_separados} auto-separados${pdv.total_parciais > 0 ? `, ${pdv.total_parciais} parciais` : ""}${pdv.total_sem_saldo > 0 ? `, ${pdv.total_sem_saldo} sem saldo` : ""}.`
    : "";
  if (r.codigo === "LIBERADA_COM_AVISOS" && r.avisos?.length) {
    const n = r.avisos.length;
    return {
      texto: `Onda ${numeroOnda ?? ""} liberada com ${n === 1 ? "1 item" : `${n} itens`} com pendência de picking ou saldo.${resumoPdv}${sufixoCobertos}`.replace(/\s+/g, " ").trim(),
      comAvisos: true,
    };
  }
  return { texto: `${(r.mensagem || "Onda liberada para separação.").replace(/!$/, ".")}${resumoPdv}${sufixoCobertos}`, comAvisos: false };
}
