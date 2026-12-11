import { useCallback, useEffect, useState } from "react";
import { supabase } from "@/integrations/supabase/client";

export interface CancelamentoNotificacao {
  documentoEntradaId: string;
  numeroNota: string;
  motivo: string;
  origem: string;
  estagio: string;
}

interface DocumentoCanceladoLinha { id: string; numero_nota: string | null; cancelamento_motivo: string | null; cancelamento_origem: string | null; }
interface DadosNotificacao { numero_nota?: string; motivo?: string; origem?: string; estagio?: string; }
interface NotificacaoLinha { tipo?: string; referencia_tipo?: string; referencia_id: string; dados?: DadosNotificacao | string | null; }

export interface OpcoesCancelamentoListener {
  /**
   * Checagem inicial pelo banco (ex.: rpc_coletor_armz_documento_cancelado). Sem ela, a checagem inicial lê
   * documento_entrada (como na conferência de entrada).
   */
  verificar?: () => Promise<CancelamentoNotificacao | null>;
}

/**
 * Aviso de documento de entrada cancelado: checagem inicial + Realtime em notificacao_painel. Aceita uma NF ou
 * todas as NFs do movimento (11/12/2026, a armazenagem vigia todas).
 */
export function useCancelamentoListener(
  documentos: string | string[] | null,
  tenantId: string | null,
  opcoes?: OpcoesCancelamentoListener,
) {
  const ids = (Array.isArray(documentos) ? documentos : documentos ? [documentos] : []).filter(Boolean);
  const chave = ids.join(",");
  const documentoEntradaId = ids[0] ?? null;
  const verificar = opcoes?.verificar;
  const [cancelamento, setCancelamento] = useState<CancelamentoNotificacao | null>(null);

  const limpar = useCallback(() => setCancelamento(null), []);

  useEffect(() => {
    if (!documentoEntradaId) return;
    let ativo = true;
    const lista = chave.split(",");

    // 1) Verificação inicial — documento já cancelado antes de abrir a tela
    (async () => {
      if (verificar) {
        try {
          const achado = await verificar();
          if (ativo && achado) setCancelamento(achado);
        } catch {
          // silencioso — o Realtime cobre o restante
        }
        return;
      }
      try {
        let query = supabase
          .from("documento_entrada")
          .select("id, status, cancelamento_motivo, cancelamento_origem, numero_nota")
          .eq("id", documentoEntradaId)
          .in("status", [8, 9]);
        if (tenantId) query = query.eq("tenant_id", tenantId);
        const { data } = (await query.maybeSingle()) as { data: DocumentoCanceladoLinha | null };
        if (ativo && data) {
          setCancelamento({
            documentoEntradaId: data.id,
            numeroNota: data.numero_nota || "",
            motivo: data.cancelamento_motivo || "Cancelamento solicitado",
            origem: data.cancelamento_origem || "ERP",
            estagio: "",
          });
        }
      } catch {
        // silencioso — o Realtime cobre o restante
      }
    })();

    // 2) Realtime
    const channel = supabase
      .channel(`cancelamento-doc-${lista.length === 1 ? documentoEntradaId : `${documentoEntradaId}+${lista.length - 1}`}`)
      .on(
        "postgres_changes",
        {
          event: "INSERT",
          schema: "public",
          table: "notificacao_painel",
          filter: lista.length === 1 ? `referencia_id=eq.${documentoEntradaId}` : `referencia_id=in.(${lista.join(",")})`,
        },
        (payload) => {
          const row = payload.new as NotificacaoLinha;
          if (row?.tipo !== "ALERTA_CANCELAMENTO") return;
          if (row?.referencia_tipo !== "documento_entrada") return;
          let dados: DadosNotificacao = {};
          try {
            dados = (typeof row.dados === "string" ? JSON.parse(row.dados) : row.dados) || {};
          } catch {
            dados = {};
          }
          setCancelamento({
            documentoEntradaId: row.referencia_id,
            numeroNota: dados.numero_nota || "",
            motivo: dados.motivo || "Cancelamento solicitado",
            origem: dados.origem || "ERP",
            estagio: dados.estagio || "",
          });
        },
      )
      .subscribe();

    return () => {
      ativo = false;
      supabase.removeChannel(channel);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps -- a lista entra pela chave; verificar é estável por tela
  }, [chave, tenantId]);

  return { cancelamento, limpar };
}

/** Verificação pré-ação: true se o documento estiver cancelado (status 8 ou 9). */
export async function documentoEntradaCancelado(
  documentoEntradaId: string | null,
  tenantId: string | null,
): Promise<boolean> {
  if (!documentoEntradaId) return false;
  try {
    let query = supabase
      .from("documento_entrada")
      .select("status")
      .eq("id", documentoEntradaId);
    if (tenantId) query = query.eq("tenant_id", tenantId);
    const { data } = await query.maybeSingle();
    return !!data && (data.status === 8 || data.status === 9);
  } catch {
    return false;
  }
}
