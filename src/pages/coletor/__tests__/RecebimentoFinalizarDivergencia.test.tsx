import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true });

/**
 * Movimento 331 no QA (09/12/2026): um produto lido certo e dois que ninguém leu. Antes a tela final dizia
 * "1 produto ficou diferente da NF"; agora relê o resumo depois de finalizar. Conferência cega: a tela diz
 * quantos produtos, nunca quais nem as quantidades.
 */
const mocks = vi.hoisted(() => ({ rpc: vi.fn(), navegar: vi.fn(), executar: vi.fn() }));

vi.mock("@/integrations/supabase/client", () => ({ supabase: { rpc: mocks.rpc } }));
vi.mock("@/hooks/useOfflineAction", () => ({ useOfflineAction: () => ({ execute: mocks.executar }) }));
vi.mock("@/contexts/OfflineContext", () => ({ useOffline: () => ({ isOnline: true }) }));
vi.mock("@/contexts/OcorrenciaColetorContext", () => ({ useOcorrenciaColetorContext: () => ({ setFabVisivel: vi.fn(), setContexto: vi.fn() }) }));
vi.mock("@/components/coletor/ColetorLayout", () => ({ ColetorLayout: ({ children }: { children: React.ReactNode }) => <div>{children}</div> }));
vi.mock("@/hooks/useResultDialog", () => ({ useResultDialog: () => ({ showError: vi.fn(), dialogProps: {} }) }));
vi.mock("@/components/feedback/ResultDialog", () => ({ ResultDialog: () => null }));
vi.mock("sonner", () => ({ toast: { success: vi.fn(), info: vi.fn(), error: vi.fn() } }));

import { RecebimentoConferenciaPage } from "@/pages/coletor/RecebimentoConferenciaPage";
import { RecebimentoConcluidoPage } from "@/pages/coletor/RecebimentoConcluidoPage";

const resumo = (divergentes: number, husAbertas = { com_itens: 0, vazias: 0 }) => ({
  sucesso: true, codigo: "OK",
  dados: {
    numero: 331, itens: [],
    grupos: [{ codigo_hu: null, produtos: [{ produto_id: "p1", sku: "6033994", descricao: "PARAF ROSCA", quantidade: 35, lotes: [], operadores: ["Izaias"] }] }],
    totais: { produtos: 1, unidades: 35, hus: 0, divergentes },
    hus_abertas: husAbertas,
  },
});

let raiz: Root | undefined;
let container: HTMLDivElement;
async function montar(el: React.ReactElement) {
  container = document.createElement("div"); document.body.append(container);
  raiz = createRoot(container);
  await act(async () => { raiz?.render(el); });
}

describe("Fim da conferência com itens não lidos", () => {
  beforeEach(() => {
    sessionStorage.clear(); localStorage.clear();
    sessionStorage.setItem("coletor_movimento_id", "m331");
    localStorage.setItem("core_usuario_id", "u1");
    localStorage.setItem("core_tenant_id", "t1");
    mocks.navegar.mockReset();
    // antes de finalizar nenhum item está divergente; depois, os dois que ninguém leu
    mocks.rpc.mockReset()
      .mockResolvedValueOnce({ data: resumo(0, { com_itens: 1, vazias: 1 }), error: null })
      .mockResolvedValueOnce({ data: resumo(2), error: null });
    mocks.executar.mockReset().mockResolvedValue({
      success: true, offline: false,
      data: { sucesso: true, codigo: "CONFERENCIA_FINALIZADA_COM_DIVERGENCIA", mensagem: "Conferência finalizada com divergências identificadas." },
    });
  });
  afterEach(() => { act(() => raiz?.unmount()); container?.remove(); });

  it("sem o número, avisa a divergência sem dizer quantos", async () => {
    sessionStorage.setItem("coletor_recebimento_resultado", JSON.stringify({
      movimentoId: "m331", numero: 331, produtos: 1, unidades: 35, hus: 0, divergentes: 0, divergencia: true, armazenagemAutomatica: false, offline: false,
    }));
    await montar(<RecebimentoConcluidoPage onNavigate={mocks.navegar} />);
    expect(container.textContent).toMatch(/Com divergência/);
    expect(container.textContent).toMatch(/Há produtos diferentes da NF/);
  });

  it("relê o resumo depois de finalizar e mostra só quantos produtos divergiram", async () => {
    await montar(<RecebimentoConferenciaPage onNavigate={mocks.navegar} />);
    // antes de finalizar, avisa o que acontece com as HUs abertas
    expect(container.textContent).toMatch(/Ao finalizar: 1 HU aberta será fechada e 1 HU vazia será descartada\./);
    sessionStorage.setItem("coletor_hu_conferencia:m331", JSON.stringify({ id: "h1", codigo: "HU-000000112" }));
    const finalizar = Array.from(container.querySelectorAll("button")).find((b) => /Finalizar conferência/.test(b.textContent || ""));
    await act(async () => { finalizar?.click(); });

    expect(mocks.rpc).toHaveBeenCalledTimes(2);
    expect(mocks.navegar).toHaveBeenCalledWith("/coletor/recebimento/concluido");
    expect(sessionStorage.getItem("coletor_hu_conferencia:m331")).toBeNull();
    act(() => raiz?.unmount()); container.remove();

    await montar(<RecebimentoConcluidoPage onNavigate={mocks.navegar} />);
    expect(container.textContent).toMatch(/2 produtos ficaram diferentes da NF/);
    expect(container.textContent).not.toMatch(/9001672|9008325|Esperado|conferido 0/);
    expect(container.textContent).toMatch(/1 HU foi fechada e 1 HU vazia foi descartada\./);
  });
});
