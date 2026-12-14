import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true });

/**
 * Revisão das telas Conferir produto e Armazenar no padrão do coletor (11/12/2026): datas formatadas na entrada
 * normal, situação do picking por StatusPill com o tom certo, destino escondido antes do bipe e o cartão do produto
 * com quanto falta em número neutro.
 */
const mocks = vi.hoisted(() => ({ navegar: vi.fn(), destino: vi.fn() }));

vi.mock("@/integrations/supabase/client", () => ({ supabase: { rpc: vi.fn(), from: vi.fn() } }));
vi.mock("@/lib/armazenagemService", async (orig) => ({
  ...(await orig<typeof import("@/lib/armazenagemService")>()),
  buscarDestinoArmazenagem: mocks.destino,
}));
vi.mock("@/contexts/OfflineContext", () => ({ useOffline: () => ({ isOnline: true, cacheData: vi.fn(() => Promise.resolve()), getCachedData: vi.fn() }) }));
vi.mock("@/contexts/OcorrenciaColetorContext", () => ({ useOcorrenciaColetorContext: () => ({ setFabVisivel: vi.fn() }) }));
vi.mock("@/components/coletor/ColetorLayout", () => ({ ColetorLayout: ({ children }: { children: React.ReactNode }) => <div>{children}</div> }));
vi.mock("@/components/coletor/ScanField", () => ({ ScanField: ({ label }: { label: string }) => <div data-testid="scan">{label}</div> }));
vi.mock("@/components/coletor/StatusOverlay", () => ({ StatusOverlay: () => null }));
vi.mock("@/components/coletor/OcorrenciaIconButton", () => ({ OcorrenciaIconButton: () => null }));
vi.mock("@/components/ocorrencia/OcorrenciaBottomSheet", () => ({ OcorrenciaBottomSheet: () => null }));
vi.mock("@/hooks/useResultDialog", () => ({ useResultDialog: () => ({ showWarning: vi.fn(), showError: vi.fn(), dialogProps: {} }) }));
vi.mock("@/components/feedback/ResultDialog", () => ({ ResultDialog: () => null }));

import { ArmazenagemIniciarPage } from "@/pages/coletor/ArmazenagemIniciarPage";

const picking = (over: Record<string, unknown>) => ({
  endereco_id: "end1", endereco: "R01-P02-N03-A04", situacao: "OCUPADO", saldo: 0, est_minimo: 1, est_maximo: 100, cabe: 100, status: "CABE", ...over,
});
const destino = (pickings: unknown[]) => ({
  sucesso: true,
  produto: { produto_id: "base", sku: "9001685", descricao: "BASE MTR TS", usa_picking: true, varios_pickings: pickings.length > 1, fator_caixa: 1 },
  tarefa: { tarefa_id: "t1", requerida: 48, executada: 0, restante: 48 },
  quantidade: 48,
  pickings,
  pulmao: { saldo: 0, enderecos: 0, habilitado: true, enderecos_disponiveis: 3 },
  recomendacao: { destino: "PICKING", endereco_id: "end1", endereco: "R01-P02-N03-A04", quantidade_picking: 48, quantidade_pulmao: 0, quantidade_sem_destino: 0, motivo: "Picking com espaço." },
});

let raiz: Root | undefined;
let container: HTMLDivElement;
async function montar() {
  container = document.createElement("div"); document.body.append(container);
  raiz = createRoot(container);
  await act(async () => { raiz?.render(<ArmazenagemIniciarPage onNavigate={mocks.navegar} />); });
  await act(async () => { await new Promise(r => setTimeout(r, 0)); });
}
/** Selo (StatusPill) com o texto: devolve a classe de tom para conferir a cor. */
const selo = (texto: string) => Array.from(container.querySelectorAll("span.rounded-full")).find((s) => s.textContent === texto);

describe("Conferir produto no padrão do coletor", () => {
  beforeEach(() => {
    sessionStorage.clear(); localStorage.clear(); mocks.navegar.mockReset(); mocks.destino.mockReset();
    Object.entries({
      tarefa_id: "t1", produto_id: "base", produto_desc: "BASE MTR TS", produto_sku: "9001685",
      qtd_restante: "48", qtd_requerida: "48", qtd_executada: "0", fator: "1",
      lote: "L1", fabricacao: "2026-12-01", validade: "2026-12-31",
    }).forEach(([k, v]) => sessionStorage.setItem(`coletor_armazenagem_${k}`, v));
    sessionStorage.setItem("coletor_armazenagem_ean_confirmado", JSON.stringify({ tarefa_id: "t1", codigo: "789" }));
  });
  afterEach(() => { act(() => raiz?.unmount()); container?.remove(); });

  it("mostra lote e datas em dd/mm/aaaa na entrada normal e quanto falta em número neutro", async () => {
    mocks.destino.mockResolvedValue(destino([picking({})]));
    await montar();
    expect(container.textContent).toMatch(/Lote L1 · Fab\. 01\/12\/2026 · Val\. 31\/12\/2026/);
    expect(container.textContent).not.toMatch(/2026-12-31/);
    expect(container.textContent).toMatch(/Falta armazenar48 un\./);
    expect(container.innerHTML).not.toMatch(/hsl\(|#22C55E|uppercase/);
  });

  it("picking com espaço fica neutro; cheio, acima do máximo e bloqueado ficam em vermelho", async () => {
    mocks.destino.mockResolvedValue(destino([
      picking({}),
      picking({ endereco_id: "e2", endereco: "R01-P02-N03-A05", status: "CHEIO", cabe: 0 }),
      picking({ endereco_id: "e3", endereco: "R01-P02-N03-A06", status: "ACIMA_MAXIMO" }),
      picking({ endereco_id: "e4", endereco: "R01-P02-N03-A07", situacao: "BLOQUEADO" }),
      picking({ endereco_id: "e5", endereco: "R01-P02-N03-A08", status: "NAO_MAPEADO", mapeado: false }),
    ]));
    await montar();
    expect(selo("Cabe +100")?.className).toMatch(/neutral|muted/);
    const ver = Array.from(container.querySelectorAll("button")).find((b) => /Ver 5 pickings/.test(b.textContent || ""));
    await act(async () => { ver?.click(); });
    expect(selo("Cheio")?.className).toMatch(/danger/);
    expect(selo("Acima do máximo")?.className).toMatch(/danger/);
    expect(selo("Bloqueado")?.className).toMatch(/danger/);
    expect(selo("Não é picking dele")?.className).toMatch(/warning/);
    // cada picking da lista é um alvo de pelo menos 56 px
    const linhas = Array.from(container.querySelectorAll('ul[aria-label="Pickings do produto"] button'));
    expect(linhas).toHaveLength(5);
    linhas.forEach((b) => expect(b.className).toMatch(/min-h-\[56px\]/));
  });

  it("antes do bipe esconde as opções de destino", async () => {
    sessionStorage.removeItem("coletor_armazenagem_ean_confirmado");
    mocks.destino.mockResolvedValue(destino([picking({})]));
    await montar();
    expect(container.textContent).toMatch(/Bipe o produto para ver o destino\./);
    expect(container.textContent).not.toMatch(/Para onde vai|Cabe \+100/);
  });
});
