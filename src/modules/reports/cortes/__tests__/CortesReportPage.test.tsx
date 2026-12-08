import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import type { CorteRow } from "../cortes.service";

const fetchReport = vi.fn();

vi.mock("@/integrations/supabase/client", () => ({
  supabase: { rpc: () => Promise.resolve({ data: [], error: null }) },
}));
vi.mock("@/contexts/TenantContext", () => ({
  useTenant: () => ({ tenantId: "t1", empresaId: "e1", armazemId: null, empresaVersion: 1, usuarioNome: "QA" }),
}));
vi.mock("sonner", () => ({ toast: { error: vi.fn(), success: vi.fn() } }));
vi.mock("../cortes.service", async (orig) => ({
  ...(await orig<typeof import("../cortes.service")>()),
  fetchCortesReport: (...a: unknown[]) => fetchReport(...a),
  fetchMotivosCorte: () => Promise.resolve([]),
  fetchUsuariosTenant: () => Promise.resolve([]),
}));

import { CortesReportPage } from "../CortesReportPage";

const linha = (over: Partial<CorteRow>): CorteRow => ({
  id: "c1", movimento_saida_id: "m1", numero_onda: 812, produto_id: "p1", sku: "611", descricao: "PNEU 205/60R15", referencia: "REF-611",
  qtde_cortada: 4, preco_custo: 315, custo_total: 1260, saldo_disponivel_no_corte: 12, tem_saldo: "SIM",
  motivo_id: "mo1", motivo: "Produto avariado", solicitante_login: "joao", solicitante_nome: null,
  autorizador_login: "maria", autorizador_nome: null, metodo: "SENHA", autorizado_em: "2026-12-03T13:05:00Z",
  ...over,
});

const linhas = [
  linha({}),
  linha({
    id: "c2", sku: "387", numero_onda: 815, saldo_disponivel_no_corte: 0, tem_saldo: "NAO", motivo: null,
    solicitante_login: null, metodo: "DISPENSADA",
  }),
  linha({ id: "c3", sku: "999", saldo_disponivel_no_corte: null, tem_saldo: "SEM_REGISTRO" }),
];

const gerar = () => fireEvent.click(screen.getByRole("button", { name: /gerar relatório/i }));
const definirLargura = (w: number) =>
  Object.defineProperty(window, "innerWidth", { configurable: true, writable: true, value: w });
const larguraOriginal = window.innerWidth;

describe("Cortes · celular", () => {
  beforeEach(() => {
    fetchReport.mockReset();
    definirLargura(375);
  });
  afterEach(() => definirLargura(larguraOriginal));

  it("mostra um cartão por corte, sem tabela, e recolhe os filtros", async () => {
    fetchReport.mockResolvedValueOnce(linhas);
    const { container } = render(<CortesReportPage />);
    gerar();

    const c1 = await screen.findByRole("article", { name: "SKU 611, onda 812, tinha saldo" });
    expect(container.querySelector("table")).toBeNull();
    expect(screen.getByText("Mostrar")).toBeInTheDocument();

    expect(within(c1).getByText("Tinha saldo")).toBeInTheDocument();
    expect(within(c1).getByText("Ref. REF-611")).toHaveClass("font-mono");
    expect(within(c1).getByText("12")).toHaveClass("text-warning");
    expect(within(c1).getByText(/R\$\s?1\.260,00/)).toBeInTheDocument();
    expect(within(c1).getByText("812")).toHaveClass("font-mono");
    expect(within(c1).getByText(/Produto avariado/)).toBeInTheDocument();
    expect(within(c1).getByText(/Autorizado em 03\/12\/2026 .* por maria/)).toBeInTheDocument();
    expect(within(c1).getByText(/Pedido por joao/)).toBeInTheDocument();
    expect(within(c1).getByText(/Senha do supervisor/)).toBeInTheDocument();

    const c2 = screen.getByRole("article", { name: "SKU 387, onda 815, sem saldo" });
    expect(within(c2).getByText("Sem saldo")).toBeInTheDocument();
    expect(within(c2).getByText("0")).not.toHaveClass("text-warning");
    expect(within(c2).queryByText(/Pedido por/)).toBeNull();

    const c3 = screen.getByRole("article", { name: "SKU 999, onda 812" });
    expect(within(c3).queryByText(/saldo$/i)).toBeNull();
    expect(within(c3).getByText("—")).toHaveClass("text-muted-foreground");

    // Indicadores no cartão padrão: cortes com saldo em atenção
    expect(screen.getByText("Cortes com saldo")).toBeInTheDocument();
    expect(screen.getByText(/perdidos com estoque/)).toBeInTheDocument();
  });
});

describe("Cortes · desktop", () => {
  beforeEach(() => {
    fetchReport.mockReset();
    definirLargura(1280);
  });
  afterEach(() => definirLargura(larguraOriginal));

  it("continua com a tabela e recolhe os filtros depois de gerar", async () => {
    fetchReport.mockResolvedValueOnce(linhas);
    const { container } = render(<CortesReportPage />);
    gerar();
    await waitFor(() => expect(container.querySelector("table")).not.toBeNull());
    expect(screen.queryAllByRole("article")).toHaveLength(0);
    // Referência do produto logo depois do SKU
    const cab = Array.from(container.querySelectorAll("th")).map((th) => th.textContent?.trim());
    expect(cab.indexOf("Referência")).toBe(cab.findIndex((t) => t?.startsWith("SKU")) + 1);
    expect(screen.getAllByText("REF-611").length).toBeGreaterThan(0);
    expect(screen.getByText("Mostrar")).toBeInTheDocument();
  });

  it("com erro na consulta, mantém os filtros abertos", async () => {
    fetchReport.mockRejectedValueOnce(new Error("CORTES_PERIODO: Período maior que 90 dias."));
    render(<CortesReportPage />);
    gerar();
    await waitFor(() => expect(fetchReport).toHaveBeenCalled());
    expect(screen.getByText("Ocultar")).toBeInTheDocument();
  });
});
