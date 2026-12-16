import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { fireEvent, render, screen, waitFor, within } from "@testing-library/react";

const fetchReport = vi.fn();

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
const toastError = vi.fn();
vi.mock("sonner", () => ({ toast: { error: (...a: unknown[]) => toastError(...a), success: vi.fn() } }));
vi.mock("../movimentacoes.service", async (orig) => ({
  ...(await orig<typeof import("../movimentacoes.service")>()),
  fetchMovimentacoesReport: (...a: unknown[]) => fetchReport(...a),
}));

import { MovimentacoesReportPage } from "../MovimentacoesReportPage";

const linhas = [
  {
    id: "m2", criado_em: "2026-12-03T16:42:00", sku: "611", lote: "L2601", hu_id: "00000000-0000-0000-0000-000000000000",
    origem: "R01-P02-N01-A100", destino: "EXPEDICAO", tipo_movimento: 5, tipo_documento_origem: "MOVIMENTO_SAIDA_ITEM",
    tarefa_execucao_id: "exec-123456789", tipo_tarefa_codigo: "SEP", estorno_da_execucao_id: "",
    quantidade: 4, saldo_global_anterior: 20, saldo_global_posterior: 16,
    saldo_anterior_origem: 10, saldo_posterior_origem: 6, saldo_anterior_destino: null, saldo_posterior_destino: null,
    usuario: "ANA",
  },
  {
    id: "m1", criado_em: "2026-12-01T09:10:00", sku: "611", lote: "", hu_id: "abcd1234-0000-0000-0000-000000000001", hu_codigo: "HU-000000123", hu_destino_codigo: "",
    origem: "DOCA 01", destino: "R01-P02-N01-A100", tipo_movimento: 4, tipo_documento_origem: "MOVIMENTO_ENTRADA_ITEM",
    tarefa_execucao_id: null, tipo_tarefa_codigo: null, estorno_da_execucao_id: "",
    quantidade: 10, saldo_global_anterior: 20, saldo_global_posterior: 20,
    saldo_anterior_origem: 10, saldo_posterior_origem: 0, saldo_anterior_destino: 0, saldo_posterior_destino: 10,
    usuario: "BETO",
  },
];

const onNavigate = vi.fn();
const preencherSkuEGerar = () => {
  fireEvent.change(screen.getByPlaceholderText("SKU exato"), { target: { value: "611" } });
  fireEvent.click(screen.getByRole("button", { name: /gerar relatório/i }));
};
const definirLargura = (w: number) =>
  Object.defineProperty(window, "innerWidth", { configurable: true, writable: true, value: w });
const larguraOriginal = window.innerWidth;

describe("Histórico de Movimentações · celular", () => {
  beforeEach(() => {
    fetchReport.mockReset();
    onNavigate.mockReset();
    definirLargura(375);
  });
  afterEach(() => definirLargura(larguraOriginal));

  it("mostra um cartão por movimento, sem tabela, e recolhe os filtros", async () => {
    fetchReport.mockResolvedValueOnce(linhas);
    const { container } = render(<MovimentacoesReportPage onNavigate={onNavigate} />);
    preencherSkuEGerar();

    const [c1, c2] = await screen.findAllByRole("article");
    expect(container.querySelector("table")).toBeNull();
    expect(screen.getByText("Mostrar")).toBeInTheDocument();

    // separação: saldo global caiu de 20 para 16
    expect(within(c1).getByText("Separação")).toBeInTheDocument();
    expect(within(c1).getByText(/R01-P02-N01-A100/)).toHaveClass("font-mono");
    expect(within(c1).getByText("4")).toBeInTheDocument();
    expect(within(c1).getByText("16").closest("dd")).toHaveClass("text-danger");
    expect(within(c1).getByText(/Orig\. 10 → 6/)).toBeInTheDocument();
    expect(within(c1).getByText(/Mov\. Saída/)).toBeInTheDocument();
    fireEvent.click(within(c1).getByRole("button", { name: /Ver tarefa SEP/ }));
    expect(onNavigate).toHaveBeenCalledWith("/relatorios/movimentacoes/tarefa/exec-123456789");

    // armazenagem: saldo global igual, sem tarefa, com HU
    expect(within(c2).getByText("Armazenagem")).toBeInTheDocument();
    expect(within(c2).getAllByText("20")[1].closest("dd")).not.toHaveClass("text-danger");
    expect(within(c2).getByText("HU-000000123")).toHaveClass("font-mono");
    expect(within(c2).getByText(/Dest\. 0 → 10/)).toBeInTheDocument();
    expect(within(c2).queryByRole("button", { name: /Ver tarefa/ })).toBeNull();
  });

  it("sem endereços e sem usuário (\"—\" do service), não mostra a linha de endereços nem o traço solto", async () => {
    fetchReport.mockResolvedValueOnce([{ ...linhas[0], origem: "—", destino: "—", usuario: "—", lote: "" }]);
    render(<MovimentacoesReportPage onNavigate={onNavigate} />);
    preencherSkuEGerar();
    const [c] = await screen.findAllByRole("article");
    expect(c.querySelector("p.font-mono")).toBeNull(); // linha origem → destino
    expect(c.textContent).not.toMatch(/· —/);
  });
});

describe("Histórico de Movimentações · desktop", () => {
  beforeEach(() => {
    fetchReport.mockReset();
    definirLargura(1280);
  });
  afterEach(() => definirLargura(larguraOriginal));

  it("continua com a tabela e recolhe os filtros depois de gerar", async () => {
    fetchReport.mockResolvedValueOnce(linhas);
    const { container } = render(<MovimentacoesReportPage />);
    preencherSkuEGerar();
    await waitFor(() => expect(container.querySelector("table")).not.toBeNull());
    expect(screen.queryAllByRole("article")).toHaveLength(0);
    expect(screen.getByText("Mostrar")).toBeInTheDocument();
  });

  it("sem SKU não consulta e mantém os filtros abertos", () => {
    render(<MovimentacoesReportPage />);
    fireEvent.click(screen.getByRole("button", { name: /gerar relatório/i }));
    expect(fetchReport).not.toHaveBeenCalled();
    expect(screen.getByText("Ocultar")).toBeInTheDocument();
  });

  it("se a consulta falhar, os filtros continuam abertos", async () => {
    fetchReport.mockRejectedValueOnce(new Error("falhou"));
    render(<MovimentacoesReportPage />);
    preencherSkuEGerar();
    await waitFor(() => expect(fetchReport).toHaveBeenCalled());
    expect(screen.getByText("Ocultar")).toBeInTheDocument();
  });
});

describe("Histórico de Movimentações · busca por SKU, HU ou lote", () => {
  beforeEach(() => {
    fetchReport.mockReset();
    toastError.mockReset();
    definirLargura(1280);
  });
  afterEach(() => definirLargura(larguraOriginal));

  it("abre com SKU selecionado e envia a busca por SKU", async () => {
    fetchReport.mockResolvedValueOnce(linhas);
    render(<MovimentacoesReportPage />);
    expect(screen.getByRole("combobox", { name: "Buscar por" })).toHaveTextContent("SKU");
    preencherSkuEGerar();
    await waitFor(() => expect(fetchReport).toHaveBeenCalled());
    expect(fetchReport.mock.calls[0][0]).toMatchObject({ busca_tipo: "SKU", busca: "611", empresa_id: "e1" });
    expect(fetchReport.mock.calls[0][0]).not.toHaveProperty("tenant_id");
  });

  it("etiqueta de HU lida no campo troca a busca para HU", async () => {
    fetchReport.mockResolvedValueOnce(linhas);
    render(<MovimentacoesReportPage />);
    fireEvent.change(screen.getByPlaceholderText("SKU exato"), { target: { value: "HU-000000123" } });
    expect(screen.getByRole("combobox", { name: "Buscar por" })).toHaveTextContent("HU");
    fireEvent.click(screen.getByRole("button", { name: /gerar relatório/i }));
    await waitFor(() => expect(fetchReport).toHaveBeenCalled());
    expect(fetchReport.mock.calls[0][0]).toMatchObject({ busca_tipo: "HU", busca: "HU-000000123" });
  });

  it("Limpar volta o seletor para SKU", () => {
    render(<MovimentacoesReportPage />);
    fireEvent.change(screen.getByPlaceholderText("SKU exato"), { target: { value: "HU-000000123" } });
    expect(screen.getByRole("combobox", { name: "Buscar por" })).toHaveTextContent("HU");
    fireEvent.click(screen.getByRole("button", { name: /limpar/i }));
    expect(screen.getByRole("combobox", { name: "Buscar por" })).toHaveTextContent("SKU");
    expect(screen.getByPlaceholderText("SKU exato")).toHaveValue("");
  });

  it("coluna HU mostra o código e clicar nele gera o histórico daquela HU", async () => {
    fetchReport.mockResolvedValue(linhas);
    render(<MovimentacoesReportPage />);
    preencherSkuEGerar();
    const link = await screen.findByRole("button", { name: "HU-000000123" });
    expect(screen.queryByText(/abcd1234/)).toBeNull();
    fireEvent.click(link);
    await waitFor(() => expect(fetchReport).toHaveBeenCalledTimes(2));
    expect(fetchReport.mock.calls[1][0]).toMatchObject({ busca_tipo: "HU", busca: "HU-000000123" });
  });

  it("HU de origem e de destino diferentes aparecem as duas", async () => {
    fetchReport.mockResolvedValueOnce([{ ...linhas[1], hu_codigo: "HU-000000123", hu_destino_codigo: "HU-000000140" }]);
    render(<MovimentacoesReportPage />);
    preencherSkuEGerar();
    expect(await screen.findByRole("button", { name: "HU-000000140" })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "HU-000000123" })).toBeInTheDocument();
  });

  it("resultado com mais de um SKU mostra quantos SKUs no lugar do saldo global", async () => {
    fetchReport.mockResolvedValueOnce([linhas[0], { ...linhas[1], sku: "722" }]);
    render(<MovimentacoesReportPage />);
    preencherSkuEGerar();
    expect(await screen.findByText("2 SKUs")).toBeInTheDocument();
  });

  it("erro do banco vira mensagem em português, sem JSON", async () => {
    fetchReport.mockRejectedValueOnce({
      message: JSON.stringify({ codigo: "HISTORICO_HU_NAO_ENCONTRADA", mensagem: "Nenhuma HU com o código HU-9. Confira a etiqueta." }),
    });
    render(<MovimentacoesReportPage />);
    fireEvent.change(screen.getByPlaceholderText("SKU exato"), { target: { value: "HU-9" } });
    fireEvent.click(screen.getByRole("button", { name: /gerar relatório/i }));
    await waitFor(() => expect(toastError).toHaveBeenCalled());
    expect(toastError).toHaveBeenCalledWith("HU não encontrada.", {
      description: "Nenhuma HU com o código HU-9. Confira a etiqueta.",
    });
  });
});
