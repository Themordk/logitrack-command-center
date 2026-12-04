import { useMemo, useState } from "react";
import { AlertTriangle, Eye, RefreshCw, Search, Unlink } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Skeleton } from "@/components/ui/skeleton";
import { Tooltip, TooltipContent, TooltipProvider, TooltipTrigger } from "@/components/ui/tooltip";
import { EmptyState, PAINEL_CELULAR, StatusPill } from "@/components/ds";
import { ChipsFiltro, ListaCartoes } from "@/components/movimentos/celular";
import { InfoDocumento } from "@/components/documentos/documentoCelular";
import { CAMPO_FILTRO, moedaBR } from "@/components/documentos/documentoFormato";
import { DescricaoCell } from "@/components/DescricaoCell";
import { SortableTh } from "@/components/tabela/SortableTh";
import { IntegracaoDocumentoStatus } from "@/components/integracao/IntegracaoDocumentoStatus";
import { DocumentosRemovidosBloco } from "@/components/movimentos/DocumentosRemovidosBloco";
import { ErpStatusBadge, erpBadgeApplies } from "@/components/movimentos/ErpStatusBadge";
import { useTableSort } from "@/hooks/useTableSort";
import { parseError } from "@/lib/errorMapper";
import { cn } from "@/lib/utils";
import { formatDate, formatDateTime } from "@/utils/dateTime";
import type {
  ArmazenagemDetalheEntrada,
  ConferenciaDetalheEntrada,
  DocumentoVinculadoEntrada,
  InformacoesDetalheEntrada,
  ItemDetalheEntrada,
} from "@/lib/movimentoEntradaDetalheService";
import {
  alertasItem,
  contarFiltrosItens,
  diferencaItem,
  filtrosItensVisiveis,
  fmtQtd,
  itemAtendeBusca,
  itemAtendeFiltro,
  ordenarItensEntrada,
  ROTULO_FILTRO_ITENS,
  ROTULO_ORDEM_ITENS,
  seloExecucao,
  seloStatusItem,
  seloStatusMovimento,
  textoDiferenca,
  type FiltroItensEntrada,
  type OrdemItensEntrada,
} from "@/lib/movimentoEntradaExibicao";

/** Classes das tabelas do detalhe (desktop). */
const TH = "px-3 py-2 text-caption font-medium text-muted-foreground";
const TD = "px-3 py-2 text-body-sm text-foreground";
const LINHA = "border-b border-border/60 transition-colors hover:bg-muted/50";

const mesmaSku = (a: string | null | undefined, alvo: string) => !!alvo && (a ?? "").trim().toLowerCase() === alvo;

/* ─────────────────────────── Estados da aba ─────────────────────────── */

export function CarregandoAba({ cartoes }: { cartoes: boolean }) {
  return (
    <div className="space-y-2 p-3" aria-busy="true" aria-label="Carregando">
      {Array.from({ length: cartoes ? 4 : 6 }).map((_, i) => <Skeleton key={i} className={cartoes ? "h-28 w-full" : "h-9 w-full"} />)}
    </div>
  );
}

/** Erro ao carregar uma aba do detalhe: mensagem do errorMapper + tentar de novo. */
export function ErroAbaDetalhe({ erro, onTentar }: { erro: unknown; onTentar: () => void }) {
  const parsed = parseError(erro, "movimento-entrada-detalhe");
  return (
    <div className="flex flex-col items-center justify-center gap-2 px-4 py-12 text-center">
      <AlertTriangle className="h-5 w-5 text-warning" aria-hidden="true" />
      <p className="text-body-sm text-foreground">{parsed.title}</p>
      {parsed.instruction && <p className="text-caption text-muted-foreground">{parsed.instruction}</p>}
      <Button variant="outline" size="sm" onClick={onTentar} className="mt-1">
        <RefreshCw aria-hidden="true" /> Tentar de novo
      </Button>
    </div>
  );
}

/* ─────────────────────────── Itens ─────────────────────────── */

export function ItensEntradaAba({ itens, isMobile, skuDestaque, filtro, onFiltro, onAbrirItem, scrollEl }: {
  itens: ItemDetalheEntrada[];
  isMobile: boolean;
  /** SKU do filtro da lista: a linha fica destacada e a tela rola até ela. */
  skuDestaque: string;
  filtro: FiltroItensEntrada;
  onFiltro: (f: FiltroItensEntrada) => void;
  onAbrirItem: (item: ItemDetalheEntrada) => void;
  scrollEl: HTMLElement | null;
}) {
  const [busca, setBusca] = useState("");
  const [ordem, setOrdem] = useState<OrdemItensEntrada>("situacao");
  const contagem = useMemo(() => contarFiltrosItens(itens), [itens]);
  const visiveis = useMemo(
    () => itens.filter((i) => itemAtendeFiltro(i, filtro) && itemAtendeBusca(i, busca)),
    [itens, filtro, busca],
  );
  const ordenados = useMemo(() => ordenarItensEntrada(visiveis, ordem), [visiveis, ordem]);
  const sort = useTableSort(visiveis, "sku", {
    status_item_movimento: (r: ItemDetalheEntrada) => seloStatusItem(r.status_item_movimento).rotulo,
  });

  const chips = (
    <ChipsFiltro
      rotulo="Filtrar itens por situação"
      compacto={!isMobile}
      valor={filtro}
      onChange={onFiltro}
      opcoes={filtrosItensVisiveis(contagem, filtro).map((f) => ({ valor: f, rotulo: ROTULO_FILTRO_ITENS[f], contagem: contagem[f] }))}
    />
  );
  const vazio = (
    <EmptyState
      title={itens.length === 0 ? "Movimento sem itens" : "Nenhum item nesse filtro"}
      description={itens.length === 0 ? "Os itens aparecem quando as NFs do movimento têm produtos." : "Troque o filtro ou limpe a busca para ver os demais itens."}
    />
  );

  if (!isMobile) {
    return (
      <div className="flex flex-col">
        <div className="border-b border-border px-3 py-2">{chips}</div>
        <TooltipProvider>
          <table className="w-full">
            <thead className="sticky top-0 z-10 bg-card">
              <tr className="border-b border-border">
                <th className={cn(TH, "w-8")}><span className="sr-only">Alertas</span></th>
                <SortableTh label="SKU" sortKey="sku" activeKey={sort.sortKey} dir={sort.sortDir} onSort={sort.toggleSort} className={TH} />
                <SortableTh label="Descrição" sortKey="descricao" activeKey={sort.sortKey} dir={sort.sortDir} onSort={sort.toggleSort} className={TH} />
                <SortableTh label="Esperada" sortKey="qtd_esperada" activeKey={sort.sortKey} dir={sort.sortDir} onSort={sort.toggleSort} align="right" className={TH} />
                <SortableTh label="Conferida" sortKey="qtd_conferida" activeKey={sort.sortKey} dir={sort.sortDir} onSort={sort.toggleSort} align="right" className={TH} />
                <SortableTh label="Armazenada" sortKey="qtd_armazenada" activeKey={sort.sortKey} dir={sort.sortDir} onSort={sort.toggleSort} align="right" className={TH} />
                <SortableTh label="Status" sortKey="status_item_movimento" activeKey={sort.sortKey} dir={sort.sortDir} onSort={sort.toggleSort} className={TH} />
              </tr>
            </thead>
            <tbody>
              {sort.sortedRows.map((item) => {
                const alertas = alertasItem(item);
                const selo = seloStatusItem(item.status_item_movimento);
                const dif = diferencaItem(item);
                const hit = mesmaSku(item.sku, skuDestaque);
                return (
                  <tr key={item.movimento_item_id} data-tab-sku="itens" data-sku-hit={hit ? "true" : undefined}
                    className={cn(LINHA, "cursor-pointer", hit && "bg-primary/10")} onClick={() => onAbrirItem(item)}>
                    <td className={cn(TD, "text-center")}>
                      {alertas.length > 0 && (
                        <Tooltip>
                          <TooltipTrigger asChild>
                            <span className="inline-flex" aria-label={alertas.join(", ")}>
                              <AlertTriangle className="h-4 w-4 text-warning" aria-hidden="true" />
                            </span>
                          </TooltipTrigger>
                          <TooltipContent side="right">{alertas.join(" · ")}</TooltipContent>
                        </Tooltip>
                      )}
                    </td>
                    <td className={cn(TD, "font-mono")}>{item.sku}</td>
                    <td className={TD}><DescricaoCell text={item.descricao} /></td>
                    <td className={cn(TD, "text-right tabular-nums")}>{fmtQtd(item.qtd_esperada)}</td>
                    <td className={cn(TD, "text-right tabular-nums")}>
                      {fmtQtd(item.qtd_conferida)}
                      {dif != null && <span className={cn("ml-1 text-caption", dif < 0 ? "text-danger" : "text-warning")}>({dif > 0 ? "+" : ""}{fmtQtd(dif)})</span>}
                    </td>
                    <td className={cn(TD, "text-right tabular-nums")}>{item.qtd_armazenada == null ? "—" : fmtQtd(item.qtd_armazenada)}</td>
                    <td className={TD}><StatusPill tone={selo.tom}>{selo.rotulo}</StatusPill></td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </TooltipProvider>
        {visiveis.length === 0 && vazio}
      </div>
    );
  }

  return (
    <div className="space-y-3 p-3">
      {chips}
      <div className="flex gap-2">
        <div className="relative min-w-0 flex-1">
          <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" aria-hidden="true" />
          <input
            type="search"
            aria-label="Buscar item por SKU ou descrição"
            placeholder="SKU ou descrição"
            value={busca}
            onChange={(e) => setBusca(e.target.value)}
            className={cn(CAMPO_FILTRO, "h-11 pl-9")}
          />
        </div>
        <select aria-label="Ordenar itens por" value={ordem} onChange={(e) => setOrdem(e.target.value as OrdemItensEntrada)} className={cn(CAMPO_FILTRO, "h-11 w-32 shrink-0")}>
          {(Object.keys(ROTULO_ORDEM_ITENS) as OrdemItensEntrada[]).map((o) => <option key={o} value={o}>{ROTULO_ORDEM_ITENS[o]}</option>)}
        </select>
      </div>
      {ordenados.length === 0 ? vazio : (
        <ListaCartoes
          aria-label="Itens do movimento"
          itens={ordenados}
          chave={(i) => i.movimento_item_id}
          scrollEl={scrollEl}
          render={(i) => <CartaoItemEntrada item={i} destaque={mesmaSku(i.sku, skuDestaque)} onAbrir={() => onAbrirItem(i)} />}
        />
      )}
    </div>
  );
}

function CartaoItemEntrada({ item, destaque, onAbrir }: { item: ItemDetalheEntrada; destaque: boolean; onAbrir: () => void }) {
  const selo = seloStatusItem(item.status_item_movimento);
  const dif = diferencaItem(item);
  const alertas = alertasItem(item);
  return (
    <article
      role="button"
      tabIndex={0}
      data-tab-sku="itens"
      data-sku-hit={destaque ? "true" : undefined}
      aria-label={`SKU ${item.sku}, ${selo.rotulo}`}
      onClick={onAbrir}
      onKeyDown={(e) => { if (e.key === "Enter" || e.key === " ") { e.preventDefault(); onAbrir(); } }}
      className={cn(
        "cursor-pointer space-y-2 rounded-lg border bg-card p-3 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring",
        destaque ? "border-primary bg-primary/5" : "border-border",
      )}
    >
      <div className="flex items-center gap-2">
        <span className="min-w-0 flex-1 truncate font-mono text-body font-medium text-foreground">{item.sku}</span>
        <StatusPill tone={selo.tom}>{selo.rotulo}</StatusPill>
      </div>
      <p className="line-clamp-2 text-body-sm text-foreground">{item.descricao}</p>
      <dl className="grid grid-cols-3 gap-2">
        <Numero rotulo="Esperada" valor={fmtQtd(item.qtd_esperada)} />
        <Numero rotulo="Conferida" valor={fmtQtd(item.qtd_conferida)} />
        <Numero rotulo="Armazenada" valor={item.qtd_armazenada == null ? "—" : fmtQtd(item.qtd_armazenada)} />
      </dl>
      {(dif != null || alertas.length > 0) && (
        <p className="flex flex-wrap gap-x-3 text-caption">
          {dif != null && <span className={cn("font-medium", dif < 0 ? "text-danger" : "text-warning")}>{textoDiferenca(dif)}</span>}
          {alertas.map((a) => <span key={a} className="text-warning">{a}</span>)}
        </p>
      )}
    </article>
  );
}

function Numero({ rotulo, valor }: { rotulo: string; valor: string }) {
  return (
    <div className="min-w-0">
      <dt className="text-caption text-muted-foreground">{rotulo}</dt>
      <dd className="text-body-sm font-medium tabular-nums text-foreground">{valor}</dd>
    </div>
  );
}

/* ─────────────────────────── Conferência ─────────────────────────── */

export function ConferenciasEntradaAba({ linhas, isMobile, skuDestaque, scrollEl }: {
  linhas: ConferenciaDetalheEntrada[];
  isMobile: boolean;
  skuDestaque: string;
  scrollEl: HTMLElement | null;
}) {
  const sort = useTableSort(linhas, "sku");
  const vazio = <EmptyState title="Nenhuma conferência registrada" description="As leituras aparecem aqui quando o operador confere os itens no coletor." />;
  if (linhas.length === 0) return vazio;

  if (isMobile) {
    return (
      <div className="p-3">
        <ListaCartoes
          aria-label="Conferências do movimento"
          itens={linhas}
          chave={(c) => c.tarefa_execucao_id}
          scrollEl={scrollEl}
          estimativa={132}
          render={(c) => <CartaoConferencia c={c} destaque={mesmaSku(c.sku, skuDestaque)} />}
        />
      </div>
    );
  }

  return (
    <table className="w-full">
      <thead className="sticky top-0 z-10 bg-card">
        <tr className="border-b border-border">
          {([
            ["SKU", "sku", "left"], ["Descrição", "descricao", "left"], ["Operador", "operador", "left"], ["Qtd", "quantidade_executada", "right"],
            ["HU", "codigo_hu", "left"], ["Lote", "lote", "left"], ["Fabricação", "fabricacao", "left"], ["Validade", "validade", "left"],
            ["Série", "serie", "left"], ["Status", "status", "left"], ["Início", "iniciado_em", "left"], ["Término", "concluido_em", "left"],
          ] as const).map(([label, chave, align]) => (
            <SortableTh key={chave} label={label} sortKey={chave} activeKey={sort.sortKey} dir={sort.sortDir} onSort={sort.toggleSort} align={align} className={TH} />
          ))}
        </tr>
      </thead>
      <tbody>
        {sort.sortedRows.map((c) => {
          const hit = mesmaSku(c.sku, skuDestaque);
          const selo = seloExecucao(c.status);
          return (
            <tr key={c.tarefa_execucao_id} data-tab-sku="conferencia" data-sku-hit={hit ? "true" : undefined} className={cn(LINHA, hit && "bg-primary/10")}>
              <td className={cn(TD, "font-mono")}>{c.sku}</td>
              <td className={TD}><DescricaoCell text={c.descricao} minWidth={180} maxWidth={280} /></td>
              <td className={TD}>{c.operador || "—"}</td>
              <td className={cn(TD, "text-right tabular-nums")}>{fmtQtd(c.quantidade_executada)}</td>
              <td className={cn(TD, "font-mono")}>{c.codigo_hu || "—"}</td>
              <td className={TD}>{c.lote || "—"}</td>
              <td className={cn(TD, "tabular-nums")}>{formatDate(c.fabricacao)}</td>
              <td className={cn(TD, "tabular-nums")}>{formatDate(c.validade)}</td>
              <td className={TD}>{c.serie || "—"}</td>
              <td className={TD}><StatusPill tone={selo.tom}>{selo.rotulo}</StatusPill></td>
              <td className={cn(TD, "whitespace-nowrap tabular-nums")}>{formatDateTime(c.iniciado_em)}</td>
              <td className={cn(TD, "whitespace-nowrap tabular-nums")}>{formatDateTime(c.concluido_em)}</td>
            </tr>
          );
        })}
      </tbody>
    </table>
  );
}

function CartaoConferencia({ c, destaque, noItem }: { c: ConferenciaDetalheEntrada; destaque: boolean; noItem?: boolean }) {
  const selo = seloExecucao(c.status);
  const lote = [c.lote && `Lote ${c.lote}`, c.validade && `Val. ${formatDate(c.validade)}`, c.serie && `Série ${c.serie}`].filter(Boolean).join(" · ");
  return (
    <article data-tab-sku="conferencia" data-sku-hit={destaque ? "true" : undefined}
      className={cn("space-y-1.5 rounded-lg border bg-card p-3", destaque ? "border-primary bg-primary/5" : "border-border")}>
      {noItem ? (
        <div className="flex items-center gap-2">
          <p className="min-w-0 flex-1 text-body-sm tabular-nums text-foreground">
            <span className="font-medium">{fmtQtd(c.quantidade_executada)} un</span>
            {c.codigo_hu && <span className="text-muted-foreground"> · HU <span className="font-mono">{c.codigo_hu}</span></span>}
          </p>
          <StatusPill tone={selo.tom}>{selo.rotulo}</StatusPill>
        </div>
      ) : (
        <>
          <div className="flex items-center gap-2">
            <span className="min-w-0 flex-1 truncate font-mono text-body font-medium text-foreground">{c.sku}</span>
            <StatusPill tone={selo.tom}>{selo.rotulo}</StatusPill>
          </div>
          <p className="line-clamp-2 text-body-sm text-foreground">{c.descricao}</p>
          <p className="text-body-sm tabular-nums text-foreground">
            <span className="font-medium">{fmtQtd(c.quantidade_executada)} un</span>
            {c.codigo_hu && <span className="text-muted-foreground"> · HU <span className="font-mono">{c.codigo_hu}</span></span>}
          </p>
        </>
      )}
      {lote && <p className="text-caption text-muted-foreground tabular-nums">{lote}</p>}
      <p className="truncate text-caption text-muted-foreground tabular-nums">{c.operador || "Sem operador"} · {formatDateTime(c.concluido_em ?? c.iniciado_em)}</p>
    </article>
  );
}

/* ─────────────────────────── Armazenagem ─────────────────────────── */

export function ArmazenagensEntradaAba({ linhas, isMobile, skuDestaque, scrollEl }: {
  linhas: ArmazenagemDetalheEntrada[];
  isMobile: boolean;
  skuDestaque: string;
  scrollEl: HTMLElement | null;
}) {
  const sort = useTableSort(linhas, "sku");
  if (linhas.length === 0) {
    return <EmptyState title="Nada armazenado ainda" description="As armazenagens aparecem aqui quando o movimento é liberado e os itens vão para o endereço." />;
  }

  if (isMobile) {
    return (
      <div className="p-3">
        <ListaCartoes
          aria-label="Armazenagens do movimento"
          itens={linhas}
          chave={(a) => a.tarefa_execucao_id}
          scrollEl={scrollEl}
          estimativa={116}
          render={(a) => <CartaoArmazenagem a={a} destaque={mesmaSku(a.sku, skuDestaque)} />}
        />
      </div>
    );
  }

  return (
    <table className="w-full">
      <thead className="sticky top-0 z-10 bg-card">
        <tr className="border-b border-border">
          {([
            ["SKU", "sku", "left"], ["Descrição", "descricao_sku", "left"], ["HU", "codigo_hu", "left"], ["Endereço destino", "endereco", "left"],
            ["Quantidade", "quantidade_executada", "right"], ["Operador", "login", "left"], ["Data da execução", "concluido_em", "left"],
          ] as const).map(([label, chave, align]) => (
            <SortableTh key={chave} label={label} sortKey={chave} activeKey={sort.sortKey} dir={sort.sortDir} onSort={sort.toggleSort} align={align} className={TH} />
          ))}
        </tr>
      </thead>
      <tbody>
        {sort.sortedRows.map((a) => {
          const hit = mesmaSku(a.sku, skuDestaque);
          return (
            <tr key={a.tarefa_execucao_id} data-tab-sku="armazenagem" data-sku-hit={hit ? "true" : undefined} className={cn(LINHA, hit && "bg-primary/10")}>
              <td className={cn(TD, "font-mono")}>{a.sku || "—"}</td>
              <td className={TD}><DescricaoCell text={a.descricao_sku} minWidth={180} maxWidth={280} /></td>
              <td className={cn(TD, "font-mono")}>{a.codigo_hu || "—"}</td>
              <td className={cn(TD, "font-mono")}>{a.endereco || "—"}</td>
              <td className={cn(TD, "text-right tabular-nums")}>{fmtQtd(a.quantidade_executada)}</td>
              <td className={TD}>{a.login || "—"}</td>
              <td className={cn(TD, "whitespace-nowrap tabular-nums")}>{formatDateTime(a.concluido_em)}</td>
            </tr>
          );
        })}
      </tbody>
    </table>
  );
}

function CartaoArmazenagem({ a, destaque, noItem }: { a: ArmazenagemDetalheEntrada; destaque: boolean; noItem?: boolean }) {
  return (
    <article data-tab-sku="armazenagem" data-sku-hit={destaque ? "true" : undefined}
      className={cn("space-y-1.5 rounded-lg border bg-card p-3", destaque ? "border-primary bg-primary/5" : "border-border")}>
      {!noItem && (
        <>
          <div className="flex items-center gap-2">
            <span className="min-w-0 flex-1 truncate font-mono text-body font-medium text-foreground">{a.sku || "—"}</span>
            <span className="shrink-0 text-body-sm font-medium tabular-nums text-foreground">{fmtQtd(a.quantidade_executada)} un</span>
          </div>
          <p className="line-clamp-2 text-body-sm text-foreground">{a.descricao_sku || "—"}</p>
        </>
      )}
      {noItem && <p className="text-body-sm font-medium tabular-nums text-foreground">{fmtQtd(a.quantidade_executada)} un</p>}
      <p className="text-body-sm text-foreground">
        <span className="text-muted-foreground">Endereço </span><span className="font-mono">{a.endereco || "—"}</span>
        {a.codigo_hu && <span className="text-muted-foreground"> · HU <span className="font-mono">{a.codigo_hu}</span></span>}
      </p>
      <p className="truncate text-caption text-muted-foreground tabular-nums">{a.login || "Sem operador"} · {formatDateTime(a.concluido_em)}</p>
    </article>
  );
}

/* ─────────────────────────── Informações ─────────────────────────── */

const STATUS_REMOVER_DOC = ["GERADO", "LIBERADO", "ERRO_TRANSPORTADOR", "EM_CONFERENCIA", "CONFERIDO", "DIVERGENCIA"];

export function InformacoesEntradaAba({ dados, isMobile, hasErp, resumoErp, movimentoId, status, podeRemoverDoc, onRemover }: {
  dados: InformacoesDetalheEntrada;
  isMobile: boolean;
  hasErp: boolean;
  resumoErp: string | null;
  movimentoId: string;
  status: string | null;
  podeRemoverDoc: boolean;
  onRemover: (doc: DocumentoVinculadoEntrada) => void;
}) {
  const info = dados.informacoes;
  const docs = dados.documentos ?? [];
  const selo = seloStatusMovimento(info.status);
  const volumesDivergem = info.confirma_volume && info.total_volume != null && info.total_volume_conferido != null
    && Number(info.total_volume) !== Number(info.total_volume_conferido);
  const verDoc = (doc: DocumentoVinculadoEntrada) => {
    window.location.hash = `#/atividades/entradas?detalhe=${doc.documento_entrada_id}&origem=mov-entrada&movimento=${movimentoId}`;
  };
  const motivoNaoRemover = (): string | null => {
    if (!STATUS_REMOVER_DOC.includes(status ?? "")) return "Só dá para remover antes da armazenagem (até Divergência).";
    if (docs.length <= 1) return "Único documento do movimento. Use Cancelar movimento.";
    return null;
  };
  const motivo = motivoNaoRemover();

  const bloco = (titulo: string, children: React.ReactNode) => (
    <section className="rounded-lg border border-border bg-card p-4">
      <h3 className="mb-3 text-heading-sm text-foreground">{titulo}</h3>
      {children}
    </section>
  );

  return (
    <div className={cn("space-y-4", isMobile ? "p-3" : "p-4")}>
      {bloco("Identificação", (
        <dl className="grid grid-cols-2 gap-4 md:grid-cols-3">
          <InfoDocumento label="Nº do movimento" value={`MOV-${info.numero_movimento ?? "—"}`} valorClassName="font-mono" />
          <InfoDocumento label="Status" value={<StatusPill tone={selo.tom}>{selo.rotulo}</StatusPill>} />
          <InfoDocumento label="Criado em" value={formatDateTime(info.created_at)} valorClassName="tabular-nums" />
          <InfoDocumento label="Tipo de entrada" value={info.tipo_entrada_descricao} />
          {info.finalizado_em && <InfoDocumento label="Finalizado em" value={formatDateTime(info.finalizado_em)} valorClassName="tabular-nums" />}
          {hasErp && (erpBadgeApplies(resumoErp) || info.status === "EXPORTADO") && (
            <InfoDocumento label="Status ERP" value={<ErpStatusBadge resumo={resumoErp} />} />
          )}
        </dl>
      ))}

      {bloco("Volumes", (
        <dl className="grid grid-cols-3 gap-4">
          <InfoDocumento label="Confirma volume" value={info.confirma_volume ? "Sim" : "Não"} />
          <InfoDocumento label="Recebidos" value={info.total_volume == null ? "—" : fmtQtd(info.total_volume)} valorClassName="tabular-nums" />
          <InfoDocumento label="Conferidos" value={info.total_volume_conferido == null ? "—" : fmtQtd(info.total_volume_conferido)}
            valorClassName={cn("tabular-nums", volumesDivergem && "text-danger")} />
        </dl>
      ))}

      {bloco("Dados do movimento", (
        <dl className="grid grid-cols-2 gap-4">
          <InfoDocumento label="Armazém" value={info.armazem_descricao} />
          <InfoDocumento label="Box" value={info.box_descricao} />
          <InfoDocumento label="Placa do veículo" value={info.placa_veiculo} valorClassName="font-mono" />
          <InfoDocumento label="Valor da descarga" value={info.valor_descarga != null ? moedaBR(info.valor_descarga) : null} valorClassName="tabular-nums" />
          <InfoDocumento label="Crossdocking" value={info.crossdocking ? "Sim" : "Não"} />
          <InfoDocumento label="Observação" value={info.observacao} className="col-span-2" />
        </dl>
      ))}

      {bloco(`Documentos vinculados (${docs.length})`, docs.length === 0 ? (
        <p className="text-body-sm text-muted-foreground">Nenhum documento vinculado.</p>
      ) : isMobile ? (
        <ul className="space-y-2">
          {docs.map((doc, idx) => (
            <li key={doc.documento_entrada_id || idx} className="space-y-2 rounded-lg border border-border p-3">
              <div className="flex items-center gap-2">
                <span className="min-w-0 flex-1 truncate font-mono text-body font-medium">NF {doc.numero_nota}</span>
                <span className="text-body-sm font-medium tabular-nums">{moedaBR(doc.valor_total_nota)}</span>
              </div>
              <p className="truncate text-body-sm text-foreground">{doc.razaosocial || "—"}</p>
              <p className="text-caption text-muted-foreground tabular-nums">{fmtQtd(doc.total_skus)} SKUs · {doc.qtd_volume == null ? "—" : fmtQtd(doc.qtd_volume)} volumes</p>
              {doc.integracao && <IntegracaoDocumentoStatus integracao={doc.integracao} />}
              <div className="flex gap-2">
                <Button variant="outline" className="h-11 flex-1" disabled={!doc.documento_entrada_id} onClick={() => verDoc(doc)}>
                  <Eye aria-hidden="true" /> Ver NF
                </Button>
                {podeRemoverDoc && (
                  <Button variant="outline" className="h-11 flex-1" disabled={!!motivo || !doc.documento_entrada_id} onClick={() => onRemover(doc)}>
                    <Unlink aria-hidden="true" /> Remover
                  </Button>
                )}
              </div>
              {podeRemoverDoc && motivo && <p className="text-caption text-muted-foreground">{motivo}</p>}
            </li>
          ))}
        </ul>
      ) : (
        <TooltipProvider>
          <table className="w-full">
            <thead>
              <tr className="border-b border-border">
                <th className={cn(TH, "text-left")}>NF</th>
                <th className={cn(TH, "text-left")}>Parceiro</th>
                <th className={cn(TH, "text-right")}>SKUs</th>
                <th className={cn(TH, "text-right")}>Volumes</th>
                <th className={cn(TH, "text-right")}>Valor</th>
                <th className={cn(TH, "text-left")}>Integração</th>
                <th className={cn(TH, "text-right")}><span className="sr-only">Ações</span></th>
              </tr>
            </thead>
            <tbody>
              {docs.map((doc, idx) => (
                <tr key={doc.documento_entrada_id || idx} className={LINHA}>
                  <td className={cn(TD, "font-mono")}>{doc.numero_nota}</td>
                  <td className={cn(TD, "max-w-[220px] truncate")}>{doc.razaosocial || "—"}</td>
                  <td className={cn(TD, "text-right tabular-nums")}>{fmtQtd(doc.total_skus)}</td>
                  <td className={cn(TD, "text-right tabular-nums")}>{doc.qtd_volume == null ? "—" : fmtQtd(doc.qtd_volume)}</td>
                  <td className={cn(TD, "text-right tabular-nums")}>{moedaBR(doc.valor_total_nota)}</td>
                  <td className={TD}><IntegracaoDocumentoStatus integracao={doc.integracao} /></td>
                  <td className={cn(TD, "whitespace-nowrap text-right")}>
                    <Tooltip>
                      <TooltipTrigger asChild>
                        <Button variant="ghost" size="icon" className="h-8 w-8" aria-label="Ver documento de entrada"
                          disabled={!doc.documento_entrada_id} onClick={() => verDoc(doc)}>
                          <Eye aria-hidden="true" />
                        </Button>
                      </TooltipTrigger>
                      <TooltipContent>Ver documento de entrada</TooltipContent>
                    </Tooltip>
                    {podeRemoverDoc && (
                      <Tooltip>
                        <TooltipTrigger asChild>
                          <span className="inline-flex">
                            <Button variant="ghost" size="icon" className="h-8 w-8" aria-label="Remover documento do movimento"
                              disabled={!!motivo || !doc.documento_entrada_id} onClick={() => onRemover(doc)}>
                              <Unlink aria-hidden="true" />
                            </Button>
                          </span>
                        </TooltipTrigger>
                        <TooltipContent>{motivo ?? "Remover documento do movimento"}</TooltipContent>
                      </Tooltip>
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </TooltipProvider>
      ))}

      <DocumentosRemovidosBloco tipo="ENTRADA" movimentoId={movimentoId} />
    </div>
  );
}

/* ─────────────────────────── Painel do item ─────────────────────────── */

/**
 * Histórico de um SKU no movimento: conferências e armazenagens dele, vindas das
 * abas já carregadas (filtradas pelo SKU), sem chamada nova.
 */
export function PainelItemEntrada({ item, onFechar, conferencias, armazenagens, carregando }: {
  item: ItemDetalheEntrada | null;
  onFechar: () => void;
  conferencias: ConferenciaDetalheEntrada[];
  armazenagens: ArmazenagemDetalheEntrada[];
  carregando: boolean;
}) {
  const sku = (item?.sku ?? "").trim().toLowerCase();
  const confs = conferencias.filter((c) => mesmaSku(c.sku, sku));
  const armz = armazenagens.filter((a) => mesmaSku(a.sku, sku));
  const selo = item ? seloStatusItem(item.status_item_movimento) : null;
  const dif = item ? diferencaItem(item) : null;
  const alertas = item ? alertasItem(item) : [];

  return (
    <Dialog open={!!item} onOpenChange={(v) => { if (!v) onFechar(); }}>
      <DialogContent className={cn("max-w-lg", PAINEL_CELULAR)}>
        {item && selo && (
          <>
            <DialogHeader className="text-left">
              <DialogTitle className="flex items-center gap-2 text-heading-sm">
                <span className="font-mono">{item.sku}</span>
                <StatusPill tone={selo.tom}>{selo.rotulo}</StatusPill>
              </DialogTitle>
              <DialogDescription className="text-body-sm">{item.descricao}</DialogDescription>
            </DialogHeader>
            <dl className="grid grid-cols-3 gap-2 rounded-lg border border-border p-3">
              <Numero rotulo="Esperada" valor={fmtQtd(item.qtd_esperada)} />
              <Numero rotulo="Conferida" valor={fmtQtd(item.qtd_conferida)} />
              <Numero rotulo="Armazenada" valor={item.qtd_armazenada == null ? "—" : fmtQtd(item.qtd_armazenada)} />
            </dl>
            {(dif != null || alertas.length > 0) && (
              <p className="flex flex-wrap gap-x-3 text-body-sm">
                {dif != null && <span className={cn("font-medium", dif < 0 ? "text-danger" : "text-warning")}>{textoDiferenca(dif)}</span>}
                {alertas.map((a) => <span key={a} className="text-warning">{a}</span>)}
              </p>
            )}
            {carregando ? <CarregandoAba cartoes /> : (
              <div className="space-y-4">
                <section className="space-y-2">
                  <h3 className="text-body-sm font-medium text-foreground">Conferências ({confs.length})</h3>
                  {confs.length === 0
                    ? <p className="text-body-sm text-muted-foreground">Nenhuma leitura deste SKU ainda.</p>
                    : confs.map((c) => <CartaoConferencia key={c.tarefa_execucao_id} c={c} destaque={false} noItem />)}
                </section>
                <section className="space-y-2">
                  <h3 className="text-body-sm font-medium text-foreground">Armazenagens ({armz.length})</h3>
                  {armz.length === 0
                    ? <p className="text-body-sm text-muted-foreground">Este SKU ainda não foi armazenado.</p>
                    : armz.map((a) => <CartaoArmazenagem key={a.tarefa_execucao_id} a={a} destaque={false} noItem />)}
                </section>
              </div>
            )}
          </>
        )}
      </DialogContent>
    </Dialog>
  );
}
