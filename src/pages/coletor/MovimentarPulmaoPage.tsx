/**
 * Coletor › Movimentos › Movimentar pulmão.
 * Ler a HU ou o endereço → escolher o que fazer → escolher HU ou quantidades → ler o destino → feito (com desfazer).
 * Ações: mover HU inteira, juntar HUs, tirar parte, paletizar saldo solto, descer para o picking, subir do picking.
 * Toda regra (disponível × reservado, mistura no pulmão e na HU, capacidade, FEFO, motivo, destino sugerido,
 * idempotência e o prazo do desfazer) é do banco (rpc_coletor_mov_*, rpc_coletor_abast_avulso). Só com conexão.
 */
import { useEffect, useMemo, useRef, useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { Check } from "lucide-react";
import { ColetorLayout } from "@/components/coletor/ColetorLayout";
import { ScanField } from "@/components/coletor/ScanField";
import { ActionButton } from "@/components/coletor/ActionButton";
import { StickyFooter } from "@/components/coletor/StickyFooter";
import { StatusOverlay, type OverlayType } from "@/components/coletor/StatusOverlay";
import { EtapaIndicador } from "@/components/coletor/EtapaIndicador";
import { ConfirmacaoSheet } from "@/components/coletor/ConfirmacaoSheet";
import { ContadorQuantidade } from "@/components/coletor/ContadorQuantidade";
import { AvisoColetor, RecusaAviso, type RecusaColetor } from "@/components/coletor/AvisoColetor";
import { StatusPill } from "@/components/ds";
import { Skeleton } from "@/components/ui/skeleton";
import { useTenant } from "@/contexts/TenantContext";
import { useFeedback } from "@/hooks/useFeedback";
import { useSolicitarImpressao } from "@/hooks/useSolicitarImpressao";
import { parseError } from "@/lib/errorMapper";
import { cn } from "@/lib/utils";
import { formatDate, formatTime } from "@/utils/dateTime";
import { textoCaixas } from "@/lib/quantidadeCaixa";
import {
  MovRpcError, movimentacaoKeys, movimentacaoService, novoIdOperacao,
  type AcaoMov, type HUOrigem, type ItemEscolhido, type ItemOrigem, type OrigemLida, type ResultadoMov, type TamanhoHU, type TipoHU,
} from "@/lib/movimentacaoService";
import {
  ACAO_MOV, MOTIVOS_MOV, ORDEM_ACOES, ROTA_MOV_MENU, TAMANHOS_HU, TIPOS_HU, minutosAte, n, pct,
} from "@/lib/movimentacaoExibicao";

interface Props { onNavigate: (path: string) => void; }

type Passo = "LER" | "ACAO" | "ITENS" | "DESTINO" | "FEITO";
/** Linha que pode ser escolhida: o item e onde ele está (HU ou solto). */
interface Linha extends ItemOrigem { hu: string | null }
/** Pedido ao operador antes de repetir a gravação: motivo ou confirmação (pallet acima do padrão, FEFO). */
type Pedido = { tipo: "motivo"; mensagem: string } | { tipo: "confirmar"; titulo: string; mensagem: string; rotulo: string } | null;
interface Tentativa { codigo: string; huDestino?: string | null; motivo?: string | null; confirmar?: boolean }

const TITULO_FEITO: Record<string, string> = {
  HU_MOVIDA: "HU movida", HUS_JUNTADAS: "HUs juntadas", PARTE_MOVIDA: "Parte movida", SUBIDO_PULMAO: "Guardado no pulmão",
  DESCIDO_PICKING: "Descido para o picking", HU_PALETIZADA: "HU criada",
};

function linhasDaOrigem(o: OrigemLida, acao: AcaoMov): Linha[] {
  const daHu = (h: HUOrigem) => h.itens.map((i) => ({ ...i, hu: h.codigo_hu }));
  const soltas = o.solto.map((i) => ({ ...i, hu: null }));
  const hus = o.tipo_leitura === "HU" ? o.hus.filter((h) => h.hu_id === o.hu_id) : o.hus;
  if (acao === "PALETIZAR" || acao === "SUBIR") return soltas;
  return [...hus.flatMap(daHu), ...(o.tipo_leitura === "HU" ? [] : soltas)];
}

function Origem({ o }: { o: OrigemLida }) {
  return (
    <section className="flex flex-col gap-1 rounded-lg border border-border bg-card p-4" aria-label="Origem">
      <span className="flex items-center gap-2">
        <span className="text-body text-muted-foreground">Origem</span>
        <StatusPill tone="neutral" dot={false}>{o.endereco.tipo === "PICKING" ? "Picking" : "Pulmão"}</StatusPill>
      </span>
      <span className="font-mono text-heading text-foreground">{o.endereco.descricao}</span>
      <span className="text-body text-muted-foreground tabular-nums">
        {o.tipo_leitura === "HU"
          ? <span className="font-mono text-foreground">{o.hus.find((h) => h.hu_id === o.hu_id)?.codigo_hu}</span>
          : `${o.hus.length === 1 ? "1 HU" : `${o.hus.length} HUs`}${o.solto.length ? ` · ${o.solto.length === 1 ? "1 item solto" : `${o.solto.length} itens soltos`}` : ""}`}
      </span>
    </section>
  );
}

function ItemTexto({ i }: { i: Linha }) {
  return (
    <span className="min-w-0">
      <span className="block font-mono text-body text-foreground">{i.sku}</span>
      <span className="block truncate text-body text-muted-foreground">{i.produto}</span>
      <span className="block text-body text-muted-foreground tabular-nums">
        {i.lote ? `Lote ${i.lote}` : "Sem lote"}{i.data_validade ? ` · Val. ${formatDate(i.data_validade)}` : ""}
        {" · "}{i.hu ? <span className="font-mono">{i.hu}</span> : "Solto"}
      </span>
    </span>
  );
}

export function MovimentarPulmaoPage({ onNavigate }: Props) {
  const queryClient = useQueryClient();
  const feedback = useFeedback();
  const { solicitarComResultado } = useSolicitarImpressao();
  const { armazemId: armazemCtx } = useTenant();
  const armazemId = armazemCtx || localStorage.getItem("core_armazem_id") || "";
  const online = typeof navigator === "undefined" || navigator.onLine;

  const [passo, setPasso] = useState<Passo>("LER");
  const [origem, setOrigem] = useState<OrigemLida | null>(null);
  const [acao, setAcao] = useState<AcaoMov | null>(null);
  const [huSel, setHuSel] = useState<HUOrigem | null>(null);
  const [qtds, setQtds] = useState<Record<string, number>>({});
  const [huModo, setHuModo] = useState<"NOVA" | "EXISTENTE">("NOVA");
  const [tipoHu, setTipoHu] = useState<TipoHU>("PALLET");
  const [tamanho, setTamanho] = useState<TamanhoHU | null>(null);
  const [enderecoLido, setEnderecoLido] = useState<string | null>(null);
  const [motivo, setMotivo] = useState<string | null>(null);
  const [pedido, setPedido] = useState<Pedido>(null);
  const [recusa, setRecusa] = useState<RecusaColetor | null>(null);
  const [ultimoLido, setUltimoLido] = useState("");
  const [ocupado, setOcupado] = useState(false);
  const [feito, setFeito] = useState<ResultadoMov | null>(null);
  const [etiqueta, setEtiqueta] = useState<{ ok: boolean; mensagem?: string } | null>(null);
  const [confirmarDesfazer, setConfirmarDesfazer] = useState(false);
  const [agora, setAgora] = useState(Date.now());
  const [overlay, setOverlay] = useState<OverlayType>(null);
  const [overlayMsg, setOverlayMsg] = useState("");
  const idOperacao = useRef(novoIdOperacao());
  const tentativa = useRef<Tentativa | null>(null);

  // Relógio do "pode desfazer por mais N min".
  useEffect(() => {
    if (passo !== "FEITO") return;
    const t = setInterval(() => setAgora(Date.now()), 15_000);
    return () => clearInterval(t);
  }, [passo]);

  const recomecar = () => {
    setPasso("LER"); setOrigem(null); setAcao(null); setHuSel(null); setQtds({}); setHuModo("NOVA"); setTipoHu("PALLET");
    setTamanho(null); setEnderecoLido(null); setMotivo(null); setPedido(null); setRecusa(null); setFeito(null); setEtiqueta(null);
    idOperacao.current = novoIdOperacao();
    tentativa.current = null;
  };

  const recusar = (e: unknown, contexto: string) => {
    feedback.error();
    const p = parseError(e, contexto);
    setRecusa({ titulo: p.title, detalhe: p.details, instrucao: p.instruction });
  };

  // ───── 1. Ler a origem ─────
  const lerOrigem = async (codigo: string) => {
    if (!codigo.trim() || ocupado) return;
    setUltimoLido(codigo);
    setRecusa(null);
    setOcupado(true);
    try {
      const o = await movimentacaoService.lerOrigem(armazemId, codigo);
      feedback.success();
      setOrigem(o);
      setUltimoLido("");
      setPasso("ACAO");
    } catch (e) {
      recusar(e, "mov-ler-origem");
    } finally {
      setOcupado(false);
    }
  };

  // ───── 2. Escolher a ação ─────
  const escolherAcao = (a: AcaoMov) => {
    if (!origem) return;
    setAcao(a);
    setRecusa(null);
    setQtds({});
    if (a === "MOVER_HU" || a === "JUNTAR") {
      const hu = origem.tipo_leitura === "HU" ? origem.hus.find((h) => h.hu_id === origem.hu_id) : origem.hus.length === 1 ? origem.hus[0] : null;
      setHuSel(hu ?? null);
      setPasso(hu ? "DESTINO" : "ITENS");
      return;
    }
    setHuSel(null);
    // Uma linha só: já vem escolhida com o disponível.
    const ls = linhasDaOrigem(origem, a);
    if (ls.length === 1) setQtds({ [ls[0].estoque_geral_id]: ls[0].disponivel });
    setPasso("ITENS");
  };

  const linhas = useMemo(() => (origem && acao ? linhasDaOrigem(origem, acao) : []), [origem, acao]);
  const itens: ItemEscolhido[] = useMemo(
    () => Object.entries(qtds).filter(([, q]) => q > 0).map(([estoque_geral_id, quantidade]) => ({ estoque_geral_id, quantidade })),
    [qtds]);
  const totalEscolhido = itens.reduce((s, i) => s + i.quantidade, 0);
  const acimaDoDisponivel = linhas.some((l) => (qtds[l.estoque_geral_id] ?? 0) > l.disponivel);
  const usaItens = acao === "TIRAR_PARTE" || acao === "DESCER" || acao === "PALETIZAR" || acao === "SUBIR";

  // ───── 3. Destinos sugeridos ─────
  const destinos = useQuery({
    queryKey: [...movimentacaoKeys.todas, "destinos", origem?.endereco.id, acao, huSel?.hu_id, itens],
    queryFn: () => movimentacaoService.destinos({
      armazemId, acao: acao!, origemId: origem!.endereco.id, huId: huSel?.hu_id ?? null, itens: usaItens ? itens : null,
    }),
    enabled: passo === "DESTINO" && !!origem && !!acao && acao !== "PALETIZAR" && online,
    staleTime: 0,
  });
  const sugerido = destinos.data?.pulmoes[0] ?? null;

  const precisaMotivoAntes = !!origem?.regras.exige_motivo && acao !== "PALETIZAR";

  // ───── 4. Gravar ─────
  const gravar = async (t: Tentativa) => {
    if (!origem || !acao || ocupado) return;
    tentativa.current = t;
    setRecusa(null);
    setOcupado(true);
    const motivoUsado = t.motivo ?? motivo;
    try {
      let r: ResultadoMov;
      switch (acao) {
        case "MOVER_HU":
          r = await movimentacaoService.moverHU({ huId: huSel!.hu_id, codigoDestino: t.codigo, sugeridoId: sugerido?.endereco_id, motivo: motivoUsado, idOperacao: idOperacao.current });
          break;
        case "JUNTAR":
          r = await movimentacaoService.juntar({ huOrigemId: huSel!.hu_id, codigoHuDestino: t.codigo, confirmarExcesso: t.confirmar, idOperacao: idOperacao.current });
          break;
        case "TIRAR_PARTE":
        case "SUBIR":
          r = await movimentacaoService.tirarParte({
            origemId: origem.endereco.id, itens, codigoDestino: t.codigo, huDestino: t.huDestino ?? "NOVA", tipoHu, tamanho,
            sugeridoId: sugerido?.endereco_id, motivo: motivoUsado, confirmarExcesso: t.confirmar, idOperacao: idOperacao.current,
          });
          break;
        case "DESCER":
          r = await movimentacaoService.descer({ origemId: origem.endereco.id, itens, codigoPicking: t.codigo, confirmarFefo: t.confirmar, idOperacao: idOperacao.current });
          break;
        case "PALETIZAR":
          r = await movimentacaoService.paletizar({ enderecoId: origem.endereco.id, linhas: itens, tipoHu, tamanho, idOperacao: idOperacao.current });
          break;
      }
      feedback.success();
      setOverlay("success");
      setOverlayMsg(TITULO_FEITO[r.codigo] ?? "Movimento feito");
      setFeito(r);
      setPedido(null);
      setPasso("FEITO");
      idOperacao.current = novoIdOperacao();
      void queryClient.invalidateQueries({ queryKey: movimentacaoKeys.todas });
      if (r.etiqueta) void imprimir(r.etiqueta.hu_id, r.etiqueta.codigo_hu);
    } catch (e) {
      if (e instanceof MovRpcError && e.codigo === "MOTIVO_OBRIGATORIO") {
        feedback.error();
        setPedido({ tipo: "motivo", mensagem: e.mensagem });
      } else if (e instanceof MovRpcError && e.podeConfirmar) {
        feedback.error();
        setPedido({
          tipo: "confirmar", mensagem: e.mensagem,
          titulo: e.codigo === "FEFO_VALIDADE_MAIS_CURTA" ? "Há validade mais curta" : "Passa do pallet padrão",
          rotulo: e.codigo === "FEFO_VALIDADE_MAIS_CURTA" ? "Descer este mesmo" : "Cabe, confirmar",
        });
      } else {
        recusar(e, `mov-${acao.toLowerCase()}`);
      }
    } finally {
      setOcupado(false);
    }
  };

  const lerDestino = (codigo: string) => {
    if (!codigo.trim()) return;
    setUltimoLido(codigo);
    if ((acao === "TIRAR_PARTE" || acao === "SUBIR") && huModo === "EXISTENTE" && !enderecoLido) {
      setRecusa(null);
      setEnderecoLido(codigo.trim());
      return;
    }
    if ((acao === "TIRAR_PARTE" || acao === "SUBIR") && huModo === "EXISTENTE" && enderecoLido) {
      void gravar({ codigo: enderecoLido, huDestino: codigo.trim() });
      return;
    }
    void gravar({ codigo });
  };

  const imprimir = async (huId: string, codigoHu: string) => {
    const r = await solicitarComResultado({
      tipoEtiqueta: "HU", dados: { codigo_hu: codigoHu, tipo_hu: tipoHu, tamanho: tamanho ?? "" },
      origem: "MOV_PULMAO", documentoOrigemId: huId, tipoDocumentoOrigem: "hu", prioridade: 3,
    });
    setEtiqueta({ ok: r.ok, mensagem: r.mensagem });
  };

  const desfazer = async () => {
    if (!feito?.tarefa_id) return;
    setOcupado(true);
    try {
      await movimentacaoService.desfazer(feito.tarefa_id, novoIdOperacao());
      feedback.success();
      setConfirmarDesfazer(false);
      setOverlay("success");
      setOverlayMsg("Movimento desfeito");
      void queryClient.invalidateQueries({ queryKey: movimentacaoKeys.todas });
      recomecar();
    } catch (e) {
      setConfirmarDesfazer(false);
      recusar(e, "mov-desfazer");
    } finally {
      setOcupado(false);
    }
  };

  const voltar = () => {
    setRecusa(null);
    if (passo === "DESTINO") {
      setEnderecoLido(null);
      const escolheuHu = (acao === "MOVER_HU" || acao === "JUNTAR") && origem?.tipo_leitura === "ENDERECO" && (origem?.hus.length ?? 0) > 1;
      setPasso(usaItens || escolheuHu ? "ITENS" : "ACAO");
      return;
    }
    if (passo === "ITENS") { setPasso("ACAO"); return; }
    if (passo === "ACAO") { recomecar(); return; }
    onNavigate(ROTA_MOV_MENU);
  };

  const etapa: 1 | 2 | 3 = passo === "LER" ? 1 : passo === "ACAO" || passo === "ITENS" ? 2 : 3;
  const titulo = passo === "FEITO" && feito ? TITULO_FEITO[feito.codigo] ?? "Movimento feito" : acao && passo !== "ACAO" ? ACAO_MOV[acao].titulo : "Movimentar pulmão";
  const restante = minutosAte(feito?.desfazer_ate, agora);

  return (
    <ColetorLayout title={titulo} onNavigate={onNavigate} showBack={passo !== "FEITO"} backPath={passo === "LER" ? ROTA_MOV_MENU : undefined}
      onBack={passo === "LER" ? undefined : voltar}>
      <StatusOverlay type={overlay} message={overlayMsg} onDone={() => setOverlay(null)} />
      {passo !== "FEITO" && <EtapaIndicador etapa={etapa} />}

      {!online && passo !== "FEITO" && (
        <p role="status" className="rounded-lg border border-warning/40 bg-warning/10 p-3 text-body text-foreground">
          Movimentar pulmão precisa de conexão. Aguarde o sinal voltar.
        </p>
      )}

      {passo === "LER" && (
        <div className="flex flex-1 flex-col gap-3">
          <section className="flex flex-col gap-1 rounded-lg border border-border bg-card p-4">
            <span className="text-body text-foreground">Leia a etiqueta da HU ou o endereço de origem.</span>
            <span className="text-body text-muted-foreground">Pulmão para mover, juntar, tirar parte, paletizar ou descer. Picking para subir ao pulmão.</span>
          </section>
          {recusa && <RecusaAviso recusa={recusa} titulo="Leitura recusada" />}
          <StickyFooter>
            <ScanField label="Leia a HU ou o endereço" lastScanned={ultimoLido} onScan={(c) => void lerOrigem(c)} disabled={!online || ocupado} />
          </StickyFooter>
        </div>
      )}

      {passo === "ACAO" && origem && (
        <div className="flex flex-1 flex-col gap-3">
          <Origem o={origem} />
          {origem.pendencias.length > 0 && (
            <AvisoColetor tom="warning" titulo="Tarefa aberta aqui">
              {origem.pendencias.map((p) => (
                <p key={p.tarefa_id} className="text-body text-foreground">{p.tipo_tarefa}{p.endereco ? ` · ${p.endereco}` : ""}</p>
              ))}
              <p className="text-body text-muted-foreground">O que estiver reservado por ela não pode ser movido.</p>
            </AvisoColetor>
          )}
          {origem.aviso && <AvisoColetor tom="warning" titulo="Atenção"><p className="text-body text-foreground">{origem.aviso}</p></AvisoColetor>}
          {origem.acoes.length > 0 && (
            <nav aria-label="O que fazer" className="flex flex-col gap-2">
              <span className="text-body text-muted-foreground">O que vai fazer?</span>
              {ORDEM_ACOES.filter((a) => origem.acoes.includes(a)).map((a) => (
                <button key={a} type="button" onClick={() => escolherAcao(a)}
                  className="flex min-h-[64px] flex-col items-start gap-0.5 rounded-lg border border-border bg-card px-4 py-3 text-left transition-colors active:bg-muted">
                  <span className="text-heading-sm text-foreground">{ACAO_MOV[a].titulo}</span>
                  <span className="text-body text-muted-foreground">{ACAO_MOV[a].descricao}</span>
                </button>
              ))}
            </nav>
          )}
          <StickyFooter>
            <ActionButton variant="secondary" onClick={recomecar}>Ler outra origem</ActionButton>
          </StickyFooter>
        </div>
      )}

      {passo === "ITENS" && origem && acao && (
        <div className="flex flex-1 flex-col gap-3">
          <Origem o={origem} />
          {acao === "MOVER_HU" || acao === "JUNTAR" ? (
            <section className="flex flex-col gap-2" aria-label="Escolha a HU">
              <span className="text-body text-muted-foreground">Qual HU?</span>
              {origem.hus.map((h) => (
                <button key={h.hu_id} type="button" onClick={() => { setHuSel(h); setPasso("DESTINO"); }}
                  className="flex min-h-[64px] items-center justify-between gap-3 rounded-lg border border-border bg-card px-4 py-3 text-left active:bg-muted">
                  <span className="min-w-0">
                    <span className="block font-mono text-heading-sm text-foreground">{h.codigo_hu}</span>
                    <span className="block text-body text-muted-foreground tabular-nums">
                      {h.itens.length === 1 ? `${h.itens[0].sku} · ${n(h.itens[0].quantidade)} un.` : `${h.itens.length} itens`}
                    </span>
                  </span>
                  <span className="shrink-0 text-body text-muted-foreground tabular-nums">{pct(h.ocupacao_pct)} do pallet</span>
                </button>
              ))}
            </section>
          ) : (
            <>
              <span className="text-body text-muted-foreground">
                {acao === "DESCER" ? "Escolha o que desce (um produto por vez) e quanto." : acao === "PALETIZAR" ? "Escolha o saldo solto que vai para a HU nova." : "Escolha o que vai e quanto."}
              </span>
              {linhas.length === 0 ? (
                <AvisoColetor tom="warning" titulo="Nada para escolher"><p className="text-body text-foreground">Não há saldo livre para esta ação aqui.</p></AvisoColetor>
              ) : linhas.map((l) => {
                const escolhida = l.estoque_geral_id in qtds;
                const q = qtds[l.estoque_geral_id] ?? 0;
                return (
                  <section key={l.estoque_geral_id} className={cn("flex flex-col gap-3 rounded-lg border bg-card p-4", escolhida ? "border-primary" : "border-border")}>
                    <button type="button" aria-pressed={escolhida} disabled={l.disponivel <= 0}
                      onClick={() => setQtds((m) => { const x = { ...m }; if (escolhida) delete x[l.estoque_geral_id]; else x[l.estoque_geral_id] = l.disponivel; return x; })}
                      className="flex items-start justify-between gap-3 text-left disabled:opacity-60">
                      <ItemTexto i={l} />
                      <span className="flex shrink-0 flex-col items-end gap-1">
                        <span className="text-heading-sm text-foreground tabular-nums">{n(l.disponivel)} un.</span>
                        {l.reservado > 0 && <StatusPill tone="warning">{n(l.reservado)} reservado</StatusPill>}
                        {escolhida && <Check className="h-5 w-5 text-primary" aria-label="Escolhido" />}
                      </span>
                    </button>
                    {escolhida && (
                      <>
                        <ContadorQuantidade id={`qtd-${l.estoque_geral_id}`} rotulo="Quantidade a mover (un.)" valor={q} max={l.disponivel}
                          onChange={(v) => setQtds((m) => ({ ...m, [l.estoque_geral_id]: v }))} />
                        {textoCaixas(q, l.un_por_caixa) && <span className="text-body text-muted-foreground tabular-nums">{textoCaixas(q, l.un_por_caixa)}</span>}
                        {q > l.disponivel && <span className="text-body text-danger">Só {n(l.disponivel)} un. estão livres.</span>}
                        {q !== l.disponivel && (
                          <ActionButton variant="secondary" onClick={() => setQtds((m) => ({ ...m, [l.estoque_geral_id]: l.disponivel }))}>Tudo · {n(l.disponivel)} un.</ActionButton>
                        )}
                      </>
                    )}
                  </section>
                );
              })}
              {recusa && <RecusaAviso recusa={recusa} />}
              <StickyFooter>
                <ActionButton onClick={() => { setRecusa(null); setEnderecoLido(null); setPasso("DESTINO"); }}
                  disabled={itens.length === 0 || acimaDoDisponivel}>
                  {itens.length === 0 ? "Escolha pelo menos um item" : `Continuar · ${n(totalEscolhido)} un.`}
                </ActionButton>
              </StickyFooter>
            </>
          )}
        </div>
      )}

      {passo === "DESTINO" && origem && acao && (
        <div className="flex flex-1 flex-col gap-3">
          {huSel && (
            <section className="flex flex-col gap-1 rounded-lg border border-border bg-card p-4" aria-label="HU">
              <span className="text-body text-muted-foreground">HU em <span className="font-mono">{origem.endereco.descricao}</span></span>
              <span className="font-mono text-heading-sm text-foreground">{huSel.codigo_hu}</span>
              <span className="text-body text-muted-foreground tabular-nums">
                {huSel.itens.length === 1 ? `${huSel.itens[0].sku} · ${n(huSel.itens[0].quantidade)} un.` : `${huSel.itens.length} itens`} · {pct(huSel.ocupacao_pct)} do pallet
              </span>
            </section>
          )}
          {usaItens && (
            <section className="flex flex-col gap-1 rounded-lg border border-border bg-card p-4" aria-label="O que vai">
              <span className="text-body text-muted-foreground">Sai de <span className="font-mono">{origem.endereco.descricao}</span></span>
              {itens.map((i) => {
                const l = linhas.find((x) => x.estoque_geral_id === i.estoque_geral_id);
                return (
                  <span key={i.estoque_geral_id} className="text-body text-foreground tabular-nums">
                    <span className="font-mono">{l?.sku}</span>{l?.lote ? ` · Lote ${l.lote}` : ""} · {n(i.quantidade)} un.
                  </span>
                );
              })}
            </section>
          )}

          {acao === "PALETIZAR" ? (
            <EscolhaHU tipoHu={tipoHu} setTipoHu={setTipoHu} tamanho={tamanho} setTamanho={setTamanho} />
          ) : destinos.isLoading ? (
            <div className="flex flex-col gap-3" aria-busy="true" aria-label="Carregando destinos"><Skeleton className="h-24 w-full rounded-lg" /></div>
          ) : destinos.error ? (
            <AvisoColetor tom="danger" titulo="Sem sugestão">
              <p className="text-body text-foreground">{parseError(destinos.error, "mov-destinos").title}</p>
              <p className="text-body text-muted-foreground">Você ainda pode ler o destino: o sistema confere antes de gravar.</p>
            </AvisoColetor>
          ) : destinos.data ? (
            <Sugestoes acao={acao} d={destinos.data} />
          ) : null}

          {(acao === "TIRAR_PARTE" || acao === "SUBIR") && (
            <section className="flex flex-col gap-2 rounded-lg border border-border bg-card p-4" aria-label="HU de destino">
              <span className="text-body text-muted-foreground">Vai para qual HU?</span>
              <div className="grid grid-cols-2 gap-2" role="radiogroup" aria-label="HU de destino">
                {(["NOVA", "EXISTENTE"] as const).map((m) => (
                  <button key={m} type="button" role="radio" aria-checked={huModo === m} onClick={() => { setHuModo(m); setEnderecoLido(null); }}
                    className={cn("h-12 rounded-md border text-body font-medium transition-colors",
                      huModo === m ? "border-primary bg-primary/10 text-primary" : "border-border bg-card text-foreground")}>
                    {m === "NOVA" ? "HU nova" : "HU que já está lá"}
                  </button>
                ))}
              </div>
              {huModo === "NOVA" && <EscolhaHU tipoHu={tipoHu} setTipoHu={setTipoHu} tamanho={tamanho} setTamanho={setTamanho} embutido />}
              {huModo === "EXISTENTE" && enderecoLido && (
                <span className="text-body text-foreground">Destino <span className="font-mono">{enderecoLido}</span>. Agora leia a HU que está lá.</span>
              )}
            </section>
          )}

          {precisaMotivoAntes && (
            <section className="flex flex-col gap-2 rounded-lg border border-border bg-card p-4" aria-label="Motivo">
              <span className="text-body text-muted-foreground">Motivo do movimento (regra do armazém)</span>
              <Motivos valor={motivo} onEscolher={setMotivo} />
            </section>
          )}

          {recusa && <RecusaAviso recusa={recusa} />}
          <StickyFooter>
            {acao === "PALETIZAR" ? (
              <ActionButton onClick={() => void gravar({ codigo: "" })} loading={ocupado} disabled={!online || itens.length === 0}>
                Paletizar e imprimir etiqueta
              </ActionButton>
            ) : (
              <div className="flex flex-col gap-2">
                {huModo === "EXISTENTE" && enderecoLido && (
                  <ActionButton variant="secondary" onClick={() => setEnderecoLido(null)} disabled={ocupado}>Trocar o endereço</ActionButton>
                )}
                <ScanField
                  label={(acao === "TIRAR_PARTE" || acao === "SUBIR") && huModo === "EXISTENTE" && enderecoLido ? "Leia a HU do destino" : ACAO_MOV[acao].destino}
                  lastScanned={ultimoLido} onScan={lerDestino}
                  disabled={!online || ocupado || (precisaMotivoAntes && !motivo)} />
              </div>
            )}
          </StickyFooter>
        </div>
      )}

      {passo === "FEITO" && feito && (
        <div className="flex flex-1 flex-col gap-4">
          <section className="flex flex-col gap-2 rounded-lg border border-border bg-card p-4">
            <span className="self-start"><StatusPill tone="success">{TITULO_FEITO[feito.codigo] ?? "Movimento feito"}</StatusPill></span>
            <p className="text-body text-foreground tabular-nums">{feito.mensagem}</p>
            {feito.de && feito.para && (
              <p className="text-body text-muted-foreground"><span className="font-mono">{feito.de}</span> → <span className="font-mono text-foreground">{feito.para}</span></p>
            )}
            {feito.repetida && <p className="text-body text-muted-foreground">Esta leitura já tinha sido gravada; nada foi feito de novo.</p>}
          </section>
          {feito.origens_desmontadas && feito.origens_desmontadas.length > 0 && (
            <AvisoColetor tom="info" titulo="HU vazia">
              <p className="text-body text-foreground">
                {feito.origens_desmontadas.length === 1 ? "A HU de origem ficou vazia e foi desmontada: " : "As HUs de origem ficaram vazias e foram desmontadas: "}
                <span className="font-mono">{feito.origens_desmontadas.join(", ")}</span>. Retire a etiqueta.
              </p>
            </AvisoColetor>
          )}
          {feito.etiqueta && (
            etiqueta === null ? (
              <p className="text-body text-muted-foreground" role="status">Enviando a etiqueta <span className="font-mono">{feito.etiqueta.codigo_hu}</span>…</p>
            ) : etiqueta.ok ? (
              <p className="text-body text-foreground" role="status">Etiqueta <span className="font-mono">{feito.etiqueta.codigo_hu}</span> enviada para a impressora. Cole na HU.</p>
            ) : (
              <AvisoColetor tom="warning" titulo="Etiqueta não saiu">
                <p className="text-body text-foreground">{etiqueta.mensagem || "A impressora não recebeu a etiqueta."}</p>
                <ActionButton variant="secondary" onClick={() => { setEtiqueta(null); void imprimir(feito.etiqueta!.hu_id, feito.etiqueta!.codigo_hu); }}>Imprimir de novo</ActionButton>
              </AvisoColetor>
            )
          )}
          {recusa && <RecusaAviso recusa={recusa} titulo="Não desfez" />}
          <div className="mt-auto flex flex-col gap-2 pb-2">
            {feito.tarefa_id && restante > 0 && (
              <ActionButton variant="secondary" onClick={() => setConfirmarDesfazer(true)} disabled={ocupado}>
                Desfazer · até {formatTime(feito.desfazer_ate!)}
              </ActionButton>
            )}
            <ActionButton variant="secondary" onClick={() => onNavigate(ROTA_MOV_MENU)}>Voltar aos movimentos</ActionButton>
            <ActionButton onClick={recomecar}>Novo movimento</ActionButton>
          </div>
        </div>
      )}

      <ConfirmacaoSheet open={pedido?.tipo === "confirmar"} titulo={pedido?.tipo === "confirmar" ? pedido.titulo : ""}
        confirmar={pedido?.tipo === "confirmar" ? pedido.rotulo : "Confirmar"} voltar="Escolher outro destino" carregando={ocupado}
        onConfirmar={() => tentativa.current && void gravar({ ...tentativa.current, confirmar: true })}
        onFechar={() => setPedido(null)}>
        <p className="text-body text-foreground">{pedido?.mensagem}</p>
      </ConfirmacaoSheet>

      {pedido?.tipo === "motivo" && (
        <ConfirmacaoSheet open titulo="Informe o motivo" confirmar="Gravar com este motivo" voltar="Voltar" carregando={ocupado}
          onConfirmar={() => motivo && tentativa.current && void gravar({ ...tentativa.current, motivo })}
          onFechar={() => setPedido(null)}>
          <p className="text-body text-muted-foreground">{pedido.mensagem}</p>
          <Motivos valor={motivo} onEscolher={setMotivo} />
        </ConfirmacaoSheet>
      )}

      <ConfirmacaoSheet open={confirmarDesfazer} titulo="Desfazer este movimento?" confirmar="Desfazer" variante="danger" carregando={ocupado}
        onConfirmar={() => void desfazer()} onFechar={() => setConfirmarDesfazer(false)}>
        <p className="text-body text-foreground">
          O estoque e a HU voltam para onde estavam. Leve {feito?.codigo === "DESCIDO_PICKING" ? "o produto" : "a HU"} de volta para{" "}
          <span className="font-mono">{feito?.de}</span>.
        </p>
      </ConfirmacaoSheet>
    </ColetorLayout>
  );
}

function Sugestoes({ acao, d }: { acao: AcaoMov; d: NonNullable<Awaited<ReturnType<typeof movimentacaoService.destinos>>> }) {
  if (acao === "DESCER") {
    if (d.pickings.length === 0) return <AvisoColetor tom="warning" titulo="Sem picking"><p className="text-body text-foreground">Este produto não tem picking neste armazém. Peça ao gestor para mapear.</p></AvisoColetor>;
    return (
      <section className="flex flex-col gap-1 rounded-lg border border-primary bg-card p-4" aria-label="Picking do produto">
        <span className="text-body text-muted-foreground">Leve para o picking</span>
        {d.pickings.map((p) => (
          <span key={p.endereco_id} className="flex items-baseline justify-between gap-3">
            <span className="font-mono text-heading text-foreground">{p.endereco}</span>
            <span className="text-body text-muted-foreground tabular-nums">tem {n(p.saldo)}{p.maximo ? ` de ${n(p.maximo)}` : ""} un.</span>
          </span>
        ))}
      </section>
    );
  }
  if (acao === "JUNTAR") {
    if (d.hus.length === 0) return <AvisoColetor tom="warning" titulo="Sem HU sugerida"><p className="text-body text-foreground">Nenhuma HU do mesmo produto comporta esta. Leia a HU que quiser: o sistema confere antes de gravar.</p></AvisoColetor>;
    return (
      <section className="flex flex-col gap-2 rounded-lg border border-primary bg-card p-4" aria-label="HUs que comportam">
        <span className="text-body text-muted-foreground">Junte com</span>
        {d.hus.map((h) => (
          <span key={h.hu_id} className="flex items-baseline justify-between gap-3">
            <span><span className="font-mono text-heading-sm text-foreground">{h.codigo_hu}</span> <span className="text-body text-muted-foreground">em <span className="font-mono">{h.endereco}</span></span></span>
            <span className="text-body text-muted-foreground tabular-nums">{pct(h.ocupacao_pct)} → {pct(h.ocupacao_depois_pct)}</span>
          </span>
        ))}
      </section>
    );
  }
  return (
    <>
      {d.pulmoes.length > 0 ? (
        <section className="flex flex-col gap-1 rounded-lg border border-primary bg-card p-4" aria-label="Pulmões sugeridos">
          <span className="text-body text-muted-foreground">Leve para</span>
          <span className="font-mono text-heading text-foreground">{d.pulmoes[0].endereco}</span>
          {d.pulmoes[0].motivo && <span className="text-body text-muted-foreground">{d.pulmoes[0].motivo}</span>}
          {d.reservado && d.reservado_min ? <span className="text-body text-muted-foreground">Reservado para você por {d.reservado_min} min.</span> : null}
          {d.pulmoes.length > 1 && (
            <span className="text-body text-muted-foreground">
              Outras opções: {d.pulmoes.slice(1).map((p, i) => <span key={p.endereco_id} className="font-mono text-foreground">{i > 0 ? ", " : ""}{p.endereco}</span>)}
            </span>
          )}
        </section>
      ) : (
        <AvisoColetor tom="warning" titulo="Sem pulmão sugerido"><p className="text-body text-foreground">Leia o pulmão que quiser: o sistema confere antes de gravar.</p></AvisoColetor>
      )}
      {(acao === "TIRAR_PARTE" || acao === "SUBIR") && d.hus.length > 0 && (
        <section className="flex flex-col gap-1 rounded-lg border border-border bg-card p-4" aria-label="HUs do mesmo produto">
          <span className="text-body text-muted-foreground">HUs do mesmo produto que comportam</span>
          {d.hus.map((h) => (
            <span key={h.hu_id} className="text-body text-foreground tabular-nums">
              <span className="font-mono">{h.codigo_hu}</span> em <span className="font-mono">{h.endereco}</span> · {pct(h.ocupacao_pct)} → {pct(h.ocupacao_depois_pct)}
            </span>
          ))}
        </section>
      )}
    </>
  );
}

function EscolhaHU({ tipoHu, setTipoHu, tamanho, setTamanho, embutido = false }: {
  tipoHu: TipoHU; setTipoHu: (t: TipoHU) => void; tamanho: TamanhoHU | null; setTamanho: (t: TamanhoHU | null) => void; embutido?: boolean;
}) {
  const conteudo = (
    <>
      <span className="text-body text-muted-foreground">Tipo da HU nova</span>
      <div className="grid grid-cols-4 gap-2" role="radiogroup" aria-label="Tipo da HU">
        {TIPOS_HU.map((t) => (
          <button key={t.valor} type="button" role="radio" aria-checked={tipoHu === t.valor} onClick={() => setTipoHu(t.valor)}
            className={cn("h-12 rounded-md border text-body font-medium transition-colors",
              tipoHu === t.valor ? "border-primary bg-primary/10 text-primary" : "border-border bg-card text-foreground")}>
            {t.rotulo}
          </button>
        ))}
      </div>
      <span className="text-body text-muted-foreground">Tamanho (opcional)</span>
      <div className="grid grid-cols-5 gap-2" role="radiogroup" aria-label="Tamanho da HU">
        {TAMANHOS_HU.map((t) => (
          <button key={t} type="button" role="radio" aria-checked={tamanho === t} onClick={() => setTamanho(tamanho === t ? null : t)}
            className={cn("h-12 rounded-md border text-body font-medium transition-colors",
              tamanho === t ? "border-primary bg-primary/10 text-primary" : "border-border bg-card text-foreground")}>
            {t}
          </button>
        ))}
      </div>
    </>
  );
  if (embutido) return conteudo;
  return <section className="flex flex-col gap-2 rounded-lg border border-border bg-card p-4" aria-label="HU nova">{conteudo}</section>;
}

function Motivos({ valor, onEscolher }: { valor: string | null; onEscolher: (m: string) => void }) {
  return (
    <div className="flex flex-col gap-2" role="radiogroup" aria-label="Motivo">
      {MOTIVOS_MOV.map((m) => (
        <button key={m} type="button" role="radio" aria-checked={valor === m} onClick={() => onEscolher(m)}
          className={cn("min-h-12 rounded-md border px-3 text-left text-body font-medium transition-colors",
            valor === m ? "border-primary bg-primary/10 text-primary" : "border-border bg-card text-foreground")}>
          {m}
        </button>
      ))}
    </div>
  );
}
