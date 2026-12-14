import { useEffect, useState } from "react";
import { textoQuantidadeCaixas } from "@/lib/quantidadeCaixa";
import { ColetorLayout } from "@/components/coletor/ColetorLayout";
import { ActionButton } from "@/components/coletor/ActionButton";
import { toast } from "sonner";
import { Package } from "lucide-react";
import { Skeleton } from "@/components/ui/skeleton";
import { StatusPill } from "@/components/ds";
import { gravarHUEmUso, rotuloHU } from "@/modules/recebimento/huConferencia";
import {
  gravarResultadoFinalizacao, lerContextoMovimento, linhaParceiroNF, textoEncerrarHUs, totaisResumo,
} from "@/modules/recebimento/recebimentoColetor";
import { buscarResumoConferencia, type ResumoConferencia } from "@/modules/recebimento/recebimentoService";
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
  fator_caixa?: number | null;
  concluido_em: string | null;
  lote: string;
  /** Produto, para abrir a consulta sem buscar pelo SKU. */
  produto_id?: string;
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
  const [totaisServidor, setTotaisServidor] = useState<ResumoConferencia["totais"] | null>(null);
  const [husAbertas, setHusAbertas] = useState<ResumoConferencia["husAbertas"]>({ comItens: 0, vazias: 0 });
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
            fator_caixa: t.fator_caixa ?? null,
            concluido_em: null,
            lote: "",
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
      // Uma linha por produto em cada HU (Sem HU por último), com os totais do banco
      const resumo = await buscarResumoConferencia(movimentoId);
      setItens(resumo.grupos.flatMap((g) => g.produtos.map((p) => ({
        movimento_id: movimentoId,
        tarefa_execucao_id: `${g.codigo_hu ?? "sem-hu"}-${p.produto_id}`,
        sku: p.sku,
        descricao: p.descricao,
        operador: p.operadores.join(", "),
        codigo_hu: g.codigo_hu,
        quantidade_executada: p.quantidade,
        fator_caixa: p.fator_caixa ?? null,
        concluido_em: null,
        lote: p.lotes.join(", "),
        produto_id: p.produto_id,
      }))));
      setTotaisServidor(resumo.totais);
      setHusAbertas(resumo.husAbertas);
    } catch (err: unknown) {
      result.showError(err, { context: "recebimento-conferencia" });
    } finally {
      setLoading(false);
    }
  };

  const contexto = lerContextoMovimento(movimentoId);
  const totais = totaisServidor ?? totaisResumo(itens);
  const avisoHUs = textoEncerrarHUs(husAbertas.comItens, husAbertas.vazias);

  const abrirProduto = (item: ItemResumo) => {
    if (!item.produto_id) return;
    sessionStorage.setItem("coletor_consulta_produto_sku", item.sku);
    sessionStorage.setItem("coletor_consulta_produto_back", "/coletor/recebimento/conferencia");
    sessionStorage.setItem("coletor_consulta_produto_id", item.produto_id);
    onNavigate("/coletor/consulta/produto/detalhe");
  };

  /**
   * Vai para a tela final levando o que foi conferido e o que o banco respondeu.
   * Relê o resumo depois de finalizar: com divergência, para saber quantos produtos ficaram diferentes da NF
   * (inclusive os que ninguém leu; só o número, a conferência é cega); sem divergência, para saber se o
   * operador pode liberar a armazenagem pelo coletor (decidido só no banco).
   */
  const irParaFim = async (p: { divergente: boolean; armazenagemAutomatica: boolean; offline: boolean }) => {
    let divergentes = 0;
    let podeLiberarArmazenagem = false;
    let podeArmazenar = false;
    if (!p.offline) {
      try {
        const depois = await buscarResumoConferencia(movimentoId);
        if (p.divergente) divergentes = depois.totais.divergentes;
        podeLiberarArmazenagem = !p.divergente && depois.liberarArmazenagem.pode;
        podeArmazenar = depois.podeArmazenar;
      } catch {
        // sem o resumo novo, a tela final mostra o aviso sem o número e sem o botão de liberar
      }
    }
    // A HU em uso foi fechada pelo banco na finalização: a próxima conferência deste movimento começa sem HU
    if (!p.offline) gravarHUEmUso(movimentoId, null);
    gravarResultadoFinalizacao({
      movimentoId,
      numero: contexto?.numero ?? null,
      produtos: totais.produtos,
      unidades: totais.unidades,
      hus: totais.hus,
      divergentes,
      divergencia: p.divergente,
      // o banco encerra as HUs no mesmo instante da finalização (trg_mov_entrada_encerrar_hus)
      husFechadas: p.offline ? 0 : husAbertas.comItens,
      husDescartadas: p.offline ? 0 : husAbertas.vazias,
      armazenagemAutomatica: p.armazenagemAutomatica,
      offline: p.offline,
      podeLiberarArmazenagem,
      podeArmazenar,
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
        await irParaFim({ divergente: false, armazenagemAutomatica: false, offline: true });
        return;
      }

      const rpcResult = parseRpcResult(offlineResult.data);
      if (!rpcResult.sucesso) {
        result.showError(rpcResult, { context: "recebimento-finalizar" });
        return;
      }
      await irParaFim({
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
                      {item.produto_id ? (
                        <button
                          type="button"
                          className="min-h-[44px] font-mono text-body font-medium text-primary underline"
                          onClick={() => abrirProduto(item)}
                        >
                          {item.sku}
                        </button>
                      ) : (
                        <span className="font-mono text-body font-medium text-foreground">{item.sku}</span>
                      )}
                      <span className="flex-1" />
                      <span className="text-body font-medium text-foreground tabular-nums">
                        {textoQuantidadeCaixas(Number(item.quantidade_executada), item.fator_caixa)}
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
          {avisoHUs && (
            <p className="rounded-lg border border-warning/40 bg-warning/10 px-4 py-3 text-body text-foreground">
              Ao finalizar: {avisoHUs.charAt(0).toLowerCase()}{avisoHUs.slice(1)}
            </p>
          )}
          <ActionButton onClick={() => onNavigate("/coletor/recebimento/execucao")} variant="secondary">
            Voltar à conferência
          </ActionButton>
          <ActionButton onClick={handleFinalizar} loading={finalizing}>Finalizar conferência</ActionButton>
        </div>
      </div>
    </ColetorLayout>
  );
}
