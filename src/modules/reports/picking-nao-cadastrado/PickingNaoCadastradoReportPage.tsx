import { useEffect, useState } from "react";
import { useTenant } from "@/contexts/TenantContext";
import { ReportHeader } from "../components/ReportHeader";
import { ReportTable, type ReportColumn } from "../components/ReportTable";
import { colDescricaoProduto, exportColDescricao } from "../components/reportColumns";
import {
  fetchPickingNaoCadastrado,
  type PickingNaoCadastradoRow,
} from "./pickingNaoCadastrado.service";
import { Button } from "@/components/ui/button";
import { RefreshCw, ArrowLeft } from "lucide-react";
import { toast } from "sonner";
import { nowDisplay, formatDateTimeShort } from "@/utils/dateTime";
import { exportToExcel, exportToPdf, fmtDateTimeBR, type ExportColumn } from "../utils/exporters";

export function PickingNaoCadastradoReportPage({ onNavigate }: { onNavigate?: (p: string) => void }) {
  const { tenantId, empresaId, empresaVersion, armazemId, usuarioNome } = useTenant();
  const [data, setData] = useState<PickingNaoCadastradoRow[]>([]);
  const [loading, setLoading] = useState(false);
  const [generated, setGenerated] = useState(false);
  const [generatedAt, setGeneratedAt] = useState("");

  const handleGenerate = async () => {
    if (!tenantId) return;
    setLoading(true);
    try {
      const rows = await fetchPickingNaoCadastrado({
        tenant_id: tenantId,
        empresa_id: empresaId || undefined,
        armazem_id: armazemId || undefined,
      });
      setData(rows);
      setGeneratedAt(nowDisplay());
      setGenerated(true);
    } catch (err) {
      console.error(err);
      toast.error("Não foi possível carregar os itens. Tente atualizar de novo.");
    } finally {
      setLoading(false);
    }
  };

  // Reset ao trocar empresa/armazém
  useEffect(() => {
    setData([]);
    setGenerated(false);
    setGeneratedAt("");
  }, [empresaId, empresaVersion, armazemId]);

  // Auto-gerar na primeira renderização (padrão do relatório operacional)
  useEffect(() => {
    if (tenantId && empresaId && !generated && !loading) {
      handleGenerate();
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [tenantId, empresaId, armazemId]);

  const columns: ReportColumn[] = [
    { key: "sku", label: "SKU", width: "110px", render: (v) => <span className="font-mono text-foreground">{v}</span> },
    { key: "referencia", label: "Referência", width: "120px", render: (v) => <span className="font-mono text-caption">{v || "—"}</span> },
    colDescricaoProduto(),
    { key: "numero_movimento", label: "Movimento", width: "100px", align: "center", render: (v) => <span className="font-mono text-foreground">#{v ?? "—"}</span> },
    { key: "created_at", label: "Data Criação", width: "130px", render: (v) => <span className="text-caption tabular-nums">{formatDateTimeShort(v)}</span> },
  ];

  const exportColumns: ExportColumn[] = [
    { key: "sku", label: "SKU" },
    { key: "referencia", label: "Referência" },
    exportColDescricao(),
    { key: "numero_movimento", label: "Movimento", format: (r) => r.numero_movimento != null ? `#${r.numero_movimento}` : "" },
    { key: "created_at", label: "Data Criação", format: (r) => fmtDateTimeBR(r.created_at) },
  ];

  const activeFilters: Record<string, string> = {};
  if (generated) activeFilters["Itens"] = String(data.length);

  const canExport = generated && data.length > 0;
  const handleExcel = () => exportToExcel("itens_sem_picking", exportColumns, data);
  const handlePdf = () =>
    exportToPdf("itens_sem_picking", exportColumns, data, {
      title: "Itens sem Endereço de Picking Cadastrado",
      generatedAt,
      usuario: usuarioNome || "—",
      total: data.length,
      filters: activeFilters,
    });
  const handlePrint = () => window.print();

  const cartaoMobile = (raw: unknown) => {
    const r = raw as PickingNaoCadastradoRow;
    const rodape = [
      r.referencia ? <span key="ref">Ref. <span className="font-mono">{r.referencia}</span></span> : null,
      r.created_at ? `Movimento criado em ${formatDateTimeShort(r.created_at)}` : null,
    ].filter(Boolean);
    return (
      <article
        className="rounded-lg border border-border bg-card p-3 space-y-2"
        aria-label={`SKU ${r.sku}, movimento ${r.numero_movimento ?? "sem número"}`}
      >
        <div className="flex items-center justify-between gap-2">
          <span className="min-w-0 truncate font-mono text-body-sm font-medium">{r.sku}</span>
          <span className="shrink-0 text-body-sm text-muted-foreground">
            Movimento <span className="font-mono text-foreground">#{r.numero_movimento ?? "—"}</span>
          </span>
        </div>
        <p className="line-clamp-2 text-body-sm text-foreground">{r.descricao}</p>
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
        title="Itens sem Endereço de Picking"
        subtitle="Produtos em movimentos de entrada em aberto que ainda não possuem picking cadastrado"
        generatedAt={generated ? generatedAt : "—"}
        total={generated ? data.length : undefined}
        filters={generated ? activeFilters : undefined}
        onExportExcel={canExport ? handleExcel : undefined}
        onExportPdf={canExport ? handlePdf : undefined}
        onPrint={canExport ? handlePrint : undefined}
        exportDisabled={!canExport}
      />

      <div className="flex items-center gap-2 print:hidden">
        <Button size="sm" onClick={handleGenerate} disabled={loading}>
          <RefreshCw size={14} />{loading ? "Atualizando..." : "Atualizar"}
        </Button>
        {onNavigate && (
          <Button size="sm" variant="outline" onClick={() => onNavigate("/atividades/movimentos")}>
            <ArrowLeft size={14} />Voltar
          </Button>
        )}
      </div>

      {generated && (
        <ReportTable
          columns={columns}
          data={data}
          loading={loading}
          emptyMessage="Todos os produtos em movimentos de entrada em aberto possuem picking cadastrado."
          mobileCard={cartaoMobile}
          mobileCardHeight={110}
        />
      )}
    </div>
  );
}
