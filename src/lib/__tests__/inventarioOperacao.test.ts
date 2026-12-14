import { describe, expect, it } from "vitest";
import { novaChaveOperacao } from "../inventarioOperacao";

const UUID_V4 = /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/;

describe("novaChaveOperacao", () => {
  it("gera um UUID v4 diferente a cada confirmação", () => {
    const a = novaChaveOperacao();
    const b = novaChaveOperacao();
    expect(a).toMatch(UUID_V4);
    expect(b).toMatch(UUID_V4);
    expect(a).not.toBe(b);
  });

  it("funciona em navegador sem crypto.randomUUID (coletor antigo)", () => {
    const original = Object.getOwnPropertyDescriptor(crypto, "randomUUID");
    Object.defineProperty(crypto, "randomUUID", { value: undefined, configurable: true, writable: true });
    try {
      expect(novaChaveOperacao()).toMatch(UUID_V4);
    } finally {
      if (original) Object.defineProperty(crypto, "randomUUID", original);
      else delete (crypto as { randomUUID?: unknown }).randomUUID;
    }
  });
});
