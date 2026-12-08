import { useState, useEffect } from "react";
import { useLeituraErrada } from "@/hooks/useLeituraErrada";
import { supabase } from "@/integrations/supabase/client";
import { ColetorLayout } from "@/components/coletor/ColetorLayout";
import { ActionButton } from "@/components/coletor/ActionButton";
import { VolumesExpedicaoDialog, type PedidoVolume, type QuantidadePedido } from "@/components/coletor/VolumesExpedicaoDialog";
import { ScanField } from "@/components/coletor/ScanField";
import { toast } from "sonner";
import { Package, AlertTriangle, BoxIcon } from "lucide-react";
import { markTarefaIniciadaByTarefa } from "@/lib/lmsTimestamp";
import { formatDate } from "@/utils/dateTime";
import { useResultDialog } from "@/hooks/useResultDialog";
import { ResultDialog } from "@/components/feedback/ResultDialog";
import { parseError, parseRpcResult } from "@/lib/errorMapper";
import { useSolicitarImpressao } from "@/hooks/useSolicitarImpressao";
import { useOfflineAction } from "@/hooks/useOfflineAction";
import { useOffline } from "@/contexts/OfflineContext";
import { getEanFromCache, saveEanToCache, type EanCacheEntry } from "@/lib/offlineEanCache";
import { situacaoTarefa } from "@/lib/pendenciasPickingService";
import { TarjaPendenciaPicking } from "@/components/coletor/TarjaPendenciaPicking";




interface Props { onNavigate: (path: string) => void; }

interface EmbalagemInfo {
  ean: string;
  fator: number;
  embalagem: string;
}

interface LoteSelecionado {
  lote: string;
  validade: string | null;
  fabricacao: string | null;
  hu_id: string | null;
  saldo_disponivel: number;
}

export function SeparacaoProdutoPage({ onNavigate }: Props) {
  const leituraErrada = useLeituraErrada();
  const [tarefa, setTarefa] = useState<any>(null);
  const [produtoId, setProdutoId] = useState<string | null>(null);
  const [referencia, setReferencia] = useState<string>("");
  const [enderecoId, setEnderecoId] = useState<string | null>(null);
  const [eanScanned, setEanScanned] = useState("");
  const [embalagemInfo, setEmbalagemInfo] = useState<EmbalagemInfo | null>(null);
  const [eanConfirmado, setEanConfirmado] = useState(false);
  const [quantidade, setQuantidade] = useState("");
  const [confirming, setConfirming] = useState(false);
  const [qtdSeparada, setQtdSeparada] = useState(0);
  const result = useResultDialog({ coletorMode: true });
  const { execute: executeOffline } = useOfflineAction();
  const { isOnline } = useOffline();

  const [loteSel, setLoteSel] = useState<LoteSelecionado | null>(null);
  const [showVolumeDialog, setShowVolumeDialog] = useState(false);

  const [volumeQtd, setVolumeQtd] = useState("");
  const [pedidosVolume, setPedidosVolume] = useState<PedidoVolume[] | null>(null);
  const [volumeSaving, setVolumeSaving] = useState(false);
  const { solicitar } = useSolicitarImpressao();
  const [geraVolumeEtapa, setGeraVolumeEtapa] = useState<string>("NENHUMA");

  const numeroOnda = sessionStorage.getItem("coletor_separacao_numero_onda") || "";
  const tenantId = localStorage.getItem("core_tenant_id");
  const usuarioId = localStorage.getItem("core_usuario_id");

  useEffect(() => {
    const raw = sessionStorage.getItem("coletor_separacao_tarefa_atual");
    if (raw) {
      const t = JSON.parse(raw);
      setTarefa(t);
      setQtdSeparada(Number(t.separado || 0));

      // Use produto_id from tarefa if available
      if (t.produto_id) {
        setProdutoId(t.produto_id);
        // Fetch referencia
        fetchProdutoDetails(t.produto_id);
      } else if (t.sku) {
        // Look up produto by sku
        fetchProdutoBySku(t.sku);
      }

      if (t.referencia) {
        setReferencia(t.referencia);
      }

      // Resolve endereco_id
      if (t.endereco_alternativo_id) {
        setEnderecoId(t.endereco_alternativo_id);
      } else if (t.endereco_id) {
        setEnderecoId(t.endereco_id);
      } else if (t.endereco) {
        lookupEnderecoId(t.endereco);
      }
    }

    // Load selected lote (when tipo_controle requires it)
    const rawLote = sessionStorage.getItem("coletor_separacao_lote_selecionado");
    if (rawLote) {
      try { setLoteSel(JSON.parse(rawLote)); } catch { /* ignore */ }
    }

    // Fetch gera_volume_etapa from tipo_saida
    const movId = sessionStorage.getItem("coletor_separacao_movimento_id");
    if (movId) {
      (async () => {
        try {
          const { data: movData } = await (supabase as any)
            .from("movimento_saida")
            .select("tipo_saida_rel:tipo_saida(gera_volume_etapa)")
            .eq("id", movId)
            .single();
          if (movData?.tipo_saida_rel?.gera_volume_etapa) {
            setGeraVolumeEtapa(movData.tipo_saida_rel.gera_volume_etapa);
          }
        } catch { /* fallback NENHUMA */ }
      })();
    }
  }, []);

  const fetchProdutoDetails = async (id: string) => {
    try {
      const { data } = await (supabase as any)
        .from("produto")
        .select("referencia")
        .eq("id", id)
        .limit(1);
      if (data && data.length > 0) {
        setReferencia(data[0].referencia || "");
      }
    } catch { /* non-blocking */ }
  };

  const fetchProdutoBySku = async (sku: string) => {
    try {
      const { data } = await (supabase as any)
        .from("produto")
        .select("id, referencia")
        .eq("sku", sku)
        .limit(1);
      if (data && data.length > 0) {
        setProdutoId(data[0].id);
        setReferencia(data[0].referencia || "");
      }
    } catch { /* non-blocking */ }
  };

  const lookupEnderecoId = async (descricao: string) => {
    try {
      const { data } = await (supabase as any)
        .from("endereco")
        .select("id")
        .eq("descricao", descricao)
        .limit(1);
      if (data && data.length > 0) {
        setEnderecoId(data[0].id);
      }
    } catch { /* non-blocking */ }
  };

  const handleScanEan = async (code: string) => {
    if (!tarefa) return;
    if (situacaoTarefa(tarefa) !== "OK") { result.showWarning("Este item está sem saldo no endereço.", { instruction: "Volte e toque em Atualizar tarefa.", onClose: () => onNavigate("/coletor/separacao/endereco") }); return; }
    setEanScanned(code);
    setEmbalagemInfo(null);
    setEanConfirmado(false);
    // LMS: mark task as started on first EAN scan
    markTarefaIniciadaByTarefa(tarefa.tarefa_id, usuarioId);

    try {
      let emb: EanCacheEntry | null = null;

      if (!isOnline) {
        emb = await getEanFromCache(code);
        if (!emb) {
          result.showWarning("EAN não encontrado no cache offline.", {
            instruction: "Este EAN precisa ser escaneado online pelo menos uma vez.",
          });
          return;
        }
      } else {
        const { data, error } = await (supabase as any)
          .from("produto_embalagem")
          .select("fator, produto_id, embalagem, ean")
          .eq("ean", code)
          .limit(1);
        if (error) throw error;

        if (!data || data.length === 0) {
          result.showWarning("EAN não cadastrado no sistema.", {
            instruction: "Escaneie o EAN correto do produto.",
          });
          setEanScanned(code);
          return;
        }

        emb = {
          ean: data[0].ean,
          fator: data[0].fator,
          embalagem: data[0].embalagem,
          produto_id: data[0].produto_id,
        };
        await saveEanToCache(emb).catch(() => {});
      }

      // Compare with resolved produto_id
      const currentProdutoId = produtoId || tarefa.produto_id;

      if (!currentProdutoId || emb.produto_id !== currentProdutoId) {
        if (currentProdutoId) {
          leituraErrada("SEP.PRODUTO_INCORRETO", { valorLido: code, valorEsperado: tarefa.sku, tarefaId: tarefa.tarefa_id, produtoId: currentProdutoId, dados: { produto_lido_id: emb.produto_id } });
        }
        result.showWarning("Este EAN não pertence ao produto esperado.", {
          instruction: "Escaneie o EAN correto do produto.",
          onClose: () => setEanScanned(""),
        });
        return;
      }

      setEmbalagemInfo({ ean: emb.ean, fator: emb.fator, embalagem: emb.embalagem });
      setEanConfirmado(true);
      toast.success(`EAN confirmado! Fator: ${emb.fator}`);
    } catch (err: unknown) {
      const parsed = parseError(err, "separacao-ean");
      result.showParsedError(parsed);
    }
  };



  const handleConfirmar = async () => {
    if (!tarefa || !quantidade || !usuarioId) return;
    if (situacaoTarefa(tarefa) !== "OK") { onNavigate("/coletor/separacao/endereco"); return; }
    const qtd = Number(quantidade);
    if (isNaN(qtd) || qtd <= 0) {
      result.showWarning("Informe uma quantidade válida.");
      return;
    }

    // Multiply by embalagem fator
    const fator = embalagemInfo?.fator || 1;
    const qtdFinal = qtd * fator;

    // Guard-rail: produtos com controle de lote exigem lote selecionado
    const requerLote = ["LOTE", "VALIDADE", "LOTE_SERIE"].includes(tarefa.tipo_controle);
    if (requerLote && !loteSel) {
      result.showWarning("Selecione um lote antes de confirmar.");
      onNavigate("/coletor/separacao/lote");
      return;
    }

    // Validação de saldo do lote selecionado
    if (loteSel && qtdFinal > loteSel.saldo_disponivel) {
      result.showWarning(
        `Quantidade (${qtdFinal}) excede o saldo disponível no lote (${loteSel.saldo_disponivel}).`,
        { instruction: "Volte e selecione outro lote ou ajuste a quantidade." },
      );
      return;
    }

    setConfirming(true);
    try {
      const resolvedEnderecoId = enderecoId || tarefa.endereco_id || tarefa.endereco_alternativo_id;

      const offlineResult = await executeOffline("separacao_executar_coleta", {
        p_tenant_id: tenantId,
        p_tarefa_id: tarefa.tarefa_id,
        p_quantidade: qtdFinal,
        p_endereco_id: resolvedEnderecoId,
        p_usuario_id: usuarioId,
        p_validade: loteSel?.validade ?? null,
        p_fabricacao: loteSel?.fabricacao ?? null,
        p_lote: loteSel?.lote ?? null,
        p_hu: loteSel?.hu_id ?? null,
      });

      if (!offlineResult.success) throw offlineResult.data;

      // Ação salva localmente: avança usando cálculo local, sem consultar o servidor
      if (offlineResult.offline) {
        const novaQtd = qtdSeparada + qtdFinal;
        setQtdSeparada(novaQtd);
        setQuantidade("");
        toast.info("Confirmação salva. Será enviada quando a conexão retornar.");
        if (novaQtd >= Number(tarefa.quantidade_requerida)) advanceToNext();
        return;
      }

      const rpcResult = parseRpcResult(offlineResult.data);
      if (!rpcResult.sucesso) {
        const codigo = rpcResult.codigo;
        if (codigo === "AGUARDANDO_ABASTECIMENTO" || codigo === "PICKING_NAO_MAPEADO") {
          const saldoPulmao = Number(rpcResult.dados?.saldo_pulmao || 0);
          const lista = JSON.parse(sessionStorage.getItem("coletor_separacao_tarefas") || "[]") as Array<{ tarefa_id: string }>;
          const idx = Number(sessionStorage.getItem("coletor_separacao_tarefa_idx") || "0");
          if (codigo === "AGUARDANDO_ABASTECIMENTO") sessionStorage.setItem("coletor_separacao_tarefa_idx", String(lista.length ? (idx + 1) % lista.length : 0));
          sessionStorage.setItem("coletor_separacao_recarregar", "1");
          result.showWarning(codigo === "PICKING_NAO_MAPEADO" ? "Produto sem picking mapeado" : rpcResult.mensagem, {
            instruction: codigo === "PICKING_NAO_MAPEADO" ? "Volte e toque em Atualizar tarefa, ou pule o item." : saldoPulmao > 0 ? `Pulmão tem ${saldoPulmao.toLocaleString("pt-BR")} un. Aguarde o abastecimento ou pule o item.` : "Sem saldo no pulmão. Registre o corte ou avise a supervisão.",
            onClose: () => onNavigate("/coletor/separacao/endereco"),
          });
          return;
        }
        if (codigo === "TAREFA_CANCELADA" || codigo === "TAREFA_JA_CONCLUIDA") {
          // Remove a tarefa da lista local para não reaparecer; ajusta o índice para avançar à seguinte
          try {
            const lista = JSON.parse(sessionStorage.getItem("coletor_separacao_tarefas") || "[]");
            const idxAtual = Number(sessionStorage.getItem("coletor_separacao_tarefa_idx") || "0");
            const filtrada = Array.isArray(lista) ? lista.filter((t: any) => t?.tarefa_id !== tarefa.tarefa_id) : [];
            sessionStorage.setItem("coletor_separacao_tarefas", JSON.stringify(filtrada));
            sessionStorage.setItem("coletor_separacao_tarefa_idx", String(Math.max(idxAtual - 1, -1)));
          } catch { /* sessionStorage indisponível */ }
          result.showError(rpcResult, { context: "separacao", onClose: advanceToNext });
          return;
        }
        if (codigo === "QUANTIDADE_EXCEDE_ITEM") {
          const restante = Number((rpcResult.dados as { restante?: number } | undefined)?.restante ?? NaN);
          result.showError(rpcResult, { context: "separacao", onClose: restante === 0 ? advanceToNext : undefined });
          return;
        }
        result.showError(rpcResult, { context: "separacao" });
        return;
      }


      // Refresh task data from server to get accurate separado/restante
      try {
        const tarefas = JSON.parse(sessionStorage.getItem("coletor_separacao_tarefas") || "[]");
        const idx = Number(sessionStorage.getItem("coletor_separacao_tarefa_idx") || "0");
        const currentTarefa = tarefas[idx];
        if (currentTarefa?.tarefa_id) {
          const { data: tarefaAtualizada } = await (supabase as any)
            .from("tarefa")
            .select("quantidade_executada, quantidade_requerida, status")
            .eq("id", currentTarefa.tarefa_id)
            .single();
          if (tarefaAtualizada) {
            const serverSeparada = Number(tarefaAtualizada.quantidade_executada || 0);
            setQtdSeparada(serverSeparada);
            setQuantidade("");
            if (serverSeparada >= Number(tarefaAtualizada.quantidade_requerida) || tarefaAtualizada.status === "CONCLUIDA") {
              result.showSuccess("Quantidade completa! Avançando para próxima tarefa.", {
                onClose: advanceToNext,
              });
              return;
            }
            toast.success("Quantidade registrada!");
            return;
          }
        }
      } catch { /* fallback below */ }

      // Fallback: local calculation
      const newQtdSeparada = qtdSeparada + qtdFinal;
      setQtdSeparada(newQtdSeparada);
      setQuantidade("");

      if (newQtdSeparada >= Number(tarefa.quantidade_requerida)) {
        result.showSuccess("Quantidade completa! Avançando para próxima tarefa.", {
          onClose: advanceToNext,
        });
      } else {
        toast.success("Quantidade registrada!");
      }
    } catch (err: unknown) {
      result.showError(err, { context: "separacao" });
    } finally {
      setConfirming(false);
    }
  };



  const verificarItensCancelados = async (): Promise<boolean> => {
    try {
      const tenantId = localStorage.getItem("core_tenant_id");
      const usuarioId = localStorage.getItem("core_usuario_id");
      const movimentoSaidaId = sessionStorage.getItem("coletor_separacao_movimento_id");
      if (!tenantId || !usuarioId || !movimentoSaidaId) return false;

      const { data, error } = await supabase.rpc("separacao_verificar_itens_cancelados" as any, {
        p_tenant_id: tenantId,
        p_movimento_saida_id: movimentoSaidaId,
        p_usuario_id: usuarioId,
      });
      if (error) {
        console.error("Erro ao verificar itens cancelados:", error);
        return false;
      }

      const resultado: any = typeof data === "string" ? JSON.parse(data) : data;
      if (resultado?.tem_itens_cancelados && resultado.itens?.length > 0) {
        sessionStorage.setItem("coletor_separacao_cancel_itens", JSON.stringify(resultado.itens));
        sessionStorage.setItem("coletor_separacao_cancel_endereco", resultado.endereco_cancelamento || "");
        sessionStorage.setItem("coletor_separacao_cancel_endereco_id", resultado.endereco_cancelamento_id || "");
        sessionStorage.setItem("coletor_separacao_cancel_docs", JSON.stringify(resultado.documentos_cancelados || []));
        sessionStorage.setItem("coletor_separacao_cancel_movimento_id", movimentoSaidaId);
        return true;
      }
      return false;
    } catch (err) {
      console.error("Erro ao verificar itens cancelados:", err);
      return false;
    }
  };

  const advanceToNext = async () => {
    const tarefas = JSON.parse(sessionStorage.getItem("coletor_separacao_tarefas") || "[]");
    const idx = Number(sessionStorage.getItem("coletor_separacao_tarefa_idx") || "0");
    const nextIdx = idx + 1;

    // Clear lote selection so it doesn't leak into the next task
    sessionStorage.removeItem("coletor_separacao_lote_selecionado");

    if (nextIdx >= tarefas.length) {
      // Re-consultar servidor para verificar se há tarefas pendentes
      // (o operador pode ter pulado tarefas anteriores)
      try {
        const movimentoId = sessionStorage.getItem("coletor_separacao_movimento_id");
        const empresaId = localStorage.getItem("core_empresa_id");
        if (movimentoId && tenantId && empresaId && usuarioId) {
          const { data: pendingData } = await supabase.rpc("separacao_buscar_tarefas" as any, {
            p_tenant_id: tenantId,
            p_empresa_id: empresaId,
            p_movimento_saida_id: movimentoId,
            p_usuario_id: usuarioId,
          });

          let pendingTarefas: any[] = [];
          if (pendingData) {
            let parsed = pendingData;
            if (typeof parsed === "string") {
              try { parsed = JSON.parse(parsed); } catch { /* keep */ }
            }
            if (Array.isArray(parsed)) {
              pendingTarefas = parsed;
            }
          }

          if (pendingTarefas.length > 0) {
            // Ainda há tarefas pendentes — recarregar e voltar para a primeira
            sessionStorage.setItem("coletor_separacao_tarefas", JSON.stringify(pendingTarefas));
            sessionStorage.setItem("coletor_separacao_tarefa_idx", "0");
            toast.info("Voltando para tarefas pendentes nesta onda.");
            onNavigate("/coletor/separacao/endereco");
            return;
          }
        }
      } catch {
        // Se falhar a consulta, continua com o fluxo de saída normal
      }

      // Todas as tarefas concluídas — seguir fluxo de finalização
      if (geraVolumeEtapa === "SEPARAÇÃO") {
        setShowVolumeDialog(true);
        return;
      }
      const temCancelados = await verificarItensCancelados();
      if (temCancelados) {
        onNavigate("/coletor/separacao/cancelamento-entrega");
        return;
      }
      toast.success("Separação concluída para esta onda!");
      onNavigate("/coletor/separacao/iniciar");
      return;
    }


    sessionStorage.setItem("coletor_separacao_tarefa_idx", String(nextIdx));

    // Se o próximo item está no mesmo endereço, evita re-leitura: troca apenas os dados do produto
    const atual = tarefas[idx] || tarefa;
    const proxima = tarefas[nextIdx];
    const keyAtual =
      atual?.endereco_alternativo_id || atual?.endereco_id || atual?.endereco || null;
    const keyProx =
      proxima?.endereco_alternativo_id || proxima?.endereco_id || proxima?.endereco || null;

    if (keyAtual && keyProx && keyAtual === keyProx && situacaoTarefa(proxima) === "OK") {
      sessionStorage.setItem("coletor_separacao_tarefa_atual", JSON.stringify(proxima));
      setTarefa(proxima);
      setQtdSeparada(Number(proxima.separado || 0));
      setEanScanned("");
      setEmbalagemInfo(null);
      setEanConfirmado(false);
      setQuantidade("");
      setLoteSel(null);
      setProdutoId(proxima.produto_id || null);
      setReferencia(proxima.referencia || "");
      setEnderecoId(proxima.endereco_alternativo_id || proxima.endereco_id || null);

      if (proxima.produto_id) {
        fetchProdutoDetails(proxima.produto_id);
      } else if (proxima.sku) {
        fetchProdutoBySku(proxima.sku);
      }
      if (!proxima.endereco_alternativo_id && !proxima.endereco_id && proxima.endereco) {
        lookupEnderecoId(proxima.endereco);
      }

      toast.success(`Próximo produto: ${proxima.sku || proxima.produto || ""}`);
      return;
    }

    // Toast informativo quando próxima tarefa é do mesmo produto em outro endereço
    const mesmoProduto =
      proxima &&
      atual &&
      (proxima.produto_id === atual.produto_id ||
        (!proxima.produto_id && !atual.produto_id && proxima.sku === atual.sku));

    if (mesmoProduto) {
      toast.info(
        `Continuando ${proxima.sku || proxima.produto || "produto"} em outro endereço`,
        { duration: 3000 }
      );
    }

    onNavigate("/coletor/separacao/endereco");
  };

  const handleSalvarVolumes = async (porPedido?: QuantidadePedido[]) => {
    const qtd = Number(volumeQtd);
    if (!porPedido && (!qtd || qtd <= 0)) {
      result.showWarning("Informe uma quantidade válida.");
      return;
    }
    setVolumeSaving(true);
    try {
      const movId = sessionStorage.getItem("coletor_separacao_movimento_id");
      const empresaId = localStorage.getItem("core_empresa_id");
      const { data, error } = await supabase.rpc("gerar_volumes_expedicao" as any, {
        p_tenant_id: tenantId,
        p_empresa_id: empresaId,
        p_movimento_saida_id: movId,
        p_quantidade_volumes: porPedido ? null : qtd,
        p_etapa_origem: "SEPARAÇÃO",
        // só enviado quando o servidor pediu: o banco antigo não conhece este parâmetro
        ...(porPedido ? { p_quantidades: porPedido } : {}),
      });
      if (error) throw error;
      let rpcVolumes: any = data;
      if (typeof data === "string") {
        try { rpcVolumes = JSON.parse(data); } catch { /* keep */ }
      }
      // Onda com 2+ pedidos: o servidor devolve a lista e o diálogo pede a quantidade de cada um (D1)
      if (rpcVolumes?.sucesso === false && rpcVolumes?.codigo === "INFORMAR_VOLUMES_POR_PEDIDO" && Array.isArray(rpcVolumes?.pedidos)) {
        setPedidosVolume(rpcVolumes.pedidos as PedidoVolume[]);
        return;
      }
      if (rpcVolumes?.sucesso === false) {
        result.showError(new Error(rpcVolumes.mensagem || "Erro ao gerar volumes."), { context: "separacao-volumes" });
        return;
      }
      toast.success(rpcVolumes?.mensagem || `${rpcVolumes?.total_volumes ?? qtd} volume(s) gerado(s)!`);
      // Divergência com a NF já autorizada (regra AVISAR do tipo de saída): gera, mas avisa
      if (Array.isArray(rpcVolumes?.avisos)) {
        for (const av of rpcVolumes.avisos as { codigo?: string; mensagem?: string }[]) {
          if (av?.mensagem) toast.warning(av.mensagem, { duration: 8000 });
        }
      }
      // Fire-and-forget: impressão automática das etiquetas de volume
      const movIdImpr = sessionStorage.getItem("coletor_separacao_movimento_id") || undefined;
      if (rpcVolumes?.volumes && Array.isArray(rpcVolumes.volumes)) {
        for (const vol of rpcVolumes.volumes) {
          solicitar({
            tipoEtiqueta: "VOLUME",
            dados: {
              codigo_volume: vol.codigo_volume || "",
              numero_volume: String(vol.numero_volume || ""),
              total_volumes: String(vol.total_volumes ?? qtd),
            },
            origem: "SEPARACAO",
            documentoOrigemId: vol.id || undefined,
            tipoDocumentoOrigem: "volume_expedicao",
            prioridade: 5,
          });
        }
      } else {
        solicitar({
          tipoEtiqueta: "VOLUME",
          dados: { total_volumes: String(qtd) },
          origem: "SEPARACAO",
          documentoOrigemId: movIdImpr,
          tipoDocumentoOrigem: "movimento_saida",
          prioridade: 5,
          quantidadeCopias: qtd,
        });
      }
      setShowVolumeDialog(false);
      setPedidosVolume(null);
      const temCanceladosVol = await verificarItensCancelados();
      onNavigate(temCanceladosVol ? "/coletor/separacao/cancelamento-entrega" : "/coletor/separacao/iniciar");

    } catch (err: any) {
      const parsed = parseError(err, "separacao-produto");
      const fallbackToRaw = !parsed.errorCode && parsed.title === "Ocorreu um erro inesperado.";
      result.showParsedError(parsed);
    } finally {
      setVolumeSaving(false);
    }
  };

  if (!tarefa) return null;

  const restante = Number(tarefa.quantidade_requerida) - qtdSeparada;
  const temLote = ["LOTE", "VALIDADE", "LOTE_SERIE"].includes(tarefa.tipo_controle);
  const backPath = temLote ? "/coletor/separacao/lote" : "/coletor/separacao/endereco";

  const fmtDate = (iso: string | null | undefined) => {
    if (!iso || iso === "1900-01-01") return "—";
    return formatDate(iso.length === 10 ? iso + "T00:00:00" : iso);
  };

  return (
    <ColetorLayout title={`Separação #${numeroOnda}`} onNavigate={onNavigate} showBack backPath={backPath}>
      <div className="flex-1 min-h-0 overflow-y-auto flex flex-col gap-3">
        <TarjaPendenciaPicking situacao={situacaoTarefa(tarefa)} saldoPulmao={Number(tarefa.saldo_pulmao || 0)} abastecimentoPendente={tarefa.abastecimento_pendente} />
        {/* Product info */}
        <div className="bg-[hsl(222,40%,12%)] rounded-2xl border border-[hsl(222,35%,22%)] p-4 space-y-2">
          <div className="flex items-center justify-between mb-1">
            <div className="flex items-center gap-2">
              <Package size={18} className="text-[hsl(217,91%,60%)]" />
              <span className="text-sm font-bold text-white">Produto</span>
            </div>
            <button
              onClick={() => onNavigate("/coletor/separacao/ocorrencias")}
              className="w-8 h-8 rounded-lg bg-[#F59E0B] flex items-center justify-center"
            >
              <AlertTriangle size={16} className="text-white" />
            </button>
          </div>
          <div className="text-xs text-[hsl(213,31%,55%)]">SKU: <span className="font-bold text-[hsl(213,31%,91%)]">{tarefa.sku || "—"}</span></div>
          <div className="text-xs text-[hsl(213,31%,55%)]">Referência: <span className="font-bold text-[hsl(213,31%,91%)]">{referencia || tarefa.referencia || "—"}</span></div>
          <div className="text-xs text-[hsl(213,31%,55%)]">Descrição: <span className="font-bold text-[hsl(213,31%,91%)]">{tarefa.produto || "—"}</span></div>
          {tarefa.fator_caixa && <div className="text-xs text-[hsl(213,31%,55%)]">Fator Caixa: <span className="font-bold text-[hsl(213,31%,91%)]">{tarefa.fator_caixa}</span></div>}

          {temLote && (
            <div className="mt-2 pt-2 border-t border-[hsl(222,35%,22%)] space-y-1">
              <div className="text-xs text-[hsl(213,31%,55%)]">Lote: <span className="font-bold text-[hsl(213,31%,91%)]">{loteSel?.lote || tarefa.lote || "—"}</span></div>
              <div className="text-xs text-[hsl(213,31%,55%)]">Validade: <span className="font-bold text-[hsl(213,31%,91%)]">{fmtDate(loteSel?.validade ?? tarefa.validade)}</span></div>
              <div className="text-xs text-[hsl(213,31%,55%)]">Fabricação: <span className="font-bold text-[hsl(213,31%,91%)]">{fmtDate(loteSel?.fabricacao ?? tarefa.fabricacao)}</span></div>
              {loteSel && <div className="text-xs text-[hsl(213,31%,55%)]">Saldo do Lote: <span className="font-bold text-[hsl(142,71%,45%)]">{loteSel.saldo_disponivel}</span></div>}
            </div>
          )}
        </div>


        {/* Quantities */}
        <div className="grid grid-cols-3 gap-2">
          <div className="bg-[hsl(222,40%,12%)] rounded-xl border border-[hsl(222,35%,22%)] p-3 text-center">
            <p className="text-[10px] uppercase text-[hsl(213,31%,45%)]">Requerida</p>
            <p className="text-lg font-bold text-white">{tarefa.quantidade_requerida}</p>
          </div>
          <div className="bg-[hsl(222,40%,12%)] rounded-xl border border-[hsl(222,35%,22%)] p-3 text-center">
            <p className="text-[10px] uppercase text-[hsl(213,31%,45%)]">Separada</p>
            <p className="text-lg font-bold text-[hsl(142,71%,45%)]">{qtdSeparada}</p>
          </div>
          <div className="bg-[hsl(222,40%,12%)] rounded-xl border border-[hsl(222,35%,22%)] p-3 text-center">
            <p className="text-[10px] uppercase text-[hsl(213,31%,45%)]">Restante</p>
            <p className="text-lg font-bold text-[hsl(0,84%,60%)]">{restante > 0 ? restante : 0}</p>
          </div>
        </div>

        {/* EAN Scan */}
        {situacaoTarefa(tarefa) === "OK" ? <ScanField label="Escanear EAN do Produto" lastScanned={eanScanned} onScan={handleScanEan} placeholder="Escaneie o código de barras" /> : <ActionButton onClick={() => onNavigate("/coletor/separacao/endereco")}>Voltar para atualizar tarefa</ActionButton>}

        {/* Embalagem info stat - always visible after scan */}
        {embalagemInfo && (
          <div className="bg-[hsl(222,40%,12%)] rounded-xl border border-[hsl(222,35%,22%)] px-3 py-2 flex items-center gap-4">
            <BoxIcon size={16} className="text-[hsl(217,91%,60%)] shrink-0" />
            <div className="flex items-center gap-4 flex-1 text-xs overflow-hidden">
              
              <span className="text-[hsl(213,31%,55%)]">Fator: <span className="font-bold text-[hsl(217,91%,60%)]">{embalagemInfo.fator}</span></span>
              <span className="text-[hsl(213,31%,55%)] truncate">Emb: <span className="font-bold text-[hsl(213,31%,91%)]">{embalagemInfo.embalagem}</span></span>
            </div>
          </div>
        )}

        {/* Quantity input */}
        <div className="bg-[hsl(222,40%,12%)] rounded-2xl border border-[hsl(222,35%,22%)] p-4">
          <label className="text-xs text-[hsl(213,31%,55%)] block mb-2">Quantidade Coletada</label>
          <input
            type="number"
            disabled={situacaoTarefa(tarefa) !== "OK"}
            value={quantidade}
            onChange={(e) => setQuantidade(e.target.value)}
            placeholder="0"
            className="w-full h-12 rounded-xl bg-[hsl(222,35%,8%)] border border-[hsl(222,35%,22%)] text-center text-xl font-bold text-white outline-none focus:border-[hsl(217,91%,50%)]"
          />
        </div>
      </div>

      {/* Sticky confirm button */}
      <div className="shrink-0 space-y-2">
        <ActionButton
          onClick={handleConfirmar}
          disabled={!quantidade || confirming || !eanConfirmado || situacaoTarefa(tarefa) !== "OK"}
          loading={confirming}
          variant="success"
        >
          Confirmar Quantidade
        </ActionButton>
      </div>



      <VolumesExpedicaoDialog
        open={showVolumeDialog}
        etapa="Separação"
        saving={volumeSaving}
        quantidade={volumeQtd}
        onQuantidadeChange={setVolumeQtd}
        pedidos={pedidosVolume}
        onConfirmarUnico={() => void handleSalvarVolumes()}
        onConfirmarPorPedido={(itens) => void handleSalvarVolumes(itens)}
      />

      <ResultDialog {...result.dialogProps} />

    </ColetorLayout>
  );
}
