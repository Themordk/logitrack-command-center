import { useEffect } from "react";
import { ColetorLayout } from "@/components/coletor/ColetorLayout";
import { ActionButton } from "@/components/coletor/ActionButton";
import { StatusPill } from "@/components/ds";
import { useOcorrenciaColetorContext } from "@/contexts/OcorrenciaColetorContext";
import { lerResultadoFinalizacao, textoDivergencia, textoEncerrarHUs, textoTotais } from "@/modules/recebimento/recebimentoColetor";

interface Props { onNavigate: (path: string) => void; }

/**
 * Fim da conferência de entrada (tela 13 do design de 09/12/2026): o que foi conferido e o que o banco
 * respondeu (divergência, armazenagem automática, envio pendente sem conexão) ficam na própria tela.
 */
export function RecebimentoConcluidoPage({ onNavigate }: Props) {
  const { setFabVisivel, setContexto } = useOcorrenciaColetorContext();
  useEffect(() => {
    setFabVisivel(true);
    setContexto({ etapa: "RECEBIMENTO" });
    return () => setFabVisivel(false);
  }, [setFabVisivel, setContexto]);

  const r = lerResultadoFinalizacao();
  const titulo = r?.numero ? `Movimento ${r.numero} conferido` : "Conferência finalizada";

  return (
    <ColetorLayout title="Conferência finalizada" onNavigate={onNavigate} showBack={false}>
      <div className="flex flex-1 flex-col gap-4">
        <section className="flex flex-col gap-3 rounded-lg border border-border bg-card p-4">
          <span className="self-start">
            {r?.offline
              ? <StatusPill tone="warning">Aguardando conexão</StatusPill>
              : <StatusPill tone="success">Finalizada</StatusPill>}
          </span>
          <h2 className="text-heading text-foreground">{titulo}</h2>
          {r && <p className="text-body text-foreground tabular-nums">{textoTotais(r)}</p>}
          {r?.offline && (
            <p className="text-body text-muted-foreground">A finalização foi salva no aparelho e será enviada quando a conexão voltar.</p>
          )}
          {r && textoEncerrarHUs(r.husFechadas ?? 0, r.husDescartadas ?? 0, true) && (
            <p className="text-body text-muted-foreground">{textoEncerrarHUs(r.husFechadas ?? 0, r.husDescartadas ?? 0, true)}</p>
          )}
          {r?.armazenagemAutomatica && (
            <p className="text-body text-muted-foreground">A armazenagem automática começou.</p>
          )}
        </section>

        {/* Conferência cega: só que houve divergência e quantos produtos, nunca quais nem as quantidades */}
        {r && !r.offline && (r.divergencia || r.divergentes > 0) && (
          <section className="flex flex-col gap-2 rounded-lg border border-danger/40 bg-danger/10 p-4">
            <span className="self-start"><StatusPill tone="danger">Com divergência</StatusPill></span>
            <p className="text-body text-foreground">{textoDivergencia(r.divergentes)} O supervisor revisa no Movimento de Entrada.</p>
          </section>
        )}

        <div className="mt-auto flex flex-col gap-2 pb-2">
          <ActionButton onClick={() => onNavigate("/coletor/home")} variant="secondary">Voltar ao início</ActionButton>
          <ActionButton onClick={() => onNavigate("/coletor/recebimento")}>Conferir outro movimento</ActionButton>
        </div>
      </div>
    </ColetorLayout>
  );
}
