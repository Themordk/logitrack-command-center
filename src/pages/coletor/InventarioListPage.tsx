import { useCallback, useEffect, useState } from "react";
import { supabase } from "@/integrations/supabase/client";
import { ColetorLayout } from "@/components/coletor/ColetorLayout";
import { ActionButton } from "@/components/coletor/ActionButton";
import { toast } from "sonner";
import { useOfflineCache } from "@/hooks/useOfflineCache";
import { useOffline } from "@/contexts/OfflineContext";
import { useOfflineAction } from "@/hooks/useOfflineAction";
import { RefreshListButton } from "@/components/coletor/RefreshListButton";
import { useResultDialog } from "@/hooks/useResultDialog";
import { ResultDialog } from "@/components/feedback/ResultDialog";
import { StatusPill } from "@/components/ds";
import { Skeleton } from "@/components/ui/skeleton";
import { InventarioColetorCard } from "@/components/coletor/InventarioColetorCard";
import { fetchCardsInventario, type InventarioCardColetor } from "@/modules/inventario/inventarioColetorLista";
import { buscarAtribuicoesInventario, type AtribuicaoInventario } from "@/lib/inventarioAtribuicoes";
import { useSairEtapaColetor } from "@/hooks/useSairEtapaColetor";
import type { ParamsSair, ResultadoSair } from "@/lib/sairEtapaService";
import {
  chaveCacheSituacao, guardarEscopo, guardarRodada, guardarTipoInventario, inventarioEnderecoService, type SituacaoInventario,
} from "@/modules/inventario/inventarioEndereco.service";


interface Props { onNavigate: (path: string) => void; }

type InventarioResumo = InventarioCardColetor;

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
    // Dados dos cards numa chamada só (tipo de execução, escopo, andamento); se falhar, a lista abre sem eles
    try {
      const cards = await fetchCardsInventario(inventarios.map((inv) => inv.id));
      for (const inv of inventarios) inv.card = cards[inv.id];
    } catch { /* cards só enriquecem */ }
    return inventarios;
  }, []);

  const { data, loading, isFromCache, error, refetch } = useOfflineCache<InventarioResumo[]>(
    `inventarios_cards_v3_${empresaId}`,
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

  // Inventário por endereço (geral, produto, grupo, subgrupo): a situação vem do banco (rpc_coletor_inventario_enderecos_situacao);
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
    guardarEscopo(sit.inventario.escopo);
    guardarTipoInventario(sit.inventario.tipo_inventario);
    onNavigate("/coletor/inventario/enderecos");
    return true;
  };

  const handleIniciarClick = async () => {
    if (!selectedId) return;
    const inv = inventarios.find((i) => i.id === selectedId);
    // Geral, produto, grupo e subgrupo por endereço vão direto para a escolha do endereço
    if (inv && (inv.tipo_inventario === "GERAL" || inv.card?.modalidade_apuracao)) {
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

      // Contagem sem endereço (inventário GERAL antigo, sem forma de apurar)
      const isContagemLivre = tarefas.length === 1 && tarefas[0]?.status === "CONTAGEM_LIVRE";

      sessionStorage.setItem("coletor_inventario_id", selectedId);
      sessionStorage.setItem("coletor_inventario_numero", String(inv.numero_inventario));
      sessionStorage.setItem("coletor_inventario_contagem", String(contagem));

      if (isContagemLivre) {
        sessionStorage.setItem("coletor_inventario_modo", "CONTAGEM_LIVRE");
        result.showSuccess(`Inventário #${inv.numero_inventario}: contagem sem endereço iniciada.`, {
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



  return (
    <ColetorLayout title="Inventário" onNavigate={onNavigate} showBack backPath="/coletor/home">
      <div className="flex flex-col gap-3 flex-1 min-h-0">
        <div className="flex items-center justify-between gap-2 shrink-0">
          <div className="flex items-center gap-2 min-w-0">
            <p className="truncate text-body text-muted-foreground">Toque num inventário para ver os detalhes</p>
            {isFromCache && <StatusPill tone="warning" className="h-7 shrink-0 text-body">Sem sinal</StatusPill>}
          </div>
          <RefreshListButton onRefresh={loadInventarios} />
        </div>

        {loading ? (
          <div className="flex flex-col gap-2">
            {Array.from({ length: 3 }, (_, i) => <Skeleton key={i} className="h-36 w-full rounded-lg" />)}
          </div>
        ) : inventarios.length === 0 ? (
          <div className="flex flex-1 items-center justify-center px-4 text-center">
            <p className="text-body text-muted-foreground">Nenhum inventário em contagem. Os inventários aparecem aqui quando o gestor libera a contagem.</p>
          </div>
        ) : (
          <div className="flex flex-col gap-2 flex-1 min-h-0 overflow-y-auto">
            {inventarios.map((inv) => {
              const at = atribuicoes[inv.id];
              return (
                <InventarioColetorCard
                  key={inv.id}
                  inv={inv}
                  operadorNome={at?.operador_nome ?? null}
                  atribuidoAoUsuario={!!at?.atribuido_ao_usuario}
                  mostrarDisponivel={isOnline}
                  selecionado={selectedId === inv.id}
                  onClick={() => setSelectedId(selectedId === inv.id ? null : inv.id)}
                />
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
            {atribSel?.atribuido_ao_usuario ? "Continuar contagem" : "Iniciar contagem"}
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
