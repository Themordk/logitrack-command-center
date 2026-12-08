import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import type { PickingNaoCadastradoRow } from "../pickingNaoCadastrado.service";

const fetchItens = vi.fn();
const toastErro = vi.fn();

vi.mock("@/integrations/supabase/client", () => ({
  supabase: { rpc: () => Promise.resolve({ data: [], error: null }) },
}));
vi.mock("@/contexts/TenantContext", () => ({
  useTenant: () => ({ tenantId: "t1", empresaId: "e1", armazemId: null, empresaVersion: 1, usuarioNome: "QA" }),
}));
vi.mock("sonner", () => ({ toast: { error: (...a: unknown[]) => toastErro(...a), success: vi.fn() } }));
vi.mock("../pickingNaoCadastrado.service", async (orig) => ({
  ...(await orig<typeof import("../pickingNaoCadastrado.service")>()),
  fetchPickingNaoCadastrado: (...a: unknown[]) => fetchItens(...a),
}));

import { PickingNaoCadastradoReportPage } from "../PickingNaoCadastradoReportPage";

const linhas: PickingNaoCadastradoRow[] = [
  { produto_id: "p1", sku: "611", referencia: "REF-9", descricao: "PNEU 205/60R15", numero_movimento: 154, movimento_id: "m1", created_at: "2026-12-03T13:05:00Z" },
  { produto_id: "p2", sku: "387", referencia: null, descricao: "SENSOR DE NOX", numero_movimento: 160, movimento_id: "m2", created_at: "2026-12-02T11:00:00Z" },
];

const definirLargura = (w: number) =>
  Object.defineProperty(window, "innerWidth", { configurable: true, writable: true, value: w });
const larguraOriginal = window.innerWidth;

describe("Picking não cadastrado · celular", () => {
  beforeEach(() => {
    fetchItens.mockReset();
    toastErro.mockReset();
    definirLargura(375);
  });
  afterEach(() => definirLargura(larguraOriginal));

  it("gera ao abrir e mostra um cartão por item, sem tabela", async () => {
    fetchItens.mockResolvedValueOnce(linhas);
    const { container } = render(<PickingNaoCadastradoReportPage onNavigate={vi.fn()} />);

    const c1 = await screen.findByRole("article", { name: "SKU 611, movimento 154" });
    expect(container.querySelector("table")).toBeNull();
    expect(within(c1).getByText("611")).toHaveClass("font-mono");
    expect(within(c1).getByText("#154")).toHaveClass("font-mono");
    expect(within(c1).getByText("PNEU 205/60R15")).toBeInTheDocument();
    expect(within(c1).getByText("REF-9")).toHaveClass("font-mono");
    expect(within(c1).getByText(/Movimento criado em 03\/12/)).toBeInTheDocument();

    const c2 = screen.getByRole("article", { name: "SKU 387, movimento 160" });
    expect(within(c2).queryByText(/Ref\./)).toBeNull();
  });

  it("Voltar usa o botão padrão e leva aos movimentos", async () => {
    fetchItens.mockResolvedValueOnce([]);
    const onNavigate = vi.fn();
    render(<PickingNaoCadastradoReportPage onNavigate={onNavigate} />);
    fireEvent.click(await screen.findByRole("button", { name: /voltar/i }));
    expect(onNavigate).toHaveBeenCalledWith("/atividades/movimentos");
  });
});

describe("Picking não cadastrado · desktop", () => {
  beforeEach(() => {
    fetchItens.mockReset();
    toastErro.mockReset();
    definirLargura(1280);
  });
  afterEach(() => definirLargura(larguraOriginal));

  it("continua com a tabela", async () => {
    fetchItens.mockResolvedValueOnce(linhas);
    const { container } = render(<PickingNaoCadastradoReportPage />);
    await waitFor(() => expect(container.querySelector("table")).not.toBeNull());
    expect(screen.queryAllByRole("article")).toHaveLength(0);
  });

  it("com erro na consulta, avisa em vez de ficar em silêncio", async () => {
    fetchItens.mockRejectedValueOnce(new Error("falhou"));
    render(<PickingNaoCadastradoReportPage />);
    await waitFor(() => expect(toastErro).toHaveBeenCalledWith("Não foi possível carregar os itens. Tente atualizar de novo."));
  });
});
