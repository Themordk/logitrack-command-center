/**
 * Coletor › Movimentos › Tarefas de movimentação.
 * Lista as tarefas geradas pelo gestor (consolidação, realocação) e executa uma por vez:
 * ler a HU na origem (coletar) → ler o destino (entregar). Se o destino deixou de servir, o banco devolve
 * alternativas. Assumir, sair, coletar e entregar são do banco (rpc_coletor_mov_tarefa_*). Só com conexão.
 */
import { useEffect, useRef, useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { ColetorLayout } from "@/components/coletor/ColetorLayout";
import { ScanField } from "@/components/coletor/ScanField";
import { ActionButton } from "@/components/coletor/ActionButton";
import { StickyFooter } from "@/components/coletor/StickyFooter";
import { StatusOverlay, type OverlayType } from "@/components/coletor/StatusOverlay";
import { EtapaIndicador } from "@/components/coletor/EtapaIndicador";
import { ConfirmacaoSheet } from "@/components/coletor/ConfirmacaoSheet";
import { RefreshListButton } from "@/components/coletor/RefreshListButton";
import { AvisoColetor, RecusaAviso, type RecusaColetor } from "@/components/coletor/AvisoColetor";
import { EmptyState, StatusPill } from "@/components/ds";
import { Skeleton } from "@/components/ui/skeleton";
import { useTenant } from "@/contexts/TenantContext";
import { useFeedback } from "@/hooks/useFeedback";
import { parseError } from "@/lib/errorMapper";
import { cn } from "@/lib/utils";
import {
  MovRpcError, movimentacaoKeys, movimentacaoService, novoIdOperacao, type PulmaoSugerido, type TarefaColetor,
} from "@/lib/movimentacaoService";
import { ACAO_ORDEM, MOTIVOS_MOV, PRIORIDADE_MOV, ROTA_MOV_MENU, n } from "@/lib/movimentacaoExibicao";

interface Props { onNavigate: (path: string) => void; }

type Pedido = { tipo: "motivo"; mensagem: string } | { tipo: "confirmar"; mensagem: string } | null;

function CartaoTarefa({ t, onAbrir, ocupado }: { t: TarefaColetor; onAbrir: () => void; ocupado: boolean }) {
  const prio = PRIORIDADE_MOV[t.prioridade];
  const deOutro = !t.minha && !!t.com;
  return (
    <button type="button" onClick={onAbrir} disabled={ocupado || deOutro}
      className={cn("flex flex-col gap-1 rounded-lg border bg-card p-4 text-left transition-colors active:bg-muted disabled:opacity-60",
        t.minha ? "border-primary" : "border-border")}>
      <span className="flex flex-wrap items-center gap-2">
        <span className="text-heading-sm text-foreground">{ACAO_ORDEM[t.acao]}</span>
        {t.minha && <StatusPill tone="info">{t.etapa === "EM_MOVIMENTO" ? "HU com você" : "Com você"}</StatusPill>}
        {deOutro && <StatusPill tone="neutral">Com {t.com}</StatusPill>}
        {prio && t.prioridade !== "NORMAL" && <StatusPill tone={prio.tom}>{prio.rotulo}</StatusPill>}
      </span>
      <span className="text-body text-foreground">
        <span className="font-mono">{t.hu_origem}</span> · <span className="font-mono">{t.origem}</span> → <span className="font-mono">{t.hu_destino ?? t.destino}</span>
      </span>
      {t.sku && <span className="truncate text-body text-muted-foreground tabular-nums"><span className="font-mono">{t.sku}</span> · {t.produto} · {n(t.quantidade)} un.</span>}
    </button>
  );
}

export function TarefasMovimentacaoPage({ onNavigate }: Props) {
  const queryClient = useQueryClient();
  const feedback = useFeedback();
  const { armazemId: armazemCtx } = useTenant();
  const armazemId = armazemCtx || localStorage.getItem("core_armazem_id") || "";
  const online = typeof navigator === "undefined" || navigator.onLine;

  const [aberta, setAberta] = useState<TarefaColetor | null>(null);
  const [alternativas, setAlternativas] = useState<PulmaoSugerido[] | null>(null);
  const [instrucao, setInstrucao] = useState<string | null>(null);
  const [recusa, setRecusa] = useState<RecusaColetor | null>(null);
  const [pedido, setPedido] = useState<Pedido>(null);
  const [motivo, setMotivo] = useState<string | null>(null);
  const [ultimoLido, setUltimoLido] = useState("");
  const [ocupado, setOcupado] = useState(false);
  const [feito, setFeito] = useState<string | null>(null);
  const [confirmarSair, setConfirmarSair] = useState(false);
  const [overlay, setOverlay] = useState<OverlayType>(null);
  const [overlayMsg, setOverlayMsg] = useState("");
  const idOperacao = useRef(novoIdOperacao());
  const ultimoDestino = useRef<string>("");

  const lista = useQuery({
    queryKey: movimentacaoKeys.tarefasColetor(armazemId),
    queryFn: () => movimentacaoService.listarTarefas(armazemId),
    enabled: !!armazemId && online,
    refetchInterval: aberta ? false : 30_000,
  });

  // Volta para a tarefa que já está com o operador (ex.: o coletor reiniciou com a HU em mãos).
  useEffect(() => {
    if (aberta || feito || !lista.data) return;
    const minha = lista.data.find((t) => t.minha && t.etapa === "EM_MOVIMENTO");
    if (minha) setAberta(minha);
  }, [lista.data, aberta, feito]);

  const recarregar = async () => { await queryClient.invalidateQueries({ queryKey: movimentacaoKeys.tarefasColetor(armazemId) }); };

  const recusar = (e: unknown, ctx: string) => {
    feedback.error();
    const p = parseError(e, ctx);
    setRecusa({ titulo: p.title, detalhe: p.details, instrucao: p.instruction });
  };

  const fecharTarefa = () => {
    setAberta(null); setAlternativas(null); setInstrucao(null); setRecusa(null); setPedido(null); setMotivo(null); setFeito(null);
    idOperacao.current = novoIdOperacao();
    void recarregar();
  };

  const abrir = async (t: TarefaColetor) => {
    setRecusa(null);
    if (t.minha) { setAberta(t); return; }
    setOcupado(true);
    try {
      await movimentacaoService.assumirTarefa(t.tarefa_id);
      feedback.success();
      setAberta({ ...t, minha: true });
    } catch (e) {
      recusar(e, "mov-tarefa-assumir");
      void recarregar();
    } finally {
      setOcupado(false);
    }
  };

  const coletar = async (codigo: string) => {
    if (!aberta || !codigo.trim() || ocupado) return;
    setUltimoLido(codigo);
    setRecusa(null);
    setOcupado(true);
    try {
      const r = await movimentacaoService.coletarTarefa(aberta.tarefa_id, codigo);
      feedback.success();
      setInstrucao(r.mensagem);
      setAlternativas(r.codigo === "DESTINO_MUDOU" ? r.alternativas ?? [] : null);
      setAberta({ ...aberta, etapa: "EM_MOVIMENTO", destino: r.destino || aberta.destino });
      setUltimoLido("");
    } catch (e) {
      recusar(e, "mov-tarefa-coletar");
    } finally {
      setOcupado(false);
    }
  };

  const entregar = async (codigo: string, extra: { motivo?: string | null; confirmar?: boolean } = {}) => {
    if (!aberta || !codigo.trim() || ocupado) return;
    ultimoDestino.current = codigo;
    setUltimoLido(codigo);
    setRecusa(null);
    setOcupado(true);
    try {
      const r = await movimentacaoService.entregarTarefa({
        tarefaId: aberta.tarefa_id, codigoDestino: codigo, motivo: extra.motivo ?? motivo, confirmarExcesso: extra.confirmar, idOperacao: idOperacao.current,
      });
      feedback.success();
      setOverlay("success");
      setOverlayMsg(aberta.acao === "JUNTAR" ? "HUs juntadas" : "HU entregue");
      setPedido(null);
      setFeito(r.mensagem || "Tarefa concluída.");
      idOperacao.current = novoIdOperacao();
      void queryClient.invalidateQueries({ queryKey: movimentacaoKeys.todas });
    } catch (e) {
      if (e instanceof MovRpcError && e.codigo === "MOTIVO_OBRIGATORIO") { feedback.error(); setPedido({ tipo: "motivo", mensagem: e.mensagem }); }
      else if (e instanceof MovRpcError && e.podeConfirmar) { feedback.error(); setPedido({ tipo: "confirmar", mensagem: e.mensagem }); }
      else recusar(e, "mov-tarefa-entregar");
    } finally {
      setOcupado(false);
    }
  };

  const sair = async () => {
    if (!aberta) return;
    setOcupado(true);
    try {
      await movimentacaoService.sairTarefa(aberta.tarefa_id);
      setConfirmarSair(false);
      fecharTarefa();
    } catch (e) {
      setConfirmarSair(false);
      recusar(e, "mov-tarefa-sair");
    } finally {
      setOcupado(false);
    }
  };

  const proxima = lista.data?.find((t) => t.tarefa_id !== aberta?.tarefa_id && (t.minha || !t.com));

  // ───── Lista ─────
  if (!aberta) {
    const itens = lista.data ?? [];
    return (
      <ColetorLayout title="Tarefas de movimentação" onNavigate={onNavigate} showBack backPath={ROTA_MOV_MENU}>
        {!online && <p role="status" className="rounded-lg border border-warning/40 bg-warning/10 p-3 text-body text-foreground">As tarefas precisam de conexão. Aguarde o sinal voltar.</p>}
        <div className="flex items-center justify-between gap-2">
          <span className="text-body text-muted-foreground tabular-nums">{lista.data ? (itens.length === 1 ? "1 tarefa" : `${itens.length} tarefas`) : ""}</span>
          <RefreshListButton onRefresh={recarregar} />
        </div>
        {recusa && <RecusaAviso recusa={recusa} titulo="Não abriu" />}
        {lista.isLoading ? (
          <div className="flex flex-col gap-3" aria-busy="true">{[0, 1, 2].map((i) => <Skeleton key={i} className="h-24 w-full rounded-lg" />)}</div>
        ) : lista.error ? (
          <AvisoColetor tom="danger" titulo="Lista indisponível">
            <p className="text-body text-foreground">{parseError(lista.error, "mov-tarefas").title}</p>
            <ActionButton variant="secondary" onClick={() => void lista.refetch()}>Tentar de novo</ActionButton>
          </AvisoColetor>
        ) : itens.length === 0 ? (
          <EmptyState title="Nenhuma tarefa de movimentação" description="As tarefas aparecem quando o gestor gera uma consolidação ou realocação no painel Movimentação de pulmão." />
        ) : (
          <div className="flex flex-col gap-3">
            {itens.map((t) => <CartaoTarefa key={t.tarefa_id} t={t} ocupado={ocupado} onAbrir={() => void abrir(t)} />)}
          </div>
        )}
      </ColetorLayout>
    );
  }

  const juntar = aberta.acao === "JUNTAR";
  const etapa: 1 | 2 | 3 = feito ? 3 : aberta.etapa === "EM_MOVIMENTO" ? 2 : 1;

  return (
    <ColetorLayout title={feito ? "Tarefa concluída" : ACAO_ORDEM[aberta.acao]} onNavigate={onNavigate} showBack={!feito}
      onBack={() => setConfirmarSair(true)}>
      <StatusOverlay type={overlay} message={overlayMsg} onDone={() => setOverlay(null)} />
      <EtapaIndicador etapa={etapa} />

      {feito ? (
        <div className="flex flex-1 flex-col gap-4">
          <section className="flex flex-col gap-2 rounded-lg border border-border bg-card p-4">
            <span className="self-start"><StatusPill tone="success">Concluída</StatusPill></span>
            <p className="text-body text-foreground">{feito}</p>
          </section>
          <div className="mt-auto flex flex-col gap-2 pb-2">
            <ActionButton variant={proxima ? "secondary" : "primary"} onClick={fecharTarefa}>Voltar à lista</ActionButton>
            {proxima && <ActionButton onClick={() => { const p = proxima; fecharTarefa(); void abrir(p); }}>Próxima tarefa</ActionButton>}
          </div>
        </div>
      ) : aberta.etapa !== "EM_MOVIMENTO" ? (
        <div className="flex flex-1 flex-col gap-3">
          <section className="flex flex-col gap-1 rounded-lg border border-primary bg-card p-4" aria-label="Origem">
            <span className="text-body text-muted-foreground">Vá até</span>
            <span className="font-mono text-heading text-foreground">{aberta.origem}</span>
            <span className="text-body text-foreground">Pegue <span className="font-mono">{aberta.hu_origem}</span></span>
            {aberta.sku && <span className="text-body text-muted-foreground tabular-nums"><span className="font-mono">{aberta.sku}</span> · {aberta.produto} · {n(aberta.quantidade)} un.</span>}
          </section>
          <section className="flex flex-col gap-1 rounded-lg border border-border bg-card p-4" aria-label="Destino">
            <span className="text-body text-muted-foreground">{juntar ? "Vai juntar com a HU" : "Depois leve para"}</span>
            <span className="font-mono text-heading-sm text-foreground">{juntar ? `${aberta.hu_destino} · ${aberta.destino}` : aberta.destino}</span>
          </section>
          {recusa && <RecusaAviso recusa={recusa} titulo="Leitura recusada" />}
          <StickyFooter>
            <ScanField label={`Leia a etiqueta ${aberta.hu_origem}`} lastScanned={ultimoLido} onScan={(c) => void coletar(c)} disabled={!online || ocupado} />
          </StickyFooter>
        </div>
      ) : (
        <div className="flex flex-1 flex-col gap-3">
          <section className="flex flex-col gap-1 rounded-lg border border-border bg-card p-4" aria-label="HU">
            <span className="text-body text-muted-foreground">HU com você</span>
            <span className="font-mono text-heading-sm text-foreground">{aberta.hu_origem}</span>
          </section>
          {alternativas ? (
            <AvisoColetor tom="warning" titulo="Destino mudou">
              {instrucao && <p className="text-body text-foreground">{instrucao}</p>}
              {alternativas.length > 0 ? alternativas.map((a) => (
                <span key={a.endereco_id} className="font-mono text-heading-sm text-foreground">{a.endereco}</span>
              )) : <p className="text-body text-foreground">Leia um pulmão livre: o sistema confere antes de gravar.</p>}
            </AvisoColetor>
          ) : (
            <section className="flex flex-col gap-1 rounded-lg border border-primary bg-card p-4" aria-label="Destino">
              <span className="text-body text-muted-foreground">{juntar ? "Junte com a HU" : "Leve para"}</span>
              <span className="font-mono text-heading text-foreground">{juntar ? aberta.hu_destino : aberta.destino}</span>
              {juntar && <span className="text-body text-muted-foreground">em <span className="font-mono">{aberta.destino}</span></span>}
            </section>
          )}
          {recusa && <RecusaAviso recusa={recusa} />}
          <StickyFooter>
            <ScanField label={juntar ? `Leia a etiqueta ${aberta.hu_destino}` : "Leia o pulmão de destino"} lastScanned={ultimoLido}
              onScan={(c) => void entregar(c)} disabled={!online || ocupado} />
          </StickyFooter>
        </div>
      )}

      <ConfirmacaoSheet open={confirmarSair} titulo={aberta.etapa === "EM_MOVIMENTO" ? "A HU está com você" : "Sair da tarefa?"}
        confirmar={aberta.etapa === "EM_MOVIMENTO" ? "Continuar a entrega" : "Sair e liberar"} voltar={aberta.etapa === "EM_MOVIMENTO" ? "Fechar" : "Continuar"}
        carregando={ocupado}
        onConfirmar={() => (aberta.etapa === "EM_MOVIMENTO" ? setConfirmarSair(false) : void sair())}
        onFechar={() => setConfirmarSair(false)}>
        <p className="text-body text-foreground">
          {aberta.etapa === "EM_MOVIMENTO"
            ? "Entregue a HU no destino antes de sair. Se não for possível, peça ao gestor para devolver a HU à origem pelo painel."
            : "A tarefa volta para a fila e outro operador pode pegar."}
        </p>
      </ConfirmacaoSheet>

      <ConfirmacaoSheet open={pedido?.tipo === "confirmar"} titulo="Passa do pallet padrão" confirmar="Cabe, confirmar" voltar="Voltar" carregando={ocupado}
        onConfirmar={() => void entregar(ultimoDestino.current, { confirmar: true })} onFechar={() => setPedido(null)}>
        <p className="text-body text-foreground">{pedido?.mensagem}</p>
      </ConfirmacaoSheet>

      {pedido?.tipo === "motivo" && (
        <ConfirmacaoSheet open titulo="Informe o motivo" confirmar="Gravar com este motivo" carregando={ocupado}
          onConfirmar={() => motivo && void entregar(ultimoDestino.current, { motivo })} onFechar={() => setPedido(null)}>
          <p className="text-body text-muted-foreground">{pedido.mensagem}</p>
          <div className="flex flex-col gap-2" role="radiogroup" aria-label="Motivo">
            {MOTIVOS_MOV.map((m) => (
              <button key={m} type="button" role="radio" aria-checked={motivo === m} onClick={() => setMotivo(m)}
                className={cn("min-h-12 rounded-md border px-3 text-left text-body font-medium transition-colors",
                  motivo === m ? "border-primary bg-primary/10 text-primary" : "border-border bg-card text-foreground")}>
                {m}
              </button>
            ))}
          </div>
        </ConfirmacaoSheet>
      )}
    </ColetorLayout>
  );
}
