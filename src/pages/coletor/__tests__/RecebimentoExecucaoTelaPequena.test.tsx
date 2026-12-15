import { beforeEach, afterEach, describe, expect, it, vi } from "vitest";
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true });

/**
 * Revisão de 15/12/2026 para coletores de tela pequena: a lista de itens conferidos não pode ser
 * espremida pelo bloco de HU, a ação principal fica num rodapé fixo e as opções de HU abrem num painel.
 */

const mocks = vi.hoisted(() => ({
  navegar: vi.fn(),
  itens: [] as unknown[],
  buscarHU: vi.fn(),
  setFabVisivel: vi.fn(),
}));

vi.mock("@/integrations/supabase/client", () => ({ supabase: { rpc: vi.fn(async () => ({ data: [], error: null })), from: vi.fn() } }));
vi.mock("@/modules/recebimento/recebimentoService", () => ({
  buscarResumoConferencia: vi.fn(async () => ({ itens: mocks.itens })),
}));
vi.mock("@/modules/recebimento/huConferencia", async (orig) => ({
  ...(await orig<typeof import("@/modules/recebimento/huConferencia")>()),
  buscarHUParaConferencia: mocks.buscarHU,
}));
vi.mock("@/modules/recebimento/montagemHU", async (orig) => ({
  ...(await orig<typeof import("@/modules/recebimento/montagemHU")>()),
  buscarMontagem: vi.fn(async () => null),
}));
vi.mock("@/modules/recebimento/recebimentoColetor", () => ({ lerContextoMovimento: () => null }));
vi.mock("@/contexts/OfflineContext", () => ({
  useOffline: () => ({ isOnline: true, cacheData: vi.fn(async () => {}), getCachedData: vi.fn(async () => null) }),
}));
vi.mock("@/hooks/useOfflineAction", () => ({ useOfflineAction: () => ({ execute: vi.fn() }) }));
vi.mock("@/hooks/useSolicitarImpressao", () => ({ useSolicitarImpressao: () => ({ solicitar: vi.fn() }) }));
vi.mock("@/hooks/useCancelamentoListener", () => ({
  useCancelamentoListener: () => ({ cancelamento: null }),
  documentoEntradaCancelado: vi.fn(async () => false),
}));
vi.mock("@/hooks/useFeedback", () => ({ useFeedback: () => ({ success: vi.fn(), error: vi.fn() }) }));
vi.mock("@/lib/lmsTimestamp", () => ({ markTarefaIniciadaByTarefa: vi.fn() }));
vi.mock("@/contexts/OcorrenciaColetorContext", () => ({
  useOcorrenciaColetorContext: () => ({ setFabVisivel: mocks.setFabVisivel, setContexto: vi.fn() }),
}));
vi.mock("@/components/ocorrencia/OcorrenciaBottomSheet", () => ({
  OcorrenciaBottomSheet: ({ open }: { open: boolean }) => (open ? <div>Folha de ocorrência</div> : null),
}));
vi.mock("@/components/coletor/ColetorLayout", () => ({ ColetorLayout: ({ children }: { children: React.ReactNode }) => <main>{children}</main> }));
vi.mock("@/hooks/useResultDialog", () => ({
  useResultDialog: () => ({ showWarning: vi.fn(), showError: vi.fn(), showSuccess: vi.fn(), dialogProps: {} }),
}));
vi.mock("@/components/feedback/ResultDialog", () => ({ ResultDialog: () => null }));
vi.mock("sonner", () => ({ toast: { success: vi.fn(), error: vi.fn(), info: vi.fn() } }));

import { RecebimentoExecucaoPage } from "@/pages/coletor/RecebimentoExecucaoPage";
import { gravarHUEmUso } from "@/modules/recebimento/huConferencia";

const item = (id: string, sku: string, hu: string | null = null) => ({
  tarefa_execucao_id: id, tarefa_id: `t-${id}`, tarefa_concluida: false, sku, descricao: `Produto ${sku}`,
  operador: "Laion Lazio", codigo_hu: hu, quantidade_executada: 2, fator_caixa: null,
  concluido_em: "2026-12-15T14:13:00Z", lote: "", status: "CONCLUIDO",
});

let raiz: Root | undefined;
let container: HTMLDivElement;
async function montar() {
  container = document.createElement("div"); document.body.append(container);
  raiz = createRoot(container);
  await act(async () => { raiz?.render(<RecebimentoExecucaoPage onNavigate={mocks.navegar} />); });
  await act(async () => { await Promise.resolve(); });
}
const botao = (re: RegExp) => Array.from(document.querySelectorAll("button")).find((b) => re.test(b.textContent || "") || re.test(b.getAttribute("aria-label") || ""));
const texto = () => document.body.textContent || "";

async function ler(codigo: string) {
  const input = container.querySelector<HTMLInputElement>('input[aria-label="Ler produto ou HU"]')!;
  await act(async () => {
    const setter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")!.set!;
    setter.call(input, codigo);
    input.dispatchEvent(new Event("input", { bubbles: true }));
  });
  await act(async () => {
    input.dispatchEvent(new KeyboardEvent("keydown", { key: "Enter", bubbles: true }));
    await Promise.resolve();
  });
}

describe("Conferência do recebimento em coletor de tela pequena", () => {
  beforeEach(() => {
    localStorage.clear(); sessionStorage.clear();
    localStorage.setItem("core_tenant_id", "t1"); localStorage.setItem("core_usuario_id", "u1"); localStorage.setItem("core_empresa_id", "e1");
    sessionStorage.setItem("coletor_movimento_id", "m1");
    mocks.itens = [item("e1", "7332441"), item("e2", "9026570")];
    mocks.navegar.mockReset();
    mocks.buscarHU.mockReset();
    mocks.setFabVisivel.mockReset();
  });
  afterEach(() => { act(() => raiz?.unmount()); container?.remove(); document.body.innerHTML = ""; });

  it("sem HU: faixa de uma linha, sem os botões grandes nem o texto de ajuda na tela", async () => {
    await montar();
    const faixa = container.querySelector('section[aria-label="Destino dos itens"]')!;
    expect(faixa.textContent).toMatch(/Sem HU \(soltos\)/);
    expect(botao(/^Escolher HU$/)).toBeTruthy();
    expect(texto()).not.toMatch(/Usar HU existente/);
    expect(texto()).not.toMatch(/Para colocar numa HU/);
  });

  it("Escolher HU abre o painel com Usar HU existente e Criar HU nova", async () => {
    await montar();
    await act(async () => { botao(/^Escolher HU$/)?.click(); });
    expect(document.querySelector('[role="dialog"][aria-label="Escolher HU"]')).toBeTruthy();
    await act(async () => { botao(/Criar HU nova/)?.click(); });
    expect(document.querySelector('[role="dialog"][aria-label="Criar HU nova"]')).toBeTruthy();
    expect(document.querySelector('[role="dialog"][aria-label="Escolher HU"]')).toBeNull();
  });

  it("com HU em uso: faixa mostra a HU e o conteúdo; Opções traz Trocar, Fechar e Conferir sem HU", async () => {
    gravarHUEmUso("m1", { id: "hu1", codigo: "HU-000123", tipo: "PALLET", tamanho: "M" });
    mocks.itens = [item("e1", "7332441", "HU-000123"), item("e2", "9026570")];
    await montar();
    const faixa = container.querySelector('section[aria-label="Destino dos itens"]')!;
    expect(faixa.textContent).toMatch(/HU-000123/);
    expect(faixa.textContent).toMatch(/Em uso/);
    expect(faixa.textContent).toMatch(/1 produto · 2 un\./);
    await act(async () => { botao(/^Opções$/)?.click(); });
    expect(botao(/Trocar HU/)).toBeTruthy();
    expect(botao(/Fechar HU/)?.disabled).toBe(false);
    await act(async () => { botao(/Conferir sem HU/)?.click(); });
    expect(container.querySelector('section[aria-label="Destino dos itens"]')?.textContent).toMatch(/Sem HU \(soltos\)/);
  });

  it("ler a etiqueta de uma HU no campo coloca a HU em uso sem abrir painel", async () => {
    mocks.buscarHU.mockResolvedValue({ ok: true, hu: { id: "hu9", codigo: "HU-000999", tipo: "PALLET", tamanho: null } });
    await montar();
    await ler("HU-000999");
    expect(mocks.buscarHU).toHaveBeenCalledWith("t1", "HU-000999");
    expect(document.querySelector('[role="dialog"]')).toBeNull();
    expect(container.querySelector('section[aria-label="Destino dos itens"]')?.textContent).toMatch(/HU-000999/);
  });

  it("a lista não tem rolagem própria e o rodapé fixo traz Ver resumo e a ocorrência", async () => {
    await montar();
    const lista = container.querySelector('section[aria-label="Itens conferidos"] ul')!;
    expect(lista.querySelectorAll("li")).toHaveLength(2);
    expect(lista.className).not.toMatch(/overflow/);
    expect(lista.closest("section")?.className).not.toMatch(/min-h-0|flex-1/);
    const finalizar = botao(/Ver resumo e finalizar/)!;
    expect(finalizar.disabled).toBe(false);
    expect(finalizar.closest(".sticky")).toBeTruthy();
    expect(botao(/Registrar ocorrência/)?.closest(".sticky")).toBeTruthy();
    await act(async () => { finalizar.click(); });
    expect(mocks.navegar).toHaveBeenCalledWith("/coletor/recebimento/conferencia");
  });

  it("ocorrência abre pelo rodapé e o botão flutuante fica desligado nesta tela", async () => {
    await montar();
    expect(mocks.setFabVisivel).toHaveBeenCalledWith(false);
    expect(mocks.setFabVisivel).not.toHaveBeenCalledWith(true);
    await act(async () => { botao(/Registrar ocorrência/)?.click(); });
    expect(texto()).toMatch(/Folha de ocorrência/);
  });

  it("sem itens: estado vazio e Ver resumo desabilitado", async () => {
    mocks.itens = [];
    await montar();
    expect(texto()).toMatch(/Nenhum item conferido/);
    expect(botao(/Ver resumo e finalizar/)?.disabled).toBe(true);
  });
});
