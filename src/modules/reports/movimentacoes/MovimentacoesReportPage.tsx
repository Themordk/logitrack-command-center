import { useState, useEffect, useMemo } from "react";
import { useTenant } from "@/contexts/TenantContext";
import { ReportHeader } from "../components/ReportHeader";
import { ReportTable, type ReportColumn } from "../components/ReportTable";
import {
  fetchMovimentacoesReport,
  calcularResumoMovimentacoes,
  getTipoMovimentoLabel,
  getTipoMovimentoColor,
  getTipoDocumentoLabel,
  textoHU,
  pareceEtiquetaHU,
  rotuloBuscaTipo,
  BUSCA_TIPOS,
  BUSCA_TIPO_PADRAO,
  type BuscaTipo,
  type MovimentacoesFilter,
} from "./movimentacoes.service";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Button } from "@/components/ui/button";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Badge } from "@/components/ui/badge";
import { Filter, Search, X, ExternalLink, ArrowDown, ArrowUp, Undo2 } from "lucide-react";
import { cn } from "@/lib/utils";
import { KpiCard, StatusPill } from "@/components/ds";
import { parseError } from "@/lib/errorMapper";
import { toast } from "sonner";
import { supabase } from "@/integrations/supabase/client";
import { parseLocalizacao } from "../utils/parseInteiroOpcional";
import { formatDateTimeNaive, formatDate, nowDisplay } from "@/utils/dateTime";
import {
  exportToExcel,
  exportToPdf,
  fmtDateTimeBR,
  fmtNumberBR,
  type ExportColumn,
} from "../utils/exporters";

const SALDO_GLOBAL_DICA =
  "Saldo total do SKU na empresa (todos os endereços e armazéns, inclui bloqueado), antes e depois da movimentação.";

interface MovimentacoesReportPageProps {
  onNavigate?: (path: string) => void;
}

export function MovimentacoesReportPage({ onNavigate }: MovimentacoesReportPageProps) {
  const { tenantId, empresaId, empresaVersion, usuarioNome } = useTenant();
  const [data, setData] = useState<any[]>([]);
  const [loading, setLoading] = useState(false);
  const [generated, setGenerated] = useState(false);
  const [generatedAt, setGeneratedAt] = useState("");
  const [showFilters, setShowFilters] = useState(true);

  // Filters
  const [dataInicio, setDataInicio] = useState(() => {
    const d = new Date();
    d.setDate(d.getDate() - 7);
    return d.toISOString().split("T")[0];
  });
  const [dataFim, setDataFim] = useState(() => new Date().toISOString().split("T")[0]);
  // Busca obrigatória: SKU é sempre o padrão (dono, 14/12/2026); HU e lote são escolhidos pelo usuário.
  const [buscaTipo, setBuscaTipo] = useState<BuscaTipo>(BUSCA_TIPO_PADRAO);
  const [busca, setBusca] = useState("");
  // Tipo e valor da última geração: o resumo do topo e a exportação mostram o que foi buscado, não o que está digitado.
  const [buscaGerada, setBuscaGerada] = useState<{ tipo: BuscaTipo; valor: string } | null>(null);
  const [filterTipoMov, setFilterTipoMov] = useState("");

  const [filterArmazemId, setFilterArmazemId] = useState("");
  const [filterRua, setFilterRua] = useState("");
  const [filterPredio, setFilterPredio] = useState("");
  const [filterNivel, setFilterNivel] = useState("");
  const [filterApto, setFilterApto] = useState("");
  const [armazens, setArmazens] = useState<{ id: string; descricao: string }[]>([]);

  const limparLocalizacao = () => {
    setFilterArmazemId("");
    setFilterRua(""); setFilterPredio(""); setFilterNivel(""); setFilterApto("");
  };

  useEffect(() => {
    if (!tenantId || !empresaId) { setArmazens([]); return; }
    supabase.from("armazem").select("id, descricao")
      .eq("tenant_id", tenantId).eq("empresa_id", empresaId).eq("ativo", true).order("descricao")
      .then(({ data }) => setArmazens(data || []));
  }, [tenantId, empresaId, empresaVersion]);

  // Reset relatório ao trocar empresa
  useEffect(() => {
    setData([]);
    setGenerated(false);
    setGeneratedAt("");
    limparLocalizacao();
  }, [empresaId, empresaVersion]);

  const mudarBusca = (valor: string) => {
    // Etiqueta de HU lida ou colada com o seletor em SKU troca a busca para HU.
    if (buscaTipo === "SKU" && pareceEtiquetaHU(valor)) setBuscaTipo("HU");
    setBusca(valor);
  };

  const handleGenerate = async (forcar?: { tipo: BuscaTipo; valor: string }) => {
    if (!tenantId) return;
    const tipo = forcar?.tipo ?? buscaTipo;
    const valor = (forcar?.valor ?? busca).trim();
    if (!dataInicio || !dataFim) {
      toast.error("Informe a data inicial e a final.");
      return;
    }
    if (!valor) {
      toast.error(tipo === "HU" ? "Informe a HU." : tipo === "LOTE" ? "Informe o lote." : "Informe o SKU.");
      return;
    }
    const loc = parseLocalizacao(
      { rua: filterRua, predio: filterPredio, nivel: filterNivel, apto: filterApto },
      (m) => toast.error(m),
    );
    if (!loc) return;
    setLoading(true);
    try {
      const filters: MovimentacoesFilter = {
        data_inicio: dataInicio,
        data_fim: dataFim,
        busca_tipo: tipo,
        busca: valor,
        empresa_id: empresaId || undefined,
        tipo_movimento: filterTipoMov ? Number(filterTipoMov) : undefined,
        armazem_id: filterArmazemId || undefined,
        ...loc,
      };
      const results = await fetchMovimentacoesReport(filters);
      setData(results);
      setBuscaGerada({ tipo, valor });
      setGeneratedAt(nowDisplay());
      setGenerated(true);
      // recolhe os filtros para o resultado ganhar espaço ("Mostrar" reabre)
      setShowFilters(false);
    } catch (err: unknown) {
      console.error(err);
      const e = parseError(err, "historico-movimentacoes");
      toast.error(e.type === "business" ? e.title : "Não foi possível gerar o relatório.", {
        description: e.type === "business" ? e.details || e.instruction : e.instruction,
      });
    } finally {
      setLoading(false);
    }
  };

  const handleClear = () => {
    setBuscaTipo(BUSCA_TIPO_PADRAO);
    setBusca("");
    setFilterTipoMov("");
    limparLocalizacao();
  };

  const columns: ReportColumn[] = [
    {
      key: "criado_em", label: "Data/Hora", width: "150px",
      render: (v) => formatDateTimeNaive(v),
    },
    { key: "sku", label: "SKU", width: "100px" },
    { key: "lote", label: "Lote", width: "100px" },
    {
      key: "hu_codigo", label: "HU", width: "150px",
      render: (_v, row) => <CodigosHU row={row} onAbrir={abrirHistoricoHU} />,
    },
    { key: "origem", label: "Origem", width: "100px" },
    { key: "destino", label: "Destino", width: "100px" },
    {
      key: "tipo_movimento", label: "Tipo Movimento", width: "140px",
      render: (v) => (
        <span className={cn("font-medium", getTipoMovimentoColor(v))}>
          {getTipoMovimentoLabel(v)}
        </span>
      ),
    },
    {
      key: "tipo_documento_origem", label: "Doc. Origem", width: "130px",
      render: (v) => {
        if (!v) return <span className="text-muted-foreground">—</span>;
        return (
          <Badge variant="outline" className="text-[10px] px-1.5 py-0.5 font-medium">
            {getTipoDocumentoLabel(v)}
          </Badge>
        );
      },
    },
    {
      key: "tarefa_execucao_id", label: "Tarefa", width: "140px",
      render: (v, row) => {
        if (!v) return <span className="text-muted-foreground">—</span>;
        const label = row.tipo_tarefa_codigo || v.substring(0, 8);
        const ehEstorno = !!row.estorno_da_execucao_id;
        return (
          <button
            title={ehEstorno ? "Estorno desta tarefa — abre a execução original" : undefined}
            onClick={(e) => {
              e.stopPropagation();
              if (onNavigate) {
                onNavigate(`/relatorios/movimentacoes/tarefa/${v}`);
              } else {
                window.location.hash = `/relatorios/movimentacoes/tarefa/${v}`;
              }
            }}
            className="inline-flex items-center gap-1 text-xs font-medium text-primary hover:text-primary/80 hover:underline transition-colors"
          >
            {ehEstorno && <Undo2 size={10} aria-label="estorno" />}
            {label}
            <ExternalLink size={10} />
          </button>
        );
      },
    },
    {
      key: "quantidade", label: "Quantidade", align: "right", width: "100px",
      render: (v) => Number(v).toLocaleString("pt-BR"),
    },
    {
      key: "saldo_global_anterior", label: "Sld Global Ant.", align: "right" as const, width: "110px",
      headerTitle: SALDO_GLOBAL_DICA,
      headerClassName: "bg-primary/10",
      render: (v) => v != null
        ? <span className="text-muted-foreground">{Number(v).toLocaleString("pt-BR")}</span>
        : <span className="text-muted-foreground/40">—</span>,
    },
    {
      key: "saldo_global_posterior", label: "Sld Global Pós.", align: "right" as const, width: "110px",
      headerTitle: SALDO_GLOBAL_DICA,
      headerClassName: "bg-primary/10",
      render: (v, row) => {
        if (v == null) return <span className="text-muted-foreground/40">—</span>;
        const pos = Number(v);
        const ant = Number(row.saldo_global_anterior);
        const variacao = pos - ant;
        return (
          <span
            className={cn(
              "inline-flex items-center justify-end gap-1 font-semibold",
              variacao < 0 && "text-red-400",
              variacao > 0 && "text-emerald-400",
              variacao === 0 && "text-foreground",
            )}
            title={variacao === 0 ? "Sem alteração no saldo global" : `${variacao > 0 ? "+" : ""}${variacao.toLocaleString("pt-BR")} no saldo global`}
          >
            {variacao < 0 && <ArrowDown size={11} aria-label="diminuiu" />}
            {variacao > 0 && <ArrowUp size={11} aria-label="aumentou" />}
            {pos.toLocaleString("pt-BR")}
          </span>
        );
      },
    },
    {
      key: "saldo_anterior_origem", label: "Sld Ant. Orig.", align: "right" as const, width: "100px",
      render: (v: any) => v != null
        ? <span className="text-muted-foreground">{Number(v).toLocaleString("pt-BR")}</span>
        : <span className="text-muted-foreground/40">—</span>,
    },
    {
      key: "saldo_posterior_origem", label: "Sld Pos. Orig.", align: "right" as const, width: "100px",
      render: (v: any, row: any) => v != null
        ? <span className={cn("font-semibold", Number(row.saldo_posterior_origem) < Number(row.saldo_anterior_origem) ? "text-red-400" : "text-foreground")}>{Number(v).toLocaleString("pt-BR")}</span>
        : <span className="text-muted-foreground/40">—</span>,
    },
    {
      key: "saldo_anterior_destino", label: "Sld Ant. Dest.", align: "right" as const, width: "100px",
      render: (v: any) => v != null
        ? <span className="text-muted-foreground">{Number(v).toLocaleString("pt-BR")}</span>
        : <span className="text-muted-foreground/40">—</span>,
    },
    {
      key: "saldo_posterior_destino", label: "Sld Pos. Dest.", align: "right" as const, width: "100px",
      render: (v: any, row: any) => v != null
        ? <span className={cn("font-semibold", Number(row.saldo_posterior_destino) > Number(row.saldo_anterior_destino) ? "text-emerald-400" : "text-foreground")}>{Number(v).toLocaleString("pt-BR")}</span>
        : <span className="text-muted-foreground/40">—</span>,
    },
    { key: "usuario", label: "Usuário", width: "120px" },
  ];

  // Clicar no código da HU gera o histórico daquela HU, com as mesmas datas e filtros.
  function abrirHistoricoHU(codigo: string) {
    setBuscaTipo("HU");
    setBusca(codigo);
    void handleGenerate({ tipo: "HU", valor: codigo });
  }

  // Celular (< 768 px): um cartão por movimento no lugar da linha de 17 colunas
  const abrirTarefa = (id: string) => {
    if (onNavigate) onNavigate(`/relatorios/movimentacoes/tarefa/${id}`);
    else window.location.hash = `/relatorios/movimentacoes/tarefa/${id}`;
  };
  const fmtSaldo = (v: unknown) => (v == null ? "—" : Number(v).toLocaleString("pt-BR"));
  const cartaoMobile = (raw: unknown) => {
    // eslint-disable-next-line @typescript-eslint/no-explicit-any -- linha crua da RPC, mesmo formato da tabela
    const r = raw as any;
    const hu = textoHU(r);
    const temHu = hu !== "—";
    const temGlobal = r.saldo_global_anterior != null && r.saldo_global_posterior != null;
    const variacao = temGlobal ? Number(r.saldo_global_posterior) - Number(r.saldo_global_anterior) : 0;
    const vazio = (v: unknown) => !v || v === "—";
    const temEndereco = !vazio(r.origem) || !vazio(r.destino);
    const trecho = (rotulo: string, ant: unknown, pos: unknown) =>
      ant == null && pos == null ? null : `${rotulo} ${fmtSaldo(ant)} → ${fmtSaldo(pos)}`;
    return (
      <article
        className="rounded-lg border border-border bg-card p-3 space-y-2"
        aria-label={`${getTipoMovimentoLabel(r.tipo_movimento)} em ${formatDateTimeNaive(r.criado_em)}`}
      >
        <div className="flex items-center justify-between gap-2">
          <span className="text-body-sm font-medium tabular-nums">{formatDateTimeNaive(r.criado_em)}</span>
          <StatusPill tone="neutral" dot={false}>{getTipoMovimentoLabel(r.tipo_movimento)}</StatusPill>
        </div>
        {temEndereco && (
          <p className="truncate font-mono text-body-sm">
            {vazio(r.origem) ? "—" : r.origem} <span className="text-muted-foreground" aria-hidden="true">→</span>
            <span className="sr-only"> para </span> {vazio(r.destino) ? "—" : r.destino}
          </p>
        )}
        <dl className="grid grid-cols-3 gap-2">
          <div className="min-w-0">
            <dt className="text-caption text-muted-foreground">Quantidade</dt>
            <dd className="truncate text-body-sm font-medium tabular-nums">{Number(r.quantidade).toLocaleString("pt-BR")}</dd>
          </div>
          <div className="min-w-0" title={SALDO_GLOBAL_DICA}>
            <dt className="text-caption text-muted-foreground">Global antes</dt>
            <dd className="truncate text-body-sm font-medium tabular-nums text-muted-foreground">{fmtSaldo(r.saldo_global_anterior)}</dd>
          </div>
          <div className="min-w-0" title={SALDO_GLOBAL_DICA}>
            <dt className="text-caption text-muted-foreground">Global depois</dt>
            <dd
              className={cn(
                "flex items-center gap-1 truncate text-body-sm font-medium tabular-nums",
                variacao < 0 && "text-danger",
                variacao > 0 && "text-success",
              )}
            >
              {variacao < 0 && <ArrowDown className="h-3 w-3" aria-label="diminuiu" />}
              {variacao > 0 && <ArrowUp className="h-3 w-3" aria-label="aumentou" />}
              {fmtSaldo(r.saldo_global_posterior)}
            </dd>
          </div>
        </dl>
        <p className="text-caption text-muted-foreground tabular-nums">
          {[
            r.lote ? `Lote ${r.lote}` : null,
            temHu ? <span key="hu" className="font-mono">{hu}</span> : null,
            r.tipo_documento_origem ? getTipoDocumentoLabel(r.tipo_documento_origem) : null,
            trecho("Orig.", r.saldo_anterior_origem, r.saldo_posterior_origem),
            trecho("Dest.", r.saldo_anterior_destino, r.saldo_posterior_destino),
            vazio(r.usuario) ? null : r.usuario,
          ]
            .filter(Boolean)
            .map((parte, i) => (
              <span key={i}>
                {i > 0 && " · "}
                {parte}
              </span>
            ))}
        </p>
        {r.tarefa_execucao_id && (
          <Button
            variant="link"
            size="sm"
            className="h-auto p-0 text-caption"
            onClick={() => abrirTarefa(r.tarefa_execucao_id)}
          >
            {r.estorno_da_execucao_id && <Undo2 className="h-3 w-3" aria-hidden="true" />}
            Ver tarefa {r.tipo_tarefa_codigo || String(r.tarefa_execucao_id).substring(0, 8)}
            <ExternalLink className="h-3 w-3" aria-hidden="true" />
          </Button>
        )}
      </article>
    );
  };

  const resumo = useMemo(() => calcularResumoMovimentacoes(data), [data]);
  const fmtQtd = (v: number) => Number(v).toLocaleString("pt-BR", { maximumFractionDigits: 3 });
  const fmtSinal = (v: number) => `${v > 0 ? "+" : ""}${fmtQtd(v)}`;
  const variacao = resumo.saldo_inicial != null && resumo.saldo_final != null
    ? resumo.saldo_final - resumo.saldo_inicial
    : null;

  const variosSkus = resumo.skus > 1;
  const resumoCards: {
    label: string; value: string; context?: string; tone?: "warning"; hint?: string;
  }[] = [
    {
      label: "Movimentações",
      value: fmtQtd(resumo.total),
      context: resumo.ultimo_movimento
        ? `Última: ${formatDateTimeNaive(resumo.ultimo_movimento)} · ${resumo.usuarios} usuário${resumo.usuarios === 1 ? "" : "s"}`
        : undefined,
    },
    {
      label: "Entradas (un.)",
      value: fmtQtd(resumo.entradas_qtd),
      context: `${fmtQtd(resumo.entradas_mov)} movimento${resumo.entradas_mov === 1 ? "" : "s"}`,
      hint: "Movimentos que aumentaram o saldo global do SKU",
    },
    {
      label: "Saídas (un.)",
      value: fmtQtd(resumo.saidas_qtd),
      context: `${fmtQtd(resumo.saidas_mov)} movimento${resumo.saidas_mov === 1 ? "" : "s"}`,
      hint: "Movimentos que reduziram o saldo global do SKU",
    },
    {
      label: "Internas",
      value: fmtQtd(resumo.internas_mov),
      context: "Sem alterar o saldo global",
      hint: "Transferências, armazenagens e demais trocas de endereço",
    },
    variosSkus
      ? {
          label: "Saldo global",
          value: `${fmtQtd(resumo.skus)} SKUs`,
          context: "Saldo de cada SKU nas linhas",
          hint: `${SALDO_GLOBAL_DICA} Com mais de um SKU no resultado, o saldo aparece em cada linha.`,
        }
      : {
          label: "Saldo global",
          value: resumo.saldo_final != null ? fmtQtd(resumo.saldo_final) : "—",
          context: resumo.saldo_inicial != null && variacao != null
            ? `Início ${fmtQtd(resumo.saldo_inicial)} · ${fmtSinal(variacao)}`
            : undefined,
          hint: `${SALDO_GLOBAL_DICA} Início = antes do movimento mais antigo listado; valor = após o mais recente.`,
        },
    {
      label: "Inventário / estornos",
      value: `${fmtQtd(resumo.inventario_mov)} / ${fmtQtd(resumo.estornos_mov)}`,
      context: resumo.inventario_mov > 0 ? `Ajuste líquido ${fmtSinal(resumo.inventario_liquido)}` : "Sem ajustes de inventário",
      tone: resumo.inventario_mov + resumo.estornos_mov > 0 ? "warning" : undefined,
      hint: "Ajustes de inventário (com efeito líquido no saldo) e estornos no período",
    },
  ];

  const activeFilters: Record<string, string> = {};
  activeFilters["Período"] = `${formatDate(dataInicio)} a ${formatDate(dataFim)}`;
  if (buscaGerada) activeFilters[rotuloBuscaTipo(buscaGerada.tipo)] = buscaGerada.valor;
  if (filterTipoMov) activeFilters["Tipo"] = getTipoMovimentoLabel(Number(filterTipoMov));
  if (filterArmazemId) activeFilters["Armazém"] = armazens.find(a => a.id === filterArmazemId)?.descricao || "—";
  if (filterRua.trim()) activeFilters["Rua"] = filterRua.trim();
  if (filterPredio.trim()) activeFilters["Prédio"] = filterPredio.trim();
  if (filterNivel.trim()) activeFilters["Nível"] = filterNivel.trim();
  if (filterApto.trim()) activeFilters["Apto"] = filterApto.trim();
  if (generated && data.length > 0) {
    activeFilters["Entradas"] = fmtQtd(resumo.entradas_qtd);
    activeFilters["Saídas"] = fmtQtd(resumo.saidas_qtd);
    if (resumo.saldo_final != null) activeFilters["Saldo global final"] = fmtQtd(resumo.saldo_final);
  }
  const temLocalizacao = !!filterArmazemId ||
    [filterRua, filterPredio, filterNivel, filterApto].some((v) => v.trim() !== "");

  const exportColumns: ExportColumn[] = [
    { key: "criado_em", label: "Data/Hora", format: (r) => fmtDateTimeBR(r.criado_em) },
    { key: "sku", label: "SKU" },
    { key: "lote", label: "Lote" },
    { key: "hu_codigo", label: "HU", format: (r) => (textoHU(r) === "—" ? "" : textoHU(r)) },
    { key: "origem", label: "Origem" },
    { key: "destino", label: "Destino" },
    { key: "tipo_movimento", label: "Tipo Movimento", format: (r) => getTipoMovimentoLabel(r.tipo_movimento) },
    { key: "tipo_documento_origem", label: "Doc. Origem", format: (r) => getTipoDocumentoLabel(r.tipo_documento_origem) },
    { key: "tipo_tarefa_codigo", label: "Tarefa",
      format: (r) => (r.tipo_tarefa_codigo ? `${r.estorno_da_execucao_id ? "Estorno " : ""}${r.tipo_tarefa_codigo}` : "") },
    { key: "quantidade", label: "Quantidade", align: "right", format: (r) => fmtNumberBR(r.quantidade) },
    { key: "saldo_global_anterior", label: "Sld Global Ant.", align: "right" as const,
      format: (r) => r.saldo_global_anterior != null ? fmtNumberBR(r.saldo_global_anterior) : "" },
    { key: "saldo_global_posterior", label: "Sld Global Pós.", align: "right" as const,
      format: (r) => r.saldo_global_posterior != null ? fmtNumberBR(r.saldo_global_posterior) : "" },
    { key: "saldo_anterior_origem", label: "Sld Ant. Orig.", align: "right" as const,
      format: (r: any) => r.saldo_anterior_origem != null ? fmtNumberBR(r.saldo_anterior_origem) : "" },
    { key: "saldo_posterior_origem", label: "Sld Pos. Orig.", align: "right" as const,
      format: (r: any) => r.saldo_posterior_origem != null ? fmtNumberBR(r.saldo_posterior_origem) : "" },
    { key: "saldo_anterior_destino", label: "Sld Ant. Dest.", align: "right" as const,
      format: (r: any) => r.saldo_anterior_destino != null ? fmtNumberBR(r.saldo_anterior_destino) : "" },
    { key: "saldo_posterior_destino", label: "Sld Pos. Dest.", align: "right" as const,
      format: (r: any) => r.saldo_posterior_destino != null ? fmtNumberBR(r.saldo_posterior_destino) : "" },
    { key: "usuario", label: "Usuário" },
  ];

  const canExport = generated && data.length > 0;
  const handleExcel = () => exportToExcel("historico_movimentos", exportColumns, data);
  const handlePdf = () =>
    exportToPdf("historico_movimentos", exportColumns, data, {
      title: "Histórico de Movimentações",
      generatedAt,
      usuario: usuarioNome || "—",
      total: data.length,
      filters: activeFilters,
    });
  const handlePrint = () => window.print();

  return (
    <div className="flex flex-col flex-1 gap-4 md:min-h-0">
      <ReportHeader
        title="Histórico de Movimentações"
        subtitle="Relatório analítico de movimentos de estoque"
        generatedAt={generated ? generatedAt : "—"}
        total={generated ? data.length : undefined}
        filters={generated ? activeFilters : undefined}
        onExportExcel={canExport ? handleExcel : undefined}
        onExportPdf={canExport ? handlePdf : undefined}
        onPrint={canExport ? handlePrint : undefined}
        exportDisabled={!canExport}
      />

      {/* Filters */}
      <div className="border border-border rounded-lg bg-card overflow-hidden print:hidden">
        <button
          onClick={() => setShowFilters(!showFilters)}
          className="w-full flex items-center justify-between px-4 py-2.5 text-xs font-semibold text-foreground hover:bg-secondary/50 transition-colors"
        >
          <span className="flex items-center gap-2"><Filter size={14} /> Filtros</span>
          <span className="text-muted-foreground">{showFilters ? "Ocultar" : "Mostrar"}</span>
        </button>
        {showFilters && (
          <div className="border-t border-border p-4 space-y-4">
            <div className="grid grid-cols-2 md:grid-cols-3 lg:grid-cols-5 gap-4">
              <div className="space-y-1.5">
                <Label className="text-xs">Data inicial *</Label>
                <Input type="date" className="h-8 text-xs" value={dataInicio} onChange={e => setDataInicio(e.target.value)} />
              </div>
              <div className="space-y-1.5">
                <Label className="text-xs">Data final *</Label>
                <Input type="date" className="h-8 text-xs" value={dataFim} onChange={e => setDataFim(e.target.value)} />
              </div>
              <div className="col-span-2 space-y-1.5 md:col-span-1">
                <Label className="text-xs" htmlFor="mov-busca">Buscar por *</Label>
                <div className="flex gap-2">
                  <Select value={buscaTipo} onValueChange={(v) => setBuscaTipo(v as BuscaTipo)}>
                    <SelectTrigger className="h-8 w-[84px] shrink-0 text-xs" aria-label="Buscar por">
                      <SelectValue />
                    </SelectTrigger>
                    <SelectContent>
                      {BUSCA_TIPOS.map((b) => (<SelectItem key={b.valor} value={b.valor}>{b.rotulo}</SelectItem>))}
                    </SelectContent>
                  </Select>
                  <Input
                    id="mov-busca"
                    className={cn("h-8 min-w-0 text-xs", buscaTipo === "HU" && "font-mono")}
                    placeholder={BUSCA_TIPOS.find((b) => b.valor === buscaTipo)?.placeholder}
                    value={busca}
                    onChange={e => mudarBusca(e.target.value)}
                    onKeyDown={e => { if (e.key === "Enter") void handleGenerate(); }}
                  />
                </div>
              </div>
              <div className="space-y-1.5">
                <Label className="text-xs">Tipo de movimento</Label>
                <Select value={filterTipoMov} onValueChange={setFilterTipoMov}>
                  <SelectTrigger className="h-8 text-xs">
                    <SelectValue placeholder="Todos" />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="1">Entrada</SelectItem>
                    <SelectItem value="2">Saída</SelectItem>
                    <SelectItem value="3">Transferência</SelectItem>
                    <SelectItem value="4">Armazenagem</SelectItem>
                    <SelectItem value="5">Separação</SelectItem>
                    <SelectItem value="6">Inventário</SelectItem>
                    <SelectItem value="99">Estorno</SelectItem>
                  </SelectContent>
                </Select>
              </div>
              <div className="space-y-1.5">
                <Label className="text-xs">Armazém</Label>
                <Select value={filterArmazemId} onValueChange={setFilterArmazemId}>
                  <SelectTrigger className="h-8 text-xs" aria-label="Armazém">
                    <SelectValue placeholder="Todos" />
                  </SelectTrigger>
                  <SelectContent>
                    {armazens.map(a => (<SelectItem key={a.id} value={a.id}>{a.descricao}</SelectItem>))}
                  </SelectContent>
                </Select>
              </div>
              {([
                ["Rua", filterRua, setFilterRua, "Todas"],
                ["Prédio", filterPredio, setFilterPredio, "Todos"],
                ["Nível", filterNivel, setFilterNivel, "Todos"],
                ["Apto", filterApto, setFilterApto, "Todos"],
              ] as const).map(([label, val, set, ph]) => (
                <div key={label} className="space-y-1.5">
                  <Label className="text-xs" htmlFor={`mov-filtro-${label}`}>{label}</Label>
                  <Input
                    id={`mov-filtro-${label}`}
                    type="number"
                    inputMode="numeric"
                    min={0}
                    className="h-8 text-xs"
                    placeholder={ph}
                    value={val}
                    onChange={e => set(e.target.value)}
                  />
                </div>
              ))}
            </div>
            {temLocalizacao && (
              <p className="text-caption text-muted-foreground">
                Localização filtra pela origem ou pelo destino da movimentação.
              </p>
            )}
            <div className="flex items-center gap-2">
              <Button size="sm" onClick={() => void handleGenerate()} disabled={loading}>
                <Search size={14} />
                {loading ? "Gerando..." : "Gerar relatório"}
              </Button>
              <Button size="sm" variant="outline" onClick={handleClear}>
                <X size={14} />
                Limpar
              </Button>
            </div>
          </div>
        )}
      </div>

      {generated && data.length > 0 && (
        <div className="grid grid-cols-2 md:grid-cols-3 lg:grid-cols-6 gap-3 print:hidden">
          {resumoCards.map((c) => (
            <KpiCard key={c.label} label={c.label} value={c.value} context={c.context} tone={c.tone} hint={c.hint} />
          ))}
        </div>
      )}

      {generated && (
        <ReportTable columns={columns} data={data} loading={loading} mobileCard={cartaoMobile} mobileCardHeight={190} />
      )}
    </div>
  );
}

/** Código da HU de origem e, se for outra, o da HU de destino; cada código abre o histórico daquela HU. */
function CodigosHU({ row, onAbrir }: { row: { hu_codigo?: string; hu_destino_codigo?: string }; onAbrir: (codigo: string) => void }) {
  const o = row.hu_codigo || "";
  const d = row.hu_destino_codigo && row.hu_destino_codigo !== o ? row.hu_destino_codigo : "";
  if (!o && !d) return <span className="text-muted-foreground">—</span>;
  const link = (codigo: string) => (
    <Button
      variant="link"
      size="sm"
      className="h-auto p-0 font-mono text-body-sm"
      title={`Ver o histórico da ${codigo}`}
      onClick={(e) => { e.stopPropagation(); onAbrir(codigo); }}
    >
      {codigo}
    </Button>
  );
  return (
    <span className="inline-flex items-center gap-1 whitespace-nowrap">
      {o ? link(o) : <span className="text-muted-foreground">—</span>}
      {d && (<><span className="text-muted-foreground" aria-label="para">→</span>{link(d)}</>)}
    </span>
  );
}
