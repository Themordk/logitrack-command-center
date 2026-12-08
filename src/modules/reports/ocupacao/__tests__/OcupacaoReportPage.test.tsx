import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import type { EnderecoOcupacao, OcupacaoResumo } from "../ocupacao.service";

// Os gráficos (Recharts) medem o contêiner com ResizeObserver, que o jsdom não tem
class ResizeObserverFalso {
  observe() {}
  unobserve() {}
  disconnect() {}
}
globalThis.ResizeObserver ??= ResizeObserverFalso as unknown as typeof ResizeObserver;

const fetchResumo = vi.fn();
const fetchPage = vi.fn();

// supabase.from("armazem") devolve um armazém só (a tela já o seleciona)
function consulta(data: unknown[]) {
  const q: Record<string, unknown> = {};
  for (const m of ["select", "eq", "order"]) q[m] = () => q;
  q.then = (ok: (v: { data: unknown[] }) => unknown) => Promise.resolve(ok({ data }));
  return q;
}

vi.mock("@/integrations/supabase/client", () => ({
  supabase: { from: (t: string) => consulta(t === "armazem" ? [{ id: "a1", descricao: "Armazem 01" }] : []) },
}));
vi.mock("@/contexts/TenantContext", () => ({
  useTenant: () => ({ tenantId: "t1", empresaId: "e1", empresaVersion: 1 }),
}));
vi.mock("sonner", () => ({ toast: { error: vi.fn(), success: vi.fn() } }));
vi.mock("../ocupacao.service", async (orig) => ({
  ...(await orig<typeof import("../ocupacao.service")>()),
  fetchOcupacaoResumo: (...a: unknown[]) => fetchResumo(...a),
  fetchOcupacaoPage: (...a: unknown[]) => fetchPage(...a),
}));

import { OcupacaoReportPage } from "../OcupacaoReportPage";

const resumo: OcupacaoResumo = {
  kpis: {
    total_enderecos: 250, enderecos_ocupados: 150, enderecos_parciais: 20, enderecos_livres: 90, enderecos_bloqueados: 10,
    bloqueados_com_saldo: 0, percentual_ocupados: 60, percentual_livres: 36, percentual_bloqueados: 4,
    divergencias: 1, livre_com_saldo: 1, ocupado_sem_saldo: 0, enderecos_com_capacidade: 100, ocupacao_capacidade: 55,
    acima_capacidade: 0, setor_mais_saturado: "Picking A", setor_mais_ocioso: null,
  },
  setores: [{
    setor_id: "s1", setor_descricao: "Picking A", total_enderecos: 250, enderecos_ocupados: 150, enderecos_parciais: 20,
    enderecos_livres: 90, enderecos_bloqueados: 10, divergencias: 1, percentual_ocupacao: 60, ocupacao_capacidade: 55,
  }],
  statusDistribution: [],
};

const end = (over: Partial<EnderecoOcupacao>): EnderecoOcupacao => ({
  id: "e1", descricao: "R01-P02-N01-A100", setor_id: "s1", setor_descricao: "Picking A", tipo_endereco: "PICKING",
  situacao: "LIVRE", rua: 1, predio: 2, nivel: 1, apto: 100, capacidade: 120, quantidade_total: 8, skus_count: 1,
  ultima_atualizacao: "2026-12-03T16:42:00", status_ocupacao: "PARCIAL" as EnderecoOcupacao["status_ocupacao"],
  percentual_ocupacao: 6.7, divergente: true,
  ...over,
});

const linhas = [
  end({}),
  end({ id: "e2", descricao: "R05-P01-N03-A002", tipo_endereco: "PULMAO", situacao: "OCUPADO", capacidade: null,
    quantidade_total: 40, skus_count: 2, percentual_ocupacao: null, divergente: false, ultima_atualizacao: null,
    status_ocupacao: "OCUPADO" as EnderecoOcupacao["status_ocupacao"] }),
];

const gerar = async () => {
  const botao = await screen.findByRole("button", { name: /gerar relatório/i });
  await waitFor(() => expect(botao).not.toBeDisabled()); // armazém único já selecionado
  fireEvent.click(botao);
};
const definirLargura = (w: number) =>
  Object.defineProperty(window, "innerWidth", { configurable: true, writable: true, value: w });
const larguraOriginal = window.innerWidth;

describe("Ocupação de Endereços · celular", () => {
  beforeEach(() => {
    fetchResumo.mockReset(); fetchPage.mockReset();
    definirLargura(375);
  });
  afterEach(() => definirLargura(larguraOriginal));

  it("mostra um cartão por endereço, sem tabela, com divergência em destaque", async () => {
    fetchResumo.mockResolvedValueOnce(resumo);
    fetchPage.mockResolvedValueOnce({ rows: linhas, total: 2 });
    const { container } = render(<OcupacaoReportPage />);
    await gerar();

    const c1 = await screen.findByRole("article", { name: "Endereço R01-P02-N01-A100, PARCIAL" });
    expect(container.querySelector("table")).toBeNull();
    expect(within(c1).getByText("R01-P02-N01-A100")).toHaveClass("font-mono");
    expect(within(c1).getByText("Cadastro Livre")).toHaveClass("text-warning");
    expect(within(c1).getByText("Cadastro LIVRE, mas o endereço tem saldo")).toBeInTheDocument();
    expect(within(c1).getByText("% de 120")).toBeInTheDocument();
    expect(within(c1).getByText("6,7%")).toBeInTheDocument();
    expect(within(c1).getByText(/Atualizado 03\/12\/2026/)).toBeInTheDocument();

    const c2 = screen.getByRole("article", { name: "Endereço R05-P01-N03-A002, OCUPADO" });
    expect(within(c2).getByText(/Pulmão/)).toBeInTheDocument();
    expect(within(c2).getByText("% cap.")).toBeInTheDocument();
    expect(within(c2).getByText("—")).toBeInTheDocument();
    expect(within(c2).queryByText(/Atualizado/)).toBeNull();
  });

  it("paginação mostra a faixa e busca a próxima página", async () => {
    fetchResumo.mockResolvedValue(resumo);
    fetchPage.mockResolvedValue({ rows: linhas, total: 250 });
    render(<OcupacaoReportPage />);
    await gerar();
    await screen.findAllByRole("article");
    expect(screen.getByText(/1–100 de 250/)).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Página anterior" })).toBeDisabled();
    fireEvent.click(screen.getByRole("button", { name: "Próxima página" }));
    await waitFor(() => expect(fetchPage).toHaveBeenLastCalledWith(expect.anything(), 1));
  });
});

describe("Ocupação de Endereços · desktop", () => {
  beforeEach(() => {
    fetchResumo.mockReset(); fetchPage.mockReset();
    definirLargura(1280);
  });
  afterEach(() => definirLargura(larguraOriginal));

  it("continua com a tabela", async () => {
    fetchResumo.mockResolvedValueOnce(resumo);
    fetchPage.mockResolvedValueOnce({ rows: linhas, total: 2 });
    const { container } = render(<OcupacaoReportPage />);
    await gerar();
    await waitFor(() => expect(container.querySelector("table")).not.toBeNull());
    expect(screen.queryAllByRole("article")).toHaveLength(0);
  });
});
