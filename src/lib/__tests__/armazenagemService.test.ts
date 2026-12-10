import { beforeEach, describe, expect, it, vi } from "vitest";
import type { DestinoArmazenagem } from "@/types/armazenagem";

vi.mock("@/integrations/supabase/client", () => ({ supabase: { rpc: vi.fn() } }));
import { guardarPulmaoHabilitado, lerPulmaoHabilitado, pickingInicial, permiteOutroPicking, preSelecionarDestino, quantidadeSugerida, tiposPickingDisponiveis, validarMinMaxPicking } from "../armazenagemService";

const destino: DestinoArmazenagem = {
  sucesso: true,
  produto: { produto_id: "p", sku: "1", descricao: "Produto", usa_picking: true, varios_pickings: false, fator_caixa: 1 },
  tarefa: null, quantidade: 10, pickings: [],
  pulmao: { saldo: 0, enderecos: 0, habilitado: false, enderecos_disponiveis: 0 },
  recomendacao: { destino: "PICKING", endereco_id: null, endereco: null, quantidade_picking: 2, quantidade_pulmao: 0, quantidade_sem_destino: 8, motivo: "Capacidade parcial" },
};

describe("destino da armazenagem", () => {
  beforeEach(() => localStorage.clear());
  it("SEM_DESTINO nunca pré-seleciona um destino", () => {
    expect(preSelecionarDestino("SEM_DESTINO", false)).toBeNull();
    expect(preSelecionarDestino("SEM_DESTINO", true)).toBeNull();
  });
  it("SEM_PICKING sem pulmão segue para picking", () => {
    expect(preSelecionarDestino("SEM_PICKING", false)).toBe("PICKING");
  });
  it("SEM_PICKING com pulmão segue para pulmão", () => {
    expect(preSelecionarDestino("SEM_PICKING", true)).toBe("PULMAO");
  });
  it("PICKING e DIVIDIR pré-selecionam picking", () => {
    expect(preSelecionarDestino("PICKING", false)).toBe("PICKING");
    expect(preSelecionarDestino("DIVIDIR", true)).toBe("PICKING");
  });
  it("PULMAO pré-seleciona pulmão", () => {
    expect(preSelecionarDestino("PULMAO", true)).toBe("PULMAO");
  });
  it("capacidade parcial sugere somente as 2 unidades que cabem", () => {
    expect(quantidadeSugerida(destino, "PICKING", 10)).toBe(2);
  });
  it("DIVIDIR mantém apenas a parcela picking", () => {
    expect(quantidadeSugerida({ ...destino, recomendacao: { ...destino.recomendacao, destino: "DIVIDIR", quantidade_sem_destino: 0, quantidade_pulmao: 8 } }, "PICKING", 10)).toBe(2);
  });
  it("sem valor guardado exibe pulmão", () => {
    expect(lerPulmaoHabilitado("a")).toBe(true);
  });
  it("offline usa S/N por armazém sem misturar armazéns", () => {
    guardarPulmaoHabilitado("a", false);
    guardarPulmaoHabilitado("b", true);
    expect(localStorage.getItem("coletor_armazem_tem_pulmao_a")).toBe("N");
    expect(localStorage.getItem("coletor_armazem_tem_pulmao_b")).toBe("S");
    expect(lerPulmaoHabilitado("a")).toBe(false);
    expect(lerPulmaoHabilitado("b")).toBe(true);
  });
});

describe("vários pickings", () => {
  const picking = (id: string, mapeado = true) => ({ endereco_id: id, endereco: id, situacao: "OCUPADO", saldo: 0, est_minimo: 1, est_maximo: 8, cabe: 0, status: "CHEIO" as const, mapeado });
  const outro: DestinoArmazenagem = {
    ...destino,
    produto: { ...destino.produto, varios_pickings: true, permite_outro_picking: true },
    quantidade: 8,
    pickings: [picking("A"), picking("G", false)],
    recomendacao: { destino: "OUTRO_PICKING", endereco_id: null, endereco: null, quantidade_picking: 0, quantidade_pulmao: 0, quantidade_sem_destino: 0, quantidade_outro_picking: 8, motivo: "Picking cheio" },
  };
  it("OUTRO_PICKING pré-seleciona picking, com ou sem pulmão", () => {
    expect(preSelecionarDestino("OUTRO_PICKING", false)).toBe("PICKING");
    expect(preSelecionarDestino("OUTRO_PICKING", true)).toBe("PICKING");
  });
  it("OUTRO_PICKING não deixa nenhum picking escolhido; recomendação com endereço escolhe ele", () => {
    expect(pickingInicial(outro)).toBeNull();
    expect(pickingInicial({ ...outro, recomendacao: { ...outro.recomendacao, destino: "PICKING", endereco_id: "A" } })).toBe("A");
  });
  it("sem recomendação escolhe o primeiro picking mapeado, nunca um não mapeado", () => {
    expect(pickingInicial({ ...outro, pickings: [picking("G", false), picking("A")], recomendacao: { ...outro.recomendacao, destino: "PULMAO" } })).toBe("A");
  });
  it("permite outro picking só quando o banco diz", () => {
    expect(permiteOutroPicking(outro)).toBe(true);
    expect(permiteOutroPicking(destino)).toBe(false);
    expect(permiteOutroPicking(null)).toBe(false);
  });
  it("espaço só para parte: picking recomendado recebe a parte que cabe; outro endereço recebe o restante", () => {
    const parcial: DestinoArmazenagem = { ...outro, recomendacao: { ...outro.recomendacao, destino: "PICKING", endereco_id: "A", quantidade_picking: 2, quantidade_outro_picking: 6 } };
    expect(quantidadeSugerida(parcial, "PICKING", 8)).toBe(2);
    expect(quantidadeSugerida(parcial, "PICKING", 8, true)).toBe(6);
    expect(quantidadeSugerida(outro, "PICKING", 8, true)).toBe(8);
  });
  it("tipos do picking novo seguem a lista do banco (todos quando não vem lista)", () => {
    expect(tiposPickingDisponiveis(undefined)).toEqual(["FRACIONADO", "MASTER", "PDV"]);
    expect(tiposPickingDisponiveis(["PDV", "MASTER"])).toEqual(["MASTER", "PDV"]);
  });
  it("mínimo e máximo seguem a regra do banco", () => {
    expect(validarMinMaxPicking("", "10")).toMatch(/Preencha/);
    expect(validarMinMaxPicking("-1", "10")).toMatch(/a partir de zero/);
    expect(validarMinMaxPicking("5", "2")).toMatch(/mínimo não pode ser maior/);
    expect(validarMinMaxPicking("5", "0")).toBeNull();
    expect(validarMinMaxPicking("1", "10")).toBeNull();
  });
});
