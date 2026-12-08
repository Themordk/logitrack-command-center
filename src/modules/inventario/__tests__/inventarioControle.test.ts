import { describe, expect, it } from "vitest";
import {
  argsResolverProduto, conferirLinhasResolver, controlaLoteOuValidade, normalizarProduto, resumoProduto,
  rotuloControle, textoMudanca, totalLinhas, type LinhaResolver,
} from "@/modules/inventario/inventarioControle";
import { linhaItem } from "@/modules/inventario/inventarioAcompanhamento.service";

const base = { produto_id: "p1", sku: "101111", descricao: "Parabrisa Gol", tipo_controle: "VALIDADE" };

describe("motivo da diferença por produto", () => {
  it("mesma quantidade com outra validade", () => {
    const p = normalizarProduto({
      ...base, saldo_sistema: 1000, contado: 1000, diferenca: 0, valor: 0, linhas: 2, linhas_divergentes: 2, completo: true,
      motivos: ["VALIDADE"], mudancas: [{ campo: "VALIDADE", de: ["2027-01-01"], para: ["2027-05-01"] }],
    });
    expect(resumoProduto(p)).toBe("Mesma quantidade (1.000); validade 01/01/2027 → 01/05/2027");
  });

  it("quantidade e lote juntos; lote vazio vira 'sem lote'", () => {
    const p = normalizarProduto({
      ...base, tipo_controle: "LOTE", saldo_sistema: 10, contado: 8, diferenca: -2, linhas: 2, linhas_divergentes: 2,
      motivos: ["QUANTIDADE", "LOTE"], mudancas: [{ campo: "LOTE", de: ["L1"], para: [null] }],
    });
    expect(resumoProduto(p)).toBe("Sistema 10 · contado 8 (−2); lote L1 → sem lote");
    expect(textoMudanca({ campo: "FABRICACAO", de: [null], para: ["2026-01-01"] })).toBe("fabricação sem fabricação → 01/01/2026");
  });

  it("só quantidade, sem diferença e ainda em contagem", () => {
    expect(resumoProduto(normalizarProduto({ ...base, saldo_sistema: 5, contado: 3, diferenca: -2, motivos: ["QUANTIDADE"] })))
      .toBe("Sistema 5 · contado 3 (−2)");
    expect(resumoProduto(normalizarProduto({ ...base, saldo_sistema: 5, contado: 5, diferenca: 0, motivos: [] }))).toBe("Sem diferença (5)");
    expect(resumoProduto(normalizarProduto({ ...base, saldo_sistema: 5, contado: null, completo: false }))).toBe("Ainda em contagem");
  });

  it("rótulo da linha e tipo de controle", () => {
    expect(rotuloControle({ lote: "L1", fabricacao: "2026-01-01", validade: "2027-01-01" })).toBe("lote L1 · fab. 01/01/2026 · val. 01/01/2027");
    expect(rotuloControle({ lote: null, validade: null, fabricacao: null, hu: null })).toBe("");
    expect(controlaLoteOuValidade("VALIDADE")).toBe(true);
    expect(controlaLoteOuValidade("LOTE")).toBe(true);
    expect(controlaLoteOuValidade("UNIDADE")).toBe(false);
    expect(controlaLoteOuValidade(null)).toBe(false);
  });

  it("fila: troca de validade sem diferença de quantidade", () => {
    expect(linhaItem({
      sku: "101111", descricao: "Parabrisa", saldo_sistema: 1000, contado: 1000, diferenca: 0, valor: 0,
      motivos: ["VALIDADE"], mudancas: [{ campo: "VALIDADE", de: ["2027-01-01"], para: ["2027-05-01"] }],
    })).toBe("101111 Parabrisa · mesma quantidade (1.000) · validade 01/01/2027 → 01/05/2027");
    expect(linhaItem({
      sku: "7", descricao: null, saldo_sistema: 6, contado: 4, diferenca: -2, valor: -2,
      motivos: ["QUANTIDADE", "LOTE"], mudancas: [{ campo: "LOTE", de: ["L1"], para: ["L2"] }],
    })).toBe("7 · sistema 6 · contado 4 · −2 · lote L1 → L2");
  });
});

describe("Resolver do produto", () => {
  const linha = (o: Partial<LinhaResolver>): LinhaResolver => ({ chave: "k", lote: "", fabricacao: "", validade: "", quantidade: "", ...o });

  it("confere as linhas antes de enviar", () => {
    expect(conferirLinhasResolver([linha({ tarefa_id: "t1", quantidade: "" })], "VALIDADE")).toMatch(/quantidade/);
    expect(conferirLinhasResolver([linha({ tarefa_id: "t1", quantidade: "0" })], "VALIDADE")).toBeNull();
    expect(conferirLinhasResolver([linha({ quantidade: "4", validade: "2027-08-01" })], "VALIDADE")).toBe("Informe fabricação e validade da nova linha.");
    expect(conferirLinhasResolver([linha({ quantidade: "4", fabricacao: "2026-01-01", validade: "2027-08-01" })], "LOTE")).toBe("Informe o lote da nova linha.");
    expect(conferirLinhasResolver([linha({ quantidade: "4", fabricacao: "2028-01-01", validade: "2027-08-01" })], "VALIDADE")).toMatch(/fabricação não pode/);
    expect(conferirLinhasResolver([linha({ quantidade: "0", fabricacao: "2026-01-01", validade: "2027-08-01" })], "VALIDADE")).toMatch(/maior que zero/);
  });

  it("monta os argumentos e soma o total (vírgula decimal)", () => {
    const ls = [
      linha({ chave: "a", tarefa_id: "t1", quantidade: "6" }),
      linha({ chave: "b", lote: " L9 ", fabricacao: "2026-02-01", validade: "2027-08-01", quantidade: "4,5" }),
    ];
    expect(totalLinhas(ls)).toBe(10.5);
    expect(argsResolverProduto(ls)).toEqual([
      { tarefa_id: "t1", quantidade: 6 },
      { lote: "L9", fabricacao: "2026-02-01", validade: "2027-08-01", quantidade: 4.5 },
    ]);
  });
});
