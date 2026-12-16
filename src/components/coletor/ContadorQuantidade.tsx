import { useEffect, useState } from "react";
import { Minus, Plus } from "lucide-react";
import { lerQuantidade } from "@/lib/quantidadeCaixa";

interface Props {
  id: string;
  rotulo: string;
  valor: number;
  onChange: (v: number) => void;
  /** Aceita vírgula (peso variável). */
  decimal?: boolean;
  max?: number;
}

/** Campo de quantidade do coletor: − e + de 72 px e número grande, para usar de luva. */
export function ContadorQuantidade({ id, rotulo, valor, onChange, decimal = false, max }: Props) {
  const [texto, setTexto] = useState(String(valor).replace(".", ","));
  useEffect(() => {
    if (lerQuantidade(texto) !== valor) setTexto(String(valor).replace(".", ","));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [valor]);
  const limitar = (v: number) => (max != null ? Math.min(max, v) : v);
  const digitar = (bruto: string) => {
    const limpo = decimal ? bruto.replace(/[^\d,.]/g, "").replace(".", ",").replace(/,(?=.*,)/g, "") : bruto.replace(/\D/g, "");
    setTexto(limpo);
    const v = lerQuantidade(limpo);
    onChange(Number.isFinite(v) ? v : 0);
  };
  return (
    <div className="flex flex-col gap-1.5">
      <label htmlFor={id} className="text-body text-muted-foreground">{rotulo}</label>
      <div className="flex items-center gap-2">
        <button type="button" aria-label={`Diminuir ${rotulo.toLowerCase()}`} onClick={() => onChange(Math.max(0, Math.ceil(valor) - 1))}
          className="flex h-[72px] w-[72px] shrink-0 items-center justify-center rounded-md border border-border bg-card text-foreground">
          <Minus className="h-5 w-5" aria-hidden />
        </button>
        <input id={id} inputMode={decimal ? "decimal" : "numeric"} value={texto} onChange={(e) => digitar(e.target.value)}
          className="h-[72px] min-w-0 flex-1 rounded-md border border-input bg-background text-center text-metric tabular-nums text-foreground focus:outline-none focus:ring-2 focus:ring-ring" />
        <button type="button" aria-label={`Aumentar ${rotulo.toLowerCase()}`} onClick={() => onChange(limitar(Math.floor(valor) + 1))}
          className="flex h-[72px] w-[72px] shrink-0 items-center justify-center rounded-md border border-border bg-card text-foreground">
          <Plus className="h-5 w-5" aria-hidden />
        </button>
      </div>
    </div>
  );
}
