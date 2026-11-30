import { describe, expect, it } from "vitest";
import { paramsApuracao, toleranciaValida } from "@/modules/inventario/novoInventarioApuracao";
import { SITUACAO_ENDERECO, rotuloEnderecoApuracao, textoTolerancia } from "@/modules/inventario/inventarioApuracao.service";

describe("criação do inventário geral por endereço", () => {
  it("todos os tipos levam modalidade (zona, endereço e rotativo também); tolerância em branco vale 0", () => {
    expect(paramsApuracao("ZONA", "SALDO", "5", "1", true)).toEqual({
      p_modalidade_apuracao: "SALDO", p_tolerancia_pct: 5, p_tolerancia_unidades: 1, p_permite_mesmo_operador_recontagem: true,
    });
    expect(paramsApuracao("ROTATIVO", "SALDO", "", "", false)).toMatchObject({ p_modalidade_apuracao: "SALDO" });
    expect(paramsApuracao("ENDERECO", "UNICA", "", "", false)).toMatchObject({ p_modalidade_apuracao: "UNICA" });
    expect(paramsApuracao("INVENTADO", "SALDO", "5", "1", true)).toEqual({});
    expect(paramsApuracao("SUBGRUPO_PRODUTO", "SALDO", "", "", false)).toEqual({
      p_modalidade_apuracao: "SALDO", p_tolerancia_pct: 0, p_tolerancia_unidades: 0, p_permite_mesmo_operador_recontagem: false,
    });
    expect(paramsApuracao("GERAL", "SALDO", "", "", false)).toEqual({
      p_modalidade_apuracao: "SALDO", p_tolerancia_pct: 0, p_tolerancia_unidades: 0, p_permite_mesmo_operador_recontagem: false,
    });
    expect(paramsApuracao("GERAL", "CONTAGENS", "2,5", "1", true)).toEqual({
      p_modalidade_apuracao: "CONTAGENS", p_tolerancia_pct: 2.5, p_tolerancia_unidades: 1, p_permite_mesmo_operador_recontagem: true,
    });
  });
  it("contagem única não manda tolerância nem recontagem", () => {
    expect(paramsApuracao("GERAL", "UNICA", "10", "3", true)).toEqual({
      p_modalidade_apuracao: "UNICA", p_tolerancia_pct: 0, p_tolerancia_unidades: 0, p_permite_mesmo_operador_recontagem: false,
    });
  });
  it("tolerância de 0 a 100% e unidades não negativas", () => {
    expect(toleranciaValida("", "")).toBe(true);
    expect(toleranciaValida("100", "0")).toBe(true);
    expect(toleranciaValida("101", "")).toBe(false);
    expect(toleranciaValida("", "-1")).toBe(false);
    expect(toleranciaValida("abc", "")).toBe(false);
  });
});

describe("apuração", () => {
  it("texto da tolerância", () => {
    expect(textoTolerancia("SALDO", 0, 0)).toBe("Sem tolerância");
    expect(textoTolerancia("SALDO", 10, 1)).toBe("Tolerância 10% ou 1 un");
    expect(textoTolerancia("UNICA", 10, 1)).toBe("Contagem única não usa tolerância");
  });
  it("situação do endereço: divergência é perigo, concluído é sucesso, cor nunca sozinha", () => {
    expect(SITUACAO_ENDERECO.EM_APURACAO).toEqual({ rotulo: "Com o supervisor", tom: "danger" });
    expect(SITUACAO_ENDERECO.CONCLUIDO.tom).toBe("success");
    expect(rotuloEnderecoApuracao({ descricao: " ", codigo: 1010 })).toBe("1010");
  });
});
