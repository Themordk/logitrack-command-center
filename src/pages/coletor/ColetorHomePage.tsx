import { useEffect, useState } from "react";
import { supabase } from "@/integrations/supabase/client";
import { ColetorLayout } from "@/components/coletor/ColetorLayout";
import { usePermissions } from "@/contexts/PermissionsContext";
import { Package, ArrowDownToLine, ArrowUpFromLine, Repeat, ClipboardCheck, BarChart3, Search, Settings, Loader2, Cloud, Truck, Coffee, MapPinned } from "lucide-react";
import { toast } from "sonner";
import { AtividadeEmAndamentoBanner } from "@/pages/coletor/atividades/AtividadeEmAndamentoBanner";
import { encerrarIndireto, obterEstadoIndireto, type ApontamentoAberto } from "@/pages/coletor/atividades/atividadesIndiretas.service";
import { useOffline } from "@/contexts/OfflineContext";
import { useOcorrenciaColetorContext } from "@/contexts/OcorrenciaColetorContext";


interface Props { onNavigate: (path: string) => void; }

interface ModuleCard {
  label: string;
  icon: React.ReactNode;
  path: string;
  color: string;
  badgeKey?: string;
  permModulo?: string;
  /** Outros módulos que também abrem o cartão (ex.: só o abastecimento dentro de Movimentos). */
  permAlternativos?: string[];
}

const modules: ModuleCard[] = [
  { label: "Recebimento", icon: <ArrowDownToLine size={32} />, path: "/coletor/recebimento", color: "hsl(217,91%,50%)", permModulo: "coletor.recebimento", badgeKey: "recebimento" },
  { label: "Armazenagem", icon: <Package size={32} />, path: "/coletor/armazenagem", color: "hsl(142,76%,36%)", permModulo: "coletor.armazenagem", badgeKey: "armazenagem" },
  { label: "Movimentos", icon: <Repeat size={32} />, path: "/coletor/movimentos", color: "hsl(45,93%,47%)", permModulo: "coletor.movimentos", permAlternativos: ["coletor.abastecimento", "coletor.movimentos.pulmao"], badgeKey: "movimentos" },
  { label: "Separação", icon: <ArrowUpFromLine size={32} />, path: "/coletor/separacao/iniciar", color: "hsl(280,70%,55%)", permModulo: "coletor.separacao", badgeKey: "separacao" },
  { label: "Conferência", icon: <ClipboardCheck size={32} />, path: "/coletor/conferencia/iniciar", color: "hsl(200,80%,50%)", permModulo: "coletor.conferencia", badgeKey: "conferencia" },
  { label: "Embarque", icon: <Truck size={32} />, path: "/coletor/embarque", color: "hsl(25,95%,53%)", permModulo: "coletor.embarque", badgeKey: "embarque" },
  { label: "Entregas", icon: <MapPinned size={32} />, path: "/coletor/entregas", color: "hsl(173,80%,36%)", permModulo: "coletor.entregas", badgeKey: "entregas" },
  { label: "Inventário", icon: <BarChart3 size={32} />, path: "/coletor/inventario", color: "hsl(0,84%,60%)", permModulo: "coletor.inventario", badgeKey: "inventario" },
];

export function ColetorHomePage({ onNavigate }: Props) {
  const { setFabVisivel, clearContexto } = useOcorrenciaColetorContext();
  useEffect(() => {
    setFabVisivel(true);
    clearContexto();
    return () => setFabVisivel(false);
  }, [setFabVisivel, clearContexto]);
  const [pendingCounts, setPendingCounts] = useState<Record<string, number>>({});
  const { can, loading: permLoading } = usePermissions();
  const { pendingCount } = useOffline();

  const userName = localStorage.getItem("core_usuario_nome") || "Operador";
  const tenantId = localStorage.getItem("core_tenant_id");
  const empresaId = localStorage.getItem("core_empresa_id");
  const armazemId = localStorage.getItem("core_armazem_id");

  // Módulo LMS (Fase 6): a tela de metas do coletor depende de coletor.lms.metas
  const podeVerMetas = can("coletor.lms.metas", "READ");
  // Fase 8: atividade indireta / parada apontada no coletor
  const podeApontar = can("coletor.lms.atividades", "READ");
  const [aberto, setAberto] = useState<{ ap: ApontamentoAberto; recebidoEm: number } | null>(null);
  const [encerrando, setEncerrando] = useState(false);

  useEffect(() => {
    if (!podeApontar || !tenantId) { setAberto(null); return; }
    let cancelado = false;
    const buscar = () => obterEstadoIndireto(tenantId)
      .then((e) => { if (!cancelado) setAberto(e.aberto ? { ap: e.aberto, recebidoEm: Date.now() } : null); })
      .catch(() => { /* sem bloqueio: a home continua funcionando */ });
    buscar();
    const onVisibility = () => { if (document.visibilityState === "visible") buscar(); };
    document.addEventListener("visibilitychange", onVisibility);
    return () => { cancelado = true; document.removeEventListener("visibilitychange", onVisibility); };
  }, [podeApontar, tenantId]);

  async function encerrarAtividade() {
    if (!tenantId) return;
    setEncerrando(true);
    try {
      const r = await encerrarIndireto(tenantId);
      toast.success(r.mensagem);
      setAberto(null);
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "Não foi possível encerrar.");
    } finally {
      setEncerrando(false);
    }
  }

  // Filter modules by permission
  const allowedModules = modules.filter(
    (m) => !m.permModulo || [m.permModulo, ...(m.permAlternativos ?? [])].some((p) => can(p, "READ") || can(p, "EXECUTE"))
  );

  useEffect(() => {
    if (!tenantId || !empresaId) return;
    let cancelled = false;

    const fetchBadges = async () => {
      const { data, error } = await (supabase as any).rpc("fn_coletor_menu_badges", {
        p_tenant_id: tenantId,
        p_empresa_id: empresaId,
        p_armazem_id: armazemId || null,
      });
      if (!cancelled && data && !error) {
        setPendingCounts(data as Record<string, number>);
      }
    };

    fetchBadges();
    const interval = setInterval(fetchBadges, 30000);
    const onVisibility = () => {
      if (document.visibilityState === "visible") fetchBadges();
    };
    document.addEventListener("visibilitychange", onVisibility);

    return () => {
      cancelled = true;
      clearInterval(interval);
      document.removeEventListener("visibilitychange", onVisibility);
    };
  }, [tenantId, empresaId, armazemId]);

  return (
    <ColetorLayout title="CORE Coletor" onNavigate={onNavigate} showLogout>
      <div className="shrink-0 mb-1">
        <span className="text-base text-[hsl(213,31%,55%)]">Olá, </span>
        <span className="text-base font-bold text-white">{userName}</span>
        {pendingCount > 0 && (
          <button
            onClick={() => onNavigate("/coletor/offline-status")}
            className="mt-1 flex items-center gap-1.5 text-yellow-400"
          >
            <Cloud size={14} />
            <span className="text-xs font-semibold">
              {pendingCount} {pendingCount === 1 ? "ação aguardando" : "ações aguardando"} sincronização
            </span>
          </button>
        )}
      </div>

      {aberto && (
        <div className="shrink-0 mb-2">
          <AtividadeEmAndamentoBanner aberto={aberto.ap} recebidoEm={aberto.recebidoEm} encerrando={encerrando}
            onEncerrar={encerrarAtividade} onAbrir={() => onNavigate("/coletor/atividades")} />
        </div>
      )}

      {permLoading ? (
        <div className="flex-1 min-h-0 flex items-center justify-center">
          <Loader2 size={32} className="animate-spin text-[hsl(217,91%,60%)]" />
        </div>
      ) : (
      <div className="flex-1 min-h-0 overflow-y-auto -mx-1 px-1">
        <div className="grid grid-cols-2 gap-2">
          {allowedModules.map((m) => {
            const count = m.badgeKey ? pendingCounts[m.badgeKey] : 0;
            const isActive = m.path !== "/coletor/home";
            return (
              <button
                key={m.label}
                onClick={() => onNavigate(m.path)}
                disabled={!isActive}
                className={`relative flex flex-col items-center justify-center gap-2 p-3 rounded-2xl border transition-all active:scale-[0.97] ${
                  isActive
                    ? "bg-[hsl(222,40%,12%)] border-[hsl(222,35%,22%)] active:bg-[hsl(222,35%,16%)]"
                    : "bg-[hsl(222,40%,10%)] border-[hsl(222,35%,16%)] opacity-50"
                }`}
              >
                <div style={{ color: m.color }}>{m.icon}</div>
                <span className="text-sm font-semibold text-white">{m.label}</span>
                {count != null && count > 0 && (
                  <span className="absolute top-2 right-2 min-w-[24px] h-6 px-1.5 rounded-full bg-[#E02424] text-white text-xs font-bold flex items-center justify-center">
                    {count > 99 ? "99+" : count}
                  </span>
                )}
                {!isActive && <span className="text-[10px] text-[hsl(213,31%,45%)]">Em breve</span>}
              </button>
            );
          })}
        </div>
      </div>
      )}

      {/* Footer Navigation – fixo */}
      <div className="shrink-0 pt-2 border-t border-[hsl(222,35%,18%)]">
        <div className="flex justify-around items-center">
          <button
            onClick={() => onNavigate("/coletor/consulta")}
            className="flex flex-col items-center gap-1 p-2 rounded-xl active:bg-[hsl(222,35%,16%)] transition-all"
          >
            <Search size={22} className="text-[hsl(217,91%,60%)]" />
            <span className="text-[10px] text-[hsl(213,31%,75%)] font-semibold">Consultas</span>
          </button>
          {podeVerMetas && <button
            onClick={() => onNavigate("/coletor/metas")}
            className="flex flex-col items-center gap-1 p-2 rounded-xl active:bg-[hsl(222,35%,16%)] transition-all"
          >
            <BarChart3 size={22} className="text-[hsl(280,70%,55%)]" />
            <span className="text-[10px] text-[hsl(213,31%,75%)] font-semibold">Metas</span>
          </button>}
          {podeApontar && <button
            onClick={() => onNavigate("/coletor/atividades")}
            className="flex flex-col items-center gap-1 p-2 rounded-xl active:bg-[hsl(222,35%,16%)] transition-all"
          >
            <Coffee size={22} className="text-[hsl(187,85%,53%)]" />
            <span className="text-[10px] text-[hsl(213,31%,75%)] font-semibold">Sem tarefa</span>
          </button>}
          <button
            onClick={() => onNavigate("/coletor/configuracoes")}
            className="flex flex-col items-center gap-1 p-2 rounded-xl active:bg-[hsl(222,35%,16%)] transition-all"
          >
            <Settings size={22} className="text-[hsl(213,31%,55%)]" />
            <span className="text-[10px] text-[hsl(213,31%,75%)] font-semibold">Config</span>
          </button>
        </div>
      </div>
    </ColetorLayout>
  );
}
