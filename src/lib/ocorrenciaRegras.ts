/**
 * Regras automáticas de ocorrência (Fase 1 do plano de Ocorrências, 08/12/2026).
 *
 * O banco decide tudo: catálogo de eventos, regra efetiva (armazém > todos os armazéns > padrão),
 * validação (evento obrigatório não desliga, repetição exige janela, repetição só no coletor)
 * e histórico. A tela lê por rpc_ocorrencia_regras_listar e grava por rpc_ocorrencia_regra_salvar /
 * rpc_ocorrencia_regra_restaurar. As funções puras daqui só montam rótulos e argumentos;
 * validarRegra espelha a validação do banco para avisar antes de enviar.
 */
import { supabase } from "@/integrations/supabase/client";
import { parseError } from "@/lib/errorMapper";

export type ResultadoRegra = "DESLIGADO" | "SO_EVENTO" | "INFORMATIVA" | "TRATAR";
export type ContarPor = "OPERADOR" | "TAREFA" | "ENDERECO" | "PRODUTO" | "DOCUMENTO";
export type FonteEvento = "BANCO" | "COLETOR" | "MANUAL";

export interface RegraGravada {
  id: string;
  armazem_id: string | null;
  evento_codigo: string;
  resultado: ResultadoRegra;
  limite_ocorrencias: number;
  janela_minutos: number | null;
  contar_por: ContarPor | null;
  motivo_ocorrencia_id: string | null;
  prioridade: string | null;
  sla_horas: number | null;
  perfil_responsavel_id: string | null;
  updated_at?: string;
}

export interface EventoRegra {
  codigo: string;
  etapa: string;
  descricao: string;
  fonte: FonteEvento;
  obrigatorio: boolean;
  padrao: { resultado: ResultadoRegra; limite_ocorrencias: number; janela_minutos: number | null; contar_por: ContarPor | null };
  regra_todos: RegraGravada | null;
  regra_armazem: RegraGravada | null;
  eventos_7d: number;
  ocorrencias_7d: number;
}

export const RESULTADO_LABEL: Record<ResultadoRegra, string> = {
  TRATAR: "A tratar",
  INFORMATIVA: "Informativa",
  SO_EVENTO: "Só registrar",
  DESLIGADO: "Desligado",
};

export const RESULTADO_AJUDA: Record<ResultadoRegra, string> = {
  TRATAR: "Abre ocorrência na fila de tratamento, com prazo.",
  INFORMATIVA: "Abre ocorrência só para registro, sem prazo e fora da fila.",
  SO_EVENTO: "Guarda o evento para auditoria e indicadores, sem abrir ocorrência.",
  DESLIGADO: "Não guarda nada.",
};

export const CONTAR_POR_LABEL: Record<ContarPor, string> = {
  OPERADOR: "por operador",
  TAREFA: "por tarefa",
  ENDERECO: "por endereço",
  PRODUTO: "por produto",
  DOCUMENTO: "por documento",
};

export const FONTE_LABEL: Record<FonteEvento, string> = {
  COLETOR: "Coletor",
  BANCO: "Sistema",
  MANUAL: "Manual",
};

export const ETAPA_EVENTO_LABEL: Record<string, string> = {
  RECEBIMENTO: "Recebimento",
  ARMAZENAGEM: "Armazenagem",
  SEPARACAO: "Separação",
  CONFERENCIA: "Conferência",
  INVENTARIO: "Inventário",
  EXPEDICAO: "Expedição",
  ENTREGA: "Entrega",
  CANCELAMENTO: "Cancelamento",
  EXCLUSAO: "Exclusão",
  OUTROS: "Outros",
};

/** Ordem das etapas na tela (segue o fluxo do armazém). */
export const ORDEM_ETAPAS = [
  "RECEBIMENTO", "ARMAZENAGEM", "SEPARACAO", "CONFERENCIA", "INVENTARIO", "EXPEDICAO", "ENTREGA", "CANCELAMENTO", "EXCLUSAO", "OUTROS",
];

/** Resultados que o evento aceita: os obrigatórios (rotinas que sempre gravam) só mudam a natureza. */
export function resultadosPermitidos(evento: Pick<EventoRegra, "obrigatorio">): ResultadoRegra[] {
  return evento.obrigatorio ? ["TRATAR", "INFORMATIVA"] : ["TRATAR", "INFORMATIVA", "SO_EVENTO", "DESLIGADO"];
}

/** Repetição (N vezes em T minutos) só vale para leitura errada no coletor. */
export function aceitaRepeticao(evento: Pick<EventoRegra, "fonte">): boolean {
  return evento.fonte === "COLETOR";
}

export type OrigemRegra = "PADRAO" | "TODOS" | "ARMAZEM";

export interface RegraEfetiva {
  origem: OrigemRegra;
  resultado: ResultadoRegra;
  limite_ocorrencias: number;
  janela_minutos: number | null;
  contar_por: ContarPor | null;
  regra: RegraGravada | null;
}

/** Mesma precedência de _fn_ocorrencia_regra_efetiva: armazém > todos os armazéns > padrão. */
export function regraEfetiva(evento: EventoRegra): RegraEfetiva {
  const regra = evento.regra_armazem ?? evento.regra_todos;
  if (regra) {
    return {
      origem: evento.regra_armazem ? "ARMAZEM" : "TODOS",
      resultado: regra.resultado,
      limite_ocorrencias: regra.limite_ocorrencias,
      janela_minutos: regra.janela_minutos,
      contar_por: regra.contar_por,
      regra,
    };
  }
  return { origem: "PADRAO", ...evento.padrao, regra: null };
}

export const ORIGEM_REGRA_LABEL: Record<OrigemRegra, string> = {
  PADRAO: "Padrão",
  TODOS: "Todos os armazéns",
  ARMAZEM: "Este armazém",
};

/** "Cada evento", "2 vezes em 60 min, por operador". */
export function descreverRepeticao(r: Pick<RegraEfetiva, "resultado" | "limite_ocorrencias" | "janela_minutos" | "contar_por">): string {
  if (r.resultado === "DESLIGADO" || r.resultado === "SO_EVENTO") return "—";
  if (!r.limite_ocorrencias || r.limite_ocorrencias <= 1) return "Cada evento";
  const janela = r.janela_minutos ? ` em ${formatarJanela(r.janela_minutos)}` : "";
  const por = CONTAR_POR_LABEL[r.contar_por ?? "OPERADOR"];
  return `${r.limite_ocorrencias} vezes${janela}, ${por}`;
}

/** 45 → "45 min"; 60 → "1 h"; 90 → "1 h 30 min". */
export function formatarJanela(minutos: number): string {
  if (minutos < 60) return `${minutos} min`;
  const h = Math.floor(minutos / 60);
  const m = minutos % 60;
  return m ? `${h} h ${m} min` : `${h} h`;
}

export interface FormRegra {
  resultado: ResultadoRegra;
  limite_ocorrencias: string;
  janela_minutos: string;
  contar_por: ContarPor;
  motivo_ocorrencia_id: string;
  prioridade: string;
  sla_horas: string;
  perfil_responsavel_id: string;
}

export function formDaRegra(evento: EventoRegra, escopoArmazem: boolean): FormRegra {
  const propria = escopoArmazem ? evento.regra_armazem : evento.regra_todos;
  const base = propria ?? null;
  const ef = regraEfetiva(evento);
  return {
    resultado: base?.resultado ?? ef.resultado,
    limite_ocorrencias: String(base?.limite_ocorrencias ?? ef.limite_ocorrencias ?? 1),
    janela_minutos: (base?.janela_minutos ?? ef.janela_minutos)?.toString() ?? "",
    contar_por: base?.contar_por ?? ef.contar_por ?? "OPERADOR",
    motivo_ocorrencia_id: base?.motivo_ocorrencia_id ?? "",
    prioridade: base?.prioridade ?? "",
    sla_horas: base?.sla_horas?.toString() ?? "",
    perfil_responsavel_id: base?.perfil_responsavel_id ?? "",
  };
}

const inteiro = (v: string): number | null => {
  const t = v.trim();
  if (!t) return null;
  const n = Number(t);
  return Number.isInteger(n) ? n : NaN;
};

/** Espelha a validação de rpc_ocorrencia_regra_salvar; devolve erros por campo. */
export function validarRegra(evento: Pick<EventoRegra, "fonte" | "obrigatorio">, form: FormRegra): Partial<Record<keyof FormRegra, string>> {
  const erros: Partial<Record<keyof FormRegra, string>> = {};
  if (!resultadosPermitidos(evento).includes(form.resultado)) {
    erros.resultado = 'Este evento sempre gera ocorrência. Escolha entre "A tratar" e "Informativa".';
  }
  const geraOcorrencia = form.resultado === "TRATAR" || form.resultado === "INFORMATIVA";
  if (geraOcorrencia && aceitaRepeticao(evento)) {
    const limite = inteiro(form.limite_ocorrencias);
    const janela = inteiro(form.janela_minutos);
    if (limite === null || Number.isNaN(limite) || limite < 1 || limite > 100) {
      erros.limite_ocorrencias = "Informe de 1 a 100 vezes.";
    } else if (limite > 1 && (janela === null || Number.isNaN(janela) || janela < 1 || janela > 1440)) {
      erros.janela_minutos = "Com mais de uma vez, informe a janela de 1 a 1440 minutos.";
    }
  }
  if (form.resultado === "TRATAR") {
    const sla = inteiro(form.sla_horas);
    if (Number.isNaN(sla) || (sla !== null && (sla < 1 || sla > 8760))) erros.sla_horas = "Informe de 1 a 8760 horas, ou deixe vazio.";
  }
  return erros;
}

/** Argumentos de rpc_ocorrencia_regra_salvar a partir do formulário já validado. */
export function argsSalvarRegra(eventoCodigo: string, armazemId: string | null, evento: Pick<EventoRegra, "fonte">, form: FormRegra) {
  const geraOcorrencia = form.resultado === "TRATAR" || form.resultado === "INFORMATIVA";
  const repete = geraOcorrencia && aceitaRepeticao(evento);
  const limite = repete ? Number(form.limite_ocorrencias) || 1 : 1;
  return {
    p_evento_codigo: eventoCodigo,
    p_armazem_id: armazemId,
    p_resultado: form.resultado,
    p_limite_ocorrencias: limite,
    p_janela_minutos: repete && limite > 1 ? Number(form.janela_minutos) : null,
    p_contar_por: repete && limite > 1 ? form.contar_por : null,
    p_motivo_ocorrencia_id: geraOcorrencia ? form.motivo_ocorrencia_id || null : null,
    p_prioridade: geraOcorrencia ? form.prioridade || null : null,
    p_sla_horas: form.resultado === "TRATAR" && form.sla_horas.trim() ? Number(form.sla_horas) : null,
    p_perfil_responsavel_id: geraOcorrencia ? form.perfil_responsavel_id || null : null,
  };
}

/** Agrupa os eventos por etapa, na ordem do fluxo. */
export function agruparPorEtapa(eventos: EventoRegra[]): { etapa: string; eventos: EventoRegra[] }[] {
  const mapa = new Map<string, EventoRegra[]>();
  for (const e of eventos) mapa.set(e.etapa, [...(mapa.get(e.etapa) ?? []), e]);
  const ordem = (etapa: string) => {
    const i = ORDEM_ETAPAS.indexOf(etapa);
    return i === -1 ? ORDEM_ETAPAS.length : i;
  };
  return [...mapa.entries()].sort((a, b) => ordem(a[0]) - ordem(b[0])).map(([etapa, lista]) => ({ etapa, eventos: lista }));
}

/** Mensagem para o usuário: título mapeado ou a mensagem que o banco mandou no JSON {codigo, mensagem}. */
export function mensagemErroRegra(err: unknown, padrao: string): { titulo: string; detalhe?: string } {
  const p = parseError(err, "ocorrencia-regras");
  if (p.errorCode) return { titulo: p.title, detalhe: p.details };
  const bruto = err && typeof err === "object" && "message" in err ? String((err as { message: unknown }).message) : "";
  try {
    const j = JSON.parse(bruto) as { mensagem?: unknown };
    if (typeof j.mensagem === "string") return { titulo: j.mensagem };
  } catch {
    // mensagem não é JSON
  }
  return { titulo: padrao };
}

type RpcFn = (fn: string, args: Record<string, unknown>) => Promise<{ data: unknown; error: unknown }>;
/** RPCs novas ainda fora dos tipos gerados (types.ts): chamada com contrato explícito, sem any. */
const rpc: RpcFn = (fn, args) => (supabase.rpc as unknown as RpcFn).call(supabase, fn, args);

export const ocorrenciaRegrasKeys = {
  todas: ["ocorrencia-regras"] as const,
  lista: (tenantId: string | null, armazemId: string | null) => ["ocorrencia-regras", tenantId, armazemId ?? "todos"] as const,
};

export async function listarRegras(armazemId: string | null): Promise<EventoRegra[]> {
  const { data, error } = await rpc("rpc_ocorrencia_regras_listar", { p_armazem_id: armazemId });
  if (error) throw error;
  return (data as EventoRegra[] | null) ?? [];
}

export async function salvarRegra(args: ReturnType<typeof argsSalvarRegra>) {
  const { data, error } = await rpc("rpc_ocorrencia_regra_salvar", args);
  if (error) throw error;
  return data as { sucesso: boolean; regra: RegraGravada };
}

export async function restaurarRegra(eventoCodigo: string, armazemId: string | null) {
  const { data, error } = await rpc("rpc_ocorrencia_regra_restaurar", { p_evento_codigo: eventoCodigo, p_armazem_id: armazemId });
  if (error) throw error;
  return data as { sucesso: boolean; restaurada: boolean };
}

// ---------------------------------------------------------------------------------------------
// Pontos de registro no coletor (Fase 2): em quais áreas aparece o botão "Registrar ocorrência".
// Mesma precedência das regras: armazém > todos os armazéns > padrão do catálogo.
// ---------------------------------------------------------------------------------------------

export interface PontoRegistro {
  codigo: string;
  area: string;
  descricao: string;
  telas: string;
  visivel_padrao: boolean;
  todos: boolean | null;
  armazem: boolean | null;
}

export function pontoEfetivo(p: PontoRegistro): { visivel: boolean; origem: OrigemRegra } {
  if (p.armazem !== null && p.armazem !== undefined) return { visivel: p.armazem, origem: "ARMAZEM" };
  if (p.todos !== null && p.todos !== undefined) return { visivel: p.todos, origem: "TODOS" };
  return { visivel: p.visivel_padrao, origem: "PADRAO" };
}

/** O escopo que está sendo editado tem configuração própria (mostra "Restaurar padrão"). */
export function pontoTemConfigNoEscopo(p: PontoRegistro, escopoArmazem: boolean): boolean {
  const v = escopoArmazem ? p.armazem : p.todos;
  return v !== null && v !== undefined;
}

export const ocorrenciaPontosWebKeys = {
  lista: (tenantId: string | null, armazemId: string | null) => ["ocorrencia-regras", "pontos", tenantId, armazemId ?? "todos"] as const,
};

export async function listarPontos(armazemId: string | null): Promise<PontoRegistro[]> {
  const { data, error } = await rpc("rpc_ocorrencia_pontos_listar", { p_armazem_id: armazemId });
  if (error) throw error;
  return (data as PontoRegistro[] | null) ?? [];
}

export async function salvarPonto(pontoCodigo: string, armazemId: string | null, visivel: boolean) {
  const { data, error } = await rpc("rpc_ocorrencia_ponto_salvar", { p_ponto_codigo: pontoCodigo, p_armazem_id: armazemId, p_visivel: visivel });
  if (error) throw error;
  return data as { sucesso: boolean; visivel: boolean };
}

export async function restaurarPonto(pontoCodigo: string, armazemId: string | null) {
  const { data, error } = await rpc("rpc_ocorrencia_ponto_restaurar", { p_ponto_codigo: pontoCodigo, p_armazem_id: armazemId });
  if (error) throw error;
  return data as { sucesso: boolean; restaurada: boolean };
}
