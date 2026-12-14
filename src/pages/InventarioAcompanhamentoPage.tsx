import { useEffect, useRef, useState } from "react";
import { keepPreviousData, useQuery, useQueryClient } from "@tanstack/react-query";
import { MoreHorizontal, RefreshCw } from "lucide-react";
import { toast } from "sonner";
import { usePermissions } from "@/contexts/PermissionsContext";
import { cn } from "@/lib/utils";
import type { AcaoStatusInventario } from "@/lib/inventarioOperacao";
import { BarraAcoesCelular, ESPACO_BARRA_CELULAR, EmptyState, PageHeader, StatusPill } from "@/components/ds";
import { useIsMobile } from "@/hooks/use-mobile";
import { Button } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";
import { Sheet, SheetContent, SheetHeader, SheetTitle } from "@/components/ui/sheet";
import { Tooltip, TooltipContent, TooltipTrigger } from "@/components/ui/tooltip";
import {
  DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuSeparator, DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { STATUS_INVENTARIO } from "@/modules/inventario/inventarioItens.service";
import { ROTULO_ACAO, podeExecutarAcao } from "@/modules/inventario/inventarioStatus.service";
import { AcaoInventarioDialog, TEXTO_RETOMAR_APURACAO } from "@/modules/inventario/components/AcaoInventarioDialog";
import { MotivoAcaoDialog } from "@/modules/inventario/components/MotivoAcaoDialog";
import { ApuracaoEnderecoSheet } from "@/modules/inventario/components/ApuracaoEnderecoSheet";
import { AbrirEnderecoSupervisorDialog } from "@/modules/inventario/components/AbrirEnderecoSupervisorDialog";
import { FecharMinhaContagemDialog, type ContagemPropria } from "@/modules/inventario/components/FecharMinhaContagemDialog";
import { InventarioErpSecao } from "@/modules/inventario/components/InventarioErpSecao";
import { inventarioErpKeys } from "@/modules/inventario/inventarioErp.service";
import { usePermissaoRetorno } from "@/pages/integracao/retornos/useRetornos";
import { textoEscopo } from "@/modules/inventario/inventarioEndereco.service";
import {
  TEXTO_ACAO_ENDERECO, alterarMesmoOperador, apuracaoKeys, encerrarContagem, executarAcaoEndereco,
  podeEncerrarContagem, podeSupervisionar, type AcaoEndereco, type SituacaoEndereco,
} from "@/modules/inventario/inventarioApuracao.service";
import {
  ROTULO_ACAO_PRINCIPAL, acaoPrincipal, acompanhamentoKeys, ehInventarioLivre, faseDoInventario, fetchAcompanhamento, fmtInt,
  motivoNaoFinaliza, type OrdemFila,
} from "@/modules/inventario/inventarioAcompanhamento.service";
import { useAcompanhamentoTempoReal } from "@/modules/inventario/useAcompanhamentoTempoReal";
import {
  AgoraNoColetor, ErpLinha, FilaDecisoes, ParaFinalizarBloco, ProgressoBloco, ResultadoBloco, ResumoContagem,
} from "@/modules/inventario/components/acompanhamento/BlocosAcompanhamento";
import { EnderecosLista } from "@/modules/inventario/components/acompanhamento/EnderecosLista";
import { DetalhesInventarioSheet } from "@/modules/inventario/components/acompanhamento/DetalhesInventarioSheet";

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

const horaSegundos = new Intl.DateTimeFormat("pt-BR", { hour: "2-digit", minute: "2-digit", second: "2-digit", timeZone: "America/Fortaleza" });

/**
 * Acompanhamento do inventário contado por endereço (plano UI/UX de 07/12/2026). É a única tela
 * desses inventários desde 08/12/2026: a apuração antiga saiu e o endereço /apuracao abre esta.
 * Responde, nesta ordem: quanto falta, o que precisa de você e o que está acontecendo agora.
 * Uma ação principal por fase. Tudo vem de rpc_inventario_acompanhamento e rpc_inventario_apuracao.
 */
export function InventarioAcompanhamentoPage({ onNavigate, inventarioId, numeroInventario }: Props) {
  const { can } = usePermissions();
  const qc = useQueryClient();
  const isMobile = useIsMobile();
  const { podeEditar: podeEnviarErp } = usePermissaoRetorno();
  const [ordem, setOrdem] = useState<OrdemFila>("VALOR");
  const [situacao, setSituacao] = useState<SituacaoEndereco | "">("");
  const [aberto, setAberto] = useState<string | null>(null);
  const [acao, setAcao] = useState<AcaoPendente | null>(null);
  const [acaoStatus, setAcaoStatus] = useState<AcaoStatusInventario | null>(null);
  const [confirmarEncerrar, setConfirmarEncerrar] = useState(false);
  const [trocarMesmoOperador, setTrocarMesmoOperador] = useState(false);
  const [abrirEndereco, setAbrirEndereco] = useState(false);
  const [fecharMinha, setFecharMinha] = useState<ContagemPropria | null>(null);
  const [detalhes, setDetalhes] = useState(false);
  const [verErp, setVerErp] = useState(false);
  const listaRef = useRef<HTMLDivElement>(null);

  const q = useQuery({
    queryKey: acompanhamentoKeys.detalhe(inventarioId, ordem),
    queryFn: () => fetchAcompanhamento(inventarioId, ordem),
    staleTime: 0,
    refetchOnMount: "always",
    placeholderData: keepPreviousData,
    refetchInterval: (query) => {
      const f = faseDoInventario(query.state.data?.estado);
      return f === "CONTAGEM" ? 10_000 : f === "APURACAO" ? 30_000 : false;
    },
  });
  const d = q.data;
  const fase = faseDoInventario(d?.estado);
  const intervalo = fase === "CONTAGEM" ? 10_000 : fase === "APURACAO" ? 30_000 : false;
  const aoVivo = useAcompanhamentoTempoReal(inventarioId, fase === "CONTAGEM");

  useEffect(() => {
    const e = q.error as (Error & { codigo?: string }) | null;
    if (e?.codigo === "CONTAGEM_LIVRE") onNavigate(`/atividades/inventario/${inventarioId}/itens?numero=${numeroInventario}`);
    else if (e && !q.data) toast.error(e.message);
  }, [q.error, q.data, inventarioId, numeroInventario, onNavigate]);

  const supervisor = podeSupervisionar(can);
  const inventarioAberto = !!d?.estado.aberto;
  const numero = d?.inventario.numero ?? numeroInventario;
  const statusInv = d ? STATUS_INVENTARIO[d.inventario.status] ?? { rotulo: d.inventario.status, tom: "neutral" as const } : null;
  const principal = acaoPrincipal(d, {
    encerrar: podeEncerrarContagem(can),
    finalizar: podeExecutarAcao(can, "FINALIZAR"),
    erp: podeEnviarErp,
  });
  const bloqueioFinalizar = principal === "FINALIZAR" ? motivoNaoFinaliza(d?.para_finalizar) : null;

  const recarregar = () => {
    void qc.invalidateQueries({ queryKey: acompanhamentoKeys.todos });
    void qc.invalidateQueries({ queryKey: apuracaoKeys.todos });
    void qc.invalidateQueries({ queryKey: inventarioErpKeys.detalhe(inventarioId) });
    void qc.invalidateQueries({ queryKey: ["inventarios-list"] });
  };

  const pedirAcao = (a: AcaoEndereco, enderecoIds: string[] | null, rotulo: string) => setAcao({ acao: a, enderecoIds, rotulo });

  const executarPrincipal = () => {
    if (principal === "ENCERRAR") setConfirmarEncerrar(true);
    else if (principal === "FINALIZAR") setAcaoStatus("FINALIZAR");
    else if (principal === "ENVIAR_ERP") setVerErp(true);
  };

  const filtrarLista = (s: string) => {
    setSituacao((atual) => (atual === s ? "" : (s as SituacaoEndereco)));
    listaRef.current?.scrollIntoView({ behavior: "smooth", block: "start" });
  };

  const botaoPrincipal = (classe?: string) => {
    if (!principal) return null;
    const botao = (
      <Button className={classe} disabled={!!bloqueioFinalizar} onClick={executarPrincipal}>
        {ROTULO_ACAO_PRINCIPAL[principal]}
      </Button>
    );
    if (!bloqueioFinalizar) return botao;
    return (
      <Tooltip>
        <TooltipTrigger asChild><span tabIndex={0} className={classe}>{botao}</span></TooltipTrigger>
        <TooltipContent>{bloqueioFinalizar}</TooltipContent>
      </Tooltip>
    );
  };

  const atualizadoEm = q.dataUpdatedAt ? horaSegundos.format(new Date(q.dataUpdatedAt)) : null;
  const semConexao = q.isError && !!d;
  const indicador = (
    <Tooltip>
      <TooltipTrigger asChild>
        <Button variant="ghost" size="sm" onClick={() => { void q.refetch(); recarregar(); }} aria-label="Atualizar"
          className={cn("gap-2 tabular-nums", semConexao ? "text-warning" : "text-muted-foreground")}>
          {semConexao ? (
            <>Sem conexão · última atualização {atualizadoEm}</>
          ) : fase === "CONTAGEM" ? (
            <>
              <span className={cn("h-2 w-2 rounded-full", aoVivo ? "animate-pulse bg-success" : "bg-neutral")} aria-hidden />
              Ao vivo · {atualizadoEm ?? "—"}
            </>
          ) : (
            <><RefreshCw className="h-4 w-4" aria-hidden />Atualizado às {atualizadoEm ?? "—"}</>
          )}
        </Button>
      </TooltipTrigger>
      <TooltipContent>Atualizar agora</TooltipContent>
    </Tooltip>
  );

  const livre = ehInventarioLivre(d);
  const escopo = d ? (livre ? "Inventário livre · só os itens lidos" : textoEscopo(d.inventario.escopo)) : "";
  const descricao = d ? (
    <span className="inline-flex flex-wrap items-center gap-x-1">
      {[escopo, d.inventario.armazem].filter(Boolean).join(" · ")}
      <span aria-hidden>·</span>
      <Button variant="link" size="sm" className="h-auto p-0 text-body-sm" onClick={() => setDetalhes(true)}>Detalhes do inventário</Button>
    </span>
  ) : undefined;

  const menuMais = (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        {isMobile ? (
          <Button variant="outline" className="h-11" aria-label="Mais ações do inventário">
            <MoreHorizontal aria-hidden />
            Mais ações
          </Button>
        ) : (
          <Button size="icon" variant="ghost" aria-label="Mais ações do inventário">
            <MoreHorizontal className="h-4 w-4" aria-hidden />
          </Button>
        )}
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end" className="w-64">
        <DropdownMenuItem className="max-md:min-h-11" onSelect={() => setDetalhes(true)}>Detalhes do inventário</DropdownMenuItem>
        <DropdownMenuItem className="max-md:min-h-11" onSelect={() => onNavigate(`/atividades/inventario/${inventarioId}/itens?numero=${numero}`)}>Ver itens</DropdownMenuItem>
        <DropdownMenuItem className="max-md:min-h-11" onSelect={() => onNavigate("/atividades/inventario")}>Voltar à lista</DropdownMenuItem>
        {fase === "APURACAO" && podeExecutarAcao(can, "RETOMAR") && (
          <DropdownMenuItem className="max-md:min-h-11" onSelect={() => setAcaoStatus("RETOMAR")}>Retomar contagem</DropdownMenuItem>
        )}
        {supervisor && inventarioAberto && (d?.progresso.com_diferenca ?? 0) > 0 && (
          <>
            <DropdownMenuSeparator />
            <DropdownMenuItem className="max-md:min-h-11" onSelect={() => pedirAcao("ACEITAR", null, "todos os endereços com diferença")}>
              Aceitar todas as diferenças
            </DropdownMenuItem>
            {d?.inventario.modalidade_apuracao === "SALDO" && (
              <DropdownMenuItem className="max-md:min-h-11" onSelect={() => pedirAcao("RECONTAR", null, "todos os endereços com diferença")}>
                Recontar todas as diferenças
              </DropdownMenuItem>
            )}
          </>
        )}
        {supervisor && inventarioAberto && (
          <>
            <DropdownMenuSeparator />
            <DropdownMenuItem onSelect={() => setAcaoStatus("ENCERRAR")} className="text-danger focus:text-danger max-md:min-h-11">
              {ROTULO_ACAO.ENCERRAR}
            </DropdownMenuItem>
            <DropdownMenuItem onSelect={() => setAcaoStatus("CANCELAR")} className="text-danger focus:text-danger max-md:min-h-11">
              {ROTULO_ACAO.CANCELAR}
            </DropdownMenuItem>
          </>
        )}
      </DropdownMenuContent>
    </DropdownMenu>
  );

  return (
    <div className={cn("space-y-6 max-md:space-y-4", principal && ESPACO_BARRA_CELULAR)}>
      <PageHeader
        title={`Inventário nº ${numero}`}
        meta={statusInv ? <StatusPill tone={statusInv.tom}>{statusInv.rotulo}</StatusPill> : undefined}
        description={descricao}
        actions={!isMobile && (
          <>
            {d && indicador}
            {menuMais}
            {botaoPrincipal()}
          </>
        )}
      />

      {/* Celular: atualização à esquerda e "Mais ações" na mesma linha; a ação principal fica na barra da base */}
      {isMobile && (
        <div className="flex items-center justify-between gap-2">
          {d ? indicador : <span />}
          {menuMais}
        </div>
      )}

      {q.isLoading && !d ? (
        <div className="space-y-6">
          <Skeleton className="h-28 w-full rounded-lg" />
          <div className="grid gap-6 lg:grid-cols-5">
            <Skeleton className="h-64 w-full rounded-lg lg:col-span-3" />
            <Skeleton className="h-64 w-full rounded-lg lg:col-span-2" />
          </div>
        </div>
      ) : !d ? (
        <div className="rounded-lg border border-border">
          <EmptyState title="Não foi possível carregar o inventário." description="Confira a conexão e use Atualizar."
            action={<Button variant="outline" size="sm" onClick={() => void q.refetch()}>Atualizar</Button>} />
        </div>
      ) : (
        <>
          {fase === "CONTAGEM" && <ProgressoBloco progresso={d.progresso} onFiltrar={filtrarLista} livre={livre} />}
          {fase === "APURACAO" && <ResumoContagem d={d} />}
          {fase === "FINALIZADO" && d.resultado && <ResultadoBloco r={d.resultado} />}
          {fase === "FINALIZADO" && d.erp?.elegivel && <ErpLinha erp={d.erp} onVer={() => setVerErp(true)} />}

          {(fase === "CONTAGEM" || fase === "APURACAO") && (
            <div className="grid grid-cols-1 items-start gap-6 lg:grid-cols-5">
              <div className="min-w-0 lg:col-span-3">
                <FilaDecisoes
                  fila={d.fila}
                  podeAgir={supervisor && inventarioAberto}
                  ordem={ordem}
                  onOrdem={setOrdem}
                  onDecidir={(a, ids, rotulo) => pedirAcao(a, ids, rotulo)}
                  onAbrir={setAberto}
                  onVerTodas={() => filtrarLista("EM_APURACAO")}
                />
              </div>
              <div className="min-w-0 lg:col-span-2">
                {fase === "CONTAGEM" ? (
                  <AgoraNoColetor
                    coletor={d.coletor}
                    agora={d.gerado_em}
                    podeAgir={supervisor}
                    podeAbrir={supervisor && d.estado.recebendo_contagem}
                    onAbrirEndereco={() => setAbrirEndereco(true)}
                    onAbrir={setAberto}
                    onFecharMeu={(c) => setFecharMinha({ enderecoId: c.endereco_id, rotulo: c.rotulo, partes: c.leituras })}
                    onAcao={(a, c) => pedirAcao(a, [c.endereco_id], c.rotulo)}
                  />
                ) : (
                  <ParaFinalizarBloco p={d.para_finalizar} />
                )}
              </div>
            </div>
          )}

          <div ref={listaRef} className="scroll-mt-4">
            <EnderecosLista
              inventarioId={inventarioId}
              progresso={d.progresso}
              situacao={situacao}
              onSituacao={setSituacao}
              intervalo={intervalo}
              onAbrir={setAberto}
              livre={livre}
            />
          </div>
        </>
      )}

      {/* Celular: a ação principal fica no rodapé, ao alcance do polegar */}
      {principal && (
        <BarraAcoesCelular aberta aria-label="Ação principal do inventário" contexto={bloqueioFinalizar}>
          <Button className="h-11 flex-1" disabled={!!bloqueioFinalizar} onClick={executarPrincipal}>
            {ROTULO_ACAO_PRINCIPAL[principal]}
          </Button>
        </BarraAcoesCelular>
      )}

      <ApuracaoEnderecoSheet
        inventarioId={inventarioId}
        enderecoId={aberto}
        podeAgir={supervisor && inventarioAberto}
        onClose={() => setAberto(null)}
        onAcao={(a, id, rotulo) => {
          const meu = d?.coletor.find((c) => c.endereco_id === id && c.aberto_por_mim);
          if (a === "FECHAR" && meu) setFecharMinha({ enderecoId: id, rotulo, partes: meu.leituras });
          else pedirAcao(a, [id], rotulo);
        }}
        onAlterou={recarregar}
      />

      <DetalhesInventarioSheet
        aberto={detalhes}
        inv={d?.inventario}
        podeMudarRecontagem={supervisor && inventarioAberto}
        onMudarRecontagem={() => setTrocarMesmoOperador(true)}
        onClose={() => setDetalhes(false)}
      />

      <Sheet open={verErp} onOpenChange={setVerErp}>
        <SheetContent side="right" className="w-full overflow-y-auto sm:max-w-4xl">
          <SheetHeader className="text-left">
            <SheetTitle className="text-heading-sm">Envio ao ERP · inventário nº {numero}</SheetTitle>
          </SheetHeader>
          <div className="mt-4">
            {verErp && <InventarioErpSecao inventarioId={inventarioId} onNavigate={onNavigate} />}
          </div>
        </SheetContent>
      </Sheet>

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
          if (!r.sucesso) {
            recarregar();
            return r.mensagem || "Não foi possível concluir a ação.";
          }
          toast.success(r.mensagem || "Feito.");
          recarregar();
          return null;
        }}
      />

      <MotivoAcaoDialog
        open={confirmarEncerrar}
        titulo={`Encerrar a contagem do inventário nº ${numero}`}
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
        {d && d.coletor.length > 0 && (
          <p className="rounded-md border border-warning/25 bg-warning/10 px-3 py-2 text-body-sm text-foreground">
            {fmtInt(d.coletor.length)} endereço(s) ainda estão abertos no coletor. Feche ou descarte antes de encerrar.
          </p>
        )}
      </MotivoAcaoDialog>

      <MotivoAcaoDialog
        open={trocarMesmoOperador}
        titulo={d?.inventario.permite_mesmo_operador_recontagem ? "Exigir outro operador na recontagem" : "Deixar o mesmo operador recontar"}
        descricao={d?.inventario.permite_mesmo_operador_recontagem
          ? "A partir de agora, quem já contou um endereço não reconta esse endereço."
          : "A partir de agora, quem já contou um endereço também pode recontá-lo. Use quando a equipe é pequena."}
        botao="Salvar"
        onClose={() => setTrocarMesmoOperador(false)}
        onConfirmar={async (motivo) => {
          if (!d) return null;
          const r = await alterarMesmoOperador(inventarioId, !d.inventario.permite_mesmo_operador_recontagem, motivo);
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
        inventario={acaoStatus ? { id: inventarioId, numero } : null}
        acao={acaoStatus}
        onClose={() => setAcaoStatus(null)}
        onConcluido={recarregar}
        texto={acaoStatus === "RETOMAR" ? TEXTO_RETOMAR_APURACAO : undefined}
      />
    </div>
  );
}

