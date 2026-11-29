import { X } from "lucide-react";
import { ActionButton } from "./ActionButton";

interface Props {
  open: boolean;
  titulo: string;
  children?: React.ReactNode;
  /** Rótulo da ação: verbo + objeto ("Fechar endereço"). */
  confirmar: string;
  /** Rótulo de quem desiste ("Continuar lendo"). */
  voltar?: string;
  variante?: "primary" | "danger";
  carregando?: boolean;
  onConfirmar: () => void;
  onFechar: () => void;
}

/**
 * Confirmação do coletor (folha de baixo): uma pergunta, a ação principal embaixo
 * e a saída ao lado. Usa só tokens do design system.
 */
export function ConfirmacaoSheet({
  open, titulo, children, confirmar, voltar = "Voltar", variante = "primary", carregando, onConfirmar, onFechar,
}: Props) {
  if (!open) return null;
  return (
    <div className="fixed inset-0 z-50 flex flex-col justify-end" role="dialog" aria-modal="true" aria-label={titulo}>
      <div className="absolute inset-0 bg-background/80" onClick={() => !carregando && onFechar()} />
      <div className="relative flex max-h-[90vh] w-full flex-col gap-4 overflow-y-auto rounded-t-lg border-t border-border bg-card p-4 shadow-overlay">
        <div className="flex items-start justify-between gap-3">
          <h2 className="text-heading-sm text-foreground">{titulo}</h2>
          <button
            type="button"
            onClick={onFechar}
            disabled={carregando}
            aria-label="Fechar"
            className="-mr-2 -mt-2 flex h-11 w-11 shrink-0 items-center justify-center rounded-md text-muted-foreground transition-colors"
          >
            <X className="h-5 w-5" aria-hidden="true" />
          </button>
        </div>
        {children && <div className="flex flex-col gap-3 text-body text-muted-foreground">{children}</div>}
        <div className="flex flex-col gap-2">
          <ActionButton variant={variante} onClick={onConfirmar} loading={carregando}>{confirmar}</ActionButton>
          <ActionButton variant="secondary" onClick={onFechar} disabled={carregando}>{voltar}</ActionButton>
        </div>
      </div>
    </div>
  );
}
