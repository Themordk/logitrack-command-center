import { describe, expect, it } from "vitest";
import {
  descreverTipo,
  formatarDiferenca,
  formatarEndereco,
  formatarQtd,
  inventarioAberto,
  normalizarResposta,
  RESULTADO_ITEM,
} from "../inventarioItens.service";

describe("inventarioItens · exibição", () => {
  it("diferença sempre com sinal; ausente não vira zero", () => {
    expect(formatarDiferenca(5)).toBe("+5");
    expect(formatarDiferenca(-2)).toBe("−2");
    expect(formatarDiferenca(0)).toBe("0");
    expect(formatarDiferenca(1.5)).toBe("+1,5");
    expect(formatarDiferenca(null)).toBe("—");
  });

  it("contagem que não existiu aparece como traço, não como 0", () => {
    expect(formatarQtd(null)).toBe("—");
    expect(formatarQtd(0)).toBe("0");
    expect(formatarQtd(1234)).toBe("1.234");
  });

  it("endereço usa a descrição do cadastro e monta R-P-N-A sem ela", () => {
    expect(formatarEndereco({ endereco_descricao: "R04-P01-N03-A101", rua: 4, predio: 1, nivel: 3, apto: 101 })).toBe("R04-P01-N03-A101");
    expect(formatarEndereco({ endereco_descricao: null, rua: 4, predio: 1, nivel: 3, apto: 7 })).toBe("R04-P01-N03-A007");
  });

  it("divergência é perigo, a resolver é atenção, conforme é sucesso", () => {
    expect(RESULTADO_ITEM.SOBRA.tom).toBe("danger");
    expect(RESULTADO_ITEM.FALTA.tom).toBe("danger");
    expect(RESULTADO_ITEM.A_RESOLVER.tom).toBe("warning");
    expect(RESULTADO_ITEM.CONFORME.tom).toBe("success");
    expect(RESULTADO_ITEM.PENDENTE.rotulo).toBe("Não contado");
  });

  it("tipo e execução em texto de gente", () => {
    expect(descreverTipo("PRODUTO", "ATUALIZACAO")).toBe("Por produto · atualização de estoque");
    expect(descreverTipo("GERAL", "AUDITORIA")).toBe("Geral · auditoria");
  });

  it("só inventário em contagem aceita ações de contagem", () => {
    expect(inventarioAberto("EM_CONTAGEM")).toBe(true);
    expect(inventarioAberto("AGUARDANDO_RECONTAGEM")).toBe(true);
    expect(inventarioAberto("FINALIZADO")).toBe(false);
    expect(inventarioAberto("EM_ANALISE")).toBe(false);
  });
});

describe("inventarioItens · normalização da resposta", () => {
  it("converte numeric em texto e mantém nulos como nulos (caso do inventário 101)", () => {
    const r = normalizarResposta({
      sucesso: true,
      total: 1,
      inventario: { id: "x", numero: 101, status: "FINALIZADO", tipo: "PRODUTO", execucao: "ATUALIZACAO" },
      kpis: { itens: 1, sobras: 1, conformes: 0, acuracidade: "0.0", unidades_sobra: "5.000000" },
      itens: [{ id: "t", c1: 8, c2: 6, c3: 6, final: 6, esperado: "1.000000", diferenca: "5.000000", resultado: "SOBRA", proxima_contagem: null }],
    });
    expect(r.kpis.acuracidade).toBe(0);
    expect(r.kpis.unidades_sobra).toBe(5);
    expect(r.kpis.faltas).toBe(0);
    expect(r.itens[0].diferenca).toBe(5);
    expect(r.itens[0].esperado).toBe(1);
    expect(r.itens[0].c3).toBe(6);
    expect(r.itens[0].proxima_contagem).toBeNull();
  });
});
