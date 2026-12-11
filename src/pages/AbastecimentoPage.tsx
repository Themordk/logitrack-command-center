import { useState } from "react";
import { keepPreviousData, useQuery, useQueryClient } from "@tanstack/react-query";
import { Plus, RefreshCw } from "lucide-react";
import { Button } from "@/components/ui/button";
import { EmptyState, KpiCard, PageHeader, SectionCard, StatusPill } from "@/components/ds";
import { useTenant } from "@/contexts/TenantContext";
import { ACAO, usePodeExecutar } from "@/lib/acoesOperacao";
import { parseError } from "@/lib/errorMapper";
import { abastecimentoKeys, abastecimentoService } from "@/lib/abastecimentoService";
import { MODO, POR_PAGINA_DOCS, guardarPedidoGeracao, statusDoFiltro, textoRegras, type FiltrosDocumentos } from "@/lib/abastecimentoExibicao";
import { DocumentosAbastecimento } from "@/components/abastecimento/DocumentosAbastecimento";
import { CancelarAbastecimentoDialog } from "@/components/abastecimento/CancelarAbastecimentoDialog";


interface AbastecimentoPageProps {
  onNavigate?: (path: string) => void;
}

const fmt = (n: number | null | undefined) => (n == null ? "—" : Number(n).toLocaleString("pt-BR"));
const pct = (n: number | null | undefined) => (n == null ? "—" : Number(n).toLocaleString("pt-BR", { maximumFractionDigits: 1 }));

/**
 * Abastecimento: indicadores e documentos (rpc_abastecimento_painel) e o resumo das necessidades
 * (rpc_abastecimento_necessidades). Sem lista de pickings: o que dá para abastecer está na geração; falta de saldo no
 * pulmão é só um número (decisão de compras/reposição); só os barrados por regra do picking aparecem, agrupados por motivo.
 */
export function AbastecimentoPage({ onNavigate }: AbastecimentoPageProps) {
  const { armazemId, armazemNome } = useTenant();
  const pode = usePodeExecutar();
  const podeGerar = pode(ACAO.abastecimentoGerar);
  const podeCancelar = pode(ACAO.abastecimentoCancelar);
  const queryClient = useQueryClient();
  const [filtros, setFiltros] = useState<FiltrosDocumentos>({ status: "ABERTOS", tipo: "TODOS", dataDe: "", dataAte: "", pagina: 0 });
  const [cancelarId, setCancelarId] = useState<string | null>(null);

  const painel = useQuery({
    queryKey: abastecimentoKeys.painel(armazemId ?? "", filtros),
    queryFn: () => abastecimentoService.painel({
      armazemId: armazemId!, status: statusDoFiltro(filtros.status), tipo: filtros.tipo === "TODOS" ? null : filtros.tipo,
      dataDe: filtros.dataDe, dataAte: filtros.dataAte, limit: POR_PAGINA_DOCS, offset: filtros.pagina * POR_PAGINA_DOCS,
    }),
    enabled: !!armazemId,
    placeholderData: keepPreviousData,
    refetchInterval: 30_000,
    staleTime: 10_000,
  });
  const nec = useQuery({
    queryKey: abastecimentoKeys.necessidades(armazemId ?? ""),
    queryFn: () => abastecimentoService.necessidades(armazemId!),
    enabled: !!armazemId,
    refetchInterval: 60_000,
    staleTime: 30_000,
  });
  const ind = painel.data?.indicadores;
  const regras = nec.data ? textoRegras(nec.data.por_regra) : null;
  const usaStaging = ind ? ind.modo !== "DIRETO" : false;

  const atualizar = () => queryClient.invalidateQueries({ queryKey: abastecimentoKeys.todas });
  const abrir = (id: string) => onNavigate?.(`/atividades/abastecimento/${id}/tarefas`);
  const gerar = () => {
    guardarPedidoGeracao({ tipo: "CORRETIVO", pickings: [] });
    onNavigate?.("/atividades/abastecimento/gerar");
  };

  const contexto = [
    armazemNome,
    ind ? `modo ${MODO[ind.modo].toLowerCase()}` : null,
    ind && usaStaging ? (ind.staging ? `staging ${ind.staging}` : "sem staging configurado") : null,
  ].filter(Boolean).join(" · ");

  if (!armazemId) {
    return (
      <div className="flex flex-col gap-6 px-6 py-6">
        <PageHeader title="Abastecimento" />
        <EmptyState title="Escolha um armazém" description="O abastecimento é por armazém. Selecione o armazém no topo da tela." />
      </div>
    );
  }

  const erro = painel.error ? parseError(painel.error, "abastecimento-painel") : null;

  return (
    <div className="flex flex-col gap-6 px-6 py-6">
      <PageHeader
        title="Abastecimento"
        description={contexto || undefined}
        actions={(
          <>
            <Button variant="outline" size="sm" onClick={atualizar} disabled={painel.isFetching}>
              <RefreshCw className="h-4 w-4" aria-hidden />
              Atualizar
            </Button>
            {podeGerar && (
              <Button size="sm" onClick={gerar}>
                <Plus className="h-4 w-4" aria-hidden />
                Gerar abastecimento
              </Button>
            )}
          </>
        )}
      />

      {erro ? (
        <EmptyState title={erro.title} description={erro.instruction || "Atualize a página."} />
      ) : (
        <div className="grid grid-cols-2 gap-4 lg:grid-cols-6">
          <KpiCard
            label="Prontos para abastecer"
            value={fmt(nec.data?.prontos)}
            context={nec.data ? `${fmt(nec.data.sem_saldo_pulmao)} sem saldo no pulmão` : "no mínimo ou abaixo, com origem no pulmão"}
            hint="Pickings no mínimo ou abaixo que a geração consegue atender agora. Sem saldo no pulmão é falta de estoque: avise compras ou reposição."
            tone={nec.data && nec.data.prontos > 0 ? "warning" : undefined}
            loading={nec.isLoading}
            onClick={podeGerar ? gerar : undefined}
          />
          <KpiCard
            label="Tarefas abertas"
            value={fmt(ind?.tarefas_abertas)}
            context={ind ? `${fmt(ind.prontas)} prontas${usaStaging ? ` · ${fmt(ind.aguardando_descida)} a descer` : ""}` : undefined}
            loading={painel.isLoading}
          />
          <KpiCard
            label="HUs a devolver"
            value={fmt(ind?.aguardando_devolucao)}
            context="fora da posição, aguardando voltar ao pulmão"
            tone={ind && ind.aguardando_devolucao > 0 ? "warning" : undefined}
            loading={painel.isLoading}
          />
          {usaStaging ? (
            <KpiCard
              label="HUs no staging"
              value={fmt(ind?.hus_staging)}
              context={ind ? (ind.hus_staging_atrasadas > 0
                ? `${fmt(ind.hus_staging_atrasadas)} acima de ${fmt(ind.prazo_staging_min)} min`
                : `prazo de ${fmt(ind.prazo_staging_min)} min`) : undefined}
              tone={ind?.hus_staging_atrasadas ? "danger" : ind?.hus_staging_atencao ? "warning" : undefined}
              loading={painel.isLoading}
            />
          ) : (
            <KpiCard label="HUs abertas no pulmão" value={fmt(ind?.hus_abertas_pulmao)} context="HU com sobra de abastecimento" loading={painel.isLoading} />
          )}
          <KpiCard
            label="HU inteira ao picking"
            value={pct(ind?.pct_hu_inteira_7d)}
            unit={ind?.pct_hu_inteira_7d == null ? undefined : "%"}
            context="das tarefas concluídas, últimos 7 dias"
            hint="Quanto maior, menos HU volta ao pulmão depois do abastecimento."
            loading={painel.isLoading}
          />
          <KpiCard
            label="Posições liberadas hoje"
            value={fmt(ind?.posicoes_liberadas_hoje)}
            context="pulmões vazios por HU levada inteira"
            loading={painel.isLoading}
          />
        </div>
      )}

      {regras && (
        <section className="flex flex-wrap items-center gap-3 rounded-lg border border-warning/25 bg-warning/10 p-4" role="status">
          <StatusPill tone="warning">Regra do picking</StatusPill>
          <p className="min-w-0 flex-1 text-body-sm text-foreground">{regras}</p>
          {podeGerar && <Button variant="outline" size="sm" onClick={gerar}>Ver na geração</Button>}
        </section>
      )}

      <SectionCard title="Abastecimentos" flush>
        <div className="p-4">
          <DocumentosAbastecimento
            filtros={filtros}
            onFiltros={setFiltros}
            documentos={painel.data?.documentos ?? []}
            total={painel.data?.total ?? 0}
            carregando={painel.isLoading}
            podeCancelar={podeCancelar}
            onAbrir={abrir}
            onCancelar={setCancelarId}
          />
        </div>
      </SectionCard>

      <CancelarAbastecimentoDialog
        alvo={cancelarId ? { tipo: "documento", id: cancelarId } : null}
        onFechar={() => setCancelarId(null)}
        onCancelado={() => { setCancelarId(null); atualizar(); }}
      />
    </div>
  );
}
