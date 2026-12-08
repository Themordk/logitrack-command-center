import { Loader2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { PAINEL_CELULAR, StatusPill } from "@/components/ds";
import { ChipPendenciaPicking } from "@/components/movimentos/ChipPendenciaPicking";
import { cn } from "@/lib/utils";
import { formatDate } from "@/utils/dateTime";
import type { AvisoLiberacao } from "@/lib/pendenciasPicking.types";
import {
  ehEnderecoBloqueado, ehSaldoInsuficientePicking, ehSemPickingMapeado, ehShelfLifeInsuficiente,
  normalizarTipoOcorrencia, rotuloOcorrencia, tomOcorrencia,
  type LiberarOndaResultado, type OcorrenciaLiberacao,
} from "@/lib/ondaLiberacao";

const fmt = (n: number | null | undefined) => (n == null ? "—" : Number(n).toLocaleString("pt-BR"));

interface Props {
  resultado: LiberarOndaResultado | null;
  aberto: boolean;
  onFechar: () => void;
  /** Chave "onda:produto" dos abastecimentos já gerados nesta sessão. */
  abastecidos: ReadonlySet<string>;
  movId: string | null;
  carregandoPulmao: boolean;
  abastecendoProduto: string | null;
  podeAbastecer: boolean;
  corteRestrito: boolean;
  podeMapearPicking: boolean;
  podeVerTiposSaida: boolean;
  onAbastecer: (item: OcorrenciaLiberacao | AvisoLiberacao) => void;
  onCortar: (item: OcorrenciaLiberacao) => void;
  onMapearPicking: (produtoId: string) => void;
  onAbastecimentoPreventivo: () => void;
  onLiberarMesmoAssim: () => void;
}

/**
 * Pendências da liberação da onda (avisos de picking/saldo, ocorrências que
 * impediram a liberação e o formato antigo por itens), em linhas que cabem no
 * celular. Abastecer, cortar e mapear picking seguem as permissões da tela.
 */
export function LiberarOndaResultadoDialog(p: Props) {
  const r = p.resultado;
  const ocorrencias = r?.ocorrencias ?? [];
  const avisos = r?.sucesso ? r.avisos ?? [] : [];
  const itensLegado = ocorrencias.length === 0 ? r?.itens ?? [] : [];
  const todasShelfLife = ocorrencias.length > 0 && ocorrencias.every((o) => ehShelfLifeInsuficiente(o.tipo));
  const precisaTipoSaida = !r?.sucesso && r?.libera_sem_saldo_picking === false
    && ocorrencias.some((o) => ["SEM_ESTOQUE_DISPONIVEL", "PICKING_INVALIDO"].includes(normalizarTipoOcorrencia(o.tipo)));
  const abastecido = (produtoId?: string) => !!produtoId && p.abastecidos.has(`${p.movId}:${produtoId}`);

  const acaoSaldo = (item: OcorrenciaLiberacao) => {
    if (p.carregandoPulmao || item.saldo_pulmao === undefined) {
      return p.carregandoPulmao ? <Loader2 className="h-4 w-4 animate-spin text-muted-foreground" aria-label="Consultando pulmão" /> : null;
    }
    if (abastecido(item.produto_id)) return <span className="text-body-sm text-muted-foreground">Abastecimento gerado</span>;
    if ((item.saldo_pulmao ?? 0) > 0) {
      const motivo = !p.podeAbastecer ? "Seu perfil não tem permissão para abastecer." : !item.endereco_picking_id ? "Produto sem picking mapeado." : null;
      return (
        <div className="flex flex-col items-end gap-1">
          <Button size="sm" variant="outline" className="max-sm:h-11" disabled={!!motivo || !!p.abastecendoProduto} onClick={() => p.onAbastecer(item)}>
            {p.abastecendoProduto === item.produto_id && <Loader2 className="animate-spin" aria-hidden="true" />}
            Abastecer
          </Button>
          {motivo && <span className="text-caption text-muted-foreground">{motivo}</span>}
        </div>
      );
    }
    if (p.corteRestrito) return <span className="text-caption text-muted-foreground">Corte restrito ao supervisor</span>;
    return <Button size="sm" variant="outline" className="max-sm:h-11 text-danger hover:text-danger" onClick={() => p.onCortar(item)}>Cortar</Button>;
  };

  return (
    <Dialog open={p.aberto} onOpenChange={(v) => { if (!v) p.onFechar(); }}>
      <DialogContent className={cn("max-h-[90vh] max-w-3xl overflow-y-auto", PAINEL_CELULAR)}>
        <DialogHeader className="text-left">
          <DialogTitle className="text-heading-sm">{r?.sucesso ? "Onda liberada com pendências" : "Não foi possível liberar a onda"}</DialogTitle>
          {r?.mensagem && <DialogDescription className="text-body-sm">{r.mensagem}</DialogDescription>}
        </DialogHeader>

        {avisos.length > 0 && (
          <section className="space-y-2">
            <h3 className="text-body-sm font-medium text-foreground">Itens com pendência ({avisos.length})</h3>
            <ul className="divide-y divide-border rounded-lg border border-border">
              {avisos.map((a, i) => (
                <li key={`${a.produto_id}-${i}`} className="flex flex-col gap-2 p-3 sm:flex-row sm:items-start">
                  <div className="min-w-0 flex-1 space-y-1">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="font-mono text-body-sm font-medium">{a.sku}</span>
                      <ChipPendenciaPicking situacao={a.tipo} />
                    </div>
                    <p className="line-clamp-2 text-body-sm text-foreground">{a.descricao}</p>
                    <p className="text-caption tabular-nums text-muted-foreground">
                      Picking <span className="font-mono">{a.endereco_picking || "—"}</span> · Faltam <span className="text-danger">{fmt(a.qtd_faltante)}</span> · Pulmão {fmt(a.saldo_pulmao)}
                    </p>
                  </div>
                  <div className="sm:shrink-0">
                    {ehSemPickingMapeado(a.tipo)
                      ? a.tarefa_sem_endereco
                        ? <Button size="sm" variant="outline" className="max-sm:h-11" disabled={!p.podeMapearPicking} onClick={() => p.onMapearPicking(a.produto_id)}>Mapear picking</Button>
                        : <span className="text-caption text-muted-foreground">Tarefa no endereço com saldo</span>
                      : a.abastecimento_id || abastecido(a.produto_id)
                        ? <span className="text-body-sm text-muted-foreground">Abastecimento gerado</span>
                        : a.saldo_pulmao > 0
                          ? acaoSaldo({ ...a, saldo_pulmao: a.saldo_pulmao } as unknown as OcorrenciaLiberacao)
                          : <span className="text-body-sm text-danger">Sem saldo no pulmão</span>}
                  </div>
                </li>
              ))}
            </ul>
          </section>
        )}

        {ocorrencias.length > 0 && (
          <section className="space-y-2">
            <h3 className="text-body-sm font-medium text-foreground">Ocorrências ({ocorrencias.length})</h3>
            <ul className="divide-y divide-border rounded-lg border border-border">
              {ocorrencias.map((o, i) => (
                <li key={i} className="flex flex-col gap-2 p-3 sm:flex-row sm:items-start">
                  <div className="min-w-0 flex-1 space-y-1">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="font-mono text-body-sm font-medium">{o.sku || "—"}</span>
                      <StatusPill tone={tomOcorrencia(o.tipo)}>{rotuloOcorrencia(o.tipo)}</StatusPill>
                    </div>
                    {o.descricao && <p className="line-clamp-2 text-body-sm text-foreground">{o.descricao}</p>}
                    {ehSaldoInsuficientePicking(o.tipo) && !p.carregandoPulmao && o.saldo_pulmao !== undefined && (
                      <p className="text-caption tabular-nums text-muted-foreground">Pulmão {fmt(o.saldo_pulmao)}</p>
                    )}
                    {ehEnderecoBloqueado(o.tipo) && (o.enderecos_bloqueados?.length ?? 0) > 0 && (
                      <ul className="space-y-1">
                        {o.enderecos_bloqueados!.map((e, j) => (
                          <li key={j} className="flex flex-wrap items-center gap-2 text-caption">
                            <span className="font-mono text-foreground">{e.codigo}</span>
                            <StatusPill tone={e.situacao === "BLOQUEADO_INVENTARIO" ? "warning" : "danger"} dot={false}>
                              {e.situacao === "BLOQUEADO_INVENTARIO" ? "Inventário" : "Bloqueado"}
                            </StatusPill>
                            <span className="tabular-nums text-muted-foreground">Saldo {fmt(e.saldo_disponivel)}</span>
                          </li>
                        ))}
                      </ul>
                    )}
                    {ehShelfLifeInsuficiente(o.tipo) && (
                      <div className="space-y-1 text-caption">
                        <p className="tabular-nums text-muted-foreground">
                          Exigido {fmt(o.shelf_exigido)} dias · Disponível <span className="text-danger">{fmt(o.shelf_disponivel)} dias</span>
                        </p>
                        {(o.lotes_disponiveis?.length ?? 0) > 0 && (
                          <ul className="space-y-0.5">
                            {o.lotes_disponiveis!.map((l, j) => (
                              <li key={j} className="tabular-nums text-muted-foreground">
                                <span className="font-mono text-foreground">{l.lote || "—"}</span> · val. {formatDate(l.validade)} ·{" "}
                                <span className={l.dias_rest < (o.shelf_exigido || 0) ? "text-danger" : "text-foreground"}>{fmt(l.dias_rest)} dias</span>
                                {" "}· {fmt(l.qtd_disp)} un · <span className="font-mono">{l.endereco}</span>
                              </li>
                            ))}
                          </ul>
                        )}
                      </div>
                    )}
                  </div>
                  {ehSaldoInsuficientePicking(o.tipo) && <div className="sm:shrink-0">{acaoSaldo(o)}</div>}
                </li>
              ))}
            </ul>
          </section>
        )}

        {itensLegado.length > 0 && r && (
          <section className="space-y-2">
            <h3 className="text-body-sm font-medium text-foreground">Itens ({itensLegado.length})</h3>
            <ul className="divide-y divide-border rounded-lg border border-border">
              {itensLegado.map((it, i) => (
                <li key={i} className="flex flex-col gap-2 p-3 sm:flex-row sm:items-start">
                  <div className="min-w-0 flex-1 space-y-1">
                    <span className="font-mono text-body-sm font-medium">{it.sku || "—"}</span>
                    <p className="line-clamp-2 text-body-sm text-foreground">{it.descricao}</p>
                    {ehSaldoInsuficientePicking(r.tipo_ocorrencia) && (
                      <p className="text-caption tabular-nums text-muted-foreground">
                        Esperada {fmt(it.qtd_esperada)} · Picking <span className="font-mono">{it.endereco_picking || "—"}</span> com{" "}
                        <span className="text-danger">{fmt(it.saldo_picking ?? 0)}</span>
                        {!p.carregandoPulmao && it.saldo_pulmao !== undefined && <> · Pulmão {fmt(it.saldo_pulmao)}</>}
                      </p>
                    )}
                    {r.tipo_ocorrencia === "sem_picking" && <p className="text-caption text-danger">Sem endereço de picking</p>}
                    {r.tipo_ocorrencia === "sem_estoque_pulmao" && (
                      <p className="text-caption text-danger">Sem estoque no pulmão · esperada {fmt(it.qtd_esperada)}</p>
                    )}
                  </div>
                  {ehSaldoInsuficientePicking(r.tipo_ocorrencia) && <div className="sm:shrink-0">{acaoSaldo(it)}</div>}
                </li>
              ))}
            </ul>
          </section>
        )}

        {precisaTipoSaida && (
          <p className="text-body-sm text-muted-foreground">
            Para liberar mesmo assim, ative “Libera sem saldo no picking” no tipo de saída.
            {p.podeVerTiposSaida && (
              <Button variant="link" size="sm" className="h-auto px-1" onClick={() => { window.location.hash = "#/dados-mestres/tipos-saida"; }}>Abrir tipos de saída</Button>
            )}
          </p>
        )}

        {todasShelfLife && (
          <p className="text-body-sm text-muted-foreground">
            Todos os produtos estão com shelf life abaixo do exigido pelo cliente. Liberar mesmo assim cria as tarefas com o estoque disponível.
          </p>
        )}

        <DialogFooter className="gap-2 max-sm:flex-col-reverse">
          <Button variant="outline" onClick={p.onFechar}>Fechar</Button>
          {itensLegado.length > 0 && ehSaldoInsuficientePicking(r?.tipo_ocorrencia) && p.podeAbastecer && (
            <Button onClick={p.onAbastecimentoPreventivo}>Gerar abastecimento de todos</Button>
          )}
          {todasShelfLife && <Button onClick={p.onLiberarMesmoAssim}>Liberar mesmo assim</Button>}
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
