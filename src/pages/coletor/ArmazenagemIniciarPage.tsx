import { useState, useEffect, useCallback } from "react";
import { normalizarCodigoHU, pareceCodigoHU } from "@/lib/huService";
import { CHAVE_HU_ARMAZENAGEM } from "./ArmazenagemHUPage";
import { supabase } from "@/integrations/supabase/client";
import { ColetorLayout } from "@/components/coletor/ColetorLayout";
import { ScanField } from "@/components/coletor/ScanField";
import { ActionButton } from "@/components/coletor/ActionButton";
import { StatusOverlay, OverlayType } from "@/components/coletor/StatusOverlay";
import { ResultDialog } from "@/components/feedback/ResultDialog";
import { useResultDialog } from "@/hooks/useResultDialog";
import { useOffline } from "@/contexts/OfflineContext";
import { Loader2, Database, Check, Lock, TrendingUp, Ban, CircleCheck, ChevronDown, ChevronUp, Info, WifiOff, OctagonX, TriangleAlert, MapPinPlus } from "lucide-react";
import { useOcorrenciaColetorContext } from "@/contexts/OcorrenciaColetorContext";
import { EtapaIndicador } from "@/components/coletor/EtapaIndicador";
import { ProdutoHeader } from "@/components/coletor/ProdutoHeader";
import { StickyFooter } from "@/components/coletor/StickyFooter";
import { QtdEmCaixa } from "@/components/coletor/QtdEmCaixa";
import { buscarDestinoArmazenagem, lerPulmaoHabilitado, guardarPulmaoHabilitado, preSelecionarDestino, quantidadeSugerida, lerEanConfirmado, limparEanConfirmado, pickingInicial, permiteOutroPicking, CHAVE_PERMITE_OUTRO_PICKING } from "@/lib/armazenagemService";
import type { DestinoArmazenagem, PickingDestino } from "@/types/armazenagem";
import { OcorrenciaBottomSheet } from "@/components/ocorrencia/OcorrenciaBottomSheet";
import { lerOrigemArmazenagem, rotaListaItens } from "@/lib/armazenagemOrigem";
import { formatDate } from "@/utils/dateTime";
import { PrazoCancelamentoBadge } from "@/components/coletor/PrazoCancelamentoBadge";
import { Button } from "@/components/ui/button";

interface Props { onNavigate: (path: string) => void; }

interface TarefaResult {
  tarefa_id: string;
  produto_id: string;
  sku: string;
  descricao: string;
  qtd_conferida: number;
  qtd_armazenada: number;
  qtd_a_armazenar: number;
  validade: string | null;
  fabricacao: string | null;
  lote: string | null;
  varios_pickings: string | null;
  enderecos_picking: string | null;
  fator_caixa: number | null;
}

export function ArmazenagemIniciarPage({ onNavigate }: Props) {
  const { setFabVisivel } = useOcorrenciaColetorContext();
  useEffect(() => {
    setFabVisivel(false);
  }, [setFabVisivel]);
  const origem = lerOrigemArmazenagem();
  const cancelamento = origem === "CANCELAMENTO";
  const origemId = sessionStorage.getItem("coletor_armazenagem_canc_origem_id");
  const [agora, setAgora] = useState(Date.now);
  useEffect(() => { if (!cancelamento) return; const id = window.setInterval(() => setAgora(Date.now()), 60000); return () => window.clearInterval(id); }, [cancelamento]);
  const tenantId = localStorage.getItem("core_tenant_id");
  const empresaId = localStorage.getItem("core_empresa_id");
  const armazemId = localStorage.getItem("core_armazem_id");
  const { isOnline, cacheData, getCachedData } = useOffline();
  const result = useResultDialog({ coletorMode: true });

  const preloadedTarefa = (() => {
    const tid = sessionStorage.getItem("coletor_armazenagem_tarefa_id");
    const pid = sessionStorage.getItem("coletor_armazenagem_produto_id");
    const desc = sessionStorage.getItem("coletor_armazenagem_produto_desc");
    if (!tid || !pid || !desc) return null;
    return {
      tarefa_id: tid,
      produto_id: pid,
      sku: sessionStorage.getItem("coletor_armazenagem_produto_sku") || "",
      descricao: desc,
      qtd_conferida: Number(sessionStorage.getItem("coletor_armazenagem_qtd_requerida") || "0"),
      qtd_armazenada: Number(sessionStorage.getItem("coletor_armazenagem_qtd_executada") || "0"),
      qtd_a_armazenar: Number(sessionStorage.getItem("coletor_armazenagem_qtd_restante") || "0"),
      validade: sessionStorage.getItem("coletor_armazenagem_validade") || null,
      fabricacao: sessionStorage.getItem("coletor_armazenagem_fabricacao") || null,
      lote: sessionStorage.getItem("coletor_armazenagem_lote") || null,
      varios_pickings: sessionStorage.getItem("coletor_armazenagem_varios_pickings") || null,
      enderecos_picking: sessionStorage.getItem("coletor_armazenagem_picking_sugerido") || null,
      fator_caixa: Number(sessionStorage.getItem("coletor_armazenagem_fator") || "1"),
    } as TarefaResult;
  })();

  // EAN já conferido pelo bipe na lista de itens: a tela abre com o destino liberado.
  const [conferidoNaLista] = useState(() => lerEanConfirmado(preloadedTarefa?.tarefa_id));
  useEffect(() => { limparEanConfirmado(); }, []);
  const [lastScanned, setLastScanned] = useState(conferidoNaLista?.codigo ?? "");
  const [loading, setLoading] = useState(false);
  const [tarefa, setTarefa] = useState<TarefaResult | null>(preloadedTarefa);
  const [isFromCache, setIsFromCache] = useState(false);
  const [eanConfirmado, setEanConfirmado] = useState(!!conferidoNaLista);
  const [overlay, setOverlay] = useState<OverlayType>(null);
  const [overlayMsg, setOverlayMsg] = useState("");
  const [destino, setDestino] = useState<DestinoArmazenagem | null>(null);
  const [destinoErro, setDestinoErro] = useState(false);
  const [loadingDestino, setLoadingDestino] = useState(false);
  const [escolha, setEscolha] = useState<"PICKING" | "PULMAO" | null>(null);
  const [pickingSelId, setPickingSelId] = useState<string | null>(null);
  // Vários pickings: o operador vai bipar outro endereço de picking (não o mapeado/recomendado)
  const [outroEndereco, setOutroEndereco] = useState(false);
  const [verPickings, setVerPickings] = useState(false);
  const [pulmaoHabilitado, setPulmaoHabilitado] = useState(() => lerPulmaoHabilitado(armazemId));
  const [ocorrenciaAberta, setOcorrenciaAberta] = useState(false);

  const carregarDestino = useCallback(async (produtoId: string, tarefaId: string | null) => {
    setDestino(null);
    setDestinoErro(false);
    setEscolha(null);
    setPickingSelId(null);
    setOutroEndereco(false);
    setPulmaoHabilitado(lerPulmaoHabilitado(armazemId));
    if (!navigator.onLine) { setDestinoErro(true); return; }
    setLoadingDestino(true);
    try {
      const resposta = await buscarDestinoArmazenagem({ produtoId, tarefaId });
      const d = cancelamento ? {
        ...resposta, pickings: resposta.pickings.filter(p => p.endereco_id !== origemId),
        recomendacao: resposta.recomendacao.endereco_id === origemId
          ? { ...resposta.recomendacao, endereco_id: null, endereco: null, motivo: "Escaneie outro endereço de picking ou pulmão." }
          : resposta.recomendacao,
      } : resposta;
      setDestino(d);
      const habilitado = d.pulmao.habilitado !== false;
      setPulmaoHabilitado(habilitado);
      guardarPulmaoHabilitado(armazemId, habilitado);
      const r = d.recomendacao;
      setEscolha(preSelecionarDestino(r.destino, habilitado));
      setPickingSelId(pickingInicial(d));
      setOutroEndereco(r.destino === "OUTRO_PICKING");
    } catch {
      setDestinoErro(true);
    } finally {
      setLoadingDestino(false);
    }
  }, [armazemId, cancelamento, origemId]);

  useEffect(() => {
    if (preloadedTarefa) carregarDestino(preloadedTarefa.produto_id, preloadedTarefa.tarefa_id);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const buscarTarefaOnline = async (code: string): Promise<TarefaResult> => {
    if (!tenantId || !empresaId) throw new Error("Tenant/empresa não identificados");

    const { data, error } = await supabase.rpc("fn_buscar_dados_armazenagem" as any, {
      p_tenant_id: tenantId,
      p_empresa_ids: [empresaId],
      p_ean: code,
    });
    if (error) throw error;
    if (!data || data.length === 0) throw new Error("Nenhuma tarefa encontrada para este código");
    return data[0] as TarefaResult;
  };

  const handleScan = async (code: string) => {
    setLastScanned(code);
    // hu-h2: HU é armazenada inteira num endereço (tela própria)
    if (!cancelamento && pareceCodigoHU(code)) {
      sessionStorage.setItem(CHAVE_HU_ARMAZENAGEM, normalizarCodigoHU(code));
      onNavigate("/coletor/armazenagem/hu");
      return;
    }

    // Se já tem tarefa pré-carregada do sessionStorage, o scan é OBRIGATÓRIO para conferência
    if (tarefa && preloadedTarefa) {
      setEanConfirmado(false);

      try {
        const cacheKey = `ean_emb_produto_${tarefa.produto_id}`;
        let embMap: { ean: string; fator: number }[] = [];

        if (!isOnline) {
          const cached = await getCachedData<{ ean: string; fator: number }[]>(cacheKey);
          if (cached) {
            embMap = cached;
          } else {
            // Offline sem cache: aceitar se o SKU bater (fallback mínimo, fator=1)
            if (code.trim().toUpperCase() === (tarefa.sku || "").trim().toUpperCase()) {
              setEanConfirmado(true);
              sessionStorage.setItem("coletor_armazenagem_fator", "1");
              setOverlay("success");
              setOverlayMsg(`Produto confirmado: ${tarefa.descricao}`);
              return;
            }
            result.showWarning("Não foi possível validar o EAN offline", {
              details: "Sem conexão e sem cache de EAN para este produto.",
              instruction: "Conecte-se à rede ou confira o SKU do produto manualmente.",
            });
            return;
          }
        } else {
          const { data: embData, error: embErr } = await (supabase as any)
            .from("produto_embalagem")
            .select("ean, fator")
            .eq("produto_id", tarefa.produto_id);

          if (embErr) throw embErr;

          embMap = (embData || []).map((e: any) => ({
            ean: String(e.ean).trim().toUpperCase(),
            fator: Number(e.fator) || 1,
          }));
          await cacheData(cacheKey, embMap, 480).catch(() => {});
        }

        const codeLimpo = code.trim().toUpperCase();
        const embEncontrada = embMap.find((e) => e.ean === codeLimpo);
        if (embEncontrada) {
          setEanConfirmado(true);
          // Gravar o fator ESPECÍFICO do EAN escaneado (não o fator_caixa genérico do produto)
          sessionStorage.setItem("coletor_armazenagem_fator", String(embEncontrada.fator));
          setOverlay("success");
          setOverlayMsg(`Produto confirmado: ${tarefa.descricao}`);
        } else {
          setEanConfirmado(false);
          result.showWarning("EAN não corresponde ao produto esperado", {
            details: `Código escaneado: ${code}\nProduto esperado: ${tarefa.sku} - ${tarefa.descricao}`,
            instruction: "Verifique se está com o produto correto em mãos e escaneie novamente.",
          });
        }
      } catch (err: any) {
        setEanConfirmado(false);
        result.showError(err, { context: "armazenagem-confirmar-ean" });
      }
      return;
    }

    if (cancelamento) { result.showWarning("Selecione um item na lista de cancelamentos", { onClose: () => onNavigate(rotaListaItens(origem)) }); return; }
    setTarefa(null);
    setIsFromCache(false);
    if (!tenantId || !empresaId) return;

    setLoading(true);
    const cacheKey = `armazenagem_tarefa_${code}`;
    try {
      if (!isOnline) {
        const cached = await getCachedData<TarefaResult>(cacheKey);
        if (!cached) {
          result.showWarning("Sem dados em cache", {
            details: "Sem conexão e sem dados em cache para este código.",
            instruction: "Conecte-se à rede ou escaneie um produto que já foi consultado online.",
          });
          return;
        }
        setTarefa(cached);
        setIsFromCache(true);
        carregarDestino(cached.produto_id, cached.tarefa_id);
        setOverlay("success");
        setOverlayMsg(`Produto encontrado (cache): ${cached.descricao}`);
        return;
      }

      const row = await buscarTarefaOnline(code);
      setTarefa(row);
      carregarDestino(row.produto_id, row.tarefa_id);
      await cacheData(cacheKey, row, 30).catch(() => {});
      setOverlay("success");
      setOverlayMsg(code.toUpperCase().startsWith("HU-") ? `HU ${code} → ${row.descricao}` : `Produto encontrado: ${row.descricao}`);
    } catch (err: any) {
      result.showError(err, { context: "armazenagem-iniciar" });
    } finally {
      setLoading(false);
    }
  };

  const handleConfirm = () => {
    if (!tarefa || !escolha || destino?.recomendacao.destino === "SEM_DESTINO") return;
    sessionStorage.setItem("coletor_armazenagem_tarefa_id", tarefa.tarefa_id);
    sessionStorage.setItem("coletor_armazenagem_produto_id", tarefa.produto_id);
    sessionStorage.setItem("coletor_armazenagem_produto_desc", tarefa.descricao);
    sessionStorage.setItem("coletor_armazenagem_produto_sku", tarefa.sku || "");
    sessionStorage.setItem("coletor_armazenagem_qtd_restante", String(tarefa.qtd_a_armazenar));
    sessionStorage.setItem("coletor_armazenagem_lote", tarefa.lote || "");
    sessionStorage.setItem("coletor_armazenagem_validade", tarefa.validade || "");
    sessionStorage.setItem("coletor_armazenagem_fabricacao", tarefa.fabricacao || "");
    sessionStorage.setItem("coletor_armazenagem_picking_sugerido", tarefa.enderecos_picking || "");
    sessionStorage.setItem("coletor_armazenagem_varios_pickings", tarefa.varios_pickings || "N");
    // Só grava o fator do state quando NÃO é fluxo pré-carregado.
    // No fluxo pré-carregado, o handleScan já gravou o fator correto
    // do EAN específico escaneado — não devemos sobrescrevê-lo aqui.
    if (!preloadedTarefa) {
      sessionStorage.setItem("coletor_armazenagem_fator", String(tarefa.fator_caixa || 1));
    }
    if (!sessionStorage.getItem("coletor_armazenagem_hu")) {
      sessionStorage.removeItem("coletor_armazenagem_hu_codigo");
    }
    const pk = escolha === "PICKING" ? pickingAtual : null;
    const recom = destino?.recomendacao;
    const qtdSugerida = quantidadeSugerida(destino, escolha, tarefa.qtd_a_armazenar, escolha === "PICKING" && (!pk || pk.mapeado === false));
    sessionStorage.setItem(CHAVE_PERMITE_OUTRO_PICKING, permiteOutro ? "S" : "N");
    sessionStorage.setItem("coletor_armazenagem_destino_tipo", escolha || "PULMAO");
    sessionStorage.setItem("coletor_armazenagem_destino_endereco_id", pk?.endereco_id || "");
    sessionStorage.setItem("coletor_armazenagem_destino_endereco_desc", pk?.endereco || "");
    sessionStorage.setItem("coletor_armazenagem_qtd_sugerida", String(qtdSugerida || 0));
    sessionStorage.setItem("coletor_armazenagem_recomendacao_destino", recom?.destino || "");
    sessionStorage.setItem("coletor_armazenagem_recomendacao_endereco_id", recom?.endereco_id || "");
    // Pulmão livre indicado pelo banco (só sugestão: o operador pode ler outro pulmão)
    sessionStorage.setItem("coletor_armazenagem_pulmao_indicado", escolha === "PULMAO" ? (destino?.pulmao.sugerido?.endereco || recom?.pulmao_endereco || "") : "");
    onNavigate("/coletor/armazenagem/execucao");
  };

  const travado = !!preloadedTarefa && !eanConfirmado;
  const fatorCaixa = Number(destino?.produto.fator_caixa || tarefa?.fator_caixa || 1);
  const pickings = destino?.pickings ?? [];
  const permiteOutro = permiteOutroPicking(destino);
  const pickingAtual = outroEndereco
    ? null
    : (pickings.find((p) => p.endereco_id === pickingSelId) || pickings.find((p) => p.mapeado !== false) || null);
  const rec = destino?.recomendacao;
  const semDestino = rec?.destino === "SEM_DESTINO";
  const qtdOutroPicking = rec?.quantidade_outro_picking ?? 0;
  const dataValida = (d: string | null | undefined) => !!d && !d.startsWith("1900-01-01");

  const statusPicking = (p: PickingDestino) => {
    if (!["LIVRE", "OCUPADO"].includes(p.situacao)) return { Icon: Lock, cor: "text-[hsl(213,31%,55%)]", txt: "bloqueado" };
    if (p.status === "NAO_MAPEADO") return { Icon: MapPinPlus, cor: "text-info", txt: "não é picking dele" };
    if (p.status === "ACIMA_MAXIMO") return { Icon: TrendingUp, cor: "text-[#ef5350]", txt: "acima do máximo" };
    if (p.status === "CHEIO") return { Icon: Ban, cor: "text-[#ef5350]", txt: "cheio" };
    if (p.status === "SEM_LIMITE") return { Icon: CircleCheck, cor: "text-[#22C55E]", txt: "sem máximo" };
    return { Icon: CircleCheck, cor: "text-[#22C55E]", txt: `cabe +${p.cabe ?? 0}` };
  };

  const opcaoCls = (sel: boolean) =>
    `relative min-h-[76px] rounded-[10px] border-[1.5px] p-2 text-left flex flex-col gap-0.5 ${
      sel ? "border-[hsl(217,91%,60%)] bg-[hsl(217,91%,50%)]/12" : "border-[hsl(222,35%,22%)] bg-[hsl(222,40%,12%)]"
    }`;

  const ocorrenciaCtx = tarefa
    ? { etapa: "ARMAZENAGEM" as const, produto_id: tarefa.produto_id, produto_descricao: tarefa.descricao, tarefa_id: tarefa.tarefa_id }
    : undefined;

  return (
    <ColetorLayout title="Conferir produto" onNavigate={onNavigate} showBack backPath={rotaListaItens(origem)}>
      <StatusOverlay type={overlay} message={overlayMsg} onDone={() => setOverlay(null)} />
      <ResultDialog {...result.dialogProps} />
      <EtapaIndicador etapa={2} />
      {cancelamento && <div className="flex flex-wrap gap-2 items-center text-xs text-muted-foreground"><span>Origem: {sessionStorage.getItem("coletor_armazenagem_canc_origem_desc")}</span><PrazoCancelamentoBadge entrada={sessionStorage.getItem("coletor_armazenagem_canc_entrada_em")} horas={Number(sessionStorage.getItem("coletor_armazenagem_canc_horas_parado") || 0)} prazo={Number(sessionStorage.getItem("coletor_armazenagem_canc_prazo_horas") || 2)} agora={agora} /></div>}

      <div className="flex flex-col gap-2 -mt-1">
        {tarefa && (
          <ProdutoHeader
            sku={tarefa.sku}
            descricao={tarefa.descricao}
            restante={tarefa.qtd_a_armazenar}
            fatorCaixa={fatorCaixa}
            linhas={2}
            onOcorrencia={ocorrenciaCtx}
          />
        )}

        <ScanField
          compact
          confirmado={eanConfirmado || (!preloadedTarefa && !!tarefa)}
          label={eanConfirmado ? "Produto conferido" : preloadedTarefa ? "Bipe o EAN do produto" : "Bipe o EAN ou HU"}
          lastScanned={lastScanned}
          onScan={handleScan}
        />

        {loading && (
          <div className="flex justify-center py-2"><Loader2 size={22} className="animate-spin text-[hsl(217,91%,60%)]" /></div>
        )}

        {tarefa && !loading && (
          <>
            {(tarefa.lote || dataValida(tarefa.fabricacao) || dataValida(tarefa.validade) || isFromCache) && (
              <div className="flex flex-wrap items-center gap-x-3 gap-y-0.5 text-[11px] text-[hsl(213,31%,55%)]">
                {tarefa.lote && <span>Lote: <b className="text-[hsl(213,31%,85%)]">{tarefa.lote}</b></span>}
                {dataValida(tarefa.fabricacao) && <span>Fab: <b className="text-[hsl(213,31%,85%)]">{cancelamento ? formatDate(tarefa.fabricacao) : tarefa.fabricacao}</b></span>}
                {dataValida(tarefa.validade) && <span>Val: <b className="text-[hsl(213,31%,85%)]">{cancelamento ? formatDate(tarefa.validade) : tarefa.validade}</b></span>}
                {isFromCache && (
                  <span className="flex items-center gap-1 text-[10px] text-yellow-400"><Database size={10} /> Cache</span>
                )}
              </div>
            )}

            <span className="text-[10px] font-semibold uppercase tracking-wide text-[hsl(213,31%,55%)]">Para onde vai</span>

            <div className={travado ? "opacity-35 pointer-events-none" : ""} aria-disabled={travado}>
              {loadingDestino && !destino ? (
                <div className="flex items-center gap-2 text-[12px] text-[hsl(213,31%,55%)] py-3">
                  <Loader2 size={14} className="animate-spin" /> Carregando destino…
                </div>
              ) : (
                <div className={`grid ${pulmaoHabilitado ? "grid-cols-2" : "grid-cols-1"} gap-2`}>
                  <Button variant="ghost" type="button" disabled={travado || semDestino} className={`h-auto items-start whitespace-normal ${opcaoCls(escolha === "PICKING")}`} onClick={() => setEscolha("PICKING")} aria-pressed={escolha === "PICKING"}>
                    {escolha === "PICKING" && <Check size={14} className="absolute top-1.5 right-1.5 text-[hsl(217,91%,65%)]" />}
                    <span className="text-[10px] uppercase font-semibold text-[hsl(213,31%,65%)]">Picking</span>
                    {destinoErro ? (
                      <span className="text-[11px] text-[hsl(213,31%,55%)]">Bipe o endereço</span>
                    ) : outroEndereco ? (
                      <>
                        <span className="text-sm font-semibold text-foreground">Outro endereço</span>
                        <span className="text-sm text-muted-foreground">Bipe na próxima etapa</span>
                        <span className="flex items-center gap-1 text-sm font-semibold text-info"><MapPinPlus size={14} aria-hidden /> novo picking</span>
                      </>
                    ) : pickingAtual ? (
                      <>
                        <QtdEmCaixa qtd={Number(pickingAtual.saldo)} fatorCaixa={fatorCaixa} size="md" align="left" />
                        <span className="text-[10px] text-[hsl(213,31%,55%)]">
                          {pickingAtual.mapeado === false ? "informe mín. e máx." : pickingAtual.est_maximo == null ? "sem máximo" : `mín ${pickingAtual.est_minimo} · máx ${pickingAtual.est_maximo}`}
                        </span>
                        <span className="font-mono text-[11px] font-bold text-[hsl(280,70%,65%)] truncate">{pickingAtual.endereco}</span>
                        {(() => { const s = semDestino ? { Icon: OctagonX, cor: "text-destructive", txt: "sem destino" } : statusPicking(pickingAtual); return (
                          <span className={`flex items-center gap-1 text-[11px] font-semibold ${s.cor}`}><s.Icon size={12} /> {s.txt}</span>
                        ); })()}
                      </>
                    ) : (
                      <span className={`text-[11px] ${semDestino ? "text-destructive" : "text-muted-foreground"}`}>{semDestino ? "Sem picking utilizável" : "Sem picking cadastrado"}</span>
                    )}
                  </Button>

                  {pulmaoHabilitado && <Button variant="ghost" type="button" disabled={travado} className={`h-auto items-start whitespace-normal ${opcaoCls(escolha === "PULMAO")}`} onClick={() => setEscolha("PULMAO")} aria-pressed={escolha === "PULMAO"}>
                    {escolha === "PULMAO" && <Check size={14} className="absolute top-1.5 right-1.5 text-[hsl(217,91%,65%)]" />}
                    <span className="text-[10px] uppercase font-semibold text-[hsl(213,31%,65%)]">Pulmão</span>
                    {destino && !destinoErro ? (
                      <>
                        <QtdEmCaixa qtd={Number(destino.pulmao.saldo)} fatorCaixa={fatorCaixa} size="md" align="left" />
                        <span className="text-[10px] text-[hsl(213,31%,55%)]">em {destino.pulmao.enderecos} endereço(s)</span>
                        <span className="flex items-center gap-1 text-[11px] font-semibold text-[#22C55E]"><CircleCheck size={12} /> disponível</span>
                      </>
                    ) : (
                      <span className="text-[11px] text-[hsl(213,31%,55%)]">Bipe o endereço</span>
                    )}
                  </Button>}
                </div>
              )}

              {(pickings.length > 1 || (permiteOutro && pickings.length > 0)) && (
                <div className="mt-1">
                  <button type="button" onClick={() => setVerPickings((v) => !v)} className="min-h-[32px] flex items-center gap-1 text-[12px] font-semibold text-[hsl(217,91%,65%)]">
                    {verPickings ? <ChevronUp size={14} /> : <ChevronDown size={14} />} {permiteOutro ? "Ver pickings ou outro endereço" : `Ver ${pickings.length} pickings`}
                  </button>
                  {verPickings && (
                    <div className="flex flex-col gap-1">
                      {pickings.map((p) => {
                        const s = statusPicking(p);
                        const sel = !outroEndereco && pickingAtual?.endereco_id === p.endereco_id;
                        return (
                          <button
                            key={p.endereco_id}
                            type="button"
                            disabled={travado || semDestino}
                            onClick={() => { setPickingSelId(p.endereco_id); setOutroEndereco(false); setEscolha("PICKING"); setVerPickings(false); }}
                            className={`min-h-[40px] rounded-lg border px-2 flex items-center justify-between gap-2 text-[11px] ${sel ? "border-[hsl(217,91%,60%)] bg-[hsl(217,91%,50%)]/12" : "border-[hsl(222,35%,22%)] bg-[hsl(222,40%,12%)]"}`}
                          >
                            <span className="font-mono font-bold text-[hsl(280,70%,65%)]">{p.endereco}</span>
                            <span className="text-white">{p.saldo}</span>
                            <span className="text-[hsl(213,31%,55%)]">{p.mapeado === false ? "s/ mapa" : p.est_maximo == null ? "s/ máx" : `${p.est_minimo}/${p.est_maximo}`}</span>
                            <span className={`flex items-center gap-1 ${s.cor}`}><s.Icon size={11} /> {s.txt}</span>
                          </button>
                        );
                      })}
                      {permiteOutro && (
                        <Button
                          type="button"
                          variant="outline"
                          disabled={travado || semDestino}
                          aria-pressed={outroEndereco}
                          onClick={() => { setOutroEndereco(true); setEscolha("PICKING"); setVerPickings(false); }}
                          className={`min-h-[48px] justify-start gap-2 text-sm ${outroEndereco ? "border-primary bg-primary/10" : ""}`}
                        >
                          <MapPinPlus size={16} aria-hidden /> Outro endereço de picking
                        </Button>
                      )}
                    </div>
                  )}
                </div>
              )}

              {travado && (
                <p className="text-[11px] text-center text-[hsl(213,31%,70%)] mt-1">Bipe o produto para liberar o destino</p>
              )}
            </div>

            {destinoErro ? (
              <div className="flex items-center gap-1.5 rounded-[10px] px-2.5 py-1.5 text-[12px] bg-[hsl(45,93%,47%)]/10 border border-[hsl(45,93%,47%)]/35 text-[hsl(45,93%,80%)]">
                <WifiOff size={13} className="shrink-0" /> Sem conexão: escolha o destino
              </div>
            ) : rec && !travado && semDestino ? (
              <div className="flex items-start gap-1.5 rounded-lg px-2.5 py-1.5 text-xs bg-destructive/10 border border-destructive/30 text-destructive">
                <OctagonX size={14} className="shrink-0 mt-0.5" />
                <div className="min-w-0 space-y-1">
                  <p>{rec.motivo}</p>
                  <p>{rec.quantidade_sem_destino.toLocaleString("pt-BR")} UN sem destino</p>
                  {fatorCaixa > 1 && <QtdEmCaixa qtd={rec.quantidade_sem_destino} fatorCaixa={fatorCaixa} size="sm" align="left" />}
                </div>
              </div>
            ) : rec && !travado && rec.destino === "PICKING" && rec.quantidade_sem_destino > 0 ? (
              <div className="flex items-start gap-1.5 rounded-lg px-2.5 py-1.5 text-xs bg-[hsl(var(--status-busy)/0.1)] border border-[hsl(var(--status-busy)/0.3)] text-[hsl(var(--status-busy))]">
                <TriangleAlert size={14} className="shrink-0 mt-0.5" />
                <p>Picking recebe {rec.quantidade_picking.toLocaleString("pt-BR")}. {rec.quantidade_sem_destino.toLocaleString("pt-BR")} ficam sem destino: registre uma ocorrência para o restante.</p>
              </div>
            ) : rec && !travado ? (
              <div className="flex items-start gap-1.5 rounded-[10px] px-2.5 py-1.5 text-[12px] bg-[hsl(217,91%,50%)]/12 border border-[hsl(217,91%,60%)]/35 text-[hsl(213,31%,85%)]">
                <Info size={13} className="shrink-0 mt-0.5 text-[hsl(217,91%,65%)]" />
                <span>
                  {rec.destino === "SEM_PICKING" && !pulmaoHabilitado ? "Bipe um endereço de picking para cadastrá-lo" : rec.motivo}
                  {rec.destino === "DIVIDIR" && ` Picking recebe ${rec.quantidade_picking}; ${rec.quantidade_pulmao} vão para o pulmão.`}
                  {rec.destino === "PICKING" && qtdOutroPicking > 0 && ` Picking recebe ${rec.quantidade_picking.toLocaleString("pt-BR")}; ${qtdOutroPicking.toLocaleString("pt-BR")} vão para outro endereço de picking.`}
                  {(rec.destino === "OUTRO_PICKING" || (outroEndereco && escolha === "PICKING")) && " Se o endereço ainda não for picking deste produto, informe o mínimo e o máximo dele ao armazenar."}
                  {rec.quantidade_pulmao > 0 && rec.pulmao_endereco && <> Pulmão indicado: <span className="font-mono">{rec.pulmao_endereco}</span>.</>}
                </span>
              </div>
            ) : null}
          </>
        )}
      </div>

      {tarefa && !loading && (
        <StickyFooter>
          <ActionButton onClick={semDestino ? () => setOcorrenciaAberta(true) : handleConfirm} variant={semDestino ? "warning" : "primary"} disabled={travado || loadingDestino || (!semDestino && !escolha)}>
            {semDestino ? "REGISTRAR OCORRÊNCIA" : escolha === "PICKING" ? (outroEndereco || pickingAtual?.mapeado === false ? "SEGUIR PARA OUTRO PICKING" : "SEGUIR PARA O PICKING") : escolha === "PULMAO" ? "SEGUIR PARA O PULMÃO" : "ESCOLHA O DESTINO"}
          </ActionButton>
        </StickyFooter>
      )}
      {ocorrenciaCtx && <OcorrenciaBottomSheet open={ocorrenciaAberta} onClose={() => setOcorrenciaAberta(false)} contexto={{ ...ocorrenciaCtx, quantidade_esperada: rec?.quantidade_sem_destino }} />}
    </ColetorLayout>
  );
}
