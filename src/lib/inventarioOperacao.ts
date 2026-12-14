/**
 * Chave de operação das contagens de inventário (Onda 1, 2026-11-29).
 *
 * Cada confirmação de contagem no coletor ganha uma chave nova, que vai nos parâmetros
 * da RPC e fica guardada na fila offline. Se a mesma contagem for reenviada (clique
 * repetido, resposta perdida na rede, sincronização do offline), o servidor devolve o
 * resultado já gravado, com `reprocessado: true`, em vez de registrar de novo.
 */
export function novaChaveOperacao(): string {
  if (typeof crypto !== "undefined" && typeof crypto.randomUUID === "function") {
    return crypto.randomUUID();
  }
  // Navegadores antigos de coletor sem randomUUID: UUID v4 a partir de getRandomValues.
  const b = new Uint8Array(16);
  crypto.getRandomValues(b);
  b[6] = (b[6] & 0x0f) | 0x40;
  b[8] = (b[8] & 0x3f) | 0x80;
  const h = Array.from(b, (x) => x.toString(16).padStart(2, "0")).join("");
  return `${h.slice(0, 8)}-${h.slice(8, 12)}-${h.slice(12, 16)}-${h.slice(16, 20)}-${h.slice(20)}`;
}

/**
 * Ações de status do inventário aceitas por rpc_inventario_alterar_status.
 * ENCERRAR e CANCELAR (Onda 2) exigem motivo e a permissão Inventário · Supervisão.
 */
export type AcaoStatusInventario = "PAUSAR" | "RETOMAR" | "FINALIZAR" | "ENCERRAR" | "CANCELAR";
