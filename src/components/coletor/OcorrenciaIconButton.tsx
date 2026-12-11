import { useState } from "react";
import { AlertTriangle } from "lucide-react";
import type { OcorrenciaContexto } from "@/components/ocorrencia/RegistrarOcorrenciaModal";
import { OcorrenciaBottomSheet } from "@/components/ocorrencia/OcorrenciaBottomSheet";

interface Props { contexto: OcorrenciaContexto; }

export function OcorrenciaIconButton({ contexto }: Props) {
  const [open, setOpen] = useState(false);
  return (
    <>
      <button
        type="button"
        onClick={() => setOpen(true)}
        aria-label="Registrar ocorrência"
        title="Registrar ocorrência"
        className="flex h-12 w-12 shrink-0 items-center justify-center rounded-md border border-border text-muted-foreground transition-colors active:bg-muted"
      >
        <AlertTriangle className="h-5 w-5" aria-hidden="true" />
      </button>
      <OcorrenciaBottomSheet open={open} onClose={() => setOpen(false)} contexto={contexto} />
    </>
  );
}
