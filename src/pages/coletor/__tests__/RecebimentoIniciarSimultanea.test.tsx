import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true });

const mocks = vi.hoisted(() => ({
  navegar: vi.fn(),
  movimentos: [] as unknown[],
  updateChain: { eq: vi.fn(), is: vi.fn() },
  update: vi.fn(),
  rpc: vi.fn(),
  showParsedError: vi.fn(),
}));

vi.mock("@/integrations/supabase/client", () => ({
  supabase: {
    rpc: mocks.rpc,
    from: vi.fn(() => ({ update: mocks.update })),
  },
}));
vi.mock("@/hooks/useOfflineCache", () => ({
  useOfflineCache: () => ({ data: mocks.movimentos, loading: false, isFromCache: false, error: null, refetch: vi.fn() }),
}));
vi.mock("@/contexts/OcorrenciaColetorContext", () => ({ useOcorrenciaColetorContext: () => ({ setFabVisivel: vi.fn(), setContexto: vi.fn() }) }));
vi.mock("@/components/coletor/ColetorLayout", () => ({ ColetorLayout: ({ children }: { children: React.ReactNode }) => <div>{children}</div> }));
vi.mock("@/components/coletor/FiltroRecebimentoSheet", () => ({ FiltroRecebimentoSheet: () => null }));
vi.mock("@/hooks/useResultDialog", () => ({ useResultDialog: () => ({ showWarning: vi.fn(), showParsedError: mocks.showParsedError, dialogProps: {} }) }));
vi.mock("@/components/feedback/ResultDialog", () => ({ ResultDialog: () => null }));
vi.mock("sonner", () => ({ toast: { success: vi.fn(), error: vi.fn() } }));

import { RecebimentoIniciarPage } from "@/pages/coletor/RecebimentoIniciarPage";

const mov = (over: Record<string, unknown>) => ({
  id: "m1", numero_movimento: 374, status: "LIBERADO", tipo_entrada_id: null, tipo_entrada: "Compra",
  prioridade: "NORMAL", devolucao: false, crossdocking: false, parceiro: "CLIENTE", parceiro_busca: "cliente",
  notas: "196942", qtd_documentos: 1, box: "ENTRADA", placa_veiculo: null, confirma_volume: false,
  total_volume: 1, total_volume_conferido: null, qtd_itens: 10, qtd_itens_pendentes: 4,
  conferencia_iniciada_em: null, conferente_nome: null, iniciado_pelo_usuario: false, created_at: null,
  ...over,
});

const inicio = (precisaVolume: boolean) => ({
  sucesso: true, codigo: "CONFERENCIA_INICIADA", mensagem: "Conferência iniciada: 1 tarefa(s) com você.",
  dados: {
    movimento_id: "m1", numero: 374, armazem_id: "arm1", documentos: ["doc1"],
    tarefas: [{ id: "t1", ordem_tarefa: 1, sku: "A1", descricao: "Produto", fator_caixa: 1, quantidade_requerida: 5, conferido: 0, status: "PENDENTE" }],
    precisa_confirmar_volume: precisaVolume,
  },
});

let raiz: Root | undefined;
let container: HTMLDivElement;
async function montar() {
  container = document.createElement("div"); document.body.append(container);
  raiz = createRoot(container);
  await act(async () => { raiz?.render(<RecebimentoIniciarPage onNavigate={mocks.navegar} />); });
}
const botao = (re: RegExp) => Array.from(container.querySelectorAll("button")).find(b => re.test(b.textContent || ""));

describe("Selecionar Movimento com armazenagem em paralelo", () => {
  beforeEach(() => {
    localStorage.clear(); sessionStorage.clear();
    localStorage.setItem("core_tenant_id", "t1");
    localStorage.setItem("core_usuario_id", "u2");
    localStorage.setItem("core_empresa_id", "e1");
    mocks.navegar.mockReset();
    mocks.updateChain.eq.mockReset().mockReturnValue(mocks.updateChain);
    mocks.updateChain.is.mockReset().mockResolvedValue({ error: null });
    mocks.update.mockReset().mockReturnValue(mocks.updateChain);
    mocks.showParsedError.mockReset();
    mocks.rpc.mockReset().mockImplementation((fn: string) => Promise.resolve(fn === "rpc_coletor_recebimento_iniciar"
      ? { data: inicio(false), error: null }
      : { data: [], error: null }));
  });
  afterEach(() => { act(() => raiz?.unmount()); container?.remove(); });

  it("mostra LIB_ARMAZENAGEM e ARMAZENAGEM_PARCIAL com aviso de armazenagem em andamento", async () => {
    mocks.movimentos = [
      mov({ id: "a", numero_movimento: 1, status: "LIB_ARMAZENAGEM" }),
      mov({ id: "b", numero_movimento: 2, status: "ARMAZENAGEM_PARCIAL" }),
      mov({ id: "c", numero_movimento: 3, status: "EM_CONFERENCIA" }),
    ];
    await montar();
    expect(container.textContent).toMatch(/Liberado p\/ armazenagem/);
    expect(container.textContent).toMatch(/Armazenagem parcial/);
    expect(container.textContent?.match(/Armazenagem em andamento/g)).toHaveLength(2);
  });

  it("inicia pela RPC do banco, sem gravar direto no movimento", async () => {
    mocks.movimentos = [mov({ status: "ARMAZENAGEM_PARCIAL", conferencia_iniciada_em: "2026-10-23T13:00:00Z" })];
    await montar();
    await act(async () => { botao(/Movimento 374/)?.click(); });
    await act(async () => { botao(/iniciar conferência/i)?.click(); });

    expect(mocks.rpc).toHaveBeenCalledWith("rpc_coletor_recebimento_iniciar", { p_movimento_entrada_id: "m1" });
    expect(mocks.update).not.toHaveBeenCalled();
    expect(mocks.navegar).toHaveBeenCalledWith("/coletor/recebimento/execucao");
    expect(JSON.parse(sessionStorage.getItem("coletor_recebimento_tarefas") || "[]")).toHaveLength(1);
    const ctx = JSON.parse(sessionStorage.getItem("coletor_movimento_contexto") || "{}");
    expect(ctx).toMatchObject({ id: "m1", numero: 374, armazemId: "arm1", documentos: ["doc1"] });
  });

  it("vai para os volumes quando o banco pede e mostra o erro do banco sem navegar", async () => {
    mocks.movimentos = [mov({ status: "LIBERADO", confirma_volume: true })];
    mocks.rpc.mockImplementation(() => Promise.resolve({ data: inicio(true), error: null }));
    await montar();
    await act(async () => { botao(/Movimento 374/)?.click(); });
    await act(async () => { botao(/iniciar conferência/i)?.click(); });
    expect(mocks.navegar).toHaveBeenCalledWith("/coletor/recebimento/volumes");

    mocks.navegar.mockReset();
    mocks.rpc.mockImplementation(() => Promise.resolve({ data: {
      sucesso: false, codigo: "MOVIMENTO_AGUARDANDO_LIBERACAO",
      mensagem: "O movimento 374 está com erro no transporte. Um supervisor precisa liberar para continuar.",
    }, error: null }));
    await act(async () => { botao(/iniciar conferência/i)?.click(); });
    expect(mocks.navegar).not.toHaveBeenCalled();
    expect(mocks.showParsedError).toHaveBeenCalledWith(expect.objectContaining({ errorCode: "MOVIMENTO_AGUARDANDO_LIBERACAO" }));
  });
});
