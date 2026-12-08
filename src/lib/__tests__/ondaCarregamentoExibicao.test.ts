import { describe, expect, it } from "vitest";
import {
  acoesOnda,
  contarFiltrosItensOnda,
  faltaSepararItem,
  filtrosItensOndaVisiveis,
  itemOndaAtendeFiltro,
  ordenarItensOnda,
  progressoOnda,
  seloExecucaoOnda,
  seloPrioridade,
  seloStatusItemOnda,
  seloStatusOnda,
  situacaoItemOnda,
  STATUS_ONDA,
  textoProgressoOnda,
  type ItemExibicaoOnda,
} from "../ondaCarregamentoExibicao";

const item = (p: Partial<ItemExibicaoOnda>): ItemExibicaoOnda => ({
  id: "x", movimento_item_id: "x", sku: "1", descricao: "Item", qtd_esperada: 10, qtd_separada: 0,
  qtd_conferida: 0, qtd_cortada: 0, status: "PENDENTE", auto_separacao: false, ...p,
});

describe("selos da onda", () => {
  it("cores por etapa: cinza só cancelada; parada esperando = warning; executando = info; fim = success", () => {
    const porTom = (t: string) => Object.entries(STATUS_ONDA).filter(([, v]) => v.tom === t).map(([k]) => k).sort();
    expect(porTom("neutral")).toEqual(["CANCELADA"]);
    expect(porTom("warning")).toEqual(["CONFERIDO", "CRIADA", "LIBERADO", "SEPARADO"]);
    expect(porTom("info")).toEqual(["EM_CARREGAMENTO", "EM_CONFERENCIA", "EM_PICKING"]);
    expect(porTom("success")).toEqual(["CONCLUIDA", "EXPORTADA_ERP"]);
    expect(seloStatusOnda("SEPARADO")).toEqual({ rotulo: "Separada", tom: "warning" });
    expect(seloStatusOnda("XYZ")).toEqual({ rotulo: "XYZ", tom: "neutral" });
  });

  it("item: cinza só cancelado; pendente e separado esperam a próxima etapa", () => {
    expect(seloStatusItemOnda("PENDENTE").tom).toBe("warning");
    expect(seloStatusItemOnda("SEPARADO").tom).toBe("warning");
    expect(seloStatusItemOnda("CONFERIDO").tom).toBe("success");
    expect(seloStatusItemOnda("CANCELADO").tom).toBe("neutral");
  });

  it("prioridade só aparece fora do normal", () => {
    expect(seloPrioridade("NORMAL")).toBeNull();
    expect(seloPrioridade("ALTA")).toEqual({ rotulo: "Prioridade alta", tom: "warning" });
    expect(seloPrioridade("URGENTE")?.tom).toBe("danger");
  });
});

describe("itens", () => {
  it("situação pelo status gravado", () => {
    expect(situacaoItemOnda("PENDENTE")).toBe("aguardando_separacao");
    expect(situacaoItemOnda("EM_PICKING")).toBe("aguardando_separacao");
    expect(situacaoItemOnda("SEPARADO")).toBe("aguardando_conferencia");
    expect(situacaoItemOnda("EMBARCADO")).toBe("concluido");
    expect(situacaoItemOnda("CORTE_TOTAL")).toBe("cortado");
    expect(seloStatusItemOnda("CORTE_TOTAL")).toEqual({ rotulo: "Cortado", tom: "warning" });
    expect(seloStatusItemOnda("NOVO_STATUS").rotulo).toBe("Novo status");
  });

  it("falta separar desconta separado e cortado", () => {
    expect(faltaSepararItem(item({ qtd_esperada: 10, qtd_separada: 6, qtd_cortada: 1 }))).toBe(3);
    expect(faltaSepararItem(item({ qtd_esperada: 10, qtd_separada: 12 }))).toBe(0);
  });

  const semSaldo = new Set(["b"]);
  const itens = [
    item({ id: "a", movimento_item_id: "a", sku: "A", status: "SEPARADO", qtd_separada: 10 }),
    item({ id: "b", movimento_item_id: "b", sku: "B", status: "PENDENTE" }),
    item({ id: "c", movimento_item_id: "c", sku: "C", status: "CONFERIDO", qtd_separada: 8, qtd_cortada: 2, qtd_conferida: 8 }),
    item({ id: "d", movimento_item_id: "d", sku: "D", status: "EM_PICKING" }),
  ];

  it("conta e filtra", () => {
    expect(contarFiltrosItensOnda(itens, semSaldo)).toEqual({
      todos: 4, sem_saldo: 1, cortados: 1, aguardando_separacao: 2, aguardando_conferencia: 1,
    });
    expect(itemOndaAtendeFiltro(itens[2], "cortados", semSaldo)).toBe(true);
    expect(filtrosItensOndaVisiveis({ todos: 1, sem_saldo: 0, cortados: 0, aguardando_separacao: 0, aguardando_conferencia: 0 }, "todos"))
      .toEqual(["todos"]);
  });

  it("ordena sem saldo primeiro", () => {
    expect(ordenarItensOnda(itens, "situacao", semSaldo).map((i) => i.sku)).toEqual(["B", "D", "A", "C"]);
    expect(ordenarItensOnda(itens, "corte", semSaldo)[0].sku).toBe("C");
  });

  it("execução", () => {
    expect(seloExecucaoOnda("CONCLUIDA").tom).toBe("success");
    expect(seloExecucaoOnda("EM_ANDAMENTO").tom).toBe("info");
  });
});

describe("ações por status", () => {
  it("criada libera; em andamento convoca; finais não têm ação", () => {
    expect(acoesOnda("CRIADA").principal).toBe("liberar");
    expect(acoesOnda("EM_PICKING").principal).toBe("responsaveis");
    expect(acoesOnda("EM_PICKING").demais).toContain("retirar");
    expect(acoesOnda("CONFERIDO").principal).toBeNull();
    expect(acoesOnda("CONFERIDO").demais).toContain("limpar_conferencia");
    expect(acoesOnda("SEPARADO").demais).not.toContain("retirar");
    for (const s of ["CONCLUIDA", "CANCELADA", "EXPORTADA_ERP"]) expect(acoesOnda(s)).toEqual({ principal: null, demais: [] });
  });

  it("respeita a permissão", () => {
    const r = acoesOnda("CRIADA", (a) => a !== "liberar" && a !== "cancelar");
    expect(r.principal).toBeNull();
    expect(r.demais).toEqual(["responsaveis", "prioridade", "cancelar_excluir"]);
  });
});

describe("progresso", () => {
  it("separado e conferido sobre o esperado", () => {
    expect(progressoOnda(100, 50, 120)).toMatchObject({ fracSeparado: 0.5, fracConferido: 1 });
    expect(textoProgressoOnda(1200, 600, 0)).toBe("Separado 600/1.200 · Conferido 0/1.200");
  });
});
