import { useEffect, useRef, useState } from "react";
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogDescription, DialogFooter } from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";
import { PAINEL_CELULAR, StatusPill, type Tone } from "@/components/ds";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { Checkbox } from "@/components/ui/checkbox";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { AlertOctagon, AlertTriangle, ArrowRightLeft, Loader2 } from "lucide-react";
import { toast } from "sonner";
import { useTenant } from "@/contexts/TenantContext";
import { parseError } from "@/lib/errorMapper";
import { cn } from "@/lib/utils";
import {
  rpc, listarMotivosRemocao,
  type AnaliseRemocao, type ResultadoRemocao,
} from "./remocaoDocumento";

interface Props {
  open: boolean;
  onClose: () => void;
  onSuccess: (resultado: ResultadoRemocao | null) => void;
  tipo: "entrada" | "saida";
  movimentoId: string;
  empresaId: string;
  documento: { id: string; numero: string; parceiro?: string };
}

const ROTULO_TAREFA: Record<string, string> = {
  REDUZIR: "Reduzir quantidade",
  CANCELAR: "Cancelar",
  MANTER: "Manter",
  ESTORNAR_CONFERENCIA: "Estornar conferência",
  CRIAR_RECONFERENCIA: "Nova tarefa de conferência",
  ESTORNAR_SEPARACAO: "Estornar separação",
  CRIAR_SEP_ENDERECO_CANCELAMENTO: "Reconfirmar no endereço de cancelamento",
  CRIAR_SEP_RESTANTE: "Nova separação do restante",
};
const ROTULO_ITEM: Record<string, string> = {
  REDUZIR: "Reduzir",
  CANCELAR: "Cancelar",
  ESTORNAR_CONFERENCIA: "Estornar conferência",
  AJUSTAR_AUTOCONFERIDO: "Ajustar autoconferido",
  LIMPAR_SEPARACAO: "Estornar separação",
};
/** Tom da ação prevista: estorno pede atenção do operador; o resto é ajuste sem urgência. */
function tomAcao(acao: string): Tone {
  if (["ESTORNAR_CONFERENCIA", "LIMPAR_SEPARACAO", "ESTORNAR_SEPARACAO"].includes(acao)) return "warning";
  if (acao.startsWith("CRIAR_")) return "info";
  return "neutral";
}
const n = (v: number | null | undefined) => (v == null ? "—" : Number(v).toLocaleString("pt-BR"));

type Passo = "motivo" | "previa" | "resultado";

export function RemoverDocumentoMovimentoModal({ open, onClose, onSuccess, tipo, movimentoId, empresaId, documento }: Props) {
  const { tenantId, usuarioId } = useTenant();
  const [passo, setPasso] = useState<Passo>("motivo");
  const [motivos, setMotivos] = useState<{ id: string; descricao: string }[]>([]);
  const [carregandoMotivos, setCarregandoMotivos] = useState(false);
  const [motivoId, setMotivoId] = useState("");
  const [motivoErro, setMotivoErro] = useState(false);
  const [observacao, setObservacao] = useState("");
  const [analise, setAnalise] = useState<AnaliseRemocao | null>(null);
  const [bloqueadoMsg, setBloqueadoMsg] = useState<string | null>(null);
  const [desatualizada, setDesatualizada] = useState(false);
  const [ciente, setCiente] = useState(false);
  const [analisando, setAnalisando] = useState(false);
  const [confirmando, setConfirmando] = useState(false);
  const [resultado, setResultado] = useState<ResultadoRemocao | null>(null);
  const travado = useRef(false);

  const entrada = tipo === "entrada";
  const titulo = entrada ? `Remover NF #${documento.numero} do movimento` : `Remover pedido #${documento.numero} da onda`;

  useEffect(() => {
    if (!open) return;
    setPasso("motivo"); setMotivoId(""); setMotivoErro(false); setObservacao("");
    setAnalise(null); setBloqueadoMsg(null); setDesatualizada(false); setCiente(false); setResultado(null);
    travado.current = false;
    if (!tenantId) return;
    setCarregandoMotivos(true);
    listarMotivosRemocao(tenantId, entrada ? "RECEBIMENTO" : "EXPEDICAO")
      .then(setMotivos)
      .catch((e) => toast.error(parseError(e, "motivos-remocao").title))
      .finally(() => setCarregandoMotivos(false));
  }, [open, tenantId, entrada]);

  const paramsBase = () => entrada
    ? { p_tenant_id: tenantId, p_empresa_id: empresaId, p_movimento_entrada_id: movimentoId, p_documento_entrada_id: documento.id, p_usuario_id: usuarioId }
    : { p_tenant_id: tenantId, p_empresa_id: empresaId, p_movimento_saida_id: movimentoId, p_documento_saida_id: documento.id, p_usuario_id: usuarioId };

  const analisar = async (aposDesatualizacao = false) => {
    if (!motivoId) { setMotivoErro(true); return; }
    setAnalisando(true);
    try {
      const r = await rpc<AnaliseRemocao>(entrada ? "fn_remocao_doc_entrada_analisar" : "fn_remocao_doc_saida_analisar", paramsBase());
      if (r.codigo === "DOC_NAO_VINCULADO") {
        toast.error("O documento já foi removido deste movimento.");
        onSuccess(null); onClose(); return;
      }
      if (!r.dados) { toast.error(r.mensagem || "Não foi possível analisar."); return; }
      setAnalise(r.dados);
      setBloqueadoMsg(r.codigo === "REMOCAO_BLOQUEADA" || !r.dados.pode_remover ? r.mensagem : null);
      setDesatualizada(aposDesatualizacao);
      setCiente(false);
      setPasso("previa");
    } catch (e) {
      toast.error(parseError(e, "remocao-analisar").title);
    } finally {
      setAnalisando(false);
    }
  };

  const confirmar = async () => {
    if (!analise || travado.current) return;
    travado.current = true;
    setConfirmando(true);
    try {
      const r = await rpc<ResultadoRemocao>(entrada ? "fn_remover_doc_movimento_entrada" : "fn_remover_doc_onda_carregamento", {
        ...paramsBase(),
        p_motivo_ocorrencia_id: motivoId,
        p_observacao: observacao.trim() || null,
        p_hash_analise: analise.hash_analise,
      });
      switch (r.codigo) {
        case "DOCUMENTO_REMOVIDO": {
          const occ = r.dados?.numero_ocorrencia ? ` Ocorrência #${r.dados.numero_ocorrencia}.` : "";
          toast.success(`${entrada ? "NF" : "Pedido"} #${documento.numero} removido.${occ}`);
          const transf = r.dados?.transferencias_sugeridas ?? [];
          if (!entrada && transf.length > 0) {
            setResultado(r.dados);
            setPasso("resultado");
          } else {
            onSuccess(r.dados); onClose();
          }
          return;
        }
        case "ANALISE_DESATUALIZADA":
          await analisar(true);
          return;
        case "DOC_NAO_VINCULADO":
          toast.error("O documento já foi removido deste movimento.");
          onSuccess(null); onClose();
          return;
        case "MOTIVO_OBRIGATORIO":
          setMotivoErro(true); setPasso("motivo");
          toast.error(r.mensagem || "Selecione o motivo.");
          return;
        case "REMOCAO_BLOQUEADA":
          await analisar();
          toast.error(r.mensagem);
          return;
        case "ERRO_INTERNO":
          toast.error(parseError(r, "remocao-executar").title);
          return;
        default:
          toast.error(r.mensagem || "Não foi possível remover o documento.");
      }
    } catch (e) {
      toast.error(parseError(e, "remocao-executar").title);
    } finally {
      setConfirmando(false);
      travado.current = false;
    }
  };

  const bloqueios = analise?.bloqueios ?? [];
  const avisos = analise?.avisos ?? [];
  const itens = analise?.itens ?? [];
  const tarefas = analise?.tarefas ?? [];
  const exigeCiencia = itens.some((i) => i.acao === "ESTORNAR_CONFERENCIA" || i.acao === "LIMPAR_SEPARACAO");
  const podeConfirmar = analise?.pode_remover === true && bloqueios.length === 0;

  return (
    <Dialog open={open} onOpenChange={(v) => { if (!v && !confirmando) { if (passo === "resultado") onSuccess(resultado); onClose(); } }}>
      <DialogContent className={cn("flex max-h-[90vh] max-w-3xl flex-col", PAINEL_CELULAR)}>
        <DialogHeader className="text-left">
          <DialogTitle className="text-heading-sm">{titulo}</DialogTitle>
          <DialogDescription className="text-body-sm">
            O documento volta para Pendente e poderá ser agrupado em outro movimento. As tarefas ligadas aos itens dele serão ajustadas.
          </DialogDescription>
        </DialogHeader>

        <div className="min-h-0 flex-1 space-y-4 overflow-y-auto pr-1">
          {passo === "motivo" && (
            <>
              <div className="space-y-1.5">
                <Label className="text-body-sm font-medium text-foreground">Motivo</Label>
                <Select value={motivoId} onValueChange={(v) => { setMotivoId(v); setMotivoErro(false); }} disabled={carregandoMotivos}>
                  <SelectTrigger className={cn("h-10", motivoErro && "border-danger ring-1 ring-danger")} aria-label="Motivo">
                    <SelectValue placeholder={carregandoMotivos ? "Carregando…" : "Selecione o motivo"} />
                  </SelectTrigger>
                  <SelectContent>
                    {motivos.map((m) => <SelectItem key={m.id} value={m.id}>{m.descricao}</SelectItem>)}
                  </SelectContent>
                </Select>
                {motivoErro && <p className="text-caption text-danger">Selecione o motivo da remoção.</p>}
                {!carregandoMotivos && motivos.length === 0 && <p className="text-caption text-muted-foreground">Nenhum motivo ativo cadastrado. Cadastre em Motivos de ocorrência.</p>}
              </div>
              <div className="space-y-1.5">
                <Label htmlFor="obs-remocao" className="text-body-sm font-medium text-foreground">Observação <span className="font-normal text-muted-foreground">(opcional)</span></Label>
                <Textarea id="obs-remocao" value={observacao} onChange={(e) => setObservacao(e.target.value)} rows={3} />
              </div>
            </>
          )}

          {passo === "previa" && analise && (
            <>
              <dl className="grid grid-cols-2 gap-3 md:grid-cols-3">
                <div><dt className="text-caption text-muted-foreground">{entrada ? "Movimento" : "Onda"}</dt><dd className="font-mono text-body-sm font-medium text-foreground">{analise.numero_movimento ?? "—"}</dd></div>
                <div><dt className="text-caption text-muted-foreground">Status atual</dt><dd className="text-body-sm font-medium text-foreground">{analise.status_movimento ?? "—"}</dd></div>
                <div className="col-span-2 md:col-span-1"><dt className="text-caption text-muted-foreground">Documento</dt><dd className="text-body-sm font-medium text-foreground"><span className="font-mono">{analise.numero_documento ?? documento.numero}</span>{documento.parceiro ? ` · ${documento.parceiro}` : ""}</dd></div>
              </dl>

              {desatualizada && (
                <p role="status" className="flex gap-2 rounded-md border border-warning/25 bg-warning/10 p-3 text-body-sm text-foreground">
                  <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-warning" aria-hidden="true" /> A operação mudou desde a análise. Revise antes de confirmar.
                </p>
              )}

              {(bloqueios.length > 0 || bloqueadoMsg) && (
                <div role="alert" className="space-y-1 rounded-md border border-danger/25 bg-danger/10 p-3 text-body-sm text-foreground">
                  <p className="flex items-center gap-2 font-semibold text-danger"><AlertOctagon className="h-4 w-4" aria-hidden="true" /> Remoção bloqueada</p>
                  {bloqueios.length === 0 && bloqueadoMsg && <p>{bloqueadoMsg}</p>}
                  {bloqueios.map((b, i) => (
                    <p key={i}>{b.mensagem}{b.operador?.nome && <> — <strong>{b.operador.nome}</strong></>}</p>
                  ))}
                </div>
              )}

              {avisos.length > 0 && (
                <div className="space-y-1 rounded-md border border-warning/25 bg-warning/10 p-3 text-body-sm text-foreground">
                  <p className="flex items-center gap-2 font-semibold"><AlertTriangle className="h-4 w-4 text-warning" aria-hidden="true" /> Avisos</p>
                  {avisos.map((a, i) => <p key={i}>{a.mensagem}</p>)}
                </div>
              )}

              {itens.length > 0 && (
                <section className="space-y-2">
                  <h4 className="text-body-sm font-medium text-foreground">Itens ({itens.length})</h4>
                  <ul className="rounded-lg border border-border">
                    {itens.map((it, i) => (
                      <li key={i} className="space-y-1 border-t border-border/60 px-3 py-2 first:border-t-0">
                        <div className="flex items-center gap-2">
                          <span className="font-mono text-body-sm text-foreground">{it.sku}</span>
                          <span className="min-w-0 flex-1 truncate text-caption text-muted-foreground">{it.produto ?? "—"}</span>
                          <StatusPill tone={tomAcao(it.acao)} dot={false}>{ROTULO_ITEM[it.acao] ?? it.acao}</StatusPill>
                        </div>
                        <p className="text-caption tabular-nums text-muted-foreground">
                          Doc. {n(it.qtd_documento)} · Esperada {n(it.qtd_esperada_atual)} → {n(it.qtd_esperada_nova)}
                          {entrada
                            ? <> · Conferido {n(it.qtd_conferida)} · A estornar {n(it.qtd_a_estornar)}</>
                            : <> · Separado {n(it.qtd_separada)} · Reconfirmar no end. de cancelamento {n(it.qtd_sep_endereco_cancelamento)} · Excedente {n(it.qtd_excedente)}</>}
                        </p>
                      </li>
                    ))}
                  </ul>
                </section>
              )}

              {tarefas.length > 0 && (
                <section className="space-y-2">
                  <h4 className="text-body-sm font-medium text-foreground">Tarefas ({tarefas.length})</h4>
                  <ul className="rounded-lg border border-border">
                    {tarefas.map((t, i) => (
                      <li key={i} className="space-y-1 border-t border-border/60 px-3 py-2 first:border-t-0">
                        <div className="flex items-center gap-2">
                          <span className="font-mono text-body-sm text-foreground">{t.tipo}</span>
                          <span className="min-w-0 flex-1 truncate font-mono text-caption text-muted-foreground">{t.sku ?? "—"}</span>
                          <StatusPill tone={tomAcao(t.acao)} dot={false}>{ROTULO_TAREFA[t.acao] ?? t.acao}{t.origem ? ` (${t.origem})` : ""}</StatusPill>
                        </div>
                        <p className="text-caption tabular-nums text-muted-foreground">
                          {t.status ?? "—"} · {t.operador?.nome ?? "Sem operador"} · Qtd {n(t.qtd_atual)} → {n(t.qtd_nova)}
                        </p>
                      </li>
                    ))}
                  </ul>
                </section>
              )}

              {podeConfirmar && exigeCiencia && (
                <label className="flex cursor-pointer items-start gap-2 text-body-sm text-foreground">
                  <Checkbox checked={ciente} onCheckedChange={(v) => setCiente(v === true)} className="mt-0.5" />
                  Entendo que os operadores serão notificados para separar a mercadoria e refazer a conferência/separação desses itens.
                </label>
              )}
            </>
          )}

          {passo === "resultado" && resultado && (
            <div className="space-y-1.5 rounded-md border border-info/25 bg-info/10 p-3 text-body-sm text-foreground">
              <p className="flex items-center gap-2 font-semibold">
                <ArrowRightLeft className="h-4 w-4 text-info" aria-hidden="true" /> Transferir excedente do endereço de cancelamento (<span className="font-mono">{resultado.endereco_cancelamento ?? "—"}</span>)
              </p>
              {(resultado.transferencias_sugeridas ?? []).map((t, i) => (
                <p key={i} className="font-mono tabular-nums">{n(t.quantidade)} un {t.sku} → {t.endereco_destino}</p>
              ))}
            </div>
          )}
        </div>

        <DialogFooter className="gap-2 max-sm:flex-col-reverse">
          {passo === "motivo" && (
            <>
              <Button variant="outline" onClick={onClose}>Cancelar</Button>
              <Button onClick={() => analisar()} disabled={analisando}>
                {analisando && <Loader2 className="animate-spin" aria-hidden="true" />} Analisar impacto
              </Button>
            </>
          )}
          {passo === "previa" && (
            <>
              <Button variant="outline" onClick={() => setPasso("motivo")} disabled={confirmando || analisando}>Voltar</Button>
              <Button variant="outline" onClick={onClose} disabled={confirmando}>Cancelar</Button>
              {podeConfirmar && (
                <Button variant="destructive" onClick={confirmar} disabled={confirmando || analisando || (exigeCiencia && !ciente)}>
                  {(confirmando || analisando) && <Loader2 className="animate-spin" aria-hidden="true" />} Confirmar remoção
                </Button>
              )}
            </>
          )}
          {passo === "resultado" && (
            <Button onClick={() => { onSuccess(resultado); onClose(); }}>Entendi</Button>
          )}
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
