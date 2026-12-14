import { describe, expect, it } from "vitest";
import { aceitaFracao, decomporCaixas, erroFracao, lerQuantidade, textoCaixas, textoQuantidadeCaixas, unidadesDeCaixas } from "../quantidadeCaixa";

describe("quantidade em caixas + unidades", () => {
  it("fator 8 e 18 un. = 2 cx + 2 un.", () => {
    expect(decomporCaixas(18, 8)).toEqual({ caixas: 2, unidades: 2 });
    expect(textoCaixas(18, 8)).toBe("2 cx + 2 un.");
    expect(textoQuantidadeCaixas(18, 8)).toBe("2 cx + 2 un. · 18 un.");
  });
  it("caixa cheia sem resto e menos de uma caixa", () => {
    expect(textoQuantidadeCaixas(16, 8)).toBe("2 cx · 16 un.");
    expect(textoQuantidadeCaixas(5, 8)).toBe("5 un.");
    expect(textoCaixas(5, 8)).toBe("5 un.");
  });
  it("sem fator de caixa (nulo, 0 ou 1) mostra só unidades", () => {
    for (const f of [null, undefined, 0, 1]) {
      expect(decomporCaixas(18, f)).toBeNull();
      expect(textoCaixas(18, f)).toBeNull();
      expect(textoQuantidadeCaixas(18, f)).toBe("18 un.");
    }
  });
  it("milhar em pt-BR e volta para unidades", () => {
    expect(textoQuantidadeCaixas(1205, 12)).toBe("100 cx + 5 un. · 1.205 un.");
    expect(unidadesDeCaixas(2, 2, 8)).toBe(18);
    expect(unidadesDeCaixas(0, 7, 1)).toBe(7);
    expect(unidadesDeCaixas(-1, -3, 8)).toBe(0);
  });

  it("fração só para peso variável ou METROS", () => {
    expect(aceitaFracao({ peso_variavel: false, tipo_controle: "UNIDADE" })).toBe(false);
    expect(aceitaFracao({ peso_variavel: true, tipo_controle: "UNIDADE" })).toBe(true);
    expect(aceitaFracao({ peso_variavel: false, tipo_controle: "METROS" })).toBe(true);
    expect(aceitaFracao({ aceita_fracao: false, peso_variavel: true })).toBe(false);
    expect(erroFracao(1.5, false)).toMatch(/não aceita quantidade fracionada/);
    expect(erroFracao(2, false)).toBeNull();
    expect(erroFracao(1.5, true)).toBeNull();
  });

  it("lê vírgula como decimal", () => {
    expect(lerQuantidade("1,5")).toBe(1.5);
    expect(lerQuantidade(" 12 ")).toBe(12);
    expect(lerQuantidade("")).toBe(0);
    expect(Number.isNaN(lerQuantidade("1,2,3"))).toBe(true);
  });
});
