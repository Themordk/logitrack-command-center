import { useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { StatusPill, fmtNumero } from "@/components/ds";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Skeleton } from "@/components/ui/skeleton";
import { Sheet, SheetContent, SheetDescription, SheetHeader, SheetTitle } from "@/components/ui/sheet";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { cn } from "@/lib/utils";
import { formatDateTime, formatTime } from "@/utils/dateTime";
import {
  SITUACAO_ENDERECO, STATUS_ITEM, STATUS_RODADA, apuracaoKeys, fetchDetalheEndereco, resolverItem,
  rotuloEnderecoApuracao, textoTolerancia, type AcaoEndereco, type ItemDetalhe,
} from "@/modules/inventario/inventarioApuracao.service";
import { MotivoAcaoDialog } from "./MotivoAcaoDialog";

interface Props {
  inventarioId: string;
  enderecoId: string | null;
  podeAgir: boolean;
  onClose: () => void;
  onAcao: (acao: AcaoEndereco, enderecoId: string, rotulo: string) => void;
  onAlterou: () => void;
}

const n = (v: number | null | undefined) => (v == null ? "—" : fmtNumero(Number(v)));

/** Detalhe do endereço na apuração: saldo × contagens por item, rodadas e leituras. */
export function ApuracaoEnderecoSheet({ inventarioId, enderecoId, podeAgir, onClose, onAcao, onAlterou }: Props) {
  const [resolvendo, setResolvendo] = useState<ItemDetalhe | null>(null);
  const [quantidade, setQuantidade] = useState("");

  const detalhe = useQuery({
    queryKey: apuracaoKeys.endereco(inventarioId, enderecoId ?? ""),
    queryFn: () => fetchDetalheEndereco(inventarioId, enderecoId as string),
    enabled: !!enderecoId,
    staleTime: 0,
  });
  const d = detalhe.data;
  const rotulo = d ? rotuloEnderecoApuracao(d.endereco) : "";
  const sit = d ? SITUACAO_ENDERECO[d.situacao] : null;
  const itensAtuais = (d?.itens ?? []).filter((i) => !i.substituido);
  const itensAntigos = (d?.itens ?? []).filter((i) => i.substituido);
  const qtdResolver = Number(quantidade.replace(",", "."));

  return (
    <Sheet open={!!enderecoId} onOpenChange={(o) => !o && onClose()}>
      <SheetContent side="right" className="w-full overflow-y-auto sm:max-w-4xl">
        <SheetHeader className="text-left">
          <SheetTitle className="font-mono text-heading-sm">{rotulo || "Endereço"}</SheetTitle>
          <SheetDescription className="text-body-sm">
            {d ? textoTolerancia(d.modalidade_apuracao, Number(d.tolerancia_pct), Number(d.tolerancia_unidades)) : "Carregando…"}
          </SheetDescription>
        </SheetHeader>

        {detalhe.isLoading ? (
          <div className="mt-6 flex flex-col gap-3">
            <Skeleton className="h-8 w-48" />
            <Skeleton className="h-40 w-full" />
          </div>
        ) : detalhe.error ? (
          <p className="mt-6 text-body-sm text-danger">{(detalhe.error as Error).message}</p>
        ) : d ? (
          <div className="mt-4 flex flex-col gap-6">
            <div className="flex flex-wrap items-center gap-2">
              {sit && <StatusPill tone={sit.tom}>{sit.rotulo}</StatusPill>}
              {d.rodada_atual != null && <span className="text-body-sm text-muted-foreground">{d.rodada_atual}ª contagem</span>}
              {podeAgir && (
                <div className="ml-auto flex flex-wrap gap-2">
                  {d.pode_recontar && <Button size="sm" variant="outline" onClick={() => onAcao("RECONTAR", d.endereco.id, rotulo)}>Pedir recontagem</Button>}
                  {d.pode_aceitar && <Button size="sm" onClick={() => onAcao("ACEITAR", d.endereco.id, rotulo)}>Aceitar contagem</Button>}
                  {d.situacao === "ABERTO" && <Button size="sm" variant="outline" onClick={() => onAcao("FECHAR", d.endereco.id, rotulo)}>Fechar endereço</Button>}
                  {d.situacao === "CONCLUIDO" && <Button size="sm" variant="outline" onClick={() => onAcao("REABRIR", d.endereco.id, rotulo)}>Reabrir endereço</Button>}
                </div>
              )}
            </div>

            <section className="flex flex-col gap-2">
              <h3 className="text-heading-sm text-foreground">Itens</h3>
              {itensAtuais.length === 0 ? (
                <p className="text-body-sm text-muted-foreground">
                  Nenhum item ainda. Os itens aparecem quando o endereço é fechado: o que foi lido e o que tinha saldo.
                </p>
              ) : (
                <div className="overflow-x-auto rounded-lg border border-border">
                  <TabelaItens itens={itensAtuais} podeAgir={podeAgir} onResolver={(i) => { setResolvendo(i); setQuantidade(""); }} />
                </div>
              )}
              {itensAntigos.length > 0 && (
                <details className="rounded-lg border border-border p-3">
                  <summary className="cursor-pointer text-body-sm font-medium text-foreground">
                    Contagem substituída ({fmtNumero(itensAntigos.length)} item(ns))
                  </summary>
                  <div className="mt-2 overflow-x-auto">
                    <TabelaItens itens={itensAntigos} podeAgir={false} onResolver={() => {}} />
                  </div>
                </details>
              )}
            </section>

            <section className="flex flex-col gap-2">
              <h3 className="text-heading-sm text-foreground">Contagens e leituras</h3>
              {d.rodadas.map((r) => {
                const st = STATUS_RODADA[r.status];
                const ativas = r.partes.filter((p) => !p.desfeita);
                return (
                  <details key={r.rodada_id} className="rounded-lg border border-border p-3" open={r.status === "ABERTO"}>
                    <summary className="flex cursor-pointer flex-wrap items-center gap-2 text-body-sm">
                      <span className="font-medium text-foreground">{r.rodada}ª contagem</span>
                      {r.ciclo > 1 && <span className="text-muted-foreground">· reabertura {r.ciclo - 1}</span>}
                      <StatusPill tone={st.tom}>{st.rotulo}</StatusPill>
                      <span className="text-muted-foreground">
                        {r.operador ?? "—"} · {formatDateTime(r.aberto_em)}
                        {r.fechado_em ? ` → ${formatDateTime(r.fechado_em)}` : ""}
                      </span>
                      <span className="ml-auto tabular-nums text-muted-foreground">{fmtNumero(ativas.length)} leitura(s)</span>
                    </summary>
                    {(r.fechamento_origem === "SUPERVISOR" || r.motivo) && (
                      <p className="mt-2 text-body-sm text-muted-foreground">
                        {r.fechamento_origem === "SUPERVISOR" ? `Pelo supervisor ${r.fechado_por ?? ""}` : ""}{r.motivo ? ` · ${r.motivo}` : ""}
                      </p>
                    )}
                    {r.partes.length > 0 && (
                      <table className="mt-2 w-full text-body-sm">
                        <thead>
                          <tr className="border-b border-border">
                            <th className="py-1 pr-3 text-left text-caption font-medium text-muted-foreground">SKU</th>
                            <th className="py-1 pr-3 text-left text-caption font-medium text-muted-foreground">Embalagem</th>
                            <th className="py-1 pr-3 text-right text-caption font-medium text-muted-foreground">Unidades</th>
                            <th className="py-1 text-right text-caption font-medium text-muted-foreground">Hora</th>
                          </tr>
                        </thead>
                        <tbody>
                          {r.partes.map((p) => (
                            <tr key={p.parte_id} className={cn("border-b border-border last:border-0", p.desfeita && "text-muted-foreground line-through")}>
                              <td className="py-1 pr-3 font-mono">{p.sku}{p.lote ? ` · lote ${p.lote}` : ""}</td>
                              <td className="py-1 pr-3">{fmtNumero(p.quantidade_informada)} {p.embalagem ?? ""}</td>
                              <td className="py-1 pr-3 text-right tabular-nums">{fmtNumero(p.quantidade)}</td>
                              <td className="py-1 text-right tabular-nums">{formatTime(p.criado_em)}</td>
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    )}
                  </details>
                );
              })}
            </section>
          </div>
        ) : null}

        <MotivoAcaoDialog
          open={!!resolvendo}
          titulo={`Resolver ${resolvendo?.sku ?? ""}`}
          descricao="Informe a quantidade final deste item. O estoque é ajustado para ela."
          botao="Gravar quantidade final"
          onClose={() => setResolvendo(null)}
          onConfirmar={async (motivo) => {
            if (!resolvendo) return null;
            if (!Number.isFinite(qtdResolver) || qtdResolver < 0 || quantidade === "") return "Informe uma quantidade igual ou maior que zero.";
            const r = await resolverItem(resolvendo.tarefa_id, qtdResolver, motivo);
            if (!r.sucesso) return r.mensagem || "Não foi possível resolver o item.";
            onAlterou();
            void detalhe.refetch();
            return null;
          }}
        >
          {resolvendo && (
            <div className="flex flex-col gap-3">
              <dl className="grid grid-cols-4 gap-2 text-body-sm">
                <div><dt className="text-caption text-muted-foreground">Saldo</dt><dd className="tabular-nums">{n(resolvendo.saldo_sistema)}</dd></div>
                <div><dt className="text-caption text-muted-foreground">1ª</dt><dd className="tabular-nums">{n(resolvendo.contagem_1)}</dd></div>
                <div><dt className="text-caption text-muted-foreground">2ª</dt><dd className="tabular-nums">{n(resolvendo.contagem_2)}</dd></div>
                <div><dt className="text-caption text-muted-foreground">3ª</dt><dd className="tabular-nums">{n(resolvendo.contagem_3)}</dd></div>
              </dl>
              <div className="flex flex-col gap-1">
                <Label htmlFor="resolver-quantidade" className="text-body-sm font-medium">Quantidade final (unidades)</Label>
                <Input id="resolver-quantidade" inputMode="decimal" value={quantidade} onChange={(e) => setQuantidade(e.target.value)} className="h-9 w-40 tabular-nums" />
              </div>
            </div>
          )}
        </MotivoAcaoDialog>
      </SheetContent>
    </Sheet>
  );
}

function TabelaItens({ itens, podeAgir, onResolver }: { itens: ItemDetalhe[]; podeAgir: boolean; onResolver: (i: ItemDetalhe) => void }) {
  return (
    <Table>
      <TableHeader>
        <TableRow>
          <TableHead className="text-caption font-medium text-muted-foreground">Produto</TableHead>
          <TableHead className="text-right text-caption font-medium text-muted-foreground">Saldo</TableHead>
          <TableHead className="text-right text-caption font-medium text-muted-foreground">1ª</TableHead>
          <TableHead className="text-right text-caption font-medium text-muted-foreground">2ª</TableHead>
          <TableHead className="text-right text-caption font-medium text-muted-foreground">3ª</TableHead>
          <TableHead className="text-right text-caption font-medium text-muted-foreground">Final</TableHead>
          <TableHead className="text-right text-caption font-medium text-muted-foreground">Diferença</TableHead>
          <TableHead className="text-caption font-medium text-muted-foreground">Status</TableHead>
          <TableHead className="text-right text-caption font-medium text-muted-foreground"><span className="sr-only">Ações</span></TableHead>
        </TableRow>
      </TableHeader>
      <TableBody>
        {itens.map((i) => {
          const st = STATUS_ITEM[i.status] ?? { rotulo: i.status, tom: "neutral" as const };
          const dif = i.diferenca == null ? null : Number(i.diferenca);
          return (
            <TableRow key={i.tarefa_id} className="text-body-sm">
              <TableCell>
                <span className="font-mono font-medium">{i.sku}</span>
                <span className="block max-w-[180px] truncate text-caption text-muted-foreground">
                  {i.descricao ?? "—"}{i.lote ? ` · lote ${i.lote}` : ""}{i.hu ? ` · HU ${i.hu}` : ""}
                </span>
              </TableCell>
              <TableCell className="text-right tabular-nums">{n(i.saldo_sistema)}</TableCell>
              <TableCell className="text-right tabular-nums">{n(i.contagem_1)}</TableCell>
              <TableCell className="text-right tabular-nums">{n(i.contagem_2)}</TableCell>
              <TableCell className="text-right tabular-nums">{n(i.contagem_3)}</TableCell>
              <TableCell className="text-right font-medium tabular-nums">{n(i.valor_final)}</TableCell>
              <TableCell className={cn("text-right tabular-nums", dif != null && dif !== 0 ? "font-medium text-danger" : "text-muted-foreground")}>
                {dif == null ? "—" : `${dif > 0 ? "+" : ""}${fmtNumero(dif)}`}
              </TableCell>
              <TableCell><StatusPill tone={st.tom}>{st.rotulo}</StatusPill></TableCell>
              <TableCell className="text-right">
                {podeAgir && i.status === "DIVERGENTE" && (
                  <Button size="sm" variant="ghost" onClick={() => onResolver(i)}>Resolver</Button>
                )}
              </TableCell>
            </TableRow>
          );
        })}
      </TableBody>
    </Table>
  );
}
