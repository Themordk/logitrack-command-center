import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { TooltipProvider } from "@/components/ui/tooltip";

const rpc = vi.fn();

const STATUS = ["GERADO", "EM_CONFERENCIA", "DIVERGENCIA"];
const LISTA = STATUS.map((status, i) => ({
  id: `m${i}`, numero_movimento: 150 + i, status, created_at: "2026-12-04T11:10:00Z",
  parceiro_nome: `PARCEIRO ${i}`, operador_nome: null, box_descricao: "Doca 02", tipo_entrada_descricao: "Compra",
  total_itens: 3, total_esperado: 60, total_conferido: [0, 30, 58][i], total_armazenado: 0, total_registros: 3,
  integracao_resumo: "nao_integra", integracao_docs_erro: 0,
}));

const ITENS = [
  { movimento_item_id: "i1", sku: "6101", descricao: "SENSOR DE NOX", qtd_esperada: 20, qtd_conferida: 18, qtd_armazenada: 0, qtd_ocorrencia: 0, status_item_movimento: "DIVERGENTE", sem_picking: false, sem_ean: false },
  { movimento_item_id: "i2", sku: "6102", descricao: "FILTRO DE AR", qtd_esperada: 20, qtd_conferida: 20, qtd_armazenada: 0, qtd_ocorrencia: 0, status_item_movimento: "CONFERIDO", sem_picking: true, sem_ean: false },
  { movimento_item_id: "i3", sku: "6103", descricao: "OLEO MOTOR", qtd_esperada: 20, qtd_conferida: 20, qtd_armazenada: 0, qtd_ocorrencia: 0, status_item_movimento: "CONFERIDO", sem_picking: false, sem_ean: false },
];

function responderRpc(fn: string, args: Record<string, unknown>) {
  if (fn === "listar_movimentos_entrada") {
    const st = args.p_status as string | null;
    return { data: st ? LISTA.filter((l) => l.status === st) : LISTA, error: null };
  }
  if (fn === "rpc_movimento_entrada_detalhe") {
    const mov = LISTA.find((l) => l.id === args.p_movimento_id)!;
    switch (args.p_secao) {
      case "itens":
        return { data: { cabecalho: { movimento_id: mov.id, numero_movimento: mov.numero_movimento, status: mov.status, armazem_id: null }, itens: ITENS, contagens: { conferencias: 0, armazenagens: 0, documentos: 1 } }, error: null };
      case "conferencia": return { data: { conferencia: [] }, error: null };
      case "armazenagem": return { data: { armazenagem: [] }, error: null };
      default: return { data: { informacoes: {}, documentos: [] }, error: null };
    }
  }
  if (fn === "gerar_tarefas_conferencia_entrada") return { data: { sucesso: true, mensagem: "Liberado." }, error: null };
  return { data: null, error: null };
}

function consulta() {
  const q: Record<string, unknown> = {};
  for (const m of ["select", "eq", "order", "in", "maybeSingle"]) q[m] = () => q;
  q.then = (ok: (v: unknown) => unknown) => Promise.resolve(ok({ data: [], error: null }));
  return q;
}

vi.mock("@/integrations/supabase/client", () => ({
  supabase: { from: () => consulta(), rpc: (fn: string, args: Record<string, unknown>) => { rpc(fn, args); return Promise.resolve(responderRpc(fn, args)); } },
}));
vi.mock("@/contexts/TenantContext", () => ({
  useTenant: () => ({ tenantId: "t1", empresaId: "e1", armazemId: null, usuarioId: "u1" }),
}));
vi.mock("@/contexts/PermissionsContext", () => ({ usePermissions: () => ({ can: () => true, canAny: () => true }) }));
vi.mock("sonner", () => ({ toast: { success: vi.fn(), error: vi.fn(), warning: vi.fn(), info: vi.fn() } }));
vi.mock("@/lib/operadoresAtribuidos", () => ({ fetchOperadoresAtribuidos: async () => new Map([["m1", ["Maria Souza"]]]) }));
vi.mock("@/hooks/useTenantHasErp", () => ({ useTenantHasErp: () => false }));
vi.mock("@/components/movimentos/DocumentosRemovidosBloco", () => ({ DocumentosRemovidosBloco: () => null }));

import { MovimentoEntradaPage } from "@/pages/MovimentoEntradaPage";

const definirLargura = (w: number) =>
  Object.defineProperty(window, "innerWidth", { configurable: true, writable: true, value: w });
const larguraOriginal = window.innerWidth;

function renderizar() {
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return render(
    <QueryClientProvider client={qc}>
      <TooltipProvider><MovimentoEntradaPage /></TooltipProvider>
    </QueryClientProvider>,
  );
}

beforeEach(() => rpc.mockReset());
afterEach(() => definirLargura(larguraOriginal));

describe("Movimento de entrada · celular", () => {
  beforeEach(() => definirLargura(375));

  it("lista em cartões com progresso; filtros recolhidos e status em chips", async () => {
    const { container } = renderizar();
    const cartao = await screen.findByRole("button", { name: /MOV-152, Divergência/ });
    expect(within(cartao).getByText("Conferido 58/60 · Armazenado 0/60")).toBeInTheDocument();
    expect(await screen.findByText(/Com: Maria Souza/)).toBeInTheDocument();
    expect(container.querySelector("table")).toBeNull();
    expect(screen.queryByLabelText("Nº do movimento")).toBeNull();

    // Sem parceiro digitado o parâmetro novo nem vai (o banco antigo continua atendendo)
    expect(rpc.mock.calls.find(([fn]) => fn === "listar_movimentos_entrada")![1]).not.toHaveProperty("p_parceiro_nome");
    fireEvent.click(screen.getByRole("button", { name: "Filtros" }));
    fireEvent.change(screen.getByLabelText("Parceiro"), { target: { value: "  pneus maxzez " } });
    await waitFor(() =>
      expect(rpc).toHaveBeenCalledWith("listar_movimentos_entrada", expect.objectContaining({ p_parceiro_nome: "pneus maxzez" })));
    expect(rpc.mock.calls.some(([, a]) => "p_parceiro_codigo_erp" in (a as object))).toBe(false);
    fireEvent.change(screen.getByLabelText("Parceiro"), { target: { value: "" } });

    fireEvent.click(screen.getByRole("button", { name: "Divergência" }));
    await waitFor(() =>
      expect(rpc).toHaveBeenCalledWith("listar_movimentos_entrada", expect.objectContaining({ p_status: "DIVERGENCIA" })));
    await waitFor(() => expect(screen.queryByRole("button", { name: /MOV-150/ })).toBeNull());
  });

  it("abre o detalhe em tela cheia com resumo, alertas, itens em cartões e a ação da etapa", async () => {
    renderizar();
    fireEvent.click(await screen.findByRole("button", { name: /MOV-152, Divergência/ }));
    const detalhe = await screen.findByRole("dialog", { name: "Detalhe do MOV-152" });
    expect(await within(detalhe).findByText("58")).toBeInTheDocument();
    expect(within(detalhe).getByText("60")).toBeInTheDocument();

    // O alerta leva aos divergentes
    fireEvent.click(within(detalhe).getByRole("button", { name: /1 item divergente/ }));
    expect(within(detalhe).getByRole("button", { name: /Divergentes/, pressed: true })).toBeInTheDocument();
    expect(within(detalhe).getByRole("button", { name: /SKU 6101, Divergente/ })).toBeInTheDocument();
    expect(within(detalhe).queryByRole("button", { name: /SKU 6103/ })).toBeNull();
    expect(within(detalhe).getByText("Faltam 2")).toBeInTheDocument();

    const barra = screen.getByRole("region", { name: "Ações do movimento" });
    expect(within(barra).getByRole("button", { name: "Liberar armazenagem" })).toBeInTheDocument();
  });

  it("movimento gerado libera a conferência pela barra", async () => {
    renderizar();
    fireEvent.click(await screen.findByRole("button", { name: /MOV-150, Gerado/ }));
    const barra = await screen.findByRole("region", { name: "Ações do movimento" });
    fireEvent.click(within(barra).getByRole("button", { name: "Liberar conferência" }));
    await waitFor(() =>
      expect(rpc).toHaveBeenCalledWith("gerar_tarefas_conferencia_entrada", expect.objectContaining({ p_movimento_entrada_id: "m0" })));
  });

  it("Voltar fecha o detalhe e devolve a lista", async () => {
    renderizar();
    fireEvent.click(await screen.findByRole("button", { name: /MOV-151, Em conferência/ }));
    const detalhe = await screen.findByRole("dialog", { name: "Detalhe do MOV-151" });
    fireEvent.click(within(detalhe).getByRole("button", { name: "Voltar" }));
    window.dispatchEvent(new PopStateEvent("popstate"));
    await waitFor(() => expect(screen.queryByRole("dialog", { name: /Detalhe do/ })).toBeNull());
    expect(screen.getByRole("button", { name: /MOV-151/ })).toBeInTheDocument();
  });
});

describe("Movimento de entrada · desktop", () => {
  beforeEach(() => definirLargura(1440));

  it("mantém lista + detalhe em tabela, com selos do design system e sem Atualizar ERP", async () => {
    const { container } = renderizar();
    fireEvent.click(await screen.findByRole("button", { name: /MOV-152, Divergência/ }));
    expect(await screen.findByRole("columnheader", { name: /Esperada/ })).toBeInTheDocument();
    expect(container.querySelector("[role=dialog]")).toBeNull();
    expect(screen.getByRole("group", { name: "Filtrar itens por situação" })).toBeInTheDocument();

    fireEvent.keyDown(screen.getByRole("button", { name: "Ações do MOV-152" }), { key: "Enter" });
    expect(await screen.findByRole("menuitem", { name: "Liberar armazenagem" })).toBeInTheDocument();
    expect(screen.queryByRole("menuitem", { name: /Atualizar ERP/ })).toBeNull();
  });
});
