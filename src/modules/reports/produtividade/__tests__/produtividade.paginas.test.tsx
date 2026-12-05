import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { fireEvent, render, screen, within } from "@testing-library/react";
import type {
  ExecucaoOperador, LmsLinha, LmsTipoLinha, LmsTotal, QualidadeDado, TarefaColaboradorRow, TrocasDono,
} from "../produtividade.service";
import { FAIXAS_PADRAO, tomMeta } from "../produtividadeCalculo";

// Recharts (ResponsiveContainer) precisa de ResizeObserver, que o jsdom não tem
globalThis.ResizeObserver ??= class {
  observe() {}
  unobserve() {}
  disconnect() {}
} as unknown as typeof ResizeObserver;

const fetchLmsMetricas = vi.fn();
const fetchExecucoesOperador = vi.fn();
const fetchTarefasColaborador = vi.fn();

// Cadeia do supabase.from(...) que resolve com lista vazia (armazéns, usuário, tipos de tarefa)
function consultaVazia() {
  const q: Record<string, unknown> = {};
  for (const m of ["select", "eq", "order"]) q[m] = () => q;
  q.maybeSingle = () => Promise.resolve({ data: null });
  q.then = (ok: (v: { data: unknown[] }) => unknown) => Promise.resolve(ok({ data: [] }));
  return q;
}

vi.mock("@/integrations/supabase/client", () => ({
  supabase: { from: () => consultaVazia(), rpc: () => Promise.resolve({ data: null, error: null }) },
}));
vi.mock("@/contexts/TenantContext", () => ({
  useTenant: () => ({ tenantId: "t1", empresaId: "e1", armazemId: null, empresaVersion: 1, usuarioNome: "QA" }),
}));
vi.mock("sonner", () => ({ toast: { error: vi.fn(), success: vi.fn() } }));
vi.mock("@/modules/lms/score/ScoreOperadorCard", () => ({ ScoreOperadorCard: () => null }));
vi.mock("../produtividade.service", async (orig) => ({
  ...(await orig<typeof import("../produtividade.service")>()),
  fetchLmsMetricas: (...a: unknown[]) => fetchLmsMetricas(...a),
  fetchFaixasArmazem: () => Promise.resolve(FAIXAS_PADRAO),
  fetchOperadores: () => Promise.resolve([]),
  fetchTurnos: () => Promise.resolve([]),
  fetchCapturaPeriodo: () => Promise.resolve(null),
  fetchQualidadeDado: () => Promise.resolve(qualidade),
  fetchTrocasDono: () => Promise.resolve(trocas),
  fetchExecucoesOperador: (...a: unknown[]) => fetchExecucoesOperador(...a),
  fetchTarefasColaborador: (...a: unknown[]) => fetchTarefasColaborador(...a),
  fetchIndiretoDetalhe: () => Promise.resolve({ linhas: [], consolidado: { tempo_indireto: 0, indireto_apontado: 0, indireto_cancelada: 0, indireto_esquecida: 0 } }),
}));

import { ProdutividadeDashboardPage } from "../ProdutividadeDashboardPage";
import { ProdutividadeOperadorPage } from "../ProdutividadeOperadorPage";
import { TarefasColaboradorPage } from "../TarefasColaboradorPage";

const linha = (over: Partial<LmsLinha>): LmsLinha => ({
  chave: "u1|2026-12-03", usuario_id: "u1", nome: "Maria Aparecida", data: "2026-12-03", operadores: 1, dias: 1,
  tempo_disponivel: 8 * 3600, tempo_direto: 5 * 3600, tempo_indireto: 1800, tempo_ocioso: 2.5 * 3600,
  indireto_apontado: 1800, indireto_cancelada: 0, indireto_esquecida: 0, tempo_entre_tarefas: 1200,
  tempo_gap: 0, maior_gap: 0, tempo_espera: 0, horas_padrao_seg: 4.6 * 3600,
  utilizacao_pct: 62.5, performance_pct: 92, eficiencia_pct: 57.5, tarefas: 41, canceladas: 2, quantidade: 1234,
  cortes: 0, ocorrencias: 0, execucoes: 41, execucoes_inicio_real: 41, pct_inicio_real: 100, origem: "REAL",
  dias_estimados: 0, fonte_disponivel: null, amostra_suficiente: true, score: 88, score_metas_total: 3, score_metas_contadas: 3,
  ...over,
});

const total: LmsTotal = {
  operadores: 2, dias: 1, tempo_disponivel: 16 * 3600, tempo_direto: 9 * 3600, tempo_indireto: 3600, tempo_ocioso: 6 * 3600,
  indireto_apontado: 3600, indireto_cancelada: 0, indireto_esquecida: 0, tempo_entre_tarefas: 2400,
  horas_padrao_seg: 7 * 3600, tarefas: 70, quantidade: 2000, canceladas: 2, cortes: 1,
  utilizacao_pct: 56.3, performance_pct: 77.8, eficiencia_pct: 43.8, pct_inicio_real: 80, origem: "ESTIMADO",
  dias_estimados: 1, score_medio: 80, operadores_com_score: 2,
};

const tipo: LmsTipoLinha = {
  tipo_tarefa_id: "tt1", codigo: "SEP", descricao: "Separação", unidade_medida: "UN", tarefas: 70, quantidade: 2000,
  tempo_direto: 9 * 3600, horas_padrao_seg: 7 * 3600, uph: 222.2, tarefas_hora: 7.8, performance_pct: 77.8,
  pct_inicio_real: 80, origem: "ESTIMADO",
};

const qualidade: QualidadeDado = {
  metas: { pct_inicio_real_min: 95, fora_de_ordem_max: 0, pct_fora_padrao_max: 5, atribuicoes_abertas_max: 0, limite_duracao_seg: 14400, multiplo_set: 5 },
  total: { execucoes: 70, inicio_real: 56, pct_inicio_real: 80, fora_de_ordem: 0, duracao_fora_padrao: 1, pct_fora_padrao: 1.4 },
  por_tipo: [{
    tipo_tarefa_id: "tt1", codigo: "SEP", descricao: "Separação", execucoes: 70, inicio_real: 56, pct_inicio_real: 80,
    fora_de_ordem: 2, duracao_fora_padrao: 1, pct_fora_padrao: 1.4, por_origem: { REAL: 56, CICLO: 14 }, ok: false,
  }],
  casos: [],
  atribuicoes_abertas: { total: 0, mais_antiga: null },
  contextos_pre_inicio: { criados: 10, consumidos: 10, expirados: 0, pct_expirados: 0 },
  liberacoes: { total: 3, sem_motivo: 0 },
};

const trocas: TrocasDono = {
  total: {
    interrupcoes: 3, segundos_interrompidos: 900, reatribuicoes_gestor: 1, movimentos_com_reatribuicao: 1,
    movimentos_trabalhados: 12, reatribuicoes_por_movimento: 0.08, saidas_etapa: 2, etapas_assumidas: 20,
    taxa_saida_pct: 10, liberacoes_sem_motivo: 1,
  },
  troca_de_dono: { trocas: 1, trocas_com_inicio: 1, medio_seg: 300, mediana_seg: 300, p90_seg: 300 },
  por_motivo: [{ motivo: "SAIR_ETAPA", interrupcoes: 2, segundos: 600 }],
  por_operador: [{
    usuario_id: "u1", nome: "Maria Aparecida", interrupcoes: 3, segundos_interrompidos: 900, saidas_etapa: 2,
    etapas_assumidas: 20, taxa_saida_pct: 10, reatribuicoes_perdidas: 1, reatribuicoes_recebidas: 0,
  }],
};

const linhasDia = [
  linha({}),
  linha({ chave: "u2|2026-12-03", usuario_id: "u2", nome: "João Souza", performance_pct: 60, eficiencia_pct: 30,
    canceladas: 0, origem: "ESTIMADO", score: null, score_situacao: "SEM_METAS" }),
];

function mockMetricas() {
  fetchLmsMetricas.mockImplementation((_f: unknown, gran: string) => {
    if (gran === "OPERADOR_DIA") return Promise.resolve({ linhas: linhasDia, total });
    if (gran === "TIPO") return Promise.resolve({ linhas: [tipo], total: null });
    return Promise.resolve({ linhas: [linha({ chave: "u1", data: null })], total });
  });
}

const definirLargura = (w: number) =>
  Object.defineProperty(window, "innerWidth", { configurable: true, writable: true, value: w });
const larguraOriginal = window.innerWidth;

describe("tomMeta", () => {
  it("avisa abaixo da meta e alerta abaixo da faixa de atenção; na meta fica sem cor", () => {
    expect(tomMeta(95, FAIXAS_PADRAO)).toBeUndefined();
    expect(tomMeta(90, FAIXAS_PADRAO)).toBeUndefined();
    expect(tomMeta(80, FAIXAS_PADRAO)).toBe("warning");
    expect(tomMeta(69.9, FAIXAS_PADRAO)).toBe("danger");
    expect(tomMeta(null, FAIXAS_PADRAO)).toBeUndefined();
  });
});

describe("Produtividade operacional · celular", () => {
  beforeEach(() => {
    fetchLmsMetricas.mockReset();
    mockMetricas();
    definirLargura(375);
  });
  afterEach(() => definirLargura(larguraOriginal));

  it("mostra um cartão por operador e dia, sem tabela, com total e ações", async () => {
    const onNavigate = vi.fn();
    const { container } = render(<ProdutividadeDashboardPage onNavigate={onNavigate} />);

    const c1 = await screen.findByRole("article", { name: "Maria Aparecida em 03/12/2026" });
    expect(container.querySelector("table")).toBeNull();
    expect(within(c1).getByText("Real")).toBeInTheDocument();
    expect(within(c1).getByText("62,5%")).toBeInTheDocument();
    expect(within(c1).getByText("2 canceladas")).toHaveClass("text-danger");
    expect(within(c1).getByText(/Score 88,0%/)).toBeInTheDocument();

    const c2 = screen.getByRole("article", { name: "João Souza em 03/12/2026" });
    expect(within(c2).getByText("Estimado").className).toMatch(/warning/);
    expect(within(c2).queryByText(/canceladas/)).toBeNull();

    expect(screen.getByRole("article", { name: "Total do período" })).toBeInTheDocument();
    expect(screen.getByRole("combobox", { name: "Ordenar por" })).toBeInTheDocument();

    fireEvent.click(within(c1).getByRole("button", { name: "Tarefas do dia" }));
    expect(onNavigate).toHaveBeenLastCalledWith("/relatorios/produtividade/tarefas/u1?inicio=2026-12-03&fim=2026-12-03");
    fireEvent.click(within(c1).getByRole("button", { name: "Ver período" }));
    expect(onNavigate.mock.calls.at(-1)?.[0]).toMatch(/^\/relatorios\/produtividade\/operador\/u1\?inicio=/);
  });

  it("qualidade do dado e troca de dono também viram cartões", async () => {
    render(<ProdutividadeDashboardPage onNavigate={vi.fn()} />);
    const q = await screen.findByRole("article", { name: "Separação, revisar" });
    expect(within(q).getByText("80,0%")).toHaveClass("text-warning");
    expect(within(q).getByText("2 fora de ordem")).toHaveClass("text-danger");
    expect(screen.getByRole("article", { name: "Trocas de dono de Maria Aparecida" })).toBeInTheDocument();
  });

  it("KPI de performance abaixo da meta ganha tom de atenção, sem cor quando está na meta", async () => {
    render(<ProdutividadeDashboardPage onNavigate={vi.fn()} />);
    await screen.findByRole("article", { name: "Total do período" });
    const numeroKpi = (t: string) => screen.getAllByText(t).find((el) => el.classList.contains("text-metric"));
    expect(numeroKpi("77,8%")).toHaveClass("text-warning");
    expect(numeroKpi("56,3%")).toHaveClass("text-foreground"); // utilização: sem tom
  });
});

describe("Produtividade operacional · desktop", () => {
  beforeEach(() => {
    fetchLmsMetricas.mockReset();
    mockMetricas();
    definirLargura(1280);
  });
  afterEach(() => definirLargura(larguraOriginal));

  it("mantém a tabela e abre o dia ao clicar na linha", async () => {
    const onNavigate = vi.fn();
    render(<ProdutividadeDashboardPage onNavigate={onNavigate} />);
    const celula = await screen.findByRole("cell", { name: "João Souza" });
    expect(screen.queryByRole("article", { name: /em 03\/12\/2026/ })).toBeNull();
    fireEvent.click(celula);
    expect(onNavigate).toHaveBeenCalledWith("/relatorios/produtividade/tarefas/u2?inicio=2026-12-03&fim=2026-12-03");
    expect(screen.getAllByText("Estimado")[0].className).toMatch(/warning/);
  });
});

const execucao = (over: Partial<ExecucaoOperador>): ExecucaoOperador => ({
  execucao_id: "x1", tarefa_id: "t1", dia: "2026-12-03", tipo_tarefa_codigo: "SEP", tipo_tarefa_descricao: "Separação",
  tipo_tarefa_categoria: "Saída", cor_interface: null, inicio_local: "2026-12-03 08:00:00", fim_local: "2026-12-03 08:12:00",
  inicio_real: true, pausa_seg: 0, duracao_bruta_seg: 720, sobreposicao_seg: 0, duracao_efetiva_seg: 720,
  tempo_padrao_seg: 600, quantidade: 12, quantidade_requerida: 12, quantidade_cortada: 0, esquecida: false,
  ...over,
});

describe("Produtividade do operador · celular", () => {
  beforeEach(() => {
    fetchLmsMetricas.mockReset();
    mockMetricas();
    fetchExecucoesOperador.mockReset();
    definirLargura(375);
  });
  afterEach(() => definirLargura(larguraOriginal));

  it("lista as execuções em cartões e marca a esquecida aberta", async () => {
    fetchExecucoesOperador.mockResolvedValueOnce({
      linhas: [execucao({}), execucao({ execucao_id: "x2", tipo_tarefa_descricao: "Conferência", esquecida: true, duracao_efetiva_seg: 0, inicio_real: false })],
      fuso: null,
    });
    const onNavigate = vi.fn();
    const { container } = render(<ProdutividadeOperadorPage usuarioId="u1" onNavigate={onNavigate} dataInicio="2026-12-03" dataFim="2026-12-03" />);
    await screen.findByTestId("execucoes-cartoes");
    expect(container.querySelector("table")).toBeNull();
    const cartoes = screen.getAllByRole("article");
    expect(cartoes).toHaveLength(2);
    expect(within(cartoes[1]).getByText("Esquecida aberta").className).toMatch(/warning/);
    expect(within(cartoes[1]).getByText(/início estimado/)).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: /voltar para produtividade/i }));
    expect(onNavigate).toHaveBeenCalledWith("/relatorios/produtividade");
  });
});

const tarefa = (over: Partial<TarefaColaboradorRow>): TarefaColaboradorRow => ({
  execucao_id: "e1", tarefa_id: "abcdef123456", usuario_id: "u1", usuario_nome: "Maria Aparecida",
  tipo_tarefa_codigo: "SEP", tipo_tarefa_descricao: "Separação", produto_sku: "SKU-001", produto_descricao: "Filtro de óleo",
  quantidade_requerida: 10, quantidade_executada: 8, quantidade_cortada: 2, atribuido_em: "2026-12-03T08:00:00",
  iniciado_em: "2026-12-03T08:01:00", concluido_em: "2026-12-03T08:10:00", duracao_segundos: 540, espera_segundos: 600,
  tempo_estimado_seg: null, status_execucao: "CONCLUIDA", endereco_origem: "A-01-02-03", endereco_destino: null, lote: null,
  documento_origem_tipo: null, documento_origem_id: null, empresa_id: "e1", armazem_id: null,
  ...over,
});

describe("Tarefas do operador", () => {
  beforeEach(() => {
    fetchLmsMetricas.mockReset();
    mockMetricas();
    fetchTarefasColaborador.mockReset();
    fetchTarefasColaborador.mockResolvedValue([
      tarefa({}),
      tarefa({ execucao_id: "e2", status_execucao: "CANCELADA", quantidade_cortada: 0, espera_segundos: 30, produto_sku: "SKU-002" }),
    ]);
  });
  afterEach(() => definirLargura(larguraOriginal));

  it("no celular mostra cartões com status, corte em vermelho e espera longa em atenção", async () => {
    definirLargura(375);
    const { container } = render(<TarefasColaboradorPage usuarioId="u1" dataInicio="2026-12-03" dataFim="2026-12-03" />);
    const c1 = await screen.findByRole("article", { name: "Separação, SKU SKU-001, Concluída" });
    expect(container.querySelector("table")).toBeNull();
    expect(within(c1).getByText("Concluída").className).toMatch(/success/);
    expect(within(c1).getByText("SKU-001")).toHaveClass("font-mono");
    expect(within(c1).getByText("2")).toHaveClass("text-danger");
    expect(within(c1).getByText(/Espera 10min/)).toHaveClass("text-warning");
    const c2 = screen.getByRole("article", { name: "Separação, SKU SKU-002, Cancelada" });
    expect(within(c2).getByText("Cancelada").className).toMatch(/neutral/);
    expect(screen.getByRole("article", { name: "Totais" })).toBeInTheDocument();
  });

  it("no desktop mantém a tabela com o status em selo", async () => {
    definirLargura(1280);
    render(<TarefasColaboradorPage usuarioId="u1" dataInicio="2026-12-03" dataFim="2026-12-03" />);
    const tabela = await screen.findByRole("table");
    expect(within(tabela).getByText("Concluída").className).toMatch(/success/);
    expect(screen.queryByRole("article", { name: /SKU-001/ })).toBeNull();
  });
});
