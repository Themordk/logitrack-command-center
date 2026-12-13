import { useEffect, useRef, useState } from "react";
import { ColetorLayout } from "@/components/coletor/ColetorLayout";
import { ActionButton } from "@/components/coletor/ActionButton";
import { ConfirmacaoSheet } from "@/components/coletor/ConfirmacaoSheet";
import { StatusOverlay, type OverlayType } from "@/components/coletor/StatusOverlay";
import { StatusPill } from "@/components/ds";
import { ResultDialog } from "@/components/feedback/ResultDialog";
import { useOcorrenciaColetorContext } from "@/contexts/OcorrenciaColetorContext";
import { useFeedback } from "@/hooks/useFeedback";
import { useResultDialog } from "@/hooks/useResultDialog";
import { definirOrigemArmazenagem } from "@/lib/armazenagemOrigem";
import {
  gravarResultadoFinalizacao, lerResultadoFinalizacao, textoDivergencia, textoEncerrarHUs, textoTarefasLiberadas, textoTotais,
} from "@/modules/recebimento/recebimentoColetor";
import { ErroRecebimento, liberarArmazenagem } from "@/modules/recebimento/recebimentoService";

interface Props { onNavigate: (path: string) => void; }

/**
 * Fim da conferência de entrada (tela 13 do design de 09/12/2026): o que foi conferido e o que o banco
 * respondeu (divergência, armazenagem automática, envio pendente sem conexão) ficam na própria tela.
 * Sem diferença com a NF e com a permissão do coletor, o operador libera a armazenagem daqui
 * (plano auxiliar de 11/12/2026); o banco refaz a regra no toque.
 */
export function RecebimentoConcluidoPage({ onNavigate }: Props) {
  const { setFabVisivel, setContexto } = useOcorrenciaColetorContext();
  useEffect(() => {
    setFabVisivel(true);
    setContexto({ etapa: "RECEBIMENTO" });
    return () => setFabVisivel(false);
  }, [setFabVisivel, setContexto]);

  const [r, setR] = useState(() => lerResultadoFinalizacao());
  const [confirmando, setConfirmando] = useState(false);
  const [liberando, setLiberando] = useState(false);
  const [overlay, setOverlay] = useState<OverlayType>(null);
  const idOperacao = useRef(crypto.randomUUID());
  const feedback = useFeedback();
  const result = useResultDialog();

  const titulo = r?.numero ? `Movimento ${r.numero} conferido` : "Conferência finalizada";
  const comDivergencia = !!r && !r.offline && (r.divergencia || r.divergentes > 0);
  const podeLiberar = !!r && !r.offline && !comDivergencia && !!r.podeLiberarArmazenagem && !r.armazenagemLiberada;
  const podeArmazenarAgora = !!r?.armazenagemLiberada && !!r.podeArmazenar;

  const atualizar = (parcial: Partial<NonNullable<typeof r>>) => {
    if (!r) return;
    const novo = { ...r, ...parcial };
    gravarResultadoFinalizacao(novo);
    setR(novo);
  };

  const liberar = async () => {
    if (!r) return;
    setLiberando(true);
    try {
      const res = await liberarArmazenagem(r.movimentoId, idOperacao.current);
      feedback.success();
      setOverlay("success");
      setConfirmando(false);
      atualizar({ armazenagemLiberada: true, tarefasLiberadas: res.tarefasCriadas, podeArmazenar: res.podeArmazenar });
    } catch (err) {
      feedback.error();
      setOverlay("error");
      setConfirmando(false);
      // O banco recusou pela regra (mudou algo, sem permissão, já liberado): o botão sai. Falha técnica deixa tentar de novo.
      if (err instanceof ErroRecebimento && err.codigo !== "LIBERAR_FALHOU" && err.codigo !== "ERRO") {
        atualizar({ podeLiberarArmazenagem: false });
      }
      result.showError(err, { context: "recebimento-liberar-armazenagem" });
    } finally {
      setLiberando(false);
    }
  };

  const armazenarAgora = () => {
    if (!r) return;
    definirOrigemArmazenagem("ENTRADA");
    sessionStorage.setItem("coletor_armazenagem_movimento_id", r.movimentoId);
    sessionStorage.setItem("coletor_armazenagem_movimento_numero", r.numero != null ? String(r.numero) : "");
    onNavigate("/coletor/armazenagem/itens");
  };

  return (
    <ColetorLayout title="Conferência finalizada" onNavigate={onNavigate} showBack={false}>
      <ResultDialog {...result.dialogProps} />
      <StatusOverlay type={overlay} message={overlay === "success" ? "Armazenagem liberada" : "Não liberou"} onDone={() => setOverlay(null)} />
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
        {comDivergencia && r && (
          <section className="flex flex-col gap-2 rounded-lg border border-danger/40 bg-danger/10 p-4">
            <span className="self-start"><StatusPill tone="danger">Com divergência</StatusPill></span>
            <p className="text-body text-foreground">{textoDivergencia(r.divergentes)} O supervisor revisa no Movimento de Entrada.</p>
          </section>
        )}

        {podeLiberar && (
          <section className="flex flex-col gap-2 rounded-lg border border-border bg-card p-4" data-testid="pronto-armazenar">
            <span className="self-start"><StatusPill tone="warning">Pronto para armazenar</StatusPill></span>
            <p className="text-body text-foreground">Nenhum produto ficou diferente da NF. Você pode liberar a armazenagem agora.</p>
          </section>
        )}

        {r?.armazenagemLiberada && (
          <section className="flex flex-col gap-2 rounded-lg border border-border bg-card p-4" data-testid="armazenagem-liberada">
            <span className="self-start"><StatusPill tone="warning">Liberado para armazenagem</StatusPill></span>
            <p className="text-body text-foreground tabular-nums">{textoTarefasLiberadas(r.tarefasLiberadas ?? 0)}</p>
          </section>
        )}

        <div className="mt-auto flex flex-col gap-2 pb-2">
          {podeLiberar && (
            <ActionButton onClick={() => setConfirmando(true)} loading={liberando}>Liberar para armazenagem</ActionButton>
          )}
          {podeArmazenarAgora && <ActionButton onClick={armazenarAgora}>Armazenar agora</ActionButton>}
          {podeLiberar || podeArmazenarAgora ? (
            <>
              <ActionButton onClick={() => onNavigate("/coletor/recebimento")} variant="secondary">Conferir outro movimento</ActionButton>
              <ActionButton onClick={() => onNavigate("/coletor/home")} variant="secondary">Voltar ao início</ActionButton>
            </>
          ) : (
            <>
              <ActionButton onClick={() => onNavigate("/coletor/home")} variant="secondary">Voltar ao início</ActionButton>
              <ActionButton onClick={() => onNavigate("/coletor/recebimento")}>Conferir outro movimento</ActionButton>
            </>
          )}
        </div>
      </div>

      <ConfirmacaoSheet
        open={confirmando}
        titulo={r?.numero ? `Liberar o movimento ${r.numero} para armazenagem?` : "Liberar para armazenagem?"}
        confirmar="Liberar armazenagem"
        voltar="Voltar"
        carregando={liberando}
        onConfirmar={liberar}
        onFechar={() => setConfirmando(false)}
      >
        <p>As tarefas de armazenagem são criadas agora e o supervisor não precisa liberar no Movimento de Entrada.</p>
      </ConfirmacaoSheet>
    </ColetorLayout>
  );
}
