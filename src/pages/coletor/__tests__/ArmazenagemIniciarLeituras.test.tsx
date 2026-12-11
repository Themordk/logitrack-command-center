import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true });

// Conferir produto (11/12/2026): EANs, movimento e NFs vêm do destino; nenhuma tabela é lida direto.
const m = vi.hoisted(() => ({
  navegar: vi.fn(), destino: vi.fn(), from: vi.fn(), aviso: vi.fn(), erro: vi.fn(),
  online: true, cache: new Map<string, unknown>(), cacheData: vi.fn(),
}));

vi.mock("@/integrations/supabase/client", () => ({ supabase: { rpc: vi.fn(), from: (t: string) => { m.from(t); throw new Error(`leitura direta de ${t}`); } } }));
vi.mock("@/lib/armazenagemService", async (orig) => ({
  ...(await orig<typeof import("@/lib/armazenagemService")>()),
  buscarDestinoArmazenagem: m.destino,
}));
vi.mock("@/contexts/OfflineContext", () => ({
  useOffline: () => ({
    isOnline: m.online,
    cacheData: (k: string, v: unknown) => { m.cacheData(k, v); m.cache.set(k, v); return Promise.resolve(); },
    getCachedData: (k: string) => Promise.resolve(m.cache.get(k) ?? null),
  }),
}));
vi.mock("@/contexts/OcorrenciaColetorContext", () => ({ useOcorrenciaColetorContext: () => ({ setFabVisivel: vi.fn() }) }));
vi.mock("@/components/coletor/ColetorLayout", () => ({ ColetorLayout: ({ children }: { children: React.ReactNode }) => <div>{children}</div> }));
vi.mock("@/components/coletor/ScanField", () => ({
  ScanField: ({ onScan }: { onScan: (v: string) => void }) => (
    <div>
      <button data-codigo="7891234567895" onClick={() => onScan("7891234567895")}>Bipar caixa</button>
      <button onClick={() => onScan("0000000000000")}>Bipar outro</button>
      <button onClick={() => onScan("9037130")}>Bipar SKU</button>
    </div>
  ),
}));
vi.mock("@/components/coletor/ProdutoHeader", () => ({ ProdutoHeader: () => null }));
vi.mock("@/components/coletor/StatusOverlay", () => ({ StatusOverlay: () => null }));
vi.mock("@/components/ocorrencia/OcorrenciaBottomSheet", () => ({ OcorrenciaBottomSheet: () => null }));
vi.mock("@/hooks/useResultDialog", () => ({ useResultDialog: () => ({ showWarning: m.aviso, showError: m.erro, dialogProps: {} }) }));
vi.mock("@/components/feedback/ResultDialog", () => ({ ResultDialog: () => null }));

import { ArmazenagemIniciarPage } from "@/pages/coletor/ArmazenagemIniciarPage";

const destino = {
  sucesso: true,
  produto: {
    produto_id: "tinta", sku: "9037130", descricao: "TINTA", usa_picking: true, varios_pickings: false, fator_caixa: 12,
    eans: [{ ean: "7891234567895", fator: 12, embalagem: "CX" }, { ean: "7891234567888", fator: 1, embalagem: "UN" }],
  },
  tarefa: {
    tarefa_id: "t1", requerida: 24, executada: 0, restante: 24, movimento_entrada_id: "mov",
    documentos: [{ id: "nf1", numero_nf: "100", status: 1, cancelado: false }, { id: "nf2", numero_nf: "101", status: 1, cancelado: false }],
  },
  quantidade: 24,
  pickings: [{ endereco_id: "end1", endereco: "R01-P02-N03-A101", situacao: "OCUPADO", saldo: 56, est_minimo: 1, est_maximo: null, cabe: null, status: "SEM_LIMITE" }],
  pulmao: { saldo: 0, enderecos: 0, habilitado: true, enderecos_disponiveis: 3 },
  recomendacao: { destino: "PICKING", endereco_id: "end1", endereco: "R01-P02-N03-A101", quantidade_picking: 24, quantidade_pulmao: 0, quantidade_sem_destino: 0, motivo: "Picking com espaço" },
};

let raiz: Root | undefined;
let container: HTMLDivElement;
async function montar() {
  container = document.createElement("div"); document.body.append(container);
  raiz = createRoot(container);
  await act(async () => { raiz?.render(<ArmazenagemIniciarPage onNavigate={m.navegar} />); });
  await act(async () => { await new Promise(r => setTimeout(r, 0)); });
}
const botao = (re: RegExp) => Array.from(container.querySelectorAll("button")).find(b => re.test(b.textContent || ""));
const clicar = async (re: RegExp) => { await act(async () => { botao(re)?.click(); await new Promise(r => setTimeout(r, 0)); }); };

describe("Conferir produto: leituras pelo destino", () => {
  beforeEach(() => {
    sessionStorage.clear(); localStorage.clear(); m.cache.clear(); m.online = true;
    [m.navegar, m.destino, m.from, m.aviso, m.erro, m.cacheData].forEach(f => f.mockReset());
    m.destino.mockResolvedValue(destino);
    Object.entries({
      tarefa_id: "t1", produto_id: "tinta", produto_desc: "TINTA", produto_sku: "9037130",
      qtd_restante: "24", qtd_requerida: "24", qtd_executada: "0",
    }).forEach(([k, v]) => sessionStorage.setItem(`coletor_armazenagem_${k}`, v));
  });
  afterEach(() => { act(() => raiz?.unmount()); container?.remove(); });

  it("guarda EANs no aparelho e passa movimento e NFs para a tela Armazenar", async () => {
    await montar();
    expect(m.cacheData).toHaveBeenCalledWith("ean_emb_produto_tinta", [{ ean: "7891234567895", fator: 12 }, { ean: "7891234567888", fator: 1 }]);
    expect(sessionStorage.getItem("coletor_armazenagem_movimento_id")).toBe("mov");
    expect(JSON.parse(sessionStorage.getItem("coletor_armazenagem_documentos") || "[]").map((d: { id: string }) => d.id)).toEqual(["nf1", "nf2"]);
    expect(m.from).not.toHaveBeenCalled();
  });

  it("confere o EAN pelas embalagens do destino e grava o fator da embalagem lida", async () => {
    await montar();
    await clicar(/Bipar caixa/);
    expect(m.aviso).not.toHaveBeenCalled();
    expect(sessionStorage.getItem("coletor_armazenagem_fator")).toBe("12");
    expect(botao(/Seguir para o picking/)?.disabled).toBe(false);
    expect(m.from).not.toHaveBeenCalled();
  });

  it("EAN de outro produto não libera", async () => {
    await montar();
    await clicar(/Bipar outro/);
    expect(m.aviso).toHaveBeenCalledWith("EAN não corresponde ao produto esperado", expect.anything());
    expect(botao(/Seguir para o picking/)?.disabled).toBe(true);
  });

  it("sem sinal usa os EANs guardados no aparelho", async () => {
    m.cache.set("ean_emb_produto_tinta", [{ ean: "7891234567895", fator: 12 }]);
    m.online = false;
    await montar();
    await clicar(/Bipar caixa/);
    expect(m.aviso).not.toHaveBeenCalled();
    expect(sessionStorage.getItem("coletor_armazenagem_fator")).toBe("12");
  });

  it("sem sinal e sem EAN guardado aceita só o SKU, com fator 1", async () => {
    m.online = false;
    m.destino.mockRejectedValue(new Error("sem rede"));
    await montar();
    await clicar(/Bipar caixa/);
    expect(m.aviso).toHaveBeenCalledWith("Não foi possível validar o EAN offline", expect.anything());
    m.aviso.mockReset();
    await clicar(/Bipar SKU/);
    expect(m.aviso).not.toHaveBeenCalled();
    expect(sessionStorage.getItem("coletor_armazenagem_fator")).toBe("1");
  });
});
