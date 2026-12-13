import { beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({ rpc: vi.fn(), cache: new Map<string, unknown>() }));
vi.mock("@/integrations/supabase/client", () => ({ supabase: { rpc: mocks.rpc } }));
vi.mock("@/lib/offlineStore", () => ({
  cacheData: (k: string, v: unknown) => { mocks.cache.set(k, v); return Promise.resolve(); },
  getCachedData: (k: string) => Promise.resolve(mocks.cache.get(k) ?? null),
}));

import {
  avaliarMontagem,
  buscarMontagem,
  camadaAtual,
  converterQuantidade,
  ErroMontagem,
  registrarConfirmacaoLocal,
  somarNaHU,
  textoCamadasNaHU,
  type MontagemHU,
  type PadraoPallet,
} from "@/modules/recebimento/montagemHU";

// 5050328: lastro 5, camada 10, caixa 8 un., 2,3 kg → 50 cx / 400 un. / 920 kg
const padrao: PadraoPallet = {
  produto_id: "p1", tem_padrao: true, lastro: 5, camada: 10, un_por_caixa: 8, cx_por_pallet: 50, un_por_pallet: 400, peso_un: 2.3,
};
const naHU = (un: number, outros = 0): MontagemHU => somarNaHU({
  produto: padrao,
  hu: { hu_id: "h1", codigo_hu: "HU-000000115", status: "ABERTA", tipo_hu: "PALLET", produtos: outros > 0 ? 1 : 0, unidades: 0 },
  na_hu: { unidades: 0, caixas: 0, sobra_un: 0, camadas_completas: 0, caixas_na_camada: 0, ainda_cabe_un: 400 },
  ocupacao: { fracao: outros, mista: outros > 0, produtos_sem_padrao: 0 },
  peso: { estimado_kg: 0, pallet_kg: 920 },
}, un);

describe("converterQuantidade", () => {
  it("camadas e caixas", () => {
    expect(converterQuantidade(320, padrao)).toBe("= 40 cx = 8 camadas");
    expect(converterQuantidade(136, padrao)).toBe("= 3 camadas + 2 cx");
    expect(converterQuantidade(140, padrao)).toBe("= 3 camadas + 2 cx + 4 un.");
    expect(converterQuantidade(24, padrao)).toBe("= 3 cx");
    expect(converterQuantidade(5, padrao)).toBe("");
    expect(converterQuantidade(0, padrao)).toBe("");
  });

  it("sem padrão de pallet: só caixas; sem caixa: nada", () => {
    const soCaixa: PadraoPallet = { ...padrao, tem_padrao: false, lastro: null, camada: null, cx_por_pallet: null, un_por_pallet: null };
    expect(converterQuantidade(30, { ...soCaixa, un_por_caixa: 12 })).toBe("= 2 cx + 6 un.");
    expect(converterQuantidade(30, { ...soCaixa, un_por_caixa: 1 })).toBe("");
  });

  it("caixa de 1 unidade com padrão conta camadas", () => {
    expect(converterQuantidade(10, { ...padrao, un_por_caixa: 1, un_por_pallet: 50 })).toBe("= 2 camadas");
  });
});

describe("avaliarMontagem", () => {
  it("passa do pallet de um produto só", () => {
    const a = avaliarMontagem(naHU(136), 320);
    expect(a).toMatchObject({ excede: true, excessoUn: 56, excessoCx: 7, naHuDepoisUn: 456 });
  });

  it("completa o pallet sem passar", () => {
    expect(avaliarMontagem(naHU(136), 264)?.excede).toBe(false);
  });

  it("pallet misto soma a ocupação dos outros produtos", () => {
    const a = avaliarMontagem(naHU(136, 0.5), 100);
    expect(a?.excede).toBe(true);
    expect(a?.excessoUn).toBe(36);
    expect(a?.depois).toBeCloseTo(1.09);
  });

  it("sem HU ou sem padrão não compara", () => {
    expect(avaliarMontagem({ ...naHU(0), hu: null }, 999)).toBeNull();
    expect(avaliarMontagem({ ...naHU(0), produto: { ...padrao, tem_padrao: false } }, 999)).toBeNull();
  });
});

describe("textos da HU", () => {
  it("camadas na HU e camada atual", () => {
    const m = naHU(136);
    expect(textoCamadasNaHU(m)).toBe("3 camadas + 2 cx");
    expect(camadaAtual(m)).toBe(4);
    expect(m.na_hu?.ainda_cabe_un).toBe(264);
    expect(m.peso?.estimado_kg).toBe(312.8);
    expect(textoCamadasNaHU(naHU(400))).toBe("pallet completo");
    expect(camadaAtual(naHU(400))).toBeNull();
    expect(textoCamadasNaHU(naHU(16))).toBe("2 cx");
  });
});

describe("buscarMontagem", () => {
  beforeEach(() => { mocks.rpc.mockReset(); mocks.cache.clear(); });

  it("lê o banco, guarda no aparelho e usa a guardada sem sinal", async () => {
    mocks.rpc.mockResolvedValueOnce({ data: { sucesso: true, dados: {
      produto: { ...padrao }, hu: { hu_id: "h1", codigo_hu: "HU-1", status: "ABERTA", produtos: 1, unidades: 136 },
      na_hu: { unidades: 136, caixas: 17, sobra_un: 0, camadas_completas: 3, caixas_na_camada: 2, ainda_cabe_un: 264 },
      ocupacao: { fracao: 0.34, mista: false, produtos_sem_padrao: 0 }, peso: { estimado_kg: 312.8, pallet_kg: 920 },
    } }, error: null });
    const online = await buscarMontagem("h1", "p1", true);
    expect(mocks.rpc).toHaveBeenCalledWith("rpc_coletor_hu_montagem", { p_hu_id: "h1", p_produto_id: "p1" });
    expect(online?.na_hu?.caixas).toBe(17);

    await registrarConfirmacaoLocal(online as MontagemHU, 40);
    const offline = await buscarMontagem("h1", "p1", false);
    expect(offline?.na_hu?.unidades).toBe(176);
    expect(offline?.ocupacao?.fracao).toBeCloseTo(0.44);
  });

  it("recusa do banco vira erro com código", async () => {
    mocks.rpc.mockResolvedValueOnce({ data: { sucesso: false, codigo: "NAO_ENCONTRADO", mensagem: "HU não encontrada." }, error: null });
    await expect(buscarMontagem("x", "p1", true)).rejects.toBeInstanceOf(ErroMontagem);
  });

  it("falha de rede cai no aparelho", async () => {
    mocks.rpc.mockRejectedValueOnce(new Error("Failed to fetch"));
    expect(await buscarMontagem("h9", "p1", true)).toBeNull();
  });
});
