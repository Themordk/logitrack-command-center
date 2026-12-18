import { supabase } from "@/integrations/supabase/client";

/**
 * Troca do tipo do endereço (pulmão ⇄ picking). A regra vive só no banco
 * (_fn_endereco_troca_tipo_analise): a tela pergunta antes por rpc_endereco_troca_tipo_verificar e
 * o gatilho trg_endereco_troca_tipo recusa ao gravar com ENDERECO_TROCA_TIPO_BLOQUEADA.
 */

export interface BloqueioTrocaTipo {
  codigo: string;
  mensagem: string;
  quantidade: number;
}

export interface ResultadoTrocaTipo {
  pode: boolean;
  mensagem: string;
  bloqueios: BloqueioTrocaTipo[];
}

/** Só pergunta ao banco quando o usuário está editando e escolheu um tipo diferente do gravado. */
export function trocaDeTipo(original: unknown, novo: unknown): boolean {
  return typeof original === "string" && typeof novo === "string" && novo !== "" && novo !== original;
}

export function lerResultadoTrocaTipo(data: unknown): ResultadoTrocaTipo {
  const r = (data ?? {}) as { sucesso?: unknown; mensagem?: unknown; dados?: { pode?: unknown; bloqueios?: unknown } };
  const mensagem = typeof r.mensagem === "string" ? r.mensagem : "";
  if (r.sucesso !== true) {
    return {
      pode: false,
      mensagem: mensagem || "Não foi possível conferir a troca do tipo. Tente de novo.",
      bloqueios: [],
    };
  }
  const bloqueios = Array.isArray(r.dados?.bloqueios)
    ? (r.dados?.bloqueios as unknown[]).map((b) => {
        const x = (b ?? {}) as Record<string, unknown>;
        return {
          codigo: String(x.codigo ?? ""),
          mensagem: String(x.mensagem ?? ""),
          quantidade: Number(x.quantidade ?? 0),
        };
      })
    : [];
  const pode = r.dados?.pode === true;
  return { pode, mensagem: pode ? "" : mensagem || bloqueios.map((b) => b.mensagem).join(" "), bloqueios };
}

export async function verificarTrocaTipoEndereco(enderecoId: string, tipoNovo: string): Promise<ResultadoTrocaTipo> {
  const { data, error } = await supabase.rpc("rpc_endereco_troca_tipo_verificar" as never, {
    p_endereco_id: enderecoId,
    p_tipo_novo: tipoNovo,
  } as never);
  if (error) throw error;
  return lerResultadoTrocaTipo(data);
}
