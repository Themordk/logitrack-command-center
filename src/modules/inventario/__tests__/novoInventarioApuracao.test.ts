import { describe, expect, it } from "vitest";
import { PERMISSAO_CRIAR_LIVRE, contadoPorEndereco, ehLivre, paramsApuracao } from "../novoInventarioApuracao";
import { ehAcaoSensivel } from "@/lib/perfisAcesso";
import { menuGrupoDoModulo } from "@/lib/menuRegistry";
import { produtoNoEscopo, textoEscopo, tipoSemEscopo } from "../inventarioEndereco.service";

describe("criação do inventário livre", () => {
  it("é contado por endereço e sempre em contagem única, sem tolerância", () => {
    expect(ehLivre("LIVRE")).toBe(true);
    expect(contadoPorEndereco("LIVRE")).toBe(true);
    expect(paramsApuracao("LIVRE", "SALDO", "5", "2", true)).toEqual({
      p_modalidade_apuracao: "UNICA", p_tolerancia_pct: 0, p_tolerancia_unidades: 0, p_permite_mesmo_operador_recontagem: false,
    });
    expect(paramsApuracao("GERAL", "SALDO", "5", "2", true).p_modalidade_apuracao).toBe("SALDO");
  });

  it("a permissão própria é sensível e fica no grupo Operação", () => {
    expect(ehAcaoSensivel({ codigo: PERMISSAO_CRIAR_LIVRE }, "EXECUTE")).toBe(true);
    expect(menuGrupoDoModulo(PERMISSAO_CRIAR_LIVRE)).toBe("operacao");
  });

  it("aceita qualquer produto, como o geral, e não mostra escopo", () => {
    expect(tipoSemEscopo("LIVRE")).toBe(true);
    const escopo = { tipo: "LIVRE", rotulo: "Livre · qualquer endereço do armazém" } as Parameters<typeof textoEscopo>[0];
    expect(produtoNoEscopo(escopo ?? null, { id: "p1" })).toBe(true);
    expect(textoEscopo(escopo)).toBeNull();
  });
});
