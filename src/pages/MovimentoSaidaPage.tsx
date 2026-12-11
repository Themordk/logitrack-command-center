import { useState, useEffect, useCallback, useMemo, useRef } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import { ChevronLeft, ChevronRight, Filter, Loader2, MoreHorizontal, RefreshCw, Search } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuSeparator, DropdownMenuTrigger } from "@/components/ui/dropdown-menu";
import { EmptyState, PageHeader, StatusPill } from "@/components/ds";
import { CampoDocumento } from "@/components/documentos/documentoCelular";
import { CAMPO_FILTRO } from "@/components/documentos/documentoFormato";
import {
  AlertasMovimento, BarraAcoesMovimento, BarraProgressoMovimento, CartaoMovimento, ChipsFiltro, DetalheMovimentoCelular, ResumoNumeros,
  useScrollDetalhe, useVoltarFechaDetalhe, type AcaoBarraMovimento, type AlertaMovimento,
} from "@/components/movimentos/celular";
import { CarregandoAba, ErroAbaDetalhe as ErroAbaBase } from "@/components/movimentos/EstadosAba";
import { ErpStatusBadge, atendeFiltroErp, OPCOES_FILTRO_ERP, type FiltroErp } from "@/components/movimentos/ErpStatusBadge";
import { RemoverDocumentoMovimentoModal } from "@/components/movimentos/RemoverDocumentoMovimentoModal";
import { ResponsaveisOndaModal } from "@/components/movimentos/ResponsaveisOndaModal";
import { CancelarExcluirPedidosDialog } from "@/components/ondas/CancelarExcluirPedidosDialog";
import {
  ConferenciasOndaAba, InformacoesOndaAba, ItensOndaAba, PainelItemOnda, SeparacoesOndaAba, type DadosOndaInfo,
} from "@/components/ondas/DetalheAbasOnda";
import { ConfirmarAcaoOndaDialog, CorteItemDialog, PrioridadeOndaDialog } from "@/components/ondas/DialogosOnda";
import { LiberarOndaResultadoDialog } from "@/components/ondas/LiberarOndaResultadoDialog";
import { EntregaPedidoBadge } from "@/components/situacao/SituacaoPedidoBadges";
import { usePermissions } from "@/contexts/PermissionsContext";
import { useTenant } from "@/contexts/TenantContext";
import { supabase } from "@/integrations/supabase/client";
import { useCorteAcesso } from "@/hooks/useCorteAcesso";
import { useDebounce } from "@/hooks/useDebounce";
import { useIsMobile } from "@/hooks/use-mobile";
import { useTenantHasErp } from "@/hooks/useTenantHasErp";
import { ACAO, usePodeExecutar, type CodigoAcao } from "@/lib/acoesOperacao";
import { getRouteParam, clearRouteParam } from "@/lib/deepLinkParam";
import { parseError, parseRpcResult } from "@/lib/errorMapper";
import { abastecimentoService, novoIdOperacao } from "@/lib/abastecimentoService";
import type { AvisoLiberacao } from "@/lib/pendenciasPicking.types";
import { ENTREGAS_ORDEM, VISUAL_ENTREGA, textoResumoEntregaOnda } from "@/lib/situacaoPedido";
import { cn } from "@/lib/utils";
import { formatDateTime } from "@/utils/dateTime";
import {
  DETALHE_ONDA_ABAS_STALE_MS,
  DETALHE_ONDA_ITENS_STALE_MS,
  LISTA_ONDAS_STALE_MS,
  fetchConferenciaDetalheOnda,
  fetchDocumentosDetalheOnda,
  fetchItensDetalheOnda,
  fetchListaOndas,
  fetchSeparacaoDetalheOnda,
  invalidarTodasOndas,
  ondasKeys,
  prefetchItensDetalheOnda,
  revalidarSeAntigo,
  type FiltrosListaOndas,
  type ItemOnda,
  type OndaListaRow,
} from "@/lib/ondaCarregamentoService";
import {
  ACAO_ONDA_DESTRUTIVA,
  acoesOnda,
  contarFiltrosItensOnda,
  FILTRO_STATUS_ONDA,
  fmtQtdOnda,
  progressoOnda,
  ROTULO_ACAO_ONDA,
  seloPrioridade,
  seloStatusOnda,
  textoProgressoOnda,
  type AcaoOnda,
  type FiltroItensOnda,
} from "@/lib/ondaCarregamentoExibicao";
import {
  ehSaldoInsuficientePicking, textoLiberacao, type LiberarOndaResultado, type OcorrenciaLiberacao,
} from "@/lib/ondaLiberacao";

const ErroAbaDetalhe = (p: { erro: unknown; onTentar: () => void }) => <ErroAbaBase {...p} contexto="onda-carregamento-detalhe" />;

/** Permissão de cada ação da onda (Perfis de Acesso › Operação). */
const PERMISSAO_ACAO: Record<AcaoOnda, CodigoAcao> = {
  liberar: ACAO.ondaLiberar,
  retirar: ACAO.ondaRetirar,
  responsaveis: ACAO.ondaResponsaveis,
  prioridade: ACAO.ondaPrioridade,
  limpar_separacao: ACAO.ondaLimparSeparacao,
  limpar_conferencia: ACAO.ondaLimparConferencia,
  cancelar: ACAO.ondaCancelar,
  cancelar_excluir: ACAO.ondaCancelarExcluirDocumento,
};

type TipoConfirmacao = "retirar" | "cancelar" | "limpar_separacao" | "limpar_conferencia" | "limpar_separacao_item" | "limpar_conferencia_item";

interface Confirmacao {
  tipo: TipoConfirmacao;
  movId: string;
  numero: number | null;
  produtoId?: string;
  sku?: string;
}

const TEXTO_CONFIRMACAO: Record<TipoConfirmacao, { titulo: (c: Confirmacao) => string; descricao: string; rotulo: string; destrutiva: boolean }> = {
  retirar: {
    titulo: (c) => `Retirar a onda ${c.numero ?? ""} da separação?`,
    descricao: "As tarefas de separação pendentes são canceladas e a onda volta para Criada. Ondas com separação já iniciada não podem ser retiradas.",
    rotulo: "Retirar da separação",
    destrutiva: false,
  },
  cancelar: {
    titulo: (c) => `Cancelar a onda ${c.numero ?? ""}?`,
    descricao: "A onda e as tarefas abertas dela são canceladas. Os pedidos voltam a ficar disponíveis para gerar outra onda.",
    rotulo: "Cancelar onda",
    destrutiva: true,
  },
  limpar_separacao: {
    titulo: (c) => `Limpar a separação da onda ${c.numero ?? ""}?`,
    descricao: "As execuções de separação são canceladas e o estoque separado volta para o endereço de cancelamento. Se houver conferência registrada, limpe a conferência antes.",
    rotulo: "Limpar separação",
    destrutiva: true,
  },
  limpar_conferencia: {
    titulo: (c) => `Limpar a conferência da onda ${c.numero ?? ""}?`,
    descricao: "Toda a conferência da onda é apagada e os itens voltam a aguardar conferência. Não dá para desfazer.",
    rotulo: "Limpar conferência",
    destrutiva: true,
  },
  limpar_separacao_item: {
    titulo: (c) => `Limpar a separação do SKU ${c.sku ?? ""}?`,
    descricao: "O estoque separado deste item volta para o endereço de cancelamento e o item volta a aguardar separação.",
    rotulo: "Limpar separação",
    destrutiva: true,
  },
  limpar_conferencia_item: {
    titulo: (c) => `Limpar a conferência do SKU ${c.sku ?? ""}?`,
    descricao: "A conferência deste item é apagada e ele volta a aguardar conferência. Não dá para desfazer.",
    rotulo: "Limpar conferência",
    destrutiva: true,
  },
};

const hojeLocal = () => new Date().toLocaleDateString("en-CA", { timeZone: "America/Fortaleza" });

function textoResponsaveis(ops: string[]): string {
  if (ops.length === 0) return "Sem responsável";
  const visiveis = ops.slice(0, 2).join(", ");
  return ops.length > 2 ? `Com: ${visiveis} +${ops.length - 2}` : `Com: ${visiveis}`;
}

export function MovimentoSaidaPage() {
  const { tenantId, empresaId, armazemId, usuarioId } = useTenant();
  const isMobile = useIsMobile();
  const queryClient = useQueryClient();
  const { can } = usePermissions();
  const pode = usePodeExecutar();
  const podeRemoverDoc = can("web.atividades.mov-saida.remover-documento", "EXECUTE");
  const hasErp = useTenantHasErp(tenantId);

  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [activeTab, setActiveTab] = useState("itens");
  const [filtroItens, setFiltroItens] = useState<FiltroItensOnda>("todos");
  const [itemAberto, setItemAberto] = useState<ItemOnda | null>(null);
  const [filtrosAbertos, setFiltrosAbertos] = useState(false);
  const [page, setPage] = useState(1);
  const pageSize = 20;

  // Filtros
  const [filterDateFrom, setFilterDateFrom] = useState(hojeLocal);
  const [filterDateTo, setFilterDateTo] = useState(hojeLocal);
  const [filterOnda, setFilterOnda] = useState("");
  const [filterStatus, setFilterStatus] = useState("");
  const [filterErp, setFilterErp] = useState<FiltroErp>("");
  const [filterEntrega, setFilterEntrega] = useState("");
  const [filterNumeroDocumento, setFilterNumeroDocumento] = useState("");
  const [filterNumeroNf, setFilterNumeroNf] = useState("");
  const [filterSku, setFilterSku] = useState("");
  const [filterTipoSaidaId, setFilterTipoSaidaId] = useState("");
  const [filterParceiroNome, setFilterParceiroNome] = useState("");
  const [filterVendedor, setFilterVendedor] = useState("");
  const [filterTransportador, setFilterTransportador] = useState("");
  const debouncedOnda = useDebounce(filterOnda, 400);
  const debouncedNumeroDocumento = useDebounce(filterNumeroDocumento, 400);
  const debouncedNumeroNf = useDebounce(filterNumeroNf, 400);
  const debouncedParceiroNome = useDebounce(filterParceiroNome, 400);
  const debouncedVendedor = useDebounce(filterVendedor, 400);
  const debouncedTransportador = useDebounce(filterTransportador, 400);
  const debouncedSku = useDebounce(filterSku, 400);
  const skuAtivo = debouncedSku.trim().toLowerCase();
  const skuScrollRef = useRef<string | null>(null);
  const [pendingOndaId, setPendingOndaId] = useState<string | null>(null);

  // Ações
  const [executando, setExecutando] = useState<string | null>(null);
  const [confirmacao, setConfirmacao] = useState<Confirmacao | null>(null);
  const [confirmando, setConfirmando] = useState(false);
  const [erroConfirmacao, setErroConfirmacao] = useState<{ titulo: string; instrucao?: string } | null>(null);
  const [cancelarExcluirOndaId, setCancelarExcluirOndaId] = useState<string | null>(null);
  const [responsaveisMov, setResponsaveisMov] = useState<{ id: string; numero: number } | null>(null);
  const [remocaoDoc, setRemocaoDoc] = useState<{ id: string; numero: string; parceiro?: string } | null>(null);
  const [prioridadeDialogId, setPrioridadeDialogId] = useState<string | null>(null);
  const [prioridadeValue, setPrioridadeValue] = useState("");
  const [savingPrioridade, setSavingPrioridade] = useState(false);

  // Liberação com pendências
  const [liberarResult, setLiberarResult] = useState<LiberarOndaResultado | null>(null);
  const [liberarDialogOpen, setLiberarDialogOpen] = useState(false);
  const [liberarMovId, setLiberarMovId] = useState<string | null>(null);
  const [loadingSaldoPulmao, setLoadingSaldoPulmao] = useState(false);
  const [abastItemLoading, setAbastItemLoading] = useState<string | null>(null);
  const [abastecimentosGerados, setAbastecimentosGerados] = useState<Set<string>>(new Set());

  // Corte
  const [corteItem, setCorteItem] = useState<OcorrenciaLiberacao | null>(null);
  const [corteMotivos, setCorteMotivos] = useState<{ id: string; descricao: string; exige_observacao?: boolean | null }[]>([]);
  const [corteMotivoId, setCorteMotivoId] = useState("");
  const [corteObservacao, setCorteObservacao] = useState("");
  const [corteSaving, setCorteSaving] = useState(false);
  const corteAcesso = useCorteAcesso({ empresaId });
  const corteRestrito = !corteAcesso.loading && corteAcesso.exigeAutorizacao && !corteAcesso.podeCortarWeb;
  const corteExigeObs = !!corteMotivos.find((m) => m.id === corteMotivoId)?.exige_observacao;

  useEffect(() => {
    setPage(1);
  }, [filterStatus, debouncedOnda, filterDateFrom, filterDateTo, debouncedNumeroDocumento, debouncedNumeroNf, debouncedSku, filterTipoSaidaId, debouncedParceiroNome, debouncedVendedor, debouncedTransportador, tenantId, empresaId]);

  const tipoSaidaOptionsQuery = useQuery({
    queryKey: ["tipo-saida-options", tenantId, empresaId],
    queryFn: async () => {
      let q = (supabase as any).from("tipo_saida").select("id,descricao").eq("tenant_id", tenantId).eq("ativo", true).order("descricao");
      if (empresaId) q = q.eq("empresa_id", empresaId);
      const { data, error } = await q;
      if (error) throw error;
      return (data || []) as { id: string; descricao: string }[];
    },
    enabled: !!tenantId,
    staleTime: 60_000,
  });

  // Lista: uma chamada (rpc_ondas_carregamento_lista) com tipo de saída do movimento,
  // integração ERP, operadores, aguardando NF e "sem saldo".
  const filtrosLista: FiltrosListaOndas = useMemo(() => ({
    empresaId: empresaId || null,
    status: filterStatus || null,
    dataDe: filterDateFrom || null,
    dataAte: filterDateTo || null,
    numeroOnda: debouncedOnda ? Number(debouncedOnda) : null,
    numeroDocumento: debouncedNumeroDocumento ? Number(debouncedNumeroDocumento) : null,
    numeroNf: debouncedNumeroNf.trim() || null,
    tipoSaidaId: filterTipoSaidaId || null,
    parceiroNome: debouncedParceiroNome.trim() || null,
    vendedor: debouncedVendedor || null,
    transportador: debouncedTransportador || null,
    sku: debouncedSku.trim() || null,
    page,
    pageSize,
  }), [empresaId, filterStatus, filterDateFrom, filterDateTo, debouncedOnda, debouncedNumeroDocumento, debouncedNumeroNf, filterTipoSaidaId, debouncedParceiroNome, debouncedVendedor, debouncedTransportador, debouncedSku, page]);

  const listQuery = useQuery({
    queryKey: ondasKeys.lista(tenantId, filtrosLista),
    queryFn: () => fetchListaOndas(filtrosLista),
    enabled: !!tenantId && !!empresaId,
    staleTime: LISTA_ONDAS_STALE_MS,
  });
  const listRows = useMemo(() => listQuery.data ?? [], [listQuery.data]);
  const total = Number(listRows[0]?.total_registros ?? 0);
  const loading = listQuery.isLoading;

  // Detalhe: uma chamada por aba (rpc_onda_carregamento_detalhe). Itens ao selecionar
  // (status atual, pendências de saldo e contagens); as outras quando abertas — ou
  // quando o painel de um item pede o histórico dele.
  const detalheHabilitado = !!tenantId && !!selectedId;
  const itensQuery = useQuery({
    queryKey: ondasKeys.secao(tenantId, selectedId, "itens"),
    queryFn: () => fetchItensDetalheOnda(selectedId!),
    enabled: detalheHabilitado,
    staleTime: DETALHE_ONDA_ITENS_STALE_MS,
  });
  const separacaoQuery = useQuery({
    queryKey: ondasKeys.secao(tenantId, selectedId, "separacao"),
    queryFn: () => fetchSeparacaoDetalheOnda(selectedId!),
    enabled: detalheHabilitado && (activeTab === "separacao" || !!itemAberto),
    staleTime: DETALHE_ONDA_ABAS_STALE_MS,
  });
  const conferenciaQuery = useQuery({
    queryKey: ondasKeys.secao(tenantId, selectedId, "conferencia"),
    queryFn: () => fetchConferenciaDetalheOnda(selectedId!),
    enabled: detalheHabilitado && (activeTab === "conferencia" || !!itemAberto),
    staleTime: DETALHE_ONDA_ABAS_STALE_MS,
  });
  const documentosQuery = useQuery({
    queryKey: ondasKeys.secao(tenantId, selectedId, "informacoes"),
    queryFn: () => fetchDocumentosDetalheOnda(selectedId!),
    enabled: detalheHabilitado && activeTab === "info",
    staleTime: DETALHE_ONDA_ABAS_STALE_MS,
  });
  const queryDaAba =
    activeTab === "separacao" ? separacaoQuery
      : activeTab === "conferencia" ? conferenciaQuery
        : activeTab === "info" ? documentosQuery
          : itensQuery;
  const abaCarregando = !!selectedId && queryDaAba.isLoading;
  const cabecalhoAoVivo = itensQuery.data?.cabecalho ?? null;
  const contagensAbas = itensQuery.data?.contagens ?? null;
  const itensDetalhe = useMemo(() => itensQuery.data?.itens ?? [], [itensQuery.data]);
  const pendencias = useMemo(() => itensQuery.data?.pendencias ?? [], [itensQuery.data]);

  // Ao trocar de aba (ou de onda), a aba visível revalida se os dados tiverem mais de 5 s.
  useEffect(() => {
    if (!selectedId) return;
    revalidarSeAntigo(queryDaAba);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [activeTab, selectedId]);

  /** Lista com o cabeçalho lido agora pelo detalhe na onda aberta (a lista pode estar até 15 s atrás). */
  const ondas: OndaListaRow[] = useMemo(() => listRows.map((r) => {
    if (r.id !== selectedId || !cabecalhoAoVivo) return r;
    return {
      ...r,
      status: cabecalhoAoVivo.status ?? r.status,
      prioridade: cabecalhoAoVivo.prioridade ?? r.prioridade,
      tipo_saida_descricao: cabecalhoAoVivo.tipo_saida_descricao ?? r.tipo_saida_descricao,
      integracao_resumo: cabecalhoAoVivo.integracao_resumo ?? r.integracao_resumo,
      qtd_sem_saldo: itensQuery.data ? pendencias.length : r.qtd_sem_saldo,
    };
  }), [listRows, selectedId, cabecalhoAoVivo, itensQuery.data, pendencias.length]);

  // Status ERP e Entrega ainda filtram só a página carregada (como antes).
  const ondasFiltradas = useMemo(() => {
    if (!filterErp && !filterEntrega) return ondas;
    return ondas.filter((m) => atendeFiltroErp(m.integracao_resumo, filterErp) && (!filterEntrega || m.entrega_resumo === filterEntrega));
  }, [ondas, filterErp, filterEntrega]);

  const ondaSelecionada = ondas.find((m) => m.id === selectedId) ?? null;

  /** Depois de qualquer ação (e no Filtrar/Atualizar): nenhuma lista nem detalhe em cache continua valendo. */
  const recarregarTudo = useCallback(() => {
    void invalidarTodasOndas(queryClient, tenantId);
  }, [queryClient, tenantId]);

  const selecionarOnda = (id: string) => {
    if (id === selectedId) {
      void queryDaAba.refetch();
      return;
    }
    setSelectedId(id);
    setActiveTab("itens");
    setFiltroItens("todos");
    setItemAberto(null);
  };

  const fecharDetalhe = useCallback(() => {
    setSelectedId(null);
    setItemAberto(null);
  }, []);

  const detalheCelularAberto = isMobile && !!selectedId;
  const voltarDoDetalhe = useVoltarFechaDetalhe(detalheCelularAberto, fecharDetalhe);

  // Pré-carrega a aba Itens no hover/foco (desktop) ou no primeiro toque (celular).
  const prefetchTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const agendarPrefetch = (movId: string) => {
    if (prefetchTimer.current) clearTimeout(prefetchTimer.current);
    prefetchTimer.current = setTimeout(() => prefetchItensDetalheOnda(queryClient, tenantId, movId), 120);
  };
  const cancelarPrefetch = () => {
    if (prefetchTimer.current) clearTimeout(prefetchTimer.current);
    prefetchTimer.current = null;
  };
  useEffect(() => cancelarPrefetch, []);

  // Deep link de volta do detalhe do documento: ?onda=<movimento_saida_id>
  useEffect(() => {
    const ondaParam = getRouteParam("onda");
    if (!ondaParam || !tenantId) return;
    (async () => {
      const { data } = await (supabase as any)
        .from("movimento_saida")
        .select("id, numero_onda, data_emissao")
        .eq("id", ondaParam)
        .maybeSingle();
      clearRouteParam("onda");
      if (!data) return;
      if (data.numero_onda != null) setFilterOnda(String(data.numero_onda));
      if (data.data_emissao) {
        const dia = new Date(data.data_emissao).toLocaleDateString("en-CA", { timeZone: "America/Fortaleza" });
        setFilterDateFrom(dia);
        setFilterDateTo(dia);
      }
      setPendingOndaId(data.id);
    })();
  }, [tenantId]);

  useEffect(() => {
    if (!pendingOndaId) return;
    if (!ondas.some((m) => m.id === pendingOndaId)) return;
    setPendingOndaId(null);
    selecionarOnda(pendingOndaId);
    setActiveTab("info");
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [pendingOndaId, ondas]);

  // Rolar até a primeira linha com o SKU filtrado (uma vez por onda/SKU/aba)
  useEffect(() => {
    if (!skuAtivo || !selectedId || abaCarregando) return;
    const chave = `${selectedId}|${skuAtivo}|${activeTab}`;
    if (skuScrollRef.current === chave) return;
    const t = setTimeout(() => {
      const el = document.querySelector(`[data-tab-sku="${activeTab}"][data-sku-hit="true"]`);
      if (el) { el.scrollIntoView({ block: "center" }); skuScrollRef.current = chave; }
    }, 50);
    return () => clearTimeout(t);
  }, [skuAtivo, selectedId, activeTab, abaCarregando, itensQuery.data, separacaoQuery.data, conferenciaQuery.data]);

  /* ─────────── Liberação ─────────── */

  const fetchSaldoPulmao = async (itens: OcorrenciaLiberacao[], alvo: "itens" | "ocorrencias") => {
    setLoadingSaldoPulmao(true);
    try {
      const produtoIds = itens.map((i) => i.produto_id).filter(Boolean) as string[];
      if (produtoIds.length === 0) return;
      const { data: estoques } = await (supabase as any)
        .from("estoque_geral")
        .select("produto_id, quantidade_disponivel, endereco:endereco_id!inner(tipo_endereco)")
        .eq("tenant_id", tenantId)
        .in("produto_id", produtoIds)
        .eq("endereco.tipo_endereco", "PULMAO")
        .gt("quantidade_disponivel", 0);
      const saldo: Record<string, number> = {};
      (estoques || []).forEach((e: { produto_id: string; quantidade_disponivel: number }) => {
        saldo[e.produto_id] = (saldo[e.produto_id] || 0) + Number(e.quantidade_disponivel);
      });
      setLiberarResult((prev) => {
        if (!prev) return prev;
        const atualizar = (arr?: OcorrenciaLiberacao[]) => arr?.map((i) => ({ ...i, saldo_pulmao: i.produto_id ? saldo[i.produto_id] || 0 : 0 }));
        return { ...prev, [alvo]: atualizar(prev[alvo]) };
      });
    } catch (err) {
      console.error("Erro ao buscar saldo pulmão:", err);
    } finally {
      setLoadingSaldoPulmao(false);
    }
  };

  const handleLiberar = async (movId: string, ignorarShelfLife = false) => {
    if (executando) return;
    if (!usuarioId) { toast.error("Usuário não identificado na sessão. Entre de novo para continuar."); return; }
    const onda = ondas.find((m) => m.id === movId);
    setExecutando("liberar");
    try {
      const { data, error } = await supabase.rpc("liberar_onda_separacao" as any, {
        p_movimento_saida_id: movId,
        p_tenant_id: tenantId,
        p_empresa_id: empresaId,
        p_usuario_id: usuarioId,
        p_ignorar_shelf_life: ignorarShelfLife,
      });
      if (error) throw error;
      const r = parseRpcResult(data) as unknown as LiberarOndaResultado;
      if (r.sucesso) {
        const { texto, comAvisos } = textoLiberacao(r, onda?.numero_onda);
        if (comAvisos) {
          toast.warning(texto, { duration: 8000, action: { label: "Ver itens", onClick: () => { setLiberarResult(r); setLiberarMovId(movId); setLiberarDialogOpen(true); } } });
        } else {
          toast.success(texto, { duration: r.pdv?.total_itens_pdv ? 6000 : 4000 });
        }
        recarregarTudo();
      } else if (r.codigo === "ONDA_STATUS_INVALIDO" || r.codigo === "ONDA_NAO_ENCONTRADA") {
        toast.error(r.mensagem || parseError(r, "liberar-onda").title);
        recarregarTudo();
      } else if (r.ocorrencias?.length || r.tipo_ocorrencia) {
        setLiberarResult(r);
        setLiberarMovId(movId);
        setLiberarDialogOpen(true);
        if (ehSaldoInsuficientePicking(r.tipo_ocorrencia) && r.itens?.length) void fetchSaldoPulmao(r.itens, "itens");
        const pickingOcs = (r.ocorrencias ?? []).filter((oc) => ehSaldoInsuficientePicking(oc.tipo) && oc.produto_id);
        if (pickingOcs.length > 0) void fetchSaldoPulmao(pickingOcs, "ocorrencias");
      } else {
        toast.error(r.mensagem || parseError(r, "liberar-onda").title);
      }
    } catch (err) {
      toast.error(parseError(err, "movimento-saida-page").title);
    } finally {
      setExecutando(null);
    }
  };

  /**
   * Pede ao banco o abastecimento da falta de um picking (tipo REATIVO). A origem (HU, lote, validade,
   * empilhadeira) e a quantidade são decididas em rpc_abastecimento_gerar; a tela só informa o picking e a falta.
   */
  const pedirAbastecimento = async (item: OcorrenciaLiberacao | AvisoLiberacao, armazemAtual: string) => {
    const faltante = Number(item.qtd_faltante ?? ("qtd_esperada" in item ? Math.max(0, Number(item.qtd_esperada || 0) - Number(item.saldo_picking || 0)) : 0));
    return abastecimentoService.gerar({
      armazemId: armazemAtual,
      tipo: faltante > 0 ? "REATIVO" : "CORRETIVO",
      pickings: [item.endereco_picking_id as string],
      quantidadeMinima: faltante > 0 ? faltante : null,
      idOperacao: novoIdOperacao(),
      observacao: "Falta na liberação da onda",
    });
  };

  const aposAbastecer = () => {
    recarregarTudo();
    if (liberarResult?.itens) void fetchSaldoPulmao(liberarResult.itens, "itens");
    const pickingOcs = (liberarResult?.ocorrencias ?? []).filter((oc) => ehSaldoInsuficientePicking(oc.tipo) && oc.produto_id);
    if (pickingOcs.length > 0) void fetchSaldoPulmao(pickingOcs, "ocorrencias");
  };

  const handleAbastecimentoPreventivo = async () => {
    const armazemAtual = armazemId || localStorage.getItem("core_armazem_id");
    if (!liberarMovId || !armazemAtual) { toast.warning("Selecione um armazém."); return; }
    const itens = (liberarResult?.itens ?? []).filter((i) => i.produto_id && i.endereco_picking_id
      && !abastecimentosGerados.has(`${liberarMovId}:${i.produto_id}`));
    if (itens.length === 0) { toast.warning("Nenhum item com picking mapeado para abastecer."); return; }
    let tarefas = 0; let semOrigem = 0;
    for (const item of itens) {
      try {
        const r = await pedirAbastecimento(item, armazemAtual);
        tarefas += r.total_tarefas;
        if (r.abastecimento_id) setAbastecimentosGerados((prev) => new Set(prev).add(`${liberarMovId}:${item.produto_id}`));
        else semOrigem += 1;
      } catch (err) {
        toast.error(`${item.sku ?? "Item"}: ${parseError(err, "gerar-abastecimento-onda").title}`);
      }
    }
    if (tarefas > 0) toast.success(`${tarefas} ${tarefas === 1 ? "tarefa gerada" : "tarefas geradas"}${semOrigem ? ` · ${semOrigem} sem origem no pulmão` : ""}.`);
    else if (semOrigem > 0) toast.warning("Nenhum item tem origem no pulmão deste armazém.");
    aposAbastecer();
  };

  const handleAbastecimentoItem = async (item: OcorrenciaLiberacao | AvisoLiberacao) => {
    if (!liberarMovId || !item.produto_id || abastItemLoading) return;
    const armazemAtual = armazemId || localStorage.getItem("core_armazem_id");
    if (!item.endereco_picking_id || !armazemAtual) { toast.warning(!item.endereco_picking_id ? "Produto sem picking mapeado." : "Selecione um armazém."); return; }
    setAbastItemLoading(item.produto_id);
    try {
      const r = await pedirAbastecimento(item, armazemAtual);
      if (!r.abastecimento_id) {
        const motivo = r.sem_origem[0]?.motivo;
        toast.warning(r.codigo === "NADA_A_ABASTECER" ? "Este picking já tem abastecimento a caminho." : "Sem origem no pulmão deste armazém.", { description: motivo });
        return;
      }
      toast.success(r.mensagem || "Abastecimento gerado para o item.");
      setAbastecimentosGerados((prev) => new Set(prev).add(`${liberarMovId}:${item.produto_id}`));
      aposAbastecer();
    } catch (err) {
      const p = parseError(err, "gerar-abastecimento-item");
      toast.error(p.title, { description: p.details || p.instruction || undefined });
    } finally {
      setAbastItemLoading(null);
    }
  };

  const handleOpenCorte = async (item: OcorrenciaLiberacao) => {
    setCorteItem(item);
    setCorteMotivoId("");
    setCorteObservacao("");
    const { data } = await (supabase as any)
      .from("motivo_ocorrencia")
      .select("id, descricao, exige_observacao")
      .eq("permite_corte", true)
      .eq("tenant_id", tenantId)
      .eq("armazem_id", armazemId)
      .eq("ativo", true)
      .eq("etapa_ocorrencia", "SEPARACAO")
      .order("descricao");
    setCorteMotivos(data || []);
  };

  const handleConfirmarCorte = async () => {
    if (!corteItem || !corteMotivoId || !liberarMovId) return;
    if (!corteItem.produto_id) { toast.error("Produto do item não identificado. Atualize a onda e tente de novo."); return; }
    if (corteExigeObs && !corteObservacao.trim()) return;
    setCorteSaving(true);
    try {
      const { data, error } = await supabase.rpc("cortar_item_onda_web" as never, {
        p_tenant_id: tenantId,
        p_movimento_saida_id: liberarMovId,
        p_produto_id: corteItem.produto_id,
        p_motivo_ocorrencia: corteMotivoId,
        p_observacao: corteObservacao.trim() || null,
      } as never);
      if (error) throw error;
      const r = parseRpcResult(data);
      if (!r.sucesso) { toast.error(parseError(r, "movimento-saida-corte").title); return; }
      toast.success(r.mensagem ?? "Item cortado.");
      recarregarTudo();
      const cortado = corteItem.produto_id;
      setCorteItem(null);
      setLiberarResult((prev) => prev && {
        ...prev,
        itens: prev.itens?.filter((i) => i.produto_id !== cortado),
        ocorrencias: prev.ocorrencias?.filter((i) => i.produto_id !== cortado),
      });
    } catch (err) {
      toast.error(parseError(err, "movimento-saida-page").title);
    } finally {
      setCorteSaving(false);
    }
  };

  /* ─────────── Demais ações ─────────── */

  const handleSavePrioridade = async () => {
    if (!prioridadeDialogId || !prioridadeValue) return;
    setSavingPrioridade(true);
    try {
      const { error } = await (supabase as any).rpc("rpc_onda_definir_prioridade", { p_movimento_saida_id: prioridadeDialogId, p_prioridade: prioridadeValue });
      if (error) throw error;
      toast.success("Prioridade atualizada.");
      setPrioridadeDialogId(null);
      recarregarTudo();
    } catch (err) {
      toast.error(parseError(err, "movimento-saida-page").title);
    } finally {
      setSavingPrioridade(false);
    }
  };

  /** Executa a ação confirmada no diálogo; o erro do banco fica no próprio diálogo. */
  const executarConfirmacao = async () => {
    const c = confirmacao;
    if (!c || !tenantId) return;
    if (!usuarioId) { setErroConfirmacao({ titulo: "Usuário não identificado na sessão.", instrucao: "Entre de novo para continuar." }); return; }
    setConfirmando(true);
    setErroConfirmacao(null);
    const contexto: Record<TipoConfirmacao, string> = {
      retirar: "retirar-onda",
      cancelar: "cancelar-onda-carregamento",
      limpar_separacao: "limpar-separacao-total",
      limpar_conferencia: "limpar-conferencia-total",
      limpar_separacao_item: "limpar-separacao-item",
      limpar_conferencia_item: "limpar-conferencia-item",
    };
    const falhar = (e: unknown) => {
      const p = parseError(e, contexto[c.tipo]);
      setErroConfirmacao({ titulo: p.title, instrucao: p.instruction });
    };
    try {
      let resposta: { data: unknown; error: unknown };
      switch (c.tipo) {
        case "retirar":
          resposta = await (supabase as any).rpc("retirar_onda_separacao", { p_tenant_id: tenantId, p_movimento_saida_id: c.movId, p_usuario_id: usuarioId });
          break;
        case "cancelar":
          resposta = await supabase.rpc("fn_cancelar_onda_carregamento" as any, { p_movimento_saida_id: c.movId, p_tenant_id: tenantId });
          break;
        case "limpar_separacao":
          resposta = await supabase.rpc("separacao_limpar_total", { p_tenant_id: tenantId, p_empresa_id: empresaId!, p_usuario_id: usuarioId, p_movimento_saida_id: c.movId });
          break;
        case "limpar_conferencia":
          resposta = await supabase.rpc("separacao_conferencia_limpar_total", { p_tenant_id: tenantId, p_movimento_saida_id: c.movId, p_usuario_id: usuarioId });
          break;
        case "limpar_separacao_item":
          resposta = await supabase.rpc("separacao_limpar_item" as any, {
            p_tenant_id: tenantId, p_empresa_id: empresaId, p_usuario_id: usuarioId, p_movimento_saida_id: c.movId, p_produto_id: c.produtoId,
          });
          break;
        case "limpar_conferencia_item":
          resposta = await supabase.rpc("separacao_conferencia_limpar_item" as any, {
            p_tenant_id: tenantId, p_movimento_saida_id: c.movId, p_produto_id: c.produtoId, p_usuario_id: usuarioId,
          });
          break;
      }
      if (resposta.error) { falhar(resposta.error); return; }
      // fn_cancelar_onda_carregamento responde {success, message}; as demais {sucesso, mensagem}.
      const bruto = typeof resposta.data === "string" ? JSON.parse(resposta.data) : resposta.data;
      const d = (bruto ?? {}) as { sucesso?: boolean; success?: boolean; mensagem?: string; message?: string };
      // Sem campo de sucesso (RPC que só devolve dados) = deu certo, como em parseRpcResult.
      const ok = d.sucesso ?? d.success ?? true;
      if (!ok) {
        const msg = d.mensagem ?? d.message;
        if (msg && !parseError(resposta.data, contexto[c.tipo]).errorCode) setErroConfirmacao({ titulo: msg });
        else falhar(resposta.data);
        return;
      }
      toast.success(d.mensagem ?? d.message ?? "Pronto.");
      setConfirmacao(null);
      if (c.tipo === "cancelar" && selectedId === c.movId) fecharDetalhe();
      if (c.tipo.endsWith("_item")) setItemAberto(null);
      recarregarTudo();
    } catch (err) {
      falhar(err);
    } finally {
      setConfirmando(false);
    }
  };

  const executarAcao = (acao: AcaoOnda, onda: OndaListaRow) => {
    switch (acao) {
      case "liberar": void handleLiberar(onda.id); return;
      case "retirar": setErroConfirmacao(null); setConfirmacao({ tipo: "retirar", movId: onda.id, numero: onda.numero_onda }); return;
      case "cancelar": setErroConfirmacao(null); setConfirmacao({ tipo: "cancelar", movId: onda.id, numero: onda.numero_onda }); return;
      case "limpar_separacao": setErroConfirmacao(null); setConfirmacao({ tipo: "limpar_separacao", movId: onda.id, numero: onda.numero_onda }); return;
      case "limpar_conferencia": setErroConfirmacao(null); setConfirmacao({ tipo: "limpar_conferencia", movId: onda.id, numero: onda.numero_onda }); return;
      case "cancelar_excluir": setCancelarExcluirOndaId(onda.id); return;
      case "responsaveis": setResponsaveisMov({ id: onda.id, numero: onda.numero_onda }); return;
      case "prioridade": setPrioridadeValue(onda.prioridade || "NORMAL"); setPrioridadeDialogId(onda.id); return;
    }
  };

  const handleSearch = () => { setPage(1); recarregarTudo(); };

  /* ─────────── Detalhe: ações, resumo e alertas ─────────── */

  const statusAtual = ondaSelecionada?.status ?? cabecalhoAoVivo?.status ?? null;
  const seloAtual = statusAtual ? seloStatusOnda(statusAtual) : null;
  const numeroSelecionado = cabecalhoAoVivo?.numero_onda ?? ondaSelecionada?.numero_onda ?? null;
  /** Limpar separação/conferência de um item (menu da linha no desktop ou painel do item). O servidor decide se há o que limpar. */
  const pedirLimparItem = (tipo: "limpar_separacao_item" | "limpar_conferencia_item", item: ItemOnda) => {
    if (!selectedId) return;
    setErroConfirmacao(null);
    setConfirmacao({ tipo, movId: selectedId, numero: numeroSelecionado, produtoId: item.produto_id, sku: item.sku });
  };
  const rotuloSelecionado = `Onda ${numeroSelecionado ?? "—"}`;
  const acoesCelular = useMemo(() => acoesOnda(statusAtual, (a) => pode(PERMISSAO_ACAO[a])), [statusAtual, pode]);
  const paraBarra = (a: AcaoOnda): AcaoBarraMovimento => ({
    chave: a,
    rotulo: ROTULO_ACAO_ONDA[a],
    destrutiva: ACAO_ONDA_DESTRUTIVA[a],
    onClick: () => ondaSelecionada && executarAcao(a, ondaSelecionada),
  });

  const totaisItens = useMemo(() => itensDetalhe.reduce((acc, i) => ({
    esperado: acc.esperado + Number(i.qtd_esperada || 0),
    separado: acc.separado + Number(i.qtd_separada || 0),
    conferido: acc.conferido + Number(i.qtd_conferida || 0),
    cortado: acc.cortado + Number(i.qtd_cortada || 0),
  }), { esperado: 0, separado: 0, conferido: 0, cortado: 0 }), [itensDetalhe]);
  const semSaldoIds = useMemo(() => new Set(pendencias.map((p) => p.movimento_saida_item_id)), [pendencias]);
  const contagemItens = useMemo(() => contarFiltrosItensOnda(itensDetalhe, semSaldoIds), [itensDetalhe, semSaldoIds]);

  const irParaItens = (f: FiltroItensOnda) => { setActiveTab("itens"); setFiltroItens(f); };
  const alertasDetalhe: AlertaMovimento[] = [];
  if (contagemItens.sem_saldo > 0) {
    const n = contagemItens.sem_saldo;
    alertasDetalhe.push({ chave: "saldo", tom: "danger", texto: `${n} ${n === 1 ? "item sem saldo ou sem picking" : "itens sem saldo ou sem picking"}`, onClick: () => irParaItens("sem_saldo") });
  }
  if ((ondaSelecionada?.integracao_docs_erro ?? 0) > 0) {
    const n = ondaSelecionada!.integracao_docs_erro;
    alertasDetalhe.push({ chave: "erp", tom: "danger", texto: `${n} ${n === 1 ? "pedido com erro" : "pedidos com erro"} no ERP`, onClick: () => setActiveTab("info") });
  }
  if (ondaSelecionada?.docs_sem_nf != null) {
    const n = ondaSelecionada.docs_sem_nf;
    alertasDetalhe.push({ chave: "nf", tom: "warning", texto: `Aguardando NF de ${n} ${n === 1 ? "pedido" : "pedidos"}; a conferência só aparece no coletor com a NF`, onClick: () => setActiveTab("info") });
  }
  if (contagemItens.cortados > 0) {
    const n = contagemItens.cortados;
    alertasDetalhe.push({ chave: "corte", tom: "warning", texto: `${n} ${n === 1 ? "item com corte" : "itens com corte"} · ${fmtQtdOnda(totaisItens.cortado)} un`, onClick: () => irParaItens("cortados") });
  }

  const dadosInfo: DadosOndaInfo | null = ondaSelecionada ? {
    id: ondaSelecionada.id,
    numero_onda: ondaSelecionada.numero_onda,
    status: ondaSelecionada.status,
    prioridade: ondaSelecionada.prioridade,
    tipo_saida_descricao: ondaSelecionada.tipo_saida_descricao,
    parceiro_nome: ondaSelecionada.parceiro_nome,
    data_emissao: ondaSelecionada.data_emissao,
    box: ondaSelecionada.box_descricao,
    rota: ondaSelecionada.rota_descricao,
    veiculo_placa: ondaSelecionada.veiculo_placa,
    motorista: ondaSelecionada.motorista,
    operador_nome: ondaSelecionada.operador_nome,
    total_pedidos: ondaSelecionada.total_pedidos,
    total_itens: ondaSelecionada.total_itens,
    total_esperado: ondaSelecionada.total_esperado,
    total_separado: ondaSelecionada.total_separado,
    total_conferido: ondaSelecionada.total_conferido,
    total_cortado: ondaSelecionada.total_cortado,
    integracao_resumo: ondaSelecionada.integracao_resumo,
  } : null;

  const pendenciaItemAberto = itemAberto ? pendencias.find((p) => p.movimento_saida_item_id === itemAberto.movimento_item_id || p.movimento_saida_item_id === itemAberto.id) : undefined;

  /* ─────────── Render ─────────── */

  const hoje = hojeLocal();
  const qtdFiltros = [filterOnda, filterNumeroDocumento, filterNumeroNf, filterSku, filterTipoSaidaId, filterParceiroNome, filterVendedor, filterTransportador, filterErp, filterEntrega]
    .filter((v) => !!v).length + (filterDateFrom !== hoje || filterDateTo !== hoje ? 1 : 0);
  const limparFiltros = () => {
    setFilterOnda(""); setFilterNumeroDocumento(""); setFilterNumeroNf(""); setFilterSku(""); setFilterTipoSaidaId("");
    setFilterParceiroNome(""); setFilterVendedor(""); setFilterTransportador(""); setFilterErp(""); setFilterEntrega(""); setFilterStatus("");
    setFilterDateFrom(hoje); setFilterDateTo(hoje);
  };
  const totalPages = Math.max(1, Math.ceil(total / pageSize));
  const fmtData = (d: string) => d.split("-").reverse().join("/");
  const periodo = filterDateFrom === filterDateTo ? (filterDateFrom === hoje ? "Hoje" : fmtData(filterDateFrom)) : `${fmtData(filterDateFrom)} a ${fmtData(filterDateTo)}`;
  const enterFiltra = (e: React.KeyboardEvent) => { if (e.key === "Enter") handleSearch(); };

  const camposFiltro = (
    <>
      <CampoDocumento label="Data de" htmlFor="onda-data-de" className="md:w-40">
        <input id="onda-data-de" type="date" required value={filterDateFrom} onChange={(e) => { if (e.target.value) setFilterDateFrom(e.target.value); }} className={CAMPO_FILTRO} />
      </CampoDocumento>
      <CampoDocumento label="Data até" htmlFor="onda-data-ate" className="md:w-40">
        <input id="onda-data-ate" type="date" required value={filterDateTo} onChange={(e) => { if (e.target.value) setFilterDateTo(e.target.value); }} className={CAMPO_FILTRO} />
      </CampoDocumento>
      <CampoDocumento label="Nº da onda" htmlFor="onda-numero" className="md:w-28">
        <input id="onda-numero" type="text" inputMode="numeric" value={filterOnda} onChange={(e) => setFilterOnda(e.target.value.replace(/\D/g, ""))} placeholder="Nº" className={CAMPO_FILTRO} />
      </CampoDocumento>
      {!isMobile && (
        <CampoDocumento label="Status" htmlFor="onda-status" className="md:w-44">
          <select id="onda-status" value={filterStatus} onChange={(e) => setFilterStatus(e.target.value)} className={CAMPO_FILTRO}>
            <option value="">Todos</option>
            {FILTRO_STATUS_ONDA.map((k) => <option key={k} value={k}>{seloStatusOnda(k).rotulo}</option>)}
          </select>
        </CampoDocumento>
      )}
      {hasErp && (
        <CampoDocumento label="Status ERP" htmlFor="onda-erp" className="md:w-40">
          <select id="onda-erp" value={filterErp} onChange={(e) => setFilterErp(e.target.value as FiltroErp)} className={CAMPO_FILTRO}>
            <option value="">Todos</option>
            {OPCOES_FILTRO_ERP.map((o) => <option key={o.valor} value={o.valor}>{o.rotulo}</option>)}
          </select>
        </CampoDocumento>
      )}
      <CampoDocumento label="Entrega" htmlFor="filtro-entrega-onda" className="md:w-44">
        <select id="filtro-entrega-onda" value={filterEntrega} onChange={(e) => setFilterEntrega(e.target.value)} className={CAMPO_FILTRO}>
          <option value="">Todas</option>
          {ENTREGAS_ORDEM.filter((e) => e !== "nao_se_aplica").map((e) => <option key={e} value={e}>{VISUAL_ENTREGA[e].rotulo}</option>)}
        </select>
      </CampoDocumento>
      <CampoDocumento label="Nº do pedido" htmlFor="onda-pedido" className="md:w-32">
        <input id="onda-pedido" type="text" inputMode="numeric" value={filterNumeroDocumento} onChange={(e) => setFilterNumeroDocumento(e.target.value.replace(/\D/g, ""))} placeholder="Nº" className={CAMPO_FILTRO} />
      </CampoDocumento>
      <CampoDocumento label="Nº da NF" htmlFor="filtro-nf-onda" className="md:w-36">
        <input id="filtro-nf-onda" type="text" inputMode="numeric" value={filterNumeroNf} onChange={(e) => setFilterNumeroNf(e.target.value)} onKeyDown={enterFiltra}
          placeholder="Nº ou chave" title="Número da nota fiscal (com ou sem zeros à esquerda) ou chave de acesso de 44 dígitos" className={CAMPO_FILTRO} />
      </CampoDocumento>
      <CampoDocumento label="SKU" htmlFor="filtro-sku-onda" className="md:w-32">
        <input id="filtro-sku-onda" type="text" value={filterSku} onChange={(e) => setFilterSku(e.target.value)} placeholder="SKU" className={CAMPO_FILTRO} />
      </CampoDocumento>
      <CampoDocumento label="Tipo de saída" htmlFor="onda-tipo" className="col-span-2 md:w-48">
        <select id="onda-tipo" value={filterTipoSaidaId} onChange={(e) => setFilterTipoSaidaId(e.target.value)} className={CAMPO_FILTRO}>
          <option value="">Todos</option>
          {(tipoSaidaOptionsQuery.data || []).map((t) => <option key={t.id} value={t.id}>{t.descricao}</option>)}
        </select>
      </CampoDocumento>
      <CampoDocumento label="Parceiro" htmlFor="filtro-parceiro-onda" className="col-span-2 md:w-56">
        <input id="filtro-parceiro-onda" type="text" value={filterParceiroNome} onChange={(e) => setFilterParceiroNome(e.target.value)} onKeyDown={enterFiltra}
          placeholder="Nome ou código ERP" title="Razão social ou nome fantasia (parte do nome, sem diferenciar acentos) ou código ERP exato. Acha a onda por qualquer pedido dela."
          className={CAMPO_FILTRO} />
      </CampoDocumento>
      <CampoDocumento label="Vendedor" htmlFor="onda-vendedor" className="md:w-36">
        <input id="onda-vendedor" type="text" value={filterVendedor} onChange={(e) => setFilterVendedor(e.target.value)} placeholder="Nome" className={CAMPO_FILTRO} />
      </CampoDocumento>
      <CampoDocumento label="Transportador" htmlFor="onda-transportador" className="md:w-36">
        <input id="onda-transportador" type="text" value={filterTransportador} onChange={(e) => setFilterTransportador(e.target.value)} placeholder="Nome" className={CAMPO_FILTRO} />
      </CampoDocumento>
    </>
  );

  const vazioLista = (
    <EmptyState
      title="Nenhuma onda encontrada"
      description={debouncedNumeroNf.trim() ? `Nenhuma onda com a NF ${debouncedNumeroNf.trim()} no período. Amplie as datas para buscar mais.`
        : debouncedSku.trim() ? `Nenhuma onda com o SKU ${debouncedSku.trim()} no período. Amplie as datas para buscar mais.`
          : debouncedParceiroNome.trim() ? `Nenhuma onda com o parceiro "${debouncedParceiroNome.trim()}" no período. Amplie as datas para buscar mais.`
            : "As ondas aparecem quando pedidos geram uma onda no período escolhido."}
    />
  );

  const paginacao = (
    <div className="flex flex-wrap items-center justify-between gap-2 border-t border-border px-3 py-2">
      <span className="text-caption text-muted-foreground tabular-nums">
        {total === 0 ? "0 ondas" : `${((page - 1) * pageSize + 1).toLocaleString("pt-BR")}–${Math.min(page * pageSize, total).toLocaleString("pt-BR")} de ${total.toLocaleString("pt-BR")}`}
      </span>
      <div className="flex items-center gap-1">
        <Button variant="ghost" size={isMobile ? "default" : "icon"} className={cn(isMobile ? "h-11" : "h-8 w-8")}
          onClick={() => setPage((p) => Math.max(1, p - 1))} disabled={page === 1} aria-label="Página anterior">
          <ChevronLeft aria-hidden="true" />{isMobile && "Anterior"}
        </Button>
        <span className="px-1 text-caption text-muted-foreground tabular-nums">{page} / {totalPages}</span>
        <Button variant="ghost" size={isMobile ? "default" : "icon"} className={cn(isMobile ? "h-11" : "h-8 w-8")}
          onClick={() => setPage((p) => Math.min(totalPages, p + 1))} disabled={page >= totalPages} aria-label="Próxima página">
          {isMobile && "Próxima"}<ChevronRight aria-hidden="true" />
        </Button>
      </div>
    </div>
  );

  const selosExtras = (o: OndaListaRow) => {
    const prioridade = seloPrioridade(o.prioridade);
    const temEntrega = !!o.entrega_resumo && o.entrega_resumo !== "nao_se_aplica";
    const temErp = hasErp && !!o.integracao_resumo && o.integracao_resumo !== "nao_integra";
    if (!prioridade && !temEntrega && !temErp && o.docs_sem_nf == null && o.qtd_sem_saldo <= 0 && o.integracao_docs_erro <= 0) return null;
    return (
      <>
        {prioridade && <StatusPill tone={prioridade.tom} dot={false}>{prioridade.rotulo}</StatusPill>}
        {o.qtd_sem_saldo > 0 && <StatusPill tone="danger" dot={false}>{o.qtd_sem_saldo} sem saldo</StatusPill>}
        {o.integracao_docs_erro > 0 && (
          <StatusPill tone="danger" dot={false} title="Pedidos desta onda com erro de integração no ERP. Veja em Informações › Pedidos vinculados.">
            {o.integracao_docs_erro} com erro ERP
          </StatusPill>
        )}
        {o.docs_sem_nf != null && (
          <StatusPill tone="warning" dot={false} title={`${o.docs_sem_nf} pedido(s) sem NF autorizada. A onda só aparece na conferência do coletor quando o ERP enviar a NF.`}>
            Aguardando NF
          </StatusPill>
        )}
        {temErp && <ErpStatusBadge resumo={o.integracao_resumo} compact />}
        {temEntrega && <EntregaPedidoBadge entrega={o.entrega_resumo} className="rounded-full" complemento={textoResumoEntregaOnda(o.entrega_total, o.entrega_entregues)} />}
      </>
    );
  };

  const abasDetalhe = (scrollEl: HTMLElement | null) => (
    <>
      <TabsContent value="itens" className="m-0">
        {itensQuery.isLoading ? <CarregandoAba cartoes={isMobile} />
          : itensQuery.isError ? <ErroAbaDetalhe erro={itensQuery.error} onTentar={() => itensQuery.refetch()} />
            : (
              <ItensOndaAba key={selectedId ?? ""} itens={itensDetalhe} pendencias={pendencias} isMobile={isMobile} skuDestaque={skuAtivo}
                filtro={filtroItens} onFiltro={setFiltroItens} onAbrirItem={setItemAberto} scrollEl={scrollEl}
                onLimparSeparacaoItem={selectedId && pode(ACAO.ondaLimparSeparacaoItem) ? (i) => pedirLimparItem("limpar_separacao_item", i) : undefined}
                onLimparConferenciaItem={selectedId && pode(ACAO.ondaLimparConferenciaItem) ? (i) => pedirLimparItem("limpar_conferencia_item", i) : undefined} />
            )}
      </TabsContent>
      <TabsContent value="separacao" className="m-0">
        {separacaoQuery.isLoading ? <CarregandoAba cartoes={isMobile} />
          : separacaoQuery.isError ? <ErroAbaDetalhe erro={separacaoQuery.error} onTentar={() => separacaoQuery.refetch()} />
            : <SeparacoesOndaAba linhas={separacaoQuery.data ?? []} isMobile={isMobile} skuDestaque={skuAtivo} scrollEl={scrollEl} />}
      </TabsContent>
      <TabsContent value="conferencia" className="m-0">
        {conferenciaQuery.isLoading ? <CarregandoAba cartoes={isMobile} />
          : conferenciaQuery.isError ? <ErroAbaDetalhe erro={conferenciaQuery.error} onTentar={() => conferenciaQuery.refetch()} />
            : <ConferenciasOndaAba linhas={conferenciaQuery.data ?? []} isMobile={isMobile} skuDestaque={skuAtivo} scrollEl={scrollEl} />}
      </TabsContent>
      <TabsContent value="info" className="m-0">
        {documentosQuery.isLoading ? <CarregandoAba cartoes={isMobile} />
          : documentosQuery.isError ? <ErroAbaDetalhe erro={documentosQuery.error} onTentar={() => documentosQuery.refetch()} />
            : dadosInfo ? (
              <InformacoesOndaAba dados={dadosInfo} docs={documentosQuery.data ?? []} isMobile={isMobile} hasErp={hasErp}
                podeRemoverDoc={podeRemoverDoc} nfDestaque={debouncedNumeroNf.replace(/\D/g, "")} onRemover={setRemocaoDoc} />
            ) : <EmptyState title="Informações indisponíveis" description="A onda saiu da página da lista. Volte à lista e abra a onda de novo." />}
      </TabsContent>
    </>
  );

  const rotuloAba = (base: string, n: number | undefined) => (n == null ? base : `${base} (${n.toLocaleString("pt-BR")})`);
  const progresso = (o: OndaListaRow) => progressoOnda(o.total_esperado, o.total_separado, o.total_conferido);

  return (
    <div className="flex flex-col gap-4 md:flex-1 md:min-h-0">
      <PageHeader
        className="mb-0"
        title="Ondas de carregamento"
        description={`${periodo} · ${total.toLocaleString("pt-BR")} ${total === 1 ? "onda" : "ondas"}`}
      />

      {isMobile ? (
        <>
          <div className="flex items-center gap-2">
            <Button variant="outline" className="h-11 flex-1" aria-expanded={filtrosAbertos} aria-controls="onda-filtros" onClick={() => setFiltrosAbertos((v) => !v)}>
              <Filter aria-hidden="true" />
              Filtros{qtdFiltros > 0 && ` (${qtdFiltros})`}
            </Button>
            <Button variant="outline" className="h-11" onClick={handleSearch} aria-label="Atualizar lista">
              <RefreshCw className={cn(listQuery.isFetching && !loading && "animate-spin")} aria-hidden="true" />
              Atualizar
            </Button>
          </div>
          {filtrosAbertos && (
            <div id="onda-filtros" className="grid grid-cols-2 gap-3 rounded-lg border border-border bg-card p-3">
              {camposFiltro}
              {qtdFiltros > 0 && <Button variant="ghost" className="col-span-2 h-11" onClick={limparFiltros}>Limpar filtros</Button>}
            </div>
          )}
          <ChipsFiltro
            rotulo="Filtrar por status"
            valor={filterStatus}
            onChange={setFilterStatus}
            opcoes={[{ valor: "", rotulo: "Todas" }, ...FILTRO_STATUS_ONDA.map((s) => ({ valor: s, rotulo: seloStatusOnda(s).rotulo }))]}
          />
          <div className="rounded-lg border border-border bg-card">
            {loading ? (
              <div className="space-y-2 p-3" aria-busy="true" aria-label="Carregando ondas">
                {Array.from({ length: 4 }).map((_, i) => <Skeleton key={i} className="h-32 w-full" />)}
              </div>
            ) : listQuery.isError ? (
              <ErroAbaDetalhe erro={listQuery.error} onTentar={() => listQuery.refetch()} />
            ) : ondasFiltradas.length === 0 ? vazioLista : (
              <ul aria-label="Ondas de carregamento" className="space-y-2 p-3">
                {ondasFiltradas.map((o) => {
                  const p = progresso(o);
                  return (
                    <li key={o.id}>
                      <CartaoMovimento
                        rotulo={`Onda ${o.numero_onda}`}
                        selo={seloStatusOnda(o.status)}
                        selosExtras={selosExtras(o)}
                        parceiro={o.parceiro_nome || "—"}
                        progressoTexto={textoProgressoOnda(o.total_esperado, o.total_separado, o.total_conferido)}
                        fracEtapa={p.fracSeparado}
                        fracFinal={p.fracConferido}
                        rodape={[textoResponsaveis(o.operadores), o.box_descricao && `Box ${o.box_descricao}`, o.tipo_saida_descricao, formatDateTime(o.data_emissao)].filter(Boolean).join(" · ")}
                        ativo={o.id === selectedId}
                        onPreCarregar={() => prefetchItensDetalheOnda(queryClient, tenantId, o.id)}
                        onAbrir={() => selecionarOnda(o.id)}
                      />
                    </li>
                  );
                })}
              </ul>
            )}
            {paginacao}
          </div>
        </>
      ) : (
        <div className="flex flex-wrap items-end gap-3">
          {camposFiltro}
          <Button size="sm" onClick={handleSearch}>
            <Search aria-hidden="true" /> Filtrar
          </Button>
          {qtdFiltros > 0 && <Button variant="ghost" size="sm" onClick={limparFiltros}>Limpar</Button>}
        </div>
      )}

      {!isMobile && (
        <div className="flex min-h-[480px] gap-3 md:flex-1 md:min-h-0">
          {/* Lista de ondas */}
          <div className="flex w-80 shrink-0 flex-col overflow-hidden rounded-lg border border-border bg-card">
            <div className="flex-1 overflow-auto">
              {loading ? (
                <div className="space-y-2 p-3" aria-busy="true" aria-label="Carregando ondas">
                  {Array.from({ length: 6 }).map((_, i) => <Skeleton key={i} className="h-24 w-full" />)}
                </div>
              ) : listQuery.isError ? (
                <ErroAbaDetalhe erro={listQuery.error} onTentar={() => listQuery.refetch()} />
              ) : ondasFiltradas.length === 0 ? vazioLista : (
                ondasFiltradas.map((o) => {
                  const selo = seloStatusOnda(o.status);
                  const p = progresso(o);
                  const extras = selosExtras(o);
                  const texto = textoProgressoOnda(o.total_esperado, o.total_separado, o.total_conferido);
                  return (
                    <div key={o.id} className={cn("flex items-start gap-1 border-b border-border/60 px-3 py-3 transition-colors hover:bg-muted/50", selectedId === o.id && "bg-muted")}>
                      <div
                        role="button"
                        tabIndex={0}
                        aria-label={`Onda ${o.numero_onda}, ${selo.rotulo}`}
                        aria-current={selectedId === o.id ? "true" : undefined}
                        onClick={() => { cancelarPrefetch(); selecionarOnda(o.id); }}
                        onKeyDown={(e) => { if (e.key === "Enter" || e.key === " ") { e.preventDefault(); selecionarOnda(o.id); } }}
                        onMouseEnter={() => agendarPrefetch(o.id)}
                        onMouseLeave={cancelarPrefetch}
                        onFocus={() => agendarPrefetch(o.id)}
                        className="min-w-0 flex-1 cursor-pointer space-y-1.5 rounded-md focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                      >
                        <div className="flex items-center justify-between gap-2">
                          <span className="font-mono text-body-sm font-medium text-foreground">Onda {o.numero_onda}</span>
                          <StatusPill tone={selo.tom}>{selo.rotulo}</StatusPill>
                        </div>
                        {extras && <div className="flex flex-wrap items-center gap-1">{extras}</div>}
                        <p className="truncate text-body-sm text-foreground" title={o.parceiro_nome ?? undefined}>{o.parceiro_nome || "—"}</p>
                        <BarraProgressoMovimento fracEtapa={p.fracSeparado} fracFinal={p.fracConferido} rotulo={texto} />
                        <p className="text-caption text-muted-foreground tabular-nums">{texto}</p>
                        <p className="truncate text-caption text-muted-foreground" title={o.operadores.join(", ")}>
                          {textoResponsaveis(o.operadores)}{o.box_descricao ? ` · Box ${o.box_descricao}` : ""} · {formatDateTime(o.data_emissao)}
                        </p>
                      </div>
                      <MenuAcoesOnda
                        rotulo={`Onda ${o.numero_onda}`}
                        acoes={(() => { const a = acoesOnda(o.status, (x) => pode(PERMISSAO_ACAO[x])); return [...(a.principal ? [a.principal] : []), ...a.demais]; })()}
                        executando={executando}
                        onAcao={(a) => executarAcao(a, o)}
                      />
                    </div>
                  );
                })
              )}
            </div>
            {paginacao}
          </div>

          {/* Detalhe com abas */}
          <div className="flex min-h-0 flex-1 flex-col overflow-hidden rounded-lg border border-border bg-card">
            {!selectedId ? (
              <EmptyState title="Selecione uma onda" description="Os itens, a separação, a conferência e os pedidos da onda aparecem aqui." />
            ) : (
              <Tabs value={activeTab} onValueChange={setActiveTab} className="flex min-h-0 flex-1 flex-col overflow-hidden">
                <div className="flex shrink-0 flex-wrap items-center gap-x-4 gap-y-1 border-b border-border px-4 py-2">
                  <span className="font-mono text-body font-medium text-foreground">{rotuloSelecionado}</span>
                  {seloAtual && <StatusPill tone={seloAtual.tom}>{seloAtual.rotulo}</StatusPill>}
                  {itensQuery.data && (
                    <span className="text-body-sm text-muted-foreground tabular-nums">
                      Esperado {fmtQtdOnda(totaisItens.esperado)} · Separado {fmtQtdOnda(totaisItens.separado)} · Conferido {fmtQtdOnda(totaisItens.conferido)}
                      {totaisItens.cortado > 0 && <span className="text-warning"> · Cortado {fmtQtdOnda(totaisItens.cortado)}</span>}
                    </span>
                  )}
                  {queryDaAba.isFetching && !queryDaAba.isLoading && <Loader2 className="h-4 w-4 animate-spin text-muted-foreground" aria-label="Atualizando" />}
                </div>
                <TabsList className="w-full shrink-0 justify-start rounded-none border-b border-border bg-transparent px-3">
                  <TabsTrigger value="itens">{rotuloAba("Itens", itensQuery.data ? itensDetalhe.length : undefined)}</TabsTrigger>
                  <TabsTrigger value="separacao">{rotuloAba("Separação", contagensAbas?.separacao)}</TabsTrigger>
                  <TabsTrigger value="conferencia">{rotuloAba("Conferência", contagensAbas?.conferencia)}</TabsTrigger>
                  <TabsTrigger value="info">Informações</TabsTrigger>
                </TabsList>
                <div className="min-h-0 flex-1 overflow-auto">{abasDetalhe(null)}</div>
              </Tabs>
            )}
          </div>
        </div>
      )}

      {/* Celular: detalhe em tela cheia, por cima da lista */}
      {detalheCelularAberto && (
        <DetalheMovimentoCelular
          rotulo={rotuloSelecionado}
          selo={seloAtual}
          onVoltar={voltarDoDetalhe}
          reservarBarra={!!acoesCelular.principal || acoesCelular.demais.length > 0}
          acaoCabecalho={(
            <Button variant="ghost" size="icon" className="h-11 w-11" aria-label="Atualizar onda" onClick={recarregarTudo}>
              <RefreshCw className={cn(queryDaAba.isFetching && "animate-spin")} aria-hidden="true" />
            </Button>
          )}
        >
          <ResumoNumeros
            numeros={[
              { rotulo: "Esperado", valor: itensQuery.data ? fmtQtdOnda(totaisItens.esperado) : "—" },
              { rotulo: "Separado", valor: itensQuery.data ? fmtQtdOnda(totaisItens.separado) : "—" },
              { rotulo: "Conferido", valor: itensQuery.data ? fmtQtdOnda(totaisItens.conferido) : "—" },
            ]}
            contexto={ondaSelecionada
              ? [ondaSelecionada.parceiro_nome, ondaSelecionada.tipo_saida_descricao, ondaSelecionada.box_descricao && `Box ${ondaSelecionada.box_descricao}`, textoResponsaveis(ondaSelecionada.operadores)].filter(Boolean).join(" · ")
              : null}
          />
          <AlertasMovimento alertas={alertasDetalhe} />
          <Tabs value={activeTab} onValueChange={setActiveTab}>
            <TabsList className="sticky top-0 z-10 grid h-auto w-full grid-cols-4 rounded-none border-b border-border bg-background p-1">
              <TabsTrigger value="itens" className="h-11 px-1">Itens</TabsTrigger>
              <TabsTrigger value="separacao" className="h-11 px-1">{rotuloAba("Sep.", contagensAbas?.separacao)}</TabsTrigger>
              <TabsTrigger value="conferencia" className="h-11 px-1">{rotuloAba("Conf.", contagensAbas?.conferencia)}</TabsTrigger>
              <TabsTrigger value="info" className="h-11 px-1">Info</TabsTrigger>
            </TabsList>
            <AbasCelular render={abasDetalhe} />
          </Tabs>
        </DetalheMovimentoCelular>
      )}
      {detalheCelularAberto && (
        <BarraAcoesMovimento
          principal={acoesCelular.principal ? paraBarra(acoesCelular.principal) : null}
          demais={acoesCelular.demais.map(paraBarra)}
          executando={executando}
        />
      )}

      <PainelItemOnda
        item={itemAberto}
        pendencia={pendenciaItemAberto}
        onFechar={() => setItemAberto(null)}
        separacoes={separacaoQuery.data ?? []}
        conferencias={conferenciaQuery.data ?? []}
        carregando={separacaoQuery.isLoading || conferenciaQuery.isLoading}
        onLimparSeparacao={itemAberto && selectedId && pode(ACAO.ondaLimparSeparacaoItem)
          ? () => pedirLimparItem("limpar_separacao_item", itemAberto)
          : undefined}
        onLimparConferencia={itemAberto && selectedId && pode(ACAO.ondaLimparConferenciaItem)
          ? () => pedirLimparItem("limpar_conferencia_item", itemAberto)
          : undefined}
      />

      {confirmacao && (
        <ConfirmarAcaoOndaDialog
          aberto
          titulo={TEXTO_CONFIRMACAO[confirmacao.tipo].titulo(confirmacao)}
          descricao={TEXTO_CONFIRMACAO[confirmacao.tipo].descricao}
          rotulo={TEXTO_CONFIRMACAO[confirmacao.tipo].rotulo}
          destrutiva={TEXTO_CONFIRMACAO[confirmacao.tipo].destrutiva}
          carregando={confirmando}
          erro={erroConfirmacao}
          onConfirmar={executarConfirmacao}
          onFechar={() => { setConfirmacao(null); setErroConfirmacao(null); }}
        />
      )}

      <LiberarOndaResultadoDialog
        resultado={liberarResult}
        aberto={liberarDialogOpen}
        onFechar={() => setLiberarDialogOpen(false)}
        abastecidos={abastecimentosGerados}
        movId={liberarMovId}
        carregandoPulmao={loadingSaldoPulmao}
        abastecendoProduto={abastItemLoading}
        podeAbastecer={pode(ACAO.ondaAbastecer)}
        corteRestrito={corteRestrito}
        podeMapearPicking={can("web.dados-mestres.produtos", "READ")}
        podeVerTiposSaida={can("web.dados-mestres.tipos-saida", "READ")}
        onAbastecer={handleAbastecimentoItem}
        onCortar={handleOpenCorte}
        onMapearPicking={(produtoId) => { window.location.hash = `#/dados-mestres/produtos?produto=${encodeURIComponent(produtoId)}&aba=picking`; }}
        onAbastecimentoPreventivo={handleAbastecimentoPreventivo}
        onLiberarMesmoAssim={() => { setLiberarDialogOpen(false); if (liberarMovId) void handleLiberar(liberarMovId, true); }}
      />

      <CorteItemDialog
        item={corteItem}
        motivos={corteMotivos}
        motivoId={corteMotivoId}
        onMotivo={setCorteMotivoId}
        observacao={corteObservacao}
        onObservacao={setCorteObservacao}
        exigeObservacao={corteExigeObs}
        salvando={corteSaving}
        onConfirmar={handleConfirmarCorte}
        onFechar={() => setCorteItem(null)}
      />

      <PrioridadeOndaDialog
        aberto={!!prioridadeDialogId}
        valor={prioridadeValue}
        onValor={setPrioridadeValue}
        salvando={savingPrioridade}
        onSalvar={handleSavePrioridade}
        onFechar={() => setPrioridadeDialogId(null)}
      />

      {remocaoDoc && selectedId && (
        <RemoverDocumentoMovimentoModal
          open={!!remocaoDoc}
          onClose={() => setRemocaoDoc(null)}
          tipo="saida"
          movimentoId={selectedId}
          empresaId={empresaId ?? ""}
          documento={remocaoDoc}
          onSuccess={() => {
            recarregarTudo();
            ["saidas-lista", "movimento-documento-remocao"].forEach((q) => queryClient.invalidateQueries({ queryKey: [q] }));
          }}
        />
      )}

      <CancelarExcluirPedidosDialog
        open={!!cancelarExcluirOndaId}
        ondaId={cancelarExcluirOndaId}
        onClose={() => setCancelarExcluirOndaId(null)}
        onSuccess={(r) => {
          if (selectedId === r.dados.movimento_saida_id) fecharDetalhe();
          recarregarTudo();
        }}
      />

      <ResponsaveisOndaModal
        open={!!responsaveisMov}
        movimentoSaidaId={responsaveisMov?.id || null}
        numeroOnda={responsaveisMov?.numero || null}
        onClose={() => setResponsaveisMov(null)}
        onSuccess={recarregarTudo}
      />
    </div>
  );
}

/** As abas do celular precisam do elemento que rola no detalhe (lista virtual). */
function AbasCelular({ render }: { render: (scrollEl: HTMLElement | null) => React.ReactNode }) {
  const scrollEl = useScrollDetalhe();
  return <>{render(scrollEl)}</>;
}

/** Menu de ações da onda na lista do desktop (só as que valem no status e com permissão). */
function MenuAcoesOnda({ rotulo, acoes, executando, onAcao }: {
  rotulo: string;
  acoes: AcaoOnda[];
  executando: string | null;
  onAcao: (a: AcaoOnda) => void;
}) {
  if (acoes.length === 0) return null;
  const comuns = acoes.filter((a) => !ACAO_ONDA_DESTRUTIVA[a]);
  const destrutivas = acoes.filter((a) => ACAO_ONDA_DESTRUTIVA[a]);
  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <Button variant="ghost" size="icon" className="h-8 w-8 shrink-0" aria-label={`Ações da ${rotulo}`} disabled={!!executando}>
          {executando ? <Loader2 className="animate-spin" aria-hidden="true" /> : <MoreHorizontal aria-hidden="true" />}
        </Button>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end" className="w-60">
        {comuns.map((a) => <DropdownMenuItem key={a} onSelect={() => onAcao(a)}>{ROTULO_ACAO_ONDA[a]}</DropdownMenuItem>)}
        {comuns.length > 0 && destrutivas.length > 0 && <DropdownMenuSeparator />}
        {destrutivas.map((a) => (
          <DropdownMenuItem key={a} className="text-danger focus:text-danger" onSelect={() => onAcao(a)}>{ROTULO_ACAO_ONDA[a]}</DropdownMenuItem>
        ))}
      </DropdownMenuContent>
    </DropdownMenu>
  );
}
