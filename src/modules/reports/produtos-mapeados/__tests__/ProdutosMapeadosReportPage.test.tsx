import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { resumoVazio, type ProdutosMapeadoRow, type ProdutosMapeadosResumo } from "../produtosMapeados.service";

const fetchPage = vi.fn();

vi.mock("@/integrations/supabase/client", () => ({
  supabase: { rpc: () => Promise.resolve({ data: [], error: null }) },
}));
vi.mock("@/contexts/TenantContext", () => ({
  useTenant: () => ({ tenantId: "t1", empresaId: "e1", armazemId: null, empresaVersion: 1, usuarioNome: "QA" }),
}));
vi.mock("sonner", () => ({ toast: { error: vi.fn(), success: vi.fn() } }));
vi.mock("../produtosMapeados.service", async (orig) => ({
  ...(await orig<typeof import("../produtosMapeados.service")>()),
  fetchProdutosMapeadosPage: (...a: unknown[]) => fetchPage(...a),
}));

import { ProdutosMapeadosReportPage } from "../ProdutosMapeadosReportPage";

const resumo = (total: number): ProdutosMapeadosResumo => ({
  ...resumoVazio(),
  total, qtd_skus: 2, qtd_enderecos: 1, qtd_enderecos_compartilhados: 1, qtd_mapeamentos_compartilhados: 2,
  qtd_fracionado: 2, qtd_sem_autoria: 1,
});

const linha = (over: Partial<ProdutosMapeadoRow>): ProdutosMapeadoRow => ({
  picking_id: "pk1", produto_id: "p1", sku: "611", referencia: "REF-9", descricao: "PNEU 205/60R15",
  marca: "MAXZEZ", parceiro_id: "pa1", parceiro_nome: "FORNECEDOR A",
  endereco_id: "e1", endereco_descricao: "01-002-03-004", rua: 1, predio: 2, nivel: 3, apto: 4,
  est_minimo: 5, est_maximo: 1200, tipo_picking: "FRACIONADO",
  mapeado_em: "2026-11-20T13:05:00Z", mapeado_por: "ANA", skus_no_endereco: 2,
  ...over,
});

const linhas = [
  linha({}),
  linha({
    picking_id: "pk2", produto_id: "p2", sku: "387", descricao: "SENSOR DE NOX", referencia: null, marca: null,
    parceiro_nome: null, tipo_picking: "MASTER", mapeado_em: null, mapeado_por: "", skus_no_endereco: 1,
    endereco_descricao: "01-002-03-005",
  }),
];

const gerar = () => fireEvent.click(screen.getByRole("button", { name: /gerar relatório/i }));
const definirLargura = (w: number) =>
  Object.defineProperty(window, "innerWidth", { configurable: true, writable: true, value: w });
const larguraOriginal = window.innerWidth;

describe("Produtos Mapeados · celular", () => {
  beforeEach(() => {
    fetchPage.mockReset();
    definirLargura(375);
  });
  afterEach(() => definirLargura(larguraOriginal));

  it("mostra um cartão por mapeamento, sem tabela, e recolhe os filtros", async () => {
    fetchPage.mockResolvedValueOnce({ rows: linhas, resumo: resumo(2) });
    const { container } = render(<ProdutosMapeadosReportPage />);
    gerar();

    const c1 = await screen.findByRole("article", { name: "SKU 611, 01-002-03-004" });
    expect(container.querySelector("table")).toBeNull();
    expect(screen.getByText("Mostrar")).toBeInTheDocument();

    expect(within(c1).getByText("Fracionado")).toBeInTheDocument();
    expect(within(c1).getByText("01-002-03-004")).toHaveClass("font-mono");
    expect(within(c1).getByText("1.200")).toBeInTheDocument();
    expect(within(c1).getByText("2 SKUs no endereço")).toHaveClass("text-warning");
    expect(within(c1).getByText(/Ref\. REF-9/)).toBeInTheDocument();
    expect(within(c1).getByText(/FORNECEDOR A/)).toBeInTheDocument();
    expect(within(c1).getByText(/Mapeado em 20\/11\/2026 .* por ANA/)).toBeInTheDocument();

    const c2 = screen.getByRole("article", { name: "SKU 387, 01-002-03-005" });
    expect(within(c2).getByText("Master")).toBeInTheDocument();
    expect(within(c2).queryByText(/SKUs no endereço/)).toBeNull();
    expect(within(c2).getByText("Sem registro do mapeamento")).toBeInTheDocument();
  });

  it("paginação com rótulos acessíveis busca a próxima página", async () => {
    fetchPage.mockResolvedValue({ rows: linhas, resumo: resumo(250) });
    render(<ProdutosMapeadosReportPage />);
    gerar();
    await screen.findAllByRole("article");
    expect(screen.getByRole("button", { name: "Página anterior" })).toBeDisabled();
    fireEvent.click(screen.getByRole("button", { name: "Próxima página" }));
    await waitFor(() => expect(fetchPage).toHaveBeenLastCalledWith(expect.anything(), 1));
  });
});

describe("Produtos Mapeados · desktop", () => {
  beforeEach(() => {
    fetchPage.mockReset();
    definirLargura(1280);
  });
  afterEach(() => definirLargura(larguraOriginal));

  it("continua com a tabela e recolhe os filtros depois de gerar", async () => {
    fetchPage.mockResolvedValueOnce({ rows: linhas, resumo: resumo(2) });
    const { container } = render(<ProdutosMapeadosReportPage />);
    gerar();
    await waitFor(() => expect(container.querySelector("table")).not.toBeNull());
    expect(screen.queryAllByRole("article")).toHaveLength(0);
    expect(screen.getByText("Mostrar")).toBeInTheDocument();
    expect(screen.getAllByText("Fracionado").length).toBeGreaterThan(0);
  });

  it("com erro na consulta, mantém os filtros abertos", async () => {
    fetchPage.mockRejectedValueOnce(new Error("falhou"));
    render(<ProdutosMapeadosReportPage />);
    gerar();
    await waitFor(() => expect(fetchPage).toHaveBeenCalled());
    expect(screen.getByText("Ocultar")).toBeInTheDocument();
  });
});
