import { useMemo, useState } from "react";
import { Plus } from "lucide-react";
import { fmtNumero } from "@/components/ds";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import type { ItemDetalhe } from "@/modules/inventario/inventarioApuracao.service";
import {
  conferirLinhasResolver, resolverProduto, resumoProduto, rotuloControle, totalLinhas,
  type LinhaResolver, type ProdutoResumo,
} from "@/modules/inventario/inventarioControle";
import { MotivoAcaoDialog } from "./MotivoAcaoDialog";

interface Props {
  inventarioId: string;
  enderecoId: string;
  produto: ProdutoResumo | null;
  /** Linhas atuais do produto no endereço (as com diferença viram campos; as concluídas só aparecem). */
  itens: ItemDetalhe[];
  onClose: () => void;
  onResolvido: (mensagem: string) => void;
}

const n = (v: number | null | undefined) => (v == null ? "—" : fmtNumero(Number(v)));
const difTexto = (v: number) => (v > 0 ? `+${fmtNumero(v)}` : v < 0 ? `−${fmtNumero(Math.abs(v))}` : "0");

let seq = 0;
const novaChave = () => `nova-${++seq}`;

/**
 * Resolver do produto inteiro no endereço (produto com lote ou validade): uma quantidade final por
 * linha com diferença e, se o certo não estiver na lista, uma linha nova com lote/fabricação/validade.
 * Grava tudo de uma vez em rpc_inventario_resolver_produto, com um motivo.
 */
export function ResolverProdutoDialog({ inventarioId, enderecoId, produto, itens, onClose, onResolvido }: Props) {
  const divergentes = useMemo(() => itens.filter((i) => i.status === "DIVERGENTE"), [itens]);
  const concluidas = useMemo(() => itens.filter((i) => i.status !== "DIVERGENTE"), [itens]);
  // Montado com key = produto: as quantidades começam na última contagem e não são apagadas quando a tela atualiza
  const [linhas, setLinhas] = useState<LinhaResolver[]>(() => divergentes.map((i) => ({
    chave: i.tarefa_id, tarefa_id: i.tarefa_id, lote: i.lote ?? "", fabricacao: i.fabricacao ?? "", validade: i.validade ?? "",
    quantidade: i.ultima_contagem == null ? "" : String(i.ultima_contagem).replace(".", ","),
  })));

  if (!produto) return null;
  const tipo = produto.tipo_controle;
  const novas = linhas.filter((l) => !l.tarefa_id);
  const saldoDivergentes = divergentes.reduce((s, i) => s + Number(i.saldo_sistema ?? 0), 0);
  const finalConcluidas = concluidas.reduce((s, i) => s + Number(i.valor_final ?? 0), 0);
  const saldoTotal = saldoDivergentes + concluidas.reduce((s, i) => s + Number(i.saldo_sistema ?? 0), 0);
  const totalFinal = totalLinhas(linhas) + finalConcluidas;

  const mudar = (chave: string, campo: keyof LinhaResolver, valor: string) =>
    setLinhas((ls) => ls.map((l) => (l.chave === chave ? { ...l, [campo]: valor } : l)));

  return (
    <MotivoAcaoDialog
      open={!!produto}
      className="max-h-[90vh] max-w-2xl overflow-y-auto"
      titulo={`Resolver ${produto.sku}`}
      descricao="Informe a quantidade final de cada lote e validade. O estoque do endereço fica com essas quantidades."
      botao="Gravar quantidades"
      onClose={onClose}
      onConfirmar={async (motivo) => {
        const erro = conferirLinhasResolver(linhas, tipo);
        if (erro) return erro;
        const r = await resolverProduto(inventarioId, enderecoId, produto.produto_id, linhas, motivo);
        if (!r.sucesso) return r.mensagem || "Não foi possível resolver o produto.";
        onResolvido(r.mensagem);
        return null;
      }}
    >
      <div className="flex flex-col gap-4">
        <p className="text-body-sm text-muted-foreground">
          {produto.descricao ? `${produto.descricao} · ` : ""}{resumoProduto(produto)}
        </p>

        <ul className="flex flex-col divide-y divide-border rounded-lg border border-border" aria-label="Linhas com diferença">
          {linhas.filter((l) => l.tarefa_id).map((l) => {
            const it = divergentes.find((i) => i.tarefa_id === l.tarefa_id);
            return (
              <li key={l.chave} className="grid grid-cols-1 items-center gap-2 p-3 sm:grid-cols-[1fr_auto]">
                <div className="min-w-0">
                  <p className="break-words text-body-sm font-medium text-foreground">{rotuloControle(l) || "Sem lote e validade"}</p>
                  <p className="text-caption text-muted-foreground tabular-nums">
                    Sistema {n(it?.saldo_sistema)} · contado {n(it?.ultima_contagem)}
                    {it?.origem === "SUPERVISOR" ? " · incluída pelo supervisor" : ""}
                  </p>
                </div>
                <div className="flex flex-col gap-1">
                  <Label htmlFor={`final-${l.chave}`} className="text-caption text-muted-foreground">Final</Label>
                  <Input id={`final-${l.chave}`} inputMode="decimal" value={l.quantidade}
                    onChange={(e) => mudar(l.chave, "quantidade", e.target.value)} className="h-9 w-32 text-right tabular-nums" />
                </div>
              </li>
            );
          })}
          {novas.map((l) => (
            <li key={l.chave} className="flex flex-col gap-2 p-3">
              <div className="flex items-center justify-between gap-2">
                <p className="text-body-sm font-medium text-foreground">Nova linha</p>
                <Button size="sm" variant="ghost" onClick={() => setLinhas((ls) => ls.filter((x) => x.chave !== l.chave))}>Remover</Button>
              </div>
              <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
                <div className="flex flex-col gap-1">
                  <Label htmlFor={`lote-${l.chave}`} className="text-caption text-muted-foreground">{tipo === "LOTE" ? "Lote" : "Lote (se tiver)"}</Label>
                  <Input id={`lote-${l.chave}`} value={l.lote} onChange={(e) => mudar(l.chave, "lote", e.target.value)} className="h-9 font-mono" />
                </div>
                <div className="flex flex-col gap-1">
                  <Label htmlFor={`fab-${l.chave}`} className="text-caption text-muted-foreground">Fabricação</Label>
                  <Input id={`fab-${l.chave}`} type="date" value={l.fabricacao} onChange={(e) => mudar(l.chave, "fabricacao", e.target.value)} className="h-9" />
                </div>
                <div className="flex flex-col gap-1">
                  <Label htmlFor={`val-${l.chave}`} className="text-caption text-muted-foreground">Validade</Label>
                  <Input id={`val-${l.chave}`} type="date" value={l.validade} onChange={(e) => mudar(l.chave, "validade", e.target.value)} className="h-9" />
                </div>
                <div className="flex flex-col gap-1">
                  <Label htmlFor={`final-${l.chave}`} className="text-caption text-muted-foreground">Quantidade</Label>
                  <Input id={`final-${l.chave}`} inputMode="decimal" value={l.quantidade}
                    onChange={(e) => mudar(l.chave, "quantidade", e.target.value)} className="h-9 text-right tabular-nums" />
                </div>
              </div>
            </li>
          ))}
        </ul>

        <div className="flex flex-wrap items-center justify-between gap-2">
          <Button size="sm" variant="outline"
            onClick={() => setLinhas((ls) => [...ls, { chave: novaChave(), lote: "", fabricacao: "", validade: "", quantidade: "" }])}>
            <Plus className="h-4 w-4" aria-hidden /> Adicionar lote ou validade
          </Button>
          <p className="text-body-sm text-foreground tabular-nums">
            Total final {fmtNumero(totalFinal)} · sistema {fmtNumero(saldoTotal)} ({difTexto(totalFinal - saldoTotal)})
          </p>
        </div>

        {concluidas.length > 0 && (
          <p className="text-caption text-muted-foreground">
            Já conferidas: {concluidas.map((i) => `${rotuloControle(i) || "sem lote e validade"} = ${n(i.valor_final)}`).join("; ")}
          </p>
        )}
      </div>
    </MotivoAcaoDialog>
  );
}
