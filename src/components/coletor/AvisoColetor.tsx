import { StatusPill } from "@/components/ds";
import { cn } from "@/lib/utils";

interface Props {
  tom: "warning" | "danger" | "info";
  titulo: string;
  children?: React.ReactNode;
}

/** Quadro de aviso do coletor: selo com o estado e o texto do que fazer. Mesmo desenho do abastecimento. */
export function AvisoColetor({ tom, titulo, children }: Props) {
  return (
    <section role={tom === "danger" ? "alert" : "status"}
      className={cn("flex flex-col gap-1 rounded-lg border p-4",
        tom === "danger" ? "border-danger/40 bg-danger/10" : tom === "warning" ? "border-warning/40 bg-warning/10" : "border-info/40 bg-info/10")}>
      <span className="self-start"><StatusPill tone={tom}>{titulo}</StatusPill></span>
      {children}
    </section>
  );
}

/** Recusa vinda do banco: título, detalhe (endereço, HU, quantidade) e o que fazer. */
export interface RecusaColetor { titulo: string; detalhe?: string; instrucao?: string }

export function RecusaAviso({ recusa, titulo = "Não gravou" }: { recusa: RecusaColetor; titulo?: string }) {
  return (
    <AvisoColetor tom="danger" titulo={titulo}>
      <p className="text-body text-foreground">{recusa.titulo}</p>
      {recusa.detalhe && <p className="whitespace-pre-line text-body text-foreground">{recusa.detalhe}</p>}
      {recusa.instrucao && <p className="text-body text-muted-foreground">{recusa.instrucao}</p>}
    </AvisoColetor>
  );
}
