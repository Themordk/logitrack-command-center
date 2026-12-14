/**
 * Foco do campo de leitura no coletor (11/12/2026): quando um aviso do coletor fecha, o campo de leitura
 * (ScanField) volta a ficar focado, para o operador bipar de novo sem tocar na tela.
 */
export const EVENTO_REFOCAR_LEITURA = "coletor:refocar-leitura";

/** Pede ao campo de leitura visível que volte a ficar focado. */
export function pedirFocoLeitura(): void {
  if (typeof window !== "undefined") window.dispatchEvent(new Event(EVENTO_REFOCAR_LEITURA));
}

/**
 * Tempo em que o aviso do coletor ignora pedidos de fechar logo depois de abrir: o leitor manda o código
 * e um Enter (às vezes dois); sem essa espera, o Enter que sobra fecha o aviso antes de ser lido.
 */
export const ESPERA_FECHAR_AVISO_MS = 800;

/** true quando o aviso abriu há menos tempo que a espera (o pedido de fechar veio do Enter da leitura). */
export function avisoAbertoAgora(abertoEm: number, agora: number = Date.now()): boolean {
  return abertoEm > 0 && agora - abertoEm < ESPERA_FECHAR_AVISO_MS;
}
