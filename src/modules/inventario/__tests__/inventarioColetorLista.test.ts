import { describe, expect, it } from "vitest";
import {
  linhaAndamento, linhaEscopo, statusColetor, textoPlanejado,
  type DadosCardInventario, type InventarioListaColetor,
} from "@/modules/inventario/inventarioColetorLista";

const inv = (tipo: string): InventarioListaColetor => ({ id: "i", numero_inventario: 211, tipo_inventario: tipo, origem: "MANUAL", status: "EM_CONTAGEM" });
const card = (extra: Partial<DadosCardInventario> = {}): DadosCardInventario => ({
  id: "i", tipo_execucao: "ATUALIZACAO", descricao: null, data_planejada: null, criterio_selecao: null, curva: null,
  modalidade_apuracao: null, escopo: null, itens_total: 0, itens_concluidos: 0, itens_divergentes: 0,
  pendentes_1: 0, pendentes_2: 0, pendentes_3: 0, enderecos: null, ...extra,
});

describe("cards de inventário no coletor", () => {
  it("escopo: tipo com o que será contado", () => {
    expect(linhaEscopo(inv("PRODUTO"), card({ escopo: "123456 · FILTRO AR GOL" }))).toBe("Por produto · 123456 · FILTRO AR GOL");
    expect(linhaEscopo(inv("GERAL"), card({ modalidade_apuracao: "SALDO" }))).toBe("Geral · Contagem × saldo");
    expect(linhaEscopo(inv("GERAL"), card())).toBe("Geral · Contagem sem endereço");
    expect(linhaEscopo(inv("LIVRE"), card({ modalidade_apuracao: "UNICA" }))).toBe("Livre · Qualquer endereço · só os itens lidos");
    expect(linhaEscopo(inv("ROTATIVO"), card({ criterio_selecao: "SAIDAS" }))).toBe("Rotativo · Saídas do período");
    expect(linhaEscopo(inv("GRUPO_PRODUTO"))).toBe("Por grupo de produto");
  });

  it("andamento sem saldo: itens por contagem, endereços ou contagem livre", () => {
    expect(linhaAndamento(inv("PRODUTO"), card({ itens_total: 40, itens_concluidos: 28, pendentes_2: 3, pendentes_3: 1 })))
      .toBe("28 de 40 itens contados · 3 na 2ª contagem · 1 na divergência");
    expect(linhaAndamento(inv("GERAL"), card({ modalidade_apuracao: "SALDO", enderecos: { concluidos: 1, para_recontar: 2, em_contagem: 0, com_supervisor: 0 } })))
      .toBe("1 endereço concluído · 2 para recontar");
    expect(linhaAndamento(inv("GERAL"), card({ modalidade_apuracao: "UNICA", enderecos: { concluidos: 0, para_recontar: 0, em_contagem: 0, com_supervisor: 0 } })))
      .toBe("Nenhum endereço contado ainda");
    expect(linhaAndamento(inv("PRODUTO"), card())).toBe("Sem itens para contar");
    expect(linhaAndamento(inv("PRODUTO"))).toBeNull();
  });

  it("status em caixa de frase com tom do design system; data planejada só fora de hoje", () => {
    expect(statusColetor("EM_CONTAGEM")).toEqual({ rotulo: "Em contagem", tom: "info" });
    expect(statusColetor("AGUARDANDO_RECONTAGEM").tom).toBe("warning");
    expect(textoPlanejado(card({ data_planejada: "2026-11-29" }), "2026-11-29")).toBeNull();
    expect(textoPlanejado(card({ data_planejada: "2026-12-02" }), "2026-11-29")).toBe("Planejado para 02/12/2026");
  });
});
