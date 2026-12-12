import { describe, expect, it } from "vitest";
import { armazenagemEmParalelo } from "@/lib/recebimentoStatus";

describe("recebimentoStatus", () => {
  it("identifica os status com armazenagem em paralelo", () => {
    expect(armazenagemEmParalelo("LIB_ARMAZENAGEM")).toBe(true);
    expect(armazenagemEmParalelo("ARMAZENAGEM_PARCIAL")).toBe(true);
    expect(armazenagemEmParalelo("EM_CONFERENCIA")).toBe(false);
    expect(armazenagemEmParalelo(null)).toBe(false);
  });
});
