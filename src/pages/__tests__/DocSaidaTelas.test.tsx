import { afterEach, describe, expect, it, vi } from "vitest";
import { render, screen, within } from "@testing-library/react";

const DOC = {
  id: "d0", numero_pedido: 98765, data_emissao: "2026-12-01", status: 1, valor_pedido: 600, observacao: null,
  vendedor: "Ana", transportador: null, parceiro_id: "p", tipo_pedido_id: "ts1", rota_id: null,
};
const UM: Record<string, unknown> = {
  documento_saida: DOC,
  parceiro: { razaosocial: "DISTRIBUIDORA NORDESTE LTDA", cnpj: "06199813000123" },
  tipo_saida: { descricao: "Venda balcão" },
};
const VARIOS: Record<string, unknown[]> = {
  documento_saida_item: [{ id: "i1", produto_id: "p1", quantidade: 12, valor_unit: 50, valor_total: 600 }],
  produto: [{ id: "p1", sku: "6117", descricao: "SENSOR DE NOX" }],
  documento_saida_item_lote: [{ id: "l1", documento_saida_item_id: "i1", lote: "L2611", validade: "2027-06-30", fabricacao: null, serie: null, quantidade: 12 }],
};
function consulta(t: string) {
  const q: Record<string, unknown> = {};
  for (const m of ["select", "eq", "order", "in", "limit"]) q[m] = () => q;
  q.single = () => Promise.resolve({ data: UM[t] ?? null, error: null });
  q.maybeSingle = q.single;
  q.then = (ok: (v: unknown) => unknown) => Promise.resolve(ok({ data: VARIOS[t] ?? [], error: null }));
  return q;
}
vi.mock("@/integrations/supabase/client", () => ({ supabase: { from: (t: string) => consulta(t), rpc: vi.fn() } }));
vi.mock("@/contexts/TenantContext", () => ({ useTenant: () => ({ tenantId: "t1", empresaId: "e1", empresaVersion: 1 }) }));
vi.mock("sonner", () => ({ toast: { success: vi.fn(), error: vi.fn() } }));
vi.mock("@/components/movimentos/DocumentosRemovidosBloco", () => ({ HistoricoMovimentosCard: () => null }));
vi.mock("@/pages/integracao/eventos-documento/components/EventosIntegracaoDocumentoCard", () => ({ EventosIntegracaoDocumentoCard: () => null }));
vi.mock("@/components/parceiro/ParceiroSearchInput", () => ({ ParceiroSearchInput: () => <input aria-label="Parceiro" /> }));
vi.mock("@/components/produto/ProdutoSearchInput", () => ({ ProdutoSearchInput: () => <input aria-label="Produto" /> }));
vi.mock("@/components/situacao/SituacaoPedidoCard", () => ({ SituacaoPedidoCard: () => null }));
vi.mock("@/pages/DocSaidaNfTab", () => ({ DocSaidaNfTab: () => null }));

import { DocSaidaDetalhePage } from "@/pages/DocSaidaDetalhePage";
import { CadastroDocSaidaPage } from "@/pages/CadastroDocSaidaPage";

const definirLargura = (w: number) =>
  Object.defineProperty(window, "innerWidth", { configurable: true, writable: true, value: w });
const larguraOriginal = window.innerWidth;
afterEach(() => definirLargura(larguraOriginal));

describe("Detalhe do documento de saída", () => {
  it("no celular mostra itens e lotes em cartões; em onda é info", async () => {
    definirLargura(375);
    const { container } = render(<DocSaidaDetalhePage documentoId="d0" onBack={vi.fn()} />);
    const item = await screen.findByRole("article", { name: "SKU 6117" });
    expect(container.querySelector("table")).toBeNull();
    expect(within(item).getByText("L2611")).toHaveClass("font-mono");
    expect(screen.getByText("Em onda").className).toMatch(/info/);
    expect(screen.getByRole("tab", { name: "Itens (1)" })).toBeInTheDocument();
  });

  it("no desktop mantém a tabela de itens", async () => {
    definirLargura(1280);
    render(<DocSaidaDetalhePage documentoId="d0" onBack={vi.fn()} />);
    expect((await screen.findAllByRole("table")).length).toBeGreaterThan(0); // itens + lotes
    expect(screen.queryByRole("article", { name: "SKU 6117" })).toBeNull();
  });
});

describe("Novo documento de saída", () => {
  it("no celular o botão de salvar fica preso à base", () => {
    definirLargura(375);
    render(<CadastroDocSaidaPage onBack={vi.fn()} />);
    const barra = screen.getByRole("region", { name: "Salvar documento" });
    expect(within(barra).getByRole("button", { name: "Salvar documento" })).toBeInTheDocument();
    expect(screen.getAllByRole("button", { name: "Salvar documento" })).toHaveLength(1);
  });

  it("no desktop o botão de salvar fica no cabeçalho", () => {
    definirLargura(1280);
    render(<CadastroDocSaidaPage onBack={vi.fn()} />);
    expect(screen.queryByRole("region", { name: "Salvar documento" })).toBeNull();
    expect(screen.getByRole("button", { name: "Salvar documento" })).toBeInTheDocument();
  });
});
