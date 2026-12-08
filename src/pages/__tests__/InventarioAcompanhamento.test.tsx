import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { TooltipProvider } from "@/components/ui/tooltip";
Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true });

const mocks = vi.hoisted(() => ({ rpc: vi.fn(), navegar: vi.fn(), pode: true, canal: { on: vi.fn(), subscribe: vi.fn() } }));
vi.mock("@/integrations/supabase/client", () => ({
  supabase: {
    rpc: mocks.rpc, from: vi.fn(),
    channel: () => mocks.canal,
    removeChannel: vi.fn(),
  },
}));
vi.mock("@/contexts/PermissionsContext", () => ({ usePermissions: () => ({ can: () => mocks.pode }) }));
vi.mock("@/contexts/TenantContext", () => ({ useTenant: () => ({ tenantId: "t1", empresaId: "e1" }) }));
vi.mock("sonner", () => ({ toast: { success: vi.fn(), error: vi.fn() } }));

import { InventarioAcompanhamentoPage } from "@/pages/InventarioAcompanhamentoPage";

const estado = (status: string) => ({
  recebendo_contagem: status === "EM_CONTAGEM", em_contagem: status === "EM_CONTAGEM", em_apuracao: status === "EM_APURACAO",
  aberto: status === "EM_CONTAGEM" || status === "EM_APURACAO", finalizado: status === "FINALIZADO",
});

const acompanhamento = (status = "EM_CONTAGEM", extra: Record<string, unknown> = {}) => ({
  sucesso: true, codigo: "OK", dados: {
    inventario: {
      id: "i1", numero: 244, descricao: "Filtros", status, tipo_inventario: "GRUPO_PRODUTO", tipo_execucao: "ATUALIZACAO",
      escopo: { tipo: "GRUPO_PRODUTO", rotulo: "Filtros automotivos" }, armazem: "Armazém 01", modalidade_apuracao: "SALDO",
      tolerancia_pct: 0, tolerancia_unidades: 0, permite_mesmo_operador_recontagem: false, criado_em: "2026-12-07T12:00:00Z",
      criado_por: "Izaias", iniciado_em: null, contagem_encerrada_em: status === "EM_APURACAO" ? "2026-12-07T18:02:00Z" : null,
      contagem_encerrada_por: null, observacao: null,
    },
    progresso: { esperados: 150, concluidos: 128, em_contagem: 2, para_recontar: 3, com_diferenca: 2, falta_contar: 15, pct_concluido: 85.3 },
    fila: {
      ordem: "VALOR", total: 2, itens: 3, enderecos: [
        { endereco_id: "E1", rotulo: "R04-P02-N03-A104", rodada_atual: 2, ultimo_operador: "Paulo Feitosa", itens: 2, valor: -42.3, pode_recontar: true,
          itens_lista: [{ sku: "4800094", descricao: "Parafuso 8 mm", saldo_sistema: 40, contado: 34, diferenca: -6, valor: -45 },
                        { sku: "4800130", descricao: "Porca 8 mm", saldo_sistema: 12, contado: 13, diferenca: 1, valor: 2.7 }] },
        { endereco_id: "E2", rotulo: "R07-P01-N01-A02", rodada_atual: 1, ultimo_operador: "José Pereira", itens: 1, valor: -3.15, pode_recontar: true,
          itens_lista: [{ sku: "4800120", descricao: "Arruela", saldo_sistema: 5, contado: 0, diferenca: -5, valor: -3.15 }] },
      ],
    },
    coletor: [{ endereco_id: "E3", rotulo: "R01-P01-N01-A01", operador: "Pedro Souza", aberto_por_mim: false,
                aberto_em: "2026-12-07T17:59:00Z", rodada: 1, leituras: 3 }],
    para_finalizar: { diferencas_enderecos: 2, diferencas_itens: 3, esperando_recontagem_enderecos: 0, esperando_recontagem_itens: 0,
                      abertos_no_coletor: 0, saldo_sem_contar_enderecos: 15, saldo_sem_contar_skus: 20, pede_motivo: true, pode_finalizar: false },
    resultado: null, erp: null, estado: estado(status), gerado_em: "2026-12-07T18:05:00Z", ...extra,
  },
});

const lista = {
  sucesso: true, codigo: "OK", dados: {
    inventario: { id: "i1", numero: 244, status: "EM_CONTAGEM" },
    cards: {}, total: 1, limite: 50, offset: 0,
    enderecos: [{ endereco_id: "E9", codigo: 1, descricao: "R09-P01-N01-A01", situacao: "FALTA_CONTAR", rodada_atual: null, proxima_rodada: null,
                  operador_aberto: null, aberto_em: null, operadores: [], itens: 2, itens_divergentes: 0, itens_pendentes: 0,
                  ultimo_fechamento: null, pode_aceitar: false, pode_recontar: false, pode_fechar: false, pode_reabrir: false }],
  },
};

let raiz: Root | undefined;
let container: HTMLDivElement;
let resposta: unknown;

async function montar() {
  container = document.createElement("div"); document.body.append(container);
  raiz = createRoot(container);
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  await act(async () => {
    raiz?.render(
      <QueryClientProvider client={qc}><TooltipProvider>
        <InventarioAcompanhamentoPage onNavigate={mocks.navegar} inventarioId="i1" numeroInventario={244} />
      </TooltipProvider></QueryClientProvider>,
    );
  });
  await esperar(() => (container.textContent || "").includes("R09-P01-N01-A01"));
}
async function esperar(cond: () => boolean) {
  for (let i = 0; i < 60 && !cond(); i++) {
    await act(async () => { await new Promise((r) => setTimeout(r, 5)); });
  }
}
const texto = () => (document.body.textContent || "").replace(/\u00a0/g, " ");
const botoes = (re: RegExp) => Array.from(document.querySelectorAll("button")).filter((b) => re.test(b.textContent || ""));
const clicar = async (b?: Element) => {
  expect(b).toBeTruthy();
  await act(async () => { (b as HTMLButtonElement).click(); });
  for (let i = 0; i < 3; i++) await act(async () => { await Promise.resolve(); });
};

describe("Acompanhamento do inventário", () => {
  beforeEach(() => {
    mocks.pode = true;
    resposta = acompanhamento();
    mocks.canal.on.mockReset().mockReturnValue(mocks.canal);
    mocks.canal.subscribe.mockReset().mockReturnValue(mocks.canal);
    mocks.rpc.mockReset().mockImplementation(async (nome: string) => {
      if (nome === "rpc_inventario_acompanhamento") return { data: resposta, error: null };
      if (nome === "rpc_inventario_apuracao") return { data: lista, error: null };
      if (nome === "rpc_inventario_apuracao_decidir") return { data: { sucesso: true, codigo: "APURACAO_DECIDIDA", mensagem: "2 endereço(s) aceitos." }, error: null };
      return { data: { sucesso: true }, error: null };
    });
  });
  afterEach(() => { act(() => raiz?.unmount()); container?.remove(); document.body.innerHTML = ""; });

  it("em contagem: progresso, fila com a diferença na linha, coletor e uma ação principal", async () => {
    await montar();
    const t = texto();
    expect(t).toContain("Inventário nº 244");
    expect(t).toContain("128 de 150 endereços concluídos · 85,3%");
    expect(t).toContain("Precisa de você · 2");
    expect(t).toContain("4800094 Parafuso 8 mm · sistema 40 · contado 34 · −6");
    expect(t).toContain("−R$ 42,30 · 2ª contagem · Paulo Feitosa");
    expect(t).toContain("Agora no coletor · 1");
    expect(t).toContain("Pedro Souza · há 6 min · 3 leituras");
    expect(t).toContain("Falta contar");
    // ação principal: no cabeçalho e no rodapé do celular, e só ela
    expect(botoes(/^Encerrar contagem$/).length).toBe(2);
    expect(botoes(/^Finalizar$/).length).toBe(0);
    // tempo real ligado só nas rodadas deste inventário
    expect(mocks.canal.on).toHaveBeenCalledWith("postgres_changes",
      expect.objectContaining({ table: "inventario_endereco_rodada", filter: "inventario_id=eq.i1" }), expect.any(Function));
    expect(mocks.rpc).toHaveBeenCalledWith("rpc_inventario_acompanhamento", { p_inventario_id: "i1", p_ordem: "VALOR" });
  });

  it("aceitar todos os selecionados manda os endereços de uma vez", async () => {
    await montar();
    const todos = document.querySelector('[aria-label="Selecionar todos"]');
    await clicar(todos as Element);
    await clicar(botoes(/^Aceitar \(2\)$/)[0]);
    const motivo = document.querySelector("textarea") as HTMLTextAreaElement;
    expect(motivo).toBeTruthy();
    await act(async () => {
      const set = Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, "value")?.set;
      set?.call(motivo, "Diferença conferida no local");
      motivo.dispatchEvent(new Event("input", { bubbles: true }));
    });
    await clicar(botoes(/^Aceitar contagem$/)[0]);
    await esperar(() => mocks.rpc.mock.calls.some((c) => c[0] === "rpc_inventario_apuracao_decidir"));
    const chamada = mocks.rpc.mock.calls.find((c) => c[0] === "rpc_inventario_apuracao_decidir");
    expect(chamada?.[1]).toMatchObject({ p_acao: "ACEITAR", p_endereco_ids: ["E1", "E2"] });
  });

  it("em apuração: Para finalizar diz o que impede e Finalizar fica desativado", async () => {
    resposta = acompanhamento("EM_APURACAO");
    await montar();
    const t = texto();
    expect(t).toContain("Para finalizar");
    expect(t).toContain("Impede finalizar");
    expect(t).toContain("Pede motivo ao finalizar");
    expect(t).not.toContain("Agora no coletor");
    const finalizar = botoes(/^Finalizar$/);
    expect(finalizar.length).toBeGreaterThan(0);
    expect(finalizar.every((b) => (b as HTMLButtonElement).disabled)).toBe(true);
    expect(t).toContain("Decida as diferenças para liberar.");
    expect(mocks.canal.on).not.toHaveBeenCalled();
  });

  it("finalizado: resultado em unidades e R$, linha do ERP e Enviar ao ERP como ação principal", async () => {
    resposta = acompanhamento("FINALIZADO", {
      resultado: { itens_contados: 3, itens_com_ajuste: 2, unidades_sobra: 1, unidades_falta: 2, valor_sobra: 5.5, valor_falta: 11, acuracidade: 97.4 },
      erp: { elegivel: true, status: "erro", mensagem: "Produto bloqueado no ERP.", atualizado_em: "2026-12-07T18:10:00Z" },
      fila: { ordem: "VALOR", total: 0, itens: 0, enderecos: [] }, coletor: [],
    });
    await montar();
    const t = texto();
    expect(t).toContain("97,4%");
    expect(t).toContain("−R$ 11,00");
    expect(t).toContain("+R$ 5,50");
    expect(t).toContain("Integração com o ERP");
    expect(t).toContain("Erro no ERP");
    expect(t).not.toContain("Precisa de você");
    expect(botoes(/^Enviar ao ERP$/).length).toBe(2);
  });

  it("menu do inventário: sem a tela anterior; aceitar todas as diferenças vai sem lista de endereços", async () => {
    await montar();
    const menu = document.querySelector('[aria-label="Mais ações do inventário"]') as HTMLElement;
    await act(async () => {
      menu.dispatchEvent(new MouseEvent("pointerdown", { bubbles: true, button: 0, ctrlKey: false }));
    });
    await esperar(() => texto().includes("Aceitar todas as diferenças"));
    expect(texto()).not.toContain("Abrir a tela anterior");
    expect(texto()).toContain("Recontar todas as diferenças");
    const item = Array.from(document.querySelectorAll("[role='menuitem']")).find((e) => e.textContent === "Aceitar todas as diferenças");
    await act(async () => { (item as HTMLElement).click(); });
    await esperar(() => !!document.querySelector("#motivo-acao-inventario"));
    const motivo = document.querySelector("#motivo-acao-inventario") as HTMLTextAreaElement;
    await act(async () => {
      Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, "value")?.set?.call(motivo, "Conferido no local");
      motivo.dispatchEvent(new Event("input", { bubbles: true }));
    });
    await clicar(botoes(/^Aceitar contagem$/)[0]);
    await esperar(() => mocks.rpc.mock.calls.some((c) => c[0] === "rpc_inventario_apuracao_decidir"));
    const chamada = mocks.rpc.mock.calls.find((c) => c[0] === "rpc_inventario_apuracao_decidir");
    expect(chamada?.[1]).toMatchObject({ p_acao: "ACEITAR", p_endereco_ids: null });
  });

  it("Abrir endereço: confere o código digitado e abre com o usuário do supervisor", async () => {
    const conferido = { endereco: { id: "E9", codigo: 10234, descricao: "TRANSITO-01", rotulo: "TRANSITO-01" }, situacao: "NAO_CONTADO",
      operador_aberto: null, aberto_por_mim: false, saldo_produtos: 3, saldo_quantidade: 25 };
    const base = mocks.rpc.getMockImplementation();
    mocks.rpc.mockImplementation(async (nome: string, args: Record<string, unknown>) => {
      if (nome === "rpc_inventario_endereco_supervisor_abrir") {
        return args.p_abrir
          ? { data: { sucesso: true, codigo: "ENDERECO_ABERTO", mensagem: "Endereço TRANSITO-01 aberto com o seu usuário.", dados: conferido }, error: null }
          : { data: { sucesso: true, codigo: "ENDERECO_CONFERIDO", mensagem: "ok", dados: conferido }, error: null };
      }
      return base?.(nome, args);
    });
    await montar();
    await clicar(botoes(/^Abrir endereço$/)[0]);
    const campo = document.querySelector("#abrir-endereco-codigo") as HTMLInputElement;
    await act(async () => {
      Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")?.set?.call(campo, "10234");
      campo.dispatchEvent(new Event("input", { bubbles: true }));
    });
    await clicar(botoes(/^Conferir$/)[0]);
    await esperar(() => texto().includes("Saldo no sistema: 3 produto(s), 25 UN."));
    expect(mocks.rpc).toHaveBeenCalledWith("rpc_inventario_endereco_supervisor_abrir", { p_inventario_id: "i1", p_endereco_codigo: 10234, p_abrir: false });
    await clicar(botoes(/^Abrir contagem$/)[0]);
    await esperar(() => mocks.rpc.mock.calls.some((c) => c[0] === "rpc_inventario_endereco_supervisor_abrir" && c[1].p_abrir === true));
  });

  it("contagem aberta pelo supervisor: Fechar no coletor; Só fechar vai sem motivo", async () => {
    resposta = acompanhamento("EM_CONTAGEM", {
      coletor: [{ endereco_id: "E3", rotulo: "R01-P01-N01-A01", operador: "Izaias", aberto_por_mim: true, aberto_em: "2026-12-07T18:03:00Z", rodada: 1, leituras: 0 }],
    });
    const base = mocks.rpc.getMockImplementation();
    mocks.rpc.mockImplementation(async (nome: string, args: Record<string, unknown>) =>
      nome === "rpc_inventario_endereco_supervisor"
        ? { data: { sucesso: true, codigo: "ENDERECO_FECHAR", mensagem: "Endereço fechado.", dados: { situacao: "EM_APURACAO" } }, error: null }
        : base?.(nome, args));
    await montar();
    await clicar(botoes(/^Fechar$/)[0]);
    expect(texto()).toContain("Nenhum produto foi lido nesta contagem");
    const so = document.querySelector("input[value='FECHAR']") as HTMLInputElement;
    await act(async () => { so.click(); });
    await clicar(botoes(/^Fechar contagem$/)[0]);
    await esperar(() => mocks.rpc.mock.calls.some((c) => c[0] === "rpc_inventario_endereco_supervisor"));
    const chamada = mocks.rpc.mock.calls.find((c) => c[0] === "rpc_inventario_endereco_supervisor");
    expect(chamada?.[1]).toEqual({ p_inventario_id: "i1", p_endereco_id: "E3", p_acao: "FECHAR", p_motivo: null });
  });

  it("sem permissão de supervisão: vê tudo, sem botões de decisão", async () => {
    mocks.pode = false;
    await montar();
    expect(texto()).toContain("Precisa de você · 2");
    expect(botoes(/^Aceitar$/).length).toBe(0);
    expect(botoes(/^Encerrar contagem$/).length).toBe(0);
    expect(botoes(/^Abrir endereço$/).length).toBe(0);
  });
});
