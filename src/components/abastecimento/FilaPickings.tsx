import { useEffect, useState } from "react";
import { keepPreviousData, useQuery } from "@tanstack/react-query";
import { ChevronLeft, ChevronRight, Search } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { Input } from "@/components/ui/input";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Skeleton } from "@/components/ui/skeleton";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { Tooltip, TooltipContent, TooltipTrigger } from "@/components/ui/tooltip";
import { EmptyState, StatusPill } from "@/components/ds";
import { useIsMobile } from "@/hooks/use-mobile";
import { parseError } from "@/lib/errorMapper";
import { abastecimentoKeys, abastecimentoService, type LinhaFila } from "@/lib/abastecimentoService";
import { seloPrioridade, textoSaldoPicking } from "@/lib/abastecimentoExibicao";
import { cn } from "@/lib/utils";

const POR_PAGINA = 50;
const fmt = (n: number | null | undefined) => (n == null ? "—" : Number(n).toLocaleString("pt-BR"));

interface Props {
  armazemId: string;
  podeGerar: boolean;
  /** Abre a geração já simulando os pickings marcados. */
  onSimular: (tipo: "CORRETIVO" | "PREVENTIVO", pickings: string[]) => void;
}

function SeloOrigem({ l }: { l: LinhaFila }) {
  if (l.sem_origem) {
    return (
      <Tooltip>
        <TooltipTrigger asChild>
          <span><StatusPill tone="danger">Sem origem</StatusPill></span>
        </TooltipTrigger>
        <TooltipContent className="max-w-xs text-body-sm">{l.motivo_sem_origem || "Nenhuma HU no pulmão pode abastecer este picking."}</TooltipContent>
      </Tooltip>
    );
  }
  return (
    <span className="text-body-sm text-muted-foreground">
      {l.origens === 1 ? "1 origem" : `${fmt(l.origens)} origens`}{l.hu_inteira ? " · HU inteira" : ""}
    </span>
  );
}

/** Pickings que precisam de abastecimento agora (rpc_abastecimento_fila). */
export function FilaPickings({ armazemId, podeGerar, onSimular }: Props) {
  const isMobile = useIsMobile();
  const [tipo, setTipo] = useState<"CORRETIVO" | "PREVENTIVO">("CORRETIVO");
  const [buscaDigitada, setBuscaDigitada] = useState("");
  const [busca, setBusca] = useState("");
  const [pagina, setPagina] = useState(0);
  const [marcados, setMarcados] = useState<Set<string>>(new Set());

  useEffect(() => {
    const t = setTimeout(() => { setBusca(buscaDigitada); setPagina(0); }, 400);
    return () => clearTimeout(t);
  }, [buscaDigitada]);
  useEffect(() => { setMarcados(new Set()); setPagina(0); }, [tipo, armazemId]);

  const filtros = { tipo, busca, pagina };
  const q = useQuery({
    queryKey: abastecimentoKeys.fila(armazemId, filtros),
    queryFn: () => abastecimentoService.fila({ armazemId, tipo, busca, limit: POR_PAGINA, offset: pagina * POR_PAGINA }),
    placeholderData: keepPreviousData,
    refetchInterval: 30_000,
    staleTime: 10_000,
  });
  const linhas = q.data?.linhas ?? [];
  const total = q.data?.total ?? 0;
  const paginas = Math.max(1, Math.ceil(total / POR_PAGINA));
  const marcaveis = linhas.filter((l) => !l.sem_origem);
  const todosMarcados = marcaveis.length > 0 && marcaveis.every((l) => marcados.has(l.picking_endereco_id));

  const alternar = (id: string) => setMarcados((s) => {
    const n = new Set(s);
    if (n.has(id)) n.delete(id); else n.add(id);
    return n;
  });
  const alternarTodos = () => setMarcados((s) => {
    const n = new Set(s);
    if (todosMarcados) marcaveis.forEach((l) => n.delete(l.picking_endereco_id));
    else marcaveis.forEach((l) => n.add(l.picking_endereco_id));
    return n;
  });

  const erro = q.error ? parseError(q.error, "abastecimento-fila") : null;

  return (
    <div className="flex flex-col gap-4">
      <div className="flex flex-wrap items-end gap-3">
        <div className="space-y-1.5">
          <label className="text-body-sm font-medium" htmlFor="abast-fila-tipo">Mostrar</label>
          <Select value={tipo} onValueChange={(v) => setTipo(v as typeof tipo)}>
            <SelectTrigger id="abast-fila-tipo" className="h-9 w-60"><SelectValue /></SelectTrigger>
            <SelectContent>
              <SelectItem value="CORRETIVO">No mínimo ou abaixo (corretivo)</SelectItem>
              <SelectItem value="PREVENTIVO">Abaixo do máximo (preventivo)</SelectItem>
            </SelectContent>
          </Select>
        </div>
        <div className="relative w-full sm:w-72">
          <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" aria-hidden />
          <Input value={buscaDigitada} onChange={(e) => setBuscaDigitada(e.target.value)} placeholder="SKU, descrição ou picking" className="h-9 pl-9" aria-label="Buscar picking" />
        </div>
        {podeGerar && (
          <Button size="sm" className="ml-auto" disabled={marcados.size === 0} onClick={() => onSimular(tipo, [...marcados])}>
            {marcados.size > 0 ? `Simular ${fmt(marcados.size)} marcados` : "Simular marcados"}
          </Button>
        )}
      </div>

      {erro ? (
        <EmptyState title={erro.title} description={erro.instruction || "Atualize a página."} />
      ) : isMobile ? (
        <div className="flex flex-col gap-2">
          {q.isLoading && Array.from({ length: 4 }).map((_, i) => <Skeleton key={i} className="h-24 w-full rounded-lg" />)}
          {!q.isLoading && linhas.length === 0 && (
            <EmptyState title="Nenhum picking para abastecer" description="Os pickings aparecem aqui quando o saldo fica abaixo do limite escolhido." />
          )}
          {linhas.map((l) => {
            const prio = seloPrioridade(l.prioridade);
            const marcado = marcados.has(l.picking_endereco_id);
            return (
              <button
                key={l.picking_endereco_id}
                type="button"
                disabled={!podeGerar || l.sem_origem}
                onClick={() => alternar(l.picking_endereco_id)}
                aria-pressed={marcado}
                className={cn("rounded-lg border bg-card p-4 text-left transition-colors", marcado ? "border-primary" : "border-border")}
              >
                <div className="flex items-center justify-between gap-2">
                  <span className="font-mono text-body font-medium">{l.picking}</span>
                  <div className="flex gap-1">{prio && <StatusPill tone={prio.tone}>{prio.label}</StatusPill>}{l.sem_origem && <StatusPill tone="danger">Sem origem</StatusPill>}</div>
                </div>
                <p className="mt-1 truncate text-body-sm"><span className="font-mono">{l.sku}</span> · {l.descricao}</p>
                <p className="mt-1 text-caption text-muted-foreground tabular-nums">
                  Saldo {textoSaldoPicking(l.saldo, l.minimo, l.maximo)} · a caminho {fmt(l.a_caminho)} · alvo {fmt(l.alvo)}
                </p>
              </button>
            );
          })}
        </div>
      ) : (
        <div className="overflow-x-auto rounded-lg border border-border">
          <Table>
            <TableHeader>
              <TableRow>
                {podeGerar && (
                  <TableHead className="w-10">
                    <Checkbox checked={todosMarcados} onCheckedChange={alternarTodos} aria-label="Marcar todos da página" disabled={marcaveis.length === 0} />
                  </TableHead>
                )}
                <TableHead className="text-caption font-medium text-muted-foreground">Picking</TableHead>
                <TableHead className="text-caption font-medium text-muted-foreground">Produto</TableHead>
                <TableHead className="text-caption font-medium text-muted-foreground">Prioridade</TableHead>
                <TableHead className="text-right text-caption font-medium text-muted-foreground">Saldo (mín.–máx.)</TableHead>
                <TableHead className="text-right text-caption font-medium text-muted-foreground">A caminho</TableHead>
                <TableHead className="text-right text-caption font-medium text-muted-foreground">Demanda</TableHead>
                <TableHead className="text-right text-caption font-medium text-muted-foreground">Alvo</TableHead>
                <TableHead className="text-caption font-medium text-muted-foreground">Origem</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {q.isLoading && Array.from({ length: 6 }).map((_, i) => (
                <TableRow key={i}><TableCell colSpan={podeGerar ? 9 : 8}><Skeleton className="h-5 w-full" /></TableCell></TableRow>
              ))}
              {!q.isLoading && linhas.length === 0 && (
                <TableRow className="hover:bg-transparent">
                  <TableCell colSpan={podeGerar ? 9 : 8}>
                    <EmptyState title="Nenhum picking para abastecer" description="Os pickings aparecem aqui quando o saldo fica abaixo do limite escolhido." />
                  </TableCell>
                </TableRow>
              )}
              {linhas.map((l) => {
                const prio = seloPrioridade(l.prioridade);
                return (
                  <TableRow key={l.picking_endereco_id} className="text-body-sm hover:bg-muted/50">
                    {podeGerar && (
                      <TableCell className="px-3 py-2">
                        <Checkbox
                          checked={marcados.has(l.picking_endereco_id)}
                          onCheckedChange={() => alternar(l.picking_endereco_id)}
                          disabled={l.sem_origem}
                          aria-label={`Marcar ${l.picking}`}
                        />
                      </TableCell>
                    )}
                    <TableCell className="px-3 py-2 font-mono">{l.picking}</TableCell>
                    <TableCell className="max-w-[320px] px-3 py-2">
                      <span className="font-mono">{l.sku}</span>
                      <span className="block truncate text-muted-foreground">{l.descricao}</span>
                    </TableCell>
                    <TableCell className="px-3 py-2">{prio ? <StatusPill tone={prio.tone}>{prio.label}</StatusPill> : <span className="text-muted-foreground">Normal</span>}</TableCell>
                    <TableCell className="px-3 py-2 text-right tabular-nums">{textoSaldoPicking(l.saldo, l.minimo, l.maximo)}</TableCell>
                    <TableCell className="px-3 py-2 text-right tabular-nums">{fmt(l.a_caminho)}</TableCell>
                    <TableCell className="px-3 py-2 text-right tabular-nums">{fmt(l.demanda)}</TableCell>
                    <TableCell className="px-3 py-2 text-right tabular-nums">{fmt(l.alvo)}</TableCell>
                    <TableCell className="px-3 py-2"><SeloOrigem l={l} /></TableCell>
                  </TableRow>
                );
              })}
            </TableBody>
          </Table>
        </div>
      )}

      {total > POR_PAGINA && (
        <div className="flex items-center justify-end gap-2 text-body-sm text-muted-foreground">
          <span className="tabular-nums">{fmt(pagina * POR_PAGINA + 1)}–{fmt(Math.min(total, (pagina + 1) * POR_PAGINA))} de {fmt(total)}</span>
          <Button variant="outline" size="icon" aria-label="Página anterior" disabled={pagina === 0} onClick={() => setPagina((p) => p - 1)}><ChevronLeft className="h-4 w-4" /></Button>
          <Button variant="outline" size="icon" aria-label="Próxima página" disabled={pagina + 1 >= paginas} onClick={() => setPagina((p) => p + 1)}><ChevronRight className="h-4 w-4" /></Button>
        </div>
      )}
    </div>
  );
}
