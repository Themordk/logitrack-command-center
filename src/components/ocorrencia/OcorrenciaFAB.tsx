import { useState } from "react";
import { AlertTriangle } from "lucide-react";
import { useOcorrenciaColetorContext } from "@/contexts/OcorrenciaColetorContext";
import { useOcorrenciaPonto } from "@/hooks/useOcorrenciaPonto";
import { OcorrenciaBottomSheet } from "./OcorrenciaBottomSheet";

/**
 * Botão flutuante do coletor para registrar ocorrência. A tela liga com setFabVisivel(true, ponto);
 * a área (ponto) pode ser desligada em Ocorrências › Regras automáticas (Fase 2).
 */
export function OcorrenciaFAB() {
  const { contexto, fabVisivel, fabPonto } = useOcorrenciaColetorContext();
  const pontoLigado = useOcorrenciaPonto(fabPonto);
  const [open, setOpen] = useState(false);

  if (!fabVisivel || !pontoLigado) return null;

  return (
    <>
      <button
        type="button"
        onClick={() => setOpen(true)}
        aria-label="Registrar ocorrência"
        className="fixed bottom-20 right-4 z-40 flex h-14 w-14 items-center justify-center rounded-lg bg-warning text-warning-foreground shadow-overlay transition-colors active:bg-warning/80"
      >
        <AlertTriangle className="h-6 w-6" aria-hidden="true" />
      </button>

      <OcorrenciaBottomSheet open={open} onClose={() => setOpen(false)} contexto={contexto} />
    </>
  );
}
