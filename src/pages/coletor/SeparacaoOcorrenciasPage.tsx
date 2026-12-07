import { useState, useEffect } from "react";
import { supabase } from "@/integrations/supabase/client";
import { ColetorLayout } from "@/components/coletor/ColetorLayout";
import { ActionButton } from "@/components/coletor/ActionButton";
import { toast } from "sonner";
import { AlertTriangle, Truck, Loader2, Lock } from "lucide-react";
import { useCorteAcesso } from "@/hooks/useCorteAcesso";
import { AutorizacaoCorteSheet } from "@/components/coletor/AutorizacaoCorteSheet";
import { useResultDialog } from "@/hooks/useResultDialog";
import { ResultDialog } from "@/components/feedback/ResultDialog";
import { parseError, parseRpcResult } from "@/lib/errorMapper";
import { filtroArmazemMotivo } from "@/lib/motivoOcorrencia";


interface Props { onNavigate: (path: string) => void; }

interface MotivoOcorrencia {
  id: string;
  descricao: string;
  exige_observacao?: boolean | null;
}

export function SeparacaoOcorrenciasPage({ onNavigate }: Props) {
  const [tarefa, setTarefa] = useState<any>(null);
  const [temSaldoPulmao, setTemSaldoPulmao] = useState(false);
  const [checkingPulmao, setCheckingPulmao] = useState(true);
  const [showMotivoModal, setShowMotivoModal] = useState<"cortar" | "abastecimento" | null>(null);
  const [motivos, setMotivos] = useState<MotivoOcorrencia[]>([]);
  const [selectedMotivo, setSelectedMotivo] = useState("");
  const [observacao, setObservacao] = useState("");
  const [processing, setProcessing] = useState(false);
  const result = useResultDialog({ coletorMode: true });
  const [showAutorizacao, setShowAutorizacao] = useState(false);
  const corteAcesso = useCorteAcesso({ armazemId: tarefa?.armazem_id ?? null });

  const numeroOnda = sessionStorage.getItem("coletor_separacao_numero_onda") || "";
  const tenantId = localStorage.getItem("core_tenant_id");
  const usuarioId = localStorage.getItem("core_usuario_id");

  useEffect(() => {
    const raw = sessionStorage.getItem("coletor_separacao_tarefa_atual");
    if (raw) {
      const t = JSON.parse(raw);
      setTarefa(t);
      checkPulmaoStock(t.produto_id);
    }
  }, []);

  const checkPulmaoStock = async (produtoId: string) => {
    setCheckingPulmao(true);
    try {
      const { data, error } = await (supabase as any)
        .from("estoque_geral")
        .select("id, endereco_id")
        .eq("produto_id", produtoId)
        .gt("quantidade_disponivel", 0)
        .limit(100);
      if (error) throw error;

      if (data && data.length > 0) {
        const endIds = data.map((d: any) => d.endereco_id).filter(Boolean);
        if (endIds.length > 0) {
          const { data: enderecos } = await (supabase as any)
            .from("endereco")
            .select("id, tipo_endereco")
            .in("id", endIds)
            .eq("tipo_endereco", "PULMAO");
          setTemSaldoPulmao((enderecos?.length || 0) > 0);
        } else {
          setTemSaldoPulmao(false);
        }
      } else {
        setTemSaldoPulmao(false);
      }
    } catch {
      setTemSaldoPulmao(false);
    } finally {
      setCheckingPulmao(false);
    }
  };

  const loadMotivos = async (action: "cortar" | "abastecimento") => {
    try {
      let q = (supabase as any)
        .from("motivo_ocorrencia")
        .select("id, descricao, exige_observacao")
        .eq("etapa_ocorrencia", "SEPARACAO")
        .or(filtroArmazemMotivo(tarefa?.armazem_id ?? null))
        .eq("ativo", true);
      if (action === "cortar") q = q.eq("permite_corte", true);
      const { data, error } = await q;
      if (error) throw error;
      setMotivos(data || []);
    } catch (err: any) {
      const parsed = parseError(err, "separacao-ocorrencias");
      result.showParsedError(parsed);
    }
  };

  const openMotivoModal = (action: "cortar" | "abastecimento") => {
    setShowMotivoModal(action);
    setSelectedMotivo("");
    setObservacao("");
    loadMotivos(action);
  };

  const exigeObs = showMotivoModal === "cortar" && !!motivos.find((m) => m.id === selectedMotivo)?.exige_observacao;

  const advanceToNext = async () => {
    const tarefas = JSON.parse(sessionStorage.getItem("coletor_separacao_tarefas") || "[]");
    const idx = Number(sessionStorage.getItem("coletor_separacao_tarefa_idx") || "0");
    const nextIdx = idx + 1;
    if (nextIdx >= tarefas.length) {
      // Re-consultar servidor para verificar se há tarefas pendentes
      try {
        const movimentoId = sessionStorage.getItem("coletor_separacao_movimento_id");
        const tenantId = localStorage.getItem("core_tenant_id");
        const empresaId = localStorage.getItem("core_empresa_id");
        const usuarioId = localStorage.getItem("core_usuario_id");
        if (movimentoId && tenantId && empresaId && usuarioId) {
          const { data: pendingData } = await supabase.rpc("separacao_buscar_tarefas" as any, {
            p_tenant_id: tenantId,
            p_empresa_id: empresaId,
            p_movimento_saida_id: movimentoId,
            p_usuario_id: usuarioId,
          });

          let pendingTarefas: any[] = [];
          if (pendingData) {
            let parsed = pendingData;
            if (typeof parsed === "string") {
              try { parsed = JSON.parse(parsed); } catch { /* keep */ }
            }
            if (Array.isArray(parsed)) {
              pendingTarefas = parsed;
            }
          }

          if (pendingTarefas.length > 0) {
            sessionStorage.setItem("coletor_separacao_tarefas", JSON.stringify(pendingTarefas));
            sessionStorage.setItem("coletor_separacao_tarefa_idx", "0");
            toast.info("Voltando para tarefas pendentes nesta onda.");
            onNavigate("/coletor/separacao/endereco");
            return;
          }
        }
      } catch {
        // Se falhar, continua com fluxo normal de saída
      }

      toast.success("Separação concluída para esta onda!");
      onNavigate("/coletor/separacao/iniciar");
      return;
    }

    sessionStorage.setItem("coletor_separacao_tarefa_idx", String(nextIdx));

    // Toast informativo quando próxima tarefa é do mesmo produto em outro endereço
    const atual = tarefas[idx];
    const proxima = tarefas[nextIdx];
    const mesmoProduto =
      proxima &&
      atual &&
      (proxima.produto_id === atual.produto_id ||
        (!proxima.produto_id && !atual.produto_id && proxima.sku === atual.sku));
    const endAtual = atual?.endereco_id || atual?.endereco || null;
    const endProx = proxima?.endereco_id || proxima?.endereco || null;

    if (mesmoProduto && endAtual !== endProx) {
      toast.info(
        `Continuando ${proxima.sku || proxima.produto || "produto"} em outro endereço`,
        { duration: 3000 }
      );
    }

    onNavigate("/coletor/separacao/endereco");
  };

  const handleConfirm = async () => {
    if (!selectedMotivo || !tarefa || !showMotivoModal) return;
    setProcessing(true);
    try {
      if (showMotivoModal === "cortar") {
        const { data, error } = await supabase.rpc("cortar_item_separacao" as any, {
          p_tenant_id: tenantId,
          p_tarefa_id: tarefa.tarefa_id,
          p_motivo_ocorrencia: selectedMotivo,
          p_observacao: observacao || null,
        });
        if (error) throw error;

        const rpcResult = parseRpcResult(data);
        if (!rpcResult.sucesso && rpcResult.codigo === "CORTE_REQUER_AUTORIZACAO") {
          setShowMotivoModal(null);
          void corteAcesso.refetch();
          setShowAutorizacao(true);
          return;
        }
        if (!rpcResult.sucesso) {
          result.showError(rpcResult, { context: "separacao-ocorrencia" });
          setShowMotivoModal(null);
          return;
        }

        result.showSuccess("Ocorrência registrada e saldo cortado com sucesso!", { onClose: advanceToNext });
        setShowMotivoModal(null);
      } else {
        // Abastecimento — Fase 1.1 (LMS): evento gravado pelo servidor
        const { data: solic, error } = await (supabase as any).rpc("rpc_separacao_solicitar_abastecimento", {
          p_tenant_id: tenantId,
          p_tarefa_id: tarefa.tarefa_id,
          p_motivo_ocorrencia_id: selectedMotivo,
          p_observacao: observacao || null,
          p_usuario_id: usuarioId,
        });
        if (!error && !solic?.sucesso) throw new Error(solic?.mensagem || "Não foi possível registrar a solicitação.");
        if (error) throw error;

        result.showSuccess("Solicitação de abastecimento registrada com sucesso!", { onClose: advanceToNext });
        setShowMotivoModal(null);
      }
    } catch (err: unknown) {
      result.showError(err, { context: "separacao-ocorrencia" });
      setShowMotivoModal(null);
    } finally {
      setProcessing(false);
    }
  };


  if (!tarefa) return null;

  return (
    <ColetorLayout title={`Ocorrências #${numeroOnda}`} onNavigate={onNavigate} showBack backPath="/coletor/separacao/produto">
      <div className="flex flex-col gap-3 flex-1">
        {/* Product context */}
        <div className="bg-[hsl(222,40%,12%)] rounded-2xl border border-[hsl(222,35%,22%)] p-4">
          <p className="text-[10px] uppercase text-[hsl(213,31%,45%)]">Produto</p>
          <p className="text-sm font-bold text-white">{tarefa.sku} - {tarefa.produto}</p>
        </div>

        {checkingPulmao ? (
          <div className="flex items-center justify-center py-8">
            <Loader2 size={24} className="animate-spin text-[hsl(217,91%,60%)]" />
          </div>
        ) : (
          <div className="flex flex-col gap-3">
            {corteAcesso.loading ? (
              <ActionButton onClick={() => undefined} variant="danger" disabled>
                <Loader2 size={18} className="animate-spin" /> Verificando permissão…
              </ActionButton>
            ) : corteAcesso.precisaSupervisor ? (
              <>
                <ActionButton onClick={() => setShowAutorizacao(true)} variant="danger">
                  <Lock size={18} /> Solicitar corte (requer supervisor)
                </ActionButton>
                <p className="text-[10px] text-[hsl(213,31%,55%)] text-center -mt-2">Um supervisor precisa informar login e senha.</p>
              </>
            ) : (
              <ActionButton onClick={() => openMotivoModal("cortar")} variant="danger">
                <AlertTriangle size={18} /> Registrar Ocorrência e Cortar Saldo
              </ActionButton>
            )}

            <ActionButton
              onClick={() => openMotivoModal("abastecimento")}
              variant="warning"
              disabled={!temSaldoPulmao}
            >
              <Truck size={18} /> Solicitar Abastecimento
            </ActionButton>
            {!temSaldoPulmao && (
              <p className="text-[10px] text-[hsl(213,31%,45%)] text-center -mt-2">
                Desabilitado: produto não possui saldo no pulmão
              </p>
            )}
          </div>
        )}
      </div>

      {/* Motivo modal */}
      {showMotivoModal && (
        <div className="fixed inset-0 z-50 bg-black/70 flex items-end justify-center">
          <div className="w-full max-w-md bg-[hsl(222,40%,10%)] border-t border-[hsl(222,35%,22%)] rounded-t-3xl p-6 space-y-4 animate-slide-up max-h-[92vh] overflow-y-auto">
            <h3 className="text-base font-bold text-white">
              {showMotivoModal === "cortar" ? "Registrar Ocorrência e Cortar Saldo" : "Solicitar Abastecimento"}
            </h3>
            <p className="text-xs text-[hsl(213,31%,55%)]">
              Selecione o motivo da ocorrência
            </p>

            {showMotivoModal === "cortar" && temSaldoPulmao && (
              <div className="flex items-start gap-2 p-3 rounded-xl bg-[#F59E0B]/10 border border-[#F59E0B]/40">
                <AlertTriangle size={16} className="text-[#F59E0B] mt-0.5 shrink-0" />
                <p className="text-[11px] text-[#FCD34D] leading-relaxed">
                  Este produto ainda possui saldo em endereço de pulmão. Confirme antes de cortar.
                </p>
              </div>
            )}

            <div className="flex flex-col gap-2 max-h-48 overflow-auto">
              {motivos.map((m) => (
                <button
                  key={m.id}
                  onClick={() => setSelectedMotivo(m.id)}
                  className={`text-left p-3 rounded-xl border transition-all ${
                    selectedMotivo === m.id
                      ? "bg-[hsl(217,91%,50%)]/10 border-[hsl(217,91%,50%)]"
                      : "bg-[hsl(222,40%,12%)] border-[hsl(222,35%,22%)]"
                  }`}
                >
                  <span className="text-sm text-white">{m.descricao}</span>
                </button>
              ))}
              {motivos.length === 0 && (
                <p className="text-xs text-[hsl(213,31%,45%)] text-center py-4">Nenhum motivo cadastrado para SEPARAÇÃO.</p>
              )}
            </div>

            <div>
              <label className="text-[10px] uppercase text-[hsl(213,31%,45%)] block mb-1">Observação ({exigeObs ? "obrigatória" : "opcional"})</label>
              <textarea
                value={observacao}
                onChange={(e) => setObservacao(e.target.value)}
                rows={2}
                className="w-full bg-[hsl(222,40%,12%)] border border-[hsl(222,35%,22%)] rounded-xl p-3 text-sm text-white placeholder:text-[hsl(213,31%,35%)] focus:outline-none focus:border-[hsl(217,91%,50%)]"
                placeholder="Descreva detalhes da ocorrência..."
              />
            </div>

            <div className="flex gap-2">
              <ActionButton onClick={() => setShowMotivoModal(null)} variant="secondary">
                Cancelar
              </ActionButton>
              <ActionButton onClick={handleConfirm} disabled={!selectedMotivo || (exigeObs && !observacao.trim())} loading={processing} variant="primary">
                Confirmar
              </ActionButton>
            </div>
          </div>
        </div>
      )}

      <AutorizacaoCorteSheet
        open={showAutorizacao}
        tarefa={tarefa}
        numeroOnda={numeroOnda}
        temSaldoPulmao={temSaldoPulmao}
        onClose={() => setShowAutorizacao(false)}
        onNavigate={onNavigate}
        onSuccess={({ autorizadorNome }) => {
          setShowAutorizacao(false);
          result.showSuccess(`Corte autorizado por ${autorizadorNome || "supervisor"}.`, { onClose: advanceToNext });
        }}
      />

      <ResultDialog {...result.dialogProps} />

    </ColetorLayout>
  );
}
