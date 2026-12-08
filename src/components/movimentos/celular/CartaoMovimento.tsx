import { StatusPill, type Tone } from "@/components/ds";
import { cn } from "@/lib/utils";
import { BarraProgressoMovimento } from "./BarraProgressoMovimento";

export interface CartaoMovimentoProps {
  /** "MOV-153" ou "Onda 98". */
  rotulo: string;
  selo: { rotulo: string; tom: Tone };
  /** Selos extras na 1ª linha (ex.: "1 com erro ERP"). */
  selosExtras?: React.ReactNode;
  parceiro: string;
  /** "Conferido 118/120 · Armazenado 0/120". */
  progressoTexto: string;
  fracEtapa: number;
  fracFinal: number;
  /** Responsável · box · hora. */
  rodape?: React.ReactNode;
  ativo?: boolean;
  onAbrir: () => void;
  /** Pré-carrega o detalhe no primeiro toque (o clique chega ~100 ms depois). */
  onPreCarregar?: () => void;
}

/**
 * Cartão de um movimento na lista do celular (entrada e onda): no máximo 4 linhas
 * — identificação + selo, parceiro, progresso com barra, rodapé. Tocar abre o detalhe.
 */
export function CartaoMovimento({
  rotulo, selo, selosExtras, parceiro, progressoTexto, fracEtapa, fracFinal, rodape, ativo, onAbrir, onPreCarregar,
}: CartaoMovimentoProps) {
  return (
    <article
      role="button"
      tabIndex={0}
      aria-label={`${rotulo}, ${selo.rotulo}, ${parceiro}`}
      onClick={onAbrir}
      onPointerDown={onPreCarregar}
      onKeyDown={(e) => {
        if (e.key === "Enter" || e.key === " ") { e.preventDefault(); onAbrir(); }
      }}
      className={cn(
        "cursor-pointer space-y-2 rounded-lg border bg-card p-3 transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring",
        ativo ? "border-primary bg-primary/5" : "border-border",
      )}
    >
      <div className="flex items-center gap-2">
        <span className="min-w-0 flex-1 truncate font-mono text-body font-medium text-foreground">{rotulo}</span>
        <StatusPill tone={selo.tom}>{selo.rotulo}</StatusPill>
      </div>
      {selosExtras && <div className="flex flex-wrap items-center gap-1">{selosExtras}</div>}
      <p className="truncate text-body-sm text-foreground">{parceiro}</p>
      <div className="space-y-1.5">
        <p className="text-caption text-muted-foreground tabular-nums">{progressoTexto}</p>
        <BarraProgressoMovimento fracEtapa={fracEtapa} fracFinal={fracFinal} rotulo={progressoTexto} />
      </div>
      {rodape && <p className="truncate text-caption text-muted-foreground tabular-nums">{rodape}</p>}
    </article>
  );
}
