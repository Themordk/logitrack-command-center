import type { Tone } from "@/components/ds/tones";

/**
 * Selos de etapa usados no coletor e nas telas de carga, pela regra de cores por etapa
 * (src/AGENTS.md, "Etapas de processo", 04/12/2026): parado esperando alguém = warning,
 * alguém executando = info, terminou = success, impede = danger, fora do fluxo = neutral.
 * Movimento de entrada e onda usam movimentoEntradaExibicao / ondaCarregamentoExibicao.
 */
export interface SeloEtapa {
  rotulo: string;
  tom: Tone;
}

const frase = (codigo: string) => {
  const t = codigo.replace(/_/g, " ").trim().toLowerCase();
  return t ? t.charAt(0).toUpperCase() + t.slice(1) : "—";
};

/** Tarefa (conferência, separação…) mostrada no coletor. */
export function seloTarefa(status: string | null | undefined): SeloEtapa {
  const s = (status ?? "PENDENTE").trim().toUpperCase() || "PENDENTE";
  switch (s) {
    case "PENDENTE":
    case "CRIADA":
      return { rotulo: "Pendente", tom: "warning" };
    case "ATRIBUIDA":
      return { rotulo: "Atribuída", tom: "warning" };
    case "PAUSADA":
      return { rotulo: "Pausada", tom: "warning" };
    case "EM_EXECUCAO":
    case "EM_ANDAMENTO":
    case "INICIADA":
      return { rotulo: "Em execução", tom: "info" };
    case "CONCLUIDA":
    case "FINALIZADA":
      return { rotulo: "Concluída", tom: "success" };
    case "CANCELADA":
      return { rotulo: "Cancelada", tom: "neutral" };
    default:
      return { rotulo: frase(s), tom: "warning" };
  }
}

/** Inventário na lista do coletor. */
export const SELO_INVENTARIO: Record<string, SeloEtapa> = {
  CRIADO: { rotulo: "Criado", tom: "warning" },
  GERANDO_TAREFAS: { rotulo: "Gerando tarefas", tom: "info" },
  EM_CONTAGEM: { rotulo: "Em contagem", tom: "info" },
  AGUARDANDO_RECONTAGEM: { rotulo: "Aguardando recontagem", tom: "warning" },
  EM_ANALISE: { rotulo: "Em análise", tom: "warning" },
  FINALIZADO: { rotulo: "Finalizado", tom: "success" },
  CANCELADO: { rotulo: "Cancelado", tom: "neutral" },
};

export function seloInventario(status: string | null | undefined): SeloEtapa {
  const s = (status ?? "").trim().toUpperCase();
  return SELO_INVENTARIO[s] ?? { rotulo: s ? frase(s) : "—", tom: "warning" };
}
