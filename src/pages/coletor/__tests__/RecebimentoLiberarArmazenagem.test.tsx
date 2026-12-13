import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true });

/**
 * Liberar armazenagem pelo coletor no fim da conferência (plano auxiliar de 11/12/2026, movimento 333 no QA):
 * sem diferença com a NF e com a permissão, a tela final oferece "Liberar para armazenagem"; o banco decide
 * se aparece (resumo.liberar_armazenagem) e refaz a regra no toque.
 */
const mocks = vi.hoisted(() => ({ rpc: vi.fn(), navegar: vi.fn(), executar: vi.fn(), showError: vi.fn() }));

vi.mock("@/integrations/supabase/client", () => ({ supabase: { rpc: mocks.rpc } }));
vi.mock("@/hooks/useOfflineAction", () => ({ useOfflineAction: () => ({ execute: mocks.executar }) }));
vi.mock("@/contexts/OfflineContext", () => ({ useOffline: () => ({ isOnline: true }) }));
vi.mock("@/contexts/OcorrenciaColetorContext", () => ({ useOcorrenciaColetorContext: () => ({ setFabVisivel: vi.fn(), setContexto: vi.fn() }) }));
vi.mock("@/components/coletor/ColetorLayout", () => ({ ColetorLayout: ({ children }: { children: React.ReactNode }) => <div>{children}</div> }));
vi.mock("@/components/coletor/StatusOverlay", () => ({ StatusOverlay: () => null }));
vi.mock("@/hooks/useResultDialog", () => ({ useResultDialog: () => ({ showError: mocks.showError, dialogProps: {} }) }));
vi.mock("@/components/feedback/ResultDialog", () => ({ ResultDialog: () => null }));
vi.mock("sonner", () => ({ toast: { success: vi.fn(), info: vi.fn(), error: vi.fn() } }));

import { RecebimentoConferenciaPage } from "@/pages/coletor/RecebimentoConferenciaPage";
import { RecebimentoConcluidoPage } from "@/pages/coletor/RecebimentoConcluidoPage";

const resumo = (liberar: { pode: boolean; codigo: string }, podeArmazenar = true) => ({
  sucesso: true, codigo: "OK",
  dados: {
    numero: 333, itens: [],
    grupos: [{ codigo_hu: null, produtos: [{ produto_id: "p1", sku: "6033994", descricao: "PARAF ROSCA", quantidade: 34, lotes: [], operadores: ["Izaias"] }] }],
    totais: { produtos: 1, unidades: 34, hus: 0, divergentes: 0 },
    hus_abertas: { com_itens: 0, vazias: 0 },
    liberar_armazenagem: { ...liberar, mensagem: null },
    pode_armazenar: podeArmazenar,
  },
});

const resultadoBase = {
  movimentoId: "m333", numero: 333, produtos: 3, unidades: 101, hus: 0, divergentes: 0,
  divergencia: false, armazenagemAutomatica: false, offline: false,
};

let raiz: Root | undefined;
let container: HTMLDivElement;
async function montar(el: React.ReactElement) {
  container = document.createElement("div"); document.body.append(container);
  raiz = createRoot(container);
  await act(async () => { raiz?.render(el); });
}
const botao = (texto: RegExp) => Array.from(document.querySelectorAll("button")).find((b) => texto.test(b.textContent || ""));
const gravar = (r: object) => sessionStorage.setItem("coletor_recebimento_resultado", JSON.stringify(r));

describe("Liberar armazenagem no fim da conferência", () => {
  beforeEach(() => {
    sessionStorage.clear(); localStorage.clear();
    sessionStorage.setItem("coletor_movimento_id", "m333");
    localStorage.setItem("core_usuario_id", "u1");
    localStorage.setItem("core_tenant_id", "t1");
    mocks.navegar.mockReset(); mocks.rpc.mockReset(); mocks.showError.mockReset();
    mocks.executar.mockReset().mockResolvedValue({
      success: true, offline: false,
      data: { sucesso: true, codigo: "CONFERENCIA_FINALIZADA", mensagem: "Conferência finalizada." },
    });
  });
  afterEach(() => { act(() => raiz?.unmount()); container?.remove(); });

  it("finalizar sem diferença relê o resumo e leva o botão para a tela final", async () => {
    mocks.rpc
      .mockResolvedValueOnce({ data: resumo({ pode: false, codigo: "LIBERAR_STATUS_INVALIDO" }), error: null })
      .mockResolvedValueOnce({ data: resumo({ pode: true, codigo: "OK" }), error: null });
    await montar(<RecebimentoConferenciaPage onNavigate={mocks.navegar} />);
    await act(async () => { botao(/Finalizar conferência/)?.click(); });
    expect(mocks.navegar).toHaveBeenCalledWith("/coletor/recebimento/concluido");
    expect(JSON.parse(sessionStorage.getItem("coletor_recebimento_resultado") || "{}"))
      .toMatchObject({ podeLiberarArmazenagem: true, podeArmazenar: true });
  });

  it("libera depois de confirmar, mostra as tarefas criadas e oferece armazenar agora", async () => {
    gravar({ ...resultadoBase, podeLiberarArmazenagem: true, podeArmazenar: true });
    mocks.rpc.mockResolvedValueOnce({ data: {
      sucesso: true, codigo: "ARMAZENAGEM_LIBERADA", mensagem: "Armazenagem do movimento 333 liberada.",
      dados: { status_movimento: "LIB_ARMAZENAGEM", tarefas_criadas: 3, pode_armazenar: true },
    }, error: null });
    await montar(<RecebimentoConcluidoPage onNavigate={mocks.navegar} />);
    expect(container.textContent).toMatch(/Pronto para armazenar/);

    await act(async () => { botao(/^Liberar para armazenagem$/)?.click(); });
    expect(document.body.textContent).toMatch(/Liberar o movimento 333 para armazenagem\?/);
    expect(mocks.rpc).not.toHaveBeenCalled();

    await act(async () => { botao(/^Liberar armazenagem$/)?.click(); });
    expect(mocks.rpc).toHaveBeenCalledWith("rpc_coletor_recebimento_liberar_armazenagem",
      expect.objectContaining({ p_movimento_entrada_id: "m333", p_id_operacao: expect.any(String) }));
    expect(container.textContent).toMatch(/Liberado para armazenagem/);
    expect(container.textContent).toMatch(/3 tarefas de armazenagem criadas\./);
    expect(botao(/^Liberar para armazenagem$/)).toBeUndefined();

    await act(async () => { botao(/Armazenar agora/)?.click(); });
    expect(sessionStorage.getItem("coletor_armazenagem_movimento_id")).toBe("m333");
    expect(mocks.navegar).toHaveBeenCalledWith("/coletor/armazenagem/itens");
  });

  it("sem a permissão não mostra o botão e a ação principal continua conferir outro", async () => {
    gravar({ ...resultadoBase, podeLiberarArmazenagem: false });
    await montar(<RecebimentoConcluidoPage onNavigate={mocks.navegar} />);
    expect(container.textContent).not.toMatch(/Pronto para armazenar|Liberar para armazenagem/);
    expect(botao(/Conferir outro movimento/)).toBeDefined();
  });

  it("com divergência nunca mostra o botão", async () => {
    gravar({ ...resultadoBase, divergencia: true, divergentes: 1, podeLiberarArmazenagem: true });
    await montar(<RecebimentoConcluidoPage onNavigate={mocks.navegar} />);
    expect(container.textContent).toMatch(/Com divergência/);
    expect(botao(/Liberar para armazenagem/)).toBeUndefined();
  });

  it("recusa do banco pela regra tira o botão e mostra o erro", async () => {
    gravar({ ...resultadoBase, podeLiberarArmazenagem: true });
    mocks.rpc.mockResolvedValueOnce({ data: {
      sucesso: false, codigo: "LIBERAR_COM_DIVERGENCIA", mensagem: "O movimento ficou diferente da NF. O supervisor revisa no Movimento de Entrada.",
    }, error: null });
    await montar(<RecebimentoConcluidoPage onNavigate={mocks.navegar} />);
    await act(async () => { botao(/^Liberar para armazenagem$/)?.click(); });
    await act(async () => { botao(/^Liberar armazenagem$/)?.click(); });
    expect(mocks.showError).toHaveBeenCalledWith(expect.objectContaining({ codigo: "LIBERAR_COM_DIVERGENCIA" }), expect.anything());
    expect(botao(/Liberar para armazenagem/)).toBeUndefined();
  });
});
