import { useCallback, useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { ArrowDown, ArrowUp, ArrowUpDown, ChevronDown, Filter, Loader2, MoreHorizontal } from "lucide-react";
import { toast } from "sonner";
import { supabase } from "@/integrations/supabase/client";
import { useTenant } from "@/contexts/TenantContext";
import { usePermissions } from "@/contexts/PermissionsContext";
import { parseError, parseRpcResult } from "@/lib/errorMapper";
import { cn } from "@/lib/utils";
import type { AcaoStatusInventario } from "@/lib/inventarioOperacao";
import { formatDateTime } from "@/utils/dateTime";
import { EmptyState, KpiCard, PAINEL_CELULAR, PageHeader, StatusPill, fmtNumero } from "@/components/ds";
import { useIsMobile } from "@/hooks/use-mobile";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { Skeleton } from "@/components/ui/skeleton";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import {
  AlertDialog,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from "@/components/ui/alert-dialog";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { DescricaoCell } from "@/components/DescricaoCell";
import {
  MOTIVO_MINIMO,
  ROTULO_ACAO,
  acaoDeSupervisao,
  acoesDoStatus,
  podeExecutarAcao,
  zerarNaoContados,
} from "@/modules/inventario/inventarioStatus.service";
import { AcaoInventarioDialog } from "@/modules/inventario/components/AcaoInventarioDialog";
import {
  OPCOES_FILTRO_RESULTADO,
  RESULTADO_ITEM,
  STATUS_INVENTARIO,
  descreverTipo,
  fetchInventarioItens,
  formatarDiferenca,
  formatarEndereco,
  formatarQtd,
  inventarioAberto,
  type FiltroResultado,
  type InventarioItem,
  type OrdenacaoItens,
} from "@/modules/inventario/inventarioItens.service";

interface Props {
  onNavigate: (path: string) => void;
  inventarioId: string;
  numeroInventario: number;
}

interface Filtros {
  sku: string;
  rua: string;
  predio: string;
  nivel: string;
  apto: string;
  resultado: FiltroResultado | "";
}

const FILTROS_VAZIOS: Filtros = { sku: "", rua: "", predio: "", nivel: "", apto: "", resultado: "" };
/** Rótulos do "Ordenar por" do celular (no desktop a ordem é pelo cabeçalho da tabela). */
const ROTULO_ORDENACAO: Record<OrdenacaoItens, string> = {
  endereco: "Endereço",
  sku: "SKU",
  esperado: "Esperado",
  diferenca: "Diferença",
  resultado: "Resultado",
};

const TAMANHO_PAGINA = 30;
const semFiltro = (f: Filtros) => Object.values(f).every((v) => v === "");
const inteiro = (v: string) => (v.trim() === "" || Number.isNaN(Number(v)) ? undefined : Number(v));

export function InventarioItensPage({ onNavigate, inventarioId, numeroInventario }: Props) {
  const { tenantId } = useTenant();
  const { can } = usePermissions();
  // Supervisão de inventário (Onda 2); tenant sem a permissão por ação usa Inventário · Alterar
  const podeSupervisao = podeExecutarAcao(can, "ENCERRAR");
  const podeAcao = (a: AcaoStatusInventario) => podeExecutarAcao(can, a);
  const queryClient = useQueryClient();

  const [rascunho, setRascunho] = useState<Filtros>(FILTROS_VAZIOS);
  const [filtros, setFiltros] = useState<Filtros>(FILTROS_VAZIOS);
  const [pagina, setPagina] = useState(0);
  const [ordenar, setOrdenar] = useState<OrdenacaoItens>("endereco");
  const [desc, setDesc] = useState(false);
  const isMobile = useIsMobile();
  const [filtrosAbertos, setFiltrosAbertos] = useState(false);

  const consulta = useQuery({
    queryKey: ["inventario-itens", tenantId, inventarioId, filtros, pagina, ordenar, desc],
    enabled: !!tenantId && !!inventarioId,
    staleTime: 0,
    queryFn: () =>
      fetchInventarioItens({
        inventarioId,
        sku: filtros.sku.trim() || undefined,
        rua: inteiro(filtros.rua),
        predio: inteiro(filtros.predio),
        nivel: inteiro(filtros.nivel),
        apto: inteiro(filtros.apto),
        resultado: filtros.resultado || undefined,
        ordenar,
        desc,
        pagina,
        tamanho: TAMANHO_PAGINA,
      }),
  });

  const dados = consulta.data;
  const inv = dados?.inventario;
  const kpis = dados?.kpis;
  const aberto = inventarioAberto(inv?.status);
  const totalPaginas = dados ? Math.max(1, Math.ceil(dados.total / TAMANHO_PAGINA)) : 1;
  const recarregar = useCallback(
    () => queryClient.invalidateQueries({ queryKey: ["inventario-itens", tenantId, inventarioId] }),
    [queryClient, tenantId, inventarioId],
  );

  // Filtrar sempre busca de novo no servidor, mesmo com os mesmos filtros:
  // é o jeito de ver as contagens que o coletor acabou de gravar.
  const aplicarFiltros = () => {
    const mesmos = pagina === 0 && (Object.keys(rascunho) as (keyof Filtros)[]).every((k) => rascunho[k] === filtros[k]);
    if (mesmos) {
      void consulta.refetch();
      return;
    }
    setPagina(0);
    setFiltros(rascunho);
  };
  const limparFiltros = () => {
    setRascunho(FILTROS_VAZIOS);
    setFiltros(FILTROS_VAZIOS);
    setPagina(0);
  };
  /** Filtros aplicados (o painel do celular fica recolhido atrás de "Filtros (N)"). */
  const qtdFiltros = (Object.keys(filtros) as (keyof Filtros)[]).filter((k) => !!filtros[k]).length;
  const ordenarPor = (col: OrdenacaoItens) => {
    if (ordenar === col) setDesc((d) => !d);
    else {
      setOrdenar(col);
      setDesc(col === "diferenca");
    }
    setPagina(0);
  };

  // ---------------- Resolver divergência (Onda 1) ----------------
  const [resolverItem, setResolverItem] = useState<InventarioItem | null>(null);
  const [resolverQtd, setResolverQtd] = useState("");
  const [resolverMotivo, setResolverMotivo] = useState("");
  const [resolvendo, setResolvendo] = useState(false);

  const abrirResolver = (item: InventarioItem) => {
    setResolverItem(item);
    setResolverQtd("");
    setResolverMotivo("");
  };

  const handleResolver = async () => {
    if (!resolverItem) return;
    const qtd = Number(resolverQtd.replace(",", "."));
    if (resolverQtd.trim() === "" || Number.isNaN(qtd) || qtd < 0) {
      toast.error("Informe a quantidade final (zero ou mais).");
      return;
    }
    if (resolverMotivo.trim().length < 5) {
      toast.error("Descreva o motivo (mínimo de 5 caracteres).");
      return;
    }
    setResolvendo(true);
    try {
      const { data, error } = await supabase.rpc("rpc_inventario_resolver_divergencia", {
        p_tarefa_id: resolverItem.id,
        p_quantidade: qtd,
        p_motivo: resolverMotivo.trim(),
      });
      if (error) throw error;
      const r = parseRpcResult(data);
      if (!r.sucesso) {
        toast.error(r.mensagem || parseError(r, "inventario-resolver-divergencia").title);
        return;
      }
      toast.success(r.mensagem || "Divergência resolvida.");
      setResolverItem(null);
      recarregar();
    } catch (err: unknown) {
      toast.error(parseError(err, "inventario-resolver-divergencia").title);
    } finally {
      setResolvendo(false);
    }
  };

  // ---------------- Zerar não contados (Onda 2: uma chamada no servidor, tudo ou nada) ----------------
  const [zerarOpen, setZerarOpen] = useState(false);
  const [zerarContagem, setZerarContagem] = useState<1 | 2>(1);
  const [zerarMotivo, setZerarMotivo] = useState("");
  const [zerando, setZerando] = useState(false);

  const abrirZerar = () => {
    setZerarContagem(inv?.status === "AGUARDANDO_RECONTAGEM" ? 2 : 1);
    setZerarMotivo("");
    setZerarOpen(true);
  };

  const handleZerar = async () => {
    if (zerarMotivo.trim().length < MOTIVO_MINIMO) {
      toast.error(`Descreva o motivo (mínimo de ${MOTIVO_MINIMO} caracteres).`);
      return;
    }
    setZerando(true);
    try {
      const r = await zerarNaoContados({
        inventarioId,
        contagem: zerarContagem,
        motivo: zerarMotivo,
        sku: filtros.sku.trim() || undefined,
        rua: inteiro(filtros.rua),
        predio: inteiro(filtros.predio),
        nivel: inteiro(filtros.nivel),
        apto: inteiro(filtros.apto),
      });
      if (!r.sucesso) {
        toast.error(r.mensagem || parseError(r, "inventario-zerar").title);
        return;
      }
      toast.success(r.mensagem || "Itens registrados com 0.");
      setZerarOpen(false);
      recarregar();
    } catch (err: unknown) {
      toast.error(parseError(err, "inventario-zerar").title);
    } finally {
      setZerando(false);
    }
  };

  // ---------------- Ações de status (mesmo diálogo da lista) ----------------
  const [acao, setAcao] = useState<AcaoStatusInventario | null>(null);
  const porEndereco = !!inv?.modalidade_apuracao;
  const acoesStatus = acoesDoStatus(inv?.status, porEndereco, inv?.tipo === "LIVRE").filter(podeAcao);

  // ---------------- Render ----------------
  const statusInv = inv ? STATUS_INVENTARIO[inv.status] ?? { rotulo: inv.status, tom: "neutral" as const } : null;
  const contexto = inv
    ? [
        descreverTipo(inv.tipo, inv.execucao),
        inv.descricao || null,
        inv.criado_em ? `criado em ${formatDateTime(inv.criado_em)}${inv.criado_por ? ` por ${inv.criado_por}` : ""}` : null,
        inv.finalizado_em ? `finalizado em ${formatDateTime(inv.finalizado_em)}` : null,
      ]
        .filter(Boolean)
        .join(" · ")
    : "Carregando…";

  const seloResultado = (item: InventarioItem) => {
    const res = RESULTADO_ITEM[item.resultado];
    return (
      <StatusPill tone={res.tom}>
        {item.resultado === "PENDENTE" || item.resultado === "EM_RECONTAGEM"
          ? `${res.rotulo}${item.proxima_contagem && item.proxima_contagem > 1 ? ` · ${item.proxima_contagem}ª` : ""}`
          : res.rotulo}
      </StatusPill>
    );
  };

  const acoesItem = (item: InventarioItem) => (
    <div className="flex items-center justify-end gap-1">
      {item.resultado === "A_RESOLVER" && podeSupervisao && (
        <Button variant="outline" size="sm" onClick={() => abrirResolver(item)} className="border-danger/25 text-danger hover:bg-danger/10 hover:text-danger">
          Resolver
        </Button>
      )}
      <DropdownMenu>
        <DropdownMenuTrigger asChild>
          <Button variant="ghost" size="icon" aria-label={`Ações do item ${item.sku || ""} em ${formatarEndereco(item)}`}>
            <MoreHorizontal className="h-4 w-4" aria-hidden />
          </Button>
        </DropdownMenuTrigger>
        <DropdownMenuContent align="end" className="w-48">
          <DropdownMenuItem
            onSelect={() =>
              onNavigate(`/atividades/inventario/${inventarioId}/execucao?numero=${inv?.numero ?? numeroInventario}&tarefa_id=${item.id}&sku=${encodeURIComponent(item.sku || "")}`)
            }
          >
            Ver contagens
          </DropdownMenuItem>
          {item.resultado === "A_RESOLVER" && podeSupervisao && (
            <DropdownMenuItem onSelect={() => abrirResolver(item)}>Resolver divergência</DropdownMenuItem>
          )}
        </DropdownMenuContent>
      </DropdownMenu>
    </div>
  );

  const numeroAtual = inv?.numero ?? numeroInventario;
  const vazio = !semFiltro(filtros) ? (
    <EmptyState title="Nenhum item com esses filtros." description="Mude ou limpe os filtros para ver os demais itens." />
  ) : porEndereco ? (
    // Por endereço, o item (sistema × contado) só nasce quando o operador fecha o endereço no coletor
    <EmptyState
      title="Nenhum endereço foi fechado ainda."
      description="No inventário por endereço, os itens aparecem aqui quando o operador fecha o endereço no coletor. As leituras de quem ainda está contando aparecem no acompanhamento."
      action={
        <Button size="sm" variant="outline"
          onClick={() => onNavigate(`/atividades/inventario/${inventarioId}/acompanhamento?numero=${numeroAtual}`)}>
          Ver acompanhamento
        </Button>
      }
    />
  ) : (
    <EmptyState title="Este inventário ainda não tem itens." description="Os itens aparecem quando as tarefas de contagem são geradas." />
  );

  const cabecalhoOrdenavel = (col: OrdenacaoItens, rotulo: string, alinhar: "left" | "right" = "left") => {
    const ativo = ordenar === col;
    const Icone = ativo ? (desc ? ArrowDown : ArrowUp) : ArrowUpDown;
    return (
      <TableHead className={cn("text-caption font-medium text-muted-foreground", alinhar === "right" && "text-right")}>
        <Button
          type="button"
          variant="ghost"
          size="sm"
          onClick={() => ordenarPor(col)}
          className={cn(
            "gap-1 px-2 text-caption font-medium text-muted-foreground hover:text-foreground",
            alinhar === "right" ? "-mr-2 flex-row-reverse" : "-ml-2",
            ativo && "text-foreground",
          )}
          aria-label={`Ordenar por ${rotulo.toLowerCase()}`}
        >
          <span>{rotulo}</span>
          <Icone className="h-4 w-4" aria-hidden />
        </Button>
      </TableHead>
    );
  };

  const irAcompanhamento = () =>
    onNavigate(`/atividades/inventario/${inventarioId}/acompanhamento?numero=${inv?.numero ?? numeroInventario}`);
  const itensAcoesStatus = acoesStatus.map((a) => (
    <DropdownMenuItem
      key={a}
      onSelect={() => setAcao(a)}
      className={cn("max-md:min-h-11", acaoDeSupervisao(a) && "text-danger focus:text-danger")}
    >
      {ROTULO_ACAO[a]}
    </DropdownMenuItem>
  ));

  const kpisBloco = (
        <div className="grid grid-cols-2 gap-4 max-md:gap-3 max-lg:[&>*:last-child]:col-span-2 lg:grid-cols-5">
          <KpiCard
            label="Itens"
            value={kpis ? fmtNumero(kpis.itens) : "—"}
            context={kpis && (kpis.pendentes > 0 ? `${fmtNumero(kpis.pendentes)} sem contagem final` : "Todos com contagem final")}
            loading={consulta.isLoading}
          />
          <KpiCard
            label="Conformes"
            value={kpis ? fmtNumero(kpis.conformes) : "—"}
            context="Contado igual ao saldo do sistema"
            loading={consulta.isLoading}
          />
          <KpiCard
            label="Com diferença"
            value={kpis ? fmtNumero(kpis.sobras + kpis.faltas) : "—"}
            tone={kpis && kpis.sobras + kpis.faltas > 0 ? "danger" : undefined}
            context={kpis && `Sobra +${fmtNumero(kpis.unidades_sobra)} un · falta −${fmtNumero(kpis.unidades_falta)} un`}
            loading={consulta.isLoading}
          />
          <KpiCard
            label="A resolver"
            value={kpis ? fmtNumero(kpis.a_resolver) : "—"}
            tone={kpis && kpis.a_resolver > 0 ? "warning" : undefined}
            context={kpis && (kpis.a_resolver > 0 ? "Três contagens diferentes; o supervisor define" : "Nenhuma divergência aberta")}
            loading={consulta.isLoading}
          />
          <KpiCard
            label="Acuracidade"
            value={kpis?.acuracidade != null ? fmtNumero(kpis.acuracidade, 1) : "—"}
            unit={kpis?.acuracidade != null ? "%" : undefined}
            context="Itens conformes entre os já finalizados"
            loading={consulta.isLoading}
          />
        </div>
  );

  return (
    <div className="space-y-6 max-md:space-y-4">
      <PageHeader
        title={`Inventário nº ${inv?.numero ?? numeroInventario}`}
        meta={statusInv && <StatusPill tone={statusInv.tom}>{statusInv.rotulo}</StatusPill>}
        description={contexto}
        actions={!isMobile && (
          <>
            <Button variant="ghost" size="sm" onClick={() => onNavigate("/atividades/inventario")}>
              Voltar à lista
            </Button>
            {porEndereco && (
              <Button size="sm" onClick={irAcompanhamento}>
                Acompanhamento
              </Button>
            )}
            {aberto && podeSupervisao && !porEndereco && (
              <Button variant="outline" size="sm" onClick={abrirZerar}>
                Zerar não contados
              </Button>
            )}
            {acoesStatus.length > 0 && (
              <DropdownMenu>
                <DropdownMenuTrigger asChild>
                  <Button variant="outline" size="sm">
                    Status
                    <ChevronDown className="h-4 w-4" aria-hidden />
                  </Button>
                </DropdownMenuTrigger>
                <DropdownMenuContent align="end" className="w-56">
                  {itensAcoesStatus}
                </DropdownMenuContent>
              </DropdownMenu>
            )}
          </>
        )}
      />

      {!isMobile && kpisBloco}

      {isMobile && (
        <div className="flex items-center gap-2">
          <Button variant="outline" className="h-11 flex-1" aria-expanded={filtrosAbertos} aria-controls="itens-filtros"
            onClick={() => setFiltrosAbertos((v) => !v)}>
            <Filter aria-hidden="true" />
            Filtros{qtdFiltros > 0 && ` (${qtdFiltros})`}
          </Button>
          <DropdownMenu>
            <DropdownMenuTrigger asChild>
              <Button variant="outline" className="h-11" aria-label="Mais ações">
                <MoreHorizontal aria-hidden="true" />
                Mais ações
              </Button>
            </DropdownMenuTrigger>
            <DropdownMenuContent align="end" className="w-64">
              <DropdownMenuItem className="min-h-11" onSelect={() => void consulta.refetch()}>Atualizar</DropdownMenuItem>
              {porEndereco && <DropdownMenuItem className="min-h-11" onSelect={irAcompanhamento}>Acompanhamento</DropdownMenuItem>}
              <DropdownMenuItem className="min-h-11" onSelect={() => onNavigate("/atividades/inventario")}>Voltar à lista</DropdownMenuItem>
              {aberto && podeSupervisao && !porEndereco && (
                <DropdownMenuItem className="min-h-11" onSelect={abrirZerar}>Zerar não contados</DropdownMenuItem>
              )}
              {itensAcoesStatus.length > 0 && <DropdownMenuSeparator />}
              {itensAcoesStatus}
            </DropdownMenuContent>
          </DropdownMenu>
        </div>
      )}

      {(!isMobile || filtrosAbertos) && (
        <form
          id="itens-filtros"
          className="grid grid-cols-4 items-end gap-3 max-md:rounded-lg max-md:border max-md:border-border max-md:bg-card max-md:p-3 md:flex md:flex-wrap"
          onSubmit={(e) => {
            e.preventDefault();
            aplicarFiltros();
            setFiltrosAbertos(false);
          }}
        >
          <div className="col-span-4 flex flex-col gap-1">
            <Label htmlFor="f-sku" className="text-body-sm font-medium">SKU</Label>
            <Input id="f-sku" value={rascunho.sku} onChange={(e) => setRascunho({ ...rascunho, sku: e.target.value })} className="h-9 w-full max-md:h-11 md:w-40" />
          </div>
          {(["rua", "predio", "nivel", "apto"] as const).map((campo) => (
            <div key={campo} className="flex flex-col gap-1">
              <Label htmlFor={`f-${campo}`} className="text-body-sm font-medium">
                {{ rua: "Rua", predio: "Prédio", nivel: "Nível", apto: "Apto" }[campo]}
              </Label>
              <Input
                id={`f-${campo}`}
                inputMode="numeric"
                value={rascunho[campo]}
                onChange={(e) => setRascunho({ ...rascunho, [campo]: e.target.value.replace(/\D/g, "") })}
                className="h-9 w-full tabular-nums max-md:h-11 md:w-20"
              />
            </div>
          ))}
          <div className="col-span-4 flex flex-col gap-1">
            <Label className="text-body-sm font-medium">Resultado</Label>
            <Select
              value={rascunho.resultado || "TODOS"}
              onValueChange={(v) => setRascunho({ ...rascunho, resultado: v === "TODOS" ? "" : (v as FiltroResultado) })}
            >
              <SelectTrigger className="h-9 w-full max-md:h-11 md:w-64" aria-label="Resultado">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="TODOS">Todos</SelectItem>
                {OPCOES_FILTRO_RESULTADO.map((o) => (
                  <SelectItem key={o.valor} value={o.valor}>{o.rotulo}</SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>
          <Button type="submit" size="sm" className="col-span-2 max-md:h-11">Filtrar</Button>
          <Button type="button" variant="ghost" size="sm" onClick={limparFiltros} className="col-span-2 max-md:h-11">Limpar</Button>
        </form>
      )}

      {isMobile && kpisBloco}

      {isMobile && (
        <div className="flex items-end gap-2">
          <div className="flex min-w-0 flex-1 flex-col gap-1">
            <Label className="text-body-sm font-medium">Ordenar por</Label>
            <Select value={ordenar} onValueChange={(v) => { setOrdenar(v as OrdenacaoItens); setPagina(0); }}>
              <SelectTrigger className="h-11 w-full" aria-label="Ordenar por"><SelectValue /></SelectTrigger>
              <SelectContent>
                {(Object.entries(ROTULO_ORDENACAO) as [OrdenacaoItens, string][]).map(([v, r]) => (
                  <SelectItem key={v} value={v}>{r}</SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>
          <Button variant="outline" className="h-11" onClick={() => { setDesc((d) => !d); setPagina(0); }}
            aria-label={desc ? "Ordem decrescente; tocar para crescente" : "Ordem crescente; tocar para decrescente"}>
            {desc ? <ArrowDown aria-hidden /> : <ArrowUp aria-hidden />}
            {desc ? "Decrescente" : "Crescente"}
          </Button>
        </div>
      )}

      {consulta.isError && (
        <div role="alert" className="rounded-lg border border-danger/25 bg-danger/10 px-4 py-3 text-body-sm text-danger">
          {consulta.error instanceof Error && consulta.error.message
            ? `${consulta.error.message} Atualize a página e tente de novo.`
            : "Não foi possível carregar os itens. Confira a conexão e atualize a página."}
        </div>
      )}

      {/* Celular: um cartão por item */}
      <div className="flex flex-col gap-3 md:hidden">
        {consulta.isLoading ? (
          Array.from({ length: 4 }, (_, i) => <Skeleton key={i} className="h-32 w-full rounded-lg" />)
        ) : !dados || dados.itens.length === 0 ? (
          <div className="rounded-lg border border-border">{vazio}</div>
        ) : (
          dados.itens.map((item) => (
            <div key={item.id} className="rounded-lg border border-border bg-card p-4">
              <div className="flex items-start justify-between gap-2">
                <span className="font-mono text-body font-medium">{formatarEndereco(item)}</span>
                {seloResultado(item)}
              </div>
              <p className="mt-1 truncate text-body-sm">
                <span className="font-mono">{item.sku || "—"}</span>
                <span className="text-muted-foreground"> · {item.descricao || "—"}</span>
              </p>
              <dl className="mt-3 grid grid-cols-4 gap-2 text-body-sm">
                <div>
                  <dt className="text-caption text-muted-foreground">Esperado</dt>
                  <dd className="tabular-nums">{formatarQtd(item.esperado)}</dd>
                </div>
                <div>
                  <dt className="text-caption text-muted-foreground">Contagens</dt>
                  <dd className="tabular-nums">
                    {[item.c1, item.c2, item.c3].filter((c) => c != null).map((c) => formatarQtd(c)).join(" / ") || "—"}
                  </dd>
                </div>
                <div>
                  <dt className="text-caption text-muted-foreground">Final</dt>
                  <dd className="font-medium tabular-nums">{formatarQtd(item.final)}</dd>
                </div>
                <div>
                  <dt className="text-caption text-muted-foreground">Diferença</dt>
                  <dd
                    className={cn(
                      "font-medium tabular-nums",
                      item.diferenca != null && item.diferenca !== 0 ? "text-danger" : "text-muted-foreground",
                    )}
                  >
                    {formatarDiferenca(item.diferenca)}
                  </dd>
                </div>
              </dl>
              <div className="mt-3 flex items-center justify-between gap-2">
                <span className="truncate text-caption text-muted-foreground">
                  {item.contado_por ? `${item.contado_por} · ${formatDateTime(item.contado_em)}` : "Sem contagem"}
                </span>
                {acoesItem(item)}
              </div>
            </div>
          ))
        )}
      </div>

      <div className="hidden overflow-x-auto rounded-lg border border-border md:block">
        <Table>
          <TableHeader>
            <TableRow>
              {cabecalhoOrdenavel("endereco", "Endereço")}
              {cabecalhoOrdenavel("sku", "SKU")}
              <TableHead className="text-caption font-medium text-muted-foreground">Descrição</TableHead>
              {cabecalhoOrdenavel("esperado", "Esperado", "right")}
              <TableHead className="text-right text-caption font-medium text-muted-foreground">1ª</TableHead>
              <TableHead className="text-right text-caption font-medium text-muted-foreground">2ª</TableHead>
              <TableHead className="text-right text-caption font-medium text-muted-foreground">3ª</TableHead>
              <TableHead className="text-right text-caption font-medium text-muted-foreground">Final</TableHead>
              {cabecalhoOrdenavel("diferenca", "Diferença", "right")}
              {cabecalhoOrdenavel("resultado", "Resultado")}
              <TableHead className="text-caption font-medium text-muted-foreground">Última contagem</TableHead>
              <TableHead className="text-right text-caption font-medium text-muted-foreground">Ações</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {consulta.isLoading ? (
              Array.from({ length: 6 }, (_, i) => (
                <TableRow key={i}>
                  <TableCell colSpan={12}><Skeleton className="h-5 w-full" /></TableCell>
                </TableRow>
              ))
            ) : !dados || dados.itens.length === 0 ? (
              <TableRow>
                <TableCell colSpan={12}>
                  {vazio}
                </TableCell>
              </TableRow>
            ) : (
              dados.itens.map((item) => {
                return (
                  <TableRow key={item.id} className="text-body-sm hover:bg-muted/50">
                    <TableCell className="whitespace-nowrap font-mono">{formatarEndereco(item)}</TableCell>
                    <TableCell className="whitespace-nowrap font-mono">{item.sku || "—"}</TableCell>
                    <TableCell className="min-w-[160px] max-w-[220px]"><DescricaoCell text={item.descricao} /></TableCell>
                    <TableCell className="text-right tabular-nums">{formatarQtd(item.esperado)}</TableCell>
                    <TableCell className="text-right tabular-nums">{formatarQtd(item.c1)}</TableCell>
                    <TableCell className="text-right tabular-nums">{formatarQtd(item.c2)}</TableCell>
                    <TableCell className="text-right tabular-nums">{formatarQtd(item.c3)}</TableCell>
                    <TableCell className="text-right font-medium tabular-nums">{formatarQtd(item.final)}</TableCell>
                    <TableCell
                      className={cn(
                        "text-right font-medium tabular-nums",
                        item.diferenca != null && item.diferenca !== 0 ? "text-danger" : "text-muted-foreground",
                      )}
                    >
                      {formatarDiferenca(item.diferenca)}
                    </TableCell>
                    <TableCell>{seloResultado(item)}</TableCell>
                    <TableCell className="text-muted-foreground">
                      {item.contado_por ? (
                        <>
                          <span className="block max-w-[160px] truncate">{item.contado_por}</span>
                          <span className="block whitespace-nowrap text-caption tabular-nums">{formatDateTime(item.contado_em)}</span>
                        </>
                      ) : (
                        "—"
                      )}
                    </TableCell>
                    <TableCell className="text-right">{acoesItem(item)}</TableCell>
                  </TableRow>
                );
              })
            )}
          </TableBody>
        </Table>

      </div>

      {dados && dados.total > 0 && (
        <div className="flex flex-col items-center justify-between gap-2 sm:flex-row">
          <span className="text-body-sm text-muted-foreground tabular-nums">
            {fmtNumero(pagina * TAMANHO_PAGINA + 1)}–{fmtNumero(Math.min((pagina + 1) * TAMANHO_PAGINA, dados.total))} de {fmtNumero(dados.total)}
          </span>
          <div className="flex items-center gap-2">
            <Button variant="ghost" size="sm" className="max-md:h-11" disabled={pagina === 0} onClick={() => setPagina((p) => Math.max(0, p - 1))}>
              Anterior
            </Button>
            <span className="text-body-sm text-muted-foreground tabular-nums">
              {pagina + 1} / {totalPaginas}
            </span>
            <Button variant="ghost" size="sm" className="max-md:h-11" disabled={pagina + 1 >= totalPaginas} onClick={() => setPagina((p) => p + 1)}>
              Próxima
            </Button>
          </div>
        </div>
      )}

      <AlertDialog open={!!resolverItem} onOpenChange={(o) => { if (!o && !resolvendo) setResolverItem(null); }}>
        <AlertDialogContent className={PAINEL_CELULAR}>
          <AlertDialogHeader>
            <AlertDialogTitle className="text-heading-sm">Resolver divergência</AlertDialogTitle>
            <AlertDialogDescription>
              SKU <span className="font-mono">{resolverItem?.sku || "—"}</span> em <span className="font-mono">{resolverItem ? formatarEndereco(resolverItem) : "—"}</span>.
              Esperado {formatarQtd(resolverItem?.esperado ?? null)}; contagens {formatarQtd(resolverItem?.c1 ?? null)}, {formatarQtd(resolverItem?.c2 ?? null)} e {formatarQtd(resolverItem?.c3 ?? null)}.
              Em inventário de atualização o estoque é ajustado para a quantidade final.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <div className="flex flex-col gap-4">
            <div className="flex flex-col gap-1">
              <Label htmlFor="resolver-quantidade" className="text-body-sm font-medium">Quantidade final</Label>
              <Input
                id="resolver-quantidade"
                type="number"
                min={0}
                step="any"
                inputMode="decimal"
                value={resolverQtd}
                onChange={(e) => setResolverQtd(e.target.value)}
                className="h-9 tabular-nums"
              />
            </div>
            <div className="flex flex-col gap-1">
              <Label htmlFor="resolver-motivo" className="text-body-sm font-medium">Motivo</Label>
              <Textarea
                id="resolver-motivo"
                value={resolverMotivo}
                onChange={(e) => setResolverMotivo(e.target.value)}
                rows={3}
                maxLength={500}
                className="resize-none"
              />
              <p className="text-caption text-muted-foreground">Fica registrado no histórico do inventário. Ex.: recontagem com o líder no endereço.</p>
            </div>
          </div>
          <AlertDialogFooter className="gap-2">
            <AlertDialogCancel disabled={resolvendo}>Cancelar</AlertDialogCancel>
            <Button disabled={resolvendo} onClick={handleResolver}>
              {resolvendo && <Loader2 className="h-4 w-4 animate-spin" aria-hidden />}
              Confirmar quantidade
            </Button>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>

      <AlertDialog open={zerarOpen} onOpenChange={(o) => !zerando && setZerarOpen(o)}>
        <AlertDialogContent className={PAINEL_CELULAR}>
          <AlertDialogHeader>
            <AlertDialogTitle className="text-heading-sm">Zerar não contados</AlertDialogTitle>
            <AlertDialogDescription>
              Os itens ainda sem contagem na contagem escolhida são registrados com 0, pela regra normal: quem tinha saldo
              vai para a recontagem. Os filtros de SKU e endereço aplicados valem para a seleção. Se um item recusar, nada
              é gravado.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <div className="flex flex-col gap-4">
            <div className="flex flex-col gap-1">
              <Label className="text-body-sm font-medium">Contagem</Label>
              <Select value={String(zerarContagem)} onValueChange={(v) => setZerarContagem(v === "2" ? 2 : 1)}>
                <SelectTrigger className="h-9" aria-label="Contagem"><SelectValue /></SelectTrigger>
                <SelectContent>
                  <SelectItem value="1">1ª contagem · itens ainda não contados</SelectItem>
                  <SelectItem value="2">2ª contagem · itens à espera da recontagem</SelectItem>
                </SelectContent>
              </Select>
            </div>
            <div className="flex flex-col gap-1">
              <Label htmlFor="zerar-motivo" className="text-body-sm font-medium">Motivo</Label>
              <Textarea
                id="zerar-motivo"
                value={zerarMotivo}
                onChange={(e) => setZerarMotivo(e.target.value)}
                rows={3}
                maxLength={500}
                className="resize-none"
              />
              <p className="text-caption text-muted-foreground">Fica no histórico do inventário. Ex.: rua 4 conferida vazia com o líder.</p>
            </div>
          </div>
          <AlertDialogFooter className="gap-2">
            <AlertDialogCancel disabled={zerando}>Voltar</AlertDialogCancel>
            <Button disabled={zerando || zerarMotivo.trim().length < MOTIVO_MINIMO} onClick={handleZerar}>
              {zerando && <Loader2 className="h-4 w-4 animate-spin" aria-hidden />}
              Zerar itens
            </Button>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>

      <AcaoInventarioDialog
        inventario={inv ? { id: inv.id, numero: inv.numero } : null}
        acao={acao}
        onClose={() => setAcao(null)}
        onConcluido={recarregar}
      />
    </div>
  );
}
