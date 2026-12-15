import { useState } from "react";
import { AlertTriangle } from "lucide-react";
import { Button } from "@/components/ui/button";
import { OcorrenciaBottomSheet } from "./OcorrenciaBottomSheet";
import type { OcorrenciaContexto } from "./RegistrarOcorrenciaModal";

interface Props {
  /** Contexto da tela (etapa, produto, documento), o mesmo que a página publica para o FAB. */
  contexto: OcorrenciaContexto;
}

/**
 * Registrar ocorrência a partir do rodapé fixo (StickyFooter) das telas do coletor.
 * Nas telas com rodapé, substitui o OcorrenciaFAB, que flutuava sobre a lista
 * (revisão de 15/12/2026 para coletores de tela pequena).
 */
export function OcorrenciaRodapeButton({ contexto }: Props) {
  const [open, setOpen] = useState(false);
  return (
    <>
      <Button
        type="button"
        variant="outline"
        aria-label="Registrar ocorrência"
        title="Registrar ocorrência"
        onClick={() => setOpen(true)}
        className="h-[52px] w-[52px] shrink-0 border-warning/40 bg-warning/10 text-warning hover:bg-warning/10 hover:text-warning"
      >
        <AlertTriangle className="h-5 w-5" aria-hidden />
      </Button>
      <OcorrenciaBottomSheet open={open} onClose={() => setOpen(false)} contexto={contexto} />
    </>
  );
}
