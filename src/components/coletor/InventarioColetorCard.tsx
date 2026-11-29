import type { ReactNode } from "react";
import { Boxes, CalendarDays, ListChecks, UserRound } from "lucide-react";
import { StatusPill } from "@/components/ds";
import { cn } from "@/lib/utils";
import {
  EXECUCAO_COLETOR, linhaAndamento, linhaEscopo, statusColetor, textoPlanejado,
  type InventarioCardColetor,
} from "@/modules/inventario/inventarioColetorLista";

interface Props {
  inv: InventarioCardColetor;
  /** Quem está com o inventário (null = ninguém); sem sinal não se sabe e a linha some. */
  operadorNome: string | null;
  atribuidoAoUsuario: boolean;
  mostrarDisponivel: boolean;
  selecionado: boolean;
  onClick: () => void;
}

function Linha({ icone, children, className, quebra }: { icone: ReactNode; children: ReactNode; className?: string; quebra?: boolean }) {
  return (
    <div className={cn("flex min-w-0 gap-2 text-body text-muted-foreground", quebra ? "items-start" : "items-center", className)}>
      <span className={cn("shrink-0", quebra && "mt-0.5")} aria-hidden="true">{icone}</span>
      <span className={quebra ? "min-w-0" : "truncate"}>{children}</span>
    </div>
  );
}

/**
 * Card de inventário no coletor, no padrão do card de onda da separação: número em mono,
 * selos no topo (tipo de execução e status), "Com você / Com / Disponível para assumir",
 * o que será contado e o andamento. Selecionado, mostra a descrição e o efeito no estoque.
 */
export function InventarioColetorCard({ inv, operadorNome, atribuidoAoUsuario, mostrarDisponivel, selecionado, onClick }: Props) {
  const d = inv.card;
  const st = statusColetor(inv.status);
  const exec = d?.tipo_execucao ? EXECUCAO_COLETOR[d.tipo_execucao] : undefined;
  const andamento = linhaAndamento(inv, d);
  const planejado = textoPlanejado(d);
  const icone = "h-4 w-4";

  return (
    <button
      type="button"
      aria-pressed={selecionado}
      onClick={onClick}
      className={cn(
        "flex w-full shrink-0 flex-col gap-2 rounded-lg border p-4 text-left transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring",
        selecionado ? "border-primary bg-primary/10" : atribuidoAoUsuario ? "border-success/40 bg-card" : "border-border bg-card",
      )}
    >
      <div className="flex flex-wrap items-center justify-between gap-2">
        <span className="font-mono text-heading-sm text-foreground tabular-nums">Inventário #{inv.numero_inventario}</span>
        <div className="flex flex-wrap items-center gap-2">
          {exec && <StatusPill tone="neutral" dot={false} className="h-7 text-body">{exec.rotulo}</StatusPill>}
          <StatusPill tone={st.tom} className="h-7 text-body">{st.rotulo}</StatusPill>
        </div>
      </div>

      {operadorNome ? (
        <Linha icone={<UserRound className={icone} />} className={atribuidoAoUsuario ? "text-success" : undefined}>
          {atribuidoAoUsuario ? "Com você: " : "Com: "}
          <span className={cn("font-medium", !atribuidoAoUsuario && "text-foreground")}>{operadorNome}</span>
        </Linha>
      ) : mostrarDisponivel ? (
        <Linha icone={<UserRound className={icone} />} className="text-primary">Disponível para assumir</Linha>
      ) : null}

      <Linha icone={<Boxes className={icone} />}>
        <span className="text-foreground">{linhaEscopo(inv, d)}</span>
      </Linha>

      {andamento && (
        <Linha icone={<ListChecks className={icone} />} quebra>
          <span className="tabular-nums">{andamento}</span>
        </Linha>
      )}

      {selecionado && (d?.descricao || exec || planejado) && (
        <div className="flex flex-col gap-1 border-t border-border pt-2 text-body text-muted-foreground">
          {d?.descricao && <span className="text-foreground">{d.descricao}</span>}
          {exec && <span>{exec.efeito}</span>}
          {planejado && (
            <span className="flex items-center gap-2"><CalendarDays className={icone} aria-hidden="true" />{planejado}</span>
          )}
        </div>
      )}
    </button>
  );
}
