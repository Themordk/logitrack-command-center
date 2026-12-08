import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { TooltipProvider } from "@/components/ui/tooltip";

const rpc = vi.fn();

// 25 pedidos pendentes: 20 na página 1, 5 na página 2
const DOCS = Array.from({ length: 25 }, (_, i) => ({
  id: `d${i}`, numero_pedido: 5000 + i, data_emissao: "2026-12-03", parceiro_id: "p", tipo_pedido_id: "ts1",
  valor_pedido: 100 * (i + 1), excluido_em: null, excluido_por: null,
  parceiro: { razaosocial: i === 2 ? "DISTRIBUIDORA NORDESTE DE PECAS E ACESSORIOS AUTOMOTIVOS LTDA" : `CLIENTE ${i}` },
  itens: [{ count: 2 }],
}));

// Cadeia supabase.from(...): só a lista de documentos respeita .range(); o resto devolve a tabela
function consulta(tabela: string) {
  const q: Record<string, unknown> & { _ini?: number; _fim?: number } = {};
  for (const m of ["select", "eq", "order", "or", "ilike", "gte", "lte", "in", "limit"]) q[m] = () => q;
  q.range = (a: number, b: number) => { q._ini = a; q._fim = b; return q; };
  const dados: Record<string, unknown[]> = {
    box: [{ id: "b1", descricao: "Doca 01", armazem_id: null }],
    armazem: [{ id: "a1", descricao: "CD Fortaleza" }],
    tipo_saida: [{ id: "ts1", descricao: "Venda balcão" }],
    rotas: [{ id: "r1", descricao: "Rota Centro" }],
    veiculos: [{ id: "v1", descricao: "Truck 01" }],
    motivo_ocorrencia: [{ id: "m1", descricao: "Nota duplicada" }],
  };
  q.then = (ok: (v: unknown) => unknown) => {
    if (tabela === "documento_saida") {
      const fatia = q._ini != null ? DOCS.slice(q._ini, (q._fim ?? 0) + 1) : DOCS;
      return Promise.resolve(ok({ data: fatia, error: null, count: DOCS.length }));
    }
    return Promise.resolve(ok({ data: dados[tabela] ?? [], error: null }));
  };
  return q;
}

vi.mock("@/integrations/supabase/client", () => ({
  supabase: { from: (t: string) => consulta(t), rpc: (...a: unknown[]) => rpc(...a) },
}));
vi.mock("@/contexts/TenantContext", () => ({
  useTenant: () => ({ tenantId: "t1", empresaId: "e1", armazemId: null, usuarioId: "u1", empresaVersion: 1 }),
}));
vi.mock("@/contexts/PermissionsContext", () => ({ usePermissions: () => ({ can: () => true, canAny: () => true }) }));
vi.mock("sonner", () => ({ toast: { success: vi.fn(), error: vi.fn() } }));
vi.mock("@/components/erp/useImportacaoFluxo", () => ({
  useDisponibilidadeImportacao: () => ({ linha: { habilitado: true, tela: "NF de entrada" }, isLoading: false, isError: false }),
}));
vi.mock("@/components/erp/ImportarPedidoSaidaModal", () => ({ ImportarPedidoSaidaModal: () => null }));
vi.mock("@/hooks/useCrud", () => ({
  fetchOptions: async (t: string) => ({ box: [{ value: "b1", label: "Doca 01" }], rotas: [{ value: "r1", label: "Rota Centro" }], veiculos: [{ value: "v1", label: "Truck 01" }] } as Record<string, unknown>)[t] ?? [],
}));

import { SaidasPage } from "@/pages/SaidasPage";

const definirLargura = (w: number) =>
  Object.defineProperty(window, "innerWidth", { configurable: true, writable: true, value: w });
const larguraOriginal = window.innerWidth;

function renderizar() {
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return render(
    <QueryClientProvider client={qc}>
      <TooltipProvider><SaidasPage /></TooltipProvider>
    </QueryClientProvider>,
  );
}

beforeEach(() => {
  rpc.mockReset().mockResolvedValue({ data: { sucesso: true, mensagem: "Onda 88 gerada." }, error: null });
});
afterEach(() => definirLargura(larguraOriginal));

describe("Gerar saídas · celular", () => {
  beforeEach(() => definirLargura(375));

  it("lista em cartões, sem tabela e sem os botões do topo; filtros ficam recolhidos", async () => {
    const { container } = renderizar();
    expect(await screen.findByRole("article", { name: /Pedido 5000,/ })).toBeInTheDocument();
    expect(container.querySelector("table")).toBeNull();
    expect(screen.queryByRole("button", { name: /Gerar onda/ })).toBeNull();
    expect(screen.queryByLabelText("Nº do pedido")).toBeNull();

    fireEvent.click(screen.getByRole("button", { name: "Filtros" }));
    expect(screen.getByLabelText("Nº do pedido")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Mais ações" })).toBeInTheDocument();
  });

  it("tocar nos cartões marca; a barra presa à base gera a onda com os pedidos de todas as páginas", async () => {
    renderizar();
    fireEvent.click(await screen.findByRole("article", { name: /Pedido 5000,/ }));
    fireEvent.click(screen.getByRole("article", { name: /Pedido 5001,/ }));

    const barra = screen.getByRole("region", { name: "Ações dos documentos selecionados" });
    expect(within(barra).getByText("2 selecionados")).toBeInTheDocument();

    // Página 2: a seleção continua e soma
    fireEvent.click(screen.getByRole("button", { name: "Próxima página" }));
    fireEvent.click(await screen.findByRole("article", { name: /Pedido 5020,/ }));
    expect(within(barra).getByText("3 selecionados")).toBeInTheDocument();

    fireEvent.click(within(barra).getByRole("button", { name: /Gerar onda/ }));
    const dialogo = await screen.findByRole("dialog");
    fireEvent.change(await within(dialogo).findByLabelText("Rota"), { target: { value: "r1" } });
    expect(within(dialogo).queryByLabelText("Observação")).toBeNull(); // a RPC não grava observação
    fireEvent.click(within(dialogo).getByRole("button", { name: "Gerar onda" }));

    await waitFor(() => expect(rpc).toHaveBeenCalledWith("gerar_onda_separacao", expect.objectContaining({
      p_documentos: ["d0", "d1", "d20"], p_rota_id: "r1", p_box_id: null,
    })));
    await waitFor(() => expect(screen.queryByRole("region", { name: "Ações dos documentos selecionados" })).toBeNull());
  });

  it("\"Ver\" lista os selecionados e permite tirar um da seleção", async () => {
    renderizar();
    fireEvent.click(await screen.findByRole("article", { name: /Pedido 5000,/ }));
    fireEvent.click(screen.getByRole("article", { name: /Pedido 5002,/ }));
    const barra = screen.getByRole("region", { name: "Ações dos documentos selecionados" });
    fireEvent.click(within(barra).getByRole("button", { name: "Ver" }));

    const dialogo = await screen.findByRole("dialog");
    expect(within(dialogo).getByText("Pedido 5002")).toBeInTheDocument();
    fireEvent.click(within(dialogo).getByRole("button", { name: "Tirar Pedido 5002 da seleção" }));
    expect(within(barra).getByText("1 selecionado")).toBeInTheDocument();
  });

  it("o diálogo de excluir não estoura a largura com nome de parceiro longo", async () => {
    renderizar();
    fireEvent.click(await screen.findByRole("article", { name: /Pedido 5002,/ }));
    const barra = screen.getByRole("region", { name: "Ações dos documentos selecionados" });
    fireEvent.click(within(barra).getByRole("button", { name: /Excluir/ }));
    const dialogo = await screen.findByRole("dialog");
    const nome = await within(dialogo).findByText("DISTRIBUIDORA NORDESTE DE PECAS E ACESSORIOS AUTOMOTIVOS LTDA");
    expect(nome).toHaveClass("truncate", "min-w-0");
    expect(within(dialogo).getByRole("button", { name: "Excluir documento" })).toBeDisabled(); // falta o motivo
  });
});

describe("Gerar saídas · desktop", () => {
  beforeEach(() => definirLargura(1280));

  it("mantém a tabela; marcar a página seleciona os 20 e habilita os botões do topo", async () => {
    renderizar();
    const tabela = await screen.findByRole("table");
    expect(screen.queryByRole("article")).toBeNull();
    expect(screen.getByRole("button", { name: "Gerar onda (0)" })).toBeDisabled();

    fireEvent.click(within(tabela).getByRole("checkbox", { name: "Selecionar todos desta página" }));
    expect(screen.getByRole("button", { name: "Gerar onda (20)" })).toBeEnabled();
    expect(screen.getByRole("button", { name: "Excluir (20)" })).toBeEnabled();
    expect(screen.queryByRole("region", { name: "Ações dos documentos selecionados" })).toBeNull();
  });
});
