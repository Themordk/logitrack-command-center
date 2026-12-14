import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { TooltipProvider } from "@/components/ui/tooltip";
Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true });

const mocks = vi.hoisted(() => ({ rpc: vi.fn(), navegar: vi.fn(), pode: true, toast: { success: vi.fn(), error: vi.fn(), warning: vi.fn() } }));
vi.mock("@/integrations/supabase/client", () => ({ supabase: { rpc: mocks.rpc, from: vi.fn() } }));
vi.mock("@/contexts/PermissionsContext", () => ({ usePermissions: () => ({ can: () => mocks.pode }) }));
vi.mock("@/contexts/TenantContext", () => ({ useTenant: () => ({ armazemId: "arm1", armazemNome: "Armazém 01" }) }));
vi.mock("sonner", () => ({ toast: mocks.toast }));

import { AbastecimentoPage } from "@/pages/AbastecimentoPage";
import { AbastecimentoGeracaoPage } from "@/pages/AbastecimentoGeracaoPage";
import { guardarPedidoGeracao } from "@/lib/abastecimentoExibicao";

const sugerido = (picking: string, extra: Record<string, unknown> = {}) => ({
  ordem: 1, produto_id: "p1", sku: "4800094", descricao: "Parafuso 8 mm", picking_endereco_id: picking, picking: `PK-${picking}`,
  prioridade: "NORMAL", saldo_picking: 2, est_minimo: 5, est_maximo: 40, a_caminho: 0, demanda: 0, alvo: 38,
  origem_endereco_id: "o1", origem: "R05-P01-N01-A01", origem_nivel: 1, hu_id: "h1", hu: "HU-000000113", lote: null, validade: null,
  quantidade: 36, unidade: "CAIXA", fator: 12, caixas: 3, caminho: "NO_LUGAR", exige_empilhadeira: false, modo_execucao: "DIRETO", motivo: null,
  ...extra,
});

let raiz: Root | undefined;
let container: HTMLDivElement;
async function montar(no: React.ReactNode) {
  container = document.createElement("div"); document.body.append(container);
  raiz = createRoot(container);
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  await act(async () => { raiz?.render(<QueryClientProvider client={qc}><TooltipProvider>{no}</TooltipProvider></QueryClientProvider>); });
}
async function esperar(cond: () => boolean) {
  for (let i = 0; i < 80 && !cond(); i++) await act(async () => { await new Promise((r) => setTimeout(r, 5)); });
}
const texto = () => (document.body.textContent || "").replace(/ /g, " ");
const botao = (re: RegExp) => Array.from(document.querySelectorAll("button")).find((b) => re.test((b.textContent || "").trim()));
const clicar = async (b?: Element) => {
  expect(b).toBeTruthy();
  await act(async () => { (b as HTMLButtonElement).click(); });
  for (let i = 0; i < 6; i++) await act(async () => { await Promise.resolve(); });
};

describe("Abastecimento na web", () => {
  beforeEach(() => {
    mocks.pode = true;
    mocks.navegar.mockReset();
    sessionStorage.clear();
    mocks.rpc.mockReset().mockImplementation(async (nome: string) => {
      if (nome === "rpc_abastecimento_painel") return { data: { sucesso: true, dados: {
        indicadores: { documentos_abertos: 1, tarefas_abertas: 4, aguardando_descida: 0, prontas: 3, aguardando_devolucao: 1, hus_staging: 0,
          hus_staging_atencao: 0, hus_staging_atrasadas: 0, pct_hu_inteira_7d: 62.5, posicoes_liberadas_hoje: 2, necessidades: 38,
          hus_abertas_pulmao: 5, modo: "DIRETO", staging: null, prazo_staging_min: 60 },
        total: 1, documentos: [{ id: "d1", tipo: "CORRETIVO", status: "EM_EXECUCAO", criado_em: "2026-12-11T12:00:00Z", criado_por: "Izaias",
          finalizado_em: null, observacao: null, total_itens: 120, tarefas: 4, concluidas: 1, abertas: 3, aguardando_devolucao: 1 }] } }, error: null };
      if (nome === "rpc_abastecimento_necessidades") return { data: { sucesso: true, dados: { prontos: 2, sem_saldo_pulmao: 35,
        por_regra: [{ motivo: "Lote diferente do picking", pickings: 2 }, { motivo: "Picking bloqueado", pickings: 1 }] } }, error: null };
      if (nome === "rpc_abastecimento_fila") return { data: { sucesso: true, dados: { total: 1, linhas: [{ picking_endereco_id: "pk1", produto_id: "p1",
        prioridade: "ALTA", saldo: 2, minimo: 5, maximo: 40, a_caminho: 0, alvo: 38, demanda: 0, com_origem: true, sem_origem: false, origens: 2,
        hu_inteira: false, motivo_sem_origem: null, motivo: null, sku: "4800094", descricao: "Parafuso 8 mm", picking: "R01-P01-N01-A01" }] } }, error: null };
      if (nome === "rpc_abastecimento_simular") return { data: { sucesso: true, dados: {
        itens: [sugerido("pk1"), sugerido("pk2", { ordem: 2, sku: "4800130" })],
        sem_origem: [{ produto_id: "p3", picking_endereco_id: "pk3", sku: "4800999", picking: "R02-P01-N01-A01", quantidade: 10, motivo: "Sem saldo no pulmão" },
                     { produto_id: "p4", picking_endereco_id: "pk4", sku: "4800888", picking: "R03-P01-N01-A01", quantidade: 4, motivo: "Picking bloqueado" }],
        resumo: { pickings: 2, tarefas: 2, unidades: 72, hu_inteira: 0, com_empilhadeira: 0, sem_origem: 1 },
        config: { modo: "DIRETO", staging: null, prazo_staging_min: 60 } } }, error: null };
      if (nome === "rpc_abastecimento_operadores") return { data: { sucesso: true, dados: [] }, error: null };
      if (nome === "rpc_abastecimento_gerar") return { data: { sucesso: true, codigo: "ABASTECIMENTO_GERADO", mensagem: "1 tarefa(s) de abastecimento gerada(s).",
        dados: { abastecimento_id: "novo", total_tarefas: 1, itens: [], sem_origem: [], mudancas: [{ picking_endereco_id: "pk1", picking: "PK-pk1", simulado: 36, gerado: 24 }] } }, error: null };
      return { data: { sucesso: true, dados: {} }, error: null };
    });
  });
  afterEach(() => { act(() => raiz?.unmount()); container?.remove(); document.body.innerHTML = ""; });

  it("painel: sem lista de pickings; prontos, sem saldo e regra do picking vêm do resumo", async () => {
    await montar(<AbastecimentoPage onNavigate={mocks.navegar} />);
    await esperar(() => texto().includes("Prontos para abastecer2") && texto().includes("Izaias"));
    const t = texto();
    expect(t).toContain("Armazém 01 · modo direto ao picking");
    expect(t).toContain("35 sem saldo no pulmão");
    expect(t).toContain("3 pickings não entram por regra do picking: 2 lote diferente do picking, 1 picking bloqueado.");
    expect(t).toContain("HUs a devolver1");
    expect(t).not.toContain("R01-P01-N01-A01");
    expect(mocks.rpc).not.toHaveBeenCalledWith("rpc_abastecimento_fila", expect.anything());
    expect(mocks.rpc).toHaveBeenCalledWith("rpc_abastecimento_necessidades", { p_armazem_id: "arm1" });
    await clicar(botao(/^Gerar abastecimento$/));
    expect(mocks.navegar).toHaveBeenCalledWith("/atividades/abastecimento/gerar");
  });

  it("geração: desmarcar um picking, gerar com o esperado e mostrar o que mudou", async () => {
    guardarPedidoGeracao({ tipo: "CORRETIVO", pickings: [] });
    await montar(<AbastecimentoGeracaoPage onNavigate={mocks.navegar} />);
    await esperar(() => texto().includes("PK-pk2"));
    expect(texto()).toContain("Sem saldo no pulmão1");
    expect(texto()).not.toContain("R02-P01-N01-A01");
    expect(texto()).toContain("1 picking não entra por regra do picking: 1 picking bloqueado.");
    expect(texto()).toContain("3 cx · 36 un.");
    const marcar = document.querySelector('[aria-label="Marcar PK-pk2"]') as HTMLButtonElement;
    await clicar(marcar);
    await clicar(botao(/^Gerar 1 tarefa$/));
    const chamada = mocks.rpc.mock.calls.find((c) => c[0] === "rpc_abastecimento_gerar");
    expect(chamada?.[1]).toMatchObject({ p_armazem_id: "arm1", p_tipo: "CORRETIVO", p_pickings: ["pk1"], p_esperado: [{ picking_endereco_id: "pk1", quantidade: 36 }] });
    await esperar(() => texto().includes("Mudou desde a simulação"));
    expect(texto()).toContain("simulado 36 · gerado 24");
    await clicar(botao(/^Ver tarefas$/));
    expect(mocks.navegar).toHaveBeenCalledWith("/atividades/abastecimento/novo/tarefas");
  });
});
