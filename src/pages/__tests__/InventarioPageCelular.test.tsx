import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { TooltipProvider } from "@/components/ui/tooltip";
Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true });

const mocks = vi.hoisted(() => ({ consultas: [] as Array<[string, unknown[]]>, navegar: vi.fn() }));

/** Query builder do PostgREST: grava cada filtro e devolve uma página com dois inventários. */
function construtor() {
  const linhas = [
    { id: "i1", numero_inventario: 132, tipo_inventario: "PRODUTO", tipo_execucao: "ATUALIZACAO", descricao: "testando", status: "EM_CONTAGEM",
      criado_em: "2026-12-08T12:00:00Z", criado_por_nome: "Izaias", total_itens: 2, total_divergencias: 0, acuracidade: 0,
      dias_aberto: 0, prazo_alerta_dias: 7, prazo_excedido: false, modalidade_apuracao: "SALDO", integracao_status: null },
    { id: "i2", numero_inventario: 101, tipo_inventario: "PRODUTO", tipo_execucao: "ATUALIZACAO", descricao: "TESTE", status: "FINALIZADO",
      criado_em: "2026-12-08T12:00:00Z", criado_por_nome: "Izaias", total_itens: 1, total_divergencias: 1, acuracidade: 0,
      dias_aberto: 0, prazo_alerta_dias: 7, prazo_excedido: false, modalidade_apuracao: null, integracao_status: "erro" },
  ];
  const b: Record<string, unknown> = {};
  for (const m of ["select", "eq", "order", "range", "gte", "lte", "in"]) {
    b[m] = (...args: unknown[]) => { mocks.consultas.push([m, args]); return b; };
  }
  b.then = (ok: (v: unknown) => unknown) => Promise.resolve({ data: linhas, error: null, count: 2 }).then(ok);
  return b;
}

vi.mock("@/integrations/supabase/client", () => ({ supabase: { from: () => construtor(), rpc: vi.fn() } }));
vi.mock("@/contexts/PermissionsContext", () => ({ usePermissions: () => ({ can: () => true }) }));
vi.mock("@/contexts/TenantContext", () => ({ useTenant: () => ({ tenantId: "t1", empresaId: "e1", armazemId: "a1", armazemNome: "Armazém 01" }) }));
vi.mock("sonner", () => ({ toast: { success: vi.fn(), error: vi.fn() } }));

import { InventarioPage } from "@/pages/InventarioPage";

const larguraOriginal = window.innerWidth;
const definirLargura = (w: number) => Object.defineProperty(window, "innerWidth", { configurable: true, writable: true, value: w });
let root: Root; let el: HTMLDivElement;
const texto = () => document.body.textContent?.replace(/ /g, " ") ?? "";
const botao = (rotulo: string) => [...document.querySelectorAll("button")].find((b) => b.textContent?.trim() === rotulo) as HTMLButtonElement | undefined;
const esperar = async () => { await act(async () => { await new Promise((r) => setTimeout(r, 0)); }); };

describe("Inventários · celular", () => {
  beforeEach(async () => {
    definirLargura(360);
    mocks.consultas.length = 0;
    mocks.navegar.mockReset();
    el = document.createElement("div");
    document.body.appendChild(el);
    root = createRoot(el);
    const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    await act(async () => {
      root.render(<QueryClientProvider client={qc}><TooltipProvider><InventarioPage onNavigate={mocks.navegar} /></TooltipProvider></QueryClientProvider>);
    });
    await esperar();
  });
  afterEach(() => { act(() => root.unmount()); el.remove(); definirLargura(larguraOriginal); });

  it("recolhe os filtros, mostra o status em chips e um cartão por inventário", async () => {
    expect(botao("Filtros")).toBeTruthy();
    expect(document.getElementById("inv-de")).toBeNull();
    expect(document.querySelector("[aria-label='Filtrar por status']")).toBeTruthy();
    expect(texto()).toContain("Nº 132");
    expect(texto()).toContain("Erro no ERP");
    await act(async () => { botao("Filtros")!.click(); });
    expect(document.getElementById("inv-de")).toBeTruthy();
  });

  it("filtra pelo chip de status e abre o acompanhamento ao tocar no cartão", async () => {
    await act(async () => { botao("Finalizado")!.click(); });
    await esperar();
    expect(mocks.consultas.some(([m, a]) => m === "eq" && a[0] === "status" && a[1] === "FINALIZADO")).toBe(true);
    const cartao = document.querySelector("article[aria-label^='Inventário 132']") as HTMLElement;
    await act(async () => { cartao.click(); });
    expect(mocks.navegar).toHaveBeenCalledWith("/atividades/inventario/i1/acompanhamento?numero=132");
  });
});
