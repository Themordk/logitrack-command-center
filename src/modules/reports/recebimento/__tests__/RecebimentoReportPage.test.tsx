import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import type { RecebimentoKpis, RecebimentoRow } from "../recebimento.service";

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
vi.mock("sonner", () => ({ toast: { error: vi.fn(), success: vi.fn() } }));
vi.mock("../recebimento.service", async (orig) => ({
  ...(await orig<typeof import("../recebimento.service")>()),
  fetchRecebimentoReport: (...a: unknown[]) => fetchReport(...a),
}));

import { RecebimentoReportPage } from "../RecebimentoReportPage";

const kpis: RecebimentoKpis = {
  total_recebimentos: 2, concluidos: 1, em_andamento: 1, dentro_sla: 0, fora_sla: 1, alerta_sla: 0,
  tempo_medio_total_min: 1800, tempo_medio_liberacao_min: 30, tempo_medio_conferencia_min: 300,
  tempo_medio_armazenagem_min: 400, tempo_medio_ocioso_min: 1070, pior_etapa: "Ocioso",
  perc_dentro_sla: 0, tempo_mediano_total_min: 1800, total_volumes: 12, total_nfs: 2, total_fornecedores: 2,
};

const linha = (over: Partial<RecebimentoRow>): RecebimentoRow => ({
  id: "m1", numero_movimento: 154, status: "ARMAZENADO", documento: "000123", fornecedor: "AUDAX CAMINHOES LTDA",
  parceiro_id: "p1", armazem_id: null, total_volume: 8,
  t0_dock: "2026-12-02T11:10:00Z", t1_autorizado: null, t2_conf_inicio: null, t3_conf_fim: null,
  t4_armz_inicio: null, t5_stock: "2026-12-03T17:10:00Z",
  tempo_total_min: 1800, tempo_liberacao_min: 30, tempo_conferencia_min: 300, tempo_armazenagem_min: 400,
  tempo_ocioso_min: 1070, status_sla: "FORA", sla_horas: 24, perc_sla: 125,
  ...over,
});

const linhas = [
  linha({}),
  linha({
    id: "m2", numero_movimento: 160, documento: "—", fornecedor: "MANN FILTROS", t5_stock: null,
    tempo_total_min: null, tempo_conferencia_min: 45, tempo_armazenagem_min: null, tempo_ocioso_min: null,
    tempo_liberacao_min: 10, status_sla: "EM_ANDAMENTO", perc_sla: null,
  }),
];

const gerar = () => fireEvent.click(screen.getByRole("button", { name: /gerar relatório/i }));
const definirLargura = (w: number) =>
  Object.defineProperty(window, "innerWidth", { configurable: true, writable: true, value: w });
const larguraOriginal = window.innerWidth;

describe("Recebimento · celular", () => {
  beforeEach(() => {
    fetchReport.mockReset();
    definirLargura(375);
  });
  afterEach(() => definirLargura(larguraOriginal));

  it("mostra um cartão por movimento, sem tabela, e recolhe os filtros", async () => {
    fetchReport.mockResolvedValueOnce({ rows: linhas, kpis });
    const { container } = render(<RecebimentoReportPage />);
    gerar();

    const c1 = await screen.findByRole("article", { name: "Movimento 154, Fora SLA" });
    expect(container.querySelector("table")).toBeNull();
    expect(screen.getByText("Mostrar")).toBeInTheDocument();

    expect(within(c1).getByText("#154")).toHaveClass("font-mono");
    expect(within(c1).getByText("AUDAX CAMINHOES LTDA")).toBeInTheDocument();
    expect(within(c1).getByText("30h")).toHaveClass("text-danger"); // total acima do SLA de 24h
    expect(within(c1).getByText("6h 40min")).toHaveClass("text-danger"); // armazenagem acima de 6h
    expect(within(c1).getByText("NF 000123")).toHaveClass("font-mono");
    expect(within(c1).getByText(/Liberação 30 min/)).toBeInTheDocument();
    expect(within(c1).getByText("125% do SLA")).toHaveClass("text-danger");

    const c2 = screen.getByRole("article", { name: "Movimento 160, Em andamento" });
    expect(within(c2).queryByText(/^NF /)).toBeNull();
    expect(within(c2).queryByText(/do SLA/)).toBeNull();
    expect(within(c2).getByText("45 min")).toBeInTheDocument();
  });
});

describe("Recebimento · desktop", () => {
  beforeEach(() => {
    fetchReport.mockReset();
    definirLargura(1280);
  });
  afterEach(() => definirLargura(larguraOriginal));

  it("continua com a tabela, status no selo padrão, e recolhe os filtros", async () => {
    fetchReport.mockResolvedValueOnce({ rows: linhas, kpis });
    const { container } = render(<RecebimentoReportPage />);
    gerar();
    await waitFor(() => expect(container.querySelector("table")).not.toBeNull());
    expect(screen.queryAllByRole("article")).toHaveLength(0);
    expect(screen.getByText("Mostrar")).toBeInTheDocument();
    expect(within(container.querySelector("table")!).getByText("Fora SLA")).toBeInTheDocument();
  });

  it("com SLA inválido, não consulta e mantém os filtros abertos", () => {
    render(<RecebimentoReportPage />);
    const sla = screen.getAllByRole("spinbutton").find((el) => (el as HTMLInputElement).value === "24")!;
    fireEvent.change(sla, { target: { value: "0" } });
    gerar();
    expect(fetchReport).not.toHaveBeenCalled();
    expect(screen.getByText("Ocultar")).toBeInTheDocument();
  });
});
