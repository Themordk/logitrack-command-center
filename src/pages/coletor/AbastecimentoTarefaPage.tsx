/**
 * Execução de uma tarefa de abastecimento no coletor, por etapa:
 *  · Descer HU: ler a HU no pulmão → deixar no staging (ou, no modo misto, levar direto ao picking).
 *  · Abastecer: ler a origem (HU ou endereço) → conferir a quantidade e ler o picking.
 *  · Devolver HU: ler a HU → ler o pulmão (ou a HU com que vai juntar).
 * Toda regra (HU trocada, mistura no picking, capacidade, tamanho, juntar) é do banco
 * (rpc_coletor_abast_*); a tela mostra o que ele devolve. Só com conexão.
 */
import { useCallback, useEffect, useRef, useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { Minus, Plus } from "lucide-react";
import { ColetorLayout } from "@/components/coletor/ColetorLayout";
import { ScanField } from "@/components/coletor/ScanField";
import { ActionButton } from "@/components/coletor/ActionButton";
import { StickyFooter } from "@/components/coletor/StickyFooter";
import { StatusOverlay, type OverlayType } from "@/components/coletor/StatusOverlay";
import { EtapaIndicador } from "@/components/coletor/EtapaIndicador";
import { ResultDialog } from "@/components/feedback/ResultDialog";
import { StatusPill } from "@/components/ds";
import { Skeleton } from "@/components/ui/skeleton";
import { useResultDialog } from "@/hooks/useResultDialog";
import { useFeedback } from "@/hooks/useFeedback";
import { parseError } from "@/lib/errorMapper";
import { cn } from "@/lib/utils";
import {
  abastecimentoKeys, abastecimentoService, novoIdOperacao, type TamanhoHU,
} from "@/lib/abastecimentoService";
import {
  ETAPA_COLETOR, entradaInicial, textoQuantidade,
} from "@/lib/abastecimentoExibicao";
import {
  ROTA_LISTA_ABAST, enderecoInicial, guardarTarefa, lerTarefa, limparTarefa, rotuloLeituraOrigem, type TarefaAberta,
} from "@/modules/abastecimento/tarefaColetor";
import { formatDate } from "@/utils/dateTime";
import { decomporCaixas, erroFracao, lerQuantidade, textoCaixas, unidadesDeCaixas } from "@/lib/quantidadeCaixa";

interface Props { onNavigate: (path: string) => void; }

type Passo = "ORIGEM" | "DESTINO" | "FEITO";
interface Recusa { titulo: string; detalhe?: string; instrucao?: string }
interface Feito { titulo: string; mensagem: string; aviso?: string | null; proxima?: TarefaAberta | null; rotuloProxima?: string }

const n = (v: number | null | undefined) => Number(v || 0).toLocaleString("pt-BR");

function Aviso({ tom, titulo, children }: { tom: "warning" | "danger"; titulo: string; children?: React.ReactNode }) {
  return (
    <section role={tom === "danger" ? "alert" : "status"}
      className={cn("flex flex-col gap-1 rounded-lg border p-4", tom === "danger" ? "border-danger/40 bg-danger/10" : "border-warning/40 bg-warning/10")}>
      <span className="self-start"><StatusPill tone={tom}>{titulo}</StatusPill></span>
      {children}
    </section>
  );
}

function Produto({ t }: { t: TarefaAberta }) {
  const i = t.item;
  return (
    <section className="flex flex-col gap-1 rounded-lg border border-border bg-card p-4" aria-label="Produto">
      <span className="font-mono text-body font-medium text-foreground">{i.sku}</span>
      <span className="text-body text-muted-foreground">{i.descricao}</span>
      <span className="text-body text-foreground tabular-nums">
        {textoQuantidade(i)}{i.hu ? <> · HU <span className="font-mono">{i.hu}</span></> : null}
      </span>
    </section>
  );
}

/** Campo de quantidade do coletor: − e + de 72 px e número grande. Com `decimal`, aceita vírgula (peso variável). */
function Contador({ id, rotulo, valor, onChange, decimal = false }: { id: string; rotulo: string; valor: number; onChange: (v: number) => void; decimal?: boolean }) {
  const [texto, setTexto] = useState(String(valor).replace(".", ","));
  useEffect(() => {
    // Valor mudou por fora (− / + / Tudo): mostra o novo número
    if (lerQuantidade(texto) !== valor) setTexto(String(valor).replace(".", ","));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [valor]);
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
        <button type="button" aria-label={`Aumentar ${rotulo.toLowerCase()}`} onClick={() => onChange(Math.floor(valor) + 1)}
          className="flex h-[72px] w-[72px] shrink-0 items-center justify-center rounded-md border border-border bg-card text-foreground">
          <Plus className="h-5 w-5" aria-hidden />
        </button>
      </div>
    </div>
  );
}

export function AbastecimentoTarefaPage({ onNavigate }: Props) {
  const queryClient = useQueryClient();
  const result = useResultDialog({ coletorMode: true });
  const feedback = useFeedback();
  const [tarefa, setTarefa] = useState<TarefaAberta | null>(() => lerTarefa());
  const [passo, setPasso] = useState<Passo>(() => (lerTarefa()?.huEmMaos ? "DESTINO" : "ORIGEM"));
  const [precisaHu, setPrecisaHu] = useState(false);
  const [recusa, setRecusa] = useState<Recusa | null>(null);
  const [ultimoLido, setUltimoLido] = useState("");
  const [ocupado, setOcupado] = useState(false);
  const [feito, setFeito] = useState<Feito | null>(null);
  const [overlay, setOverlay] = useState<OverlayType>(null);
  const [overlayMsg, setOverlayMsg] = useState("");
  const [entrada, setEntrada] = useState<{ caixas: number; unidades: number }>(() => { const t = lerTarefa(); return t ? entradaInicial(t.item) : { caixas: 0, unidades: 0 }; });
  const [modoDescida, setModoDescida] = useState<"STAGING" | "DIRETO" | null>(null);
  const [tamanho, setTamanho] = useState<TamanhoHU | null>(null);
  const idOperacao = useRef(novoIdOperacao());
  const online = typeof navigator === "undefined" || navigator.onLine;

  useEffect(() => { if (!tarefa) onNavigate(ROTA_LISTA_ABAST); }, [tarefa, onNavigate]);

  const voltarLista = useCallback(() => {
    limparTarefa();
    void queryClient.invalidateQueries({ queryKey: abastecimentoKeys.todas });
    onNavigate(ROTA_LISTA_ABAST);
  }, [onNavigate, queryClient]);

  const recusar = (e: unknown, contexto: string) => {
    feedback.error();
    const p = parseError(e, contexto);
    setRecusa({ titulo: p.title, detalhe: p.details, instrucao: p.instruction });
  };

  const concluir = (f: Feito, overlayTexto: string) => {
    feedback.success();
    setOverlay("success");
    setOverlayMsg(overlayTexto);
    setFeito(f);
    setPasso("FEITO");
    idOperacao.current = novoIdOperacao();
    void queryClient.invalidateQueries({ queryKey: abastecimentoKeys.todas });
  };

  const seguirPara = (proxima: TarefaAberta) => {
    guardarTarefa(proxima);
    setTarefa(proxima);
    setPasso(proxima.huEmMaos ? "DESTINO" : "ORIGEM");
    setPrecisaHu(false);
    setRecusa(null);
    setUltimoLido("");
    setFeito(null);
    setModoDescida(null);
    setTamanho(null);
    setEntrada(entradaInicial(proxima.item));
    idOperacao.current = novoIdOperacao();
  };

  // Devolver: opções do banco (estava em, tamanho, sugestões, juntar)
  const opcoes = useQuery({
    queryKey: ["abastecimento", "devolver-opcoes", tarefa?.tarefaId, tamanho],
    queryFn: () => abastecimentoService.opcoesDevolver(tarefa!.tarefaId, tamanho),
    enabled: !!tarefa && tarefa.etapa === "DEVOLVER" && passo === "DESTINO" && online,
    staleTime: 0,
  });

  if (!tarefa) return null;
  const { etapa, item } = tarefa;
  const numeroPasso: 1 | 2 | 3 = passo === "ORIGEM" ? 1 : passo === "DESTINO" ? 2 : 3;

  // ───── 1. Origem ─────
  const lerOrigem = async (codigo: string) => {
    if (!codigo.trim() || ocupado) return;
    setUltimoLido(codigo);
    setRecusa(null);
    setOcupado(true);
    try {
      const r = await abastecimentoService.conferirOrigem(tarefa.tarefaId, codigo);
      const atualizada: TarefaAberta = { ...tarefa, item: { ...tarefa.item, ...r.item }, staging: r.item.staging ?? tarefa.staging };
      guardarTarefa(atualizada);
      setTarefa(atualizada);
      if (r.codigo === "ORIGEM_CONFIRMADA" && r.item.precisa_hu) {
        feedback.success();
        setPrecisaHu(true);
        setUltimoLido("");
        return;
      }
      feedback.success();
      if (r.codigo === "HU_TROCADA") { setOverlay("warning"); setOverlayMsg("HU trocada"); }
      setEntrada(entradaInicial(atualizada.item));
      setPasso("DESTINO");
      setUltimoLido("");
    } catch (e) {
      recusar(e, "abastecimento-origem");
    } finally {
      setOcupado(false);
    }
  };

  // ───── 2a. Descer ─────
  const descer = async (codigoStaging: string | null, direto: boolean) => {
    if (ocupado) return;
    if (codigoStaging !== null) setUltimoLido(codigoStaging);
    setRecusa(null);
    setOcupado(true);
    try {
      const r = await abastecimentoService.descer({ tarefaId: tarefa.tarefaId, codigoStaging, direto, idOperacao: idOperacao.current });
      if (r.codigo === "HU_COM_VOCE") {
        concluir({
          titulo: "HU com você",
          mensagem: `Leve a HU ${r.item.hu ?? ""} ao picking ${r.item.picking}.`,
          proxima: { etapa: "ABASTECER", tarefaId: r.item.tarefa_acao_id ?? r.item.tarefa_id, item: r.item, huEmMaos: true, staging: tarefa.staging },
          rotuloProxima: "Abastecer agora",
        }, "HU com você");
      } else {
        concluir({
          titulo: "HU no staging",
          mensagem: r.mensagem,
          proxima: r.item.proximo === "ABASTECER" && r.item.tarefa_acao_id
            ? { etapa: "ABASTECER", tarefaId: r.item.tarefa_acao_id, item: r.item, huEmMaos: false, staging: tarefa.staging }
            : null,
          rotuloProxima: "Abastecer esta HU",
        }, "HU no staging");
      }
    } catch (e) {
      recusar(e, "abastecimento-descer");
    } finally {
      setOcupado(false);
    }
  };

  // ───── 2b. Abastecer ─────
  // Caixas + unidades soltas quando o produto tem fator de caixa (padrão de 11/12/2026); o banco recebe o total em unidades
  const falta = Math.max(item.quantidade - (item.entregue ?? 0), 0);
  const quantidadeUn = item.unidade === "HU_INTEIRA" ? falta : unidadesDeCaixas(entrada.caixas, entrada.unidades, item.fator);
  const temCaixa = item.fator > 1;
  const inicial = entradaInicial(item);
  const noInicial = entrada.caixas === inicial.caixas && entrada.unidades === inicial.unidades;

  const entregar = async (codigoPicking: string) => {
    if (!codigoPicking.trim() || ocupado) return;
    setUltimoLido(codigoPicking);
    setRecusa(null);
    const erroQtd = erroFracao(quantidadeUn, !!item.aceita_fracao);
    if (erroQtd) { feedback.error(); setRecusa({ titulo: erroQtd, instrucao: "Fração só para produto com Peso variável no cadastro." }); return; }
    if (quantidadeUn <= 0) { feedback.error(); setRecusa({ titulo: "Informe a quantidade.", instrucao: temCaixa ? "Informe quantas caixas e unidades vai colocar no picking." : "Informe quantas unidades vai colocar no picking." }); return; }
    setOcupado(true);
    try {
      const r = await abastecimentoService.entregar({ tarefaId: tarefa.tarefaId, codigoPicking, quantidade: quantidadeUn, idOperacao: idOperacao.current });
      const proxima: TarefaAberta | null = r.proximo === "DEVOLVER" && r.tarefa_devolver_id
        ? { etapa: "DEVOLVER", tarefaId: r.tarefa_devolver_id, item: { ...item, etapa: "AGUARDANDO_DEVOLUCAO" }, huEmMaos: true, staging: tarefa.staging }
        : null;
      concluir({
        titulo: r.hu_encerrada ? "HU levada inteira" : "Picking abastecido",
        mensagem: r.mensagem,
        aviso: r.falta > 0 ? `Faltaram ${n(r.falta)} un. do planejado. O gestor vê na tela do abastecimento.` : null,
        proxima,
        rotuloProxima: "Devolver a HU",
      }, "Picking abastecido");
    } catch (e) {
      recusar(e, "abastecimento-entregar");
    } finally {
      setOcupado(false);
    }
  };

  // ───── 2c. Devolver ─────
  const devolver = async (codigo: string) => {
    if (!codigo.trim() || ocupado) return;
    setUltimoLido(codigo);
    setRecusa(null);
    setOcupado(true);
    try {
      const r = await abastecimentoService.devolver({ tarefaId: tarefa.tarefaId, codigo, tamanho, idOperacao: idOperacao.current });
      concluir({
        titulo: r.juntou ? "HU juntada" : "HU devolvida",
        mensagem: r.mensagem,
        aviso: r.destino_trocado && !r.juntou ? "Guardada num endereço diferente de onde estava. A troca ficou no histórico da HU." : null,
      }, r.juntou ? "HU juntada" : "HU devolvida");
    } catch (e) {
      recusar(e, "abastecimento-devolver");
    } finally {
      setOcupado(false);
    }
  };

  const titulo = feito ? feito.titulo : ETAPA_COLETOR[etapa].label;
  const op = opcoes.data;

  return (
    <ColetorLayout title={titulo} onNavigate={onNavigate} showBack={!feito} backPath={ROTA_LISTA_ABAST}>
      <ResultDialog {...result.dialogProps} />
      <StatusOverlay type={overlay} message={overlayMsg} onDone={() => setOverlay(null)} />
      <EtapaIndicador etapa={numeroPasso} />

      {!online && !feito && (
        <p role="status" className="rounded-lg border border-warning/40 bg-warning/10 p-3 text-body text-foreground">
          O abastecimento precisa de conexão. Aguarde o sinal voltar.
        </p>
      )}

      {feito ? (
        <div className="flex flex-1 flex-col gap-4">
          <section className="flex flex-col gap-2 rounded-lg border border-border bg-card p-4">
            <span className="self-start"><StatusPill tone="success">{feito.titulo}</StatusPill></span>
            <p className="text-body text-foreground tabular-nums">{feito.mensagem}</p>
          </section>
          {feito.aviso && <Aviso tom="warning" titulo="Atenção"><p className="text-body text-foreground">{feito.aviso}</p></Aviso>}
          <div className="mt-auto flex flex-col gap-2 pb-2">
            {feito.proxima ? (
              <>
                {feito.proxima.etapa !== "DEVOLVER" && <ActionButton variant="secondary" onClick={voltarLista}>Voltar à lista</ActionButton>}
                <ActionButton onClick={() => seguirPara(feito.proxima!)}>{feito.rotuloProxima ?? "Continuar"}</ActionButton>
              </>
            ) : (
              <ActionButton onClick={voltarLista}>Voltar à lista</ActionButton>
            )}
          </div>
        </div>
      ) : passo === "ORIGEM" ? (
        <div className="flex flex-1 flex-col gap-3">
          <section className="flex flex-col gap-1 rounded-lg border border-primary bg-card p-4" aria-label="Origem">
            <span className="flex items-center gap-2">
              <span className="text-body text-muted-foreground">Vá até</span>
              {item.exige_empilhadeira && <StatusPill tone="neutral" dot={false}>Empilhadeira</StatusPill>}
            </span>
            <span className="font-mono text-heading text-foreground">{enderecoInicial(tarefa)}</span>
            {etapa === "DEVOLVER" && item.hu && <span className="text-body text-foreground">HU <span className="font-mono">{item.hu}</span></span>}
            {etapa === "ABASTECER" && item.caminho === "NO_LUGAR" && (
              <span className="text-body text-muted-foreground">Tire o produto da HU no lugar, sem descer o pallet.</span>
            )}
          </section>
          {etapa !== "DEVOLVER" && <Produto t={tarefa} />}
          {precisaHu && <Aviso tom="warning" titulo="Endereço confirmado"><p className="text-body text-foreground">Agora leia a etiqueta da HU <span className="font-mono">{item.hu}</span>.</p></Aviso>}
          {recusa && (
            <Aviso tom="danger" titulo="Leitura recusada">
              <p className="text-body text-foreground">{recusa.titulo}</p>
              {recusa.detalhe && <p className="text-body text-foreground">{recusa.detalhe}</p>}
              {recusa.instrucao && <p className="text-body text-muted-foreground">{recusa.instrucao}</p>}
            </Aviso>
          )}
          <StickyFooter>
            <ScanField label={rotuloLeituraOrigem(item, etapa, precisaHu)} lastScanned={ultimoLido} onScan={lerOrigem} disabled={!online || ocupado} />
          </StickyFooter>
        </div>
      ) : etapa === "DESCER" ? (
        <div className="flex flex-1 flex-col gap-3">
          <Produto t={tarefa} />
          {item.modo_config === "MISTO" && modoDescida === null ? (
            <>
              <section className="flex flex-col gap-2 rounded-lg border border-border bg-card p-4">
                <span className="text-body text-foreground">Para onde vai esta HU?</span>
                <span className="text-body text-muted-foreground">
                  {tarefa.item.sugere_direto
                    ? "Sugestão: levar direto ao picking, porque a HU vai inteira."
                    : "Sugestão: deixar no staging, porque vai sobrar produto na HU."}
                </span>
              </section>
              <StickyFooter>
                <div className="flex flex-col gap-2">
                  <ActionButton variant={tarefa.item.sugere_direto ? "secondary" : "primary"} onClick={() => setModoDescida("STAGING")} disabled={ocupado}>
                    Deixar no staging
                  </ActionButton>
                  <ActionButton variant={tarefa.item.sugere_direto ? "primary" : "secondary"} onClick={() => { setModoDescida("DIRETO"); void descer(null, true); }} loading={ocupado} disabled={!online}>
                    Levar ao picking
                  </ActionButton>
                </div>
              </StickyFooter>
            </>
          ) : (
            <>
              <section className="flex flex-col gap-1 rounded-lg border border-primary bg-card p-4" aria-label="Staging">
                <span className="text-body text-muted-foreground">Leve para o staging</span>
                <span className="font-mono text-heading text-foreground">{tarefa.staging || "Staging do armazém"}</span>
              </section>
              {recusa && (
                <Aviso tom="danger" titulo="Leitura recusada">
                  <p className="text-body text-foreground">{recusa.titulo}</p>
                  {recusa.detalhe && <p className="text-body text-foreground">{recusa.detalhe}</p>}
                  {recusa.instrucao && <p className="text-body text-muted-foreground">{recusa.instrucao}</p>}
                </Aviso>
              )}
              <StickyFooter>
                <div className="flex flex-col gap-2">
                  {item.modo_config === "MISTO" && (
                    <ActionButton variant="secondary" onClick={() => { setModoDescida(null); setRecusa(null); }} disabled={ocupado}>Mudar o destino</ActionButton>
                  )}
                  <ScanField label="Leia o endereço do staging" lastScanned={ultimoLido} onScan={(c) => void descer(c, false)} disabled={!online || ocupado} />
                </div>
              </StickyFooter>
            </>
          )}
        </div>
      ) : etapa === "ABASTECER" ? (
        <div className="flex flex-1 flex-col gap-3">
          <section className="flex flex-col gap-1 rounded-lg border border-primary bg-card p-4" aria-label="Picking">
            <span className="text-body text-muted-foreground">Leve para o picking</span>
            <span className="font-mono text-heading text-foreground">{item.picking}</span>
            <span className="text-body text-foreground"><span className="font-mono">{item.sku}</span> · {item.descricao}</span>
          </section>

          {item.unidade === "HU_INTEIRA" ? (
            <section className="flex flex-col gap-1 rounded-lg border border-border bg-card p-4">
              <span className="text-body text-muted-foreground">Quantidade</span>
              <span className="text-metric text-foreground tabular-nums">{textoCaixas(quantidadeUn, item.fator) ?? `${n(quantidadeUn)} un.`}</span>
              {decomporCaixas(quantidadeUn, item.fator) && <span className="text-body text-foreground tabular-nums">{n(quantidadeUn)} un. no total</span>}
              <span className="text-body text-muted-foreground">A HU <span className="font-mono">{item.hu}</span> vai inteira para o picking.</span>
            </section>
          ) : (
            <section className="flex flex-col gap-3 rounded-lg border border-border bg-card p-4" aria-label="Quantidade">
              {temCaixa && (
                <Contador id="abast-cx" rotulo={`Caixas de ${n(item.fator)} un.`} valor={entrada.caixas}
                  onChange={(v) => setEntrada((e) => ({ ...e, caixas: v }))} />
              )}
              <Contador id="abast-un" rotulo={temCaixa ? "Unidades soltas" : "Unidades"} valor={entrada.unidades}
                decimal={!!item.aceita_fracao} onChange={(v) => setEntrada((e) => ({ ...e, unidades: v }))} />
              <div className="flex items-baseline justify-between gap-3 border-t border-border pt-2">
                <span className="text-body text-muted-foreground">Total</span>
                <span className="text-heading-sm text-foreground tabular-nums">{n(quantidadeUn)} un.</span>
              </div>
              <span className="text-body text-muted-foreground tabular-nums">Planejado: {textoQuantidade(item)}</span>
              {!noInicial && (
                <ActionButton variant="secondary" onClick={() => setEntrada(inicial)}>
                  Tudo · {textoCaixas(falta, item.fator) ?? `${n(falta)} un.`}
                </ActionButton>
              )}
              {quantidadeUn > falta && <span className="text-body text-warning">Acima do planejado: o sistema confere a reserva ao gravar.</span>}
            </section>
          )}

          {recusa && (
            <Aviso tom="danger" titulo="Não gravou">
              <p className="text-body text-foreground">{recusa.titulo}</p>
              {recusa.detalhe && <p className="text-body text-foreground">{recusa.detalhe}</p>}
              {recusa.instrucao && <p className="text-body text-muted-foreground">{recusa.instrucao}</p>}
            </Aviso>
          )}
          <StickyFooter>
            <ScanField label="Confira a quantidade e leia o picking" lastScanned={ultimoLido} onScan={entregar} disabled={!online || ocupado} />
          </StickyFooter>
        </div>
      ) : (
        <div className="flex flex-1 flex-col gap-3">
          {opcoes.isLoading ? (
            <div className="flex flex-col gap-3" aria-busy="true" aria-label="Carregando opções">
              <Skeleton className="h-24 w-full rounded-lg" />
              <Skeleton className="h-32 w-full rounded-lg" />
            </div>
          ) : opcoes.error ? (
            <Aviso tom="danger" titulo="Sem opções">
              <p className="text-body text-foreground">{parseError(opcoes.error, "abastecimento-devolver-opcoes").title}</p>
              <ActionButton variant="secondary" onClick={() => void opcoes.refetch()}>Tentar de novo</ActionButton>
            </Aviso>
          ) : op ? (
            <>
              <section className="flex flex-col gap-2 rounded-lg border border-border bg-card p-4" aria-label="HU">
                <span className="font-mono text-heading-sm text-foreground">{op.hu}</span>
                <ul className="flex flex-col divide-y divide-border">
                  {op.conteudo.map((c, idx) => (
                    <li key={`${c.sku}-${idx}`} className="flex items-start justify-between gap-3 py-2">
                      <span className="min-w-0">
                        <span className="block font-mono text-body text-foreground">{c.sku}</span>
                        <span className="block truncate text-body text-muted-foreground">
                          {c.descricao}{c.lote ? ` · Lote ${c.lote}` : ""}{c.validade ? ` · Val. ${formatDate(c.validade)}` : ""}
                        </span>
                      </span>
                      <span className="shrink-0 text-heading-sm text-foreground tabular-nums">{n(c.quantidade)} un.</span>
                    </li>
                  ))}
                </ul>
                <span className="text-body text-muted-foreground">Tamanho da HU agora</span>
                <div className="grid grid-cols-5 gap-2" role="radiogroup" aria-label="Tamanho da HU">
                  {op.tamanhos.map((t) => {
                    const atual = (tamanho ?? op.tamanho_atual) === t;
                    return (
                      <button key={t} type="button" role="radio" aria-checked={atual} onClick={() => setTamanho(t)}
                        className={cn("h-12 rounded-md border text-body font-medium transition-colors",
                          atual ? "border-primary bg-primary/10 text-primary" : "border-border bg-card text-foreground")}>
                        {t}
                      </button>
                    );
                  })}
                </div>
              </section>

              {op.estava_em && op.estava_em.aceito ? (
                <section className="flex flex-col gap-1 rounded-lg border border-primary bg-card p-4" aria-label="Destino">
                  <span className="text-body text-muted-foreground">Volte para onde estava</span>
                  <span className="font-mono text-heading text-foreground">{op.estava_em.endereco}</span>
                </section>
              ) : (
                <>
                  {op.estava_em && (
                    <Aviso tom="warning" titulo="Não volta para onde estava">
                      <p className="text-body text-foreground">
                        A HU não cabe mais em <span className="font-mono">{op.estava_em.endereco}</span>. Leia um dos pulmões abaixo ou outro pulmão livre.
                      </p>
                    </Aviso>
                  )}
                  {op.sugestoes.length > 0 ? (
                    <section className="flex flex-col gap-1 rounded-lg border border-primary bg-card p-4" aria-label="Pulmões sugeridos">
                      <span className="text-body text-muted-foreground">Leve para</span>
                      <span className="font-mono text-heading text-foreground">{op.sugestoes[0].endereco}</span>
                      {op.sugestoes.length > 1 && (
                        <span className="text-body text-muted-foreground">
                          Outras opções:{" "}
                          {op.sugestoes.slice(1).map((s, idx) => (
                            <span key={s.endereco_id} className="font-mono text-foreground">{idx > 0 ? ", " : ""}{s.endereco}</span>
                          ))}
                        </span>
                      )}
                    </section>
                  ) : (
                    <Aviso tom="warning" titulo="Sem pulmão livre">
                      <p className="text-body text-foreground">Nenhum pulmão livre comporta esta HU. Leia qualquer pulmão: o sistema confere antes de gravar.</p>
                    </Aviso>
                  )}
                </>
              )}

              {op.juntar_com.length > 0 && (
                <section className="flex flex-col gap-1 rounded-lg border border-border bg-card p-4" aria-label="Juntar com outra HU">
                  <span className="text-body text-muted-foreground">Ou junte com a HU do mesmo produto</span>
                  {op.juntar_com.map((j) => (
                    <span key={j.hu_id} className="text-body text-foreground tabular-nums">
                      <span className="font-mono">{j.hu}</span> em <span className="font-mono">{j.endereco}</span> · {n(j.quantidade)} un.
                    </span>
                  ))}
                  <span className="text-body text-muted-foreground">Para juntar, leia a etiqueta da outra HU.</span>
                </section>
              )}

              {recusa && (
                <Aviso tom="danger" titulo="Leitura recusada">
                  <p className="text-body text-foreground">{recusa.titulo}</p>
                  {recusa.detalhe && <p className="text-body text-foreground">{recusa.detalhe}</p>}
                  {recusa.instrucao && <p className="text-body text-muted-foreground">{recusa.instrucao}</p>}
                </Aviso>
              )}
              <StickyFooter>
                <ScanField label={op.juntar_com.length > 0 ? "Leia o pulmão ou a HU para juntar" : "Leia o pulmão de destino"}
                  lastScanned={ultimoLido} onScan={devolver} disabled={!online || ocupado} />
              </StickyFooter>
            </>
          ) : null}
        </div>
      )}
    </ColetorLayout>
  );
}
