import { useState, useEffect } from "react";
import { useTenant } from "@/contexts/TenantContext";
import { ReportHeader } from "../components/ReportHeader";
import { ReportTable, type ReportColumn } from "../components/ReportTable";
import {
  fetchRecebimentoReport,
  formatDuration,
  type RecebimentoFilter,
  type RecebimentoRow,
  type RecebimentoKpis,
  type StatusSla,
} from "./recebimento.service";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Button } from "@/components/ui/button";
import { StatusPill, type Tone } from "@/components/ds";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { supabase } from "@/integrations/supabase/client";
import { ParceiroFilter } from "../components/ParceiroFilter";
import { toast } from "sonner";
import { Filter, Search, X } from "lucide-react";
import { cn } from "@/lib/utils";
import { formatDate, formatDateTimeShort, nowDisplay } from "@/utils/dateTime";
import { exportToExcel, exportToPdf, fmtDateTimeBR, type ExportColumn } from "../utils/exporters";

/** Selo do status de SLA: um tom por significado (src/AGENTS.md). */
const SLA_SELO: Record<StatusSla, { rotulo: string; tom: Tone }> = {
  DENTRO: { rotulo: "Dentro SLA", tom: "success" },
  ALERTA: { rotulo: "Alerta", tom: "warning" },
  FORA: { rotulo: "Fora SLA", tom: "danger" },
  EM_ANDAMENTO: { rotulo: "Em andamento", tom: "info" },
};

export function RecebimentoReportPage() {
  const { tenantId, empresaId, empresaVersion, usuarioNome } = useTenant();
  const [data, setData] = useState<RecebimentoRow[]>([]);
  const [kpis, setKpis] = useState<RecebimentoKpis | null>(null);
  const [loading, setLoading] = useState(false);
  const [generated, setGenerated] = useState(false);
  const [generatedAt, setGeneratedAt] = useState("");
  const [showFilters, setShowFilters] = useState(true);

  // Filtros
  const [filterArmazemId, setFilterArmazemId] = useState("");
  const [filterParceiroId, setFilterParceiroId] = useState("");
  const [filterMovimento, setFilterMovimento] = useState("");
  const [filterNota, setFilterNota] = useState("");
  const [filterDataInicio, setFilterDataInicio] = useState("");
  const [filterDataFim, setFilterDataFim] = useState("");
  const [filterStatusSla, setFilterStatusSla] = useState<"" | StatusSla>("");
  const [apenasConcluidos, setApenasConcluidos] = useState(false);
  const [slaHoras, setSlaHoras] = useState<string>("24");

  const [armazens, setArmazens] = useState<{ id: string; descricao: string }[]>([]);
  const [filterParceiroNome, setFilterParceiroNome] = useState("");

  useEffect(() => {
    if (!tenantId || !empresaId) {
      setArmazens([]);
      return;
    }
    supabase.from("armazem").select("id, descricao")
      .eq("tenant_id", tenantId).eq("empresa_id", empresaId).eq("ativo", true).order("descricao")
      .then(({ data }) => setArmazens(data || []));
  }, [tenantId, empresaId, empresaVersion]);

  // Reset relatório ao trocar empresa
  useEffect(() => {
    setData([]);
    setKpis(null);
    setGenerated(false);
    setGeneratedAt("");
    setFilterArmazemId(""); setFilterParceiroId(""); setFilterParceiroNome("");
  }, [empresaId, empresaVersion]);

  const handleGenerate = async () => {
    if (!tenantId) return;
    if (filterDataInicio && filterDataFim && filterDataFim < filterDataInicio) {
      toast.error("A data final não pode ser anterior à data inicial.");
      return;
    }
    const movTxt = filterMovimento.trim().replace(/^#/, "");
    if (movTxt && !/^\d+$/.test(movTxt)) {
      toast.error("Informe o número do movimento só com dígitos.");
      return;
    }
    if (Number(slaHoras) <= 0) {
      toast.error("O SLA deve ser maior que zero.");
      return;
    }
    setLoading(true);
    try {
      const filters: RecebimentoFilter = {
        tenant_id: tenantId,
        empresa_id: empresaId || undefined,
        armazem_id: filterArmazemId || undefined,
        parceiro_id: filterParceiroId || undefined,
        numero_movimento: movTxt ? Number(movTxt) : undefined,
        numero_nota: filterNota.trim() || undefined,
        data_inicio: filterDataInicio || undefined,
        data_fim: filterDataFim || undefined,
        status_sla: (filterStatusSla || undefined) as any,
        apenas_concluidos: apenasConcluidos,
        sla_horas: Number(slaHoras) || 24,
      };
      const result = await fetchRecebimentoReport(filters);
      setData(result.rows);
      setKpis(result.kpis);
      setGeneratedAt(nowDisplay());
      setGenerated(true);
      // recolhe os filtros para o resultado ganhar espaço ("Mostrar" reabre)
      setShowFilters(false);
    } catch (err: any) {
      console.error(err);
      toast.error(err?.message || "Erro ao gerar relatório.");
    } finally {
      setLoading(false);
    }
  };

  const handleClear = () => {
    setFilterArmazemId(""); setFilterParceiroId(""); setFilterParceiroNome("");
    setFilterMovimento(""); setFilterNota("");
    setFilterDataInicio(""); setFilterDataFim("");
    setFilterStatusSla(""); setApenasConcluidos(false);
    setSlaHoras("24");
  };

  const slaBadge = (s: StatusSla) => {
    const m = SLA_SELO[s];
    return m ? <StatusPill tone={m.tom}>{m.rotulo}</StatusPill> : <span className="text-muted-foreground">{s || "—"}</span>;
  };

  // % do SLA consumido: acima de 100 estourou, acima de 80 está em alerta; dentro fica neutro
  const tomPercSla = (v: number) => (v > 100 ? "text-danger" : v > 80 ? "text-warning" : "text-foreground");

  const durClass = (min: number | null, refMaxMin: number) => {
    if (min == null) return "text-muted-foreground";
    if (min > refMaxMin) return "text-danger font-semibold";
    if (min > refMaxMin * 0.7) return "text-warning";
    return "text-foreground";
  };

  const columns: ReportColumn[] = [
    { key: "numero_movimento", label: "Mov.", width: "70px", align: "center", render: (v) => <span className="font-mono text-foreground">#{v ?? "—"}</span> },
    { key: "documento", label: "NF", width: "110px", render: (v) => <span className="font-mono text-caption">{v}</span> },
    { key: "fornecedor", label: "Fornecedor", width: "200px", render: (v) => <span className="truncate block max-w-[200px]" title={v}>{v}</span> },
    { key: "t0_dock", label: "Dock (T0)", width: "110px", render: (v) => <span className="text-caption tabular-nums">{formatDateTimeShort(v)}</span> },
    { key: "t5_stock", label: "Stock (T5)", width: "110px", render: (v) => <span className="text-caption tabular-nums">{v ? formatDateTimeShort(v) : "—"}</span> },
    {
      key: "tempo_total_min", label: "Total", align: "right", width: "90px",
      render: (v, row) => <span className={cn("font-semibold", durClass(v, row.sla_horas * 60))}>{formatDuration(v)}</span>,
    },
    {
      key: "tempo_liberacao_min", label: "Liberação", align: "right", width: "90px",
      render: (v) => <span className={cn(durClass(v, 120))}>{formatDuration(v)}</span>,
    },
    {
      key: "tempo_conferencia_min", label: "Conferência", align: "right", width: "100px",
      render: (v) => <span className={cn(durClass(v, 240))}>{formatDuration(v)}</span>,
    },
    {
      key: "tempo_armazenagem_min", label: "Armazenagem", align: "right", width: "110px",
      render: (v) => <span className={cn(durClass(v, 360))}>{formatDuration(v)}</span>,
    },
    {
      key: "tempo_ocioso_min", label: "Ocioso", align: "right", width: "90px",
      render: (v) => <span className={cn(durClass(v, 240))}>{formatDuration(v)}</span>,
    },
    {
      key: "perc_sla", label: "% SLA", align: "right", width: "80px",
      render: (v) => v == null
        ? <span className="text-muted-foreground">—</span>
        : <span className={cn("font-semibold tabular-nums", tomPercSla(v))}>{v.toFixed(0)}%</span>,
    },
    { key: "status_sla", label: "Status", align: "center", width: "120px", render: (v) => slaBadge(v) },
  ];

  // KPIs no header
  const activeFilters: Record<string, string> = {};
  activeFilters["SLA alvo"] = `${slaHoras}h`;
  if (filterArmazemId) activeFilters["Armazém"] = armazens.find((a) => a.id === filterArmazemId)?.descricao || filterArmazemId;
  if (filterParceiroId) activeFilters["Fornecedor"] = filterParceiroNome || filterParceiroId;
  if (filterMovimento.trim()) activeFilters["Movimento"] = `#${filterMovimento.trim().replace(/^#/, "")}`;
  if (filterNota.trim()) activeFilters["NF"] = filterNota.trim();
  if (filterDataInicio) activeFilters["De"] = formatDate(filterDataInicio);
  if (filterDataFim) activeFilters["Até"] = formatDate(filterDataFim);
  if (filterStatusSla) activeFilters["Status"] = filterStatusSla;

  if (generated && kpis) {
    activeFilters["Concluídos"] = `${kpis.concluidos}`;
    activeFilters["Em andamento"] = `${kpis.em_andamento}`;
    activeFilters["Dentro SLA"] = `${kpis.dentro_sla}`;
    activeFilters["Alerta"] = `${kpis.alerta_sla}`;
    activeFilters["Fora SLA"] = `${kpis.fora_sla}`;
    activeFilters["Médio Total"] = formatDuration(kpis.tempo_medio_total_min);
    activeFilters["Médio Liberação"] = formatDuration(kpis.tempo_medio_liberacao_min);
    activeFilters["Médio Conferência"] = formatDuration(kpis.tempo_medio_conferencia_min);
    activeFilters["Médio Armazenagem"] = formatDuration(kpis.tempo_medio_armazenagem_min);
    activeFilters["Médio Ocioso"] = formatDuration(kpis.tempo_medio_ocioso_min);
    if (kpis.pior_etapa !== "—") activeFilters["Gargalo"] = kpis.pior_etapa;
  }

  const statusSlaLabel = (s: StatusSla) => SLA_SELO[s]?.rotulo || s;

  const exportColumns: ExportColumn[] = [
    { key: "numero_movimento", label: "Mov.", format: (r) => r.numero_movimento != null ? `#${r.numero_movimento}` : "" },
    { key: "documento", label: "NF" },
    { key: "fornecedor", label: "Fornecedor" },
    { key: "t0_dock", label: "Dock (T0)", format: (r) => fmtDateTimeBR(r.t0_dock) },
    { key: "t5_stock", label: "Stock (T5)", format: (r) => r.t5_stock ? fmtDateTimeBR(r.t5_stock) : "" },
    { key: "tempo_total_min", label: "Total", align: "right", format: (r) => formatDuration(r.tempo_total_min) },
    { key: "tempo_liberacao_min", label: "Liberação", align: "right", format: (r) => formatDuration(r.tempo_liberacao_min) },
    { key: "tempo_conferencia_min", label: "Conferência", align: "right", format: (r) => formatDuration(r.tempo_conferencia_min) },
    { key: "tempo_armazenagem_min", label: "Armazenagem", align: "right", format: (r) => formatDuration(r.tempo_armazenagem_min) },
    { key: "tempo_ocioso_min", label: "Ocioso", align: "right", format: (r) => formatDuration(r.tempo_ocioso_min) },
    { key: "perc_sla", label: "% SLA", align: "right", format: (r) => r.perc_sla == null ? "" : `${r.perc_sla.toFixed(0)}%` },
    { key: "status_sla", label: "Status", format: (r) => statusSlaLabel(r.status_sla) },
  ];

  const fmtInt = (v: number) => Number(v).toLocaleString("pt-BR", { maximumFractionDigits: 0 });
  const slaMin = (Number(slaHoras) || 24) * 60;
  const tomSla = (pct: number | null) =>
    pct == null ? "text-muted-foreground"
      : pct >= 90 ? "text-success"
      : pct >= 70 ? "text-warning"
      : "text-danger";
  const etapaTempo: Record<string, number> = kpis ? {
    "Liberação": kpis.tempo_medio_liberacao_min,
    "Conferência": kpis.tempo_medio_conferencia_min,
    "Armazenagem": kpis.tempo_medio_armazenagem_min,
    "Ocioso": kpis.tempo_medio_ocioso_min,
  } : {};
  const pctOcioso = kpis && kpis.tempo_medio_total_min > 0
    ? (kpis.tempo_medio_ocioso_min / kpis.tempo_medio_total_min) * 100
    : null;

  const resumoCards: { label: string; value: string; sub?: string; tone: string; hint?: string }[] = kpis ? [
    {
      label: "Recebimentos",
      value: fmtInt(kpis.total_recebimentos),
      sub: `${fmtInt(kpis.concluidos)} concluídos · ${fmtInt(kpis.em_andamento)} em andamento`,
      tone: "text-foreground",
    },
    {
      label: "Dentro do SLA",
      value: kpis.perc_dentro_sla == null ? "—" : `${kpis.perc_dentro_sla.toFixed(1).replace(".", ",")}%`,
      sub: `Alerta ${fmtInt(kpis.alerta_sla)} · Fora ${fmtInt(kpis.fora_sla)}`,
      tone: tomSla(kpis.perc_dentro_sla),
      hint: `Concluídos em até 80% do SLA de ${slaHoras}h. Alerta: 80–100%. Fora: acima do SLA.`,
    },
    {
      label: "Dock-to-stock médio",
      value: kpis.concluidos > 0 ? formatDuration(kpis.tempo_medio_total_min) : "—",
      sub: kpis.concluidos > 0 ? `Mediana ${formatDuration(kpis.tempo_mediano_total_min)}` : "Sem concluídos",
      tone: kpis.concluidos === 0 ? "text-muted-foreground"
        : kpis.tempo_medio_total_min > slaMin ? "text-danger"
        : kpis.tempo_medio_total_min > slaMin * 0.8 ? "text-warning"
        : "text-foreground",
      hint: "Da chegada na doca (T0) ao produto disponível em estoque (T5), só recebimentos concluídos",
    },
    {
      label: "Gargalo",
      value: kpis.pior_etapa,
      sub: kpis.pior_etapa !== "—" ? `Média ${formatDuration(etapaTempo[kpis.pior_etapa])}` : undefined,
      tone: kpis.pior_etapa === "—" ? "text-muted-foreground" : "text-warning",
      hint: "Etapa com maior tempo médio entre os concluídos",
    },
    {
      label: "Tempo ocioso médio",
      value: kpis.concluidos > 0 ? formatDuration(kpis.tempo_medio_ocioso_min) : "—",
      sub: pctOcioso != null ? `${pctOcioso.toFixed(0)}% do dock-to-stock` : undefined,
      tone: "text-foreground",
      hint: "Espera entre liberação e início da conferência + entre fim da conferência e início da armazenagem",
    },
    {
      label: "Volumes",
      value: fmtInt(kpis.total_volumes),
      sub: `${fmtInt(kpis.total_nfs)} NFs · ${fmtInt(kpis.total_fornecedores)} fornecedores`,
      tone: "text-foreground",
    },
  ] : [];

  const canExport = generated && data.length > 0;
  const handleExcel = () => exportToExcel("recebimento_sla", exportColumns, data);
  const handlePdf = () =>
    exportToPdf("recebimento_sla", exportColumns, data, {
      title: "Recebimento (SLA Dock-to-Stock)",
      generatedAt, usuario: usuarioNome || "—",
      total: data.length, filters: activeFilters,
    });
  const handlePrint = () => window.print();

  const cartaoMobile = (raw: unknown) => {
    const r = raw as RecebimentoRow;
    const selo = SLA_SELO[r.status_sla];
    const metrica = (label: string, valor: React.ReactNode, className?: string) => (
      <div className="min-w-0">
        <dt className="text-caption text-muted-foreground">{label}</dt>
        <dd className={cn("text-body-sm font-medium tabular-nums truncate", className)}>{valor}</dd>
      </div>
    );
    const rodape: React.ReactNode[] = [
      r.documento && r.documento !== "—" ? (
        <span key="nf" className="font-mono">NF {r.documento}</span>
      ) : null,
      r.t0_dock ? `Chegou ${formatDateTimeShort(r.t0_dock)}` : null,
      r.tempo_liberacao_min != null ? `Liberação ${formatDuration(r.tempo_liberacao_min)}` : null,
      r.tempo_ocioso_min != null ? `Ocioso ${formatDuration(r.tempo_ocioso_min)}` : null,
      r.perc_sla != null ? (
        <span key="sla" className={cn(r.perc_sla > 80 && ["font-medium", tomPercSla(r.perc_sla)])}>
          {r.perc_sla.toFixed(0)}% do SLA
        </span>
      ) : null,
    ].filter(Boolean);
    return (
      <article
        className="rounded-lg border border-border bg-card p-3 space-y-2"
        aria-label={`Movimento ${r.numero_movimento ?? "sem número"}, ${selo?.rotulo ?? r.status_sla}`}
      >
        <div className="flex items-center justify-between gap-2">
          <span className="min-w-0 truncate font-mono text-body-sm font-medium">#{r.numero_movimento ?? "—"}</span>
          {slaBadge(r.status_sla)}
        </div>
        <p className="line-clamp-2 text-body-sm text-foreground">{r.fornecedor}</p>
        <dl className="grid grid-cols-3 gap-2">
          {metrica("Total", formatDuration(r.tempo_total_min), durClass(r.tempo_total_min, r.sla_horas * 60))}
          {metrica("Conferência", formatDuration(r.tempo_conferencia_min), durClass(r.tempo_conferencia_min, 240))}
          {metrica("Armazenagem", formatDuration(r.tempo_armazenagem_min), durClass(r.tempo_armazenagem_min, 360))}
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
        title="Recebimento (Dock-to-Stock)"
        subtitle="Tempo do veículo na doca até produto disponível em estoque"
        generatedAt={generated ? generatedAt : "—"}
        total={generated ? data.length : undefined}
        filters={generated ? activeFilters : undefined}
        onExportExcel={canExport ? handleExcel : undefined}
        onExportPdf={canExport ? handlePdf : undefined}
        onPrint={canExport ? handlePrint : undefined}
        exportDisabled={!canExport}
      />


      <div className="border border-border rounded-lg bg-card overflow-hidden">
        <button
          onClick={() => setShowFilters(!showFilters)}
          className="w-full flex items-center justify-between px-4 py-2.5 text-xs font-semibold text-foreground hover:bg-secondary/50 transition-colors"
        >
          <span className="flex items-center gap-2"><Filter size={14} /> Filtros</span>
          <span className="text-muted-foreground">{showFilters ? "Ocultar" : "Mostrar"}</span>
        </button>
        {showFilters && (
          <div className="border-t border-border p-4 space-y-4">
            <div className="grid grid-cols-2 md:grid-cols-3 lg:grid-cols-6 gap-4">
              <div className="space-y-1.5">
                <Label className="text-xs">Armazém</Label>
                <Select value={filterArmazemId} onValueChange={setFilterArmazemId}>
                  <SelectTrigger className="h-8 text-xs"><SelectValue placeholder="Todos" /></SelectTrigger>
                  <SelectContent>{armazens.map((a) => <SelectItem key={a.id} value={a.id}>{a.descricao}</SelectItem>)}</SelectContent>
                </Select>
              </div>
              <div className="space-y-1.5 lg:col-span-2">
                <Label className="text-xs">Fornecedor</Label>
                <ParceiroFilter
                  value={filterParceiroId || null}
                  label={filterParceiroNome}
                  onChange={(id, parceiro) => { setFilterParceiroId(id ?? ""); setFilterParceiroNome(parceiro?.razaosocial ?? ""); }}
                  tenantId={tenantId}
                  empresaId={empresaId}
                />
              </div>
              <div className="space-y-1.5">
                <Label className="text-xs">Movimento</Label>
                <Input className="h-8 text-xs" inputMode="numeric" placeholder="Nº do movimento" value={filterMovimento}
                  onChange={(e) => setFilterMovimento(e.target.value)} />
              </div>
              <div className="space-y-1.5">
                <Label className="text-xs">NF</Label>
                <Input className="h-8 text-xs" placeholder="Número da NF..." value={filterNota}
                  onChange={(e) => setFilterNota(e.target.value)} />
              </div>
              <div className="space-y-1.5">
                <Label className="text-xs">De</Label>
                <Input type="date" className="h-8 text-xs" value={filterDataInicio} max={filterDataFim || undefined} onChange={(e) => setFilterDataInicio(e.target.value)} />
              </div>
              <div className="space-y-1.5">
                <Label className="text-xs">Até</Label>
                <Input type="date" className="h-8 text-xs" value={filterDataFim} min={filterDataInicio || undefined} onChange={(e) => setFilterDataFim(e.target.value)} />
              </div>
              <div className="space-y-1.5">
                <Label className="text-xs">SLA (horas)</Label>
                <Input type="number" min="1" className="h-8 text-xs" value={slaHoras} onChange={(e) => setSlaHoras(e.target.value)} />
              </div>
              <div className="space-y-1.5">
                <Label className="text-xs">Status SLA</Label>
                <Select value={filterStatusSla} onValueChange={(v) => setFilterStatusSla(v as any)}>
                  <SelectTrigger className="h-8 text-xs"><SelectValue placeholder="Todos" /></SelectTrigger>
                  <SelectContent>
                    <SelectItem value="DENTRO">Dentro SLA</SelectItem>
                    <SelectItem value="ALERTA">Alerta</SelectItem>
                    <SelectItem value="FORA">Fora SLA</SelectItem>
                    <SelectItem value="EM_ANDAMENTO">Em andamento</SelectItem>
                  </SelectContent>
                </Select>
              </div>
              <div className="space-y-1.5 flex items-end">
                <label className="flex items-center gap-2 text-xs cursor-pointer h-8">
                  <input
                    type="checkbox"
                    checked={apenasConcluidos}
                    onChange={(e) => setApenasConcluidos(e.target.checked)}
                    className="rounded border-border"
                  />
                  <span>Apenas concluídos</span>
                </label>
              </div>
            </div>
            <div className="flex items-center gap-2">
              <Button size="sm" onClick={handleGenerate} disabled={loading}>
                <Search size={14} />{loading ? "Gerando..." : "Gerar Relatório"}
              </Button>
              <Button size="sm" variant="outline" onClick={handleClear}>
                <X size={14} />Limpar
              </Button>
            </div>
          </div>
        )}
      </div>

      {generated && kpis && kpis.total_recebimentos > 0 && (
        <div className="grid grid-cols-2 md:grid-cols-3 lg:grid-cols-6 gap-3 print:hidden">
          {resumoCards.map((c) => (
            <div key={c.label} className="border border-border rounded-lg bg-card px-3 py-2" title={c.hint}>
              <div className="text-[10px] uppercase tracking-wide text-muted-foreground">{c.label}</div>
              <div className={cn("text-sm font-bold tabular-nums", c.tone)}>{c.value}</div>
              {c.sub && <div className="text-[10px] text-muted-foreground tabular-nums truncate">{c.sub}</div>}
            </div>
          ))}
        </div>
      )}

      {generated && (
        <ReportTable
          columns={columns}
          data={data}
          loading={loading}
          emptyMessage="Nenhum recebimento encontrado para os filtros."
          mobileCard={cartaoMobile}
          mobileCardHeight={160}
        />
      )}
    </div>
  );
}
