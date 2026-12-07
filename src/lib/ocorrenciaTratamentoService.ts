/**
 * Tratamento de ocorrência (Fase 0 do plano de Ocorrências, 07/12/2026).
 *
 * A tela nunca grava em ocorrencia_operacional / ocorrencia_historico: o banco recusa
 * (só leitura para o usuário). Toda alteração passa por estas RPCs, que validam a transição,
 * a permissão da ação (_fn_exigir_acao) e gravam o histórico uma vez só, sem sobrescrever
 * a observação original de quem registrou.
 */
import { supabase } from "@/integrations/supabase/client";

export type StatusTratamento = "EM_INVESTIGACAO" | "EM_TRATAMENTO" | "RESOLVIDA" | "CANCELADA";

/** Campos que o complemento aceita (rpc_ocorrencia_complementar recusa qualquer outro). */
export const CAMPOS_COMPLEMENTO = [
  "tipo_ocorrencia", "prioridade", "categoria", "quantidade_esperada", "quantidade_real", "lote", "validade",
] as const;
export type CampoComplemento = (typeof CAMPOS_COMPLEMENTO)[number];

type RpcFn = (fn: string, args: Record<string, unknown>) => Promise<{ data: unknown; error: unknown }>;
/** RPCs novas ainda fora dos tipos gerados (types.ts): chamada com contrato explícito, sem any. */
const rpc: RpcFn = (fn, args) => (supabase.rpc as unknown as RpcFn).call(supabase, fn, args);

function lancarSeErro(error: unknown) {
  if (error) throw error;
}

export async function alterarStatusOcorrencia(ocorrenciaId: string, status: StatusTratamento, texto?: string | null) {
  const { data, error } = await rpc("rpc_ocorrencia_operacional_alterar_status", {
    p_ocorrencia_id: ocorrenciaId,
    p_status: status,
    p_texto: texto?.trim() || null,
  });
  lancarSeErro(error);
  return data as { sucesso: boolean; estoque_liberado?: number };
}

export async function comentarOcorrencia(ocorrenciaId: string, texto: string) {
  const { data, error } = await rpc("rpc_ocorrencia_comentar", {
    p_ocorrencia_id: ocorrenciaId,
    p_texto: texto.trim(),
  });
  lancarSeErro(error);
  return data as { sucesso: boolean; historico_id: string };
}

export async function complementarOcorrencia(
  ocorrenciaId: string,
  campos: Partial<Record<CampoComplemento, string | number | null>>,
  comentario?: string | null,
) {
  const { data, error } = await rpc("rpc_ocorrencia_complementar", {
    p_ocorrencia_id: ocorrenciaId,
    p_campos: campos,
    p_comentario: comentario?.trim() || null,
  });
  lancarSeErro(error);
  return data as { sucesso: boolean; campos: string[] };
}

/**
 * Compara o formulário de complemento com a ocorrência e devolve só o que mudou,
 * no formato de rpc_ocorrencia_complementar (vazio = nulo; quantidade vazia = 0).
 */
export function camposAlterados(
  original: Record<string, unknown>,
  form: { tipo: string; prioridade: string; categoria: string; qtdEsp: string; qtdReal: string; lote: string; validade: string },
): Partial<Record<CampoComplemento, string | number | null>> {
  const out: Partial<Record<CampoComplemento, string | number | null>> = {};
  const texto = (v: unknown) => (v == null ? "" : String(v));
  if (form.tipo !== texto(original.tipo_ocorrencia)) out.tipo_ocorrencia = form.tipo;
  if (form.prioridade !== texto(original.prioridade)) out.prioridade = form.prioridade;
  if (form.categoria !== texto(original.categoria)) out.categoria = form.categoria || null;
  if (form.qtdEsp !== texto(original.quantidade_esperada)) out.quantidade_esperada = form.qtdEsp === "" ? 0 : Number(form.qtdEsp);
  if (form.qtdReal !== texto(original.quantidade_real)) out.quantidade_real = form.qtdReal === "" ? 0 : Number(form.qtdReal);
  if (form.lote !== texto(original.lote)) out.lote = form.lote || null;
  const validadeOriginal = original.validade ? String(original.validade).slice(0, 10) : "";
  if (form.validade !== validadeOriginal) out.validade = form.validade || null;
  return out;
}
