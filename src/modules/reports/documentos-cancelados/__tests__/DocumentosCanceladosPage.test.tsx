import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import type { DocumentoCanceladoRow } from "../documentos-cancelados.service";

const fetchDocs = vi.fn();

vi.mock("@/integrations/supabase/client", () => ({
  supabase: { rpc: () => Promise.resolve({ data: [], error: null }) },
}));
vi.mock("@/contexts/TenantContext", () => ({
  useTenant: () => ({ tenantId: "t1", empresaId: "e1", armazemId: null, empresaVersion: 1, usuarioNome: "QA" }),
}));
vi.mock("sonner", () => ({ toast: { error: vi.fn(), success: vi.fn() } }));
vi.mock("../documentos-cancelados.service", async (orig) => ({
  ...(await orig<typeof import("../documentos-cancelados.service")>()),
  fetchDocumentosCancelados: (...a: unknown[]) => fetchDocs(...a),
}));

import { DocumentosCanceladosPage } from "../DocumentosCanceladosPage";

const linha = (over: Partial<DocumentoCanceladoRow>): DocumentoCanceladoRow => ({
  id: "d1", tipo_documento: "ENTRADA", numero_documento: "000123", data_documento: "2026-12-01",
  parceiro_nome: "AUDAX CAMINHOES LTDA", parceiro_cnpj: "", tipo_doc_descricao: "Compra",
  valor_total: 1500, qtd_itens: 3, status: 9, status_label: "Cancelado",
  cancelamento_solicitado_em: "2026-12-03T13:05:00Z", cancelamento_origem: "ERP",
  cancelamento_motivo: "Nota emitida em duplicidade", codigo_erp: null, empresa_id: "e1",
  ...over,
});

const linhas = [
  linha({}),
  linha({ id: "d2", tipo_documento: "SAIDA", numero_documento: "PV-77", status: 8, status_label: "Cancelamento Solicitado", cancelamento_motivo: null, valor_total: 250 }),
];

const gerar = () => fireEvent.click(screen.getByRole("button", { name: /gerar relatório/i }));
const definirLargura = (w: number) =>
  Object.defineProperty(window, "innerWidth", { configurable: true, writable: true, value: w });
const larguraOriginal = window.innerWidth;

describe("Documentos Cancelados · celular", () => {
  beforeEach(() => {
    fetchDocs.mockReset();
    definirLargura(375);
  });
  afterEach(() => definirLargura(larguraOriginal));

  it("mostra um cartão por documento, sem tabela, e recolhe os filtros", async () => {
    fetchDocs.mockResolvedValueOnce(linhas);
    const { container } = render(<DocumentosCanceladosPage />);
    gerar();

    const nf = await screen.findByRole("article", { name: "NF 000123, Cancelado" });
    expect(container.querySelector("table")).toBeNull();
    expect(screen.getByText("Mostrar")).toBeInTheDocument();
    expect(within(nf).getByText("000123")).toHaveClass("font-mono");
    expect(within(nf).getByText("AUDAX CAMINHOES LTDA")).toBeInTheDocument();
    expect(within(nf).getByText(/R\$\s?1\.500,00/)).toBeInTheDocument();
    expect(within(nf).getByText("01/12/2026")).toBeInTheDocument(); // data pura, sem virar o dia anterior
    expect(within(nf).getByText("Nota emitida em duplicidade")).toBeInTheDocument();
    expect(within(nf).getByText(/Origem ERP/)).toBeInTheDocument();

    const pedido = screen.getByRole("article", { name: "Pedido PV-77, Cancelamento solicitado" });
    expect(within(pedido).getByText("Cancelamento solicitado")).toBeInTheDocument();

    // indicadores no cartão padrão
    expect(screen.getByText("Documentos cancelados")).toBeInTheDocument();
    expect(screen.getByText(/1 de entrada · 1 de saída/)).toBeInTheDocument();
    expect(screen.getByText(/R\$\s?1\.750,00/)).toBeInTheDocument();
  });
});

describe("Documentos Cancelados · desktop", () => {
  beforeEach(() => {
    fetchDocs.mockReset();
    definirLargura(1280);
  });
  afterEach(() => definirLargura(larguraOriginal));

  it("continua com a tabela e recolhe os filtros depois de gerar", async () => {
    fetchDocs.mockResolvedValueOnce(linhas);
    const { container } = render(<DocumentosCanceladosPage />);
    gerar();
    await waitFor(() => expect(container.querySelector("table")).not.toBeNull());
    expect(screen.queryAllByRole("article")).toHaveLength(0);
    expect(screen.getByText("Mostrar")).toBeInTheDocument();
    expect(within(container.querySelector("tbody")!).getByText("Cancelamento solicitado")).toBeInTheDocument();
  });

  it("com erro na consulta, mantém os filtros abertos", async () => {
    fetchDocs.mockRejectedValueOnce(new Error("falhou"));
    render(<DocumentosCanceladosPage />);
    gerar();
    await waitFor(() => expect(fetchDocs).toHaveBeenCalled());
    expect(screen.getByText("Ocultar")).toBeInTheDocument();
  });
});
