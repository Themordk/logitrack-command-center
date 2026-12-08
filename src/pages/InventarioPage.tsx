import { useEffect, useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { MoreHorizontal, Plus, RefreshCw } from "lucide-react";
import { toast } from "sonner";
import { supabase } from "@/integrations/supabase/client";
import { useTenant } from "@/contexts/TenantContext";
import { usePermissions } from "@/contexts/PermissionsContext";
import { useDebounce } from "@/hooks/useDebounce";
import { cn } from "@/lib/utils";
import { formatDate } from "@/utils/dateTime";
import type { AcaoStatusInventario } from "@/lib/inventarioOperacao";
import { CRITERIO_LABELS } from "@/modules/inventario/criterios";
import { MODALIDADE_ROTULO, type ModalidadeApuracao } from "@/modules/inventario/inventarioEndereco.service";
import { EXECUCAO_INVENTARIO, STATUS_INVENTARIO, TIPO_INVENTARIO } from "@/modules/inventario/inventarioItens.service";
import {
  ROTULO_ACAO,
  acaoDeSupervisao,
  acoesDoStatus,
  podeExecutarAcao,
  textoPrazo,
} from "@/modules/inventario/inventarioStatus.service";
import { AcaoInventarioDialog, type InventarioAlvo } from "@/modules/inventario/components/AcaoInventarioDialog";
import {
  OPCOES_FILTRO_ERP_INVENTARIO, seloErpInventario, valoresFiltroErpInventario, type FiltroErpInventario,
} from "@/modules/inventario/inventarioErp.service";
import { EmptyState, PageHeader, StatusPill, fmtNumero } from "@/components/ds";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Skeleton } from "@/components/ui/skeleton";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { Tooltip, TooltipContent, TooltipTrigger } from "@/components/ui/tooltip";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";

interface Inventario {
  id: string;
  numero_inventario: number;
  tipo_inventario: string;
  criterio_selecao?: string | null;
  tipo_execucao: string | null;
  descricao: string | null;
  status: string;
  criado_em: string | null;
  criado_por_nome: string | null;
  total_itens: number | null;
  total_divergencias: number | null;
  acuracidade: number | null;
  dias_aberto: number | null;
  prazo_alerta_dias: number | null;
  prazo_excedido: boolean | null;
  modalidade_apuracao?: string | null;
  integracao_status?: string | null;
}

interface Props {
  onNavigate: (path: string) => void;
}

const TAMANHO_PAGINA = 20;
const hojeLocal = () => new Date().toLocaleDateString("en-CA", { timeZone: "America/Fortaleza" });

/** Sem item contado não há acuracidade: o banco grava 0, a tela mostra "—". */
function temAcuracidade(inv: { acuracidade: number | null; total_itens: number | null }): boolean {
  return inv.acuracidade != null && Number(inv.total_itens ?? 0) > 0;
}

export function InventarioPage({ onNavigate }: Props) {
  const { tenantId, empresaId, armazemId, armazemNome } = useTenant();
  const { can } = usePermissions();
  const queryClient = useQueryClient();
  const [pagina, setPagina] = useState(1);

  const [dataDe, setDataDe] = useState(hojeLocal);
  const [dataAte, setDataAte] = useState(hojeLocal);
  const [tipo, setTipo] = useState("");
  const [status, setStatus] = useState("");
  const [numero, setNumero] = useState("");
  const [erp, setErp] = useState<FiltroErpInventario>("");
  const numeroDebounced = useDebounce(numero, 400);

  const [alvo, setAlvo] = useState<InventarioAlvo | null>(null);
  const [acao, setAcao] = useState<AcaoStatusInventario | null>(null);

  useEffect(() => {
    setPagina(1);
  }, [tenantId, empresaId, armazemId, status, tipo, numeroDebounced, dataDe, dataAte, erp]);

  const chave = ["inventarios-list", tenantId, empresaId, armazemId, status, tipo, numeroDebounced, dataDe, dataAte, erp, pagina];
  const lista = useQuery({
    queryKey: chave,
    enabled: !!tenantId && !!empresaId,
    // Sempre busca ao abrir a tela: quem volta de "Novo inventário" vê o que acabou de criar
    staleTime: 0,
    refetchOnMount: "always",
    queryFn: async () => {
      const de = (pagina - 1) * TAMANHO_PAGINA;
      let q = supabase
        .from("vw_inventario_lista")
        .select(
          "id, numero_inventario, tipo_inventario, tipo_execucao, descricao, status, criado_em, total_itens, total_divergencias, acuracidade, criado_por_nome, dias_aberto, prazo_alerta_dias, prazo_excedido, modalidade_apuracao, integracao_status",
          { count: "exact" },
        )
        .eq("tenant_id", tenantId!)
        .eq("empresa_id", empresaId!)
        .order("numero_inventario", { ascending: false })
        .range(de, de + TAMANHO_PAGINA - 1);
      if (armazemId) q = q.eq("armazem_id", armazemId);
      if (status) q = q.eq("status", status as never);
      if (tipo) q = q.eq("tipo_inventario", tipo as never);
      if (numeroDebounced) q = q.eq("numero_inventario", Number(numeroDebounced));
      const valoresErp = valoresFiltroErpInventario(erp);
      if (valoresErp) q = q.in("integracao_status", valoresErp);
      if (dataDe) q = q.gte("criado_em", `${dataDe}T00:00:00`);
      if (dataAte) q = q.lte("criado_em", `${dataAte}T23:59:59`);
      const { data, error, count } = await q;
      if (error) throw error;
      const rows = (data ?? []) as unknown as Inventario[];

      // O critério do rotativo não está na view: busca de uma vez para a página
      const rotativos = rows.filter((inv) => inv.tipo_inventario === "ROTATIVO");
      if (rotativos.length) {
        const { data: criterios, error: erroCriterios } = await supabase
          .from("inventario")
          .select("id, criterio_selecao")
          .eq("tenant_id", tenantId!)
          .eq("empresa_id", empresaId!)
          .in("id", rotativos.map((inv) => inv.id));
        if (erroCriterios) throw erroCriterios;
        const porId = new Map((criterios ?? []).map((c) => [c.id, c.criterio_selecao]));
        for (const inv of rotativos) inv.criterio_selecao = porId.get(inv.id) ?? null;
      }
      return { rows, total: count ?? 0 };
    },
  });

  const inventarios = lista.data?.rows ?? [];
  const total = lista.data?.total ?? 0;
  const totalPaginas = Math.max(1, Math.ceil(total / TAMANHO_PAGINA));

  const podeAcao = (a: AcaoStatusInventario) => podeExecutarAcao(can, a);

  const abrirAcao = (inv: Inventario, a: AcaoStatusInventario) => {
    setAlvo({ id: inv.id, numero: inv.numero_inventario });
    setAcao(a);
  };

  const recarregar = () => queryClient.invalidateQueries({ queryKey: ["inventarios-list"] });

  const verItens = (inv: Inventario) =>
    onNavigate(`/atividades/inventario/${inv.id}/itens?numero=${inv.numero_inventario}`);

  const verAcompanhamento = (inv: Inventario) =>
    onNavigate(`/atividades/inventario/${inv.id}/acompanhamento?numero=${inv.numero_inventario}`);

  /** Inventário contado por endereço abre no acompanhamento; os antigos (por tarefa), nos itens. */
  const abrir = (inv: Inventario) => (inv.modalidade_apuracao ? verAcompanhamento(inv) : verItens(inv));

  const limparFiltros = () => {
    setDataDe(hojeLocal());
    setDataAte(hojeLocal());
    setTipo("");
    setStatus("");
    setNumero("");
    setErp("");
  };

  useEffect(() => {
    if (lista.error) toast.error((lista.error as Error).message);
  }, [lista.error]);

  const menuAcoes = (inv: Inventario) => {
    const acoes = acoesDoStatus(inv.status, !!inv.modalidade_apuracao).filter(podeAcao);
    const comuns = acoes.filter((a) => !acaoDeSupervisao(a));
    const supervisao = acoes.filter(acaoDeSupervisao);
    return (
      <DropdownMenu>
        <DropdownMenuTrigger asChild>
          <Button variant="ghost" size="icon" aria-label={`Ações do inventário ${inv.numero_inventario}`}>
            <MoreHorizontal className="h-4 w-4" aria-hidden />
          </Button>
        </DropdownMenuTrigger>
        <DropdownMenuContent align="end" className="w-56">
          {inv.modalidade_apuracao && <DropdownMenuItem onSelect={() => verAcompanhamento(inv)}>Acompanhamento</DropdownMenuItem>}
          <DropdownMenuItem onSelect={() => verItens(inv)}>Ver itens</DropdownMenuItem>
          {comuns.length > 0 && <DropdownMenuSeparator />}
          {comuns.map((a) => (
            <DropdownMenuItem key={a} onSelect={() => abrirAcao(inv, a)}>{ROTULO_ACAO[a]}</DropdownMenuItem>
          ))}
          {supervisao.length > 0 && <DropdownMenuSeparator />}
          {supervisao.map((a) => (
            <DropdownMenuItem key={a} onSelect={() => abrirAcao(inv, a)} className="text-danger focus:text-danger">
              {ROTULO_ACAO[a]}
            </DropdownMenuItem>
          ))}
        </DropdownMenuContent>
      </DropdownMenu>
    );
  };

  const selos = (inv: Inventario) => {
    const st = STATUS_INVENTARIO[inv.status] ?? { rotulo: inv.status, tom: "neutral" as const };
    return (
      <div className="flex flex-wrap items-center gap-1">
        <StatusPill tone={st.tom}>{st.rotulo}</StatusPill>
        {(() => {
          const selo = seloErpInventario(inv.integracao_status);
          return selo ? <StatusPill tone={selo.tom}>{selo.rotulo}</StatusPill> : null;
        })()}
        {inv.prazo_excedido && (
          <StatusPill tone="warning" title={textoPrazo(inv.dias_aberto, inv.prazo_alerta_dias) ?? undefined}>
            {`Aberto há ${fmtNumero(Number(inv.dias_aberto ?? 0))} dias`}
          </StatusPill>
        )}
      </div>
    );
  };

  const tipoTexto = (inv: Inventario) =>
    `${TIPO_INVENTARIO[inv.tipo_inventario] ?? inv.tipo_inventario}${
      inv.tipo_inventario === "ROTATIVO" && inv.criterio_selecao ? ` · ${CRITERIO_LABELS[inv.criterio_selecao] ?? inv.criterio_selecao}` : ""
    }${inv.modalidade_apuracao ? ` · ${MODALIDADE_ROTULO[inv.modalidade_apuracao as ModalidadeApuracao] ?? inv.modalidade_apuracao}` : ""}`;

  return (
    <div className="space-y-6">
      <PageHeader
        title="Inventários"
        description={armazemNome ?? undefined}
        actions={
          <>
            <Tooltip>
              <TooltipTrigger asChild>
                <Button size="icon" variant="ghost" aria-label="Atualizar" disabled={lista.isFetching}
                  onClick={() => void lista.refetch()}>
                  <RefreshCw className="h-4 w-4" aria-hidden />
                </Button>
              </TooltipTrigger>
              <TooltipContent>Atualizar</TooltipContent>
            </Tooltip>
            {can("web.atividades.inventario", "CREATE") && (
              <Button size="sm" onClick={() => onNavigate("/atividades/inventario/novo")}>
                <Plus className="h-4 w-4" aria-hidden />
                Novo inventário
              </Button>
            )}
          </>
        }
      />

      <div className="grid grid-cols-2 items-end gap-3 sm:flex sm:flex-wrap">
        <div className="flex flex-col gap-1">
          <Label htmlFor="inv-de" className="text-body-sm font-medium">Criado de</Label>
          <Input id="inv-de" type="date" value={dataDe} onChange={(e) => e.target.value && setDataDe(e.target.value)} className="h-9 w-full sm:w-40" />
        </div>
        <div className="flex flex-col gap-1">
          <Label htmlFor="inv-ate" className="text-body-sm font-medium">até</Label>
          <Input id="inv-ate" type="date" value={dataAte} onChange={(e) => e.target.value && setDataAte(e.target.value)} className="h-9 w-full sm:w-40" />
        </div>
        <div className="flex flex-col gap-1">
          <Label className="text-body-sm font-medium">Tipo</Label>
          <Select value={tipo || "TODOS"} onValueChange={(v) => setTipo(v === "TODOS" ? "" : v)}>
            <SelectTrigger className="h-9 w-full sm:w-48" aria-label="Tipo"><SelectValue /></SelectTrigger>
            <SelectContent>
              <SelectItem value="TODOS">Todos</SelectItem>
              {Object.entries(TIPO_INVENTARIO).map(([k, v]) => (
                <SelectItem key={k} value={k}>{v}</SelectItem>
              ))}
            </SelectContent>
          </Select>
        </div>
        <div className="flex flex-col gap-1">
          <Label className="text-body-sm font-medium">Status</Label>
          <Select value={status || "TODOS"} onValueChange={(v) => setStatus(v === "TODOS" ? "" : v)}>
            <SelectTrigger className="h-9 w-full sm:w-48" aria-label="Status"><SelectValue /></SelectTrigger>
            <SelectContent>
              <SelectItem value="TODOS">Todos</SelectItem>
              {Object.entries(STATUS_INVENTARIO).map(([k, v]) => (
                <SelectItem key={k} value={k}>{v.rotulo}</SelectItem>
              ))}
            </SelectContent>
          </Select>
        </div>
        <div className="flex flex-col gap-1">
          <Label className="text-body-sm font-medium">ERP</Label>
          <Select value={erp || "TODOS"} onValueChange={(v) => setErp(v === "TODOS" ? "" : (v as FiltroErpInventario))}>
            <SelectTrigger className="h-9 w-full sm:w-44" aria-label="Situação no ERP"><SelectValue /></SelectTrigger>
            <SelectContent>
              <SelectItem value="TODOS">Todos</SelectItem>
              {OPCOES_FILTRO_ERP_INVENTARIO.map((o) => (
                <SelectItem key={o.valor} value={o.valor}>{o.rotulo}</SelectItem>
              ))}
            </SelectContent>
          </Select>
        </div>
        <div className="flex flex-col gap-1">
          <Label htmlFor="inv-numero" className="text-body-sm font-medium">Nº</Label>
          <Input
            id="inv-numero"
            inputMode="numeric"
            value={numero}
            onChange={(e) => setNumero(e.target.value.replace(/\D/g, ""))}
            className="h-9 w-full tabular-nums sm:w-24"
          />
        </div>
        <Button variant="ghost" size="sm" onClick={limparFiltros} className="justify-self-start">Limpar</Button>
      </div>

      {/* Celular: cartões (até 3 linhas de informação, ações no menu ⋯) */}
      <div className="flex flex-col gap-3 md:hidden">
        {lista.isLoading ? (
          Array.from({ length: 4 }, (_, i) => <Skeleton key={i} className="h-28 w-full rounded-lg" />)
        ) : inventarios.length === 0 ? (
          <div className="rounded-lg border border-border">
            <EmptyState
              title="Nenhum inventário no período."
              description="Mude as datas ou os filtros. Os inventários aparecem aqui quando são criados em Novo inventário."
            />
          </div>
        ) : (
          inventarios.map((inv) => {
            const divergencias = Number(inv.total_divergencias ?? 0);
            return (
              <div
                key={inv.id}
                role="button"
                tabIndex={0}
                onClick={() => abrir(inv)}
                onKeyDown={(e) => (e.key === "Enter" || e.key === " ") && abrir(inv)}
                className="rounded-lg border border-border bg-card p-4 transition-colors hover:bg-muted/50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
              >
                <div className="flex items-start justify-between gap-2">
                  <div className="flex min-w-0 flex-col gap-1">
                    <span className="font-mono text-body font-medium text-primary">Nº {inv.numero_inventario}</span>
                    {selos(inv)}
                  </div>
                  <div onClick={(e) => e.stopPropagation()} onKeyDown={(e) => e.stopPropagation()}>{menuAcoes(inv)}</div>
                </div>
                <p className="mt-2 truncate text-body-sm text-foreground">
                  {tipoTexto(inv)}
                  <span className="text-muted-foreground"> · {EXECUCAO_INVENTARIO[inv.tipo_execucao ?? ""] ?? inv.tipo_execucao ?? "—"}</span>
                </p>
                <p className="mt-1 text-body-sm text-muted-foreground tabular-nums">
                  {fmtNumero(Number(inv.total_itens ?? 0))} {Number(inv.total_itens ?? 0) === 1 ? "item" : "itens"} ·{" "}
                  <span className={cn(divergencias > 0 && "font-medium text-danger")}>
                    {fmtNumero(divergencias)} {divergencias === 1 ? "divergência" : "divergências"}
                  </span>
                  {temAcuracidade(inv) && ` · ${fmtNumero(Number(inv.acuracidade), 1)}%`}
                  {` · ${formatDate(inv.criado_em)}`}
                </p>
              </div>
            );
          })
        )}
      </div>

      {/* Tablet e computador: tabela */}
      <div className="hidden overflow-x-auto rounded-lg border border-border md:block">
        <Table>
          <TableHeader>
            <TableRow>
              <TableHead className="text-caption font-medium text-muted-foreground">Nº</TableHead>
              <TableHead className="text-caption font-medium text-muted-foreground">Tipo</TableHead>
              <TableHead className="text-caption font-medium text-muted-foreground">Descrição</TableHead>
              <TableHead className="text-caption font-medium text-muted-foreground">Criado</TableHead>
              <TableHead className="text-right text-caption font-medium text-muted-foreground">Itens</TableHead>
              <TableHead className="text-right text-caption font-medium text-muted-foreground">Divergências</TableHead>
              <TableHead className="text-right text-caption font-medium text-muted-foreground">Acuracidade</TableHead>
              <TableHead className="text-caption font-medium text-muted-foreground">Status</TableHead>
              <TableHead className="text-right text-caption font-medium text-muted-foreground">Ações</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {lista.isLoading ? (
              Array.from({ length: 6 }, (_, i) => (
                <TableRow key={i}>
                  <TableCell colSpan={9}><Skeleton className="h-5 w-full" /></TableCell>
                </TableRow>
              ))
            ) : inventarios.length === 0 ? (
              <TableRow>
                <TableCell colSpan={9}>
                  <EmptyState
                    title="Nenhum inventário no período."
                    description="Mude as datas ou os filtros. Os inventários aparecem aqui quando são criados em Novo inventário."
                  />
                </TableCell>
              </TableRow>
            ) : (
              inventarios.map((inv) => {
                const divergencias = Number(inv.total_divergencias ?? 0);
                return (
                  <TableRow key={inv.id} className="cursor-pointer text-body-sm hover:bg-muted/50" onClick={() => abrir(inv)}>
                    <TableCell className="font-mono font-medium text-primary">{inv.numero_inventario}</TableCell>
                    <TableCell className="whitespace-nowrap">
                      {tipoTexto(inv)}
                      <span className="block text-caption text-muted-foreground">
                        {EXECUCAO_INVENTARIO[inv.tipo_execucao ?? ""] ?? inv.tipo_execucao ?? "—"}
                      </span>
                    </TableCell>
                    <TableCell className="max-w-[240px] truncate text-muted-foreground">{inv.descricao || "—"}</TableCell>
                    <TableCell className="whitespace-nowrap">
                      {formatDate(inv.criado_em)}
                      <span className="block text-caption text-muted-foreground">{inv.criado_por_nome || "—"}</span>
                    </TableCell>
                    <TableCell className="text-right tabular-nums">{fmtNumero(Number(inv.total_itens ?? 0))}</TableCell>
                    <TableCell className={cn("text-right tabular-nums", divergencias > 0 ? "font-medium text-danger" : "text-muted-foreground")}>
                      {fmtNumero(divergencias)}
                    </TableCell>
                    <TableCell className="text-right tabular-nums">
                      {temAcuracidade(inv) ? `${fmtNumero(Number(inv.acuracidade), 1)}%` : "—"}
                    </TableCell>
                    <TableCell>{selos(inv)}</TableCell>
                    <TableCell className="text-right" onClick={(e) => e.stopPropagation()}>
                      {menuAcoes(inv)}
                    </TableCell>
                  </TableRow>
                );
              })
            )}
          </TableBody>
        </Table>

      </div>

      {total > 0 && (
        <div className="flex flex-col items-center justify-between gap-2 sm:flex-row">
          <span className="text-body-sm text-muted-foreground tabular-nums">
            {fmtNumero((pagina - 1) * TAMANHO_PAGINA + 1)}–{fmtNumero(Math.min(pagina * TAMANHO_PAGINA, total))} de {fmtNumero(total)}
          </span>
          <div className="flex items-center gap-2">
            <Button variant="ghost" size="sm" disabled={pagina === 1} onClick={() => setPagina((p) => Math.max(1, p - 1))}>
              Anterior
            </Button>
            <span className="text-body-sm text-muted-foreground tabular-nums">{pagina} / {totalPaginas}</span>
            <Button variant="ghost" size="sm" disabled={pagina >= totalPaginas} onClick={() => setPagina((p) => p + 1)}>
              Próxima
            </Button>
          </div>
        </div>
      )}

      <AcaoInventarioDialog
        inventario={alvo}
        acao={acao}
        onClose={() => {
          setAlvo(null);
          setAcao(null);
        }}
        onConcluido={recarregar}
      />
    </div>
  );
}
