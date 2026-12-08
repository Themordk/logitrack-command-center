import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import type { ValidadeLoteRow, ValidadeLoteResumo } from "../validadeLote.service";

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
vi.mock("../validadeLote.service", async (orig) => ({
  ...(await orig<typeof import("../validadeLote.service")>()),
  fetchValidadeLotePage: (...a: unknown[]) => fetchPage(...a),
}));

import { ValidadeLoteReportPage } from "../ValidadeLoteReportPage";

const resumo = (total: number): ValidadeLoteResumo => ({
  total_registros: total, total_saldo: 30, qtd_vencido: 1, qtd_critico: 0, qtd_atencao: 1, qtd_ok: 0,
  saldo_vencido: 10, saldo_critico: 0, saldo_atencao: 20,
});

const linha = (over: Partial<ValidadeLoteRow>): ValidadeLoteRow => ({
  id: "v1", produto_id: "p1", sku: "611", descricao: "OLEO MOTOR 15W40", marca: "LUBRAX",
  grupo_id: null, grupo_descricao: null, subgrupo_id: null, subgrupo_descricao: null,
  lote: "L2601", data_fabricacao: "2025-01-10", data_validade: "2026-11-20", dias_para_vencer: -14,
  saldo: 10, saldo_disponivel: 8, saldo_bloqueado: 2, hu_id: null, codigo_hu: "",
  endereco_id: "e1", codigo_endereco: "R01-P02-N01-A100", tipo_endereco: "PICKING",
  armazem_id: "a1", setor_id: null, criticidade: "VENCIDO",
  ...over,
});

const linhas = [
  linha({}),
  linha({
    id: "v2", sku: "387", descricao: "FILTRO AR", lote: "", data_fabricacao: null, data_validade: "2027-01-20",
    dias_para_vencer: 47, saldo: 20, saldo_bloqueado: 0, codigo_hu: "HU000123", tipo_endereco: "PULMAO",
    codigo_endereco: "R05-P01-N03-A002", criticidade: "ATENCAO",
  }),
];

const gerar = () => fireEvent.click(screen.getByRole("button", { name: /gerar relatório/i }));
const definirLargura = (w: number) =>
  Object.defineProperty(window, "innerWidth", { configurable: true, writable: true, value: w });
const larguraOriginal = window.innerWidth;

describe("Validade & Lote · celular", () => {
  beforeEach(() => {
    fetchPage.mockReset();
    definirLargura(375);
  });
  afterEach(() => definirLargura(larguraOriginal));

  it("mostra um cartão por lote, sem tabela, com status e dias, e recolhe os filtros", async () => {
    fetchPage.mockResolvedValueOnce({ rows: linhas, resumo: resumo(2) });
    const { container } = render(<ValidadeLoteReportPage />);
    gerar();

    const c1 = await screen.findByRole("article", { name: "SKU 611, lote L2601, Vencido" });
    expect(container.querySelector("table")).toBeNull();
    expect(screen.getByText("Mostrar")).toBeInTheDocument();

    expect(within(c1).getByText("Vencido")).toBeInTheDocument();
    expect(within(c1).getByText("20/11/2026")).toHaveClass("text-danger");
    expect(within(c1).getByText("Vencido há")).toBeInTheDocument();
    expect(within(c1).getByText("14 dias")).toHaveClass("text-danger");
    expect(within(c1).getByText("Bloqueado 2")).toHaveClass("text-danger");
    expect(within(c1).getByText(/Fab\. 10\/01\/2025/)).toBeInTheDocument();
    expect(within(c1).getByText("R01-P02-N01-A100")).toHaveClass("font-mono");

    const c2 = screen.getByRole("article", { name: "SKU 387, lote sem lote, Atenção" });
    expect(within(c2).getByText("Vence em")).toBeInTheDocument();
    expect(within(c2).getByText("47 dias")).toHaveClass("text-warning");
    expect(within(c2).getByText("HU HU000123")).toBeInTheDocument();
    expect(within(c2).getByText(/Pulmão/)).toBeInTheDocument();
    expect(within(c2).queryByText(/Bloqueado/)).toBeNull();
  });

  it("paginação com rótulos acessíveis busca a próxima página", async () => {
    fetchPage.mockResolvedValue({ rows: linhas, resumo: resumo(250) });
    render(<ValidadeLoteReportPage />);
    gerar();
    await screen.findAllByRole("article");
    expect(screen.getByRole("button", { name: "Página anterior" })).toBeDisabled();
    fireEvent.click(screen.getByRole("button", { name: "Próxima página" }));
    await waitFor(() => expect(fetchPage).toHaveBeenLastCalledWith(expect.anything(), 1));
  });
});

describe("Validade & Lote · desktop", () => {
  beforeEach(() => {
    fetchPage.mockReset();
    definirLargura(1280);
  });
  afterEach(() => definirLargura(larguraOriginal));

  it("continua com a tabela e recolhe os filtros depois de gerar", async () => {
    fetchPage.mockResolvedValueOnce({ rows: linhas, resumo: resumo(2) });
    const { container } = render(<ValidadeLoteReportPage />);
    gerar();
    await waitFor(() => expect(container.querySelector("table")).not.toBeNull());
    expect(screen.queryAllByRole("article")).toHaveLength(0);
    expect(screen.getByText("Mostrar")).toBeInTheDocument();
  });

  it("com erro de validação dos dias, não consulta e mantém os filtros abertos", () => {
    render(<ValidadeLoteReportPage />);
    const [critico] = screen.getAllByRole("spinbutton");
    fireEvent.change(critico, { target: { value: "90" } }); // maior que atenção (60)
    gerar();
    expect(fetchPage).not.toHaveBeenCalled();
    expect(screen.getByText("Ocultar")).toBeInTheDocument();
  });
});
