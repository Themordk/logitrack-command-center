import { useEffect } from "react";
import { StatusPill } from "@/components/ds";
import { ActionButton } from "./ActionButton";
import { useFeedback } from "@/hooks/useFeedback";

export interface CancelamentoOverlayProps {
  titulo: string;
  mensagem: string;
  detalhes: {
    numeroNota: string;
    motivo: string;
    origem: string;
    infoAdicional?: { label: string; valor: string };
  };
  textoBotao?: string;
  redirectPath: string;
  onNavigate: (path: string) => void;
}

export function CancelamentoOverlay({
  titulo,
  mensagem,
  detalhes,
  textoBotao = "Entendi",
  redirectPath,
  onNavigate,
}: CancelamentoOverlayProps) {
  const { error } = useFeedback();

  useEffect(() => {
    error();
  }, [error]);

  const linhas: { label: string; valor: string }[] = [
    { label: "Motivo", valor: detalhes.motivo },
    { label: "Origem", valor: detalhes.origem },
    ...(detalhes.infoAdicional
      ? [{ label: detalhes.infoAdicional.label, valor: detalhes.infoAdicional.valor }]
      : []),
  ];

  return (
    <div
      className="fixed inset-0 z-[120] flex flex-col items-center justify-center bg-background/95 px-4"
      role="alertdialog"
      aria-modal="true"
      aria-label={titulo}
    >
      <section className="flex w-full max-w-sm flex-col gap-3 rounded-lg border border-danger/40 bg-card p-4 shadow-overlay">
        <span className="self-start"><StatusPill tone="danger">Documento cancelado</StatusPill></span>
        <h2 className="text-heading-sm text-foreground">{titulo}</h2>
        <p className="text-body text-muted-foreground">
          {detalhes.numeroNota
            ? mensagem.split(detalhes.numeroNota).flatMap((parte, i) =>
                i === 0
                  ? [parte]
                  : [
                      <span key={`nf-${i}`} className="font-mono font-medium text-foreground">
                        {detalhes.numeroNota}
                      </span>,
                      parte,
                    ],
              )
            : mensagem}
        </p>
        <dl className="flex flex-col divide-y divide-border rounded-lg border border-border px-3">
          {linhas.map((l) => (
            <div key={l.label} className="flex items-start justify-between gap-3 py-2">
              <dt className="text-body text-muted-foreground">{l.label}</dt>
              <dd className="text-right font-mono text-body text-foreground">{l.valor}</dd>
            </div>
          ))}
        </dl>
        <ActionButton onClick={() => onNavigate(redirectPath)}>{textoBotao}</ActionButton>
      </section>
    </div>
  );
}
