/**
 * Prazo de tratamento da ocorrência para exibição (Fase 0 do plano de Ocorrências, 07/12/2026).
 * O prazo é calculado e gravado só no banco (vencimento_sla_em, na abertura); a tela só lê.
 * Cores do design system: vencido = danger, último quarto do prazo = warning, demais = neutral.
 */
import type { Tone } from "@/components/ds";

export interface OcorrenciaComPrazo {
  status: string;
  natureza?: string | null;
  criado_em?: string | null;
  vencimento_sla_em?: string | null;
}

const ENCERRADAS = new Set(["RESOLVIDA", "CANCELADA"]);

function duracao(ms: number): string {
  const min = Math.max(1, Math.round(Math.abs(ms) / 60000));
  if (min < 60) return `${min} min`;
  const h = Math.round(min / 60);
  if (h < 48) return `${h} h`;
  return `${Math.round(h / 24)} dias`;
}

/** null = não se aplica (encerrada). */
export function situacaoPrazo(o: OcorrenciaComPrazo, agora: Date = new Date()): { rotulo: string; tom: Tone } | null {
  if (ENCERRADAS.has(o.status)) return null;
  if (o.natureza === "INFORMATIVA") return { rotulo: "Informativa", tom: "neutral" };
  if (!o.vencimento_sla_em) return { rotulo: "Sem prazo", tom: "neutral" };

  const vence = new Date(o.vencimento_sla_em).getTime();
  const resta = vence - agora.getTime();
  if (resta <= 0) return { rotulo: `Vencido há ${duracao(resta)}`, tom: "danger" };

  const inicio = o.criado_em ? new Date(o.criado_em).getTime() : NaN;
  const total = vence - inicio;
  const ultimoQuarto = Number.isFinite(total) && total > 0 && resta <= total * 0.25;
  return { rotulo: `Vence em ${duracao(resta)}`, tom: ultimoQuarto ? "warning" : "neutral" };
}
