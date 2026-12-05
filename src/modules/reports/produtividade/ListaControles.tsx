import { ArrowDown, ArrowUp, ChevronLeft, ChevronRight } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import {
  Pagination, PaginationContent, PaginationItem, PaginationLink, PaginationNext, PaginationPrevious,
} from "@/components/ui/pagination";
import { cn } from "@/lib/utils";
import { janelaPaginas } from "./produtividadeCalculo";

/**
 * Peças comuns das listas da Produtividade no celular (cartão por linha, como o
 * ReportTable mobileCard dos outros relatórios): número rotulado, rodapé em
 * caption, seletor "Ordenar por" e paginação que cabe em 360 px.
 */

export function Metrica({ label, valor, className, title }: {
  label: string; valor: React.ReactNode; className?: string; title?: string;
}) {
  return (
    <div className="min-w-0" title={title}>
      <dt className="text-caption text-muted-foreground">{label}</dt>
      <dd className={cn("truncate text-body-sm font-medium tabular-nums", className)}>{valor}</dd>
    </div>
  );
}

/** Rodapé do cartão: partes separadas por " · ", no máximo duas linhas (ou três, para a divisão do tempo). */
export function RodapeCartao({ partes, tresLinhas }: { partes: React.ReactNode[]; tresLinhas?: boolean }) {
  const visiveis = partes.filter((p) => p != null && p !== false && p !== "");
  if (visiveis.length === 0) return null;
  return (
    <p className={cn(tresLinhas ? "line-clamp-3" : "line-clamp-2", "text-caption text-muted-foreground tabular-nums")}>
      {visiveis.map((parte, i) => (
        <span key={i}>
          {i > 0 && " · "}
          {parte}
        </span>
      ))}
    </p>
  );
}

export function OrdenacaoCartoes<K extends string>({ opcoes, valor, direcao, onValor, onDirecao }: {
  opcoes: { valor: K; rotulo: string }[];
  valor: K;
  direcao: "asc" | "desc";
  onValor: (k: K) => void;
  onDirecao: (d: "asc" | "desc") => void;
}) {
  return (
    <div className="flex items-center gap-2">
      <Select value={valor} onValueChange={(v) => onValor(v as K)}>
        <SelectTrigger className="h-9 flex-1 text-body-sm" aria-label="Ordenar por">
          <SelectValue />
        </SelectTrigger>
        <SelectContent>
          {opcoes.map((o) => <SelectItem key={o.valor} value={o.valor}>{o.rotulo}</SelectItem>)}
        </SelectContent>
      </Select>
      <Button
        variant="outline"
        size="sm"
        onClick={() => onDirecao(direcao === "asc" ? "desc" : "asc")}
        aria-label={direcao === "asc" ? "Ordem crescente; tocar para decrescente" : "Ordem decrescente; tocar para crescente"}
      >
        {direcao === "asc" ? <ArrowUp aria-hidden="true" /> : <ArrowDown aria-hidden="true" />}
        {direcao === "asc" ? "Crescente" : "Decrescente"}
      </Button>
    </div>
  );
}

/** Paginação: no celular só anterior/próxima; no desktop, a janela de páginas. */
export function PaginacaoLista({ pagina, total, onPagina, compacta }: {
  pagina: number; total: number; onPagina: (p: number) => void; compacta: boolean;
}) {
  if (total <= 1) return null;
  if (compacta) {
    return (
      <div className="flex items-center justify-between gap-2">
        <Button variant="outline" size="sm" disabled={pagina <= 1} onClick={() => onPagina(pagina - 1)} aria-label="Página anterior">
          <ChevronLeft aria-hidden="true" />Anterior
        </Button>
        <span className="text-caption text-muted-foreground tabular-nums">Página {pagina} de {total}</span>
        <Button variant="outline" size="sm" disabled={pagina >= total} onClick={() => onPagina(pagina + 1)} aria-label="Próxima página">
          Próxima<ChevronRight aria-hidden="true" />
        </Button>
      </div>
    );
  }
  return (
    <div className="flex items-center gap-3">
      <span className="shrink-0 text-caption text-muted-foreground tabular-nums">Página {pagina} de {total}</span>
      <Pagination className="justify-end">
        <PaginationContent>
          <PaginationItem>
            <PaginationPrevious onClick={(e) => { e.preventDefault(); onPagina(Math.max(1, pagina - 1)); }}
              className={pagina === 1 ? "pointer-events-none opacity-50" : "cursor-pointer"} />
          </PaginationItem>
          {janelaPaginas(pagina, total).map((n) => (
            <PaginationItem key={n}>
              <PaginationLink isActive={pagina === n} onClick={(e) => { e.preventDefault(); onPagina(n); }} className="cursor-pointer">{n}</PaginationLink>
            </PaginationItem>
          ))}
          <PaginationItem>
            <PaginationNext onClick={(e) => { e.preventDefault(); onPagina(Math.min(total, pagina + 1)); }}
              className={pagina === total ? "pointer-events-none opacity-50" : "cursor-pointer"} />
          </PaginationItem>
        </PaginationContent>
      </Pagination>
    </div>
  );
}
