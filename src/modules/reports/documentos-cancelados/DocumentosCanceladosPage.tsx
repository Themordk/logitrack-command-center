import { useEffect, useState } from "react";
import { useTenant } from "@/contexts/TenantContext";
import { ReportHeader } from "../components/ReportHeader";
import { ReportTable, type ReportColumn } from "../components/ReportTable";
import { colTextoLongo } from "../components/reportColumns";
import {
  fetchDocumentosCancelados,
  type DocumentoCanceladoRow,
} from "./documentos-cancelados.service";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Button } from "@/components/ui/button";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { KpiCard, StatusPill, type Tone } from "@/components/ds";
import { Filter, Search, X } from "lucide-react";
import { cn } from "@/lib/utils";
import { toast } from "sonner";
import { formatDateTime, formatDate, nowDisplay } from "@/utils/dateTime";
import {
  exportToExcel,
  exportToPdf,
  fmtDateTimeBR,
  fmtDateBR,
  fmtNumberBR,
  type ExportColumn,
} from "../utils/exporters";

const TODOS = "__TODOS__";

/**
 * Situação do documento (status vem de fn_relatorio_documentos_cancelados):
 * pedido de cancelamento ainda em aberto pede atenção; cancelado/excluído é estado final, neutro.
 */
const STATUS_SELO: Record<number, { rotulo: string; tom: Tone }> = {
  8: { rotulo: "Cancelamento solicitado", tom: "warning" },
  9: { rotulo: "Cancelado", tom: "neutral" },
  99: { rotulo: "Excluído", tom: "neutral" },
};

function SeloStatus({ status, rotulo }: { status: number; rotulo: string }) {
  const selo = STATUS_SELO[status];
  return <StatusPill tone={selo?.tom ?? "neutral"}>{selo?.rotulo ?? rotulo}</StatusPill>;
}

const fmtBRL = (v: number) => Number(v ?? 0).toLocaleString("pt-BR", { style: "currency", currency: "BRL" });

export function DocumentosCanceladosPage() {
  const { tenantId, empresaId, empresaVersion, usuarioNome } = useTenant();
  const [data, setData] = useState<DocumentoCanceladoRow[]>([]);
  const [loading, setLoading] = useState(false);
  const [generated, setGenerated] = useState(false);
  const [generatedAt, setGeneratedAt] = useState("");
  const [showFilters, setShowFilters] = useState(true);

  const [dataInicio, setDataInicio] = useState(() => {
    const d = new Date();
    d.setDate(d.getDate() - 30);
    return d.toISOString().split("T")[0];
  });
  const [dataFim, setDataFim] = useState(
    () => new Date().toISOString().split("T")[0],
  );
  const [filterTipoDocumento, setFilterTipoDocumento] = useState("");

  useEffect(() => {
    setData([]);
    setGenerated(false);
    setGeneratedAt("");
    setFilterTipoDocumento("");
  }, [empresaId, empresaVersion]);

  const handleGenerate = async () => {
    if (!tenantId) return;
    if (!dataInicio || !dataFim) {
      toast.error("Data início e fim são obrigatórias.");
      return;
    }
    setLoading(true);
    try {
      const results = await fetchDocumentosCancelados({
        tenant_id: tenantId,
        data_inicio: dataInicio,
        data_fim: dataFim,
        empresa_id: empresaId || null,
        tipo_documento: filterTipoDocumento || undefined,
      });
      setData(results);
      setGeneratedAt(nowDisplay());
      setGenerated(true);
      // recolhe os filtros para o resultado ganhar espaço ("Mostrar" reabre)
      setShowFilters(false);
    } catch (err: any) {
      console.error(err);
      toast.error("Erro ao gerar relatório.");
    } finally {
      setLoading(false);
    }
  };

  const handleClear = () => setFilterTipoDocumento("");

  const totalValor = data.reduce((s, r) => s + Number(r.valor_total || 0), 0);
  const totalEntrada = data.filter((r) => r.tipo_documento === "ENTRADA").length;
  const totalSaida = data.filter((r) => r.tipo_documento === "SAIDA").length;

  const columns: ReportColumn[] = [
    {
      key: "tipo_documento",
      label: "Tipo",
      width: "90px",
      render: (v) => <StatusPill tone="neutral" dot={false}>{v === "ENTRADA" ? "Entrada" : "Saída"}</StatusPill>,
    },
    {
      key: "numero_documento",
      label: "Nº Documento",
      width: "120px",
      render: (v) => <span className="font-mono">{v ?? "—"}</span>,
    },
    {
      key: "data_documento",
      label: "Data Documento",
      width: "130px",
      render: (v) => formatDate(v),
    },
    colTextoLongo({ key: "parceiro_nome", label: "Parceiro", minWidth: 180, maxWidth: 260 }),
    { key: "tipo_doc_descricao", label: "Tipo Doc.", width: "130px" },
    {
      key: "valor_total",
      label: "Valor Total",
      width: "120px",
      align: "right",
      render: (v) => (
        <span className="font-mono tabular-nums">
          {Number(v ?? 0).toLocaleString("pt-BR", {
            minimumFractionDigits: 2,
            maximumFractionDigits: 2,
          })}
        </span>
      ),
    },
    {
      key: "qtd_itens",
      label: "Qtd. Itens",
      width: "80px",
      align: "right",
      render: (v) => (
        <span className="font-mono">
          {Number(v ?? 0).toLocaleString("pt-BR")}
        </span>
      ),
    },
    {
      key: "status_label",
      label: "Status",
      width: "160px",
      render: (v, row) => <SeloStatus status={Number(row.status)} rotulo={v} />,
    },
    {
      key: "cancelamento_solicitado_em",
      label: "Data Cancelamento",
      width: "150px",
      render: (v) => formatDateTime(v),
    },
    { key: "cancelamento_origem", label: "Origem", width: "110px" },
    {
      key: "cancelamento_motivo",
      label: "Motivo",
      width: "180px",
      render: (v) => v || "—",
    },
  ];

  const activeFilters: Record<string, string> = {};
  activeFilters["Período"] =
    `${formatDate(dataInicio)} a ${formatDate(dataFim)}`;
  if (filterTipoDocumento) {
    activeFilters["Tipo"] =
      filterTipoDocumento === "ENTRADA" ? "Entrada (NF)" : "Saída (Pedido)";
  }

  const exportColumns: ExportColumn[] = [
    { key: "tipo_documento", label: "Tipo" },
    { key: "numero_documento", label: "Nº Documento" },
    {
      key: "data_documento",
      label: "Data Documento",
      format: (r) => fmtDateBR(r.data_documento),
    },
    { key: "parceiro_nome", label: "Parceiro" },
    { key: "parceiro_cnpj", label: "CNPJ/CPF" },
    { key: "tipo_doc_descricao", label: "Tipo Doc." },
    {
      key: "valor_total",
      label: "Valor Total",
      align: "right",
      format: (r) => fmtNumberBR(r.valor_total),
    },
    {
      key: "qtd_itens",
      label: "Qtd. Itens",
      align: "right",
      format: (r) => fmtNumberBR(r.qtd_itens),
    },
    { key: "status_label", label: "Status" },
    {
      key: "cancelamento_solicitado_em",
      label: "Data Cancelamento",
      format: (r) => fmtDateTimeBR(r.cancelamento_solicitado_em),
    },
    { key: "cancelamento_origem", label: "Origem" },
    { key: "cancelamento_motivo", label: "Motivo" },
    { key: "codigo_erp", label: "Código ERP" },
  ];

  const canExport = generated && data.length > 0;
  const handleExcel = () =>
    exportToExcel("documentos_cancelados", exportColumns, data);
  const handlePdf = () =>
    exportToPdf("documentos_cancelados", exportColumns, data, {
      title: "Documentos Cancelados",
      generatedAt,
      usuario: usuarioNome || "—",
      total: data.length,
      filters: activeFilters,
    });
  const handlePrint = () => window.print();

  const cartaoMobile = (raw: unknown) => {
    const r = raw as DocumentoCanceladoRow;
    const entrada = r.tipo_documento === "ENTRADA";
    const metrica = (label: string, valor: React.ReactNode, className?: string) => (
      <div className="min-w-0">
        <dt className="text-caption text-muted-foreground">{label}</dt>
        <dd className={cn("text-body-sm font-medium tabular-nums truncate", className)}>{valor}</dd>
      </div>
    );
    const rodape = [
      r.cancelamento_motivo ? <span key="mot" className="font-medium text-foreground">{r.cancelamento_motivo}</span> : null,
      r.cancelamento_solicitado_em ? `Cancelado em ${formatDateTime(r.cancelamento_solicitado_em)}` : null,
      r.cancelamento_origem ? `Origem ${r.cancelamento_origem}` : null,
      r.tipo_doc_descricao || null,
    ].filter(Boolean);
    return (
      <article
        className="rounded-lg border border-border bg-card p-3 space-y-2"
        aria-label={`${entrada ? "NF" : "Pedido"} ${r.numero_documento ?? "sem número"}, ${STATUS_SELO[r.status]?.rotulo ?? r.status_label}`}
      >
        <div className="flex items-center justify-between gap-2">
          <span className="min-w-0 truncate text-body-sm font-medium">
            {entrada ? "NF" : "Pedido"} <span className="font-mono">{r.numero_documento ?? "—"}</span>
          </span>
          <SeloStatus status={r.status} rotulo={r.status_label} />
        </div>
        <p className="line-clamp-2 text-body-sm text-foreground">{r.parceiro_nome || "—"}</p>
        <dl className="grid grid-cols-[minmax(0,1.4fr)_minmax(0,0.8fr)_minmax(0,1fr)] gap-2">
          {metrica("Valor", fmtBRL(r.valor_total))}
          {metrica("Itens", r.qtd_itens.toLocaleString("pt-BR"))}
          {metrica("Data doc.", r.data_documento ? formatDate(r.data_documento) : "—")}
        </dl>
        {rodape.length > 0 && (
          <p className="line-clamp-2 text-caption text-muted-foreground tabular-nums">
            {rodape.map((parte, i) => (
              <span key={i}>
                {i > 0 && " · "}
                {parte}
              </span>
            ))}
          </p>
        )}
      </article>
    );
  };

  return (
    <div className="flex flex-col flex-1 gap-4 md:min-h-0">
      <ReportHeader
        title="Documentos Cancelados"
        subtitle="Rastreabilidade de documentos cancelados pelo ERP"
        generatedAt={generated ? generatedAt : "—"}
        total={generated ? data.length : undefined}
        filters={generated ? activeFilters : undefined}
        onExportExcel={canExport ? handleExcel : undefined}
        onExportPdf={canExport ? handlePdf : undefined}
        onPrint={canExport ? handlePrint : undefined}
        exportDisabled={!canExport}
      />

      {/* Filters */}
      <div className="border border-border rounded-lg bg-card overflow-hidden">
        <button
          onClick={() => setShowFilters(!showFilters)}
          className="w-full flex items-center justify-between px-4 py-2.5 text-xs font-semibold text-foreground hover:bg-secondary/50 transition-colors"
        >
          <span className="flex items-center gap-2">
            <Filter size={14} /> Filtros
          </span>
          <span className="text-muted-foreground">
            {showFilters ? "Ocultar" : "Mostrar"}
          </span>
        </button>
        {showFilters && (
          <div className="border-t border-border p-4 space-y-4">
            <div className="grid grid-cols-2 md:grid-cols-3 gap-4">
              <div className="space-y-1.5">
                <Label className="text-xs">Data Início *</Label>
                <Input
                  type="date"
                  className="h-8 text-xs"
                  value={dataInicio}
                  onChange={(e) => setDataInicio(e.target.value)}
                />
              </div>
              <div className="space-y-1.5">
                <Label className="text-xs">Data Fim *</Label>
                <Input
                  type="date"
                  className="h-8 text-xs"
                  value={dataFim}
                  onChange={(e) => setDataFim(e.target.value)}
                />
              </div>
              <div className="space-y-1.5">
                <Label className="text-xs">Tipo Documento</Label>
                <Select
                  value={filterTipoDocumento || TODOS}
                  onValueChange={(v) =>
                    setFilterTipoDocumento(v === TODOS ? "" : v)
                  }
                >
                  <SelectTrigger className="h-8 text-xs">
                    <SelectValue placeholder="Todos" />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value={TODOS}>Todos</SelectItem>
                    <SelectItem value="ENTRADA">Entrada (NF)</SelectItem>
                    <SelectItem value="SAIDA">Saída (Pedido)</SelectItem>
                  </SelectContent>
                </Select>
              </div>
            </div>
            <div className="flex items-center gap-2">
              <Button size="sm" onClick={handleGenerate} disabled={loading}>
                <Search size={14} />
                {loading ? "Gerando..." : "Gerar Relatório"}
              </Button>
              <Button size="sm" variant="outline" onClick={handleClear}>
                <X size={14} />
                Limpar
              </Button>
            </div>
          </div>
        )}
      </div>

      {/* KPIs */}
      {generated && (
        <div className="grid grid-cols-1 gap-3 print:hidden sm:grid-cols-2">
          <KpiCard
            label="Documentos cancelados"
            value={data.length.toLocaleString("pt-BR")}
            context={`${totalEntrada.toLocaleString("pt-BR")} de entrada · ${totalSaida.toLocaleString("pt-BR")} de saída`}
          />
          <KpiCard label="Valor cancelado" value={fmtBRL(totalValor)} />
        </div>
      )}

      {generated && (
        <ReportTable
          columns={columns}
          data={data}
          loading={loading}
          emptyMessage="Nenhum documento cancelado encontrado no período selecionado."
          mobileCard={cartaoMobile}
          mobileCardHeight={160}
        />
      )}
    </div>
  );
}
