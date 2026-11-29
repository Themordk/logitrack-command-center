import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { TooltipProvider } from "@/components/ui/tooltip";
Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true });

const mocks = vi.hoisted(() => ({ rpc: vi.fn(), navegar: vi.fn(), pode: true }));
vi.mock("@/integrations/supabase/client", () => ({ supabase: { rpc: mocks.rpc, from: vi.fn() } }));
vi.mock("@/contexts/PermissionsContext", () => ({ usePermissions: () => ({ can: () => mocks.pode }) }));
vi.mock("sonner", () => ({ toast: { success: vi.fn(), error: vi.fn() } }));

import { InventarioApuracaoPage } from "@/pages/InventarioApuracaoPage";

const endereco = (id: string, situacao: string, extra: Record<string, unknown> = {}) => ({
  endereco_id: id, codigo: 1010, descricao: `R01-${id}`, situacao, rodada_atual: 1, proxima_rodada: null,
  operador_aberto: null, aberto_em: null, operadores: ["JOSE PEREIRA"], itens: 2, itens_divergentes: situacao === "EM_APURACAO" ? 1 : 0,
  itens_pendentes: 0, ultimo_fechamento: "2026-11-30T12:00:00Z", pode_aceitar: situacao === "EM_APURACAO",
  pode_recontar: situacao === "EM_APURACAO", pode_fechar: situacao === "ABERTO", pode_reabrir: situacao === "CONCLUIDO", ...extra,
});
const apuracao = (status = "EM_CONTAGEM") => ({
  sucesso: true, codigo: "OK", dados: {
    inventario: { id: "i1", numero: 135, status, tipo_execucao: "ATUALIZACAO", modalidade_apuracao: "SALDO",
                  tolerancia_pct: 0, tolerancia_unidades: 0, permite_mesmo_operador_recontagem: false, contagem_encerrada_em: null },
    cards: { abertos: 0, aguardando_recontagem: 0, em_apuracao: 1, concluidos: 1, itens_divergentes: 1, enderecos_com_saldo_nao_contados: 19 },
    enderecos: [endereco("E1", "EM_APURACAO"), endereco("E2", "CONCLUIDO")], total: 2, limite: 50, offset: 0,
  },
});

let raiz: Root | undefined;
let container: HTMLDivElement;
async function montar() {
  container = document.createElement("div"); document.body.append(container);
  raiz = createRoot(container);
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  await act(async () => {
    raiz?.render(
      <QueryClientProvider client={qc}><TooltipProvider>
        <InventarioApuracaoPage onNavigate={mocks.navegar} inventarioId="i1" numeroInventario={135} />
      </TooltipProvider></QueryClientProvider>,
    );
  });
  await esperar(() => (container.textContent || "").includes("R01-E1"));
}
async function montarSem() {
  container = document.createElement("div"); document.body.append(container);
  raiz = createRoot(container);
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  await act(async () => {
    raiz?.render(
      <QueryClientProvider client={qc}><TooltipProvider>
        <InventarioApuracaoPage onNavigate={mocks.navegar} inventarioId="i1" numeroInventario={135} />
      </TooltipProvider></QueryClientProvider>,
    );
  });
  await esperar(() => (container.textContent || "").includes("R01-E3"));
}
async function esperar(cond: () => boolean) {
  for (let i = 0; i < 50 && !cond(); i++) {
    await act(async () => { await new Promise((r) => setTimeout(r, 5)); });
  }
}
const botoes = (re: RegExp) => Array.from(document.querySelectorAll("button")).filter((b) => re.test(b.textContent || ""));
const clicar = async (b?: Element) => {
  expect(b).toBeTruthy();
  await act(async () => { (b as HTMLButtonElement).click(); });
  for (let i = 0; i < 3; i++) await act(async () => { await Promise.resolve(); });
};

describe("Apuração do inventário geral por endereço", () => {
  beforeEach(() => {
    mocks.pode = true;
    mocks.rpc.mockReset().mockImplementation(async (nome: string) => {
      if (nome === "rpc_inventario_apuracao") return { data: apuracao(), error: null };
      if (nome === "rpc_inventario_apuracao_decidir") return { data: { sucesso: true, codigo: "APURACAO_DECIDIDA", mensagem: "1 endereço(s) aceitos." }, error: null };
      return { data: { sucesso: true }, error: null };
    });
  });
  afterEach(() => { act(() => raiz?.unmount()); container?.remove(); document.body.innerHTML = ""; });

  it("mostra situação, cards e a ação principal Encerrar contagem enquanto contam", async () => {
    await montar();
    expect(container.textContent).toContain("Apuração do inventário nº 135");
    expect(container.textContent).toContain("Contagem × saldo · Sem tolerância");
    expect(container.textContent).toContain("Com o supervisor");
    expect(botoes(/^Encerrar contagem$/)).toHaveLength(1);
    expect(botoes(/^Finalizar$/)).toHaveLength(0);
    expect(botoes(/Recontar divergentes/)).toHaveLength(1);
  });

  it("em apuração, a ação principal é Finalizar", async () => {
    mocks.rpc.mockImplementation(async (nome: string) =>
      nome === "rpc_inventario_apuracao" ? { data: apuracao("EM_APURACAO"), error: null } : { data: { sucesso: true }, error: null });
    await montar();
    expect(botoes(/^Finalizar$/)).toHaveLength(1);
    expect(botoes(/^Encerrar contagem$/)).toHaveLength(0);
  });

  it("em apuração, Retomar contagem devolve o inventário aos operadores sem finalizar", async () => {
    mocks.rpc.mockImplementation(async (nome: string) =>
      nome === "rpc_inventario_apuracao" ? { data: apuracao("EM_APURACAO"), error: null }
        : { data: { sucesso: true, codigo: "STATUS_ALTERADO", mensagem: "Contagem retomada." }, error: null });
    await montar();
    expect(botoes(/^Retomar contagem$/)).toHaveLength(1);
    await clicar(botoes(/^Retomar contagem$/)[0]);
    expect(document.body.textContent).toContain("Os endereços já concluídos continuam concluídos");
    const confirmar = botoes(/^Retomar contagem$/).find((b) => b.closest("[role='dialog']"));
    await clicar(confirmar);
    await esperar(() => mocks.rpc.mock.calls.some((c) => c[0] === "rpc_inventario_alterar_status"));
    const chamada = mocks.rpc.mock.calls.find((c) => c[0] === "rpc_inventario_alterar_status");
    expect(chamada?.[1]).toMatchObject({ p_acao: "RETOMAR" });
  });

  it("aceitar um endereço pede motivo e chama o banco só com aquele endereço", async () => {
    await montar();
    await clicar(botoes(/^Aceitar$/)[0]);
    const confirmar = botoes(/^Aceitar contagem$/)[0] as HTMLButtonElement;
    expect(confirmar.disabled).toBe(true);
    const motivo = document.querySelector("#motivo-acao-inventario") as HTMLTextAreaElement;
    await act(async () => {
      const set = Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, "value")?.set;
      set?.call(motivo, "Conferido no local");
      motivo.dispatchEvent(new Event("input", { bubbles: true }));
    });
    await esperar(() => !(botoes(/^Aceitar contagem$/)[0] as HTMLButtonElement)?.disabled);
    await clicar(botoes(/^Aceitar contagem$/)[0]);
    await esperar(() => mocks.rpc.mock.calls.some((c) => c[0] === "rpc_inventario_apuracao_decidir"));
    const chamada = mocks.rpc.mock.calls.find((c) => c[0] === "rpc_inventario_apuracao_decidir");
    expect(chamada?.[1]).toEqual(expect.objectContaining({ p_inventario_id: "i1", p_acao: "ACEITAR", p_motivo: "Conferido no local", p_endereco_ids: ["E1"] }));
  });

  it("Abrir endereço: confere o código digitado e abre com o usuário do supervisor", async () => {
    const conferido = { endereco: { id: "E9", codigo: 10234, descricao: "TRANSITO-01", rotulo: "TRANSITO-01" }, situacao: "NAO_CONTADO",
      operador_aberto: null, aberto_por_mim: false, saldo_produtos: 3, saldo_quantidade: 25 };
    mocks.rpc.mockImplementation(async (nome: string, args: Record<string, unknown>) => {
      if (nome === "rpc_inventario_apuracao") return { data: apuracao(), error: null };
      if (nome === "rpc_inventario_endereco_supervisor_abrir") {
        return args.p_abrir
          ? { data: { sucesso: true, codigo: "ENDERECO_ABERTO", mensagem: "Endereço TRANSITO-01 aberto com o seu usuário.", dados: conferido }, error: null }
          : { data: { sucesso: true, codigo: "ENDERECO_CONFERIDO", mensagem: "ok", dados: conferido }, error: null };
      }
      return { data: { sucesso: true }, error: null };
    });
    await montar();
    await clicar(botoes(/^Abrir endereço$/)[0]);
    const campo = document.querySelector("#abrir-endereco-codigo") as HTMLInputElement;
    await act(async () => {
      Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")?.set?.call(campo, "10234");
      campo.dispatchEvent(new Event("input", { bubbles: true }));
    });
    expect((botoes(/^Abrir contagem$/)[0] as HTMLButtonElement).disabled).toBe(true);
    await clicar(botoes(/^Conferir$/)[0]);
    await esperar(() => (document.body.textContent || "").includes("TRANSITO-01"));
    expect(document.body.textContent).toContain("Saldo no sistema: 3 produto(s), 25 UN.");
    expect(mocks.rpc).toHaveBeenCalledWith("rpc_inventario_endereco_supervisor_abrir", { p_inventario_id: "i1", p_endereco_codigo: 10234, p_abrir: false });
    await clicar(botoes(/^Abrir contagem$/)[0]);
    await esperar(() => mocks.rpc.mock.calls.some((c) => c[0] === "rpc_inventario_endereco_supervisor_abrir" && c[1].p_abrir === true));
  });

  it("contagem aberta pelo supervisor: Com você, Fechar e zerar exige motivo; Só fechar vai sem motivo", async () => {
    const dados = apuracao();
    dados.dados.enderecos = [endereco("E3", "ABERTO", { aberto_por_mim: true, partes_abertas: 0, operador_aberto: "ADMIN" })];
    mocks.rpc.mockImplementation(async (nome: string) =>
      nome === "rpc_inventario_apuracao" ? { data: dados, error: null }
        : { data: { sucesso: true, codigo: "ENDERECO_FECHAR", mensagem: "Endereço fechado.", dados: { situacao: "EM_APURACAO" } }, error: null });
    await montarSem();
    expect(container.textContent).toContain("Com você");
    expect(botoes(/^Fechar$/).length).toBeGreaterThan(0); // cartão (celular) e tabela
    await clicar(botoes(/^Fechar$/)[0]);
    expect(document.body.textContent).toContain("Nenhum produto foi lido nesta contagem");
    expect((botoes(/^Fechar e aceitar$/).find((b) => b.closest("[role='dialog']")) as HTMLButtonElement).disabled).toBe(true);
    const so = document.querySelector("input[value='FECHAR']") as HTMLInputElement;
    await act(async () => { so.click(); });
    await clicar(botoes(/^Fechar contagem$/)[0]);
    await esperar(() => mocks.rpc.mock.calls.some((c) => c[0] === "rpc_inventario_endereco_supervisor"));
    const chamada = mocks.rpc.mock.calls.find((c) => c[0] === "rpc_inventario_endereco_supervisor");
    expect(chamada?.[1]).toEqual({ p_inventario_id: "i1", p_endereco_id: "E3", p_acao: "FECHAR", p_motivo: null });
  });

  it("sem Supervisão: só leitura, sem botões de decisão", async () => {
    mocks.pode = false;
    await montar();
    expect(botoes(/^Aceitar$/)).toHaveLength(0);
    expect(botoes(/Recontar divergentes/)).toHaveLength(0);
    expect(botoes(/^Encerrar contagem$/)).toHaveLength(0);
  });
});
