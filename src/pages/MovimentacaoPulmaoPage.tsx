/**
 * Atividades › Movimentação de pulmão.
 * Resumo da ocupação do pulmão, sugestão de consolidação (juntar HUs pela metade do mesmo produto e lote),
 * geração de ordens com tarefas para o coletor, acompanhamento, cancelamento e indicadores.
 * Tudo vem de rpc_movimentacao_*: a tela não calcula ocupação nem decide o que pode ser juntado.
 */
import { useMemo, useState } from "react";
import { keepPreviousData, useQuery, useQueryClient } from "@tanstack/react-query";
import { RefreshCw, Settings2 } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { Skeleton } from "@/components/ui/skeleton";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Sheet, SheetContent, SheetDescription, SheetHeader, SheetTitle } from "@/components/ui/sheet";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { EmptyState, KpiCard, PageHeader, SectionCard, StatusPill } from "@/components/ds";
import { ArmazemConfigModal } from "@/components/armazem/ArmazemConfigModal";
import { useTenant } from "@/contexts/TenantContext";
import { usePermissions } from "@/contexts/PermissionsContext";
import { parseError } from "@/lib/errorMapper";
import { dataLocalISO } from "@/lib/dateUtils";
import { formatDate, formatDateTime } from "@/utils/dateTime";
import {
  movimentacaoKeys, movimentacaoService, novoIdOperacao,
  type GrupoConsolidacao, type OrdemGerada, type OrdemPainel, type StatusOrdem, type TarefaOrdemDetalhe,
} from "@/lib/movimentacaoService";
import { ACAO_ORDEM, ETAPA_TAREFA_MOV, PRIORIDADE_MOV, STATUS_ORDEM, TIPO_ORDEM, n, pct } from "@/lib/movimentacaoExibicao";
import { EVENTO_HU_LABEL } from "@/lib/huExibicao";

interface Props { onNavigate?: (path: string) => void; }

type Aba = "sugestao" | "ordens" | "indicadores";
const TAMANHO_PAGINA = 50;
const LIMITES = [30, 40, 50, 60, 70, 80];

/** Diálogo de motivo obrigatório (cancelar ordem, cancelar tarefa, devolver HU). */
function MotivoDialog({ alvo, onFechar, onConfirmar }: {
  alvo: { titulo: string; descricao: string; acao: string } | null;
  onFechar: () => void;
  onConfirmar: (motivo: string) => Promise<void>;
}) {
  const [motivo, setMotivo] = useState("");
  const [enviando, setEnviando] = useState(false);
  const fechar = () => { if (!enviando) { setMotivo(""); onFechar(); } };
  return (
    <Dialog open={!!alvo} onOpenChange={(v) => !v && fechar()}>
      <DialogContent className="sm:max-w-md">
        <DialogHeader>
          <DialogTitle>{alvo?.titulo}</DialogTitle>
          <DialogDescription>{alvo?.descricao}</DialogDescription>
        </DialogHeader>
        <div className="space-y-1.5">
          <Label htmlFor="mov-motivo" className="text-body-sm font-medium">Motivo</Label>
          <Textarea id="mov-motivo" value={motivo} onChange={(e) => setMotivo(e.target.value)} rows={3} maxLength={300} placeholder="Ex.: pulmão de destino interditado" />
          <p className="text-caption text-muted-foreground">Fica no histórico da ordem e da HU.</p>
        </div>
        <DialogFooter>
          <Button variant="outline" onClick={fechar} disabled={enviando}>Voltar</Button>
          <Button variant="destructive" disabled={enviando || motivo.trim().length < 3}
            onClick={async () => { setEnviando(true); try { await onConfirmar(motivo.trim()); setMotivo(""); } finally { setEnviando(false); } }}>
            {alvo?.acao}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

export function MovimentacaoPulmaoPage({ onNavigate: _onNavigate }: Props) {
  const { armazemId, armazemNome, empresaId } = useTenant();
  const { can } = usePermissions();
  // Ações da tela (módulos criados pela migration de movimentos do pulmão, fora do seed das ações da Operação).
  const podeGerar = can("web.atividades.movimentacao.gerar", "EXECUTE");
  const podeCancelar = can("web.atividades.movimentacao.cancelar", "EXECUTE");
  const podeConfig = can("web.armazem.armazens", "READ");
  const queryClient = useQueryClient();

  const [aba, setAba] = useState<Aba>("sugestao");
  const [limite, setLimite] = useState<number | null>(null);
  const [selecionados, setSelecionados] = useState<Set<string>>(new Set());
  const [atribuirA, setAtribuirA] = useState<string>("TODOS");
  const [prioridade, setPrioridade] = useState<"NORMAL" | "ALTA" | "URGENTE">("NORMAL");
  const [observacao, setObservacao] = useState("");
  const [gerando, setGerando] = useState(false);
  const [recusados, setRecusados] = useState<OrdemGerada["recusados"] | null>(null);
  const [statusFiltro, setStatusFiltro] = useState<StatusOrdem | "TODAS">("TODAS");
  const [pagina, setPagina] = useState(1);
  const [ordemAberta, setOrdemAberta] = useState<string | null>(null);
  const [motivoAlvo, setMotivoAlvo] = useState<{ tipo: "ordem" | "tarefa" | "devolver"; id: string; titulo: string; descricao: string; acao: string } | null>(null);
  const [configAberta, setConfigAberta] = useState(false);
  const hoje = dataLocalISO();
  const seteDias = dataLocalISO(new Date(Date.now() - 6 * 86_400_000));

  const resumo = useQuery({
    queryKey: movimentacaoKeys.resumo(armazemId ?? ""),
    queryFn: () => movimentacaoService.resumo(armazemId!),
    enabled: !!armazemId, refetchInterval: 60_000, staleTime: 30_000,
  });
  const filtrosSug = limite ? { ocupacao_max_pct: limite } : {};
  const sugestao = useQuery({
    queryKey: movimentacaoKeys.sugestao(armazemId ?? "", filtrosSug),
    queryFn: () => movimentacaoService.sugerir(armazemId!, filtrosSug),
    enabled: !!armazemId && aba === "sugestao", staleTime: 30_000,
  });
  const operadores = useQuery({
    queryKey: movimentacaoKeys.operadores(),
    queryFn: () => movimentacaoService.operadores(),
    enabled: !!armazemId && podeGerar, staleTime: 5 * 60_000,
  });
  const painel = useQuery({
    queryKey: movimentacaoKeys.painel(armazemId ?? "", statusFiltro, pagina),
    queryFn: () => movimentacaoService.painel(armazemId!, statusFiltro === "TODAS" ? null : statusFiltro, pagina, TAMANHO_PAGINA),
    enabled: !!armazemId && aba === "ordens", placeholderData: keepPreviousData, refetchInterval: 30_000,
  });
  const indicadores = useQuery({
    queryKey: movimentacaoKeys.indicadores(armazemId ?? "", seteDias, hoje),
    queryFn: () => movimentacaoService.indicadores(armazemId!, seteDias, hoje),
    enabled: !!armazemId && aba === "indicadores",
  });
  const detalhe = useQuery({
    queryKey: movimentacaoKeys.detalhe(ordemAberta ?? ""),
    queryFn: () => movimentacaoService.detalhe(ordemAberta!),
    enabled: !!ordemAberta, refetchInterval: 20_000,
  });

  const grupos = sugestao.data?.grupos ?? [];
  const chave = (g: GrupoConsolidacao) => g.hu_destino.hu_id;
  const escolhidos = grupos.filter((g) => selecionados.has(chave(g)));
  const posicoesEscolhidas = escolhidos.reduce((s, g) => s + g.posicoes_liberadas, 0);
  const todos = grupos.length > 0 && escolhidos.length === grupos.length;

  const atualizar = () => queryClient.invalidateQueries({ queryKey: movimentacaoKeys.todas });

  const gerar = async () => {
    if (!armazemId || escolhidos.length === 0) return;
    setGerando(true);
    try {
      const r = await movimentacaoService.gerar({
        armazemId, tipo: "CONSOLIDACAO", idOperacao: novoIdOperacao(), prioridade,
        atribuirA: atribuirA === "TODOS" ? null : atribuirA, observacao: observacao.trim() || null,
        itens: escolhidos.flatMap((g) => g.hus_origem.map((o) => ({ acao: "JUNTAR" as const, hu_origem_id: o.hu_id, hu_destino_id: g.hu_destino.hu_id }))),
      });
      if (r.ordem_id) toast.success(`Ordem ${r.numero} gerada com ${r.tarefas?.length ?? 0} tarefas.`, { description: "As tarefas já aparecem no coletor em Tarefas de movimentação." });
      if (r.recusados.length > 0) setRecusados(r.recusados);
      setSelecionados(new Set());
      setObservacao("");
      await atualizar();
    } catch (e) {
      const p = parseError(e, "movimentacao-gerar");
      toast.error(p.title, { description: p.details || p.instruction || undefined });
    } finally {
      setGerando(false);
    }
  };

  const confirmarMotivo = async (motivo: string) => {
    if (!motivoAlvo) return;
    try {
      const msg = motivoAlvo.tipo === "ordem"
        ? (await movimentacaoService.cancelar(motivoAlvo.id, motivo, novoIdOperacao())).mensagem
        : motivoAlvo.tipo === "tarefa"
          ? await movimentacaoService.cancelarTarefa(motivoAlvo.id, motivo)
          : await movimentacaoService.devolverOrigem(motivoAlvo.id, motivo);
      toast.success(msg || "Feito.");
      setMotivoAlvo(null);
      await atualizar();
    } catch (e) {
      const p = parseError(e, `movimentacao-${motivoAlvo.tipo}`);
      toast.error(p.title, { description: p.details || p.instruction || undefined });
    }
  };

  if (!armazemId) {
    return (
      <div className="flex flex-col gap-6 px-6 py-6">
        <PageHeader title="Movimentação de pulmão" />
        <EmptyState title="Escolha um armazém" description="A movimentação é por armazém. Selecione o armazém no topo da tela." />
      </div>
    );
  }

  const r = resumo.data;
  const erroResumo = resumo.error ? parseError(resumo.error, "movimentacao-resumo") : null;

  return (
    <div className="flex flex-col gap-6 px-6 py-6">
      <PageHeader
        title="Movimentação de pulmão"
        description={[armazemNome, r ? `${n(r.pulmoes)} pulmões · ${n(r.hus_armazenadas)} HUs armazenadas` : null].filter(Boolean).join(" · ") || undefined}
        actions={(
          <>
            {podeConfig && (
              <Button variant="outline" size="sm" onClick={() => setConfigAberta(true)}>
                <Settings2 className="h-4 w-4" aria-hidden />
                Regras do pulmão
              </Button>
            )}
            <Button variant="outline" size="sm" onClick={atualizar} disabled={resumo.isFetching}>
              <RefreshCw className="h-4 w-4" aria-hidden />
              Atualizar
            </Button>
          </>
        )}
      />

      {erroResumo ? (
        <EmptyState title={erroResumo.title} description={erroResumo.instruction || "Atualize a página."} />
      ) : (
        <div className="grid grid-cols-2 gap-4 lg:grid-cols-6">
          <KpiCard label="Posições liberáveis" value={n(r?.posicoes_liberaveis)} loading={resumo.isLoading}
            context="juntando HUs do mesmo produto e lote" tone={r && r.posicoes_liberaveis > 0 ? "warning" : undefined}
            onClick={() => setAba("sugestao")} />
          <KpiCard label={`HUs abaixo de ${pct(r?.ocupacao_max_pct)}`} value={n(r?.hus_abaixo_pct)} loading={resumo.isLoading}
            context="do pallet padrão do produto" hint="O limite é a regra Pallet pela metade, em Armazéns › Configurações › Pulmão." />
          <KpiCard label="Produtos espalhados" value={n(r?.skus_fragmentados)} loading={resumo.isLoading} context="mesmo produto e lote em mais de um pulmão" />
          <KpiCard label="Pulmões com saldo solto" value={n(r?.pulmoes_com_saldo_solto)} loading={resumo.isLoading} context="estoque sem HU no pulmão"
            hint="Paletize pelo coletor em Movimentar pulmão › Paletizar saldo solto." />
          <KpiCard label="HUs em movimento" value={n(r?.hus_em_movimento)} loading={resumo.isLoading}
            context={r ? `${n(r.tarefas_abertas)} tarefas abertas` : undefined} tone={r && r.hus_em_movimento > 0 ? "warning" : undefined}
            onClick={() => setAba("ordens")} />
          <KpiCard label="HUs com divergência" value={n(r?.hus_com_divergencia)} loading={resumo.isLoading}
            context="conteúdo da HU diferente do estoque" tone={r && r.hus_com_divergencia > 0 ? "danger" : undefined} />
        </div>
      )}

      <Tabs value={aba} onValueChange={(v) => setAba(v as Aba)}>
        <TabsList>
          <TabsTrigger value="sugestao">Sugestão de consolidação</TabsTrigger>
          <TabsTrigger value="ordens">Ordens</TabsTrigger>
          <TabsTrigger value="indicadores">Indicadores</TabsTrigger>
        </TabsList>

        <TabsContent value="sugestao" className="mt-4">
          <SectionCard
            title="Sugestão de consolidação"
            description={sugestao.data
              ? `${grupos.length === 1 ? "1 grupo" : `${n(grupos.length)} grupos`} · ${n(sugestao.data.posicoes_liberaveis)} posições liberáveis · HUs abaixo de ${pct(sugestao.data.ocupacao_max_pct)}`
              : "HUs do mesmo produto e lote que cabem numa só"}
            actions={(
              <div className="flex items-center gap-2">
                <Label htmlFor="mov-limite" className="text-body-sm text-muted-foreground">HUs abaixo de</Label>
                <Select value={String(limite ?? "PADRAO")} onValueChange={(v) => { setLimite(v === "PADRAO" ? null : Number(v)); setSelecionados(new Set()); }}>
                  <SelectTrigger id="mov-limite" className="h-9 w-48"><SelectValue /></SelectTrigger>
                  <SelectContent>
                    <SelectItem value="PADRAO">Regra do armazém</SelectItem>
                    {LIMITES.map((l) => <SelectItem key={l} value={String(l)}>{l}%</SelectItem>)}
                  </SelectContent>
                </Select>
              </div>
            )}
            flush>
            {sugestao.isLoading ? (
              <div className="space-y-2 p-4">{[0, 1, 2].map((i) => <Skeleton key={i} className="h-10 w-full" />)}</div>
            ) : sugestao.error ? (
              <EmptyState title={parseError(sugestao.error, "movimentacao-sugerir").title} description="Atualize a página." />
            ) : grupos.length === 0 ? (
              <EmptyState title="Nenhuma consolidação a sugerir agora"
                description="Aparecem aqui HUs do mesmo produto e lote, abaixo do limite, que cabem juntas numa só HU sem passar do pallet padrão." />
            ) : (
              <>
                <Table>
                  <TableHeader>
                    <TableRow>
                      <TableHead className="w-10">
                        <Checkbox aria-label="Escolher todos os grupos" checked={todos} disabled={!podeGerar}
                          onCheckedChange={(v) => setSelecionados(v ? new Set(grupos.map(chave)) : new Set())} />
                      </TableHead>
                      <TableHead>Produto</TableHead>
                      <TableHead>HU que fica</TableHead>
                      <TableHead>HUs que vão para ela</TableHead>
                      <TableHead className="text-right">Ocupação final</TableHead>
                      <TableHead className="text-right">Posições liberadas</TableHead>
                    </TableRow>
                  </TableHeader>
                  <TableBody>
                    {grupos.map((g) => {
                      const k = chave(g);
                      const marcado = selecionados.has(k);
                      return (
                        <TableRow key={k} data-state={marcado ? "selected" : undefined}>
                          <TableCell>
                            <Checkbox aria-label={`Escolher ${g.sku}`} checked={marcado} disabled={!podeGerar}
                              onCheckedChange={(v) => setSelecionados((s) => { const x = new Set(s); if (v) x.add(k); else x.delete(k); return x; })} />
                          </TableCell>
                          <TableCell className="text-body-sm">
                            <div className="font-mono text-foreground">{g.sku}</div>
                            <div className="max-w-72 truncate text-muted-foreground">{g.produto}</div>
                            <div className="text-caption text-muted-foreground">
                              {g.lote ? `Lote ${g.lote}` : "Sem lote"}{g.data_validade ? ` · Val. ${formatDate(g.data_validade)}` : ""}
                            </div>
                          </TableCell>
                          <TableCell className="text-body-sm">
                            <div className="font-mono text-foreground">{g.hu_destino.codigo_hu}</div>
                            <div className="text-muted-foreground tabular-nums"><span className="font-mono">{g.hu_destino.endereco}</span> · {pct(g.hu_destino.ocupacao_pct)}</div>
                          </TableCell>
                          <TableCell className="text-body-sm">
                            {g.hus_origem.map((o) => (
                              <div key={o.hu_id} className="tabular-nums">
                                <span className="font-mono text-foreground">{o.codigo_hu}</span>{" "}
                                <span className="text-muted-foreground"><span className="font-mono">{o.endereco}</span> · {pct(o.ocupacao_pct)}{o.quantidade != null ? ` · ${n(o.quantidade)} un.` : ""}</span>
                              </div>
                            ))}
                          </TableCell>
                          <TableCell className="text-right text-body-sm tabular-nums">{pct(g.ocupacao_final_pct)}</TableCell>
                          <TableCell className="text-right text-body-sm tabular-nums">{n(g.posicoes_liberadas)}</TableCell>
                        </TableRow>
                      );
                    })}
                  </TableBody>
                </Table>
                {podeGerar && (
                  <div className="flex flex-wrap items-end gap-3 border-t border-border p-4">
                    <div className="space-y-1.5">
                      <Label htmlFor="mov-operador" className="text-body-sm font-medium">Para quem</Label>
                      <Select value={atribuirA} onValueChange={setAtribuirA}>
                        <SelectTrigger id="mov-operador" className="h-9 w-56"><SelectValue /></SelectTrigger>
                        <SelectContent>
                          <SelectItem value="TODOS">Qualquer operador</SelectItem>
                          {(operadores.data ?? []).filter((o) => o.juntar).map((o) => <SelectItem key={o.id} value={o.id}>{o.nome}</SelectItem>)}
                        </SelectContent>
                      </Select>
                    </div>
                    <div className="space-y-1.5">
                      <Label htmlFor="mov-prioridade" className="text-body-sm font-medium">Prioridade</Label>
                      <Select value={prioridade} onValueChange={(v) => setPrioridade(v as typeof prioridade)}>
                        <SelectTrigger id="mov-prioridade" className="h-9 w-36"><SelectValue /></SelectTrigger>
                        <SelectContent>
                          {(["NORMAL", "ALTA", "URGENTE"] as const).map((p) => <SelectItem key={p} value={p}>{PRIORIDADE_MOV[p].rotulo}</SelectItem>)}
                        </SelectContent>
                      </Select>
                    </div>
                    <div className="min-w-56 flex-1 space-y-1.5">
                      <Label htmlFor="mov-obs" className="text-body-sm font-medium">Observação</Label>
                      <Input id="mov-obs" className="h-9" value={observacao} onChange={(e) => setObservacao(e.target.value)} maxLength={200} placeholder="Opcional" />
                    </div>
                    <div className="ml-auto flex items-center gap-3">
                      <span className="text-body-sm text-muted-foreground tabular-nums">
                        {escolhidos.length === 0 ? "Nenhum grupo escolhido" : `${escolhidos.length === 1 ? "1 grupo" : `${n(escolhidos.length)} grupos`} · ${posicoesEscolhidas === 1 ? "1 posição" : `${n(posicoesEscolhidas)} posições`}`}
                      </span>
                      <Button size="sm" onClick={gerar} disabled={gerando || escolhidos.length === 0}>
                        {gerando ? "Gerando…" : "Gerar tarefas"}
                      </Button>
                    </div>
                  </div>
                )}
              </>
            )}
          </SectionCard>
        </TabsContent>

        <TabsContent value="ordens" className="mt-4">
          <SectionCard title="Ordens de movimentação"
            description={painel.data ? `${n(painel.data.total)} ordens` : undefined}
            actions={(
              <Select value={statusFiltro} onValueChange={(v) => { setStatusFiltro(v as typeof statusFiltro); setPagina(1); }}>
                <SelectTrigger className="h-9 w-44" aria-label="Status"><SelectValue /></SelectTrigger>
                <SelectContent>
                  <SelectItem value="TODAS">Todos os status</SelectItem>
                  {(Object.keys(STATUS_ORDEM) as StatusOrdem[]).map((s) => <SelectItem key={s} value={s}>{STATUS_ORDEM[s].rotulo}</SelectItem>)}
                </SelectContent>
              </Select>
            )}
            flush>
            {painel.isLoading ? (
              <div className="space-y-2 p-4">{[0, 1, 2].map((i) => <Skeleton key={i} className="h-10 w-full" />)}</div>
            ) : painel.error ? (
              <EmptyState title={parseError(painel.error, "movimentacao-painel").title} description="Atualize a página." />
            ) : (painel.data?.itens ?? []).length === 0 ? (
              <EmptyState title="Nenhuma ordem" description="As ordens aparecem aqui quando você gera tarefas a partir da sugestão de consolidação." />
            ) : (
              <>
                <Table>
                  <TableHeader>
                    <TableRow>
                      <TableHead>Nº</TableHead>
                      <TableHead>Tipo</TableHead>
                      <TableHead>Status</TableHead>
                      <TableHead className="text-right">Tarefas</TableHead>
                      <TableHead>Prioridade</TableHead>
                      <TableHead>Gerada</TableHead>
                    </TableRow>
                  </TableHeader>
                  <TableBody>
                    {painel.data!.itens.map((o) => <LinhaOrdem key={o.ordem_id} o={o} onAbrir={() => setOrdemAberta(o.ordem_id)} />)}
                  </TableBody>
                </Table>
                {painel.data!.total > TAMANHO_PAGINA && (
                  <div className="flex items-center justify-end gap-2 border-t border-border p-3">
                    <span className="text-body-sm text-muted-foreground tabular-nums">Página {pagina} de {Math.ceil(painel.data!.total / TAMANHO_PAGINA)}</span>
                    <Button variant="outline" size="sm" disabled={pagina <= 1} onClick={() => setPagina((p) => p - 1)}>Anterior</Button>
                    <Button variant="outline" size="sm" disabled={pagina * TAMANHO_PAGINA >= painel.data!.total} onClick={() => setPagina((p) => p + 1)}>Próxima</Button>
                  </div>
                )}
              </>
            )}
          </SectionCard>
        </TabsContent>

        <TabsContent value="indicadores" className="mt-4">
          <Indicadores carregando={indicadores.isLoading} erro={indicadores.error} dados={indicadores.data} periodo={`${formatDate(seteDias)} a ${formatDate(hoje)}`} />
        </TabsContent>
      </Tabs>

      <Sheet open={!!ordemAberta} onOpenChange={(v) => !v && setOrdemAberta(null)}>
        <SheetContent side="right" className="w-full sm:max-w-2xl !p-0 flex flex-col gap-0">
          <SheetHeader className="shrink-0 border-b border-border px-6 py-4 text-left">
            <SheetTitle className="text-heading-sm">Ordem {detalhe.data?.ordem.numero ?? ""}</SheetTitle>
            <SheetDescription className="text-body-sm">
              {detalhe.data ? `${TIPO_ORDEM[detalhe.data.ordem.tipo]} · gerada em ${formatDateTime(detalhe.data.ordem.created_at)}` : "Carregando…"}
            </SheetDescription>
          </SheetHeader>
          <div className="flex-1 space-y-4 overflow-y-auto px-6 py-5">
            {detalhe.isLoading ? (
              <div className="space-y-2">{[0, 1, 2].map((i) => <Skeleton key={i} className="h-20 w-full" />)}</div>
            ) : detalhe.error ? (
              <EmptyState title={parseError(detalhe.error, "movimentacao-detalhe").title} description="Feche e abra de novo." />
            ) : detalhe.data ? (
              <>
                <div className="flex flex-wrap items-center gap-2">
                  <StatusPill tone={STATUS_ORDEM[detalhe.data.ordem.status].tom}>{STATUS_ORDEM[detalhe.data.ordem.status].rotulo}</StatusPill>
                  {detalhe.data.ordem.observacao && <span className="text-body-sm text-muted-foreground">{detalhe.data.ordem.observacao}</span>}
                </div>
                {detalhe.data.ordem.motivo_cancelamento && (
                  <p className="text-body-sm text-muted-foreground">Motivo do cancelamento: {detalhe.data.ordem.motivo_cancelamento}</p>
                )}
                <ul className="space-y-3">
                  {detalhe.data.tarefas.map((t) => (
                    <TarefaDetalhe key={t.tarefa_id} t={t} podeCancelar={podeCancelar}
                      onCancelar={() => setMotivoAlvo({ tipo: "tarefa", id: t.tarefa_id, titulo: "Cancelar esta tarefa?", descricao: `A HU ${t.hu_origem} fica onde está.`, acao: "Cancelar tarefa" })}
                      onDevolver={() => setMotivoAlvo({ tipo: "devolver", id: t.tarefa_id, titulo: "Devolver a HU à origem?",
                        descricao: `A HU ${t.hu_origem} volta a constar em ${t.origem}. Use quando o operador não conseguiu entregar e já levou a HU de volta.`, acao: "Devolver HU" })} />
                  ))}
                </ul>
              </>
            ) : null}
          </div>
          {detalhe.data && podeCancelar && (detalhe.data.ordem.status === "GERADA" || detalhe.data.ordem.status === "EM_EXECUCAO") && (
            <div className="flex shrink-0 justify-end border-t border-border px-6 py-3">
              <Button variant="outline" onClick={() => setMotivoAlvo({ tipo: "ordem", id: detalhe.data!.ordem.id, titulo: `Cancelar a ordem ${detalhe.data!.ordem.numero}?`,
                descricao: "As tarefas que ainda não começaram são canceladas. HU em movimento continua com o operador até ser entregue ou devolvida.", acao: "Cancelar ordem" })}>
                Cancelar ordem
              </Button>
            </div>
          )}
        </SheetContent>
      </Sheet>

      <MotivoDialog alvo={motivoAlvo} onFechar={() => setMotivoAlvo(null)} onConfirmar={confirmarMotivo} />

      <Dialog open={!!recusados} onOpenChange={(v) => !v && setRecusados(null)}>
        <DialogContent className="sm:max-w-lg">
          <DialogHeader>
            <DialogTitle>{recusados?.length === 1 ? "1 movimento não entrou" : `${recusados?.length} movimentos não entraram`}</DialogTitle>
            <DialogDescription>Algo mudou desde a sugestão. Os demais foram gerados normalmente.</DialogDescription>
          </DialogHeader>
          <ul className="max-h-[50vh] space-y-2 overflow-y-auto">
            {(recusados ?? []).map((x, i) => (
              <li key={i} className="rounded-md border border-border px-3 py-2 text-body-sm">
                <div className="font-medium text-foreground">{parseError({ codigo: x.codigo, mensagem: x.mensagem }).title}</div>
                <div className="text-muted-foreground">{x.mensagem}</div>
              </li>
            ))}
          </ul>
          <DialogFooter><Button onClick={() => setRecusados(null)}>Entendi</Button></DialogFooter>
        </DialogContent>
      </Dialog>

      <ArmazemConfigModal open={configAberta} onClose={() => { setConfigAberta(false); void atualizar(); }} etapaInicial="PULMAO"
        armazem={configAberta && armazemId ? { id: armazemId, descricao: armazemNome ?? "", empresa_id: empresaId ?? "" } : null} />
    </div>
  );
}

function LinhaOrdem({ o, onAbrir }: { o: OrdemPainel; onAbrir: () => void }) {
  const st = STATUS_ORDEM[o.status];
  const pr = PRIORIDADE_MOV[o.prioridade];
  return (
    <TableRow className="cursor-pointer" onClick={onAbrir} tabIndex={0} onKeyDown={(e) => { if (e.key === "Enter") onAbrir(); }}>
      <TableCell className="text-body-sm font-medium tabular-nums">{o.numero}</TableCell>
      <TableCell className="text-body-sm">{TIPO_ORDEM[o.tipo]}</TableCell>
      <TableCell><StatusPill tone={st.tom}>{st.rotulo}</StatusPill></TableCell>
      <TableCell className="text-right text-body-sm tabular-nums">
        {n(o.concluidas)} de {n(o.tarefas - o.canceladas)}
        {o.em_movimento > 0 && <span className="text-muted-foreground"> · {n(o.em_movimento)} em movimento</span>}
      </TableCell>
      <TableCell>{pr && <StatusPill tone={pr.tom} dot={o.prioridade !== "NORMAL"}>{pr.rotulo}</StatusPill>}</TableCell>
      <TableCell className="text-body-sm text-muted-foreground tabular-nums">{formatDateTime(o.criada_em)}{o.criada_por ? ` · ${o.criada_por}` : ""}</TableCell>
    </TableRow>
  );
}

function TarefaDetalhe({ t, podeCancelar, onCancelar, onDevolver }: { t: TarefaOrdemDetalhe; podeCancelar: boolean; onCancelar: () => void; onDevolver: () => void }) {
  const et = ETAPA_TAREFA_MOV[t.etapa];
  return (
    <li className="space-y-2 rounded-lg border border-border p-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <span className="flex items-center gap-2">
          <span className="text-body-sm font-medium text-foreground">{ACAO_ORDEM[t.acao]}</span>
          <StatusPill tone={et.tom}>{et.rotulo}</StatusPill>
        </span>
        {podeCancelar && t.etapa === "AGUARDANDO" && <Button variant="ghost" size="sm" onClick={onCancelar}>Cancelar tarefa</Button>}
        {podeCancelar && t.etapa === "EM_MOVIMENTO" && <Button variant="ghost" size="sm" onClick={onDevolver}>Devolver HU à origem</Button>}
      </div>
      <div className="text-body-sm text-foreground">
        <span className="font-mono">{t.hu_origem}</span> em <span className="font-mono">{t.origem}</span> →{" "}
        {t.hu_destino ? <><span className="font-mono">{t.hu_destino}</span> em </> : null}<span className="font-mono">{t.destino}</span>
      </div>
      {t.sku && <div className="text-body-sm text-muted-foreground tabular-nums"><span className="font-mono">{t.sku}</span> · {t.produto} · {n(t.quantidade_executada || t.quantidade_planejada)} un.</div>}
      <div className="text-caption text-muted-foreground">
        {t.operador ? `Com ${t.operador}` : "Sem operador"}{t.coletada_em ? ` · coletada ${formatDateTime(t.coletada_em)}` : ""}{t.motivo ? ` · motivo: ${t.motivo}` : ""}
      </div>
      {t.eventos.length > 0 && (
        <ol className="space-y-0.5 border-t border-border pt-2">
          {t.eventos.map((ev, i) => (
            <li key={i} className="text-caption text-muted-foreground tabular-nums">
              {formatDateTime(ev.em)} · {EVENTO_HU_LABEL[ev.evento] ?? ev.evento}{ev.observacao ? ` · ${ev.observacao}` : ""}
            </li>
          ))}
        </ol>
      )}
    </li>
  );
}

const MOV_ROTULO: Record<string, string> = {
  MOV_PULMAO: "Mover HU", JUNCAO: "Juntar HUs", TIRAR_PARTE: "Tirar parte", PALETIZACAO: "Paletizar", DESCIDA_AVULSA: "Descer para o picking",
  SUBIDA: "Subir para o pulmão", CONSOLIDACAO: "Consolidação", MOV_DESFAZER: "Desfeito",
};

function Indicadores({ carregando, erro, dados, periodo }: {
  carregando: boolean; erro: unknown; periodo: string;
  dados: Awaited<ReturnType<typeof movimentacaoService.indicadores>> | undefined;
}) {
  const movimentos = useMemo(() => Object.entries(dados?.movimentos ?? {}).sort((a, b) => b[1] - a[1]), [dados]);
  const recusas = useMemo(() => Object.entries(dados?.recusas_por_codigo ?? {}).sort((a, b) => b[1] - a[1]).slice(0, 8), [dados]);
  if (erro) return <EmptyState title={parseError(erro, "movimentacao-indicadores").title} description="Atualize a página." />;
  const total = movimentos.reduce((s, [, v]) => s + v, 0);
  return (
    <div className="flex flex-col gap-4">
      <div className="grid grid-cols-2 gap-4 lg:grid-cols-4">
        <KpiCard label="Movimentos" value={n(total)} context={periodo} loading={carregando} />
        <KpiCard label="Posições liberadas" value={n(dados?.posicoes_liberadas)} context="pulmões que ficaram vazios" loading={carregando} />
        <KpiCard label="Destino diferente do sugerido" value={n(dados?.destino_trocado)} context="operador levou para outro pulmão" loading={carregando} />
        <KpiCard label="Desfeitos" value={n(dados?.desfeitos)} context="em até 15 minutos" loading={carregando} />
      </div>
      <div className="grid gap-4 lg:grid-cols-2">
        <SectionCard title="Movimentos por tipo" description={periodo} flush>
          {carregando ? <div className="p-4"><Skeleton className="h-24 w-full" /></div> : movimentos.length === 0 ? (
            <EmptyState title="Nenhum movimento no período" description="Os movimentos do coletor aparecem aqui." />
          ) : (
            <Table>
              <TableHeader><TableRow><TableHead>Tipo</TableHead><TableHead className="text-right">Quantidade</TableHead></TableRow></TableHeader>
              <TableBody>
                {movimentos.map(([k, v]) => (
                  <TableRow key={k}><TableCell className="text-body-sm">{MOV_ROTULO[k] ?? k}</TableCell><TableCell className="text-right text-body-sm tabular-nums">{n(v)}</TableCell></TableRow>
                ))}
              </TableBody>
            </Table>
          )}
        </SectionCard>
        <SectionCard title="Recusas no coletor" description="Por que o sistema não deixou mover" flush>
          {carregando ? <div className="p-4"><Skeleton className="h-24 w-full" /></div> : recusas.length === 0 ? (
            <EmptyState title="Nenhuma recusa no período" description="Leituras recusadas pelo sistema aparecem aqui, agrupadas pelo motivo." />
          ) : (
            <Table>
              <TableHeader><TableRow><TableHead>Motivo</TableHead><TableHead className="text-right">Vezes</TableHead></TableRow></TableHeader>
              <TableBody>
                {recusas.map(([k, v]) => (
                  <TableRow key={k}><TableCell className="text-body-sm">{parseError({ codigo: k, mensagem: k }).title}</TableCell><TableCell className="text-right text-body-sm tabular-nums">{n(v)}</TableCell></TableRow>
                ))}
              </TableBody>
            </Table>
          )}
        </SectionCard>
      </div>
      {dados?.reconciliacao && (
        <p className="text-body-sm text-muted-foreground">
          Última conferência HU × estoque: {formatDateTime(dados.reconciliacao.em)} · {n(dados.reconciliacao.hus_com_divergencia)} HUs com divergência.
        </p>
      )}
    </div>
  );
}
