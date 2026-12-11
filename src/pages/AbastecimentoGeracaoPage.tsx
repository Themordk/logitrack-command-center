import { useMemo, useRef, useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { Loader2, RefreshCw } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import {
  Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle,
} from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Skeleton } from "@/components/ui/skeleton";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { EmptyState, KpiCard, PAINEL_CELULAR, PageHeader, SectionCard, StatusPill } from "@/components/ds";
import { useTenant } from "@/contexts/TenantContext";
import { useIsMobile } from "@/hooks/use-mobile";
import { parseError } from "@/lib/errorMapper";
import {
  abastecimentoKeys, abastecimentoService, novoIdOperacao, type ItemSimulado, type ResultadoGerar,
} from "@/lib/abastecimentoService";
import {
  MODO, classificarSemOrigem, lerPedidoGeracao, resumoGeracao, seloPrioridade, textoComoRetirar, textoQuantidade,
  textoRegras, textoSaldoPicking,
} from "@/lib/abastecimentoExibicao";
import { formatDate } from "@/utils/dateTime";

interface AbastecimentoGeracaoPageProps {
  onNavigate: (path: string) => void;
}

const SEM_OPERADOR = "nenhum";
const fmt = (n: number | null | undefined) => (n == null ? "—" : Number(n).toLocaleString("pt-BR"));

/**
 * Gerar abastecimento: simula (rpc_abastecimento_simular), o gestor marca os pickings e gera
 * (rpc_abastecimento_gerar). O banco recalcula na geração e devolve o que mudou desde a simulação.
 */
export function AbastecimentoGeracaoPage({ onNavigate }: AbastecimentoGeracaoPageProps) {
  const { armazemId, armazemNome } = useTenant();
  const isMobile = useIsMobile();
  const queryClient = useQueryClient();
  const pedido = useRef(lerPedidoGeracao()).current;
  const [tipo, setTipo] = useState<"CORRETIVO" | "PREVENTIVO">(pedido.tipo);
  const [filtroPickings, setFiltroPickings] = useState<string[]>(pedido.pickings);
  const [desmarcados, setDesmarcados] = useState<Set<string>>(new Set());
  const [operador, setOperador] = useState(SEM_OPERADOR);
  const [observacao, setObservacao] = useState("");
  const [gerando, setGerando] = useState(false);
  const [resultado, setResultado] = useState<ResultadoGerar | null>(null);
  const [verRegras, setVerRegras] = useState(false);
  const idOperacao = useRef(novoIdOperacao());

  const sim = useQuery({
    queryKey: ["abastecimento", "simular", armazemId, tipo, filtroPickings],
    queryFn: () => abastecimentoService.simular({ armazemId: armazemId!, tipo, pickings: filtroPickings }),
    enabled: !!armazemId,
    staleTime: 0,
    refetchOnWindowFocus: false,
  });
  const operadores = useQuery({ queryKey: abastecimentoKeys.operadores(), queryFn: abastecimentoService.operadores, staleTime: 60_000 });

  const itens = useMemo(() => sim.data?.itens ?? [], [sim.data]);
  const semOrigem = sim.data?.sem_origem ?? [];
  const pickings = useMemo(() => {
    const m = new Map<string, ItemSimulado[]>();
    itens.forEach((i) => m.set(i.picking_endereco_id, [...(m.get(i.picking_endereco_id) ?? []), i]));
    return m;
  }, [itens]);
  const marcados = [...pickings.keys()].filter((k) => !desmarcados.has(k));
  const itensMarcados = itens.filter((i) => !desmarcados.has(i.picking_endereco_id));
  const todos = pickings.size > 0 && desmarcados.size === 0;
  // Sem saldo no pulmão vira só um número; os barrados por regra do picking ficam num aviso, porque o supervisor age neles.
  const semOrigemClass = useMemo(() => classificarSemOrigem(semOrigem, pickings.keys()), [semOrigem, pickings]);
  const avisoRegras = textoRegras(semOrigemClass.porRegra);
  const resultadoClass = resultado ? classificarSemOrigem(resultado.sem_origem, resultado.itens.map((i) => i.picking_endereco_id)) : null;

  const alternar = (id: string) => setDesmarcados((s) => {
    idOperacao.current = novoIdOperacao();
    const n = new Set(s);
    if (n.has(id)) n.delete(id); else n.add(id);
    return n;
  });
  const mudarTipo = (t: typeof tipo) => { setTipo(t); setDesmarcados(new Set()); idOperacao.current = novoIdOperacao(); };
  const simularDeNovo = () => { setDesmarcados(new Set()); idOperacao.current = novoIdOperacao(); sim.refetch(); };

  const gerar = async () => {
    if (!armazemId || marcados.length === 0) return;
    setGerando(true);
    try {
      const esperado = [...pickings.entries()]
        .filter(([k]) => !desmarcados.has(k))
        .map(([k, l]) => ({ picking_endereco_id: k, quantidade: l.reduce((s, i) => s + Number(i.quantidade), 0) }));
      const r = await abastecimentoService.gerar({
        armazemId, tipo, pickings: marcados, idOperacao: idOperacao.current,
        atribuirA: operador === SEM_OPERADOR ? null : operador, observacao, esperado,
      });
      setResultado(r);
      if (r.abastecimento_id) {
        toast.success(resumoGeracao(r));
        queryClient.invalidateQueries({ queryKey: abastecimentoKeys.todas });
      }
    } catch (e) {
      const p = parseError(e, "abastecimento-gerar");
      toast.error(p.title, { description: p.details || p.instruction });
    } finally {
      setGerando(false);
    }
  };

  const fecharResultado = () => {
    const r = resultado;
    setResultado(null);
    idOperacao.current = novoIdOperacao();
    if (r?.abastecimento_id) onNavigate(`/atividades/abastecimento/${r.abastecimento_id}/tarefas`);
    else simularDeNovo();
  };

  if (!armazemId) {
    return (
      <div className="flex flex-col gap-6 px-6 py-6">
        <PageHeader title="Gerar abastecimento" />
        <EmptyState title="Escolha um armazém" description="O abastecimento é por armazém. Selecione o armazém no topo da tela." />
      </div>
    );
  }

  const resumo = sim.data?.resumo;
  const config = sim.data?.config;
  const erro = sim.error ? parseError(sim.error, "abastecimento-simular") : null;

  return (
    <div className="flex flex-col gap-6 px-6 py-6">
      <PageHeader
        title="Gerar abastecimento"
        description={[armazemNome, config ? `modo ${MODO[config.modo].toLowerCase()}` : null].filter(Boolean).join(" · ") || undefined}
        actions={(
          <>
            <Button variant="outline" size="sm" onClick={() => onNavigate("/atividades/abastecimento")}>Voltar</Button>
            <Button size="sm" onClick={gerar} disabled={gerando || sim.isFetching || marcados.length === 0}>
              {gerando && <Loader2 className="h-4 w-4 animate-spin" aria-hidden />}
              {marcados.length > 0 ? `Gerar ${fmt(itensMarcados.length)} ${itensMarcados.length === 1 ? "tarefa" : "tarefas"}` : "Gerar tarefas"}
            </Button>
          </>
        )}
      />

      <div className="flex flex-wrap items-end gap-3">
        <div className="space-y-1.5">
          <Label htmlFor="abast-ger-tipo" className="text-body-sm font-medium">Abastecer pickings</Label>
          <Select value={tipo} onValueChange={(v) => mudarTipo(v as typeof tipo)}>
            <SelectTrigger id="abast-ger-tipo" className="h-9 w-64"><SelectValue /></SelectTrigger>
            <SelectContent>
              <SelectItem value="CORRETIVO">No mínimo ou abaixo (corretivo)</SelectItem>
              <SelectItem value="PREVENTIVO">Abaixo do máximo (preventivo)</SelectItem>
            </SelectContent>
          </Select>
        </div>
        <div className="space-y-1.5">
          <Label htmlFor="abast-ger-operador" className="text-body-sm font-medium">Atribuir a</Label>
          <Select value={operador} onValueChange={(v) => { setOperador(v); idOperacao.current = novoIdOperacao(); }}>
            <SelectTrigger id="abast-ger-operador" className="h-9 w-56"><SelectValue /></SelectTrigger>
            <SelectContent>
              <SelectItem value={SEM_OPERADOR}>Ninguém (fica livre na fila)</SelectItem>
              {(operadores.data ?? []).map((o) => <SelectItem key={o.id} value={o.id}>{o.nome}</SelectItem>)}
            </SelectContent>
          </Select>
        </div>
        <div className="min-w-[200px] flex-1 space-y-1.5">
          <Label htmlFor="abast-ger-obs" className="text-body-sm font-medium">Observação</Label>
          <Input id="abast-ger-obs" className="h-9" value={observacao} maxLength={300} onChange={(e) => setObservacao(e.target.value)} />
        </div>
        {filtroPickings.length > 0 && (
          <div className="flex h-9 items-center gap-2 text-body-sm">
            <span className="text-muted-foreground">{filtroPickings.length === 1 ? "1 picking escolhido no painel" : `${fmt(filtroPickings.length)} pickings escolhidos no painel`}</span>
            <Button variant="ghost" size="sm" onClick={() => { setFiltroPickings([]); setDesmarcados(new Set()); }}>Ver todos</Button>
          </div>
        )}
        <Button variant="outline" size="sm" className="ml-auto" onClick={simularDeNovo} disabled={sim.isFetching}>
          <RefreshCw className="h-4 w-4" aria-hidden />
          Simular de novo
        </Button>
      </div>

      {erro ? (
        <EmptyState title={erro.title} description={erro.details || erro.instruction || "Tente simular de novo."} />
      ) : (
        <>
          <div className="grid grid-cols-2 gap-4 lg:grid-cols-5">
            <KpiCard label="Pickings" value={fmt(resumo?.pickings)} loading={sim.isLoading} />
            <KpiCard label="Tarefas" value={fmt(resumo?.tarefas)} loading={sim.isLoading} />
            <KpiCard label="Unidades" value={fmt(resumo?.unidades)} loading={sim.isLoading} />
            <KpiCard label="HU inteira ao picking" value={fmt(resumo?.hu_inteira)} context={resumo ? `${fmt(resumo.com_empilhadeira)} com empilhadeira` : undefined} loading={sim.isLoading} />
            <KpiCard label="Sem saldo no pulmão" value={sim.isLoading ? "" : fmt(semOrigemClass.semSaldo)} context="pickings que não entram: avise compras ou reposição" loading={sim.isLoading} />
          </div>

          {avisoRegras && (
            <section className="flex flex-col gap-2 rounded-lg border border-warning/25 bg-warning/10 p-4" role="status">
              <div className="flex flex-wrap items-center gap-3">
                <StatusPill tone="warning">Regra do picking</StatusPill>
                <p className="min-w-0 flex-1 text-body-sm text-foreground">{avisoRegras}</p>
                <Button variant="ghost" size="sm" aria-expanded={verRegras} onClick={() => setVerRegras((v) => !v)}>{verRegras ? "Ocultar" : "Ver"}</Button>
              </div>
              {verRegras && (
                <ul className="divide-y divide-border rounded-md border border-border bg-card">
                  {semOrigemClass.porRegra.flatMap((r) => r.pickings.map((p) => (
                    <li key={`${r.motivo}-${p.picking_endereco_id}`} className="flex flex-wrap items-baseline gap-x-3 px-3 py-2 text-body-sm">
                      <span className="font-mono">{p.picking}</span>
                      <span className="font-mono">{p.sku}</span>
                      <span className="text-muted-foreground">{r.motivo}</span>
                    </li>
                  )))}
                </ul>
              )}
            </section>
          )}

          <SectionCard
            title="Tarefas sugeridas"
            description="Desmarque os pickings que não quer abastecer agora. A origem e a quantidade são recalculadas ao gerar."
            flush
          >
            {isMobile ? (
              <div className="flex flex-col gap-2 p-4">
                {sim.isLoading && Array.from({ length: 3 }).map((_, i) => <Skeleton key={i} className="h-28 w-full rounded-lg" />)}
                {!sim.isLoading && itens.length === 0 && <EmptyState title="Nada a abastecer" description="Nenhum picking deste tipo tem origem no pulmão agora." />}
                {[...pickings.entries()].map(([pk, lista]) => {
                  const marcado = !desmarcados.has(pk);
                  const prio = seloPrioridade(lista[0].prioridade);
                  return (
                    <button key={pk} type="button" onClick={() => alternar(pk)} aria-pressed={marcado}
                      className={`rounded-lg border bg-card p-4 text-left ${marcado ? "border-primary" : "border-border opacity-60"}`}>
                      <div className="flex items-center justify-between gap-2">
                        <span className="font-mono text-body font-medium">{lista[0].picking}</span>
                        {prio && <StatusPill tone={prio.tone}>{prio.label}</StatusPill>}
                      </div>
                      <p className="mt-1 truncate text-body-sm"><span className="font-mono">{lista[0].sku}</span> · {lista[0].descricao}</p>
                      {lista.map((i) => (
                        <p key={`${i.ordem}`} className="mt-1 text-caption text-muted-foreground tabular-nums">
                          De <span className="font-mono">{i.origem}</span>{i.hu ? <> · <span className="font-mono">{i.hu}</span></> : null} · {textoQuantidade(i)}
                        </p>
                      ))}
                    </button>
                  );
                })}
              </div>
            ) : (
              <div className="overflow-x-auto">
                <Table>
                  <TableHeader>
                    <TableRow>
                      <TableHead className="w-10">
                        <Checkbox checked={todos} onCheckedChange={() => setDesmarcados(todos ? new Set(pickings.keys()) : new Set())} aria-label="Marcar todos" disabled={pickings.size === 0} />
                      </TableHead>
                      <TableHead className="text-caption font-medium text-muted-foreground">Picking</TableHead>
                      <TableHead className="text-caption font-medium text-muted-foreground">Produto</TableHead>
                      <TableHead className="text-caption font-medium text-muted-foreground">Prioridade</TableHead>
                      <TableHead className="text-right text-caption font-medium text-muted-foreground">Saldo (mín.–máx.)</TableHead>
                      <TableHead className="text-caption font-medium text-muted-foreground">Origem</TableHead>
                      <TableHead className="text-caption font-medium text-muted-foreground">HU · lote · validade</TableHead>
                      <TableHead className="text-right text-caption font-medium text-muted-foreground">Quantidade</TableHead>
                      <TableHead className="text-caption font-medium text-muted-foreground">Como retirar</TableHead>
                    </TableRow>
                  </TableHeader>
                  <TableBody>
                    {sim.isLoading && Array.from({ length: 6 }).map((_, i) => (
                      <TableRow key={i}><TableCell colSpan={9}><Skeleton className="h-5 w-full" /></TableCell></TableRow>
                    ))}
                    {!sim.isLoading && itens.length === 0 && (
                      <TableRow className="hover:bg-transparent">
                        <TableCell colSpan={9}><EmptyState title="Nada a abastecer" description="Nenhum picking deste tipo tem origem no pulmão agora." /></TableCell>
                      </TableRow>
                    )}
                    {itens.map((i, idx) => {
                      const primeiro = idx === 0 || itens[idx - 1].picking_endereco_id !== i.picking_endereco_id;
                      const marcado = !desmarcados.has(i.picking_endereco_id);
                      const prio = seloPrioridade(i.prioridade);
                      return (
                        <TableRow key={`${i.ordem}-${idx}`} className={`text-body-sm hover:bg-muted/50 ${marcado ? "" : "text-muted-foreground"}`}>
                          <TableCell className="px-3 py-2">
                            {primeiro && <Checkbox checked={marcado} onCheckedChange={() => alternar(i.picking_endereco_id)} aria-label={`Marcar ${i.picking}`} />}
                          </TableCell>
                          <TableCell className="px-3 py-2 font-mono">{primeiro ? i.picking : ""}</TableCell>
                          <TableCell className="max-w-[280px] px-3 py-2">
                            {primeiro && (<><span className="font-mono">{i.sku}</span><span className="block truncate text-muted-foreground">{i.descricao}</span></>)}
                          </TableCell>
                          <TableCell className="px-3 py-2">{primeiro && (prio ? <StatusPill tone={prio.tone}>{prio.label}</StatusPill> : <span className="text-muted-foreground">Normal</span>)}</TableCell>
                          <TableCell className="px-3 py-2 text-right tabular-nums">{primeiro ? textoSaldoPicking(i.saldo_picking, i.est_minimo, i.est_maximo) : ""}</TableCell>
                          <TableCell className="px-3 py-2">
                            <span className="font-mono">{i.origem}</span>
                            {i.origem_nivel != null && <span className="block text-caption text-muted-foreground">nível {i.origem_nivel}</span>}
                          </TableCell>
                          <TableCell className="px-3 py-2">
                            <span className="font-mono">{i.hu || "Sem HU"}</span>
                            {(i.lote || i.validade) && (
                              <span className="block text-caption text-muted-foreground">{[i.lote ? `lote ${i.lote}` : null, i.validade ? `val. ${formatDate(i.validade)}` : null].filter(Boolean).join(" · ")}</span>
                            )}
                          </TableCell>
                          <TableCell className="px-3 py-2 text-right tabular-nums">{textoQuantidade(i)}</TableCell>
                          <TableCell className="px-3 py-2">
                            {textoComoRetirar(i)}
                            {i.motivo && <span className="block text-caption text-muted-foreground">{i.motivo}</span>}
                          </TableCell>
                        </TableRow>
                      );
                    })}
                  </TableBody>
                </Table>
              </div>
            )}
          </SectionCard>

        </>
      )}

      <Dialog open={!!resultado} onOpenChange={(v) => { if (!v) fecharResultado(); }}>
        <DialogContent className={PAINEL_CELULAR}>
          <DialogHeader>
            <DialogTitle className="text-heading-sm">{resultado?.abastecimento_id ? "Abastecimento gerado" : "Nenhuma tarefa gerada"}</DialogTitle>
            <DialogDescription className="text-body-sm">{resultado ? resumoGeracao(resultado) : ""}</DialogDescription>
          </DialogHeader>
          {resultado && resultado.mudancas.length > 0 && (
            <div className="space-y-2">
              <p className="text-body-sm font-medium">Mudou desde a simulação</p>
              <ul className="divide-y divide-border rounded-md border border-border">
                {resultado.mudancas.map((m) => (
                  <li key={m.picking_endereco_id} className="flex items-center justify-between gap-3 px-3 py-2 text-body-sm">
                    <span className="font-mono">{m.picking}</span>
                    <span className="tabular-nums text-muted-foreground">simulado {fmt(m.simulado)} · gerado {fmt(m.gerado)}</span>
                  </li>
                ))}
              </ul>
            </div>
          )}
          {resultadoClass && resultadoClass.porRegra.length > 0 && (
            <div className="space-y-2">
              <p className="text-body-sm font-medium">Não entraram por regra do picking</p>
              <ul className="max-h-48 divide-y divide-border overflow-y-auto rounded-md border border-border">
                {resultadoClass.porRegra.flatMap((r) => r.pickings.map((p) => (
                  <li key={`${r.motivo}-${p.picking_endereco_id}`} className="px-3 py-2 text-body-sm">
                    <span className="font-mono">{p.picking}</span> · <span className="font-mono">{p.sku}</span>
                    <span className="block text-muted-foreground">{r.motivo}</span>
                  </li>
                )))}
              </ul>
            </div>
          )}
          {resultadoClass && resultadoClass.semSaldo > 0 && (
            <p className="text-body-sm text-muted-foreground">
              {resultadoClass.semSaldo === 1 ? "1 picking ficou sem saldo no pulmão." : `${fmt(resultadoClass.semSaldo)} pickings ficaram sem saldo no pulmão.`}
            </p>
          )}
          <DialogFooter>
            <Button onClick={fecharResultado}>{resultado?.abastecimento_id ? "Ver tarefas" : "Simular de novo"}</Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}
