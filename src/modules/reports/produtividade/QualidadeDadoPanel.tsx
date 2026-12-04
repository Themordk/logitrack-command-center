import { useState } from "react";
import { ChevronDown, ChevronUp } from "lucide-react";
import type { QualidadeDado } from "./produtividade.service";
import { formatarPct, formatarTempo } from "./produtividadeCalculo";
import { formatDateTime } from "@/utils/dateTime";
import { KpiCard, StatusPill } from "@/components/ds";
import { Button } from "@/components/ui/button";
import { useIsMobile } from "@/hooks/use-mobile";
import { cn } from "@/lib/utils";
import { Metrica, RodapeCartao } from "./ListaControles";

const ROTULO_ORIGEM: Record<string, string> = {
  REAL: "Real (bipe)", DISPOSITIVO: "Real (offline)", CICLO: "Entre bipes", ATRIBUICAO: "Atribuição",
  SEM_REGISTRO: "Sem registro", LEGADO: "Antes da captura",
};

const rotuloMotivo = (m: string) => (m === "FORA_DE_ORDEM" ? "Tempos fora de ordem" : "Duração fora do padrão");

/** Painel de qualidade do dado (plano 12.6). Só exibe o que rpc_lms_qualidade_dado devolve. */
export function QualidadeDadoPanel({ dados }: { dados: QualidadeDado }) {
  const [verCasos, setVerCasos] = useState(false);
  const isMobile = useIsMobile();
  const m = dados.metas;
  const t = dados.total;

  const cartoes = [
    {
      titulo: "Início real", valor: formatarPct(t.pct_inicio_real), meta: `meta ≥ ${m.pct_inicio_real_min}%`,
      ok: (t.pct_inicio_real ?? 0) >= m.pct_inicio_real_min, detalhe: `${t.inicio_real} de ${t.execucoes} execuções`,
    },
    {
      titulo: "Tempos fora de ordem", valor: String(t.fora_de_ordem), meta: "meta 0",
      ok: t.fora_de_ordem <= m.fora_de_ordem_max, detalhe: "atribuído > início ou início > fim",
    },
    {
      titulo: "Duração fora do padrão", valor: formatarPct(t.pct_fora_padrao), meta: `meta < ${m.pct_fora_padrao_max}%`,
      ok: (t.pct_fora_padrao ?? 0) < m.pct_fora_padrao_max, detalhe: `${t.duracao_fora_padrao} acima de ${m.multiplo_set}× SET ou 4 h`,
    },
    {
      titulo: "Atribuições esquecidas", valor: String(dados.atribuicoes_abertas.total), meta: "meta 0",
      ok: dados.atribuicoes_abertas.total <= m.atribuicoes_abertas_max, detalhe: "abertas sem evento há mais de 12 h",
    },
    {
      titulo: "Liberações sem motivo", valor: String(dados.liberacoes.sem_motivo), meta: "meta 0",
      ok: dados.liberacoes.sem_motivo === 0, detalhe: `${dados.liberacoes.total} liberações no período`,
    },
    {
      titulo: "Pré-início expirado", valor: formatarPct(dados.contextos_pre_inicio.pct_expirados), meta: "monitorar",
      ok: (dados.contextos_pre_inicio.pct_expirados ?? 0) < 10,
      detalhe: `${dados.contextos_pre_inicio.expirados} de ${dados.contextos_pre_inicio.criados} bipes de origem`,
    },
  ];

  const textoOrigem = (porOrigem: Record<string, number> | null | undefined) =>
    Object.entries(porOrigem || {}).sort((a, b) => b[1] - a[1])
      .map(([o, n]) => `${ROTULO_ORIGEM[o] ?? o}: ${n}`).join(" · ");

  return (
    <div className="p-4 space-y-4">
      <div className="grid grid-cols-1 sm:grid-cols-2 md:grid-cols-3 xl:grid-cols-6 gap-3">
        {cartoes.map((c) => (
          // Fora da meta = atenção (warning); dentro da meta é o normal e fica sem cor
          <KpiCard key={c.titulo} label={c.titulo} value={c.valor} tone={c.ok ? undefined : "warning"}
            hint={c.ok ? "Dentro da meta" : "Fora da meta"}
            context={<>{!c.ok && <span className="font-medium text-warning">Fora da meta · </span>}{c.meta} · {c.detalhe}</>} />
        ))}
      </div>

      {dados.por_tipo.length > 0 && (isMobile ? (
        <div className="space-y-2" data-testid="qualidade-cartoes">
          {dados.por_tipo.map((q) => (
            <article key={q.tipo_tarefa_id} className="rounded-lg border border-border bg-card p-3 space-y-2"
              aria-label={`${q.descricao}, ${q.ok ? "confiável" : "revisar"}`}>
              <div className="flex items-center justify-between gap-2">
                <p className="min-w-0 truncate text-body-sm font-medium text-foreground">
                  <span className="font-mono text-muted-foreground mr-1">{q.codigo}</span>{q.descricao}
                </p>
                <StatusPill tone={q.ok ? "success" : "warning"}>{q.ok ? "Confiável" : "Revisar"}</StatusPill>
              </div>
              <dl className="grid grid-cols-3 gap-2">
                <Metrica label="Execuções" valor={q.execucoes} />
                <Metrica label="Início real" valor={formatarPct(q.pct_inicio_real)}
                  className={cn(q.pct_inicio_real < m.pct_inicio_real_min && "text-warning")} />
                <Metrica label="Fora do padrão" valor={q.duracao_fora_padrao}
                  className={cn(q.pct_fora_padrao >= m.pct_fora_padrao_max && "text-warning")} />
              </dl>
              <RodapeCartao partes={[
                q.fora_de_ordem > 0 ? <span key="o" className="text-danger">{q.fora_de_ordem} fora de ordem</span> : "Nenhuma fora de ordem",
                textoOrigem(q.por_origem),
              ]} />
            </article>
          ))}
        </div>
      ) : (
        <div className="overflow-x-auto">
          <table className="w-full text-body-sm">
            <thead>
              <tr className="bg-muted/50 text-muted-foreground text-caption">
                <th className="px-3 py-2 text-left font-medium">Atividade</th>
                <th className="px-3 py-2 text-center font-medium">Execuções</th>
                <th className="px-3 py-2 text-center font-medium">Início real</th>
                <th className="px-3 py-2 text-left font-medium">De onde veio o início</th>
                <th className="px-3 py-2 text-center font-medium">Fora de ordem</th>
                <th className="px-3 py-2 text-center font-medium">Fora do padrão</th>
                <th className="px-3 py-2 text-center font-medium">Situação</th>
              </tr>
            </thead>
            <tbody>
              {dados.por_tipo.map((q) => (
                <tr key={q.tipo_tarefa_id} className="border-b border-border">
                  <td className="px-3 py-2 text-foreground"><span className="font-mono text-caption text-muted-foreground mr-1">{q.codigo}</span>{q.descricao}</td>
                  <td className="px-3 py-2 text-center tabular-nums">{q.execucoes}</td>
                  <td className={cn("px-3 py-2 text-center tabular-nums", q.pct_inicio_real < m.pct_inicio_real_min && "text-warning")}>{formatarPct(q.pct_inicio_real)}</td>
                  <td className="px-3 py-2 text-caption text-muted-foreground">{textoOrigem(q.por_origem)}</td>
                  <td className={cn("px-3 py-2 text-center tabular-nums", q.fora_de_ordem > 0 && "text-danger")}>{q.fora_de_ordem}</td>
                  <td className={cn("px-3 py-2 text-center tabular-nums", q.pct_fora_padrao >= m.pct_fora_padrao_max && "text-warning")}>{q.duracao_fora_padrao}</td>
                  <td className="px-3 py-2 text-center">
                    <StatusPill tone={q.ok ? "success" : "warning"}>{q.ok ? "Confiável" : "Revisar"}</StatusPill>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      ))}

      {dados.casos.length > 0 && (
        <div>
          <Button variant="link" size="sm" className="h-auto px-0" onClick={() => setVerCasos(!verCasos)} aria-expanded={verCasos}>
            {verCasos ? <ChevronUp aria-hidden="true" /> : <ChevronDown aria-hidden="true" />}
            {verCasos ? "Ocultar" : "Ver"} {dados.casos.length} execuções para auditar
          </Button>
          {verCasos && (isMobile ? (
            <div className="mt-2 space-y-2" data-testid="qualidade-casos-cartoes">
              {dados.casos.map((c) => (
                <article key={c.execucao_id} className="rounded-lg border border-border bg-card p-3 space-y-2"
                  aria-label={`Execução de ${c.operador || "operador"}, ${rotuloMotivo(c.motivo)}`}>
                  <div className="flex items-center justify-between gap-2">
                    <p className="min-w-0 truncate text-body-sm font-medium text-foreground">{c.operador || "—"}</p>
                    <span className="shrink-0 font-mono text-caption text-muted-foreground">{c.tipo}</span>
                  </div>
                  <dl className="grid grid-cols-3 gap-2">
                    <Metrica label="Duração" valor={formatarTempo(c.duracao_seg)} />
                    <Metrica label="SET" valor={c.set_seg ? `${Math.round(c.set_seg)} s` : "—"} />
                  </dl>
                  <RodapeCartao partes={[rotuloMotivo(c.motivo), c.concluido_em ? `Concluída ${formatDateTime(c.concluido_em)}` : null]} />
                </article>
              ))}
            </div>
          ) : (
            <div className="overflow-x-auto mt-2">
              <table className="w-full text-body-sm">
                <thead>
                  <tr className="text-caption text-muted-foreground">
                    <th className="px-2 py-1.5 text-left font-medium">Concluída</th><th className="px-2 py-1.5 text-left font-medium">Operador</th>
                    <th className="px-2 py-1.5 text-left font-medium">Tipo</th><th className="px-2 py-1.5 text-right font-medium">Duração</th>
                    <th className="px-2 py-1.5 text-right font-medium">SET</th><th className="px-2 py-1.5 text-left font-medium">Motivo</th>
                  </tr>
                </thead>
                <tbody>
                  {dados.casos.map((c) => (
                    <tr key={c.execucao_id} className="border-t border-border">
                      <td className="px-2 py-1.5 tabular-nums">{c.concluido_em ? formatDateTime(c.concluido_em) : "—"}</td>
                      <td className="px-2 py-1.5">{c.operador || "—"}</td>
                      <td className="px-2 py-1.5 font-mono">{c.tipo}</td>
                      <td className="px-2 py-1.5 text-right tabular-nums">{formatarTempo(c.duracao_seg)}</td>
                      <td className="px-2 py-1.5 text-right tabular-nums">{c.set_seg ? `${Math.round(c.set_seg)} s` : "—"}</td>
                      <td className="px-2 py-1.5">{rotuloMotivo(c.motivo)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
