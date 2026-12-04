import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";

export interface OpcaoChip<V extends string> {
  valor: V;
  rotulo: string;
  /** Quantidade ao lado do rótulo; sem ela, só o rótulo. */
  contagem?: number;
}

/**
 * Filtro rápido em chips com rolagem horizontal (um toque troca o filtro).
 * Usado na lista de movimentos (status) e nos itens do detalhe (situação).
 */
export function ChipsFiltro<V extends string>({ opcoes, valor, onChange, rotulo, compacto, className }: {
  opcoes: OpcaoChip<V>[];
  valor: V;
  onChange: (v: V) => void;
  /** Nome do grupo para leitor de tela. */
  rotulo: string;
  /** Desktop: chips de 32 px, sem rolagem (quebram linha). */
  compacto?: boolean;
  className?: string;
}) {
  return (
    <div role="group" aria-label={rotulo} className={cn(compacto ? "flex flex-wrap gap-2" : "-mx-1 flex gap-2 overflow-x-auto px-1 pb-1 [scrollbar-width:none]", className)}>
      {opcoes.map((o) => {
        const ativo = o.valor === valor;
        return (
          <Button
            key={o.valor}
            type="button"
            size="sm"
            variant={ativo ? "secondary" : "outline"}
            aria-pressed={ativo}
            onClick={() => onChange(o.valor)}
            className={cn(compacto ? "h-8 px-3" : "h-11 px-4", "shrink-0 rounded-full font-normal", ativo && "border border-primary/40 font-medium")}
          >
            {o.rotulo}
            {o.contagem != null && <span className="tabular-nums text-muted-foreground">{o.contagem.toLocaleString("pt-BR")}</span>}
          </Button>
        );
      })}
    </div>
  );
}
