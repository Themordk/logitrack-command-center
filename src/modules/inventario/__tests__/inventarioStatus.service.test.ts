import { describe, expect, it } from "vitest";
import {
  acaoExigeMotivo,
  acoesDoStatus,
  inventarioEmAberto,
  lerCobertura,
  podeExecutarAcao,
  textoPrazo,
} from "../inventarioStatus.service";

describe("acoesDoStatus", () => {
  it("o livre finaliza direto da contagem; os demais por endereço só em apuração", () => {
    expect(acoesDoStatus("EM_CONTAGEM", true, true)).toEqual(["PAUSAR", "FINALIZAR", "ENCERRAR", "CANCELAR"]);
    expect(acoesDoStatus("EM_CONTAGEM", true)).toEqual(["PAUSAR", "ENCERRAR", "CANCELAR"]);
    expect(acoesDoStatus("EM_APURACAO", true, true)).toEqual(["RETOMAR", "FINALIZAR", "ENCERRAR", "CANCELAR"]);
  });

  it("oferece só cancelar antes da contagem", () => {
    expect(acoesDoStatus("CRIADO")).toEqual(["CANCELAR"]);
  });
  it("em contagem: pausar, finalizar, encerrar e cancelar", () => {
    expect(acoesDoStatus("EM_CONTAGEM")).toEqual(["PAUSAR", "FINALIZAR", "ENCERRAR", "CANCELAR"]);
  });
  it("pausado: retomar em vez de pausar", () => {
    expect(acoesDoStatus("EM_ANALISE")).toEqual(["RETOMAR", "FINALIZAR", "ENCERRAR", "CANCELAR"]);
  });
  it("finalizado e cancelado não têm ação", () => {
    expect(acoesDoStatus("FINALIZADO")).toEqual([]);
    expect(acoesDoStatus("CANCELADO")).toEqual([]);
  });
});

describe("regras de exibição", () => {
  it("encerrar e cancelar pedem motivo", () => {
    expect(acaoExigeMotivo("ENCERRAR")).toBe(true);
    expect(acaoExigeMotivo("CANCELAR")).toBe(true);
    expect(acaoExigeMotivo("FINALIZAR")).toBe(false);
  });
  it("inventário em aberto inclui pausado, não finalizado nem cancelado", () => {
    expect(inventarioEmAberto("EM_ANALISE")).toBe(true);
    expect(inventarioEmAberto("FINALIZADO")).toBe(false);
    expect(inventarioEmAberto("CANCELADO")).toBe(false);
  });
  it("permissão: ação própria ou Inventário · Alterar", () => {
    const so = (perm: string) => (m: string, a: string) => `${m}:${a}` === perm;
    expect(podeExecutarAcao(so("web.atividades.inventario.supervisao:EXECUTE"), "CANCELAR")).toBe(true);
    expect(podeExecutarAcao(so("web.atividades.inventario:UPDATE"), "ENCERRAR")).toBe(true);
    expect(podeExecutarAcao(so("web.atividades.inventario.pausar:EXECUTE"), "CANCELAR")).toBe(false);
  });
  it("texto do prazo", () => {
    expect(textoPrazo(9, 7)).toBe("Aberto há 9 dias · prazo 7");
    expect(textoPrazo(1, null)).toBe("Aberto há 1 dia");
    expect(textoPrazo(null, 7)).toBeNull();
  });
});

describe("lerCobertura", () => {
  it("converte os números que o banco manda como texto", () => {
    const c = lerCobertura({
      pares_nao_visitados: 29,
      enderecos_nao_visitados: 13,
      skus_nao_visitados: 24,
      unidades_nao_visitadas: "12219.000000",
      amostra: [{ endereco: "R01-P01-N01-A001", sku: "ABC", descricao: null, saldo: "5.000000" }],
    });
    expect(c?.unidades_nao_visitadas).toBe(12219);
    expect(c?.amostra[0].saldo).toBe(5);
  });
  it("sem dados devolve null", () => {
    expect(lerCobertura(undefined)).toBeNull();
  });
});

describe("acoesDoStatus · inventário por endereço", () => {
  it("em contagem não oferece Finalizar (só depois de encerrar a contagem)", () => {
    expect(acoesDoStatus("EM_CONTAGEM", true)).toEqual(["PAUSAR", "ENCERRAR", "CANCELAR"]);
    expect(acoesDoStatus("EM_ANALISE", true)).toEqual(["RETOMAR", "ENCERRAR", "CANCELAR"]);
  });
  it("em apuração: retomar a contagem, finalizar, encerrar com pendências ou cancelar", () => {
    expect(acoesDoStatus("EM_APURACAO", true)).toEqual(["RETOMAR", "FINALIZAR", "ENCERRAR", "CANCELAR"]);
    expect(acoesDoStatus("EM_APURACAO")).toEqual(["FINALIZAR", "ENCERRAR", "CANCELAR"]);
  });
});
