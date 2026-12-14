import { useEffect, useRef, useState } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { supabase } from "@/integrations/supabase/client";
import { acompanhamentoKeys } from "./inventarioAcompanhamento.service";
import { apuracaoKeys } from "./inventarioApuracao.service";

/**
 * Tempo real da tela de acompanhamento: a cada endereço aberto, fechado ou descartado no
 * coletor (inventario_endereco_rodada, filtrado pelo inventário; o RLS limita ao tenant), a tela
 * busca de novo. A consulta a cada 10 s (refetchInterval) continua como garantia.
 * Devolve se o canal está conectado, para o indicador "Ao vivo".
 */
export function useAcompanhamentoTempoReal(inventarioId: string, ativo: boolean): boolean {
  const qc = useQueryClient();
  const [conectado, setConectado] = useState(false);
  const espera = useRef<ReturnType<typeof setTimeout> | null>(null);

  useEffect(() => {
    if (!ativo || !inventarioId) {
      setConectado(false);
      return;
    }
    const recarregar = () => {
      // várias leituras em sequência viram uma busca só
      if (espera.current) clearTimeout(espera.current);
      espera.current = setTimeout(() => {
        void qc.invalidateQueries({ queryKey: [...acompanhamentoKeys.todos, inventarioId] });
        void qc.invalidateQueries({ queryKey: [...apuracaoKeys.todos, inventarioId] });
      }, 600);
    };
    const canal = supabase
      .channel(`inventario-acompanhamento-${inventarioId}-${Math.random().toString(36).slice(2, 8)}`)
      .on(
        "postgres_changes",
        { event: "*", schema: "public", table: "inventario_endereco_rodada", filter: `inventario_id=eq.${inventarioId}` },
        recarregar,
      )
      .subscribe((status) => setConectado(status === "SUBSCRIBED"));
    return () => {
      if (espera.current) clearTimeout(espera.current);
      setConectado(false);
      void supabase.removeChannel(canal);
    };
  }, [qc, inventarioId, ativo]);

  return conectado;
}
