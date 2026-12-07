import { useEffect, useMemo, useState } from "react";
import { supabase } from "@/integrations/supabase/client";
import { useTenant } from "@/contexts/TenantContext";
import { toast } from "sonner";
import { Loader2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";
import { EmptyState, PAINEL_CELULAR, StatusPill } from "@/components/ds";
import { CAMPO_FORM } from "@/components/documentos/documentoFormato";
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogFooter } from "@/components/ui/dialog";
import { cn } from "@/lib/utils";
import { parseError } from "@/lib/errorMapper";
import { filtroArmazemMotivo } from "@/lib/motivoOcorrencia";

interface Props {
  open: boolean;
  onClose: () => void;
  movimentoEntradaId: string;
  statusMovimento: string;
  onSuccess?: () => void;
}

interface Item {
  id: string;
  produto_id: string;
  qtd_esperada: number;
  qtd_conferida: number;
  qtd_armazenada: number | null;
  status_item_movimento: string;
  produto?: { sku: string; descricao: string } | null;
}

interface Motivo {
  id: string;
  descricao: string;
}

interface DivergenteForm {
  motivo_ocorrencia_id: string;
  observacao: string;
}

type Step = "resumo" | "ocorrencias" | "vazio";

export function LiberarArmazenagemModal({ open, onClose, movimentoEntradaId, onSuccess }: Props) {
  const { tenantId, usuarioId, armazemId } = useTenant();
  const [loading, setLoading] = useState(false);
  const [liberandoConferidos, setLiberandoConferidos] = useState(false);
  const [submittingOcorrencias, setSubmittingOcorrencias] = useState(false);
  const [itens, setItens] = useState<Item[]>([]);
  const [motivos, setMotivos] = useState<Motivo[]>([]);
  const [divergentesForm, setDivergentesForm] = useState<Record<string, DivergenteForm>>({});
  const [step, setStep] = useState<Step>("resumo");
  const [etapa1Mensagem, setEtapa1Mensagem] = useState<string | null>(null);
  const [conferidosLiberadosCount, setConferidosLiberadosCount] = useState(0);
  const [liberadosIds, setLiberadosIds] = useState<Set<string>>(new Set());
  const [loadingItemIds, setLoadingItemIds] = useState<Record<string, boolean>>({});

  useEffect(() => {
    if (!open || !tenantId || !movimentoEntradaId) return;
    let active = true;
    (async () => {
      setLoading(true);
      setEtapa1Mensagem(null);
      setConferidosLiberadosCount(0);
      setLiberadosIds(new Set());
      setLoadingItemIds({});
      try {
        const [itensRes, motivosRes] = await Promise.all([
          (supabase as any)
            .from("movimento_entrada_item")
            .select("*, produto:produto_id(sku, descricao)")
            .eq("movimento_entrada_id", movimentoEntradaId)
            .eq("tenant_id", tenantId),
          (supabase as any)
            .from("motivo_ocorrencia")
            .select("id, descricao")
            .eq("tenant_id", tenantId)
            .eq("etapa_ocorrencia", "RECEBIMENTO")
            .or(filtroArmazemMotivo(armazemId))
            .eq("ativo", true)
            .order("descricao"),
        ]);
        if (!active) return;
        if (itensRes.error) throw itensRes.error;
        if (motivosRes.error) throw motivosRes.error;
        const data = (itensRes.data || []) as Item[];
        setItens(data);
        setMotivos(motivosRes.data || []);

        const initialForm: Record<string, DivergenteForm> = {};
        data.forEach((it) => {
          if (it.status_item_movimento === "DIVERGENTE") {
            initialForm[it.id] = { motivo_ocorrencia_id: "", observacao: "" };
          }
        });
        setDivergentesForm(initialForm);

        const conf = data.filter((i) => i.status_item_movimento === "CONFERIDO").length;
        const div = data.filter((i) => i.status_item_movimento === "DIVERGENTE").length;
        if (conf === 0 && div === 0) setStep("vazio");
        else if (conf === 0 && div > 0) setStep("ocorrencias");
        else setStep("resumo");
      } catch (err: any) {
        toast.error((() => { const p = parseError(err, "liberar-armazenagem-modal"); return (!p.errorCode && p.title === "Ocorreu um erro inesperado.") ? "Falha ao carregar itens" : p.title; })());
      } finally {
        if (active) setLoading(false);
      }
    })();
    return () => { active = false; };
  }, [open, tenantId, armazemId, movimentoEntradaId]);

  const grupos = useMemo(() => {
    const conferidos = itens.filter((i) => i.status_item_movimento === "CONFERIDO");
    const divergentes = itens.filter((i) => i.status_item_movimento === "DIVERGENTE");
    const pendentes = itens.filter((i) => ["PENDENTE", "EM_ANDAMENTO"].includes(i.status_item_movimento));
    const armazenados = itens.filter((i) => i.status_item_movimento === "ARMAZENADO");
    return { conferidos, divergentes, pendentes, armazenados };
  }, [itens]);

  const divergentesPendentes = useMemo(
    () => grupos.divergentes.filter((d) => !liberadosIds.has(d.id)),
    [grupos.divergentes, liberadosIds],
  );

  const divergentesElegiveis = useMemo(
    () => divergentesPendentes.filter((d) => !!divergentesForm[d.id]?.motivo_ocorrencia_id),
    [divergentesPendentes, divergentesForm],
  );

  const handleLiberarConferidos = async () => {
    if (!tenantId || !usuarioId) {
      toast.error("Sessão inválida.");
      return;
    }
    if (grupos.conferidos.length === 0) return;
    setLiberandoConferidos(true);
    try {
      const idsConferidos = grupos.conferidos.map((i) => i.id);
      const { data, error } = await supabase.rpc("liberar_armazenagem" as any, {
        p_movimento_entrada_id: movimentoEntradaId,
        p_tenant_id: tenantId,
        p_usuario_id: usuarioId,
        p_modo: "CONFERIDOS",
        p_itens_divergentes: [],
        p_item_ids: idsConferidos,
      });
      if (error) throw error;
      const resultado: any = data || {};
      if (resultado.sucesso === false) {
        toast.error(resultado.mensagem || "Falha ao liberar armazenagem.");
        return;
      }
      if (grupos.divergentes.length > 0) {
        setEtapa1Mensagem(resultado.mensagem || null);
        setConferidosLiberadosCount(grupos.conferidos.length);
        setStep("ocorrencias");
        toast.success(resultado.mensagem || "Itens conferidos liberados.");
      } else {
        toast.success(resultado.mensagem || "Armazenagem liberada.");
        onSuccess?.();
        onClose();
      }
    } catch (err: any) {
      toast.error((() => { const p = parseError(err, "liberar-armazenagem-modal"); return (!p.errorCode && p.title === "Ocorreu um erro inesperado.") ? "Erro ao liberar armazenagem." : p.title; })());
    } finally {
      setLiberandoConferidos(false);
    }
  };

  const handleLiberarItemDivergente = async (itemId: string) => {
    if (!tenantId || !usuarioId) {
      toast.error("Sessão inválida.");
      return;
    }
    const form = divergentesForm[itemId];
    if (!form?.motivo_ocorrencia_id) {
      toast.error("Selecione um motivo para registrar a ocorrência.");
      return;
    }
    setLoadingItemIds((m) => ({ ...m, [itemId]: true }));
    try {
      const { data, error } = await supabase.rpc("liberar_armazenagem" as any, {
        p_movimento_entrada_id: movimentoEntradaId,
        p_tenant_id: tenantId,
        p_usuario_id: usuarioId,
        p_modo: "CONFERIDOS",
        p_itens_divergentes: [{
          item_id: itemId,
          motivo_ocorrencia_id: form.motivo_ocorrencia_id,
          observacao: form.observacao || null,
        }],
        p_item_ids: [itemId],
      });
      if (error) throw error;
      const r: any = data || {};
      if (r.sucesso === false) {
        toast.error(r.mensagem || "Falha ao registrar ocorrência.");
        return;
      }
      const next = new Set(liberadosIds);
      next.add(itemId);
      setLiberadosIds(next);
      toast.success("Ocorrência registrada e item liberado.");
      // Se foram todos tratados, fecha automaticamente
      if (next.size === grupos.divergentes.length) {
        onSuccess?.();
        onClose();
      }
    } catch (err: any) {
      toast.error((() => { const p = parseError(err, "liberar-armazenagem-modal"); return (!p.errorCode && p.title === "Ocorreu um erro inesperado.") ? "Erro ao registrar ocorrência." : p.title; })());
    } finally {
      setLoadingItemIds((m) => {
        const { [itemId]: _omit, ...rest } = m;
        return rest;
      });
    }
  };

  const handleRegistrarOcorrencias = async () => {
    if (!tenantId || !usuarioId) {
      toast.error("Sessão inválida.");
      return;
    }
    if (divergentesElegiveis.length === 0) return;
    setSubmittingOcorrencias(true);
    try {
      const ids = divergentesElegiveis.map((d) => d.id);
      const ocorrencias = divergentesElegiveis.map((d) => ({
        item_id: d.id,
        motivo_ocorrencia_id: divergentesForm[d.id].motivo_ocorrencia_id,
        observacao: divergentesForm[d.id]?.observacao || null,
      }));
      const { data, error } = await supabase.rpc("liberar_armazenagem" as any, {
        p_movimento_entrada_id: movimentoEntradaId,
        p_tenant_id: tenantId,
        p_usuario_id: usuarioId,
        p_modo: "CONFERIDOS",
        p_itens_divergentes: ocorrencias,
        p_item_ids: ids,
      });
      if (error) throw error;
      const resultado: any = data || {};
      if (resultado.sucesso === false) {
        toast.error(resultado.mensagem || "Falha ao registrar ocorrências.");
        return;
      }
      toast.success(resultado.mensagem || "Ocorrências registradas e itens liberados.");
      const next = new Set(liberadosIds);
      ids.forEach((id) => next.add(id));
      setLiberadosIds(next);
      if (next.size === grupos.divergentes.length) {
        onSuccess?.();
        onClose();
      }
    } catch (err: any) {
      toast.error((() => { const p = parseError(err, "liberar-armazenagem-modal"); return (!p.errorCode && p.title === "Ocorreu um erro inesperado.") ? "Erro ao registrar ocorrências." : p.title; })());
    } finally {
      setSubmittingOcorrencias(false);
    }
  };

  const handleClose = () => {
    if (liberadosIds.size > 0) onSuccess?.();
    onClose();
  };

  const updateDivergente = (id: string, patch: Partial<DivergenteForm>) => {
    setDivergentesForm((prev) => ({
      ...prev,
      [id]: { motivo_ocorrencia_id: "", observacao: "", ...prev[id], ...patch },
    }));
  };

  const linhaItem = (it: Item, extra?: React.ReactNode) => (
    <li key={it.id} className="grid grid-cols-[minmax(0,1fr)_auto] gap-x-3 gap-y-0.5 border-t border-border/60 px-3 py-2 first:border-t-0">
      <span className="truncate font-mono text-body-sm text-foreground">{it.produto?.sku ?? "—"}</span>
      <span className="row-span-2 self-center text-right text-body-sm tabular-nums text-foreground">
        {fmt(it.qtd_conferida)}<span className="text-muted-foreground"> de {fmt(it.qtd_esperada)}</span>
        {extra}
      </span>
      <span className="line-clamp-2 text-caption text-muted-foreground">{it.produto?.descricao ?? "—"}</span>
    </li>
  );

  return (
    <Dialog open={open} onOpenChange={(v) => { if (!v) onClose(); }}>
      <DialogContent className={cn("flex max-h-[90vh] max-w-3xl flex-col overflow-hidden", PAINEL_CELULAR)}>
        <DialogHeader className="text-left">
          <DialogTitle className="text-heading-sm">
            {step === "ocorrencias" ? "Registrar ocorrências operacionais" : "Liberar armazenagem"}
          </DialogTitle>
        </DialogHeader>

        {loading ? (
          <div className="space-y-2 py-2" aria-busy="true" aria-label="Carregando itens">
            {Array.from({ length: 4 }).map((_, i) => <Skeleton key={i} className="h-12 w-full" />)}
          </div>
        ) : step === "vazio" ? (
          <EmptyState
            title="Nenhum item conferido para liberar"
            description="A armazenagem pode ser liberada quando a conferência dos itens terminar."
          />
        ) : step === "resumo" ? (
          <div className="flex-1 space-y-4 overflow-auto pr-1">
            <dl className="grid grid-cols-2 gap-3 md:grid-cols-4">
              <Contador label="Itens" value={itens.length} />
              <Contador label="Conferidos" value={grupos.conferidos.length} />
              <Contador label="Divergentes" value={grupos.divergentes.length} tone={grupos.divergentes.length > 0 ? "danger" : undefined} />
              <Contador label="Pendentes" value={grupos.pendentes.length} tone={grupos.pendentes.length > 0 ? "warning" : undefined} />
            </dl>

            {grupos.conferidos.length > 0 && (
              <section className="space-y-2">
                <h3 className="text-body-sm font-medium text-foreground">Conferidos: liberados agora</h3>
                <ul className="rounded-lg border border-border">{grupos.conferidos.map((it) => linhaItem(it))}</ul>
              </section>
            )}

            {grupos.divergentes.length > 0 && (
              <section className="space-y-2">
                <h3 className="text-body-sm font-medium text-foreground">Divergentes: precisam de ocorrência</h3>
                <ul className="rounded-lg border border-border">
                  {grupos.divergentes.map((it) => {
                    const diff = Number(it.qtd_conferida) - Number(it.qtd_esperada);
                    return linhaItem(it, <span className={cn("block text-caption font-medium", diff < 0 ? "text-danger" : "text-warning")}>{textoDif(diff)}</span>);
                  })}
                </ul>
              </section>
            )}

            {grupos.pendentes.length > 0 && (
              <p role="status" className="rounded-md border border-warning/25 bg-warning/10 p-3 text-body-sm text-foreground">
                {grupos.pendentes.length === 1 ? "1 item ainda não foi conferido e não será liberado." : `${grupos.pendentes.length} itens ainda não foram conferidos e não serão liberados.`}
              </p>
            )}
          </div>
        ) : (
          // step === "ocorrencias"
          <div className="flex-1 space-y-3 overflow-auto pr-1">
            <p className="text-body-sm text-muted-foreground">
              {conferidosLiberadosCount > 0
                ? `${conferidosLiberadosCount === 1 ? "1 item conferido liberado" : `${conferidosLiberadosCount} itens conferidos liberados`}. Registre a ocorrência dos itens abaixo para liberá-los.`
                : "Registre a ocorrência dos itens abaixo para liberá-los."}
            </p>
            {etapa1Mensagem && (
              <p role="status" className="rounded-md border border-success/25 bg-success/10 p-3 text-body-sm text-foreground">{etapa1Mensagem}</p>
            )}
            {grupos.divergentes.map((it) => {
              const diff = Number(it.qtd_conferida) - Number(it.qtd_esperada);
              const liberado = liberadosIds.has(it.id);
              const itemLoading = !!loadingItemIds[it.id];
              const motivoSelecionado = !!divergentesForm[it.id]?.motivo_ocorrencia_id;
              return (
                <div key={it.id} className={cn("space-y-3 rounded-lg border border-border p-3", liberado && "opacity-80")}>
                  <div className="flex items-start justify-between gap-2">
                    <div className="min-w-0">
                      <p className="font-mono text-body-sm text-foreground">{it.produto?.sku ?? "—"}</p>
                      <p className="line-clamp-2 text-caption text-muted-foreground">{it.produto?.descricao ?? "—"}</p>
                    </div>
                    {liberado
                      ? <StatusPill tone="success">Liberado</StatusPill>
                      : <StatusPill tone={diff < 0 ? "danger" : "warning"}>{textoDif(diff)}</StatusPill>}
                  </div>
                  <dl className="grid grid-cols-3 gap-2">
                    <Campo label="Esperada" value={fmt(it.qtd_esperada)} />
                    <Campo label="Conferida" value={fmt(it.qtd_conferida)} />
                    <Campo label="Diferença" value={`${diff > 0 ? "+" : ""}${fmt(diff)}`} valueClass={diff < 0 ? "text-danger" : diff > 0 ? "text-warning" : ""} />
                  </dl>
                  <div className="space-y-1">
                    <label htmlFor={`motivo-${it.id}`} className="text-body-sm font-medium text-foreground">Motivo da ocorrência</label>
                    <select
                      id={`motivo-${it.id}`}
                      value={divergentesForm[it.id]?.motivo_ocorrencia_id || ""}
                      onChange={(e) => updateDivergente(it.id, { motivo_ocorrencia_id: e.target.value })}
                      disabled={liberado || itemLoading}
                      className={cn(CAMPO_FORM, "disabled:opacity-60")}
                    >
                      <option value="">Selecione o motivo</option>
                      {motivos.map((m) => (
                        <option key={m.id} value={m.id}>{m.descricao}</option>
                      ))}
                    </select>
                  </div>
                  <div className="space-y-1">
                    <label htmlFor={`obs-${it.id}`} className="text-body-sm font-medium text-foreground">Observação <span className="font-normal text-muted-foreground">(opcional)</span></label>
                    <textarea
                      id={`obs-${it.id}`}
                      value={divergentesForm[it.id]?.observacao || ""}
                      onChange={(e) => updateDivergente(it.id, { observacao: e.target.value })}
                      disabled={liberado || itemLoading}
                      rows={2}
                      className="w-full resize-none rounded-md border border-input bg-background px-3 py-2 text-body text-foreground outline-none focus-visible:ring-2 focus-visible:ring-ring disabled:opacity-60"
                    />
                  </div>
                  {!liberado && (
                    <div className="flex justify-end">
                      <Button
                        variant="outline"
                        className="max-sm:h-11 max-sm:w-full"
                        onClick={() => handleLiberarItemDivergente(it.id)}
                        disabled={itemLoading || submittingOcorrencias || !motivoSelecionado}
                      >
                        {itemLoading && <Loader2 className="animate-spin" aria-hidden="true" />}
                        Registrar e liberar item
                      </Button>
                    </div>
                  )}
                </div>
              );
            })}
          </div>
        )}

        <DialogFooter className="shrink-0 gap-2 max-sm:flex-col-reverse">
          {step === "vazio" ? (
            <Button onClick={onClose}>Fechar</Button>
          ) : step === "resumo" ? (
            <>
              <Button variant="outline" onClick={onClose} disabled={liberandoConferidos}>Cancelar</Button>
              <Button onClick={handleLiberarConferidos} disabled={liberandoConferidos || loading || grupos.conferidos.length === 0}>
                {liberandoConferidos && <Loader2 className="animate-spin" aria-hidden="true" />}
                {grupos.conferidos.length === 1 ? "Liberar 1 item" : `Liberar ${grupos.conferidos.length} itens`}
              </Button>
            </>
          ) : (
            <>
              <Button variant="outline" onClick={handleClose} disabled={submittingOcorrencias}>
                {divergentesPendentes.length === 0 ? "Fechar" : "Cancelar"}
              </Button>
              {divergentesPendentes.length > 0 && (
                <Button
                  onClick={handleRegistrarOcorrencias}
                  disabled={submittingOcorrencias || loading || divergentesElegiveis.length === 0}
                  title={divergentesElegiveis.length === 0 ? "Selecione ao menos um motivo" : undefined}
                >
                  {submittingOcorrencias && <Loader2 className="animate-spin" aria-hidden="true" />}
                  Registrar pendentes ({divergentesElegiveis.length})
                </Button>
              )}
            </>
          )}
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

const fmt = (n: number | string | null | undefined) => Number(n ?? 0).toLocaleString("pt-BR");
const textoDif = (d: number) => (d < 0 ? `Faltam ${fmt(Math.abs(d))}` : `Sobram ${fmt(d)}`);

function Contador({ label, value, tone }: { label: string; value: number; tone?: "danger" | "warning" }) {
  return (
    <div className="rounded-lg border border-border p-3">
      <dt className="text-caption text-muted-foreground">{label}</dt>
      <dd className={cn("mt-1 text-heading font-semibold tabular-nums", tone === "danger" ? "text-danger" : tone === "warning" ? "text-warning" : "text-foreground")}>{fmt(value)}</dd>
    </div>
  );
}

function Campo({ label, value, valueClass }: { label: string; value: string; valueClass?: string }) {
  return (
    <div className="min-w-0 rounded-md border border-border p-2">
      <dt className="text-caption text-muted-foreground">{label}</dt>
      <dd className={cn("text-body font-semibold tabular-nums text-foreground", valueClass)}>{value}</dd>
    </div>
  );
}
