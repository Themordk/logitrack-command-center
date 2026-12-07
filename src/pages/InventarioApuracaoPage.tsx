import { useEffect, useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { MoreHorizontal, RefreshCw } from "lucide-react";
import { toast } from "sonner";
import { usePermissions } from "@/contexts/PermissionsContext";
import { useDebounce } from "@/hooks/useDebounce";
import { cn } from "@/lib/utils";
import { formatDateTime } from "@/utils/dateTime";
import type { AcaoStatusInventario } from "@/lib/inventarioOperacao";
import { EmptyState, KpiCard, PageHeader, StatusPill, fmtNumero } from "@/components/ds";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Skeleton } from "@/components/ui/skeleton";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { Tooltip, TooltipContent, TooltipTrigger } from "@/components/ui/tooltip";
import {
  DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuSeparator, DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { STATUS_INVENTARIO } from "@/modules/inventario/inventarioItens.service";
import { ROTULO_ACAO, podeExecutarAcao } from "@/modules/inventario/inventarioStatus.service";
import { AcaoInventarioDialog, TEXTO_RETOMAR_APURACAO } from "@/modules/inventario/components/AcaoInventarioDialog";
import { MotivoAcaoDialog } from "@/modules/inventario/components/MotivoAcaoDialog";
import { ApuracaoEnderecoSheet } from "@/modules/inventario/components/ApuracaoEnderecoSheet";
import { textoEscopo } from "@/modules/inventario/inventarioEndereco.service";
import { AbrirEnderecoSupervisorDialog } from "@/modules/inventario/components/AbrirEnderecoSupervisorDialog";
import { FecharMinhaContagemDialog, type ContagemPropria } from "@/modules/inventario/components/FecharMinhaContagemDialog";
import { InventarioErpSecao } from "@/modules/inventario/components/InventarioErpSecao";
import { inventarioErpKeys } from "@/modules/inventario/inventarioErp.service";
import {
  MODALIDADE_ROTULO, SITUACAO_ENDERECO, TAMANHO_PAGINA_APURACAO, TEXTO_ACAO_ENDERECO, alterarMesmoOperador,
  apuracaoKeys, encerrarContagem, executarAcaoEndereco, fetchApuracao, podeEncerrarContagem, podeSupervisionar,
  rotuloEnderecoApuracao, textoTolerancia,
  type AcaoEndereco, type ApuracaoEndereco, type SituacaoEndereco,
} from "@/modules/inventario/inventarioApuracao.service";

interface Props {
  onNavigate: (path: string) => void;
  inventarioId: string;
  numeroInventario: number;
}

interface AcaoPendente {
  acao: AcaoEndereco;
  enderecoIds: string[] | null;
  rotulo: string;
}

const ABERTO_PARA_CONTAGEM = ["EM_CONTAGEM", "AGUARDANDO_RECONTAGEM", "EM_ANALISE"];

/**
 * Apuração do inventário geral por endereço: o supervisor vê cada endereço pela situação,
 * decide as diferenças (aceitar / recontar / resolver item) e encerra ou finaliza.
 * Tudo é decidido no banco (inventarioApuracao.service); a tela só mostra e envia.
 */
export function InventarioApuracaoPage({ onNavigate, inventarioId, numeroInventario }: Props) {
  const { can } = usePermissions();
  const queryClient = useQueryClient();
  const [situacao, setSituacao] = useState<SituacaoEndereco | "">("");
  const [busca, setBusca] = useState("");
  const buscaDeb = useDebounce(busca, 400);
  const [pagina, setPagina] = useState(1);
  const [aberto, setAberto] = useState<string | null>(null);
  const [acao, setAcao] = useState<AcaoPendente | null>(null);
  const [acaoStatus, setAcaoStatus] = useState<AcaoStatusInventario | null>(null);
  const [confirmarEncerrar, setConfirmarEncerrar] = useState(false);
  const [trocarMesmoOperador, setTrocarMesmoOperador] = useState(false);
  const [abrirEndereco, setAbrirEndereco] = useState(false);
  const [fecharMinha, setFecharMinha] = useState<ContagemPropria | null>(null);

  useEffect(() => { setPagina(1); }, [situacao, buscaDeb]);

  const filtro = { situacao, busca: buscaDeb, pagina };
  const q = useQuery({
    queryKey: apuracaoKeys.lista(inventarioId, filtro),
    queryFn: () => fetchApuracao(inventarioId, filtro),
    staleTime: 0,
    refetchOnMount: "always",
    // Operadores contando agora: a lista se atualiza sozinha
    refetchInterval: 30_000,
  });

  useEffect(() => {
    const e = q.error as (Error & { codigo?: string }) | null;
    if (e?.codigo === "CONTAGEM_LIVRE") onNavigate(`/atividades/inventario/${inventarioId}/itens?numero=${numeroInventario}`);
    else if (e) toast.error(e.message);
  }, [q.error, inventarioId, numeroInventario, onNavigate]);

  const inv = q.data?.inventario;
  const cards = q.data?.cards;
  const enderecos = q.data?.enderecos ?? [];
  const total = q.data?.total ?? 0;
  const totalPaginas = Math.max(1, Math.ceil(total / TAMANHO_PAGINA_APURACAO));
  const supervisor = podeSupervisionar(can);
  const statusInv = inv ? STATUS_INVENTARIO[inv.status] ?? { rotulo: inv.status, tom: "neutral" as const } : null;
  const emContagem = !!inv && ABERTO_PARA_CONTAGEM.includes(inv.status);
  const emApuracao = inv?.status === "EM_APURACAO";
  // Abrir endereço só com o inventário recebendo contagem (pausado não abre)
  const recebendoContagem = inv?.status === "EM_CONTAGEM" || inv?.status === "AGUARDANDO_RECONTAGEM";
  const inventarioAberto = !!inv && (emContagem || emApuracao);

  const recarregar = () => {
    void queryClient.invalidateQueries({ queryKey: apuracaoKeys.todos });
    void queryClient.invalidateQueries({ queryKey: ["inventarios-list"] });
  };

  const pedirAcao = (a: AcaoEndereco, enderecoIds: string[] | null, rotulo: string) => setAcao({ acao: a, enderecoIds, rotulo });

  const acoesLinha = (e: ApuracaoEndereco) => {
    if (!supervisor || !inventarioAberto) return null;
    const rotulo = rotuloEnderecoApuracao(e);
    const menu: { a: AcaoEndereco; texto: string }[] = [];
    if (e.pode_fechar && !e.aberto_por_mim) menu.push({ a: "FECHAR", texto: "Fechar pelo operador" });
    if (e.pode_fechar) menu.push({ a: "DESCARTAR", texto: "Descartar contagem aberta" });
    if (e.pode_reabrir) menu.push({ a: "REABRIR", texto: "Reabrir endereço" });
    return (
      <div className="flex items-center justify-end gap-1" onClick={(ev) => ev.stopPropagation()} onKeyDown={(ev) => ev.stopPropagation()}>
        {e.pode_fechar && e.aberto_por_mim && (
          <Button size="sm" variant="ghost" onClick={() => setFecharMinha({ enderecoId: e.endereco_id, rotulo, partes: e.partes_abertas ?? 0 })}>
            Fechar
          </Button>
        )}
        {e.pode_recontar && <Button size="sm" variant="ghost" onClick={() => pedirAcao("RECONTAR", [e.endereco_id], rotulo)}>Recontar</Button>}
        {e.pode_aceitar && <Button size="sm" variant="ghost" onClick={() => pedirAcao("ACEITAR", [e.endereco_id], rotulo)}>Aceitar</Button>}
        {menu.length > 0 && (
          <DropdownMenu>
            <DropdownMenuTrigger asChild>
              <Button size="icon" variant="ghost" aria-label={`Ações do endereço ${rotulo}`}>
                <MoreHorizontal className="h-4 w-4" aria-hidden />
              </Button>
            </DropdownMenuTrigger>
            <DropdownMenuContent align="end">
              {menu.map((m) => (
                <DropdownMenuItem key={m.a} onSelect={() => pedirAcao(m.a, [e.endereco_id], rotulo)}
                  className={cn(TEXTO_ACAO_ENDERECO[m.a].destrutiva && "text-danger focus:text-danger")}>
                  {m.texto}
                </DropdownMenuItem>
              ))}
            </DropdownMenuContent>
          </DropdownMenu>
        )}
      </div>
    );
  };

  const contagemTexto = (e: ApuracaoEndereco) =>
    e.situacao === "AGUARDANDO_RECONTAGEM" && e.proxima_rodada ? `Próxima: ${e.proxima_rodada}ª` : e.rodada_atual ? `${e.rodada_atual}ª` : "—";

  const operadoresTexto = (e: ApuracaoEndereco) =>
    e.situacao === "ABERTO" && e.aberto_por_mim ? "Com você"
      : e.situacao === "ABERTO" && e.operador_aberto ? `Com ${e.operador_aberto}` : e.operadores.join(", ") || "—";

  const filtrarPor = (s: SituacaoEndereco) => setSituacao((atual) => (atual === s ? "" : s));

  const escopoTexto = textoEscopo(inv?.escopo);
  const descricao = inv ? (
    <>
      {escopoTexto && <>{escopoTexto} · </>}
      {MODALIDADE_ROTULO[inv.modalidade_apuracao]} · {textoTolerancia(inv.modalidade_apuracao, Number(inv.tolerancia_pct), Number(inv.tolerancia_unidades))} ·{" "}
      {inv.permite_mesmo_operador_recontagem ? "o mesmo operador pode recontar" : "recontagem por outro operador"}
      {inv.contagem_encerrada_em ? ` · contagem encerrada em ${formatDateTime(inv.contagem_encerrada_em)}` : ""}
    </>
  ) : undefined;

  return (
    <div className="space-y-6">
      <PageHeader
        title={`Apuração do inventário nº ${numeroInventario}`}
        meta={statusInv ? <StatusPill tone={statusInv.tom}>{statusInv.rotulo}</StatusPill> : undefined}
        description={descricao}
        actions={
          <>
            <Button variant="ghost" size="sm" onClick={() => onNavigate("/atividades/inventario")}>
              Voltar à lista
            </Button>
            <Button variant="outline" size="sm" onClick={() => onNavigate(`/atividades/inventario/${inventarioId}/acompanhamento?numero=${numeroInventario}`)}>
              Experimentar a nova tela
            </Button>
            <Tooltip>
              <TooltipTrigger asChild>
                <Button size="icon" variant="ghost" aria-label="Atualizar"
                  onClick={() => { void q.refetch(); void queryClient.invalidateQueries({ queryKey: inventarioErpKeys.detalhe(inventarioId) }); }}>
                  <RefreshCw className="h-4 w-4" aria-hidden />
                </Button>
              </TooltipTrigger>
              <TooltipContent>Atualizar</TooltipContent>
            </Tooltip>
            {supervisor && inv?.modalidade_apuracao === "SALDO" && inventarioAberto && (cards?.em_apuracao ?? 0) > 0 && (
              <Button size="sm" variant="outline" onClick={() => pedirAcao("RECONTAR", null, "todos os endereços com o supervisor")}>
                Recontar divergentes
              </Button>
            )}
            {supervisor && recebendoContagem && (
              <Button size="sm" variant="outline" onClick={() => setAbrirEndereco(true)}>Abrir endereço</Button>
            )}
            {emContagem && podeEncerrarContagem(can) && (
              <Button size="sm" onClick={() => setConfirmarEncerrar(true)}>Encerrar contagem</Button>
            )}
            {emApuracao && podeExecutarAcao(can, "RETOMAR") && (
              <Button size="sm" variant="outline" onClick={() => setAcaoStatus("RETOMAR")}>Retomar contagem</Button>
            )}
            {emApuracao && podeExecutarAcao(can, "FINALIZAR") && (
              <Button size="sm" onClick={() => setAcaoStatus("FINALIZAR")}>Finalizar</Button>
            )}
            <DropdownMenu>
              <DropdownMenuTrigger asChild>
                <Button size="icon" variant="ghost" aria-label="Mais ações do inventário">
                  <MoreHorizontal className="h-4 w-4" aria-hidden />
                </Button>
              </DropdownMenuTrigger>
              <DropdownMenuContent align="end" className="w-64">
                <DropdownMenuItem onSelect={() => onNavigate(`/atividades/inventario/${inventarioId}/itens?numero=${numeroInventario}`)}>
                  Ver itens
                </DropdownMenuItem>
                {supervisor && inventarioAberto && (
                  <>
                    {(cards?.em_apuracao ?? 0) > 0 && (
                      <DropdownMenuItem onSelect={() => pedirAcao("ACEITAR", null, "todos os endereços com o supervisor")}>
                        Aceitar todas as últimas contagens
                      </DropdownMenuItem>
                    )}
                    <DropdownMenuItem onSelect={() => setTrocarMesmoOperador(true)}>
                      {inv?.permite_mesmo_operador_recontagem ? "Exigir outro operador na recontagem" : "Deixar o mesmo operador recontar"}
                    </DropdownMenuItem>
                    <DropdownMenuSeparator />
                    <DropdownMenuItem onSelect={() => setAcaoStatus("ENCERRAR")} className="text-danger focus:text-danger">
                      {ROTULO_ACAO.ENCERRAR}
                    </DropdownMenuItem>
                    <DropdownMenuItem onSelect={() => setAcaoStatus("CANCELAR")} className="text-danger focus:text-danger">
                      {ROTULO_ACAO.CANCELAR}
                    </DropdownMenuItem>
                  </>
                )}
              </DropdownMenuContent>
            </DropdownMenu>
          </>
        }
      />

      <div className="grid grid-cols-2 gap-3 md:grid-cols-3 xl:grid-cols-5">
        <KpiCard label="Com diferença" value={fmtNumero(cards?.em_apuracao ?? 0)} loading={q.isLoading}
          tone={(cards?.em_apuracao ?? 0) > 0 ? "danger" : undefined}
          context={cards ? `${fmtNumero(cards.itens_divergentes)} item(ns) divergente(s)` : undefined}
          onClick={() => filtrarPor("EM_APURACAO")} />
        <KpiCard label="Para recontar" value={fmtNumero(cards?.aguardando_recontagem ?? 0)} loading={q.isLoading}
          tone={(cards?.aguardando_recontagem ?? 0) > 0 ? "warning" : undefined} onClick={() => filtrarPor("AGUARDANDO_RECONTAGEM")} />
        <KpiCard label="Em contagem agora" value={fmtNumero(cards?.abertos ?? 0)} loading={q.isLoading} onClick={() => filtrarPor("ABERTO")} />
        <KpiCard label="Concluídos" value={fmtNumero(cards?.concluidos ?? 0)} loading={q.isLoading} onClick={() => filtrarPor("CONCLUIDO")} />
        <KpiCard label="Saldo não contado" value={fmtNumero(cards?.enderecos_com_saldo_nao_contados ?? 0)} loading={q.isLoading}
          context="Endereços com estoque que ninguém abriu" />
      </div>

      {inv?.status === "FINALIZADO" && <InventarioErpSecao inventarioId={inventarioId} onNavigate={onNavigate} />}

      <div className="grid grid-cols-2 items-end gap-3 sm:flex sm:flex-wrap">
        <div className="flex flex-col gap-1">
          <Label className="text-body-sm font-medium">Situação</Label>
          <Select value={situacao || "TODAS"} onValueChange={(v) => setSituacao(v === "TODAS" ? "" : (v as SituacaoEndereco))}>
            <SelectTrigger className="h-9 w-full sm:w-56" aria-label="Situação"><SelectValue /></SelectTrigger>
            <SelectContent>
              <SelectItem value="TODAS">Todas</SelectItem>
              {(["EM_APURACAO", "AGUARDANDO_RECONTAGEM", "ABERTO", "CONCLUIDO"] as SituacaoEndereco[]).map((s) => (
                <SelectItem key={s} value={s}>{SITUACAO_ENDERECO[s].rotulo}</SelectItem>
              ))}
            </SelectContent>
          </Select>
        </div>
        <div className="flex flex-col gap-1">
          <Label htmlFor="apuracao-busca" className="text-body-sm font-medium">Endereço</Label>
          <Input id="apuracao-busca" value={busca} onChange={(e) => setBusca(e.target.value)} placeholder="R01-P01 ou código"
            className="h-9 w-full font-mono sm:w-56" />
        </div>
        <Button variant="ghost" size="sm" onClick={() => { setSituacao(""); setBusca(""); }} className="justify-self-start">Limpar</Button>
      </div>

      {/* Celular: cartões */}
      <div className="flex flex-col gap-3 md:hidden">
        {q.isLoading ? (
          Array.from({ length: 4 }, (_, i) => <Skeleton key={i} className="h-24 w-full rounded-lg" />)
        ) : enderecos.length === 0 ? (
          <div className="rounded-lg border border-border"><Vazio filtrado={!!situacao || !!buscaDeb} /></div>
        ) : (
          enderecos.map((e) => {
            const st = SITUACAO_ENDERECO[e.situacao];
            return (
              <div key={e.endereco_id} role="button" tabIndex={0} onClick={() => setAberto(e.endereco_id)}
                onKeyDown={(ev) => (ev.key === "Enter" || ev.key === " ") && setAberto(e.endereco_id)}
                className="rounded-lg border border-border bg-card p-4 transition-colors hover:bg-muted/50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring">
                <div className="flex items-start justify-between gap-2">
                  <div className="flex min-w-0 flex-col gap-1">
                    <span className="break-all font-mono text-body font-medium text-foreground">{rotuloEnderecoApuracao(e)}</span>
                    <StatusPill tone={st.tom} className="self-start">{st.rotulo}</StatusPill>
                  </div>
                  {acoesLinha(e)}
                </div>
                <p className="mt-2 truncate text-body-sm text-muted-foreground tabular-nums">
                  {contagemTexto(e)} contagem · {fmtNumero(e.itens)} item(ns)
                  {e.itens_divergentes > 0 && <span className="font-medium text-danger"> · {fmtNumero(e.itens_divergentes)} divergente(s)</span>}
                  {` · ${operadoresTexto(e)}`}
                </p>
              </div>
            );
          })
        )}
      </div>

      {/* Tablet e computador: tabela */}
      <div className="hidden overflow-x-auto rounded-lg border border-border md:block">
        <Table>
          <TableHeader className="sticky top-0 bg-card">
            <TableRow>
              <TableHead className="text-caption font-medium text-muted-foreground">Endereço</TableHead>
              <TableHead className="text-caption font-medium text-muted-foreground">Situação</TableHead>
              <TableHead className="text-caption font-medium text-muted-foreground">Contagem</TableHead>
              <TableHead className="text-caption font-medium text-muted-foreground">Operadores</TableHead>
              <TableHead className="text-right text-caption font-medium text-muted-foreground">Itens</TableHead>
              <TableHead className="text-right text-caption font-medium text-muted-foreground">Divergentes</TableHead>
              <TableHead className="text-caption font-medium text-muted-foreground">Último fechamento</TableHead>
              <TableHead className="text-right text-caption font-medium text-muted-foreground">Ações</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {q.isLoading ? (
              Array.from({ length: 6 }, (_, i) => (
                <TableRow key={i}><TableCell colSpan={8}><Skeleton className="h-5 w-full" /></TableCell></TableRow>
              ))
            ) : enderecos.length === 0 ? (
              <TableRow><TableCell colSpan={8}><Vazio filtrado={!!situacao || !!buscaDeb} /></TableCell></TableRow>
            ) : (
              enderecos.map((e) => {
                const st = SITUACAO_ENDERECO[e.situacao];
                return (
                  <TableRow key={e.endereco_id} className="cursor-pointer text-body-sm hover:bg-muted/50" onClick={() => setAberto(e.endereco_id)}>
                    <TableCell className="font-mono font-medium">{rotuloEnderecoApuracao(e)}</TableCell>
                    <TableCell><StatusPill tone={st.tom}>{st.rotulo}</StatusPill></TableCell>
                    <TableCell className="whitespace-nowrap tabular-nums">{contagemTexto(e)}</TableCell>
                    <TableCell className="max-w-[220px] truncate text-muted-foreground">{operadoresTexto(e)}</TableCell>
                    <TableCell className="text-right tabular-nums">{fmtNumero(e.itens)}</TableCell>
                    <TableCell className={cn("text-right tabular-nums", e.itens_divergentes > 0 ? "font-medium text-danger" : "text-muted-foreground")}>
                      {fmtNumero(e.itens_divergentes)}
                    </TableCell>
                    <TableCell className="whitespace-nowrap text-muted-foreground">{e.ultimo_fechamento ? formatDateTime(e.ultimo_fechamento) : "—"}</TableCell>
                    <TableCell className="text-right">{acoesLinha(e)}</TableCell>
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
            {fmtNumero((pagina - 1) * TAMANHO_PAGINA_APURACAO + 1)}–{fmtNumero(Math.min(pagina * TAMANHO_PAGINA_APURACAO, total))} de {fmtNumero(total)}
          </span>
          <div className="flex items-center gap-2">
            <Button variant="ghost" size="sm" disabled={pagina === 1} onClick={() => setPagina((p) => Math.max(1, p - 1))}>Anterior</Button>
            <span className="text-body-sm text-muted-foreground tabular-nums">{pagina} / {totalPaginas}</span>
            <Button variant="ghost" size="sm" disabled={pagina >= totalPaginas} onClick={() => setPagina((p) => p + 1)}>Próxima</Button>
          </div>
        </div>
      )}

      <ApuracaoEnderecoSheet
        inventarioId={inventarioId}
        enderecoId={aberto}
        podeAgir={supervisor && inventarioAberto}
        onClose={() => setAberto(null)}
        onAcao={(a, id, rotulo) => {
          const linha = enderecos.find((x) => x.endereco_id === id);
          if (a === "FECHAR" && linha?.aberto_por_mim) setFecharMinha({ enderecoId: id, rotulo, partes: linha.partes_abertas ?? 0 });
          else pedirAcao(a, [id], rotulo);
        }}
        onAlterou={recarregar}
      />

      <MotivoAcaoDialog
        open={!!acao}
        titulo={acao ? `${TEXTO_ACAO_ENDERECO[acao.acao].titulo} · ${acao.rotulo}` : ""}
        descricao={acao ? TEXTO_ACAO_ENDERECO[acao.acao].corpo : ""}
        botao={acao ? TEXTO_ACAO_ENDERECO[acao.acao].botao : ""}
        destrutiva={acao ? TEXTO_ACAO_ENDERECO[acao.acao].destrutiva : false}
        onClose={() => setAcao(null)}
        onConfirmar={async (motivo) => {
          if (!acao) return null;
          const r = await executarAcaoEndereco(inventarioId, acao.acao, motivo, acao.enderecoIds);
          if (!r.sucesso) return r.mensagem || "Não foi possível concluir a ação.";
          toast.success(r.mensagem || "Feito.");
          recarregar();
          return null;
        }}
      />

      <MotivoAcaoDialog
        open={confirmarEncerrar}
        titulo={`Encerrar a contagem do inventário nº ${numeroInventario}`}
        descricao="Ninguém mais abre endereço no coletor. Sem diferença nem endereço com saldo sem contar, o inventário é finalizado na hora; senão, vai para Em apuração para você conferir e finalizar."
        botao="Encerrar contagem"
        exigeMotivo={false}
        onClose={() => setConfirmarEncerrar(false)}
        onConfirmar={async (motivo) => {
          const r = await encerrarContagem(inventarioId, motivo);
          if (!r.sucesso) return r.mensagem || "Não foi possível encerrar a contagem.";
          toast.success(r.mensagem);
          recarregar();
          return null;
        }}
      >
        {cards && cards.abertos > 0 && (
          <p className="rounded-md border border-warning/25 bg-warning/10 px-3 py-2 text-body-sm text-foreground">
            {fmtNumero(cards.abertos)} endereço(s) ainda estão abertos no coletor. Feche ou descarte antes de encerrar.
          </p>
        )}
      </MotivoAcaoDialog>

      <MotivoAcaoDialog
        open={trocarMesmoOperador}
        titulo={inv?.permite_mesmo_operador_recontagem ? "Exigir outro operador na recontagem" : "Deixar o mesmo operador recontar"}
        descricao={inv?.permite_mesmo_operador_recontagem
          ? "A partir de agora, quem já contou um endereço não reconta esse endereço."
          : "A partir de agora, quem já contou um endereço também pode recontá-lo. Use quando a equipe é pequena."}
        botao="Salvar"
        onClose={() => setTrocarMesmoOperador(false)}
        onConfirmar={async (motivo) => {
          if (!inv) return null;
          const r = await alterarMesmoOperador(inventarioId, !inv.permite_mesmo_operador_recontagem, motivo);
          if (!r.sucesso) return r.mensagem || "Não foi possível salvar.";
          toast.success(r.mensagem);
          recarregar();
          return null;
        }}
      />

      <AbrirEnderecoSupervisorDialog
        open={abrirEndereco}
        inventarioId={inventarioId}
        onClose={() => setAbrirEndereco(false)}
        onAberto={(mensagem) => { toast.success(mensagem); recarregar(); }}
      />

      <FecharMinhaContagemDialog
        inventarioId={inventarioId}
        alvo={fecharMinha}
        onClose={() => setFecharMinha(null)}
        onConcluido={(mensagem) => { toast.success(mensagem); recarregar(); }}
      />

      <AcaoInventarioDialog
        inventario={acaoStatus ? { id: inventarioId, numero: numeroInventario } : null}
        acao={acaoStatus}
        onClose={() => setAcaoStatus(null)}
        onConcluido={recarregar}
        texto={acaoStatus === "RETOMAR" ? TEXTO_RETOMAR_APURACAO : undefined}
      />
    </div>
  );
}

function Vazio({ filtrado }: { filtrado: boolean }) {
  return filtrado ? (
    <EmptyState title="Nenhum endereço com esses filtros." description="Mude a situação ou a busca." />
  ) : (
    <EmptyState title="Nenhum endereço contado ainda." description="Os endereços aparecem aqui quando um operador abre um endereço no coletor ou quando você usa Abrir endereço." />
  );
}
