import { useEffect, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { EmptyState, SectionCard, StatusPill } from "@/components/ds";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Skeleton } from "@/components/ui/skeleton";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { useDebounce } from "@/hooks/useDebounce";
import { cn } from "@/lib/utils";
import { formatTime } from "@/utils/dateTime";
import {
  SITUACAO_ENDERECO, TAMANHO_PAGINA_APURACAO, apuracaoKeys, fetchApuracao, rotuloEnderecoApuracao,
  type ApuracaoEndereco, type SituacaoEndereco,
} from "../../inventarioApuracao.service";
import { fmtInt, type ProgressoInventario } from "../../inventarioAcompanhamento.service";

interface Props {
  inventarioId: string;
  progresso: ProgressoInventario | undefined;
  situacao: SituacaoEndereco | "";
  onSituacao: (s: SituacaoEndereco | "") => void;
  intervalo: number | false;
  onAbrir: (enderecoId: string) => void;
  /** Inventário livre: sem lista de endereços, então sem "Falta contar". */
  livre?: boolean;
}

const CHIPS: { valor: SituacaoEndereco | ""; rotulo: string; conta: (p: ProgressoInventario) => number }[] = [
  { valor: "", rotulo: "Todos", conta: (p) => p.esperados },
  { valor: "EM_APURACAO", rotulo: "Com diferença", conta: (p) => p.com_diferenca },
  { valor: "AGUARDANDO_RECONTAGEM", rotulo: "Para recontar", conta: (p) => p.para_recontar },
  { valor: "ABERTO", rotulo: "Em contagem", conta: (p) => p.em_contagem },
  { valor: "CONCLUIDO", rotulo: "Concluídos", conta: (p) => p.concluidos },
  { valor: "FALTA_CONTAR", rotulo: "Falta contar", conta: (p) => p.falta_contar },
];

const th = "text-caption font-medium text-muted-foreground";

function operador(e: ApuracaoEndereco): string {
  if (e.situacao === "ABERTO") return e.aberto_por_mim ? "Com você" : e.operador_aberto ?? "—";
  return e.operadores.join(", ") || "—";
}

function atualizado(e: ApuracaoEndereco): string {
  const t = e.situacao === "ABERTO" ? e.aberto_em : e.ultimo_fechamento;
  return t ? formatTime(t) : "—";
}

function itensTexto(e: ApuracaoEndereco): string {
  if (e.situacao === "FALTA_CONTAR") return `${fmtInt(e.itens)} ${e.itens === 1 ? "SKU com saldo" : "SKUs com saldo"}`;
  return fmtInt(e.itens);
}

/** Lista completa de endereços, para procurar. Tocar no endereço abre o detalhe. */
export function EnderecosLista({ inventarioId, progresso, situacao, onSituacao, intervalo, onAbrir, livre = false }: Props) {
  const chips = livre ? CHIPS.filter((c) => c.valor !== "FALTA_CONTAR") : CHIPS;
  const [busca, setBusca] = useState("");
  const buscaDeb = useDebounce(busca, 400);
  const [pagina, setPagina] = useState(1);
  useEffect(() => { setPagina(1); }, [situacao, buscaDeb]);

  const filtro = { situacao, busca: buscaDeb, pagina };
  const q = useQuery({
    queryKey: apuracaoKeys.lista(inventarioId, filtro),
    queryFn: () => fetchApuracao(inventarioId, filtro),
    staleTime: 0,
    refetchInterval: intervalo,
  });
  const enderecos = q.data?.enderecos ?? [];
  const total = q.data?.total ?? 0;
  const totalPaginas = Math.max(1, Math.ceil(total / TAMANHO_PAGINA_APURACAO));
  const filtrado = !!situacao || !!buscaDeb;

  return (
    <SectionCard
      title="Endereços"
      actions={
        <Input value={busca} onChange={(e) => setBusca(e.target.value)} placeholder="Buscar" aria-label="Buscar endereço"
          className="h-9 w-32 font-mono sm:w-56" />
      }
      flush
    >
      <div className="flex gap-2 overflow-x-auto border-b border-border px-4 py-3" role="group" aria-label="Situação">
        {chips.map((c) => {
          const ativo = situacao === c.valor;
          return (
            <Button key={c.rotulo} size="sm" variant={ativo ? "secondary" : "outline"} aria-pressed={ativo}
              className={cn("shrink-0 rounded-full", ativo && "border border-primary/40")} onClick={() => onSituacao(c.valor)}>
              {c.rotulo}
              {progresso && <span className="tabular-nums text-muted-foreground">{fmtInt(c.conta(progresso))}</span>}
            </Button>
          );
        })}
      </div>

      {/* Celular: cartões */}
      <ul className="divide-y divide-border md:hidden">
        {q.isLoading ? (
          Array.from({ length: 4 }, (_, i) => <li key={i} className="p-4"><Skeleton className="h-10 w-full" /></li>)
        ) : enderecos.length === 0 ? (
          <li><Vazio filtrado={filtrado} /></li>
        ) : enderecos.map((e) => {
          const st = SITUACAO_ENDERECO[e.situacao] ?? { rotulo: e.situacao, tom: "neutral" as const };
          return (
            <li key={e.endereco_id}>
              <button type="button" onClick={() => onAbrir(e.endereco_id)}
                className="flex w-full flex-col gap-1 px-4 py-3 text-left transition-colors hover:bg-muted/50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring">
                <span className="flex w-full items-center justify-between gap-2">
                  <span className="break-all font-mono text-body font-medium text-foreground">{rotuloEnderecoApuracao(e)}</span>
                  <StatusPill tone={st.tom}>{st.rotulo}</StatusPill>
                </span>
                <span className="text-body-sm text-muted-foreground tabular-nums">
                  {itensTexto(e)}{e.itens_divergentes > 0 && <span className="text-danger"> · {fmtInt(e.itens_divergentes)} com diferença</span>}
                  {e.situacao !== "FALTA_CONTAR" && ` · ${operador(e)} · ${atualizado(e)}`}
                </span>
              </button>
            </li>
          );
        })}
      </ul>

      {/* Tablet e computador: tabela */}
      <div className="hidden overflow-x-auto md:block">
        <Table>
          <TableHeader>
            <TableRow>
              <TableHead className={th}>Endereço</TableHead>
              <TableHead className={th}>Situação</TableHead>
              <TableHead className={cn(th, "text-right")}>Itens</TableHead>
              <TableHead className={th}>Operador</TableHead>
              <TableHead className={cn(th, "text-right")}>Atualizado</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {q.isLoading ? (
              Array.from({ length: 5 }, (_, i) => (
                <TableRow key={i}><TableCell colSpan={5}><Skeleton className="h-5 w-full" /></TableCell></TableRow>
              ))
            ) : enderecos.length === 0 ? (
              <TableRow><TableCell colSpan={5}><Vazio filtrado={filtrado} /></TableCell></TableRow>
            ) : enderecos.map((e) => {
              const st = SITUACAO_ENDERECO[e.situacao] ?? { rotulo: e.situacao, tom: "neutral" as const };
              return (
                <TableRow key={e.endereco_id} className="cursor-pointer text-body-sm hover:bg-muted/50" tabIndex={0}
                  onClick={() => onAbrir(e.endereco_id)}
                  onKeyDown={(ev) => (ev.key === "Enter" || ev.key === " ") && onAbrir(e.endereco_id)}>
                  <TableCell className="px-3 py-2 font-mono font-medium">{rotuloEnderecoApuracao(e)}</TableCell>
                  <TableCell className="px-3 py-2"><StatusPill tone={st.tom}>{st.rotulo}</StatusPill></TableCell>
                  <TableCell className="px-3 py-2 text-right tabular-nums">
                    {itensTexto(e)}
                    {e.itens_divergentes > 0 && <span className="text-danger"> · {fmtInt(e.itens_divergentes)} com diferença</span>}
                  </TableCell>
                  <TableCell className="max-w-[240px] truncate px-3 py-2 text-muted-foreground">{e.situacao === "FALTA_CONTAR" ? "—" : operador(e)}</TableCell>
                  <TableCell className="px-3 py-2 text-right text-muted-foreground tabular-nums">{atualizado(e)}</TableCell>
                </TableRow>
              );
            })}
          </TableBody>
        </Table>
      </div>

      {total > TAMANHO_PAGINA_APURACAO && (
        <div className="flex items-center justify-between gap-2 border-t border-border px-4 py-2">
          <span className="text-body-sm text-muted-foreground tabular-nums">
            {fmtInt((pagina - 1) * TAMANHO_PAGINA_APURACAO + 1)}–{fmtInt(Math.min(pagina * TAMANHO_PAGINA_APURACAO, total))} de {fmtInt(total)}
          </span>
          <div className="flex items-center gap-2">
            <Button variant="ghost" size="sm" disabled={pagina === 1} onClick={() => setPagina((p) => Math.max(1, p - 1))}>Anterior</Button>
            <span className="text-body-sm text-muted-foreground tabular-nums">{pagina} / {totalPaginas}</span>
            <Button variant="ghost" size="sm" disabled={pagina >= totalPaginas} onClick={() => setPagina((p) => p + 1)}>Próxima</Button>
          </div>
        </div>
      )}
    </SectionCard>
  );
}

function Vazio({ filtrado }: { filtrado: boolean }) {
  return filtrado ? (
    <EmptyState title="Nenhum endereço com esses filtros." description="Escolha outra situação ou mude a busca." />
  ) : (
    <EmptyState title="Nenhum endereço com saldo no escopo." description="Os endereços aparecem aqui quando têm saldo do escopo ou quando um operador abre um endereço no coletor." />
  );
}
