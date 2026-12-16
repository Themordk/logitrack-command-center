import { useEffect, useRef } from "react";
import { supabase } from "@/integrations/supabase/client";
import { useOffline } from "@/contexts/OfflineContext";
import { OfflineBanner } from "@/components/coletor/OfflineBanner";
import { OcorrenciaFAB } from "@/components/ocorrencia/OcorrenciaFAB";
import { OcorrenciaColetorProvider } from "@/contexts/OcorrenciaColetorContext";
import { EntregaPendenteFaixa } from "@/components/coletor/EntregaPendenteFaixa";

import { Wifi, WifiOff, LogOut, RefreshCw } from "lucide-react";
import { CHAVE_SESSAO, encerrarSessaoColetor, manterSessaoColetor } from "@/lib/sessaoColetor";


interface ColetorLayoutProps {
  children: React.ReactNode;
  title?: string;
  titleBadge?: React.ReactNode;
  onNavigate: (path: string) => void;
  showBack?: boolean;
  backPath?: string;
  /** Voltar dentro do próprio fluxo (etapa anterior) em vez de ir para backPath. */
  onBack?: () => void;
  showLogout?: boolean;
}

export function ColetorLayout({ children, title = "CORE Coletor", titleBadge, onNavigate, showBack, backPath, onBack, showLogout }: ColetorLayoutProps) {
  const { isOnline: online, isSyncing } = useOffline();
  const sessionIdRef = useRef<string | null>(localStorage.getItem("coletor_session_id"));
  const onlineRef = useRef(online);
  onlineRef.current = online;

  // Sessão do LMS: sinal ao abrir a tela e a cada 30 s (pausa quando offline). Sem sessão válida
  // neste navegador (ou apagada no servidor), abre uma nova — Fase 10.25.
  useEffect(() => {
    let ativo = true;
    const manter = async () => {
      if (!onlineRef.current) return;
      const atual = localStorage.getItem(CHAVE_SESSAO) ?? sessionIdRef.current;
      const id = await manterSessaoColetor(atual, localStorage.getItem("core_tenant_id"), localStorage.getItem("core_usuario_id"));
      if (ativo) sessionIdRef.current = id;
    };
    void manter();
    const iv = setInterval(() => { void manter(); }, 30000);
    return () => { ativo = false; clearInterval(iv); };
  }, []);


  const handleLogout = async () => {
    const sid = sessionIdRef.current;
    if (sid) await encerrarSessaoColetor(sid);
    await supabase.auth.signOut();
    localStorage.removeItem("core_tenant_id");
    localStorage.removeItem("core_empresa_id");
    localStorage.removeItem("core_armazem_id");
    localStorage.removeItem("core_usuario_id");
    localStorage.removeItem("core_usuario_nome");
    onNavigate("/coletor/login");
  };

  return (
    <OcorrenciaColetorProvider>
      {/* Altura visível real (dvh): no Android, 100vh inclui as barras do sistema e corta a base da tela */}
      <div className="h-[100vh] supports-[height:100dvh]:h-[100dvh] bg-[#0f1117] flex flex-col overflow-hidden">
        {/* Header – 56px fixed */}
        <header className="h-14 bg-[hsl(217,91%,40%)] flex items-center justify-between px-3 shrink-0 z-50">
          <div className="flex items-center gap-2">
            {showBack && (
              <button onClick={() => (onBack ? onBack() : onNavigate(backPath || "/coletor/home"))} className="text-white p-1.5">
                <svg width="24" height="24" fill="none" stroke="currentColor" strokeWidth="2.5" viewBox="0 0 24 24"><path d="M15 18l-6-6 6-6"/></svg>
              </button>
            )}
            <span className="text-white font-bold text-lg truncate">{title}</span>
            {titleBadge}
          </div>
          <div className="flex items-center gap-3">
            <div className="flex items-center gap-1">
              {isSyncing ? (
                <>
                  <RefreshCw size={18} className="text-blue-200 animate-spin" />
                  <span className="text-xs font-semibold text-blue-200">SYNC</span>
                </>
              ) : (
                <>
                  {online ? <Wifi size={18} className="text-green-300" /> : <WifiOff size={18} className="text-red-300" />}
                  <span className={`text-xs font-semibold ${online ? "text-green-300" : "text-red-300"}`}>
                    {online ? "ONLINE" : "OFFLINE"}
                  </span>
                </>
              )}
            </div>
            {showLogout && (
              <button onClick={handleLogout} className="text-white/80 hover:text-white p-1">
                <LogOut size={20} />
              </button>
            )}
          </div>
        </header>

        <OfflineBanner onNavigate={onNavigate} />
        <EntregaPendenteFaixa onNavigate={onNavigate} />


        {/* Body */}
        <main className="flex-1 flex flex-col p-3 gap-3 overflow-y-auto min-h-0">
          {children}
        </main>

        {/* FAB de Ocorrência — visibilidade controlada pelo context */}
        <OcorrenciaFAB />
      </div>
    </OcorrenciaColetorProvider>
  );
}