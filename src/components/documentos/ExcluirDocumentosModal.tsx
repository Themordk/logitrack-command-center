import { useEffect, useState } from "react";
import { supabase } from "@/integrations/supabase/client";
import { useTenant } from "@/contexts/TenantContext";
import { toast } from "sonner";
import { AlertTriangle, Loader2, Trash2 } from "lucide-react";
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogFooter } from "@/components/ui/dialog";
import { parseError } from "@/lib/errorMapper";
import { Button } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";
import { PAINEL_CELULAR } from "@/components/ds";
import { cn } from "@/lib/utils";

interface ExcluirDocumentosModalProps {
  isOpen: boolean;
  onClose: () => void;
  onSuccess: () => void;
  documentoIds: string[];
  tipoDocumento: "entrada" | "saida";
}

interface ResumoDoc {
  id: string;
  numero: string;
  parceiro: string;
}

const inputClass =
  "h-10 w-full min-w-0 rounded-md border border-input bg-background px-3 text-body text-foreground outline-none focus-visible:ring-2 focus-visible:ring-ring";

export function ExcluirDocumentosModal({
  isOpen,
  onClose,
  onSuccess,
  documentoIds,
  tipoDocumento,
}: ExcluirDocumentosModalProps) {
  const { tenantId, empresaId, usuarioId } = useTenant();
  const [motivos, setMotivos] = useState<{ id: string; descricao: string }[]>([]);
  const [motivoId, setMotivoId] = useState("");
  const [observacao, setObservacao] = useState("");
  const [resumo, setResumo] = useState<ResumoDoc[]>([]);
  const [loading, setLoading] = useState(false);
  const [executing, setExecuting] = useState(false);

  const isEntrada = tipoDocumento === "entrada";

  useEffect(() => {
    if (!isOpen || !tenantId) return;
    setMotivoId("");
    setObservacao("");

    (async () => {
      setLoading(true);
      try {
        const baseMotivos = () =>
          (supabase as any)
            .from("motivo_ocorrencia")
            .select("id, descricao")
            .eq("tenant_id", tenantId)
            .eq("ativo", true)
            .order("descricao");

        let { data: motivosData } = await baseMotivos().eq("etapa_ocorrencia", "EXCLUSAO");
        if (!motivosData || motivosData.length === 0) {
          const fallback = await baseMotivos().eq("etapa_ocorrencia", "OUTROS");
          motivosData = fallback.data || [];
        }
        setMotivos(motivosData || []);

        const table = isEntrada ? "documento_entrada" : "documento_saida";
        const numeroCol = isEntrada ? "numero_nota" : "numero_pedido";
        const { data: docsData } = await (supabase as any)
          .from(table)
          .select(`id, ${numeroCol}, parceiro:parceiro_id ( razaosocial )`)
          .in("id", documentoIds);

        setResumo(
          (docsData || []).map((d: any) => ({
            id: d.id,
            numero: String(d[numeroCol] ?? "—"),
            parceiro: d.parceiro?.razaosocial || "—",
          }))
        );
      } catch (err) {
        const parsed = parseError(err);
        toast.error(parsed.title);
      } finally {
        setLoading(false);
      }
    })();
  }, [isOpen, tenantId, documentoIds, isEntrada]);

  const handleConfirm = async () => {
    if (!motivoId) {
      toast.error("Selecione o motivo da exclusão.");
      return;
    }
    setExecuting(true);
    let excluidos = 0;
    let ultimaOcorrencia: string | number | null = null;
    try {
      for (const docId of documentoIds) {
        const rpcName = isEntrada ? "fn_excluir_documento_entrada" : "fn_excluir_documento_saida";
        const paramName = isEntrada ? "p_documento_entrada_id" : "p_documento_saida_id";

        const { data, error } = await (supabase as any).rpc(rpcName, {
          p_tenant_id: tenantId,
          p_empresa_id: empresaId,
          [paramName]: docId,
          p_usuario_id: usuarioId,
          p_motivo_ocorrencia_id: motivoId,
          p_observacao: observacao || null,
        });

        if (error) throw error;
        if (!data?.success) throw new Error(data?.message || "Não foi possível excluir o documento.");
        excluidos += 1;
        ultimaOcorrencia = data?.numero_ocorrencia ?? ultimaOcorrencia;
      }

      toast.success(
        `${excluidos} documento(s) excluído(s).${ultimaOcorrencia ? ` Ocorrência #${ultimaOcorrencia} registrada.` : ""}`
      );
      onSuccess();
      onClose();
    } catch (err: any) {
      const parsed = parseError(err);
      toast.error(err?.message || parsed.title, {
        description: excluidos > 0 ? `${excluidos} documento(s) já foram excluídos.` : undefined,
      });
      if (excluidos > 0) onSuccess();
    } finally {
      setExecuting(false);
    }
  };

  const qtd = documentoIds.length;
  const rotuloDoc = isEntrada ? "documento de entrada" : "documento de saída";
  const rotuloDocs = isEntrada ? "documentos de entrada" : "documentos de saída";

  return (
    <Dialog open={isOpen} onOpenChange={(v) => !v && !executing && onClose()}>
      <DialogContent className={cn("sm:max-w-lg", PAINEL_CELULAR)}>
        <DialogHeader>
          <DialogTitle className="text-heading-sm">
            Excluir {qtd} {qtd === 1 ? rotuloDoc : rotuloDocs}
          </DialogTitle>
        </DialogHeader>

        <div className="min-w-0 space-y-4">
          <div role="note" className="flex items-start gap-2 rounded-md border border-warning/25 bg-warning/10 p-3 text-body-sm text-foreground">
            <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-warning" aria-hidden="true" />
            <p>
              Os documentos saem da lista de pendentes e uma ocorrência operacional registra a exclusão.
              Depois, eles podem ser importados do ERP de novo.
            </p>
          </div>

          <div className="flex min-w-0 flex-col gap-1">
            <label htmlFor="excluir-motivo" className="text-body-sm font-medium text-muted-foreground">
              Motivo da exclusão *
            </label>
            <select
              id="excluir-motivo"
              value={motivoId}
              onChange={(e) => setMotivoId(e.target.value)}
              disabled={loading || executing}
              className={inputClass}
            >
              <option value="">Selecione</option>
              {motivos.map((m) => (
                <option key={m.id} value={m.id}>
                  {m.descricao}
                </option>
              ))}
            </select>
            {!loading && motivos.length === 0 && (
              <p className="text-caption text-danger">
                Nenhum motivo de exclusão cadastrado. Cadastre em Configurações › Motivos de ocorrência.
              </p>
            )}
          </div>

          <div className="flex min-w-0 flex-col gap-1">
            <label htmlFor="excluir-observacao" className="text-body-sm font-medium text-muted-foreground">Observação</label>
            <textarea
              id="excluir-observacao"
              value={observacao}
              onChange={(e) => setObservacao(e.target.value)}
              rows={2}
              placeholder="Descreva o motivo da exclusão"
              disabled={executing}
              className="w-full resize-none rounded-md border border-input bg-background px-3 py-2 text-body text-foreground outline-none placeholder:text-muted-foreground focus-visible:ring-2 focus-visible:ring-ring"
            />
          </div>

          <div className="min-w-0 rounded-md border border-border">
            <div className="border-b border-border px-3 py-2 text-caption font-medium text-muted-foreground">
              {isEntrada ? "Documentos a excluir" : "Pedidos a excluir"}
            </div>
            <div className="max-h-40 divide-y divide-border overflow-auto">
              {loading ? (
                <div className="space-y-2 p-3" aria-busy="true">
                  <Skeleton className="h-5 w-full" />
                  <Skeleton className="h-5 w-2/3" />
                </div>
              ) : (
                resumo.map((d) => (
                  <div key={d.id} className="flex min-w-0 items-center gap-3 px-3 py-2 text-body-sm">
                    <span className="shrink-0 font-mono text-foreground">
                      {isEntrada ? "NF" : "Pedido"} {d.numero}
                    </span>
                    <span className="min-w-0 flex-1 truncate text-right text-muted-foreground" title={d.parceiro}>{d.parceiro}</span>
                  </div>
                ))
              )}
            </div>
          </div>
        </div>

        <DialogFooter className="gap-2">
          <Button variant="outline" onClick={onClose} disabled={executing}>
            Cancelar
          </Button>
          <Button variant="destructive" onClick={handleConfirm} disabled={executing || loading || !motivoId}>
            {executing ? <Loader2 className="animate-spin" aria-hidden="true" /> : <Trash2 aria-hidden="true" />}
            Excluir {qtd === 1 ? "documento" : "documentos"}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
