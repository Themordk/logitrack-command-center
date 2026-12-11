import { beforeEach, afterEach, describe, expect, it, vi } from "vitest";
import { render, fireEvent, screen, waitFor, cleanup, act } from "@testing-library/react";
const m = vi.hoisted(() => ({ overlay: vi.fn(), rpc: vi.fn(), offline: vi.fn(), navegar: vi.fn(), aviso: vi.fn(), sucesso: vi.fn(), erro: vi.fn(), toastErro: vi.fn() }));
// O endereço vem de rpc_coletor_armz_ler_endereco; as demais RPCs passam por m.rpc
vi.mock("@/integrations/supabase/client", () => ({ supabase: {
  rpc: (nome: string, args: Record<string, unknown>) => {
    if (nome === "rpc_coletor_armz_ler_endereco") return Promise.resolve({ data: { sucesso: true, codigo: "OK", dados: { endereco: { id: "novo", descricao: "R5000-P03-N01-A01", situacao: "LIVRE", tipo: "PICKING", codigo: 101 }, aviso: null } }, error: null });
    if (nome === "rpc_coletor_armz_registrar_sugestao") return Promise.resolve({ data: { sucesso: true, codigo: "OK" }, error: null });
    return m.rpc(nome, args);
  },
  from: (tabela: string) => { throw new Error(`leitura direta de ${tabela}`); },
} }));
vi.mock("sonner", () => ({ toast: { error: m.toastErro, info: vi.fn(), success: vi.fn() } }));
vi.mock("@/hooks/useOfflineAction", () => ({ useOfflineAction: () => ({ execute: m.offline, isOnline: true }) }));
vi.mock("@/hooks/useCancelamentoListener", () => ({ useCancelamentoListener: () => ({ cancelamento: null }) }));
vi.mock("@/hooks/useResultDialog", () => ({ useResultDialog: () => ({ showWarning: m.aviso, showSuccess: m.sucesso, showError: m.erro, dialogProps: {} }) }));
vi.mock("@/contexts/OcorrenciaColetorContext", () => ({ useOcorrenciaColetorContext: () => ({ setFabVisivel: vi.fn() }) }));
vi.mock("@/components/coletor/ColetorLayout", () => ({ ColetorLayout: ({ children }: { children: React.ReactNode }) => <div>{children}</div> }));
vi.mock("@/components/coletor/ProdutoHeader", () => ({ ProdutoHeader: () => null }));
vi.mock("@/components/coletor/StatusOverlay", () => ({ StatusOverlay: (p: { type: string | null; message?: string }) => { m.overlay(p); return null; } }));
vi.mock("@/components/coletor/CancelamentoOverlay", () => ({ CancelamentoOverlay: () => null }));
vi.mock("@/components/feedback/ResultDialog", () => ({ ResultDialog: () => null }));
vi.mock("@/components/coletor/ScanField", () => ({ ScanField: ({ onScan }: { onScan: (v: string) => void }) => <button onClick={() => onScan("101")}>Bipar destino</button> }));
vi.mock("@/lib/lmsTimestamp", () => ({ markTarefaIniciadaByTarefa: vi.fn(), iniciarTarefas: vi.fn() }));
vi.mock("@/lib/offlineEnderecoCache", () => ({ getEnderecoFromCache: vi.fn(), saveEnderecoToCache: () => Promise.resolve() }));
vi.mock("@/hooks/useFeedback", () => ({ useFeedback: () => ({ error: vi.fn(), success: vi.fn() }) }));
import { ArmazenagemExecucaoPage } from "../ArmazenagemExecucaoPage";

const naoCadastrado = { sucesso: false, codigo: "PICKING_NAO_CADASTRADO", mensagem: "Este endereço ainda não é picking deste produto.",
  dados: { adicional: true, tipos_disponiveis: ["FRACIONADO", "MASTER", "PDV"], pickings_existentes: [{ endereco: "R5000-P01-N01-A01", tipo_picking: "FRACIONADO", est_minimo: 1, est_maximo: 8 }] } };
const finalizarChamadas = () => m.rpc.mock.calls.filter(([nome]) => nome === "finalizar_armazenagem_cancelamento").map(([, args]) => args);

function respostas(...lista: unknown[]) {
  const fila = [...lista];
  m.rpc.mockImplementation((nome: string) => Promise.resolve({
    data: nome === "rpc_validar_endereco_picking" ? { valido: true } : (fila.length > 1 ? fila.shift() : fila[0]),
    error: null,
  }));
}
const bipar = async () => { fireEvent.click(screen.getByText("Bipar destino")); await waitFor(() => expect(screen.getByText("Confirmar armazenagem")).not.toBeDisabled()); };
const confirmar = async () => { await act(async () => { fireEvent.click(screen.getByText("Confirmar armazenagem")); }); };

describe("execução: novo picking de produto com vários pickings", () => {
  beforeEach(() => {
    vi.clearAllMocks(); sessionStorage.clear(); localStorage.clear();
    vi.spyOn(navigator, "onLine", "get").mockImplementation(() => true);
    Object.entries({ tenant_id: "tenant", usuario_id: "operador", empresa_id: "empresa", armazem_id: "armazem" }).forEach(([k, v]) => localStorage.setItem(`core_${k}`, v));
    localStorage.setItem("coletor_armazem_tem_pulmao_armazem", "N");
    Object.entries({ origem: "CANCELAMENTO", tarefa_id: "t1", produto_id: "capa", produto_desc: "CAPA PORCA", qtd_restante: "8", qtd_sugerida: "8", fator: "1",
      canc_origem_id: "origem", destino_tipo: "PICKING", destino_endereco_id: "", varios_pickings: "S", permite_outro_picking: "S" })
      .forEach(([k, v]) => sessionStorage.setItem(`coletor_armazenagem_${k}`, v));
    render(<ArmazenagemExecucaoPage onNavigate={m.navegar} />);
    fireEvent.change(screen.getByLabelText(/^Quantidade/), { target: { value: "8" } });
  });
  afterEach(() => { cleanup(); vi.restoreAllMocks(); });

  it("pede tipo, mínimo e máximo do endereço novo e envia junto com a armazenagem", async () => {
    respostas(naoCadastrado, { sucesso: true, picking_registrado: true });
    await bipar(); await confirmar();
    await waitFor(() => expect(screen.getByText("Novo picking deste produto")).toBeInTheDocument());
    expect(screen.getByRole("dialog").textContent).toMatch(/já é picking em R5000-P01-N01-A01/);
    fireEvent.change(screen.getByLabelText(/^Mínimo/), { target: { value: "1" } });
    fireEvent.change(screen.getByLabelText(/^Máximo/), { target: { value: "10" } });
    await act(async () => { fireEvent.click(screen.getByText("Salvar e armazenar")); });
    await waitFor(() => expect(m.overlay).toHaveBeenCalledWith(expect.objectContaining({ type: "success", message: expect.stringMatching(/registrada|devolvido/) })));
    expect(finalizarChamadas().at(-1)).toEqual({ p_tenant_id: "tenant", p_tarefa_id: "t1", p_usuario: "operador", p_quantidade: 8, p_endereco_destino_id: "novo",
      p_picking_tipo: "FRACIONADO", p_picking_est_minimo: 1, p_picking_est_maximo: 10 });
  });

  it("mínimo maior que o máximo não chama o banco", async () => {
    respostas(naoCadastrado);
    await bipar(); await confirmar();
    await waitFor(() => expect(screen.getByText("Novo picking deste produto")).toBeInTheDocument());
    fireEvent.change(screen.getByLabelText(/^Mínimo/), { target: { value: "5" } });
    fireEvent.change(screen.getByLabelText(/^Máximo/), { target: { value: "2" } });
    await act(async () => { fireEvent.click(screen.getByText("Salvar e armazenar")); });
    expect(screen.getByRole("alert")).toHaveTextContent("O mínimo não pode ser maior que o máximo.");
    expect(finalizarChamadas()).toHaveLength(1);
  });

  it("só oferece os tipos que o banco aceita", async () => {
    respostas({ ...naoCadastrado, dados: { ...naoCadastrado.dados, adicional: false, tipos_disponiveis: ["MASTER", "PDV"] } });
    await bipar(); await confirmar();
    await waitFor(() => expect(screen.getByRole("group", { name: "Tipo" })).toBeInTheDocument());
    const opcoes = Array.from(screen.getByRole("group", { name: "Tipo" }).querySelectorAll("button")).map(b => b.textContent);
    expect(opcoes).toEqual(["Master", "PDV"]);
  });

  it("máximo informado não comporta tudo: armazena a parte que cabe reenviando o cadastro", async () => {
    respostas(naoCadastrado,
      { sucesso: false, codigo: "CAPACIDADE_EXCEDIDA", dados: { maximo: 5, saldo_atual: 0, cabe_mais: 5, picking_novo: true } },
      { sucesso: true, picking_registrado: true });
    await bipar(); await confirmar();
    await waitFor(() => expect(screen.getByText("Novo picking deste produto")).toBeInTheDocument());
    fireEvent.change(screen.getByLabelText(/^Mínimo/), { target: { value: "1" } });
    fireEvent.change(screen.getByLabelText(/^Máximo/), { target: { value: "5" } });
    await act(async () => { fireEvent.click(screen.getByText("Salvar e armazenar")); });
    await waitFor(() => expect(screen.getByText(/Nada foi cadastrado ainda/)).toBeInTheDocument());
    expect(screen.getByText("Bipar outro endereço")).toBeInTheDocument();
    fireEvent.click(screen.getByText("Armazenar 5 un. no picking"));
    expect(screen.getByLabelText(/^Quantidade/)).toHaveValue(5);
    await confirmar();
    await waitFor(() => expect(m.overlay).toHaveBeenCalledWith(expect.objectContaining({ type: "success", message: expect.stringMatching(/registrada|devolvido/) })));
    expect(finalizarChamadas().at(-1)).toEqual(expect.objectContaining({ p_quantidade: 5, p_picking_tipo: "FRACIONADO", p_picking_est_minimo: 1, p_picking_est_maximo: 5 }));
  });

  it("endereço diferente do sugerido é informação, não alerta, para produto com vários pickings", async () => {
    sessionStorage.setItem("coletor_armazenagem_destino_endereco_id", "A");
    cleanup(); render(<ArmazenagemExecucaoPage onNavigate={m.navegar} />);
    await act(async () => { fireEvent.click(screen.getByText("Bipar destino")); });
    await waitFor(() => expect(screen.getByText(/Outro endereço de picking deste produto/)).toBeInTheDocument());
    expect(screen.queryByText("Endereço diferente do picking escolhido.")).not.toBeInTheDocument();
  });
});
