import { describe, it, expect, vi, beforeEach } from "vitest";
import { buscarProdutos, juntarResultadosBusca } from "../produtoBuscaService";
import { supabase } from "@/integrations/supabase/client";

vi.mock("@/integrations/supabase/client", () => ({
  supabase: { rpc: vi.fn() },
}));

const rpcMock = supabase.rpc as unknown as ReturnType<typeof vi.fn>;

const prod = (id: string, extra: Record<string, unknown> = {}) => ({
  id, sku: `SKU-${id}`, descricao: `Produto ${id}`, referencia: null, url_imagem: null, ...extra,
});
const ean = (produto_id: string, extra: Record<string, unknown> = {}) => ({
  produto_id, ean: `789${produto_id}`, sku: `SKU-${produto_id}`, descricao: `Produto ${produto_id}`,
  referencia: null, url_imagem: null, empresa_id: "e1", ativo: true, ...extra,
});

describe("buscarProdutos", () => {
  beforeEach(() => rpcMock.mockReset());

  it("não chama o banco com termo abaixo de 3 caracteres ou sem empresa", async () => {
    expect(await buscarProdutos({ empresaId: "e1", termo: " ab " })).toEqual([]);
    expect(await buscarProdutos({ empresaId: "", termo: "pneu" })).toEqual([]);
    expect(rpcMock).not.toHaveBeenCalled();
  });

  it("chama as duas RPCs com o termo sem espaços nas pontas", async () => {
    rpcMock.mockResolvedValue({ data: [], error: null });
    await buscarProdutos({ empresaId: "e1", termo: "  pneu aro ", limite: 30, limiteEan: 10 });
    expect(rpcMock).toHaveBeenCalledWith("rpc_buscar_produto", {
      p_empresa_id: "e1", p_termo: "pneu aro", p_somente_ativos: true, p_limite: 30, p_offset: 0,
    });
    expect(rpcMock).toHaveBeenCalledWith("rpc_buscar_produto_por_ean", {
      p_termo: "pneu aro", p_empresa_id: "e1", p_limite: 10,
    });
  });

  it("chama a RPC com o cliente como this", async () => {
    const recebidos: unknown[] = [];
    rpcMock.mockImplementation(function (this: unknown) {
      recebidos.push(this);
      return Promise.resolve({ data: [], error: null });
    });
    await buscarProdutos({ empresaId: "e1", termo: "pneu" });
    expect(recebidos).toEqual([supabase, supabase]);
  });

  it("propaga erro do banco para a tela mostrar a mensagem", async () => {
    rpcMock
      .mockResolvedValueOnce({ data: null, error: { message: "falhou", code: "P0001" } })
      .mockResolvedValueOnce({ data: [], error: null });
    await expect(buscarProdutos({ empresaId: "e1", termo: "pneu" })).rejects.toMatchObject({ message: "falhou" });
  });
});

describe("juntarResultadosBusca", () => {
  it("mantém a ordem da busca por texto e acrescenta os que só casaram pelo EAN", () => {
    const r = juntarResultadosBusca([prod("1"), prod("2")], [ean("3"), ean("1")], "e1");
    expect(r.map((p) => p.id)).toEqual(["1", "2", "3"]);
    expect(r[0].ean_match).toBe("7891");
    expect(r[2].ean_match).toBe("7893");
  });

  it("descarta pelo EAN produto inativo ou de outra empresa", () => {
    const r = juntarResultadosBusca([], [ean("4", { ativo: false }), ean("5", { empresa_id: "e2" }), ean("6")], "e1");
    expect(r.map((p) => p.id)).toEqual(["6"]);
  });
});
