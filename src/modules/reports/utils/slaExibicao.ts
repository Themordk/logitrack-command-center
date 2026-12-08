import type { Tone } from "@/components/ds";

/**
 * Exibição do SLA nos relatórios de tempo (Recebimento Dock-to-Stock e Tempo de
 * Ciclo de Pedido). O status vem calculado do servidor; aqui só rótulo e tom
 * (um tom por significado, src/AGENTS.md).
 */
export type StatusSlaRelatorio = "DENTRO" | "ALERTA" | "FORA" | "EM_ANDAMENTO";

export const SLA_SELO: Record<StatusSlaRelatorio, { rotulo: string; tom: Tone }> = {
  DENTRO: { rotulo: "Dentro SLA", tom: "success" },
  ALERTA: { rotulo: "Alerta", tom: "warning" },
  FORA: { rotulo: "Fora SLA", tom: "danger" },
  EM_ANDAMENTO: { rotulo: "Em andamento", tom: "info" },
};

/** % do SLA consumido: acima de 100 estourou, acima de 80 está em alerta; dentro fica neutro. */
export function tomPercSla(perc: number): string {
  return perc > 100 ? "text-danger" : perc > 80 ? "text-warning" : "text-foreground";
}

/** Duração de uma etapa contra a referência: vermelho acima dela, amarelo acima de 70%. */
export function tomDuracao(min: number | null, refMaxMin: number): string {
  if (min == null) return "text-muted-foreground";
  if (min > refMaxMin) return "text-danger font-semibold";
  if (min > refMaxMin * 0.7) return "text-warning";
  return "text-foreground";
}
