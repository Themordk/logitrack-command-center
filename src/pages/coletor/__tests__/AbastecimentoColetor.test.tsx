import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true });

const mocks = vi.hoisted(() => ({ rpc: vi.fn(), navegar: vi.fn(), erro: vi.fn() }));

vi.mock("@/integrations/supabase/client", () => ({ supabase: { rpc: mocks.rpc, from: vi.fn() } }));
vi.mock("@/contexts/TenantContext", () => ({ useTenant: () => ({ armazemId: "arm1" }) }));
vi.mock("@/components/coletor/ColetorLayout", () => ({ ColetorLayout: ({ children, title }: { children: React.ReactNode; title: string }) => <div><h1>{title}</h1>{children}</div> }));
vi.mock("@/components/coletor/RefreshListButton", () => ({ RefreshListButton: () => null }));
vi.mock("@/components/coletor/ScanField", () => ({
  ScanField: ({ onScan, label }: { onScan: (s: string) => void; label: string }) => (
    <input aria-label="scan" data-label={label} onKeyDown={(e) => { if (e.key === "Enter") onScan((e.target as HTMLInputElement).value); }} />
  ),
}));
vi.mock("@/components/coletor/StatusOverlay", () => ({ StatusOverlay: () => null }));
vi.mock("@/hooks/useFeedback", () => ({ useFeedback: () => ({ success: vi.fn(), error: vi.fn() }) }));
vi.mock("@/hooks/useResultDialog", () => ({ useResultDialog: () => ({ showError: mocks.erro, showSuccess: vi.fn(), dialogProps: {} }) }));
vi.mock("@/components/feedback/ResultDialog", () => ({ ResultDialog: () => null }));

import { AbastecimentoListPage } from "@/pages/coletor/AbastecimentoListPage";
import { AbastecimentoTarefaPage } from "@/pages/coletor/AbastecimentoTarefaPage";
import { CHAVE_TAREFA_ABAST, ROTA_TAREFA_ABAST } from "@/modules/abastecimento/tarefaColetor";

const item = (extra: Record<string, unknown> = {}) => ({
  tarefa_id: "t1", status: "CRIADA", prioridade: "URGENTE", produto_id: "p1", sku: "4800094", descricao: "Parafuso 8 mm",
  picking_endereco_id: "pk1", picking: "R01-P01-N01-A01", origem_endereco_id: "o1", origem: "R05-P01-N01-A01",
  atual_endereco_id: "o1", atual: "R05-P01-N01-A01", hu_id: "h1", hu: "HU-000000113", quantidade: 36, entregue: 0,
  unidade: "CAIXA", fator: 12, caixas: 3, caminho: "NO_LUGAR", modo_config: "DIRETO", modo_execucao: "DIRETO",
  exige_empilhadeira: false, etapa: "PRONTA", motivo: null, tarefa_descer_id: null, tarefa_devolver_id: null, staging_desde: null,
  etapa_coletor: "ABASTECER", tarefa_acao_id: "t1", com_voce: false, com: null, disponivel: true, estava_em: null,
  sugere_direto: null, pode_escolher_modo: false, staging_atrasada: false, origem_rua: "R05", origem_predio: "P01", origem_nivel: 1,
  ...extra,
});

const lista = {
  sucesso: true, dados: {
    itens: [item(), item({ tarefa_id: "t2", tarefa_acao_id: "dev2", etapa_coletor: "DEVOLVER", hu: "HU-000000114", estava_em: "R05-P01-N01-A01", com_voce: true, com: "Izaias" })],
    contagem: { descer: 0, abastecer: 1, devolver: 1 },
    permissoes: { descer_hu: false, abastecer: true, devolver_hu: true },
    config: { modo: "DIRETO", staging: null, prazo_staging_min: 60 },
  },
};

let raiz: Root | undefined;
let container: HTMLDivElement;

async function montar(no: React.ReactNode) {
  container = document.createElement("div"); document.body.append(container);
  raiz = createRoot(container);
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  await act(async () => { raiz?.render(<QueryClientProvider client={qc}>{no}</QueryClientProvider>); });
}
async function esperar(cond: () => boolean) {
  for (let i = 0; i < 80 && !cond(); i++) await act(async () => { await new Promise((r) => setTimeout(r, 5)); });
}
const texto = () => (document.body.textContent || "").replace(/ /g, " ");
const botao = (re: RegExp) => Array.from(document.querySelectorAll("button")).find((b) => re.test(b.textContent || ""));
const clicar = async (b?: Element) => {
  expect(b).toBeTruthy();
  await act(async () => { (b as HTMLButtonElement).click(); });
  for (let i = 0; i < 4; i++) await act(async () => { await Promise.resolve(); });
};
const ler = async (codigo: string) => {
  const input = document.querySelector<HTMLInputElement>("input[aria-label=scan]");
  expect(input).toBeTruthy();
  input!.value = codigo;
  await act(async () => { input!.dispatchEvent(new KeyboardEvent("keydown", { key: "Enter", bubbles: true })); });
  for (let i = 0; i < 6; i++) await act(async () => { await Promise.resolve(); });
};

describe("Abastecimento no coletor", () => {
  beforeEach(() => {
    sessionStorage.clear();
    mocks.navegar.mockReset();
    mocks.erro.mockReset();
    mocks.rpc.mockReset().mockImplementation(async (nome: string, args: Record<string, unknown>) => {
      if (nome === "rpc_coletor_abast_listar") return { data: lista, error: null };
      if (nome === "rpc_coletor_abast_assumir") return { data: { sucesso: true, codigo: "TAREFA_ASSUMIDA" }, error: null };
      if (nome === "rpc_coletor_abast_conferir_origem") {
        if (args.p_codigo === "HU-999") return { data: { sucesso: false, codigo: "HU_TROCA_RECUSADA", mensagem: "A HU HU-999 não pode substituir a da tarefa." }, error: null };
        return { data: { sucesso: true, codigo: "HU_CONFIRMADA", mensagem: "HU confirmada.", dados: { ...item(), hu_confirmada: true, precisa_hu: false } }, error: null };
      }
      if (nome === "rpc_coletor_abast_entregar") return { data: { sucesso: true, codigo: "ABASTECIMENTO_ENTREGUE", mensagem: "24 un. no picking R01-P01-N01-A01. Agora devolva a HU HU-000000113.",
        dados: { tarefa_id: "t1", entregue: 24, planejado: 36, falta: 12, hu_encerrada: false, proximo: "DEVOLVER", tarefa_devolver_id: "dev1" } }, error: null };
      if (nome === "rpc_coletor_abast_devolver_opcoes") return { data: { sucesso: true, dados: { ...item(), tarefa_acao_id: "dev1", tamanho_atual: "M", tamanhos: ["P", "M", "G", "GG", "EG"],
        conteudo: [{ sku: "4800094", descricao: "Parafuso 8 mm", quantidade: 26, lote: null, validade: null }],
        estava_em: { endereco_id: "o1", endereco: "R05-P01-N01-A01", aceito: true, mesmo_lugar: true }, sugestoes: [], juntar_com: [] } }, error: null };
      if (nome === "rpc_coletor_abast_devolver") return { data: { sucesso: true, codigo: "HU_DEVOLVIDA", mensagem: "HU HU-000000113 guardada em R05-P01-N01-A01.",
        dados: { tarefa_id: "t1", endereco: "R05-P01-N01-A01", quantidade: 26, destino_trocado: false, juntou: false } }, error: null };
      return { data: { sucesso: true, dados: {} }, error: null };
    });
  });
  afterEach(() => { act(() => raiz?.unmount()); container?.remove(); document.body.innerHTML = ""; });

  it("HU inteira com fator de caixa mostra caixas + unidades e o total", async () => {
    sessionStorage.setItem(CHAVE_TAREFA_ABAST, JSON.stringify({ etapa: "ABASTECER", tarefaId: "t1", huEmMaos: true, staging: null,
      item: item({ quantidade: 18, fator: 8, unidade: "HU_INTEIRA", caminho: "INTEIRA", caixas: null }) }));
    await montar(<AbastecimentoTarefaPage onNavigate={mocks.navegar} />);
    expect(texto()).toContain("2 cx + 2 un.");
    expect(texto()).toContain("18 un. no total");
  });

  it("fração: produto sem peso variável não aceita vírgula; com peso variável envia 1,5", async () => {
    sessionStorage.setItem(CHAVE_TAREFA_ABAST, JSON.stringify({ etapa: "ABASTECER", tarefaId: "t1", huEmMaos: true, staging: null,
      item: item({ quantidade: 5, fator: 1, unidade: "UNIDADE", caminho: "NO_LUGAR", aceita_fracao: false }) }));
    await montar(<AbastecimentoTarefaPage onNavigate={mocks.navegar} />);
    const un = document.getElementById("abast-un") as HTMLInputElement;
    expect(un.getAttribute("inputmode")).toBe("numeric");
    act(() => raiz?.unmount()); container.remove();

    sessionStorage.setItem(CHAVE_TAREFA_ABAST, JSON.stringify({ etapa: "ABASTECER", tarefaId: "t1", huEmMaos: true, staging: null,
      item: item({ quantidade: 5, fator: 1, unidade: "UNIDADE", caminho: "NO_LUGAR", aceita_fracao: true }) }));
    await montar(<AbastecimentoTarefaPage onNavigate={mocks.navegar} />);
    const un2 = document.getElementById("abast-un") as HTMLInputElement;
    expect(un2.getAttribute("inputmode")).toBe("decimal");
    const setter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")!.set!;
    await act(async () => { setter.call(un2, "1,5"); un2.dispatchEvent(new Event("input", { bubbles: true })); });
    await ler("R01-P01-N01-A01");
    expect(mocks.rpc).toHaveBeenCalledWith("rpc_coletor_abast_entregar", expect.objectContaining({ p_quantidade: 1.5 }));
  });

  it("lista por etapa com contagem; assumir abre a tarefa", async () => {
    await montar(<AbastecimentoListPage onNavigate={mocks.navegar} />);
    await esperar(() => texto().includes("R05-P01-N01-A01"));
    expect(texto()).toContain("Abastecer(1)");
    expect(texto()).toContain("Devolver(1)");
    expect(texto()).not.toContain("Descer");
    expect(texto()).toContain("Urgente");
    expect(texto()).toContain("3 cx · 36 un.");
    expect(texto()).toContain("Disponível para assumir");
    await clicar(botao(/4800094/));
    await clicar(botao(/^Abastecer$/));
    expect(mocks.rpc).toHaveBeenCalledWith("rpc_coletor_abast_assumir", { p_tarefa_id: "t1" });
    expect(mocks.navegar).toHaveBeenCalledWith(ROTA_TAREFA_ABAST);
    expect(JSON.parse(sessionStorage.getItem(CHAVE_TAREFA_ABAST) || "{}").tarefaId).toBe("t1");
  });

  it("abastecer: origem recusada fica na tela; caixas + unidades viram o total; depois devolve a HU", async () => {
    sessionStorage.setItem(CHAVE_TAREFA_ABAST, JSON.stringify({ etapa: "ABASTECER", tarefaId: "t1", item: item(), huEmMaos: false, staging: null }));
    await montar(<AbastecimentoTarefaPage onNavigate={mocks.navegar} />);
    expect(texto()).toContain("Vá até");
    await ler("HU-999");
    expect(texto()).toContain("A HU HU-999 não pode substituir a da tarefa.");
    await ler("HU-000000113");
    expect(texto()).toContain("Leve para o picking");
    const cx = document.getElementById("abast-cx") as HTMLInputElement;
    expect(cx.value).toBe("3");
    expect((document.getElementById("abast-un") as HTMLInputElement).value).toBe("0");
    await clicar(document.querySelector('button[aria-label="Diminuir caixas de 12 un."]') ?? undefined);
    expect(texto()).toContain("Total24 un.");
    await ler("R01-P01-N01-A01");
    expect(mocks.rpc).toHaveBeenCalledWith("rpc_coletor_abast_entregar", expect.objectContaining({ p_tarefa_id: "t1", p_codigo_picking: "R01-P01-N01-A01", p_quantidade: 24 }));
    expect(texto()).toContain("Faltaram 12 un.");
    await clicar(botao(/^Devolver a HU$/));
    await esperar(() => texto().includes("Volte para onde estava"));
    expect(mocks.rpc).toHaveBeenCalledWith("rpc_coletor_abast_devolver_opcoes", { p_tarefa_id: "dev1", p_tamanho: null });
    await clicar(Array.from(document.querySelectorAll("button[role=radio]")).find((b) => b.textContent === "G"));
    await esperar(() => texto().includes("Volte para onde estava"));
    await ler("R05-P01-N01-A01");
    expect(mocks.rpc).toHaveBeenCalledWith("rpc_coletor_abast_devolver", expect.objectContaining({ p_tarefa_id: "dev1", p_codigo: "R05-P01-N01-A01", p_tamanho: "G" }));
    expect(texto()).toContain("HU HU-000000113 guardada em R05-P01-N01-A01.");
    await clicar(botao(/^Voltar à lista$/));
    expect(mocks.navegar).toHaveBeenCalledWith("/coletor/movimentos/abastecimento");
    expect(sessionStorage.getItem(CHAVE_TAREFA_ABAST)).toBeNull();
  });
});
