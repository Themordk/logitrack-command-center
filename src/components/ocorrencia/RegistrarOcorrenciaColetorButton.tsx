import { useState } from "react";
import { AlertTriangle } from "lucide-react";
import { ActionButton } from "@/components/coletor/ActionButton";
import type { OcorrenciaContexto } from "./RegistrarOcorrenciaModal";
import { OcorrenciaBottomSheet } from "./OcorrenciaBottomSheet";
import { useOcorrenciaPonto } from "@/hooks/useOcorrenciaPonto";
import type { PontoColetor } from "@/lib/ocorrenciaColetor";

interface Props {
  contexto: OcorrenciaContexto;
  onSuccess?: (resultado: { ocorrencia_id: string; numero_ocorrencia: number }) => void;
  label?: string;
  /** Área do coletor: o botão some quando o ponto está desligado (Ocorrências Fase 2). */
  ponto?: PontoColetor;
}

export function RegistrarOcorrenciaColetorButton({ contexto, onSuccess, label = "Registrar ocorrência", ponto }: Props) {
  const [open, setOpen] = useState(false);
  const visivel = useOcorrenciaPonto(ponto);
  if (!visivel) return null;

  return (
    <>
      <ActionButton onClick={() => setOpen(true)} variant="warning">
        <AlertTriangle size={18} /> {label}
      </ActionButton>

      <OcorrenciaBottomSheet
        open={open}
        onClose={() => setOpen(false)}
        contexto={contexto}
        onSuccess={onSuccess}
      />
    </>
  );
}
