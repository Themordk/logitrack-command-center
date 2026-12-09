import { useEffect, useState } from "react";
import { X } from "lucide-react";
import type { RecebimentoFilters } from "@/hooks/useRecebimentoFilter";
import { EMPTY_RECEBIMENTO_FILTERS } from "@/hooks/useRecebimentoFilter";

interface Props {
  open: boolean;
  onClose: () => void;
  filters: RecebimentoFilters;
  tiposEntrada: string[];
  onApply: (f: RecebimentoFilters) => void;
  onClear: () => void;
}

const inputClass =
  "h-12 w-full rounded-md border border-input bg-background px-3 text-body text-foreground placeholder:text-muted-foreground outline-none focus:ring-2 focus:ring-ring";

export function FiltroRecebimentoSheet({ open, onClose, filters, tiposEntrada, onApply, onClear }: Props) {
  const [local, setLocal] = useState<RecebimentoFilters>(filters);

  useEffect(() => {
    if (open) setLocal(filters);
  }, [open, filters]);

  if (!open) return null;

  const aplicar = () => {
    onApply(local);
    onClose();
  };

  return (
    <div className="fixed inset-0 z-50 flex flex-col justify-end" role="dialog" aria-modal="true" aria-label="Filtros">
      <div className="absolute inset-0 bg-background/80" onClick={onClose} />
      <div className="relative flex max-h-[92vh] w-full flex-col gap-4 overflow-y-auto rounded-t-lg border-t border-border bg-card p-4 shadow-overlay">
        <div className="flex items-center justify-between">
          <h2 className="text-heading-sm text-foreground">Filtros</h2>
          <button type="button" onClick={onClose} aria-label="Fechar" className="-mr-2 flex h-12 w-12 items-center justify-center rounded-md text-muted-foreground">
            <X className="h-5 w-5" aria-hidden />
          </button>
        </div>

        <div className="flex flex-col gap-1.5">
          <label htmlFor="filtro-tipo" className="text-body font-medium text-foreground">Tipo de entrada</label>
          <select
            id="filtro-tipo"
            className={inputClass}
            value={local.tipoEntrada}
            onChange={(e) => setLocal({ ...local, tipoEntrada: e.target.value })}
          >
            <option value="">Todos</option>
            {tiposEntrada.map((t) => (
              <option key={t} value={t}>
                {t}
              </option>
            ))}
          </select>
        </div>

        <div className="flex flex-col gap-1.5">
          <label htmlFor="filtro-numero" className="text-body font-medium text-foreground">Nº do movimento</label>
          <input
            id="filtro-numero"
            className={`${inputClass} font-mono`}
            inputMode="numeric"
            placeholder="Ex.: 152"
            value={local.numeroMovimento}
            onChange={(e) => setLocal({ ...local, numeroMovimento: e.target.value })}
            onKeyDown={(e) => e.key === "Enter" && aplicar()}
          />
        </div>

        <div className="flex flex-col gap-1.5">
          <label htmlFor="filtro-nf" className="text-body font-medium text-foreground">Nº do documento (NF)</label>
          <input
            id="filtro-nf"
            className={`${inputClass} font-mono`}
            placeholder="Ex.: 171717"
            value={local.numeroDocumento}
            onChange={(e) => setLocal({ ...local, numeroDocumento: e.target.value })}
            onKeyDown={(e) => e.key === "Enter" && aplicar()}
          />
        </div>

        <div className="flex flex-col gap-1.5">
          <label htmlFor="filtro-parceiro" className="text-body font-medium text-foreground">Fornecedor / parceiro</label>
          <input
            id="filtro-parceiro"
            className={inputClass}
            placeholder="Nome ou razão social"
            autoCapitalize="characters"
            value={local.parceiro}
            onChange={(e) => setLocal({ ...local, parceiro: e.target.value })}
            onKeyDown={(e) => e.key === "Enter" && aplicar()}
          />
        </div>

        <div className="flex flex-col gap-2 pt-1">
          <button
            type="button"
            onClick={() => {
              setLocal(EMPTY_RECEBIMENTO_FILTERS);
              onClear();
              onClose();
            }}
            className="order-2 h-12 w-full rounded-md border border-border bg-background text-body font-medium text-foreground transition-colors"
          >
            Limpar filtros
          </button>
          <button
            type="button"
            onClick={aplicar}
            className="order-1 h-14 w-full rounded-md bg-primary text-body font-medium text-primary-foreground transition-colors"
          >
            Aplicar filtros
          </button>
        </div>
      </div>
    </div>
  );
}
