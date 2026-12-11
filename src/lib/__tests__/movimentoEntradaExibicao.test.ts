import { describe, expect, it } from "vitest";
import {
  acoesMovimentoEntrada,
  contarFiltrosItens,
  diferencaItem,
  filtrosItensVisiveis,
  itemAtendeBusca,
  itemAtendeFiltro,
  ordenarItensEntrada,
  progressoMovimento,
  seloStatusItem,
  seloStatusMovimento,
  seloExecucao,
  situacaoItemEntrada,
  STATUS_MOVIMENTO_ENTRADA,
  textoDiferenca,
  type ItemExibicaoEntrada,
} from "../movimentoEntradaExibicao";

const item = (p: Partial<ItemExibicaoEntrada>): ItemExibicaoEntrada => ({
  sku: "1", descricao: "Item", qtd_esperada: 10, qtd_conferida: 0, qtd_armazenada: 0,
  status_item_movimento: "PENDENTE", sem_picking: false, sem_ean: false, ...p,
});

describe("selos do movimento", () => {
  it("usa só os tons do design system, verde apenas para o que terminou bem", () => {
    const verdes = Object.entries(STATUS_MOVIMENTO_ENTRADA).filter(([, v]) => v.tom === "success").map(([k]) => k);
    expect(verdes.sort()).toEqual(["ARMAZENADO", "EXPORTADO"]);
    expect(seloStatusMovimento("DIVERGENCIA")).toEqual({ rotulo: "Divergência", tom: "danger" });
    expect(seloStatusMovimento("ERRO_TRANSPORTADOR").tom).toBe("danger");
    expect(seloStatusMovimento("GERADO").tom).toBe("warning");
  });

  it("cores por etapa: cinza só cancelado; parado esperando = warning; executando = info", () => {
    const porTom = (t: string) => Object.entries(STATUS_MOVIMENTO_ENTRADA).filter(([, v]) => v.tom === t).map(([k]) => k).sort();
    expect(porTom("neutral")).toEqual(["CANCELADO"]);
    expect(porTom("warning")).toEqual(["CONFERIDO", "GERADO", "LIBERADO", "LIB_ARMAZENAGEM"]);
    expect(porTom("info")).toEqual(["ARMAZENAGEM_PARCIAL", "EM_CONFERENCIA"]);
    expect(seloStatusItem("CONFERIDO").tom).toBe("warning");
    expect(seloStatusItem("PENDENTE").tom).toBe("warning");
  });

  it("aceita as grafias antigas e status desconhecido", () => {
    expect(seloStatusMovimento("EM CONFERENCIA").rotulo).toBe("Em conferência");
    expect(seloStatusMovimento("LIB. ARMAZENAGEM").rotulo).toBe("Liberado p/ armazenagem");
    expect(seloStatusMovimento("NOVO_X")).toEqual({ rotulo: "NOVO_X", tom: "neutral" });
    expect(seloStatusMovimento(null).rotulo).toBe("—");
  });

  it("rótulos em caixa de frase", () => {
    for (const v of Object.values(STATUS_MOVIMENTO_ENTRADA)) {
      const palavras = v.rotulo.split(" ").slice(1);
      expect(palavras.every((p) => p === p.toLowerCase() || p === "p/")).toBe(true);
    }
  });
});

describe("situação do item", () => {
  it("classifica pelo status gravado", () => {
    expect(situacaoItemEntrada("DIVERGENTE")).toBe("divergente");
    expect(situacaoItemEntrada("PENDENTE")).toBe("aguardando_conferencia");
    expect(situacaoItemEntrada("EM_ANDAMENTO")).toBe("aguardando_conferencia");
    expect(situacaoItemEntrada("CONFERIDO")).toBe("aguardando_armazenagem");
    expect(situacaoItemEntrada("ARMAZENADO")).toBe("armazenado");
    expect(situacaoItemEntrada("CONCLUIDO")).toBe("armazenado");
    expect(situacaoItemEntrada("CANCELADO")).toBe("cancelado");
    expect(seloStatusItem("EM_ANDAMENTO")).toEqual({ rotulo: "Em conferência", tom: "info" });
  });

  it("EM_ANDAMENTO com quantidade armazenada é armazenagem parcial (caso do movimento 333)", () => {
    expect(seloStatusItem("EM_ANDAMENTO", 18)).toEqual({ rotulo: "Armazenagem parcial", tom: "info" });
    expect(seloStatusItem("EM_ANDAMENTO", 0)).toEqual({ rotulo: "Em conferência", tom: "info" });
    expect(seloStatusItem("EM_ANDAMENTO", null)).toEqual({ rotulo: "Em conferência", tom: "info" });
    expect(situacaoItemEntrada("EM_ANDAMENTO", 18)).toBe("aguardando_armazenagem");
    expect(situacaoItemEntrada("ARMAZENADO", 19)).toBe("armazenado");
    const parcial = item({ qtd_esperada: 19, qtd_conferida: 19, qtd_armazenada: 18, status_item_movimento: "EM_ANDAMENTO" });
    expect(itemAtendeFiltro(parcial, "aguardando_armazenagem")).toBe(true);
    expect(itemAtendeFiltro(parcial, "aguardando_conferencia")).toBe(false);
    expect(diferencaItem(item({ qtd_esperada: 19, qtd_conferida: 18, qtd_armazenada: 10, status_item_movimento: "EM_ANDAMENTO" }))).toBe(-1);
  });

  it("diferença só depois de conferir", () => {
    expect(diferencaItem(item({ qtd_conferida: 4, status_item_movimento: "EM_ANDAMENTO" }))).toBeNull();
    expect(diferencaItem(item({ qtd_conferida: 8, status_item_movimento: "DIVERGENTE" }))).toBe(-2);
    expect(diferencaItem(item({ qtd_conferida: 12, status_item_movimento: "ARMAZENADO" }))).toBe(2);
    expect(diferencaItem(item({ qtd_conferida: 10, status_item_movimento: "CONFERIDO" }))).toBeNull();
    expect(textoDiferenca(-2)).toBe("Faltam 2");
    expect(textoDiferenca(1500)).toBe("Sobram 1.500");
  });
});

describe("filtros rápidos de itens", () => {
  const itens = [
    item({ sku: "B", status_item_movimento: "DIVERGENTE", qtd_conferida: 8 }),
    item({ sku: "A", status_item_movimento: "PENDENTE", sem_picking: true }),
    item({ sku: "C", status_item_movimento: "CONFERIDO", qtd_conferida: 10 }),
    item({ sku: "D", status_item_movimento: "ARMAZENADO", qtd_conferida: 10, qtd_armazenada: 10 }),
    item({ sku: "E", status_item_movimento: "CANCELADO", sem_ean: true }),
  ];

  it("conta cada filtro e ignora alerta de item cancelado", () => {
    expect(contarFiltrosItens(itens)).toEqual({
      todos: 5, divergentes: 1, aguardando_conferencia: 1, aguardando_armazenagem: 1, com_alerta: 1,
    });
    expect(itemAtendeFiltro(itens[4], "com_alerta")).toBe(false);
  });

  it("mostra só filtros com itens, além de Todos e do ativo", () => {
    const cont = contarFiltrosItens([itens[3]]);
    expect(filtrosItensVisiveis(cont, "todos")).toEqual(["todos"]);
    expect(filtrosItensVisiveis(cont, "divergentes")).toEqual(["todos", "divergentes"]);
  });

  it("busca por SKU ou descrição sem acento", () => {
    expect(itemAtendeBusca({ sku: "6101", descricao: "Óleo motor" }, "oleo")).toBe(true);
    expect(itemAtendeBusca({ sku: "6101", descricao: "Óleo motor" }, "610")).toBe(true);
    expect(itemAtendeBusca({ sku: "6101", descricao: "Óleo motor" }, "filtro")).toBe(false);
  });

  it("ordena divergentes, pendentes e concluídos", () => {
    expect(ordenarItensEntrada(itens, "situacao").map((i) => i.sku)).toEqual(["B", "A", "C", "D", "E"]);
    expect(ordenarItensEntrada(itens, "sku").map((i) => i.sku)).toEqual(["A", "B", "C", "D", "E"]);
    expect(ordenarItensEntrada(itens, "diferenca")[0].sku).toBe("B");
    expect(itens[0].sku).toBe("B");
  });
});

describe("ações por status", () => {
  it("uma ação principal por etapa", () => {
    expect(acoesMovimentoEntrada("GERADO").principal).toBe("liberar_conferencia");
    expect(acoesMovimentoEntrada("DIVERGENCIA").principal).toBe("liberar_armazenagem");
    expect(acoesMovimentoEntrada("CONFERIDO").principal).toBe("liberar_armazenagem");
    expect(acoesMovimentoEntrada("ERRO_TRANSPORTADOR").principal).toBe("liberar_erro_transporte");
    expect(acoesMovimentoEntrada("EM CONFERENCIA").principal).toBe("responsaveis");
  });

  it("nada a fazer em status final", () => {
    for (const s of ["ARMAZENADO", "EXPORTADO", "CANCELADO"]) {
      expect(acoesMovimentoEntrada(s)).toEqual({ principal: null, demais: [] });
    }
  });

  it("retirar só em liberado ou em conferência; destrutivas nunca são principais", () => {
    expect(acoesMovimentoEntrada("LIBERADO").demais).toContain("retirar_conferencia");
    expect(acoesMovimentoEntrada("CONFERIDO").demais).not.toContain("retirar_conferencia");
    const g = acoesMovimentoEntrada("GERADO");
    expect(g.demais).toEqual(["responsaveis", "cancelar", "cancelar_excluir"]);
  });

  it("sem permissão para a principal, ela some e as outras continuam", () => {
    const r = acoesMovimentoEntrada("GERADO", (a) => a !== "liberar_conferencia");
    expect(r.principal).toBeNull();
    expect(r.demais).toEqual(["responsaveis", "cancelar", "cancelar_excluir"]);
  });
});

describe("execuções", () => {
  it("rótulo e tom da conferência/armazenagem", () => {
    expect(seloExecucao("CONCLUIDA")).toEqual({ rotulo: "Concluída", tom: "success" });
    expect(seloExecucao("EM_ANDAMENTO").tom).toBe("info");
    expect(seloExecucao("CANCELADA").tom).toBe("neutral");
    expect(seloExecucao("AGUARDANDO_X")).toEqual({ rotulo: "Aguardando x", tom: "neutral" });
  });
});

describe("progresso", () => {
  it("limita a barra a 100% e aguenta esperado zero", () => {
    expect(progressoMovimento(120, 130, 60)).toMatchObject({ fracConferido: 1, fracArmazenado: 0.5 });
    expect(progressoMovimento(0, 5, 0)).toMatchObject({ fracConferido: 0, conferido: 5 });
    expect(progressoMovimento("10", null, undefined)).toMatchObject({ esperado: 10, conferido: 0, armazenado: 0 });
  });
});
