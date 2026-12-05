import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { TooltipProvider } from "@/components/ui/tooltip";

const rpc = vi.fn();

const STATUS = ["CRIADA", "EM_PICKING", "CONCLUIDA"];
const LISTA = STATUS.map((status, i) => ({
  id: `o${i}`, numero_onda: 980 + i, status, prioridade: i === 1 ? "ALTA" : "NORMAL", data_emissao: "2026-12-04T10:40:00",
  parceiro_nome: `CLIENTE ${i}`, operador_nome: null, box_descricao: "Doca 01", rota_descricao: null, veiculo_placa: null, motorista: null,
  total_pedidos: 2, total_itens: 3, total_esperado: 90, total_separado: [0, 40, 90][i], total_conferido: [0, 0, 90][i], total_cortado: 0,
  total_registros: 3, tipo_saida_descricao: "Venda", integracao_resumo: "nao_integra", operadores: [], docs_sem_nf: null,
  qtd_sem_saldo: i === 1 ? 1 : 0, entrega_resumo: null, entrega_total: 0, entrega_entregues: 0, entrega_nao_entregues: 0, integracao_docs_erro: 0,
}));

const ITENS = [
  { id: "a", movimento_item_id: "a", produto_id: "pa", sku: "7100", descricao: "PNEU", qtd_esperada: 30, qtd_separada: 30, qtd_cortada: 0, qtd_conferida: 0, status: "SEPARADO", motivo_descricao: null, auto_separacao: false },
  { id: "b", movimento_item_id: "b", produto_id: "pb", sku: "7101", descricao: "SENSOR", qtd_esperada: 30, qtd_separada: 0, qtd_cortada: 0, qtd_conferida: 0, status: "PENDENTE", motivo_descricao: null, auto_separacao: false },
  { id: "c", movimento_item_id: "c", produto_id: "pc", sku: "7102", descricao: "FILTRO", qtd_esperada: 30, qtd_separada: 10, qtd_cortada: 0, qtd_conferida: 0, status: "EM_PICKING", motivo_descricao: null, auto_separacao: false },
];

function responder(fn: string, args: Record<string, unknown>) {
  if (fn === "rpc_ondas_carregamento_lista") {
    const st = args.p_status as string | null;
    return { data: st ? LISTA.filter((l) => l.status === st) : LISTA, error: null };
  }
  if (fn === "rpc_onda_carregamento_detalhe") {
    const onda = LISTA.find((l) => l.id === args.p_movimento_id)!;
    if (args.p_secao === "itens") {
      return {
        data: {
          cabecalho: { movimento_id: onda.id, numero_onda: onda.numero_onda, status: onda.status, prioridade: onda.prioridade, integracao_resumo: null, tipo_saida_descricao: "Venda" },
          itens: ITENS,
          pendencias: onda.status === "EM_PICKING" ? [{ movimento_saida_id: onda.id, movimento_saida_item_id: "b", tarefa_id: "t", produto_id: "pb", sku: "7101", produto: "SENSOR", situacao_saldo: "SEM_SALDO_PICKING", motivo_pendencia: null, endereco_id: null, endereco: "A-01", quantidade_pendente: 30, saldo_endereco: 0, saldo_pulmao: 10, abastecimento_pendente: false }] : [],
          contagens: { separacao: 0, conferencia: 0, documentos: 1 },
        },
        error: null,
      };
    }
    return { data: { separacao: [], conferencia: [], documentos: [] }, error: null };
  }
  if (fn === "separacao_limpar_item") return { data: { sucesso: true, mensagem: "Separação do item limpa." }, error: null };
  if (fn === "liberar_onda_separacao") return { data: { sucesso: true, mensagem: "Onda liberada para separação." }, error: null };
  if (fn === "fn_cancelar_onda_carregamento") return { data: { success: false, message: "A onda já tem separação e não pode ser cancelada." }, error: null };
  return { data: null, error: null };
}

function consulta() {
  const q: Record<string, unknown> = {};
  for (const m of ["select", "eq", "order", "in", "gt", "limit", "maybeSingle"]) q[m] = () => q;
  q.then = (ok: (v: unknown) => unknown) => Promise.resolve(ok({ data: [], error: null }));
  return q;
}

vi.mock("@/integrations/supabase/client", () => ({
  supabase: { from: () => consulta(), rpc: (fn: string, args: Record<string, unknown>) => { rpc(fn, args); return Promise.resolve(responder(fn, args)); } },
}));
vi.mock("@/contexts/TenantContext", () => ({
  useTenant: () => ({ tenantId: "t1", empresaId: "e1", armazemId: "a1", usuarioId: "u1" }),
}));
vi.mock("@/contexts/PermissionsContext", () => ({ usePermissions: () => ({ can: () => true, canAny: () => true }) }));
vi.mock("sonner", () => ({ toast: { success: vi.fn(), error: vi.fn(), warning: vi.fn(), info: vi.fn() } }));
vi.mock("@/hooks/useTenantHasErp", () => ({ useTenantHasErp: () => false }));
vi.mock("@/hooks/useCorteAcesso", () => ({ useCorteAcesso: () => ({ loading: false, exigeAutorizacao: false, podeCortarWeb: true }) }));
vi.mock("@/components/movimentos/DocumentosRemovidosBloco", () => ({ DocumentosRemovidosBloco: () => null }));

import { MovimentoSaidaPage } from "@/pages/MovimentoSaidaPage";

const definirLargura = (w: number) =>
  Object.defineProperty(window, "innerWidth", { configurable: true, writable: true, value: w });
const larguraOriginal = window.innerWidth;

function renderizar() {
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return render(
    <QueryClientProvider client={qc}>
      <TooltipProvider><MovimentoSaidaPage /></TooltipProvider>
    </QueryClientProvider>,
  );
}

beforeEach(() => rpc.mockReset());
afterEach(() => definirLargura(larguraOriginal));

describe("Ondas de carregamento · celular", () => {
  beforeEach(() => definirLargura(375));

  it("lista em cartões com progresso, selos e status em chips", async () => {
    const { container } = renderizar();
    const cartao = await screen.findByRole("button", { name: /Onda 981, Em separação/ });
    expect(within(cartao).getByText("Separado 40/90 · Conferido 0/90")).toBeInTheDocument();
    expect(within(cartao).getByText("Prioridade alta")).toBeInTheDocument();
    expect(within(cartao).getByText("1 sem saldo")).toBeInTheDocument();
    expect(container.querySelector("table")).toBeNull();

    fireEvent.click(screen.getByRole("button", { name: "Concluída" }));
    await waitFor(() =>
      expect(rpc).toHaveBeenCalledWith("rpc_ondas_carregamento_lista", expect.objectContaining({ p_status: "CONCLUIDA" })));
  });

  it("detalhe em tela cheia: resumo, alerta de saldo que filtra os itens e ação da etapa", async () => {
    renderizar();
    fireEvent.click(await screen.findByRole("button", { name: /Onda 981, Em separação/ }));
    const detalhe = await screen.findByRole("dialog", { name: "Detalhe do Onda 981" });
    expect(await within(detalhe).findByText("90")).toBeInTheDocument();

    fireEvent.click(within(detalhe).getByRole("button", { name: /1 item sem saldo ou sem picking/ }));
    expect(within(detalhe).getByRole("button", { name: /Sem saldo/, pressed: true })).toBeInTheDocument();
    expect(within(detalhe).getByRole("button", { name: /SKU 7101, Pendente/ })).toBeInTheDocument();
    expect(within(detalhe).queryByRole("button", { name: /SKU 7100/ })).toBeNull();

    const barra = screen.getByRole("region", { name: "Ações do movimento" });
    expect(within(barra).getByRole("button", { name: "Responsáveis" })).toBeInTheDocument();
  });

  it("onda criada libera pela barra", async () => {
    renderizar();
    fireEvent.click(await screen.findByRole("button", { name: /Onda 980, Criada/ }));
    const barra = await screen.findByRole("region", { name: "Ações do movimento" });
    fireEvent.click(within(barra).getByRole("button", { name: "Liberar para separação" }));
    await waitFor(() =>
      expect(rpc).toHaveBeenCalledWith("liberar_onda_separacao", expect.objectContaining({ p_movimento_saida_id: "o0", p_ignorar_shelf_life: false })));
  });

  it("onda concluída não tem barra de ações", async () => {
    renderizar();
    fireEvent.click(await screen.findByRole("button", { name: /Onda 982, Concluída/ }));
    await screen.findByRole("dialog", { name: "Detalhe do Onda 982" });
    expect(screen.queryByRole("region", { name: "Ações do movimento" })).toBeNull();
  });
});

describe("Ondas de carregamento · desktop", () => {
  beforeEach(() => definirLargura(1440));

  it("lista + detalhe em tabela; cancelar mostra a mensagem do banco no diálogo", async () => {
    const { container } = renderizar();
    fireEvent.click(await screen.findByRole("button", { name: /Onda 980, Criada/ }));
    expect(await screen.findByRole("columnheader", { name: /Separada/ })).toBeInTheDocument();
    expect(container.querySelector("[aria-label^='Detalhe do']")).toBeNull();

    fireEvent.keyDown(screen.getByRole("button", { name: "Ações da Onda 980" }), { key: "Enter" });
    expect(await screen.findByRole("menuitem", { name: "Liberar para separação" })).toBeInTheDocument();
    expect(screen.queryByRole("menuitem", { name: "Retirar da separação" })).toBeNull();
    fireEvent.click(screen.getByRole("menuitem", { name: "Cancelar onda" }));

    const dialogo = await screen.findByRole("dialog", { name: /Cancelar a onda 980/ });
    fireEvent.click(within(dialogo).getByRole("button", { name: "Cancelar onda" }));
    expect(await within(dialogo).findByRole("alert")).toHaveTextContent("A onda já tem separação e não pode ser cancelada.");
  });

  it("cada item tem menu com limpar separação e conferência, mesmo sem quantidade (o servidor decide)", async () => {
    renderizar();
    fireEvent.click(await screen.findByRole("button", { name: /Onda 981, Em separação/ }));
    const menuB = await screen.findByRole("button", { name: "Ações do SKU 7101" });
    fireEvent.keyDown(menuB, { key: "Enter" });
    expect(await screen.findByRole("menuitem", { name: "Limpar separação do item" })).toBeInTheDocument();
    expect(screen.getByRole("menuitem", { name: "Limpar conferência do item" })).toBeInTheDocument();
    fireEvent.keyDown(screen.getByRole("menuitem", { name: "Limpar separação do item" }), { key: "Escape" });

    fireEvent.keyDown(screen.getByRole("button", { name: "Ações do SKU 7100" }), { key: "Enter" });
    fireEvent.click(await screen.findByRole("menuitem", { name: "Limpar separação do item" }));
    const dialogo = await screen.findByRole("dialog", { name: /Limpar a separação do SKU 7100/ });
    fireEvent.click(within(dialogo).getByRole("button", { name: "Limpar separação" }));
    await waitFor(() => expect(rpc).toHaveBeenCalledWith("separacao_limpar_item", expect.objectContaining({ p_movimento_saida_id: "o1", p_produto_id: "pa" })));
  });
});
