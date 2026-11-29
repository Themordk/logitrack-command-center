import { useCallback, useEffect, useState } from "react";
import { supabase } from "@/integrations/supabase/client";
import { ColetorLayout } from "@/components/coletor/ColetorLayout";
import { ActionButton } from "@/components/coletor/ActionButton";
import { Loader2, Database, UserRound } from "lucide-react";
import { toast } from "sonner";
import { useOfflineCache } from "@/hooks/useOfflineCache";
import { useOffline } from "@/contexts/OfflineContext";
import { useOfflineAction } from "@/hooks/useOfflineAction";
import { RefreshListButton } from "@/components/coletor/RefreshListButton";
import { useResultDialog } from "@/hooks/useResultDialog";
import { ResultDialog } from "@/components/feedback/ResultDialog";
import { CRITERIO_LABELS } from "@/modules/inventario/criterios";
import { buscarAtribuicoesInventario, type AtribuicaoInventario } from "@/lib/inventarioAtribuicoes";
import { useSairEtapaColetor } from "@/hooks/useSairEtapaColetor";
import type { ParamsSair, ResultadoSair } from "@/lib/sairEtapaService";
import {
  chaveCacheSituacao, guardarRodada, inventarioEnderecoService, type SituacaoInventario,
} from "@/modules/inventario/inventarioEndereco.service";


interface Props { onNavigate: (path: string) => void; }

interface InventarioResumo {
  id: string;
  numero_inventario: number;
  tipo_inventario: string;
  criterio_selecao?: string | null;
  origem: string;
  status: string;
}

export function InventarioListPage({ onNavigate }: Props) {
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [starting, setStarting] = useState(false);
  const result = useResultDialog({ coletorMode: true });
  const { isOnline, cacheData, getCachedData } = useOffline();
  const { execute: executeOffline } = useOfflineAction();


  const tenantId = localStorage.getItem("core_tenant_id");
  const empresaId = localStorage.getItem("core_empresa_id");
  const usuarioId = localStorage.getItem("core_usuario_id");

  const fetchInventarios = useCallback(async (): Promise<InventarioResumo[]> => {
    const { data, error } = await (supabase as any)
      .from("v_inventario_iniciar")
      .select("*");
    if (error) throw error;
    const inventarios: InventarioResumo[] = data || [];
    const rotativos = inventarios.filter(inv => inv.tipo_inventario === "ROTATIVO");
    if (rotativos.length && tenantId && empresaId) {
      const { data: criterios, error: erroCriterios } = await supabase.from("inventario")
        .select("id, criterio_selecao").eq("tenant_id", tenantId).eq("empresa_id", empresaId)
        .in("id", rotativos.map(inv => inv.id));
      if (erroCriterios) throw erroCriterios;
      const porId = new Map((criterios || []).map(inv => [inv.id, inv.criterio_selecao]));
      for (const inv of rotativos) inv.criterio_selecao = porId.get(inv.id) ?? null;
    }
    return inventarios;
  }, [tenantId, empresaId]);

  const { data, loading, isFromCache, error, refetch } = useOfflineCache<InventarioResumo[]>(
    `inventarios_criterios_v2_${empresaId}`,
    fetchInventarios,
    30,
  );
  const inventarios = data ?? [];

  useEffect(() => {
    if (error) result.showWarning("Não foi possível carregar os inventários.");
  }, [error]);

  const [atribuicoes, setAtribuicoes] = useState<Record<string, AtribuicaoInventario>>({});
  const carregarAtribuicoes = useCallback(async () => {
    const lista = data ?? [];
    if (!isOnline || !tenantId || !usuarioId || lista.length === 0) { setAtribuicoes({}); return; }
    try {
      setAtribuicoes(await buscarAtribuicoesInventario(tenantId, usuarioId, lista.map((i) => i.id)));
    } catch { setAtribuicoes({}); }
  }, [isOnline, tenantId, usuarioId, data]);
  useEffect(() => { void carregarAtribuicoes(); }, [carregarAtribuicoes]);

  const loadInventarios = async () => { await refetch(); await carregarAtribuicoes(); };

  const atribSel = selectedId ? atribuicoes[selectedId] : undefined;
  const paramsSair: ParamsSair | null = selectedId && tenantId && empresaId && usuarioId
    ? { tenantId, empresaId, usuarioId, contextoTipo: "INVENTARIO", contextoId: selectedId, etapa: null }
    : null;
  const sairEtapa = useSairEtapaColetor(paramsSair, {
    onSaiu: (r: ResultadoSair) => {
      if (sessionStorage.getItem("coletor_inventario_id") === selectedId) sessionStorage.removeItem("coletor_inventario_tarefas");
      result.showSuccess(r.mensagem || "Você saiu do inventário. As tarefas voltaram para a fila.");
      setSelectedId(null);
      void refetch();
      void carregarAtribuicoes();
    },
    onErro: (e) => result.showError(e, { context: "inventario-sair" }),
  });

  const [showContagemPopup, setShowContagemPopup] = useState(false);

  // Inventário geral por endereço: a situação vem do banco (rpc_coletor_inventario_enderecos_situacao);
  // sem sinal, vale o último retrato salvo. Os demais seguem a escolha da contagem.
  const abrirPorEndereco = async (inv: InventarioResumo): Promise<boolean> => {
    let sit: SituacaoInventario | null = null;
    if (isOnline) {
      try {
        const r = await inventarioEnderecoService.situacao(inv.id);
        if (r.sucesso && r.dados) {
          sit = r.dados;
          await cacheData(chaveCacheSituacao(inv.id), r.dados, 720).catch(() => {});
        }
      } catch { /* segue o fluxo antigo */ }
    } else {
      sit = await getCachedData<SituacaoInventario>(chaveCacheSituacao(inv.id)).catch(() => null);
    }
    if (sit?.modo !== "ENDERECO") return false;
    sessionStorage.setItem("coletor_inventario_id", inv.id);
    sessionStorage.setItem("coletor_inventario_numero", String(inv.numero_inventario));
    sessionStorage.setItem("coletor_inventario_modo", "ENDERECO");
    guardarRodada(sit.minha_rodada);
    onNavigate("/coletor/inventario/enderecos");
    return true;
  };

  const handleIniciarClick = async () => {
    if (!selectedId) return;
    const inv = inventarios.find((i) => i.id === selectedId);
    if (inv?.tipo_inventario === "GERAL") {
      setStarting(true);
      const foi = await abrirPorEndereco(inv);
      setStarting(false);
      if (foi) return;
    }
    setShowContagemPopup(true);
  };

  const navigateAfterStart = () => {
    const modo = sessionStorage.getItem("coletor_inventario_modo");
    if (modo === "CONTAGEM_LIVRE") {
      onNavigate("/coletor/inventario/livre/endereco");
    } else {
      onNavigate("/coletor/inventario/endereco");
    }
  };

  const handleSelectContagem = async (contagem: number) => {
    setShowContagemPopup(false);
    if (!selectedId || !tenantId || !empresaId || !usuarioId) return;
    const inv = inventarios.find(i => i.id === selectedId);
    if (!inv) return;

    setStarting(true);
    const cacheKey = `tarefas_inventario_${selectedId}_${contagem}`;
    try {
      let tarefas: any[] = [];

      if (!isOnline) {
        const cached = await getCachedData<any[]>(cacheKey);
        if (!cached || cached.length === 0) {
          result.showWarning("Sem conexão e sem tarefas em cache para este inventário.");
          return;
        }
        tarefas = cached;
      } else {
        const offlineResult = await executeOffline("fn_inventario_buscar_tarefas", {
          p_tenant_id: tenantId,
          p_empresa_id: empresaId,
          p_usuario_id: usuarioId,
          p_inventario_id: selectedId,
          p_contagem_inventario: contagem,
        });
        if (!offlineResult.success) throw offlineResult.data;

        const data = offlineResult.data;
        let rpcResult: any = data;
        if (typeof data === "string") {
          try { rpcResult = JSON.parse(data); } catch { /* keep */ }
        }

        if (rpcResult && typeof rpcResult === "object" && !Array.isArray(rpcResult) && rpcResult.sucesso === false) {
          result.showWarning(rpcResult.mensagem || "Erro ao buscar tarefas");
          return;
        }

        tarefas = Array.isArray(rpcResult) ? rpcResult : [];
        await cacheData(cacheKey, tarefas, 120).catch(() => {});
      }

      // Detectar modo contagem livre (inventário GERAL)
      const isContagemLivre = tarefas.length === 1 && tarefas[0]?.status === "CONTAGEM_LIVRE";

      sessionStorage.setItem("coletor_inventario_id", selectedId);
      sessionStorage.setItem("coletor_inventario_numero", String(inv.numero_inventario));
      sessionStorage.setItem("coletor_inventario_contagem", String(contagem));

      if (isContagemLivre) {
        sessionStorage.setItem("coletor_inventario_modo", "CONTAGEM_LIVRE");
        result.showSuccess(`Inventário #${inv.numero_inventario} — Contagem Livre iniciada!`, {
          onClose: navigateAfterStart,
        });
      } else {
        sessionStorage.setItem("coletor_inventario_modo", "DIRIGIDO");
        sessionStorage.setItem("coletor_inventario_tarefas", JSON.stringify(tarefas));
        sessionStorage.setItem("coletor_inventario_tarefa_idx", "0");

        if (tarefas.length === 0) {
          result.showWarning("Nenhuma tarefa pendente para este inventário.");
          return;
        }

        result.showSuccess(`Inventário #${inv.numero_inventario} iniciado com ${tarefas.length} tarefa(s)!`, {
          onClose: navigateAfterStart,
        });
      }
    } catch (err: unknown) {
      result.showError(err, { context: "inventario-iniciar" });
    } finally {
      setStarting(false);
    }
  };



  const STATUS_LABEL: Record<string, string> = {
    CRIADO: "Criado",
    GERANDO_TAREFAS: "Gerando...",
    EM_CONTAGEM: "Em Contagem",
    AGUARDANDO_RECONTAGEM: "Recontagem",
    EM_ANALISE: "Em Análise",
    EM_APURACAO: "Em apuração",
    FINALIZADO: "Finalizado",
  };

  const getStatusColor = (s: string) => {
    const upper = (s || "").toUpperCase();
    if (upper === "CRIADO") return "text-gray-400 bg-gray-500/15 border-gray-500/30";
    if (upper === "GERANDO_TAREFAS") return "text-yellow-400 bg-yellow-500/15 border-yellow-500/30";
    if (upper === "EM_CONTAGEM") return "text-orange-400 bg-orange-500/15 border-orange-500/30";
    if (upper === "AGUARDANDO_RECONTAGEM") return "text-amber-400 bg-amber-500/15 border-amber-500/30";
    if (upper === "EM_ANALISE") return "text-blue-400 bg-blue-500/15 border-blue-500/30";
    if (upper === "FINALIZADO") return "text-green-400 bg-green-500/15 border-green-500/30";
    return "text-cyan-400 bg-cyan-500/15 border-cyan-500/30";
  };

  return (
    <ColetorLayout title="Inventário" onNavigate={onNavigate} showBack backPath="/coletor/home">
      <div className="flex flex-col gap-3 flex-1 min-h-0">
        <div className="flex items-center justify-between gap-2 shrink-0">
          <div className="flex items-center gap-2 min-w-0">
            <p className="text-xs text-[hsl(213,31%,55%)] truncate">Selecione um inventário para iniciar a contagem</p>
            {isFromCache && (
              <span className="shrink-0 flex items-center gap-1 text-[10px] px-2 py-0.5 rounded-full bg-yellow-500/15 text-yellow-400 border border-yellow-500/30">
                <Database size={10} /> Cache
              </span>
            )}
          </div>
          <RefreshListButton onRefresh={loadInventarios} />
        </div>

        {loading ? (
          <div className="flex-1 flex items-center justify-center">
            <Loader2 size={24} className="animate-spin text-[hsl(217,91%,60%)]" />
          </div>
        ) : inventarios.length === 0 ? (
          <div className="flex-1 flex items-center justify-center">
            <p className="text-sm text-[hsl(213,31%,55%)]">Nenhum inventário disponível.</p>
          </div>
        ) : (
          <div className="flex flex-col gap-2 flex-1 min-h-0 overflow-y-auto">
            {inventarios.map((inv) => {
              const at = atribuicoes[inv.id];
              const comVoce = !!at?.atribuido_ao_usuario;
              return (
              <button
                key={inv.id}
                type="button"
                aria-pressed={selectedId === inv.id}
                onClick={() => setSelectedId(selectedId === inv.id ? null : inv.id)}
                className={`flex flex-col gap-1.5 p-4 rounded-2xl border transition-all text-left shrink-0 ${
                  selectedId === inv.id
                    ? "bg-[hsl(217,91%,50%)]/10 border-[hsl(217,91%,50%)]"
                    : comVoce
                    ? "bg-[hsl(222,40%,12%)] border-emerald-500/40"
                    : "bg-[hsl(222,40%,12%)] border-[hsl(222,35%,22%)]"
                }`}
              >
                <div className="flex items-center justify-between">
                  <span className="text-base font-bold text-white font-mono">Inventário #{inv.numero_inventario}</span>
                  <span className={`text-[10px] px-2 py-0.5 rounded-full border ${getStatusColor(inv.status)}`}>
                    {STATUS_LABEL[inv.status] || inv.status}
                  </span>
                </div>
                {at?.operador_nome ? (
                  <div className={`flex items-center gap-1.5 text-xs min-w-0 ${comVoce ? "text-emerald-400" : "text-[hsl(213,31%,55%)]"}`}>
                    <UserRound size={12} className="shrink-0" aria-hidden="true" />
                    <span className="truncate" title={at.operador_nome}>
                      {comVoce ? "Com você: " : "Com: "}
                      <span className={`font-bold ${comVoce ? "" : "text-[hsl(213,31%,91%)]"}`}>{at.operador_nome}</span>
                    </span>
                  </div>
                ) : isOnline ? (
                  <div className="flex items-center gap-1.5 text-xs text-blue-400 min-w-0">
                    <UserRound size={12} className="shrink-0" aria-hidden="true" />
                    <span>Disponível para assumir</span>
                  </div>
                ) : null}
                <div className="text-xs text-[hsl(213,31%,55%)]">
                  Tipo: <span className="font-bold text-[hsl(213,31%,91%)]">{inv.tipo_inventario === "ROTATIVO" ? "Rotativo" : inv.tipo_inventario}</span>
                  {inv.tipo_inventario === "ROTATIVO" && inv.criterio_selecao && <span> · {CRITERIO_LABELS[inv.criterio_selecao] || inv.criterio_selecao}</span>}
                </div>
                <div className="text-xs text-[hsl(213,31%,45%)]">
                  Origem: <span className="font-medium text-[hsl(213,31%,70%)]">{inv.origem}</span>
                </div>
              </button>
              );
            })}
          </div>
        )}

        <div className="shrink-0 pt-1 flex flex-col gap-2">
          {isOnline && atribSel?.atribuido_ao_usuario && (
            <ActionButton variant="secondary" onClick={sairEtapa.sair} loading={sairEtapa.saindo}>
              Sair da etapa
            </ActionButton>
          )}
          {sairEtapa.folha}
          <ActionButton onClick={handleIniciarClick} disabled={!selectedId || sairEtapa.saindo} loading={starting}>
            {atribSel?.atribuido_ao_usuario ? "Continuar contagem" : "Início de Contagem"}
          </ActionButton>
        </div>
      </div>

      {/* Contagem selection popup */}
      {showContagemPopup && (
        <div className="fixed inset-0 z-50 bg-black/70 flex items-center justify-center p-4">
          <div className="w-full max-w-sm bg-[hsl(222,40%,10%)] border border-[hsl(222,35%,22%)] rounded-2xl p-4 space-y-3 max-h-[90vh] overflow-y-auto">
            <h3 className="text-base font-bold text-white text-center">Selecione a Contagem</h3>
            <p className="text-xs text-[hsl(213,31%,55%)] text-center">Escolha qual contagem será realizada</p>
            <div className="flex flex-col gap-2">
              <ActionButton onClick={() => handleSelectContagem(1)} variant="primary">1ª Contagem</ActionButton>
              <ActionButton onClick={() => handleSelectContagem(2)} variant="secondary">2ª Contagem</ActionButton>
              <ActionButton onClick={() => handleSelectContagem(3)} variant="secondary">Divergência</ActionButton>
            </div>
            <ActionButton onClick={() => setShowContagemPopup(false)} variant="secondary">Cancelar</ActionButton>
          </div>
        </div>
      )}

      <ResultDialog {...result.dialogProps} />

    </ColetorLayout>
  );
}
