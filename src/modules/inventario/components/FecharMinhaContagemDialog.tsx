import { cn } from "@/lib/utils";
import { useEffect, useState } from "react";
import { Loader2 } from "lucide-react";
import { fmtNumero, PAINEL_CELULAR } from "@/components/ds";
import { Button } from "@/components/ui/button";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { parseError } from "@/lib/errorMapper";
import { MOTIVO_MINIMO } from "@/modules/inventario/inventarioStatus.service";
import { fecharMinhaContagem } from "@/modules/inventario/inventarioApuracao.service";

export interface ContagemPropria {
  enderecoId: string;
  rotulo: string;
  partes: number;
}

interface Props {
  inventarioId: string;
  alvo: ContagemPropria | null;
  onClose: () => void;
  onConcluido: (mensagem: string) => void;
}

const OPCOES = [
  {
    valor: "ACEITAR",
    rotulo: "Fechar e aceitar",
    descricao: "O que foi lido vira o saldo do endereço agora e o endereço é liberado. Use para zerar um endereço.",
  },
  {
    valor: "FECHAR",
    rotulo: "Só fechar",
    descricao: "Segue a regra da apuração: o que não bater com o saldo fica com o supervisor para decidir.",
  },
] as const;

/**
 * Fecha a contagem que o próprio supervisor abriu na web. "Fechar e aceitar" pede motivo
 * (ajusta o estoque); a decisão e a regra ficam em rpc_inventario_endereco_supervisor.
 */
export function FecharMinhaContagemDialog({ inventarioId, alvo, onClose, onConcluido }: Props) {
  const [opcao, setOpcao] = useState<"ACEITAR" | "FECHAR">("ACEITAR");
  const [motivo, setMotivo] = useState("");
  const [erro, setErro] = useState<string | null>(null);
  const [enviando, setEnviando] = useState(false);

  useEffect(() => {
    if (alvo) { setOpcao("ACEITAR"); setMotivo(""); setErro(null); }
  }, [alvo]);

  if (!alvo) return null;
  const aceitar = opcao === "ACEITAR";
  const motivoOk = !aceitar || motivo.trim().length >= MOTIVO_MINIMO;

  const enviar = async () => {
    if (!motivoOk) return;
    setEnviando(true);
    setErro(null);
    try {
      const r = await fecharMinhaContagem(inventarioId, alvo.enderecoId, aceitar, motivo);
      if (!r.sucesso) { setErro(r.mensagem || "Não foi possível fechar o endereço."); return; }
      onConcluido(r.mensagem);
      onClose();
    } catch (e) {
      setErro(parseError(e, "inventario-apuracao").title);
    } finally {
      setEnviando(false);
    }
  };

  return (
    <Dialog open onOpenChange={(o) => !o && !enviando && onClose()}>
      <DialogContent className={cn("max-w-lg", PAINEL_CELULAR)}>
        <DialogHeader>
          <DialogTitle className="text-heading-sm">Fechar contagem · {alvo.rotulo}</DialogTitle>
          <DialogDescription className="text-body-sm">
            Produto com saldo no endereço que não foi lido conta como zero.
          </DialogDescription>
        </DialogHeader>

        {alvo.partes === 0 ? (
          <p className="rounded-md border border-warning/25 bg-warning/10 px-3 py-2 text-body-sm text-foreground">
            Nenhum produto foi lido nesta contagem. Todos os produtos com saldo neste endereço vão ficar com zero.
          </p>
        ) : (
          <p className="text-body-sm text-foreground tabular-nums">{fmtNumero(alvo.partes)} leitura(s) registradas nesta contagem.</p>
        )}

        <fieldset className="flex flex-col">
          <legend className="sr-only">Como fechar</legend>
          {OPCOES.map((o) => (
            <label key={o.valor} className="flex min-h-11 cursor-pointer items-start gap-3 py-2">
              <input
                type="radio" name="fechar-minha-contagem" value={o.valor}
                checked={opcao === o.valor}
                onChange={() => setOpcao(o.valor)}
                className="mt-0.5 h-4 w-4 accent-primary"
              />
              <span className="flex flex-col">
                <span className="text-body text-foreground">{o.rotulo}</span>
                <span className="text-body-sm text-muted-foreground">{o.descricao}</span>
              </span>
            </label>
          ))}
        </fieldset>

        {aceitar && (
          <div className="flex flex-col gap-1">
            <Label htmlFor="fechar-minha-contagem-motivo" className="text-body-sm font-medium">Motivo</Label>
            <Textarea
              id="fechar-minha-contagem-motivo"
              value={motivo}
              onChange={(e) => setMotivo(e.target.value)}
              rows={3}
              maxLength={500}
              className="resize-none"
              placeholder="Ex.: endereço transitório esvaziado"
            />
            <p className="text-caption text-muted-foreground">Fica no histórico do inventário, com seu nome e a hora.</p>
          </div>
        )}

        {erro && (
          <p role="alert" className="rounded-md border border-danger/25 bg-danger/10 px-3 py-2 text-body-sm text-foreground">{erro}</p>
        )}

        <DialogFooter className="gap-2">
          <Button variant="outline" disabled={enviando} onClick={onClose}>Voltar</Button>
          <Button disabled={enviando || !motivoOk} onClick={() => void enviar()}>
            {enviando && <Loader2 className="h-4 w-4 animate-spin" aria-hidden />}
            {aceitar ? "Fechar e aceitar" : "Fechar contagem"}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
