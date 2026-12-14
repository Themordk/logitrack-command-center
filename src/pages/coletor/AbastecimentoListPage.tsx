/**
 * Abastecimento no coletor: lista por etapa (Descer HU, Abastecer, Devolver HU) vinda só de
 * rpc_coletor_abast_listar. Quem está com cada tarefa, a contagem e o que o perfil pode fazer
 * chegam prontos do banco. Tocar seleciona; assumir e sair são do banco (rpc_coletor_abast_assumir/_sair).
 */
import { useEffect, useMemo, useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { ColetorLayout } from "@/components/coletor/ColetorLayout";
import { ActionButton } from "@/components/coletor/ActionButton";
import { StickyFooter } from "@/components/coletor/StickyFooter";
import { RefreshListButton } from "@/components/coletor/RefreshListButton";
import { ResultDialog } from "@/components/feedback/ResultDialog";
import { StatusPill } from "@/components/ds";
import { Skeleton } from "@/components/ui/skeleton";
import { useTenant } from "@/contexts/TenantContext";
import { useResultDialog } from "@/hooks/useResultDialog";
import { useFeedback } from "@/hooks/useFeedback";
import { cn } from "@/lib/utils";
import { abastecimentoKeys, abastecimentoService, type EtapaColetor, type ItemColetor } from "@/lib/abastecimentoService";
import { ETAPA_COLETOR, etapasVisiveis, seloPrioridade, textoQuantidade, textoResponsavel } from "@/lib/abastecimentoExibicao";
import {
  CHAVE_ETAPA_LISTA, ROTA_TAREFA_ABAST, guardarTarefa, limparTarefa, tarefaDaLista,
} from "@/modules/abastecimento/tarefaColetor";

interface Props { onNavigate: (path: string) => void; }

const ETAPAS: EtapaColetor[] = ["DESCER", "ABASTECER", "DEVOLVER"];
const COLUNAS = ["grid-cols-1", "grid-cols-1", "grid-cols-2", "grid-cols-3"];

function Cartao({ i, selecionado, onToque }: { i: ItemColetor; selecionado: boolean; onToque: () => void }) {
  const prio = seloPrioridade(i.prioridade);
  const resp = textoResponsavel(i);
  const principal = i.etapa_coletor === "DEVOLVER" ? (i.hu ?? i.atual) : i.etapa_coletor === "DESCER" ? i.origem : i.atual;
  return (
    <button
      type="button"
      onClick={onToque}
      aria-pressed={selecionado}
      className={cn("flex w-full flex-col gap-1 rounded-lg border bg-card p-4 text-left transition-colors", selecionado ? "border-primary" : "border-border")}
    >
      <span className="flex flex-wrap items-center gap-2">
        <span className="font-mono text-heading-sm text-foreground">{principal}</span>
        {prio && <StatusPill tone={prio.tone}>{prio.label}</StatusPill>}
        {i.staging_atrasada && <StatusPill tone="danger">Atrasada no staging</StatusPill>}
      </span>
      <span className="truncate text-body text-foreground">
        {i.etapa_coletor === "DEVOLVER"
          ? <>Estava em <span className="font-mono">{i.estava_em ?? i.origem}</span></>
          : <><span className="font-mono">{i.sku}</span> · para <span className="font-mono">{i.picking}</span></>}
      </span>
      <span className="flex flex-wrap gap-x-2 text-body tabular-nums">
        <span className={resp.tone === "success" ? "text-success" : "text-muted-foreground"}>{resp.texto}</span>
        {i.etapa_coletor !== "DEVOLVER" && <span className="text-muted-foreground">· {textoQuantidade(i)}</span>}
      </span>
    </button>
  );
}

export function AbastecimentoListPage({ onNavigate }: Props) {
  const { armazemId: armazemCtx } = useTenant();
  const armazemId = armazemCtx || localStorage.getItem("core_armazem_id");
  const queryClient = useQueryClient();
  const result = useResultDialog({ coletorMode: true });
  const feedback = useFeedback();
  const [etapa, setEtapa] = useState<EtapaColetor | null>(() => (sessionStorage.getItem(CHAVE_ETAPA_LISTA) as EtapaColetor) || null);
  const [selecionadoId, setSelecionadoId] = useState<string | null>(null);
  const [agindo, setAgindo] = useState<"assumir" | "sair" | null>(null);
  const online = typeof navigator === "undefined" || navigator.onLine;

  useEffect(() => { limparTarefa(); }, []);

  const q = useQuery({
    queryKey: abastecimentoKeys.coletor(armazemId ?? ""),
    queryFn: () => abastecimentoService.listarColetor(armazemId!),
    enabled: !!armazemId && online,
    refetchInterval: 15_000,
    staleTime: 5_000,
  });
  const dados = q.data;

  const abas = useMemo(() => {
    if (!dados) return [] as EtapaColetor[];
    const visiveis = etapasVisiveis(dados.permissoes, dados.config.modo);
    const cont = dados.contagem;
    return ETAPAS.filter((e) => visiveis.includes(e) || cont[e.toLowerCase() as keyof typeof cont] > 0);
  }, [dados]);

  // Etapa padrão: a primeira com tarefa; senão a primeira visível.
  const etapaAtiva: EtapaColetor | null = useMemo(() => {
    if (!dados || abas.length === 0) return null;
    if (etapa && abas.includes(etapa)) return etapa;
    const cont = dados.contagem;
    return abas.find((e) => cont[e.toLowerCase() as keyof typeof cont] > 0) ?? abas[0];
  }, [dados, abas, etapa]);

  const itens = (dados?.itens ?? [])
    .filter((i) => i.etapa_coletor === etapaAtiva)
    .sort((a, b) => Number(b.com_voce) - Number(a.com_voce));
  const selecionado = itens.find((i) => i.tarefa_acao_id === selecionadoId) ?? null;

  const escolherEtapa = (e: EtapaColetor) => {
    setEtapa(e);
    setSelecionadoId(null);
    try { sessionStorage.setItem(CHAVE_ETAPA_LISTA, e); } catch { /* nada */ }
  };

  const recarregar = async () => { await queryClient.invalidateQueries({ queryKey: abastecimentoKeys.coletor(armazemId ?? "") }); };

  const abrir = async () => {
    if (!selecionado || !dados) return;
    setAgindo("assumir");
    try {
      if (!selecionado.com_voce) await abastecimentoService.assumir(selecionado.tarefa_acao_id);
      guardarTarefa(tarefaDaLista(selecionado, dados.config.staging));
      onNavigate(ROTA_TAREFA_ABAST);
    } catch (e) {
      feedback.error();
      result.showError(e, { context: "abastecimento-assumir" });
      void recarregar();
    } finally {
      setAgindo(null);
    }
  };

  const sair = async () => {
    if (!selecionado) return;
    setAgindo("sair");
    try {
      await abastecimentoService.sair(selecionado.tarefa_acao_id);
      setSelecionadoId(null);
      await recarregar();
    } catch (e) {
      feedback.error();
      result.showError(e, { context: "abastecimento-sair" });
    } finally {
      setAgindo(null);
    }
  };

  const contagem = (e: EtapaColetor) => dados?.contagem[e.toLowerCase() as keyof typeof dados.contagem] ?? 0;
  const semPermissao = dados && !dados.permissoes.descer_hu && !dados.permissoes.abastecer && !dados.permissoes.devolver_hu;
  const comOutro = selecionado && !selecionado.com_voce && !!selecionado.com;

  return (
    <ColetorLayout title="Abastecimento" onNavigate={onNavigate} showBack backPath="/coletor/movimentos">
      <ResultDialog {...result.dialogProps} />

      {!online && (
        <p role="status" className="rounded-lg border border-warning/40 bg-warning/10 p-3 text-body text-foreground">
          O abastecimento precisa de conexão. Aguarde o sinal voltar.
        </p>
      )}

      {!armazemId ? (
        <p className="rounded-lg border border-border bg-card p-4 text-body text-foreground">Escolha o armazém nas configurações do coletor.</p>
      ) : q.isLoading ? (
        <div className="flex flex-col gap-3" aria-busy="true" aria-label="Carregando tarefas">
          <Skeleton className="h-12 w-full rounded-md" />
          <Skeleton className="h-24 w-full rounded-lg" />
          <Skeleton className="h-24 w-full rounded-lg" />
        </div>
      ) : q.error ? (
        <div className="flex flex-col gap-3 rounded-lg border border-danger/40 bg-danger/10 p-4">
          <p className="text-body text-foreground">Não foi possível carregar as tarefas. Confira a conexão e tente de novo.</p>
          <ActionButton variant="secondary" onClick={() => void q.refetch()}>Tentar de novo</ActionButton>
        </div>
      ) : semPermissao ? (
        <p className="rounded-lg border border-border bg-card p-4 text-body text-foreground">
          Seu perfil não tem nenhuma etapa do abastecimento. Peça ao administrador em Perfis de Acesso.
        </p>
      ) : (
        <div className="flex flex-1 flex-col gap-3">
          <div className="flex items-center gap-2">
            <div className={cn("grid flex-1 gap-2", COLUNAS[abas.length] ?? "grid-cols-3")} role="tablist" aria-label="Etapa">
              {abas.map((e) => (
                <button
                  key={e}
                  type="button"
                  role="tab"
                  aria-selected={etapaAtiva === e}
                  onClick={() => escolherEtapa(e)}
                  className={cn(
                    "flex h-12 items-center justify-center gap-1 rounded-md border px-2 text-body font-medium transition-colors",
                    etapaAtiva === e ? "border-primary bg-primary/10 text-primary" : "border-border bg-card text-foreground",
                  )}
                >
                  <span className="truncate">{ETAPA_COLETOR[e].acao}</span>
                  <span className="tabular-nums">({contagem(e)})</span>
                </button>
              ))}
            </div>
            <RefreshListButton onRefresh={recarregar} />
          </div>

          {dados?.config.modo !== "DIRETO" && etapaAtiva === "DESCER" && dados?.config.staging && (
            <p className="text-body text-muted-foreground">Staging: <span className="font-mono text-foreground">{dados.config.staging}</span></p>
          )}

          {itens.length === 0 ? (
            <p className="rounded-lg border border-border bg-card p-4 text-body text-muted-foreground">
              {etapaAtiva === "DEVOLVER"
                ? "Nenhuma HU para devolver. Elas aparecem quando sobra produto depois de abastecer."
                : etapaAtiva === "DESCER"
                  ? "Nenhuma HU para descer. Elas aparecem quando o gestor gera o abastecimento."
                  : "Nenhuma tarefa para abastecer. Elas aparecem quando o gestor gera o abastecimento."}
            </p>
          ) : (
            <div className="flex flex-col gap-2">
              {itens.map((i) => (
                <Cartao key={i.tarefa_acao_id} i={i} selecionado={selecionadoId === i.tarefa_acao_id}
                  onToque={() => setSelecionadoId((s) => (s === i.tarefa_acao_id ? null : i.tarefa_acao_id))} />
              ))}
            </div>
          )}

          {selecionado && (
            <StickyFooter>
              <div className="flex flex-col gap-2">
                {selecionado.com_voce && (
                  <ActionButton variant="secondary" onClick={sair} loading={agindo === "sair"} disabled={!!agindo || !online}>
                    Sair da etapa
                  </ActionButton>
                )}
                <ActionButton onClick={abrir} loading={agindo === "assumir"} disabled={!!agindo || !online || !!comOutro}>
                  {comOutro ? `Com ${selecionado.com}` : selecionado.com_voce ? "Continuar" : ETAPA_COLETOR[selecionado.etapa_coletor].label}
                </ActionButton>
              </div>
            </StickyFooter>
          )}
        </div>
      )}
    </ColetorLayout>
  );
}
