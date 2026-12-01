import { describe, it, expect, beforeEach } from "vitest";
import { act, renderHook } from "@testing-library/react";
import {
  EMPTY_ONDAS_FILTERS,
  contarFiltrosOndas,
  filtrarOndasColetor,
  ondaCorrespondeNotaFiscal,
  useOndasFilter,
} from "../useOndasFilter";

const CHAVE_A = "23261212345678000190550010001717171000000017";
const CHAVE_B = "23261212345678000190550010000000421000000042";

const ondas = [
  { numero_onda: 1138, pedidos: "4789", tipo_venda: "VENDAS", notas_fiscais: [{ numero: "000171717", chave: CHAVE_A }] },
  { numero_onda: 2235, pedidos: "4790, 4791", tipo_venda: "VENDAS", notas_fiscais: [{ numero: "42", chave: CHAVE_B }, { numero: "000000043", chave: null }] },
  { numero_onda: 2236, pedidos: "4800", tipo_venda: "TRANSFERENCIA", notas_fiscais: [] },
  // Lista em cache de antes do deploy (sem a coluna)
  { numero_onda: 2237, pedidos: "4801", tipo_venda: "VENDAS" },
];

const numeros = (lista: { numero_onda: number }[]) => lista.map((o) => o.numero_onda);

describe("ondaCorrespondeNotaFiscal", () => {
  it("chave de acesso completa, como sai do leitor", () => {
    expect(ondaCorrespondeNotaFiscal(ondas[0].notas_fiscais, CHAVE_A)).toBe(true);
    expect(ondaCorrespondeNotaFiscal(ondas[1].notas_fiscais, CHAVE_A)).toBe(false);
  });

  it("chave digitada com espaços (como impressa no DANFE)", () => {
    const comEspacos = CHAVE_A.replace(/(\d{4})/g, "$1 ").trim();
    expect(ondaCorrespondeNotaFiscal(ondas[0].notas_fiscais, comEspacos)).toBe(true);
  });

  it("parte da chave (mais de 9 dígitos) procura na chave, não no número", () => {
    expect(ondaCorrespondeNotaFiscal(ondas[0].notas_fiscais, "0001717171")).toBe(true);
    expect(ondaCorrespondeNotaFiscal(ondas[2].notas_fiscais, "0001717171")).toBe(false);
  });

  it("número da NF ignora zeros à esquerda dos dois lados", () => {
    expect(ondaCorrespondeNotaFiscal(ondas[0].notas_fiscais, "171717")).toBe(true);
    expect(ondaCorrespondeNotaFiscal(ondas[0].notas_fiscais, "000171717")).toBe(true);
    expect(ondaCorrespondeNotaFiscal(ondas[1].notas_fiscais, "0042")).toBe(true);
    expect(ondaCorrespondeNotaFiscal(ondas[1].notas_fiscais, "43")).toBe(true);
  });

  it("número contém (como o filtro de NF-e da Montagem de Carga)", () => {
    expect(ondaCorrespondeNotaFiscal(ondas[0].notas_fiscais, "1717")).toBe(true);
    expect(ondaCorrespondeNotaFiscal(ondas[0].notas_fiscais, "999")).toBe(false);
  });

  it("número não procura dentro da chave", () => {
    // "550010" está na chave A, mas não no número 171717
    expect(ondaCorrespondeNotaFiscal(ondas[0].notas_fiscais, "550010")).toBe(false);
  });

  it("sem NF, lista ausente ou texto sem dígitos não encontra", () => {
    expect(ondaCorrespondeNotaFiscal([], "171717")).toBe(false);
    expect(ondaCorrespondeNotaFiscal(undefined, "171717")).toBe(false);
    expect(ondaCorrespondeNotaFiscal(null, "171717")).toBe(false);
    expect(ondaCorrespondeNotaFiscal(ondas[0].notas_fiscais, "abc")).toBe(false);
  });
});

describe("filtrarOndasColetor", () => {
  it("sem filtro devolve a mesma lista", () => {
    expect(filtrarOndasColetor(ondas, EMPTY_ONDAS_FILTERS)).toBe(ondas);
  });

  it("filtra pela chave ou pelo número da NF", () => {
    expect(numeros(filtrarOndasColetor(ondas, { ...EMPTY_ONDAS_FILTERS, notaFiscal: CHAVE_B }))).toEqual([2235]);
    expect(numeros(filtrarOndasColetor(ondas, { ...EMPTY_ONDAS_FILTERS, notaFiscal: " 171717 " }))).toEqual([1138]);
  });

  it("combina com os filtros que já existiam (E)", () => {
    const f = { ...EMPTY_ONDAS_FILTERS, notaFiscal: "171717", tipoSaida: "transferencia" };
    expect(filtrarOndasColetor(ondas, f)).toEqual([]);
    expect(numeros(filtrarOndasColetor(ondas, { ...EMPTY_ONDAS_FILTERS, notaFiscal: "42", numeroDocumento: "4791" }))).toEqual([2235]);
  });

  it("filtros antigos continuam iguais", () => {
    expect(numeros(filtrarOndasColetor(ondas, { ...EMPTY_ONDAS_FILTERS, numeroMovimento: "223" }))).toEqual([2235, 2236, 2237]);
    expect(numeros(filtrarOndasColetor(ondas, { ...EMPTY_ONDAS_FILTERS, numeroDocumento: "4800" }))).toEqual([2236]);
    expect(numeros(filtrarOndasColetor(ondas, { ...EMPTY_ONDAS_FILTERS, tipoSaida: "VENDAS" }))).toEqual([1138, 2235, 2237]);
  });

  it("aceita filtros salvos antes do campo novo (sem notaFiscal)", () => {
    const antigo = { tipoSaida: "", numeroMovimento: "1138", numeroDocumento: "" } as typeof EMPTY_ONDAS_FILTERS;
    expect(numeros(filtrarOndasColetor(ondas, antigo))).toEqual([1138]);
  });
});

describe("contarFiltrosOndas", () => {
  it("conta o campo de NF", () => {
    expect(contarFiltrosOndas(EMPTY_ONDAS_FILTERS)).toBe(0);
    expect(contarFiltrosOndas({ ...EMPTY_ONDAS_FILTERS, notaFiscal: CHAVE_A })).toBe(1);
    expect(contarFiltrosOndas({ ...EMPTY_ONDAS_FILTERS, notaFiscal: "  ", numeroMovimento: "1" })).toBe(1);
  });
});

describe("useOndasFilter", () => {
  const chave = "teste_filtro_ondas";
  beforeEach(() => sessionStorage.clear());

  it("guarda o filtro de NF na sessão e limpa", () => {
    const { result } = renderHook(() => useOndasFilter(chave));
    act(() => result.current.setFilters({ ...EMPTY_ONDAS_FILTERS, notaFiscal: "171717" }));
    expect(result.current.activeCount).toBe(1);
    expect(JSON.parse(sessionStorage.getItem(chave) ?? "{}").notaFiscal).toBe("171717");
    expect(numeros(result.current.apply(ondas))).toEqual([1138]);

    act(() => result.current.clear());
    expect(result.current.activeCount).toBe(0);
    expect(sessionStorage.getItem(chave)).toBeNull();
  });

  it("lê filtro salvo por versão anterior e completa o campo novo", () => {
    sessionStorage.setItem(chave, JSON.stringify({ tipoSaida: "", numeroMovimento: "2235", numeroDocumento: "" }));
    const { result } = renderHook(() => useOndasFilter(chave));
    expect(result.current.filters.notaFiscal).toBe("");
    expect(result.current.activeCount).toBe(1);
  });
});
