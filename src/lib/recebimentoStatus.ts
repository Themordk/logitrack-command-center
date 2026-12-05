/**
 * Exibição do status do movimento de entrada na lista "Selecionar Movimento"
 * do coletor (conferência).
 *
 * Com conferência e armazenagem simultâneas, um movimento em LIB_ARMAZENAGEM
 * ou ARMAZENAGEM_PARCIAL continua na lista enquanto houver itens a conferir.
 * O status do movimento não volta para EM_CONFERENCIA (regra no backend:
 * entrada_conferencia_buscar_tarefas), então a tela sinaliza que a
 * armazenagem segue em paralelo.
 */

export const STATUS_ARMAZENAGEM_EM_PARALELO = ["LIB_ARMAZENAGEM", "ARMAZENAGEM_PARCIAL"] as const;

export function armazenagemEmParalelo(status: string | null | undefined): boolean {
  return (STATUS_ARMAZENAGEM_EM_PARALELO as readonly string[]).includes(status ?? "");
}

// Rótulo e cor do status no coletor vêm de movimentoEntradaExibicao (seloStatusMovimento), os mesmos da web.
