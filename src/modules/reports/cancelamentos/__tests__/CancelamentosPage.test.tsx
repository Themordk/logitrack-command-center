import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import type { CancelamentoRow } from "../cancelamentos.service";

const fetchCancel = vi.fn();

vi.mock("@/integrations/supabase/client", () => ({
  supabase: { rpc: () => Promise.resolve({ data: [], error: null }) },
}));
vi.mock("@/contexts/TenantContext", () => ({
  useTenant: () => ({ tenantId: "t1", empresaId: "e1", armazemId: null, empresaVersion: 1, usuarioNome: "QA" }),
}));
vi.mock("sonner", () => ({ toast: { error: vi.fn(), success: vi.fn() } }));
vi.mock("../cancelamentos.service", async (orig) => ({
  ...(await orig<typeof import("../cancelamentos.service")>()),
  fetchCancelamentos: (...a: unknown[]) => fetchCancel(...a),
  fetchTiposTarefa: () => Promise.resolve([]),
  fetchUsuariosAtivos: () => Promise.resolve([]),
}));

import { CancelamentosPage } from "../CancelamentosPage";

const linha = (over: Partial<CancelamentoRow>): CancelamentoRow => ({
  id: "c1", concluido_em: "2026-12-03T13:05:00Z", atribuido_em: null, iniciado_em: null,
  tipo_tarefa_codigo: "SEP", tipo_tarefa: "Separação", sku: "611", descricao: "PNEU 205/60R15",
  qtd_requerida: 4, qtd_cancelada: 2, qtd_executada: 2, operador: "joao", cancelado_por: "maria",
  motivo: "Produto avariado", endereco_origem: "01-002-03-004", endereco_destino: "—",
  tipo_documento_origem: "", id_documento_origem: null,
  ...over,
});

const linhas = [
  linha({}),
  linha({ id: "c2", sku: "387", tipo_tarefa: "Armazenagem", qtd_cancelada: 0, motivo: "—", operador: "—", cancelado_por: "Sistema", endereco_origem: "—" }),
];

const gerar = () => fireEvent.click(screen.getByRole("button", { name: /gerar relatório/i }));
const definirLargura = (w: number) =>
  Object.defineProperty(window, "innerWidth", { configurable: true, writable: true, value: w });
const larguraOriginal = window.innerWidth;

describe("Cancelamentos · celular", () => {
  beforeEach(() => {
    fetchCancel.mockReset();
    definirLargura(375);
  });
  afterEach(() => definirLargura(larguraOriginal));

  it("mostra um cartão por cancelamento, sem tabela, e recolhe os filtros", async () => {
    fetchCancel.mockResolvedValueOnce(linhas);
    const { container } = render(<CancelamentosPage />);
    gerar();

    const c1 = await screen.findByRole("article", { name: "SKU 611, Separação" });
    expect(container.querySelector("table")).toBeNull();
    expect(screen.getByText("Mostrar")).toBeInTheDocument();
    expect(within(c1).getByText("2")).toHaveClass("text-danger");
    expect(within(c1).getByText("01-002-03-004")).toHaveClass("font-mono");
    expect(within(c1).getByText("Produto avariado")).toBeInTheDocument();
    expect(within(c1).getByText(/Cancelado por maria/)).toBeInTheDocument();
    expect(within(c1).getByText(/Operador joao/)).toBeInTheDocument();

    const c2 = screen.getByRole("article", { name: "SKU 387, Armazenagem" });
    expect(within(c2).getByText("0")).not.toHaveClass("text-danger");
    expect(within(c2).getByText(/Cancelado por Sistema/)).toBeInTheDocument();
    expect(within(c2).queryByText(/Operador/)).toBeNull();

    // indicadores no cartão padrão, período como contexto
    expect(screen.getByText("Cancelamentos")).toBeInTheDocument();
    expect(screen.getByText(/03\/12\/2026 a 03\/12\/2026/)).toBeInTheDocument();
  });
});

describe("Cancelamentos · desktop", () => {
  beforeEach(() => {
    fetchCancel.mockReset();
    definirLargura(1280);
  });
  afterEach(() => definirLargura(larguraOriginal));

  it("continua com a tabela e recolhe os filtros depois de gerar", async () => {
    fetchCancel.mockResolvedValueOnce(linhas);
    const { container } = render(<CancelamentosPage />);
    gerar();
    await waitFor(() => expect(container.querySelector("table")).not.toBeNull());
    expect(screen.queryAllByRole("article")).toHaveLength(0);
    expect(screen.getByText("Mostrar")).toBeInTheDocument();
  });

  it("com erro na consulta, mantém os filtros abertos", async () => {
    fetchCancel.mockRejectedValueOnce(new Error("falhou"));
    render(<CancelamentosPage />);
    gerar();
    await waitFor(() => expect(fetchCancel).toHaveBeenCalled());
    expect(screen.getByText("Ocultar")).toBeInTheDocument();
  });
});
