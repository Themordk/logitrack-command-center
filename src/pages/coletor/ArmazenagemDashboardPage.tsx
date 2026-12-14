import { useCallback, useEffect } from "react";
import { ColetorLayout } from "@/components/coletor/ColetorLayout";
import { RefreshListButton } from "@/components/coletor/RefreshListButton";
import { useOfflineCache } from "@/hooks/useOfflineCache";
import { ChevronRight } from "lucide-react";
import { StatusPill } from "@/components/ds";
import { Skeleton } from "@/components/ui/skeleton";
import { textoPendenciasArmazenagem } from "@/modules/armazenagem/armazenagemMovimento";
import { buscarDashboardCancelamento, chamarRpcArmazenagem } from "@/lib/armazenagemService";
import { definirOrigemArmazenagem, formatarHorasParado } from "@/lib/armazenagemOrigem";
import { useOcorrenciaColetorContext } from "@/contexts/OcorrenciaColetorContext";

interface Props { onNavigate: (path: string) => void; }

interface DashData {
  documentos_pendentes: number;
  produtos_pendentes: number;
  total_a_armazenar: number;
  total_armazenado: number;
  percentual_concluido: number;
  hus_pendentes?: number | null;
  itens_soltos?: number | null;
}

export function ArmazenagemDashboardPage({ onNavigate }: Props) {
  const { setFabVisivel, setContexto } = useOcorrenciaColetorContext();
  useEffect(() => {
    setFabVisivel(true);
    setContexto({ etapa: "ARMAZENAGEM" });
    return () => setFabVisivel(false);
  }, [setFabVisivel, setContexto]);
  const tenantId = localStorage.getItem("core_tenant_id");
  const empresaId = localStorage.getItem("core_empresa_id");

  const fetchDashboard = useCallback(async (): Promise<DashData> => {
    if (!tenantId || !empresaId) {
      return { documentos_pendentes: 0, produtos_pendentes: 0, total_a_armazenar: 0, total_armazenado: 0, percentual_concluido: 0 };
    }
    const result = await chamarRpcArmazenagem<DashData[] | null>("rpc_coletor_armazenagem_dashboard", {
      p_tenant_id: tenantId,
      p_empresa_id: empresaId,
    });
    if (result && result.length > 0) return result[0];
    return { documentos_pendentes: 0, produtos_pendentes: 0, total_a_armazenar: 0, total_armazenado: 0, percentual_concluido: 0 };
  }, [tenantId, empresaId]);

  const { data, loading, isFromCache, refetch } = useOfflineCache<DashData>(
    `armazenagem_dashboard_v2_${empresaId}`,
    fetchDashboard,
    15,
  );

  const armazemId = localStorage.getItem("core_armazem_id");
  const carregarCancelamentos = useCallback(async () => {
    if (!tenantId || !empresaId) throw new Error("Selecione uma empresa.");
    return buscarDashboardCancelamento(tenantId, empresaId, armazemId);
  }, [tenantId, empresaId, armazemId]);
  const cancelamentos = useOfflineCache(`armz_canc_dashboard_${empresaId}`, carregarCancelamentos, 15);
  const atualizar = async () => { await Promise.all([refetch(), cancelamentos.refetch()]); };
  const movimentos = Number(data?.documentos_pendentes ?? 0);
  const pendenciasEntrada = textoPendenciasArmazenagem(data?.hus_pendentes, data?.itens_soltos);
  const canc = cancelamentos.data;
  const cancHabilitado = !!canc?.habilitado;
  const vencidos = Number(canc?.vencidos ?? 0);
  return (
    <ColetorLayout title="Armazenagem" onNavigate={onNavigate} showBack backPath="/coletor/home">
      <div className="flex items-center justify-between gap-2">
        {(isFromCache || cancelamentos.isFromCache) ? <StatusPill tone="warning">Salvo no aparelho</StatusPill> : <span />}
        <RefreshListButton onRefresh={atualizar} />
      </div>
      <div className="flex min-h-0 flex-1 flex-col gap-3 overflow-y-auto">
        <button
          type="button"
          onClick={() => { definirOrigemArmazenagem("ENTRADA"); onNavigate("/coletor/armazenagem/movimentos"); }}
          className="flex w-full items-center gap-3 rounded-lg border border-border bg-card p-4 text-left transition-colors active:bg-muted focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
        >
          <span className="flex min-w-0 flex-1 flex-col gap-1">
            <span className="text-heading-sm text-foreground">Entradas</span>
            {loading ? <Skeleton className="h-5 w-40" /> : <>
              <span className="text-body text-foreground tabular-nums">
                {movimentos.toLocaleString("pt-BR")} {movimentos === 1 ? "movimento liberado" : "movimentos liberados"}
              </span>
              {pendenciasEntrada && <span className="text-body text-muted-foreground tabular-nums">{pendenciasEntrada}</span>}
            </>}
          </span>
          <ChevronRight className="h-5 w-5 shrink-0 text-muted-foreground" aria-hidden />
        </button>

        <button
          type="button"
          disabled={!cancHabilitado || cancelamentos.loading}
          onClick={() => { definirOrigemArmazenagem("CANCELAMENTO"); onNavigate("/coletor/armazenagem/cancelamentos/itens"); }}
          className="flex w-full items-center gap-3 rounded-lg border border-border bg-card p-4 text-left transition-colors enabled:active:bg-muted focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring disabled:cursor-not-allowed disabled:opacity-60"
        >
          <span className="flex min-w-0 flex-1 flex-col gap-1">
            <span className="text-heading-sm text-foreground">Cancelamentos</span>
            {cancelamentos.loading ? <Skeleton className="h-5 w-40" /> : cancelamentos.error ? (
              <span className="text-body text-danger">Não foi possível carregar. Toque em atualizar.</span>
            ) : canc?.habilitado === false ? (
              <span className="text-body text-muted-foreground">Fluxo desativado. Ative em Parâmetros &gt; Armazém.</span>
            ) : <>
              <span className="text-body text-foreground tabular-nums">
                {Number(canc?.tarefas_pendentes ?? 0).toLocaleString("pt-BR")} {Number(canc?.tarefas_pendentes ?? 0) === 1 ? "item" : "itens"} no endereço{" "}
                <span className="font-mono">{canc?.endereco || "sem endereço configurado"}</span>
              </span>
              {vencidos > 0 && (
                <span className="flex flex-wrap items-center gap-2">
                  <StatusPill tone="danger">{vencidos.toLocaleString("pt-BR")} {vencidos === 1 ? "vencido" : "vencidos"}</StatusPill>
                  <span className="text-body text-muted-foreground">Mais antigo: {formatarHorasParado(Number(canc?.mais_antigo_horas ?? 0))}</span>
                </span>
              )}
            </>}
          </span>
          {cancHabilitado && <ChevronRight className="h-5 w-5 shrink-0 text-muted-foreground" aria-hidden />}
        </button>
      </div>
    </ColetorLayout>
  );
}
