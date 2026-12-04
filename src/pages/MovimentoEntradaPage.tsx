import { useState, useEffect, useCallback, useMemo, useRef } from "react";
import { getRouteParam, clearRouteParam } from "@/lib/deepLinkParam";
import { Button } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { usePermissions } from "@/contexts/PermissionsContext";
import { RemoverDocumentoMovimentoModal } from "@/components/movimentos/RemoverDocumentoMovimentoModal";
import { supabase } from "@/integrations/supabase/client";
import { useTenant } from "@/contexts/TenantContext";
import { useDebounce } from "@/hooks/useDebounce";
import { useIsMobile } from "@/hooks/use-mobile";
import { toast } from "sonner";
import { ChevronLeft, ChevronRight, FileWarning, Filter, Loader2, MoreHorizontal, RefreshCw, Search } from "lucide-react";
import { ResponsaveisOndaModal } from "@/components/movimentos/ResponsaveisOndaModal";
import { FONTE_ENTRADA } from "@/lib/responsaveisOndaService";
import { Tabs, TabsList, TabsTrigger, TabsContent } from "@/components/ui/tabs";
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuSeparator, DropdownMenuTrigger } from "@/components/ui/dropdown-menu";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { cn } from "@/lib/utils";
import { fetchOperadoresAtribuidos } from "@/lib/operadoresAtribuidos";
import { formatDateTime } from "@/utils/dateTime";
import { LiberarArmazenagemModal } from "@/components/movimento-entrada/LiberarArmazenagemModal";
import { LiberarErroTransporteModal } from "@/components/movimento-entrada/LiberarErroTransporteModal";
import { CancelarExcluirDocumentoDialog } from "@/components/movimento-entrada/CancelarExcluirDocumentoDialog";
import {
  ArmazenagensEntradaAba, ConferenciasEntradaAba, InformacoesEntradaAba, ItensEntradaAba, PainelItemEntrada,
} from "@/components/movimento-entrada/DetalheAbasEntrada";
import { CarregandoAba, ErroAbaDetalhe as ErroAbaBase } from "@/components/movimentos/EstadosAba";

const ErroAbaDetalhe = (p: { erro: unknown; onTentar: () => void }) => <ErroAbaBase {...p} contexto="movimento-entrada-detalhe" />;
import { parseError } from "@/lib/errorMapper";
import { ErpStatusBadge, atendeFiltroErp, OPCOES_FILTRO_ERP, type FiltroErp } from "@/components/movimentos/ErpStatusBadge";
import { useTenantHasErp } from "@/hooks/useTenantHasErp";
import { EmptyState, PAINEL_CELULAR, PageHeader, StatusPill } from "@/components/ds";
import { CampoDocumento } from "@/components/documentos/documentoCelular";
import { CAMPO_FILTRO } from "@/components/documentos/documentoFormato";
import {
  AlertasMovimento, BarraAcoesMovimento, BarraProgressoMovimento, CartaoMovimento, ChipsFiltro, DetalheMovimentoCelular, ResumoNumeros,
  useScrollDetalhe, useVoltarFechaDetalhe, type AcaoBarraMovimento, type AlertaMovimento,
} from "@/components/movimentos/celular";
import {
  DETALHE_ABAS_STALE_MS,
  DETALHE_ITENS_STALE_MS,
  detalheEntradaKeys,
  fetchArmazenagemDetalheEntrada,
  fetchConferenciaDetalheEntrada,
  fetchInformacoesDetalheEntrada,
  fetchItensDetalheEntrada,
  invalidarDetalheEntrada,
  invalidarTodosDetalhesEntrada,
  prefetchItensDetalheEntrada,
  revalidarSeAntigo,
  type DocumentoVinculadoEntrada,
  type ItemDetalheEntrada,
} from "@/lib/movimentoEntradaDetalheService";
import {
  ACAO_DESTRUTIVA,
  acoesMovimentoEntrada,
  contarFiltrosItens,
  FILTRO_STATUS_MOVIMENTO,
  fmtQtd,
  normalizarStatusMovimento,
  progressoMovimento,
  ROTULO_ACAO_MOVIMENTO,
  seloStatusMovimento,
  type AcaoMovimentoEntrada,
  type FiltroItensEntrada,
} from "@/lib/movimentoEntradaExibicao";
import { ACAO, usePodeExecutar, type CodigoAcao } from "@/lib/acoesOperacao";

interface MovimentoEntradaListItem {
  id: string;
  numero_movimento: number;
  status: string;
  created_at: string;
  parceiro_nome: string | null;
  operador_nome: string | null;
  box_descricao: string | null;
  tipo_entrada_descricao?: string | null;
  total_itens: number;
  total_esperado: number;
  total_conferido: number;
  total_armazenado: number;
  total_registros: number;
  /** S1: pior estado de integração das NFs do recebimento. */
  integracao_resumo?: string | null;
  /** S2.7: NFs do recebimento com erro de integração no ERP. */
  integracao_docs_erro?: number | null;
}

interface MovEntry {
  id: string;
  numero_movimento: number | null;
  status: string;
  created_at: string;
  parceiro_nome: string;
  tipo_entrada_descricao: string;
  box_descricao: string | null;
  operadores_atribuidos: string[];
  integracao_resumo: string | null;
  integracao_docs_erro: number;
  total_esperado: number;
  total_conferido: number;
  total_armazenado: number;
}

/** Permissão de cada ação do movimento (Perfis de Acesso › Operação). */
const PERMISSAO_ACAO: Record<AcaoMovimentoEntrada, CodigoAcao> = {
  liberar_conferencia: ACAO.movLiberarConferencia,
  retirar_conferencia: ACAO.movRetirarConferencia,
  liberar_armazenagem: ACAO.movLiberarArmazenagem,
  liberar_erro_transporte: ACAO.movLiberarErroTransporte,
  responsaveis: ACAO.movResponsaveis,
  cancelar: ACAO.movCancelar,
  cancelar_excluir: ACAO.movCancelarExcluirDocumento,
};

/** Ordem do menu de ações no desktop (todas as permitidas; o banco decide se vale). */
const ACOES_MENU_DESKTOP: AcaoMovimentoEntrada[] = [
  "liberar_conferencia", "retirar_conferencia", "liberar_armazenagem", "liberar_erro_transporte", "responsaveis", "cancelar", "cancelar_excluir",
];

const hojeLocal = () => new Date().toLocaleDateString("en-CA", { timeZone: "America/Fortaleza" });

/** "Maria S., João P. +1" ou "Sem responsável". */
function textoResponsaveis(ops: string[]): string {
  if (ops.length === 0) return "Sem responsável";
  const visiveis = ops.slice(0, 2).join(", ");
  return ops.length > 2 ? `Com: ${visiveis} +${ops.length - 2}` : `Com: ${visiveis}`;
}

function textoProgresso(m: { total_esperado: number; total_conferido: number; total_armazenado: number }): string {
  const p = progressoMovimento(m.total_esperado, m.total_conferido, m.total_armazenado);
  return `Conferido ${fmtQtd(p.conferido)}/${fmtQtd(p.esperado)} · Armazenado ${fmtQtd(p.armazenado)}/${fmtQtd(p.esperado)}`;
}

export function MovimentoEntradaPage() {
  const { armazemId, tenantId, empresaId, usuarioId } = useTenant();
  const isMobile = useIsMobile();
  const [selectedMov, setSelectedMov] = useState<string | null>(null);
  const [selectedMovStatus, setSelectedMovStatus] = useState<string | null>(null);
  const [itemTab, setItemTab] = useState("itens");
  const [filtroItens, setFiltroItens] = useState<FiltroItensEntrada>("todos");
  const [itemAberto, setItemAberto] = useState<ItemDetalheEntrada | null>(null);
  const [executando, setExecutando] = useState<string | null>(null);
  const [filtrosAbertos, setFiltrosAbertos] = useState(false);

  // Fase 5.1: responsáveis do movimento (conferência e armazenagem)
  const [responsaveisMov, setResponsaveisMov] = useState<{ id: string; numero: number | null } | null>(null);
  const { can } = usePermissions();
  const queryClient = useQueryClient();
  const podeRemoverDoc = can("web.atividades.movimentos.remover-documento", "EXECUTE");
  const pode = usePodeExecutar();
  const [remocaoDoc, setRemocaoDoc] = useState<DocumentoVinculadoEntrada | null>(null);

  // Liberar erro transporte modal
  const [showErroModal, setShowErroModal] = useState(false);
  const [erroMovId, setErroMovId] = useState<string | null>(null);

  // Liberar armazenagem modal unificado
  const [showLiberarArmazenagem, setShowLiberarArmazenagem] = useState(false);
  const [liberarMovId, setLiberarMovId] = useState<string | null>(null);
  const [liberarMovStatus, setLiberarMovStatus] = useState<string>("");

  // Cancelar movimento
  const [cancelMovId, setCancelMovId] = useState<string | null>(null);
  const [cancelando, setCancelando] = useState(false);
  const [cancelarErro, setCancelarErro] = useState<{ titulo: string; instrucao?: string } | null>(null);
  // Cancelar movimento e excluir documento (NFs → status 99)
  const [cancelarExcluirMovId, setCancelarExcluirMovId] = useState<string | null>(null);

  // Filtros
  const [filterStatus, setFilterStatus] = useState("");
  const [filterErp, setFilterErp] = useState<FiltroErp>("");
  const [filterNumero, setFilterNumero] = useState("");
  const [filterDocumento, setFilterDocumento] = useState("");
  const [filterSku, setFilterSku] = useState("");
  const [pendingMovId, setPendingMovId] = useState<string | null>(null);
  const skuScrollRef = useRef<string | null>(null);
  const [filterTipoEntradaId, setFilterTipoEntradaId] = useState("");
  const [filterPlacaVeiculo, setFilterPlacaVeiculo] = useState("");
  const [filterBoxId, setFilterBoxId] = useState("");
  const [filterParceiro, setFilterParceiro] = useState("");
  const [filterDateFrom, setFilterDateFrom] = useState(hojeLocal);
  const [filterDateTo, setFilterDateTo] = useState(hojeLocal);
  const [page, setPage] = useState(1);
  const pageSize = 20;

  const debouncedNumero = useDebounce(filterNumero, 400);
  const debouncedDocumento = useDebounce(filterDocumento, 400);
  const debouncedSku = useDebounce(filterSku, 400);
  const skuFiltro = debouncedSku.trim().toLowerCase();

  // Detalhe do movimento: uma chamada por aba (rpc_movimento_entrada_detalhe).
  // Itens carrega ao selecionar (traz status e contagens das outras abas);
  // as demais quando abertas — ou quando o painel de um item pede o histórico dele.
  const detalheHabilitado = !!tenantId && !!selectedMov;
  const itensQuery = useQuery({
    queryKey: detalheEntradaKeys.secao(tenantId, selectedMov, "itens"),
    queryFn: () => fetchItensDetalheEntrada(selectedMov!),
    enabled: detalheHabilitado,
    staleTime: DETALHE_ITENS_STALE_MS,
  });
  const conferenciaQuery = useQuery({
    queryKey: detalheEntradaKeys.secao(tenantId, selectedMov, "conferencia"),
    queryFn: () => fetchConferenciaDetalheEntrada(selectedMov!),
    enabled: detalheHabilitado && (itemTab === "conferencia" || !!itemAberto),
    staleTime: DETALHE_ABAS_STALE_MS,
  });
  const armazenagemQuery = useQuery({
    queryKey: detalheEntradaKeys.secao(tenantId, selectedMov, "armazenagem"),
    queryFn: () => fetchArmazenagemDetalheEntrada(selectedMov!),
    enabled: detalheHabilitado && (itemTab === "armazenagem" || !!itemAberto),
    staleTime: DETALHE_ABAS_STALE_MS,
  });
  const informacoesQuery = useQuery({
    queryKey: detalheEntradaKeys.secao(tenantId, selectedMov, "informacoes"),
    queryFn: () => fetchInformacoesDetalheEntrada(selectedMov!),
    enabled: detalheHabilitado && itemTab === "informacoes",
    staleTime: DETALHE_ABAS_STALE_MS,
  });

  const itensDetalhe = useMemo(() => itensQuery.data?.itens ?? [], [itensQuery.data]);
  const contagensAbas = itensQuery.data?.contagens ?? null;
  /** Status lido agora do banco (seção itens); a lista pode estar até 30 s atrás. */
  const statusAoVivo = itensQuery.data?.cabecalho.status ?? null;
  const queryDaAba =
    itemTab === "conferencia" ? conferenciaQuery
      : itemTab === "armazenagem" ? armazenagemQuery
        : itemTab === "informacoes" ? informacoesQuery
          : itensQuery;
  const abaCarregando = !!selectedMov && queryDaAba.isLoading;

  // Ao trocar de aba (ou de movimento), a aba que aparece revalida se os dados dela
  // tiverem mais de 5 s: conferência/armazenagem mudam pelo coletor o tempo todo.
  useEffect(() => {
    if (!selectedMov) return;
    revalidarSeAntigo(queryDaAba);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [itemTab, selectedMov]);

  const debouncedPlaca = useDebounce(filterPlacaVeiculo, 400);
  const debouncedParceiro = useDebounce(filterParceiro, 400);

  // Volta à 1ª página quando um filtro muda
  useEffect(() => {
    setPage(1);
  }, [debouncedNumero, debouncedDocumento, debouncedSku, debouncedPlaca, debouncedParceiro, filterStatus, filterTipoEntradaId, filterBoxId, filterDateFrom, filterDateTo, tenantId, empresaId, armazemId]);

  // Tipos de entrada e boxes para filtros
  const tiposEntradaQuery = useQuery({
    queryKey: ["filter-tipos-entrada", tenantId, empresaId],
    queryFn: async () => {
      const { data } = await (supabase as any)
        .from("tipo_entrada")
        .select("id, descricao")
        .eq("tenant_id", tenantId)
        .eq("empresa_id", empresaId)
        .eq("ativo", true)
        .order("descricao");
      return (data || []) as { id: string; descricao: string }[];
    },
    enabled: !!tenantId && !!empresaId,
    staleTime: 5 * 60_000,
  });

  const boxesQuery = useQuery({
    queryKey: ["filter-boxes", tenantId, armazemId],
    queryFn: async () => {
      let q = (supabase as any).from("box").select("id, descricao").eq("tenant_id", tenantId).eq("ativo", true).order("descricao");
      if (armazemId) q = q.eq("armazem_id", armazemId);
      const { data } = await q;
      return (data || []) as { id: string; descricao: string }[];
    },
    enabled: !!tenantId,
    staleTime: 5 * 60_000,
  });

  // Lista via RPC (paginação no servidor)
  const listQuery = useQuery({
    queryKey: [
      "movimentos-entrada-rpc", tenantId, empresaId, armazemId, filterStatus, filterTipoEntradaId, filterBoxId, filterDateFrom, filterDateTo,
      debouncedNumero, debouncedDocumento, debouncedSku, debouncedPlaca, debouncedParceiro, page,
    ],
    queryFn: async () => {
      const { data, error } = await (supabase as any).rpc("listar_movimentos_entrada", {
        p_tenant_id: tenantId,
        p_empresa_id: empresaId || null,
        p_status: filterStatus || null,
        p_data_de: filterDateFrom || null,
        p_data_ate: filterDateTo || null,
        p_numero_movimento: debouncedNumero ? Number(debouncedNumero) : null,
        p_numero_nf: debouncedDocumento || null,
        p_tipo_entrada_id: filterTipoEntradaId || null,
        p_placa_veiculo: debouncedPlaca ? debouncedPlaca.toUpperCase() : null,
        p_box_id: filterBoxId || null,
        p_sku: debouncedSku.trim() || null,
        p_page: page,
        p_page_size: pageSize,
        // Razão social/fantasia contém ou código ERP igual, em qualquer NF do movimento
        // (decidido em listar_movimentos_entrada). Só vai quando preenchido.
        ...(debouncedParceiro.trim() ? { p_parceiro_nome: debouncedParceiro.trim() } : {}),
      });
      if (error) throw error;
      return (data || []) as MovimentoEntradaListItem[];
    },
    enabled: !!tenantId && !!empresaId,
    staleTime: 30_000,
  });

  const listRows = useMemo(() => listQuery.data ?? [], [listQuery.data]);
  const total = Number(listRows[0]?.total_registros ?? 0);
  const loading = listQuery.isLoading;
  const movIdsKey = useMemo(() => listRows.map((r) => r.id).join(","), [listRows]);

  // Operadores atribuídos (enriquecimento paralelo)
  const opsQuery = useQuery({
    queryKey: ["movimentos-entrada-ops", tenantId, movIdsKey],
    queryFn: async () => {
      const ids = movIdsKey ? movIdsKey.split(",") : [];
      if (ids.length === 0) return new Map<string, string[]>();
      return await fetchOperadoresAtribuidos(tenantId!, ids, "MOVIMENTO_ENTRADA_ITEM");
    },
    enabled: !!tenantId && listRows.length > 0,
    staleTime: 30_000,
  });

  const movements: MovEntry[] = useMemo(() => {
    const opsMap = opsQuery.data || new Map<string, string[]>();
    return listRows.map((r) => ({
      id: r.id,
      numero_movimento: r.numero_movimento,
      status: r.status,
      created_at: r.created_at,
      parceiro_nome: r.parceiro_nome || "—",
      tipo_entrada_descricao: r.tipo_entrada_descricao || "—",
      box_descricao: r.box_descricao ?? null,
      operadores_atribuidos: opsMap.get(r.id) || [],
      integracao_resumo: r.integracao_resumo ?? "nao_integra",
      integracao_docs_erro: Number(r.integracao_docs_erro ?? 0),
      total_esperado: Number(r.total_esperado ?? 0),
      total_conferido: Number(r.total_conferido ?? 0),
      total_armazenado: Number(r.total_armazenado ?? 0),
    }));
  }, [listRows, opsQuery.data]);

  // Mantém o status do movimento selecionado em sincronia (controla as ações disponíveis):
  // o status lido agora pela seção itens vence o da lista, que pode estar até 30 s atrás.
  useEffect(() => {
    if (!selectedMov) return;
    if (statusAoVivo) { setSelectedMovStatus(statusAoVivo); return; }
    const atual = movements.find((m) => m.id === selectedMov);
    if (atual) setSelectedMovStatus(atual.status);
  }, [movements, selectedMov, statusAoVivo]);

  const hasErp = useTenantHasErp(tenantId);
  const movSelecionado = movements.find((m) => m.id === selectedMov) ?? null;
  const resumoSelecionado = movSelecionado?.integracao_resumo ?? null;

  // Status ERP ainda filtra só a página carregada (vai para o servidor na fase 3 do plano).
  const filteredMovements = useMemo(() => {
    if (!filterErp) return movements;
    return movements.filter((m) => atendeFiltroErp(m.integracao_resumo, filterErp));
  }, [movements, filterErp]);

  const fetchMovements = useCallback(() => {
    listQuery.refetch();
    opsQuery.refetch();
  }, [listQuery, opsQuery]);

  const selecionarMovimento = (movId: string, movStatus: string) => {
    if (movId === selectedMov) {
      // Clicar de novo no movimento aberto = "quero ver o atual": busca a aba visível agora.
      void queryDaAba.refetch();
      return;
    }
    setSelectedMov(movId);
    setSelectedMovStatus(movStatus);
    setItemTab("itens");
    setFiltroItens("todos");
    setItemAberto(null);
  };

  const fecharDetalhe = useCallback(() => {
    setSelectedMov(null);
    setSelectedMovStatus(null);
    setItemAberto(null);
  }, []);

  // Celular: o detalhe abre em tela cheia e o Voltar do aparelho fecha.
  const detalheCelularAberto = isMobile && !!selectedMov;
  const voltarDoDetalhe = useVoltarFechaDetalhe(detalheCelularAberto, fecharDetalhe);

  /**
   * Depois de uma ação no movimento: invalida o detalhe DELE (todas as abas), esteja ou
   * não selecionado — a aba aberta busca na hora e as outras ao serem abertas.
   */
  const recarregarDetalhe = (movId: string, novoStatus?: string | null) => {
    if (novoStatus && selectedMov === movId) setSelectedMovStatus(novoStatus);
    void invalidarDetalheEntrada(queryClient, tenantId, movId);
  };

  // Pré-carrega a aba Itens ao parar o mouse (ou o foco) sobre o card — ou no primeiro
  // toque no celular: o clique costuma chegar 100–400 ms depois e o detalhe já abre preenchido.
  const prefetchTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const agendarPrefetch = (movId: string) => {
    if (prefetchTimer.current) clearTimeout(prefetchTimer.current);
    prefetchTimer.current = setTimeout(() => prefetchItensDetalheEntrada(queryClient, tenantId, movId), 120);
  };
  const cancelarPrefetch = () => {
    if (prefetchTimer.current) clearTimeout(prefetchTimer.current);
    prefetchTimer.current = null;
  };
  useEffect(() => cancelarPrefetch, []);

  const handleLiberarConferencia = async (movId: string, status: string) => {
    if (normalizarStatusMovimento(status) !== "GERADO") {
      toast.warning("Só movimentos com status Gerado podem ser liberados para conferência.");
      return;
    }
    setExecutando("liberar_conferencia");
    try {
      const { data, error } = await supabase.rpc("gerar_tarefas_conferencia_entrada" as any, {
        p_movimento_entrada_id: movId,
        p_tenant_id: tenantId,
        p_usuario_id: usuarioId,
      });
      if (error) throw error;

      // A RPC retorna jsonb: { sucesso, codigo, mensagem, dados }
      const rpcData = data as any;
      if (!rpcData?.sucesso) {
        toast.error(parseError(rpcData, "gerar-tarefas-conferencia-entrada").title);
        return;
      }
      toast.success(rpcData.mensagem || "Movimento liberado para conferência.");
      fetchMovements();
      recarregarDetalhe(movId, "LIBERADO");
    } catch (err: any) {
      toast.error(parseError(err, "gerar-tarefas-conferencia-entrada").title);
    } finally {
      setExecutando(null);
    }
  };

  const handleRetirarConferencia = async (movId: string, status: string) => {
    const s = normalizarStatusMovimento(status);
    if (s !== "LIBERADO" && s !== "EM_CONFERENCIA") {
      toast.warning("Só movimentos Liberados ou Em conferência podem ser retirados da conferência.");
      return;
    }
    setExecutando("retirar_conferencia");
    try {
      const { error } = await supabase.rpc("rpc_movimento_entrada_retirar_conferencia" as any, { p_movimento_entrada_id: movId });
      if (error) throw error;
      toast.success("Movimento retirado da conferência.");
      fetchMovements();
      recarregarDetalhe(movId, "GERADO");
    } catch (err: any) {
      toast.error(parseError(err, "movimento-entrada-page").title);
    } finally {
      setExecutando(null);
    }
  };

  const openLiberarArmazenagem = (movId: string, status: string) => {
    const blocked = ["GERADO", "EXPORTADO", "CANCELADO", "ARMAZENADO"];
    if (blocked.includes(normalizarStatusMovimento(status))) {
      toast.warning("Este movimento ainda não pode ser liberado para armazenagem.");
      return;
    }
    setLiberarMovId(movId);
    setLiberarMovStatus(status);
    setShowLiberarArmazenagem(true);
  };

  /** Volumes recebidos × conferidos vêm da seção informações da RPC do detalhe (cache por movimento). */
  const openErroTransporteModal = async (movId: string) => {
    try {
      const info = await queryClient.fetchQuery({
        queryKey: detalheEntradaKeys.secao(tenantId, movId, "informacoes"),
        queryFn: () => fetchInformacoesDetalheEntrada(movId),
        staleTime: DETALHE_ABAS_STALE_MS,
      });
      const tv = Number(info.informacoes.total_volume) || 0;
      const tvc = Number(info.informacoes.total_volume_conferido) || 0;
      if (tv === tvc) {
        toast.info("Os volumes conferidos batem com os recebidos. Não é preciso liberar com erro no transporte.");
        return;
      }
    } catch (err) {
      toast.error(parseError(err, "movimento-entrada-detalhe").title);
      return;
    }
    setErroMovId(movId);
    setShowErroModal(true);
  };

  const executarAcao = (acao: AcaoMovimentoEntrada, movId: string, status: string, numero: number | null) => {
    switch (acao) {
      case "liberar_conferencia": void handleLiberarConferencia(movId, status); return;
      case "retirar_conferencia": void handleRetirarConferencia(movId, status); return;
      case "liberar_armazenagem": openLiberarArmazenagem(movId, status); return;
      case "liberar_erro_transporte": void openErroTransporteModal(movId); return;
      case "responsaveis": setResponsaveisMov({ id: movId, numero }); return;
      case "cancelar": setCancelarErro(null); setCancelMovId(movId); return;
      case "cancelar_excluir": setCancelarExcluirMovId(movId); return;
    }
  };

  const handleCancelarMovimento = async () => {
    if (!cancelMovId) return;
    setCancelando(true);
    setCancelarErro(null);
    try {
      const { data, error } = await supabase.rpc("fn_cancelar_movimento_entrada" as any, {
        p_movimento_entrada_id: cancelMovId,
        p_tenant_id: tenantId,
      });
      const falha = error ?? ((data as any)?.sucesso ? null : data);
      if (falha) {
        const p = parseError(falha, "cancelar-movimento-entrada");
        setCancelarErro({ titulo: p.title, instrucao: p.instruction });
        return;
      }
      toast.success((data as any)?.mensagem || "Movimento cancelado.");
      const id = cancelMovId;
      setCancelMovId(null);
      if (selectedMov === id) fecharDetalhe();
      recarregarDetalhe(id);
      fetchMovements();
    } catch (err) {
      const p = parseError(err, "cancelar-movimento-entrada");
      setCancelarErro({ titulo: p.title, instrucao: p.instruction });
    } finally {
      setCancelando(false);
    }
  };

  // Reabrir movimento vindo do detalhe do documento
  useEffect(() => {
    if (!tenantId) return;
    const movParam = getRouteParam("movimento");
    if (!movParam) return;
    clearRouteParam("movimento");
    (async () => {
      const { data } = await (supabase as any)
        .from("movimento_entrada")
        .select("id, numero_movimento, status, created_at")
        .eq("id", movParam)
        .maybeSingle();
      if (!data) return;
      if (data.numero_movimento != null) setFilterNumero(String(data.numero_movimento));
      if (data.created_at) {
        const dia = new Date(data.created_at).toLocaleDateString("en-CA", { timeZone: "America/Fortaleza" });
        setFilterDateFrom(dia);
        setFilterDateTo(dia);
      }
      setPendingMovId(data.id);
    })();
  }, [tenantId]);

  useEffect(() => {
    if (!pendingMovId) return;
    const mov = movements.find((m) => m.id === pendingMovId);
    if (!mov) return;
    setPendingMovId(null);
    selecionarMovimento(mov.id, mov.status);
    setItemTab("informacoes");
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [pendingMovId, movements]);

  // Rolar até a primeira linha com o SKU filtrado (uma vez por movimento/SKU/aba)
  useEffect(() => {
    if (!skuFiltro || !selectedMov || abaCarregando) return;
    const chave = `${selectedMov}|${skuFiltro}|${itemTab}`;
    if (skuScrollRef.current === chave) return;
    const t = setTimeout(() => {
      const el = document.querySelector(`[data-tab-sku="${itemTab}"][data-sku-hit="true"]`);
      if (el) {
        el.scrollIntoView({ block: "center" });
        skuScrollRef.current = chave;
      }
    }, 50);
    return () => clearTimeout(t);
  }, [skuFiltro, selectedMov, itemTab, abaCarregando, itensQuery.data, conferenciaQuery.data, armazenagemQuery.data]);

  /** Filtrar = atualizar: lista de novo e nenhum detalhe em cache continua valendo. */
  const handleSearch = () => {
    setPage(1);
    fetchMovements();
    void invalidarTodosDetalhesEntrada(queryClient, tenantId);
  };

  const hoje = hojeLocal();
  const qtdFiltros = [filterNumero, filterDocumento, filterSku, filterTipoEntradaId, filterBoxId, filterPlacaVeiculo, filterParceiro, filterErp]
    .filter((v) => !!v).length + (filterDateFrom !== hoje || filterDateTo !== hoje ? 1 : 0);
  const limparFiltros = () => {
    setFilterNumero(""); setFilterDocumento(""); setFilterSku(""); setFilterTipoEntradaId(""); setFilterBoxId("");
    setFilterPlacaVeiculo(""); setFilterParceiro(""); setFilterErp(""); setFilterStatus("");
    setFilterDateFrom(hoje); setFilterDateTo(hoje);
  };

  const totalPages = Math.max(1, Math.ceil(total / pageSize));
  const periodo = filterDateFrom === filterDateTo
    ? (filterDateFrom === hoje ? "Hoje" : filterDateFrom.split("-").reverse().join("/"))
    : `${filterDateFrom.split("-").reverse().join("/")} a ${filterDateTo.split("-").reverse().join("/")}`;
  const irParaItensSemPicking = () => { window.location.hash = "/relatorios/picking-nao-cadastrado"; };

  /* ─────────── Detalhe: ações, resumo e alertas ─────────── */

  const statusAtual = statusAoVivo ?? selectedMovStatus ?? movSelecionado?.status ?? null;
  const seloAtual = statusAtual ? seloStatusMovimento(statusAtual) : null;
  const numeroSelecionado = itensQuery.data?.cabecalho.numero_movimento ?? movSelecionado?.numero_movimento ?? null;
  const rotuloSelecionado = `MOV-${numeroSelecionado ?? "—"}`;

  const acoesCelular = useMemo(
    () => acoesMovimentoEntrada(statusAtual, (a) => pode(PERMISSAO_ACAO[a])),
    [statusAtual, pode],
  );
  const paraBarra = (a: AcaoMovimentoEntrada): AcaoBarraMovimento => ({
    chave: a,
    rotulo: ROTULO_ACAO_MOVIMENTO[a],
    destrutiva: ACAO_DESTRUTIVA[a],
    onClick: () => selectedMov && executarAcao(a, selectedMov, statusAtual ?? "", numeroSelecionado),
  });

  const totaisItens = useMemo(() => itensDetalhe.reduce(
    (acc, i) => ({
      esperado: acc.esperado + Number(i.qtd_esperada || 0),
      conferido: acc.conferido + Number(i.qtd_conferida || 0),
      armazenado: acc.armazenado + Number(i.qtd_armazenada || 0),
    }),
    { esperado: 0, conferido: 0, armazenado: 0 },
  ), [itensDetalhe]);
  const contagemItens = useMemo(() => contarFiltrosItens(itensDetalhe), [itensDetalhe]);

  const irParaItens = (f: FiltroItensEntrada) => { setItemTab("itens"); setFiltroItens(f); };
  const alertasDetalhe: AlertaMovimento[] = [];
  if (contagemItens.divergentes > 0) {
    alertasDetalhe.push({ chave: "div", tom: "danger", texto: `${contagemItens.divergentes} ${contagemItens.divergentes === 1 ? "item divergente" : "itens divergentes"}`, onClick: () => irParaItens("divergentes") });
  }
  const infoVolumes = informacoesQuery.data?.informacoes;
  if (infoVolumes?.confirma_volume && infoVolumes.total_volume != null && infoVolumes.total_volume_conferido != null
    && Number(infoVolumes.total_volume) !== Number(infoVolumes.total_volume_conferido)) {
    alertasDetalhe.push({ chave: "vol", tom: "danger", texto: `Volumes: ${fmtQtd(infoVolumes.total_volume)} recebidos, ${fmtQtd(infoVolumes.total_volume_conferido)} conferidos`, onClick: () => setItemTab("informacoes") });
  }
  if ((movSelecionado?.integracao_docs_erro ?? 0) > 0) {
    const n = movSelecionado!.integracao_docs_erro;
    alertasDetalhe.push({ chave: "erp", tom: "danger", texto: `${n} ${n === 1 ? "NF com erro" : "NFs com erro"} no ERP`, onClick: () => setItemTab("informacoes") });
  }
  if (contagemItens.com_alerta > 0) {
    alertasDetalhe.push({ chave: "alerta", tom: "warning", texto: `${contagemItens.com_alerta} ${contagemItens.com_alerta === 1 ? "item sem picking ou sem EAN" : "itens sem picking ou sem EAN"}`, onClick: () => irParaItens("com_alerta") });
  }

  /* ─────────── Render ─────────── */

  const camposFiltro = (
    <>
      <CampoDocumento label="Data de" htmlFor="mov-data-de" className="md:w-40">
        <input id="mov-data-de" type="date" required value={filterDateFrom} onChange={(e) => { if (e.target.value) setFilterDateFrom(e.target.value); }} className={CAMPO_FILTRO} />
      </CampoDocumento>
      <CampoDocumento label="Data até" htmlFor="mov-data-ate" className="md:w-40">
        <input id="mov-data-ate" type="date" required value={filterDateTo} onChange={(e) => { if (e.target.value) setFilterDateTo(e.target.value); }} className={CAMPO_FILTRO} />
      </CampoDocumento>
      <CampoDocumento label="Nº do movimento" htmlFor="mov-numero" className="md:w-32">
        <input id="mov-numero" type="text" inputMode="numeric" value={filterNumero} onChange={(e) => setFilterNumero(e.target.value.replace(/\D/g, ""))} placeholder="Nº" className={CAMPO_FILTRO} />
      </CampoDocumento>
      <CampoDocumento label="Nº da NF" htmlFor="mov-nf" className="md:w-32">
        <input id="mov-nf" type="text" inputMode="numeric" value={filterDocumento} onChange={(e) => setFilterDocumento(e.target.value)} placeholder="NF" className={CAMPO_FILTRO} />
      </CampoDocumento>
      <CampoDocumento label="SKU" htmlFor="filtro-sku-movimento-entrada" className="md:w-32">
        <input id="filtro-sku-movimento-entrada" type="text" value={filterSku} onChange={(e) => setFilterSku(e.target.value)} placeholder="SKU" className={CAMPO_FILTRO} />
      </CampoDocumento>
      {!isMobile && (
        <CampoDocumento label="Status" htmlFor="mov-status" className="md:w-48">
          <select id="mov-status" value={filterStatus} onChange={(e) => setFilterStatus(e.target.value)} className={CAMPO_FILTRO}>
            <option value="">Todos</option>
            {FILTRO_STATUS_MOVIMENTO.map((k) => <option key={k} value={k}>{seloStatusMovimento(k).rotulo}</option>)}
          </select>
        </CampoDocumento>
      )}
      {hasErp && (
        <CampoDocumento label="Status ERP" htmlFor="mov-erp" className="md:w-40">
          <select id="mov-erp" value={filterErp} onChange={(e) => setFilterErp(e.target.value as FiltroErp)} className={CAMPO_FILTRO}>
            <option value="">Todos</option>
            {OPCOES_FILTRO_ERP.map((o) => <option key={o.valor} value={o.valor}>{o.rotulo}</option>)}
          </select>
        </CampoDocumento>
      )}
      <CampoDocumento label="Tipo de entrada" htmlFor="mov-tipo" className="col-span-2 md:w-48">
        <select id="mov-tipo" value={filterTipoEntradaId} onChange={(e) => setFilterTipoEntradaId(e.target.value)} className={CAMPO_FILTRO}>
          <option value="">Todos</option>
          {(tiposEntradaQuery.data || []).map((t) => <option key={t.id} value={t.id}>{t.descricao}</option>)}
        </select>
      </CampoDocumento>
      <CampoDocumento label="Box" htmlFor="mov-box" className="md:w-36">
        <select id="mov-box" value={filterBoxId} onChange={(e) => setFilterBoxId(e.target.value)} className={CAMPO_FILTRO}>
          <option value="">Todos</option>
          {(boxesQuery.data || []).map((b) => <option key={b.id} value={b.id}>{b.descricao}</option>)}
        </select>
      </CampoDocumento>
      <CampoDocumento label="Placa" htmlFor="mov-placa" className="md:w-28">
        <input id="mov-placa" type="text" value={filterPlacaVeiculo} onChange={(e) => setFilterPlacaVeiculo(e.target.value.toUpperCase())} placeholder="ABC1D23" className={cn(CAMPO_FILTRO, "font-mono")} />
      </CampoDocumento>
      <CampoDocumento label="Parceiro" htmlFor="mov-parceiro" className="col-span-2 md:w-56">
        <input id="mov-parceiro" type="text" value={filterParceiro} onChange={(e) => setFilterParceiro(e.target.value)} placeholder="Nome ou código ERP"
          title="Razão social ou nome fantasia (parte do nome, sem diferenciar acentos) ou código ERP exato. Acha o movimento por qualquer NF dele."
          className={CAMPO_FILTRO} />
      </CampoDocumento>
    </>
  );

  const vazioLista = (
    <EmptyState
      title="Nenhum movimento encontrado"
      description={debouncedSku.trim()
        ? `Nenhum movimento com o SKU ${debouncedSku.trim()} no período. Amplie as datas para buscar mais.`
        : debouncedParceiro.trim()
          ? `Nenhum movimento com o parceiro "${debouncedParceiro.trim()}" no período. Amplie as datas para buscar mais.`
        : "Os movimentos aparecem quando documentos de entrada geram um movimento no período escolhido."}
    />
  );

  const paginacao = (
    <div className="flex flex-wrap items-center justify-between gap-2 border-t border-border px-3 py-2">
      <span className="text-caption text-muted-foreground tabular-nums">
        {total === 0 ? "0 movimentos" : `${((page - 1) * pageSize + 1).toLocaleString("pt-BR")}–${Math.min(page * pageSize, total).toLocaleString("pt-BR")} de ${total.toLocaleString("pt-BR")}`}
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

  const selosErp = (mov: MovEntry) => (
    <>
      {hasErp && <ErpStatusBadge resumo={mov.integracao_resumo} compact />}
      {mov.integracao_docs_erro > 0 && (
        <StatusPill tone="danger" dot={false} title="NFs deste recebimento com erro de integração no ERP. Veja em Informações › Documentos vinculados.">
          {mov.integracao_docs_erro} com erro ERP
        </StatusPill>
      )}
    </>
  );

  const abasDetalhe = (scrollEl: HTMLElement | null) => (
    <>
      <TabsContent value="itens" className="m-0">
        {itensQuery.isLoading ? <CarregandoAba cartoes={isMobile} />
          : itensQuery.isError ? <ErroAbaDetalhe erro={itensQuery.error} onTentar={() => itensQuery.refetch()} />
            : (
              <ItensEntradaAba
                key={selectedMov ?? ""}
                itens={itensDetalhe}
                isMobile={isMobile}
                skuDestaque={skuFiltro}
                filtro={filtroItens}
                onFiltro={setFiltroItens}
                onAbrirItem={setItemAberto}
                scrollEl={scrollEl}
              />
            )}
      </TabsContent>
      <TabsContent value="conferencia" className="m-0">
        {conferenciaQuery.isLoading ? <CarregandoAba cartoes={isMobile} />
          : conferenciaQuery.isError ? <ErroAbaDetalhe erro={conferenciaQuery.error} onTentar={() => conferenciaQuery.refetch()} />
            : <ConferenciasEntradaAba linhas={conferenciaQuery.data ?? []} isMobile={isMobile} skuDestaque={skuFiltro} scrollEl={scrollEl} />}
      </TabsContent>
      <TabsContent value="armazenagem" className="m-0">
        {armazenagemQuery.isLoading ? <CarregandoAba cartoes={isMobile} />
          : armazenagemQuery.isError ? <ErroAbaDetalhe erro={armazenagemQuery.error} onTentar={() => armazenagemQuery.refetch()} />
            : <ArmazenagensEntradaAba linhas={armazenagemQuery.data ?? []} isMobile={isMobile} skuDestaque={skuFiltro} scrollEl={scrollEl} />}
      </TabsContent>
      <TabsContent value="informacoes" className="m-0">
        {informacoesQuery.isLoading ? <CarregandoAba cartoes={isMobile} />
          : informacoesQuery.isError ? <ErroAbaDetalhe erro={informacoesQuery.error} onTentar={() => informacoesQuery.refetch()} />
            : informacoesQuery.data && selectedMov ? (
              <InformacoesEntradaAba
                dados={informacoesQuery.data}
                isMobile={isMobile}
                hasErp={hasErp}
                resumoErp={resumoSelecionado}
                movimentoId={selectedMov}
                status={statusAtual}
                podeRemoverDoc={podeRemoverDoc}
                onRemover={setRemocaoDoc}
              />
            ) : <EmptyState title="Informações indisponíveis" description="Atualize o movimento para tentar de novo." />}
      </TabsContent>
    </>
  );

  const rotuloAba = (base: string, n: number | undefined) => (n == null ? base : `${base} (${n.toLocaleString("pt-BR")})`);

  return (
    <div className="flex flex-col gap-4 md:flex-1 md:min-h-0">
      <PageHeader
        className="mb-0"
        title="Movimentos de entrada"
        description={`${periodo} · ${total.toLocaleString("pt-BR")} ${total === 1 ? "movimento" : "movimentos"}`}
        actions={!isMobile && (
          <Button variant="outline" size="sm" onClick={irParaItensSemPicking} title="Itens em movimentos abertos que ainda não têm picking cadastrado">
            <FileWarning aria-hidden="true" />
            Itens sem picking
          </Button>
        )}
      />

      {isMobile ? (
        <>
          <div className="flex items-center gap-2">
            <Button variant="outline" className="h-11 flex-1" aria-expanded={filtrosAbertos} aria-controls="mov-filtros" onClick={() => setFiltrosAbertos((v) => !v)}>
              <Filter aria-hidden="true" />
              Filtros{qtdFiltros > 0 && ` (${qtdFiltros})`}
            </Button>
            <DropdownMenu>
              <DropdownMenuTrigger asChild>
                <Button variant="outline" className="h-11" aria-label="Mais ações">
                  <MoreHorizontal aria-hidden="true" />
                  Mais ações
                </Button>
              </DropdownMenuTrigger>
              <DropdownMenuContent align="end" className="w-56">
                <DropdownMenuItem className="min-h-11" onSelect={handleSearch}>
                  <RefreshCw aria-hidden="true" /> Atualizar
                </DropdownMenuItem>
                <DropdownMenuItem className="min-h-11" onSelect={irParaItensSemPicking}>
                  <FileWarning aria-hidden="true" /> Itens sem picking
                </DropdownMenuItem>
              </DropdownMenuContent>
            </DropdownMenu>
          </div>
          {filtrosAbertos && (
            <div id="mov-filtros" className="grid grid-cols-2 gap-3 rounded-lg border border-border bg-card p-3">
              {camposFiltro}
              {qtdFiltros > 0 && <Button variant="ghost" className="col-span-2 h-11" onClick={limparFiltros}>Limpar filtros</Button>}
            </div>
          )}
          <ChipsFiltro
            rotulo="Filtrar por status"
            valor={filterStatus}
            onChange={setFilterStatus}
            opcoes={[{ valor: "", rotulo: "Todos" }, ...FILTRO_STATUS_MOVIMENTO.map((s) => ({ valor: s, rotulo: seloStatusMovimento(s).rotulo }))]}
          />
          <div className="rounded-lg border border-border bg-card">
            {loading ? (
              <div className="space-y-2 p-3" aria-busy="true" aria-label="Carregando movimentos">
                {Array.from({ length: 4 }).map((_, i) => <Skeleton key={i} className="h-32 w-full" />)}
              </div>
            ) : listQuery.isError ? (
              <ErroAbaDetalhe erro={listQuery.error} onTentar={() => listQuery.refetch()} />
            ) : filteredMovements.length === 0 ? vazioLista : (
              <ul aria-label="Movimentos de entrada" className="space-y-2 p-3">
                {filteredMovements.map((mov) => (
                  <li key={mov.id}>
                    <CartaoMovimento
                      rotulo={`MOV-${mov.numero_movimento ?? "—"}`}
                      selo={seloStatusMovimento(mov.id === selectedMov && statusAoVivo ? statusAoVivo : mov.status)}
                      selosExtras={(hasErp && mov.integracao_resumo && mov.integracao_resumo !== "nao_integra") || mov.integracao_docs_erro > 0 ? selosErp(mov) : null}
                      parceiro={mov.parceiro_nome}
                      progressoTexto={textoProgresso(mov)}
                      fracEtapa={progressoMovimento(mov.total_esperado, mov.total_conferido, 0).fracConferido}
                      fracFinal={progressoMovimento(mov.total_esperado, 0, mov.total_armazenado).fracArmazenado}
                      rodape={[textoResponsaveis(mov.operadores_atribuidos), mov.box_descricao, formatDateTime(mov.created_at)].filter(Boolean).join(" · ")}
                      ativo={mov.id === selectedMov}
                      onPreCarregar={() => prefetchItensDetalheEntrada(queryClient, tenantId, mov.id)}
                      onAbrir={() => selecionarMovimento(mov.id, mov.status)}
                    />
                  </li>
                ))}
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
          {/* Lista de movimentos */}
          <div className="flex w-80 shrink-0 flex-col overflow-hidden rounded-lg border border-border bg-card">
            <div className="flex-1 overflow-auto">
              {loading ? (
                <div className="space-y-2 p-3" aria-busy="true" aria-label="Carregando movimentos">
                  {Array.from({ length: 6 }).map((_, i) => <Skeleton key={i} className="h-24 w-full" />)}
                </div>
              ) : listQuery.isError ? (
                <ErroAbaDetalhe erro={listQuery.error} onTentar={() => listQuery.refetch()} />
              ) : filteredMovements.length === 0 ? vazioLista : (
                filteredMovements.map((mov) => {
                  // No movimento aberto, o status lido agora pelo detalhe vence o da lista (até 30 s atrás).
                  const statusMov = mov.id === selectedMov && statusAoVivo ? statusAoVivo : mov.status;
                  const selo = seloStatusMovimento(statusMov);
                  const prog = progressoMovimento(mov.total_esperado, mov.total_conferido, mov.total_armazenado);
                  const temErp = (hasErp && mov.integracao_resumo && mov.integracao_resumo !== "nao_integra") || mov.integracao_docs_erro > 0;
                  return (
                    <div key={mov.id} className={cn("flex items-start gap-1 border-b border-border/60 px-3 py-3 transition-colors hover:bg-muted/50", selectedMov === mov.id && "bg-muted")}>
                      <div
                        role="button"
                        tabIndex={0}
                        aria-label={`MOV-${mov.numero_movimento ?? "—"}, ${selo.rotulo}`}
                        aria-current={selectedMov === mov.id ? "true" : undefined}
                        onClick={() => { cancelarPrefetch(); selecionarMovimento(mov.id, statusMov); }}
                        onKeyDown={(e) => { if (e.key === "Enter" || e.key === " ") { e.preventDefault(); selecionarMovimento(mov.id, statusMov); } }}
                        onMouseEnter={() => agendarPrefetch(mov.id)}
                        onMouseLeave={cancelarPrefetch}
                        onFocus={() => agendarPrefetch(mov.id)}
                        className="min-w-0 flex-1 cursor-pointer space-y-1.5 rounded-md focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                      >
                        <div className="flex items-center justify-between gap-2">
                          <span className="font-mono text-body-sm font-medium text-foreground">MOV-{mov.numero_movimento ?? "—"}</span>
                          <StatusPill tone={selo.tom}>{selo.rotulo}</StatusPill>
                        </div>
                        {temErp && <div className="flex flex-wrap items-center gap-1">{selosErp(mov)}</div>}
                        <p className="truncate text-body-sm text-foreground" title={mov.parceiro_nome}>{mov.parceiro_nome}</p>
                        <BarraProgressoMovimento fracEtapa={prog.fracConferido} fracFinal={prog.fracArmazenado} rotulo={textoProgresso(mov)} />
                        <p className="text-caption text-muted-foreground tabular-nums">{textoProgresso(mov)}</p>
                        <p className="truncate text-caption text-muted-foreground" title={mov.operadores_atribuidos.join(", ")}>
                          {textoResponsaveis(mov.operadores_atribuidos)} · {formatDateTime(mov.created_at)}
                        </p>
                      </div>
                      <MenuAcoesDesktop
                        rotulo={`MOV-${mov.numero_movimento ?? "—"}`}
                        acoes={ACOES_MENU_DESKTOP.filter((a) => pode(PERMISSAO_ACAO[a]))}
                        onAcao={(a) => executarAcao(a, mov.id, statusMov, mov.numero_movimento ?? null)}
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
            {!selectedMov ? (
              <EmptyState title="Selecione um movimento" description="Os itens, as conferências e as armazenagens do movimento aparecem aqui." />
            ) : (
              <Tabs value={itemTab} onValueChange={setItemTab} className="flex min-h-0 flex-1 flex-col overflow-hidden">
                <div className="flex shrink-0 flex-wrap items-center gap-x-4 gap-y-1 border-b border-border px-4 py-2">
                  <span className="font-mono text-body font-medium text-foreground">{rotuloSelecionado}</span>
                  {seloAtual && <StatusPill tone={seloAtual.tom}>{seloAtual.rotulo}</StatusPill>}
                  {itensQuery.data && (
                    <span className="text-body-sm text-muted-foreground tabular-nums">
                      Esperado {fmtQtd(totaisItens.esperado)} · Conferido {fmtQtd(totaisItens.conferido)} · Armazenado {fmtQtd(totaisItens.armazenado)}
                    </span>
                  )}
                  {queryDaAba.isFetching && !queryDaAba.isLoading && <Loader2 className="h-4 w-4 animate-spin text-muted-foreground" aria-label="Atualizando" />}
                </div>
                <TabsList className="w-full shrink-0 justify-start rounded-none border-b border-border bg-transparent px-3">
                  <TabsTrigger value="itens">{rotuloAba("Itens", itensQuery.data ? itensDetalhe.length : undefined)}</TabsTrigger>
                  <TabsTrigger value="conferencia">{rotuloAba("Conferência", contagensAbas?.conferencias)}</TabsTrigger>
                  <TabsTrigger value="armazenagem">{rotuloAba("Armazenagem", contagensAbas?.armazenagens)}</TabsTrigger>
                  <TabsTrigger value="informacoes">Informações</TabsTrigger>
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
            <Button variant="ghost" size="icon" className="h-11 w-11" aria-label="Atualizar movimento"
              onClick={() => void invalidarDetalheEntrada(queryClient, tenantId, selectedMov)}>
              <RefreshCw className={cn(queryDaAba.isFetching && "animate-spin")} aria-hidden="true" />
            </Button>
          )}
        >
          <ResumoNumeros
            numeros={[
              { rotulo: "Esperado", valor: itensQuery.data ? fmtQtd(totaisItens.esperado) : "—" },
              { rotulo: "Conferido", valor: itensQuery.data ? fmtQtd(totaisItens.conferido) : "—" },
              { rotulo: "Armazenado", valor: itensQuery.data ? fmtQtd(totaisItens.armazenado) : "—" },
            ]}
            contexto={movSelecionado
              ? [movSelecionado.parceiro_nome, movSelecionado.box_descricao, textoResponsaveis(movSelecionado.operadores_atribuidos)].filter(Boolean).join(" · ")
              : null}
          />
          <AlertasMovimento alertas={alertasDetalhe} />
          <Tabs value={itemTab} onValueChange={setItemTab}>
            <TabsList className="sticky top-0 z-10 grid h-auto w-full grid-cols-4 rounded-none border-b border-border bg-background p-1">
              <TabsTrigger value="itens" className="h-11 px-1">Itens</TabsTrigger>
              <TabsTrigger value="conferencia" className="h-11 px-1">{rotuloAba("Conf.", contagensAbas?.conferencias)}</TabsTrigger>
              <TabsTrigger value="armazenagem" className="h-11 px-1">{rotuloAba("Armaz.", contagensAbas?.armazenagens)}</TabsTrigger>
              <TabsTrigger value="informacoes" className="h-11 px-1">Info</TabsTrigger>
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

      <PainelItemEntrada
        item={itemAberto}
        onFechar={() => setItemAberto(null)}
        conferencias={conferenciaQuery.data ?? []}
        armazenagens={armazenagemQuery.data ?? []}
        carregando={conferenciaQuery.isLoading || armazenagemQuery.isLoading}
      />

      {remocaoDoc && selectedMov && remocaoDoc.documento_entrada_id && (
        <RemoverDocumentoMovimentoModal
          open={!!remocaoDoc}
          onClose={() => setRemocaoDoc(null)}
          tipo="entrada"
          movimentoId={selectedMov}
          empresaId={empresaId ?? ""}
          documento={{ id: remocaoDoc.documento_entrada_id, numero: remocaoDoc.numero_nota, parceiro: remocaoDoc.razaosocial || "—" }}
          onSuccess={(res) => {
            recarregarDetalhe(selectedMov, res?.status_atual ?? null);
            ["movimentos-entrada-rpc", "movimentos-entrada-ops", "entradas-lista", "movimento-documento-remocao"].forEach((k) =>
              queryClient.invalidateQueries({ queryKey: [k] }));
          }}
        />
      )}

      {/* Liberar com erro no transporte (unificado com registro de ocorrência) */}
      {erroMovId && (
        <LiberarErroTransporteModal
          open={showErroModal}
          onClose={() => setShowErroModal(false)}
          movimentoEntradaId={erroMovId}
          onSuccess={() => {
            fetchMovements();
            recarregarDetalhe(erroMovId, "LIBERADO");
          }}
        />
      )}

      {/* Liberar armazenagem (unificado) */}
      {liberarMovId && (
        <LiberarArmazenagemModal
          open={showLiberarArmazenagem}
          onClose={() => setShowLiberarArmazenagem(false)}
          movimentoEntradaId={liberarMovId}
          statusMovimento={liberarMovStatus}
          onSuccess={() => {
            fetchMovements();
            recarregarDetalhe(liberarMovId, "LIB_ARMAZENAGEM");
          }}
        />
      )}

      {/* Cancelar movimento */}
      <Dialog open={!!cancelMovId} onOpenChange={(v) => { if (!v && !cancelando) { setCancelMovId(null); setCancelarErro(null); } }}>
        <DialogContent className={cn("max-w-md", PAINEL_CELULAR)}>
          <DialogHeader className="text-left">
            <DialogTitle className="text-heading-sm">Cancelar movimento</DialogTitle>
            <DialogDescription className="text-body-sm">
              O movimento e as tarefas abertas dele são cancelados. As NFs voltam a ficar disponíveis para gerar outro movimento.
            </DialogDescription>
          </DialogHeader>
          {cancelarErro && (
            <div role="alert" className="rounded-md border border-danger/25 bg-danger/10 p-3">
              <p className="text-body-sm font-medium text-danger">{cancelarErro.titulo}</p>
              {cancelarErro.instrucao && <p className="mt-1 text-caption text-muted-foreground">{cancelarErro.instrucao}</p>}
            </div>
          )}
          <DialogFooter className="gap-2 max-sm:flex-col-reverse">
            <Button variant="outline" onClick={() => { setCancelMovId(null); setCancelarErro(null); }} disabled={cancelando}>Voltar</Button>
            <Button variant="destructive" onClick={handleCancelarMovimento} disabled={cancelando}>
              {cancelando && <Loader2 className="animate-spin" aria-hidden="true" />}
              Cancelar movimento
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      <CancelarExcluirDocumentoDialog
        open={!!cancelarExcluirMovId}
        movimentoId={cancelarExcluirMovId}
        onClose={() => setCancelarExcluirMovId(null)}
        onSuccess={(r) => {
          const movId = r.dados.movimento_entrada_id;
          if (selectedMov === movId) fecharDetalhe();
          recarregarDetalhe(movId);
          fetchMovements();
        }}
      />

      <ResponsaveisOndaModal
        open={!!responsaveisMov}
        fonte={FONTE_ENTRADA}
        movimentoSaidaId={responsaveisMov?.id || null}
        numeroOnda={responsaveisMov?.numero ?? null}
        onClose={() => setResponsaveisMov(null)}
        onSuccess={() => { listQuery.refetch(); opsQuery.refetch(); if (responsaveisMov) recarregarDetalhe(responsaveisMov.id); }}
      />
    </div>
  );
}

/** As abas do celular precisam do elemento que rola no detalhe (lista virtual). */
function AbasCelular({ render }: { render: (scrollEl: HTMLElement | null) => React.ReactNode }) {
  const scrollEl = useScrollDetalhe();
  return <>{render(scrollEl)}</>;
}

/** Menu de ações do movimento na lista do desktop. */
function MenuAcoesDesktop({ rotulo, acoes, onAcao }: {
  rotulo: string;
  acoes: AcaoMovimentoEntrada[];
  onAcao: (a: AcaoMovimentoEntrada) => void;
}) {
  if (acoes.length === 0) return null;
  const comuns = acoes.filter((a) => !ACAO_DESTRUTIVA[a]);
  const destrutivas = acoes.filter((a) => ACAO_DESTRUTIVA[a]);
  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <Button variant="ghost" size="icon" className="h-8 w-8 shrink-0" aria-label={`Ações do ${rotulo}`}>
          <MoreHorizontal aria-hidden="true" />
        </Button>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end" className="w-60">
        {comuns.map((a) => <DropdownMenuItem key={a} onSelect={() => onAcao(a)}>{ROTULO_ACAO_MOVIMENTO[a]}</DropdownMenuItem>)}
        {comuns.length > 0 && destrutivas.length > 0 && <DropdownMenuSeparator />}
        {destrutivas.map((a) => (
          <DropdownMenuItem key={a} className="text-danger focus:text-danger" onSelect={() => onAcao(a)}>{ROTULO_ACAO_MOVIMENTO[a]}</DropdownMenuItem>
        ))}
      </DropdownMenuContent>
    </DropdownMenu>
  );
}
