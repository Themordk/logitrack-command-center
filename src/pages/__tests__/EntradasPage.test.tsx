import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { TooltipProvider } from "@/components/ui/tooltip";

const rpc = vi.fn();

// 25 documentos pendentes: 20 na página 1, 5 na página 2
const DOCS = Array.from({ length: 25 }, (_, i) => ({
  id: `d${i}`, numero_nota: String(1000 + i), data_emissao: "2026-12-03", parceiro_id: "p", tipo_entrada_id: "te1",
  valor_total_nota: 100 * (i + 1), qtd_volume: i % 4 === 0 ? null : 3, excluido_em: null, excluido_por: null,
  parceiro: { razaosocial: i === 2 ? "DISTRIBUIDORA NORDESTE DE PECAS E ACESSORIOS AUTOMOTIVOS LTDA" : `PARCEIRO ${i}` },
  tipo_entrada: { descricao: "Compra para revenda" }, itens: [{ count: 2 }],
}));

// Cadeia supabase.from(...): só a lista de documentos respeita .range(); o resto devolve a tabela
function consulta(tabela: string) {
  const q: Record<string, unknown> & { _ini?: number; _fim?: number } = {};
  for (const m of ["select", "eq", "order", "or", "ilike", "gte", "lte", "in", "limit"]) q[m] = () => q;
  q.range = (a: number, b: number) => { q._ini = a; q._fim = b; return q; };
  const dados: Record<string, unknown[]> = {
    box: [{ id: "b1", descricao: "Doca 01", armazem_id: null }],
    armazem: [{ id: "a1", descricao: "CD Fortaleza" }],
    tipo_entrada: [{ id: "te1", descricao: "Compra para revenda" }],
    motivo_ocorrencia: [{ id: "m1", descricao: "Nota duplicada" }],
  };
  q.then = (ok: (v: unknown) => unknown) => {
    if (tabela === "documento_entrada") {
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
vi.mock("@/components/erp/ImportarNfeChaveModal", () => ({ ImportarNfeChaveModal: () => null }));

import { EntradasPage } from "@/pages/EntradasPage";

const definirLargura = (w: number) =>
  Object.defineProperty(window, "innerWidth", { configurable: true, writable: true, value: w });
const larguraOriginal = window.innerWidth;

function renderizar() {
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return render(
    <QueryClientProvider client={qc}>
      <TooltipProvider><EntradasPage /></TooltipProvider>
    </QueryClientProvider>,
  );
}

beforeEach(() => {
  rpc.mockReset().mockResolvedValue({ data: { sucesso: true, mensagem: "Movimento 154 gerado." }, error: null });
});
afterEach(() => definirLargura(larguraOriginal));

describe("Gerar entradas · celular", () => {
  beforeEach(() => definirLargura(375));

  it("lista em cartões, sem tabela e sem os botões do topo; filtros ficam recolhidos", async () => {
    const { container } = renderizar();
    expect(await screen.findByRole("article", { name: /NF 1000,/ })).toBeInTheDocument();
    expect(container.querySelector("table")).toBeNull();
    expect(screen.queryByRole("button", { name: /Gerar movimento/ })).toBeNull();
    expect(screen.queryByLabelText("Nº do documento")).toBeNull();

    fireEvent.click(screen.getByRole("button", { name: "Filtros" }));
    expect(screen.getByLabelText("Nº do documento")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Mais ações" })).toBeInTheDocument();
  });

  it("tocar nos cartões marca; a barra presa à base gera o movimento com os documentos de todas as páginas", async () => {
    renderizar();
    fireEvent.click(await screen.findByRole("article", { name: /NF 1000,/ }));
    fireEvent.click(screen.getByRole("article", { name: /NF 1001,/ }));

    const barra = screen.getByRole("region", { name: "Ações dos documentos selecionados" });
    expect(within(barra).getByText("2 selecionados")).toBeInTheDocument();

    // Página 2: a seleção continua e soma
    fireEvent.click(screen.getByRole("button", { name: "Próxima página" }));
    fireEvent.click(await screen.findByRole("article", { name: /NF 1020,/ }));
    expect(within(barra).getByText("3 selecionados")).toBeInTheDocument();

    fireEvent.click(within(barra).getByRole("button", { name: /Gerar movimento/ }));
    const dialogo = await screen.findByRole("dialog");
    fireEvent.change(within(dialogo).getByLabelText("Box *"), { target: { value: "b1" } });
    fireEvent.click(within(dialogo).getByRole("button", { name: "Gerar movimento" }));

    await waitFor(() => expect(rpc).toHaveBeenCalledWith("gerar_movimento_entrada", expect.objectContaining({
      p_documento_entrada_ids: ["d0", "d1", "d20"], p_box_id: "b1",
    })));
    await waitFor(() => expect(screen.queryByRole("region", { name: "Ações dos documentos selecionados" })).toBeNull());
  });

  it("\"Ver\" lista os selecionados e permite tirar um da seleção", async () => {
    renderizar();
    fireEvent.click(await screen.findByRole("article", { name: /NF 1000,/ }));
    fireEvent.click(screen.getByRole("article", { name: /NF 1002,/ }));
    const barra = screen.getByRole("region", { name: "Ações dos documentos selecionados" });
    fireEvent.click(within(barra).getByRole("button", { name: "Ver" }));

    const dialogo = await screen.findByRole("dialog");
    expect(within(dialogo).getByText("NF 1002")).toBeInTheDocument();
    fireEvent.click(within(dialogo).getByRole("button", { name: "Tirar NF 1002 da seleção" }));
    expect(within(barra).getByText("1 selecionado")).toBeInTheDocument();
  });

  it("o diálogo de excluir não estoura a largura com nome de parceiro longo", async () => {
    renderizar();
    fireEvent.click(await screen.findByRole("article", { name: /NF 1002,/ }));
    const barra = screen.getByRole("region", { name: "Ações dos documentos selecionados" });
    fireEvent.click(within(barra).getByRole("button", { name: /Excluir/ }));
    const dialogo = await screen.findByRole("dialog");
    const nome = await within(dialogo).findByText("DISTRIBUIDORA NORDESTE DE PECAS E ACESSORIOS AUTOMOTIVOS LTDA");
    expect(nome).toHaveClass("truncate", "min-w-0");
    expect(within(dialogo).getByRole("button", { name: "Excluir documento" })).toBeDisabled(); // falta o motivo
  });
});

describe("Gerar entradas · desktop", () => {
  beforeEach(() => definirLargura(1280));

  it("mantém a tabela; marcar a página seleciona os 20 e habilita os botões do topo", async () => {
    renderizar();
    const tabela = await screen.findByRole("table");
    expect(screen.queryByRole("article")).toBeNull();
    expect(screen.getByRole("button", { name: "Gerar movimento (0)" })).toBeDisabled();

    fireEvent.click(within(tabela).getByRole("checkbox", { name: "Selecionar todos desta página" }));
    expect(screen.getByRole("button", { name: "Gerar movimento (20)" })).toBeEnabled();
    expect(screen.getByRole("button", { name: "Excluir (20)" })).toBeEnabled();
    expect(screen.queryByRole("region", { name: "Ações dos documentos selecionados" })).toBeNull();
  });
});
