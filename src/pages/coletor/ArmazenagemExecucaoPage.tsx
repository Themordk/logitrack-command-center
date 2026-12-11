import { useEffect, useState } from "react";
import { supabase } from "@/integrations/supabase/client";
import { ColetorLayout } from "@/components/coletor/ColetorLayout";
import { ScanField } from "@/components/coletor/ScanField";
import { ActionButton } from "@/components/coletor/ActionButton";
import { StatusOverlay, OverlayType } from "@/components/coletor/StatusOverlay";
import { Minus, Plus } from "lucide-react";
import { iniciarTarefas, markTarefaIniciadaByTarefa } from "@/lib/lmsTimestamp";
import type { OcorrenciaContexto } from "@/components/ocorrencia/RegistrarOcorrenciaModal";
import { EtapaIndicador } from "@/components/coletor/EtapaIndicador";
import { ProdutoHeader } from "@/components/coletor/ProdutoHeader";
import { StickyFooter } from "@/components/coletor/StickyFooter";
import { toast } from "sonner";
import { useOfflineAction } from "@/hooks/useOfflineAction";
import { getEnderecoFromCache, saveEnderecoToCache } from "@/lib/offlineEnderecoCache";
import { ResultDialog } from "@/components/feedback/ResultDialog";
import { useResultDialog } from "@/hooks/useResultDialog";
import { useOcorrenciaColetorContext } from "@/contexts/OcorrenciaColetorContext";
import { CancelamentoOverlay } from "@/components/coletor/CancelamentoOverlay";
import { useCancelamentoListener, documentoEntradaCancelado } from "@/hooks/useCancelamentoListener";
import { lerOrigemArmazenagem, rotaListaItens } from "@/lib/armazenagemOrigem";
import { finalizarArmazenagemCancelamento, CHAVE_PERMITE_OUTRO_PICKING, lerPulmaoHabilitado, tiposPickingDisponiveis, validarMinMaxPicking, ROTULO_TIPO_PICKING, type TipoPicking } from "@/lib/armazenagemService";
import type { PickingNaoCadastradoDados } from "@/types/armazenagem";
import { useFeedback } from "@/hooks/useFeedback";
import { Button } from "@/components/ui/button";
import { StatusPill } from "@/components/ds";

interface Props { onNavigate: (path: string) => void; }

export function ArmazenagemExecucaoPage({ onNavigate }: Props) {
  const { setFabVisivel } = useOcorrenciaColetorContext();
  useEffect(() => {
    setFabVisivel(false);
  }, [setFabVisivel]);

  const origem = lerOrigemArmazenagem();
  const cancelamentoOrigem = origem === "CANCELAMENTO";
  const origemCancelamentoId = sessionStorage.getItem("coletor_armazenagem_canc_origem_id") || "";
  const tenantId = localStorage.getItem("core_tenant_id");
  const usuarioId = localStorage.getItem("core_usuario_id");
  const tarefaId = sessionStorage.getItem("coletor_armazenagem_tarefa_id") || "";
  const produtoId = sessionStorage.getItem("coletor_armazenagem_produto_id") || "";
  const produtoDesc = sessionStorage.getItem("coletor_armazenagem_produto_desc") || "";
  const produtoSku = sessionStorage.getItem("coletor_armazenagem_produto_sku") || "";
  const qtdRestante = Number(sessionStorage.getItem("coletor_armazenagem_qtd_restante") || "0");
  const variosPickings = sessionStorage.getItem("coletor_armazenagem_varios_pickings") === "S";
  // Vários pickings (decidido por rpc_coletor_armazenagem_destino): aceita outro endereço de picking
  const permiteOutroPicking = sessionStorage.getItem(CHAVE_PERMITE_OUTRO_PICKING) === "S";
  const pulmaoHabilitado = lerPulmaoHabilitado(localStorage.getItem("core_armazem_id"));
  const huCodigo = sessionStorage.getItem("coletor_armazenagem_hu_codigo") || "";
  const destinoTipo = sessionStorage.getItem("coletor_armazenagem_destino_tipo") === "PICKING" ? "PICKING" : "PULMAO";
  const pulmaoIndicado = destinoTipo === "PULMAO" ? sessionStorage.getItem("coletor_armazenagem_pulmao_indicado") || "" : "";
  const destinoEndId = sessionStorage.getItem("coletor_armazenagem_destino_endereco_id") || "";
  const destinoEndDesc = sessionStorage.getItem("coletor_armazenagem_destino_endereco_desc") || "";
  const qtdSugerida = Number(sessionStorage.getItem("coletor_armazenagem_qtd_sugerida") || qtdRestante || 0);
  const recDestino = sessionStorage.getItem("coletor_armazenagem_recomendacao_destino") || "";
  const recEndId = sessionStorage.getItem("coletor_armazenagem_recomendacao_endereco_id") || "";
  const { execute: executeOffline, isOnline } = useOfflineAction();
  const result = useResultDialog({ coletorMode: true });

  const [movimentoEntradaId, setMovimentoEntradaId] = useState<string | null>(null);
  const [documentoEntradaId, setDocumentoEntradaId] = useState<string | null>(null);
  const [docCanceladoInline, setDocCanceladoInline] = useState(false);
  const { cancelamento } = useCancelamentoListener(cancelamentoOrigem ? null : documentoEntradaId, tenantId);
  const { error: feedbackError, success: feedbackSuccess } = useFeedback();

  // LMS (Fase 2): a tarefa abre depois do bipe do produto/item na origem (doca ou endereço
  // de cancelamento); o deslocamento até o destino faz parte da execução (putaway).
  useEffect(() => {
    if (tarefaId) void iniciarTarefas([tarefaId], "BIPE_ORIGEM", usuarioId);
  }, [tarefaId]);

  // Resolve o documento de entrada vinculado ao movimento da tarefa
  useEffect(() => {
    if (cancelamentoOrigem || !movimentoEntradaId || !tenantId || !isOnline) return;
    let ativo = true;
    (async () => {
      try {
        const { data } = await (supabase as any)
          .from("movimento_entrada_documento")
          .select("documento_entrada_id")
          .eq("movimento_entrada_id", movimentoEntradaId)
          .eq("tenant_id", tenantId)
          .limit(1)
          .maybeSingle();
        if (ativo && data?.documento_entrada_id) setDocumentoEntradaId(data.documento_entrada_id);
      } catch {
        // ignora — verificação pré-ação cobre o fallback
      }
    })();
    return () => { ativo = false; };
  }, [movimentoEntradaId, tenantId, isOnline, cancelamentoOrigem]);



  const [quantidade, setQuantidade] = useState("");
  const [enderecoScan, setEnderecoScan] = useState("");
  const [enderecoId, setEnderecoId] = useState<string | null>(null);
  const [enderecoDesc, setEnderecoDesc] = useState("");
  const [enderecoTipo, setEnderecoTipo] = useState<string>("");
  const [saving, setSaving] = useState(false);
  const [overlay, setOverlay] = useState<OverlayType>(null);
  const [overlayMsg, setOverlayMsg] = useState("");
  const [showCapModal, setShowCapModal] = useState(false);
  const [capInfo, setCapInfo] = useState<{ maximo: number; saldoAtual: number; cabeMais: number; pickingNovo?: boolean } | null>(null);
  const [showPickingModal, setShowPickingModal] = useState(false);
  const [pickingTipo, setPickingTipo] = useState<TipoPicking>("FRACIONADO");
  // Dados do PICKING_NAO_CADASTRADO (picking novo ou adicional, tipos aceitos, pickings que o produto já tem)
  const [pickingNovo, setPickingNovo] = useState<PickingNaoCadastradoDados | null>(null);
  // Picking novo informado e recusado por capacidade: reenviado ao armazenar a parte que cabe
  const [pickingPendente, setPickingPendente] = useState<{ enderecoId: string; params: { p_picking_tipo: string; p_picking_est_minimo: number; p_picking_est_maximo: number } } | null>(null);
  const [pickingEstMinimo, setPickingEstMinimo] = useState("");
  const [pickingEstMaximo, setPickingEstMaximo] = useState("");
  // Erro do painel do picking novo (mín./máx. ou recusa do banco), mostrado embaixo dos campos
  const [pickingErro, setPickingErro] = useState("");
  // Depois de gravar: o overlay some e a tela vai para Concluído
  const [irParaConcluido, setIrParaConcluido] = useState(false);

  // Contexto rico para o ícone de ocorrência do ProdutoHeader
  const ocorrenciaCtx: OcorrenciaContexto = {
    etapa: "ARMAZENAGEM",
    produto_id: produtoId || undefined,
    produto_descricao: produtoDesc || undefined,
    tarefa_id: tarefaId || undefined,
    endereco_id: enderecoId || undefined,
    endereco_descricao: enderecoDesc || undefined,
    documento_origem_id: movimentoEntradaId || undefined,
    tipo_documento_origem: "MOVIMENTO_ENTRADA",
    quantidade_esperada: Number(qtdRestante || 0),
  };


  const handleArmazenarParcial = () => {
    if (!capInfo) return;
    const fatorRaw = sessionStorage.getItem("coletor_armazenagem_fator");
    const fator = fatorRaw ? Number(fatorRaw) : 1;
    const qtdEmbalagem = fator > 1 ? Math.floor(capInfo.cabeMais / fator) : capInfo.cabeMais;
    setQuantidade(String(qtdEmbalagem));
    setShowCapModal(false);
    setCapInfo(null);
  };

  const handleAlterarEndereco = () => {
    setPickingPendente(null);
    setEnderecoId(null);
    setEnderecoDesc("");
    setEnderecoScan("");
    setShowCapModal(false);
    setCapInfo(null);
  };

  // Fetch movimento_entrada_id from tarefa
  useEffect(() => {
    if (cancelamentoOrigem) return;
    // Fallback offline: usa o movimento do sessionStorage
    const movIdFromSession = sessionStorage.getItem("coletor_armazenagem_movimento_id");
    if (movIdFromSession) setMovimentoEntradaId(movIdFromSession);

    if (!tarefaId || !tenantId || !isOnline) return;
    (async () => {
      try {
        const { data, error } = await (supabase as any)
          .from("tarefa")
          .select("id_documento_origem")
          .eq("id", tarefaId)
          .single();
        if (error) throw error;
        if (data?.id_documento_origem) {
          const { data: meiData, error: meiErr } = await (supabase as any)
            .from("movimento_entrada_item")
            .select("movimento_entrada_id")
            .eq("id", data.id_documento_origem)
            .single();
          if (meiErr) throw meiErr;
          setMovimentoEntradaId(meiData?.movimento_entrada_id || null);
        }
      } catch (err: any) {
        console.error("Erro ao buscar movimento_entrada_id:", err);
      }
    })();
  }, [tarefaId, tenantId, isOnline, cancelamentoOrigem]);


  const handleScanEndereco = async (code: string) => {
    // Verificação pré-ação (fallback caso o Realtime falhe)
    if (!cancelamentoOrigem && isOnline && documentoEntradaId) {
      const cancelado = await documentoEntradaCancelado(documentoEntradaId, tenantId);
      if (cancelado) {
        setDocCanceladoInline(true);
        feedbackError();
        toast.error("Este documento foi cancelado. Não armazene este item.");
        return;
      }
    }
    setEnderecoScan(code);
    setPickingPendente(null);
    setEnderecoId(null);
    setEnderecoDesc("");
    setEnderecoTipo("");

    // LMS: mark task as started on first address scan
    markTarefaIniciadaByTarefa(tarefaId, usuarioId, "BIPE_ORIGEM");
    try {
      let endData: { id: string; descricao: string; situacao: string; tipo_endereco: string } | null = null;

      if (!isOnline) {
        const cached = await getEnderecoFromCache(Number(code));
        if (!cached) {
          result.showWarning("Endereço não encontrado no cache", {
            instruction: "Escaneie este endereço quando estiver conectado à rede.",
          });
          return;
        }
        endData = cached;
      } else {
        const { data, error } = await (supabase as any)
          .from("endereco")
          .select("id, descricao, situacao, tipo_endereco")
          .eq("codigo_endereco", Number(code))
          .eq("tenant_id", tenantId)
          .limit(1);
        if (error) throw error;
        if (!data || data.length === 0) {
          result.showWarning("Endereço não encontrado");
          return;
        }
        endData = {
          id: data[0].id,
          descricao: data[0].descricao,
          situacao: data[0].situacao,
          tipo_endereco: data[0].tipo_endereco || "",
        };
        await saveEnderecoToCache({ ...endData, codigo_endereco: Number(code) }).catch(() => {});
      }

      if (cancelamentoOrigem && endData.id === origemCancelamentoId) {
        result.showWarning("O destino não pode ser o endereço de cancelamento", { instruction: "Escaneie um endereço de picking ou pulmão." });
        return;
      }
      if (!["LIVRE", "OCUPADO"].includes(endData.situacao)) {
        result.showWarning("Endereço bloqueado", {
          details: `Endereço ${endData.descricao} está ${endData.situacao}.`,
          instruction: "Movimentações não são permitidas neste endereço. Procure a supervisão.",
        });
        return;
      }
      setEnderecoId(endData.id);
      setEnderecoDesc(endData.descricao);
      setEnderecoTipo(endData.tipo_endereco || "");
      setOverlay("success");
      setOverlayMsg(`Endereço: ${endData.descricao}`);
    } catch (err: any) {
      result.showError(err, { context: "armazenagem-execucao-endereco" });
    }
  };

  const executarArmazenagem = async (pickingParams?: {
    p_picking_tipo: string;
    p_picking_est_minimo: number;
    p_picking_est_maximo: number;
  }) => {
    if (cancelamentoOrigem && !navigator.onLine) {
      result.showWarning("Sem conexão", { instruction: "A armazenagem de cancelamentos exige conexão. Aguarde o sinal voltar." });
      return;
    }
    if (cancelamentoOrigem && enderecoId === origemCancelamentoId) {
      result.showWarning("O destino não pode ser o endereço de cancelamento", { instruction: "Escaneie um endereço de picking ou pulmão." });
      return;
    }
    const lote = sessionStorage.getItem("coletor_armazenagem_lote") || "";
    const validadeRaw = sessionStorage.getItem("coletor_armazenagem_validade");
    const fabricacaoRaw = sessionStorage.getItem("coletor_armazenagem_fabricacao");
    const huId = sessionStorage.getItem("coletor_armazenagem_hu") || "00000000-0000-0000-0000-000000000000";
    const armazemId = localStorage.getItem("core_armazem_id");

    // Multiply quantity by embalagem fator (antes da validação, para ambas RPCs usarem o mesmo valor)
    const fatorRaw = sessionStorage.getItem("coletor_armazenagem_fator");
    const fator = fatorRaw ? Number(fatorRaw) : 1;
    const qtdFinal = Number(quantidade) * fator;

    // Validar endereço com as regras de armazenagem (somente PICKING) — pula quando offline
    if (enderecoTipo === "PICKING" && isOnline) {
      const { data: validacao, error: valErr } = await (supabase as any).rpc("rpc_validar_endereco_picking", {
        p_tenant_id: tenantId,
        p_armazem_id: armazemId,
        p_produto_id: produtoId,
        p_endereco_id: enderecoId,
        p_lote: lote || null,
        p_validade: validadeRaw && validadeRaw !== "1900-01-01" ? validadeRaw : null,
        p_quantidade: qtdFinal,
      });
      if (valErr) throw valErr;
      if (validacao && !validacao.valido) {
        setSaving(false);
        result.showWarning("Endereço não permitido", {
          details: validacao.erros?.join("\n") || "Endereço não permitido pelas regras de armazenagem.",
        });
        return;
      }
    } else if (enderecoTipo === "PICKING" && !isOnline) {
      toast.info("Sem conexão: a validação do endereço de picking será feita na sincronização.");
    }

    const offlineResult = cancelamentoOrigem
      ? { success: true, offline: false, data: await finalizarArmazenagemCancelamento({
          p_tenant_id: tenantId, p_tarefa_id: tarefaId, p_usuario: usuarioId,
          p_quantidade: qtdFinal, p_endereco_destino_id: enderecoId, ...(pickingParams || {}),
        }) }
      : await executeOffline("finalizar_armazenagem", {
      p_tenant_id: tenantId,
      p_tarefa_id: tarefaId,
      p_movimento_entrada_id: movimentoEntradaId,
      p_usuario: usuarioId,
      p_quantidade: qtdFinal,
      p_endereco_destino_id: enderecoId,
      p_lote: lote,
      p_validade: validadeRaw || "1900-01-01",
      p_fabricacao: fabricacaoRaw || "1900-01-01",
      p_hu: huId,
      ...(pickingParams || {}),
    });

    if (!offlineResult.success) throw offlineResult.data;

    // Offline: ação enfileirada, sucesso imediato
    if (offlineResult.offline) {
      toast.info("Armazenagem salva no aparelho. Será enviada quando a conexão voltar.");
      concluir("Armazenagem salva");
      return;
    }

    // ====================================================
    // NOVO: Tratar resposta JSON estruturada
    // ====================================================
    const response = offlineResult.data;

    // --- ERRO DE NEGÓCIO ---
    if (response && response.sucesso === false) {
      const codigo = response.codigo as string;
      const dados = response.dados || {};

      if (cancelamentoOrigem && (codigo === "SALDO_INSUFICIENTE" || codigo === "TAREFA_CANCELADA")) {
        const restante = Number(dados.restante ?? 0);
        const voltar = () => {
          sessionStorage.setItem("coletor_armazenagem_canc_refetch", "S");
          onNavigate(rotaListaItens(origem));
        };
        sessionStorage.setItem("coletor_armazenagem_canc_refetch", "S");
        if (codigo === "SALDO_INSUFICIENTE" && restante > 0) {
          setQuantidade(String(restante / fator));
          sessionStorage.setItem("coletor_armazenagem_qtd_restante", String(restante));
          result.showWarning("Saldo mudou no endereço de cancelamento", { details: `Disponível agora: ${restante.toLocaleString("pt-BR")} UN`, instruction: "Confira a quantidade e confirme novamente." });
        } else {
          result.showWarning(codigo === "TAREFA_CANCELADA" ? "Item já retirado do endereço" : "Saldo mudou no endereço de cancelamento", { instruction: "A separação usou este saldo. Selecione o próximo item.", onClose: voltar });
        }
        return;
      }
      // Caso especial: Picking não cadastrado → abrir modal
      if (codigo === "PICKING_NAO_CADASTRADO") {
        const dadosPicking = dados as PickingNaoCadastradoDados;
        setPickingNovo(dadosPicking);
        setPickingTipo(tiposPickingDisponiveis(dadosPicking.tipos_disponiveis)[0] ?? "FRACIONADO");
        setPickingEstMinimo("");
        setPickingEstMaximo("");
        setPickingErro("");
        setShowPickingModal(true);
        return;
      }

      // Tipo ou mínimo/máximo recusados pelo banco: volta ao cadastro do picking com a mensagem
      if (codigo === "PICKING_TIPO_JA_MAPEADO" || codigo === "PICKING_PARAMETROS_INVALIDOS") {
        if (codigo === "PICKING_TIPO_JA_MAPEADO" && Array.isArray(dados.tipos_disponiveis)) {
          setPickingNovo((atual) => ({ ...(atual ?? {}), tipos_disponiveis: dados.tipos_disponiveis }));
          setPickingTipo(tiposPickingDisponiveis(dados.tipos_disponiveis)[0] ?? "FRACIONADO");
        }
        setPickingErro(response.mensagem || "Confira o tipo, o mínimo e o máximo do picking.");
        setShowPickingModal(true);
        return;
      }

      // Caso especial: Capacidade excedida → abrir modal de capacidade
      if (codigo === "CAPACIDADE_EXCEDIDA") {
        const capDados = {
          maximo: Number(dados.maximo) || 0,
          saldoAtual: Number(dados.saldo_atual) || 0,
          cabeMais: Number(dados.cabe_mais) || 0,
          pickingNovo: !!dados.picking_novo,
        };
        // Picking novo recusado por capacidade (nada foi cadastrado): guarda tipo/mín./máx. para reenviar
        setPickingPendente(capDados.pickingNovo && pickingParams && enderecoId ? { enderecoId, params: pickingParams } : null);
        if (capDados.cabeMais > 0) {
          setCapInfo(capDados);
          setShowCapModal(true);
        } else {
          result.showWarning("Picking cheio", {
            instruction: permiteOutroPicking ? "Bipe outro endereço de picking." : "Armazene em um endereço de pulmão.",
          });
        }
        return;
      }

      // Caso especial: Picking já cadastrado em outro endereço → mostrar endereço correto
      if (codigo === "PICKING_ENDERECO_DIVERGENTE") {
        result.showWarning("Picking em outro endereço", {
          details: `Este produto já possui picking cadastrado no endereço ${dados.endereco_picking_cadastrado}.`,
          instruction: "Armazene no endereço de picking correto ou utilize um endereço de pulmão.",
        });
        return;
      }

      // Caso especial: Quantidade excedida → mostrar restante
      if (codigo === "QUANTIDADE_EXCEDIDA") {
        result.showWarning("A quantidade passa do permitido", {
          details: `Restante permitido: ${Number(dados.restante ?? 0).toLocaleString("pt-BR")} un.`,
          instruction: "Ajuste a quantidade e confirme de novo.",
        });
        return;
      }

      // Demais códigos: título e instrução vêm do errorMapper; a mensagem do banco vira o detalhe
      result.showError({ codigo, mensagem: response.mensagem || "Não foi possível registrar a armazenagem." }, { context: "armazenagem-execucao" });
      return;
    }

    // --- SUCESSO ---
    // Log da sugestão (não crítico)
    try {
      const empresaIdLog = localStorage.getItem("core_empresa_id");
      await (supabase as any).from("log_sugestao_armazenagem").insert({
        tenant_id: tenantId,
        empresa_id: empresaIdLog,
        armazem_id: armazemId,
        produto_id: produtoId,
        endereco_sugerido_id: recEndId || destinoEndId || enderecoId,
        endereco_escolhido_id: enderecoId,
        score: 0,
        tipo_sugestao: "RECOMENDACAO_DESTINO",
        motivo_sugestao: recDestino || null,
        aceita: recEndId ? enderecoId === recEndId : null,
        lote: lote || null,
        quantidade: Number(quantidade),
        usuario_id: usuarioId,
      });
    } catch (logErr) {
      console.error("Log de sugestão falhou (não crítico):", logErr);
    }

    // Mensagem de sucesso diferenciada quando picking foi registrado inline
    const msgSucesso = cancelamentoOrigem
      ? (response?.picking_registrado ? "Picking cadastrado e item devolvido ao estoque" : "Item devolvido ao estoque")
      : response?.picking_registrado
      ? "Picking cadastrado e armazenagem registrada"
      : "Armazenagem registrada";
    concluir(msgSucesso);
  };

  /** Fim da armazenagem: overlay + som + vibração e direto para a tela de concluído (sem diálogo a mais). */
  const concluir = (mensagem: string) => {
    feedbackSuccess();
    setOverlayMsg(mensagem);
    setOverlay("success");
    setIrParaConcluido(true);
  };

  const handleConfirm = async () => {
    if (saving || !tarefaId || !tenantId || !usuarioId || !enderecoId || !quantidade || (!cancelamentoOrigem && !movimentoEntradaId)) return;

    // Verificação pré-ação (fallback caso o Realtime falhe)
    if (!cancelamentoOrigem && isOnline && documentoEntradaId) {
      const cancelado = await documentoEntradaCancelado(documentoEntradaId, tenantId);
      if (cancelado) {
        setDocCanceladoInline(true);
        feedbackError();
        toast.error("Este documento foi cancelado. Não armazene este item.");
        return;
      }
    }

    setSaving(true);
    try {
      await executarArmazenagem(pickingPendente && pickingPendente.enderecoId === enderecoId ? pickingPendente.params : undefined);
    } catch (err: any) {
      // Apenas exceções de infraestrutura (assert_tenant_match, rede, etc.)
      const msg = err.message || "Erro inesperado ao registrar armazenagem";
      result.showError(new Error(msg), { context: "armazenagem-execucao" });
    } finally {
      setSaving(false);
    }
  };

  const handleConfirmComPicking = async () => {
    const erroMinMax = validarMinMaxPicking(pickingEstMinimo, pickingEstMaximo);
    if (erroMinMax) {
      setPickingErro(erroMinMax);
      return;
    }
    setPickingErro("");
    setShowPickingModal(false);
    setSaving(true);
    try {
      await executarArmazenagem({
        p_picking_tipo: pickingTipo,
        p_picking_est_minimo: Number(pickingEstMinimo),
        p_picking_est_maximo: Number(pickingEstMaximo),
      });
    } catch (err: any) {
      const msg = err.message || "Erro ao registrar armazenagem";
      result.showError(new Error(msg), { context: "armazenagem-execucao" });
    } finally {
      setSaving(false);
    }
  };

  const fatorCampo = Number(sessionStorage.getItem("coletor_armazenagem_fator") || "1") || 1;
  const qtdTudo = Math.floor(qtdSugerida / fatorCampo);
  const qtdNum = Number(quantidade) || 0;
  const n = (v: number) => Number(v || 0).toLocaleString("pt-BR");

  let avisoTipo = "";
  let infoDestino = "";
  if (enderecoId) {
    if (destinoTipo === "PICKING" && enderecoTipo !== "PICKING") avisoTipo = "Você escolheu picking, mas leu um endereço de pulmão.";
    else if (destinoTipo === "PULMAO" && enderecoTipo === "PICKING") avisoTipo = "Você escolheu pulmão, mas leu um endereço de picking.";
    else if (destinoTipo === "PICKING" && permiteOutroPicking && enderecoId !== destinoEndId) infoDestino = "Outro endereço de picking deste produto. Se ele ainda não for picking do produto, você informa o mínimo e o máximo ao confirmar.";
    else if (destinoTipo === "PICKING" && destinoEndId && enderecoId !== destinoEndId) avisoTipo = "Endereço diferente do picking escolhido.";
  }
  const pickingsExistentes = (pickingNovo?.pickings_existentes ?? []).map((p) => p.endereco).join(", ");
  const tiposPicking = tiposPickingDisponiveis(pickingNovo?.tipos_disponiveis);
  const rotuloTipo = destinoTipo === "PICKING" ? "Picking" : "Pulmão";
  const semSetas = "[appearance:textfield] [&::-webkit-inner-spin-button]:appearance-none [&::-webkit-outer-spin-button]:appearance-none";
  const campo = (erro: boolean) => `h-12 w-full rounded-md border bg-background px-3 text-body text-foreground outline-none tabular-nums focus:ring-2 focus:ring-ring ${semSetas} ${erro ? "border-2 border-danger" : "border-input"}`;
  const botaoQtd = "h-[72px] w-16 shrink-0 hover:bg-card hover:text-foreground";

  return (
    <ColetorLayout title={cancelamentoOrigem ? "Armazenar cancelamento" : "Armazenar"} onNavigate={onNavigate} showBack backPath={cancelamentoOrigem ? rotaListaItens(origem) : "/coletor/armazenagem/iniciar"}>
      <StatusOverlay
        type={overlay}
        message={overlayMsg}
        onDone={() => { setOverlay(null); if (irParaConcluido) onNavigate("/coletor/armazenagem/concluido"); }}
        duration={irParaConcluido ? 1100 : 800}
      />
      <ResultDialog {...result.dialogProps} />
      <EtapaIndicador etapa={3} />

      {cancelamento && (
        <CancelamentoOverlay
          titulo="Não armazene"
          mensagem="O documento deste item foi cancelado. Retorne o item ao box de recebimento."
          detalhes={{
            numeroNota: cancelamento.numeroNota,
            motivo: cancelamento.motivo,
            origem: cancelamento.origem,
          }}
          redirectPath="/coletor/armazenagem"
          onNavigate={onNavigate}
        />
      )}

      {docCanceladoInline && !cancelamento && (
        <section role="alert" className="flex flex-col gap-2 rounded-lg border border-danger/40 bg-danger/10 p-4">
          <span className="self-start"><StatusPill tone="danger">Documento cancelado</StatusPill></span>
          <p className="text-body text-foreground">O documento deste item foi cancelado. Não armazene: volte o item ao box de recebimento.</p>
          <ActionButton variant="secondary" onClick={() => onNavigate("/coletor/armazenagem")}>Voltar à armazenagem</ActionButton>
        </section>
      )}

      <div className="flex flex-col gap-3">
        <ProdutoHeader
          sku={produtoSku}
          descricao={produtoDesc}
          restante={qtdRestante}
          fatorCaixa={fatorCampo}
          linhas={1}
          onOcorrencia={ocorrenciaCtx}
        >
          {(huCodigo || variosPickings) && (
            <span className="mt-1 flex flex-wrap items-center gap-2">
              {huCodigo && <span className="text-body text-muted-foreground">HU <span className="font-mono text-foreground">{huCodigo}</span></span>}
              {variosPickings && <StatusPill tone="neutral">Produto com vários pickings</StatusPill>}
            </span>
          )}
        </ProdutoHeader>

        {/* Destino: escolhido na etapa anterior; depois da leitura, o endereço lido */}
        <section aria-label="Destino" className="flex flex-col gap-1 rounded-lg border-2 border-primary bg-card p-4">
          <span className="flex items-center gap-2">
            <span className="text-body text-muted-foreground">{enderecoId ? "Destino" : "Leve para"}</span>
            <StatusPill tone="neutral" dot={false}>{rotuloTipo}</StatusPill>
          </span>
          {enderecoId ? (
            <span className="break-all font-mono text-heading text-foreground">{enderecoDesc}</span>
          ) : destinoTipo === "PICKING" ? (
            destinoEndDesc
              ? <span className="break-all font-mono text-heading text-foreground">{destinoEndDesc}</span>
              : <span className="text-heading-sm text-foreground">Bipe o endereço de picking</span>
          ) : pulmaoIndicado ? (
            <>
              <span className="break-all font-mono text-heading text-foreground">{pulmaoIndicado}</span>
              <span className="text-body text-muted-foreground">Pulmão indicado. Pode ler outro pulmão.</span>
            </>
          ) : (
            <span className="text-heading-sm text-foreground">Bipe um endereço de pulmão</span>
          )}
          {infoDestino && <span className="text-body text-muted-foreground">{infoDestino}</span>}
        </section>

        {avisoTipo && (
          <section className="flex flex-col gap-1 rounded-lg border border-warning/40 bg-warning/10 p-4">
            <span className="self-start"><StatusPill tone="warning">Diferente do escolhido</StatusPill></span>
            <p className="text-body text-foreground">{avisoTipo}</p>
          </section>
        )}

        <ScanField
          compact
          confirmado={!!enderecoId}
          label={enderecoId ? "Endereço lido" : "Bipe o endereço destino"}
          lastScanned={enderecoDesc || enderecoScan}
          onScan={handleScanEndereco}
          placeholder="Leia o código do endereço"
        />

        {/* Quantidade */}
        <div className="flex flex-col gap-1.5">
          <label htmlFor="qtd-armazenar" className="text-body font-medium text-foreground">
            {fatorCampo > 1 ? `Quantidade (embalagens com ${n(fatorCampo)})` : "Quantidade"}
          </label>
          <div className="flex items-stretch gap-2">
            <Button type="button" variant="outline" aria-label="Diminuir quantidade" className={botaoQtd}
              onClick={() => setQuantidade(String(Math.max(0, qtdNum - 1)))}>
              <Minus className="h-5 w-5" aria-hidden="true" />
            </Button>
            <input
              id="qtd-armazenar"
              type="number"
              inputMode="numeric"
              value={quantidade}
              onChange={(e) => setQuantidade(e.target.value)}
              placeholder="0"
              className={`h-[72px] min-w-0 flex-1 rounded-lg border-2 border-input bg-card px-2 text-center text-metric text-foreground outline-none tabular-nums transition-colors focus:border-primary ${semSetas}`}
            />
            <Button type="button" variant="outline" aria-label="Aumentar quantidade" className={botaoQtd}
              onClick={() => setQuantidade(String(qtdNum + 1))}>
              <Plus className="h-5 w-5" aria-hidden="true" />
            </Button>
          </div>
          <span className="text-center text-body text-muted-foreground tabular-nums">
            {fatorCampo > 1
              ? (qtdNum > 0 ? `${n(qtdNum)} × ${n(fatorCampo)} = ${n(qtdNum * fatorCampo)} un.` : "embalagens")
              : "un."}
          </span>
          {qtdTudo > 0 && (
            <ActionButton variant="secondary" onClick={() => setQuantidade(String(qtdTudo))}>Tudo ({n(qtdTudo)})</ActionButton>
          )}
        </div>
      </div>

      <StickyFooter>
        <ActionButton
          onClick={handleConfirm}
          disabled={saving || !quantidade || Number(quantidade) <= 0 || !enderecoId || (!cancelamentoOrigem && !movimentoEntradaId)}
          loading={saving}
        >
          Confirmar armazenagem
        </ActionButton>
      </StickyFooter>

      {/* Capacidade do picking (painel preso à base) */}
      {showCapModal && capInfo && (
        <div className="fixed inset-0 z-50 flex flex-col justify-end" role="dialog" aria-modal="true" aria-label="O picking não comporta tudo">
          <div className="absolute inset-0 bg-background/80" onClick={() => { setShowCapModal(false); setCapInfo(null); }} />
          <div className="relative flex max-h-[92vh] w-full flex-col gap-4 overflow-y-auto rounded-t-lg border-t border-border bg-card p-4 shadow-overlay">
            <div className="flex flex-col gap-2">
              <h2 className="text-heading-sm text-foreground">O picking não comporta tudo</h2>
              <span className="self-start"><StatusPill tone="warning">Capacidade excedida</StatusPill></span>
              <p className="text-body text-foreground">
                {capInfo.pickingNovo
                  ? "O máximo informado para o picking novo não comporta a quantidade. Nada foi cadastrado ainda."
                  : "A quantidade passa do máximo do endereço de picking."}
              </p>
            </div>
            <dl className="grid grid-cols-3 gap-2">
              {([["Máximo", capInfo.maximo], ["Saldo atual", capInfo.saldoAtual], ["Cabe mais", capInfo.cabeMais]] as const).map(([rotulo, valor]) => (
                <div key={rotulo} className="flex flex-col items-center rounded-lg border border-border px-2 py-3 text-center">
                  <dt className="text-body text-muted-foreground">{rotulo}</dt>
                  <dd className="text-heading-sm text-foreground tabular-nums">{n(valor)}</dd>
                </div>
              ))}
            </dl>
            <div className="flex flex-col gap-2">
              {capInfo.cabeMais > 0 && (
                <ActionButton onClick={handleArmazenarParcial}>Armazenar {n(capInfo.cabeMais)} un. no picking</ActionButton>
              )}
              {capInfo.pickingNovo && (
                <ActionButton variant="secondary" onClick={() => { setShowCapModal(false); setCapInfo(null); setPickingPendente(null); setPickingErro(""); setShowPickingModal(true); }}>
                  Corrigir mínimo e máximo
                </ActionButton>
              )}
              <ActionButton variant="secondary" onClick={handleAlterarEndereco}>
                {permiteOutroPicking || !pulmaoHabilitado ? "Bipar outro endereço" : "Bipar um pulmão"}
              </ActionButton>
            </div>
          </div>
        </div>
      )}

      {/* Picking novo ou adicional (painel preso à base) */}
      {showPickingModal && (
        <div className="fixed inset-0 z-50 flex flex-col justify-end" role="dialog" aria-modal="true" aria-label={pickingNovo?.adicional ? "Novo picking deste produto" : "Cadastrar picking"}>
          <div className="absolute inset-0 bg-background/80" onClick={() => !saving && setShowPickingModal(false)} />
          <div className="relative flex max-h-[92vh] w-full flex-col gap-4 overflow-y-auto rounded-t-lg border-t border-border bg-card p-4 shadow-overlay">
            <div className="flex flex-col gap-1">
              <h2 className="text-heading-sm text-foreground">{pickingNovo?.adicional ? "Novo picking deste produto" : "Cadastrar picking"}</h2>
              <p className="text-body text-muted-foreground">
                {pickingNovo?.adicional
                  ? <><span className="font-mono text-foreground">{enderecoDesc || "Este endereço"}</span> ainda não é picking deste produto{pickingsExistentes ? <> (já é picking em <span className="font-mono text-foreground">{pickingsExistentes}</span>)</> : null}. Informe o tipo, o mínimo e o máximo.</>
                  : "Este produto ainda não tem picking cadastrado. Informe o tipo, o mínimo e o máximo para continuar."}
              </p>
            </div>

            <fieldset className="flex flex-col gap-1.5">
              <legend className="mb-1.5 text-body font-medium text-foreground">Tipo</legend>
              <div className="grid gap-2" style={{ gridTemplateColumns: `repeat(${Math.max(tiposPicking.length, 1)}, minmax(0, 1fr))` }}>
                {tiposPicking.map((t) => (
                  <Button
                    key={t}
                    type="button"
                    variant="outline"
                    aria-pressed={pickingTipo === t}
                    onClick={() => setPickingTipo(t)}
                    className={`h-12 text-body hover:text-foreground ${pickingTipo === t ? "border-2 border-primary bg-primary/10 font-semibold hover:bg-primary/10" : "bg-card font-normal hover:bg-card"}`}
                  >
                    {ROTULO_TIPO_PICKING[t]}
                  </Button>
                ))}
              </div>
            </fieldset>

            <div className="grid grid-cols-2 gap-3">
              <div className="flex flex-col gap-1.5">
                <label htmlFor="picking-est-minimo" className="text-body font-medium text-foreground">Mínimo</label>
                <input id="picking-est-minimo" type="number" inputMode="numeric" value={pickingEstMinimo} placeholder="0"
                  onChange={(e) => { setPickingEstMinimo(e.target.value); setPickingErro(""); }}
                  aria-invalid={!!pickingErro} className={campo(false)} />
              </div>
              <div className="flex flex-col gap-1.5">
                <label htmlFor="picking-est-maximo" className="text-body font-medium text-foreground">Máximo</label>
                <input id="picking-est-maximo" type="number" inputMode="numeric" value={pickingEstMaximo} placeholder="0"
                  onChange={(e) => { setPickingEstMaximo(e.target.value); setPickingErro(""); }}
                  aria-invalid={!!pickingErro} aria-describedby={pickingErro ? "picking-erro" : undefined}
                  className={campo(!!pickingErro)} />
              </div>
            </div>
            {pickingErro && <p id="picking-erro" role="alert" className="text-body text-danger">{pickingErro}</p>}

            <div className="flex flex-col gap-2">
              <ActionButton onClick={handleConfirmComPicking} loading={saving}>Salvar e armazenar</ActionButton>
              <ActionButton variant="secondary" onClick={() => setShowPickingModal(false)} disabled={saving}>Voltar</ActionButton>
            </div>
          </div>
        </div>
      )}
    </ColetorLayout>
  );
}
