import { useEffect, useRef, useState } from "react";
import { ColetorLayout } from "@/components/coletor/ColetorLayout";
import { ActionButton } from "@/components/coletor/ActionButton";
import { AlertTriangle } from "lucide-react";
import { StatusPill } from "@/components/ds";
import { lerContextoMovimento, linhaParceiroNF } from "@/modules/recebimento/recebimentoColetor";
import { confirmarVolumes } from "@/modules/recebimento/recebimentoService";
import { toast } from "sonner";
import { parseError } from "@/lib/errorMapper";
import { ResultDialog } from "@/components/feedback/ResultDialog";
import { useResultDialog } from "@/hooks/useResultDialog";
import { useOcorrenciaColetorContext } from "@/contexts/OcorrenciaColetorContext";

interface Props { onNavigate: (path: string) => void; }

export function RecebimentoVolumesPage({ onNavigate }: Props) {
  const { setFabVisivel, setContexto } = useOcorrenciaColetorContext();
  useEffect(() => {
    setFabVisivel(true);
    setContexto({ etapa: "RECEBIMENTO" });
    return () => setFabVisivel(false);
  }, [setFabVisivel, setContexto]);
  const result = useResultDialog({ coletorMode: true });
  const movimentoId = sessionStorage.getItem("coletor_movimento_id");
  const [volumeInput, setVolumeInput] = useState("");
  const [submitting, setSubmitting] = useState(false);
  const [divergencia, setDivergencia] = useState<{ esperados: number; contados: number } | null>(null);
  // Mesma operação em toda tentativa desta tela: se a resposta se perder, repetir não grava de novo
  const idOperacao = useRef(crypto.randomUUID());

  useEffect(() => {
    if (!movimentoId) {
      result.showWarning("Movimento não encontrado. Escolha o movimento de novo.");
      onNavigate("/coletor/recebimento");
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const handleConfirm = async () => {
    if (!movimentoId) return;
    const qtd = Number(volumeInput);
    if (!Number.isInteger(qtd) || qtd <= 0) {
      result.showWarning("Informe a quantidade de volumes recebidos: um número inteiro maior que zero.");
      return;
    }

    setSubmitting(true);
    try {
      // O banco grava, compara com a NF e, se não bater, deixa o movimento para o supervisor
      const r = await confirmarVolumes(movimentoId, qtd, idOperacao.current);
      if (r.situacao === "divergentes") {
        setDivergencia({ esperados: r.esperados, contados: r.contados });
        return;
      }
      toast.success(r.mensagem || "Volumes conferidos. Siga para os itens.");
      onNavigate("/coletor/recebimento/execucao");
    } catch (err: unknown) {
      result.showParsedError(parseError(err, "recebimento-volumes"));
    } finally {
      setSubmitting(false);
    }
  };

  const contexto = movimentoId ? lerContextoMovimento(movimentoId) : null;
  const cabecalhoMovimento = contexto && (
    <section className="flex flex-col gap-0.5 rounded-lg border border-border bg-card px-4 py-3">
      <span className="font-mono text-heading-sm text-foreground">Movimento {contexto.numero}</span>
      {linhaParceiroNF(contexto) && <span className="text-body text-muted-foreground">{linhaParceiroNF(contexto)}</span>}
    </section>
  );

  if (divergencia) {
    return (
      <ColetorLayout title="Volumes divergentes" onNavigate={onNavigate} showBack={false}>
        <div className="flex flex-1 flex-col gap-4">
          {cabecalhoMovimento}
          <section className="flex flex-col gap-3 rounded-lg border border-danger/40 bg-danger/10 p-4">
            <div className="flex items-center gap-3">
              <AlertTriangle className="h-6 w-6 shrink-0 text-danger" aria-hidden />
              <h2 className="text-heading-sm text-foreground">Os volumes não batem com a NF</h2>
            </div>
            <dl className="grid grid-cols-2 gap-2">
              <div className="rounded-lg border border-border bg-card p-3">
                <dt className="text-body text-muted-foreground">Esperados</dt>
                <dd className="font-mono text-metric text-foreground tabular-nums">{divergencia.esperados.toLocaleString("pt-BR")}</dd>
              </div>
              <div className="rounded-lg border border-border bg-card p-3">
                <dt className="text-body text-muted-foreground">Contados</dt>
                <dd className="font-mono text-metric text-danger tabular-nums">{divergencia.contados.toLocaleString("pt-BR")}</dd>
              </div>
            </dl>
            <p className="text-body text-foreground">
              O movimento ficou como <StatusPill tone="danger">Erro no transporte</StatusPill>. Um supervisor precisa
              liberar para a conferência continuar.
            </p>
          </section>
          <div className="mt-auto">
            <ActionButton onClick={() => onNavigate("/coletor/recebimento")} variant="secondary">
              Voltar ao recebimento
            </ActionButton>
          </div>
        </div>
      </ColetorLayout>
    );
  }

  return (
    <ColetorLayout title="Confirmar volumes" onNavigate={onNavigate} showBack backPath="/coletor/recebimento">
      <ResultDialog {...result.dialogProps} />
      <div className="flex flex-1 flex-col gap-4">
        {cabecalhoMovimento}
        <p className="text-body text-foreground">
          Conte os volumes que chegaram no veículo e informe o total antes de conferir os itens.
        </p>
        <div className="flex flex-col gap-1.5">
          <label htmlFor="volumes-recebidos" className="text-body font-medium text-foreground">Volumes recebidos</label>
          <input
            id="volumes-recebidos"
            type="number"
            inputMode="numeric"
            value={volumeInput}
            onChange={(e) => setVolumeInput(e.target.value)}
            placeholder="0"
            autoFocus
            className="h-[72px] w-full rounded-lg border-2 border-input bg-card px-4 text-center font-mono text-metric text-foreground outline-none tabular-nums focus:border-primary"
          />
        </div>
        <div className="mt-auto">
          <ActionButton onClick={handleConfirm} loading={submitting} disabled={!volumeInput || Number(volumeInput) <= 0}>
            Confirmar volumes
          </ActionButton>
        </div>
      </div>
    </ColetorLayout>
  );
}
