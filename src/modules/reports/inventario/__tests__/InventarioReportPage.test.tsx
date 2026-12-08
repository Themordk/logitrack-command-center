import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { emptyKpis, type InventarioKpis, type InventarioRow } from "../inventario.service";

const fetchPage = vi.fn();

// Cadeia do supabase.from(...).select().eq()...order() que resolve com lista vazia
function consultaVazia() {
  const q: Record<string, unknown> = {};
  for (const m of ["select", "eq", "order", "limit"]) q[m] = () => q;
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
vi.mock("../inventario.service", async (orig) => ({
  ...(await orig<typeof import("../inventario.service")>()),
  fetchInventarioPage: (...a: unknown[]) => fetchPage(...a),
  fetchInventariosLookup: () => Promise.resolve([]),
}));

import { InventarioReportPage } from "../InventarioReportPage";

const kpis = (total: number): InventarioKpis => ({
  ...emptyKpis(), total_itens: total, itens_conformes: 1, itens_divergentes: 2, itens_pendentes: 1,
  acuracidade_por_item: 33.33, acuracidade_ponderada_qtd: 90, acuracidade_ponderada_valor: 99, impacto_total: 630,
});

const linha = (over: Partial<InventarioRow>): InventarioRow => ({
  id: "i1", inventario_id: "inv1", numero_inventario: 12, inventario_status: "FINALIZADO", inventario_finalizado_em: null,
  produto_id: "p1", sku: "611", descricao: "PNEU 205/60R15", endereco: "01-002-03-004", rua: 1, predio: 2, nivel: 3, apto: 4,
  qtd_sistemica: 10, qtd_contada: 8, diferenca: -2, diferenca_pct: -20, acuracidade_item: 80, preco_custo: 315,
  impacto_financeiro: 630, status_calc: "FALTA", severidade: "MEDIA", status_tarefa: "CONCLUIDA", numero_contagens: 2,
  data_contagem: "2026-12-03T13:05:00Z", tipo_execucao: "AUDITORIA", usuario_contagem: "joao",
  ...over,
});

const linhas = [
  linha({}),
  linha({ id: "i2", sku: "387", qtd_contada: 12, diferenca: 2, diferenca_pct: 20, impacto_financeiro: 0, status_calc: "SOBRA", tipo_execucao: "ATUALIZACAO" }),
  linha({ id: "i3", sku: "999", qtd_contada: 10, diferenca: 0, diferenca_pct: 0, acuracidade_item: 100, impacto_financeiro: 0, status_calc: "CONFORME" }),
  linha({
    id: "i4", sku: "555", qtd_contada: 0, diferenca: 0, acuracidade_item: 0, impacto_financeiro: 0, status_calc: "PENDENTE",
    data_contagem: null, usuario_contagem: "", numero_contagens: 0,
  }),
];

const gerar = () => fireEvent.click(screen.getByRole("button", { name: /gerar relatório/i }));
const definirLargura = (w: number) =>
  Object.defineProperty(window, "innerWidth", { configurable: true, writable: true, value: w });
const larguraOriginal = window.innerWidth;

describe("Acuracidade de Inventário · celular", () => {
  beforeEach(() => {
    fetchPage.mockReset();
    definirLargura(375);
  });
  afterEach(() => definirLargura(larguraOriginal));

  it("mostra um cartão por item, sem tabela, e recolhe os filtros", async () => {
    fetchPage.mockResolvedValueOnce({ rows: linhas, kpis: kpis(4) });
    const { container } = render(<InventarioReportPage />);
    gerar();

    const falta = await screen.findByRole("article", { name: "SKU 611, Falta" });
    expect(container.querySelector("table")).toBeNull();
    expect(screen.getByText("Mostrar")).toBeInTheDocument();
    expect(within(falta).getByText("-2")).toHaveClass("text-danger");
    expect(within(falta).getByText("01-002-03-004")).toHaveClass("font-mono");
    expect(within(falta).getByText(/R\$\s?630,00/)).toHaveClass("text-danger");
    expect(within(falta).getByText(/Acur\. 80,00%/)).toHaveClass("text-danger");
    expect(within(falta).getByText(/Contado em 03\/12\/2026 .* por joao/)).toBeInTheDocument();
    expect(within(falta).getByText(/2ª contagem/)).toBeInTheDocument();

    const sobra = screen.getByRole("article", { name: "SKU 387, Sobra" });
    expect(within(sobra).getByText("+2")).toHaveClass("text-warning");

    const conforme = screen.getByRole("article", { name: "SKU 999, Conforme" });
    expect(within(conforme).getByText("0")).toHaveClass("text-muted-foreground"); // diferença zero é neutra
    expect(within(conforme).queryByText(/Acur\./)).toBeNull();

    const pendente = screen.getByRole("article", { name: "SKU 555, Pendente" });
    expect(within(pendente).getAllByText("—")).toHaveLength(2); // contado e diferença
    expect(within(pendente).queryByText(/Contado em/)).toBeNull();
  });

  it("paginação com rótulos acessíveis busca a próxima página", async () => {
    fetchPage.mockResolvedValue({ rows: linhas, kpis: kpis(250) });
    render(<InventarioReportPage />);
    gerar();
    await screen.findAllByRole("article");
    expect(screen.getByRole("button", { name: "Página anterior" })).toBeDisabled();
    fireEvent.click(screen.getByRole("button", { name: "Próxima página" }));
    await waitFor(() => expect(fetchPage).toHaveBeenLastCalledWith(expect.anything(), 1));
  });
});

describe("Acuracidade de Inventário · desktop", () => {
  beforeEach(() => {
    fetchPage.mockReset();
    definirLargura(1280);
  });
  afterEach(() => definirLargura(larguraOriginal));

  it("continua com a tabela, status no selo padrão, e recolhe os filtros", async () => {
    fetchPage.mockResolvedValueOnce({ rows: linhas, kpis: kpis(4) });
    const { container } = render(<InventarioReportPage />);
    gerar();
    await waitFor(() => expect(container.querySelector("table")).not.toBeNull());
    expect(screen.queryAllByRole("article")).toHaveLength(0);
    expect(screen.getByText("Mostrar")).toBeInTheDocument();
    const corpo = within(container.querySelector("tbody")!);
    expect(corpo.getByText("Falta")).toBeInTheDocument();
    expect(corpo.getByText("100,00%")).not.toHaveClass("text-success"); // 100% na linha é o normal
  });

  it("com erro na consulta, mantém os filtros abertos", async () => {
    fetchPage.mockRejectedValueOnce(new Error("falhou"));
    render(<InventarioReportPage />);
    gerar();
    await waitFor(() => expect(fetchPage).toHaveBeenCalled());
    expect(screen.getByText("Ocultar")).toBeInTheDocument();
  });
});
