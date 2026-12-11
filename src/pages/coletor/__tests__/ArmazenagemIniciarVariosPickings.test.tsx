import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true });

const mocks = vi.hoisted(() => ({ navegar: vi.fn(), destino: vi.fn() }));

vi.mock("@/integrations/supabase/client", () => ({ supabase: { rpc: vi.fn(), from: vi.fn() } }));
vi.mock("@/lib/armazenagemService", async (orig) => ({
  ...(await orig<typeof import("@/lib/armazenagemService")>()),
  buscarDestinoArmazenagem: mocks.destino,
}));
vi.mock("@/contexts/OfflineContext", () => ({ useOffline: () => ({ isOnline: true, cacheData: vi.fn(() => Promise.resolve()), getCachedData: vi.fn() }) }));
vi.mock("@/contexts/OcorrenciaColetorContext", () => ({ useOcorrenciaColetorContext: () => ({ setFabVisivel: vi.fn() }) }));
vi.mock("@/components/coletor/ColetorLayout", () => ({ ColetorLayout: ({ children }: { children: React.ReactNode }) => <div>{children}</div> }));
vi.mock("@/components/coletor/ScanField", () => ({ ScanField: () => null }));
vi.mock("@/components/coletor/ProdutoHeader", () => ({ ProdutoHeader: () => null }));
vi.mock("@/components/coletor/StatusOverlay", () => ({ StatusOverlay: () => null }));
vi.mock("@/components/ocorrencia/OcorrenciaBottomSheet", () => ({ OcorrenciaBottomSheet: () => null }));
vi.mock("@/hooks/useResultDialog", () => ({ useResultDialog: () => ({ showWarning: vi.fn(), showError: vi.fn(), dialogProps: {} }) }));
vi.mock("@/components/feedback/ResultDialog", () => ({ ResultDialog: () => null }));

import { ArmazenagemIniciarPage } from "@/pages/coletor/ArmazenagemIniciarPage";

// Cenário do print (10/12/2026): picking R5000 acima do máximo, armazém sem pulmão, 8 UN no cancelamento
const pickingCheio = { endereco_id: "A", endereco: "R5000-P01-N01-A01", situacao: "OCUPADO", saldo: 233, est_minimo: 1, est_maximo: 8, cabe: 0, status: "ACIMA_MAXIMO", mapeado: true, tipo_picking: "FRACIONADO" };
const naoMapeado = { endereco_id: "G", endereco: "R5000-P02-N01-A01", situacao: "OCUPADO", saldo: 3, est_minimo: null, est_maximo: null, cabe: null, status: "NAO_MAPEADO", mapeado: false, tipo_picking: null };
const base = {
  sucesso: true,
  produto: { produto_id: "capa", sku: "2880069", descricao: "CAPA PORCA", usa_picking: true, varios_pickings: true, permite_outro_picking: true, fator_caixa: 1 },
  tarefa: { tarefa_id: "t1", requerida: 8, executada: 0, restante: 8 },
  quantidade: 8,
  pickings: [pickingCheio, naoMapeado],
  pulmao: { saldo: 0, enderecos: 0, habilitado: false, enderecos_disponiveis: 0 },
};
const outroPicking = { ...base, recomendacao: { destino: "OUTRO_PICKING", endereco_id: null, endereco: null, quantidade_picking: 0, quantidade_pulmao: 0, quantidade_sem_destino: 0, quantidade_outro_picking: 8, motivo: "Picking acima do máximo. Este produto aceita vários pickings: bipe outro endereço de picking." } };
const semDestinoFixo = {
  ...base,
  produto: { ...base.produto, varios_pickings: false, permite_outro_picking: false },
  pickings: [pickingCheio],
  recomendacao: { destino: "SEM_DESTINO", endereco_id: null, endereco: null, quantidade_picking: 0, quantidade_pulmao: 0, quantidade_sem_destino: 8, quantidade_outro_picking: 0, motivo: "Picking acima do máximo e o armazém não tem endereço de pulmão. Registre uma ocorrência." },
};
const parcial = { ...base, pickings: [{ ...pickingCheio, est_maximo: 235, cabe: 2, status: "NORMAL" }], recomendacao: { destino: "PICKING", endereco_id: "A", endereco: "R5000-P01-N01-A01", quantidade_picking: 2, quantidade_pulmao: 0, quantidade_sem_destino: 0, quantidade_outro_picking: 6, motivo: "Picking tem espaço só para parte. O restante vai para outro endereço de picking deste produto." } };

let raiz: Root | undefined;
let container: HTMLDivElement;
async function montar() {
  container = document.createElement("div"); document.body.append(container);
  raiz = createRoot(container);
  await act(async () => { raiz?.render(<ArmazenagemIniciarPage onNavigate={mocks.navegar} />); });
  await act(async () => { await new Promise(r => setTimeout(r, 0)); });
}
const botao = (re: RegExp) => Array.from(container.querySelectorAll("button")).find(b => re.test(b.textContent || ""));
const clicar = async (re: RegExp) => { await act(async () => { botao(re)?.click(); }); };

describe("/iniciar com produto de vários pickings (cancelamento)", () => {
  beforeEach(() => {
    sessionStorage.clear(); localStorage.clear(); mocks.navegar.mockReset(); mocks.destino.mockReset();
    Object.entries({
      tarefa_id: "t1", produto_id: "capa", produto_desc: "CAPA PORCA", produto_sku: "2880069",
      qtd_restante: "8", qtd_requerida: "8", qtd_executada: "0", fator: "1",
      origem: "CANCELAMENTO", canc_origem_id: "origem", canc_origem_desc: "R1000-P01-N01-A01",
    }).forEach(([k, v]) => sessionStorage.setItem(`coletor_armazenagem_${k}`, v));
    sessionStorage.setItem("coletor_armazenagem_ean_confirmado", JSON.stringify({ tarefa_id: "t1", codigo: "2880069" }));
  });
  afterEach(() => { act(() => raiz?.unmount()); container?.remove(); });

  it("picking cheio e sem pulmão: segue para outro picking em vez de registrar ocorrência", async () => {
    mocks.destino.mockResolvedValue(outroPicking);
    await montar();
    expect(botao(/Registrar ocorrência/)).toBeUndefined();
    expect(container.textContent).toMatch(/Outro endereço/);
    expect(container.textContent).toMatch(/informe o mínimo e o máximo/);
    const seguir = botao(/Seguir para outro picking/);
    expect(seguir?.disabled).toBe(false);
    await clicar(/Seguir para outro picking/);
    expect(mocks.navegar).toHaveBeenCalledWith("/coletor/armazenagem/execucao");
    expect(sessionStorage.getItem("coletor_armazenagem_destino_tipo")).toBe("PICKING");
    expect(sessionStorage.getItem("coletor_armazenagem_destino_endereco_id")).toBe("");
    expect(sessionStorage.getItem("coletor_armazenagem_permite_outro_picking")).toBe("S");
    expect(sessionStorage.getItem("coletor_armazenagem_qtd_sugerida")).toBe("8");
  });

  it("lista o picking mapeado e o endereço com saldo ainda não mapeado", async () => {
    mocks.destino.mockResolvedValue(outroPicking);
    await montar();
    await clicar(/Ver pickings ou outro endereço/);
    expect(container.textContent).toMatch(/R5000-P02-N01-A01/);
    expect(container.textContent).toMatch(/não é picking dele/i);
    await clicar(/R5000-P02-N01-A01/);
    await clicar(/Seguir para outro picking/);
    expect(sessionStorage.getItem("coletor_armazenagem_destino_endereco_id")).toBe("G");
  });

  it("picking fixo continua sem destino e pede ocorrência", async () => {
    mocks.destino.mockResolvedValue(semDestinoFixo);
    await montar();
    expect(botao(/Registrar ocorrência/)).toBeDefined();
    expect(botao(/Seguir para outro picking/)).toBeUndefined();
    expect(botao(/outro endereço/i)).toBeUndefined();
    expect(sessionStorage.getItem("coletor_armazenagem_permite_outro_picking")).toBeNull();
  });

  it("espaço só para parte: picking recebe 2; escolhendo outro endereço a sugestão é o restante (6)", async () => {
    mocks.destino.mockResolvedValue(parcial);
    await montar();
    expect(container.textContent).toMatch(/6 un\. vão para outro endereço de picking/);
    await clicar(/Ver pickings ou outro endereço/);
    await clicar(/Outro endereço de picking/);
    await clicar(/Seguir para outro picking/);
    expect(sessionStorage.getItem("coletor_armazenagem_destino_endereco_id")).toBe("");
    expect(sessionStorage.getItem("coletor_armazenagem_qtd_sugerida")).toBe("6");
  });

  it("espaço só para parte: seguindo para o picking recomendado a sugestão é a parte que cabe (2)", async () => {
    mocks.destino.mockResolvedValue(parcial);
    await montar();
    await clicar(/Seguir para o picking/);
    expect(sessionStorage.getItem("coletor_armazenagem_destino_endereco_id")).toBe("A");
    expect(sessionStorage.getItem("coletor_armazenagem_qtd_sugerida")).toBe("2");
  });
});
