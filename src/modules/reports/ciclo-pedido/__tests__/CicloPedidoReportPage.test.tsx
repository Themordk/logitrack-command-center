import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import type { CicloPedidoKpis, CicloPedidoRow } from "../cicloPedido.service";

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
vi.mock("../cicloPedido.service", async (orig) => ({
  ...(await orig<typeof import("../cicloPedido.service")>()),
  fetchCicloPedidoReport: (...a: unknown[]) => fetchReport(...a),
}));

import { CicloPedidoReportPage } from "../CicloPedidoReportPage";

const kpis: CicloPedidoKpis = {
  total_ondas: 2, concluidas: 1, em_andamento: 1, dentro_sla: 0, alerta_sla: 0, fora_sla: 1,
  tempo_medio_total_min: 1800, tempo_medio_fila_min: 60, tempo_medio_picking_min: 300,
  tempo_medio_conferencia_min: 200, tempo_medio_pos_conf_min: 100, tempo_medio_ocioso_min: 900,
  pior_etapa: "Picking", perc_dentro_sla: 0, tempo_mediano_total_min: 1800,
  total_pedidos: 3, total_nfs: 2, total_clientes: 2,
};

const linha = (over: Partial<CicloPedidoRow>): CicloPedidoRow => ({
  id: "o1", numero_onda: 812, status: "CONCLUIDA", prioridade: "NORMAL", pedidos: "PV-1001", notas: "000123",
  cliente: "AUDAX CAMINHOES LTDA", parceiro_id: "p1", box_id: null,
  t0_criacao: "2026-12-02T11:10:00Z", t1_liberado: null, t2_inicio_sep: null, t3_fim_sep: null,
  t4_inicio_conf: null, t4_fim_conf: null, t5_expedicao: "2026-12-03T17:10:00Z",
  tempo_total_min: 1800, tempo_fila_min: 60, tempo_picking_min: 300, tempo_conferencia_min: 200,
  tempo_pos_conf_min: 100, tempo_ocioso_min: 900, pior_etapa: "Picking",
  status_sla: "FORA", sla_horas: 24, perc_sla: 125,
  ...over,
});

const linhas = [
  linha({}),
  linha({
    id: "o2", numero_onda: 815, pedidos: "—", notas: "—", cliente: "MANN FILTROS", t5_expedicao: null,
    tempo_total_min: null, tempo_picking_min: 45, tempo_conferencia_min: null, pior_etapa: "—",
    status_sla: "EM_ANDAMENTO", perc_sla: null,
  }),
];

const gerar = () => fireEvent.click(screen.getByRole("button", { name: /gerar relatório/i }));
const definirLargura = (w: number) =>
  Object.defineProperty(window, "innerWidth", { configurable: true, writable: true, value: w });
const larguraOriginal = window.innerWidth;

describe("Ciclo de Pedido · celular", () => {
  beforeEach(() => {
    fetchReport.mockReset();
    definirLargura(375);
  });
  afterEach(() => definirLargura(larguraOriginal));

  it("mostra um cartão por onda, sem tabela, e recolhe os filtros", async () => {
    fetchReport.mockResolvedValueOnce({ rows: linhas, kpis });
    const { container } = render(<CicloPedidoReportPage />);
    gerar();

    const c1 = await screen.findByRole("article", { name: "Onda 812, Fora SLA" });
    expect(container.querySelector("table")).toBeNull();
    expect(screen.getByText("Mostrar")).toBeInTheDocument();

    expect(within(c1).getByText("#812")).toHaveClass("font-mono");
    expect(within(c1).getByText("AUDAX CAMINHOES LTDA")).toBeInTheDocument();
    expect(within(c1).getByText("30h")).toHaveClass("text-danger"); // total acima do SLA de 24h
    expect(within(c1).getByText("5h")).toHaveClass("text-danger"); // picking acima de 4h
    expect(within(c1).getByText("3h 20min")).toHaveClass("text-danger"); // conferência acima de 3h
    expect(within(c1).getByText("PV-1001")).toHaveClass("font-mono");
    expect(within(c1).getByText("000123")).toHaveClass("font-mono");
    expect(within(c1).getByText(/Gargalo Picking/)).toBeInTheDocument();
    expect(within(c1).getByText("125% do SLA")).toHaveClass("text-danger");

    const c2 = screen.getByRole("article", { name: "Onda 815, Em andamento" });
    expect(within(c2).queryByText(/^Pedido/)).toBeNull();
    expect(within(c2).queryByText(/Gargalo/)).toBeNull();
    expect(within(c2).queryByText(/do SLA/)).toBeNull();
    expect(within(c2).getByText("45 min")).toBeInTheDocument();
  });
});

describe("Ciclo de Pedido · desktop", () => {
  beforeEach(() => {
    fetchReport.mockReset();
    definirLargura(1280);
  });
  afterEach(() => definirLargura(larguraOriginal));

  it("continua com a tabela, status e gargalo no selo padrão, e recolhe os filtros", async () => {
    fetchReport.mockResolvedValueOnce({ rows: linhas, kpis });
    const { container } = render(<CicloPedidoReportPage />);
    gerar();
    await waitFor(() => expect(container.querySelector("table")).not.toBeNull());
    expect(screen.queryAllByRole("article")).toHaveLength(0);
    expect(screen.getByText("Mostrar")).toBeInTheDocument();
    const tabela = within(container.querySelector("table")!);
    expect(tabela.getByText("Fora SLA")).toBeInTheDocument();
    // gargalo da linha (no corpo; "Picking" também é cabeçalho de coluna) é selo neutro, sem amarelo
    const gargalo = within(container.querySelector("tbody")!).getByText("Picking");
    expect(gargalo.closest("[class*='text-warning']")).toBeNull();
  });

  it("com SLA inválido, não consulta e mantém os filtros abertos", () => {
    render(<CicloPedidoReportPage />);
    const sla = screen.getAllByRole("spinbutton").find((el) => (el as HTMLInputElement).value === "24")!;
    fireEvent.change(sla, { target: { value: "0" } });
    gerar();
    expect(fetchReport).not.toHaveBeenCalled();
    expect(screen.getByText("Ocultar")).toBeInTheDocument();
  });
});
