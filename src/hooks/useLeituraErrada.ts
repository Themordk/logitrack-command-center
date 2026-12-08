import { useCallback } from "react";
import { toast } from "sonner";
import { useTenant } from "@/contexts/TenantContext";
import { useOfflineAction } from "@/hooks/useOfflineAction";
import { avisoDoDisparo, montarContextoLeitura, type ContextoLeitura, type EventoLeitura, type RespostaDisparo } from "@/lib/ocorrenciaColetor";

/**
 * Avisa o banco de uma leitura errada (Ocorrências Fase 2). Não espera nem lança erro:
 * a tela continua com o aviso dela; o banco decide se vira ocorrência.
 */
export function useLeituraErrada() {
  const { empresaId, armazemId } = useTenant();
  const { execute } = useOfflineAction();

  return useCallback(
    (evento: EventoLeitura, ctx: ContextoLeitura) => {
      const empresa = empresaId ?? localStorage.getItem("core_empresa_id");
      if (!empresa) return;
      const armazem = armazemId ?? localStorage.getItem("core_armazem_id");
      const params = {
        p_evento_codigo: evento,
        p_contexto: montarContextoLeitura({ empresaId: empresa, armazemId: armazem }, ctx),
      };
      void execute("fn_ocorrencia_disparar", params)
        .then((r) => {
          if (!r.success) {
            console.warn("[ocorrencia] leitura errada não registrada", evento, r.data);
            return;
          }
          const aviso = avisoDoDisparo(r.data as RespostaDisparo);
          if (aviso) toast.info(aviso);
        })
        .catch((err) => console.warn("[ocorrencia] leitura errada não registrada", evento, err));
    },
    [empresaId, armazemId, execute],
  );
}
