import { useState, useEffect, useCallback } from "react";
import { textoQuantidadeCaixas } from "@/lib/quantidadeCaixa";
import { normalizarCodigoHU, pareceCodigoHU } from "@/lib/huService";
import { CHAVE_HU_ARMAZENAGEM } from "./ArmazenagemHUPage";
import { ColetorLayout } from "@/components/coletor/ColetorLayout";
import { ScanField } from "@/components/coletor/ScanField";
import { ActionButton } from "@/components/coletor/ActionButton";
import { StatusOverlay, OverlayType } from "@/components/coletor/StatusOverlay";
import { ResultDialog } from "@/components/feedback/ResultDialog";
import { useResultDialog } from "@/hooks/useResultDialog";
import { useOffline } from "@/contexts/OfflineContext";
import { Check, ChevronDown, ChevronUp, MapPinPlus } from "lucide-react";
import { useOcorrenciaColetorContext } from "@/contexts/OcorrenciaColetorContext";
import { EtapaIndicador } from "@/components/coletor/EtapaIndicador";
import { ProdutoHeader } from "@/components/coletor/ProdutoHeader";
import { StickyFooter } from "@/components/coletor/StickyFooter";
import { buscarDestinoArmazenagem, chamarRpcArmazenagem, lerPulmaoHabilitado, guardarPulmaoHabilitado, preSelecionarDestino, quantidadeSugerida, lerEanConfirmado, limparEanConfirmado, pickingInicial, permiteOutroPicking, CHAVE_PERMITE_OUTRO_PICKING, eansParaConferencia, guardarDocumentosTarefa } from "@/lib/armazenagemService";
import type { DestinoArmazenagem, PickingDestino } from "@/types/armazenagem";
import { OcorrenciaBottomSheet } from "@/components/ocorrencia/OcorrenciaBottomSheet";
import { lerOrigemArmazenagem, rotaListaItens } from "@/lib/armazenagemOrigem";
import { formatDate } from "@/utils/dateTime";
import { PrazoCancelamentoBadge } from "@/components/coletor/PrazoCancelamentoBadge";
import { Button } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";
import { StatusPill } from "@/components/ds";
import type { Tone } from "@/components/ds/tones";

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
      // EANs, movimento e NFs da tarefa vêm do destino (sem ler produto_embalagem/tarefa/movimento direto):
      // EANs ficam no aparelho para conferir sem sinal; movimento e NFs seguem para a tela Armazenar
      if (d.produto.eans) await cacheData(`ean_emb_produto_${produtoId}`, eansParaConferencia(d.produto.eans), 480).catch(() => {});
      if (d.tarefa?.movimento_entrada_id) sessionStorage.setItem("coletor_armazenagem_movimento_id", d.tarefa.movimento_entrada_id);
      guardarDocumentosTarefa(d.tarefa?.documentos);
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
  }, [armazemId, cancelamento, origemId, cacheData]);

  useEffect(() => {
    if (preloadedTarefa) carregarDestino(preloadedTarefa.produto_id, preloadedTarefa.tarefa_id);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const buscarTarefaOnline = async (code: string): Promise<TarefaResult> => {
    if (!tenantId || !empresaId) throw new Error("Tenant/empresa não identificados");

    const data = await chamarRpcArmazenagem<TarefaResult[] | null>("fn_buscar_dados_armazenagem", {
      p_tenant_id: tenantId,
      p_empresa_ids: [empresaId],
      p_ean: code,
    });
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
          // EANs do destino (já carregado ao abrir a tela; se ainda não chegou, busca de novo)
          const eans = destino?.produto.eans
            ?? (await buscarDestinoArmazenagem({ produtoId: tarefa.produto_id, tarefaId: tarefa.tarefa_id })).produto.eans;
          embMap = eansParaConferencia(eans);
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
      } catch (err) {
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
    } catch (err) {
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
    // Fator de caixa do produto (não o da embalagem lida): a Armazenar mostra caixas + unidades
    sessionStorage.setItem("coletor_armazenagem_fator_caixa", String(destino?.produto.fator_caixa || tarefa?.fator_caixa || 1));
    // Fração só para produto que aceita; sem a informação (sem sinal), a Armazenar exige inteiro e o banco confere
    sessionStorage.setItem("coletor_armazenagem_aceita_fracao", destino?.produto.aceita_fracao ? "S" : "N");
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
  const n = (v: number) => Number(v || 0).toLocaleString("pt-BR");

  const statusPicking = (p: PickingDestino): { tom: Tone; txt: string } => {
    if (!["LIVRE", "OCUPADO"].includes(p.situacao)) return { tom: "danger", txt: "Bloqueado" };
    if (p.status === "NAO_MAPEADO") return { tom: "warning", txt: "Não é picking dele" };
    if (p.status === "ACIMA_MAXIMO") return { tom: "danger", txt: "Acima do máximo" };
    if (p.status === "CHEIO") return { tom: "danger", txt: "Cheio" };
    if (p.status === "SEM_LIMITE") return { tom: "neutral", txt: "Sem máximo" };
    return { tom: "neutral", txt: `Cabe +${n(p.cabe ?? 0)}` };
  };
  const minMax = (p: PickingDestino) =>
    p.mapeado === false ? "Informe mín. e máx." : p.est_maximo == null ? "Sem máximo" : `mín. ${n(p.est_minimo ?? 0)} · máx. ${n(p.est_maximo)}`;

  // Cartão de destino selecionável (Picking / Pulmão): borda primary e marca quando escolhido
  const opcaoCls = (sel: boolean) =>
    `relative h-auto min-h-[96px] w-full flex-col items-start justify-start gap-1 whitespace-normal rounded-lg p-3 text-left hover:bg-card hover:text-foreground ${
      sel ? "border-2 border-primary bg-primary/10 hover:bg-primary/10" : "border-border bg-card"
    }`;

  const ocorrenciaCtx = tarefa
    ? { etapa: "ARMAZENAGEM" as const, produto_id: tarefa.produto_id, produto_descricao: tarefa.descricao, tarefa_id: tarefa.tarefa_id }
    : undefined;

  const detalhes = tarefa
    ? [
        tarefa.lote ? `Lote ${tarefa.lote}` : null,
        dataValida(tarefa.fabricacao) ? `Fab. ${formatDate(tarefa.fabricacao)}` : null,
        dataValida(tarefa.validade) ? `Val. ${formatDate(tarefa.validade)}` : null,
      ].filter(Boolean).join(" · ")
    : "";

  const rotuloAcao = semDestino
    ? "Registrar ocorrência"
    : escolha === "PICKING"
      ? (outroEndereco || pickingAtual?.mapeado === false ? "Seguir para outro picking" : "Seguir para o picking")
      : escolha === "PULMAO" ? "Seguir para o pulmão" : "Escolha o destino";

  return (
    <ColetorLayout title="Conferir produto" onNavigate={onNavigate} showBack backPath={rotaListaItens(origem)}>
      <StatusOverlay type={overlay} message={overlayMsg} onDone={() => setOverlay(null)} />
      <ResultDialog {...result.dialogProps} />
      <EtapaIndicador etapa={2} />
      {cancelamento && (
        <div className="flex flex-wrap items-center gap-2 text-body text-muted-foreground">
          <span>Origem: <span className="font-mono text-foreground">{sessionStorage.getItem("coletor_armazenagem_canc_origem_desc")}</span></span>
          <PrazoCancelamentoBadge entrada={sessionStorage.getItem("coletor_armazenagem_canc_entrada_em")} horas={Number(sessionStorage.getItem("coletor_armazenagem_canc_horas_parado") || 0)} prazo={Number(sessionStorage.getItem("coletor_armazenagem_canc_prazo_horas") || 2)} agora={agora} />
        </div>
      )}

      <div className="flex flex-col gap-3">
        {tarefa && (
          <ProdutoHeader
            sku={tarefa.sku}
            descricao={tarefa.descricao}
            restante={tarefa.qtd_a_armazenar}
            fatorCaixa={fatorCaixa}
            linhas={2}
            detalhes={detalhes || undefined}
            onOcorrencia={ocorrenciaCtx}
          >
            {isFromCache && <span className="mt-1 self-start"><StatusPill tone="warning">Dados guardados no aparelho</StatusPill></span>}
          </ProdutoHeader>
        )}

        <ScanField
          compact
          confirmado={eanConfirmado || (!preloadedTarefa && !!tarefa)}
          label={eanConfirmado ? "Produto conferido" : preloadedTarefa ? "Bipe o EAN do produto" : "Bipe o EAN ou HU"}
          lastScanned={lastScanned}
          onScan={handleScan}
        />

        {loading && (
          <div className="flex flex-col gap-3" aria-busy="true" aria-label="Buscando o produto">
            <Skeleton className="h-24 w-full rounded-lg" />
            <Skeleton className="h-28 w-full rounded-lg" />
          </div>
        )}

        {tarefa && !loading && travado && (
          <p role="status" className="rounded-lg border border-border bg-card p-4 text-center text-body text-muted-foreground">
            Bipe o produto para ver o destino.
          </p>
        )}

        {tarefa && !loading && !travado && (
          <>
            <h2 className="text-body font-medium text-foreground">Para onde vai</h2>

            {loadingDestino && !destino ? (
              <div className={`grid ${pulmaoHabilitado ? "grid-cols-2" : "grid-cols-1"} gap-2`} aria-busy="true" aria-label="Carregando destino">
                <Skeleton className="h-28 w-full rounded-lg" />
                {pulmaoHabilitado && <Skeleton className="h-28 w-full rounded-lg" />}
              </div>
            ) : (
              <div className={`grid ${pulmaoHabilitado ? "grid-cols-2" : "grid-cols-1"} gap-2`}>
                <Button variant="outline" type="button" disabled={semDestino} className={opcaoCls(escolha === "PICKING")} onClick={() => setEscolha("PICKING")} aria-pressed={escolha === "PICKING"}>
                  {escolha === "PICKING" && <Check className="absolute right-2 top-2 h-5 w-5 text-primary" aria-hidden="true" />}
                  <span className="text-body font-medium text-foreground">Picking</span>
                  {destinoErro ? (
                    <span className="text-body text-muted-foreground">Bipe o endereço</span>
                  ) : outroEndereco ? (
                    <>
                      <span className="text-heading-sm text-foreground">Outro endereço</span>
                      <span className="text-body text-muted-foreground">Bipe na próxima etapa</span>
                      <StatusPill tone="warning">Picking novo</StatusPill>
                    </>
                  ) : pickingAtual ? (
                    <>
                      <span className="text-heading-sm text-foreground tabular-nums">{n(Number(pickingAtual.saldo))} un.</span>
                      <span className="text-body text-muted-foreground tabular-nums">{minMax(pickingAtual)}</span>
                      <span className="max-w-full truncate font-mono text-body text-foreground">{pickingAtual.endereco}</span>
                      {(() => { const st = semDestino ? { tom: "danger" as Tone, txt: "Sem destino" } : statusPicking(pickingAtual); return <StatusPill tone={st.tom}>{st.txt}</StatusPill>; })()}
                    </>
                  ) : (
                    <span className={`text-body ${semDestino ? "text-danger" : "text-muted-foreground"}`}>{semDestino ? "Sem picking utilizável" : "Sem picking cadastrado"}</span>
                  )}
                </Button>

                {pulmaoHabilitado && (
                  <Button variant="outline" type="button" className={opcaoCls(escolha === "PULMAO")} onClick={() => setEscolha("PULMAO")} aria-pressed={escolha === "PULMAO"}>
                    {escolha === "PULMAO" && <Check className="absolute right-2 top-2 h-5 w-5 text-primary" aria-hidden="true" />}
                    <span className="text-body font-medium text-foreground">Pulmão</span>
                    {destino && !destinoErro ? (
                      <>
                        <span className="text-heading-sm text-foreground tabular-nums">{n(Number(destino.pulmao.saldo))} un.</span>
                        <span className="text-body text-muted-foreground tabular-nums">em {n(destino.pulmao.enderecos)} {destino.pulmao.enderecos === 1 ? "endereço" : "endereços"}</span>
                        <StatusPill tone="neutral">Disponível</StatusPill>
                      </>
                    ) : (
                      <span className="text-body text-muted-foreground">Bipe o endereço</span>
                    )}
                  </Button>
                )}
              </div>
            )}

            {(pickings.length > 1 || (permiteOutro && pickings.length > 0)) && (
              <div className="flex flex-col gap-2">
                <Button type="button" variant="outline" className="h-12 w-full gap-2 hover:bg-card hover:text-foreground" onClick={() => setVerPickings((v) => !v)} aria-expanded={verPickings}>
                  {verPickings ? <ChevronUp className="h-5 w-5" aria-hidden="true" /> : <ChevronDown className="h-5 w-5" aria-hidden="true" />}
                  {permiteOutro ? "Ver pickings ou outro endereço" : `Ver ${pickings.length} pickings`}
                </Button>
                {verPickings && (
                  <ul className="flex flex-col gap-2" aria-label="Pickings do produto">
                    {pickings.map((p) => {
                      const st = statusPicking(p);
                      const sel = !outroEndereco && pickingAtual?.endereco_id === p.endereco_id;
                      return (
                        <li key={p.endereco_id}>
                          <Button
                            type="button"
                            variant="outline"
                            disabled={semDestino}
                            aria-pressed={sel}
                            onClick={() => { setPickingSelId(p.endereco_id); setOutroEndereco(false); setEscolha("PICKING"); setVerPickings(false); }}
                            className={`h-auto min-h-[56px] w-full justify-between gap-3 whitespace-normal px-3 py-2 text-left hover:text-foreground ${sel ? "border-2 border-primary bg-primary/10 hover:bg-primary/10" : "bg-card hover:bg-card"}`}
                          >
                            <span className="flex min-w-0 flex-col">
                              <span className="font-mono text-heading-sm text-foreground">{p.endereco}</span>
                              <span className="text-body font-normal text-muted-foreground tabular-nums">Saldo {n(Number(p.saldo))} · {minMax(p)}</span>
                            </span>
                            <StatusPill tone={st.tom}>{st.txt}</StatusPill>
                          </Button>
                        </li>
                      );
                    })}
                    {permiteOutro && (
                      <li>
                        <Button
                          type="button"
                          variant="outline"
                          disabled={semDestino}
                          aria-pressed={outroEndereco}
                          onClick={() => { setOutroEndereco(true); setEscolha("PICKING"); setVerPickings(false); }}
                          className={`h-12 w-full justify-start gap-2 text-body hover:text-foreground ${outroEndereco ? "border-2 border-primary bg-primary/10 hover:bg-primary/10" : "bg-card hover:bg-card"}`}
                        >
                          <MapPinPlus className="h-5 w-5" aria-hidden="true" /> Outro endereço de picking
                        </Button>
                      </li>
                    )}
                  </ul>
                )}
              </div>
            )}

            {destinoErro ? (
              <p role="status" className="rounded-lg border border-warning/40 bg-warning/10 p-3 text-body text-foreground">
                Sem conexão: escolha o destino. O sistema confere ao sincronizar.
              </p>
            ) : rec && semDestino ? (
              <section role="alert" className="flex flex-col gap-1 rounded-lg border border-danger/40 bg-danger/10 p-4">
                <span className="self-start"><StatusPill tone="danger">Sem destino</StatusPill></span>
                <p className="text-body text-foreground">{rec.motivo}</p>
                <p className="text-body text-foreground tabular-nums">
                  {textoQuantidadeCaixas(rec.quantidade_sem_destino, fatorCaixa)} sem destino.
                </p>
              </section>
            ) : rec && rec.destino === "PICKING" && rec.quantidade_sem_destino > 0 ? (
              <section className="flex flex-col gap-1 rounded-lg border border-warning/40 bg-warning/10 p-4">
                <span className="self-start"><StatusPill tone="warning">Parte sem destino</StatusPill></span>
                <p className="text-body text-foreground tabular-nums">
                  O picking recebe {textoQuantidadeCaixas(rec.quantidade_picking, fatorCaixa)}. Ficam sem destino {textoQuantidadeCaixas(rec.quantidade_sem_destino, fatorCaixa)}: registre uma ocorrência para o restante.
                </p>
              </section>
            ) : rec ? (
              <p className="text-body text-muted-foreground">
                {rec.destino === "SEM_PICKING" && !pulmaoHabilitado ? "Bipe um endereço de picking para cadastrá-lo." : rec.motivo}
                {rec.destino === "DIVIDIR" && ` O picking recebe ${n(rec.quantidade_picking)} un.; ${n(rec.quantidade_pulmao)} un. vão para o pulmão.`}
                {rec.destino === "PICKING" && qtdOutroPicking > 0 && ` O picking recebe ${n(rec.quantidade_picking)} un.; ${n(qtdOutroPicking)} un. vão para outro endereço de picking.`}
                {(rec.destino === "OUTRO_PICKING" || (outroEndereco && escolha === "PICKING")) && " Se o endereço ainda não for picking deste produto, informe o mínimo e o máximo dele ao armazenar."}
                {rec.quantidade_pulmao > 0 && rec.pulmao_endereco && <> Pulmão indicado: <span className="font-mono text-foreground">{rec.pulmao_endereco}</span>.</>}
              </p>
            ) : null}
          </>
        )}
      </div>

      {tarefa && !loading && (
        <StickyFooter>
          <ActionButton onClick={semDestino ? () => setOcorrenciaAberta(true) : handleConfirm} disabled={travado || loadingDestino || (!semDestino && !escolha)}>
            {rotuloAcao}
          </ActionButton>
        </StickyFooter>
      )}
      {ocorrenciaCtx && <OcorrenciaBottomSheet open={ocorrenciaAberta} onClose={() => setOcorrenciaAberta(false)} contexto={{ ...ocorrenciaCtx, quantidade_esperada: rec?.quantidade_sem_destino }} />}
    </ColetorLayout>
  );
}
