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
import { useIsMobile } from "@/hooks/use-mobile";
import { formatDateTime, formatTime } from "@/utils/dateTime";
import {
  SITUACAO_ENDERECO, STATUS_ITEM, STATUS_RODADA, apuracaoKeys, fetchDetalheEndereco, resolverItem,
  rotuloEnderecoApuracao, textoTolerancia, type AcaoEndereco, type ItemDetalhe,
} from "@/modules/inventario/inventarioApuracao.service";
import {
  MOTIVO_DIFERENCA, controlaLoteOuValidade, resumoProduto, rotuloControle, type ProdutoResumo,
} from "@/modules/inventario/inventarioControle";
import { MotivoAcaoDialog } from "./MotivoAcaoDialog";
import { ResolverProdutoDialog } from "./ResolverProdutoDialog";
import { toast } from "sonner";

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
  const [resolvendoProduto, setResolvendoProduto] = useState<ProdutoResumo | null>(null);
  const [quantidade, setQuantidade] = useState("");
  const isMobile = useIsMobile();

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
                <div className="flex w-full flex-wrap gap-2 sm:ml-auto sm:w-auto [&>button]:max-sm:h-11 [&>button]:max-sm:flex-1">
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
              ) : isMobile ? (
                <CartoesItens itens={itensAtuais} produtos={d.produtos} podeAgir={podeAgir}
                  onResolver={(i) => { setResolvendo(i); setQuantidade(""); }}
                  onResolverProduto={setResolvendoProduto} />
              ) : (
                <div className="overflow-x-auto rounded-lg border border-border">
                  <TabelaItens itens={itensAtuais} produtos={d.produtos} podeAgir={podeAgir}
                    onResolver={(i) => { setResolvendo(i); setQuantidade(""); }}
                    onResolverProduto={setResolvendoProduto} />
                </div>
              )}
              {itensAntigos.length > 0 && (
                <details className="rounded-lg border border-border p-3">
                  <summary className="cursor-pointer text-body-sm font-medium text-foreground">
                    Contagem substituída ({fmtNumero(itensAntigos.length)} item(ns))
                  </summary>
                  <div className="mt-2 overflow-x-auto">
                    {isMobile
                      ? <CartoesItens itens={itensAntigos} produtos={[]} podeAgir={false} onResolver={() => {}} onResolverProduto={() => {}} />
                      : <TabelaItens itens={itensAntigos} produtos={[]} podeAgir={false} onResolver={() => {}} onResolverProduto={() => {}} />}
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
                    {r.partes.length > 0 && isMobile && (
                      <ul className="mt-2 divide-y divide-border text-body-sm">
                        {r.partes.map((p) => (
                          <li key={p.parte_id} className={cn("py-2", p.desfeita && "text-muted-foreground line-through")}>
                            <div className="flex items-baseline justify-between gap-2">
                              <span className="font-mono font-medium">{p.sku}</span>
                              <span className="tabular-nums">{fmtNumero(p.quantidade)} un</span>
                            </div>
                            <p className="text-caption text-muted-foreground tabular-nums">
                              {[p.zerado ? "Zerado na leitura" : `${fmtNumero(p.quantidade_informada)} ${p.embalagem ?? ""}`.trim(), rotuloControle(p), formatTime(p.criado_em)].filter(Boolean).join(" · ")}
                            </p>
                          </li>
                        ))}
                      </ul>
                    )}
                    {r.partes.length > 0 && !isMobile && (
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
                              <td className="py-1 pr-3">
                                <span className="font-mono">{p.sku}</span>
                                {rotuloControle(p) && <span className="block text-caption text-muted-foreground">{rotuloControle(p)}</span>}
                              </td>
                              <td className="py-1 pr-3">{p.zerado ? "Zerado na leitura" : `${fmtNumero(p.quantidade_informada)} ${p.embalagem ?? ""}`}</td>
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

        {resolvendoProduto && d && (
          <ResolverProdutoDialog
            key={resolvendoProduto.produto_id}
            inventarioId={inventarioId}
            enderecoId={d.endereco.id}
            produto={resolvendoProduto}
            itens={itensAtuais.filter((i) => i.produto_id === resolvendoProduto.produto_id)}
            onClose={() => setResolvendoProduto(null)}
            onResolvido={(msg) => {
              toast.success(msg);
              onAlterou();
              void detalhe.refetch();
            }}
          />
        )}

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
            if (r.mensagem) toast.success(r.mensagem);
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

interface TabelaProps {
  itens: ItemDetalhe[];
  /** Resumo por produto do banco (ordem e motivo); vazio = lista simples (contagem substituída). */
  produtos: ProdutoResumo[];
  podeAgir: boolean;
  onResolver: (i: ItemDetalhe) => void;
  onResolverProduto: (p: ProdutoResumo) => void;
}

const COLUNAS = 9;

/**
 * Itens do endereço. Produto que controla lote ou validade vira um grupo: uma linha de resumo com o
 * motivo da diferença ("Mesma quantidade; validade 01/01/2027 → 01/05/2027") e o Resolver do produto,
 * e embaixo uma linha por lote/validade. Produto só por unidade continua numa linha, com Resolver nela.
 */
function TabelaItens({ itens, produtos, podeAgir, onResolver, onResolverProduto }: TabelaProps) {
  const { porProduto, ordem, resumo } = agruparPorProduto(itens, produtos);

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
        {ordem.map((produtoId) => {
          const linhas = porProduto.get(produtoId) ?? [];
          const p = resumo.get(produtoId);
          const agrupar = controlaLoteOuValidade(linhas[0]?.tipo_controle ?? p?.tipo_controle) && produtos.length > 0;
          if (!agrupar) {
            return linhas.map((i) => (
              <LinhaItem key={i.tarefa_id} i={i} podeResolver={podeAgir && i.status === "DIVERGENTE"} onResolver={onResolver}
                titulo={<>
                  <span className="font-mono font-medium">{i.sku}</span>
                  <span className="block max-w-[220px] truncate text-caption text-muted-foreground">
                    {[i.descricao ?? "—", rotuloControle(i)].filter(Boolean).join(" · ")}
                  </span>
                </>} />
            ));
          }
          const primeiro = linhas[0];
          return [
            <TableRow key={`p-${produtoId}`} className="bg-muted/30 hover:bg-muted/30">
              <TableCell colSpan={COLUNAS} className="py-2">
                {/* No celular a tabela rola para o lado: o resumo fica preso à esquerda, na largura da tela */}
                <div className="sticky left-0 max-w-[calc(100vw-5rem)] sm:max-w-none">
                <div className="flex flex-wrap items-center gap-2">
                  <span className="font-mono text-body-sm font-medium text-foreground">{primeiro.sku}</span>
                  <span className="min-w-0 max-w-[260px] truncate text-body-sm text-muted-foreground">{primeiro.descricao ?? ""}</span>
                  {p?.motivos.map((m) => (
                    <StatusPill key={m} tone={MOTIVO_DIFERENCA[m].tom}>{MOTIVO_DIFERENCA[m].rotulo}</StatusPill>
                  ))}
                  {podeAgir && (p?.linhas_divergentes ?? 0) > 0 && p && (
                    <Button size="sm" variant="outline" className="ml-auto" onClick={() => onResolverProduto(p)}>Resolver produto</Button>
                  )}
                </div>
                {p && <p className="mt-1 text-body-sm text-foreground tabular-nums">{resumoProduto(p)}</p>}
                </div>
              </TableCell>
            </TableRow>,
            ...linhas.map((i) => (
              <LinhaItem key={i.tarefa_id} i={i} podeResolver={false} onResolver={onResolver}
                titulo={<span className="block pl-3 text-body-sm text-foreground">
                  {rotuloControle(i) || "Sem lote e validade"}
                  {i.origem === "SUPERVISOR" && <span className="block text-caption text-muted-foreground">Incluída pelo supervisor</span>}
                </span>} />
            )),
          ];
        })}
      </TableBody>
    </Table>
  );
}

function LinhaItem({ i, titulo, podeResolver, onResolver }: {
  i: ItemDetalhe; titulo: React.ReactNode; podeResolver: boolean; onResolver: (i: ItemDetalhe) => void;
}) {
  const st = STATUS_ITEM[i.status] ?? { rotulo: i.status, tom: "neutral" as const };
  const dif = i.diferenca == null ? null : Number(i.diferenca);
  return (
    <TableRow className="text-body-sm">
      <TableCell>{titulo}</TableCell>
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
        {podeResolver && <Button size="sm" variant="ghost" onClick={() => onResolver(i)}>Resolver</Button>}
      </TableCell>
    </TableRow>
  );
}

/** Agrupa os itens por produto na ordem do resumo do banco (mais caro primeiro). */
function agruparPorProduto(itens: ItemDetalhe[], produtos: ProdutoResumo[]) {
  const porProduto = new Map<string, ItemDetalhe[]>();
  for (const i of itens) porProduto.set(i.produto_id, [...(porProduto.get(i.produto_id) ?? []), i]);
  const ordem = [
    ...produtos.map((p) => p.produto_id).filter((id) => porProduto.has(id)),
    ...[...porProduto.keys()].filter((id) => !produtos.some((p) => p.produto_id === id)),
  ];
  return { porProduto, ordem, resumo: new Map(produtos.map((p) => [p.produto_id, p])) };
}

/** Saldo, contagens, final e diferença de uma linha, em 4 colunas (cartão do celular). */
function NumerosItem({ i }: { i: ItemDetalhe }) {
  const dif = i.diferenca == null ? null : Number(i.diferenca);
  const contagens = [i.contagem_1, i.contagem_2, i.contagem_3].filter((c) => c != null);
  return (
    <dl className="grid grid-cols-4 gap-2 text-body-sm">
      <div><dt className="text-caption text-muted-foreground">Saldo</dt><dd className="tabular-nums">{n(i.saldo_sistema)}</dd></div>
      <div><dt className="text-caption text-muted-foreground">Contagens</dt><dd className="tabular-nums">{contagens.length ? contagens.map((c) => n(c)).join(" / ") : "—"}</dd></div>
      <div><dt className="text-caption text-muted-foreground">Final</dt><dd className="font-medium tabular-nums">{n(i.valor_final)}</dd></div>
      <div>
        <dt className="text-caption text-muted-foreground">Diferença</dt>
        <dd className={cn("tabular-nums", dif != null && dif !== 0 ? "font-medium text-danger" : "text-muted-foreground")}>
          {dif == null ? "—" : `${dif > 0 ? "+" : ""}${fmtNumero(dif)}`}
        </dd>
      </div>
    </dl>
  );
}

/**
 * Celular: os mesmos itens da tabela em cartões. Produto com lote ou validade vira um cartão com o
 * motivo e "Resolver produto", e uma faixa por lote/validade; produto só por unidade, um cartão com Resolver.
 */
function CartoesItens({ itens, produtos, podeAgir, onResolver, onResolverProduto }: TabelaProps) {
  const { porProduto, ordem, resumo } = agruparPorProduto(itens, produtos);
  return (
    <ul className="flex flex-col gap-2" aria-label="Itens do endereço">
      {ordem.map((produtoId) => {
        const linhas = porProduto.get(produtoId) ?? [];
        const p = resumo.get(produtoId);
        const primeiro = linhas[0];
        const agrupar = controlaLoteOuValidade(primeiro?.tipo_controle ?? p?.tipo_controle) && produtos.length > 0;
        if (!agrupar) {
          return linhas.map((i) => {
            const st = STATUS_ITEM[i.status] ?? { rotulo: i.status, tom: "neutral" as const };
            return (
              <li key={i.tarefa_id} className="space-y-2 rounded-lg border border-border bg-card p-3">
                <div className="flex items-center gap-2">
                  <span className="min-w-0 flex-1 truncate font-mono text-body font-medium text-foreground">{i.sku}</span>
                  <StatusPill tone={st.tom}>{st.rotulo}</StatusPill>
                </div>
                <p className="truncate text-body-sm text-muted-foreground">
                  {[i.descricao ?? "—", rotuloControle(i)].filter(Boolean).join(" · ")}
                </p>
                <NumerosItem i={i} />
                {podeAgir && i.status === "DIVERGENTE" && (
                  <Button variant="outline" className="h-11 w-full" onClick={() => onResolver(i)}>Resolver</Button>
                )}
              </li>
            );
          });
        }
        return (
          <li key={`p-${produtoId}`} className="space-y-2 rounded-lg border border-border bg-card p-3">
            <div className="flex items-center gap-2">
              <span className="font-mono text-body font-medium text-foreground">{primeiro.sku}</span>
              <span className="min-w-0 flex-1 truncate text-body-sm text-muted-foreground">{primeiro.descricao ?? ""}</span>
            </div>
            {p && p.motivos.length > 0 && (
              <div className="flex flex-wrap gap-1">
                {p.motivos.map((m) => <StatusPill key={m} tone={MOTIVO_DIFERENCA[m].tom}>{MOTIVO_DIFERENCA[m].rotulo}</StatusPill>)}
              </div>
            )}
            {p && <p className="text-body-sm text-foreground tabular-nums">{resumoProduto(p)}</p>}
            <ul className="divide-y divide-border rounded-md border border-border">
              {linhas.map((i) => {
                const st = STATUS_ITEM[i.status] ?? { rotulo: i.status, tom: "neutral" as const };
                return (
                  <li key={i.tarefa_id} className="space-y-2 p-3">
                    <div className="flex items-start gap-2">
                      <span className="min-w-0 flex-1 text-body-sm text-foreground">
                        {rotuloControle(i) || "Sem lote e validade"}
                        {i.origem === "SUPERVISOR" && <span className="block text-caption text-muted-foreground">Incluída pelo supervisor</span>}
                      </span>
                      <StatusPill tone={st.tom}>{st.rotulo}</StatusPill>
                    </div>
                    <NumerosItem i={i} />
                  </li>
                );
              })}
            </ul>
            {podeAgir && (p?.linhas_divergentes ?? 0) > 0 && p && (
              <Button variant="outline" className="h-11 w-full" onClick={() => onResolverProduto(p)}>Resolver produto</Button>
            )}
          </li>
        );
      })}
    </ul>
  );
}
