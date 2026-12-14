import { useState } from "react";
import { Loader2 } from "lucide-react";
import { toast } from "sonner";
import {
  AlertDialog, AlertDialogCancel, AlertDialogContent, AlertDialogDescription, AlertDialogFooter, AlertDialogHeader, AlertDialogTitle,
} from "@/components/ui/alert-dialog";
import { Button } from "@/components/ui/button";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { PAINEL_CELULAR } from "@/components/ds";
import { parseError } from "@/lib/errorMapper";
import { abastecimentoService, type ResultadoCancelar } from "@/lib/abastecimentoService";

interface Props {
  /** Documento inteiro ou uma tarefa só. */
  alvo: { tipo: "documento"; id: string } | { tipo: "tarefa"; id: string; descricao: string } | null;
  onFechar: () => void;
  onCancelado: (r: ResultadoCancelar) => void;
}

/**
 * Confirma o cancelamento. O banco decide o que pode ser cancelado (tarefa em execução recusa)
 * e o que fica aguardando devolução (HU fora da posição).
 */
export function CancelarAbastecimentoDialog({ alvo, onFechar, onCancelado }: Props) {
  const [motivo, setMotivo] = useState("");
  const [salvando, setSalvando] = useState(false);
  const [erro, setErro] = useState<{ title: string; details?: string; instruction?: string } | null>(null);

  const fechar = () => { if (salvando) return; setMotivo(""); setErro(null); onFechar(); };

  const confirmar = async () => {
    if (!alvo) return;
    setSalvando(true);
    setErro(null);
    try {
      const r = alvo.tipo === "documento"
        ? await abastecimentoService.cancelar(alvo.id, motivo)
        : await abastecimentoService.cancelarTarefa(alvo.id);
      toast.success(r.mensagem || "Abastecimento cancelado.");
      setMotivo("");
      onCancelado(r);
    } catch (e) {
      setErro(parseError(e, "abastecimento-cancelar"));
    } finally {
      setSalvando(false);
    }
  };

  const doc = alvo?.tipo === "documento";
  return (
    <AlertDialog open={!!alvo} onOpenChange={(v) => { if (!v) fechar(); }}>
      <AlertDialogContent className={PAINEL_CELULAR}>
        <AlertDialogHeader>
          <AlertDialogTitle className="text-heading-sm">{doc ? "Cancelar abastecimento" : "Cancelar tarefa"}</AlertDialogTitle>
          <AlertDialogDescription className="text-body-sm">
            {doc
              ? "As tarefas que ainda não começaram são canceladas e as reservas são liberadas. HU que já saiu da posição fica aguardando devolução ao pulmão."
              : `A tarefa ${alvo?.tipo === "tarefa" ? alvo.descricao : ""} é cancelada e a reserva é liberada. Se a HU já saiu da posição, fica a tarefa de devolver.`}
          </AlertDialogDescription>
        </AlertDialogHeader>
        {doc && (
          <div className="space-y-1.5">
            <Label htmlFor="abast-motivo" className="text-body-sm font-medium">Motivo (opcional)</Label>
            <Textarea id="abast-motivo" value={motivo} onChange={(e) => setMotivo(e.target.value)} maxLength={300} rows={2} />
          </div>
        )}
        {erro && (
          <div className="rounded-md border border-danger/25 bg-danger/10 p-3 text-body-sm" role="alert">
            <p className="font-medium text-danger">{erro.title}</p>
            {erro.details && <p className="mt-1 whitespace-pre-line text-foreground">{erro.details}</p>}
            {erro.instruction && <p className="mt-1 text-muted-foreground">{erro.instruction}</p>}
          </div>
        )}
        <AlertDialogFooter>
          <AlertDialogCancel disabled={salvando}>Voltar</AlertDialogCancel>
          <Button variant="destructive" onClick={confirmar} disabled={salvando}>
            {salvando && <Loader2 className="h-4 w-4 animate-spin" aria-hidden />}
            {doc ? "Cancelar abastecimento" : "Cancelar tarefa"}
          </Button>
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
  );
}
