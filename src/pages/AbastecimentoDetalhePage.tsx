import { Fragment, useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { ChevronDown, ChevronRight, MoreHorizontal, RefreshCw } from "lucide-react";
import { Button } from "@/components/ui/button";
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger } from "@/components/ui/dropdown-menu";
import { Skeleton } from "@/components/ui/skeleton";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { EmptyState, KpiCard, PageHeader, SectionCard, StatusPill } from "@/components/ds";
import { useIsMobile } from "@/hooks/use-mobile";
import { ACAO, usePodeExecutar } from "@/lib/acoesOperacao";
import { parseError } from "@/lib/errorMapper";
import { abastecimentoKeys, abastecimentoService, type TarefaDetalhe } from "@/lib/abastecimentoService";
import {
  CAMINHO, ETAPA_EXECUCAO, STATUS_ABAST, STATUS_TAREFA, TIPO_ABAST, seloEtapaTarefa, seloPrioridade, textoQuantidade,
} from "@/lib/abastecimentoExibicao";
import { formatDateTime, formatDateTimeShort } from "@/utils/dateTime";
import { CancelarAbastecimentoDialog } from "@/components/abastecimento/CancelarAbastecimentoDialog";

interface AbastecimentoDetalhePageProps {
  onNavigate: (path: string) => void;
  abastecimentoId: string;
}

const fmt = (n: number | null | undefined) => (n == null ? "—" : Number(n).toLocaleString("pt-BR"));

/** Tarefa da etapa atual: descida, abastecimento ou devolução. */
function etapaAtual(t: TarefaDetalhe): { status: string | null; responsavel: string | null } {
  if (t.etapa === "AGUARDANDO_DESCIDA") return { status: t.descer?.status ?? null, responsavel: t.descer?.responsavel ?? null };
  if (t.etapa === "AGUARDANDO_DEVOLUCAO") return { status: t.devolver?.status ?? null, responsavel: t.devolver?.responsavel ?? null };
  return { status: t.status, responsavel: t.responsavel };
}

const podeCancelarTarefa = (t: TarefaDetalhe) => {
  const { status } = etapaAtual(t);
  return (t.etapa === "AGUARDANDO_DESCIDA" || t.etapa === "PRONTA") && status !== "EM_ANDAMENTO" && status !== "PAUSADA";
};

function Historico({ t }: { t: TarefaDetalhe }) {
  if (t.execucoes.length === 0) return <p className="text-body-sm text-muted-foreground">Nenhuma etapa executada ainda.</p>;
  return (
    <ul className="space-y-1">
      {t.execucoes.map((e) => (
        <li key={e.execucao_id} className="flex flex-wrap gap-x-3 text-body-sm">
          <span className="tabular-nums text-muted-foreground">{formatDateTimeShort(e.concluido_em)}</span>
          <span className="font-medium">{ETAPA_EXECUCAO[e.etapa] ?? e.etapa}</span>
          {(e.de || e.para) && <span className="font-mono">{e.de ?? "—"} → {e.para ?? "—"}</span>}
          {e.hu && <span className="font-mono">{e.hu}</span>}
          {e.quantidade != null && <span className="tabular-nums">{fmt(e.quantidade)} un.</span>}
          <span className="text-muted-foreground">{e.sistema ? "Sistema" : e.usuario || "—"}</span>
        </li>
      ))}
    </ul>
  );
}

/** Detalhe do abastecimento: tarefas, etapa e histórico (rpc_abastecimento_detalhe). */
export function AbastecimentoDetalhePage({ onNavigate, abastecimentoId }: AbastecimentoDetalhePageProps) {
  const pode = usePodeExecutar();
  const podeCancelar = pode(ACAO.abastecimentoCancelar);
  const isMobile = useIsMobile();
  const queryClient = useQueryClient();
  const [abertas, setAbertas] = useState<Set<string>>(new Set());
  const [cancelar, setCancelar] = useState<{ tipo: "documento"; id: string } | { tipo: "tarefa"; id: string; descricao: string } | null>(null);

  const q = useQuery({
    queryKey: abastecimentoKeys.detalhe(abastecimentoId),
    queryFn: () => abastecimentoService.detalhe(abastecimentoId),
    refetchInterval: 15_000,
    staleTime: 0,
  });
  const atualizar = () => queryClient.invalidateQueries({ queryKey: abastecimentoKeys.todas });
  const alternar = (id: string) => setAbertas((s) => { const n = new Set(s); if (n.has(id)) n.delete(id); else n.add(id); return n; });

  const doc = q.data?.documento;
  const tarefas = q.data?.tarefas ?? [];
  const antigas = q.data?.tarefas_antigas ?? [];
  const aberto = doc && (doc.status === "GERADO" || doc.status === "EM_EXECUCAO");
  const concluidas = tarefas.filter((t) => t.etapa === "CONCLUIDA").length;
  const canceladas = tarefas.filter((t) => t.etapa === "CANCELADA").length;
  const aDevolver = tarefas.filter((t) => t.etapa === "AGUARDANDO_DEVOLUCAO").length;
  const planejado = tarefas.filter((t) => t.etapa !== "CANCELADA").reduce((s, t) => s + Number(t.quantidade), 0);
  const entregue = tarefas.reduce((s, t) => s + Number(t.entregue ?? 0), 0);

  if (q.error) {
    const p = parseError(q.error, "abastecimento-detalhe");
    return (
      <div className="flex flex-col gap-6 px-6 py-6">
        <PageHeader title="Abastecimento" actions={<Button variant="outline" size="sm" onClick={() => onNavigate("/atividades/abastecimento")}>Voltar</Button>} />
        <EmptyState title={p.title} description={p.instruction || "Volte à lista e abra de novo."} />
      </div>
    );
  }

  const status = doc ? STATUS_ABAST[doc.status] : null;

  return (
    <div className="flex flex-col gap-6 px-6 py-6">
      <PageHeader
        title={doc ? `Abastecimento ${TIPO_ABAST[doc.tipo]?.toLowerCase() ?? ""}` : "Abastecimento"}
        description={doc ? [doc.armazem, `gerado em ${formatDateTime(doc.criado_em)}`, doc.criado_por ? `por ${doc.criado_por}` : null, doc.observacao].filter(Boolean).join(" · ") : undefined}
        meta={status ? <StatusPill tone={status.tone}>{status.label}</StatusPill> : undefined}
        actions={(
          <>
            <Button variant="outline" size="sm" onClick={() => onNavigate("/atividades/abastecimento")}>Voltar</Button>
            <Button variant="outline" size="sm" onClick={atualizar} disabled={q.isFetching}>
              <RefreshCw className="h-4 w-4" aria-hidden />
              Atualizar
            </Button>
            {podeCancelar && aberto && (
              <Button variant="destructive" size="sm" onClick={() => setCancelar({ tipo: "documento", id: abastecimentoId })}>Cancelar abastecimento</Button>
            )}
          </>
        )}
      />

      <div className="grid grid-cols-2 gap-4 lg:grid-cols-4">
        <KpiCard label="Tarefas concluídas" value={q.isLoading ? "" : `${fmt(concluidas)}/${fmt(tarefas.length - canceladas)}`} context={canceladas ? `${fmt(canceladas)} canceladas` : undefined} loading={q.isLoading} />
        <KpiCard label="Unidades entregues" value={q.isLoading ? "" : `${fmt(entregue)}/${fmt(planejado)}`} loading={q.isLoading} />
        <KpiCard label="HUs a devolver" value={fmt(aDevolver)} tone={aDevolver > 0 ? "warning" : undefined} context="fora da posição" loading={q.isLoading} />
        <KpiCard label="Finalizado em" value={doc?.finalizado_em ? formatDateTimeShort(doc.finalizado_em) : "—"} loading={q.isLoading} />
      </div>

      <SectionCard title="Tarefas" flush>
        {isMobile ? (
          <div className="flex flex-col gap-2 p-4">
            {q.isLoading && Array.from({ length: 3 }).map((_, i) => <Skeleton key={i} className="h-28 w-full rounded-lg" />)}
            {!q.isLoading && tarefas.length === 0 && <EmptyState title="Sem tarefas" description="Este abastecimento não tem tarefas no fluxo com HU." />}
            {tarefas.map((t) => {
              const atual = etapaAtual(t);
              const selo = seloEtapaTarefa(t.etapa, atual.status);
              const aberta = abertas.has(t.tarefa_id);
              return (
                <div key={t.tarefa_id} className="rounded-lg border border-border bg-card p-4">
                  <div className="flex items-center justify-between gap-2">
                    <span className="font-mono text-body font-medium">{t.picking}</span>
                    <StatusPill tone={selo.tone}>{selo.label}</StatusPill>
                  </div>
                  <p className="mt-1 truncate text-body-sm"><span className="font-mono">{t.sku}</span> · {t.descricao}</p>
                  <p className="mt-1 text-body-sm tabular-nums">De <span className="font-mono">{t.origem}</span>{t.hu ? <> · <span className="font-mono">{t.hu}</span></> : null} · {textoQuantidade(t)}</p>
                  <div className="mt-2 flex items-center justify-between gap-2">
                    <span className="text-caption text-muted-foreground">{atual.responsavel || "Livre na fila"}</span>
                    <Button variant="ghost" size="sm" onClick={() => alternar(t.tarefa_id)}>{aberta ? "Ocultar histórico" : "Histórico"}</Button>
                  </div>
                  {aberta && <div className="mt-2 border-t border-border pt-2"><Historico t={t} /></div>}
                  {podeCancelar && podeCancelarTarefa(t) && (
                    <Button variant="outline" size="sm" className="mt-2 w-full" onClick={() => setCancelar({ tipo: "tarefa", id: t.tarefa_id, descricao: `${t.sku} → ${t.picking}` })}>Cancelar tarefa</Button>
                  )}
                </div>
              );
            })}
          </div>
        ) : (
          <div className="overflow-x-auto">
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead className="w-10"><span className="sr-only">Histórico</span></TableHead>
                  <TableHead className="text-caption font-medium text-muted-foreground">Picking</TableHead>
                  <TableHead className="text-caption font-medium text-muted-foreground">Produto</TableHead>
                  <TableHead className="text-caption font-medium text-muted-foreground">Origem</TableHead>
                  <TableHead className="text-caption font-medium text-muted-foreground">HU</TableHead>
                  <TableHead className="text-right text-caption font-medium text-muted-foreground">Quantidade</TableHead>
                  <TableHead className="text-right text-caption font-medium text-muted-foreground">Entregue</TableHead>
                  <TableHead className="text-caption font-medium text-muted-foreground">Caminho</TableHead>
                  <TableHead className="text-caption font-medium text-muted-foreground">Etapa</TableHead>
                  <TableHead className="text-caption font-medium text-muted-foreground">Com</TableHead>
                  <TableHead className="w-12"><span className="sr-only">Ações</span></TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {q.isLoading && Array.from({ length: 5 }).map((_, i) => (
                  <TableRow key={i}><TableCell colSpan={11}><Skeleton className="h-5 w-full" /></TableCell></TableRow>
                ))}
                {!q.isLoading && tarefas.length === 0 && (
                  <TableRow className="hover:bg-transparent">
                    <TableCell colSpan={11}><EmptyState title="Sem tarefas" description="Este abastecimento não tem tarefas no fluxo com HU." /></TableCell>
                  </TableRow>
                )}
                {tarefas.map((t) => {
                  const atual = etapaAtual(t);
                  const selo = seloEtapaTarefa(t.etapa, atual.status);
                  const prio = seloPrioridade(t.prioridade);
                  const aberta = abertas.has(t.tarefa_id);
                  return (
                    <Fragment key={t.tarefa_id}>
                      <TableRow className="text-body-sm hover:bg-muted/50">
                        <TableCell className="px-3 py-2">
                          <Button variant="ghost" size="icon" aria-label={aberta ? "Ocultar histórico" : "Ver histórico"} aria-expanded={aberta} onClick={() => alternar(t.tarefa_id)}>
                            {aberta ? <ChevronDown className="h-4 w-4" /> : <ChevronRight className="h-4 w-4" />}
                          </Button>
                        </TableCell>
                        <TableCell className="px-3 py-2">
                          <span className="font-mono">{t.picking}</span>
                          {prio && <span className="ml-2"><StatusPill tone={prio.tone}>{prio.label}</StatusPill></span>}
                        </TableCell>
                        <TableCell className="max-w-[260px] px-3 py-2">
                          <span className="font-mono">{t.sku}</span>
                          <span className="block truncate text-muted-foreground">{t.descricao}</span>
                        </TableCell>
                        <TableCell className="px-3 py-2">
                          <span className="font-mono">{t.origem}</span>
                          {t.atual_endereco_id !== t.origem_endereco_id && <span className="block text-caption text-muted-foreground">agora em <span className="font-mono">{t.atual}</span></span>}
                        </TableCell>
                        <TableCell className="px-3 py-2 font-mono">{t.hu || "—"}</TableCell>
                        <TableCell className="px-3 py-2 text-right tabular-nums">{textoQuantidade(t)}</TableCell>
                        <TableCell className="px-3 py-2 text-right tabular-nums">{fmt(t.entregue)}</TableCell>
                        <TableCell className="px-3 py-2">{CAMINHO[t.caminho] ?? t.caminho}</TableCell>
                        <TableCell className="px-3 py-2"><StatusPill tone={selo.tone}>{selo.label}</StatusPill></TableCell>
                        <TableCell className="px-3 py-2">{atual.responsavel || <span className="text-muted-foreground">Livre</span>}</TableCell>
                        <TableCell className="px-3 py-2">
                          {podeCancelar && podeCancelarTarefa(t) && (
                            <DropdownMenu>
                              <DropdownMenuTrigger asChild>
                                <Button variant="ghost" size="icon" aria-label="Ações da tarefa"><MoreHorizontal className="h-4 w-4" /></Button>
                              </DropdownMenuTrigger>
                              <DropdownMenuContent align="end">
                                <DropdownMenuItem className="text-danger focus:text-danger" onClick={() => setCancelar({ tipo: "tarefa", id: t.tarefa_id, descricao: `${t.sku} → ${t.picking}` })}>
                                  Cancelar tarefa
                                </DropdownMenuItem>
                              </DropdownMenuContent>
                            </DropdownMenu>
                          )}
                        </TableCell>
                      </TableRow>
                      {aberta && (
                        <TableRow className="hover:bg-transparent">
                          <TableCell />
                          <TableCell colSpan={10} className="px-3 pb-3 pt-0">
                            {t.motivo && <p className="mb-1 text-body-sm text-muted-foreground">{t.motivo}</p>}
                            <Historico t={t} />
                          </TableCell>
                        </TableRow>
                      )}
                    </Fragment>
                  );
                })}
              </TableBody>
            </Table>
          </div>
        )}
      </SectionCard>

      {antigas.length > 0 && (
        <SectionCard title="Tarefas da versão anterior" description="Geradas antes do abastecimento com HU. Seguem pela tela antiga até terminar.">
          <ul className="divide-y divide-border">
            {antigas.map((a) => (
              <li key={a.tarefa_id} className="flex flex-wrap gap-x-3 py-2 text-body-sm">
                <span className="font-mono">{a.sku}</span>
                <span className="font-mono">{a.origem ?? "—"} → {a.picking ?? "—"}</span>
                <span className="tabular-nums">{fmt(a.executada ?? 0)}/{fmt(a.quantidade)} un.</span>
                <span className="text-muted-foreground">{STATUS_TAREFA[a.status] ?? a.status}</span>
              </li>
            ))}
          </ul>
        </SectionCard>
      )}

      <CancelarAbastecimentoDialog
        alvo={cancelar}
        onFechar={() => setCancelar(null)}
        onCancelado={() => { setCancelar(null); atualizar(); }}
      />
    </div>
  );
}
