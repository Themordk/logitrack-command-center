import type { ReactNode } from "react";
import { Lock } from "lucide-react";
import { EmptyState } from "@/components/ds";
import { Button } from "@/components/ui/button";
import { useOcorrenciaAcesso, type OcorrenciaAcao, type OcorrenciaArea } from "./ocorrenciaAcesso";

interface Props {
  area: OcorrenciaArea;
  acao?: OcorrenciaAcao;
  children: ReactNode;
  onNavigate?: (path: string) => void;
}

/** Envolve rotas do módulo Ocorrências. A trava real é no banco (fn_ocorrencia_acesso e RLS). */
export function OcorrenciaGate({ area, acao = "READ", children, onNavigate }: Props) {
  const { pode, carregando, rotaInicial } = useOcorrenciaAcesso();
  if (carregando) return null;
  if (pode(area, acao)) return <>{children}</>;

  return (
    <div className="px-6 py-6" data-testid="ocorrencias-sem-acesso">
      <EmptyState
        icon={Lock}
        title="Acesso restrito"
        description="Seu perfil não tem acesso a esta área do módulo de Ocorrências. Fale com o administrador do sistema."
        action={
          onNavigate && (
            <Button variant="outline" size="sm" onClick={() => onNavigate(rotaInicial ?? "/")}>
              {rotaInicial ? "Ir para o que posso ver" : "Voltar ao início"}
            </Button>
          )
        }
      />
    </div>
  );
}
