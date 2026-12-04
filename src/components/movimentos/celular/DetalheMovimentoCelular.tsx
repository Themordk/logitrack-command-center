import { useEffect, useState } from "react";
import { ScrollDetalheContext } from "./detalheMovimento";
import { ChevronLeft } from "lucide-react";
import { Button } from "@/components/ui/button";
import { StatusPill, type Tone } from "@/components/ds";
import { cn } from "@/lib/utils";

/**
 * Detalhe de um movimento em tela cheia no celular (abaixo de 768 px), por cima
 * da lista — que continua montada, então voltar não refaz a consulta nem perde a
 * rolagem. Cabeçalho com Voltar, identificação e selo; o conteúdo rola; a barra de
 * ações (BarraAcoesCelular) fica presa à base, por cima.
 */
export function DetalheMovimentoCelular({ rotulo, selo, acaoCabecalho, onVoltar, reservarBarra, children }: {
  rotulo: string;
  selo?: { rotulo: string; tom: Tone } | null;
  /** Ação discreta à direita do cabeçalho (ex.: Atualizar). */
  acaoCabecalho?: React.ReactNode;
  onVoltar: () => void;
  /** Deixa espaço no fim para a barra de ações não cobrir o último cartão. */
  reservarBarra?: boolean;
  children: React.ReactNode;
}) {
  const [scrollEl, setScrollEl] = useState<HTMLDivElement | null>(null);

  // A página atrás não rola enquanto o detalhe está aberto.
  useEffect(() => {
    const anterior = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    return () => { document.body.style.overflow = anterior; };
  }, []);

  return (
    <div role="dialog" aria-modal="true" aria-label={`Detalhe do ${rotulo}`} className="fixed inset-0 z-50 flex flex-col bg-background md:hidden">
      <header className="flex shrink-0 items-center gap-1 border-b border-border bg-card px-1 pt-[env(safe-area-inset-top)]">
        <Button variant="ghost" className="h-11 gap-1 px-2" onClick={onVoltar}>
          <ChevronLeft aria-hidden="true" />
          Voltar
        </Button>
        <h2 className="min-w-0 flex-1 truncate font-mono text-heading-sm text-foreground">{rotulo}</h2>
        {selo && <StatusPill tone={selo.tom}>{selo.rotulo}</StatusPill>}
        {acaoCabecalho}
      </header>
      <div ref={setScrollEl} className={cn("relative flex-1 overflow-y-auto overscroll-contain", reservarBarra && "pb-28")}>
        <ScrollDetalheContext.Provider value={scrollEl}>{children}</ScrollDetalheContext.Provider>
      </div>
    </div>
  );
}

/** Três números alinhados do topo do detalhe (Esperado · Conferido · Armazenado). */
export function ResumoNumeros({ numeros, contexto }: {
  numeros: { rotulo: string; valor: string; tom?: "danger" | "warning" }[];
  contexto?: React.ReactNode;
}) {
  return (
    <div className="space-y-3 border-b border-border bg-card px-4 py-3">
      <dl className="grid grid-cols-3 gap-2 text-center">
        {numeros.map((n) => (
          <div key={n.rotulo} className="min-w-0">
            <dd className={cn("text-heading font-semibold tabular-nums", n.tom === "danger" ? "text-danger" : n.tom === "warning" ? "text-warning" : "text-foreground")}>{n.valor}</dd>
            <dt className="text-caption text-muted-foreground">{n.rotulo}</dt>
          </div>
        ))}
      </dl>
      {contexto && <p className="line-clamp-2 text-caption text-muted-foreground">{contexto}</p>}
    </div>
  );
}

export interface AlertaMovimento {
  chave: string;
  texto: string;
  tom: "danger" | "warning";
  /** Tocar aplica o filtro de itens correspondente. */
  onClick?: () => void;
}

/** Alertas do movimento, um por linha, só quando existem. */
export function AlertasMovimento({ alertas }: { alertas: AlertaMovimento[] }) {
  if (alertas.length === 0) return null;
  return (
    <ul aria-label="Alertas do movimento" className="space-y-1 border-b border-border px-2 py-2">
      {alertas.map((a) => {
        const conteudo = (
          <>
            <span aria-hidden="true" className={cn("h-2 w-2 shrink-0 rounded-full", a.tom === "danger" ? "bg-danger" : "bg-warning")} />
            <span className="min-w-0 flex-1 text-left">{a.texto}</span>
          </>
        );
        return (
          <li key={a.chave}>
            {a.onClick ? (
              <Button variant="ghost" className="h-11 w-full justify-start gap-2 px-2 text-body-sm font-normal hover:bg-muted hover:text-foreground" onClick={a.onClick}>
                {conteudo}
              </Button>
            ) : (
              <div className="flex min-h-11 items-center gap-2 px-2 text-body-sm">{conteudo}</div>
            )}
          </li>
        );
      })}
    </ul>
  );
}
