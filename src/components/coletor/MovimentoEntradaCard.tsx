import type { ReactNode } from "react";
import { Check } from "lucide-react";
import { StatusPill } from "@/components/ds";
import { seloStatusMovimento } from "@/lib/movimentoEntradaExibicao";
import { cn } from "@/lib/utils";

/**
 * Card de movimento de entrada no coletor (recebimento e armazenagem), no padrão do card de onda
 * da separação e do design de 09/12/2026: número em mono com status (e prioridade, devolução e
 * crossdocking quando houver); parceiro; NF em linha própria, em mono e sem cortar (pedido do dono em
 * 09/12/2026, para ler a nota inteira); quem está com o movimento, itens pendentes e box. Status pelas cores por etapa (seloStatusMovimento, o mesmo da web).
 */

/** Prioridade só aparece fora do normal: Urgente/Alta = danger, Média = warning. */
export function seloPrioridade(p: string | null | undefined): { rotulo: string; tom: "danger" | "warning" } | null {
  const u = (p || "NORMAL").toUpperCase();
  if (u === "URGENTE") return { rotulo: "Urgente", tom: "danger" };
  if (u === "ALTA") return { rotulo: "Alta", tom: "danger" };
  if (u === "MEDIA") return { rotulo: "Média", tom: "warning" };
  return null;
}

interface Props {
  numero: number;
  status: string;
  prioridade: string | null;
  tipoEntrada: string | null;
  parceiro: string | null;
  notas: string | null;
  qtdDocumentos: number;
  box: string | null;
  itensPendentes: number;
  itensTotal: number;
  volume?: number | null;
  placa?: string | null;
  devolucao?: boolean;
  crossdocking?: boolean;
  /** Quem está com o movimento nesta etapa (null = ninguém). */
  operadorNome: string | null;
  atribuidoAoUsuario: boolean;
  selecionado: boolean;
  onClick: () => void;
  /** Troca o texto "N itens" pelo resumo da etapa (ex.: armazenagem "2 HUs · 1 item solto"). */
  resumo?: string | null;
  /** Linha extra no fim do card (ex.: armazenagem em paralelo, barra de progresso). */
  rodape?: ReactNode;
}

const n = (v: number) => Number(v || 0).toLocaleString("pt-BR");

export function MovimentoEntradaCard(p: Props) {
  const status = seloStatusMovimento(p.status);
  const prioridade = seloPrioridade(p.prioridade);
  const pendentes = Number(p.itensPendentes || 0);
  const total = Number(p.itensTotal || 0);
  const itens = p.resumo
    ? p.resumo
    : pendentes > 0 && pendentes < total
      ? `${n(pendentes)} de ${n(total)} itens pendentes`
      : `${n(total)} ${total === 1 ? "item" : "itens"}`;
  const outrasNotas = p.qtdDocumentos > 1 ? ` (+${p.qtdDocumentos - 1})` : "";

  return (
    <button
      type="button"
      onClick={p.onClick}
      aria-pressed={p.selecionado}
      className={cn(
        "relative flex w-full shrink-0 flex-col gap-1 rounded-lg border bg-card px-4 py-3 text-left transition-colors",
        p.selecionado ? "border-2 border-primary" : "border-border",
      )}
    >
      {p.selecionado && (
        <span className="absolute -right-px -top-px flex h-7 w-7 items-center justify-center rounded-bl-lg rounded-tr-lg bg-primary text-primary-foreground">
          <Check className="h-4 w-4" aria-hidden />
        </span>
      )}
      <span className="flex flex-wrap items-center gap-2 pr-6">
        <span className="font-mono text-heading-sm text-foreground">Movimento {p.numero}</span>
        <StatusPill tone={status.tom}>{status.rotulo}</StatusPill>
        {prioridade && <StatusPill tone={prioridade.tom}>{prioridade.rotulo}</StatusPill>}
        {p.devolucao && <StatusPill tone="neutral">Devolução</StatusPill>}
        {p.crossdocking && <StatusPill tone="neutral">Crossdocking</StatusPill>}
      </span>
      <span className="w-full truncate text-body text-foreground">{p.parceiro || "Sem parceiro"}</span>
      {p.notas && (
        <span className="w-full break-words text-body text-foreground">
          NF <span className="font-mono font-medium">{p.notas}</span>
          {outrasNotas && <span className="text-muted-foreground">{outrasNotas}</span>}
        </span>
      )}
      <span className="text-body text-muted-foreground tabular-nums">
        {p.operadorNome ? (
          <span className={p.atribuidoAoUsuario ? "text-success" : undefined}>
            {p.atribuidoAoUsuario ? "Com você: " : "Com: "}
            <span className="font-medium">{p.operadorNome}</span>
          </span>
        ) : (
          <span className="text-info">Disponível para assumir</span>
        )}
        {` · ${itens}`}
        {p.box ? ` · Box ${p.box}` : ""}
      </span>
      {p.rodape}
    </button>
  );
}
