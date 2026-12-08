import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true });

const mocks = vi.hoisted(() => ({ rpc: vi.fn(), toast: vi.fn() }));
vi.mock("@/integrations/supabase/client", () => ({ supabase: { rpc: mocks.rpc, from: vi.fn() } }));
vi.mock("sonner", () => ({ toast: { success: mocks.toast, error: vi.fn() } }));

import { ApuracaoEnderecoSheet } from "@/modules/inventario/components/ApuracaoEnderecoSheet";

const item = (o: Record<string, unknown>) => ({
  produto_id: "p1", sku: "101111", descricao: "PARABRISA GOL GV", tipo_controle: "VALIDADE", lote: null, fabricacao: "2026-01-01",
  hu: null, origem: "CONTAGEM", ciclo: 1, substituido: false, contagem_2: null, contagem_3: null, status: "DIVERGENTE",
  proxima_contagem: null, valor_final: null, ...o,
});

const detalhe = {
  sucesso: true, codigo: "OK", dados: {
    endereco: { id: "E1", codigo: 8020202, descricao: "R08-P02-N02-A02", situacao_endereco: "BLOQUEADO_INVENTARIO" },
    situacao: "EM_APURACAO", rodada_atual: 1, proxima_rodada: 2, modalidade_apuracao: "SALDO", tolerancia_pct: 0, tolerancia_unidades: 0,
    pode_aceitar: true, pode_recontar: true, rodadas: [],
    itens: [
      item({ tarefa_id: "t-velha", validade: "2027-01-01", saldo_sistema: 1000, contagem_1: 0, ultima_contagem: 0, diferenca: -1000 }),
      item({ tarefa_id: "t-nova", validade: "2027-05-01", saldo_sistema: 0, contagem_1: 1000, ultima_contagem: 1000, diferenca: 1000 }),
      item({ tarefa_id: "t-un", produto_id: "p2", sku: "123456", descricao: "FILTRO AR GOL", tipo_controle: "UNIDADE", fabricacao: null,
             validade: null, saldo_sistema: 130, contagem_1: 129, ultima_contagem: 129, diferenca: -1 }),
    ],
    produtos: [
      { produto_id: "p1", sku: "101111", descricao: "PARABRISA GOL GV", tipo_controle: "VALIDADE", saldo_sistema: 1000, contado: 1000,
        diferenca: 0, valor: 0, linhas: 2, linhas_divergentes: 2, completo: true, motivos: ["VALIDADE"],
        mudancas: [{ campo: "VALIDADE", de: ["2027-01-01"], para: ["2027-05-01"] }] },
      { produto_id: "p2", sku: "123456", descricao: "FILTRO AR GOL", tipo_controle: "UNIDADE", saldo_sistema: 130, contado: 129,
        diferenca: -1, valor: -15, linhas: 1, linhas_divergentes: 1, completo: true, motivos: ["QUANTIDADE"], mudancas: [] },
    ],
  },
};

let root: Root; let el: HTMLDivElement;
const texto = () => document.body.textContent?.replace(/\u00a0/g, " ") ?? "";
const botao = (rotulo: string) => [...document.querySelectorAll("button")].find((b) => b.textContent?.trim() === rotulo) as HTMLButtonElement;
const esperar = async () => { await act(async () => { await new Promise((r) => setTimeout(r, 0)); }); };
const digitar = (input: HTMLInputElement | HTMLTextAreaElement, valor: string) => {
  const proto = input instanceof HTMLTextAreaElement ? HTMLTextAreaElement.prototype : HTMLInputElement.prototype;
  Object.getOwnPropertyDescriptor(proto, "value")!.set!.call(input, valor);
  input.dispatchEvent(new Event("input", { bubbles: true }));
};

describe("ApuracaoEnderecoSheet · lote e validade", () => {
  beforeEach(async () => {
    mocks.rpc.mockReset();
    mocks.toast.mockReset();
    mocks.rpc.mockImplementation(async (nome: string) => {
      if (nome === "rpc_inventario_apuracao_endereco") return { data: detalhe, error: null };
      if (nome === "rpc_inventario_resolver_produto") {
        return { data: { sucesso: true, codigo: "PRODUTO_RESOLVIDO", mensagem: "Produto 101111 resolvido.", dados: { linhas: 3, linhas_novas: 1, inventario_finalizado: false } }, error: null };
      }
      return { data: null, error: null };
    });
    el = document.createElement("div");
    document.body.appendChild(el);
    root = createRoot(el);
    const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    await act(async () => {
      root.render(
        <QueryClientProvider client={qc}>
          <ApuracaoEnderecoSheet inventarioId="i1" enderecoId="E1" podeAgir onClose={() => {}} onAcao={() => {}} onAlterou={() => {}} />
        </QueryClientProvider>,
      );
    });
    await esperar();
  });
  afterEach(() => { act(() => root.unmount()); el.remove(); });

  it("mostra o motivo e cada validade, sem o HU interno", () => {
    const t = texto();
    expect(t).toContain("Validade diferente");
    expect(t).toContain("Mesma quantidade (1.000); validade 01/01/2027 → 01/05/2027");
    expect(t).toContain("fab. 01/01/2026 · val. 01/01/2027");
    expect(t).toContain("fab. 01/01/2026 · val. 01/05/2027");
    expect(t).not.toContain("SEM_HU");
    // produto controlado: Resolver do produto; produto por unidade: Resolver na linha
    expect(botao("Resolver produto")).toBeTruthy();
    expect([...document.querySelectorAll("button")].filter((b) => b.textContent?.trim() === "Resolver")).toHaveLength(1);
  });

  it("resolve o produto com uma validade nova numa gravação só", async () => {
    await act(async () => { botao("Resolver produto").click(); });
    expect(texto()).toContain("Resolver 101111");
    await act(async () => { botao("Adicionar lote ou validade").click(); });
    const final = (id: string) => document.getElementById(`final-${id}`) as HTMLInputElement;
    await act(async () => { digitar(final("t-nova"), "6"); });
    const nova = [...document.querySelectorAll("input[id^='final-nova-']")][0] as HTMLInputElement;
    const chave = nova.id.replace("final-", "");
    await act(async () => {
      digitar(document.getElementById(`fab-${chave}`) as HTMLInputElement, "2026-02-01");
      digitar(document.getElementById(`val-${chave}`) as HTMLInputElement, "2027-08-01");
      digitar(nova, "4");
      digitar(document.getElementById("motivo-acao-inventario") as HTMLTextAreaElement, "Conferido no local");
    });
    expect(texto()).toContain("Total final 10 · sistema 1.000");
    await act(async () => { botao("Gravar quantidades").click(); });
    await esperar();
    const chamada = mocks.rpc.mock.calls.find((c) => c[0] === "rpc_inventario_resolver_produto");
    expect(chamada?.[1]).toEqual({
      p_inventario_id: "i1", p_endereco_id: "E1", p_produto_id: "p1", p_motivo: "Conferido no local",
      p_linhas: [
        { tarefa_id: "t-velha", quantidade: 0 },
        { tarefa_id: "t-nova", quantidade: 6 },
        { lote: "", fabricacao: "2026-02-01", validade: "2027-08-01", quantidade: 4 },
      ],
    });
    expect(mocks.toast).toHaveBeenCalledWith("Produto 101111 resolvido.");
  });
});

describe("ApuracaoEnderecoSheet · celular", () => {
  const larguraOriginal = window.innerWidth;
  const definirLargura = (w: number) => Object.defineProperty(window, "innerWidth", { configurable: true, writable: true, value: w });

  beforeEach(async () => {
    definirLargura(360);
    mocks.rpc.mockReset();
    mocks.rpc.mockImplementation(async (nome: string) =>
      nome === "rpc_inventario_apuracao_endereco" ? { data: detalhe, error: null } : { data: null, error: null });
    el = document.createElement("div");
    document.body.appendChild(el);
    root = createRoot(el);
    const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    await act(async () => {
      root.render(
        <QueryClientProvider client={qc}>
          <ApuracaoEnderecoSheet inventarioId="i1" enderecoId="E1" podeAgir onClose={() => {}} onAcao={() => {}} onAlterou={() => {}} />
        </QueryClientProvider>,
      );
    });
    await esperar();
  });
  afterEach(() => { act(() => root.unmount()); el.remove(); definirLargura(larguraOriginal); });

  it("mostra os itens em cartões, sem tabela, com as mesmas ações", () => {
    expect(document.querySelector("table")).toBeNull();
    const lista = document.querySelector("[aria-label='Itens do endereço']");
    expect(lista).toBeTruthy();
    const t = texto();
    expect(t).toContain("Validade diferente");
    expect(t).toContain("fab. 01/01/2026 · val. 01/05/2027");
    expect(t).toContain("Contagens");
    expect(botao("Resolver produto")).toBeTruthy();
    expect(botao("Resolver")).toBeTruthy();
  });
});
