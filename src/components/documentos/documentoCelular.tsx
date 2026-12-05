/**
 * Peças comuns das telas de documentos de Operação (Gerar Entradas, Gerar Saídas e os
 * detalhes/cadastros que abrem delas) no celular: cartão do documento, menu "Mais ações",
 * barra de seleção presa à base, lista dos selecionados e cartões de itens com lotes.
 * Regra de negócio nenhuma mora aqui: só exibição.
 */
import { ArrowDownToLine, Eye, MoreHorizontal, Plus, RefreshCw, Trash2, X } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger } from "@/components/ui/dropdown-menu";
import { BarraAcoesCelular, PAINEL_CELULAR, StatusPill } from "@/components/ds";
import { useDisponibilidadeImportacao } from "@/components/erp/useImportacaoFluxo";
import { motivoBotaoDesativado } from "@/components/erp/importacaoFluxo";
import type { EventoImportacao } from "@/pages/integracao/retornos/retornos.types";
import { formatDate } from "@/utils/dateTime";
import { cn } from "@/lib/utils";
import { moedaBR } from "./documentoFormato";


/** Rótulo acima do campo, em caixa de frase. */
export function CampoDocumento({ label, htmlFor, className, children }: {
  label: string; htmlFor?: string; className?: string; children: React.ReactNode;
}) {
  return (
    <div className={cn("flex min-w-0 flex-col gap-1", className)}>
      {htmlFor
        ? <label htmlFor={htmlFor} className="text-body-sm font-medium text-muted-foreground">{label}</label>
        : <span className="text-body-sm font-medium text-muted-foreground">{label}</span>}
      {children}
    </div>
  );
}

/** Par rótulo/valor dos cartões de dados do documento (dentro de um <dl>). */
export function InfoDocumento({ label, value, className, valorClassName }: {
  label: string; value: React.ReactNode; className?: string; valorClassName?: string;
}) {
  return (
    <div className={cn("flex min-w-0 flex-col gap-0.5", className)}>
      <dt className="text-caption text-muted-foreground">{label}</dt>
      <dd className={cn("break-words text-body-sm font-medium text-foreground", valorClassName)}>{value || value === 0 ? value : "—"}</dd>
    </div>
  );
}

/** Ações menos usadas da tela no celular (Atualizar, Novo documento, Importar do ERP), num menu só. */
export function MenuMaisAcoesDocumentos({ evento, onAtualizar, atualizando, onNovo, onImportar }: {
  evento: EventoImportacao; onAtualizar: () => void; atualizando: boolean; onNovo?: () => void; onImportar: () => void;
}) {
  // Mesma regra do BotaoImportarERP: o banco diz se há fluxo; tooltip não existe no toque, então o motivo vira texto
  const { linha, isLoading, isError } = useDisponibilidadeImportacao(evento);
  const motivoImportar = isLoading ? null : motivoBotaoDesativado(linha, isError);
  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <Button variant="outline" size="icon" className="h-9 w-9" aria-label="Mais ações">
          <MoreHorizontal aria-hidden="true" />
        </Button>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end" className="w-72">
        <DropdownMenuItem className="min-h-11 gap-2" disabled={atualizando} onSelect={onAtualizar}>
          <RefreshCw className={cn("h-4 w-4", atualizando && "animate-spin")} aria-hidden="true" />Atualizar lista
        </DropdownMenuItem>
        {onNovo && (
          <DropdownMenuItem className="min-h-11 gap-2" onSelect={onNovo}>
            <Plus className="h-4 w-4" aria-hidden="true" />Novo documento
          </DropdownMenuItem>
        )}
        <DropdownMenuItem className="min-h-11 items-start gap-2" disabled={isLoading || !!motivoImportar} onSelect={onImportar}>
          <ArrowDownToLine className="mt-0.5 h-4 w-4" aria-hidden="true" />
          <span className="flex flex-col">
            Importar do ERP
            {motivoImportar && <span className="text-caption text-muted-foreground">{motivoImportar}</span>}
          </span>
        </DropdownMenuItem>
      </DropdownMenuContent>
    </DropdownMenu>
  );
}

/** Cartão de um documento na lista do celular: tocar marca; "Ver" abre o detalhe. */
export function CartaoDocumento({ rotulo, parceiro, metricas, rodape, excluido, selecionado, onSelecionar, onVer }: {
  /** "NF 123400" ou "Pedido 98765". */
  rotulo: string;
  parceiro: string;
  /** Até 3 números (Emissão, SKUs, Volumes…). */
  metricas: { label: string; valor: React.ReactNode }[];
  rodape?: React.ReactNode;
  excluido: boolean;
  selecionado: boolean;
  onSelecionar: () => void;
  onVer: () => void;
}) {
  return (
    <article
      aria-label={`${rotulo}, ${parceiro}${selecionado ? ", selecionado" : ""}`}
      className={cn(
        "space-y-2 rounded-lg border bg-card p-3 transition-colors",
        selecionado ? "border-primary bg-primary/5" : "border-border",
        !excluido && "cursor-pointer",
      )}
      onClick={excluido ? undefined : onSelecionar}
    >
      <div className="flex items-center gap-3">
        {!excluido && (
          <span onClick={(e) => e.stopPropagation()} className="flex">
            <Checkbox className="h-5 w-5" aria-label={`Selecionar ${rotulo}`} checked={selecionado} onCheckedChange={onSelecionar} />
          </span>
        )}
        <span className="min-w-0 flex-1 truncate font-mono text-body font-medium text-foreground">{rotulo}</span>
        {excluido && <StatusPill tone="neutral">Excluído</StatusPill>}
        <Button variant="ghost" size="sm" className="-mr-1 shrink-0" aria-label={`Ver detalhes de ${rotulo}`}
          onClick={(e) => { e.stopPropagation(); onVer(); }}>
          <Eye aria-hidden="true" />Ver
        </Button>
      </div>
      <p className="line-clamp-2 text-body-sm text-foreground">{parceiro}</p>
      <dl className="grid grid-cols-3 gap-2">
        {metricas.map((m) => (
          <div key={m.label} className="min-w-0">
            <dt className="text-caption text-muted-foreground">{m.label}</dt>
            <dd className="truncate text-body-sm font-medium tabular-nums">{m.valor}</dd>
          </div>
        ))}
      </dl>
      {rodape && <p className="line-clamp-2 text-caption text-muted-foreground tabular-nums">{rodape}</p>}
    </article>
  );
}

/** Barra presa à base com o que fazer com os documentos marcados (só no celular). */
export function BarraSelecaoDocumentos({ aberta, qtd, onVer, onLimpar, onExcluir, acaoPrincipal }: {
  aberta: boolean; qtd: number; onVer: () => void; onLimpar: () => void;
  onExcluir?: () => void;
  acaoPrincipal?: { rotulo: string; icone: React.ReactNode; onClick: () => void };
}) {
  return (
    <BarraAcoesCelular
      aberta={aberta}
      aria-label="Ações dos documentos selecionados"
      contexto={
        <>
          <span className="font-medium text-foreground tabular-nums">{qtd} selecionado{qtd === 1 ? "" : "s"}</span>
          <Button variant="link" size="sm" className="h-auto px-1" onClick={onVer}>Ver</Button>
          <Button variant="link" size="sm" className="ml-auto h-auto px-1" onClick={onLimpar}>Limpar</Button>
        </>
      }
    >
      {onExcluir && (
        <Button variant="outline" className="h-11 border-danger/40 text-danger hover:bg-danger/10 hover:text-danger" onClick={onExcluir}>
          <Trash2 aria-hidden="true" />Excluir
        </Button>
      )}
      {acaoPrincipal && (
        <Button className="h-11 flex-1" onClick={acaoPrincipal.onClick}>
          {acaoPrincipal.icone}{acaoPrincipal.rotulo}
        </Button>
      )}
    </BarraAcoesCelular>
  );
}

/** Documentos marcados, inclusive de outras páginas, com opção de tirar um da seleção. */
export function SelecionadosDialog({ aberto, onAbertoChange, itens, onRemover, onLimpar }: {
  aberto: boolean; onAbertoChange: (v: boolean) => void;
  itens: { id: string; rotulo: string; parceiro: string; valor: number }[];
  onRemover: (id: string) => void; onLimpar: () => void;
}) {
  const qtd = itens.length;
  return (
    <Dialog open={aberto} onOpenChange={onAbertoChange}>
      <DialogContent className={cn("sm:max-w-lg", PAINEL_CELULAR)}>
        <DialogHeader>
          <DialogTitle className="text-heading-sm">{qtd} documento{qtd === 1 ? "" : "s"} selecionado{qtd === 1 ? "" : "s"}</DialogTitle>
          <DialogDescription>A seleção vale para todas as páginas da lista.</DialogDescription>
        </DialogHeader>
        <ul className="max-h-[50dvh] divide-y divide-border overflow-y-auto rounded-md border border-border">
          {itens.map((d) => (
            <li key={d.id} className="flex items-center gap-3 px-3 py-2">
              <div className="min-w-0 flex-1">
                <p className="font-mono text-body-sm text-foreground">{d.rotulo}</p>
                <p className="truncate text-caption text-muted-foreground">{d.parceiro}</p>
              </div>
              <span className="shrink-0 text-body-sm tabular-nums text-muted-foreground">{moedaBR(d.valor)}</span>
              <Button variant="ghost" size="icon" className="h-9 w-9 shrink-0 text-muted-foreground"
                aria-label={`Tirar ${d.rotulo} da seleção`} onClick={() => onRemover(d.id)}>
                <X aria-hidden="true" />
              </Button>
            </li>
          ))}
          {qtd === 0 && <li className="px-3 py-6 text-center text-body-sm text-muted-foreground">Nenhum documento selecionado.</li>}
        </ul>
        <DialogFooter className="gap-2">
          <Button variant="outline" onClick={() => { onLimpar(); onAbertoChange(false); }} disabled={qtd === 0}>Limpar seleção</Button>
          <Button onClick={() => onAbertoChange(false)}>Fechar</Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

export interface ItemDocumentoCelular {
  id: string;
  sku?: string;
  descricao?: string;
  quantidade: number;
  valorUnit: number;
  valorTotal: number;
  lotes?: { id: string; lote: string | null; validade: string | null; fabricacao: string | null; serie: string | null; quantidade: number }[];
}

/** Itens do documento (com lotes) em cartões, para o celular. */
export function ItensDocumentoCartoes({ itens, valorTotal }: { itens: ItemDocumentoCelular[]; valorTotal: number }) {
  const totalQtde = itens.reduce((s, it) => s + Number(it.quantidade || 0), 0);
  return (
    <div className="space-y-2 p-3" data-testid="itens-cartoes">
      {itens.map((it) => (
        <article key={it.id} className="space-y-2 rounded-lg border border-border bg-card p-3" aria-label={`SKU ${it.sku}`}>
          <p className="font-mono text-body-sm font-medium text-foreground">{it.sku}</p>
          <p className="line-clamp-2 text-body-sm text-foreground">{it.descricao}</p>
          <dl className="grid grid-cols-3 gap-2">
            <InfoDocumento label="Quantidade" value={Number(it.quantidade).toLocaleString("pt-BR")} valorClassName="tabular-nums" />
            <InfoDocumento label="Valor unit." value={moedaBR(it.valorUnit)} valorClassName="truncate tabular-nums" />
            <InfoDocumento label="Valor total" value={moedaBR(it.valorTotal)} valorClassName="truncate tabular-nums" />
          </dl>
          {it.lotes && it.lotes.length > 0 && (
            <ul className="space-y-1 border-t border-border pt-2 text-caption text-muted-foreground">
              {it.lotes.map((l) => (
                <li key={l.id} className="tabular-nums">
                  Lote <span className="font-mono text-foreground">{l.lote || "—"}</span>
                  {" · "}{Number(l.quantidade).toLocaleString("pt-BR")} un
                  {l.validade && <> · validade {formatDate(l.validade)}</>}
                  {l.fabricacao && <> · fabricação {formatDate(l.fabricacao)}</>}
                  {l.serie && <> · série <span className="font-mono">{l.serie}</span></>}
                </li>
              ))}
            </ul>
          )}
        </article>
      ))}
      <div className="flex items-center justify-between rounded-lg border border-border bg-muted/30 px-3 py-2 text-body-sm">
        <span className="text-muted-foreground">Total: {itens.length} SKU{itens.length === 1 ? "" : "s"} · {totalQtde.toLocaleString("pt-BR")} un</span>
        <span className="font-medium tabular-nums text-foreground">{moedaBR(valorTotal)}</span>
      </div>
    </div>
  );
}
