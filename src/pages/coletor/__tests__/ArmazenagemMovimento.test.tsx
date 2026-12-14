import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true });

const mocks = vi.hoisted(() => ({
  rpc: vi.fn(),
  navegar: vi.fn(),
  aviso: vi.fn(),
  cache: vi.fn(() => Promise.resolve()),
  assumir: vi.fn(),
}));

vi.mock("@/integrations/supabase/client", () => ({ supabase: { rpc: mocks.rpc, from: vi.fn() } }));
vi.mock("@/hooks/useOfflineCache", async () => {
  const React = await import("react");
  return {
    useOfflineCache: (_k: string, fetcher: () => Promise<unknown>) => {
      const [data, setData] = React.useState<unknown>(null);
      const [loading, setLoading] = React.useState(true);
      React.useEffect(() => { fetcher().then(d => { setData(d); setLoading(false); }); }, [fetcher]);
      return { data, loading, isFromCache: false, refetch: vi.fn(), error: null };
    },
  };
});
vi.mock("@/lib/offlineStore", () => ({ cacheData: mocks.cache }));
vi.mock("@/lib/lmsTimestamp", () => ({ assumirTarefas: mocks.assumir }));
vi.mock("@/contexts/OcorrenciaColetorContext", () => ({ useOcorrenciaColetorContext: () => ({ setFabVisivel: vi.fn(), setContexto: vi.fn() }) }));
vi.mock("@/components/coletor/ColetorLayout", () => ({ ColetorLayout: ({ children }: { children: React.ReactNode }) => <div>{children}</div> }));
vi.mock("@/components/coletor/RefreshListButton", () => ({ RefreshListButton: () => null }));
vi.mock("@/components/coletor/ScanField", () => ({
  ScanField: ({ onScan, label }: { onScan: (s: string) => void; label: string }) => (
    <input aria-label="scan" data-label={label} onKeyDown={e => { if (e.key === "Enter") onScan((e.target as HTMLInputElement).value); }} />
  ),
}));
vi.mock("@/components/coletor/StatusOverlay", async () => {
  const React = await import("react");
  return {
    StatusOverlay: ({ type, onDone }: { type: string | null; onDone: () => void }) => {
      React.useEffect(() => { if (type) onDone(); }, [type, onDone]);
      return null;
    },
  };
});
vi.mock("@/hooks/useFeedback", () => ({ useFeedback: () => ({ success: vi.fn(), error: vi.fn() }) }));
vi.mock("@/hooks/useResultDialog", () => ({ useResultDialog: () => ({ showWarning: mocks.aviso, showError: vi.fn(), dialogProps: {} }) }));
vi.mock("@/components/feedback/ResultDialog", () => ({ ResultDialog: () => null }));

import { ArmazenagemMovimentoPage } from "@/pages/coletor/ArmazenagemMovimentoPage";

const solto = {
  tarefa_id: "t2", movimento_entrada_item_id: "mi2", produto_id: "reparo", sku: "6850317", referencia: null,
  descricao: "REPARO SPRING BRAKE", quantidade_requerida: 10, quantidade_executada: 0, qtd_restante: 10, qtd_em_hu: 0,
  lote: "", validade: null, fabricacao: null, varios_pickings: false, picking_endereco_id: "pk", picking_endereco_desc: "01-02-03-04",
  picking_rua: 1, picking_predio: 2, picking_nivel: 3, picking_apto: 4, saldo_picking: 12, picking_est_minimo: 10,
  picking_est_maximo: 40, picking_ok: true, fator_caixa: 1,
};
const dados = (extra: Record<string, unknown> = {}) => ({
  sucesso: true, codigo: "OK",
  dados: {
    movimento: { id: "mov", numero: 332, status: "LIB_ARMAZENAGEM", armazem_id: "a1" },
    hus: [{ hu_id: "h1", codigo_hu: "HU-000000113", status: "FECHADA", tipo_hu: "PALLET", tamanho: "M", produtos: 1, unidades: 38, pendentes: 0, pode_armazenar: true, motivo: null }],
    soltos: [solto],
    eans: [
      { produto_id: "reparo", ean: "7890000000017", fator: 1, ativo: true },
      { produto_id: "interruptor", ean: "7890000000024", fator: 1, ativo: true },
    ],
    armazenados: { hus: 0, itens: 0 },
    totais: { hus: 1, itens_soltos: 1, unidades_hu: 38, unidades_soltas: 10 },
    ...extra,
  },
});

let raiz: Root | undefined;
let container: HTMLDivElement;
const flush = () => act(async () => { await new Promise(r => setTimeout(r, 0)); });
async function montar() {
  container = document.createElement("div"); document.body.append(container);
  raiz = createRoot(container);
  await act(async () => { raiz?.render(<ArmazenagemMovimentoPage onNavigate={mocks.navegar} />); });
  await flush();
}
async function bipar(codigo: string) {
  const input = container.querySelector<HTMLInputElement>('input[aria-label="scan"]');
  if (!input) throw new Error("campo de leitura não renderizado");
  input.value = codigo;
  await act(async () => { input.dispatchEvent(new KeyboardEvent("keydown", { key: "Enter", bubbles: true })); });
  await flush();
}
const ss = (k: string) => sessionStorage.getItem(`coletor_armazenagem_${k}`);

describe("armazenagem do movimento: HUs e itens soltos", () => {
  beforeEach(() => {
    sessionStorage.clear();
    mocks.rpc.mockReset(); mocks.navegar.mockReset(); mocks.aviso.mockReset();
    sessionStorage.setItem("coletor_armazenagem_movimento_id", "mov");
    sessionStorage.setItem("coletor_armazenagem_movimento_numero", "332");
    mocks.rpc.mockResolvedValue({ data: dados(), error: null });
  });
  afterEach(() => { act(() => raiz?.unmount()); container?.remove(); });

  it("mostra HUs antes dos itens soltos, com o resumo de cada grupo", async () => {
    await montar();
    expect(mocks.rpc).toHaveBeenCalledWith("rpc_coletor_armazenagem_movimento", { p_movimento_entrada_id: "mov" });
    const texto = container.textContent || "";
    expect(texto.indexOf("HUs · 1")).toBeLessThan(texto.indexOf("Itens soltos · 1"));
    expect(texto).toContain("Pallet · tamanho M · 1 produto · 38 un.");
    expect(container.querySelectorAll('[data-testid="hu-armazenagem"]')).toHaveLength(1);
    expect(container.querySelectorAll('[data-testid="item-armazenagem"]')).toHaveLength(1);
  });

  it("ler a etiqueta da HU abre a tela da HU", async () => {
    await montar();
    await bipar("hu-000000113");
    expect(sessionStorage.getItem("coletor_armazenagem_hu_leitura")).toBe("HU-000000113");
    expect(mocks.navegar).toHaveBeenCalledWith("/coletor/armazenagem/hu");
  });

  it("EAN do item solto abre a armazenagem do item sem HU e com a quantidade fora da HU", async () => {
    await montar();
    await bipar("7890000000017");
    expect(mocks.navegar).toHaveBeenCalledWith("/coletor/armazenagem/iniciar");
    expect(ss("tarefa_id")).toBe("t2");
    expect(ss("qtd_restante")).toBe("10");
    expect(sessionStorage.getItem("coletor_armazenagem_hu")).toBeNull();
    expect(mocks.assumir).toHaveBeenCalledWith(["t2"]);
  });

  it("EAN de produto que está só na HU avisa para ler a HU", async () => {
    await montar();
    await bipar("7890000000024");
    expect(mocks.navegar).not.toHaveBeenCalled();
    expect(mocks.aviso).toHaveBeenCalledWith("Este produto não está solto neste movimento", expect.objectContaining({
      instruction: expect.stringMatching(/etiqueta da HU/),
    }));
  });

  it("sem HU nem item solto mostra o movimento armazenado", async () => {
    mocks.rpc.mockResolvedValue({ data: dados({ hus: [], soltos: [], armazenados: { hus: 2, itens: 1 } }), error: null });
    await montar();
    expect(container.textContent).toContain("Armazenado");
    expect(container.textContent).toContain("Armazenar outro movimento");
    expect(container.querySelector('input[aria-label="scan"]')).toBeNull();
  });
});
