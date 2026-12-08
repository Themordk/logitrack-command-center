import { useMemo, useState } from "react";
import { Eye, MoreHorizontal, Search, Unlink } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger } from "@/components/ui/dropdown-menu";
import { Tooltip, TooltipContent, TooltipProvider, TooltipTrigger } from "@/components/ui/tooltip";
import { EmptyState, PAINEL_CELULAR, StatusPill } from "@/components/ds";
import { ChipsFiltro, ListaCartoes } from "@/components/movimentos/celular";
import { CarregandoAba } from "@/components/movimentos/EstadosAba";
import { ChipPendenciaPicking } from "@/components/movimentos/ChipPendenciaPicking";
import { DocumentosRemovidosBloco } from "@/components/movimentos/DocumentosRemovidosBloco";
import { ErpStatusBadge, erpBadgeApplies } from "@/components/movimentos/ErpStatusBadge";
import { InfoDocumento } from "@/components/documentos/documentoCelular";
import { CAMPO_FILTRO, moedaBR } from "@/components/documentos/documentoFormato";
import { DescricaoCell } from "@/components/DescricaoCell";
import { SortableTh } from "@/components/tabela/SortableTh";
import { IntegracaoDocumentoStatus } from "@/components/integracao/IntegracaoDocumentoStatus";
import { useTableSort } from "@/hooks/useTableSort";
import { cn } from "@/lib/utils";
import { formatDate, formatDateTime } from "@/utils/dateTime";
import type { ConferenciaOnda, DocumentoOnda, ItemOnda, SeparacaoOnda } from "@/lib/ondaCarregamentoService";
import type { PendenciaPicking } from "@/lib/pendenciasPicking.types";
import {
  contarFiltrosItensOnda,
  faltaSepararItem,
  filtrosItensOndaVisiveis,
  fmtQtdOnda,
  itemOndaAtendeFiltro,
  ordenarItensOnda,
  ROTULO_FILTRO_ITENS_ONDA,
  ROTULO_ORDEM_ITENS_ONDA,
  ROTULO_PRIORIDADE,
  seloExecucaoOnda,
  seloStatusItemOnda,
  seloStatusOnda,
  type FiltroItensOnda,
  type OrdemItensOnda,
} from "@/lib/ondaCarregamentoExibicao";

const TH = "px-3 py-2 text-caption font-medium text-muted-foreground";
const TD = "px-3 py-2 text-body-sm text-foreground";
const LINHA = "border-b border-border/60 transition-colors hover:bg-muted/50";

const mesmaSku = (a: string | null | undefined, alvo: string) => !!alvo && (a ?? "").trim().toLowerCase() === alvo;

/** Pendência de saldo de cada item (pendências da seção itens, por item da onda). */
function mapaPendencias(pendencias: PendenciaPicking[]): Map<string, PendenciaPicking> {
  const m = new Map<string, PendenciaPicking>();
  for (const p of pendencias) if (!m.has(p.movimento_saida_item_id)) m.set(p.movimento_saida_item_id, p);
  return m;
}

const pendenciaDo = (item: ItemOnda, mapa: Map<string, PendenciaPicking>) => mapa.get(item.movimento_item_id) ?? mapa.get(item.id);

/* ─────────────────────────── Itens ─────────────────────────── */

export function ItensOndaAba({ itens, pendencias, isMobile, skuDestaque, filtro, onFiltro, onAbrirItem, scrollEl, onLimparSeparacaoItem, onLimparConferenciaItem }: {
  itens: ItemOnda[];
  pendencias: PendenciaPicking[];
  isMobile: boolean;
  skuDestaque: string;
  filtro: FiltroItensOnda;
  onFiltro: (f: FiltroItensOnda) => void;
  onAbrirItem: (item: ItemOnda) => void;
  scrollEl: HTMLElement | null;
  /** Ações do item (desktop: menu da linha). Ausente = sem permissão. A regra fica no servidor. */
  onLimparSeparacaoItem?: (item: ItemOnda) => void;
  onLimparConferenciaItem?: (item: ItemOnda) => void;
}) {
  const [busca, setBusca] = useState("");
  const temAcoesItem = !!(onLimparSeparacaoItem || onLimparConferenciaItem);
  const [ordem, setOrdem] = useState<OrdemItensOnda>("situacao");
  const mapa = useMemo(() => mapaPendencias(pendencias), [pendencias]);
  const semSaldo = useMemo(() => new Set(mapa.keys()), [mapa]);
  const contagem = useMemo(() => contarFiltrosItensOnda(itens, semSaldo), [itens, semSaldo]);
  const termo = busca.trim().toLowerCase();
  const visiveis = useMemo(() => itens.filter((i) => itemOndaAtendeFiltro(i, filtro, semSaldo)
    && (!termo || i.sku.toLowerCase().includes(termo) || (i.descricao ?? "").toLowerCase().includes(termo))), [itens, filtro, semSaldo, termo]);
  const ordenados = useMemo(() => ordenarItensOnda(visiveis, ordem, semSaldo), [visiveis, ordem, semSaldo]);
  const sort = useTableSort(visiveis, "sku", { status: (r: ItemOnda) => seloStatusItemOnda(r.status).rotulo });

  const chips = (
    <ChipsFiltro
      rotulo="Filtrar itens por situação"
      compacto={!isMobile}
      valor={filtro}
      onChange={onFiltro}
      opcoes={filtrosItensOndaVisiveis(contagem, filtro).map((f) => ({ valor: f, rotulo: ROTULO_FILTRO_ITENS_ONDA[f], contagem: contagem[f] }))}
    />
  );
  const vazio = (
    <EmptyState
      title={itens.length === 0 ? "Onda sem itens" : "Nenhum item nesse filtro"}
      description={itens.length === 0 ? "Os itens aparecem quando os pedidos da onda têm produtos." : "Troque o filtro ou limpe a busca para ver os demais itens."}
    />
  );

  if (!isMobile) {
    return (
      <div className="flex flex-col">
        <div className="border-b border-border px-3 py-2">{chips}</div>
        <table className="w-full">
          <thead className="sticky top-0 z-10 bg-card">
            <tr className="border-b border-border">
              <SortableTh label="SKU" sortKey="sku" activeKey={sort.sortKey} dir={sort.sortDir} onSort={sort.toggleSort} className={TH} />
              <SortableTh label="Descrição" sortKey="descricao" activeKey={sort.sortKey} dir={sort.sortDir} onSort={sort.toggleSort} className={TH} />
              <SortableTh label="Esperada" sortKey="qtd_esperada" activeKey={sort.sortKey} dir={sort.sortDir} onSort={sort.toggleSort} align="right" className={TH} />
              <SortableTh label="Separada" sortKey="qtd_separada" activeKey={sort.sortKey} dir={sort.sortDir} onSort={sort.toggleSort} align="right" className={TH} />
              <SortableTh label="Conferida" sortKey="qtd_conferida" activeKey={sort.sortKey} dir={sort.sortDir} onSort={sort.toggleSort} align="right" className={TH} />
              <SortableTh label="Cortada" sortKey="qtd_cortada" activeKey={sort.sortKey} dir={sort.sortDir} onSort={sort.toggleSort} align="right" className={TH} />
              <SortableTh label="Status" sortKey="status" activeKey={sort.sortKey} dir={sort.sortDir} onSort={sort.toggleSort} className={TH} />
              {temAcoesItem && <th className={cn(TH, "w-12")}><span className="sr-only">Ações do item</span></th>}
            </tr>
          </thead>
          <tbody>
            {sort.sortedRows.map((item) => {
              const selo = seloStatusItemOnda(item.status);
              const pend = pendenciaDo(item, mapa);
              const hit = mesmaSku(item.sku, skuDestaque);
              return (
                <tr key={item.movimento_item_id || item.id} data-tab-sku="itens" data-sku-hit={hit ? "true" : undefined}
                  className={cn(LINHA, "cursor-pointer", hit && "bg-primary/10")} onClick={() => onAbrirItem(item)}>
                  <td className={cn(TD, "font-mono")}>{item.sku}</td>
                  <td className={TD}><DescricaoCell text={item.descricao} /></td>
                  <td className={cn(TD, "text-right tabular-nums")}>{fmtQtdOnda(item.qtd_esperada)}</td>
                  <td className={cn(TD, "text-right tabular-nums")}>{fmtQtdOnda(item.qtd_separada)}</td>
                  <td className={cn(TD, "text-right tabular-nums")}>{fmtQtdOnda(item.qtd_conferida)}</td>
                  <td className={cn(TD, "text-right tabular-nums", item.qtd_cortada > 0 && "text-warning")}>{fmtQtdOnda(item.qtd_cortada)}</td>
                  <td className={TD}>
                    <span className="flex flex-wrap items-center gap-1">
                      <StatusPill tone={selo.tom}>{selo.rotulo}</StatusPill>
                      {item.auto_separacao && <StatusPill tone="neutral" dot={false}>PDV</StatusPill>}
                      {pend && <ChipPendenciaPicking situacao={pend.situacao_saldo} />}
                    </span>
                  </td>
                  {temAcoesItem && (
                    <td className="px-3 py-1 text-right" onClick={(e) => e.stopPropagation()}>
                      <MenuAcoesItemOnda item={item} onLimparSeparacao={onLimparSeparacaoItem} onLimparConferencia={onLimparConferenciaItem} />
                    </td>
                  )}
                </tr>
              );
            })}
          </tbody>
        </table>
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
          <input type="search" aria-label="Buscar item por SKU ou descrição" placeholder="SKU ou descrição" value={busca}
            onChange={(e) => setBusca(e.target.value)} className={cn(CAMPO_FILTRO, "h-11 pl-9")} />
        </div>
        <select aria-label="Ordenar itens por" value={ordem} onChange={(e) => setOrdem(e.target.value as OrdemItensOnda)} className={cn(CAMPO_FILTRO, "h-11 w-32 shrink-0")}>
          {(Object.keys(ROTULO_ORDEM_ITENS_ONDA) as OrdemItensOnda[]).map((o) => <option key={o} value={o}>{ROTULO_ORDEM_ITENS_ONDA[o]}</option>)}
        </select>
      </div>
      {ordenados.length === 0 ? vazio : (
        <ListaCartoes
          aria-label="Itens da onda"
          itens={ordenados}
          chave={(i) => i.movimento_item_id || i.id}
          scrollEl={scrollEl}
          render={(i) => <CartaoItemOnda item={i} pendencia={pendenciaDo(i, mapa)} destaque={mesmaSku(i.sku, skuDestaque)} onAbrir={() => onAbrirItem(i)} />}
        />
      )}
    </div>
  );
}

function MenuAcoesItemOnda({ item, onLimparSeparacao, onLimparConferencia }: {
  item: ItemOnda;
  onLimparSeparacao?: (item: ItemOnda) => void;
  onLimparConferencia?: (item: ItemOnda) => void;
}) {
  return (
    <DropdownMenu>
      <Tooltip>
        <TooltipTrigger asChild>
          <DropdownMenuTrigger asChild>
            <Button variant="ghost" size="icon" className="h-8 w-8" aria-label={`Ações do SKU ${item.sku}`}>
              <MoreHorizontal aria-hidden="true" />
            </Button>
          </DropdownMenuTrigger>
        </TooltipTrigger>
        <TooltipContent>Ações do item</TooltipContent>
      </Tooltip>
      <DropdownMenuContent align="end" className="w-56">
        {onLimparSeparacao && (
          <DropdownMenuItem className="text-danger focus:text-danger" onSelect={() => onLimparSeparacao(item)}>Limpar separação do item</DropdownMenuItem>
        )}
        {onLimparConferencia && (
          <DropdownMenuItem className="text-danger focus:text-danger" onSelect={() => onLimparConferencia(item)}>Limpar conferência do item</DropdownMenuItem>
        )}
      </DropdownMenuContent>
    </DropdownMenu>
  );
}

function Numero({ rotulo, valor, className }: { rotulo: string; valor: string; className?: string }) {
  return (
    <div className="min-w-0">
      <dt className="text-caption text-muted-foreground">{rotulo}</dt>
      <dd className={cn("text-body-sm font-medium tabular-nums text-foreground", className)}>{valor}</dd>
    </div>
  );
}

function CartaoItemOnda({ item, pendencia, destaque, onAbrir }: { item: ItemOnda; pendencia?: PendenciaPicking; destaque: boolean; onAbrir: () => void }) {
  const selo = seloStatusItemOnda(item.status);
  const falta = faltaSepararItem(item);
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
        <Numero rotulo="Esperada" valor={fmtQtdOnda(item.qtd_esperada)} />
        <Numero rotulo="Separada" valor={fmtQtdOnda(item.qtd_separada)} />
        <Numero rotulo="Conferida" valor={fmtQtdOnda(item.qtd_conferida)} />
      </dl>
      {(pendencia || item.qtd_cortada > 0 || item.auto_separacao || (falta > 0 && item.qtd_separada > 0)) && (
        <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-caption">
          {pendencia && <ChipPendenciaPicking situacao={pendencia.situacao_saldo} />}
          {item.qtd_cortada > 0 && <span className="font-medium text-warning">Cortado {fmtQtdOnda(item.qtd_cortada)}</span>}
          {falta > 0 && item.qtd_separada > 0 && <span className="text-muted-foreground">Falta separar {fmtQtdOnda(falta)}</span>}
          {item.auto_separacao && <StatusPill tone="neutral" dot={false}>PDV</StatusPill>}
        </div>
      )}
    </article>
  );
}

/* ─────────────────────────── Separação ─────────────────────────── */

export function SeparacoesOndaAba({ linhas, isMobile, skuDestaque, scrollEl }: {
  linhas: SeparacaoOnda[]; isMobile: boolean; skuDestaque: string; scrollEl: HTMLElement | null;
}) {
  const sort = useTableSort(linhas, "sku", { operador: (r: SeparacaoOnda) => (r.auto_separacao ? "Auto PDV" : r.operador) });
  if (linhas.length === 0) {
    return <EmptyState title="Nenhuma separação registrada" description="As coletas aparecem aqui quando o operador separa os itens no coletor." />;
  }
  if (isMobile) {
    return (
      <div className="p-3">
        <ListaCartoes aria-label="Separações da onda" itens={linhas} chave={(s) => s.tarefa_execucao_id} scrollEl={scrollEl} estimativa={120}
          render={(s) => <CartaoSeparacao s={s} destaque={mesmaSku(s.sku, skuDestaque)} />} />
      </div>
    );
  }
  return (
    <table className="w-full">
      <thead className="sticky top-0 z-10 bg-card">
        <tr className="border-b border-border">
          {([["SKU", "sku", "left"], ["Descrição", "descricao", "left"], ["Operador", "operador", "left"], ["Qtd", "quantidade_executada", "right"],
            ["HU", "codigo_hu", "left"], ["Lote", "lote", "left"], ["Status", "status", "left"], ["Concluído", "concluido_em", "left"]] as const).map(([l, k, a]) => (
            <SortableTh key={k} label={l} sortKey={k} activeKey={sort.sortKey} dir={sort.sortDir} onSort={sort.toggleSort} align={a} className={TH} />
          ))}
        </tr>
      </thead>
      <tbody>
        {sort.sortedRows.map((s) => {
          const selo = seloExecucaoOnda(s.status);
          const hit = mesmaSku(s.sku, skuDestaque);
          return (
            <tr key={s.tarefa_execucao_id} data-tab-sku="separacao" data-sku-hit={hit ? "true" : undefined} className={cn(LINHA, hit && "bg-primary/10")}>
              <td className={cn(TD, "font-mono")}>{s.sku}</td>
              <td className={TD}><DescricaoCell text={s.descricao} minWidth={180} maxWidth={280} /></td>
              <td className={TD}>{s.auto_separacao ? <StatusPill tone="neutral" dot={false}>Auto PDV</StatusPill> : (s.operador || "—")}</td>
              <td className={cn(TD, "text-right tabular-nums")}>{fmtQtdOnda(s.quantidade_executada)}</td>
              <td className={cn(TD, "font-mono")}>{s.codigo_hu || "—"}</td>
              <td className={TD}>{s.lote || "—"}</td>
              <td className={TD}><StatusPill tone={selo.tom}>{selo.rotulo}</StatusPill></td>
              <td className={cn(TD, "whitespace-nowrap tabular-nums")}>{formatDateTime(s.concluido_em)}</td>
            </tr>
          );
        })}
      </tbody>
    </table>
  );
}

function CartaoSeparacao({ s, destaque, noItem }: { s: SeparacaoOnda; destaque: boolean; noItem?: boolean }) {
  const selo = seloExecucaoOnda(s.status);
  const extra = [s.codigo_hu && `HU ${s.codigo_hu}`, s.lote && `Lote ${s.lote}`].filter(Boolean).join(" · ");
  return (
    <article data-tab-sku="separacao" data-sku-hit={destaque ? "true" : undefined}
      className={cn("space-y-1.5 rounded-lg border bg-card p-3", destaque ? "border-primary bg-primary/5" : "border-border")}>
      <div className="flex items-center gap-2">
        {noItem
          ? <span className="min-w-0 flex-1 text-body-sm font-medium tabular-nums text-foreground">{fmtQtdOnda(s.quantidade_executada)} un</span>
          : <span className="min-w-0 flex-1 truncate font-mono text-body font-medium text-foreground">{s.sku}</span>}
        <StatusPill tone={selo.tom}>{selo.rotulo}</StatusPill>
      </div>
      {!noItem && <p className="line-clamp-2 text-body-sm text-foreground">{s.descricao}</p>}
      {!noItem && <p className="text-body-sm font-medium tabular-nums text-foreground">{fmtQtdOnda(s.quantidade_executada)} un</p>}
      {extra && <p className="font-mono text-caption text-muted-foreground">{extra}</p>}
      <p className="truncate text-caption text-muted-foreground tabular-nums">
        {s.auto_separacao ? "Auto PDV" : (s.operador || "Sem operador")} · {formatDateTime(s.concluido_em ?? s.iniciado_em)}
      </p>
    </article>
  );
}

/* ─────────────────────────── Conferência ─────────────────────────── */

export function ConferenciasOndaAba({ linhas, isMobile, skuDestaque, scrollEl }: {
  linhas: ConferenciaOnda[]; isMobile: boolean; skuDestaque: string; scrollEl: HTMLElement | null;
}) {
  const comChave = useMemo(() => linhas.map((c, i) => ({ ...c, _k: `${c.sku}-${c.concluido_em}-${i}` })), [linhas]);
  const sort = useTableSort(comChave, "sku");
  if (linhas.length === 0) {
    return <EmptyState title="Nenhuma conferência registrada" description="As leituras aparecem aqui quando o operador confere a onda no coletor." />;
  }
  if (isMobile) {
    return (
      <div className="p-3">
        <ListaCartoes aria-label="Conferências da onda" itens={comChave} chave={(c) => c._k} scrollEl={scrollEl} estimativa={112}
          render={(c) => <CartaoConferenciaOnda c={c} destaque={mesmaSku(c.sku, skuDestaque)} />} />
      </div>
    );
  }
  return (
    <table className="w-full">
      <thead className="sticky top-0 z-10 bg-card">
        <tr className="border-b border-border">
          {([["SKU", "sku", "left"], ["Descrição", "descricao_sku", "left"], ["Qtd", "quantidade_executada", "right"], ["Lote", "lote", "left"],
            ["Operador", "login", "left"], ["Endereço", "endereco", "left"], ["Concluído", "concluido_em", "left"]] as const).map(([l, k, a]) => (
            <SortableTh key={k} label={l} sortKey={k} activeKey={sort.sortKey} dir={sort.sortDir} onSort={sort.toggleSort} align={a} className={TH} />
          ))}
        </tr>
      </thead>
      <tbody>
        {sort.sortedRows.map((c) => {
          const hit = mesmaSku(c.sku, skuDestaque);
          return (
            <tr key={c._k} data-tab-sku="conferencia" data-sku-hit={hit ? "true" : undefined} className={cn(LINHA, hit && "bg-primary/10")}>
              <td className={cn(TD, "font-mono")}>{c.sku}</td>
              <td className={TD}><DescricaoCell text={c.descricao_sku} minWidth={180} maxWidth={280} /></td>
              <td className={cn(TD, "text-right tabular-nums")}>{fmtQtdOnda(c.quantidade_executada)}</td>
              <td className={TD}>{c.lote || "—"}</td>
              <td className={TD}>{c.login || "—"}</td>
              <td className={cn(TD, "font-mono")}>{c.endereco || "—"}</td>
              <td className={cn(TD, "whitespace-nowrap tabular-nums")}>{formatDateTime(c.concluido_em)}</td>
            </tr>
          );
        })}
      </tbody>
    </table>
  );
}

function CartaoConferenciaOnda({ c, destaque, noItem }: { c: ConferenciaOnda; destaque: boolean; noItem?: boolean }) {
  const extra = [c.endereco && `Endereço ${c.endereco}`, c.lote && `Lote ${c.lote}`, c.codigo_hu && `HU ${c.codigo_hu}`].filter(Boolean).join(" · ");
  return (
    <article data-tab-sku="conferencia" data-sku-hit={destaque ? "true" : undefined}
      className={cn("space-y-1.5 rounded-lg border bg-card p-3", destaque ? "border-primary bg-primary/5" : "border-border")}>
      <div className="flex items-center gap-2">
        {!noItem && <span className="min-w-0 flex-1 truncate font-mono text-body font-medium text-foreground">{c.sku}</span>}
        <span className={cn("text-body-sm font-medium tabular-nums text-foreground", noItem ? "flex-1" : "shrink-0")}>{fmtQtdOnda(c.quantidade_executada)} un</span>
      </div>
      {!noItem && <p className="line-clamp-2 text-body-sm text-foreground">{c.descricao_sku}</p>}
      {extra && <p className="font-mono text-caption text-muted-foreground">{extra}</p>}
      <p className="truncate text-caption text-muted-foreground tabular-nums">{c.login || "Sem operador"} · {formatDateTime(c.concluido_em ?? c.iniciado_em)}</p>
    </article>
  );
}

/* ─────────────────────────── Informações ─────────────────────────── */

export interface DadosOndaInfo {
  id: string;
  numero_onda: number;
  status: string;
  prioridade: string | null;
  tipo_saida_descricao: string | null;
  parceiro_nome: string | null;
  data_emissao: string | null;
  box: string | null;
  rota: string | null;
  veiculo_placa: string | null;
  motorista: string | null;
  operador_nome: string | null;
  total_pedidos: number | null;
  total_itens: number;
  total_esperado: number;
  total_separado: number;
  total_conferido: number;
  total_cortado: number;
  integracao_resumo: string | null;
}

const STATUS_REMOVER_PEDIDO = ["CRIADA", "LIBERADO", "EM_PICKING", "SEPARADO"];

export function InformacoesOndaAba({ dados, docs, isMobile, hasErp, podeRemoverDoc, nfDestaque, onRemover }: {
  dados: DadosOndaInfo;
  docs: DocumentoOnda[];
  isMobile: boolean;
  hasErp: boolean;
  podeRemoverDoc: boolean;
  /** Dígitos do filtro de NF da lista: o pedido com essa NF fica destacado. */
  nfDestaque: string;
  onRemover: (doc: { id: string; numero: string; parceiro?: string }) => void;
}) {
  const selo = seloStatusOnda(dados.status);
  const motivo = !STATUS_REMOVER_PEDIDO.includes(dados.status)
    ? "Só dá para remover pedido até a onda ficar Separada (antes da conferência)."
    : docs.length <= 1 ? "Único pedido da onda. Use Cancelar onda." : null;
  const verDoc = (d: DocumentoOnda) => { window.location.hash = `#/atividades/saidas?detalhe=${d.documento_saida_id}&origem=mov-saida&onda=${dados.id}`; };
  const nfTexto = (d: DocumentoOnda) => (d.numero_nf ? (d.serie_nf ? `${d.numero_nf}/${d.serie_nf}` : String(d.numero_nf)) : null);
  const nfBate = (d: DocumentoOnda) => !!nfDestaque && (nfDestaque.length === 44
    ? String(d.chave_nfe ?? "").replace(/\D/g, "") === nfDestaque
    : String(d.numero_nf ?? "").replace(/^0+/, "") === nfDestaque.replace(/^0+/, ""));
  const seloNf = (d: DocumentoOnda) => (d.nf_situacao && d.nf_situacao !== "AUTORIZADA"
    ? <StatusPill tone={d.nf_situacao === "DENEGADA" ? "danger" : "neutral"} dot={false}>{d.nf_situacao.charAt(0) + d.nf_situacao.slice(1).toLowerCase()}</StatusPill>
    : null);
  const remover = (d: DocumentoOnda) => d.documento_saida_id && onRemover({ id: d.documento_saida_id, numero: String(d.numero_pedido), parceiro: d.parceiro ?? undefined });

  const bloco = (titulo: string, children: React.ReactNode) => (
    <section className="rounded-lg border border-border bg-card p-4">
      <h3 className="mb-3 text-heading-sm text-foreground">{titulo}</h3>
      {children}
    </section>
  );

  return (
    <div className={cn("space-y-4", isMobile ? "p-3" : "p-4")}>
      {bloco("Dados da onda", (
        <dl className="grid grid-cols-2 gap-4 md:grid-cols-4">
          <InfoDocumento label="Onda" value={String(dados.numero_onda)} valorClassName="font-mono" />
          <InfoDocumento label="Status" value={<StatusPill tone={selo.tom}>{selo.rotulo}</StatusPill>} />
          <InfoDocumento label="Prioridade" value={dados.prioridade ? (ROTULO_PRIORIDADE[dados.prioridade] ?? dados.prioridade) : null} />
          <InfoDocumento label="Tipo de saída" value={dados.tipo_saida_descricao} />
          <InfoDocumento label="Cliente (1º pedido)" value={dados.parceiro_nome} className="col-span-2" />
          <InfoDocumento label="Emissão" value={formatDate(dados.data_emissao)} valorClassName="tabular-nums" />
          {hasErp && erpBadgeApplies(dados.integracao_resumo) && <InfoDocumento label="Status ERP" value={<ErpStatusBadge resumo={dados.integracao_resumo} />} />}
          <InfoDocumento label="Box" value={dados.box} />
          <InfoDocumento label="Rota" value={dados.rota} />
          <InfoDocumento label="Placa" value={dados.veiculo_placa} valorClassName="font-mono" />
          <InfoDocumento label="Motorista" value={dados.motorista} />
          <InfoDocumento label="Criada por" value={dados.operador_nome} />
        </dl>
      ))}

      {bloco("Totais", (
        <dl className="grid grid-cols-3 gap-4 md:grid-cols-6">
          <InfoDocumento label="Pedidos" value={fmtQtdOnda(dados.total_pedidos)} valorClassName="tabular-nums" />
          <InfoDocumento label="Itens" value={fmtQtdOnda(dados.total_itens)} valorClassName="tabular-nums" />
          <InfoDocumento label="Esperado" value={fmtQtdOnda(dados.total_esperado)} valorClassName="tabular-nums" />
          <InfoDocumento label="Separado" value={fmtQtdOnda(dados.total_separado)} valorClassName="tabular-nums" />
          <InfoDocumento label="Conferido" value={fmtQtdOnda(dados.total_conferido)} valorClassName="tabular-nums" />
          <InfoDocumento label="Cortado" value={fmtQtdOnda(dados.total_cortado)} valorClassName={cn("tabular-nums", dados.total_cortado > 0 && "text-warning")} />
        </dl>
      ))}

      {bloco(`Pedidos vinculados (${docs.length})`, docs.length === 0 ? (
        <p className="text-body-sm text-muted-foreground">Nenhum pedido vinculado.</p>
      ) : isMobile ? (
        <ul className="space-y-2">
          {docs.map((d, i) => (
            <li key={d.documento_saida_id || i} className={cn("space-y-2 rounded-lg border p-3", nfBate(d) ? "border-primary bg-primary/5" : "border-border")}>
              <div className="flex items-center gap-2">
                <span className="min-w-0 flex-1 truncate font-mono text-body font-medium">Pedido {d.numero_pedido}</span>
                <span className="text-body-sm font-medium tabular-nums">{d.valor_pedido ? moedaBR(d.valor_pedido) : "—"}</span>
              </div>
              <p className="truncate text-body-sm text-foreground">{d.parceiro || "—"}</p>
              <p className="flex flex-wrap items-center gap-2 text-caption text-muted-foreground">
                <span>NF <span className="font-mono">{nfTexto(d) ?? "—"}</span></span>
                {seloNf(d)}
                <span className="tabular-nums">· {formatDate(d.data_emissao)}</span>
                {d.vendedor && <span className="truncate">· {d.vendedor}</span>}
              </p>
              {d.integracao && <IntegracaoDocumentoStatus integracao={d.integracao} />}
              <div className="flex gap-2">
                <Button variant="outline" className="h-11 flex-1" disabled={!d.documento_saida_id} onClick={() => verDoc(d)}>
                  <Eye aria-hidden="true" /> Ver pedido
                </Button>
                {podeRemoverDoc && (
                  <Button variant="outline" className="h-11 flex-1" disabled={!!motivo || !d.documento_saida_id} onClick={() => remover(d)}>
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
                {["Ordem", "Pedido", "NF", "Emissão", "Cliente", "Vendedor"].map((h) => <th key={h} className={cn(TH, "text-left")}>{h}</th>)}
                <th className={cn(TH, "text-right")}>Valor</th>
                <th className={cn(TH, "text-left")}>Integração</th>
                <th className={cn(TH, "text-right")}><span className="sr-only">Ações</span></th>
              </tr>
            </thead>
            <tbody>
              {docs.map((d, i) => (
                <tr key={d.documento_saida_id || i} className={cn(LINHA, nfBate(d) && "bg-primary/10")}>
                  <td className={cn(TD, "tabular-nums")}>{d.ordem ?? "—"}</td>
                  <td className={cn(TD, "font-mono")}>{d.numero_pedido}</td>
                  <td className={TD}>
                    <span className="inline-flex items-center gap-1.5" title={d.chave_nfe ?? undefined}>
                      <span className="font-mono">{nfTexto(d) ?? "—"}</span>{seloNf(d)}
                    </span>
                  </td>
                  <td className={cn(TD, "tabular-nums")}>{formatDate(d.data_emissao)}</td>
                  <td className={cn(TD, "max-w-[220px] truncate")}>{d.parceiro || "—"}</td>
                  <td className={cn(TD, "max-w-[160px] truncate")} title={d.vendedor ?? undefined}>{d.vendedor || "—"}</td>
                  <td className={cn(TD, "text-right tabular-nums")}>{d.valor_pedido ? moedaBR(d.valor_pedido) : "—"}</td>
                  <td className={TD}><IntegracaoDocumentoStatus integracao={d.integracao} /></td>
                  <td className={cn(TD, "whitespace-nowrap text-right")}>
                    <Tooltip>
                      <TooltipTrigger asChild>
                        <Button variant="ghost" size="icon" className="h-8 w-8" aria-label="Ver pedido" disabled={!d.documento_saida_id} onClick={() => verDoc(d)}>
                          <Eye aria-hidden="true" />
                        </Button>
                      </TooltipTrigger>
                      <TooltipContent>Ver pedido</TooltipContent>
                    </Tooltip>
                    {podeRemoverDoc && (
                      <Tooltip>
                        <TooltipTrigger asChild>
                          <span className="inline-flex">
                            <Button variant="ghost" size="icon" className="h-8 w-8" aria-label="Remover pedido da onda"
                              disabled={!!motivo || !d.documento_saida_id} onClick={() => remover(d)}>
                              <Unlink aria-hidden="true" />
                            </Button>
                          </span>
                        </TooltipTrigger>
                        <TooltipContent>{motivo ?? "Remover pedido da onda"}</TooltipContent>
                      </Tooltip>
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </TooltipProvider>
      ))}

      <DocumentosRemovidosBloco tipo="SAIDA" movimentoId={dados.id} />
    </div>
  );
}

/* ─────────────────────────── Painel do item ─────────────────────────── */

/**
 * Histórico de um SKU na onda (separações e conferências dele, das abas já
 * carregadas) e as ações do item (limpar separação/conferência) com permissão.
 */
export function PainelItemOnda({ item, pendencia, onFechar, separacoes, conferencias, carregando, onLimparSeparacao, onLimparConferencia }: {
  item: ItemOnda | null;
  pendencia?: PendenciaPicking;
  onFechar: () => void;
  separacoes: SeparacaoOnda[];
  conferencias: ConferenciaOnda[];
  carregando: boolean;
  onLimparSeparacao?: () => void;
  onLimparConferencia?: () => void;
}) {
  const sku = (item?.sku ?? "").trim().toLowerCase();
  const seps = separacoes.filter((s) => mesmaSku(s.sku, sku));
  const confs = conferencias.filter((c) => mesmaSku(c.sku, sku));
  const selo = item ? seloStatusItemOnda(item.status) : null;
  const falta = item ? faltaSepararItem(item) : 0;

  return (
    <Dialog open={!!item} onOpenChange={(v) => { if (!v) onFechar(); }}>
      <DialogContent className={cn("max-h-[90vh] max-w-lg overflow-y-auto", PAINEL_CELULAR)}>
        {item && selo && (
          <>
            <DialogHeader className="text-left">
              <DialogTitle className="flex flex-wrap items-center gap-2 text-heading-sm">
                <span className="font-mono">{item.sku}</span>
                <StatusPill tone={selo.tom}>{selo.rotulo}</StatusPill>
              </DialogTitle>
              <DialogDescription className="text-body-sm">{item.descricao}</DialogDescription>
            </DialogHeader>
            <dl className="grid grid-cols-4 gap-2 rounded-lg border border-border p-3">
              <Numero rotulo="Esperada" valor={fmtQtdOnda(item.qtd_esperada)} />
              <Numero rotulo="Separada" valor={fmtQtdOnda(item.qtd_separada)} />
              <Numero rotulo="Conferida" valor={fmtQtdOnda(item.qtd_conferida)} />
              <Numero rotulo="Cortada" valor={fmtQtdOnda(item.qtd_cortada)} className={item.qtd_cortada > 0 ? "text-warning" : undefined} />
            </dl>
            {(pendencia || falta > 0) && (
              <div className="space-y-1 text-body-sm">
                {pendencia && (
                  <p className="flex flex-wrap items-center gap-2">
                    <ChipPendenciaPicking situacao={pendencia.situacao_saldo} />
                    <span className="text-muted-foreground">
                      {pendencia.endereco ? <>Picking <span className="font-mono">{pendencia.endereco}</span> · </> : null}
                      Pulmão {fmtQtdOnda(pendencia.saldo_pulmao)} un{pendencia.abastecimento_pendente ? " · abastecimento em andamento" : ""}
                    </span>
                  </p>
                )}
                {falta > 0 && <p className="text-muted-foreground">Falta separar {fmtQtdOnda(falta)} un</p>}
              </div>
            )}
            {carregando ? <CarregandoAba cartoes /> : (
              <div className="space-y-4">
                <section className="space-y-2">
                  <h3 className="text-body-sm font-medium text-foreground">Separações ({seps.length})</h3>
                  {seps.length === 0
                    ? <p className="text-body-sm text-muted-foreground">Nenhuma coleta deste SKU ainda.</p>
                    : seps.map((s) => <CartaoSeparacao key={s.tarefa_execucao_id} s={s} destaque={false} noItem />)}
                </section>
                <section className="space-y-2">
                  <h3 className="text-body-sm font-medium text-foreground">Conferências ({confs.length})</h3>
                  {confs.length === 0
                    ? <p className="text-body-sm text-muted-foreground">Este SKU ainda não foi conferido.</p>
                    : confs.map((c, i) => <CartaoConferenciaOnda key={i} c={c} destaque={false} noItem />)}
                </section>
              </div>
            )}
            {(onLimparSeparacao || onLimparConferencia) && (
              <div className="flex flex-col gap-2 border-t border-border pt-3 sm:flex-row sm:justify-end">
                {onLimparConferencia && (
                  <Button variant="outline" className="max-sm:h-11 text-danger hover:text-danger" onClick={onLimparConferencia}>Limpar conferência do item</Button>
                )}
                {onLimparSeparacao && (
                  <Button variant="outline" className="max-sm:h-11 text-danger hover:text-danger" onClick={onLimparSeparacao}>Limpar separação do item</Button>
                )}
              </div>
            )}
          </>
        )}
      </DialogContent>
    </Dialog>
  );
}
