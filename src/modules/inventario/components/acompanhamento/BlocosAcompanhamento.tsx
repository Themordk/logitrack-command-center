import { useEffect, useMemo, useState } from "react";
import { MoreHorizontal } from "lucide-react";
import { EmptyState, KpiCard, SectionCard, StatusPill, toneDot, toneText } from "@/components/ds";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import {
  DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { cn } from "@/lib/utils";
import { formatTime } from "@/utils/dateTime";
import {
  PARTES_PROGRESSO, partesProgresso, fmtInt, fmtPct, fmtQtd, fmtMoeda, itensParaFinalizar, larguraPartes, linhaColetor, linhaDecisao,
  linhaItem, motivoNaoFinaliza, textoProgresso,
  type Acompanhamento, type EnderecoDecisao, type EnderecoNoColetor, type OrdemFila, type ParteProgresso,
  type ParaFinalizar, type ProgressoInventario, type ResultadoInventario,
} from "../../inventarioAcompanhamento.service";
import { situacaoIntegracaoInventario } from "../../inventarioErp.service";

// ---------------------------------------------------------------- progresso

interface ProgressoProps {
  progresso: ProgressoInventario;
  onFiltrar: (situacao: string) => void;
  /** Inventário livre: sem "falta contar" e sem total esperado. */
  livre?: boolean;
}

/** Progresso real do inventário: barra por situação, com o número escrito em cada parte. */
export function ProgressoBloco({ progresso, onFiltrar, livre = false }: ProgressoProps) {
  const partes = larguraPartes(progresso);
  const legenda = partesProgresso(livre);
  return (
    <SectionCard title="Progresso">
      <p className="mb-3 text-body font-medium text-foreground tabular-nums">{textoProgresso(progresso, livre)}</p>
      <div className="flex h-3 w-full overflow-hidden rounded-full bg-muted" role="img"
        aria-label={legenda.map((p) => `${p.rotulo} ${progresso[p.chave]}`).join(", ")}>
        {partes.map((p) => {
          const def = PARTES_PROGRESSO.find((x) => x.chave === p.chave);
          return <div key={p.chave} className={cn("h-full", def ? toneDot[def.tom] : "")} style={{ width: `${p.pct}%` }} />;
        })}
      </div>
      <div className="mt-3 flex flex-wrap gap-x-4 gap-y-1">
        {legenda.map((p) => (
          <button key={p.chave} type="button" onClick={() => onFiltrar(p.situacao)}
            className="inline-flex min-h-[32px] items-center gap-2 rounded-md text-body-sm text-muted-foreground transition-colors hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring">
            <span className={cn("h-2 w-2 rounded-full", toneDot[p.tom])} aria-hidden />
            <span>{p.rotulo}</span>
            <span className="tabular-nums text-foreground">{fmtInt(progresso[p.chave as ParteProgresso])}</span>
          </button>
        ))}
      </div>
    </SectionCard>
  );
}

/** Em apuração, o progresso vira uma linha de resumo. */
export function ResumoContagem({ d }: { d: Acompanhamento }) {
  const p = d.progresso;
  const contados = p.concluidos + p.com_diferenca + p.para_recontar + p.em_contagem;
  const partes = [
    d.inventario.contagem_encerrada_em ? `Contagem encerrada às ${formatTime(d.inventario.contagem_encerrada_em)}` : null,
    `${fmtInt(contados)} de ${fmtInt(p.esperados)} endereços contados`,
    d.para_finalizar.saldo_sem_contar_enderecos > 0 ? `${fmtInt(d.para_finalizar.saldo_sem_contar_enderecos)} com saldo sem contar` : null,
  ].filter(Boolean);
  return (
    <div className="rounded-lg border border-border bg-card px-4 py-3 text-body text-foreground tabular-nums">{partes.join(" · ")}</div>
  );
}

// ---------------------------------------------------------------- precisa de você

interface FilaProps {
  fila: Acompanhamento["fila"];
  podeAgir: boolean;
  ordem: OrdemFila;
  onOrdem: (o: OrdemFila) => void;
  onDecidir: (acao: "ACEITAR" | "RECONTAR", ids: string[], rotulo: string) => void;
  onAbrir: (enderecoId: string) => void;
  onVerTodas: () => void;
}

/** Fila de decisões: a diferença já aparece na linha; dá para decidir um ou vários de uma vez. */
export function FilaDecisoes({ fila, podeAgir, ordem, onOrdem, onDecidir, onAbrir, onVerTodas }: FilaProps) {
  const [sel, setSel] = useState<Set<string>>(new Set());
  const ids = useMemo(() => fila.enderecos.map((e) => e.endereco_id), [fila.enderecos]);

  // quem já saiu da fila sai da seleção
  useEffect(() => {
    setSel((s) => {
      const n = new Set([...s].filter((id) => ids.includes(id)));
      return n.size === s.size ? s : n;
    });
  }, [ids]);

  const selecionados = fila.enderecos.filter((e) => sel.has(e.endereco_id));
  const todos = ids.length > 0 && sel.size === ids.length;
  const recontaveis = selecionados.filter((e) => e.pode_recontar);
  const rotuloLote = (n: number) => (n === 1 ? selecionados[0]?.rotulo ?? "1 endereço" : `${n} endereços`);

  const alternar = (id: string, marcar: boolean) =>
    setSel((s) => {
      const n = new Set(s);
      if (marcar) n.add(id); else n.delete(id);
      return n;
    });

  return (
    <SectionCard
      title={`Precisa de você · ${fmtInt(fila.total)}`}
      actions={
        fila.total > 1 ? (
          <Select value={ordem} onValueChange={(v) => onOrdem(v as OrdemFila)}>
            <SelectTrigger className="hidden h-9 w-52 sm:flex" aria-label="Ordem da fila"><SelectValue /></SelectTrigger>
            <SelectContent>
              <SelectItem value="VALOR">Maior valor em R$</SelectItem>
              <SelectItem value="RUA">Ordem da rua</SelectItem>
            </SelectContent>
          </Select>
        ) : undefined
      }
      flush
    >
      {fila.total === 0 ? (
        <EmptyState title="Nada esperando você." description="Os endereços com diferença aparecem aqui assim que o operador fecha a contagem." />
      ) : (
        <>
          {podeAgir && fila.enderecos.length > 1 && (
            <div className="flex flex-wrap items-center justify-between gap-2 border-b border-border px-4 py-2">
              <label className="flex min-h-[36px] items-center gap-2 text-body-sm text-foreground">
                <Checkbox checked={todos} onCheckedChange={(v) => setSel(v ? new Set(ids) : new Set())} aria-label="Selecionar todos" />
                Selecionar todos
              </label>
              {sel.size > 0 && (
                <div className="flex gap-2">
                  {recontaveis.length > 0 && (
                    <Button size="sm" variant="outline"
                      onClick={() => onDecidir("RECONTAR", recontaveis.map((e) => e.endereco_id), rotuloLote(recontaveis.length))}>
                      Recontar ({fmtInt(recontaveis.length)})
                    </Button>
                  )}
                  <Button size="sm" variant="outline"
                    onClick={() => onDecidir("ACEITAR", selecionados.map((e) => e.endereco_id), rotuloLote(selecionados.length))}>
                    Aceitar ({fmtInt(selecionados.length)})
                  </Button>
                </div>
              )}
            </div>
          )}
          <ul className="divide-y divide-border">
            {fila.enderecos.map((e) => (
              <LinhaDecisao key={e.endereco_id} e={e} podeAgir={podeAgir} marcado={sel.has(e.endereco_id)}
                mostrarCaixa={podeAgir && fila.enderecos.length > 1}
                onMarcar={(v) => alternar(e.endereco_id, v)} onDecidir={onDecidir} onAbrir={onAbrir} />
            ))}
          </ul>
          {fila.total > fila.enderecos.length && (
            <div className="border-t border-border px-4 py-2">
              <Button variant="ghost" size="sm" onClick={onVerTodas}>
                Ver os {fmtInt(fila.total)} endereços com diferença
              </Button>
            </div>
          )}
        </>
      )}
    </SectionCard>
  );
}

function LinhaDecisao({ e, podeAgir, marcado, mostrarCaixa, onMarcar, onDecidir, onAbrir }: {
  e: EnderecoDecisao; podeAgir: boolean; marcado: boolean; mostrarCaixa: boolean;
  onMarcar: (v: boolean) => void;
  onDecidir: FilaProps["onDecidir"]; onAbrir: (id: string) => void;
}) {
  const extras = e.itens - e.itens_lista.length;
  return (
    <li className="flex gap-3 px-4 py-3">
      {mostrarCaixa && (
        <Checkbox className="mt-1" checked={marcado} onCheckedChange={(v) => onMarcar(!!v)} aria-label={`Selecionar ${e.rotulo}`} />
      )}
      <div className="flex min-w-0 flex-1 flex-col gap-1">
        <div className="flex flex-wrap items-start justify-between gap-2">
          <button type="button" onClick={() => onAbrir(e.endereco_id)}
            className="break-all rounded-md text-left font-mono text-body font-medium text-foreground hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring">
            {e.rotulo}
          </button>
          {podeAgir && (
            <div className="hidden gap-2 md:flex">
              {e.pode_recontar && (
                <Button size="sm" variant="outline" onClick={() => onDecidir("RECONTAR", [e.endereco_id], e.rotulo)}>Recontar</Button>
              )}
              <Button size="sm" variant="outline" onClick={() => onDecidir("ACEITAR", [e.endereco_id], e.rotulo)}>Aceitar</Button>
            </div>
          )}
        </div>
        {e.itens_lista.map((i) => (
          <p key={i.sku} className="break-words text-body-sm text-muted-foreground tabular-nums md:truncate" title={linhaItem(i)}>{linhaItem(i)}</p>
        ))}
        {extras > 0 && <p className="text-body-sm text-muted-foreground">e mais {fmtInt(extras)} {extras === 1 ? "produto" : "produtos"}</p>}
        <p className={cn("text-body-sm tabular-nums", e.valor !== 0 ? toneText.danger : "text-muted-foreground")}>{linhaDecisao(e)}</p>
        {podeAgir && (
          <div className="mt-1 flex gap-2 md:hidden">
            {e.pode_recontar && (
              <Button variant="outline" className="h-11 flex-1" onClick={() => onDecidir("RECONTAR", [e.endereco_id], e.rotulo)}>Recontar</Button>
            )}
            <Button variant="outline" className="h-11 flex-1" onClick={() => onDecidir("ACEITAR", [e.endereco_id], e.rotulo)}>Aceitar</Button>
          </div>
        )}
      </div>
    </li>
  );
}

// ---------------------------------------------------------------- agora no coletor

interface ColetorProps {
  coletor: EnderecoNoColetor[];
  agora: string;
  podeAgir: boolean;
  podeAbrir: boolean;
  onAbrirEndereco: () => void;
  onAbrir: (enderecoId: string) => void;
  onFecharMeu: (c: EnderecoNoColetor) => void;
  onAcao: (acao: "FECHAR" | "DESCARTAR", c: EnderecoNoColetor) => void;
}

export function AgoraNoColetor({ coletor, agora, podeAgir, podeAbrir, onAbrirEndereco, onAbrir, onFecharMeu, onAcao }: ColetorProps) {
  return (
    <SectionCard
      title={`Agora no coletor · ${fmtInt(coletor.length)}`}
      actions={podeAbrir ? <Button size="sm" variant="outline" onClick={onAbrirEndereco}>Abrir endereço</Button> : undefined}
      flush
    >
      {coletor.length === 0 ? (
        <EmptyState title="Ninguém está contando agora." description="Os endereços aparecem aqui quando um operador abre no coletor." />
      ) : (
        <ul className="divide-y divide-border">
          {coletor.map((c) => (
            <li key={c.endereco_id} className="flex items-start justify-between gap-2 px-4 py-3">
              <div className="flex min-w-0 flex-col gap-1">
                <button type="button" onClick={() => onAbrir(c.endereco_id)}
                  className="break-all rounded-md text-left font-mono text-body font-medium text-foreground hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring">
                  {c.rotulo}
                </button>
                <p className="text-body-sm text-muted-foreground tabular-nums">{linhaColetor(c, agora)}</p>
              </div>
              {podeAgir && (c.aberto_por_mim ? (
                <Button size="sm" variant="ghost" onClick={() => onFecharMeu(c)}>Fechar</Button>
              ) : (
                <DropdownMenu>
                  <DropdownMenuTrigger asChild>
                    <Button size="icon" variant="ghost" aria-label={`Ações do endereço ${c.rotulo}`}>
                      <MoreHorizontal className="h-4 w-4" aria-hidden />
                    </Button>
                  </DropdownMenuTrigger>
                  <DropdownMenuContent align="end">
                    <DropdownMenuItem onSelect={() => onAcao("FECHAR", c)}>Fechar pelo operador</DropdownMenuItem>
                    <DropdownMenuItem onSelect={() => onAcao("DESCARTAR", c)} className="text-danger focus:text-danger">
                      Descartar contagem aberta
                    </DropdownMenuItem>
                  </DropdownMenuContent>
                </DropdownMenu>
              ))}
            </li>
          ))}
        </ul>
      )}
    </SectionCard>
  );
}

// ---------------------------------------------------------------- para finalizar

export function ParaFinalizarBloco({ p }: { p: ParaFinalizar }) {
  const motivo = motivoNaoFinaliza(p);
  return (
    <SectionCard title="Para finalizar" flush>
      <ul className="divide-y divide-border">
        {itensParaFinalizar(p).map((i) => (
          <li key={i.chave} className="flex items-start justify-between gap-3 px-4 py-3">
            <div className="flex flex-col gap-1">
              <span className="text-body text-foreground">{i.rotulo}</span>
              <span className={cn("text-body-sm", toneText[i.tom])}>{i.texto}</span>
            </div>
            <span className="text-body font-semibold text-foreground tabular-nums">{fmtInt(i.valor)}</span>
          </li>
        ))}
      </ul>
      <p className="border-t border-border px-4 py-3 text-body-sm text-muted-foreground">
        {motivo ?? (p.pede_motivo ? "Pronto para finalizar. Você vai informar o motivo do saldo sem contar." : "Pronto para finalizar.")}
      </p>
    </SectionCard>
  );
}

// ---------------------------------------------------------------- finalizado

export function ResultadoBloco({ r }: { r: ResultadoInventario }) {
  return (
    <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
      <KpiCard label="Acuracidade" value={r.acuracidade == null ? "—" : fmtPct(Number(r.acuracidade))} />
      <KpiCard label="Itens ajustados" value={fmtInt(r.itens_com_ajuste)} context={`de ${fmtInt(r.itens_contados)} contados`} />
      <KpiCard label="Falta" value={fmtQtd(r.unidades_falta)} unit="un" context={fmtMoeda(-Number(r.valor_falta))} />
      <KpiCard label="Sobra" value={fmtQtd(r.unidades_sobra)} unit="un" context={fmtMoeda(Number(r.valor_sobra))} />
    </div>
  );
}

export function ErpLinha({ erp, onVer }: { erp: NonNullable<Acompanhamento["erp"]>; onVer: () => void }) {
  const st = situacaoIntegracaoInventario(erp.status) ?? { rotulo: "Não enviado", tom: "neutral" as const };
  return (
    <SectionCard title="Integração com o ERP" actions={<Button size="sm" variant="outline" onClick={onVer}>Ver envio</Button>}>
      <div className="flex flex-wrap items-center gap-2 text-body-sm">
        <StatusPill tone={st.tom}>{st.rotulo}</StatusPill>
        {erp.mensagem && <span className={erp.status === "erro" ? toneText.danger : "text-muted-foreground"}>{erp.mensagem}</span>}
      </div>
    </SectionCard>
  );
}
