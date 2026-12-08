import { dataLocalISO } from "@/lib/dateUtils";
import { useEffect, useMemo, useState } from "react";
import { useTenant } from "@/contexts/TenantContext";
import { supabase } from "@/integrations/supabase/client";
import { toast } from "sonner";
import {
  Loader2, FileSpreadsheet, FileText, ChevronUp, ChevronDown, ChevronsUpDown, AlertTriangle, Info, User,
} from "lucide-react";
import { format, parseISO, startOfMonth } from "date-fns";
import { ptBR } from "date-fns/locale";
import {
  BarChart, Bar, XAxis, YAxis, CartesianGrid, Tooltip, ResponsiveContainer, Cell, LabelList, Legend, ReferenceLine,
} from "recharts";
import * as XLSX from "xlsx";
import jsPDF from "jspdf";
import autoTable from "jspdf-autotable";
import {
  fetchLmsMetricas, fetchFaixasArmazem, fetchOperadores, fetchTurnos, fetchQualidadeDado, fetchTrocasDono,
  fetchCapturaPeriodo, textoSemCaptura, type CapturaPeriodo,
  type LmsLinha, type LmsTotal, type LmsTipoLinha, type ProdutividadeFilters, type QualidadeDado, type TrocasDono,
} from "./produtividade.service";
import { TermoAjuda, definicaoTermo, GLOSSARIO, type TermoLms } from "@/modules/lms/glossario";
import { TrocasDonoPanel } from "./TrocasDonoPanel";
import {
  FAIXAS_PADRAO, LIMITE_AUDITAR_SET, classeFaixa, corFaixa, nomeFaixa, dominioEixo, tomMeta,
  qualidadePct, tipoDominante, composicaoHoras, divisaoTempo, textoCalculadoEm, formatarPct, formatarTempo, type FaixasArmazem,
} from "./produtividadeCalculo";
import { QualidadeDadoPanel } from "./QualidadeDadoPanel";
import { PALETA, intervalos } from "@/modules/lms/faixas";
import { textoSemScore } from "@/modules/lms/score/score.service";
import { Metrica, OrdenacaoCartoes, PaginacaoLista, RodapeCartao } from "./ListaControles";
import { EmptyState, KpiCard, PageHeader, SectionCard, StatusPill, chartAxis, chartColor, chartTooltip, toneColor } from "@/components/ds";
import { Button } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";
import { useIsMobile } from "@/hooks/use-mobile";
import { cn } from "@/lib/utils";

interface Props {
  onNavigate: (path: string) => void;
}

// Composição do tempo: séries na ordem do tema dos gráficos; ocioso no tom neutro
const COR_DIRETO = chartColor(1);
const COR_INDIRETO = chartColor(4);
const COR_ENTRE = chartColor(2);
const COR_OCIOSO = toneColor.neutral;
const PAGE_SIZE = 20;

const hoje = () => dataLocalISO();
function diasAtras(n: number): string {
  const d = new Date();
  d.setDate(d.getDate() - n);
  return dataLocalISO(d);
}
const ISO_DATE_RE = /^\d{4}-\d{2}-\d{2}$/;
function dataBR(value: string | null | undefined): string {
  if (!value || !ISO_DATE_RE.test(value)) return "—";
  try { return format(parseISO(value), "dd/MM/yyyy", { locale: ptBR }); } catch { return "—"; }
}
const numero = (n: number) => new Intl.NumberFormat("pt-BR").format(Math.round(n || 0));

type SortKey =
  | "data" | "nome" | "tarefas" | "canceladas" | "quantidade" | "tempo_disponivel" | "tempo_direto"
  | "tempo_indireto" | "tempo_entre_tarefas" | "tempo_ocioso" | "utilizacao_pct" | "performance_pct" | "eficiencia_pct" | "score";
type MetricaRanking = "score" | "eficiencia_pct" | "performance_pct";
const ROTULO_RANKING: Record<MetricaRanking, string> = { score: "Score", eficiencia_pct: "Eficiência", performance_pct: "Performance" };

export function ProdutividadeDashboardPage({ onNavigate }: Props) {
  const { tenantId, empresaId, empresaVersion, armazemId: armazemTenant } = useTenant();
  const isMobile = useIsMobile();

  const [dataInicio, setDataInicio] = useState<string>(diasAtras(7));
  const [dataFim, setDataFim] = useState<string>(hoje());
  const [armazemId, setArmazemId] = useState<string>("");
  const [usuarioId, setUsuarioId] = useState<string>("");
  const [turnoId, setTurnoId] = useState<string>("");

  const [armazens, setArmazens] = useState<{ id: string; descricao: string }[]>([]);
  const [operadores, setOperadores] = useState<{ id: string; nome: string }[]>([]);
  const [turnos, setTurnos] = useState<{ id: string; descricao: string; armazem_id: string | null }[]>([]);

  const [linhasDia, setLinhasDia] = useState<LmsLinha[]>([]);
  const [porOperador, setPorOperador] = useState<LmsLinha[]>([]);
  const [porTipo, setPorTipo] = useState<LmsTipoLinha[]>([]);
  const [total, setTotal] = useState<LmsTotal | null>(null);
  const [faixas, setFaixas] = useState<FaixasArmazem>(FAIXAS_PADRAO);
  const [qualidade, setQualidade] = useState<QualidadeDado | null>(null);
  const [trocas, setTrocas] = useState<TrocasDono | null>(null);
  const [loading, setLoading] = useState(false);
  const [carregado, setCarregado] = useState(false);
  const [captura, setCaptura] = useState<CapturaPeriodo | null>(null);

  const [metricaRanking, setMetricaRanking] = useState<MetricaRanking>("score");
  const [sortKey, setSortKey] = useState<SortKey>("data");
  const [sortDir, setSortDir] = useState<"asc" | "desc">("desc");
  const [page, setPage] = useState(1);

  useEffect(() => {
    if (!tenantId) return;
    (async () => {
      const [ops, tns] = await Promise.all([fetchOperadores(tenantId), fetchTurnos(tenantId)]);
      setOperadores(ops);
      setTurnos(tns);
    })();
  }, [tenantId, empresaVersion]);

  useEffect(() => {
    if (!tenantId || !empresaId) { setArmazens([]); setArmazemId(""); return; }
    (async () => {
      const { data } = await (supabase as any)
        .from("armazem").select("id, descricao")
        .eq("tenant_id", tenantId).eq("empresa_id", empresaId).eq("ativo", true).order("descricao");
      setArmazens(data || []);
      setArmazemId(armazemTenant || "");
    })();
  }, [tenantId, empresaId, empresaVersion, armazemTenant]);

  const buscar = async (over?: Partial<Pick<ProdutividadeFilters, "dataInicio" | "dataFim">>) => {
    if (!tenantId) return;
    const f: ProdutividadeFilters = {
      tenantId,
      empresaId: empresaId || null,
      armazemId: armazemId || null,
      dataInicio: over?.dataInicio ?? dataInicio,
      dataFim: over?.dataFim ?? dataFim,
      usuarioId: usuarioId || null,
      turnoId: turnoId || null,
    };
    if (!f.dataInicio || !f.dataFim) { toast.error("Informe o período."); return; }
    if (f.dataFim < f.dataInicio) { toast.error("A data final é anterior à inicial."); return; }
    setLoading(true);
    try {
      const [dia, op, tipo, fx, q, tr] = await Promise.all([
        fetchLmsMetricas<LmsLinha>(f, "OPERADOR_DIA"),
        fetchLmsMetricas<LmsLinha>(f, "OPERADOR"),
        fetchLmsMetricas<LmsTipoLinha>(f, "TIPO"),
        fetchFaixasArmazem(tenantId, f.armazemId),
        fetchQualidadeDado(f).catch(() => null),
        fetchTrocasDono(f).catch(() => null),
      ]);
      // Fase 10.19: aviso de dias sem captura (não trava a tela se falhar)
      fetchCapturaPeriodo(tenantId, f.dataInicio, f.dataFim, f.usuarioId ? [f.usuarioId] : null).then(setCaptura).catch(() => setCaptura(null));
      setLinhasDia(dia.linhas);
      setPorOperador(op.linhas.filter((l) => l.tempo_disponivel > 0 || l.tempo_direto > 0));
      setTotal(op.total);
      setPorTipo(tipo.linhas);
      setFaixas(fx);
      setQualidade(q);
      setTrocas(tr);
      setPage(1);
      setCarregado(true);
    } catch (e: unknown) {
      toast.error(e instanceof Error ? e.message : "Erro ao carregar produtividade.");
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    if (tenantId) buscar();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [tenantId, empresaId, empresaVersion]);

  const aplicarPreset = (preset: "hoje" | "7" | "15" | "mes") => {
    const fim = hoje();
    const ini = preset === "hoje" ? fim : preset === "7" ? diasAtras(7) : preset === "15" ? diasAtras(15)
      : dataLocalISO(startOfMonth(new Date()));
    setDataInicio(ini); setDataFim(fim);
    buscar({ dataInicio: ini, dataFim: fim });
  };

  // ── derivados (só apresentação; números ponderados vêm da RPC) ──
  const dominante = useMemo(() => tipoDominante(porTipo), [porTipo]);
  const ocorrencias = useMemo(() => porOperador.reduce((s, l) => s + (l.ocorrencias || 0), 0), [porOperador]);
  const qualidadeKpi = qualidadePct(total?.tarefas || 0, ocorrencias);
  const tiposAuditar = useMemo(() => porTipo.filter((t) => (t.performance_pct ?? 0) > LIMITE_AUDITAR_SET), [porTipo]);

  const ranking = useMemo(() => [...porOperador]
    .filter((l) => l.tempo_direto > 0 && (metricaRanking !== "score" || l.score != null))
    .sort((a, b) => (b[metricaRanking] ?? -1) - (a[metricaRanking] ?? -1))
    .map((l) => ({
      usuario_id: l.usuario_id, nome: l.nome || "—",
      valor: l[metricaRanking] ?? 0,
      eficiencia: l.eficiencia_pct, performance: l.performance_pct, utilizacao: l.utilizacao_pct,
      tarefas: l.tarefas, amostra: metricaRanking === "score" ? true : l.amostra_suficiente, origem: l.origem,
      score: l.score ?? null, metas: l.score_metas_total ?? 0, contadas: l.score_metas_contadas ?? 0,
    })), [porOperador, metricaRanking]);
  const semScore = useMemo(() => porOperador.filter((l) => l.tempo_direto > 0 && l.score == null).length, [porOperador]);
  const dominioRanking = useMemo(() => dominioEixo(ranking.map((r) => r.valor), faixas.bom), [ranking, faixas]);

  const composicao = useMemo(() => [...porOperador]
    .sort((a, b) => b.tempo_disponivel - a.tempo_disponivel)
    .map((l) => ({ nome: l.nome || "—", usuario_id: l.usuario_id, utilizacao: l.utilizacao_pct, ...composicaoHoras(l) })),
  [porOperador]);

  const linhasOrdenadas = useMemo(() => {
    const arr = [...linhasDia];
    const dir = sortDir === "asc" ? 1 : -1;
    arr.sort((a, b) => {
      const va = (a as any)[sortKey]; const vb = (b as any)[sortKey];
      if (va == null && vb == null) return 0;
      if (va == null) return 1;
      if (vb == null) return -1;
      if (typeof va === "number" && typeof vb === "number") return (va - vb) * dir;
      return String(va).localeCompare(String(vb), "pt-BR") * dir;
    });
    return arr;
  }, [linhasDia, sortKey, sortDir]);

  const totalPages = Math.max(1, Math.ceil(linhasOrdenadas.length / PAGE_SIZE));
  const pageRows = linhasOrdenadas.slice((page - 1) * PAGE_SIZE, page * PAGE_SIZE);
  const toggleSort = (k: SortKey) => {
    if (sortKey === k) setSortDir(sortDir === "asc" ? "desc" : "asc");
    else { setSortKey(k); setSortDir(k === "nome" || k === "data" ? "asc" : "desc"); }
    setPage(1);
  };

  const abrirDia = (l: LmsLinha) => l.usuario_id && l.data &&
    onNavigate(`/relatorios/produtividade/tarefas/${l.usuario_id}?inicio=${l.data}&fim=${l.data}`);
  const abrirOperador = (uid: string | null) => uid &&
    onNavigate(`/relatorios/produtividade/operador/${uid}?inicio=${dataInicio}&fim=${dataFim}`);

  // ── exportação ──
  const linhasExport = () => linhasOrdenadas.map((d) => ({
    "Data": dataBR(d.data), "Operador": d.nome || "—",
    "Tarefas": d.tarefas, "Canceladas": d.canceladas, "Quantidade": Number(d.quantidade),
    "Disponível (min)": Math.round(d.tempo_disponivel / 60), "Direto (min)": Math.round(d.tempo_direto / 60),
    "Indireto (min)": Math.round(d.tempo_indireto / 60),
    "Indireto · apontado (min)": Math.round((d.indireto_apontado || 0) / 60),
    "Indireto · tarefa cancelada (min)": Math.round((d.indireto_cancelada || 0) / 60),
    "Indireto · tarefa esquecida (min)": Math.round((d.indireto_esquecida || 0) / 60),
    "Entre tarefas (min)": Math.round(divisaoTempo(d).entre / 60), "Ocioso (min)": Math.round(divisaoTempo(d).parado / 60),
    "Utilização (%)": d.utilizacao_pct, "Performance (%)": d.performance_pct, "Eficiência (%)": d.eficiencia_pct,
    "Score (%)": d.score ?? null,
    "Origem": d.origem === "REAL" ? "Real" : "Estimado",
  }));
  const exportarExcel = () => {
    const ws = XLSX.utils.json_to_sheet(linhasExport());
    const wb = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(wb, ws, "Produtividade");
    XLSX.writeFile(wb, `produtividade_${hoje()}.xlsx`);
  };
  const exportarPDF = () => {
    const doc = new jsPDF({ orientation: "landscape" });
    doc.setFontSize(16); doc.text("Produtividade Operacional", 14, 15);
    doc.setFontSize(10);
    doc.text(`Período: ${dataBR(dataInicio)} a ${dataBR(dataFim)} · Gerado em ${format(new Date(), "dd/MM/yyyy HH:mm")}`, 14, 22);
    if (total) doc.text(`Score da equipe ${formatarPct(total.score_medio)} · Utilização ${formatarPct(total.utilizacao_pct)} · Performance ${formatarPct(total.performance_pct)} · Eficiência ${formatarPct(total.eficiencia_pct)} · ${total.origem === "REAL" ? "Real" : "Estimado"}`, 14, 28);
    const linhas = linhasExport();
    autoTable(doc, {
      startY: 34,
      head: [Object.keys(linhas[0] || { Data: "" })],
      body: linhas.map((l) => Object.values(l).map((v) => (v == null ? "—" : String(v)))),
      styles: { fontSize: 7 }, headStyles: { fillColor: [59, 130, 246] },
    });
    doc.save(`produtividade_${hoje()}.pdf`);
  };

  const estimado = total?.origem === "ESTIMADO";
  const semDados = carregado && !loading && linhasDia.length === 0;
  const larguraNome = isMobile ? 100 : 130;
  const tickNome = { fontSize: 12, fill: "hsl(var(--foreground))" };
  const rotuloBarra = { fill: "hsl(var(--foreground))", fontSize: 12 };

  const ordenarCartoes = (k: SortKey) => {
    setSortKey(k);
    setSortDir(k === "nome" || k === "data" ? "asc" : "desc");
    setPage(1);
  };

  return (
    <div className="space-y-5">
      <PageHeader
        className="mb-0"
        title="Produtividade operacional"
        description="Quanto do tempo disponível virou trabalho, e em que ritmo frente ao tempo padrão"
        actions={
          <>
            <Button variant="outline" size="sm" onClick={exportarExcel} disabled={!linhasDia.length}>
              <FileSpreadsheet aria-hidden="true" />Excel
            </Button>
            <Button variant="outline" size="sm" onClick={exportarPDF} disabled={!linhasDia.length}>
              <FileText aria-hidden="true" />PDF
            </Button>
          </>
        }
      />

      {/* Filtros */}
      <div className="rounded-lg border border-border bg-card p-3 space-y-3">
        <div className="grid grid-cols-2 md:grid-cols-3 lg:grid-cols-6 gap-3">
          <Field label="Período início" htmlFor="prod-ini">
            <input id="prod-ini" type="date" value={dataInicio} onChange={(e) => setDataInicio(e.target.value)} className={inputCls} />
          </Field>
          <Field label="Período fim" htmlFor="prod-fim">
            <input id="prod-fim" type="date" value={dataFim} onChange={(e) => setDataFim(e.target.value)} className={inputCls} />
          </Field>
          <Field label="Armazém" htmlFor="prod-arm" className="col-span-2 md:col-span-1">
            <select id="prod-arm" value={armazemId} onChange={(e) => setArmazemId(e.target.value)} className={inputCls}>
              <option value="">Todos</option>
              {armazens.map((a) => <option key={a.id} value={a.id}>{a.descricao}</option>)}
            </select>
          </Field>
          <Field label="Operador" htmlFor="prod-op">
            <select id="prod-op" value={usuarioId} onChange={(e) => setUsuarioId(e.target.value)} className={inputCls}>
              <option value="">Todos</option>
              {operadores.map((o) => <option key={o.id} value={o.id}>{o.nome}</option>)}
            </select>
          </Field>
          <Field label="Turno" htmlFor="prod-turno">
            <select id="prod-turno" value={turnoId} onChange={(e) => setTurnoId(e.target.value)} className={inputCls}>
              <option value="">Todos</option>
              {turnos.filter((t) => !armazemId || !t.armazem_id || t.armazem_id === armazemId)
                .map((t) => <option key={t.id} value={t.id}>{t.descricao}</option>)}
            </select>
          </Field>
          <div className="col-span-2 flex items-end md:col-span-1">
            <Button size="sm" className="w-full md:w-auto" onClick={() => buscar()} disabled={loading}>
              {loading && <Loader2 className="animate-spin" aria-hidden="true" />}Filtrar
            </Button>
          </div>
        </div>
        <div className="flex flex-wrap items-center gap-1">
          <Button variant="ghost" size="sm" onClick={() => aplicarPreset("hoje")}>Hoje</Button>
          <Button variant="ghost" size="sm" onClick={() => aplicarPreset("7")}>Últimos 7 dias</Button>
          <Button variant="ghost" size="sm" onClick={() => aplicarPreset("15")}>Últimos 15 dias</Button>
          <Button variant="ghost" size="sm" onClick={() => aplicarPreset("mes")}>Este mês</Button>
          <span className="w-full text-caption text-muted-foreground md:ml-auto md:w-auto">
            Período: <span className="text-foreground font-medium tabular-nums">{dataBR(dataInicio)} – {dataBR(dataFim)}</span>
          </span>
        </div>
      </div>

      {/* Avisos de leitura */}
      {carregado && total && (estimado || tiposAuditar.length > 0 || !!textoSemCaptura(captura)) && (
        <div className="space-y-2">
          {textoSemCaptura(captura) && (
            <Aviso tom="warning">
              <b className="font-medium">Período sem captura de tempo.</b> {textoSemCaptura(captura)}
            </Aviso>
          )}
          {estimado && (
            <Aviso tom="warning">
              <b className="font-medium">Números estimados.</b> Só {formatarPct(total.pct_inicio_real)} das execuções do período têm início real
              registrado no coletor (meta: 95%). Até lá, parte do tempo direto vem do intervalo entre bipes.
            </Aviso>
          )}
          {tiposAuditar.length > 0 && (
            <Aviso tom="danger">
              <b className="font-medium">Tempo padrão a revisar.</b> Performance acima de {LIMITE_AUDITAR_SET}% em{" "}
              {tiposAuditar.map((t) => `${t.codigo} (${formatarPct(t.performance_pct, 0)})`).join(", ")}.
              Isso costuma indicar SET subestimado no cadastro do tipo de tarefa, não ritmo excepcional.
            </Aviso>
          )}
        </div>
      )}

      {/* KPIs */}
      <div className="grid grid-cols-2 md:grid-cols-4 lg:grid-cols-7 gap-3">
        {/* Fase 10.20 (P20): o score é das metas; não usa as faixas de performance */}
        <KpiCard loading={loading && !carregado} label="Score das metas" value={formatarPct(total?.score_medio)}
          help={<TermoAjuda termo="score" />}
          context={total ? `média de ${total.operadores_com_score ?? 0} de ${porOperador.length} operador(es) com metas` : undefined} />
        <KpiCard loading={loading && !carregado} label="Utilização" value={formatarPct(total?.utilizacao_pct)}
          help={<TermoAjuda termo="utilizacao" />}
          context={total ? `${formatarTempo(total.tempo_direto)} de ${formatarTempo(total.tempo_disponivel)}` : undefined} />
        <KpiCard loading={loading && !carregado} label="Performance" value={formatarPct(total?.performance_pct)}
          tone={tomMeta(total?.performance_pct, faixas)} help={<TermoAjuda termo="performance" />}
          context={nomeFaixa(total?.performance_pct, faixas) ? `Faixa: ${nomeFaixa(total?.performance_pct, faixas)}` : undefined} />
        <KpiCard loading={loading && !carregado} label="Eficiência" value={formatarPct(total?.eficiencia_pct)}
          tone={tomMeta(total?.eficiencia_pct, faixas)} help={<TermoAjuda termo="eficiencia" />}
          context={`Meta ${faixas.bom}%`} />
        <KpiCard loading={loading && !carregado} label="Tarefas" value={numero(total?.tarefas || 0)}
          context={total?.canceladas ? `${numero(total.canceladas)} canceladas` : "Nenhuma cancelada"} />
        <KpiCard loading={loading && !carregado} label={dominante ? `UPH · ${dominante.codigo}` : "UPH"}
          value={dominante?.uph != null ? dominante.uph.toFixed(1).replace(".", ",") : "—"}
          help={<TermoAjuda termo="uph" />}
          context={dominante ? "un/h direta" : undefined} />
        <KpiCard className="col-span-2 md:col-span-1" loading={loading && !carregado} label="Qualidade" value={formatarPct(qualidadeKpi)}
          hint="Tarefas concluídas sem ocorrência registrada"
          context={total?.cortes ? `${numero(total.cortes)} cortes` : "Sem cortes"} />
      </div>

      {/* Gráficos */}
      {!semDados && (
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
          <SectionCard title={`Ranking por ${ROTULO_RANKING[metricaRanking].toLowerCase()}`}>
            <div className="mb-3 flex flex-wrap gap-1" role="group" aria-label="Métrica do ranking">
              {(["score", "eficiencia_pct", "performance_pct"] as MetricaRanking[]).map((m) => (
                <Button key={m} size="sm" variant={metricaRanking === m ? "secondary" : "ghost"}
                  onClick={() => setMetricaRanking(m)} aria-pressed={metricaRanking === m}>
                  {ROTULO_RANKING[m]}
                </Button>
              ))}
            </div>
            {ranking.length === 0 ? <EmptyState className="h-60" title={metricaRanking === "score" ? "Nenhum operador com score no período" : "Nenhum operador com tempo direto no período"}
              description={metricaRanking === "score" ? "O score aparece para quem tem metas e amostra suficiente." : undefined} /> : (
              <ResponsiveContainer width="100%" height={Math.max(240, ranking.length * 30 + 50)}>
                <BarChart data={ranking} layout="vertical" margin={{ top: 4, right: 48, left: 0, bottom: 4 }}>
                  <CartesianGrid stroke="hsl(var(--border))" strokeDasharray="3 3" horizontal={false} />
                  <XAxis type="number" domain={dominioRanking} {...chartAxis} tickFormatter={(v) => `${v}%`} />
                  <YAxis type="category" dataKey="nome" width={larguraNome} tick={tickNome} axisLine={false} tickLine={false}
                    tickFormatter={(n: string) => abreviarNome(n, isMobile)} />
                  <ReferenceLine x={faixas.bom} stroke="hsl(var(--muted-foreground))" strokeDasharray="4 3"
                    label={{ value: `Meta ${faixas.bom}%`, position: "top", fill: "hsl(var(--muted-foreground))", fontSize: 12 }} />
                  <Tooltip cursor={chartTooltip.cursor} content={(p: any) => {
                    const it = p?.payload?.[0]?.payload;
                    if (!it) return null;
                    return (
                      <div className="rounded-md border border-border bg-popover p-2 text-caption text-popover-foreground shadow-overlay space-y-0.5">
                        <div className="font-medium text-foreground">{it.nome}</div>
                        {it.score != null && <div>Score: <span className="tabular-nums">{formatarPct(it.score)}</span> ({it.contadas} de {it.metas} metas)</div>}
                        <div>Eficiência: <span className="tabular-nums">{formatarPct(it.eficiencia)}</span></div>
                        <div>Performance: <span className="tabular-nums">{formatarPct(it.performance)}</span></div>
                        <div>Utilização: <span className="tabular-nums">{formatarPct(it.utilizacao)}</span></div>
                        <div>Tarefas: <span className="tabular-nums">{it.tarefas}</span></div>
                        {!it.amostra && <div className="text-warning">Amostra pequena (menos de 8 h diretas)</div>}
                        {it.origem === "ESTIMADO" && <div className="text-warning">Estimado</div>}
                      </div>
                    );
                  }} />
                  <Bar dataKey="valor" radius={[0, 4, 4, 0]} cursor="pointer"
                    onClick={(d: any) => abrirOperador(d?.usuario_id)}>
                    {ranking.map((r) => (
                      <Cell key={r.usuario_id ?? r.nome} fill={corFaixa(r.valor, faixas)} fillOpacity={r.amostra ? 1 : 0.5} />
                    ))}
                    <LabelList dataKey="valor" position="right" formatter={(v: number) => formatarPct(v)} style={rotuloBarra} />
                  </Bar>
                </BarChart>
              </ResponsiveContainer>
            )}
            <LegendaFaixas faixas={faixas} />
            {metricaRanking === "score" && semScore > 0 && (
              <p className="mt-1 text-caption text-muted-foreground">{semScore} operador(es) sem score no período (sem metas ou sem amostra) ficam fora deste ranking.</p>
            )}
          </SectionCard>

          <SectionCard title="Composição do tempo disponível"
            description="Horas · direto + indireto + entre tarefas + ocioso = disponível">
            {composicao.length === 0 ? <EmptyState className="h-60" title="Nenhum tempo disponível no período" /> : (
              <ResponsiveContainer width="100%" height={Math.max(240, composicao.length * 30 + 60)}>
                <BarChart data={composicao} layout="vertical" margin={{ top: 4, right: 48, left: 0, bottom: 4 }}>
                  <CartesianGrid stroke="hsl(var(--border))" strokeDasharray="3 3" horizontal={false} />
                  <XAxis type="number" {...chartAxis} tickFormatter={(v) => `${v}h`} />
                  <YAxis type="category" dataKey="nome" width={larguraNome} tick={tickNome} axisLine={false} tickLine={false}
                    tickFormatter={(n: string) => abreviarNome(n, isMobile)} />
                  <Tooltip cursor={chartTooltip.cursor} content={(p: any) => {
                    const it = p?.payload?.[0]?.payload;
                    if (!it) return null;
                    return (
                      <div className="rounded-md border border-border bg-popover p-2 text-caption text-popover-foreground shadow-overlay space-y-0.5">
                        <div className="font-medium text-foreground">{it.nome}</div>
                        <div>Disponível: <span className="tabular-nums">{formatarTempo(it.disponivel * 3600)}</span></div>
                        <ItemCor cor={COR_DIRETO}>Direto: <span className="tabular-nums">{formatarTempo(it.direto * 3600)}</span></ItemCor>
                        <ItemCor cor={COR_INDIRETO}>Indireto: <span className="tabular-nums">{formatarTempo(it.indireto * 3600)}</span></ItemCor>
                        {it.indireto > 0 && (
                          <div className="pl-4 text-muted-foreground space-y-0.5">
                            {it.indireto_apontado > 0 && <div>Atividade apontada: <span className="tabular-nums">{formatarTempo(it.indireto_apontado * 3600)}</span></div>}
                            {it.indireto_cancelada > 0 && <div>Tarefa cancelada: <span className="tabular-nums">{formatarTempo(it.indireto_cancelada * 3600)}</span></div>}
                            {it.indireto_esquecida > 0 && <div>Tarefa esquecida aberta: <span className="tabular-nums">{formatarTempo(it.indireto_esquecida * 3600)}</span></div>}
                          </div>
                        )}
                        <ItemCor cor={COR_ENTRE}>Entre tarefas: <span className="tabular-nums">{formatarTempo(it.entre * 3600)}</span></ItemCor>
                        <ItemCor cor={COR_OCIOSO}>Ocioso: <span className="tabular-nums">{formatarTempo(it.ocioso * 3600)}</span></ItemCor>
                        <div>Utilização: <span className="tabular-nums">{formatarPct(it.utilizacao)}</span></div>
                      </div>
                    );
                  }} />
                  <Legend wrapperStyle={{ fontSize: 12 }} />
                  <Bar dataKey="direto" name="Direto" stackId="t" fill={COR_DIRETO} />
                  <Bar dataKey="indireto" name="Indireto" stackId="t" fill={COR_INDIRETO} />
                  <Bar dataKey="entre" name="Entre tarefas" stackId="t" fill={COR_ENTRE} />
                  <Bar dataKey="ocioso" name="Ocioso" stackId="t" fill={COR_OCIOSO} radius={[0, 4, 4, 0]}>
                    <LabelList dataKey="utilizacao" position="right" formatter={(v: number) => formatarPct(v, 0)} style={rotuloBarra} />
                  </Bar>
                </BarChart>
              </ResponsiveContainer>
            )}
            <LegendaComposicao />
          </SectionCard>
        </div>
      )}

      {/* Operador × dia: tabela no desktop, cartões no celular */}
      <SectionCard flush title="Operador por dia"
        description={
          <>
            {textoCalculadoEm(total?.calculado_em) && (
              <span title="Os números vêm da consolidação, que roda a cada 15 minutos. Tarefas concluídas depois desse horário entram no próximo cálculo.">
                {textoCalculadoEm(total?.calculado_em)} (atualiza a cada 15 min) ·{" "}
              </span>
            )}
            {linhasDia.length} registros · {isMobile ? "toque em Tarefas do dia para ver o detalhe" : "clique na linha para ver as tarefas do dia"}
          </>
        }>
        {loading && !carregado ? (
          <div className="space-y-2 p-4" aria-busy="true" aria-label="Carregando dados">
            {Array.from({ length: 6 }).map((_, i) => <Skeleton key={i} className={isMobile ? "h-32 w-full" : "h-9 w-full"} />)}
          </div>
        ) : linhasDia.length === 0 ? (
          <EmptyState title="Nenhum dado de produtividade no período"
            description="Ajuste o período ou os filtros. A consolidação roda a cada 15 minutos." />
        ) : isMobile ? (
          <div className="space-y-2 p-3">
            <OrdenacaoCartoes opcoes={OPCOES_ORDENACAO} valor={sortKey} direcao={sortDir}
              onValor={ordenarCartoes} onDirecao={(d) => { setSortDir(d); setPage(1); }} />
            <div className="space-y-2" data-testid="produtividade-cartoes">
              {pageRows.map((r) => (
                <CartaoOperadorDia key={r.chave} linha={r} faixas={faixas}
                  onTarefas={() => abrirDia(r)} onPeriodo={() => abrirOperador(r.usuario_id)} />
              ))}
            </div>
            <PaginacaoLista compacta pagina={page} total={totalPages} onPagina={setPage} />
            {total && <CartaoTotal total={total} faixas={faixas} />}
          </div>
        ) : (
          <>
            <div className="overflow-x-auto">
              <table className="w-full text-body-sm">
                <thead>
                  <tr className="bg-muted/50 text-caption text-muted-foreground">
                    <Th k="data" s={sortKey} d={sortDir} on={toggleSort}>Data</Th>
                    <Th k="nome" s={sortKey} d={sortDir} on={toggleSort}>Operador</Th>
                    <Th k="tarefas" s={sortKey} d={sortDir} on={toggleSort} align="center">Tarefas</Th>
                    <Th k="canceladas" s={sortKey} d={sortDir} on={toggleSort} align="center">Cancel.</Th>
                    <Th k="quantidade" s={sortKey} d={sortDir} on={toggleSort} align="right">Qtd.</Th>
                    <Th k="tempo_disponivel" s={sortKey} d={sortDir} on={toggleSort} align="right" title={definicaoTermo("tempo_disponivel")}>Disponível</Th>
                    <Th k="tempo_direto" s={sortKey} d={sortDir} on={toggleSort} align="right" title={definicaoTermo("tempo_direto")}>Direto</Th>
                    <Th k="tempo_indireto" s={sortKey} d={sortDir} on={toggleSort} align="right" title={definicaoTermo("tempo_indireto")}>Indireto</Th>
                    <Th k="tempo_entre_tarefas" s={sortKey} d={sortDir} on={toggleSort} align="right" title={definicaoTermo("entre_tarefas")}>Entre tarefas</Th>
                    <Th k="tempo_ocioso" s={sortKey} d={sortDir} on={toggleSort} align="right" title={definicaoTermo("tempo_ocioso")}>Ocioso</Th>
                    <Th k="utilizacao_pct" s={sortKey} d={sortDir} on={toggleSort} align="center" title={definicaoTermo("utilizacao")}>Utilização</Th>
                    <Th k="performance_pct" s={sortKey} d={sortDir} on={toggleSort} align="center" title={definicaoTermo("performance")}>Performance</Th>
                    <Th k="eficiencia_pct" s={sortKey} d={sortDir} on={toggleSort} align="center" title={definicaoTermo("eficiencia")}>Eficiência</Th>
                    <Th k="score" s={sortKey} d={sortDir} on={toggleSort} align="center" title={definicaoTermo("score")}>Score</Th>
                    <th className="px-2 py-2 font-medium text-center">Origem</th>
                    <th className="px-2 py-2" aria-label="Ações" />
                  </tr>
                </thead>
                <tbody>
                  {pageRows.map((r) => (
                    <tr key={r.chave} className="whitespace-nowrap border-b border-border hover:bg-muted/50 transition-colors cursor-pointer"
                      onClick={() => abrirDia(r)} title="Ver as tarefas deste operador neste dia">
                      <td className="px-2 py-2 text-foreground whitespace-nowrap tabular-nums">{dataBR(r.data)}</td>
                      <td className="min-w-[9rem] whitespace-normal px-2 py-2 text-foreground">{r.nome || "—"}</td>
                      <td className="px-2 py-2 text-center tabular-nums">{r.tarefas}</td>
                      <td className={cn("px-2 py-2 text-center tabular-nums", r.canceladas > 0 && "text-danger")}>{r.canceladas}</td>
                      <td className="px-2 py-2 text-right tabular-nums">{numero(r.quantidade)}</td>
                      <td className="px-2 py-2 text-right tabular-nums text-muted-foreground">{formatarTempo(r.tempo_disponivel)}</td>
                      <td className="px-2 py-2 text-right tabular-nums">{formatarTempo(r.tempo_direto)}</td>
                      <td className="px-2 py-2 text-right tabular-nums" title={textoIndireto(r)}>{formatarTempo(r.tempo_indireto)}</td>
                      <td className="px-2 py-2 text-right tabular-nums text-muted-foreground">{formatarTempo(divisaoTempo(r).entre)}</td>
                      <td className="px-2 py-2 text-right tabular-nums text-muted-foreground">{formatarTempo(divisaoTempo(r).parado)}</td>
                      <td className="px-2 py-2 text-center tabular-nums">{formatarPct(r.utilizacao_pct)}</td>
                      <td className={cn("px-2 py-2 text-center tabular-nums", classeFaixa(r.performance_pct, faixas))}>{formatarPct(r.performance_pct)}</td>
                      <td className={cn("px-2 py-2 text-center tabular-nums", classeFaixa(r.eficiencia_pct, faixas))}>{formatarPct(r.eficiencia_pct)}</td>
                      <td className={cn("px-2 py-2 text-center tabular-nums", r.score != null ? "text-foreground" : "text-caption text-muted-foreground")}
                        title={r.score != null ? `${r.score_metas_contadas ?? 0} de ${r.score_metas_total ?? 0} metas contam` : undefined}>
                        {r.score != null ? formatarPct(r.score) : textoSemScore(r.score_situacao)}
                      </td>
                      <td className="px-2 py-2 text-center"><OrigemPill origem={r.origem} pct={r.pct_inicio_real} /></td>
                      <td className="px-2 py-2 text-right">
                        <Button variant="ghost" size="icon" className="h-8 w-8 text-muted-foreground"
                          aria-label={`Ver período de ${r.nome}`} title="Ver o período deste operador"
                          onClick={(e) => { e.stopPropagation(); abrirOperador(r.usuario_id); }}>
                          <User aria-hidden="true" />
                        </Button>
                      </td>
                    </tr>
                  ))}
                </tbody>
                {total && (
                  <tfoot>
                    <tr className="whitespace-nowrap font-semibold bg-muted/30 text-foreground">
                      <td className="px-2 py-2" colSpan={2} title="Totais somados; percentuais ponderados pelo tempo (não é média dos dias)">Total do período</td>
                      <td className="px-2 py-2 text-center tabular-nums">{numero(total.tarefas)}</td>
                      <td className={cn("px-2 py-2 text-center tabular-nums", total.canceladas > 0 && "text-danger")}>{numero(total.canceladas)}</td>
                      <td className="px-2 py-2 text-right tabular-nums">{numero(total.quantidade)}</td>
                      <td className="px-2 py-2 text-right tabular-nums">{formatarTempo(total.tempo_disponivel)}</td>
                      <td className="px-2 py-2 text-right tabular-nums">{formatarTempo(total.tempo_direto)}</td>
                      <td className="px-2 py-2 text-right tabular-nums" title={textoIndireto(total)}>{formatarTempo(total.tempo_indireto)}</td>
                      <td className="px-2 py-2 text-right tabular-nums">{formatarTempo(divisaoTempo(total).entre)}</td>
                      <td className="px-2 py-2 text-right tabular-nums">{formatarTempo(divisaoTempo(total).parado)}</td>
                      <td className="px-2 py-2 text-center tabular-nums">{formatarPct(total.utilizacao_pct)}</td>
                      <td className={cn("px-2 py-2 text-center tabular-nums", classeFaixa(total.performance_pct, faixas))}>{formatarPct(total.performance_pct)}</td>
                      <td className={cn("px-2 py-2 text-center tabular-nums", classeFaixa(total.eficiencia_pct, faixas))}>{formatarPct(total.eficiencia_pct)}</td>
                      <td className="px-2 py-2 text-center tabular-nums text-foreground" title="Média do score das metas dos operadores no período">{formatarPct(total.score_medio)}</td>
                      <td className="px-2 py-2 text-center"><OrigemPill origem={total.origem} pct={total.pct_inicio_real} /></td>
                      <td />
                    </tr>
                  </tfoot>
                )}
              </table>
            </div>
            {totalPages > 1 && (
              <div className="px-4 py-3 border-t border-border">
                <PaginacaoLista compacta={false} pagina={page} total={totalPages} onPagina={setPage} />
              </div>
            )}
          </>
        )}
      </SectionCard>

      {/* Qualidade do dado (Fase 4.3) */}
      {qualidade && (
        <SectionCard flush title="Qualidade do dado" description="O quanto dá para confiar nos tempos acima">
          <QualidadeDadoPanel dados={qualidade} />
        </SectionCard>
      )}

      {/* Troca de dono (Fase 5.5) */}
      {trocas && (
        <SectionCard flush title="Troca de dono" description="Reatribuições, saídas da etapa e tempo interrompido">
          <TrocasDonoPanel dados={trocas} />
        </SectionCard>
      )}
    </div>
  );
}

// ----- componentes locais -----
const inputCls = "h-9 px-3 rounded-md border border-input bg-background text-body text-foreground w-full min-w-0";

const OPCOES_ORDENACAO: { valor: SortKey; rotulo: string }[] = [
  { valor: "data", rotulo: "Data" },
  { valor: "nome", rotulo: "Operador" },
  { valor: "tarefas", rotulo: "Tarefas" },
  { valor: "canceladas", rotulo: "Canceladas" },
  { valor: "quantidade", rotulo: "Quantidade" },
  { valor: "tempo_disponivel", rotulo: "Disponível" },
  { valor: "tempo_direto", rotulo: "Direto" },
  { valor: "tempo_indireto", rotulo: "Indireto" },
  { valor: "tempo_entre_tarefas", rotulo: "Entre tarefas" },
  { valor: "tempo_ocioso", rotulo: "Ocioso" },
  { valor: "utilizacao_pct", rotulo: "Utilização" },
  { valor: "performance_pct", rotulo: "Performance" },
  { valor: "eficiencia_pct", rotulo: "Eficiência" },
  { valor: "score", rotulo: "Score das metas" },
];

/**
 * Rótulo do eixo dos gráficos. No celular o eixo tem 92 px: "Maria Aparecida dos Santos" vira
 * "Maria S." (primeiro nome + inicial do último); o tooltip mostra o nome inteiro.
 */
function abreviarNome(nome: string, compacto: boolean): string {
  if (!nome) return nome;
  if (compacto) {
    const partes = nome.trim().split(/\s+/);
    const curto = partes.length > 1 ? `${partes[0]} ${partes[partes.length - 1][0]}.` : partes[0];
    return curto.length > 12 ? `${curto.slice(0, 11)}…` : curto;
  }
  return nome.length > 18 ? `${nome.slice(0, 17)}…` : nome;
}

function Field({ label, htmlFor, children, className }: { label: string; htmlFor: string; children: React.ReactNode; className?: string }) {
  return (
    <div className={cn("flex min-w-0 flex-col gap-1", className)}>
      <label htmlFor={htmlFor} className="text-body-sm font-medium text-muted-foreground">{label}</label>
      {children}
    </div>
  );
}

function ItemCor({ cor, children }: { cor: string; children: React.ReactNode }) {
  return (
    <div className="flex items-center gap-1.5">
      <span aria-hidden="true" className="h-2 w-2 shrink-0 rounded-sm" style={{ backgroundColor: cor }} />
      <span>{children}</span>
    </div>
  );
}

function Aviso({ tom, children }: { tom: "warning" | "danger"; children: React.ReactNode }) {
  const Icone = tom === "warning" ? Info : AlertTriangle;
  return (
    <div role="status" className={cn("flex items-start gap-2 rounded-md border px-3 py-2 text-body-sm text-foreground",
      tom === "warning" ? "border-warning/25 bg-warning/10" : "border-danger/25 bg-danger/10")}>
      <Icone className={cn("mt-0.5 h-4 w-4 shrink-0", tom === "warning" ? "text-warning" : "text-danger")} aria-hidden="true" />
      <div>{children}</div>
    </div>
  );
}

function OrigemPill({ origem, pct }: { origem: "REAL" | "ESTIMADO"; pct: number | null }) {
  const real = origem === "REAL";
  return (
    <StatusPill tone={real ? "neutral" : "warning"} dot={false} title={`Execuções com início real: ${formatarPct(pct)}`}>
      {real ? "Real" : "Estimado"}
    </StatusPill>
  );
}

/** Cartão de uma linha operador × dia (celular). */
function CartaoOperadorDia({ linha: r, faixas, onTarefas, onPeriodo }: {
  linha: LmsLinha; faixas: FaixasArmazem; onTarefas: () => void; onPeriodo: () => void;
}) {
  return (
    <article className="rounded-lg border border-border bg-card p-3 space-y-2" aria-label={`${r.nome || "Operador"} em ${dataBR(r.data)}`}>
      <div className="flex items-center justify-between gap-2">
        <div className="min-w-0">
          <p className="truncate text-body-sm font-medium text-foreground">{r.nome || "—"}</p>
          <p className="text-caption text-muted-foreground tabular-nums">{dataBR(r.data)}</p>
        </div>
        <OrigemPill origem={r.origem} pct={r.pct_inicio_real} />
      </div>
      <dl className="grid grid-cols-3 gap-2">
        <Metrica label="Utilização" valor={formatarPct(r.utilizacao_pct)} />
        <Metrica label="Performance" valor={formatarPct(r.performance_pct)} className={classeFaixa(r.performance_pct, faixas)} />
        <Metrica label="Eficiência" valor={formatarPct(r.eficiencia_pct)} className={classeFaixa(r.eficiencia_pct, faixas)} />
      </dl>
      <RodapeCartao partes={[
        `${numero(r.tarefas)} tarefas`,
        r.canceladas > 0 ? <span key="c" className="text-danger">{numero(r.canceladas)} canceladas</span> : null,
        `${numero(r.quantidade)} un`,
        r.score != null ? `Score ${formatarPct(r.score)}` : textoSemScore(r.score_situacao),
      ]} />
      <RodapeCartao tresLinhas partes={partesTempo(r)} />
      <div className="flex gap-2">
        <Button variant="outline" size="sm" className="flex-1" onClick={onTarefas}>Tarefas do dia</Button>
        <Button variant="ghost" size="sm" className="flex-1" onClick={onPeriodo}>Ver período</Button>
      </div>
    </article>
  );
}

/** Divisão do disponível em uma linha: "8h 00min: direto 3h 00min · indireto 20min · entre 15min · ocioso 4h 25min". */
function partesTempo(l: Parameters<typeof divisaoTempo>[0] & { tempo_disponivel: number; tempo_direto: number; tempo_indireto: number }): React.ReactNode[] {
  const div = divisaoTempo(l);
  return [
    `Disponível ${formatarTempo(l.tempo_disponivel)}: direto ${formatarTempo(l.tempo_direto)}`,
    l.tempo_indireto > 0 ? `indireto ${formatarTempo(l.tempo_indireto)}` : null,
    div.entre > 0 ? `entre tarefas ${formatarTempo(div.entre)}` : null,
    `ocioso ${formatarTempo(div.parado)}`,
  ];
}

/** Total do período no fim da lista do celular (percentuais ponderados, vêm da RPC). */
function CartaoTotal({ total, faixas }: { total: LmsTotal; faixas: FaixasArmazem }) {
  return (
    <article className="rounded-lg border border-border bg-muted/30 p-3 space-y-2" aria-label="Total do período">
      <div className="flex items-center justify-between gap-2">
        <p className="text-body-sm font-medium text-foreground">Total do período</p>
        <OrigemPill origem={total.origem} pct={total.pct_inicio_real} />
      </div>
      <dl className="grid grid-cols-3 gap-2">
        <Metrica label="Utilização" valor={formatarPct(total.utilizacao_pct)} />
        <Metrica label="Performance" valor={formatarPct(total.performance_pct)} className={classeFaixa(total.performance_pct, faixas)} />
        <Metrica label="Eficiência" valor={formatarPct(total.eficiencia_pct)} className={classeFaixa(total.eficiencia_pct, faixas)} />
      </dl>
      <RodapeCartao partes={[
        `${numero(total.tarefas)} tarefas`,
        total.canceladas > 0 ? <span key="c" className="text-danger">{numero(total.canceladas)} canceladas</span> : null,
        `${numero(total.quantidade)} un`,
        `Score ${formatarPct(total.score_medio)}`,
      ]} />
      <RodapeCartao tresLinhas partes={partesTempo(total)} />
    </article>
  );
}

function LegendaFaixas({ faixas }: { faixas: FaixasArmazem }) {
  return (
    <div className="flex flex-wrap gap-x-3 gap-y-1 mt-2 text-caption text-muted-foreground">
      {intervalos(faixas.lista).slice().reverse().map(({ faixa, texto }) => (
        <span key={faixa.codigo} className="inline-flex items-center gap-1">
          <span aria-hidden="true" className="w-2.5 h-2.5 rounded-sm" style={{ background: PALETA[faixa.cor].hex }} />{faixa.nome} {texto}
        </span>
      ))}
      <span>· barra clara = amostra pequena</span>
    </div>
  );
}

function Th({ k, s, d, on, children, align = "left", title }: {
  k: SortKey; s: SortKey; d: "asc" | "desc"; on: (k: SortKey) => void; children: React.ReactNode;
  align?: "left" | "right" | "center"; title?: string;
}) {
  const active = s === k;
  const Icon = active ? (d === "asc" ? ChevronUp : ChevronDown) : ChevronsUpDown;
  const justify = align === "right" ? "justify-end" : align === "center" ? "justify-center" : "justify-start";
  return (
    <th className={cn("px-2 py-2 font-medium whitespace-nowrap", align === "right" ? "text-right" : align === "center" ? "text-center" : "text-left")} title={title}
      aria-sort={active ? (d === "asc" ? "ascending" : "descending") : "none"}>
      <button type="button" onClick={() => on(k)} className={cn("inline-flex w-full items-center gap-1 transition-colors hover:text-foreground", justify)}>
        {children}
        <Icon className={cn("h-3.5 w-3.5", active ? "text-primary" : "text-muted-foreground/60")} aria-hidden="true" />
      </button>
    </th>
  );
}

/** Fase 10.35: de que é feito o indireto (título da célula). */
function textoIndireto(l: { tempo_indireto: number; indireto_apontado?: number; indireto_cancelada?: number; indireto_esquecida?: number }): string {
  if (!l.tempo_indireto) return "Sem tempo indireto";
  const partes = [
    l.indireto_apontado ? `atividade apontada ${formatarTempo(l.indireto_apontado)}` : null,
    l.indireto_cancelada ? `tarefa cancelada ${formatarTempo(l.indireto_cancelada)}` : null,
    l.indireto_esquecida ? `tarefa esquecida aberta ${formatarTempo(l.indireto_esquecida)}` : null,
  ].filter(Boolean);
  return `Indireto: ${partes.join(" · ")}. Clique na linha para ver de onde veio.`;
}

/** Fase 10.35: o que é cada cor da composição, com os textos do glossário. */
function LegendaComposicao() {
  const itens: { cor: string; termo: TermoLms }[] = [
    { cor: COR_DIRETO, termo: "tempo_direto" },
    { cor: COR_INDIRETO, termo: "tempo_indireto" },
    { cor: COR_ENTRE, termo: "entre_tarefas" },
    { cor: COR_OCIOSO, termo: "tempo_ocioso" },
  ];
  return (
    <details className="mt-2 text-caption text-muted-foreground" data-testid="legenda-composicao">
      <summary className="cursor-pointer select-none hover:text-foreground">O que entra em cada parte?</summary>
      <ul className="mt-2 space-y-1.5">
        {itens.map((i) => (
          <li key={i.termo} className="flex gap-2">
            <span aria-hidden="true" className="mt-1 h-2.5 w-2.5 shrink-0 rounded-sm" style={{ backgroundColor: i.cor }} />
            <span><b className="font-medium text-foreground">{GLOSSARIO[i.termo].nome}:</b> {GLOSSARIO[i.termo].texto}</span>
          </li>
        ))}
      </ul>
    </details>
  );
}
