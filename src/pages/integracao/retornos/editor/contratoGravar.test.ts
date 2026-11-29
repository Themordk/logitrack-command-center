import { describe, expect, it } from "vitest";
import type { CampoMapeado } from "../retornos.types";
import {
  caminhoRelativo, camposIniciais, faltasMapeamento, faltasNoCorpo, limparVazios, mesclarComContrato, modoGravar,
  preencherPeloNome, totalObrigatorios, type CampoContrato,
} from "./contratoGravar";

const campo = (nome: string, extra: Partial<CampoContrato> = {}): CampoContrato => ({
  nome, caminho: nome, tipo: "string", formato: "texto", descricao: null, obrigatorio: false, obrigatorio_importacao: false,
  obrigatorio_efetivo: false, padrao: null, valores: [], lista: false, campos: [], ...extra,
});
const obrig = (nome: string, extra: Partial<CampoContrato> = {}) => campo(nome, { obrigatorio: true, obrigatorio_efetivo: true, ...extra });

// Recorte do contrato de documentos-entrada como vem de integracao_retorno_importacao_contrato.
const contrato: CampoContrato[] = [
  obrig("codigo_erp"),
  campo("tipo_controle", { obrigatorio_importacao: true, obrigatorio_efetivo: true, valores: [{ valor: "UNIDADE", descricao: null }] }),
  campo("marca"),
  campo("ativo", { formato: "booleano", padrao: true }),
  obrig("itens", {
    lista: true, formato: null, campos: [
      obrig("produto_codigo_erp"),
      obrig("quantidade", { formato: "numero" }),
      campo("lotes", { lista: true, formato: null, campos: [obrig("lote")] }),
    ],
  }),
];

describe("modoGravar", () => {
  it("campos quando marcado ou quando há lista de campos; payload no resto", () => {
    expect(modoGravar({ modo: "campos" })).toBe("campos");
    expect(modoGravar({ campos: [] })).toBe("campos");
    expect(modoGravar({ corpo_de: "payload_1" })).toBe("payload");
    expect(modoGravar({})).toBe("payload");
    expect(modoGravar({ modo: "payload", campos: [] })).toBe("payload");
  });
});

describe("camposIniciais", () => {
  it("uma linha por campo do contrato, com formato, padrão e listas aninhadas", () => {
    const c = camposIniciais(contrato);
    expect(c.map((x) => x.campo)).toEqual(["codigo_erp", "tipo_controle", "marca", "ativo", "itens"]);
    expect(c[0]).toEqual({ campo: "codigo_erp", tipo: "caminho", valor: "", formato: "texto" });
    expect(c[3]).toEqual({ campo: "ativo", tipo: "fixo", valor: true, formato: "booleano" });
    expect(c[4].tipo).toBe("lista");
    expect(c[4].campos?.map((x) => x.campo)).toEqual(["produto_codigo_erp", "quantidade", "lotes"]);
    expect(c[4].campos?.[2].campos?.[0].campo).toBe("lote");
    expect(totalObrigatorios(contrato)).toBe(3);
  });
});

describe("faltasMapeamento (mesma regra da validação no banco)", () => {
  it("lista os obrigatórios sem valor, inclusive dentro das listas mapeadas", () => {
    const c = camposIniciais(contrato);
    expect(faltasMapeamento(c, contrato)).toEqual(["codigo_erp", "tipo_controle", "itens"]);
    c[0].valor = "importacao.valor";
    c[1] = { campo: "tipo_controle", tipo: "fixo", valor: "UNIDADE" };
    c[4].valor = "saidas.http_1.corpo.itens";
    expect(faltasMapeamento(c, contrato)).toEqual(["itens[].produto_codigo_erp", "itens[].quantidade"]);
  });
});

describe("mesclarComContrato", () => {
  it("mantém o que foi preenchido, acrescenta campos novos e guarda os que saíram da documentação", () => {
    const atuais: CampoMapeado[] = [
      { campo: "codigo_erp", tipo: "caminho", valor: "importacao.valor" },
      { campo: "campo_antigo", tipo: "fixo", valor: "x" },
    ];
    const r = mesclarComContrato(atuais, contrato);
    expect(r.campos[0].valor).toBe("importacao.valor");
    expect(r.campos.map((x) => x.campo)).toEqual(["codigo_erp", "tipo_controle", "marca", "ativo", "itens", "campo_antigo"]);
    expect(r.foraDoContrato).toEqual(["campo_antigo"]);
  });
});

describe("corpo montado", () => {
  it("limparVazios tira null e texto vazio, mantém 0 e false", () => {
    expect(limparVazios({ a: null, b: "", c: 0, d: false, e: [], f: [{ x: "", y: 1 }] })).toEqual({ c: 0, d: false, f: [{ y: 1 }] });
  });
  it("faltasNoCorpo aponta o item da lista (numerado a partir de 1)", () => {
    expect(faltasNoCorpo({ codigo_erp: "1", tipo_controle: "UNIDADE", itens: [{ produto_codigo_erp: "A", quantidade: 1 }, { produto_codigo_erp: "B" }] }, contrato))
      .toEqual(["itens[2].quantidade"]);
    expect(faltasNoCorpo({}, contrato)).toEqual(["codigo_erp", "tipo_controle", "itens"]);
  });
});

describe("preencherPeloNome", () => {
  const caminhos = [
    "importacao.valor",
    "saidas.http_1.corpo.codigo_erp",
    "saidas.http_1.corpo.Marca",
    "saidas.http_1.corpo.itens",
    "saidas.http_1.corpo.itens.0.produto_codigo_erp",
    "saidas.http_1.corpo.itens.0.quantidade",
    "documento.codigo_erp",
  ];
  it("liga campos vazios pelo último nome (prefere a saída do nó anterior) e entra nas listas", () => {
    const r = preencherPeloNome(camposIniciais(contrato), contrato, caminhos);
    const porNome = Object.fromEntries(r.campos.map((c) => [c.campo, c]));
    expect(porNome.codigo_erp.valor).toBe("saidas.http_1.corpo.codigo_erp");
    expect(porNome.marca.valor).toBe("saidas.http_1.corpo.Marca");
    expect(porNome.itens.valor).toBe("saidas.http_1.corpo.itens");
    expect(porNome.itens.campos?.map((c) => c.valor)).toEqual(["produto_codigo_erp", "quantidade", ""]);
    expect(r.ligados).toBe(5);
  });
  it("não sobrescreve o que já está preenchido", () => {
    const c = camposIniciais(contrato);
    c[0].valor = "importacao.valor";
    const r = preencherPeloNome(c, contrato, caminhos);
    expect(r.campos[0].valor).toBe("importacao.valor");
  });
  it("caminho relativo ao item da lista", () => {
    expect(caminhoRelativo("saidas.h.itens.0.sku", "saidas.h.itens")).toBe("sku");
    expect(caminhoRelativo("importacao.valor", "saidas.h.itens")).toBe("$raiz.importacao.valor");
    expect(caminhoRelativo("importacao.valor", null)).toBe("importacao.valor");
  });
});
