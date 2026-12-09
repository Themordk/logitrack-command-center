/**
 * Armazenagem da HU no coletor (Plano · Armazenagem de entrada com HU, 09/12/2026).
 * O banco sugere e reserva um pulmão livre (rpc_coletor_hu_armazenagem), confere o endereço lido
 * sem gravar (rpc_coletor_armz_hu_conferir_endereco) e armazena (rpc_coletor_armazenar_hu):
 * pulmão = HU inteira; picking = só o que é do picking (tudo = HU encerrada; parte = HU desmontada e
 * o resto fica solto). Endereço diferente do sugerido é aceito e fica no histórico. Só com conexão.
 */
import { useCallback, useEffect, useState } from "react";
import { ColetorLayout } from "@/components/coletor/ColetorLayout";
import { ScanField } from "@/components/coletor/ScanField";
import { ActionButton } from "@/components/coletor/ActionButton";
import { StickyFooter } from "@/components/coletor/StickyFooter";
import { StatusOverlay, type OverlayType } from "@/components/coletor/StatusOverlay";
import { ResultDialog } from "@/components/feedback/ResultDialog";
import { StatusPill } from "@/components/ds";
import { Skeleton } from "@/components/ui/skeleton";
import { useResultDialog } from "@/hooks/useResultDialog";
import { useFeedback } from "@/hooks/useFeedback";
import { useOcorrenciaColetorContext } from "@/contexts/OcorrenciaColetorContext";
import { parseError } from "@/lib/errorMapper";
import {
  huService,
  normalizarCodigoHU,
  pareceCodigoHU,
  type EnderecoConferidoHU,
  type ResumoHUArmazenagem,
} from "@/lib/huService";
import { rotaListaItens } from "@/lib/armazenagemOrigem";
import { iniciarHU } from "@/lib/lmsTimestamp";
import {
  buscarArmazenagemMovimento,
  descreverConteudoHU,
  descreverHU,
  minutosReserva,
  seloHU,
  textoPendenciasArmazenagem,
} from "@/modules/armazenagem/armazenagemMovimento";

interface Props { onNavigate: (path: string) => void; }

export const CHAVE_HU_ARMAZENAGEM = "coletor_armazenagem_hu_leitura";

interface Recusa { endereco: string; titulo: string; detalhe: string; instrucao: string }
interface Feito { status: string; endereco: string; mensagem: string; trocado: boolean; sugerido: string | null; ficaSolto: number; falta: string | null }

const n = (v: number | null | undefined) => Number(v || 0).toLocaleString("pt-BR");

export function ArmazenagemHUPage({ onNavigate }: Props) {
  const { setFabVisivel, setContexto } = useOcorrenciaColetorContext();
  useEffect(() => {
    setFabVisivel(true);
    setContexto({ etapa: "ARMAZENAGEM" });
    return () => setFabVisivel(false);
  }, [setFabVisivel, setContexto]);

  const result = useResultDialog({ coletorMode: true });
  const feedback = useFeedback();
  const [codigo, setCodigo] = useState(() => sessionStorage.getItem(CHAVE_HU_ARMAZENAGEM) || "");
  const [resumo, setResumo] = useState<ResumoHUArmazenagem | null>(null);
  const [carregando, setCarregando] = useState(!!codigo);
  const [lido, setLido] = useState<EnderecoConferidoHU | null>(null);
  const [recusa, setRecusa] = useState<Recusa | null>(null);
  const [ultimoLido, setUltimoLido] = useState("");
  const [conferindo, setConferindo] = useState(false);
  const [salvando, setSalvando] = useState(false);
  const [feito, setFeito] = useState<Feito | null>(null);
  const [overlay, setOverlay] = useState<OverlayType>(null);
  const [overlayMsg, setOverlayMsg] = useState("");
  const [agora, setAgora] = useState(Date.now);
  const online = typeof navigator === "undefined" || navigator.onLine;

  useEffect(() => {
    const t = window.setInterval(() => setAgora(Date.now()), 30000);
    return () => window.clearInterval(t);
  }, []);

  const carregar = useCallback(async () => {
    if (!codigo) { setResumo(null); setCarregando(false); return; }
    setCarregando(true);
    setLido(null);
    setRecusa(null);
    setFeito(null);
    try {
      const r = await huService.armazenagemResumo(codigo);
      setResumo(r);
      setAgora(Date.now());
      // LMS (Fase 2): ler a HU é o início das tarefas de armazenagem dela
      if (r?.pode_armazenar) void iniciarHU(r.hu?.hu_id);
    } catch (err) {
      setResumo(null);
      feedback.error();
      result.showError(err, { context: "armazenagem-hu" });
    } finally {
      setCarregando(false);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [codigo]);

  useEffect(() => { void carregar(); }, [carregar]);

  const voltar = () => onNavigate(rotaListaItens("ENTRADA"));

  const lerHU = (c: string) => {
    setUltimoLido(c);
    if (!pareceCodigoHU(c)) {
      feedback.error();
      result.showWarning("Leia a etiqueta da HU", { details: `Código lido: ${c}` });
      return;
    }
    const cod = normalizarCodigoHU(c);
    sessionStorage.setItem(CHAVE_HU_ARMAZENAGEM, cod);
    setCodigo(cod);
  };

  const lerEndereco = async (c: string) => {
    if (!resumo || conferindo) return;
    setUltimoLido(c);
    setLido(null);
    setRecusa(null);
    setConferindo(true);
    try {
      const r = await huService.conferirEnderecoArmazenagem(resumo.hu.hu_id, c);
      setLido(r);
      feedback.success();
    } catch (err) {
      feedback.error();
      const p = parseError(err, "armazenagem-hu-endereco");
      setRecusa({ endereco: c, titulo: p.title.replace(/\.$/, ""), detalhe: p.details ?? "", instrucao: p.instruction });
    } finally {
      setConferindo(false);
    }
  };

  const armazenar = async () => {
    if (!resumo || !lido || salvando) return;
    setSalvando(true);
    try {
      const r = await huService.armazenar(resumo.hu.hu_id, lido.endereco.id);
      feedback.success();
      sessionStorage.removeItem(CHAVE_HU_ARMAZENAGEM);
      let falta: string | null = null;
      const movimentoId = sessionStorage.getItem("coletor_armazenagem_movimento_id");
      if (movimentoId) {
        try {
          const m = await buscarArmazenagemMovimento(movimentoId);
          falta = textoPendenciasArmazenagem(m.hus.length, m.soltos.length) || "Nada";
        } catch { falta = null; }
      }
      setFeito({
        status: r.status, endereco: r.endereco, mensagem: r.mensagem, trocado: !!r.destino_trocado,
        sugerido: r.sugerido ?? null, ficaSolto: Number(r.fica_solto || 0), falta,
      });
      setOverlay("success");
      setOverlayMsg(r.status === "ARMAZENADA" ? "HU armazenada" : "Armazenado no picking");
    } catch (err) {
      feedback.error();
      result.showError(err, { context: "armazenagem-hu" });
    } finally {
      setSalvando(false);
    }
  };

  const proximaHU = () => {
    sessionStorage.removeItem(CHAVE_HU_ARMAZENAGEM);
    setCodigo("");
    setResumo(null);
    setLido(null);
    setRecusa(null);
    setFeito(null);
    setUltimoLido("");
  };

  const destino = resumo?.destino ?? null;
  const sugerido = destino?.sugerido ?? null;
  const minutos = minutosReserva(destino?.reservado_ate, agora);
  const hu = resumo?.hu;
  const conteudo = hu ? descreverConteudoHU(hu.produtos ?? new Set(resumo?.itens.map((i) => i.produto_id)).size,
    hu.unidades ?? resumo?.itens.reduce((s, i) => s + Number(i.quantidade || 0), 0)) : "";

  return (
    <ColetorLayout title={feito ? (feito.status === "ARMAZENADA" ? "HU armazenada" : "Armazenado no picking") : "Armazenar HU"}
      onNavigate={onNavigate} showBack={!feito} backPath={rotaListaItens("ENTRADA")}>
      <ResultDialog {...result.dialogProps} />
      <StatusOverlay type={overlay} message={overlayMsg} onDone={() => setOverlay(null)} />

      {!online && !feito && (
        <p role="status" className="rounded-lg border border-warning/40 bg-warning/10 p-3 text-body text-foreground">
          A armazenagem da HU precisa de conexão. Aguarde o sinal voltar.
        </p>
      )}

      {feito && hu ? (
        <div className="flex flex-1 flex-col gap-4">
          <section className="flex flex-col gap-2 rounded-lg border border-border bg-card p-4">
            <span className="self-start">
              <StatusPill tone="success">{feito.status === "ARMAZENADA" ? "Armazenada" : "Armazenado"}</StatusPill>
            </span>
            <h2 className="font-mono text-heading text-foreground">{hu.codigo_hu}</h2>
            <p className="text-body text-foreground">
              Em <span className="font-mono">{feito.endereco}</span> · <span className="tabular-nums">{conteudo}</span>
            </p>
            {feito.status !== "ARMAZENADA" && <p className="text-body text-muted-foreground">{feito.mensagem}</p>}
            {feito.trocado && feito.sugerido && (
              <p className="text-body text-muted-foreground">
                O sugerido era <span className="font-mono">{feito.sugerido}</span>. A troca ficou no histórico da HU.
              </p>
            )}
          </section>
          {feito.ficaSolto > 0 && (
            <section className="flex flex-col gap-1 rounded-lg border border-warning/40 bg-warning/10 p-4">
              <span className="self-start"><StatusPill tone="warning">Ficou solto</StatusPill></span>
              <p className="text-body text-foreground tabular-nums">
                {n(feito.ficaSolto)} un. ficaram fora da HU. Elas aparecem em Itens soltos do movimento.
              </p>
            </section>
          )}
          {feito.falta && (
            <section className="flex flex-col gap-1 rounded-lg border border-border bg-card p-4">
              <span className="text-body text-muted-foreground">Falta neste movimento</span>
              <span className="text-heading-sm text-foreground tabular-nums">{feito.falta}</span>
            </section>
          )}
          <div className="mt-auto flex flex-col gap-2 pb-2">
            <ActionButton variant="secondary" onClick={voltar}>Voltar ao movimento</ActionButton>
            <ActionButton onClick={proximaHU}>Ler a próxima HU</ActionButton>
          </div>
        </div>
      ) : !codigo ? (
        <div className="flex flex-col gap-3">
          <ScanField label="Leia a etiqueta da HU" lastScanned={ultimoLido} onScan={lerHU} disabled={!online} />
          <ActionButton variant="secondary" onClick={voltar}>Voltar ao movimento</ActionButton>
        </div>
      ) : carregando ? (
        <div className="flex flex-col gap-3" aria-busy="true" aria-label="Carregando a HU">
          <Skeleton className="h-24 w-full rounded-lg" />
          <Skeleton className="h-32 w-full rounded-lg" />
        </div>
      ) : !resumo || !hu ? (
        <section className="flex flex-col gap-3 rounded-lg border border-border bg-card p-4">
          <p className="text-body text-foreground">Não foi possível abrir a HU <span className="font-mono">{codigo}</span>. Leia a etiqueta de novo.</p>
          <ActionButton variant="secondary" onClick={proximaHU}>Ler outra HU</ActionButton>
          <ActionButton variant="secondary" onClick={voltar}>Voltar ao movimento</ActionButton>
        </section>
      ) : (
        <div className="flex flex-1 flex-col gap-3">
          {/* A HU: código, situação, tipo/tamanho e o que tem dentro */}
          <section className="flex flex-col gap-2 rounded-lg border border-border bg-card p-4" aria-label="HU">
            <span className="flex flex-wrap items-center gap-2">
              <span className="font-mono text-heading-sm text-foreground">{hu.codigo_hu}</span>
              <StatusPill tone={seloHU(hu.status).tom}>{seloHU(hu.status).rotulo}</StatusPill>
            </span>
            <p className="text-body text-muted-foreground">
              {descreverHU(hu.tipo_hu, hu.tamanho)} · <span className="tabular-nums">{conteudo}</span>
              {destino?.falta_medida ? " · altura e peso não cadastrados" : ""}
            </p>
            <ul className="flex flex-col divide-y divide-border" aria-label="Itens da HU">
              {resumo.itens.map((i) => (
                <li key={i.hu_item_id} className="flex items-start justify-between gap-3 py-2">
                  <span className="min-w-0">
                    <span className="block font-mono text-body text-foreground">{i.sku}</span>
                    <span className="block truncate text-body text-muted-foreground">
                      {i.descricao}{i.lote ? ` · Lote ${i.lote}` : ""}
                    </span>
                    {!i.liberado && <span className="block text-body text-warning">Não liberado para armazenagem</span>}
                  </span>
                  <span className="shrink-0 text-heading-sm text-foreground tabular-nums">{n(i.quantidade)} un.</span>
                </li>
              ))}
            </ul>
          </section>

          {!resumo.pode_armazenar ? (
            <>
              <p role="status" className="rounded-lg border border-warning/40 bg-warning/10 p-3 text-body text-foreground">{resumo.motivo}</p>
              <ActionButton variant="secondary" onClick={voltar}>Voltar ao movimento</ActionButton>
            </>
          ) : (
            <>
              {/* Endereço lido aceito: destino + avisos de troca ou de picking */}
              {lido ? (
                <>
                  <section className="flex flex-col gap-1 rounded-lg border border-primary bg-card p-4" aria-label="Destino">
                    <span className="flex items-center gap-2">
                      <span className="text-body text-muted-foreground">Destino</span>
                      <StatusPill tone="neutral" dot={false}>{lido.endereco.tipo === "PICKING" ? "Picking" : "Pulmão"}</StatusPill>
                    </span>
                    <span className="font-mono text-heading text-foreground">{lido.endereco.descricao}</span>
                    {lido.endereco.tipo === "PULMAO" && lido.sugerido && <span className="text-body text-muted-foreground">{lido.mensagem}</span>}
                  </section>
                  {lido.endereco.tipo === "PULMAO" && !lido.sugerido && (
                    <section className="flex flex-col gap-1 rounded-lg border border-warning/40 bg-warning/10 p-4">
                      <span className="self-start"><StatusPill tone="warning">Diferente do sugerido</StatusPill></span>
                      <p className="text-body text-foreground">
                        {sugerido
                          ? <>O sugerido era <span className="font-mono">{sugerido.endereco}</span>. A troca fica no histórico da HU e a reserva é liberada.</>
                          : "A troca fica no histórico da HU."}
                      </p>
                    </section>
                  )}
                  {lido.picking && (
                    <section className="flex flex-col gap-1 rounded-lg border border-warning/40 bg-warning/10 p-4">
                      <span className="self-start">
                        <StatusPill tone="warning">{lido.picking.resultado === "DESCARTADA" ? "HU será encerrada" : "HU será desmontada"}</StatusPill>
                      </span>
                      <p className="text-body text-foreground tabular-nums">{lido.mensagem}</p>
                    </section>
                  )}
                </>
              ) : (
                <>
                  {recusa && (
                    <section role="alert" className="flex flex-col gap-1 rounded-lg border border-danger/40 bg-danger/10 p-4">
                      <span className="self-start"><StatusPill tone="danger">{recusa.titulo}</StatusPill></span>
                      <p className="text-body text-foreground">{recusa.detalhe || `Endereço lido: ${recusa.endereco}`}</p>
                      {recusa.instrucao && <p className="text-body text-muted-foreground">{recusa.instrucao}</p>}
                    </section>
                  )}
                  {sugerido ? (
                    <section className="flex flex-col gap-1 rounded-lg border border-primary bg-card p-4" aria-label="Pulmão sugerido">
                      <span className="flex items-center gap-2">
                        <span className="text-body text-muted-foreground">{recusa ? "Sugerido" : "Leve para"}</span>
                        <StatusPill tone="neutral" dot={false}>Pulmão</StatusPill>
                      </span>
                      <span className="font-mono text-heading text-foreground">{sugerido.endereco}</span>
                      <span className="text-body text-muted-foreground">{sugerido.motivo}</span>
                      {minutos !== null && minutos > 0 && (
                        <span className="text-body text-foreground">Reservado para você por {n(minutos)} min</span>
                      )}
                      {(destino?.alternativas.length ?? 0) > 0 && (
                        <span className="text-body text-muted-foreground">
                          Outras opções:{" "}
                          {destino?.alternativas.map((a, idx) => (
                            <span key={a.endereco_id} className="font-mono text-foreground">{idx > 0 ? ", " : ""}{a.endereco}</span>
                          ))}
                        </span>
                      )}
                    </section>
                  ) : (
                    <section className="flex flex-col gap-1 rounded-lg border border-warning/40 bg-warning/10 p-4">
                      <span className="self-start"><StatusPill tone="warning">Sem pulmão livre</StatusPill></span>
                      <p className="text-body text-foreground">
                        Nenhum pulmão livre comporta esta HU. Leia qualquer pulmão válido: o sistema confere antes de gravar.
                      </p>
                    </section>
                  )}
                </>
              )}

              <StickyFooter>
                {lido ? (
                  <div className="flex flex-col gap-2">
                    <ActionButton variant="secondary" onClick={() => { setLido(null); setUltimoLido(""); }} disabled={salvando}>
                      Ler outro endereço
                    </ActionButton>
                    <ActionButton onClick={armazenar} loading={salvando} disabled={!online}>
                      {lido.endereco.tipo === "PICKING" ? "Armazenar no picking" : "Armazenar HU"}
                    </ActionButton>
                  </div>
                ) : (
                  <ScanField
                    label="Ler o endereço de destino"
                    placeholder="Leia a etiqueta do endereço"
                    lastScanned={ultimoLido}
                    onScan={lerEndereco}
                    disabled={!online || conferindo}
                  />
                )}
              </StickyFooter>
            </>
          )}
        </div>
      )}
    </ColetorLayout>
  );
}
