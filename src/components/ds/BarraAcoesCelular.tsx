import { cn } from "@/lib/utils";

interface BarraAcoesCelularProps {
  /** Mostra a barra (ex.: só quando há itens selecionados). */
  aberta: boolean;
  /** Linha de contexto acima dos botões ("2 selecionados · Ver · Limpar"). */
  contexto?: React.ReactNode;
  /** Botões da barra: no máximo uma ação primária, à direita. */
  children: React.ReactNode;
  className?: string;
  /** Rótulo da região para leitores de tela. */
  "aria-label"?: string;
}

/**
 * Barra de ações presa à base da tela no celular (abaixo de 768 px), para a ação
 * principal ficar sempre a um toque. No desktop não aparece: a tela usa o PageHeader.
 * Quem usa reserva espaço no fim do conteúdo com `ESPACO_BARRA_CELULAR`.
 */
export function BarraAcoesCelular({ aberta, contexto, children, className, ...rest }: BarraAcoesCelularProps) {
  if (!aberta) return null;
  return (
    <div
      role="region"
      aria-label={rest["aria-label"] ?? "Ações"}
      className={cn(
        "fixed inset-x-0 bottom-0 z-40 border-t border-border bg-card px-3 pt-2 shadow-overlay md:hidden",
        "pb-[max(0.75rem,env(safe-area-inset-bottom))]",
        className,
      )}
    >
      {contexto && <div className="mb-2 flex items-center gap-2 text-body-sm text-muted-foreground">{contexto}</div>}
      <div className="flex items-center gap-2">{children}</div>
    </div>
  );
}
