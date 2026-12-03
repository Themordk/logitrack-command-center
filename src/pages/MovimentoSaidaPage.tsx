import { useState, useEffect, useCallback, useMemo, useRef } from "react";
import { EntregaPedidoBadge } from "@/components/situacao/SituacaoPedidoBadges";
import { IntegracaoDocumentoStatus } from "@/components/integracao/IntegracaoDocumentoStatus";
import { ENTREGAS_ORDEM, VISUAL_ENTREGA, textoResumoEntregaOnda } from "@/lib/situacaoPedido";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { usePermissions } from "@/contexts/PermissionsContext";
import { RemoverDocumentoMovimentoModal } from "@/components/movimentos/RemoverDocumentoMovimentoModal";
import { DocumentosRemovidosBloco } from "@/components/movimentos/DocumentosRemovidosBloco";
import { supabase } from "@/integrations/supabase/client";
import { useTenant } from "@/contexts/TenantContext";
import { useDebounce } from "@/hooks/useDebounce";
import { toast } from "sonner";
import { Loader2, ChevronLeft, ChevronRight, Package, MoreVertical, Search, AlertTriangle, X, Unlock, Lock, Ban, Eraser, Star, UserCog, Eye, Unlink, FileX } from "lucide-react";
import { AlertDialog, AlertDialogAction, AlertDialogCancel, AlertDialogContent, AlertDialogDescription, AlertDialogFooter, AlertDialogHeader, AlertDialogTitle } from "@/components/ui/alert-dialog";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Tooltip, TooltipContent, TooltipTrigger } from "@/components/ui/tooltip";
import { getRouteParam, clearRouteParam } from "@/lib/deepLinkParam";
// eslint-disable-next-line @typescript-eslint/no-unused-vars
import { Tabs, TabsList, TabsTrigger, TabsContent } from "@/components/ui/tabs";
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogDescription } from "@/components/ui/dialog";
import { cn } from "@/lib/utils";
import { OperadoresAtribuidos } from "@/components/movimentos/OperadoresAtribuidos";
import { ResponsaveisOndaModal } from "@/components/movimentos/ResponsaveisOndaModal";
import { CancelarExcluirPedidosDialog } from "@/components/ondas/CancelarExcluirPedidosDialog";
import { formatDateTime, formatDate } from "@/utils/dateTime";
import { parseError, parseRpcResult } from "@/lib/errorMapper";
import { ErpStatusBadge, erpBadgeApplies, atendeFiltroErp, OPCOES_FILTRO_ERP, type FiltroErp } from "@/components/movimentos/ErpStatusBadge";
import { useTenantHasErp } from "@/hooks/useTenantHasErp";
import { ChipPendenciaPicking } from "@/components/movimentos/ChipPendenciaPicking";
import { quantidadeAbastecimento } from "@/lib/pendenciasPickingService";
import {
  DETALHE_ONDA_ABAS_STALE_MS,
  DETALHE_ONDA_ITENS_STALE_MS,
  LISTA_ONDAS_STALE_MS,
  fetchConferenciaDetalheOnda,
  fetchDocumentosDetalheOnda,
  fetchItensDetalheOnda,
  fetchListaOndas,
  fetchSeparacaoDetalheOnda,
  invalidarOnda,
  invalidarTodasOndas,
  ondasKeys,
  prefetchItensDetalheOnda,
  revalidarSeAntigo,
  type FiltrosListaOndas,
} from "@/lib/ondaCarregamentoService";import type { AvisoLiberacao } from "@/lib/pendenciasPicking.types";
import { DescricaoCell } from "@/components/DescricaoCell";
import { useTableSort } from "@/hooks/useTableSort";
import { SortableTh } from "@/components/tabela/SortableTh";
import { useCorteAcesso } from "@/hooks/useCorteAcesso";
import { ACAO, usePodeExecutar } from "@/lib/acoesOperacao";

interface OndaCarregamentoItem {
  id: string;
  movimento_item_id: string;
  produto_id: string;
  sku: string;
  descricao: string;
  qtd_esperada: number;
  qtd_separada: number;
  qtd_cortada: number;
  qtd_conferida: number;
  status: string;
  motivo_descricao: string | null;
  auto_separacao: boolean;
}

const PRIORIDADE_OPTIONS = ["URGENTE", "ALTA", "NORMAL", "BAIXA"] as const;

/** Ondas em que o gestor ainda pode convocar operadores (antes da liberação inclusive). */
const STATUS_ONDA_COM_RESPONSAVEIS: string[] = ["CRIADA", "LIBERADO", "EM_PICKING", "SEPARADO", "EM_CONFERENCIA"];

const STATUS_MAP: Record<string, { label: string; class: string }> = {
  CRIADA: { label: "Criada", class: "bg-red-500/15 text-red-400 border-red-500/30" },
  LIBERADO: { label: "Liberada", class: "bg-orange-500/15 text-orange-400 border-orange-500/30" },
  EM_PICKING: { label: "Em Separação", class: "bg-yellow-500/15 text-yellow-400 border-yellow-500/30" },
  SEPARADO: { label: "Separado", class: "bg-lime-500/15 text-lime-400 border-lime-500/30" },
  EM_CONFERENCIA: { label: "Em Conferência", class: "bg-cyan-500/15 text-cyan-400 border-cyan-500/30" },
  CONFERIDO: { label: "Conferido", class: "bg-teal-500/15 text-teal-400 border-teal-500/30" },
  EM_CARREGAMENTO: { label: "Em Carregamento", class: "bg-sky-500/15 text-sky-400 border-sky-500/30" },
  CONCLUIDA: { label: "Concluída", class: "bg-blue-500/15 text-blue-400 border-blue-500/30" },
  CANCELADA: { label: "Cancelada", class: "bg-gray-500/15 text-gray-400 border-gray-500/30" },
};

interface MovSaida {
  id: string;
  /** S1: pior estado de integração dos pedidos da onda (movimento_saida.integracao_resumo). */
  integracao_resumo?: string | null;
  /** S2: pior situação de entrega dos pedidos e contadores (movimento_saida.entrega_*). */
  entrega_resumo?: string | null;
  entrega_total?: number;
  entrega_entregues?: number;
  integracao_docs_erro?: number;
  numero_onda: number;
  status: string;
  data_emissao: string;
  destino_carga: string;
  motorista: string;
  total_pedidos: number | null;
  peso_total: number | null;
  m3: number | null;
  prioridade: string | null;
  total_volume: number;
  observacao: string | null;
  box_id: string;
  rota_id: string;
  veiculo_id: string;
  empresa_id: string;
  parceiro_nome?: string;
  box_nome?: string;
  operadores_atribuidos?: string[];
  tipo_saida_descricao?: string;
  rota_descricao?: string | null;
  veiculo_placa?: string | null;
  operador_nome?: string | null;
  total_itens?: number;
  total_esperado?: number;
  total_separado?: number;
  total_conferido?: number;
  total_cortado?: number;
  updated_at?: string | null;
  docs_sem_nf?: number | null;
  qtd_sem_saldo?: number;
}

const truncate = (s: string | null | undefined, n = 35) =>
  s && s.length > n ? s.slice(0, n) + "…" : (s || "");

interface OcorrenciaItem {
  sku?: string;
  tipo?: string;
  descricao?: string;
  produto_id?: string;
  qtd_esperada?: number;
  saldo_picking?: number;
  endereco_picking?: string;
  endereco_picking_id?: string | null;
  qtd_faltante?: number;
  abastecimento_id?: string | null;
  saldo_pulmao?: number;
  enderecos_bloqueados?: Array<{
    endereco_id: string;
    codigo: string;
    situacao: string;
    saldo_disponivel: number;
  }>;
  // Shelf life
  shelf_exigido?: number;
  shelf_disponivel?: number;
  lotes_disponiveis?: Array<{
    lote: string;
    validade: string;
    dias_rest: number;
    qtd_disp: number;
    endereco: string;
  }>;
  [key: string]: any;
}

interface LiberarResult {
  sucesso: boolean;
  codigo?: string;
  avisos?: AvisoLiberacao[];
  libera_sem_saldo_picking?: boolean;
  itens_ja_cobertos?: number;
  mensagem: string;
  tipo_ocorrencia?: string;
  itens?: OcorrenciaItem[];
  ocorrencias?: OcorrenciaItem[];
  pdv?: {
    total_itens_pdv: number;
    total_auto_separados: number;
    total_parciais: number;
    total_sem_saldo: number;
    mensagem?: string;
  };
  todas_separadas?: boolean;
}

interface MotivoOcorrencia {
  id: string;
  descricao: string;
  exige_observacao?: boolean | null;
}

const normalizeOccurrenceType = (tipo?: string | null) => (tipo || "").trim().toUpperCase();
const isSaldoInsuficientePicking = (tipo?: string | null) => ["SALDO_PICKING_INSUFICIENTE", "SEM_SALDO_PICKING"].includes(normalizeOccurrenceType(tipo));
const isSemPickingMapeado = (tipo?: string | null) => normalizeOccurrenceType(tipo) === "SEM_PICKING_MAPEADO";
const isEnderecoBloqueado = (tipo?: string | null) => normalizeOccurrenceType(tipo) === "ESTOQUE_ENDERECO_BLOQUEADO";
const isShelfLifeInsuficiente = (tipo?: string | null) => normalizeOccurrenceType(tipo) === "SHELF_LIFE_INSUFICIENTE";

export function MovimentoSaidaPage() {
  const { tenantId, empresaId, armazemId, usuarioId } = useTenant();
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [selectedMov, setSelectedMov] = useState<MovSaida | null>(null);
  const [page, setPage] = useState(1);
  const pageSize = 20;

  const [filterDateFrom, setFilterDateFrom] = useState(() => new Date().toLocaleDateString("en-CA", { timeZone: "America/Fortaleza" }));
  const [filterDateTo, setFilterDateTo] = useState(() => new Date().toLocaleDateString("en-CA", { timeZone: "America/Fortaleza" }));
  const [filterOnda, setFilterOnda] = useState("");
  const [filterStatus, setFilterStatus] = useState("");
  const [filterErp, setFilterErp] = useState<FiltroErp>("");
  const [filterEntrega, setFilterEntrega] = useState<string>("");
  const [filterNumeroDocumento, setFilterNumeroDocumento] = useState("");
  const [filterTipoSaidaId, setFilterTipoSaidaId] = useState("");
  const [filterParceiroNome, setFilterParceiroNome] = useState("");
  const [filterVendedor, setFilterVendedor] = useState("");
  const [filterTransportador, setFilterTransportador] = useState("");

  const debouncedOnda = useDebounce(filterOnda, 400);
  const debouncedNumeroDocumento = useDebounce(filterNumeroDocumento, 400);
  const [filterNumeroNf, setFilterNumeroNf] = useState("");
  const debouncedNumeroNf = useDebounce(filterNumeroNf, 400);
  const debouncedParceiroNome = useDebounce(filterParceiroNome, 400);
  const debouncedVendedor = useDebounce(filterVendedor, 400);
  const debouncedTransportador = useDebounce(filterTransportador, 400);
  const [filterSku, setFilterSku] = useState("");
  const debouncedSku = useDebounce(filterSku, 400);
  const skuAtivo = debouncedSku.trim().toLowerCase();
  const skuScrollRef = useRef<string | null>(null);
  const [pendingOndaId, setPendingOndaId] = useState<string | null>(null);
  const [liberandoId, setLiberandoId] = useState<string | null>(null);
  const [retirandoId, setRetirandoId] = useState<string | null>(null);
  const [retirarConfirm, setRetirarConfirm] = useState<{ id: string; numero: number } | null>(null);

  const { can: canRemover } = usePermissions();
  const queryClientRemocao = useQueryClient();
  const podeRemoverDoc = canRemover("web.atividades.mov-saida.remover-documento", "EXECUTE");
  const pode = usePodeExecutar();
  const [remocaoDoc, setRemocaoDoc] = useState<{ id: string; numero: string; parceiro?: string } | null>(null);
  const [activeTab, setActiveTab] = useState("itens");

  const [actionMenuId, setActionMenuId] = useState<string | null>(null);
  const [itemActionMenuId, setItemActionMenuId] = useState<string | null>(null);

  // Liberar result dialog
  const [liberarResult, setLiberarResult] = useState<LiberarResult | null>(null);
  const [liberarDialogOpen, setLiberarDialogOpen] = useState(false);
  const [liberarMovId, setLiberarMovId] = useState<string | null>(null);

  // Delete confirm
  const [deleteConfirmId, setDeleteConfirmId] = useState<string | null>(null);
  const [deleting, setDeleting] = useState(false);

  // Priority dialog
  const [prioridadeDialogId, setPrioridadeDialogId] = useState<string | null>(null);
  const [prioridadeValue, setPrioridadeValue] = useState("");
  const [savingPrioridade, setSavingPrioridade] = useState(false);

  // Corte dialog
  const [corteItem, setCorteItem] = useState<OcorrenciaItem | null>(null);
  const [corteMotivos, setCorteMotivos] = useState<MotivoOcorrencia[]>([]);
  const [corteMotivoId, setCorteMotivoId] = useState("");
  const [corteSaving, setCorteSaving] = useState(false);
  const [corteObservacao, setCorteObservacao] = useState("");
  const corteAcesso = useCorteAcesso({ empresaId });
  const corteRestrito = !corteAcesso.loading && corteAcesso.exigeAutorizacao && !corteAcesso.podeCortarWeb;
  const corteExigeObs = !!corteMotivos.find((m) => m.id === corteMotivoId)?.exige_observacao;
  const [loadingSaldoPulmao, setLoadingSaldoPulmao] = useState(false);
  const [abastItemLoading, setAbastItemLoading] = useState<string | null>(null);

  // Limpar placeholders
  const [limparSepDialog, setLimparSepDialog] = useState<string | null>(null);
  const [limparConfDialog, setLimparConfDialog] = useState<string | null>(null);
  const [limparTotalLoading, setLimparTotalLoading] = useState(false);
  const [limparSepItemDialog, setLimparSepItemDialog] = useState<{ movId: string; produtoId: string } | null>(null);
  const [limparSepItemLoading, setLimparSepItemLoading] = useState(false);
  const [limparConfItemDialog, setLimparConfItemDialog] = useState<{ movId: string; produtoId: string } | null>(null);
  const [limparConfItemLoading, setLimparConfItemLoading] = useState(false);

  // Responsáveis da onda (convocação híbrida por etapa)
  const [responsaveisMov, setResponsaveisMov] = useState<{ id: string; numero: number } | null>(null);

  // Reset page when filters change
  useEffect(() => {
    setPage(1);
  }, [filterStatus, debouncedOnda, filterDateFrom, filterDateTo, debouncedNumeroDocumento, debouncedNumeroNf, debouncedSku, filterTipoSaidaId, debouncedParceiroNome, debouncedVendedor, debouncedTransportador, tenantId, empresaId]);

  // Tipo Saida options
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

  // Lista: uma chamada (rpc_ondas_carregamento_lista) já com tipo de saída do movimento,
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
  const total = listRows[0]?.total_registros ?? 0;
  const loading = listQuery.isLoading;
  const [abastecimentosGerados, setAbastecimentosGerados] = useState<Set<string>>(new Set());
  const abrirDialogAvisos = (resultado: LiberarResult, movId: string) => {
    setLiberarResult(resultado); setLiberarMovId(movId); setLiberarDialogOpen(true);
  };
  const abrirPickingProduto = (produtoId: string) => {
    window.location.hash = `#/dados-mestres/produtos?produto=${encodeURIComponent(produtoId)}&aba=picking`;
  };

  // Detalhe da onda: uma chamada por aba (rpc_onda_carregamento_detalhe). Itens ao
  // selecionar (traz status atual, pendências de saldo e contagens); as outras só quando
  // abertas. Separação/conferência mudam pelo coletor: as abas revalidam ao abrir.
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
    enabled: detalheHabilitado && activeTab === "separacao",
    staleTime: DETALHE_ONDA_ABAS_STALE_MS,
  });
  const conferenciaQuery = useQuery({
    queryKey: ondasKeys.secao(tenantId, selectedId, "conferencia"),
    queryFn: () => fetchConferenciaDetalheOnda(selectedId!),
    enabled: detalheHabilitado && activeTab === "conferencia",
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
  const abaAtualizando = !!selectedId && queryDaAba.isFetching && !queryDaAba.isLoading;
  const cabecalhoAoVivo = itensQuery.data?.cabecalho ?? null;
  const contagensAbas = itensQuery.data?.contagens ?? null;
  const pendencias = itensQuery.data?.pendencias ?? [];

  // Ao trocar de aba (ou de onda), a aba visível revalida se os dados tiverem mais de 5 s.
  useEffect(() => {
    if (!selectedId) return;
    revalidarSeAntigo(queryDaAba);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [activeTab, selectedId]);

  const movimentos: MovSaida[] = useMemo(() => {
    return listRows.map((r) => {
      // Na onda aberta, o cabeçalho lido agora pelo detalhe vence a lista (até 15 s atrás).
      const vivo = r.id === selectedId && cabecalhoAoVivo ? cabecalhoAoVivo : null;
      return {
        id: r.id,
        numero_onda: r.numero_onda,
        status: vivo?.status ?? r.status,
        data_emissao: r.data_emissao,
        destino_carga: "",
        motorista: r.motorista || "",
        total_pedidos: r.total_pedidos,
        peso_total: null,
        m3: null,
        prioridade: vivo?.prioridade ?? (r.prioridade || null),
        total_volume: 0,
        observacao: null,
        box_id: "",
        rota_id: "",
        veiculo_id: "",
        empresa_id: empresaId || "",
        parceiro_nome: r.parceiro_nome || "—",
        box_nome: r.box_descricao || "—",
        operadores_atribuidos: r.operadores,
        tipo_saida_descricao: vivo?.tipo_saida_descricao ?? r.tipo_saida_descricao ?? "",
        rota_descricao: r.rota_descricao || null,
        veiculo_placa: r.veiculo_placa || null,
        operador_nome: r.operador_nome || null,
        total_itens: r.total_itens,
        total_esperado: r.total_esperado,
        total_separado: r.total_separado,
        total_conferido: r.total_conferido,
        total_cortado: r.total_cortado,
        integracao_resumo: vivo?.integracao_resumo ?? r.integracao_resumo ?? null,
        docs_sem_nf: r.docs_sem_nf,
        qtd_sem_saldo: r.qtd_sem_saldo,
        entrega_resumo: r.entrega_resumo,
        entrega_total: r.entrega_total,
        entrega_entregues: r.entrega_entregues,
        integracao_docs_erro: r.integracao_docs_erro,
      };
    });
  }, [listRows, empresaId, selectedId, cabecalhoAoVivo]);

  // Mantém o cabeçalho/aba Informações da onda selecionada em sincronia com a lista
  // recarregada (status e totais mudam após limpezas, liberação, corte etc.).
  useEffect(() => {
    if (!selectedId) return;
    const atual = movimentos.find((m) => m.id === selectedId);
    if (atual) setSelectedMov(atual);
  }, [movimentos, selectedId]);

  const hasErp = useTenantHasErp(tenantId);

  const filteredMovimentos = useMemo(() => {
    if (!filterErp && !filterEntrega) return movimentos;
    return movimentos.filter((m) =>
      atendeFiltroErp(m.integracao_resumo, filterErp) && (!filterEntrega || m.entrega_resumo === filterEntrega));
  }, [movimentos, filterErp, filterEntrega]);

  /**
   * Depois de qualquer ação (e no botão Filtrar): nenhuma lista nem detalhe em cache
   * continua valendo. O que está na tela (lista + aba aberta) busca na hora; o resto
   * só quando for aberto. Garante que limpezas de separação/conferência, cortes,
   * liberações etc. apareçam sem dado antigo.
   */
  const fetchMovimentos = useCallback(() => {
    void invalidarTodasOndas(queryClientRemocao, tenantId);
  }, [queryClientRemocao, tenantId]);

  const tabItens = itensQuery.data?.itens ?? [];
  const tabSeparacao = separacaoQuery.data ?? [];
  const tabConferencia = conferenciaQuery.data ?? [];
  const tabDocs = useMemo(() => (documentosQuery.data ?? []).map((d) => ({ ...d, parceiro: d.parceiro || "—" })), [documentosQuery.data]);
  const sortItens = useTableSort(tabItens, "sku", undefined, selectedId);
  const sortSep = useTableSort(tabSeparacao, "sku", {
    operador: (r: { auto_separacao?: boolean; operador?: string | null }) => (r.auto_separacao ? "Auto PDV" : r.operador),
  }, selectedId);
  const sortConf = useTableSort(tabConferencia, "sku", undefined, selectedId);

  /** Ação numa onda específica: lista + detalhe dela (esteja ou não selecionada). */
  const loadTabData = useCallback((movId: string) => {
    void invalidarOnda(queryClientRemocao, tenantId, movId);
  }, [queryClientRemocao, tenantId]);

  const selectMov = (mov: MovSaida) => {
    if (mov.id === selectedId) {
      // Clicar de novo na onda aberta = "quero ver o atual": busca a aba visível agora.
      void queryDaAba.refetch();
      return;
    }
    setSelectedId(mov.id);
    setSelectedMov(mov);
  };

  // Pré-carrega a aba Itens ao parar o mouse (ou o foco) sobre o card.
  const prefetchTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const agendarPrefetch = (movId: string) => {
    if (prefetchTimer.current) clearTimeout(prefetchTimer.current);
    prefetchTimer.current = setTimeout(() => prefetchItensDetalheOnda(queryClientRemocao, tenantId, movId), 120);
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
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [tenantId]);

  useEffect(() => {
    if (!pendingOndaId) return;
    const mov = movimentos.find((m) => m.id === pendingOndaId);
    if (!mov) return;
    setPendingOndaId(null);
    selectMov(mov);
    setActiveTab("info");
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [pendingOndaId, movimentos]);


  const handleLiberar = async (movId: string, ignorarShelfLife = false) => {
    setActionMenuId(null);
    if (liberandoId) return;
    if (!usuarioId) {
      toast.error("Usuário não identificado na sessão. Faça login novamente.");
      return;
    }
    const mov = movimentos.find(m => m.id === movId);
    setLiberandoId(movId);
    try {
      const { data, error } = await supabase.rpc("liberar_onda_separacao" as any, {
        p_movimento_saida_id: movId,
        p_tenant_id: tenantId,
        p_empresa_id: mov?.empresa_id || empresaId,
        p_usuario_id: usuarioId,
        p_ignorar_shelf_life: ignorarShelfLife,
      });
      if (error) throw error;

      // A RPC retorna jsonb — Supabase entrega como objeto diretamente
      const result = parseRpcResult(data) as LiberarResult;

      if (result.sucesso) {
        const pdv = result.pdv;
        const cobertos = Number(result.itens_ja_cobertos || 0);
        const sufixoCobertos = cobertos > 0 ? ` (${cobertos} item(ns) já estavam cobertos por tarefas existentes)` : "";
        if (result.codigo === "LIBERADA_COM_AVISOS" && result.avisos?.length) {
          const sufixoPdv = pdv && pdv.total_itens_pdv > 0 ? ` — PDV: ${pdv.total_auto_separados} auto-separado(s), ${pdv.total_parciais} parcial(is), ${pdv.total_sem_saldo} sem saldo` : "";
          toast.warning(`Onda #${mov?.numero_onda || ""} liberada · ${result.avisos.length} item(ns) com pendência de picking/saldo${sufixoPdv}${sufixoCobertos}`, { duration: 8000, action: { label: "Ver itens", onClick: () => abrirDialogAvisos(result, movId) } });
        } else if (pdv && pdv.total_itens_pdv > 0) {
          toast.success(
            `${result.mensagem || "Liberado para separação!"} — PDV: ${pdv.total_auto_separados} auto-separado(s)` +
            (pdv.total_parciais > 0 ? `, ${pdv.total_parciais} parcial(is)` : "") +
            (pdv.total_sem_saldo > 0 ? `, ${pdv.total_sem_saldo} sem saldo` : "") +
            sufixoCobertos,
            { duration: 6000 }
          );
        } else {
          toast.success((result.mensagem || "Liberado para separação!") + sufixoCobertos);
        }
        fetchMovimentos();
        if (selectedId === movId) {
          const novoStatus = result.todas_separadas ? "SEPARADO" : "LIBERADO";
          setSelectedMov((prev) => prev ? { ...prev, status: novoStatus } : null);
        }
      } else if (result.codigo === "ONDA_STATUS_INVALIDO" || result.codigo === "ONDA_NAO_ENCONTRADA") {
        toast.error(result.mensagem || parseError(result, "liberar-onda").title);
        fetchMovimentos();
      } else if (result.ocorrencias?.length || result.tipo_ocorrencia) {
        setLiberarResult(result);
        setLiberarMovId(movId);
        setLiberarDialogOpen(true);

        if (isSaldoInsuficientePicking(result.tipo_ocorrencia) && result.itens?.length) {
          fetchSaldoPulmao(result.itens, "itens");
        }

        if (result.ocorrencias?.length) {
          const pickingOcs = result.ocorrencias.filter((oc) => isSaldoInsuficientePicking(oc.tipo) && oc.produto_id);
          if (pickingOcs.length > 0) {
            fetchSaldoPulmao(pickingOcs, "ocorrencias");
          }
        }
      } else {
        toast.error(result.mensagem || parseError(result, "liberar-onda").title);
      }
    } catch (err: any) {
      toast.error(parseError(err, "movimento-saida-page").title);
    } finally {
      setLiberandoId(null);
    }
  };

  const handleRetirar = async (movId: string) => {
    setActionMenuId(null);
    if (retirandoId) return;
    if (!usuarioId) {
      toast.error("Usuário não identificado na sessão. Faça login novamente.");
      return;
    }
    setRetirandoId(movId);
    try {
      const { data, error } = await (supabase as any).rpc("retirar_onda_separacao", {
        p_tenant_id: tenantId,
        p_movimento_saida_id: movId,
        p_usuario_id: usuarioId,
      });
      if (error) {
        toast.error(parseError(error, "retirar-onda").title);
        return;
      }
      const result = (data || {}) as { sucesso?: boolean; codigo?: string; mensagem?: string };
      if (result.sucesso) {
        toast.success(result.mensagem || "Onda retirada da separação.");
        setRetirarConfirm(null);
        fetchMovimentos();
        if (selectedId === movId) {
          setSelectedMov((prev) => prev ? { ...prev, status: "CRIADA" } : null);
        }
      } else {
        toast.error(result.mensagem || parseError(result, "retirar-onda").title);
        setRetirarConfirm(null);
      }
    } catch (err: any) {
      toast.error(parseError(err, "retirar-onda").title);
    } finally {
      setRetirandoId(null);
    }
  };

  const [cancelarResult, setCancelarResult] = useState<any>(null);
  // Cancelar onda e excluir pedidos (pedidos → status 99)
  const [cancelarExcluirOndaId, setCancelarExcluirOndaId] = useState<string | null>(null);

  const handleCancelarOnda = async () => {
    if (!deleteConfirmId || !tenantId) return;
    setDeleting(true);
    setCancelarResult(null);
    try {
      const { data, error } = await supabase.rpc("fn_cancelar_onda_carregamento" as any, {
        p_movimento_saida_id: deleteConfirmId,
        p_tenant_id: tenantId,
      });
      if (error) throw error;

      // fn_cancelar_onda_carregamento responde {success, message}; aceita também {sucesso, mensagem}.
      const ok = Boolean(data?.sucesso ?? data?.success);
      const mensagem: string | undefined = data?.mensagem ?? data?.message;

      if (!ok) {
        setCancelarResult({ mensagem: mensagem ?? "Não foi possível cancelar a onda." });
        toast.error(mensagem ?? parseError(data, "cancelar-onda-carregamento").title);
        return;
      }

      toast.success(mensagem || "Onda cancelada.");
      if (selectedId === deleteConfirmId) {
        setSelectedId(null);
        setSelectedMov(null);
      }
      setDeleteConfirmId(null);
      setCancelarResult(null);
      void invalidarTodasOndas(queryClientRemocao, tenantId);
      fetchMovimentos();
    } catch (err: any) {
      toast.error(parseError(err, "cancelar-onda-carregamento").title);
    } finally {
      setDeleting(false);
    }
  };


  const handleGerarAbastecimentoPreventivo = async () => {
    if (!liberarResult?.itens || !liberarMovId || !tenantId) return;
    try {
      const { data, error } = await supabase.rpc("gerar_abastecimento_preventivo" as any, {
        p_movimento_saida_id: liberarMovId,
        p_tenant_id: tenantId,
      });
      if (error) throw error;

      // A RPC retorna jsonb: { sucesso, codigo, mensagem, dados }
      const rpcData = data as any;
      if (!rpcData?.sucesso) {
        toast.error(parseError(rpcData, "gerar-abastecimento-preventivo").title);
        return;
      }

      toast.success(rpcData.mensagem || "Abastecimento preventivo gerado!");
      setLiberarDialogOpen(false);
      fetchMovimentos();
    } catch (err: any) {
      toast.error(parseError(err, "gerar-abastecimento-preventivo").title);
    }
  };


  const fetchSaldoPulmao = async (itens: OcorrenciaItem[], target: "itens" | "ocorrencias" = "itens") => {
    setLoadingSaldoPulmao(true);
    try {
      const produtoIds = itens.map(i => i.produto_id).filter(Boolean) as string[];
      if (produtoIds.length === 0) return;

      const { data: estoques } = await (supabase as any)
        .from("estoque_geral")
        .select("produto_id, quantidade_disponivel, endereco:endereco_id!inner(tipo_endereco)")
        .eq("tenant_id", tenantId)
        .in("produto_id", produtoIds)
        .eq("endereco.tipo_endereco", "PULMAO")
        .gt("quantidade_disponivel", 0);

      const saldoMap: Record<string, number> = {};
      (estoques || []).forEach((e: any) => {
        saldoMap[e.produto_id] = (saldoMap[e.produto_id] || 0) + Number(e.quantidade_disponivel);
      });

      setLiberarResult(prev => {
        if (!prev) return prev;
        const update = (arr?: OcorrenciaItem[]) => arr?.map(i => ({
          ...i,
          saldo_pulmao: i.produto_id ? (saldoMap[i.produto_id] || 0) : 0,
        }));
        return { ...prev, [target]: update(prev[target] as OcorrenciaItem[]) };
      });
    } catch (err: any) {
      console.error("Erro ao buscar saldo pulmão:", err);
    } finally {
      setLoadingSaldoPulmao(false);
    }
  };

  const handleAbastecimentoItem = async (item: OcorrenciaItem | AvisoLiberacao) => {
    if (!liberarMovId || !tenantId || !item.produto_id || abastItemLoading) return;
    const destino = item.endereco_picking_id;
    const armazemAtual = armazemId || localStorage.getItem("core_armazem_id");
    if (!destino || !armazemAtual) { toast.warning(!destino ? "Produto sem picking mapeado" : "Selecione um armazém."); return; }
    setAbastItemLoading(item.produto_id);
    try {
      const { data: origens, error: erroOrigem } = await supabase.from("estoque_geral")
        .select("endereco_id, quantidade_disponivel, endereco:endereco_id!inner(tipo_endereco, situacao, armazem_id)")
        .eq("tenant_id", tenantId).eq("empresa_id", empresaId || "").eq("produto_id", item.produto_id)
        .eq("endereco.tipo_endereco", "PULMAO").eq("endereco.armazem_id", armazemAtual)
        .in("endereco.situacao", ["LIVRE", "OCUPADO"]).gt("quantidade_disponivel", 0)
        .order("data_validade", { ascending: true, nullsFirst: false }).order("atualizado_em", { ascending: true }).order("id").limit(1);
      if (erroOrigem) throw erroOrigem;
      const origem = origens?.[0];
      const faltante = item.qtd_faltante ?? ("qtd_esperada" in item ? Math.max(0, Number(item.qtd_esperada || 0) - Number(item.saldo_picking || 0)) : 0);
      const quantidade = quantidadeAbastecimento(Number(faltante), Number(origem?.quantidade_disponivel || 0));
      if (!origem?.endereco_id || quantidade <= 0) { toast.warning("Sem saldo disponível no pulmão deste armazém."); return; }
      const { data, error } = await supabase.rpc("fn_gerar_abastecimento" as any, {
        p_tenant_id: tenantId,
        p_empresa_id: empresaId,
        p_armazem_id: armazemAtual,
        p_tipo: "CORRETIVO",
        p_usuario_id: usuarioId,
        p_simular: false,
        p_itens: [{ produto_id: item.produto_id, origem: origem.endereco_id, destino, quantidade }],
      });
      if (error) throw error;
      if (!data?.sucesso) {
        toast.error(parseError(data, "gerar-abastecimento-item").title);
        return;
      }
      toast.success(data.mensagem || "Abastecimento gerado para o item!");
      setAbastecimentosGerados(prev => new Set(prev).add(`${liberarMovId}:${item.produto_id}`));
      void invalidarTodasOndas(queryClientRemocao, tenantId);
      // Refresh saldo
      if (liberarResult?.itens) fetchSaldoPulmao(liberarResult.itens, "itens");
      if (liberarResult?.ocorrencias) {
        const pickingOcs = liberarResult.ocorrencias.filter((oc) => isSaldoInsuficientePicking(oc.tipo) && oc.produto_id);
        if (pickingOcs.length > 0) fetchSaldoPulmao(pickingOcs, "ocorrencias");
      }
    } catch (err: any) {
      toast.error(parseError(err, "movimento-saida-page").title);
    } finally {
      setAbastItemLoading(null);
    }
  };

  const handleOpenCorte = async (item: OcorrenciaItem) => {
    setCorteItem(item);
    setCorteMotivoId("");
    setCorteObservacao("");
    // Load motivos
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
    if (!corteItem.produto_id) {
      toast.error("Produto do item não identificado para realizar o corte.");
      return;
    }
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
      if (!r.sucesso) {
        toast.error(parseError(r, "movimento-saida-corte").title);
        return;
      }

      toast.success(r.mensagem ?? "Item cortado com sucesso!");
      void invalidarTodasOndas(queryClientRemocao, tenantId);
      setCorteItem(null);
      // Remove item from list
      setLiberarResult(prev => {
        if (!prev) return prev;
        return {
          ...prev,
          itens: prev.itens?.filter(i => i.produto_id !== corteItem.produto_id),
          ocorrencias: prev.ocorrencias?.filter(i => i.produto_id !== corteItem.produto_id),
        };
      });
    } catch (err: any) {
      toast.error(parseError(err, "movimento-saida-page").title);
    } finally {
      setCorteSaving(false);
    }
  };

  const handleSavePrioridade = async () => {
    if (!prioridadeDialogId || !prioridadeValue) return;
    setSavingPrioridade(true);
    try {
      const { error } = await (supabase as any).rpc("rpc_onda_definir_prioridade", {
        p_movimento_saida_id: prioridadeDialogId,
        p_prioridade: prioridadeValue,
      });
      if (error) throw error;
      toast.success("Prioridade atualizada!");
      setPrioridadeDialogId(null);
      fetchMovimentos();
      if (selectedId === prioridadeDialogId) {
        setSelectedMov((prev) => prev ? { ...prev, prioridade: prioridadeValue } : null);
      }
    } catch (err: any) {
      toast.error(parseError(err, "movimento-saida-page").title);
    } finally {
      setSavingPrioridade(false);
    }
  };

  const handleSearch = () => {
    setPage(1);
    fetchMovimentos();
  };

  const totalPages = Math.ceil(total / pageSize);
  const inputClass = "h-8 px-2 rounded-md border border-border bg-secondary/40 text-xs text-foreground outline-none focus:border-primary";

  return (
    <div className="flex flex-col flex-1 min-h-0 gap-3 animate-fade-in">
      <h1 className="text-lg font-bold text-foreground">Ondas de Carregamento</h1>

      {/* Filters */}
      <div className="flex items-end gap-3 flex-wrap">
        <div>
          <label className="block text-[10px] font-medium text-muted-foreground mb-1 uppercase">Data De</label>
          <input type="date" required value={filterDateFrom} onChange={(e) => { if (e.target.value) setFilterDateFrom(e.target.value); }} className={inputClass} />
        </div>
        <div>
          <label className="block text-[10px] font-medium text-muted-foreground mb-1 uppercase">Data Até</label>
          <input type="date" required value={filterDateTo} onChange={(e) => { if (e.target.value) setFilterDateTo(e.target.value); }} className={inputClass} />
        </div>
        <div>
          <label className="block text-[10px] font-medium text-muted-foreground mb-1 uppercase">Nº Onda</label>
          <input type="number" value={filterOnda} onChange={(e) => setFilterOnda(e.target.value)} placeholder="Nº" className={cn(inputClass, "w-20")} />
        </div>
        <div>
          <label className="block text-[10px] font-medium text-muted-foreground mb-1 uppercase">Status</label>
          <select value={filterStatus} onChange={(e) => setFilterStatus(e.target.value)} className={cn(inputClass, "w-36")}>
            <option value="">Todos</option>
            {Object.entries(STATUS_MAP).map(([k, v]) => (
              <option key={k} value={k}>{v.label}</option>
            ))}
          </select>
        </div>
        {hasErp && (
          <div>
            <label className="block text-[10px] font-medium text-muted-foreground mb-1 uppercase">Status ERP</label>
            <select value={filterErp} onChange={(e) => setFilterErp(e.target.value as FiltroErp)} className={cn(inputClass, "w-36")} aria-label="Status ERP">
              <option value="">Todos</option>
              {OPCOES_FILTRO_ERP.map((o) => <option key={o.valor} value={o.valor}>{o.rotulo}</option>)}
            </select>
          </div>
        )}
        <div>
          <label htmlFor="filtro-entrega-onda" className="block text-[10px] font-medium text-muted-foreground mb-1 uppercase">Entrega</label>
          <select id="filtro-entrega-onda" value={filterEntrega} onChange={(e) => setFilterEntrega(e.target.value)} className={cn(inputClass, "w-44")}>
            <option value="">Todas</option>
            {ENTREGAS_ORDEM.filter((e) => e !== "nao_se_aplica").map((e) => <option key={e} value={e}>{VISUAL_ENTREGA[e].rotulo}</option>)}
          </select>
        </div>
        <div>
          <label className="block text-[10px] font-medium text-muted-foreground mb-1 uppercase">Nº Documento</label>
          <input type="number" value={filterNumeroDocumento} onChange={(e) => setFilterNumeroDocumento(e.target.value)} placeholder="Nº" className={cn(inputClass, "w-24")} />
        </div>
        <div>
          <label htmlFor="filtro-nf-onda" className="block text-[10px] font-medium text-muted-foreground mb-1 uppercase">Nº NF</label>
          <input
            id="filtro-nf-onda"
            type="text"
            inputMode="numeric"
            value={filterNumeroNf}
            onChange={(e) => setFilterNumeroNf(e.target.value)}
            onKeyDown={(e) => { if (e.key === "Enter") handleSearch(); }}
            placeholder="Nº ou chave"
            title="Número da nota fiscal (com ou sem zeros à esquerda) ou chave de acesso de 44 dígitos"
            className={cn(inputClass, "w-28")}
          />
        </div>
        <div>
          <label htmlFor="filtro-sku-onda" className="block text-[10px] font-medium text-muted-foreground mb-1 uppercase">SKU</label>
          <input id="filtro-sku-onda" type="text" value={filterSku} onChange={(e) => setFilterSku(e.target.value)} placeholder="SKU" className={cn(inputClass, "w-24")} />
        </div>
        <div>
          <label className="block text-[10px] font-medium text-muted-foreground mb-1 uppercase">Tipo Saída</label>
          <select value={filterTipoSaidaId} onChange={(e) => setFilterTipoSaidaId(e.target.value)} className={cn(inputClass, "w-40")}>
            <option value="">Todos</option>
            {(tipoSaidaOptionsQuery.data || []).map((t) => (
              <option key={t.id} value={t.id}>{t.descricao}</option>
            ))}
          </select>
        </div>
        <div>
          <label htmlFor="filtro-parceiro-onda" className="block text-[10px] font-medium text-muted-foreground mb-1 uppercase">Parceiro</label>
          <input
            id="filtro-parceiro-onda"
            type="text"
            value={filterParceiroNome}
            onChange={(e) => setFilterParceiroNome(e.target.value)}
            onKeyDown={(e) => { if (e.key === "Enter") handleSearch(); }}
            placeholder="Nome"
            title="Razão social ou nome fantasia (parte do nome, sem diferenciar acentos) ou código ERP exato. Acha a onda por qualquer pedido dela."
            className={cn(inputClass, "w-40")}
          />
        </div>
        <div>
          <label className="block text-[10px] font-medium text-muted-foreground mb-1 uppercase">Vendedor</label>
          <input type="text" value={filterVendedor} onChange={(e) => setFilterVendedor(e.target.value)} placeholder="Nome" className={cn(inputClass, "w-32")} />
        </div>
        <div>
          <label className="block text-[10px] font-medium text-muted-foreground mb-1 uppercase">Transportador</label>
          <input type="text" value={filterTransportador} onChange={(e) => setFilterTransportador(e.target.value)} placeholder="Nome" className={cn(inputClass, "w-32")} />
        </div>
        <button onClick={handleSearch} className="h-8 px-3 rounded-md bg-primary text-primary-foreground text-xs font-medium hover:bg-primary/90 flex items-center gap-1">
          <Search size={12} /> Filtrar
        </button>
      </div>

      <div className="flex gap-3 flex-1 min-h-0">
        {/* Left panel */}
        <div className="w-80 shrink-0 card-surface flex flex-col">
          <div className="flex-1 overflow-auto">
            {loading ? (
              <div className="flex items-center justify-center py-8"><Loader2 size={16} className="animate-spin text-muted-foreground" /></div>
            ) : filteredMovimentos.length === 0 ? (
              <p className="text-xs text-muted-foreground text-center py-8 px-3">
                {debouncedNumeroNf.trim()
                  ? `Nenhuma onda com a NF ${debouncedNumeroNf.trim()} no período selecionado. Ajuste as datas para ampliar a busca.`
                  : debouncedSku.trim()
                    ? `Nenhuma onda com o SKU ${debouncedSku.trim()} no período selecionado. Ajuste as datas para ampliar a busca.`
                    : debouncedParceiroNome.trim()
                      ? `Nenhuma onda com o parceiro "${debouncedParceiroNome.trim()}" no período selecionado. Ajuste as datas para ampliar a busca.`
                      : "Nenhuma onda encontrada."}
              </p>
            ) : (
              filteredMovimentos.map((mov) => {
                const info = STATUS_MAP[mov.status] || { label: mov.status, class: "" };
                // Onda aberta: contagem ao vivo do detalhe; demais: a da lista.
                const semSaldo = mov.id === selectedId && itensQuery.data ? pendencias.length : (mov.qtd_sem_saldo ?? 0);
                return (
                  <div
                    key={mov.id}
                    className={cn("relative w-full text-left px-3 py-3 border-b border-border/50 hover:bg-secondary/50 transition-colors cursor-pointer", selectedId === mov.id && "bg-secondary/70")}
                    onClick={() => { cancelarPrefetch(); selectMov(mov); }}
                    onMouseEnter={() => agendarPrefetch(mov.id)}
                    onMouseLeave={cancelarPrefetch}
                  >
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-xs font-mono font-semibold text-foreground whitespace-nowrap">Onda #{mov.numero_onda}</span>
                      <div className="flex items-center gap-1 shrink-0">
                        <span className={cn("text-[10px] px-2 py-0.5 rounded-full border whitespace-nowrap", info.class)}>{info.label}</span>
                        <div className="relative">
                          <button
                            onClick={(e) => { e.stopPropagation(); setActionMenuId(actionMenuId === mov.id ? null : mov.id); }}
                            className="p-1 rounded hover:bg-secondary"
                          >
                            <MoreVertical size={14} className="text-muted-foreground" />
                          </button>
                          {actionMenuId === mov.id && (
                            <div className="absolute right-0 top-full mt-1 w-52 rounded-lg border border-border bg-card shadow-elevated z-50 overflow-hidden animate-fade-in">
                              {pode(ACAO.ondaLiberar) && (
                                <button
                                  onClick={(e) => { e.stopPropagation(); handleLiberar(mov.id); }}
                                  disabled={mov.status !== "CRIADA" || !!liberandoId}
                                  className="w-full text-left px-3 py-2 text-xs hover:bg-secondary disabled:opacity-30 disabled:cursor-not-allowed flex items-center gap-2"
                                >
                                  {liberandoId === mov.id ? <Loader2 size={13} className="animate-spin" /> : <Unlock size={13} />} Liberar para separação
                                </button>
                              )}
                              {pode(ACAO.ondaRetirar) && (
                                <button
                                  onClick={(e) => {
                                    e.stopPropagation();
                                    setActionMenuId(null);
                                    if (!usuarioId) { toast.error("Usuário não identificado na sessão. Faça login novamente."); return; }
                                    setRetirarConfirm({ id: mov.id, numero: mov.numero_onda });
                                  }}
                                  disabled={(mov.status !== "LIBERADO" && mov.status !== "EM_PICKING") || !!retirandoId}
                                  className="w-full text-left px-3 py-2 text-xs hover:bg-secondary disabled:opacity-30 disabled:cursor-not-allowed flex items-center gap-2"
                                >
                                  <Lock size={13} /> Retirar da separação
                                </button>
                              )}
                              {pode(ACAO.ondaCancelar) && (
                                <button
                                  onClick={(e) => {
                                    e.stopPropagation();
                                    setActionMenuId(null);
                                    setDeleteConfirmId(mov.id);
                                  }}
                                  className="w-full text-left px-3 py-2 text-xs text-destructive hover:bg-destructive/10 flex items-center gap-2"
                                >
                                  <Ban size={13} /> Cancelar onda
                                </button>
                              )}
                              {pode(ACAO.ondaCancelarExcluirDocumento) && (
                                <button
                                  onClick={(e) => {
                                    e.stopPropagation();
                                    setActionMenuId(null);
                                    setCancelarExcluirOndaId(mov.id);
                                  }}
                                  className="w-full text-left px-3 py-2 text-xs text-destructive hover:bg-destructive/10 flex items-center gap-2"
                                >
                                  <FileX size={13} /> Cancelar onda e excluir pedidos
                                </button>
                              )}
                              {(pode(ACAO.ondaLiberar) || pode(ACAO.ondaRetirar) || pode(ACAO.ondaCancelar) || pode(ACAO.ondaCancelarExcluirDocumento)) && (pode(ACAO.ondaLimparSeparacao) || pode(ACAO.ondaLimparConferencia)) && <div className="border-t border-border" />}
                              {pode(ACAO.ondaLimparSeparacao) && (
                                <button
                                  onClick={(e) => { e.stopPropagation(); setActionMenuId(null); setLimparSepDialog(mov.id); }}
                                  className="w-full text-left px-3 py-2 text-xs hover:bg-secondary flex items-center gap-2"
                                >
                                  <Eraser size={13} /> Limpar Separação Total
                                </button>
                              )}
                              {pode(ACAO.ondaLimparConferencia) && (
                                <button
                                  onClick={(e) => { e.stopPropagation(); setActionMenuId(null); setLimparConfDialog(mov.id); }}
                                  className="w-full text-left px-3 py-2 text-xs hover:bg-secondary flex items-center gap-2"
                                >
                                  <Eraser size={13} /> Limpar Conferência Total
                                </button>
                              )}
                              {(pode(ACAO.ondaLiberar) || pode(ACAO.ondaRetirar) || pode(ACAO.ondaCancelar) || pode(ACAO.ondaLimparSeparacao) || pode(ACAO.ondaLimparConferencia)) && (pode(ACAO.ondaPrioridade) || pode(ACAO.ondaResponsaveis)) && <div className="border-t border-border" />}
                              {pode(ACAO.ondaPrioridade) && (
                                <button
                                  onClick={(e) => {
                                    e.stopPropagation();
                                    setActionMenuId(null);
                                    setPrioridadeValue(mov.prioridade || "NORMAL");
                                    setPrioridadeDialogId(mov.id);
                                  }}
                                  className="w-full text-left px-3 py-2 text-xs hover:bg-secondary flex items-center gap-2"
                                >
                                  <Star size={13} /> Prioridade
                                </button>
                              )}
                              {pode(ACAO.ondaResponsaveis) && (
                                <button
                                  onClick={(e) => {
                                    e.stopPropagation();
                                    setActionMenuId(null);
                                    setResponsaveisMov({ id: mov.id, numero: mov.numero_onda });
                                  }}
                                  disabled={!STATUS_ONDA_COM_RESPONSAVEIS.includes(mov.status)}
                                  className="w-full text-left px-3 py-2 text-xs hover:bg-secondary disabled:opacity-30 disabled:cursor-not-allowed flex items-center gap-2"
                                >
                                  <UserCog size={13} /> Responsáveis da onda
                                </button>
                              )}
                            </div>
                          )}
                        </div>
                      </div>
                    </div>
                    {(hasErp || (mov.entrega_resumo && mov.entrega_resumo !== "nao_se_aplica") || mov.docs_sem_nf != null || semSaldo > 0 || (mov.integracao_docs_erro ?? 0) > 0) && (
                      <div className="flex flex-wrap items-center gap-1 mt-1.5">
                        {hasErp && <ErpStatusBadge resumo={mov.integracao_resumo} compact />}
                        {mov.entrega_resumo && mov.entrega_resumo !== "nao_se_aplica" && (
                          <EntregaPedidoBadge entrega={mov.entrega_resumo}
                            className="rounded-full"
                            complemento={textoResumoEntregaOnda(mov.entrega_total, mov.entrega_entregues)} />
                        )}
                        {mov.docs_sem_nf != null && (
                          <span
                            className="text-[10px] px-1.5 py-0.5 rounded-full border border-amber-500/30 bg-amber-500/15 text-amber-500 whitespace-nowrap"
                            title={`Modo de conferência pós-faturamento: ${mov.docs_sem_nf} pedido(s) sem NF autorizada. A onda não aparece na conferência do coletor até o ERP enviar a NF.`}
                          >
                            Aguardando NF
                          </span>
                        )}
                        {semSaldo > 0 && <span className="text-[10px] px-1.5 py-0.5 rounded-full border border-destructive/30 bg-destructive/15 text-destructive whitespace-nowrap">{semSaldo} sem saldo</span>}
                        {(mov.integracao_docs_erro ?? 0) > 0 && (
                          <span
                            className="text-[10px] px-1.5 py-0.5 rounded-full border border-destructive/30 bg-destructive/15 text-destructive whitespace-nowrap"
                            title={`${mov.integracao_docs_erro} pedido(s) desta onda com erro de integração no ERP. Veja quais em Informações › Documentos vinculados.`}
                          >
                            {mov.integracao_docs_erro} com erro ERP
                          </span>
                        )}
                      </div>
                    )}
                    <p className="text-xs text-muted-foreground mt-1 truncate" title={mov.parceiro_nome}>{truncate(mov.parceiro_nome, 35)}</p>
                    <OperadoresAtribuidos operadores={mov.operadores_atribuidos || []} />
                    <div className="flex items-center justify-between mt-0.5 gap-2">
                      <span className="text-xs text-muted-foreground truncate">Box: {mov.box_nome} • {formatDate(mov.data_emissao)}</span>
                      <span className="text-xs text-muted-foreground truncate max-w-[45%] text-right" title={mov.tipo_saida_descricao || ""}>
                        {mov.tipo_saida_descricao || "—"}
                      </span>
                    </div>
                  </div>
                );
              })
            )}
          </div>
          {totalPages > 1 && (
            <div className="flex items-center justify-between px-3 py-2 border-t border-border">
              <button onClick={() => setPage((p) => Math.max(1, p - 1))} disabled={page === 1} className="p-1 rounded hover:bg-secondary disabled:opacity-30"><ChevronLeft size={14} /></button>
              <span className="text-xs text-muted-foreground">{page}/{totalPages}</span>
              <button onClick={() => setPage((p) => Math.min(totalPages, p + 1))} disabled={page === totalPages} className="p-1 rounded hover:bg-secondary disabled:opacity-30"><ChevronRight size={14} /></button>
            </div>
          )}
        </div>

        {/* Right panel with tabs */}
        <div className="flex-1 card-surface flex flex-col overflow-hidden">
          {!selectedId ? (
            <div className="flex-1 flex flex-col items-center justify-center text-muted-foreground">
              <Package size={32} className="mb-2 opacity-40" />
              <p className="text-sm">Selecione uma onda para ver os detalhes</p>
            </div>
          ) : (
            <Tabs value={activeTab} onValueChange={setActiveTab} className="flex flex-col flex-1 min-h-0 overflow-hidden">
              {/* Mesmo padrão visual das abas de Movimentos de Entrada */}
              <TabsList className="w-full shrink-0 border-b border-border rounded-none bg-transparent px-3 pt-2">
                <TabsTrigger value="itens" className="flex-1">Itens</TabsTrigger>
                <TabsTrigger value="separacao" className="flex-1">
                  Separação{contagensAbas ? <span className="ml-1 text-xs text-muted-foreground">({contagensAbas.separacao})</span> : null}
                </TabsTrigger>
                <TabsTrigger value="conferencia" className="flex-1">
                  Conferência{contagensAbas ? <span className="ml-1 text-xs text-muted-foreground">({contagensAbas.conferencia})</span> : null}
                </TabsTrigger>
                <TabsTrigger value="info" className="flex-1">Informações</TabsTrigger>
                <span className="w-5 shrink-0 flex items-center justify-center" title={abaAtualizando ? "Atualizando com os dados mais recentes…" : undefined}>
                  {abaAtualizando && <Loader2 size={12} className="animate-spin text-muted-foreground" />}
                </span>
              </TabsList>

              <TabsContent value="itens" className="flex-1 overflow-auto m-0">
                {itensQuery.isLoading ? (
                  <div className="flex items-center justify-center py-12"><Loader2 size={20} className="animate-spin text-muted-foreground" /></div>
                ) : itensQuery.isError ? (
                  <ErroAbaDetalhe erro={itensQuery.error} onTentar={() => itensQuery.refetch()} />
                ) : (
                  <>
                <table className="w-full text-sm">
                  <thead>
                    <tr className="border-b border-border bg-secondary/30 sticky top-0">
                      <SortableTh label="SKU" sortKey="sku" activeKey={sortItens.sortKey} dir={sortItens.sortDir} onSort={sortItens.toggleSort} align="left" className="px-3 py-2 text-xs font-medium text-muted-foreground" />
                      <SortableTh label="Descrição" sortKey="descricao" activeKey={sortItens.sortKey} dir={sortItens.sortDir} onSort={sortItens.toggleSort} align="left" className="px-3 py-2 text-xs font-medium text-muted-foreground" />
                      <SortableTh label="Esperada" sortKey="qtd_esperada" activeKey={sortItens.sortKey} dir={sortItens.sortDir} onSort={sortItens.toggleSort} align="right" className="px-3 py-2 text-xs font-medium text-muted-foreground" />
                      <SortableTh label="Separada" sortKey="qtd_separada" activeKey={sortItens.sortKey} dir={sortItens.sortDir} onSort={sortItens.toggleSort} align="right" className="px-3 py-2 text-xs font-medium text-muted-foreground" />
                      <SortableTh label="Conferida" sortKey="qtd_conferida" activeKey={sortItens.sortKey} dir={sortItens.sortDir} onSort={sortItens.toggleSort} align="right" className="px-3 py-2 text-xs font-medium text-muted-foreground" />
                      <SortableTh label="Cortada" sortKey="qtd_cortada" activeKey={sortItens.sortKey} dir={sortItens.sortDir} onSort={sortItens.toggleSort} align="right" className="px-3 py-2 text-xs font-medium text-muted-foreground" />
                      <SortableTh label="Status" sortKey="status" activeKey={sortItens.sortKey} dir={sortItens.sortDir} onSort={sortItens.toggleSort} align="left" className="px-3 py-2 text-xs font-medium text-muted-foreground" />
                      <th className="px-3 py-2 text-center text-xs font-medium text-muted-foreground uppercase w-10">Opções</th>
                    </tr>
                  </thead>
                  <tbody>
                    {sortItens.sortedRows.map((item: any, i: number) => (
                      <tr
                        key={item.movimento_item_id || i}
                        ref={skuAtivo && String(item.sku ?? "").toLowerCase() === skuAtivo ? (el) => { if (el && skuScrollRef.current !== `${selectedId}:${skuAtivo}`) { skuScrollRef.current = `${selectedId}:${skuAtivo}`; el.scrollIntoView({ block: "center" }); } } : undefined}
                        className={cn("border-b border-border/50", skuAtivo && String(item.sku ?? "").toLowerCase() === skuAtivo && "bg-primary/10")}
                      >
                        <td className="px-3 py-2 font-mono text-xs text-foreground">{item.sku}</td>
                        <td className="px-3 py-2 text-xs text-foreground"><DescricaoCell text={item.descricao} /></td>
                        <td className="px-3 py-2 text-right text-foreground">{Number(item.qtd_esperada)}</td>
                        <td className="px-3 py-2 text-right text-muted-foreground">{Number(item.qtd_separada || 0)}</td>
                        <td className="px-3 py-2 text-right text-muted-foreground">{Number(item.qtd_conferida || 0)}</td>
                        <td className="px-3 py-2 text-right text-muted-foreground">{Number(item.qtd_cortada || 0)}</td>
                        <td className="px-3 py-2 text-xs">
                          {item.auto_separacao && (
                            <span className="text-[10px] px-2 py-0.5 rounded-full border bg-purple-500/15 text-purple-400 border-purple-500/30 mr-1">
                              PDV
                            </span>
                          )}
                          {item.status ? (
                            <span className={cn("text-[10px] px-2 py-0.5 rounded-full border",
                              item.status === "PENDENTE" ? "bg-red-500/15 text-red-400 border-red-500/30" :
                              item.status === "EM_SEPARACAO" ? "bg-orange-500/15 text-orange-400 border-orange-500/30" :
                              item.status === "EM_CONFERENCIA" ? "bg-yellow-500/15 text-yellow-400 border-yellow-500/30" :
                              item.status === "CONCLUIDA" || item.status === "FINALIZADA" ? "bg-blue-500/15 text-blue-400 border-blue-500/30" :
                              item.status === "CANCELADA" ? "bg-gray-500/15 text-gray-400 border-gray-500/30" :
                              "bg-cyan-500/15 text-cyan-400 border-cyan-500/30"
                            )}>{item.status}</span>
                          ) : "—"}
                          {pendencias.filter(p => p.movimento_saida_item_id === item.movimento_item_id || p.movimento_saida_item_id === item.id).map(p => <Tooltip key={p.tarefa_id}><TooltipTrigger asChild><span className="inline-flex ml-1"><ChipPendenciaPicking situacao={p.situacao_saldo} /></span></TooltipTrigger><TooltipContent>{p.endereco || "Sem picking"} · Pulmão: {Number(p.saldo_pulmao).toLocaleString("pt-BR")} un{p.abastecimento_pendente ? " · abastecimento em andamento" : ""}</TooltipContent></Tooltip>)}
                        </td>
                        <td className="px-3 py-2 text-center relative">
                          {(pode(ACAO.ondaLimparSeparacaoItem) || pode(ACAO.ondaLimparConferenciaItem)) && (
                            <button
                              onClick={() => setItemActionMenuId(itemActionMenuId === (item.movimento_item_id || i) ? null : (item.movimento_item_id || i))}
                              className="p-1 rounded hover:bg-secondary"
                              aria-label="Opções do item"
                            >
                              <MoreVertical size={14} className="text-muted-foreground" />
                            </button>
                          )}
                          {itemActionMenuId === (item.movimento_item_id || i) && (
                            <div className="absolute right-0 top-full mt-1 w-52 rounded-lg border border-border bg-card shadow-elevated z-50 overflow-hidden animate-fade-in">
                              {pode(ACAO.ondaLimparSeparacaoItem) && (
                                <button
                                  onClick={() => { setItemActionMenuId(null); setLimparSepItemDialog({ movId: selectedId!, produtoId: item.produto_id }); }}
                                  className="w-full text-left px-3 py-2 text-xs hover:bg-secondary"
                                >
                                  Limpar Separação Item
                                </button>
                              )}
                              {pode(ACAO.ondaLimparConferenciaItem) && (
                                <button
                                  onClick={() => { setItemActionMenuId(null); setLimparConfItemDialog({ movId: selectedId!, produtoId: item.produto_id }); }}
                                  className="w-full text-left px-3 py-2 text-xs hover:bg-secondary"
                                >
                                  Limpar Conferência Item
                                </button>
                              )}
                            </div>
                          )}
                        </td>
                      </tr>
                    ))}
                    {tabItens.length === 0 && (
                      <tr><td colSpan={8} className="text-center py-8 text-xs text-muted-foreground">Sem itens</td></tr>
                    )}
                  </tbody>
                </table>
                  </>
                )}
              </TabsContent>

              <TabsContent value="separacao" className="flex-1 overflow-auto m-0">
                {separacaoQuery.isLoading ? (
                  <div className="flex items-center justify-center py-12"><Loader2 size={20} className="animate-spin text-muted-foreground" /></div>
                ) : separacaoQuery.isError ? (
                  <ErroAbaDetalhe erro={separacaoQuery.error} onTentar={() => separacaoQuery.refetch()} />
                ) : (
                  <>
                <table className="w-full text-sm">
                  <thead>
                    <tr className="border-b border-border bg-secondary/30 sticky top-0">
                      <SortableTh label="SKU" sortKey="sku" activeKey={sortSep.sortKey} dir={sortSep.sortDir} onSort={sortSep.toggleSort} align="left" className="px-3 py-2 text-xs font-medium text-muted-foreground" />
                      <SortableTh label="Descrição" sortKey="descricao" activeKey={sortSep.sortKey} dir={sortSep.sortDir} onSort={sortSep.toggleSort} align="left" className="px-3 py-2 text-xs font-medium text-muted-foreground" />
                      <SortableTh label="Operador" sortKey="operador" activeKey={sortSep.sortKey} dir={sortSep.sortDir} onSort={sortSep.toggleSort} align="left" className="px-3 py-2 text-xs font-medium text-muted-foreground" />
                      <SortableTh label="Qtd" sortKey="quantidade_executada" activeKey={sortSep.sortKey} dir={sortSep.sortDir} onSort={sortSep.toggleSort} align="right" className="px-3 py-2 text-xs font-medium text-muted-foreground" />
                      <SortableTh label="Lote" sortKey="lote" activeKey={sortSep.sortKey} dir={sortSep.sortDir} onSort={sortSep.toggleSort} align="left" className="px-3 py-2 text-xs font-medium text-muted-foreground" />
                      <SortableTh label="Status" sortKey="status" activeKey={sortSep.sortKey} dir={sortSep.sortDir} onSort={sortSep.toggleSort} align="left" className="px-3 py-2 text-xs font-medium text-muted-foreground" />
                      <SortableTh label="Concluído" sortKey="concluido_em" activeKey={sortSep.sortKey} dir={sortSep.sortDir} onSort={sortSep.toggleSort} align="left" className="px-3 py-2 text-xs font-medium text-muted-foreground" />
                    </tr>
                  </thead>
                  <tbody>
                    {sortSep.sortedRows.map((item: any, i: number) => (
                      <tr key={item.tarefa_execucao_id || i} className="border-b border-border/50">
                        <td className="px-3 py-2 font-mono text-xs text-foreground">{item.sku}</td>
                        <td className="px-3 py-2 text-xs text-foreground"><DescricaoCell text={item.descricao} /></td>
                        <td className="px-3 py-2 text-xs text-muted-foreground">
                          {item.auto_separacao ? (
                            <span className="text-[10px] px-2 py-0.5 rounded-full border bg-purple-500/15 text-purple-400 border-purple-500/30">
                              Auto PDV
                            </span>
                          ) : (
                            item.operador || "—"
                          )}
                        </td>
                        <td className="px-3 py-2 text-right text-foreground">{Number(item.quantidade_executada)}</td>
                        <td className="px-3 py-2 text-xs text-muted-foreground">{item.lote || "—"}</td>
                        <td className="px-3 py-2 text-xs">{item.status || "—"}</td>
                        <td className="px-3 py-2 text-xs text-muted-foreground">{formatDateTime(item.concluido_em)}</td>
                      </tr>
                    ))}
                    {tabSeparacao.length === 0 && (
                      <tr><td colSpan={7} className="text-center py-8 text-xs text-muted-foreground">Sem dados de separação</td></tr>
                    )}
                  </tbody>
                </table>
                  </>
                )}
              </TabsContent>

              <TabsContent value="conferencia" className="flex-1 overflow-auto m-0">
                {conferenciaQuery.isLoading ? (
                  <div className="flex items-center justify-center py-12"><Loader2 size={20} className="animate-spin text-muted-foreground" /></div>
                ) : conferenciaQuery.isError ? (
                  <ErroAbaDetalhe erro={conferenciaQuery.error} onTentar={() => conferenciaQuery.refetch()} />
                ) : (
                  <>
                <table className="w-full text-sm">
                  <thead>
                    <tr className="border-b border-border bg-secondary/30 sticky top-0">
                      <SortableTh label="SKU" sortKey="sku" activeKey={sortConf.sortKey} dir={sortConf.sortDir} onSort={sortConf.toggleSort} align="left" className="px-3 py-2 text-xs font-medium text-muted-foreground" />
                      <SortableTh label="Descrição" sortKey="descricao_sku" activeKey={sortConf.sortKey} dir={sortConf.sortDir} onSort={sortConf.toggleSort} align="left" className="px-3 py-2 text-xs font-medium text-muted-foreground" />
                      <SortableTh label="Qtd" sortKey="quantidade_executada" activeKey={sortConf.sortKey} dir={sortConf.sortDir} onSort={sortConf.toggleSort} align="right" className="px-3 py-2 text-xs font-medium text-muted-foreground" />
                      <SortableTh label="Lote" sortKey="lote" activeKey={sortConf.sortKey} dir={sortConf.sortDir} onSort={sortConf.toggleSort} align="left" className="px-3 py-2 text-xs font-medium text-muted-foreground" />
                      <SortableTh label="Operador" sortKey="login" activeKey={sortConf.sortKey} dir={sortConf.sortDir} onSort={sortConf.toggleSort} align="left" className="px-3 py-2 text-xs font-medium text-muted-foreground" />
                      <SortableTh label="Endereço" sortKey="endereco" activeKey={sortConf.sortKey} dir={sortConf.sortDir} onSort={sortConf.toggleSort} align="left" className="px-3 py-2 text-xs font-medium text-muted-foreground" />
                      <SortableTh label="Concluído" sortKey="concluido_em" activeKey={sortConf.sortKey} dir={sortConf.sortDir} onSort={sortConf.toggleSort} align="left" className="px-3 py-2 text-xs font-medium text-muted-foreground" />
                    </tr>
                  </thead>
                  <tbody>
                    {sortConf.sortedRows.map((item: any, i: number) => (
                      <tr key={item.tarefa_execucao_id || i} className="border-b border-border/50">
                        <td className="px-3 py-2 font-mono text-xs text-foreground">{item.sku}</td>
                        <td className="px-3 py-2 text-xs text-foreground">{item.descricao_sku}</td>
                        <td className="px-3 py-2 text-right text-foreground">{Number(item.quantidade_executada)}</td>
                        <td className="px-3 py-2 text-xs text-muted-foreground">{item.lote || "—"}</td>
                        <td className="px-3 py-2 text-xs text-muted-foreground">{item.login || "—"}</td>
                        <td className="px-3 py-2 text-xs text-muted-foreground">{item.endereco || "—"}</td>
                        <td className="px-3 py-2 text-xs text-muted-foreground">{formatDateTime(item.concluido_em)}</td>
                      </tr>
                    ))}
                    {tabConferencia.length === 0 && (
                      <tr><td colSpan={7} className="text-center py-8 text-xs text-muted-foreground">Sem dados de conferência</td></tr>
                    )}
                  </tbody>
                </table>
                  </>
                )}
              </TabsContent>

              <TabsContent value="info" className="flex-1 overflow-auto m-0 p-4 space-y-4">
                {documentosQuery.isLoading ? (
                  <div className="flex items-center justify-center py-12"><Loader2 size={20} className="animate-spin text-muted-foreground" /></div>
                ) : documentosQuery.isError ? (
                  <ErroAbaDetalhe erro={documentosQuery.error} onTentar={() => documentosQuery.refetch()} />
                ) : (
                  <>
                {selectedMov && (
                  <>
                    <div>
                      <div className="flex items-center justify-between mb-2">
                        <h3 className="text-xs font-semibold text-foreground uppercase">Dados do Movimento</h3>
                        {hasErp && (erpBadgeApplies(selectedMov.integracao_resumo) || selectedMov.status === "EXPORTADA_ERP") && (
                          <div className="flex items-center gap-2">
                            <ErpStatusBadge resumo={selectedMov.integracao_resumo} />
                            {selectedMov.status === "EXPORTADA_ERP" && selectedMov.updated_at && (
                              <span className="text-[10px] text-muted-foreground">
                                exportada em {formatDate(selectedMov.updated_at)}
                              </span>
                            )}
                          </div>
                        )}
                      </div>
                      <div className="grid grid-cols-3 gap-3">
                        {[
                          ["Nº Onda", `#${selectedMov.numero_onda}`],
                          ["Status", STATUS_MAP[selectedMov.status]?.label || selectedMov.status],
                          ["Tipo de Saída", selectedMov.tipo_saida_descricao || "—"],
                          ["Parceiro", selectedMov.parceiro_nome || "—"],
                          ["Data Emissão", formatDate(selectedMov.data_emissao)],
                          ["Prioridade", selectedMov.prioridade || "—"],
                          ["Box", selectedMov.box_nome || "—"],
                          ["Rota", selectedMov.rota_descricao || "—"],
                          ["Placa Veículo", selectedMov.veiculo_placa || "—"],
                          ["Motorista", selectedMov.motorista || "—"],
                          ["Operador", selectedMov.operador_nome || "—"],
                          ["Destino", selectedMov.destino_carga || "—"],
                          ["Total Pedidos", String(selectedMov.total_pedidos || 0)],
                          ["Total de Itens", String(selectedMov.total_itens || 0)],
                          ["Total Volumes", String(selectedMov.total_volume)],
                          ["Total Esperado", Number(selectedMov.total_esperado || 0).toLocaleString("pt-BR")],
                          ["Total Separado", Number(selectedMov.total_separado || 0).toLocaleString("pt-BR")],
                          ["Total Conferido", Number(selectedMov.total_conferido || 0).toLocaleString("pt-BR")],
                          ["Total Cortado", Number(selectedMov.total_cortado || 0).toLocaleString("pt-BR")],
                          ["Peso Total", selectedMov.peso_total ? `${Number(selectedMov.peso_total).toFixed(2)} kg` : "—"],
                          ["M³", selectedMov.m3 ? Number(selectedMov.m3).toFixed(3) : "—"],
                          ["Observação", selectedMov.observacao || "—"],
                        ].map(([label, value]) => (
                          <div key={label} className="p-2 rounded-md bg-secondary/30 border border-border/50">
                            <p className="text-[10px] text-muted-foreground uppercase">{label}</p>
                            <p className="text-xs text-foreground mt-0.5">{value}</p>
                          </div>
                        ))}
                      </div>
                    </div>

                    <div>
                      <h3 className="text-xs font-semibold text-foreground uppercase mb-2">Documentos Vinculados</h3>
                      <table className="w-full text-sm">
                        <thead>
                          <tr className="border-b border-border bg-secondary/30">
                            <th className="px-3 py-2 text-left text-xs font-medium text-muted-foreground uppercase">Ordem</th>
                            <th className="px-3 py-2 text-left text-xs font-medium text-muted-foreground uppercase">Nº Pedido</th>
                            <th className="px-3 py-2 text-left text-xs font-medium text-muted-foreground uppercase">Nota Fiscal</th>
                            <th className="px-3 py-2 text-left text-xs font-medium text-muted-foreground uppercase">Data Emissão</th>
                            <th className="px-3 py-2 text-left text-xs font-medium text-muted-foreground uppercase">Parceiro</th>
                            <th className="px-3 py-2 text-left text-xs font-medium text-muted-foreground uppercase">Vendedor</th>
                            <th className="px-3 py-2 text-right text-xs font-medium text-muted-foreground uppercase">Valor</th>
                            <th className="px-3 py-2 text-left text-xs font-medium text-muted-foreground uppercase">Integração</th>
                            <th className={cn("px-3 py-2 text-center text-xs font-medium text-muted-foreground uppercase", podeRemoverDoc ? "w-20" : "w-12")}>Ações</th>
                          </tr>
                        </thead>
                        <tbody>
                          {tabDocs.map((doc: any, i: number) => {
                            const nfTexto = doc.numero_nf ? (doc.serie_nf ? `${doc.numero_nf}/${doc.serie_nf}` : String(doc.numero_nf)) : null;
                            const nfDigitos = debouncedNumeroNf.replace(/\D/g, "");
                            const nfMatch = !!nfDigitos && (nfDigitos.length === 44
                              ? String(doc.chave_nfe ?? "").replace(/\D/g, "") === nfDigitos
                              : String(doc.numero_nf ?? "").replace(/^0+/, "") === nfDigitos.replace(/^0+/, ""));
                            const nfCell = (
                              <span className="inline-flex items-center gap-1.5">
                                <span className="font-mono">{nfTexto ?? "—"}</span>
                                {nfTexto && doc.nf_situacao && doc.nf_situacao !== "AUTORIZADA" && (
                                  <Badge variant={doc.nf_situacao === "CANCELADA" ? "destructive" : "secondary"} className="text-[9px] px-1.5 py-0">
                                    {doc.nf_situacao}
                                  </Badge>
                                )}
                              </span>
                            );
                            return (
                            <tr key={doc.documento_saida_id || i} className={cn("border-b border-border/50", nfMatch && "bg-primary/10")}>
                              <td className="px-3 py-2 text-xs text-foreground">{doc.ordem}</td>
                              <td className="px-3 py-2 font-mono text-xs text-foreground">{doc.numero_pedido}</td>
                              <td className="px-3 py-2 text-xs text-foreground">
                                {doc.chave_nfe ? (
                                  <Tooltip>
                                    <TooltipTrigger asChild><span className="cursor-help">{nfCell}</span></TooltipTrigger>
                                    <TooltipContent><span className="font-mono text-xs">{doc.chave_nfe}</span></TooltipContent>
                                  </Tooltip>
                                ) : nfCell}
                              </td>
                              <td className="px-3 py-2 text-xs text-muted-foreground">{formatDate(doc.data_emissao)}</td>
                              <td className="px-3 py-2 text-xs text-foreground">{doc.parceiro}</td>
                              <td className="px-3 py-2 text-xs text-foreground max-w-[180px] truncate" title={doc.vendedor ?? undefined}>
                                {doc.vendedor || "—"}
                              </td>
                              <td className="px-3 py-2 text-right font-mono text-xs text-foreground">{doc.valor_pedido ? Number(doc.valor_pedido).toLocaleString("pt-BR", { style: "currency", currency: "BRL" }) : "—"}</td>
                              <td className="px-3 py-2"><IntegracaoDocumentoStatus integracao={doc.integracao} /></td>
                              <td className="px-3 py-1 text-center">
                                <Button
                                  variant="ghost"
                                  size="icon"
                                  className="h-7 w-7"
                                  title="Ver detalhes do documento de saída"
                                  aria-label="Ver detalhes do documento de saída"
                                  disabled={!doc.documento_saida_id}
                                  onClick={() => { window.location.hash = `#/atividades/saidas?detalhe=${doc.documento_saida_id}&origem=mov-saida&onda=${selectedMov?.id ?? selectedId}`; }}
                                >
                                  <Eye size={14} />
                                </Button>
                                {podeRemoverDoc && (() => {
                                  const statusOk = ["CRIADA", "LIBERADO", "EM_PICKING", "SEPARADO"].includes(selectedMov?.status ?? "");
                                  const motivo = !statusOk
                                    ? "Só é possível remover até SEPARADO (antes da conferência)"
                                    : tabDocs.length <= 1 ? "Único pedido da onda. Use Cancelar onda" : null;
                                  return (
                                    <Tooltip>
                                      <TooltipTrigger asChild>
                                        <span className="inline-flex">
                                          <Button
                                            variant="ghost" size="icon" className="h-8 w-8"
                                            aria-label="Remover pedido da onda"
                                            disabled={!!motivo || !doc.documento_saida_id}
                                            onClick={() => setRemocaoDoc({ id: doc.documento_saida_id, numero: String(doc.numero_pedido), parceiro: doc.parceiro })}
                                          >
                                            <Unlink size={14} />
                                          </Button>
                                        </span>
                                      </TooltipTrigger>
                                      <TooltipContent>{motivo ?? "Remover pedido da onda"}</TooltipContent>
                                    </Tooltip>
                                  );
                                })()}
                              </td>
                            </tr>
                            );
                          })}
                          {tabDocs.length === 0 && (
                            <tr><td colSpan={9} className="text-center py-8 text-xs text-muted-foreground">Sem documentos vinculados</td></tr>
                          )}
                        </tbody>
                      </table>
                    </div>
                    {(selectedMov?.id ?? selectedId) && <DocumentosRemovidosBloco tipo="SAIDA" movimentoId={(selectedMov?.id ?? selectedId) as string} />}
                    {remocaoDoc && (selectedMov?.id ?? selectedId) && (
                      <RemoverDocumentoMovimentoModal
                        open={!!remocaoDoc}
                        onClose={() => setRemocaoDoc(null)}
                        tipo="saida"
                        movimentoId={(selectedMov?.id ?? selectedId) as string}
                        empresaId={empresaId ?? ""}
                        documento={remocaoDoc}
                        onSuccess={() => {
                          const id = (selectedMov?.id ?? selectedId) as string;
                          loadTabData(id);
                          ["saidas-lista", "movimento-documento-remocao"].forEach((q) =>
                            queryClientRemocao.invalidateQueries({ queryKey: [q] }));
                        }}
                      />
                    )}
                  </>
                )}
                  </>
                )}
              </TabsContent>
            </Tabs>
          )}
        </div>
      </div>

      {/* Retirar confirm dialog */}
      <AlertDialog open={!!retirarConfirm} onOpenChange={(v) => { if (!v && !retirandoId) setRetirarConfirm(null); }}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Retirar onda #{retirarConfirm?.numero} da separação?</AlertDialogTitle>
            <AlertDialogDescription>
              As tarefas de separação pendentes desta onda serão canceladas e a onda voltará para CRIADA. Ondas com separação já iniciada não podem ser retiradas.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel disabled={!!retirandoId}>Cancelar</AlertDialogCancel>
            <AlertDialogAction
              disabled={!!retirandoId}
              onClick={(e) => { e.preventDefault(); if (retirarConfirm) handleRetirar(retirarConfirm.id); }}
            >
              {retirandoId ? <Loader2 size={14} className="animate-spin mr-1" /> : null}
              Retirar
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>

      {/* Delete confirm dialog */}
      <Dialog open={!!deleteConfirmId} onOpenChange={(v) => { if (!v) { setDeleteConfirmId(null); setCancelarResult(null); } }}>
        <DialogContent className="max-w-md">
          <DialogHeader>
            <div className="flex items-center gap-3">
              <div className="w-10 h-10 rounded-full bg-destructive/15 flex items-center justify-center">
                <Ban size={20} className="text-destructive" />
              </div>
              <div>
                <DialogTitle>Cancelar Onda</DialogTitle>
                <DialogDescription className="mt-1">
                  Tem certeza que deseja cancelar esta onda de carregamento?
                </DialogDescription>
              </div>
            </div>
          </DialogHeader>
          {cancelarResult && (
            <div role="alert" className="mt-2 rounded-md border border-danger/25 bg-danger/10 p-3 text-body-sm text-danger">
              {cancelarResult.mensagem}
            </div>
          )}
          <div className="flex justify-end gap-2 mt-4">
            <button onClick={() => { setDeleteConfirmId(null); setCancelarResult(null); }} className="px-4 py-2 rounded-lg border border-border text-sm text-muted-foreground hover:text-foreground hover:bg-secondary transition-colors">
              Fechar
            </button>
            {!cancelarResult && (
              <button onClick={handleCancelarOnda} disabled={deleting} className="flex items-center gap-2 px-4 py-2 rounded-lg bg-destructive text-destructive-foreground text-sm font-medium hover:bg-destructive/90 disabled:opacity-50 transition-colors">
                {deleting && <Loader2 size={14} className="animate-spin" />}
                {deleting ? "Cancelando..." : "Cancelar Onda"}
              </button>
            )}
          </div>
        </DialogContent>
      </Dialog>

      {/* Liberar result dialog */}
      <Dialog open={liberarDialogOpen} onOpenChange={setLiberarDialogOpen}>
        <DialogContent className="max-w-3xl max-h-[80vh] overflow-auto">
          <DialogHeader>
            <div className="flex items-center gap-3">
              <div className={`w-10 h-10 rounded-full flex items-center justify-center ${liberarResult?.sucesso ? "bg-[hsl(var(--status-busy))]/15" : "bg-destructive/15"}`}>
                <AlertTriangle size={20} className={liberarResult?.sucesso ? "text-[hsl(var(--status-busy))]" : "text-destructive"} />
              </div>
              <div>
                <DialogTitle>{liberarResult?.sucesso ? "Onda liberada com pendências" : "Não foi possível liberar"}</DialogTitle>
                <DialogDescription className="mt-1">
                  {liberarResult?.mensagem}
                </DialogDescription>
              </div>
            </div>
          </DialogHeader>

          {liberarResult?.sucesso && !!liberarResult.avisos?.length && <div className="overflow-x-auto border border-border rounded-lg"><table className="w-full text-xs"><thead className="bg-secondary/40"><tr>{["SKU", "Tipo", "Descrição", "Endereço picking", "Faltante", "Saldo pulmão", "Ação"].map(coluna => <th key={coluna} className="px-3 py-2 text-left">{coluna}</th>)}</tr></thead><tbody>{liberarResult.avisos.map((aviso, idx) => <tr key={`${aviso.produto_id}-${idx}`} className="border-t border-border/40">
            <td className="px-3 py-2 font-mono">{aviso.sku}</td><td className="px-3 py-2"><ChipPendenciaPicking situacao={aviso.tipo} /></td><td className="px-3 py-2">{aviso.descricao}</td><td className="px-3 py-2">{aviso.endereco_picking || "—"}</td><td className="px-3 py-2 text-destructive">{Number(aviso.qtd_faltante).toLocaleString("pt-BR")}</td><td className="px-3 py-2">{Number(aviso.saldo_pulmao).toLocaleString("pt-BR")}</td>
            <td className="px-3 py-2">{isSemPickingMapeado(aviso.tipo) ? aviso.tarefa_sem_endereco ? <Button size="sm" variant="outline" disabled={!canRemover("web.dados-mestres.produtos", "READ")} onClick={() => abrirPickingProduto(aviso.produto_id)}>Mapear picking</Button> : "Tarefa no endereço com saldo" : aviso.abastecimento_id || abastecimentosGerados.has(`${liberarMovId}:${aviso.produto_id}`) ? <span className="text-[hsl(var(--status-free))]">Abastecimento gerado</span> : aviso.saldo_pulmao > 0 ? <Tooltip><TooltipTrigger asChild><span><Button size="sm" variant="outline" disabled={!aviso.endereco_picking_id || !!abastItemLoading || !pode(ACAO.ondaAbastecer)} onClick={() => handleAbastecimentoItem(aviso)}>{abastItemLoading === aviso.produto_id ? <Loader2 size={14} className="animate-spin" /> : "Abastecer"}</Button></span></TooltipTrigger><TooltipContent>{!pode(ACAO.ondaAbastecer) ? "Seu perfil não tem permissão para abastecer." : aviso.endereco_picking_id ? "Abastecer picking" : "Produto sem picking mapeado"}</TooltipContent></Tooltip> : <span className="text-destructive">Sem saldo no pulmão</span>}</td>
          </tr>)}</tbody></table></div>}

          {/* Ocorrências list from new JSON format */}
          {liberarResult?.ocorrencias && liberarResult.ocorrencias.length > 0 && (() => {
            const hasPicking = liberarResult.ocorrencias.some((oc) => isSaldoInsuficientePicking(oc.tipo));
            const hasBloqueado = liberarResult.ocorrencias.some((oc) => isEnderecoBloqueado(oc.tipo));
            const hasShelfLife = liberarResult.ocorrencias.some((oc) => isShelfLifeInsuficiente(oc.tipo));
            return (
            <div className="mt-4 space-y-2">
              <p className="text-xs font-medium text-muted-foreground uppercase mb-2">Ocorrências ({liberarResult.ocorrencias.length})</p>
              <div className="rounded-lg border border-border overflow-hidden overflow-x-auto">
                <table className="w-full text-sm">
                  <thead>
                    <tr className="border-b border-border bg-secondary/30">
                      <th className="px-3 py-2 text-left text-xs font-medium text-muted-foreground uppercase">SKU</th>
                      <th className="px-3 py-2 text-left text-xs font-medium text-muted-foreground uppercase">Tipo</th>
                      <th className="px-3 py-2 text-left text-xs font-medium text-muted-foreground uppercase">Descrição</th>
                      {hasPicking && (
                        <>
                          <th className="px-3 py-2 text-right text-xs font-medium text-muted-foreground uppercase">Saldo Pulmão</th>
                          <th className="px-3 py-2 text-center text-xs font-medium text-muted-foreground uppercase">Ação</th>
                        </>
                      )}
                      {hasBloqueado && (
                        <th className="px-3 py-2 text-left text-xs font-medium text-muted-foreground uppercase">Endereços Bloqueados</th>
                      )}
                      {hasShelfLife && (
                        <th className="px-3 py-2 text-left text-xs font-medium text-muted-foreground uppercase">Detalhes Shelf Life</th>
                      )}
                    </tr>
                  </thead>
                  <tbody>
                    {liberarResult.ocorrencias.map((oc, i) => (
                      <tr key={i} className="border-b border-border/50">
                        <td className="px-3 py-2 font-mono text-xs text-foreground">{oc.sku || "—"}</td>
                        <td className="px-3 py-2 text-xs">
                          <span className={cn(
                            "px-2 py-0.5 rounded text-[11px] font-medium uppercase",
                            isEnderecoBloqueado(oc.tipo)
                              ? "bg-yellow-500/15 text-yellow-600 dark:text-yellow-400"
                              : isShelfLifeInsuficiente(oc.tipo)
                              ? "bg-amber-500/15 text-amber-600 dark:text-amber-400"
                              : "bg-destructive/15 text-destructive"
                          )}>
                            {oc.tipo?.replace(/_/g, " ") || "—"}
                          </span>
                        </td>
                        <td className="px-3 py-2 text-xs text-foreground">{oc.descricao || "—"}</td>
                        {hasPicking && (
                          <>
                            <td className="px-3 py-2 text-right font-mono">
                              {isSaldoInsuficientePicking(oc.tipo) ? (
                                loadingSaldoPulmao ? (
                                  <Loader2 size={12} className="animate-spin text-muted-foreground inline" />
                                ) : (
                                  <span className={oc.saldo_pulmao && oc.saldo_pulmao > 0 ? "text-green-400 font-semibold" : "text-destructive"}>
                                    {oc.saldo_pulmao ?? "—"}
                                  </span>
                                )
                              ) : "—"}
                            </td>
                            <td className="px-3 py-2 text-center">
                              {isSaldoInsuficientePicking(oc.tipo) && !loadingSaldoPulmao && oc.saldo_pulmao !== undefined && (
                                abastecimentosGerados.has(`${liberarMovId}:${oc.produto_id}`) ? <span className="text-[hsl(var(--status-free))]">Abastecimento gerado</span> : oc.saldo_pulmao > 0 ? (
                                  <Tooltip><TooltipTrigger asChild><span><Button variant="outline" size="sm"
                                    onClick={() => handleAbastecimentoItem(oc)}
                                    disabled={!!abastItemLoading || !oc.endereco_picking_id || !pode(ACAO.ondaAbastecer)}
                                    className="px-2 py-1 rounded text-[11px] font-medium bg-primary/15 text-primary border border-primary/30 hover:bg-primary/25 transition-colors disabled:opacity-50"
                                  >
                                    {abastItemLoading === oc.produto_id ? <Loader2 size={12} className="animate-spin inline" /> : "Abastecer"}
                                  </Button></span></TooltipTrigger><TooltipContent>{!pode(ACAO.ondaAbastecer) ? "Seu perfil não tem permissão para abastecer." : oc.endereco_picking_id ? "Abastecer picking" : "Produto sem picking mapeado"}</TooltipContent></Tooltip>
                                ) : (
                                  corteRestrito ? (
                                    <Tooltip><TooltipTrigger asChild><span className="text-[11px] text-muted-foreground">Corte restrito ao supervisor</span></TooltipTrigger><TooltipContent>Seu perfil não tem permissão para cortar itens da onda.</TooltipContent></Tooltip>
                                  ) : <button
                                    onClick={() => handleOpenCorte(oc)}
                                    className="px-2 py-1 rounded text-[11px] font-medium bg-destructive/15 text-destructive border border-destructive/30 hover:bg-destructive/25 transition-colors"
                                  >
                                    Cortar
                                  </button>
                                )
                              )}
                            </td>
                          </>
                        )}
                        {hasBloqueado && (
                          <td className="px-3 py-2">
                            {isEnderecoBloqueado(oc.tipo) && oc.enderecos_bloqueados?.length ? (
                              <div className="space-y-1">
                                {oc.enderecos_bloqueados.map((eb, j) => (
                                  <div key={j} className="flex items-center gap-2 text-xs">
                                    <span className="font-mono text-foreground">{eb.codigo}</span>
                                    <span className={cn(
                                      "px-1.5 py-0.5 rounded text-[10px] font-medium uppercase",
                                      eb.situacao === "BLOQUEADO_INVENTARIO"
                                        ? "bg-yellow-500/15 text-yellow-600 dark:text-yellow-400"
                                        : "bg-destructive/15 text-destructive"
                                    )}>
                                      {eb.situacao === "BLOQUEADO_INVENTARIO" ? "Inventário" : "Bloqueado"}
                                    </span>
                                    <span className="text-muted-foreground">Saldo: <span className="font-mono font-medium text-foreground">{eb.saldo_disponivel}</span></span>
                                  </div>
                                ))}
                              </div>
                            ) : (
                              <span className="text-muted-foreground">—</span>
                            )}
                          </td>
                        )}
                        {hasShelfLife && (
                          <td className="px-3 py-2">
                            {isShelfLifeInsuficiente(oc.tipo) && (
                              <div className="space-y-2">
                                <div className="flex items-center gap-2 text-xs">
                                  <span className="text-muted-foreground">Exigido:</span>
                                  <span className="font-semibold text-foreground">{oc.shelf_exigido} dias</span>
                                  <span className="text-muted-foreground">|</span>
                                  <span className="text-muted-foreground">Disponível:</span>
                                  <span className="font-semibold text-destructive">{oc.shelf_disponivel} dias</span>
                                </div>
                                {oc.lotes_disponiveis && oc.lotes_disponiveis.length > 0 && (
                                  <div className="rounded border border-border/50 overflow-hidden">
                                    <table className="w-full text-xs">
                                      <thead>
                                        <tr className="bg-secondary/20">
                                          <th className="px-2 py-1 text-left text-[10px] font-medium text-muted-foreground">Lote</th>
                                          <th className="px-2 py-1 text-left text-[10px] font-medium text-muted-foreground">Validade</th>
                                          <th className="px-2 py-1 text-right text-[10px] font-medium text-muted-foreground">Dias Rest.</th>
                                          <th className="px-2 py-1 text-right text-[10px] font-medium text-muted-foreground">Qtd Disp.</th>
                                          <th className="px-2 py-1 text-left text-[10px] font-medium text-muted-foreground">Endereço</th>
                                        </tr>
                                      </thead>
                                      <tbody>
                                        {oc.lotes_disponiveis.map((lote, j) => (
                                          <tr key={j} className="border-t border-border/30">
                                            <td className="px-2 py-1 font-mono">{lote.lote || "—"}</td>
                                            <td className="px-2 py-1">{new Date(lote.validade).toLocaleDateString("pt-BR")}</td>
                                            <td className={cn(
                                              "px-2 py-1 text-right font-mono font-semibold",
                                              lote.dias_rest < (oc.shelf_exigido || 0) ? "text-destructive" : "text-green-500"
                                            )}>
                                              {lote.dias_rest}
                                            </td>
                                            <td className="px-2 py-1 text-right font-mono">{lote.qtd_disp}</td>
                                            <td className="px-2 py-1 font-mono">{lote.endereco}</td>
                                          </tr>
                                        ))}
                                      </tbody>
                                    </table>
                                  </div>
                                )}
                              </div>
                            )}
                          </td>
                        )}
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>
            );
          })()}

          {/* Legacy itens format fallback */}
          {(!liberarResult?.ocorrencias || liberarResult.ocorrencias.length === 0) && liberarResult?.itens && liberarResult.itens.length > 0 && (
            <div className="mt-4">
              <table className="w-full text-sm">
                <thead>
                  <tr className="border-b border-border bg-secondary/30">
                    <th className="px-3 py-2 text-left text-xs font-medium text-muted-foreground uppercase">SKU</th>
                    <th className="px-3 py-2 text-left text-xs font-medium text-muted-foreground uppercase">Descrição</th>
                    {isSaldoInsuficientePicking(liberarResult.tipo_ocorrencia) && (
                      <>
                        <th className="px-3 py-2 text-right text-xs font-medium text-muted-foreground uppercase">Esperada</th>
                        <th className="px-3 py-2 text-right text-xs font-medium text-muted-foreground uppercase">Saldo Picking</th>
                        <th className="px-3 py-2 text-left text-xs font-medium text-muted-foreground uppercase">Endereço</th>
                        <th className="px-3 py-2 text-right text-xs font-medium text-muted-foreground uppercase">Saldo Pulmão</th>
                        <th className="px-3 py-2 text-center text-xs font-medium text-muted-foreground uppercase">Ação</th>
                      </>
                    )}
                    {liberarResult.tipo_ocorrencia === "sem_picking" && (
                      <th className="px-3 py-2 text-left text-xs font-medium text-muted-foreground uppercase">Situação</th>
                    )}
                    {liberarResult.tipo_ocorrencia === "sem_estoque_pulmao" && (
                      <>
                        <th className="px-3 py-2 text-right text-xs font-medium text-muted-foreground uppercase">Esperada</th>
                        <th className="px-3 py-2 text-left text-xs font-medium text-muted-foreground uppercase">Situação</th>
                      </>
                    )}
                  </tr>
                </thead>
                <tbody>
                  {liberarResult.itens.map((item, i) => (
                    <tr key={i} className="border-b border-border/50">
                      <td className="px-3 py-2 font-mono text-xs text-foreground">{item.sku || "—"}</td>
                      <td className="px-3 py-2 text-xs text-foreground"><DescricaoCell text={item.descricao} /></td>
                      {isSaldoInsuficientePicking(liberarResult.tipo_ocorrencia) && (
                        <>
                          <td className="px-3 py-2 text-right text-foreground">{item.qtd_esperada ?? "—"}</td>
                          <td className="px-3 py-2 text-right text-destructive font-semibold">{item.saldo_picking ?? 0}</td>
                          <td className="px-3 py-2 text-xs text-muted-foreground">{item.endereco_picking || "—"}</td>
                          <td className="px-3 py-2 text-right font-mono">
                            {loadingSaldoPulmao ? (
                              <Loader2 size={12} className="animate-spin text-muted-foreground inline" />
                            ) : (
                              <span className={item.saldo_pulmao && item.saldo_pulmao > 0 ? "text-green-400 font-semibold" : "text-destructive"}>
                                {item.saldo_pulmao ?? "—"}
                              </span>
                            )}
                          </td>
                          <td className="px-3 py-2 text-center">
                            {!loadingSaldoPulmao && item.saldo_pulmao !== undefined && (
                              abastecimentosGerados.has(`${liberarMovId}:${item.produto_id}`) ? <span className="text-[hsl(var(--status-free))]">Abastecimento gerado</span> : item.saldo_pulmao > 0 ? (
                                <Tooltip><TooltipTrigger asChild><span><Button variant="outline" size="sm"
                                  onClick={() => handleAbastecimentoItem(item)}
                                  disabled={!!abastItemLoading || !item.endereco_picking_id || !pode(ACAO.ondaAbastecer)}
                                  className="px-2 py-1 rounded text-[11px] font-medium bg-primary/15 text-primary border border-primary/30 hover:bg-primary/25 transition-colors disabled:opacity-50"
                                >
                                  {abastItemLoading === item.produto_id ? <Loader2 size={12} className="animate-spin inline" /> : "Abastecer"}
                                </Button></span></TooltipTrigger><TooltipContent>{!pode(ACAO.ondaAbastecer) ? "Seu perfil não tem permissão para abastecer." : item.endereco_picking_id ? "Abastecer picking" : "Produto sem picking mapeado"}</TooltipContent></Tooltip>
                              ) : (
                                corteRestrito ? (
                                  <Tooltip><TooltipTrigger asChild><span className="text-[11px] text-muted-foreground">Corte restrito ao supervisor</span></TooltipTrigger><TooltipContent>Seu perfil não tem permissão para cortar itens da onda.</TooltipContent></Tooltip>
                                ) : <button
                                  onClick={() => handleOpenCorte(item)}
                                  className="px-2 py-1 rounded text-[11px] font-medium bg-destructive/15 text-destructive border border-destructive/30 hover:bg-destructive/25 transition-colors"
                                >
                                  Cortar
                                </button>
                              )
                            )}
                          </td>
                        </>
                      )}
                      {liberarResult.tipo_ocorrencia === "sem_picking" && (
                        <td className="px-3 py-2 text-xs text-destructive">Sem endereço de picking</td>
                      )}
                      {liberarResult.tipo_ocorrencia === "sem_estoque_pulmao" && (
                        <>
                          <td className="px-3 py-2 text-right text-foreground">{item.qtd_esperada ?? "—"}</td>
                          <td className="px-3 py-2 text-xs text-destructive">Sem estoque no pulmão</td>
                        </>
                      )}
                    </tr>
                  ))}
                </tbody>
              </table>

              {isSaldoInsuficientePicking(liberarResult.tipo_ocorrencia) && pode(ACAO.ondaAbastecer) && (
                <div className="mt-4 flex justify-end">
                  <button
                    onClick={handleGerarAbastecimentoPreventivo}
                    className="px-4 py-2 rounded-lg bg-primary text-primary-foreground text-sm font-medium hover:bg-primary/90 transition-colors"
                  >
                    Gerar Abastecimento Preventivo (Todos)
                  </button>
                </div>
              )}
            </div>
          )}

          {!liberarResult?.sucesso && liberarResult?.libera_sem_saldo_picking === false && liberarResult.ocorrencias?.some(oc => ["SEM_ESTOQUE_DISPONIVEL", "PICKING_INVALIDO"].includes(normalizeOccurrenceType(oc.tipo))) && <p className="text-xs text-muted-foreground">Para liberar mesmo assim, ative <strong>Libera sem saldo no picking</strong> no Tipo de Saída.{canRemover("web.dados-mestres.tipos-saida", "READ") && <Button variant="link" size="sm" onClick={() => { window.location.hash = "#/dados-mestres/tipos-saida"; }}>Tipos de Saída</Button>}</p>}
          {/* Footer com ação de override de shelf life */}
          {liberarResult?.ocorrencias &&
           liberarResult.ocorrencias.length > 0 &&
           liberarResult.ocorrencias.every((oc) => isShelfLifeInsuficiente(oc.tipo)) && (
            <div className="mt-4 pt-4 border-t border-border flex items-center justify-between">
              <p className="text-xs text-muted-foreground max-w-md">
                Todos os produtos estão com shelf life abaixo do exigido pelo parceiro.
                Você pode liberar a onda mesmo assim — as tarefas serão criadas com o estoque disponível.
              </p>
              <button
                onClick={async () => {
                  setLiberarDialogOpen(false);
                  if (liberarMovId) {
                    await handleLiberar(liberarMovId, true);
                  }
                }}
                className="ml-4 px-4 py-2 rounded-md text-sm font-medium bg-amber-500/15 text-amber-600 dark:text-amber-400 border border-amber-500/30 hover:bg-amber-500/25 transition-colors whitespace-nowrap"
              >
                Liberar Mesmo Assim
              </button>
            </div>
          )}
        </DialogContent>
      </Dialog>

      {/* Corte Dialog */}
      <Dialog open={!!corteItem} onOpenChange={(v) => !v && setCorteItem(null)}>
        <DialogContent className="max-w-md">
          <DialogHeader>
            <DialogTitle>Cortar Item</DialogTitle>
            <DialogDescription>
              Confirme o corte do item <span className="font-mono font-semibold">{corteItem?.sku}</span> — Qtd: {corteItem?.qtd_esperada}
            </DialogDescription>
          </DialogHeader>
          <div className="mt-2">
            <label className="block text-xs font-medium text-muted-foreground mb-1.5 uppercase">Motivo de Ocorrência *</label>
            <select
              value={corteMotivoId}
              onChange={(e) => setCorteMotivoId(e.target.value)}
              className="w-full h-9 px-3 rounded-md border border-border bg-secondary/40 text-sm text-foreground outline-none focus:border-primary"
            >
              <option value="">Selecione...</option>
              {corteMotivos.map((m) => (
                <option key={m.id} value={m.id}>{m.descricao}</option>
              ))}
            </select>
          </div>
          {corteExigeObs && (
            <div className="mt-2">
              <label htmlFor="corte-observacao" className="block text-xs font-medium text-muted-foreground mb-1.5 uppercase">Observação *</label>
              <textarea id="corte-observacao" value={corteObservacao} onChange={(e) => setCorteObservacao(e.target.value)} rows={2}
                className="w-full px-3 py-2 rounded-md border border-border bg-secondary/40 text-sm text-foreground outline-none focus:border-primary"
                placeholder="Descreva o que aconteceu..." />
            </div>
          )}
          <div className="flex justify-end gap-2 mt-4">
            <button onClick={() => setCorteItem(null)} className="px-4 py-2 rounded-lg border border-border text-sm text-muted-foreground hover:bg-secondary transition-colors">Cancelar</button>
            <button
              onClick={handleConfirmarCorte}
              disabled={corteSaving || !corteMotivoId || (corteExigeObs && !corteObservacao.trim())}
              className="flex items-center gap-2 px-4 py-2 rounded-lg bg-destructive text-destructive-foreground text-sm font-medium hover:bg-destructive/90 disabled:opacity-50 transition-colors"
            >
              {corteSaving && <Loader2 size={14} className="animate-spin" />}
              Confirmar Corte
            </button>
          </div>
        </DialogContent>
      </Dialog>

      {/* Prioridade Dialog */}
      <Dialog open={!!prioridadeDialogId} onOpenChange={(v) => !v && setPrioridadeDialogId(null)}>
        <DialogContent className="max-w-sm">
          <DialogHeader>
            <DialogTitle>Alterar Prioridade</DialogTitle>
            <DialogDescription>Selecione a nova prioridade para esta onda.</DialogDescription>
          </DialogHeader>
          <div className="flex flex-col gap-2 mt-2">
            {PRIORIDADE_OPTIONS.map((p) => (
              <button
                key={p}
                onClick={() => setPrioridadeValue(p)}
                className={cn(
                  "px-4 py-3 rounded-lg border text-sm font-medium text-left transition-colors",
                  prioridadeValue === p
                    ? "border-primary bg-primary/10 text-primary"
                    : "border-border bg-secondary/30 text-foreground hover:bg-secondary"
                )}
              >
                {p}
              </button>
            ))}
          </div>
          <div className="flex justify-end gap-2 mt-4">
            <button onClick={() => setPrioridadeDialogId(null)} className="px-4 py-2 rounded-lg border border-border text-sm text-muted-foreground hover:bg-secondary transition-colors">Cancelar</button>
            <button onClick={handleSavePrioridade} disabled={savingPrioridade} className="flex items-center gap-2 px-4 py-2 rounded-lg bg-primary text-primary-foreground text-sm font-medium hover:bg-primary/90 disabled:opacity-50 transition-colors">
              {savingPrioridade && <Loader2 size={14} className="animate-spin" />}
              Salvar
            </button>
          </div>
        </DialogContent>
      </Dialog>

      {/* Limpar Separação Total */}
      <Dialog open={!!limparSepDialog} onOpenChange={(v) => !v && !limparTotalLoading && setLimparSepDialog(null)}>
        <DialogContent className="max-w-sm">
          <DialogHeader>
            <DialogTitle>Limpar Separação Total</DialogTitle>
            <DialogDescription>
              Toda a separação desta onda será limpa: as execuções serão canceladas e o estoque separado será estornado para o endereço de cancelamento. Se houver conferência registrada, limpe a conferência antes.
            </DialogDescription>
          </DialogHeader>
          <div className="flex justify-end gap-2 mt-4">
            <button disabled={limparTotalLoading} onClick={() => setLimparSepDialog(null)} className="px-4 py-2 rounded-lg border border-border text-sm text-muted-foreground hover:bg-secondary transition-colors">Cancelar</button>
            <button
              disabled={limparTotalLoading}
              onClick={async () => {
                if (!limparSepDialog || !tenantId || !empresaId || !usuarioId) return;
                setLimparTotalLoading(true);
                try {
                  const { data, error } = await supabase.rpc("separacao_limpar_total", {
                    p_tenant_id: tenantId,
                    p_empresa_id: empresaId,
                    p_usuario_id: usuarioId,
                    p_movimento_saida_id: limparSepDialog,
                  });
                  if (error) throw error;
                  const rpcResult = parseRpcResult(data);
                  if (!rpcResult.sucesso) {
                    toast.error(parseError(data, "limpar-separacao-total").title);
                    return;
                  }
                  toast.success(rpcResult.mensagem || "Separação da onda limpa com sucesso!");
                  setLimparSepDialog(null);
                  fetchMovimentos();
                } catch (err) {
                  toast.error((() => { const p = parseError(err, "movimento-saida-page"); return (!p.errorCode && p.title === "Ocorreu um erro inesperado.") ? "Erro ao limpar separação da onda." : p.title; })());
                } finally {
                  setLimparTotalLoading(false);
                }
              }}
              className="flex items-center gap-2 px-4 py-2 rounded-lg bg-destructive text-destructive-foreground text-sm font-medium hover:bg-destructive/90 disabled:opacity-50 transition-colors"
            >
              {limparTotalLoading && <Loader2 size={14} className="animate-spin" />}
              Confirmar
            </button>
          </div>
        </DialogContent>
      </Dialog>

      {/* Limpar Conferência Total */}
      <Dialog open={!!limparConfDialog} onOpenChange={(v) => !v && !limparTotalLoading && setLimparConfDialog(null)}>
        <DialogContent className="max-w-sm">
          <DialogHeader>
            <DialogTitle>Limpar Conferência Total</DialogTitle>
            <DialogDescription>
              Toda a conferência desta onda será limpa e os itens voltarão a aguardar conferência. Esta ação não pode ser desfeita.
            </DialogDescription>
          </DialogHeader>
          <div className="flex justify-end gap-2 mt-4">
            <button disabled={limparTotalLoading} onClick={() => setLimparConfDialog(null)} className="px-4 py-2 rounded-lg border border-border text-sm text-muted-foreground hover:bg-secondary transition-colors">Cancelar</button>
            <button
              disabled={limparTotalLoading}
              onClick={async () => {
                if (!limparConfDialog || !tenantId || !usuarioId) return;
                setLimparTotalLoading(true);
                try {
                  const { data, error } = await supabase.rpc("separacao_conferencia_limpar_total", {
                    p_tenant_id: tenantId,
                    p_movimento_saida_id: limparConfDialog,
                    p_usuario_id: usuarioId,
                  });
                  if (error) throw error;
                  const rpcResult = parseRpcResult(data);
                  if (!rpcResult.sucesso) {
                    toast.error(parseError(data, "limpar-conferencia-total").title);
                    return;
                  }
                  toast.success(rpcResult.mensagem || "Conferência da onda limpa com sucesso!");
                  setLimparConfDialog(null);
                  fetchMovimentos();
                } catch (err) {
                  toast.error((() => { const p = parseError(err, "movimento-saida-page"); return (!p.errorCode && p.title === "Ocorreu um erro inesperado.") ? "Erro ao limpar conferência da onda." : p.title; })());
                } finally {
                  setLimparTotalLoading(false);
                }
              }}
              className="flex items-center gap-2 px-4 py-2 rounded-lg bg-destructive text-destructive-foreground text-sm font-medium hover:bg-destructive/90 disabled:opacity-50 transition-colors"
            >
              {limparTotalLoading && <Loader2 size={14} className="animate-spin" />}
              Confirmar
            </button>
          </div>
        </DialogContent>
      </Dialog>

      {/* Limpar Separação Item */}
      <Dialog open={!!limparSepItemDialog} onOpenChange={(v) => !v && setLimparSepItemDialog(null)}>
        <DialogContent className="max-w-sm">
          <DialogHeader>
            <DialogTitle>Limpar Separação do Item</DialogTitle>
            <DialogDescription>Tem certeza que deseja limpar a separação deste item? Esta ação irá estornar o estoque separado.</DialogDescription>
          </DialogHeader>
          <div className="flex justify-end gap-2 mt-4">
            <button onClick={() => setLimparSepItemDialog(null)} className="px-4 py-2 rounded-lg border border-border text-sm text-muted-foreground hover:bg-secondary transition-colors">Cancelar</button>
            <button
              disabled={limparSepItemLoading}
              onClick={async () => {
                if (!limparSepItemDialog || !tenantId || !empresaId || !usuarioId) return;
                setLimparSepItemLoading(true);
                try {
                  const { data, error } = await supabase.rpc("separacao_limpar_item" as any, {
                    p_tenant_id: tenantId,
                    p_empresa_id: empresaId,
                    p_usuario_id: usuarioId,
                    p_movimento_saida_id: limparSepItemDialog.movId,
                    p_produto_id: limparSepItemDialog.produtoId,
                  });
                  if (error) throw error;
                  if (!data?.sucesso) {
                    // Mensagem amigável vem direto do backend via data.mensagem
                    toast.error(parseError(data, "limpar-separacao-item").title);
                    return;
                  }
                  toast.success(data.mensagem || "Separação do item limpa com sucesso!");
                  setLimparSepItemDialog(null);
                  fetchMovimentos();
                } catch (err: any) {
                  toast.error((() => { const p = parseError(err, "movimento-saida-page"); return (!p.errorCode && p.title === "Ocorreu um erro inesperado.") ? "Erro ao limpar separação do item." : p.title; })());
                } finally {
                  setLimparSepItemLoading(false);
                }
              }}
              className="flex items-center gap-2 px-4 py-2 rounded-lg bg-destructive text-destructive-foreground text-sm font-medium hover:bg-destructive/90 disabled:opacity-50 transition-colors"
            >
              {limparSepItemLoading && <Loader2 size={14} className="animate-spin" />}
              Confirmar
            </button>
          </div>
        </DialogContent>
      </Dialog>

      {/* Limpar Conferência Item */}
      <Dialog open={!!limparConfItemDialog} onOpenChange={(v) => !v && setLimparConfItemDialog(null)}>
        <DialogContent className="max-w-sm">
          <DialogHeader>
            <DialogTitle>Limpar Conferência do Item</DialogTitle>
            <DialogDescription>Tem certeza que deseja limpar a conferência deste item? Esta ação não pode ser desfeita.</DialogDescription>
          </DialogHeader>
          <div className="flex justify-end gap-2 mt-4">
            <button onClick={() => setLimparConfItemDialog(null)} className="px-4 py-2 rounded-lg border border-border text-sm text-muted-foreground hover:bg-secondary transition-colors">Cancelar</button>
            <button
              disabled={limparConfItemLoading}
              onClick={async () => {
                if (!limparConfItemDialog || !tenantId || !usuarioId) return;
                setLimparConfItemLoading(true);
                try {
                  const { data, error } = await supabase.rpc("separacao_conferencia_limpar_item" as any, {
                    p_tenant_id: tenantId,
                    p_movimento_saida_id: limparConfItemDialog.movId,
                    p_produto_id: limparConfItemDialog.produtoId,
                    p_usuario_id: usuarioId,
                  });
                  if (error) throw error;
                  const rpcResult = parseRpcResult(data);
                  if (!rpcResult.sucesso) {
                    toast.error(rpcResult.mensagem || "Erro ao limpar conferência.");
                    setLimparConfItemLoading(false);
                    return;
                  }
                  toast.success("Conferência do item limpa com sucesso!");
                  setLimparConfItemDialog(null);
                  fetchMovimentos();
                } catch (err: any) {
                  toast.error((() => { const p = parseError(err, "movimento-saida-page"); return (!p.errorCode && p.title === "Ocorreu um erro inesperado.") ? "Erro ao limpar conferência do item." : p.title; })());
                } finally {
                  setLimparConfItemLoading(false);
                }
              }}
              className="px-4 py-2 rounded-lg bg-destructive text-destructive-foreground text-sm font-medium hover:bg-destructive/90 disabled:opacity-50 flex items-center gap-2"
            >
              {limparConfItemLoading && <Loader2 size={14} className="animate-spin" />}
              Confirmar
            </button>
          </div>
        </DialogContent>
      </Dialog>

      <CancelarExcluirPedidosDialog
        open={!!cancelarExcluirOndaId}
        ondaId={cancelarExcluirOndaId}
        onClose={() => setCancelarExcluirOndaId(null)}
        onSuccess={(r) => {
          if (selectedId === r.dados.movimento_saida_id) {
            setSelectedId(null);
            setSelectedMov(null);
          }
          void invalidarTodasOndas(queryClientRemocao, tenantId);
          fetchMovimentos();
        }}
      />

      <ResponsaveisOndaModal
        open={!!responsaveisMov}
        movimentoSaidaId={responsaveisMov?.id || null}
        numeroOnda={responsaveisMov?.numero || null}
        onClose={() => setResponsaveisMov(null)}
        onSuccess={() => { fetchMovimentos(); }}
      />
    </div>
  );
}

/** Erro ao carregar uma aba do detalhe: mensagem amigável + tentar de novo (antes a falha virava lista vazia). */
function ErroAbaDetalhe({ erro, onTentar }: { erro: unknown; onTentar: () => void }) {
  const parsed = parseError(erro, "onda-carregamento-detalhe");
  return (
    <div className="flex flex-col items-center justify-center gap-2 py-12 px-4 text-center">
      <AlertTriangle size={20} className="text-orange-400" />
      <p className="text-sm text-foreground">{parsed.title}</p>
      {parsed.instruction && <p className="text-xs text-muted-foreground">{parsed.instruction}</p>}
      <Button variant="outline" size="sm" onClick={onTentar} className="mt-1 h-7 text-xs">Tentar novamente</Button>
    </div>
  );
}
