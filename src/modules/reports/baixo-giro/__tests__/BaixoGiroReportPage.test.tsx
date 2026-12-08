import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import type { BaixoGiroRow, BaixoGiroResumo } from "../baixoGiro.service";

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
vi.mock("../baixoGiro.service", async (orig) => ({
  ...(await orig<typeof import("../baixoGiro.service")>()),
  fetchBaixoGiroPage: (...a: unknown[]) => fetchPage(...a),
}));

import { BaixoGiroReportPage } from "../BaixoGiroReportPage";

const resumo = (total: number): BaixoGiroResumo => ({
  total_registros: total, total_saldo: 30, total_custo: 1500,
  qtd_baixo_giro: 1, qtd_obsoleto: 0, qtd_sem_movimento: 1, qtd_sem_custo: 1,
});

const linha = (over: Partial<BaixoGiroRow>): BaixoGiroRow => ({
  produto_id: "p1", sku: "611", descricao: "PNEU 205/60R15", marca: "MAXZEZ",
  grupo_id: null, grupo_descricao: null, subgrupo_id: null, subgrupo_descricao: null,
  saldo: 10, saldo_bloqueado: 0, qtd_posicoes: 1, preco_custo: 150, custo_total: 1500,
  ultima_saida: "2026-08-01", entrada_mais_antiga: "2026-01-15", dias_parado: 125, nunca_saiu: false,
  classificacao: "BAIXO_GIRO",
  ...over,
});

const linhas = [
  linha({}),
  linha({
    produto_id: "p2", sku: "387", descricao: "SENSOR DE NOX", marca: "", preco_custo: 0, custo_total: 0,
    ultima_saida: null, entrada_mais_antiga: "2025-03-02", dias_parado: 642, nunca_saiu: true,
    classificacao: "SEM_MOVIMENTO", saldo: 20,
  }),
];

const gerar = () => fireEvent.click(screen.getByRole("button", { name: /gerar relatório/i }));
const definirLargura = (w: number) =>
  Object.defineProperty(window, "innerWidth", { configurable: true, writable: true, value: w });
const larguraOriginal = window.innerWidth;

describe("Baixo Giro · celular", () => {
  beforeEach(() => {
    fetchPage.mockReset();
    definirLargura(375);
  });
  afterEach(() => definirLargura(larguraOriginal));

  it("mostra um cartão por SKU, sem tabela, com classificação e dias, e recolhe os filtros", async () => {
    fetchPage.mockResolvedValueOnce({ rows: linhas, resumo: resumo(2) });
    const { container } = render(<BaixoGiroReportPage />);
    gerar();

    const c1 = await screen.findByRole("article", { name: "SKU 611, Baixo giro" });
    expect(container.querySelector("table")).toBeNull();
    expect(screen.getByText("Mostrar")).toBeInTheDocument();

    expect(within(c1).getByText("Baixo giro")).toBeInTheDocument();
    expect(within(c1).getByText("125")).toHaveClass("text-warning"); // ≥ 90 e < 180
    expect(within(c1).getByText(/R\$\s?1\.500,00/)).toBeInTheDocument();
    expect(within(c1).getByText(/Última saída 01\/08\/2026/)).toBeInTheDocument();
    expect(within(c1).getByText(/Entrada mais antiga 15\/01\/2026/)).toBeInTheDocument();
    expect(within(c1).getByText(/MAXZEZ/)).toBeInTheDocument();

    const c2 = screen.getByRole("article", { name: "SKU 387, Sem movimento" });
    expect(within(c2).getByText("642")).toHaveClass("text-danger"); // ≥ 180
    expect(within(c2).getByText("Nunca saiu")).toHaveClass("text-danger");
    expect(within(c2).getByText(/Sem custo/)).toBeInTheDocument();
    expect(within(c2).getByText("—")).toHaveClass("text-muted-foreground"); // custo total sem custo
  });

  it("paginação com rótulos acessíveis busca a próxima página", async () => {
    fetchPage.mockResolvedValue({ rows: linhas, resumo: resumo(250) });
    render(<BaixoGiroReportPage />);
    gerar();
    await screen.findAllByRole("article");
    expect(screen.getByRole("button", { name: "Página anterior" })).toBeDisabled();
    fireEvent.click(screen.getByRole("button", { name: "Próxima página" }));
    await waitFor(() => expect(fetchPage).toHaveBeenLastCalledWith(expect.anything(), 1));
  });
});

describe("Baixo Giro · desktop", () => {
  beforeEach(() => {
    fetchPage.mockReset();
    definirLargura(1280);
  });
  afterEach(() => definirLargura(larguraOriginal));

  it("continua com a tabela e recolhe os filtros depois de gerar", async () => {
    fetchPage.mockResolvedValueOnce({ rows: linhas, resumo: resumo(2) });
    const { container } = render(<BaixoGiroReportPage />);
    gerar();
    await waitFor(() => expect(container.querySelector("table")).not.toBeNull());
    expect(screen.queryAllByRole("article")).toHaveLength(0);
    expect(screen.getByText("Mostrar")).toBeInTheDocument();
  });

  it("com faixa de dias inválida, não consulta e mantém os filtros abertos", () => {
    render(<BaixoGiroReportPage />);
    const [baixo] = screen.getAllByRole("spinbutton");
    fireEvent.change(baixo, { target: { value: "300" } }); // maior que obsoleto (180)
    gerar();
    expect(fetchPage).not.toHaveBeenCalled();
    expect(screen.getByText("Ocultar")).toBeInTheDocument();
  });
});
