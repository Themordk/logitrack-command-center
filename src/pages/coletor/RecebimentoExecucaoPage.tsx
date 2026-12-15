import { useEffect, useMemo, useRef, useState, useCallback } from "react";
import { aceitaFracao, erroFracao, textoCaixas, textoQuantidadeCaixas } from "@/lib/quantidadeCaixa";
import { supabase } from "@/integrations/supabase/client";
import { ColetorLayout } from "@/components/coletor/ColetorLayout";
import { ScanField } from "@/components/coletor/ScanField";
import { Button } from "@/components/ui/button";
import { ActionButton } from "@/components/coletor/ActionButton";
import { StatusOverlay, OverlayType } from "@/components/coletor/StatusOverlay";
import { FaixaDestinoHU, FaixaHUEmUso, OpcoesHUSheet, UsarHUSheet, CriarHUSheet } from "@/components/coletor/ConferenciaHU";
import { StickyFooter } from "@/components/coletor/StickyFooter";
import { OcorrenciaRodapeButton } from "@/components/ocorrencia/OcorrenciaRodapeButton";
import { ConfirmacaoSheet } from "@/components/coletor/ConfirmacaoSheet";
import { AvisoPalletSheet, BlocoMontagemPallet } from "@/components/coletor/MontagemPallet";
import {
  avaliarMontagem,
  buscarMontagem,
  converterQuantidade,
  registrarConfirmacaoLocal,
  type MontagemHU,
} from "@/modules/recebimento/montagemHU";
import {
  buscarHUParaConferencia, conteudoHU, criarHURecebimento, fecharHU, rotuloHU, useHUConferencia,
} from "@/modules/recebimento/huConferencia";
import { pareceCodigoHU } from "@/lib/huService";
import { lerContextoMovimento } from "@/modules/recebimento/recebimentoColetor";
import { buscarResumoConferencia } from "@/modules/recebimento/recebimentoService";
import { toast } from "sonner";
import { cn } from "@/lib/utils";
import { Loader2, Trash2, Printer } from "lucide-react";
import { Skeleton } from "@/components/ui/skeleton";
import { EmptyState } from "@/components/ds";
import { markTarefaIniciadaByTarefa } from "@/lib/lmsTimestamp";
import { formatDateTimeShort } from "@/utils/dateTime";
import { useSolicitarImpressao } from "@/hooks/useSolicitarImpressao";
import { useOffline } from "@/contexts/OfflineContext";
import { useOfflineAction } from "@/hooks/useOfflineAction";
import { parseRpcResult } from "@/lib/errorMapper";
import { ResultDialog } from "@/components/feedback/ResultDialog";
import { useResultDialog } from "@/hooks/useResultDialog";
import { useOcorrenciaColetorContext } from "@/contexts/OcorrenciaColetorContext";
import { CancelamentoOverlay } from "@/components/coletor/CancelamentoOverlay";
import { useCancelamentoListener, documentoEntradaCancelado } from "@/hooks/useCancelamentoListener";
import { useFeedback } from "@/hooks/useFeedback";

interface Props { onNavigate: (path: string) => void; }

interface ProdutoInfo {
  ean: string;
  /** Fator da embalagem lida (EAN): a quantidade digitada é em embalagens. */
  fator: number;
  /** produto.fator_caixa, para mostrar o total em caixas + unidades. */
  fator_caixa: number | null;
  descricao: string;
  sku: string;
  referencia: string;
  lastro: number | null;
  camada: number | null;
  tipo_controle: string;
  produto_id: string;
  tarefa_id: string;
  peso_variavel: boolean;
}

interface ConferenciaItem {
  tarefa_execucao_id: string;
  tarefa_id: string;
  /** Tarefa já concluída: a leitura não pode ser cancelada. */
  tarefa_concluida: boolean;
  sku: string;
  descricao: string;
  operador: string;
  codigo_hu: string | null;
  quantidade_executada: number;
  fator_caixa: number | null;
  concluido_em: string | null;
  lote: string;
  status: string;
}

interface TarefaPlanejada {
  id: string;
  ordem_tarefa: number;
  sku: string;
  descricao: string;
  fator_caixa: number;
  quantidade_requerida: number;
  conferido: number;
  status: string;
}

const ROTULO_CONTROLE: Record<string, string> = {
  UNIDADE: "controle por unidade", LOTE: "controle por lote", VALIDADE: "controle por validade",
  LOTE_SERIE: "controle por lote e série", SERIE: "controle por série", METROS: "controle por metros",
};

/** "Ref. P8-Z · EAN 789… · lastro 10 · camada 5 · controle por unidade" */
function detalhesProduto(p: ProdutoInfo, semEmpilhamento = false): string {
  return [
    p.referencia ? `Ref. ${p.referencia}` : null,
    p.ean ? `EAN ${p.ean}` : null,
    // Com HU em uso, lastro e camada vão para o bloco "Como montar este pallet"
    p.lastro && !semEmpilhamento ? `lastro ${p.lastro}` : null,
    p.camada && !semEmpilhamento ? `camada ${p.camada}` : null,
    p.tipo_controle ? ROTULO_CONTROLE[p.tipo_controle] ?? p.tipo_controle.toLowerCase() : null,
  ].filter(Boolean).join(" · ");
}

export function RecebimentoExecucaoPage({ onNavigate }: Props) {
  const { setFabVisivel, setContexto } = useOcorrenciaColetorContext();
  // Nesta tela a ocorrência fica no rodapé fixo (OcorrenciaRodapeButton), não no botão flutuante
  useEffect(() => {
    setFabVisivel(false);
  }, [setFabVisivel]);

  const movimentoId = sessionStorage.getItem("coletor_movimento_id") || "";
  const result = useResultDialog({ coletorMode: true });
  const tenantId = localStorage.getItem("core_tenant_id");
  const empresaId = localStorage.getItem("core_empresa_id");
  const usuarioId = localStorage.getItem("core_usuario_id");

  const [items, setItems] = useState<ConferenciaItem[]>([]);
  const [tarefas, setTarefas] = useState<TarefaPlanejada[]>(() => {
    try {
      const cached = sessionStorage.getItem("coletor_recebimento_tarefas");
      return cached ? JSON.parse(cached) : [];
    } catch {
      return [];
    }
  });
  const [loading, setLoading] = useState(true);
  const { solicitar } = useSolicitarImpressao();
  const { isOnline, cacheData, getCachedData } = useOffline();
  const { execute: executeOffline } = useOfflineAction();
  const barcodeCacheKey = `recebimento_barcode_cache_${movimentoId}`;
  const [lastScanned, setLastScanned] = useState("");
  const [currentProduct, setCurrentProduct] = useState<ProdutoInfo | null>(null);
  const [quantidade, setQuantidade] = useState("");
  const [overlay, setOverlay] = useState<OverlayType>(null);
  const [overlayMsg, setOverlayMsg] = useState("");
  const [saving, setSaving] = useState(false);
  const [deleting, setDeleting] = useState<string | null>(null);
  const [cancelConfirm, setCancelConfirm] = useState<ConferenciaItem | null>(null);
  // HU em uso neste recebimento (cada recebimento começa sem HU) e os painéis de HU
  const huConf = useHUConferencia(movimentoId);
  const [painelHU, setPainelHU] = useState<"opcoes" | "usar" | "criar" | "fechar" | null>(null);
  const [criandoHU, setCriandoHU] = useState(false);
  const [fechandoHU, setFechandoHU] = useState(false);
  const [documentoEntradaId, setDocumentoEntradaId] = useState<string | null>(null);
  const [docCanceladoInline, setDocCanceladoInline] = useState(false);
  const { cancelamento } = useCancelamentoListener(documentoEntradaId, tenantId);
  const { error: feedbackError, success: feedbackSuccess } = useFeedback();

  // Documento de entrada do movimento: veio de rpc_coletor_recebimento_iniciar (contexto do movimento)
  useEffect(() => {
    const doc = lerContextoMovimento(movimentoId)?.documentos?.[0];
    if (doc) setDocumentoEntradaId(doc);
  }, [movimentoId]);

  // Contexto da ocorrência: vai para o botão do rodapé e continua publicado no contexto do coletor
  const contextoOcorrencia = useMemo(() => ({
    etapa: "RECEBIMENTO",
    produto_id: currentProduct?.produto_id || undefined,
    produto_descricao: currentProduct?.descricao || undefined,
    documento_origem_id: movimentoId || undefined,
    tipo_documento_origem: movimentoId ? "MOVIMENTO_ENTRADA" : undefined,
  }), [currentProduct, movimentoId]);
  useEffect(() => {
    setContexto(contextoOcorrencia);
  }, [setContexto, contextoOcorrencia]);

  // Lote/validade modal
  const [showLoteModal, setShowLoteModal] = useState(false);
  const [lote, setLote] = useState("");
  const [fabricacao, setFabricacao] = useState("");
  const [validade, setValidade] = useState("");

  const refreshTarefas = useCallback(async () => {
    if (!movimentoId || !tenantId || !empresaId || !usuarioId) return;
    if (!isOnline) return; // Offline: usa tarefas do sessionStorage
    try {
      const { data, error } = await (supabase as any).rpc(
        "entrada_conferencia_buscar_tarefas",
        {
          p_tenant_id: tenantId,
          p_empresa_id: empresaId,
          p_usuario_id: usuarioId,
          p_movimento_entrada_id: movimentoId,
        }
      );
      if (error) throw error;
      const parsed: TarefaPlanejada[] = Array.isArray(data)
        ? data
        : typeof data === "string"
        ? JSON.parse(data)
        : [];
      setTarefas(parsed);
      sessionStorage.setItem("coletor_recebimento_tarefas", JSON.stringify(parsed));
    } catch (err) {
      console.error("Erro ao atualizar tarefas:", err);
    }
  }, [movimentoId, tenantId, empresaId, usuarioId, isOnline]);

  const loadConferencia = useCallback(async () => {
    if (!movimentoId) return;
    if (!isOnline) {
      // Offline: mantém itens locais, sem chamada ao servidor
      setLoading(false);
      return;
    }
    setLoading(true);
    try {
      const resumo = await buscarResumoConferencia(movimentoId);
      const mapped: ConferenciaItem[] = resumo.itens.map((e) => ({
        tarefa_execucao_id: e.tarefa_execucao_id,
        tarefa_id: e.tarefa_id,
        tarefa_concluida: e.tarefa_concluida,
        sku: e.sku || "",
        descricao: e.descricao || "",
        operador: e.operador || "",
        codigo_hu: e.codigo_hu,
        quantidade_executada: e.quantidade_executada,
        fator_caixa: e.fator_caixa ?? null,
        concluido_em: e.concluido_em,
        lote: e.lote || "",
        status: e.status,
      }));

      setItems(mapped);
    } catch (err: unknown) {
      result.showError(err, { context: "recebimento-execucao" });
    } finally {
      setLoading(false);
    }
  }, [movimentoId, isOnline]);

  useEffect(() => {
    if (movimentoId) {
      loadConferencia();
      refreshTarefas();
    }
  }, [movimentoId, loadConferencia, refreshTarefas]);

  // Realce do item recém-conferido (2 s), para o operador ver o que acabou de registrar.
  // Na primeira carga nada é realçado: só os itens que entram depois.
  const idsConhecidos = useRef<Set<string> | null>(null);
  const [realcados, setRealcados] = useState<Set<string>>(new Set());
  useEffect(() => {
    if (loading) return;
    const atuais = new Set(items.map((i) => i.tarefa_execucao_id));
    const anteriores = idsConhecidos.current;
    idsConhecidos.current = atuais;
    if (!anteriores) return;
    const novos = [...atuais].filter((id) => !anteriores.has(id));
    if (novos.length === 0) return;
    setRealcados(new Set(novos));
    requestAnimationFrame(() => {
      document.querySelector(`[data-item-conferido="${CSS.escape(novos[0])}"]`)?.scrollIntoView({ block: "nearest" });
    });
  }, [items, loading]);
  useEffect(() => {
    if (realcados.size === 0) return;
    const t = setTimeout(() => setRealcados(new Set()), 2000);
    return () => clearTimeout(t);
  }, [realcados]);

  // Produto lido: traz o campo de quantidade para o meio da área visível, acima do rodapé fixo
  useEffect(() => {
    if (!currentProduct) return;
    requestAnimationFrame(() => document.getElementById("conf-quantidade")?.scrollIntoView({ block: "center" }));
  }, [currentProduct]);

  const applyProdutoResult = (code: string, prod: any) => {
    // LMS: mark task as started on first scan
    if (prod.tarefa_id) {
      markTarefaIniciadaByTarefa(prod.tarefa_id, usuarioId);
    }

    setCurrentProduct({
      ean: code,
      fator: prod.Fator_embalagem || prod.fator_embalagem || 1,
      fator_caixa: prod.fator_caixa != null ? Number(prod.fator_caixa) : null,
      descricao: prod.descricao,
      sku: prod.sku,
      referencia: prod.referencia,
      lastro: prod.lastro,
      camada: prod.camada,
      tipo_controle: prod.tipo_controle,
      produto_id: prod.id,
      tarefa_id: prod.tarefa_id,
      peso_variavel: prod.peso_variavel,
    });
    showOverlayMsg("success", `Produto: ${prod.sku}`);
  };

  const handleScan = async (code: string) => {
    setLastScanned(code);
    setCurrentProduct(null);
    setQuantidade("");

    if (!movimentoId || !tenantId) {
      result.showWarning("Movimento não identificado");
      return;
    }

    // Verificação pré-ação (fallback caso o Realtime falhe)
    if (isOnline && documentoEntradaId) {
      const cancelado = await documentoEntradaCancelado(documentoEntradaId, tenantId);
      if (cancelado) {
        setDocCanceladoInline(true);
        feedbackError();
        toast.error("Este documento foi cancelado. Não é possível continuar a conferência.");
        return;
      }
    }



    // Etiqueta de HU lida no campo do produto: passa a ser a HU em uso (decisão de 09/12/2026)
    if (pareceCodigoHU(code)) {
      await usarHUPelaLeitura(code);
      return;
    }

    if (!isOnline) {
      const cached = (await getCachedData<Record<string, any>>(barcodeCacheKey)) || {};
      const prod = cached[code];
      if (!prod) {
        result.showWarning("Produto não encontrado no cache offline", {
          instruction: "Escaneie este produto quando estiver conectado à rede.",
        });
        return;
      }
      applyProdutoResult(code, prod);
      return;
    }

    try {
      const { data, error } = await (supabase as any).rpc("fn_conferencia_buscar_produto_por_barcode", {
        p_tenant_id: tenantId,
        p_movimento_entrada_id: movimentoId,
        p_codigo_barras: code,
      });

      if (error) throw error;

      const rpcRes = typeof data === "string" ? JSON.parse(data) : data;

      if (!rpcRes?.success) {
        result.showWarning(rpcRes?.message || "Produto não encontrado");
        return;
      }

      const prod = rpcRes.data;

      // Guarda o item no cache offline do documento para permitir a busca sem rede
      const cached = (await getCachedData<Record<string, any>>(barcodeCacheKey)) || {};
      cached[code] = prod;
      await cacheData(barcodeCacheKey, cached, 480).catch(() => {});

      applyProdutoResult(code, prod);
    } catch (err: any) {
      console.error(err);
      result.showError(err, { context: "recebimento-execucao-produto" });
    }
  };

  const usarHUPelaLeitura = async (code: string) => {
    if (!tenantId) return;
    if (!isOnline) {
      feedbackError();
      result.showWarning("Sem conexão para ler a HU", { instruction: "Conecte-se à rede e leia a etiqueta de novo." });
      return;
    }
    try {
      const r = await buscarHUParaConferencia(tenantId, code);
      if (r.ok === false) {
        feedbackError();
        result.showWarning("HU não pode receber itens", { details: r.mensagem });
        return;
      }
      huConf.usar(r.hu);
      showOverlayMsg("success", `${rotuloHU(r.hu.codigo)} em uso`);
    } catch (err) {
      result.showError(err, { context: "hu-selector" });
    }
  };

  const criarHU = async (p: { tipo: "PALLET" | "CAIXA" | "VOLUME" | "OUTRO"; tamanho: "P" | "M" | "G" | "GG" | "EG"; sscc: string }) => {
    if (!tenantId) return;
    setCriandoHU(true);
    try {
      const armazemId = lerContextoMovimento(movimentoId)?.armazemId || localStorage.getItem("core_armazem_id");
      const r = await criarHURecebimento({
        tenantId, empresaId, armazemId, usuarioId, movimentoEntradaId: movimentoId, ...p,
      });
      // Etiqueta nova só quando o pallet não veio com SSCC do fornecedor
      if (!r.ssccFornecedor) {
        solicitar({
          tipoEtiqueta: "HU",
          dados: { codigo_hu: r.hu.codigo, tipo_hu: r.hu.tipo || "", tamanho: r.hu.tamanho || "" },
          origem: "RECEBIMENTO_CRIAR_HU",
          documentoOrigemId: r.hu.id,
          tipoDocumentoOrigem: "hu",
          prioridade: 3,
        });
      }
      huConf.usar(r.hu);
      setPainelHU(null);
      feedbackSuccess();
      toast.success(r.ssccFornecedor ? `${rotuloHU(r.hu.codigo)} criada com o SSCC e em uso.` : `${rotuloHU(r.hu.codigo)} criada e em uso. A etiqueta foi para a impressora.`);
    } catch (err) {
      feedbackError();
      result.showError(err, { context: "hu-selector" });
    } finally {
      setCriandoHU(false);
    }
  };

  const confirmarFecharHU = async () => {
    if (!huConf.hu) return;
    setFechandoHU(true);
    try {
      const msg = await fecharHU(huConf.hu.id);
      huConf.soltar();
      setPainelHU(null);
      feedbackSuccess();
      toast.success(`${msg} Os próximos itens vão sem HU.`);
    } catch (err) {
      feedbackError();
      result.showWarning("Não foi possível fechar a HU", { details: err instanceof Error ? err.message : undefined });
    } finally {
      setFechandoHU(false);
    }
  };

  const showOverlayMsg = (type: OverlayType, msg: string) => {
    setOverlay(type);
    setOverlayMsg(msg);
  };

  // Montagem da HU pelo padrão do pallet (rpc_coletor_hu_montagem; sem sinal, a última guardada)
  const [montagem, setMontagem] = useState<MontagemHU | null>(null);
  const [carregandoMontagem, setCarregandoMontagem] = useState(false);
  const [avisoPallet, setAvisoPallet] = useState(false);
  const huMontagemId = huConf.hu?.id ?? null;
  const produtoMontagemId = currentProduct?.produto_id ?? null;
  useEffect(() => {
    let vivo = true;
    if (!produtoMontagemId) { setMontagem(null); return; }
    setCarregandoMontagem(true);
    buscarMontagem(huMontagemId, produtoMontagemId, isOnline)
      .then((m) => { if (vivo) setMontagem(m); })
      .catch(() => { if (vivo) setMontagem(null); })
      .finally(() => { if (vivo) setCarregandoMontagem(false); });
    return () => { vivo = false; };
  }, [huMontagemId, produtoMontagemId, isOnline]);
  const qtdDigitadaUn = currentProduct ? Number(quantidade || 0) * (currentProduct.fator || 1) : 0;
  const avaliacaoPallet = avaliarMontagem(montagem, qtdDigitadaUn);
  const conversaoQtd = montagem ? converterQuantidade(qtdDigitadaUn, montagem.produto) : "";

  const handleConfirmQty = (acimaDoPalletConfirmado = false) => {
    if (!currentProduct) return;
    // Quantidade fracionada só para produto com peso variável (ou METROS); o banco recusa também (QUANTIDADE_FRACIONADA)
    const erro = erroFracao(Number(quantidade) * (currentProduct.fator || 1), aceitaFracao(currentProduct));
    if (erro) {
      feedbackError();
      result.showWarning(erro, { instruction: "Fração só para produto com Peso variável no cadastro." });
      return;
    }
    // Decisão 1: passar do pallet só avisa; o banco registra ACIMA_DO_PALLET no histórico da HU
    if (!acimaDoPalletConfirmado && avaliacaoPallet?.excede) {
      feedbackError();
      setAvisoPallet(true);
      return;
    }
    const ctrl = currentProduct.tipo_controle;
    if (ctrl === "LOTE" || ctrl === "VALIDADE" || ctrl === "LOTE_SERIE") {
      setShowLoteModal(true);
    } else {
      doConfirm();
    }
  };

  const doConfirm = async () => {
    if (!currentProduct || !quantidade) return;
    if (!movimentoId || !tenantId || !usuarioId) return;
    if (isOnline && documentoEntradaId) {
      const cancelado = await documentoEntradaCancelado(documentoEntradaId, tenantId);
      if (cancelado) {
        setDocCanceladoInline(true);
        feedbackError();
        toast.error("Este documento foi cancelado. Não é possível continuar a conferência.");
        return;
      }
    }
    setSaving(true);


    try {
      const fator = currentProduct.fator || 1;
      const qtdFinal = Number(quantidade) * fator;

      const huId = huConf.hu?.id ?? null;

      const offlineResult = await executeOffline("finalizar_conferencia_entrada_item", {
        p_tarefa_id: currentProduct.tarefa_id,
        p_usuario: usuarioId,
        p_quantidade: qtdFinal,
        p_lote: lote || "",
        p_validade: validade || "1900-01-01",
        p_fabricacao: fabricacao || "1900-01-01",
        p_hu: huId,
      });

      if (!offlineResult.success) throw offlineResult.data;

      if (!offlineResult.offline) {
        const rpcResult = parseRpcResult(offlineResult.data);
        if (!rpcResult.sucesso) {
          // Enriquecer mensagem de shelf life com detalhes da RPC
          if (rpcResult.codigo === "SHELF_LIFE_INSUFICIENTE" && rpcResult.dados) {
            const d = rpcResult.dados as {
              dias_restantes: number;
              shelf_minimo: number;
              is_devolucao: boolean;
              shelf_produto: number | null;
              shelf_parceiro: number | null;
            };
            result.showWarning("Shelf life insuficiente", {
              details: rpcResult.mensagem,
              instruction: `Dias restantes: ${d.dias_restantes} · Mínimo exigido: ${d.shelf_minimo} dias`
                + (d.is_devolucao ? " (critério de devolução)" : "")
                + (d.shelf_parceiro && d.shelf_parceiro > 0 ? ` · Parceiro exige: ${d.shelf_parceiro} dias` : ""),
            });
            return;
          }

          result.showError(rpcResult, { context: "recebimento-confirmar" });
          return;
        }
      }

      // Sem sinal: o aparelho soma na montagem guardada até o banco responder de novo
      if (offlineResult.offline && montagem?.hu && montagem.hu.hu_id === huId) void registrarConfirmacaoLocal(montagem, qtdFinal);

      showOverlayMsg("success", `${textoQuantidadeCaixas(qtdFinal, currentProduct.fator_caixa)} confirmadas`);

      const produtoConfirmado = currentProduct;
      const qtdConfirmada = quantidade;

      setCurrentProduct(null);
      setQuantidade("");
      setLote("");
      setFabricacao("");
      setValidade("");
      setShowLoteModal(false);

      if (offlineResult.offline) {
        toast.info("Ação salva. Será enviada quando a conexão retornar.");

        // Avança localmente sem consultar o servidor
        setItems((prev) => [
          {
            tarefa_execucao_id: `offline-${Date.now()}`,
            tarefa_id: produtoConfirmado.tarefa_id,
            tarefa_concluida: false,
            sku: produtoConfirmado.sku,
            descricao: produtoConfirmado.descricao,
            operador: "",
            codigo_hu: huConf.hu?.codigo ?? null,
            quantidade_executada: qtdFinal,
            fator_caixa: produtoConfirmado.fator_caixa ?? null,
            concluido_em: new Date().toISOString(),
            lote: lote || "",
            status: "PENDENTE",
          },
          ...prev,
        ]);

        setTarefas((prev) => {
          const updated = prev.map((t) =>
            t.id === produtoConfirmado.tarefa_id
              ? { ...t, conferido: (t.conferido || 0) + qtdFinal }
              : t
          );
          sessionStorage.setItem("coletor_recebimento_tarefas", JSON.stringify(updated));
          return updated;
        });
        return;
      }

      setTimeout(() => { loadConferencia(); refreshTarefas(); }, 800);
    } catch (err: any) {
      result.showError(err, { context: "recebimento-confirmar" });
    } finally {
      setSaving(false);
    }
  };

  const handleDeleteExecucao = (item: ConferenciaItem) => {
    if (item.tarefa_concluida) {
      result.showWarning("Não é possível remover", {
        details: "A conferência deste item já foi concluída.",
      });
      return;
    }
    setCancelConfirm(item);
  };

  const confirmCancelExecucao = async () => {
    if (!cancelConfirm || !tenantId) return;
    setDeleting(cancelConfirm.tarefa_execucao_id);
    try {
      const offlineResult = await executeOffline("fn_limpar_conferencia_entrada", {
        p_tarefa_execucao_id: cancelConfirm.tarefa_execucao_id,
        p_tarefa_id: cancelConfirm.tarefa_id,
        p_quantidade: cancelConfirm.quantidade_executada,
        p_tenant_id: tenantId,
      });
      if (!offlineResult.success) throw offlineResult.data;

      const cancelled = cancelConfirm;
      setCancelConfirm(null);

      if (offlineResult.offline) {
        toast.info("Ação salva. Será enviada quando a conexão retornar.");
        setItems((prev) => prev.filter((it) => it.tarefa_execucao_id !== cancelled.tarefa_execucao_id));
        setTarefas((prev) => {
          const updated = prev.map((t) =>
            t.id === cancelled.tarefa_id
              ? { ...t, conferido: Math.max(0, (t.conferido || 0) - cancelled.quantidade_executada) }
              : t
          );
          sessionStorage.setItem("coletor_recebimento_tarefas", JSON.stringify(updated));
          return updated;
        });
        return;
      }

      toast.info("Conferência cancelada.");
      loadConferencia();
      refreshTarefas();
    } catch (err: any) {
      result.showError(err, { context: "recebimento-cancelar" });
    } finally {
      setDeleting(null);
    }
  };

  const generateDateOptions = (type: "validade" | "fabricacao") => {
    const months: string[] = [];
    const now = new Date();
    const start = type === "fabricacao" ? -24 : 0;
    const end = type === "fabricacao" ? 1 : 60;
    for (let i = start; i < end; i++) {
      const d = new Date(now.getFullYear(), now.getMonth() + i, 1);
      months.push(d.toISOString().split("T")[0]);
    }
    return months;
  };

  const conteudoHUEmUso = huConf.hu ? conteudoHU(huConf.hu.codigo, items) : { produtos: 0, unidades: 0 };

  return (
    <ColetorLayout title="Conferência" onNavigate={onNavigate} showBack backPath="/coletor/recebimento/iniciar">
      <StatusOverlay type={overlay} message={overlayMsg} onDone={() => setOverlay(null)} />
      <ResultDialog {...result.dialogProps} />
      <AvisoPalletSheet
        open={avisoPallet}
        montagem={montagem}
        avaliacao={avaliacaoPallet}
        qtdUn={qtdDigitadaUn}
        onCorrigir={() => { setAvisoPallet(false); document.getElementById("conf-quantidade")?.focus(); }}
        onConfirmar={() => { setAvisoPallet(false); handleConfirmQty(true); }}
      />

      {cancelamento && (
        <CancelamentoOverlay
          titulo="Não confira este movimento"
          mensagem={`A NF ${cancelamento.numeroNota} foi cancelada pelo ERP. Pare a conferência imediatamente.`}
          detalhes={{
            numeroNota: cancelamento.numeroNota,
            motivo: cancelamento.motivo,
            origem: cancelamento.origem,
            infoAdicional: {
              label: "Itens conferidos",
              valor: `${tarefas.filter((t) => Number(t.conferido || 0) >= Number(t.quantidade_requerida || 0)).length} de ${tarefas.length}`,
            },
          }}
          redirectPath="/coletor/home"
          onNavigate={onNavigate}
        />
      )}

      {docCanceladoInline && !cancelamento && (
        <section role="alert" className="flex flex-col gap-3 rounded-lg border border-danger/40 bg-danger/10 p-4">
          <h2 className="text-heading-sm text-foreground">Documento cancelado</h2>
          <p className="text-body text-foreground">Esta NF foi cancelada. Não é possível continuar a conferência.</p>
          <ActionButton onClick={() => onNavigate("/coletor/home")} variant="secondary">Voltar ao início</ActionButton>
        </section>
      )}

      {/* Para onde vão os itens: faixa de uma linha; as opções de HU abrem num painel (a HU é opcional) */}
      {!currentProduct && (
        <FaixaDestinoHU
          hu={huConf.hu}
          conteudo={conteudoHUEmUso}
          onAbrirOpcoes={() => setPainelHU("opcoes")}
        />
      )}
      {currentProduct && huConf.hu && <FaixaHUEmUso hu={huConf.hu} onTrocar={() => setPainelHU("usar")} />}

      {/* Leitura: EAN do produto ou etiqueta da HU */}
      <ScanField compact label="Ler produto ou HU" placeholder="EAN do produto ou etiqueta da HU" lastScanned={lastScanned}
        onScan={handleScan} disabled={painelHU !== null} />

      {/* Produto lido */}
      {currentProduct && (
        <section aria-label="Produto lido" className="flex flex-col gap-2 rounded-lg border border-border bg-card p-4">
          <div className="flex items-start gap-2">
            <div className="flex min-w-0 flex-1 flex-col">
              <span className="break-all font-mono text-heading text-foreground">{currentProduct.sku}</span>
              <span className="text-body text-foreground">{currentProduct.descricao}</span>
            </div>
            <Button
              variant="outline"
              size="icon"
              aria-label="Imprimir etiqueta do produto"
              className="h-12 w-12 shrink-0 hover:bg-background hover:text-foreground"
              onClick={() => {
                solicitar({
                  tipoEtiqueta: "PRODUTO",
                  dados: {
                    sku: currentProduct.sku,
                    descricao: currentProduct.descricao,
                    ean: currentProduct.ean || "",
                    referencia: currentProduct.referencia || "",
                  },
                  origem: "CONFERENCIA_ENTRADA",
                  documentoOrigemId: movimentoId || undefined,
                  tipoDocumentoOrigem: "movimento_entrada",
                  prioridade: 3,
                });
              }}
            >
              <Printer className="h-5 w-5" aria-hidden />
            </Button>
          </div>
          <p className="text-body text-muted-foreground">{detalhesProduto(currentProduct, !!huConf.hu)}</p>
        </section>
      )}

      {/* Padrão do pallet: só com HU em uso (decisão 7) */}
      {currentProduct && huConf.hu && !showLoteModal && (
        <BlocoMontagemPallet
          montagem={montagem}
          carregando={carregandoMontagem}
          onVerProduto={() => {
            sessionStorage.setItem("coletor_consulta_produto_id", currentProduct.produto_id);
            sessionStorage.setItem("coletor_consulta_produto_back", "/coletor/recebimento/execucao");
            onNavigate("/coletor/consulta/produto/detalhe");
          }}
        />
      )}

      {/* Quantidade */}
      {currentProduct && !showLoteModal && (
        <div className="flex flex-col gap-3">
          <div className="flex flex-col gap-1.5">
            <label htmlFor="conf-quantidade" className="text-body font-medium text-foreground">
              {currentProduct.fator > 1 ? `Quantidade (embalagens com ${currentProduct.fator})` : "Quantidade"}
            </label>
            <input
              id="conf-quantidade"
              type="number"
              inputMode={aceitaFracao(currentProduct) ? "decimal" : "numeric"}
              step={aceitaFracao(currentProduct) ? "any" : 1}
              value={quantidade}
              onChange={(e) => setQuantidade(e.target.value)}
              placeholder="0"
              className="h-[72px] w-full rounded-lg border-2 border-input bg-card px-4 text-center text-metric text-foreground outline-none tabular-nums transition-colors focus:border-primary"
              autoFocus
            />
            {/* Total do que foi contado: embalagens × fator e, com caixa no cadastro, caixas + unidades */}
            {/* Com HU em uso a conversão do pallet (caixas e camadas) já mostra o total: uma linha só */}
            {!conversaoQtd && Number(quantidade) > 0 && (currentProduct.fator > 1 || textoCaixas(Number(quantidade), currentProduct.fator_caixa)) && (
              <span className="text-center text-body text-muted-foreground tabular-nums">
                {`${currentProduct.fator > 1 ? `${Number(quantidade).toLocaleString("pt-BR")} × ${currentProduct.fator} = ` : ""}${textoQuantidadeCaixas(Number(quantidade) * currentProduct.fator, currentProduct.fator_caixa)}`}
              </span>
            )}
            {conversaoQtd && (
              <span className="text-center text-body text-foreground tabular-nums" data-testid="conversao-pallet">{conversaoQtd}</span>
            )}
          </div>
        </div>
      )}

      {/* Itens conferidos (conferência cega: só o que já foi lido). A lista rola junto com a página:
          sem rolagem própria, ela nunca é espremida a zero em tela pequena. */}
      {!currentProduct && (
        <section aria-label="Itens conferidos" className="flex flex-col gap-2">
          <h2 className="text-body font-medium text-foreground tabular-nums">
            Itens conferidos{items.length > 0 ? ` · ${items.length}` : ""}
          </h2>
          {loading ? (
            <div className="flex flex-col gap-2">
              {[0, 1].map((k) => <Skeleton key={k} className="h-[84px] w-full rounded-lg" />)}
            </div>
          ) : items.length === 0 ? (
            <EmptyState
              className="py-6"
              title="Nenhum item conferido"
              description="Os itens aparecem aqui conforme você lê e confirma cada produto."
            />
          ) : (
            <ul className="flex flex-col gap-2">
              {items.map((item) => (
                <li
                  key={item.tarefa_execucao_id}
                  data-item-conferido={item.tarefa_execucao_id}
                  className={cn(
                    "flex items-center gap-2 rounded-lg border px-4 py-2.5 transition-colors",
                    realcados.has(item.tarefa_execucao_id) ? "border-info/40 bg-info/10" : "border-border bg-card",
                  )}
                >
                  <div className="flex min-w-0 flex-1 flex-col gap-0.5">
                    <div className="flex items-center gap-2">
                      <span className="font-mono text-body font-medium text-foreground">{item.sku}</span>
                      <span className="flex-1" />
                      <span className="text-body font-medium text-foreground tabular-nums">
                        {textoQuantidadeCaixas(Number(item.quantidade_executada), item.fator_caixa)}
                      </span>
                    </div>
                    <span className="truncate text-body text-muted-foreground">{item.descricao}</span>
                    <span className="text-body text-muted-foreground">
                      {[
                        item.codigo_hu ? rotuloHU(item.codigo_hu) : "Sem HU",
                        item.lote ? `Lote ${item.lote}` : null,
                        item.operador || null,
                        item.concluido_em ? formatDateTimeShort(item.concluido_em) : null,
                      ].filter(Boolean).join(" · ")}
                    </span>
                  </div>
                  <Button
                    variant="outline"
                    size="icon"
                    aria-label={`Cancelar conferência do item ${item.sku}`}
                    onClick={() => handleDeleteExecucao(item)}
                    disabled={deleting === item.tarefa_execucao_id}
                    className="h-12 w-12 shrink-0 text-danger hover:bg-background hover:text-danger"
                  >
                    {deleting === item.tarefa_execucao_id
                      ? <Loader2 className="h-5 w-5 animate-spin" aria-hidden />
                      : <Trash2 className="h-5 w-5" aria-hidden />}
                  </Button>
                </li>
              ))}
            </ul>
          )}
        </section>
      )}

      {/* Rodapé fixo: ação principal da etapa + ocorrência. Fica sempre visível e nunca cobre a lista. */}
      {!showLoteModal && (
        <StickyFooter>
          <div className="flex flex-col gap-2">
            {currentProduct && (
              <p className="text-center text-body text-muted-foreground">
                {huConf.hu ? <>Vai para <span className="font-mono font-medium text-foreground">{rotuloHU(huConf.hu.codigo)}</span></> : "Vai sem HU (solto)"}
              </p>
            )}
            <div className="flex items-center gap-2">
              <OcorrenciaRodapeButton contexto={contextoOcorrencia} />
              {currentProduct ? (
                <ActionButton className="min-w-0 flex-1" onClick={() => handleConfirmQty()} disabled={!quantidade || Number(quantidade) <= 0} loading={saving} variant="primary">
                  Confirmar quantidade
                </ActionButton>
              ) : (
                <ActionButton className="min-w-0 flex-1" onClick={() => onNavigate("/coletor/recebimento/conferencia")} disabled={items.length === 0}>
                  Ver resumo e finalizar
                </ActionButton>
              )}
            </div>
          </div>
        </StickyFooter>
      )}

      <ConfirmacaoSheet
        open={!!cancelConfirm}
        titulo="Cancelar item conferido"
        confirmar="Cancelar conferência do item"
        voltar="Manter item"
        variante="danger"
        carregando={!!deleting}
        onConfirmar={() => void confirmCancelExecucao()}
        onFechar={() => setCancelConfirm(null)}
      >
        {cancelConfirm && (
          <>
            <p className="text-body text-foreground">
              Cancelar a conferência de{" "}
              <strong className="tabular-nums">{textoQuantidadeCaixas(Number(cancelConfirm.quantidade_executada), cancelConfirm.fator_caixa)}</strong> do produto{" "}
              <span className="font-mono">{cancelConfirm.sku}</span> · {cancelConfirm.descricao}?
            </p>
            <p>
              A quantidade volta a ficar pendente
              {cancelConfirm.codigo_hu ? <> e sai da <span className="font-mono">{rotuloHU(cancelConfirm.codigo_hu)}</span></> : null}.
            </p>
          </>
        )}
      </ConfirmacaoSheet>

      {/* Lote e validade: painel preso à base */}
      {showLoteModal && currentProduct && (() => {
        const hoje = new Date().toLocaleDateString("en-CA", { timeZone: "America/Fortaleza" });
        let dateError = "";
        if (fabricacao && validade) {
          if (validade < fabricacao) dateError = "A validade está antes da fabricação. Confira as duas datas na embalagem.";
          else if (validade < hoje) dateError = "O produto está vencido: a validade é anterior a hoje. Confira a data ou separe o produto.";
        }
        const needsDates = currentProduct.tipo_controle === "VALIDADE" || currentProduct.tipo_controle === "LOTE" || currentProduct.tipo_controle === "LOTE_SERIE";
        const needsLote = currentProduct.tipo_controle === "LOTE" || currentProduct.tipo_controle === "LOTE_SERIE";
        const campo = "h-12 w-full rounded-md border border-input bg-background px-3 text-body text-foreground outline-none focus:ring-2 focus:ring-ring";
        const qtdUn = Number(quantidade || 0) * (currentProduct.fator || 1);
        return (
          <div className="fixed inset-0 z-50 flex flex-col justify-end" role="dialog" aria-modal="true" aria-label={needsLote ? "Lote e validade" : "Validade"}>
            <div className="absolute inset-0 bg-background/80" onClick={() => !saving && setShowLoteModal(false)} />
            <div className="relative flex max-h-[92vh] w-full flex-col gap-4 overflow-y-auto rounded-t-lg border-t border-border bg-card p-4 shadow-overlay">
              <h2 className="text-heading-sm text-foreground">{needsLote ? "Lote e validade" : "Validade"}</h2>
              <div className="flex items-baseline justify-between gap-2 rounded-lg border border-border bg-background px-4 py-3">
                <span className="min-w-0 truncate text-body text-foreground">
                  <span className="font-mono font-medium">{currentProduct.sku}</span> · {currentProduct.descricao}
                </span>
                <span className="shrink-0 text-right text-heading-sm text-foreground tabular-nums">{textoQuantidadeCaixas(qtdUn, currentProduct.fator_caixa)}</span>
              </div>
              {needsLote && (
                <div className="flex flex-col gap-1.5">
                  <label htmlFor="conf-lote" className="text-body font-medium text-foreground">Lote</label>
                  <input id="conf-lote" value={lote} onChange={(e) => setLote(e.target.value)} className={campo} autoFocus />
                </div>
              )}
              {needsDates && (
                <div className="grid grid-cols-2 gap-2">
                  <div className="flex flex-col gap-1.5">
                    <label htmlFor="conf-fab" className="text-body font-medium text-foreground">Fabricação</label>
                    <input id="conf-fab" type="date" value={fabricacao} onChange={(e) => setFabricacao(e.target.value)} className={campo} />
                  </div>
                  <div className="flex flex-col gap-1.5">
                    <label htmlFor="conf-val" className="text-body font-medium text-foreground">Validade</label>
                    <input id="conf-val" type="date" value={validade} onChange={(e) => setValidade(e.target.value)} className={campo} />
                  </div>
                </div>
              )}
              {dateError && <p role="alert" className="text-body text-danger">{dateError}</p>}
              <p className="text-body text-muted-foreground">
                {huConf.hu ? <>Vai para <span className="font-mono text-foreground">{rotuloHU(huConf.hu.codigo)}</span></> : "Vai sem HU (solto)"}
              </p>
              <div className="flex flex-col gap-2">
                <ActionButton
                  onClick={doConfirm}
                  loading={saving}
                  disabled={(needsLote && !lote) || (needsDates && (!fabricacao || !validade)) || !!dateError}
                >
                  Confirmar quantidade
                </ActionButton>
                <ActionButton onClick={() => setShowLoteModal(false)} variant="secondary" disabled={saving}>Voltar</ActionButton>
              </div>
            </div>
          </div>
        );
      })()}

      <OpcoesHUSheet
        open={painelHU === "opcoes"}
        hu={huConf.hu}
        conteudo={conteudoHUEmUso}
        onFechar={() => setPainelHU(null)}
        onUsar={() => setPainelHU("usar")}
        onCriar={() => setPainelHU("criar")}
        onTrocar={() => setPainelHU("usar")}
        onSoltar={() => { huConf.soltar(); setPainelHU(null); toast.info("Os próximos itens vão sem HU."); }}
        onFecharHU={() => setPainelHU("fechar")}
      />
      <UsarHUSheet
        open={painelHU === "usar"}
        onBuscar={(c) => buscarHUParaConferencia(tenantId || "", c)}
        onUsar={(hu) => { huConf.usar(hu); setPainelHU(null); showOverlayMsg("success", `${rotuloHU(hu.codigo)} em uso`); }}
        onFechar={() => setPainelHU(null)}
      />
      <CriarHUSheet open={painelHU === "criar"} criando={criandoHU} onCriar={(p) => void criarHU(p)} onFechar={() => setPainelHU(null)} />
      <ConfirmacaoSheet
        open={painelHU === "fechar" && !!huConf.hu}
        titulo={`Fechar ${rotuloHU(huConf.hu?.codigo ?? "")}?`}
        confirmar="Fechar HU"
        voltar="Continuar conferindo nela"
        carregando={fechandoHU}
        onConfirmar={() => void confirmarFecharHU()}
        onFechar={() => setPainelHU(null)}
      >
        <p>Depois de fechada, a HU não recebe mais itens. Os próximos itens vão sem HU, até você escolher outra.</p>
      </ConfirmacaoSheet>
    </ColetorLayout>
  );
}