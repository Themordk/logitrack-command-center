import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { resumoTentativasVazio, type EntregaTentativaRow } from "../entregas.service";

const fetchPage = vi.fn();

vi.mock("@/integrations/supabase/client", () => ({
  supabase: { rpc: () => Promise.resolve({ data: [], error: null }) },
}));
vi.mock("@/contexts/TenantContext", () => ({
  useTenant: () => ({ tenantId: "t1", empresaId: "e1", armazemId: null, empresaVersion: 1, usuarioNome: "QA" }),
}));
vi.mock("sonner", () => ({ toast: { error: vi.fn(), success: vi.fn() } }));
vi.mock("../entregas.service", async (orig) => ({
  ...(await orig<typeof import("../entregas.service")>()),
  fetchEntregasTentativasPage: (...a: unknown[]) => fetchPage(...a),
  fetchOpcoesFiltroEntregas: () => Promise.resolve({ entregadores: [], veiculos: [], motivos: [] }),
}));

import { EntregasReportPage } from "../EntregasReportPage";

const resumo = (total: number) => ({ ...resumoTentativasVazio(), total, tentativas: 2, entregues: 1, nao_entregues: 1, pedidos: 2 });

const linha = (over: Partial<EntregaTentativaRow>): EntregaTentativaRow => ({
  linha_id: "l1", tipo_linha: "TENTATIVA", data_evento: "2026-12-03T13:05:00Z", resultado: "NAO_ENTREGUE",
  numero_tentativa: 2, carga_id: "c1", numero_carga: "45", entrega_id: "e1", numero_saida: 1, status_saida: "CONCLUIDA",
  atribuida_em: null, aceita_em: null, sequencia_parada: 3, documento_saida_id: "d1", numero_pedido: "PV-1001",
  numero_nf: "000123", parceiro_id: "p1", cliente: "MERCADINHO BOA VISTA LTDA", bairro: "Aldeota", cidade: "Fortaleza",
  entregador: "Carlos Lima", veiculo: "ABC1D23", motivo_id: "m1", motivo: "Cliente ausente", ocorrencia_numero: "77",
  ressalvas: null, recebedor_nome: null, tem_foto: false, fora_de_ordem: true, estornada: false, estornada_em: null,
  estornada_por: null, motivo_estorno: null, origem: null,
  ...over,
});

const linhas = [
  linha({}),
  linha({
    linha_id: "l2", resultado: "ENTREGUE", numero_pedido: "PV-1002", numero_tentativa: 1, motivo: null, motivo_id: null,
    fora_de_ordem: false, tem_foto: true, recebedor_nome: "Ana", estornada: true, estornada_por: "maria",
    estornada_em: "2026-12-03T15:00:00Z",
  }),
  linha({
    linha_id: "l3", tipo_linha: "SEM_TENTATIVA", resultado: "PENDENTE", numero_pedido: "PV-1003", numero_tentativa: null,
    motivo: null, motivo_id: null, fora_de_ordem: false, tem_foto: false,
  }),
];

const gerar = () => fireEvent.click(screen.getByRole("button", { name: /gerar relatório/i }));
const definirLargura = (w: number) =>
  Object.defineProperty(window, "innerWidth", { configurable: true, writable: true, value: w });
const larguraOriginal = window.innerWidth;

describe("Entregas · Saídas e Tentativas · celular", () => {
  beforeEach(() => {
    fetchPage.mockReset();
    definirLargura(375);
  });
  afterEach(() => definirLargura(larguraOriginal));

  it("mostra um cartão por linha, sem tabela, e recolhe os filtros", async () => {
    fetchPage.mockResolvedValueOnce({ rows: linhas, resumo: resumo(3) });
    const { container } = render(<EntregasReportPage />);
    gerar();

    const c1 = await screen.findByRole("article", { name: "Pedido PV-1001, Não entregue" });
    expect(container.querySelector("table")).toBeNull();
    expect(screen.getByText("Mostrar")).toBeInTheDocument();

    expect(within(c1).getByText("MERCADINHO BOA VISTA LTDA")).toBeInTheDocument();
    expect(within(c1).getByText("PV-1001")).toHaveClass("font-mono");
    expect(within(c1).getByText("2ª")).toBeInTheDocument();
    expect(within(c1).getByText("Cliente ausente")).toBeInTheDocument();
    expect(within(c1).getByText("Fora de ordem")).toHaveClass("text-warning");
    expect(within(c1).getByText("45")).toHaveClass("font-mono");
    expect(within(c1).getByText(/Sem foto/)).toBeInTheDocument();

    const c2 = screen.getByRole("article", { name: "Pedido PV-1002, Entregue (estornada)" });
    expect(within(c2).getByText(/Recebido por Ana/)).toBeInTheDocument();
    expect(within(c2).getByText(/Estornada por maria/)).toBeInTheDocument();

    const c3 = screen.getByRole("article", { name: "Pedido PV-1003, Pendente (em rota)" });
    expect(within(c3).queryByText(/Sem foto/)).toBeNull(); // parada sem tentativa não tem foto a cobrar
  });

  it("paginação com rótulos acessíveis busca a próxima página", async () => {
    fetchPage.mockResolvedValue({ rows: linhas, resumo: resumo(250) });
    render(<EntregasReportPage />);
    gerar();
    await screen.findAllByRole("article");
    expect(screen.getByRole("button", { name: "Página anterior" })).toBeDisabled();
    fireEvent.click(screen.getByRole("button", { name: "Próxima página" }));
    await waitFor(() => expect(fetchPage).toHaveBeenLastCalledWith(expect.anything(), 1));
  });
});

describe("Entregas · Saídas e Tentativas · desktop", () => {
  beforeEach(() => {
    fetchPage.mockReset();
    definirLargura(1280);
  });
  afterEach(() => definirLargura(larguraOriginal));

  it("continua com a tabela e recolhe os filtros depois de gerar", async () => {
    fetchPage.mockResolvedValueOnce({ rows: linhas, resumo: resumo(3) });
    const { container } = render(<EntregasReportPage />);
    gerar();
    await waitFor(() => expect(container.querySelector("table")).not.toBeNull());
    expect(screen.queryAllByRole("article")).toHaveLength(0);
    expect(screen.getByText("Mostrar")).toBeInTheDocument();
    expect(within(container.querySelector("tbody")!).getByText("Não entregue")).toBeInTheDocument();
  });

  it("com erro na consulta, mantém os filtros abertos", async () => {
    fetchPage.mockRejectedValueOnce(new Error("falhou"));
    render(<EntregasReportPage />);
    gerar();
    await waitFor(() => expect(fetchPage).toHaveBeenCalled());
    expect(screen.getByRole("button", { name: /Filtros\s*Ocultar/ })).toBeInTheDocument(); // o painel, não o "Ocultar" do switch
  });
});
