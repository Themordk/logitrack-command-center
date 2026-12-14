import { cn } from "@/lib/utils";
import { useEffect, useState } from "react";
import { Loader2 } from "lucide-react";
import { toast } from "sonner";
import { parseError } from "@/lib/errorMapper";
import type { AcaoStatusInventario } from "@/lib/inventarioOperacao";
import { fmtNumero, PAINEL_CELULAR } from "@/components/ds";
import { Button } from "@/components/ui/button";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import {
  MOTIVO_MINIMO,
  ROTULO_ACAO,
  acaoExigeMotivo,
  alterarStatusInventario,
  lerCobertura,
  type CoberturaGeral,
} from "@/modules/inventario/inventarioStatus.service";

export interface InventarioAlvo {
  id: string;
  numero: number;
}

interface Props {
  inventario: InventarioAlvo | null;
  acao: AcaoStatusInventario | null;
  onClose: () => void;
  onConcluido: () => void;
  /** Troca o texto da ação inicial (ex.: retomar a contagem a partir da apuração). */
  texto?: TextoAcao;
}

export interface TextoAcao {
  titulo: string;
  corpo: string;
  botao: string;
}

/** Retomar a contagem de um inventário por endereço que está em apuração. */
export const TEXTO_RETOMAR_APURACAO: TextoAcao = {
  titulo: "Retomar contagem",
  corpo:
    "O inventário volta para Em contagem e os operadores voltam a abrir endereços no coletor. Os endereços já concluídos continuam concluídos e os que estão com o supervisor continuam aqui na apuração. Para finalizar, encerre a contagem de novo.",
  botao: "Retomar contagem",
};

const TEXTO: Record<AcaoStatusInventario, TextoAcao> = {
  PAUSAR: {
    titulo: "Pausar inventário",
    corpo: "O coletor deixa de receber contagens deste inventário até ele ser retomado.",
    botao: "Pausar",
  },
  RETOMAR: {
    titulo: "Retomar inventário",
    corpo: "O inventário volta para contagem e o coletor recebe as tarefas pendentes.",
    botao: "Retomar",
  },
  FINALIZAR: {
    titulo: "Finalizar inventário",
    corpo: "Fecha o documento. Só finaliza sem item pendente nem divergência aberta.",
    botao: "Finalizar",
  },
  ENCERRAR: {
    titulo: "Encerrar com pendências",
    corpo:
      "Os itens sem contagem final e as divergências sem resolução são cancelados e o inventário fecha. Os ajustes de estoque já feitos continuam valendo; os itens cancelados não mudam de saldo.",
    botao: "Encerrar inventário",
  },
  CANCELAR: {
    titulo: "Cancelar inventário",
    corpo:
      "Cancela o inventário e as tarefas abertas. Só é possível enquanto nenhum ajuste de estoque foi gravado; o estoque não muda.",
    botao: "Cancelar inventário",
  },
};

/**
 * Confirmação das ações de status. O servidor decide; quando ele pede mais
 * (motivo para a cobertura do GERAL) ou recusa com uma saída (pendências, ajuste
 * gravado), o diálogo muda para o próximo passo em vez de só mostrar o erro.
 */
export function AcaoInventarioDialog({ inventario, acao, onClose, onConcluido, texto: textoInicial }: Props) {
  const [acaoAtual, setAcaoAtual] = useState<AcaoStatusInventario | null>(acao);
  const [motivo, setMotivo] = useState("");
  const [cobertura, setCobertura] = useState<CoberturaGeral | null>(null);
  const [aviso, setAviso] = useState<string | null>(null);
  const [enviando, setEnviando] = useState(false);

  useEffect(() => {
    setAcaoAtual(acao);
    setMotivo("");
    setCobertura(null);
    setAviso(null);
  }, [acao, inventario?.id]);

  if (!inventario || !acaoAtual) return null;

  const texto = textoInicial && acaoAtual === acao ? textoInicial : TEXTO[acaoAtual];
  const pedeMotivo = acaoExigeMotivo(acaoAtual) || !!cobertura;
  const motivoOk = motivo.trim().length >= MOTIVO_MINIMO;
  const destrutiva = acaoAtual === "CANCELAR" || acaoAtual === "ENCERRAR";

  const trocarPara = (nova: AcaoStatusInventario, mensagem: string) => {
    setAcaoAtual(nova);
    setCobertura(null);
    setAviso(mensagem);
  };

  const enviar = async () => {
    if (pedeMotivo && !motivoOk) {
      toast.error(`Descreva o motivo (mínimo de ${MOTIVO_MINIMO} caracteres).`);
      return;
    }
    setEnviando(true);
    try {
      const r = await alterarStatusInventario(inventario.id, acaoAtual, pedeMotivo ? motivo : undefined);
      if (r.sucesso) {
        toast.success(r.mensagem || "Inventário atualizado.");
        onConcluido();
        onClose();
        return;
      }
      if (r.codigo === "COBERTURA_INCOMPLETA") {
        setCobertura(lerCobertura(r.dados));
        setAviso(r.mensagem);
        return;
      }
      if (r.codigo === "INVENTARIO_COM_PENDENCIAS" && acaoAtual === "FINALIZAR") {
        trocarPara("ENCERRAR", r.mensagem);
        return;
      }
      if (r.codigo === "INVENTARIO_COM_AJUSTE" && acaoAtual === "CANCELAR") {
        trocarPara("ENCERRAR", r.mensagem);
        return;
      }
      toast.error(r.mensagem || parseError(r, "inventario-status").title);
    } catch (err: unknown) {
      toast.error(parseError(err, "inventario-status").title);
    } finally {
      setEnviando(false);
    }
  };

  return (
    <Dialog open onOpenChange={(o) => !o && !enviando && onClose()}>
      <DialogContent className={cn("max-w-lg", PAINEL_CELULAR)}>
        <DialogHeader>
          <DialogTitle className="text-heading-sm">
            {cobertura ? "Finalizar com endereços não contados" : texto.titulo} · nº {inventario.numero}
          </DialogTitle>
          <DialogDescription className="text-body-sm">
            {cobertura ? "O saldo dos endereços não contados não muda. O motivo fica no histórico do inventário." : texto.corpo}
          </DialogDescription>
        </DialogHeader>

        {aviso && (
          <p role="status" className="rounded-md border border-warning/25 bg-warning/10 px-3 py-2 text-body-sm text-foreground">
            {aviso}
          </p>
        )}

        {cobertura && (
          <div className="flex flex-col gap-3">
            <dl className="grid grid-cols-3 gap-3 text-body-sm">
              <div>
                <dt className="text-caption text-muted-foreground">Endereços</dt>
                <dd className="font-medium tabular-nums">{fmtNumero(cobertura.enderecos_nao_visitados)}</dd>
              </div>
              <div>
                <dt className="text-caption text-muted-foreground">SKUs</dt>
                <dd className="font-medium tabular-nums">{fmtNumero(cobertura.skus_nao_visitados)}</dd>
              </div>
              <div>
                <dt className="text-caption text-muted-foreground">Unidades</dt>
                <dd className="font-medium tabular-nums">{fmtNumero(cobertura.unidades_nao_visitadas)}</dd>
              </div>
            </dl>
            {cobertura.amostra.length > 0 && (
              <div className="max-h-48 overflow-auto rounded-md border border-border">
                <table className="w-full text-body-sm">
                  <thead className="sticky top-0 bg-card">
                    <tr className="border-b border-border">
                      <th className="px-3 py-2 text-left text-caption font-medium text-muted-foreground">Endereço</th>
                      <th className="px-3 py-2 text-left text-caption font-medium text-muted-foreground">SKU</th>
                      <th className="px-3 py-2 text-right text-caption font-medium text-muted-foreground">Saldo</th>
                    </tr>
                  </thead>
                  <tbody>
                    {cobertura.amostra.map((a) => (
                      <tr key={`${a.endereco}-${a.sku}`} className="border-b border-border last:border-0">
                        <td className="px-3 py-2 font-mono">{a.endereco}</td>
                        <td className="px-3 py-2 font-mono">{a.sku}</td>
                        <td className="px-3 py-2 text-right tabular-nums">{fmtNumero(a.saldo)}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
            {cobertura.pares_nao_visitados > cobertura.amostra.length && (
              <p className="text-caption text-muted-foreground">
                Mostrando {fmtNumero(cobertura.amostra.length)} de {fmtNumero(cobertura.pares_nao_visitados)} endereço × SKU.
              </p>
            )}
          </div>
        )}

        {pedeMotivo && (
          <div className="flex flex-col gap-1">
            <Label htmlFor="acao-inventario-motivo" className="text-body-sm font-medium">Motivo</Label>
            <Textarea
              id="acao-inventario-motivo"
              value={motivo}
              onChange={(e) => setMotivo(e.target.value)}
              rows={3}
              maxLength={500}
              className="resize-none"
            />
            <p className="text-caption text-muted-foreground">Fica registrado no histórico do inventário, com seu nome e a hora.</p>
          </div>
        )}

        <DialogFooter className="gap-2">
          <Button variant="outline" disabled={enviando} onClick={onClose}>
            Voltar
          </Button>
          <Button
            variant={destrutiva ? "destructive" : "default"}
            disabled={enviando || (pedeMotivo && !motivoOk)}
            onClick={enviar}
          >
            {enviando && <Loader2 className="h-4 w-4 animate-spin" aria-hidden />}
            {cobertura ? "Finalizar assim mesmo" : texto.botao}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

export { ROTULO_ACAO };
