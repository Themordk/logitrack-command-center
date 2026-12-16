import { describe, it, expect, vi, beforeEach } from "vitest";
import { render, screen, fireEvent, waitFor, within } from "@testing-library/react";
import type { ConsultaHUColetor } from "@/lib/huService";

const mocks = vi.hoisted(() => ({
  online: true,
  cache: { data: null as unknown, loading: false, isFromCache: false, error: null as string | null, refetch: vi.fn(async () => {}) },
  verificarLocalLido: vi.fn(),
  showSuccess: vi.fn(),
  showWarning: vi.fn(),
}));

vi.mock("@/integrations/supabase/client", () => ({ supabase: { rpc: vi.fn(), from: vi.fn() } }));
vi.mock("@/hooks/useOfflineCache", () => ({ useOfflineCache: () => mocks.cache }));
vi.mock("@/contexts/OfflineContext", () => ({ useOffline: () => ({ isOnline: mocks.online }) }));
vi.mock("@/hooks/useFeedback", () => ({ useFeedback: () => ({ success: vi.fn(), error: vi.fn() }) }));
vi.mock("@/components/coletor/ColetorLayout", () => ({ ColetorLayout: ({ children }: { children: React.ReactNode }) => <main>{children}</main> }));
vi.mock("@/hooks/useResultDialog", () => ({
  useResultDialog: () => ({ showWarning: mocks.showWarning, showError: vi.fn(), showSuccess: mocks.showSuccess, dialogProps: {} }),
}));
vi.mock("@/components/feedback/ResultDialog", () => ({ ResultDialog: () => null }));
vi.mock("@/lib/huService", async (orig) => ({
  ...(await orig<typeof import("@/lib/huService")>()),
  huService: { consultaColetor: vi.fn(), verificarLocalLido: mocks.verificarLocalLido },
}));

import { ConsultaHUPage } from "@/pages/coletor/ConsultaHUPage";

const huBase = {
  id: "h1", codigo_hu: "HU-000000116", tipo_hu: "PALLET", tamanho: "G", status: "DESCARTADA", numero_movimento: 333, nfs: "8000016",
  estoque_enderecos: 0, estoque_total: 0, qtd_skus: 1, qtd_total: 18,
} as unknown as ConsultaHUColetor["hu"];

const encerrada: ConsultaHUColetor = {
  hu: huBase,
  itens: [
    { sku: "5050328", descricao: "INT FR MB 3RHO 394", quantidade: 9, lote: null, validade: null },
    { sku: "5050328", descricao: "INT FR MB 3RHO 394", quantidade: 9, lote: null, validade: null },
  ],
  estoque: [],
  ultima_verificacao: null,
  situacao: {
    encerrada: true, tipo: "ESVAZIADA_NO_PICKING", endereco_atual: null, desde: null, ultimo_endereco: "R05-P01-N01-A01",
    encerrada_em: "2026-12-15T10:36:01Z", encerrada_por: "Izaias Feitosa", local_encerramento: "R01-P02-N03-A04", motivo: null,
  },
  conteudo: { origem: "ITENS", linhas: [{ sku: "5050328", descricao: "INT FR MB 3RHO 394", lote: null, validade: null, quantidade: 18, fator_caixa: 8 }] },
  eventos: [
    { evento: "ESVAZIADA_NO_PICKING", em: "2026-12-15T10:36:01Z", usuario: "Izaias Feitosa", endereco: "R01-P02-N03-A04", quantidade: 18, confere: null },
    { evento: "ARMAZENADA", em: "2026-12-11T14:51:42Z", usuario: "Izaias Feitosa", endereco: "R05-P01-N01-A01", quantidade: null, confere: null },
  ],
  acoes: { verificar_local: false, verificar_local_motivo: "A HU foi encerrada e não existe mais no armazém." },
};

const armazenada: ConsultaHUColetor = {
  ...encerrada,
  hu: { ...huBase, codigo_hu: "HU-000000119", status: "ARMAZENADA", estoque_enderecos: 1, estoque_total: 36 } as ConsultaHUColetor["hu"],
  situacao: {
    encerrada: false, tipo: null, endereco_atual: "R78-P04-N05-A101", desde: "2026-12-14T21:03:38Z", ultimo_endereco: null,
    encerrada_em: null, encerrada_por: null, local_encerramento: null, motivo: null,
  },
  conteudo: { origem: "ESTOQUE", linhas: [{ sku: "9012198", descricao: "EIXO FORJADO", lote: null, validade: null, quantidade: 36, fator_caixa: 1 }] },
  acoes: { verificar_local: true, verificar_local_motivo: null },
};

function consultar(d: ConsultaHUColetor, extra: Partial<typeof mocks.cache> = {}) {
  mocks.cache = { ...mocks.cache, data: d, error: null, isFromCache: false, ...extra };
  render(<ConsultaHUPage onNavigate={vi.fn()} />);
}

describe("Consulta de HU no coletor", () => {
  beforeEach(() => {
    mocks.online = true;
    mocks.cache = { data: null, loading: false, isFromCache: false, error: null, refetch: vi.fn(async () => {}) };
    mocks.verificarLocalLido.mockReset();
    mocks.showSuccess.mockReset();
    mocks.showWarning.mockReset();
  });

  it("HU esvaziada no picking aparece como Encerrada, com o picking, o último endereço e sem verificar local", () => {
    consultar(encerrada);
    expect(screen.getByText("Encerrada")).toBeInTheDocument();
    expect(screen.queryByText("Descartada")).toBeNull();
    const situacao = screen.getByRole("region", { name: "Situação da HU" });
    expect(within(situacao).getByText(/Esvaziada no picking/)).toHaveTextContent("Esvaziada no picking R01-P02-N03-A04");
    expect(screen.getByText(/Último endereço da HU/)).toHaveTextContent("R05-P01-N01-A01");
    expect(screen.queryByText("Está em")).toBeNull();
    expect(screen.queryByRole("button", { name: "Verificar local" })).toBeNull();
  });

  it("conteúdo vem agrupado e em caixas: uma linha de 18 un. = 2 cx + 2 un.", () => {
    consultar(encerrada);
    expect(screen.getByText("Conteúdo ao encerrar")).toBeInTheDocument();
    expect(screen.getAllByText("INT FR MB 3RHO 394")).toHaveLength(1);
    expect(screen.getByText("2 cx + 2 un.")).toBeInTheDocument();
    expect(screen.getByText("18 un. no total")).toBeInTheDocument();
  });

  it("histórico mostra o caminho da HU", () => {
    consultar(encerrada);
    expect(screen.getByText("Armazenada em R05-P01-N01-A01")).toBeInTheDocument();
    expect(screen.getByText("Esvaziada no picking R01-P02-N03-A04", { selector: "li p" })).toBeInTheDocument();
  });

  it("HU armazenada mostra onde está e verifica o local pelo endereço lido", async () => {
    mocks.verificarLocalLido.mockResolvedValue({ sucesso: true, confere: true, mensagem: "HU HU-000000119 confere em R78-P04-N05-A101." });
    consultar(armazenada);
    expect(screen.getByText("Armazenada")).toBeInTheDocument();
    expect(screen.getByText("Está em")).toBeInTheDocument();
    expect(screen.getByText("R78-P04-N05-A101")).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Verificar local" }));
    const campos = screen.getAllByRole("textbox");
    const campo = campos[campos.length - 1];
    fireEvent.change(campo, { target: { value: "r78-p04-n05-a101" } });
    fireEvent.keyDown(campo, { key: "Enter" });
    await waitFor(() => expect(mocks.verificarLocalLido).toHaveBeenCalledWith("h1", "r78-p04-n05-a101"));
    await waitFor(() => expect(mocks.showSuccess).toHaveBeenCalled());
  });

  it("sem conexão: dados guardados com a hora e verificar local desativado com o motivo", () => {
    mocks.online = false;
    consultar({ ...armazenada, consultado_em: "2026-12-16T17:05:00Z" }, { isFromCache: true });
    expect(screen.getByText(/Sem conexão\. Dados guardados no aparelho em/)).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Verificar local" })).toBeDisabled();
    expect(screen.getByText("Verificar o local precisa de conexão.")).toBeInTheDocument();
  });

  it("HU não encontrada pede para conferir a etiqueta", () => {
    mocks.cache = { ...mocks.cache, data: null, error: "HU não encontrada: HU-9" };
    render(<ConsultaHUPage onNavigate={vi.fn()} />);
    expect(screen.getByText("HU não encontrada")).toBeInTheDocument();
    expect(screen.getByText(/Confira o código da etiqueta/)).toBeInTheDocument();
  });
});
