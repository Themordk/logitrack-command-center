import { SlidersHorizontal } from "lucide-react";
import { cn } from "@/lib/utils";

interface Props {
  onClick: () => void;
  activeCount?: number;
}

/** Botão "Filtros (N)" das listas do coletor: 48 px, com o número de filtros aplicados no próprio rótulo. */
export function FilterListButton({ onClick, activeCount = 0 }: Props) {
  const active = activeCount > 0;
  return (
    <button
      type="button"
      onClick={onClick}
      aria-label={active ? `Filtros, ${activeCount} aplicados` : "Filtros"}
      className={cn(
        "flex h-12 shrink-0 items-center gap-2 rounded-md border px-3 text-body font-medium transition-colors",
        active ? "border-warning/50 bg-warning/10 text-warning" : "border-border bg-card text-foreground",
      )}
    >
      <SlidersHorizontal className="h-5 w-5" aria-hidden />
      Filtros{active && ` (${activeCount})`}
    </button>
  );
}
