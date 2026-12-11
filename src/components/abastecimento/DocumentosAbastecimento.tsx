import { useState } from "react";
import { ChevronLeft, ChevronRight, MoreHorizontal } from "lucide-react";
import { Button } from "@/components/ui/button";
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger } from "@/components/ui/dropdown-menu";
import { Input } from "@/components/ui/input";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Skeleton } from "@/components/ui/skeleton";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { EmptyState, StatusPill } from "@/components/ds";
import { useIsMobile } from "@/hooks/use-mobile";
import type { DocumentoAbast, StatusAbastecimento, TipoAbastecimento } from "@/lib/abastecimentoService";
import { POR_PAGINA_DOCS, STATUS_ABAST, TIPO_ABAST, type FiltroStatus, type FiltrosDocumentos } from "@/lib/abastecimentoExibicao";
import { formatDateTime } from "@/utils/dateTime";

const fmt = (n: number | null | undefined) => (n == null ? "—" : Number(n).toLocaleString("pt-BR"));

interface Props {
  filtros: FiltrosDocumentos;
  onFiltros: (f: FiltrosDocumentos) => void;
  documentos: DocumentoAbast[];
  total: number;
  carregando: boolean;
  podeCancelar: boolean;
  onAbrir: (id: string) => void;
  onCancelar: (id: string) => void;
}

const aberto = (s: StatusAbastecimento) => s === "GERADO" || s === "EM_EXECUCAO";

function Progresso({ d }: { d: DocumentoAbast }) {
  return (
    <span className="tabular-nums">
      {fmt(d.concluidas)}/{fmt(d.tarefas)}
      {d.aguardando_devolucao > 0 && <span className="text-warning"> · {fmt(d.aguardando_devolucao)} a devolver</span>}
    </span>
  );
}

/** Documentos de abastecimento (rpc_abastecimento_painel). */
export function DocumentosAbastecimento({ filtros, onFiltros, documentos, total, carregando, podeCancelar, onAbrir, onCancelar }: Props) {
  const isMobile = useIsMobile();
  const [dataDe, setDataDe] = useState(filtros.dataDe);
  const [dataAte, setDataAte] = useState(filtros.dataAte);
  const paginas = Math.max(1, Math.ceil(total / POR_PAGINA_DOCS));
  const mudar = (p: Partial<FiltrosDocumentos>) => onFiltros({ ...filtros, pagina: 0, ...p });
  const temFiltro = filtros.status !== "ABERTOS" || filtros.tipo !== "TODOS" || !!filtros.dataDe || !!filtros.dataAte;

  return (
    <div className="flex flex-col gap-4">
      <div className="flex flex-wrap items-end gap-3">
        <div className="space-y-1.5">
          <label className="text-body-sm font-medium" htmlFor="abast-doc-status">Status</label>
          <Select value={filtros.status} onValueChange={(v) => mudar({ status: v as FiltroStatus })}>
            <SelectTrigger id="abast-doc-status" className="h-9 w-44"><SelectValue /></SelectTrigger>
            <SelectContent>
              <SelectItem value="ABERTOS">Abertos</SelectItem>
              <SelectItem value="TODOS">Todos</SelectItem>
              {(Object.keys(STATUS_ABAST) as StatusAbastecimento[]).map((s) => <SelectItem key={s} value={s}>{STATUS_ABAST[s].label}</SelectItem>)}
            </SelectContent>
          </Select>
        </div>
        <div className="space-y-1.5">
          <label className="text-body-sm font-medium" htmlFor="abast-doc-tipo">Tipo</label>
          <Select value={filtros.tipo} onValueChange={(v) => mudar({ tipo: v as FiltrosDocumentos["tipo"] })}>
            <SelectTrigger id="abast-doc-tipo" className="h-9 w-48"><SelectValue /></SelectTrigger>
            <SelectContent>
              <SelectItem value="TODOS">Todos</SelectItem>
              {(Object.keys(TIPO_ABAST) as TipoAbastecimento[]).map((t) => <SelectItem key={t} value={t}>{TIPO_ABAST[t]}</SelectItem>)}
            </SelectContent>
          </Select>
        </div>
        <div className="space-y-1.5">
          <label className="text-body-sm font-medium" htmlFor="abast-doc-de">Gerado de</label>
          <Input id="abast-doc-de" type="date" className="h-9 w-40" value={dataDe} onChange={(e) => setDataDe(e.target.value)} onBlur={() => mudar({ dataDe })} />
        </div>
        <div className="space-y-1.5">
          <label className="text-body-sm font-medium" htmlFor="abast-doc-ate">até</label>
          <Input id="abast-doc-ate" type="date" className="h-9 w-40" value={dataAte} onChange={(e) => setDataAte(e.target.value)} onBlur={() => mudar({ dataAte })} />
        </div>
        {temFiltro && (
          <Button variant="ghost" size="sm" onClick={() => { setDataDe(""); setDataAte(""); onFiltros({ status: "ABERTOS", tipo: "TODOS", dataDe: "", dataAte: "", pagina: 0 }); }}>
            Limpar
          </Button>
        )}
      </div>

      {isMobile ? (
        <div className="flex flex-col gap-2">
          {carregando && Array.from({ length: 3 }).map((_, i) => <Skeleton key={i} className="h-24 w-full rounded-lg" />)}
          {!carregando && documentos.length === 0 && (
            <EmptyState title="Nenhum abastecimento" description="Os abastecimentos aparecem aqui quando o gestor gera tarefas ou a separação pede a falta." />
          )}
          {documentos.map((d) => (
            <button key={d.id} type="button" onClick={() => onAbrir(d.id)} className="rounded-lg border border-border bg-card p-4 text-left">
              <div className="flex items-center justify-between gap-2">
                <span className="text-body font-medium">{TIPO_ABAST[d.tipo] ?? d.tipo}</span>
                <StatusPill tone={STATUS_ABAST[d.status]?.tone ?? "neutral"}>{STATUS_ABAST[d.status]?.label ?? d.status}</StatusPill>
              </div>
              <p className="mt-1 text-body-sm">Tarefas <Progresso d={d} /></p>
              <p className="mt-1 text-caption text-muted-foreground">{formatDateTime(d.criado_em)}{d.criado_por ? ` · ${d.criado_por}` : ""}</p>
            </button>
          ))}
        </div>
      ) : (
        <div className="overflow-x-auto rounded-lg border border-border">
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead className="text-caption font-medium text-muted-foreground">Gerado em</TableHead>
                <TableHead className="text-caption font-medium text-muted-foreground">Tipo</TableHead>
                <TableHead className="text-caption font-medium text-muted-foreground">Status</TableHead>
                <TableHead className="text-right text-caption font-medium text-muted-foreground">Tarefas concluídas</TableHead>
                <TableHead className="text-right text-caption font-medium text-muted-foreground">Unidades</TableHead>
                <TableHead className="text-caption font-medium text-muted-foreground">Gerado por</TableHead>
                <TableHead className="text-caption font-medium text-muted-foreground">Observação</TableHead>
                <TableHead className="w-12"><span className="sr-only">Ações</span></TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {carregando && Array.from({ length: 5 }).map((_, i) => (
                <TableRow key={i}><TableCell colSpan={8}><Skeleton className="h-5 w-full" /></TableCell></TableRow>
              ))}
              {!carregando && documentos.length === 0 && (
                <TableRow className="hover:bg-transparent">
                  <TableCell colSpan={8}>
                    <EmptyState title="Nenhum abastecimento" description="Os abastecimentos aparecem aqui quando o gestor gera tarefas ou a separação pede a falta." />
                  </TableCell>
                </TableRow>
              )}
              {documentos.map((d) => (
                <TableRow key={d.id} className="cursor-pointer text-body-sm hover:bg-muted/50" onClick={() => onAbrir(d.id)}>
                  <TableCell className="px-3 py-2 tabular-nums">{formatDateTime(d.criado_em)}</TableCell>
                  <TableCell className="px-3 py-2">{TIPO_ABAST[d.tipo] ?? d.tipo}</TableCell>
                  <TableCell className="px-3 py-2"><StatusPill tone={STATUS_ABAST[d.status]?.tone ?? "neutral"}>{STATUS_ABAST[d.status]?.label ?? d.status}</StatusPill></TableCell>
                  <TableCell className="px-3 py-2 text-right"><Progresso d={d} /></TableCell>
                  <TableCell className="px-3 py-2 text-right tabular-nums">{fmt(d.total_itens)}</TableCell>
                  <TableCell className="px-3 py-2">{d.criado_por || "—"}</TableCell>
                  <TableCell className="max-w-[240px] truncate px-3 py-2 text-muted-foreground">{d.observacao || "—"}</TableCell>
                  <TableCell className="px-3 py-2" onClick={(e) => e.stopPropagation()}>
                    <DropdownMenu>
                      <DropdownMenuTrigger asChild>
                        <Button variant="ghost" size="icon" aria-label="Ações do abastecimento"><MoreHorizontal className="h-4 w-4" /></Button>
                      </DropdownMenuTrigger>
                      <DropdownMenuContent align="end">
                        <DropdownMenuItem onClick={() => onAbrir(d.id)}>Ver tarefas</DropdownMenuItem>
                        {podeCancelar && aberto(d.status) && (
                          <DropdownMenuItem className="text-danger focus:text-danger" onClick={() => onCancelar(d.id)}>Cancelar abastecimento</DropdownMenuItem>
                        )}
                      </DropdownMenuContent>
                    </DropdownMenu>
                  </TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        </div>
      )}

      {total > POR_PAGINA_DOCS && (
        <div className="flex items-center justify-end gap-2 text-body-sm text-muted-foreground">
          <span className="tabular-nums">{fmt(filtros.pagina * POR_PAGINA_DOCS + 1)}–{fmt(Math.min(total, (filtros.pagina + 1) * POR_PAGINA_DOCS))} de {fmt(total)}</span>
          <Button variant="outline" size="icon" aria-label="Página anterior" disabled={filtros.pagina === 0} onClick={() => onFiltros({ ...filtros, pagina: filtros.pagina - 1 })}><ChevronLeft className="h-4 w-4" /></Button>
          <Button variant="outline" size="icon" aria-label="Próxima página" disabled={filtros.pagina + 1 >= paginas} onClick={() => onFiltros({ ...filtros, pagina: filtros.pagina + 1 })}><ChevronRight className="h-4 w-4" /></Button>
        </div>
      )}
    </div>
  );
}
