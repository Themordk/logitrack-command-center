import { cn } from "@/lib/utils";
import { toneDot, toneSubtle, type Tone } from "./tones";

interface StatusPillProps {
  tone: Tone;
  /** Rótulo em caixa de frase: "Em conferência", não "EM CONFERÊNCIA" nem "Em Conferência". */
  children: React.ReactNode;
  /** Ponto colorido antes do rótulo (padrão: sim). */
  dot?: boolean;
  className?: string;
  title?: string;
  /** "coletor": 28px de altura e texto de 14px (mínimo do coletor). Padrão: web (24px, 12px). */
  tamanho?: "padrao" | "coletor";
}

/**
 * Selo de status do design system. Toda tela mostra status com ele (ou com um
 * componente de domínio que o use por dentro), nunca com classes de cor soltas.
 */
export function StatusPill({ tone, children, dot = true, className, title, tamanho = "padrao" }: StatusPillProps) {
  return (
    <span
      title={title}
      className={cn(
        "inline-flex items-center gap-1.5 whitespace-nowrap rounded-full border font-medium",
        tamanho === "coletor" ? "h-7 px-2.5 text-body" : "h-6 px-2 text-caption",
        toneSubtle[tone],
        className,
      )}
    >
      {dot && <span aria-hidden="true" className={cn("shrink-0 rounded-full", tamanho === "coletor" ? "h-2 w-2" : "h-1.5 w-1.5", toneDot[tone])} />}
      {children}
    </span>
  );
}
