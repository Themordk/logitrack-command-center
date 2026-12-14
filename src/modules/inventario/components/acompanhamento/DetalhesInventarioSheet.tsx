import { Button } from "@/components/ui/button";
import { Sheet, SheetContent, SheetDescription, SheetHeader, SheetTitle } from "@/components/ui/sheet";
import { formatDateTime } from "@/utils/dateTime";
import { MODALIDADE_ROTULO, textoTolerancia } from "../../inventarioApuracao.service";
import { textoEscopo } from "../../inventarioEndereco.service";
import type { CabecalhoInventario } from "../../inventarioAcompanhamento.service";

interface Props {
  aberto: boolean;
  inv: CabecalhoInventario | undefined;
  podeMudarRecontagem: boolean;
  onMudarRecontagem: () => void;
  onClose: () => void;
}

const EXECUCAO: Record<string, string> = { ATUALIZACAO: "Atualização de estoque", AUDITORIA: "Auditoria (não muda o estoque)" };

/** Configuração do inventário: sai da tela principal e fica aqui, sob demanda. */
export function DetalhesInventarioSheet({ aberto, inv, podeMudarRecontagem, onMudarRecontagem, onClose }: Props) {
  const linhas: { rotulo: string; valor: React.ReactNode }[] = inv ? [
    { rotulo: "Escopo", valor: textoEscopo(inv.escopo) || inv.tipo_inventario },
    { rotulo: "Armazém", valor: inv.armazem ?? "—" },
    { rotulo: "Execução", valor: EXECUCAO[inv.tipo_execucao] ?? inv.tipo_execucao },
    { rotulo: "Apuração", valor: `${MODALIDADE_ROTULO[inv.modalidade_apuracao]} · ${textoTolerancia(inv.modalidade_apuracao, Number(inv.tolerancia_pct), Number(inv.tolerancia_unidades))}` },
    {
      rotulo: "Recontagem",
      valor: (
        <span className="flex flex-wrap items-center gap-2">
          {inv.permite_mesmo_operador_recontagem ? "O mesmo operador pode recontar" : "Feita por outro operador"}
          {podeMudarRecontagem && <Button variant="link" size="sm" className="h-auto p-0" onClick={onMudarRecontagem}>Mudar</Button>}
        </span>
      ),
    },
    { rotulo: "Criado", valor: `${formatDateTime(inv.criado_em)}${inv.criado_por ? ` · ${inv.criado_por}` : ""}` },
    { rotulo: "Contagem encerrada", valor: inv.contagem_encerrada_em ? `${formatDateTime(inv.contagem_encerrada_em)}${inv.contagem_encerrada_por ? ` · ${inv.contagem_encerrada_por}` : ""}` : "—" },
    ...(inv.descricao ? [{ rotulo: "Descrição", valor: inv.descricao }] : []),
    ...(inv.observacao ? [{ rotulo: "Observação", valor: inv.observacao }] : []),
  ] : [];

  return (
    <Sheet open={aberto} onOpenChange={(o) => !o && onClose()}>
      <SheetContent side="right" className="w-full overflow-y-auto sm:max-w-md">
        <SheetHeader className="text-left">
          <SheetTitle className="text-heading-sm">Detalhes do inventário{inv ? ` nº ${inv.numero}` : ""}</SheetTitle>
          <SheetDescription className="text-body-sm">Como este inventário foi configurado.</SheetDescription>
        </SheetHeader>
        <dl className="mt-6 divide-y divide-border">
          {linhas.map((l) => (
            <div key={l.rotulo} className="flex flex-col gap-1 py-3">
              <dt className="text-caption font-medium text-muted-foreground">{l.rotulo}</dt>
              <dd className="text-body text-foreground">{l.valor}</dd>
            </div>
          ))}
        </dl>
      </SheetContent>
    </Sheet>
  );
}
