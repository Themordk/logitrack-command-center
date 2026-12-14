import { PAINEL_CELULAR } from "@/components/ds";
import { cn } from "@/lib/utils";
import { useEffect, useState } from "react";
import { Loader2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { MOTIVO_MINIMO } from "@/modules/inventario/inventarioStatus.service";

interface Props {
  open: boolean;
  titulo: string;
  descricao: string;
  botao: string;
  destrutiva?: boolean;
  /** Largura do diálogo (padrão max-w-lg). */
  className?: string;
  /** Motivo obrigatório (padrão: sim, mínimo de 5 caracteres). */
  exigeMotivo?: boolean;
  /** Conteúdo extra entre a descrição e o motivo (resumo do que será afetado). */
  children?: React.ReactNode;
  /** Devolve uma mensagem de erro para mostrar no diálogo, ou null se deu certo. */
  onConfirmar: (motivo: string) => Promise<string | null>;
  onClose: () => void;
}

/** Confirmação com motivo das ações do supervisor no inventário (fica no histórico). */
export function MotivoAcaoDialog({
  open, titulo, descricao, botao, destrutiva, className, exigeMotivo = true, children, onConfirmar, onClose,
}: Props) {
  const [motivo, setMotivo] = useState("");
  const [erro, setErro] = useState<string | null>(null);
  const [enviando, setEnviando] = useState(false);

  useEffect(() => {
    if (open) { setMotivo(""); setErro(null); }
  }, [open]);

  const motivoOk = !exigeMotivo || motivo.trim().length >= MOTIVO_MINIMO;

  const enviar = async () => {
    if (!motivoOk) return;
    setEnviando(true);
    setErro(null);
    try {
      const falha = await onConfirmar(motivo);
      if (falha) setErro(falha);
      else onClose();
    } finally {
      setEnviando(false);
    }
  };

  return (
    <Dialog open={open} onOpenChange={(o) => !o && !enviando && onClose()}>
      <DialogContent className={cn(className ?? "max-w-lg", PAINEL_CELULAR)}>
        <DialogHeader>
          <DialogTitle className="text-heading-sm">{titulo}</DialogTitle>
          <DialogDescription className="text-body-sm">{descricao}</DialogDescription>
        </DialogHeader>
        {children}
        {erro && (
          <p role="alert" className="rounded-md border border-danger/25 bg-danger/10 px-3 py-2 text-body-sm text-foreground">{erro}</p>
        )}
        <div className="flex flex-col gap-1">
          <Label htmlFor="motivo-acao-inventario" className="text-body-sm font-medium">
            Motivo{exigeMotivo ? "" : " (opcional)"}
          </Label>
          <Textarea
            id="motivo-acao-inventario"
            value={motivo}
            onChange={(e) => setMotivo(e.target.value)}
            rows={3}
            maxLength={500}
            className="resize-none"
          />
          <p className="text-caption text-muted-foreground">Fica no histórico do inventário, com seu nome e a hora.</p>
        </div>
        <DialogFooter className="gap-2">
          <Button variant="outline" disabled={enviando} onClick={onClose}>Voltar</Button>
          <Button variant={destrutiva ? "destructive" : "default"} disabled={enviando || !motivoOk} onClick={enviar}>
            {enviando && <Loader2 className="h-4 w-4 animate-spin" aria-hidden />}
            {botao}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
