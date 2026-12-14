import { beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({ rpc: vi.fn() }));
vi.mock("@/integrations/supabase/client", () => ({ supabase: { rpc: mocks.rpc, from: vi.fn() } }));

import {
  buscarHUParaConferencia, conteudoHU, criarHURecebimento, descreverHU, gravarHUEmUso, lerHUEmUso, textoConteudoHU,
} from "@/modules/recebimento/huConferencia";

const hu = { id: "h1", codigo: "HU-000000123", tipo: "PALLET", tamanho: "M" };

describe("HU em uso por recebimento", () => {
  beforeEach(() => sessionStorage.clear());

  it("guarda a HU só para o movimento em que foi escolhida", () => {
    gravarHUEmUso("m1", hu);
    expect(lerHUEmUso("m1")).toEqual(hu);
    expect(lerHUEmUso("m2")).toBeNull();
    gravarHUEmUso("m1", null);
    expect(lerHUEmUso("m1")).toBeNull();
  });

  it("apaga as chaves antigas, que valiam para qualquer recebimento", () => {
    sessionStorage.setItem("coletor_hu_id", "velha");
    sessionStorage.setItem("coletor_hu_codigo", "HU-1");
    gravarHUEmUso("m1", hu);
    expect(sessionStorage.getItem("coletor_hu_id")).toBeNull();
    expect(sessionStorage.getItem("coletor_hu_codigo")).toBeNull();
  });
});

describe("textos da HU", () => {
  it("descreve tipo e tamanho", () => {
    expect(descreverHU(hu)).toBe("Pallet · tamanho M");
    expect(descreverHU({ tipo: null, tamanho: null })).toBe("");
  });

  it("soma o conteúdo da HU a partir dos itens conferidos", () => {
    const itens = [
      { sku: "A", codigo_hu: "HU-000000123", quantidade_executada: 24 },
      { sku: "A", codigo_hu: "HU-000000123", quantidade_executada: 6 },
      { sku: "B", codigo_hu: "HU-000000123", quantidade_executada: 1000 },
      { sku: "C", codigo_hu: null, quantidade_executada: 5 },
    ];
    const c = conteudoHU("HU-000000123", itens);
    expect(c).toEqual({ produtos: 2, unidades: 1030 });
    expect(textoConteudoHU(c)).toBe("2 produtos · 1.030 un.");
    expect(textoConteudoHU({ produtos: 0, unidades: 0 })).toBe("Vazia");
  });
});

describe("chamadas", () => {
  beforeEach(() => mocks.rpc.mockReset());

  it("aceita só a HU que o banco diz que recebe itens", async () => {
    mocks.rpc.mockResolvedValueOnce({ data: { encontrada: true, disponivel: true, aceita_itens: true, hu_id: "h1",
      codigo_hu: "HU-000000123", tipo_hu: "PALLET", tamanho: "M", status: "ABERTA", qtd_itens: 2 }, error: null });
    const ok = await buscarHUParaConferencia("t1", "HU-000000123");
    expect(ok).toEqual({ ok: true, hu, status: "ABERTA", qtdItens: 2 });

    mocks.rpc.mockResolvedValueOnce({ data: { encontrada: true, disponivel: true, aceita_itens: false,
      codigo_hu: "HU-000000118", status: "FECHADA" }, error: null });
    const fechada = await buscarHUParaConferencia("t1", "HU-000000118");
    expect(fechada).toEqual({ ok: false, mensagem: "A HU HU-000000118 está fechada e não aceita itens. Leia outra HU ou crie uma nova." });

    mocks.rpc.mockResolvedValueOnce({ data: { encontrada: false }, error: null });
    expect((await buscarHUParaConferencia("t1", "HU-9")).ok).toBe(false);
  });

  it("cria a HU com o SSCC quando informado", async () => {
    mocks.rpc.mockResolvedValueOnce({ data: { sucesso: true, hu_id: "h2", codigo_hu: "178912340000000012", sscc_fornecedor: true }, error: null });
    const r = await criarHURecebimento({ tenantId: "t1", empresaId: "e1", armazemId: "a1", usuarioId: "u1",
      movimentoEntradaId: "m1", tipo: "CAIXA", tamanho: "P", sscc: " 178912340000000012 " });
    expect(mocks.rpc).toHaveBeenCalledWith("criar_hu_recebimento", expect.objectContaining({
      p_tipo_hu: "CAIXA", p_tamanho: "P", p_codigo_externo: "178912340000000012", p_movimento_entrada_id: "m1" }));
    expect(r).toEqual({ hu: { id: "h2", codigo: "178912340000000012", tipo: "CAIXA", tamanho: "P" }, ssccFornecedor: true });
  });
});
