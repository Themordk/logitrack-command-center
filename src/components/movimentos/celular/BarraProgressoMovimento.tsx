import { cn } from "@/lib/utils";

/**
 * Progresso de um movimento em duas faixas sobre o esperado: a primeira etapa
 * (conferido na entrada, separado na onda) em tom neutro e a etapa final
 * (armazenado / conferido) em success. É dado da lista, não enfeite.
 */
export function BarraProgressoMovimento({ fracEtapa, fracFinal, rotulo, className }: {
  /** 0–1: primeira etapa sobre o esperado. */
  fracEtapa: number;
  /** 0–1: etapa final sobre o esperado. */
  fracFinal: number;
  /** Texto para leitor de tela ("Conferido 118 de 120, armazenado 0 de 120"). */
  rotulo: string;
  className?: string;
}) {
  const pct = (f: number) => `${Math.round(Math.max(0, Math.min(1, f)) * 100)}%`;
  return (
    <div role="img" aria-label={rotulo} className={cn("relative h-1.5 w-full overflow-hidden rounded-full bg-muted", className)}>
      <div className="absolute inset-y-0 left-0 rounded-full bg-muted-foreground/40" style={{ width: pct(fracEtapa) }} />
      <div className="absolute inset-y-0 left-0 rounded-full bg-success" style={{ width: pct(fracFinal) }} />
    </div>
  );
}
