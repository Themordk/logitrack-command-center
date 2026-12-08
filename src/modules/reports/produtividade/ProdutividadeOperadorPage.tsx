import { dataLocalISO } from "@/lib/dateUtils";
import { useState, useEffect } from "react";
import { supabase } from "@/integrations/supabase/client";
import { useTenant } from "@/contexts/TenantContext";
import { ReportHeader } from "../components/ReportHeader";
import { toast } from "sonner";
import { ArrowLeft, Info } from "lucide-react";
import {
  fetchExecucoesOperador,
  fetchLmsMetricas,
  formatSegundos,
  formatarLocalCurto,
  minutosDoDiaLocal,
  fetchCapturaPeriodo,
  textoSemCaptura,
  type CapturaPeriodo,
  type ExecucaoOperador,
  type LmsLinha,
  type LmsTipoLinha,
} from "./produtividade.service";
import { formatarPct, formatarTempo, tipoDominante } from "./produtividadeCalculo";
import {
  BarChart, Bar, XAxis, YAxis, CartesianGrid, Tooltip, ResponsiveContainer, Cell,
} from "recharts";
import { nowDisplay } from "@/utils/dateTime";
import { exportToExcel, exportToPdf, type ExportColumn } from "../utils/exporters";
import { parseError } from "@/lib/errorMapper";
import { ScoreOperadorCard } from "@/modules/lms/score/ScoreOperadorCard";
import { TermoAjuda, definicaoTermo } from "@/modules/lms/glossario";
import { EmptyState, KpiCard, SectionCard, StatusPill, chartAxis, chartGrid, chartTooltip } from "@/components/ds";
import { Button } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";
import { useIsMobile } from "@/hooks/use-mobile";
import { Metrica, RodapeCartao } from "./ListaControles";

interface Props {
  usuarioId: string;
  onNavigate: (path: string) => void;
  dataInicio?: string;
  dataFim?: string;
}

const DEFAULT_TASK_COLORS: Record<string, string> = {
  "ENTR-CONF": "hsl(217, 91%, 60%)",
  "ENTR-ARMZ": "hsl(142, 71%, 45%)",
  SEP: "hsl(45, 93%, 47%)",
  "SEP-AUT": "hsl(40, 90%, 50%)",
  "SEP-CONF": "hsl(0, 84%, 60%)",
  ABAST: "hsl(280, 70%, 55%)",
  TRANF: "hsl(190, 80%, 50%)",
  "INV-ATU": "hsl(160, 60%, 45%)",
  "INV-AUDIT": "hsl(170, 55%, 50%)",
  "PED-CAN": "hsl(0, 0%, 50%)",
};

function getTaskColor(corInterface: string | null | undefined, codigo: string): string {
  if (corInterface) return corInterface;
  return DEFAULT_TASK_COLORS[(codigo || "").toUpperCase()] || "hsl(217, 91%, 60%)";
}

export function ProdutividadeOperadorPage({ usuarioId, onNavigate, dataInicio, dataFim }: Props) {
  const { tenantId, empresaId, usuarioNome } = useTenant();
  const isMobile = useIsMobile();
  const [loading, setLoading] = useState(true);
  const [timeline, setTimeline] = useState<ExecucaoOperador[]>([]);
  const [operadorNome, setOperadorNome] = useState("");
  const [turnoInfo, setTurnoInfo] = useState<{ descricao: string; inicio: string; fim: string } | null>(null);
  const [generatedAt, setGeneratedAt] = useState("");
  // Fase 4: números do período vêm da fonte única (rpc_lms_metricas), iguais ao relatório e ao Scorecard
  const [resumo, setResumo] = useState<LmsLinha | null>(null);
  const [tipos, setTipos] = useState<LmsTipoLinha[]>([]);
  const [captura, setCaptura] = useState<CapturaPeriodo | null>(null);

  const inicio = dataInicio || dataLocalISO();
  const fim = dataFim || dataLocalISO();

  useEffect(() => {
    loadData();
  }, [usuarioId, inicio, fim, tenantId, empresaId]);

  const loadData = async () => {
    setLoading(true);
    try {
      // Fetch user info — escopado por tenant + empresa ativa para evitar vazamento
      let q = (supabase as any)
        .from("usuario")
        .select("nome, turno_id, turnos:turno_id(descricao, hora_inicio, hora_fim)")
        .eq("id", usuarioId);
      if (tenantId) q = q.eq("tenant_id", tenantId);
      if (empresaId) q = q.eq("empresa_id", empresaId);
      const { data: user } = await q.maybeSingle();

      if (user) {
        setOperadorNome(user.nome);
        if (user.turnos) {
          setTurnoInfo({
            descricao: user.turnos.descricao,
            inicio: user.turnos.hora_inicio,
            fim: user.turnos.hora_fim,
          });
        }
      }

      const filtros = {
        tenantId: tenantId as string, empresaId: empresaId || null, armazemId: null,
        dataInicio: inicio, dataFim: fim, usuarioId, turnoId: null,
      };
      const [data, op, tp] = await Promise.all([
        tenantId ? fetchExecucoesOperador(tenantId, usuarioId, inicio, fim) : Promise.resolve({ linhas: [], fuso: null }),
        tenantId ? fetchLmsMetricas<LmsLinha>(filtros, "OPERADOR") : Promise.resolve({ linhas: [], total: null }),
        tenantId ? fetchLmsMetricas<LmsTipoLinha>(filtros, "TIPO") : Promise.resolve({ linhas: [], total: null }),
      ]);
      setTimeline(data.linhas);
      if (tenantId) fetchCapturaPeriodo(tenantId, inicio, fim, [usuarioId]).then(setCaptura).catch(() => setCaptura(null));
      setResumo(op.linhas.find((l) => l.usuario_id === usuarioId) ?? null);
      setTipos(tp.linhas);
      setGeneratedAt(nowDisplay());
    } catch (err: any) {
      toast.error((() => { const p = parseError(err, "produtividade-operador-page"); return (!p.errorCode && p.title === "Ocorreu um erro inesperado.") ? "Erro ao carregar dados." : p.title; })());
    } finally {
      setLoading(false);
    }
  };

  // Calculate summary
  // Fase 10.15: a lista já vem só com execuções concluídas que entram na conta
  const concluidas = timeline;
  const somaEfetiva = timeline.reduce((a, t) => a + t.duracao_efetiva_seg, 0);
  const dominante = tipoDominante(tipos);

  // Tempo médio por tipo: tempo direto consolidado ÷ tarefas (mesma regra da fonte única)
  const corPorCodigo = new Map(concluidas.map((t) => [t.tipo_tarefa_codigo, t.cor_interface ?? null]));
  const porTipoData = tipos.filter((t) => t.tarefas > 0).map((t) => ({
    codigo: t.codigo, desc: t.descricao, corInterface: corPorCodigo.get(t.codigo) ?? null,
    tempo: t.tempo_direto, count: t.tarefas, qtd: t.quantidade,
    tempoMedio: t.tarefas > 0 ? Math.round(t.tempo_direto / t.tarefas) : 0,
  }));

  // No celular, com mais de 4 tipos os códigos não cabem lado a lado: giram no eixo
  const girarRotulos = isMobile && porTipoData.length > 4;

  // Gantt timeline bars
  // Barras na hora local do armazém (não do navegador), com a duração que entra na conta
  const ganttData = concluidas
    .filter((t) => t.duracao_bruta_seg > 0)
    .map((t) => ({
      ...t,
      startMinutes: minutosDoDiaLocal(t.inicio_local),
      endMinutes: minutosDoDiaLocal(t.fim_local),
      durationMinutes: t.duracao_bruta_seg / 60,
      color: getTaskColor(t.cor_interface, t.tipo_tarefa_codigo),
      label: `${t.tipo_tarefa_descricao} (${formatSegundos(t.duracao_efetiva_seg)})`,
    }));

  // Turno range
  const turnoStartMin = turnoInfo ? parseTime(turnoInfo.inicio) : 6 * 60;
  const turnoEndMin = turnoInfo ? parseTime(turnoInfo.fim) : 22 * 60;
  const turnoRange = turnoEndMin > turnoStartMin ? turnoEndMin - turnoStartMin : (24 * 60 - turnoStartMin + turnoEndMin);

  const exportColumns: ExportColumn[] = [
    { key: "tipo_tarefa_descricao", label: "Tipo" },
    { key: "quantidade", label: "Qtd Exec.", align: "right" },
    { key: "duracao_efetiva_seg", label: "Tempo na conta", align: "right", format: (r) => `${formatSegundos(r.duracao_efetiva_seg)}${r.esquecida ? " (esquecida aberta: foi para indireto)" : ""}` },
    { key: "tempo_padrao_seg", label: "Tempo padrão", align: "right", format: (r) => formatSegundos(r.tempo_padrao_seg) },
    { key: "inicio_real", label: "Início", format: (r) => `${formatarLocalCurto(r.inicio_local)}${r.inicio_real ? "" : " (estimado)"}` },
    { key: "fim_local", label: "Conclusão", format: (r) => formatarLocalCurto(r.fim_local) },
  ];
  const exportFilters: Record<string, string> = {
    Operador: operadorNome || "—",
    Período: `${inicio} a ${fim}`,
    ...(turnoInfo ? { Turno: `${turnoInfo.descricao} (${turnoInfo.inicio}–${turnoInfo.fim})` } : {}),
  };
  const canExport = !loading && timeline.length > 0;
  const handleExcel = () => exportToExcel("produtividade_operador", exportColumns, timeline);
  const handlePdf = () =>
    exportToPdf("produtividade_operador", exportColumns, timeline, {
      title: `Produtividade — ${operadorNome || "Operador"}`,
      generatedAt, usuario: usuarioNome || "—",
      total: timeline.length, filters: exportFilters,
    });
  const handlePrint = () => window.print();


  return (
    <div className="space-y-6">
      <div className="space-y-2">
        <Button variant="ghost" size="sm" className="-ml-2 text-muted-foreground" onClick={() => onNavigate("/relatorios/produtividade")}>
          <ArrowLeft aria-hidden="true" />Voltar para produtividade
        </Button>
        <ReportHeader
          title={operadorNome || "Operador"}
          subtitle={`Timeline de produtividade · ${inicio} a ${fim}`}
          generatedAt={generatedAt || "—"}
          total={!loading ? timeline.length : undefined}
          onExportExcel={canExport ? handleExcel : undefined}
          onExportPdf={canExport ? handlePdf : undefined}
          onPrint={canExport ? handlePrint : undefined}
          exportDisabled={!canExport}
        />
      </div>

      {textoSemCaptura(captura) && !loading && (
        <div className="flex items-start gap-2 rounded-md border border-warning/25 bg-warning/10 px-3 py-2 text-body-sm text-foreground" role="status">
          <Info className="mt-0.5 h-4 w-4 shrink-0 text-warning" aria-hidden="true" />
          <div><b className="font-medium">Período sem captura de tempo.</b> {textoSemCaptura(captura)}</div>
        </div>
      )}

      {/* KPIs (fonte única) */}
      <div className="grid grid-cols-2 md:grid-cols-3 lg:grid-cols-6 gap-3">
        <KpiCard loading={loading} label="Tarefas concluídas" value={String(resumo?.tarefas ?? 0)} />
        <KpiCard loading={loading} label="Tempo direto" help={<TermoAjuda termo="tempo_direto" />} value={formatarTempo(resumo?.tempo_direto)}
          context={resumo ? `de ${formatarTempo(resumo.tempo_disponivel)} disponível` : undefined} />
        <KpiCard loading={loading} label="Utilização" help={<TermoAjuda termo="utilizacao" />} value={formatarPct(resumo?.utilizacao_pct)} />
        <KpiCard loading={loading} label="Performance" help={<TermoAjuda termo="performance" />} value={formatarPct(resumo?.performance_pct)} />
        <KpiCard loading={loading} label="Eficiência" help={<TermoAjuda termo="eficiencia" />} value={formatarPct(resumo?.eficiencia_pct)}
          context={resumo?.origem === "ESTIMADO" ? "estimado" : resumo ? "real" : undefined} />
        <KpiCard loading={loading} label={dominante ? `UPH · ${dominante.codigo}` : "UPH"}
          value={dominante?.uph != null ? dominante.uph.toFixed(1).replace(".", ",") : "—"}
          context={dominante ? "un/h direta" : undefined} />
      </div>

      {/* Fase 10: score global das metas, com o detalhe por meta */}
      <ScoreOperadorCard tenantId={tenantId} usuarioId={usuarioId} dataIni={inicio} dataFim={fim} />

      {/* Gantt Timeline */}
      {!loading && ganttData.length > 0 && (
        <SectionCard title="Timeline da jornada"
          description={turnoInfo ? `${turnoInfo.descricao} (${turnoInfo.inicio} – ${turnoInfo.fim})` : undefined}>
          <div className="relative h-16 bg-muted/30 rounded-lg overflow-hidden border border-border">
            {/* Time labels */}
            <div className="absolute top-0 left-0 right-0 flex justify-between px-1 text-caption text-muted-foreground tabular-nums">
              <span>{formatMinutes(turnoStartMin)}</span>
              <span>{formatMinutes(turnoStartMin + Math.floor(turnoRange / 4))}</span>
              <span>{formatMinutes(turnoStartMin + Math.floor(turnoRange / 2))}</span>
              <span>{formatMinutes(turnoStartMin + Math.floor((turnoRange * 3) / 4))}</span>
              <span>{formatMinutes(turnoEndMin)}</span>
            </div>
            {/* Bars */}
            <div className="absolute top-5 bottom-1 left-0 right-0">
              {ganttData.map((bar, idx) => {
                let offsetMin = bar.startMinutes - turnoStartMin;
                if (offsetMin < 0) offsetMin += 24 * 60;
                const leftPct = (offsetMin / turnoRange) * 100;
                const widthPct = Math.max((bar.durationMinutes / turnoRange) * 100, 0.5);
                return (
                  <div
                    key={idx}
                    className="absolute h-full rounded-sm opacity-80 hover:opacity-100 transition-opacity cursor-default"
                    style={{
                      left: `${Math.min(leftPct, 100)}%`,
                      width: `${Math.min(widthPct, 100 - leftPct)}%`,
                      backgroundColor: bar.color,
                    }}
                    title={bar.label}
                  />
                );
              })}
            </div>
          </div>
          {/* Legend */}
          <div className="flex flex-wrap gap-3 mt-3">
            {Array.from(new Map(ganttData.map((g) => [g.tipo_tarefa_codigo, g])).entries()).map(([code, sample]) => (
              <div key={code} className="flex items-center gap-1.5">
                <div aria-hidden="true" className="w-3 h-3 rounded-sm" style={{ backgroundColor: getTaskColor(sample.cor_interface, code) }} />
                <span className="text-caption text-muted-foreground">{code}</span>
              </div>
            ))}
          </div>
        </SectionCard>
      )}

      {/* Per tipo chart */}
      {!loading && porTipoData.length > 0 && (
        <SectionCard title="Tempo médio por tipo de tarefa">
          <ResponsiveContainer width="100%" height={250}>
            <BarChart data={porTipoData} margin={{ top: 4, right: 4, left: isMobile ? -16 : 0, bottom: 4 }}>
              <CartesianGrid {...chartGrid} />
              <XAxis dataKey="codigo" {...chartAxis} interval={0} angle={girarRotulos ? -35 : 0} textAnchor={girarRotulos ? "end" : "middle"} height={girarRotulos ? 64 : 30} />
              <YAxis {...chartAxis} />
              <Tooltip
                {...chartTooltip}
                formatter={(value: number, name: string) => [
                  name === "count" ? value : `${Math.round(value)} s`,
                  name === "count" ? "Tarefas" : "Tempo médio",
                ]}
              />
              <Bar dataKey="tempoMedio" name="Tempo médio (s)" radius={[4, 4, 0, 0]}>
                {porTipoData.map((entry, i) => (
                  <Cell key={i} fill={getTaskColor(entry.corInterface, entry.codigo)} />
                ))}
              </Bar>
            </BarChart>
          </ResponsiveContainer>
        </SectionCard>
      )}

      {/* Detail table */}
      <SectionCard flush title={`Execuções detalhadas (${timeline.length})`}
        description={
          <>
            "Tempo na conta" é o tempo direto de cada execução: sem pausas e sem contar duas vezes o tempo em que
            duas tarefas correram juntas. A soma ({formatSegundos(somaEfetiva)}) é o Tempo direto do cartão.
            Tarefa "esquecida aberta" fica com 0 aqui: o tempo dela foi para o indireto.
            Horários na hora local do armazém.
          </>
        }>
        {loading ? (
          <div className="space-y-2 p-4" aria-busy="true" aria-label="Carregando execuções">
            {Array.from({ length: 5 }).map((_, i) => <Skeleton key={i} className={isMobile ? "h-28 w-full" : "h-9 w-full"} />)}
          </div>
        ) : timeline.length === 0 ? (
          <EmptyState title="Nenhuma execução neste período" description="As execuções aparecem quando o operador conclui tarefas no coletor." />
        ) : isMobile ? (
          <div className="max-h-[calc(100dvh-7rem)] space-y-2 overflow-y-auto overscroll-contain p-3" data-testid="execucoes-cartoes">
            {timeline.map((t) => (
              <article key={t.execucao_id} className="rounded-lg border border-border bg-card p-3 space-y-2"
                aria-label={`${t.tipo_tarefa_descricao}, concluída ${formatarLocalCurto(t.fim_local)}`}>
                <div className="flex items-center justify-between gap-2">
                  <div className="flex min-w-0 items-center gap-2">
                    <span aria-hidden="true" className="h-2 w-2 shrink-0 rounded-full" style={{ backgroundColor: getTaskColor(t.cor_interface, t.tipo_tarefa_codigo) }} />
                    <span className="truncate text-body-sm font-medium text-foreground">{t.tipo_tarefa_descricao}</span>
                  </div>
                  {t.esquecida && <PillEsquecida t={t} />}
                </div>
                <dl className="grid grid-cols-3 gap-2">
                  <Metrica label="Qtd exec." valor={t.quantidade} />
                  <Metrica label="Tempo na conta" valor={formatSegundos(t.duracao_efetiva_seg)} title={detalheTempo(t)} />
                  <Metrica label="Tempo padrão" valor={formatSegundos(t.tempo_padrao_seg)} />
                </dl>
                <RodapeCartao partes={[
                  `${formatarLocalCurto(t.inicio_local)}${t.inicio_real ? "" : " (início estimado)"} → ${formatarLocalCurto(t.fim_local)}`,
                  t.tipo_tarefa_categoria || null,
                ]} />
              </article>
            ))}
          </div>
        ) : (
          <div className="overflow-x-auto max-h-[400px] overflow-y-auto">
            <table className="w-full text-body-sm">
              <thead className="sticky top-0 bg-card z-10">
                <tr className="border-b border-border bg-muted/30 text-caption">
                  <th className="text-left px-3 py-2 font-medium text-muted-foreground">Tipo</th>
                  <th className="text-left px-3 py-2 font-medium text-muted-foreground">Categoria</th>
                  <th className="text-right px-3 py-2 font-medium text-muted-foreground">Qtd exec.</th>
                  <th className="text-right px-3 py-2 font-medium text-muted-foreground">Tempo na conta</th>
                  <th className="text-right px-3 py-2 font-medium text-muted-foreground" title={definicaoTermo("tempo_padrao")}>Tempo padrão</th>
                  <th className="text-left px-3 py-2 font-medium text-muted-foreground">Início</th>
                  <th className="text-left px-3 py-2 font-medium text-muted-foreground">Conclusão</th>
                </tr>
              </thead>
              <tbody>
                {timeline.map((t) => (
                  <tr key={t.execucao_id} className="border-b border-border hover:bg-muted/50">
                    <td className="px-3 py-2">
                      <div className="flex items-center gap-2">
                        <div aria-hidden="true" className="w-2 h-2 rounded-full" style={{ backgroundColor: getTaskColor(t.cor_interface, t.tipo_tarefa_codigo) }} />
                        <span className="text-foreground">{t.tipo_tarefa_descricao}</span>
                      </div>
                    </td>
                    <td className="px-3 py-2 text-caption text-muted-foreground">{t.tipo_tarefa_categoria || "—"}</td>
                    <td className="px-3 py-2 text-right text-foreground tabular-nums">{t.quantidade}</td>
                    <td className="px-3 py-2 text-right text-foreground tabular-nums" title={detalheTempo(t)}>
                      {formatSegundos(t.duracao_efetiva_seg)}
                      {t.esquecida && <span className="ml-1.5"><PillEsquecida t={t} /></span>}
                    </td>
                    <td className="px-3 py-2 text-right text-muted-foreground tabular-nums">{formatSegundos(t.tempo_padrao_seg)}</td>
                    <td className="px-3 py-2 text-muted-foreground text-caption tabular-nums">
                      {formatarLocalCurto(t.inicio_local)}
                      {!t.inicio_real && <span className="ml-1" title="Sem leitura de início: estimado pelo fim da tarefa anterior">(estimado)</span>}
                    </td>
                    <td className="px-3 py-2 text-muted-foreground text-caption tabular-nums">
                      {formatarLocalCurto(t.fim_local)}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </SectionCard>
    </div>
  );
}

function detalheTempo(t: ExecucaoOperador): string | undefined {
  return [t.pausa_seg > 0 ? `pausa ${formatSegundos(t.pausa_seg)}` : "",
    t.sobreposicao_seg > 0 ? `${formatSegundos(t.sobreposicao_seg)} junto com outra tarefa` : ""].filter(Boolean).join(" · ") || undefined;
}

function PillEsquecida({ t }: { t: ExecucaoOperador }) {
  return (
    <StatusPill tone="warning" dot={false} title={`${definicaoTermo("indireto_esquecida")} Ficou aberta ${formatSegundos(t.duracao_bruta_seg)}.`}>
      Esquecida aberta
    </StatusPill>
  );
}

function parseTime(timeStr: string): number {
  const [h, m] = (timeStr || "08:00").split(":").map(Number);
  return h * 60 + (m || 0);
}

function formatMinutes(min: number): string {
  const h = Math.floor((min % (24 * 60)) / 60);
  const m = min % 60;
  return `${h.toString().padStart(2, "0")}:${m.toString().padStart(2, "0")}`;
}
