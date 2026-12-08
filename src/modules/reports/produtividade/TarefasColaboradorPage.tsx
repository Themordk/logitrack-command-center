import { dataLocalISO } from "@/lib/dateUtils";
import { useEffect, useMemo, useState } from "react";
import { useTenant } from "@/contexts/TenantContext";
import { supabase } from "@/integrations/supabase/client";
import { toast } from "sonner";
import { ArrowLeft, ChevronUp, ChevronDown, ChevronsUpDown, Loader2 } from "lucide-react";
import { ReportHeader } from "../components/ReportHeader";
import { DESCRICAO_PDF_WIDTH_MM } from "../components/reportColumns";
import { DescricaoCell } from "@/components/DescricaoCell";
import {
  fetchTarefasColaborador,
  fetchLmsMetricas,
  fetchIndiretoDetalhe,
  formatarLocalCurto,
  formatSegundos,
  type TarefaColaboradorRow,
  type LmsLinha,
  type IndiretoDetalhe,
} from "./produtividade.service";
import { formatarPct, formatarTempo, divisaoTempo, textoCalculadoEm } from "./produtividadeCalculo";
import { definicaoTermo } from "@/modules/lms/glossario";
import {
  exportToExcel,
  exportToPdf,
  fmtNumberBR,
  fmtDateTimeBR,
  type ExportColumn,
} from "../utils/exporters";
import { formatDateTimeNaive, nowDisplay } from "@/utils/dateTime";
import { EmptyState, KpiCard, StatusPill, type Tone } from "@/components/ds";
import { Button } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";
import { useIsMobile } from "@/hooks/use-mobile";
import { cn } from "@/lib/utils";
import { Metrica, OrdenacaoCartoes, PaginacaoLista, RodapeCartao } from "./ListaControles";
import { parseError } from "@/lib/errorMapper";

interface Props {
  usuarioId: string;
  onNavigate?: (path: string) => void;
  dataInicio?: string;
  dataFim?: string;
}

const PAGE_SIZE = 20;

function diasAtras(n: number): string {
  const d = new Date();
  d.setDate(d.getDate() - n);
  return dataLocalISO(d);
}
function hojeISO(): string {
  return dataLocalISO();
}

function formatDuracao(seg: number | null | undefined): string {
  if (!seg || seg <= 0) return "—";
  if (seg < 60) return `${Math.round(seg)}s`;
  const h = Math.floor(seg / 3600);
  const m = Math.floor((seg % 3600) / 60);
  const s = Math.floor(seg % 60);
  if (h > 0) return `${h}h ${m}min`;
  return `${m}min ${s}s`;
}

function slugify(s: string): string {
  return (s || "operador")
    .normalize("NFD").replace(/[\u0300-\u036f]/g, "")
    .replace(/[^a-zA-Z0-9]+/g, "_")
    .replace(/^_+|_+$/g, "")
    .toLowerCase();
}

/** Status da execução: concluída = success, iniciada = info, atribuída e cancelada = neutral. */
const STATUS_SELO: Record<string, { rotulo: string; tom: Tone }> = {
  CONCLUIDA: { rotulo: "Concluída", tom: "success" },
  CANCELADA: { rotulo: "Cancelada", tom: "neutral" },
  INICIADA: { rotulo: "Iniciada", tom: "info" },
  ATRIBUIDA: { rotulo: "Atribuída", tom: "neutral" },
};

type SortKey =
  | "atribuido_em" | "concluido_em" | "tipo_tarefa_descricao" | "tipo_tarefa_categoria" | "tarefa_id"
  | "produto_sku" | "produto_descricao" | "quantidade_requerida"
  | "quantidade_executada" | "quantidade_cortada" | "duracao_segundos"
  | "espera_segundos" | "endereco_origem" | "endereco_destino"
  | "status_execucao" | "lote";

export function TarefasColaboradorPage({ usuarioId, onNavigate, dataInicio: propInicio, dataFim: propFim }: Props) {
  const { tenantId, empresaId, empresaVersion, armazemId, usuarioNome } = useTenant();
  const isMobile = useIsMobile();

  const [dataInicio, setDataInicio] = useState<string>(propInicio || diasAtras(7));
  const [dataFim, setDataFim] = useState<string>(propFim || hojeISO());
  const [tipoTarefaId, setTipoTarefaId] = useState<string>("");
  const [statusFiltro, setStatusFiltro] = useState<string>("");
  const [buscaSku, setBuscaSku] = useState<string>("");

  const [tiposTarefa, setTiposTarefa] = useState<{ id: string; descricao: string }[]>([]);
  const [rows, setRows] = useState<TarefaColaboradorRow[]>([]);
  const [loading, setLoading] = useState(false);
  const [generatedAt, setGeneratedAt] = useState<string>("");

  const [sortKey, setSortKey] = useState<SortKey>("atribuido_em");
  const [sortDir, setSortDir] = useState<"asc" | "desc">("desc");
  const [page, setPage] = useState(1);
  // Fase 4: consolidado do operador no período, da fonte única (igual ao relatório e ao Scorecard)
  const [consolidado, setConsolidado] = useState<LmsLinha | null>(null);
  const [indireto, setIndireto] = useState<IndiretoDetalhe | null>(null);

  // Carrega tipos de tarefa
  useEffect(() => {
    if (!tenantId) return;
    (async () => {
      const { data } = await (supabase as any)
        .from("tipo_tarefa")
        .select("id, descricao")
        .eq("tenant_id", tenantId)
        .order("descricao");
      setTiposTarefa(data || []);
    })();
  }, [tenantId, empresaVersion]);

  const buscar = async () => {
    if (!tenantId || !usuarioId) return;
    if (!dataInicio || !dataFim) {
      toast.error("Período obrigatório.");
      return;
    }
    setLoading(true);
    try {
      const data = await fetchTarefasColaborador({
        tenant_id: tenantId,
        usuario_id: usuarioId,
        data_inicio: dataInicio,
        data_fim: dataFim,
        empresa_id: empresaId || null,
        armazem_id: armazemId || null,
        tipo_tarefa_id: tipoTarefaId || null,
        status: statusFiltro || null,
      });
      setRows(data);
      setGeneratedAt(nowDisplay());
      setPage(1);
      fetchLmsMetricas<LmsLinha>({
        tenantId, empresaId: empresaId || null, armazemId: armazemId || null,
        dataInicio, dataFim, usuarioId, turnoId: null,
      }, "OPERADOR")
        .then((r) => setConsolidado(r.linhas.find((l) => l.usuario_id === usuarioId) ?? null))
        .catch(() => setConsolidado(null));
      // Fase 10.35: de onde veio o tempo indireto (até 31 dias)
      setIndireto(null);
      if (tenantId && diasEntre(dataInicio, dataFim) <= 31) {
        fetchIndiretoDetalhe(tenantId, usuarioId, dataInicio, dataFim).then(setIndireto).catch(() => setIndireto(null));
      }
    } catch (e: any) {
      const parsed = parseError(e, "carregar tarefas-colaborador");
      const fallbackToRaw = !parsed.errorCode && parsed.title === "Ocorreu um erro inesperado.";
      toast.error(fallbackToRaw ? "Erro ao carregar tarefas." : parsed.title);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    if (tenantId && usuarioId) buscar();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [tenantId, usuarioId, empresaId, empresaVersion, tipoTarefaId, statusFiltro]);

  const nomeOperador = rows[0]?.usuario_nome || "Operador";

  // Filtro client-side por SKU/produto
  const filtered = useMemo(() => {
    const q = buscaSku.trim().toLowerCase();
    if (!q) return rows;
    return rows.filter((r) =>
      (r.produto_sku || "").toLowerCase().includes(q) ||
      (r.produto_descricao || "").toLowerCase().includes(q)
    );
  }, [rows, buscaSku]);

  const sorted = useMemo(() => {
    const arr = [...filtered];
    const dir = sortDir === "asc" ? 1 : -1;
    arr.sort((a, b) => {
      const va: any = (a as any)[sortKey];
      const vb: any = (b as any)[sortKey];
      if (va == null && vb == null) return 0;
      if (va == null) return 1;
      if (vb == null) return -1;
      if (typeof va === "number" && typeof vb === "number") return (va - vb) * dir;
      return String(va).localeCompare(String(vb), "pt-BR") * dir;
    });
    return arr;
  }, [filtered, sortKey, sortDir]);

  const totalPages = Math.max(1, Math.ceil(sorted.length / PAGE_SIZE));
  const pageRows = sorted.slice((page - 1) * PAGE_SIZE, page * PAGE_SIZE);

  const toggleSort = (k: SortKey) => {
    if (sortKey === k) setSortDir(sortDir === "asc" ? "desc" : "asc");
    else { setSortKey(k); setSortDir("asc"); }
    setPage(1);
  };

  const kpis = useMemo(() => {
    const total = filtered.length;
    const itens = filtered.reduce((s, r) => s + Number(r.quantidade_executada || 0), 0);
    const tempo = filtered.reduce((s, r) => s + Number(r.duracao_segundos || 0), 0);
    const horas = tempo / 3600;
    const prodHora = horas > 0 ? itens / horas : 0;
    return { total, itens, tempo, prodHora };
  }, [filtered]);

  const totais = useMemo(() => {
    return {
      qtdReq: filtered.reduce((s, r) => s + Number(r.quantidade_requerida || 0), 0),
      qtdExec: filtered.reduce((s, r) => s + Number(r.quantidade_executada || 0), 0),
      qtdCort: filtered.reduce((s, r) => s + Number(r.quantidade_cortada || 0), 0),
      duracao: filtered.reduce((s, r) => s + Number(r.duracao_segundos || 0), 0),
      esperaMedia: filtered.length
        ? filtered.reduce((s, r) => s + Number(r.espera_segundos || 0), 0) / filtered.length
        : 0,
    };
  }, [filtered]);

  const exportColumns: ExportColumn[] = [
    { key: "atribuido_em", label: "Atribuição", format: (r) => fmtDateTimeBR(r.atribuido_em) },
    { key: "concluido_em", label: "Execução", format: (r) => (r.concluido_em ? fmtDateTimeBR(r.concluido_em) : "") },
    { key: "tipo_tarefa_descricao", label: "Tipo Tarefa" },
    { key: "tipo_tarefa_categoria", label: "Categoria", format: (r) => r.tipo_tarefa_categoria || "" },
    { key: "tarefa_id", label: "ID Tarefa", format: (r) => (r.tarefa_id || "").slice(0, 8) },
    { key: "produto_sku", label: "SKU", format: (r) => r.produto_sku || "" },
    { key: "produto_descricao", label: "Produto", format: (r) => r.produto_descricao || "", width: DESCRICAO_PDF_WIDTH_MM },
    { key: "quantidade_requerida", label: "Qtd Req.", align: "right", format: (r) => fmtNumberBR(r.quantidade_requerida) },
    { key: "quantidade_executada", label: "Qtd Exec.", align: "right", format: (r) => fmtNumberBR(r.quantidade_executada) },
    { key: "quantidade_cortada", label: "Qtd Cort.", align: "right", format: (r) => fmtNumberBR(r.quantidade_cortada) },
    { key: "duracao_segundos", label: "Duração", align: "right", format: (r) => formatDuracao(r.duracao_segundos) },
    { key: "espera_segundos", label: "Espera", align: "right", format: (r) => formatDuracao(r.espera_segundos) },
    { key: "endereco_origem", label: "Origem", format: (r) => r.endereco_origem || "" },
    { key: "endereco_destino", label: "Destino", format: (r) => r.endereco_destino || "" },
    { key: "status_execucao", label: "Status" },
    { key: "lote", label: "Lote", format: (r) => r.lote || "" },
  ];

  const activeFilters: Record<string, string> = {
    "Período": `${dataInicio} a ${dataFim}`,
  };
  if (tipoTarefaId) {
    const t = tiposTarefa.find((x) => x.id === tipoTarefaId);
    if (t) activeFilters["Tipo"] = t.descricao;
  }
  if (statusFiltro) activeFilters["Status"] = statusFiltro;
  if (buscaSku) activeFilters["Busca"] = buscaSku;

  const filenameBase = `tarefas_operador_${slugify(nomeOperador)}_${dataInicio}_${dataFim}`;
  const canExport = !loading && sorted.length > 0;

  const handleExcel = () => exportToExcel(filenameBase, exportColumns, sorted);
  const handlePdf = () =>
    exportToPdf(filenameBase, exportColumns, sorted, {
      title: `Tarefas — ${nomeOperador}`,
      generatedAt: generatedAt || nowDisplay(),
      usuario: usuarioNome || "—",
      total: sorted.length,
      filters: activeFilters,
    });

  const goBack = () => {
    if (onNavigate) onNavigate("/relatorios/produtividade");
    else window.location.hash = "/relatorios/produtividade";
  };

  const statusPill = (st: string) => {
    const sel = STATUS_SELO[st];
    return <StatusPill tone={sel?.tom ?? "neutral"}>{sel?.rotulo ?? st}</StatusPill>;
  };

  return (
    <div className="space-y-4">
      <Button variant="ghost" size="sm" className="-ml-2 text-muted-foreground" onClick={goBack}>
        <ArrowLeft aria-hidden="true" />Voltar para produtividade
      </Button>

      <ReportHeader
        title={nomeOperador}
        subtitle={`Detalhamento de tarefas · ${dataInicio} a ${dataFim}`}
        generatedAt={generatedAt || "—"}
        total={sorted.length}
        filters={activeFilters}
        onExportExcel={canExport ? handleExcel : undefined}
        onExportPdf={canExport ? handlePdf : undefined}
        exportDisabled={!canExport}
      />

      {/* Filtros */}
      <div className="rounded-lg border border-border bg-card p-3">
        <div className="grid grid-cols-2 lg:grid-cols-5 gap-3">
          <Field label="Data início" htmlFor="tc-ini">
            <input id="tc-ini" type="date" value={dataInicio} onChange={(e) => setDataInicio(e.target.value)} className={inputCls} />
          </Field>
          <Field label="Data fim" htmlFor="tc-fim">
            <input id="tc-fim" type="date" value={dataFim} onChange={(e) => setDataFim(e.target.value)} className={inputCls} />
          </Field>
          <Field label="Tipo de tarefa" htmlFor="tc-tipo" className="col-span-2 lg:col-span-1">
            <select id="tc-tipo" value={tipoTarefaId} onChange={(e) => setTipoTarefaId(e.target.value)} className={inputCls}>
              <option value="">Todos</option>
              {tiposTarefa.map((t) => <option key={t.id} value={t.id}>{t.descricao}</option>)}
            </select>
          </Field>
          <Field label="Status" htmlFor="tc-status" className="col-span-2 lg:col-span-1">
            <select id="tc-status" value={statusFiltro} onChange={(e) => setStatusFiltro(e.target.value)} className={inputCls}>
              <option value="">Todos</option>
              <option value="CONCLUIDA">Concluída</option>
              <option value="CANCELADA">Cancelada</option>
              <option value="INICIADA">Iniciada</option>
              <option value="ATRIBUIDA">Atribuída</option>
            </select>
          </Field>
          <Field label="Buscar SKU ou produto" htmlFor="tc-busca" className="col-span-2 lg:col-span-1">
            <input
              id="tc-busca"
              type="text"
              value={buscaSku}
              onChange={(e) => { setBuscaSku(e.target.value); setPage(1); }}
              placeholder="SKU ou descrição"
              className={inputCls}
            />
          </Field>
        </div>
        <div className="mt-3 flex items-center gap-2">
          <Button size="sm" className="w-full md:w-auto" onClick={buscar} disabled={loading}>
            {loading && <Loader2 className="animate-spin" aria-hidden="true" />}
            Atualizar
          </Button>
        </div>
      </div>

      {/* KPIs */}
      <div className="grid grid-cols-2 md:grid-cols-4 gap-3">
        <KpiCard loading={loading && rows.length === 0} label="Total de tarefas" value={fmtNumberBR(kpis.total)} />
        <KpiCard loading={loading && rows.length === 0} label="Itens movimentados" value={fmtNumberBR(Math.round(kpis.itens))} />
        <KpiCard loading={loading && rows.length === 0} label="Duração somada" hint="Soma da duração das tarefas da lista" value={formatDuracao(kpis.tempo)} />
        <KpiCard loading={loading && rows.length === 0} label="Itens por hora" hint="Itens movimentados ÷ duração somada da lista" value={kpis.prodHora.toFixed(1).replace(".", ",")} />
      </div>
      {consolidado && (
        <div className="rounded-lg border border-border bg-card px-4 py-3 text-body-sm text-muted-foreground flex flex-wrap items-center gap-x-6 gap-y-1"
          title="Consolidado LMS do operador no período (sobreposições contadas uma vez): os mesmos números do relatório de Produtividade e do Scorecard">
          <span className="w-full font-medium text-foreground md:w-auto">Consolidado LMS</span>
          <span>Disponível <b className="font-medium text-foreground tabular-nums">{formatarTempo(consolidado.tempo_disponivel)}</b></span>
          <span>Direto <b className="font-medium text-foreground tabular-nums">{formatarTempo(consolidado.tempo_direto)}</b></span>
          <span title={definicaoTermo("tempo_indireto")}>Indireto <b className="font-medium text-foreground tabular-nums">{formatarTempo(consolidado.tempo_indireto)}</b></span>
          <span title={definicaoTermo("entre_tarefas")}>Entre tarefas <b className="font-medium text-foreground tabular-nums">{formatarTempo(divisaoTempo(consolidado).entre)}</b></span>
          <span title={definicaoTermo("tempo_ocioso")}>Ocioso <b className="font-medium text-foreground tabular-nums">{formatarTempo(divisaoTempo(consolidado).parado)}</b></span>
          <span>Utilização <b className="font-medium text-foreground tabular-nums">{formatarPct(consolidado.utilizacao_pct)}</b></span>
          <span>Performance <b className="font-medium text-foreground tabular-nums">{formatarPct(consolidado.performance_pct)}</b></span>
          <span>Eficiência <b className="font-medium text-foreground tabular-nums">{formatarPct(consolidado.eficiencia_pct)}</b></span>
          <StatusPill tone={consolidado.origem === "REAL" ? "neutral" : "warning"} dot={false}>{consolidado.origem === "REAL" ? "Real" : "Estimado"}</StatusPill>
          {textoCalculadoEm(consolidado.calculado_em) && <span className="text-caption md:ml-auto">{textoCalculadoEm(consolidado.calculado_em)}</span>}
        </div>
      )}
      {indireto && indireto.consolidado.tempo_indireto > 0 && <PainelIndireto dados={indireto} compacto={isMobile} />}

      {/* Tarefas: tabela no desktop, cartões no celular */}
      <div className="rounded-lg border border-border bg-card overflow-hidden">
        {loading ? (
          <div className="space-y-2 p-4" aria-busy="true" aria-label="Carregando tarefas">
            {Array.from({ length: 6 }).map((_, i) => <Skeleton key={i} className={isMobile ? "h-32 w-full" : "h-9 w-full"} />)}
          </div>
        ) : sorted.length === 0 ? (
          <EmptyState title="Nenhuma tarefa no período" description="Ajuste o período ou os filtros. Aparecem as tarefas atribuídas a este operador." />
        ) : isMobile ? (
          <div className="space-y-2 p-3">
            <OrdenacaoCartoes opcoes={OPCOES_ORDENACAO} valor={sortKey} direcao={sortDir}
              onValor={(k) => { setSortKey(k); setSortDir(k === "atribuido_em" || k === "concluido_em" ? "desc" : "asc"); setPage(1); }}
              onDirecao={(d) => { setSortDir(d); setPage(1); }} />
            <div className="space-y-2" data-testid="tarefas-cartoes">
              {pageRows.map((r) => {
                const cortada = Number(r.quantidade_cortada || 0);
                const esperaAlerta = Number(r.espera_segundos || 0) > 300;
                const tipo = r.tipo_tarefa_descricao || r.tipo_tarefa_codigo || "—";
                return (
                  <article key={r.execucao_id} className="rounded-lg border border-border bg-card p-3 space-y-2"
                    aria-label={`${tipo}${r.produto_sku ? `, SKU ${r.produto_sku}` : ""}, ${STATUS_SELO[r.status_execucao]?.rotulo ?? r.status_execucao}`}>
                    <div className="flex items-center justify-between gap-2">
                      <div className="flex min-w-0 items-center gap-2">
                        {r.cor_interface && <span aria-hidden="true" className="h-2 w-2 shrink-0 rounded-full" style={{ backgroundColor: r.cor_interface }} />}
                        <span className="truncate text-body-sm font-medium text-foreground">{tipo}</span>
                      </div>
                      {statusPill(r.status_execucao)}
                    </div>
                    <p className="line-clamp-2 text-body-sm text-foreground">
                      {r.produto_sku && <span className="mr-1.5 font-mono">{r.produto_sku}</span>}
                      <span className={r.produto_sku ? "text-muted-foreground" : undefined}>{r.produto_descricao || (r.produto_sku ? "" : "Sem produto")}</span>
                    </p>
                    <dl className="grid grid-cols-3 gap-2">
                      <Metrica label="Requerida" valor={fmtNumberBR(r.quantidade_requerida)} />
                      <Metrica label="Executada" valor={fmtNumberBR(r.quantidade_executada)} />
                      <Metrica label="Cortada" valor={fmtNumberBR(r.quantidade_cortada)} className={cn(cortada > 0 && "text-danger")} />
                    </dl>
                    <RodapeCartao partes={[
                      `Atribuída ${formatDateTimeNaive(r.atribuido_em)}`,
                      `Duração ${formatDuracao(r.duracao_segundos)}`,
                      r.espera_segundos ? <span key="e" className={cn(esperaAlerta && "text-warning")}>Espera {formatDuracao(r.espera_segundos)}</span> : null,
                      r.endereco_destino
                        ? <span key="end" className="font-mono">{r.endereco_origem || "—"} → {r.endereco_destino}</span>
                        : r.endereco_origem ? <span key="end" className="font-mono">{r.endereco_origem}</span> : null,
                      r.lote ? <span key="l">Lote <span className="font-mono">{r.lote}</span></span> : null,
                    ]} />
                  </article>
                );
              })}
            </div>
            <PaginacaoLista compacta pagina={page} total={totalPages} onPagina={setPage} />
            <article className="rounded-lg border border-border bg-muted/30 p-3 space-y-2" aria-label="Totais">
              <p className="text-body-sm font-medium text-foreground">Totais ({fmtNumberBR(filtered.length)} registros)</p>
              <dl className="grid grid-cols-3 gap-2">
                <Metrica label="Requerida" valor={fmtNumberBR(Math.round(totais.qtdReq))} />
                <Metrica label="Executada" valor={fmtNumberBR(Math.round(totais.qtdExec))} />
                <Metrica label="Cortada" valor={fmtNumberBR(Math.round(totais.qtdCort))} className={cn(totais.qtdCort > 0 && "text-danger")} />
              </dl>
              <RodapeCartao partes={[`Duração ${formatDuracao(totais.duracao)}`, `Espera média ${formatDuracao(totais.esperaMedia)}`]} />
            </article>
          </div>
        ) : (
          <>
            <div className="overflow-x-auto">
              <table className="w-full text-body-sm">
                <thead>
                  <tr className="bg-muted/50 text-caption text-muted-foreground">
                    <Th k="atribuido_em" sortKey={sortKey} sortDir={sortDir} onClick={toggleSort}>Atribuição</Th>
                    <Th k="concluido_em" sortKey={sortKey} sortDir={sortDir} onClick={toggleSort}>Execução</Th>
                    <Th k="tipo_tarefa_descricao" sortKey={sortKey} sortDir={sortDir} onClick={toggleSort}>Tipo de tarefa</Th>
                    <Th k="tipo_tarefa_categoria" sortKey={sortKey} sortDir={sortDir} onClick={toggleSort}>Categoria</Th>
                    <Th k="tarefa_id" sortKey={sortKey} sortDir={sortDir} onClick={toggleSort}>ID</Th>
                    <Th k="produto_sku" sortKey={sortKey} sortDir={sortDir} onClick={toggleSort}>SKU</Th>
                    <Th k="produto_descricao" sortKey={sortKey} sortDir={sortDir} onClick={toggleSort}>Produto</Th>
                    <Th k="quantidade_requerida" sortKey={sortKey} sortDir={sortDir} onClick={toggleSort} align="right">Qtd req.</Th>
                    <Th k="quantidade_executada" sortKey={sortKey} sortDir={sortDir} onClick={toggleSort} align="right">Qtd exec.</Th>
                    <Th k="quantidade_cortada" sortKey={sortKey} sortDir={sortDir} onClick={toggleSort} align="right">Qtd cort.</Th>
                    <Th k="duracao_segundos" sortKey={sortKey} sortDir={sortDir} onClick={toggleSort} align="right">Duração</Th>
                    <Th k="espera_segundos" sortKey={sortKey} sortDir={sortDir} onClick={toggleSort} align="right">Espera</Th>
                    <Th k="endereco_origem" sortKey={sortKey} sortDir={sortDir} onClick={toggleSort}>Origem</Th>
                    <Th k="endereco_destino" sortKey={sortKey} sortDir={sortDir} onClick={toggleSort}>Destino</Th>
                    <Th k="status_execucao" sortKey={sortKey} sortDir={sortDir} onClick={toggleSort} align="center">Status</Th>
                    <Th k="lote" sortKey={sortKey} sortDir={sortDir} onClick={toggleSort}>Lote</Th>
                  </tr>
                </thead>
                <tbody>
                  {pageRows.map((r) => {
                    const cortadaAlerta = Number(r.quantidade_cortada || 0) > 0;
                    const esperaAlerta = Number(r.espera_segundos || 0) > 300;
                    return (
                      <tr key={r.execucao_id} className="whitespace-nowrap border-b border-border hover:bg-muted/50 transition-colors">
                        <td className="px-3 py-2 text-foreground whitespace-nowrap tabular-nums">{formatDateTimeNaive(r.atribuido_em)}</td>
                        <td className="px-3 py-2 text-foreground whitespace-nowrap tabular-nums">{r.concluido_em ? formatDateTimeNaive(r.concluido_em) : "—"}</td>
                        <td className="whitespace-normal px-3 py-2">
                          <div className="flex items-center gap-1.5">
                            {r.cor_interface && <div aria-hidden="true" className="w-2 h-2 rounded-full flex-shrink-0" style={{ backgroundColor: r.cor_interface }} />}
                            <span className="text-foreground">{r.tipo_tarefa_descricao || r.tipo_tarefa_codigo || "—"}</span>
                          </div>
                        </td>
                        <td className="px-3 py-2 text-muted-foreground">{r.tipo_tarefa_categoria || "—"}</td>
                        <td className="px-3 py-2 font-mono text-muted-foreground">{(r.tarefa_id || "").slice(0, 8)}</td>
                        <td className="px-3 py-2 font-mono text-foreground">{r.produto_sku || "—"}</td>
                        <td className="min-w-[14rem] whitespace-normal px-3 py-2 text-foreground align-top"><DescricaoCell text={r.produto_descricao} /></td>
                        <td className="px-3 py-2 text-right tabular-nums">{fmtNumberBR(r.quantidade_requerida)}</td>
                        <td className="px-3 py-2 text-right tabular-nums">{fmtNumberBR(r.quantidade_executada)}</td>
                        <td className={cn("px-3 py-2 text-right tabular-nums", cortadaAlerta && "text-danger font-medium")}>{fmtNumberBR(r.quantidade_cortada)}</td>
                        <td className="px-3 py-2 text-right tabular-nums">{formatDuracao(r.duracao_segundos)}</td>
                        <td className={cn("px-3 py-2 text-right tabular-nums", esperaAlerta && "text-warning font-medium")}>{formatDuracao(r.espera_segundos)}</td>
                        <td className="px-3 py-2 font-mono text-muted-foreground">{r.endereco_origem || "—"}</td>
                        <td className="px-3 py-2 font-mono text-muted-foreground">{r.endereco_destino || "—"}</td>
                        <td className="px-3 py-2 text-center">{statusPill(r.status_execucao)}</td>
                        <td className="px-3 py-2 font-mono text-muted-foreground">{r.lote || "—"}</td>
                      </tr>
                    );
                  })}
                </tbody>
                <tfoot>
                  <tr className="whitespace-nowrap bg-muted/40 font-semibold text-foreground">
                    <td className="px-3 py-2" colSpan={7}>Totais ({fmtNumberBR(filtered.length)} registros)</td>
                    <td className="px-3 py-2 text-right tabular-nums">{fmtNumberBR(Math.round(totais.qtdReq))}</td>
                    <td className="px-3 py-2 text-right tabular-nums">{fmtNumberBR(Math.round(totais.qtdExec))}</td>
                    <td className={cn("px-3 py-2 text-right tabular-nums", totais.qtdCort > 0 && "text-danger")}>{fmtNumberBR(Math.round(totais.qtdCort))}</td>
                    <td className="px-3 py-2 text-right tabular-nums">{formatDuracao(totais.duracao)}</td>
                    <td className="px-3 py-2 text-right tabular-nums text-muted-foreground" title="Média">{formatDuracao(totais.esperaMedia)}</td>
                    <td className="px-3 py-2" colSpan={4} />
                  </tr>
                </tfoot>
              </table>
            </div>

            {totalPages > 1 && (
              <div className="px-4 py-3 border-t border-border">
                <PaginacaoLista compacta={false} pagina={page} total={totalPages} onPagina={setPage} />
              </div>
            )}
          </>
        )}
      </div>
    </div>
  );
}

const inputCls = "h-9 px-3 rounded-md border border-input bg-background text-body text-foreground w-full min-w-0";

const OPCOES_ORDENACAO: { valor: SortKey; rotulo: string }[] = [
  { valor: "atribuido_em", rotulo: "Atribuição" },
  { valor: "concluido_em", rotulo: "Execução" },
  { valor: "tipo_tarefa_descricao", rotulo: "Tipo de tarefa" },
  { valor: "tipo_tarefa_categoria", rotulo: "Categoria" },
  { valor: "produto_sku", rotulo: "SKU" },
  { valor: "produto_descricao", rotulo: "Produto" },
  { valor: "quantidade_requerida", rotulo: "Quantidade requerida" },
  { valor: "quantidade_executada", rotulo: "Quantidade executada" },
  { valor: "quantidade_cortada", rotulo: "Quantidade cortada" },
  { valor: "duracao_segundos", rotulo: "Duração" },
  { valor: "espera_segundos", rotulo: "Espera" },
  { valor: "endereco_origem", rotulo: "Origem" },
  { valor: "endereco_destino", rotulo: "Destino" },
  { valor: "status_execucao", rotulo: "Status" },
  { valor: "lote", rotulo: "Lote" },
];

function Field({ label, htmlFor, className, children }: { label: string; htmlFor: string; className?: string; children: React.ReactNode }) {
  return (
    <div className={cn("flex min-w-0 flex-col gap-1", className)}>
      <label htmlFor={htmlFor} className="text-body-sm font-medium text-muted-foreground">{label}</label>
      {children}
    </div>
  );
}

function Th({
  k, sortKey, sortDir, onClick, children, align = "left",
}: {
  k: SortKey; sortKey: SortKey; sortDir: "asc" | "desc";
  onClick: (k: SortKey) => void; children: React.ReactNode;
  align?: "left" | "right" | "center";
}) {
  const active = sortKey === k;
  const Icon = active ? (sortDir === "asc" ? ChevronUp : ChevronDown) : ChevronsUpDown;
  const justify = align === "right" ? "justify-end" : align === "center" ? "justify-center" : "justify-start";
  return (
    <th className={cn("px-3 py-2 font-medium whitespace-nowrap", align === "right" ? "text-right" : align === "center" ? "text-center" : "text-left")}
      aria-sort={active ? (sortDir === "asc" ? "ascending" : "descending") : "none"}>
      <button type="button" onClick={() => onClick(k)} className={cn("inline-flex w-full items-center gap-1 transition-colors hover:text-foreground", justify)}>
        {children}
        <Icon className={cn("h-3.5 w-3.5", active ? "text-primary" : "text-muted-foreground/60")} aria-hidden="true" />
      </button>
    </th>
  );
}

function diasEntre(ini: string, fim: string): number {
  const a = Date.parse(`${ini}T00:00:00Z`); const b = Date.parse(`${fim}T00:00:00Z`);
  return Number.isNaN(a) || Number.isNaN(b) ? 999 : Math.round((b - a) / 86400000);
}

const ROTULO_INDIRETO: Record<string, { nome: string; tom: Tone }> = {
  APONTADO: { nome: "Atividade apontada", tom: "neutral" },
  CANCELADA: { nome: "Tarefa cancelada", tom: "neutral" },
  ESQUECIDA: { nome: "Tarefa esquecida aberta", tom: "warning" },
};

/** Fase 10.35: de onde veio o tempo indireto do operador no período. */
function PainelIndireto({ dados, compacto }: { dados: IndiretoDetalhe; compacto: boolean }) {
  const c = dados.consolidado;
  const rotulo = (tipo: string) => ROTULO_INDIRETO[tipo] ?? { nome: tipo, tom: "neutral" as Tone };
  return (
    <div className="rounded-lg border border-border bg-card overflow-hidden" data-testid="painel-indireto">
      <div className="px-4 py-3 border-b border-border">
        <h3 className="text-heading-sm text-foreground">De onde veio o tempo indireto</h3>
        <p className="mt-0.5 text-body-sm text-muted-foreground tabular-nums">
          Total <b className="font-medium text-foreground">{formatarTempo(c.tempo_indireto)}</b>
          {c.indireto_apontado > 0 && <> · atividade apontada <b className="font-medium">{formatarTempo(c.indireto_apontado)}</b></>}
          {c.indireto_cancelada > 0 && <> · tarefa cancelada <b className="font-medium">{formatarTempo(c.indireto_cancelada)}</b></>}
          {c.indireto_esquecida > 0 && <> · tarefa esquecida aberta <b className="font-medium">{formatarTempo(c.indireto_esquecida)}</b></>}
        </p>
      </div>
      <p className="px-4 pt-2 text-caption text-muted-foreground">
        Cada trecho só conta a parte que não coincide com tarefas nem com outro trecho já contado (prioridade: apontada, cancelada, esquecida).
        Sair da etapa ou ter a tarefa devolvida não gera indireto; o tempo de deslocamento entre tarefas aparece em "Entre tarefas".
      </p>
      {compacto ? (
        <div className="space-y-2 p-3" data-testid="indireto-cartoes">
          {dados.linhas.map((l, i) => {
            const r = rotulo(l.tipo);
            return (
              <article key={`${l.tipo}-${l.inicio_local}-${i}`} className="rounded-lg border border-border bg-card p-3 space-y-2" aria-label={`${r.nome}: ${l.descricao}`}>
                <div className="flex items-center justify-between gap-2">
                  <StatusPill tone={r.tom} dot={false}>{r.nome}</StatusPill>
                  <span className="min-w-0 truncate text-right font-mono text-caption text-muted-foreground">
                    {formatarLocalCurto(l.inicio_local)} → {formatarLocalCurto(l.fim_local).slice(-5)}
                  </span>
                </div>
                <p className="line-clamp-2 text-body-sm text-foreground">{l.descricao}{l.detalhe && <span className="text-muted-foreground"> · {l.detalhe}</span>}</p>
                <dl className="grid grid-cols-3 gap-2">
                  <Metrica label="Duração" valor={formatSegundos(l.duracao_seg)} />
                  <Metrica label="Contou" valor={formatSegundos(l.considerado_seg)} title="Parte do trecho que entrou no tempo indireto" />
                </dl>
              </article>
            );
          })}
        </div>
      ) : (
        <div className="overflow-x-auto">
          <table className="w-full text-body-sm mt-2">
            <thead>
              <tr className="bg-muted/50 text-caption text-muted-foreground">
                <th className="px-3 py-2 text-left font-medium">Tipo</th>
                <th className="px-3 py-2 text-left font-medium">O quê</th>
                <th className="px-3 py-2 text-left font-medium">Trecho</th>
                <th className="px-3 py-2 text-right font-medium">Duração</th>
                <th className="px-3 py-2 text-right font-medium" title="Parte do trecho que entrou no tempo indireto">Contou</th>
              </tr>
            </thead>
            <tbody>
              {dados.linhas.map((l, i) => {
                const r = rotulo(l.tipo);
                return (
                  <tr key={`${l.tipo}-${l.inicio_local}-${i}`} className="border-b border-border">
                    <td className="px-3 py-2"><StatusPill tone={r.tom} dot={false}>{r.nome}</StatusPill></td>
                    <td className="px-3 py-2 text-foreground">{l.descricao}{l.detalhe && <span className="text-muted-foreground"> · {l.detalhe}</span>}</td>
                    <td className="px-3 py-2 font-mono text-muted-foreground whitespace-nowrap">{formatarLocalCurto(l.inicio_local)} → {formatarLocalCurto(l.fim_local).slice(-5)}</td>
                    <td className="px-3 py-2 text-right tabular-nums">{formatSegundos(l.duracao_seg)}</td>
                    <td className={cn("px-3 py-2 text-right tabular-nums", l.considerado_seg < l.duracao_seg ? "text-muted-foreground" : "text-foreground")}>{formatSegundos(l.considerado_seg)}</td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
}
