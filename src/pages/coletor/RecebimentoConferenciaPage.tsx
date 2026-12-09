import { useEffect, useState } from "react";
import { supabase } from "@/integrations/supabase/client";
import { ColetorLayout } from "@/components/coletor/ColetorLayout";
import { ActionButton } from "@/components/coletor/ActionButton";
import { toast } from "sonner";
import { Package } from "lucide-react";
import { Skeleton } from "@/components/ui/skeleton";
import { StatusPill } from "@/components/ds";
import { rotuloHU } from "@/modules/recebimento/huConferencia";
import {
  gravarResultadoFinalizacao, lerContextoMovimento, linhaParceiroNF, totaisResumo,
} from "@/modules/recebimento/recebimentoColetor";
import { useOfflineAction } from "@/hooks/useOfflineAction";
import { parseRpcResult } from "@/lib/errorMapper";
import { useOffline } from "@/contexts/OfflineContext";
import { ResultDialog } from "@/components/feedback/ResultDialog";
import { useResultDialog } from "@/hooks/useResultDialog";
import { useOcorrenciaColetorContext } from "@/contexts/OcorrenciaColetorContext";

interface Props { onNavigate: (path: string) => void; }

interface ItemResumo {
  movimento_id: string;
  tarefa_execucao_id: string;
  sku: string;
  descricao: string;
  operador: string;
  codigo_hu: string | null;
  quantidade_executada: number;
  concluido_em: string | null;
  lote: string;
  divergente?: boolean;
}

export function RecebimentoConferenciaPage({ onNavigate }: Props) {
  const { setFabVisivel, setContexto } = useOcorrenciaColetorContext();
  useEffect(() => {
    setFabVisivel(true);
    setContexto({ etapa: "RECEBIMENTO" });
    return () => setFabVisivel(false);
  }, [setFabVisivel, setContexto]);
  const movimentoId = sessionStorage.getItem("coletor_movimento_id") || "";
  const usuarioId = localStorage.getItem("core_usuario_id");
  const tenantId = localStorage.getItem("core_tenant_id");
  const [itens, setItens] = useState<ItemResumo[]>([]);
  const [loading, setLoading] = useState(true);
  const [finalizing, setFinalizing] = useState(false);
  const { execute: executeOffline } = useOfflineAction();
  const { isOnline } = useOffline();
  const result = useResultDialog({ coletorMode: true });

  useEffect(() => {
    loadResumo();
  }, []);

  const loadResumo = async () => {
    if (!movimentoId) { setLoading(false); return; }
    setLoading(true);

    // Offline: montar resumo a partir das tarefas em sessionStorage
    if (!isOnline) {
      try {
        const tarefasRaw = sessionStorage.getItem("coletor_recebimento_tarefas");
        const tarefas = tarefasRaw ? JSON.parse(tarefasRaw) : [];
        const resumo: ItemResumo[] = (tarefas as any[])
          .filter((t) => Number(t.conferido || 0) > 0)
          .map((t) => ({
            movimento_id: movimentoId,
            tarefa_execucao_id: t.id || t.tarefa_id || "",
            sku: t.sku || "",
            descricao: t.descricao || "",
            operador: "",
            codigo_hu: null,
            quantidade_executada: Number(t.conferido || 0),
            concluido_em: null,
            lote: "",
            divergente: false,
          }));
        setItens(resumo);
      } catch {
        result.showError(new Error("Erro ao montar resumo offline."), { context: "recebimento-conferencia" });
      } finally {
        setLoading(false);
      }
      return;
    }

    try {
      const { data, error } = await (supabase as any)
        .from("vw_movimento_entrada_conferencia_detalhe")
        .select("movimento_id, tarefa_execucao_id, sku, descricao, operador, codigo_hu, quantidade_executada, concluido_em, lote, status")
        .eq("movimento_id", movimentoId);
      if (error) throw error;

      // Group by SKU and sum quantities
      const grouped = new Map<string, ItemResumo>();
      for (const row of (data || [])) {
        const key = row.sku || row.tarefa_execucao_id;
        const isDiv = row.status === "DIVERGENTE";
        if (grouped.has(key)) {
          const existing = grouped.get(key)!;
          existing.quantidade_executada += Number(row.quantidade_executada || 0);
          if (isDiv) existing.divergente = true;
        } else {
          grouped.set(key, {
            ...row,
            quantidade_executada: Number(row.quantidade_executada || 0),
            divergente: isDiv,
          });
        }
      }
      setItens(Array.from(grouped.values()));
    } catch (err: any) {
      console.error("Erro resumo:", err);
      result.showError(new Error("Erro ao carregar resumo."), { context: "recebimento-conferencia" });
    } finally {
      setLoading(false);
    }
  };

  const contexto = lerContextoMovimento(movimentoId);
  const totais = totaisResumo(itens);

  const abrirProduto = (sku: string) => {
    sessionStorage.setItem("coletor_consulta_produto_sku", sku);
    sessionStorage.setItem("coletor_consulta_produto_back", "/coletor/recebimento/conferencia");
    // eslint-disable-next-line @typescript-eslint/no-explicit-any -- leitura antiga; sai com rpc_coletor_recebimento_resumo (plano das RPCs)
    (supabase as any).from("produto").select("id").eq("sku", sku).limit(1).then(({ data }: { data: { id: string }[] | null }) => {
      if (data && data.length > 0) {
        sessionStorage.setItem("coletor_consulta_produto_id", data[0].id);
        onNavigate("/coletor/consulta/produto/detalhe");
      }
    });
  };

  /** Vai para a tela final levando o que foi conferido e o que o banco respondeu. */
  const irParaFim = (p: { divergente: boolean; armazenagemAutomatica: boolean; offline: boolean }) => {
    gravarResultadoFinalizacao({
      movimentoId,
      numero: contexto?.numero ?? null,
      produtos: totais.produtos,
      unidades: totais.unidades,
      hus: totais.hus,
      divergentes: p.divergente ? Math.max(totais.divergentes, 1) : totais.divergentes,
      armazenagemAutomatica: p.armazenagemAutomatica,
      offline: p.offline,
    });
    onNavigate("/coletor/recebimento/concluido");
  };

  const handleFinalizar = async () => {
    if (!movimentoId || !usuarioId) return;
    setFinalizing(true);
    try {
      const offlineResult = await executeOffline("finalizar_conferencia_entrada_movimento", {
        p_tenant_id: tenantId,
        p_movimento_entrada_id: movimentoId,
        p_usuario: usuarioId,
      });
      if (!offlineResult.success) throw offlineResult.data;

      if (offlineResult.offline) {
        toast.info("Ação salva. Será enviada quando a conexão voltar.");
        irParaFim({ divergente: false, armazenagemAutomatica: false, offline: true });
        return;
      }

      const rpcResult = parseRpcResult(offlineResult.data);
      if (!rpcResult.sucesso) {
        result.showError(rpcResult, { context: "recebimento-finalizar" });
        return;
      }
      irParaFim({
        divergente: rpcResult.codigo === "CONFERENCIA_FINALIZADA_COM_DIVERGENCIA",
        armazenagemAutomatica: rpcResult.codigo === "CONFERENCIA_FINALIZADA_ARMAZENAGEM_AUTOMATICA",
        offline: false,
      });
    } catch (err) {
      result.showError(err, { context: "recebimento-finalizar" });
    } finally {
      setFinalizing(false);
    }
  };

  const cabecalho = contexto && (
    <section className="flex shrink-0 flex-col gap-0.5">
      <span className="font-mono text-heading-sm text-foreground">Movimento {contexto.numero}</span>
      {linhaParceiroNF(contexto) && <span className="text-body text-muted-foreground">{linhaParceiroNF(contexto)}</span>}
    </section>
  );

  if (loading) return (
    <ColetorLayout title="Resumo da conferência" onNavigate={onNavigate} showBack backPath="/coletor/recebimento/execucao">
      <div className="flex flex-col gap-3">
        <Skeleton className="h-16 w-full rounded-lg" />
        {[0, 1, 2].map((k) => <Skeleton key={k} className="h-[88px] w-full rounded-lg" />)}
      </div>
    </ColetorLayout>
  );

  if (itens.length === 0) return (
    <ColetorLayout title="Resumo da conferência" onNavigate={onNavigate} showBack backPath="/coletor/recebimento/execucao">
      <div className="flex flex-1 flex-col justify-center gap-3 text-center">
        <p className="text-heading-sm text-foreground">Nenhum item conferido neste movimento</p>
        <p className="text-body text-muted-foreground">Leia e confirme os produtos na conferência para ver o resumo.</p>
        <ActionButton onClick={() => onNavigate("/coletor/recebimento/execucao")} variant="secondary">
          Voltar à conferência
        </ActionButton>
      </div>
    </ColetorLayout>
  );

  const grupos = itens.reduce((acc, item) => {
    const key = item.codigo_hu || "__SEM_HU__";
    (acc[key] ||= []).push(item);
    return acc;
  }, {} as Record<string, ItemResumo[]>);
  // HUs primeiro, na ordem em que aparecem; "Sem HU" no fim
  const chaves = [...Object.keys(grupos).filter((k) => k !== "__SEM_HU__"), ...(grupos.__SEM_HU__ ? ["__SEM_HU__"] : [])];
  const nProdutos = (lista: ItemResumo[]) => {
    const q = new Set(lista.map((i) => i.sku)).size;
    return `${q} ${q === 1 ? "produto" : "produtos"}`;
  };

  return (
    <ColetorLayout title="Resumo da conferência" onNavigate={onNavigate} showBack backPath="/coletor/recebimento/execucao">
      <ResultDialog {...result.dialogProps} />
      <div className="flex min-h-0 flex-1 flex-col gap-4">
        {cabecalho}
        <dl className="grid shrink-0 grid-cols-3 gap-2">
          {[["Produtos", totais.produtos], ["Unidades", totais.unidades], ["HUs", totais.hus]].map(([r, v]) => (
            <div key={r} className="rounded-lg border border-border bg-card px-3 py-2">
              <dt className="text-body text-muted-foreground">{r}</dt>
              <dd className="text-heading text-foreground tabular-nums">{Number(v).toLocaleString("pt-BR")}</dd>
            </div>
          ))}
        </dl>

        <div className="flex min-h-0 flex-1 flex-col gap-2 overflow-y-auto">
          {chaves.map((k) => {
            const lista = grupos[k];
            const semHU = k === "__SEM_HU__";
            return (
              <section key={k} aria-label={semHU ? "Sem HU" : rotuloHU(k)} className="flex flex-col gap-2">
                <h2 className="mt-1 flex items-center gap-2 text-body font-medium text-foreground">
                  <Package className="h-5 w-5 text-muted-foreground" aria-hidden />
                  {semHU ? "Sem HU" : <span className="font-mono">{rotuloHU(k)}</span>}
                  <span className="text-muted-foreground">· {nProdutos(lista)}</span>
                </h2>
                {lista.map((item, idx) => (
                  <article key={item.tarefa_execucao_id || item.sku || idx} className="flex flex-col gap-0.5 rounded-lg border border-border bg-card px-4 py-3">
                    <div className="flex items-center gap-2">
                      <button
                        type="button"
                        className="min-h-[44px] font-mono text-body font-medium text-primary underline"
                        onClick={() => abrirProduto(item.sku)}
                      >
                        {item.sku}
                      </button>
                      {item.divergente && <StatusPill tone="danger">Divergente</StatusPill>}
                      <span className="flex-1" />
                      <span className="text-body font-medium text-foreground tabular-nums">
                        {Number(item.quantidade_executada).toLocaleString("pt-BR")} un.
                      </span>
                    </div>
                    <span className="truncate text-body text-muted-foreground">{item.descricao}</span>
                    {(item.lote || item.operador) && (
                      <span className="text-body text-muted-foreground">
                        {[item.lote ? `Lote ${item.lote}` : null, item.operador || null].filter(Boolean).join(" · ")}
                      </span>
                    )}
                  </article>
                ))}
              </section>
            );
          })}
        </div>

        <div className="flex shrink-0 flex-col gap-2">
          <ActionButton onClick={() => onNavigate("/coletor/recebimento/execucao")} variant="secondary">
            Voltar à conferência
          </ActionButton>
          <ActionButton onClick={handleFinalizar} loading={finalizing}>Finalizar conferência</ActionButton>
        </div>
      </div>
    </ColetorLayout>
  );
}
