import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { fireEvent, render, screen, waitFor, within } from "@testing-library/react";

const rpc = vi.fn();
const toastError = vi.fn();

// Cadeia do supabase.from(...).select().eq()...order() que resolve com lista vazia
function consultaVazia() {
  const q: Record<string, unknown> = {};
  for (const m of ["select", "eq", "order"]) q[m] = () => q;
  q.then = (ok: (v: { data: unknown[] }) => unknown) => Promise.resolve(ok({ data: [] }));
  return q;
}

vi.mock("@/integrations/supabase/client", () => ({
  supabase: { rpc: (...a: unknown[]) => rpc(...a), from: () => consultaVazia() },
}));
vi.mock("@/contexts/TenantContext", () => ({
  useTenant: () => ({ tenantId: "t1", empresaId: "e1", empresaVersion: 1, usuarioNome: "QA" }),
}));
vi.mock("sonner", () => ({ toast: { error: (...a: unknown[]) => toastError(...a), success: vi.fn() } }));

import { CurvaAbcReportPage } from "../CurvaAbcReportPage";

const resumo = (exibidos: number, total: number) => ({
  criterio: "QUANTIDADE", limite_a: 0.8, limite_b: 0.95, data_inicio: "2026-11-04", data_fim: "2026-12-04",
  fuso: "America/Fortaleza", armazem_id: null, total_skus: total, total_metrica: 10, total_qtd_saida: 10,
  total_qtd_estornada: 0, skus_100_estornados: 0, total_valor_saida: 0, total_acessos: 1, skus_sem_custo: 0,
  skus_exibidos: exibidos,
  classes: { A: { skus: 1, metrica: 8, participacao: 0.8 }, B: { skus: 1, metrica: 1.5, participacao: 0.15 }, C: { skus: total - 2, metrica: 0.5, participacao: 0.05 } },
});

const item = {
  posicao: 3, produto_id: "p3", sku: "SKU3", descricao: "Produto 3", referencia: "REF3", marca: "M", grupo_id: null, subgrupo_id: null,
  preco_custo: 1, qtd_saida: 1, qtd_estornada: 0, acessos: 1, valor_saida: 1, participacao: 0.1, acumulado: 0.9,
  saldo_atual: 0, classe: "B",
};

const campoDe = () => screen.getByLabelText("Saldo atual de");
const campoAte = () => screen.getByLabelText("Saldo atual até");
const gerar = () => fireEvent.click(screen.getByRole("button", { name: /gerar relatório/i }));

describe("Curva ABC · filtro de saldo atual na tela", () => {
  beforeEach(() => {
    rpc.mockReset();
    toastError.mockReset();
  });

  it("mostra o campo com De e Até", () => {
    render(<CurvaAbcReportPage />);
    expect(screen.getByText("Saldo atual (un)")).toBeInTheDocument();
    expect(campoDe()).toHaveAttribute("placeholder", "De");
    expect(campoAte()).toHaveAttribute("placeholder", "Até");
  });

  it("só zerados: envia 0 a 0, mostra 'Zerado' nos filtros e quantos SKUs estão exibidos", async () => {
    rpc.mockResolvedValueOnce({ data: { resumo: resumo(1, 10), itens: [item] }, error: null });
    render(<CurvaAbcReportPage />);

    fireEvent.change(campoDe(), { target: { value: "0" } });
    fireEvent.change(campoAte(), { target: { value: "0" } });
    gerar();

    await waitFor(() => expect(rpc).toHaveBeenCalledTimes(1));
    expect(rpc).toHaveBeenCalledWith("rpc_relatorio_curva_abc", expect.objectContaining({ p_saldo_min: 0, p_saldo_max: 0 }));
    expect(await screen.findByText(/Zerado/)).toBeInTheDocument();
    expect(screen.getByText(/Exibindo 1 de 10 SKUs/)).toBeInTheDocument();
  });

  it("1 ou 2 unidades: envia 1 a 2; vazio vira sem limite", async () => {
    rpc.mockResolvedValue({ data: { resumo: resumo(10, 10), itens: [] }, error: null });
    render(<CurvaAbcReportPage />);

    fireEvent.change(campoDe(), { target: { value: "1" } });
    fireEvent.change(campoAte(), { target: { value: "2" } });
    gerar();
    await waitFor(() => expect(rpc).toHaveBeenCalledTimes(1));
    expect(rpc).toHaveBeenLastCalledWith("rpc_relatorio_curva_abc", expect.objectContaining({ p_saldo_min: 1, p_saldo_max: 2 }));

    // depois de gerar os filtros ficam recolhidos: reabre para mudar a faixa
    expect(screen.getByText("Mostrar")).toBeInTheDocument();
    fireEvent.click(screen.getByText("Mostrar"));
    fireEvent.change(campoDe(), { target: { value: "" } });
    gerar();
    await waitFor(() => expect(rpc).toHaveBeenCalledTimes(2));
    expect(rpc).toHaveBeenLastCalledWith("rpc_relatorio_curva_abc", expect.objectContaining({ p_saldo_min: null, p_saldo_max: 2 }));
    expect(screen.queryByText(/Exibindo/)).not.toBeInTheDocument();
  });

  it("De maior que Até: avisa na tela e não chama o banco", async () => {
    render(<CurvaAbcReportPage />);
    fireEvent.change(campoDe(), { target: { value: "3" } });
    fireEvent.change(campoAte(), { target: { value: "1" } });
    gerar();

    await waitFor(() => expect(toastError).toHaveBeenCalled());
    expect(toastError.mock.calls[0][0]).toMatch(/menor ou igual/);
    expect(rpc).not.toHaveBeenCalled();
  });

  it("Limpar apaga a faixa de saldo", () => {
    render(<CurvaAbcReportPage />);
    fireEvent.change(campoDe(), { target: { value: "1" } });
    fireEvent.change(campoAte(), { target: { value: "2" } });
    fireEvent.click(screen.getByRole("button", { name: /limpar/i }));
    expect(campoDe()).toHaveValue(null);
    expect(campoAte()).toHaveValue(null);
  });

  it("erro do banco CURVA_ABC_SALDO_INVALIDO vira mensagem em português", async () => {
    rpc.mockResolvedValueOnce({ data: null, error: { hint: "CURVA_ABC_SALDO_INVALIDO", message: "x" } });
    render(<CurvaAbcReportPage />);
    fireEvent.change(campoDe(), { target: { value: "0" } });
    gerar();
    await waitFor(() => expect(toastError).toHaveBeenCalled());
    expect(toastError.mock.calls[0][0]).toMatch(/Faixa de saldo inválida/);
  });
});

describe("Curva ABC · lista no celular", () => {
  const larguraOriginal = window.innerWidth;
  const definirLargura = (w: number) =>
    Object.defineProperty(window, "innerWidth", { configurable: true, writable: true, value: w });

  beforeEach(() => {
    rpc.mockReset();
    definirLargura(375);
  });
  afterEach(() => definirLargura(larguraOriginal));

  it("mostra um cartão por SKU com classe, métricas e saldo crítico em destaque", async () => {
    rpc.mockResolvedValueOnce({
      data: { resumo: resumo(2, 10), itens: [{ ...item, posicao: 6, sku: "611", classe: "A", saldo_atual: 0, valor_saida: 6300, qtd_saida: 20 }, { ...item, posicao: 9, sku: "700", classe: "C", saldo_atual: 3 }] },
      error: null,
    });
    const { container } = render(<CurvaAbcReportPage />);
    gerar();

    const cartao = await screen.findByRole("article", { name: "SKU 611, classe A" });
    expect(container.querySelector("table")).toBeNull();
    expect(screen.getByText("Mostrar")).toBeInTheDocument(); // filtros recolhidos depois de gerar
    expect(within(cartao).getByText("6º")).toBeInTheDocument();
    expect(within(cartao).getByText("Ref. REF3")).toHaveClass("font-mono");
    expect(within(cartao).getByText("Qtd. saída")).toBeInTheDocument();
    expect(within(cartao).getByText("20")).toBeInTheDocument();
    expect(within(cartao).getByText(/R\$\s?6\.300,00/)).toBeInTheDocument();
    expect(within(cartao).getByText("0")).toHaveClass("text-danger");
    expect(screen.getByRole("article", { name: "SKU 700, classe C" })).toBeInTheDocument();
    expect(screen.getByRole("combobox", { name: "Ordenar por" })).toBeInTheDocument();
    // percentuais em pt-BR e artigo certo no card da classe
    expect(screen.getByText("80,00% da quantidade")).toBeInTheDocument();
    expect(within(cartao).getByText(/Particip\. 10,00% · Acum\. 90,00%/)).toBeInTheDocument();
  });
});
