import { describe, it, expect, vi } from "vitest";
import { calcularResumoMovimentacoes, pareceEtiquetaHU, textoHU } from "../movimentacoes.service";

vi.mock("@/integrations/supabase/client", () => ({ supabase: {} }));

// Ordem da RPC: mais recente primeiro.
const linhas = [
  { id: "e", criado_em: "2026-11-12T14:00:00.5+00:00", tipo_movimento: 99, estorno_da_execucao_id: "x",
    saldo_global_anterior: 7, saldo_global_posterior: 9, usuario: "ANA" },
  { id: "d", criado_em: "2026-11-11T10:00:00+00:00", tipo_movimento: 6, estorno_da_execucao_id: "",
    saldo_global_anterior: 8, saldo_global_posterior: 7, usuario: "ANA" },
  { id: "c", criado_em: "2026-11-10T10:00:00+00:00", tipo_movimento: 5, estorno_da_execucao_id: "",
    saldo_global_anterior: 10, saldo_global_posterior: 8, usuario: "BETO" },
  { id: "b", criado_em: "2026-11-09T10:00:00+00:00", tipo_movimento: 4, estorno_da_execucao_id: "",
    saldo_global_anterior: 10, saldo_global_posterior: 10, usuario: "BETO" },
  { id: "a", criado_em: "2026-11-08T10:00:00+00:00", tipo_movimento: 1, estorno_da_execucao_id: "",
    saldo_global_anterior: 0, saldo_global_posterior: 10, usuario: "—" },
];

describe("calcularResumoMovimentacoes", () => {
  it("classifica pelo efeito no saldo global e calcula saldo inicial/final", () => {
    const r = calcularResumoMovimentacoes(linhas);
    expect(r).toMatchObject({
      total: 5,
      entradas_qtd: 12, entradas_mov: 2,   // entrada +10 e estorno +2
      saidas_qtd: 3, saidas_mov: 2,        // separação −2 e inventário −1
      internas_mov: 1,                     // armazenagem
      inventario_mov: 1, inventario_liquido: -1,
      estornos_mov: 1,
      saldo_inicial: 0,                    // antes do movimento mais antigo
      saldo_final: 9,                      // depois do mais recente
      ultimo_movimento: "2026-11-12T14:00:00.5+00:00",
      usuarios: 2,                         // "—" não conta
    });
  });

  it("não depende da ordem das linhas", () => {
    const r = calcularResumoMovimentacoes([...linhas].reverse());
    expect(r.saldo_inicial).toBe(0);
    expect(r.saldo_final).toBe(9);
  });

  it("com mais de um SKU (busca por HU ou lote) não soma saldos de produtos diferentes", () => {
    const r = calcularResumoMovimentacoes([
      { ...linhas[0], sku: "611" },
      { ...linhas[4], sku: "722" },
    ]);
    expect(r.skus).toBe(2);
    expect(r.saldo_inicial).toBeNull();
    expect(r.saldo_final).toBeNull();
    expect(r.entradas_qtd).toBe(12);
  });

  it("lista vazia devolve zeros e saldos nulos", () => {
    expect(calcularResumoMovimentacoes([])).toMatchObject({
      total: 0, entradas_qtd: 0, saidas_qtd: 0, saldo_inicial: null, saldo_final: null, ultimo_movimento: null,
    });
  });
});

describe("textoHU", () => {
  it("mostra o código da HU, as duas quando origem e destino diferem e traço sem HU", () => {
    expect(textoHU({ hu_codigo: "HU-000000123", hu_destino_codigo: "" })).toBe("HU-000000123");
    expect(textoHU({ hu_codigo: "HU-000000123", hu_destino_codigo: "HU-000000123" })).toBe("HU-000000123");
    expect(textoHU({ hu_codigo: "HU-000000123", hu_destino_codigo: "HU-000000140" })).toBe("HU-000000123 → HU-000000140");
    expect(textoHU({ hu_codigo: "", hu_destino_codigo: "HU-000000140" })).toBe("— → HU-000000140");
    expect(textoHU({ hu_codigo: null, hu_destino_codigo: null })).toBe("—");
  });
});

describe("pareceEtiquetaHU", () => {
  it("reconhece o código HU- e a leitura GS1 do SSCC, mas não números soltos", () => {
    expect(pareceEtiquetaHU("HU-000000123")).toBe(true);
    expect(pareceEtiquetaHU(" hu-12 ")).toBe(true);
    expect(pareceEtiquetaHU("]C100789123456789012345")).toBe(true);
    expect(pareceEtiquetaHU("(00)789123456789012345")).toBe(true);
    expect(pareceEtiquetaHU("789123456789012345")).toBe(false);
    expect(pareceEtiquetaHU("9012198")).toBe(false);
    expect(pareceEtiquetaHU("LT2021")).toBe(false);
  });
});
