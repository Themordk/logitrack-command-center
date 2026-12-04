import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import type { EstoqueRow, EstoqueResumo } from "../estoque.service";

const fetchPage = vi.fn();

// Cadeia do supabase.from(...).select().eq()...order() que resolve com lista vazia
function consultaVazia() {
  const q: Record<string, unknown> = {};
  for (const m of ["select", "eq", "order"]) q[m] = () => q;
  q.then = (ok: (v: { data: unknown[] }) => unknown) => Promise.resolve(ok({ data: [] }));
  return q;
}

vi.mock("@/integrations/supabase/client", () => ({
  supabase: { from: () => consultaVazia(), rpc: () => Promise.resolve({ data: [], error: null }) },
}));
vi.mock("@/contexts/TenantContext", () => ({
  useTenant: () => ({ tenantId: "t1", empresaId: "e1", armazemId: null, empresaVersion: 1, usuarioNome: "QA" }),
}));
vi.mock("sonner", () => ({ toast: { error: vi.fn(), success: vi.fn() } }));
vi.mock("../../components/ParceiroFilter", () => ({ ParceiroFilter: () => <div>Parceiro</div> }));
vi.mock("../estoque.service", async (orig) => ({
  ...(await orig<typeof import("../estoque.service")>()),
  fetchEstoquePage: (...a: unknown[]) => fetchPage(...a),
}));

import { EstoqueReportPage } from "../EstoqueReportPage";

const resumo = (total: number): EstoqueResumo => ({
  total, qtd_skus: 2, qtd_skus_multi: 1, qtd_enderecos: 2, pos_picking: 1, pos_pulmao: 1,
  saldo_total: 13, saldo_disponivel: 11, saldo_bloqueado: 2, pos_bloqueadas: 1,
  valor_estoque: 105, qtd_skus_sem_custo: 1, pos_vencidas: 1, saldo_vencido: 3, pos_sem_atualizacao: 0,
});

const linha = (over: Partial<EstoqueRow>): EstoqueRow => ({
  id: "l1", produto_id: "p1", sku: "611", descricao: "PNEU 205/60R15", marca: "MAXZEZ", fator_caixa: 4,
  preco_custo: 10.5, lote: "", data_validade: "1900-01-01", numero_serie: "", endereco_id: "e1",
  codigo_endereco: 1023, endereco_descricao: "R18-P02-N01-A101", tipo_endereco: "PICKING",
  armazem_id: "a1", setor_id: null, tipo_estoque_id: null, rua: 18, predio: 2, nivel: 1, apto: 101,
  quantidade_disponivel: 8, quantidade_bloqueada: 2, quantidade_total: 10, valor_total: 105,
  vencido: false, enderecos_do_sku: 3, atualizado_em: "2026-12-01T10:00:00",
  ...over,
} as EstoqueRow);

const linhas = [
  linha({}),
  linha({
    id: "l2", sku: "387", descricao: "SENSOR DE NOX", tipo_endereco: "PULMAO", endereco_descricao: "R02-P01-N03-A001",
    codigo_endereco: 77, lote: "L55", data_validade: "2026-11-30", vencido: true, preco_custo: 0, valor_total: 0,
    quantidade_disponivel: 3, quantidade_bloqueada: 0, quantidade_total: 3, enderecos_do_sku: 1, atualizado_em: null,
  }),
];

const gerar = () => fireEvent.click(screen.getByRole("button", { name: /gerar relatório/i }));
const definirLargura = (w: number) =>
  Object.defineProperty(window, "innerWidth", { configurable: true, writable: true, value: w });
const larguraOriginal = window.innerWidth;

describe("Posição de Estoque · celular", () => {
  beforeEach(() => {
    fetchPage.mockReset();
    definirLargura(375);
  });
  afterEach(() => definirLargura(larguraOriginal));

  it("mostra um cartão por posição, sem tabela, e recolhe os filtros depois de gerar", async () => {
    fetchPage.mockResolvedValueOnce({ rows: linhas, resumo: resumo(2) });
    const { container } = render(<EstoqueReportPage />);
    expect(screen.getByText("Ocultar")).toBeInTheDocument();
    gerar();

    const c1 = await screen.findByRole("article", { name: "SKU 611 no endereço R18-P02-N01-A101" });
    expect(container.querySelector("table")).toBeNull();
    expect(screen.getByText("Mostrar")).toBeInTheDocument();

    expect(within(c1).getByText("cód. 1.023")).toBeInTheDocument();
    expect(within(c1).getByText("Picking")).toHaveClass("text-zona-picking");
    expect(within(c1).getByText("Disponível")).toBeInTheDocument();
    expect(within(c1).getByText("2")).toHaveClass("text-warning"); // bloqueado > 0
    expect(within(c1).getByText("em 3 endereços")).toHaveClass("text-warning");
    expect(within(c1).getByText(/R\$\s?105,00/)).toBeInTheDocument();
    expect(within(c1).getByText(/Atualizado/)).toBeInTheDocument();

    const c2 = screen.getByRole("article", { name: "SKU 387 no endereço R02-P01-N03-A001" });
    expect(within(c2).getByText("Pulmão")).toHaveClass("text-zona-pulmao");
    expect(within(c2).getByText(/Vencido em 30\/11\/2026/)).toHaveClass("text-danger");
    expect(within(c2).getByText(/Lote L55/)).toBeInTheDocument();
    expect(within(c2).getByText(/Sem custo/)).toBeInTheDocument();
    expect(within(c2).queryByText(/Atualizado/)).toBeNull();
  });

  it("Visualizar em Caixa vale também no cartão", async () => {
    fetchPage.mockResolvedValueOnce({ rows: [linha({})], resumo: resumo(1) });
    render(<EstoqueReportPage />);
    fireEvent.click(screen.getByRole("switch"));
    gerar();
    const c1 = await screen.findByRole("article", { name: /SKU 611/ });
    expect(within(c1).getByText("2 CX")).toBeInTheDocument(); // 8 un ÷ 4 = 2 CX
    expect(within(c1).getByText("2 CX + 2 UN")).toBeInTheDocument(); // total 10
  });

  it("paginação com rótulos acessíveis busca a próxima página", async () => {
    fetchPage.mockResolvedValue({ rows: linhas, resumo: resumo(250) });
    render(<EstoqueReportPage />);
    gerar();
    await screen.findAllByRole("article");
    expect(screen.getByRole("button", { name: "Página anterior" })).toBeDisabled();
    fireEvent.click(screen.getByRole("button", { name: "Próxima página" }));
    await waitFor(() => expect(fetchPage).toHaveBeenLastCalledWith(expect.anything(), 1));
  });
});

describe("Posição de Estoque · desktop", () => {
  beforeEach(() => {
    fetchPage.mockReset();
    definirLargura(1280);
  });
  afterEach(() => definirLargura(larguraOriginal));

  it("continua com a tabela e também recolhe os filtros depois de gerar", async () => {
    fetchPage.mockResolvedValueOnce({ rows: linhas, resumo: resumo(2) });
    const { container } = render(<EstoqueReportPage />);
    gerar();
    await waitFor(() => expect(container.querySelector("table")).not.toBeNull());
    expect(screen.queryAllByRole("article")).toHaveLength(0);
    expect(screen.getByText("Mostrar")).toBeInTheDocument();
    fireEvent.click(screen.getByText("Mostrar"));
    expect(screen.getByRole("button", { name: /gerar relatório/i })).toBeInTheDocument();
  });

  it("se a consulta falhar, os filtros continuam abertos para corrigir", async () => {
    fetchPage.mockRejectedValueOnce(new Error("falhou"));
    render(<EstoqueReportPage />);
    gerar();
    await waitFor(() => expect(fetchPage).toHaveBeenCalled());
    expect(screen.getByText("Ocultar")).toBeInTheDocument();
  });
});
