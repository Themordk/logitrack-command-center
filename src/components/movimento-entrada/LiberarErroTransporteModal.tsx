import { useEffect, useState } from "react";
import { supabase } from "@/integrations/supabase/client";
import { useTenant } from "@/contexts/TenantContext";
import { toast } from "sonner";
import { Loader2 } from "lucide-react";
import { useQueryClient } from "@tanstack/react-query";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle, DialogFooter } from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";
import { EmptyState, PAINEL_CELULAR } from "@/components/ds";
import { CAMPO_FORM } from "@/components/documentos/documentoFormato";
import { cn } from "@/lib/utils";
import { parseError } from "@/lib/errorMapper";
import { DETALHE_ABAS_STALE_MS, detalheEntradaKeys, fetchInformacoesDetalheEntrada } from "@/lib/movimentoEntradaDetalheService";
import { filtroArmazemMotivo } from "@/lib/motivoOcorrencia";

interface Props {
  open: boolean;
  onClose: () => void;
  movimentoEntradaId: string;
  onSuccess?: () => void;
}

interface Motivo { id: string; descricao: string }

export function LiberarErroTransporteModal({ open, onClose, movimentoEntradaId, onSuccess }: Props) {
  const { tenantId, usuarioId, armazemId } = useTenant();
  const queryClient = useQueryClient();
  const [loading, setLoading] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [totalVolume, setTotalVolume] = useState(0);
  const [totalConferido, setTotalConferido] = useState(0);
  const [motivos, setMotivos] = useState<Motivo[]>([]);
  const [motivoId, setMotivoId] = useState("");
  const [observacao, setObservacao] = useState("");

  useEffect(() => {
    if (!open || !tenantId || !movimentoEntradaId) return;
    let active = true;
    (async () => {
      setLoading(true);
      setMotivoId("");
      setObservacao("");
      try {
        // Volumes da seção informações da RPC do detalhe (mesmo cache da tela).
        const [info, motRes] = await Promise.all([
          queryClient.fetchQuery({
            queryKey: detalheEntradaKeys.secao(tenantId, movimentoEntradaId, "informacoes"),
            queryFn: () => fetchInformacoesDetalheEntrada(movimentoEntradaId),
            staleTime: DETALHE_ABAS_STALE_MS,
          }),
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
        if (motRes.error) throw motRes.error;
        setTotalVolume(Number(info.informacoes.total_volume) || 0);
        setTotalConferido(Number(info.informacoes.total_volume_conferido) || 0);
        setMotivos(motRes.data || []);
      } catch (err: any) {
        toast.error((() => { const p = parseError(err, "liberar-erro-transporte-modal"); return (!p.errorCode && p.title === "Ocorreu um erro inesperado.") ? "Falha ao carregar dados" : p.title; })());
      } finally {
        if (active) setLoading(false);
      }
    })();
    return () => { active = false; };
  }, [open, tenantId, movimentoEntradaId, armazemId, queryClient]);

  const diferenca = Math.abs(totalVolume - totalConferido);
  const volumesIguais = !loading && totalVolume === totalConferido;

  const handleConfirm = async () => {
    if (!tenantId || !usuarioId) {
      toast.error("Sessão inválida.");
      return;
    }
    if (!motivoId) {
      toast.error("Selecione um motivo de ocorrência.");
      return;
    }
    setSubmitting(true);
    try {
      const { data, error } = await supabase.rpc("liberar_recebimento_erro_transporte" as any, {
        p_movimento_entrada_id: movimentoEntradaId,
        p_tenant_id: tenantId,
        p_usuario_id: usuarioId,
        p_motivo_ocorrencia_id: motivoId,
        p_observacao: observacao.trim() || null,
      });
      if (error) throw error;
      const r: any = data || {};
      if (r.sucesso === false) {
        toast.error(r.mensagem || "Falha ao liberar.");
        return;
      }
      toast.success(r.mensagem || "Recebimento liberado e ocorrência registrada.");
      onSuccess?.();
      onClose();
    } catch (err: any) {
      toast.error((() => { const p = parseError(err, "liberar-erro-transporte-modal"); return (!p.errorCode && p.title === "Ocorreu um erro inesperado.") ? "Erro ao registrar ocorrência." : p.title; })());
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <Dialog open={open} onOpenChange={(v) => { if (!v && !submitting) onClose(); }}>
      <DialogContent className={cn("flex max-h-[90vh] max-w-xl flex-col overflow-hidden", PAINEL_CELULAR)}>
        <DialogHeader className="text-left">
          <DialogTitle className="text-heading-sm">Liberar com erro no transporte</DialogTitle>
          <DialogDescription className="text-body-sm">
            Registra uma ocorrência na etapa Recebimento e libera o movimento mesmo com volumes conferidos diferentes dos recebidos.
          </DialogDescription>
        </DialogHeader>

        {loading ? (
          <div className="space-y-2" aria-busy="true" aria-label="Carregando volumes">
            <Skeleton className="h-16 w-full" />
            <Skeleton className="h-10 w-full" />
          </div>
        ) : volumesIguais ? (
          <EmptyState title="Volumes conferidos batem com os recebidos" description="Não é preciso liberar com erro no transporte." />
        ) : (
          <div className="flex-1 space-y-4 overflow-auto pr-1">
            <dl className="grid grid-cols-3 gap-3">
              <Kpi label="Recebidos" value={totalVolume} />
              <Kpi label="Conferidos" value={totalConferido} />
              <Kpi label="Diferença" value={diferenca} danger />
            </dl>

            <div className="space-y-1">
              <label htmlFor="erro-transp-motivo" className="text-body-sm font-medium text-foreground">Motivo da ocorrência</label>
              <select
                id="erro-transp-motivo"
                value={motivoId}
                onChange={(e) => setMotivoId(e.target.value)}
                disabled={submitting}
                className={CAMPO_FORM}
              >
                <option value="">Selecione o motivo</option>
                {motivos.map((m) => (
                  <option key={m.id} value={m.id}>{m.descricao}</option>
                ))}
              </select>
            </div>

            <div className="space-y-1">
              <label htmlFor="erro-transp-obs" className="text-body-sm font-medium text-foreground">Observação <span className="font-normal text-muted-foreground">(opcional)</span></label>
              <textarea
                id="erro-transp-obs"
                value={observacao}
                onChange={(e) => setObservacao(e.target.value)}
                disabled={submitting}
                rows={3}
                className="w-full resize-none rounded-md border border-input bg-background px-3 py-2 text-body text-foreground outline-none focus-visible:ring-2 focus-visible:ring-ring"
              />
            </div>
          </div>
        )}

        <DialogFooter className="shrink-0 gap-2 max-sm:flex-col-reverse">
          {volumesIguais ? (
            <Button onClick={onClose}>Fechar</Button>
          ) : (
            <>
              <Button variant="outline" onClick={onClose} disabled={submitting}>Cancelar</Button>
              <Button onClick={handleConfirm} disabled={submitting || loading || !motivoId}>
                {submitting && <Loader2 className="animate-spin" aria-hidden="true" />}
                Registrar e liberar
              </Button>
            </>
          )}
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

function Kpi({ label, value, danger }: { label: string; value: number; danger?: boolean }) {
  return (
    <div className="rounded-lg border border-border p-3">
      <dt className="text-caption text-muted-foreground">{label}</dt>
      <dd className={cn("mt-1 text-heading font-semibold tabular-nums", danger && value > 0 ? "text-danger" : "text-foreground")}>{value.toLocaleString("pt-BR")}</dd>
    </div>
  );
}
