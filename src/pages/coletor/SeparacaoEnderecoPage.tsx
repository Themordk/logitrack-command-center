import { useState, useEffect } from "react";
import { useLeituraErrada } from "@/hooks/useLeituraErrada";
import { supabase } from "@/integrations/supabase/client";
import { ColetorLayout } from "@/components/coletor/ColetorLayout";
import { ScanField } from "@/components/coletor/ScanField";
import { ActionButton } from "@/components/coletor/ActionButton";
import { toast } from "sonner";
import { MapPin, SkipForward, MoreVertical, MapPinned, Loader2, Package, Navigation, Ban, Lock } from "lucide-react";
import { useCorteAcesso } from "@/hooks/useCorteAcesso";
import { useResultDialog } from "@/hooks/useResultDialog";
import { ResultDialog } from "@/components/feedback/ResultDialog";
import { parseError, parseRpcResult } from "@/lib/errorMapper";
import { formatDate } from "@/utils/dateTime";
import { useOffline } from "@/contexts/OfflineContext";
import { useCancelamentoRealtime } from "@/hooks/useCancelamentoRealtime";
import { useFeedback } from "@/hooks/useFeedback";
import { TarjaPendenciaPicking } from "@/components/coletor/TarjaPendenciaPicking";
import { listarEnderecosAlternativos, ordenarTarefasPicking, recarregarTarefasPicking, situacaoTarefa, trocarEnderecoTarefa } from "@/lib/pendenciasPickingService";
import type { CamposPendenciaPicking, EnderecoAlternativoPicking } from "@/lib/pendenciasPicking.types";
import { Button } from "@/components/ui/button";
import { iniciarTarefas } from "@/lib/lmsTimestamp";



interface Props { onNavigate: (path: string) => void; }

interface Tarefa extends CamposPendenciaPicking {
  tarefa_id: string;
  produto_id?: string;
  sku?: string;
  produto?: string;
  referencia?: string;
  endereco?: string;
  endereco_id?: string | null;
  setor?: string;
  armazem?: string;
  quantidade_requerida: number;
  ordem_tarefa: number;
  separado?: number;
  status?: string;
  fator_caixa?: number;
  lote?: string;
  validade?: string;
  fabricacao?: string;
  tipo_controle?: string;
  saldo_endereco?: number;
  [key: string]: any;
}

export function SeparacaoEnderecoPage({ onNavigate }: Props) {
  const leituraErrada = useLeituraErrada();
  const [tarefas, setTarefas] = useState<Tarefa[]>([]);
  const [currentIdx, setCurrentIdx] = useState(0);
  const [lastScanned, setLastScanned] = useState("");
  const [showOptions, setShowOptions] = useState(false);
  const [showOutrosEnderecos, setShowOutrosEnderecos] = useState(false);
  const [outrosEnderecos, setOutrosEnderecos] = useState<EnderecoAlternativoPicking[]>([]);
  const [loadingEnderecos, setLoadingEnderecos] = useState(false);
  const [selectedEnderecoAlt, setSelectedEnderecoAlt] = useState<string | null>(null);
  const [trocandoEndereco, setTrocandoEndereco] = useState(false);
  const result = useResultDialog({ coletorMode: true });
  const { isOnline } = useOffline();
  const [recarregando, setRecarregando] = useState(false);

  const numeroOnda = sessionStorage.getItem("coletor_separacao_numero_onda") || "";

  const feedback = useFeedback();
  const movimentoSaidaId = sessionStorage.getItem("coletor_separacao_movimento_id");
  const usuarioIdAtual = localStorage.getItem("core_usuario_id");
  const { notificacoes, dismissNotificacao } = useCancelamentoRealtime({
    movimentoSaidaId,
    usuarioId: usuarioIdAtual,
    enabled: true,
  });

  useEffect(() => {
    if (notificacoes.length > 0) feedback.error();
  }, [notificacoes.length]);


  useEffect(() => {
    const raw = sessionStorage.getItem("coletor_separacao_tarefas");
    const idx = Number(sessionStorage.getItem("coletor_separacao_tarefa_idx") || "0");
    if (raw) {
      const lista = JSON.parse(raw) as Tarefa[];
      const idAtual = lista[idx]?.tarefa_id;
      const parsed = ordenarTarefasPicking(lista);

      if (sessionStorage.getItem("coletor_separacao_recarregar") === "1") {
        sessionStorage.removeItem("coletor_separacao_recarregar");
        void recarregar(idAtual);
      } else {
        // Não deixar o cache antigo sobrescrever a resposta recarregada.
        enrichTarefas(parsed).then((enriched) => {
          const idxAtual = Math.max(0, enriched.findIndex(t => t.tarefa_id === idAtual));
          setTarefas(enriched);
          setCurrentIdx(idxAtual);
          sessionStorage.setItem("coletor_separacao_tarefas", JSON.stringify(enriched));
          sessionStorage.setItem("coletor_separacao_tarefa_idx", String(idxAtual));
        });
      }
    }
  }, []);

  const enrichTarefas = async (tarefas: Tarefa[]): Promise<Tarefa[]> => {
    // Offline: não enriquece — usa os dados que já vieram da RPC
    if (!isOnline) return tarefas;

    // Collect SKUs missing produto_id OR tipo_controle
    const skusToLookup = tarefas
      .filter((t) => (!t.produto_id || !t.tipo_controle) && t.sku)
      .map((t) => t.sku!);

    if (skusToLookup.length === 0) return tarefas;

    try {
      const uniqueSkus = [...new Set(skusToLookup)];
      const { data } = await (supabase as any)
        .from("produto")
        .select("id, sku, referencia, tipo_controle")
        .in("sku", uniqueSkus);

      if (data && data.length > 0) {
        const skuMap: Record<string, { id: string; referencia: string; tipo_controle: string }> = {};
        data.forEach((p: any) => { skuMap[p.sku] = { id: p.id, referencia: p.referencia, tipo_controle: p.tipo_controle }; });

        return tarefas.map((t) => {
          if (t.sku && skuMap[t.sku]) {
            return {
              ...t,
              produto_id: t.produto_id || skuMap[t.sku].id,
              referencia: t.referencia || skuMap[t.sku].referencia,
              tipo_controle: t.tipo_controle || skuMap[t.sku].tipo_controle,
            };
          }
          return t;
        });
      }
    } catch {
      // Non-blocking
    }
    return tarefas;
  };

  const requerLote = (tc?: string) => !!tc && ["LOTE", "VALIDADE", "LOTE_SERIE"].includes(tc);

  const tarefa = tarefas[currentIdx];
  const corteAcesso = useCorteAcesso({ armazemId: (tarefa as { armazem_id?: string | null } | undefined)?.armazem_id ?? null });
  const textoCorte = corteAcesso.precisaSupervisor ? "registre o corte (com supervisor, se necessário)" : "registre o corte";
  const situacao = tarefa ? situacaoTarefa(tarefa) : "OK";
  const pendente = situacao !== "OK";

  // LMS (Fase 2): a tarefa aberta como a próxima marca o início — inclui o deslocamento
  // até o endereço, como no padrão de picking. Não bloqueia; o servidor é idempotente.
  useEffect(() => {
    if (tarefa?.tarefa_id && !pendente) void iniciarTarefas([tarefa.tarefa_id], "ABERTURA_TAREFA", usuarioIdAtual);
  }, [tarefa?.tarefa_id, pendente]);
  const recarregar = async (tarefaId?: string, aviso?: "atualizar" | "alternativo") => {
    const tenant = localStorage.getItem("core_tenant_id");
    const empresa = localStorage.getItem("core_empresa_id");
    if (!isOnline || !tenant || !empresa || !movimentoSaidaId || !usuarioIdAtual) {
      result.showWarning("Sem conexão: aguarde para atualizar as pendências.");
      return;
    }
    setRecarregando(true);
    try {
      const novas = await recarregarTarefasPicking<Tarefa>(tenant, empresa, movimentoSaidaId, usuarioIdAtual);
      const idx = Math.max(0, novas.findIndex(t => t.tarefa_id === tarefaId));
      setTarefas(novas); setCurrentIdx(idx); setLastScanned("");
      sessionStorage.setItem("coletor_separacao_tarefas", JSON.stringify(novas));
      sessionStorage.setItem("coletor_separacao_tarefa_idx", String(idx));
      const atual = novas.find(t => t.tarefa_id === tarefaId);
      if (aviso && atual) {
        if (situacaoTarefa(atual) === "OK") {
          setShowOutrosEnderecos(false);
          toast.success(`Tarefa liberada: coletar em ${atual.endereco}`);
        } else if (aviso === "alternativo") {
          result.showWarning("O endereço escolhido ficou sem saldo.", { instruction: `Abra Outros Endereços e escolha outro, pule o item ou ${textoCorte}.` });
        } else {
          result.showWarning("Ainda sem saldo para este produto.", { instruction: Number(atual.saldo_pulmao ?? 0) > 0 ? "Aguarde o abastecimento ou pule o item." : `Pule o item, ${textoCorte} ou avise a supervisão.` });
        }
      }
    } catch (erro: unknown) { result.showError(erro, { context: "separacao-pendencias" }); }
    finally { setRecarregando(false); }
  };
  const registrarCorte = () => {
    if (!tarefa) return;
    sessionStorage.setItem("coletor_separacao_tarefa_atual", JSON.stringify(tarefa));
    sessionStorage.setItem("coletor_separacao_tarefa_idx", String(currentIdx));
    onNavigate("/coletor/separacao/ocorrencias");
  };

  const handleScan = async (code: string) => {
    if (!tarefa) return;
    if (!tarefa.endereco_id || pendente) {
      result.showWarning(!tarefa.endereco_id ? "Produto sem picking mapeado." : "Endereço sem saldo deste produto.", { instruction: "Toque em Atualizar tarefa ou pule o item." });
      return;
    }
    setLastScanned(code);

    try {
      // Offline: valida localmente contra o endereço da tarefa em cache
      if (!isOnline) {
        const esperado = String(tarefa.endereco || "").trim().toUpperCase();
        if (esperado && esperado !== code.trim().toUpperCase()) {
          leituraErrada("SEP.ENDERECO_INCORRETO", { valorLido: code, valorEsperado: tarefa.endereco, tarefaId: tarefa.tarefa_id, produtoId: tarefa.produto_id, enderecoId: tarefa.endereco_id });
          result.showWarning("Endereço incorreto! Escaneie o endereço informado.", { onClose: () => setLastScanned("") });
          return;
        }
        sessionStorage.setItem("coletor_separacao_tarefas", JSON.stringify(tarefas));
        sessionStorage.setItem("coletor_separacao_tarefa_idx", String(currentIdx));
        sessionStorage.setItem("coletor_separacao_tarefa_atual", JSON.stringify(tarefa));
        sessionStorage.removeItem("coletor_separacao_lote_selecionado");
        toast.info("Endereço confirmado offline.");
        onNavigate(requerLote(tarefa.tipo_controle) ? "/coletor/separacao/lote" : "/coletor/separacao/produto");
        return;
      }

      // Pre-check: endereco situacao
      const { data: endCheck } = await (supabase as any)
        .from("endereco")
        .select("descricao, situacao")
        .or(`descricao.eq.${code},codigo_endereco.eq.${code}`)
        .limit(1);
      if (endCheck && endCheck.length > 0 && !["LIVRE", "OCUPADO"].includes(endCheck[0].situacao)) {
        result.showWarning(
          `Endereço ${endCheck[0].descricao} está ${endCheck[0].situacao}.`,
          { instruction: "Movimentações não são permitidas. Procure a supervisão.", onClose: () => setLastScanned("") }
        );
        return;
      }

      const { data, error } = await supabase.rpc("separacao_confirmar_endereco" as any, {
        p_tenant_id: localStorage.getItem("core_tenant_id"),
        p_tarefa_id: tarefa.tarefa_id,
        p_endereco_lido: code,
      });
      if (error) throw error;


      const rpcResult = parseRpcResult(data);
      if (!rpcResult.sucesso) {
        if (rpcResult.codigo === "ENDERECO_DIVERGENTE") {
          leituraErrada("SEP.ENDERECO_INCORRETO", { valorLido: code, valorEsperado: tarefa.endereco, tarefaId: tarefa.tarefa_id, produtoId: tarefa.produto_id, enderecoId: tarefa.endereco_id });
        }
        result.showError(rpcResult, { context: "separacao-endereco", onClose: () => setLastScanned("") });
        return;
      }

      // Update tarefas in session with enriched data
      sessionStorage.setItem("coletor_separacao_tarefas", JSON.stringify(tarefas));
      sessionStorage.setItem("coletor_separacao_tarefa_idx", String(currentIdx));
      sessionStorage.setItem("coletor_separacao_tarefa_atual", JSON.stringify(tarefa));
      // Clear any stale lote selection from previous task
      sessionStorage.removeItem("coletor_separacao_lote_selecionado");
      toast.success("Endereço confirmado!");
      onNavigate(requerLote(tarefa.tipo_controle) ? "/coletor/separacao/lote" : "/coletor/separacao/produto");
    } catch (err: unknown) {
      result.showError(err, { context: "separacao-endereco", onClose: () => setLastScanned("") });
    }

  };

  const handlePular = () => {
    if (!tarefas.length) return;
    const nextIdx = currentIdx + 1;
    if (nextIdx >= tarefas.length) {
      setCurrentIdx(0);
      sessionStorage.setItem("coletor_separacao_tarefa_idx", "0");
      setLastScanned("");
      toast.info("Retornando ao primeiro endereço.");
      return;
    }
    setCurrentIdx(nextIdx);
    sessionStorage.setItem("coletor_separacao_tarefa_idx", String(nextIdx));
    setLastScanned("");
  };

  const loadOutrosEnderecos = async () => {
    if (!tarefa) return;
    const tenant = localStorage.getItem("core_tenant_id");
    if (!isOnline || !tenant) {
      result.showWarning("Sem conexão: não é possível trocar o endereço agora.");
      return;
    }

    setSelectedEnderecoAlt(null);
    setLoadingEnderecos(true);
    setShowOutrosEnderecos(true);
    setShowOptions(false);
    try {
      // A lista vem do backend com a mesma regra que a troca valida (tipo de saída, bloqueio, segregação).
      setOutrosEnderecos(await listarEnderecosAlternativos(tenant, tarefa.tarefa_id));
    } catch (err: unknown) {
      setOutrosEnderecos([]);
      result.showParsedError(parseError(err, "separacao-endereco"));
    } finally {
      setLoadingEnderecos(false);
    }
  };

  const fecharOutrosEnderecos = () => {
    setShowOutrosEnderecos(false);
    setSelectedEnderecoAlt(null);
  };

  const handleConfirmarEnderecoAlt = async () => {
    if (!selectedEnderecoAlt || !tarefa || trocandoEndereco) return;
    const tenant = localStorage.getItem("core_tenant_id");
    if (!isOnline || !tenant || !usuarioIdAtual) {
      result.showWarning("Sem conexão: não é possível trocar o endereço agora.");
      return;
    }

    setTrocandoEndereco(true);
    try {
      // Grava a escolha do operador no backend: a tarefa passa a apontar para este endereço.
      const rpcResult = await trocarEnderecoTarefa(tenant, tarefa.tarefa_id, selectedEnderecoAlt, usuarioIdAtual);
      if (!rpcResult.sucesso) {
        feedback.error();
        result.showError(rpcResult, { context: "separacao-endereco" });
        return;
      }
      fecharOutrosEnderecos();
      sessionStorage.removeItem("coletor_separacao_lote_selecionado");
      // Recarrega para trazer o novo endereço, saldo e ordem; o operador ainda escaneia o endereço novo.
      await recarregar(tarefa.tarefa_id, "alternativo");
    } catch (err: unknown) {
      result.showError(err, { context: "separacao-endereco" });
    } finally {
      setTrocandoEndereco(false);
    }
  };

  if (!tarefa) {
    return (
      <ColetorLayout title={`Separação #${numeroOnda}`} onNavigate={onNavigate} showBack backPath="/coletor/separacao/iniciar">
        <div className="flex-1 flex flex-col items-center justify-center gap-4">
          <p className="text-sm text-muted-foreground">{recarregando ? "Carregando…" : "Nenhuma tarefa pendente."}</p>
          <ActionButton onClick={() => onNavigate("/coletor/separacao/iniciar")}>Voltar</ActionButton>
        </div>
        <ResultDialog {...result.dialogProps} />
      </ColetorLayout>
    );
  }

  const progress = `${currentIdx + 1}/${tarefas.length}`;
  const progressPct = tarefas.length > 0 ? ((currentIdx + 1) / tarefas.length) * 100 : 0;

  const restante = Math.max(0, (tarefa.quantidade_requerida || 0) - (tarefa.separado || 0));
  const showLote = requerLote(tarefa.tipo_controle);

  const fmtDate = (iso: string | null | undefined) => {
    if (!iso || iso === "1900-01-01") return "—";
    return formatDate(iso.length === 10 ? iso + "T00:00:00" : iso);
  };

  const countSameEndereco = (() => {
    let count = 1;
    for (let i = currentIdx + 1; i < tarefas.length; i++) {
      const keyAtual = tarefa?.endereco_id || tarefa?.endereco;
      const keyNext = tarefas[i]?.endereco_id || tarefas[i]?.endereco;
      if (keyAtual && keyNext && keyAtual === keyNext) count++;
      else break;
    }
    return count;
  })();

  const proximosEnderecos = (() => {
    const proximos: Array<{ endereco: string; idx: number }> = [];
    const seen = new Set<string>();
    const atual = tarefa?.endereco || "";
    if (atual) seen.add(atual);
    for (let i = currentIdx + 1; i < tarefas.length && proximos.length < 2; i++) {
      const end = tarefas[i]?.endereco || "s/ picking";
      if (!seen.has(end)) {
        seen.add(end);
        proximos.push({ endereco: end, idx: i + 1 });
      }
    }
    return proximos;
  })();

  return (
    <ColetorLayout title={`Separação #${numeroOnda}`} onNavigate={onNavigate} showBack backPath="/coletor/separacao/iniciar">
      <div className="flex-1 min-h-0 overflow-y-auto flex flex-col gap-3">
        {/* Banner de cancelamento (realtime) */}
        {notificacoes.map((notif) => (
          <div
            key={notif.documentoSaidaId}
            className="flex items-start gap-2 rounded-xl border border-red-500/30 bg-red-500/10 p-3 animate-pulse"
          >
            <Ban size={18} className="text-red-400 shrink-0 mt-0.5" />
            <p className="text-sm text-red-400 flex-1">
              <span className="font-bold">{notif.documentoNumero}</span> — itens já separados serão devolvidos ao final da onda.
            </p>
            <button
              onClick={() => dismissNotificacao(notif.documentoSaidaId)}
              className="text-red-400/60 text-sm shrink-0"
              aria-label="Fechar notificação"
            >
              ✕
            </button>
          </div>
        ))}

        {/* Progress */}
        <div className="flex items-center justify-between">
          <span className="text-xs font-medium text-[hsl(213,31%,55%)]">Endereço {progress}</span>
          <span className="text-[10px] px-2 py-0.5 rounded-full bg-blue-500/15 text-blue-400 border border-blue-500/30">
            Ordem: {tarefa.ordem_tarefa}
          </span>
        </div>


        {/* Progress bar */}
        <div className="w-full h-1.5 bg-[hsl(222,35%,18%)] rounded-full overflow-hidden">
          <div
            className="h-full bg-[hsl(217,91%,60%)] rounded-full transition-all duration-500"
            style={{ width: `${progressPct}%` }}
          />
        </div>

        {/* Product preview card */}
        <div className="bg-[hsl(222,40%,12%)] rounded-2xl border border-[hsl(222,35%,22%)] p-4 space-y-3 opacity-90">
          <TarjaPendenciaPicking situacao={situacao} saldoPulmao={Number(tarefa.saldo_pulmao || 0)} abastecimentoPendente={tarefa.abastecimento_pendente} />
          <div className="flex items-center gap-2">
            <Package size={18} className="text-[hsl(217,91%,60%)]" />
            <span className="text-sm font-bold text-[hsl(213,31%,91%)]">Produto a coletar</span>
            {(() => {
              // Indica quando esta tarefa é split do mesmo produto da tarefa anterior
              if (currentIdx > 0) {
                const anterior = tarefas[currentIdx - 1];
                const mesmoItem =
                  anterior &&
                  tarefa.produto_id &&
                  anterior.produto_id === tarefa.produto_id &&
                  (anterior.endereco_id || anterior.endereco) !== (tarefa.endereco_id || tarefa.endereco);
                if (mesmoItem) {
                  return (
                    <span className="text-[10px] px-2 py-0.5 rounded-full bg-[hsl(217,91%,50%)]/15 text-[hsl(217,91%,60%)] border border-[hsl(217,91%,50%)]/30">
                      Continuação
                    </span>
                  );
                }
              }
              return null;
            })()}
          </div>
          <div className="flex items-center gap-4 flex-wrap">
            <div className="text-xs text-[hsl(213,31%,55%)]">SKU: <span className="font-bold text-[hsl(213,31%,91%)] font-mono">{tarefa.sku || "—"}</span></div>
            <div className="text-xs text-[hsl(213,31%,55%)]">Ref: <span className="font-bold text-[hsl(213,31%,91%)] font-mono">{tarefa.referencia || "—"}</span></div>
          </div>
          <div className="text-xs text-[hsl(213,31%,91%)] leading-snug">{tarefa.produto || "—"}</div>

          <div className="grid grid-cols-3 gap-2">
            <div className={`rounded-xl p-2 text-center ${pendente ? "border-2 border-destructive bg-destructive/10" : "bg-card border border-border"}`}>
              <div className="text-[10px] uppercase text-[hsl(213,31%,45%)]">Saldo</div>
              <div className={`text-base font-bold ${pendente ? "text-destructive" : "text-primary"}`}>{Number(tarefa.saldo_endereco || 0).toLocaleString("pt-BR")}</div>
            </div>
            <div className="bg-[hsl(222,40%,12%)] rounded-xl border border-[hsl(222,35%,22%)] p-2 text-center">
              <div className="text-[10px] uppercase text-[hsl(213,31%,45%)]">Requerida</div>
              <div className="text-base font-bold text-white">{tarefa.quantidade_requerida ?? 0}</div>
            </div>
            <div className="bg-[hsl(222,40%,12%)] rounded-xl border border-[hsl(222,35%,22%)] p-2 text-center">
              <div className="text-[10px] uppercase text-[hsl(213,31%,45%)]">Separada</div>
              <div className="text-base font-bold text-[hsl(142,71%,45%)]">{tarefa.separado || 0}</div>
            </div>
          </div>

          {showLote && (
            <div className="border-t border-[hsl(222,35%,22%)] pt-2 mt-2 flex items-center gap-4 flex-wrap">
              <div className="text-xs text-[hsl(213,31%,55%)]">Lote: <span className="font-bold text-[hsl(213,31%,91%)] font-mono">{tarefa.lote || "—"}</span></div>
              <div className="text-xs text-[hsl(213,31%,55%)]">Validade: <span className="font-bold text-[hsl(213,31%,91%)]">{fmtDate(tarefa.validade)}</span></div>
              {tarefa.fabricacao && (
                <div className="text-xs text-[hsl(213,31%,55%)]">Fabricação: <span className="font-bold text-[hsl(213,31%,91%)]">{fmtDate(tarefa.fabricacao)}</span></div>
              )}
            </div>
          )}
        </div>

        {/* Address info */}
        <div className="bg-[hsl(222,40%,12%)] rounded-2xl border border-[hsl(222,35%,22%)] p-4 space-y-2">
          <div className="flex items-center justify-between mb-2">
            <div className="flex items-center gap-2 flex-wrap">
              <MapPin size={18} className="text-[hsl(217,91%,60%)]" />
              <span className="text-sm font-bold text-white">Endereço para Coleta</span>
              {countSameEndereco > 1 && (
                <span className="text-[10px] px-2 py-0.5 rounded-full bg-[hsl(142,76%,36%)]/15 text-[hsl(142,71%,45%)] border border-[hsl(142,76%,36%)]/30">
                  {countSameEndereco} itens neste endereço
                </span>
              )}
            </div>
            {/* Options button */}
            <div className="relative">
              <button
                onClick={() => setShowOptions(!showOptions)}
                aria-label="Mais opções"
                className="p-2 rounded-lg hover:bg-[hsl(222,35%,20%)] transition-colors"
              >
                <MoreVertical size={18} className="text-[hsl(213,31%,55%)]" />
              </button>
              {showOptions && (
                <div className="absolute right-0 top-full mt-1 bg-[hsl(222,40%,14%)] border border-[hsl(222,35%,22%)] rounded-xl shadow-lg z-20 min-w-[200px]">
                  <button
                    onClick={loadOutrosEnderecos}
                    className="flex items-center gap-2 w-full px-4 py-3 text-sm text-white hover:bg-[hsl(222,35%,20%)] rounded-xl transition-colors"
                  >
                    <MapPinned size={16} className="text-[hsl(217,91%,60%)]" />
                    Outros Endereços do Produto
                  </button>
                  {pendente && <Button variant="ghost" className="w-full justify-start" onClick={registrarCorte}>{corteAcesso.precisaSupervisor ? <><Lock size={14} className="mr-2" />Solicitar corte (supervisor)</> : "Registrar corte"}</Button>}
                </div>
              )}
            </div>
          </div>
          <div className="text-xs text-[hsl(213,31%,55%)]">Armazém: <span className="font-bold text-[hsl(213,31%,91%)]">{tarefa.armazem || "—"}</span></div>
          <div className="text-xs text-[hsl(213,31%,55%)]">Setor: <span className="font-bold text-[hsl(213,31%,91%)]">{tarefa.setor || "—"}</span></div>
          {/* Highlighted address */}
          <div className="mt-2 py-3 px-4 bg-[hsl(217,91%,50%)]/10 rounded-xl border border-[hsl(217,91%,50%)]/30 text-center">
            <p className={tarefa.endereco_id ? "text-2xl font-black text-foreground tracking-wide font-mono" : "text-lg font-bold text-destructive"}>{tarefa.endereco_id ? tarefa.endereco || "—" : "Endereço não definido"}</p>
          </div>
        </div>

        {/* Scan field */}
        {pendente ? <ActionButton onClick={() => recarregar(tarefa.tarefa_id, "atualizar")} loading={recarregando}>Atualizar tarefa</ActionButton> : <ScanField
          label="Confirmar Endereço"
          lastScanned={lastScanned}
          onScan={handleScan}
          placeholder="Escaneie o endereço para confirmar"
        />}

        {/* Próximos endereços */}
        {proximosEnderecos.length > 0 && (
          <div className="flex items-center gap-2 text-[11px] text-[hsl(213,31%,40%)] flex-wrap">
            <Navigation size={14} className="text-[hsl(213,31%,35%)]" />
            <span>Próximos:</span>
            {proximosEnderecos.map((p, i) => (
              <span key={`${p.endereco}-${p.idx}`} className="flex items-center gap-2">
                <span className={`px-2 py-0.5 rounded-md font-mono text-[10px] ${p.endereco === "s/ picking" ? "bg-destructive/15 text-destructive" : "bg-secondary text-muted-foreground"}`}>{p.endereco}</span>
                {i < proximosEnderecos.length - 1 && <span className="text-[hsl(213,31%,30%)]">→</span>}
              </span>
            ))}
          </div>
        )}
      </div>


      {/* Sticky skip button */}
      <div className="shrink-0">
        <ActionButton onClick={handlePular} variant="secondary">
          <SkipForward size={18} /> {pendente ? "Pular (voltar depois)" : "Pular Endereço"}
        </ActionButton>
      </div>


      <ResultDialog {...result.dialogProps} />


      {/* Outros Endereços Modal */}
      {showOutrosEnderecos && (
        <div className="fixed inset-0 z-50 bg-black/70 flex items-end justify-center">
          <div className="w-full max-w-md bg-[hsl(222,40%,10%)] border-t border-[hsl(222,35%,22%)] rounded-t-3xl p-6 space-y-4 animate-slide-up max-h-[80vh] flex flex-col">
            <h3 className="text-base font-bold text-white">Outros Endereços do Produto</h3>
            <p className="text-xs text-[hsl(213,31%,55%)]">{tarefa.sku} - {tarefa.produto}</p>

            {loadingEnderecos ? (
              <div className="flex items-center justify-center py-8">
                <Loader2 size={24} className="animate-spin text-[hsl(217,91%,60%)]" />
              </div>
            ) : outrosEnderecos.length === 0 ? (
              <p className="text-sm text-[hsl(213,31%,45%)] text-center py-4">Nenhum outro endereço disponível para esta separação.</p>
            ) : (
              <div className="flex flex-col gap-2 overflow-auto flex-1">
                {outrosEnderecos.map((end) => {
                  const selecionado = selectedEnderecoAlt === end.endereco_id;
                  return (
                    <button
                      key={end.endereco_id}
                      type="button"
                      disabled={!end.atende_total || trocandoEndereco}
                      aria-pressed={selecionado}
                      onClick={() => setSelectedEnderecoAlt(selecionado ? null : end.endereco_id)}
                      className={`flex flex-col gap-1 p-3 rounded-xl border transition-all text-left disabled:opacity-50 ${
                        selecionado
                          ? "bg-[hsl(217,91%,50%)]/10 border-[hsl(217,91%,50%)]"
                          : "bg-[hsl(222,40%,12%)] border-[hsl(222,35%,22%)]"
                      }`}
                    >
                      <span className="flex items-center gap-2">
                        <span className="text-sm font-bold text-white font-mono">{end.endereco}</span>
                        <span className="px-1.5 py-0.5 rounded text-[10px] font-semibold bg-secondary text-muted-foreground">
                          {end.tipo_endereco === "PULMAO" ? "Pulmão" : "Picking"}
                        </span>
                      </span>
                      <div className="flex items-center gap-4 flex-wrap">
                        <span className="text-xs text-[hsl(213,31%,55%)]">Saldo: <span className="font-bold text-[hsl(142,71%,45%)]">{end.saldo}</span></span>
                        <span className="text-xs text-[hsl(213,31%,55%)]">Lote: <span className="font-bold text-[hsl(213,31%,91%)]">{end.lote || "—"}</span></span>
                        {end.data_validade && <span className="text-xs text-[hsl(213,31%,55%)]">Val.: <span className="font-bold text-[hsl(213,31%,91%)]">{formatDate(end.data_validade)}</span></span>}
                      </div>
                      {!end.atende_total && <span className="text-xs text-destructive">Saldo não atende a quantidade da tarefa</span>}
                    </button>
                  );
                })}
              </div>
            )}

            <div className="flex gap-2">
              <ActionButton onClick={fecharOutrosEnderecos} variant="secondary" disabled={trocandoEndereco}>
                Cancelar
              </ActionButton>
              <ActionButton onClick={handleConfirmarEnderecoAlt} disabled={!selectedEnderecoAlt || trocandoEndereco} loading={trocandoEndereco}>
                Confirmar
              </ActionButton>
            </div>
          </div>
        </div>
      )}
    </ColetorLayout>
  );
}
