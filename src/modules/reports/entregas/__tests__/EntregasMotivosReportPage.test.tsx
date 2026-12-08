import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import type { EntregasMotivosRelatorio } from "../entregas.service";

const fetchMotivos = vi.fn();

vi.mock("@/integrations/supabase/client", () => ({
  supabase: { rpc: () => Promise.resolve({ data: [], error: null }) },
}));
vi.mock("@/contexts/TenantContext", () => ({
  useTenant: () => ({ tenantId: "t1", empresaId: "e1", armazemId: null, empresaVersion: 1, usuarioNome: "QA" }),
}));
vi.mock("sonner", () => ({ toast: { error: vi.fn(), success: vi.fn() } }));
vi.mock("../entregas.service", async (orig) => ({
  ...(await orig<typeof import("../entregas.service")>()),
  fetchEntregasMotivos: (...a: unknown[]) => fetchMotivos(...a),
  fetchOpcoesFiltroEntregas: () => Promise.resolve({ entregadores: [], veiculos: [], motivos: [] }),
}));

import { EntregasMotivosReportPage } from "../EntregasMotivosReportPage";

const rel: EntregasMotivosRelatorio = {
  resumo: {
    tentativas: 40, entregues: 30, nao_entregues: 10, pedidos: 35, pedidos_entregues: 30, entregues_primeira: 27,
    com_ressalva: 2, fora_de_ordem: 1, entregadores: 2, clientes: 20, nao_visitadas: 3,
  },
  motivos: [
    { tipo: "FALHA", motivo_id: "m1", motivo: "Cliente ausente", impede_entrega: true, quantidade: 7, pct: 70, pedidos: 7, clientes: 6, entregadores: 2 },
    { tipo: "FALHA", motivo_id: "m2", motivo: "Endereço não localizado", impede_entrega: true, quantidade: 3, pct: 30, pedidos: 3, clientes: 3, entregadores: 1 },
    { tipo: "RESSALVA", motivo_id: "m3", motivo: "Caixa amassada", impede_entrega: false, quantidade: 2, pct: null, pedidos: 2, clientes: 2, entregadores: 1 },
  ],
  por_entregador: [
    { id: "u1", nome: "Carlos Lima", tentativas: 25, entregues: 20, nao_entregues: 5, entregues_primeira: 18, com_ressalva: 1, principal_motivo: "Cliente ausente" },
    { id: "u2", nome: "Ana Souza", tentativas: 15, entregues: 15, nao_entregues: 0, entregues_primeira: 9, com_ressalva: 0, principal_motivo: null },
  ],
  por_cliente: [
    { id: "p1", nome: "MERCADINHO BOA VISTA LTDA", tentativas: 4, entregues: 2, nao_entregues: 2, pedidos: 3, principal_motivo: "Cliente ausente" },
  ],
  por_dia: [{ dia: "2026-12-03", tentativas: 20, entregues: 15, nao_entregues: 5 }],
};

const gerar = () => fireEvent.click(screen.getByRole("button", { name: /gerar relatório/i }));
const definirLargura = (w: number) =>
  Object.defineProperty(window, "innerWidth", { configurable: true, writable: true, value: w });
const larguraOriginal = window.innerWidth;

describe("Entregas por Motivo · celular", () => {
  beforeEach(() => {
    fetchMotivos.mockReset();
    definirLargura(375);
  });
  afterEach(() => definirLargura(larguraOriginal));

  it("mostra cada visão em cartões, sem tabela, e recolhe os filtros", async () => {
    fetchMotivos.mockResolvedValueOnce(rel);
    const { container } = render(<EntregasMotivosReportPage />);
    gerar();

    // Por motivo: falhas e ressalvas em cartões
    const falha = await screen.findByRole("article", { name: "Cliente ausente, 7 ocorrências" });
    expect(container.querySelector("table")).toBeNull();
    expect(screen.getByText("Mostrar")).toBeInTheDocument();
    expect(within(falha).getByText("70% das falhas")).toBeInTheDocument();
    expect(falha.querySelector(".bg-danger")).not.toBeNull();
    const ressalva = screen.getByRole("article", { name: "Caixa amassada, 2 ocorrências" });
    expect(ressalva.querySelector(".bg-warning")).not.toBeNull();
    expect(within(ressalva).queryByText(/das falhas/)).toBeNull();

    // Por entregador
    fireEvent.click(screen.getByRole("tab", { name: "Por entregador" }));
    const carlos = screen.getByRole("article", { name: "Carlos Lima, 80,0% de sucesso" });
    expect(within(carlos).getByText("5")).toHaveClass("text-danger");
    expect(within(carlos).getByText(/18 entregues na 1ª/)).toBeInTheDocument();
    expect(within(carlos).getByText(/Principal motivo: Cliente ausente/)).toBeInTheDocument();
    const ana = screen.getByRole("article", { name: "Ana Souza, 100,0% de sucesso" });
    expect(within(ana).getByText("0")).not.toHaveClass("text-danger");

    // Por cliente
    fireEvent.click(screen.getByRole("tab", { name: "Por cliente" }));
    const cliente = screen.getByRole("article", { name: "MERCADINHO BOA VISTA LTDA, 50,0% de sucesso" });
    expect(within(cliente).getByText(/3 pedidos/)).toBeInTheDocument();

    // Por dia
    fireEvent.click(screen.getByRole("tab", { name: "Por dia" }));
    expect(screen.getByRole("article", { name: "03/12/2026, 75,0% de sucesso" })).toBeInTheDocument();
  });
});

describe("Entregas por Motivo · desktop", () => {
  beforeEach(() => {
    fetchMotivos.mockReset();
    definirLargura(1280);
  });
  afterEach(() => definirLargura(larguraOriginal));

  it("continua com as tabelas e recolhe os filtros depois de gerar", async () => {
    fetchMotivos.mockResolvedValueOnce(rel);
    const { container } = render(<EntregasMotivosReportPage />);
    gerar();
    await waitFor(() => expect(container.querySelectorAll("table")).toHaveLength(2));
    expect(screen.queryAllByRole("article")).toHaveLength(0);
    expect(screen.getByText("Mostrar")).toBeInTheDocument();
  });

  it("com erro na consulta, mantém os filtros abertos", async () => {
    fetchMotivos.mockRejectedValueOnce(new Error("falhou"));
    render(<EntregasMotivosReportPage />);
    gerar();
    await waitFor(() => expect(fetchMotivos).toHaveBeenCalled());
    expect(screen.getByText("Ocultar")).toBeInTheDocument();
  });
});
