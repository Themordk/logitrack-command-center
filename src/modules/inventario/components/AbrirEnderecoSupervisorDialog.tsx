import { cn } from "@/lib/utils";
import { useEffect, useState } from "react";
import { Loader2 } from "lucide-react";
import { fmtNumero, StatusPill, PAINEL_CELULAR } from "@/components/ds";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { parseError } from "@/lib/errorMapper";
import {
  SITUACAO_ENDERECO, abrirEnderecoSupervisor, conferirEnderecoSupervisor, lerCodigoEndereco,
  type ConferenciaEndereco,
} from "@/modules/inventario/inventarioApuracao.service";

interface Props {
  open: boolean;
  inventarioId: string;
  onClose: () => void;
  /** Endereço aberto com o usuário logado (mensagem do servidor). */
  onAberto: (mensagem: string) => void;
}

/** Situações em que o servidor abre a contagem (o servidor decide de novo ao abrir). */
const PODE_ABRIR = ["NAO_CONTADO", "AGUARDANDO_RECONTAGEM"];

function textoSituacao(c: ConferenciaEndereco): string {
  if (c.situacao === "NAO_CONTADO") return "Ainda não foi contado neste inventário.";
  if (c.situacao === "ABERTO") return c.aberto_por_mim ? "Já está aberto com você." : `Está sendo contado por ${c.operador_aberto ?? "outro operador"}.`;
  if (c.situacao === "AGUARDANDO_RECONTAGEM") return "Aguarda recontagem: você abre a próxima contagem.";
  if (c.situacao === "EM_APURACAO") return "Tem diferença com o supervisor. Aceite ou peça recontagem na lista.";
  return "Já foi concluído. Para contar de novo, use Reabrir endereço na lista.";
}

/**
 * O supervisor digita o código do endereço (endereco.codigo_endereco), confere e abre a
 * contagem com o próprio usuário. Regras e mensagens vêm de rpc_inventario_endereco_supervisor_abrir.
 */
export function AbrirEnderecoSupervisorDialog({ open, inventarioId, onClose, onAberto }: Props) {
  const [texto, setTexto] = useState("");
  const [conferido, setConferido] = useState<ConferenciaEndereco | null>(null);
  const [erro, setErro] = useState<string | null>(null);
  const [carregando, setCarregando] = useState<"conferir" | "abrir" | null>(null);

  useEffect(() => {
    if (open) { setTexto(""); setConferido(null); setErro(null); }
  }, [open]);

  const codigo = lerCodigoEndereco(texto);

  const conferir = async () => {
    if (codigo === null) { setErro("Digite só os números do código do endereço."); return; }
    setCarregando("conferir");
    setErro(null);
    setConferido(null);
    try {
      const r = await conferirEnderecoSupervisor(inventarioId, codigo);
      if (!r.sucesso || !r.dados) setErro(r.mensagem || "Não foi possível conferir o endereço.");
      else setConferido(r.dados);
    } catch (e) {
      setErro(parseError(e, "inventario-apuracao").title);
    } finally {
      setCarregando(null);
    }
  };

  const abrir = async () => {
    if (!conferido) return;
    setCarregando("abrir");
    setErro(null);
    try {
      const r = await abrirEnderecoSupervisor(inventarioId, conferido.endereco.codigo);
      if (!r.sucesso) {
        setErro(r.mensagem || "Não foi possível abrir o endereço.");
        if (r.dados?.endereco) setConferido(r.dados);
        return;
      }
      onAberto(r.mensagem);
      onClose();
    } catch (e) {
      setErro(parseError(e, "inventario-apuracao").title);
    } finally {
      setCarregando(null);
    }
  };

  const podeAbrir = !!conferido && PODE_ABRIR.includes(conferido.situacao);
  const situacao = conferido && conferido.situacao !== "NAO_CONTADO" ? SITUACAO_ENDERECO[conferido.situacao] : null;

  return (
    <Dialog open={open} onOpenChange={(o) => !o && !carregando && onClose()}>
      <DialogContent className={cn("max-w-lg", PAINEL_CELULAR)}>
        <DialogHeader>
          <DialogTitle className="text-heading-sm">Abrir endereço</DialogTitle>
          <DialogDescription className="text-body-sm">
            A contagem abre com o seu usuário. Você pode ler os produtos no coletor ou fechar aqui na apuração.
          </DialogDescription>
        </DialogHeader>

        <form className="flex flex-col gap-1" onSubmit={(e) => { e.preventDefault(); void conferir(); }}>
          <Label htmlFor="abrir-endereco-codigo" className="text-body-sm font-medium">Código do endereço</Label>
          <div className="flex gap-2">
            <Input
              id="abrir-endereco-codigo"
              inputMode="numeric"
              autoComplete="off"
              autoFocus
              value={texto}
              onChange={(e) => { setTexto(e.target.value); setConferido(null); setErro(null); }}
              placeholder="Ex.: 10234"
              className="h-9 font-mono tabular-nums"
            />
            <Button type="submit" variant="outline" className="h-9" disabled={!texto.trim() || carregando !== null}>
              {carregando === "conferir" && <Loader2 className="h-4 w-4 animate-spin" aria-hidden />}
              Conferir
            </Button>
          </div>
          <p className="text-caption text-muted-foreground">O código numérico do cadastro de endereços (o mesmo da etiqueta).</p>
        </form>

        {conferido && (
          <div className="flex flex-col gap-2 rounded-lg border border-border p-4">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <span className="break-all font-mono text-body font-medium text-foreground">{conferido.endereco.rotulo}</span>
              {situacao ? <StatusPill tone={situacao.tom}>{situacao.rotulo}</StatusPill> : <StatusPill tone="neutral">Não contado</StatusPill>}
            </div>
            <p className="text-body-sm text-muted-foreground">{textoSituacao(conferido)}</p>
            <p className="text-body-sm text-foreground tabular-nums">
              {conferido.saldo_produtos > 0
                ? `Saldo no sistema: ${fmtNumero(conferido.saldo_produtos)} produto(s), ${fmtNumero(conferido.saldo_quantidade)} UN.`
                : "Sem saldo no sistema."}
            </p>
          </div>
        )}

        {erro && (
          <p role="alert" className="rounded-md border border-danger/25 bg-danger/10 px-3 py-2 text-body-sm text-foreground">{erro}</p>
        )}

        <DialogFooter className="gap-2">
          <Button variant="outline" disabled={carregando !== null} onClick={onClose}>Voltar</Button>
          <Button disabled={!podeAbrir || carregando !== null} onClick={() => void abrir()}>
            {carregando === "abrir" && <Loader2 className="h-4 w-4 animate-spin" aria-hidden />}
            Abrir contagem
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
