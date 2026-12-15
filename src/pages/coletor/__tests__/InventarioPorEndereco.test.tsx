import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true });

const mocks = vi.hoisted(() => ({
  navegar: vi.fn(),
  rpc: vi.fn(),
  execute: vi.fn(),
  pendentes: [] as unknown[],
  aviso: vi.fn(),
  sucesso: vi.fn(),
  codigo: "1010",
  inventarios: [] as unknown[],
  online: true,
}));

vi.mock("@/integrations/supabase/client", () => ({
  supabase: {
    rpc: mocks.rpc,
    from: (t: string) => {
      const dados = t === "produto_embalagem" ? [{ ean: "789", fator: 1, embalagem: "UN", produto_id: "p1" }]
        : t === "produto" ? [{ sku: "123456", descricao: "FILTRO AR GOL", tipo_controle: null }] : [];
      const b: Record<string, unknown> = {};
      for (const m of ["select", "eq", "order", "limit"]) b[m] = () => b;
      b.then = (res: (v: unknown) => unknown) => Promise.resolve({ data: dados, error: null }).then(res);
      return b;
    },
  },
}));
vi.mock("@/lib/offlineEanCache", () => ({ getEanFromCache: async () => null, saveEanToCache: async () => {} }));
vi.mock("@/contexts/OfflineContext", () => ({
  useOffline: () => ({ isOnline: mocks.online, cacheData: vi.fn(async () => {}), getCachedData: vi.fn(async () => null), syncNow: vi.fn() }),
}));
vi.mock("@/hooks/useOfflineAction", () => ({ useOfflineAction: () => ({ execute: mocks.execute }) }));
vi.mock("@/hooks/useOfflineCache", () => ({
  useOfflineCache: () => ({ data: mocks.inventarios, loading: false, isFromCache: false, error: null, refetch: vi.fn() }),
}));
vi.mock("@/lib/offlineStore", () => ({ OfflineStore: { getPendingActions: async () => mocks.pendentes } }));
vi.mock("@/components/coletor/ColetorLayout", () => ({ ColetorLayout: ({ children }: { children: React.ReactNode }) => <div>{children}</div> }));
vi.mock("@/components/coletor/ScanField", () => ({
  ScanField: ({ label, onScan }: { label: string; onScan: (c: string) => void }) => (
    <button type="button" onClick={() => onScan(mocks.codigo)}>{label}</button>
  ),
}));
vi.mock("@/components/coletor/StatusOverlay", () => ({ StatusOverlay: () => null }));
vi.mock("@/hooks/useResultDialog", () => ({
  useResultDialog: () => ({ showWarning: mocks.aviso, showError: vi.fn(), showParsedError: vi.fn(), showSuccess: mocks.sucesso, dialogProps: {} }),
}));
vi.mock("@/components/feedback/ResultDialog", () => ({ ResultDialog: () => null }));
vi.mock("sonner", () => ({ toast: { success: vi.fn(), error: vi.fn(), info: vi.fn() } }));

import { InventarioEnderecosPage } from "@/pages/coletor/InventarioEnderecosPage";
import { InventarioEnderecoContagemPage } from "@/pages/coletor/InventarioEnderecoContagemPage";
import { InventarioListPage } from "@/pages/coletor/InventarioListPage";
import {
  aceitaLeituraZero, escopoLimitaEndereco, escopoLimitaProduto, guardarTipoInventario, lerRodada, lerTipoInventario, paramsParte, rotuloRodada,
  textoEscopo,
} from "@/modules/inventario/inventarioEndereco.service";

let raiz: Root | undefined;
let container: HTMLDivElement;
async function montar(el: React.ReactElement) {
  container = document.createElement("div"); document.body.append(container);
  raiz = createRoot(container);
  await act(async () => { raiz?.render(el); });
  await act(async () => { await Promise.resolve(); await Promise.resolve(); });
}
const botao = (re: RegExp) => Array.from(container.querySelectorAll("button")).filter((b) => re.test(b.textContent || ""));
const clicar = async (b: HTMLButtonElement | undefined) => {
  expect(b).toBeTruthy();
  await act(async () => { b?.click(); });
  await act(async () => { await Promise.resolve(); await Promise.resolve(); });
};
const digitar = async (el: HTMLInputElement, valor: string) => {
  const definir = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")?.set;
  await act(async () => { definir?.call(el, valor); el.dispatchEvent(new Event("input", { bubbles: true })); });
};
const chamadas = (nome: string) => mocks.rpc.mock.calls.filter((c) => c[0] === nome);

const rodada = { rodada_id: "r1", rodada: 1, endereco: { id: "e1", codigo: 1010, descricao: "R01-P01-N01-A01" } };
const situacao = (minha: unknown = null) => ({
  sucesso: true, codigo: "OK",
  dados: {
    inventario: { id: "i1", numero: 42, status: "EM_CONTAGEM", tipo_inventario: "GERAL", tipo_execucao: "ATUALIZACAO",
                  modalidade_apuracao: "SALDO", permite_mesmo_operador_recontagem: false },
    modo: "ENDERECO", minha_rodada: minha,
    totais: { abertos: 0, aguardando_recontagem: 1, em_apuracao: 0, concluidos: 3 },
    recontagens: [{ endereco_id: "e2", codigo: 2020, descricao: "R02-P01-N01-A01", proxima_rodada: 2, posso_recontar: false }],
    pode_encerrar: true,
  },
});

describe("Inventário geral por endereço no coletor", () => {
  beforeEach(() => {
    localStorage.clear(); sessionStorage.clear();
    localStorage.setItem("core_tenant_id", "t1"); localStorage.setItem("core_usuario_id", "u1"); localStorage.setItem("core_empresa_id", "emp");
    sessionStorage.setItem("coletor_inventario_id", "i1");
    sessionStorage.setItem("coletor_inventario_numero", "42");
    mocks.navegar.mockReset(); mocks.aviso.mockReset(); mocks.sucesso.mockReset(); mocks.execute.mockReset();
    mocks.pendentes = []; mocks.online = true; mocks.codigo = "1010";
    mocks.inventarios = [{ id: "i1", numero_inventario: 42, tipo_inventario: "GERAL", origem: "MANUAL", status: "EM_CONTAGEM" }];
    mocks.rpc.mockReset().mockImplementation(async (nome: string) => {
      if (nome === "rpc_coletor_inventario_enderecos_situacao") return { data: situacao(), error: null };
      if (nome === "rpc_coletor_inventario_endereco_abrir") {
        return { data: { sucesso: true, codigo: "ENDERECO_ABERTO", mensagem: "Endereço aberto.", dados: rodada }, error: null };
      }
      if (nome === "rpc_coletor_inventario_endereco_resumo") {
        return { data: { sucesso: true, dados: { rodada_id: "r1", rodada: 1, status: "ABERTO", endereco: rodada.endereco,
          produtos: [{ produto_id: "p1", sku: "SKU-1", descricao: "Produto 1", lote: null, validade: null, quantidade: 10,
            partes: [{ parte_id: "pt1", embalagem: "UN", fator: 1, quantidade_informada: 4, quantidade: 4, criado_em: "2026-11-30T10:00:00Z" },
                     { parte_id: "pt2", embalagem: "UN", fator: 1, quantidade_informada: 6, quantidade: 6, criado_em: "2026-11-30T10:01:00Z" }] }],
          total_produtos: 1, total_partes: 2 } }, error: null };
      }
      if (nome === "rpc_coletor_inventario_endereco_fechar") {
        return { data: { sucesso: true, codigo: "ENDERECO_FECHADO", mensagem: "Endereço R01-P01-N01-A01 fechado.",
          dados: { situacao: "CONCLUIDO", rodada: 1, proxima_rodada: null, itens: 1, partes: 2 } }, error: null };
      }
      return { data: [], error: null };
    });
  });
  afterEach(() => { act(() => raiz?.unmount()); container?.remove(); vi.useRealTimers(); });

  it("lista: inventário geral por endereço vai direto para a escolha do endereço, sem perguntar a contagem", async () => {
    await montar(<InventarioListPage onNavigate={mocks.navegar} />);
    await clicar(botao(/Inventário #42/)[0]);
    await clicar(botao(/Iniciar contagem|Continuar contagem/)[0]);
    expect(mocks.navegar).toHaveBeenCalledWith("/coletor/inventario/enderecos");
    expect(container.textContent).not.toContain("Selecione a Contagem");
  });

  it("ler o endereço abre a contagem e guarda o endereço aberto", async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    await montar(<InventarioEnderecosPage onNavigate={mocks.navegar} />);
    expect(container.textContent).toContain("Contagem × saldo");
    expect(container.textContent).toContain("Você já contou: outro operador reconta.");
    await clicar(botao(/Ler endereço/)[0]);
    expect(chamadas("rpc_coletor_inventario_endereco_abrir")[0][1]).toEqual(
      expect.objectContaining({ p_inventario_id: "i1", p_endereco_codigo: 1010 }));
    expect(lerRodada()?.rodada_id).toBe("r1");
    await act(async () => { vi.advanceTimersByTime(700); });
    expect(mocks.navegar).toHaveBeenCalledWith("/coletor/inventario/enderecos/contagem");
  });

  it("endereço já fechado: mostra a mensagem do banco e não navega", async () => {
    mocks.rpc.mockImplementation(async (nome: string) => {
      if (nome === "rpc_coletor_inventario_enderecos_situacao") return { data: situacao(), error: null };
      return { data: { sucesso: false, codigo: "ENDERECO_JA_FECHADO",
        mensagem: "O endereço R01-P01-N01-A01 já está fechado para contagem neste inventário." }, error: null };
    });
    await montar(<InventarioEnderecosPage onNavigate={mocks.navegar} />);
    await clicar(botao(/Ler endereço/)[0]);
    expect(mocks.aviso.mock.calls[0][0]).toContain("já está fechado para contagem");
    expect(mocks.navegar).not.toHaveBeenCalledWith("/coletor/inventario/enderecos/contagem");
  });

  it("com endereço aberto: só continua nele e não mostra o encerrar", async () => {
    mocks.rpc.mockImplementation(async (nome: string) =>
      nome === "rpc_coletor_inventario_enderecos_situacao" ? { data: situacao(rodada), error: null } : { data: [], error: null });
    await montar(<InventarioEnderecosPage onNavigate={mocks.navegar} />);
    expect(container.textContent).toContain("Endereço aberto com você");
    expect(botao(/Ler endereço/)).toHaveLength(0);
    expect(botao(/Encerrar contagem/)).toHaveLength(0);
    await clicar(botao(/Continuar contagem/)[0]);
    expect(mocks.navegar).toHaveBeenCalledWith("/coletor/inventario/enderecos/contagem");
  });

  it("encerrar contagem pede confirmação e chama o banco", async () => {
    await montar(<InventarioEnderecosPage onNavigate={mocks.navegar} />);
    await clicar(botao(/Encerrar contagem do inventário/)[0]);
    expect(container.textContent).toContain("1 endereço(s) esperando recontagem");
    await clicar(botao(/^Encerrar contagem$/)[0]);
    expect(chamadas("rpc_inventario_encerrar_contagem")).toHaveLength(1);
  });

  it("contagem: mostra as partes lidas e fecha o endereço depois da confirmação", async () => {
    sessionStorage.setItem("coletor_inv_end_rodada", JSON.stringify(rodada));
    await montar(<InventarioEnderecoContagemPage onNavigate={mocks.navegar} />);
    expect(container.textContent).toContain("1 produto(s) · 2 leitura(s)");
    expect(container.textContent).not.toMatch(/saldo do sistema|Sistema:/i);
    await clicar(botao(/^Fechar endereço$/)[0]);
    expect(container.textContent).toContain("conta como zero");
    const noSheet = botao(/^Fechar endereço$/);
    await clicar(noSheet[noSheet.length - 1]);
    expect(chamadas("rpc_coletor_inventario_endereco_fechar")[0][1]).toEqual(expect.objectContaining({ p_rodada_id: "r1" }));
    expect(lerRodada()).toBeNull();
    expect(mocks.sucesso).toHaveBeenCalled();
  });

  it("contagem: com leitura ainda na fila do aparelho, não fecha", async () => {
    sessionStorage.setItem("coletor_inv_end_rodada", JSON.stringify(rodada));
    mocks.pendentes = [{ id: "q1", action: "rpc_coletor_inventario_endereco_parte", params: { p_rodada_id: "r1", p_ean: "789", p_quantidade: 2 } }];
    await montar(<InventarioEnderecoContagemPage onNavigate={mocks.navegar} />);
    expect(container.textContent).toContain("Na fila");
    await clicar(botao(/^Fechar endereço$/)[0]);
    expect(mocks.aviso.mock.calls[0][0]).toContain("ainda estão sendo enviadas");
    expect(chamadas("rpc_coletor_inventario_endereco_fechar")).toHaveLength(0);
  });

  it("contagem: depois de ler o produto, Registrar leitura fica logo abaixo da quantidade e Fechar endereço sai de cena", async () => {
    sessionStorage.setItem("coletor_inv_end_rodada", JSON.stringify(rodada));
    mocks.codigo = "789";
    await montar(<InventarioEnderecoContagemPage onNavigate={mocks.navegar} />);
    await clicar(botao(/Ler produto/)[0]);
    await act(async () => { await new Promise((r) => setTimeout(r, 10)); });
    expect(container.textContent).toContain("FILTRO AR GOL");
    const quantidade = container.querySelector('input[type="number"]');
    const registrar = botao(/^Registrar leitura$/)[0];
    expect(registrar).toBeTruthy();
    expect(quantidade?.compareDocumentPosition(registrar) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    expect(quantidade?.closest("div.rounded-lg")?.contains(registrar)).toBe(true);
    expect(botao(/^Fechar endereço$/)).toHaveLength(0);
    expect(botao(/^Trocar produto$/)).toHaveLength(1);
    await clicar(botao(/^Trocar produto$/)[0]);
    expect(botao(/^Fechar endereço$/)).toHaveLength(1);
  });

  it("lista: inventário por produto (por endereço) também vai direto para os endereços e guarda o escopo", async () => {
    mocks.inventarios = [{ id: "i1", numero_inventario: 42, tipo_inventario: "PRODUTO", origem: "MANUAL", status: "EM_CONTAGEM",
                           card: { id: "i1", tipo_execucao: "ATUALIZACAO", descricao: null, data_planejada: null, criterio_selecao: null, curva: null,
                                   modalidade_apuracao: "SALDO", escopo: "999 · OUTRO", itens_total: 0, itens_concluidos: 0, itens_divergentes: 0,
                                   pendentes_1: 0, pendentes_2: 0, pendentes_3: 0, enderecos_sugeridos: 2,
                                   enderecos: { concluidos: 0, para_recontar: 0, em_contagem: 0, com_supervisor: 0 } } }];
    const sit = situacao();
    sit.dados.inventario = { ...sit.dados.inventario, tipo_inventario: "PRODUTO",
      escopo: { tipo: "PRODUTO", produto_id: "p9", grupo_id: null, subgrupo_id: null, rotulo: "999 · OUTRO" } } as typeof sit.dados.inventario;
    mocks.rpc.mockImplementation(async (nome: string) =>
      nome === "rpc_coletor_inventario_enderecos_situacao" ? { data: sit, error: null } : { data: [], error: null });
    await montar(<InventarioListPage onNavigate={mocks.navegar} />);
    await clicar(botao(/Inventário #42/)[0]);
    await clicar(botao(/Iniciar contagem|Continuar contagem/)[0]);
    expect(mocks.navegar).toHaveBeenCalledWith("/coletor/inventario/enderecos");
    expect(JSON.parse(sessionStorage.getItem("coletor_inv_escopo") || "{}").produto_id).toBe("p9");
  });

  it("endereços: com escopo mostra o que é contado e a lista de endereços a contar; fora da lista abre com aviso", async () => {
    const sit = situacao();
    sit.dados.inventario = { ...sit.dados.inventario, tipo_inventario: "PRODUTO",
      escopo: { tipo: "PRODUTO", produto_id: "p1", grupo_id: null, subgrupo_id: null, rotulo: "123456 · FILTRO AR GOL" } } as typeof sit.dados.inventario;
    mocks.rpc.mockImplementation(async (nome: string) => {
      if (nome === "rpc_coletor_inventario_enderecos_situacao") return { data: sit, error: null };
      if (nome === "rpc_coletor_inventario_enderecos_a_contar") {
        return { data: { sucesso: true, dados: { escopo: { tipo: "PRODUTO", produto_id: "p1", grupo_id: null, subgrupo_id: null, rotulo: "123456 · FILTRO AR GOL" },
          totais: { total: 3, concluidos: 1, a_contar: 2, fora_da_lista: 0 },
          enderecos: [
            { endereco_id: "e3", codigo: 3030, descricao: "R03-P01-N01-A01", situacao: "NAO_CONTADO", fora_da_lista: false, proxima_rodada: null, operador_aberto: null, aberto_por_mim: false, posso_recontar: true },
            { endereco_id: "e2", codigo: 2020, descricao: "R02-P01-N01-A01", situacao: "AGUARDANDO_RECONTAGEM", fora_da_lista: false, proxima_rodada: 2, operador_aberto: null, aberto_por_mim: false, posso_recontar: false },
            { endereco_id: "e1", codigo: 1010, descricao: "R01-P01-N01-A01", situacao: "CONCLUIDO", fora_da_lista: false, proxima_rodada: null, operador_aberto: null, aberto_por_mim: false, posso_recontar: true },
          ] } }, error: null };
      }
      if (nome === "rpc_coletor_inventario_endereco_abrir") {
        return { data: { sucesso: true, codigo: "ENDERECO_ABERTO", mensagem: "Endereço R09 aberto. Ele está fora da lista deste inventário: leia só os produtos do inventário.",
          dados: { ...rodada, fora_da_lista: true } }, error: null };
      }
      return { data: [], error: null };
    });
    await montar(<InventarioEnderecosPage onNavigate={mocks.navegar} />);
    await act(async () => { await new Promise((r) => setTimeout(r, 10)); });
    const texto = container.textContent || "";
    expect(texto).toContain("Por produto · 123456 · FILTRO AR GOL");
    // Primeiro a tela diz para onde ir; os demais endereços ficam em "Depois"
    expect(texto).toContain("Vá para o endereço");
    expect(texto).toMatch(/Vá para o endereço.*R03-P01-N01-A01.*Confirmar endereço/);
    expect(texto).toContain("1 de 3 concluídos");
    expect(texto).toContain("Depois");
    expect(texto).toContain("Você já contou: outro operador reconta.");
    expect(texto).not.toContain("R01-P01-N01-A01");
    expect(container.querySelector('[aria-label="Endereços esperando recontagem"]')).toBeNull();
    await clicar(botao(/Confirmar endereço/)[0]);
    await act(async () => { await new Promise((r) => setTimeout(r, 10)); });
    expect(mocks.aviso).toHaveBeenCalledWith(expect.stringContaining("fora da lista"), expect.anything());
  });

  it("contagem: produto fora do escopo do inventário é recusado no aparelho e nada é enviado", async () => {
    sessionStorage.setItem("coletor_inv_end_rodada", JSON.stringify(rodada));
    sessionStorage.setItem("coletor_inv_escopo", JSON.stringify({ tipo: "PRODUTO", produto_id: "p9", grupo_id: null, subgrupo_id: null, rotulo: "999" }));
    mocks.codigo = "789";
    await montar(<InventarioEnderecoContagemPage onNavigate={mocks.navegar} />);
    // Sem o resumo do servidor, o produto a contar vem do escopo guardado
    expect(container.querySelector('[aria-label="Produto a contar"]')?.textContent).toContain("999");
    await clicar(botao(/Confirmar produto/)[0]);
    await act(async () => { await new Promise((r) => setTimeout(r, 10)); });
    expect(mocks.aviso).toHaveBeenCalledWith(expect.stringContaining("não faz parte deste inventário"), expect.anything());
    expect(botao(/^Registrar leitura$/)).toHaveLength(0);
    expect(mocks.execute).not.toHaveBeenCalled();
  });

  it("contagem: com escopo, depois do endereço mostra o produto a contar e se já foi lido", async () => {
    sessionStorage.setItem("coletor_inv_end_rodada", JSON.stringify(rodada));
    sessionStorage.setItem("coletor_inv_escopo", JSON.stringify({ tipo: "PRODUTO", produto_id: "p1", grupo_id: null, subgrupo_id: null, rotulo: "7130428 · SAPATA" }));
    mocks.rpc.mockImplementation(async (nome: string) => {
      if (nome === "rpc_coletor_inventario_endereco_resumo") {
        return { data: { sucesso: true, dados: { rodada_id: rodada.rodada_id, rodada: 1, status: "ABERTO", endereco: rodada.endereco,
          produtos: [], total_produtos: 0, total_partes: 0,
          esperados: [{ produto_id: "p1", sku: "7130428", referencia: "CN1740", descricao: "SAPATA TRUCK" }] } }, error: null };
      }
      return { data: [], error: null };
    });
    await montar(<InventarioEnderecoContagemPage onNavigate={mocks.navegar} />);
    await act(async () => { await new Promise((r) => setTimeout(r, 10)); });
    const card = container.querySelector('[aria-label="Produto a contar"]')?.textContent || "";
    expect(card).toContain("Produto a contar");
    expect(card).toContain("7130428");
    expect(card).toContain("SAPATA TRUCK");
    expect(card).toContain("Ref. CN1740");
    expect(card).toContain("Ainda não lido");
    expect(container.textContent).toContain("Endereço confirmado");
    expect(botao(/Confirmar produto/)).toHaveLength(1);
  });

  it("contagem: zona mostra os produtos com saldo no endereço e aceita outros", async () => {
    sessionStorage.setItem("coletor_inv_end_rodada", JSON.stringify(rodada));
    sessionStorage.setItem("coletor_inv_escopo", JSON.stringify({ tipo: "ZONA", produto_id: null, grupo_id: null, subgrupo_id: null, zona_id: "z1", por_endereco: true, rotulo: "Zona A" }));
    mocks.rpc.mockImplementation(async (nome: string) => {
      if (nome === "rpc_coletor_inventario_endereco_resumo") {
        return { data: { sucesso: true, dados: { rodada_id: rodada.rodada_id, rodada: 1, status: "ABERTO", endereco: rodada.endereco,
          produtos: [], total_produtos: 0, total_partes: 0,
          esperados: [{ produto_id: "p9", sku: "123456", referencia: "PC-123", descricao: "FILTRO AR GOL" }] } }, error: null };
      }
      return { data: [], error: null };
    });
    await montar(<InventarioEnderecoContagemPage onNavigate={mocks.navegar} />);
    await act(async () => { await new Promise((r) => setTimeout(r, 10)); });
    const card = container.querySelector('[aria-label="Produto a contar"]')?.textContent || "";
    expect(card).toContain("123456");
    expect(card).toContain("Ref. PC-123");
    expect(card).toContain("FILTRO AR GOL");
    expect(card).toContain("Achou outro produto aqui? Leia também.");
    expect(botao(/Confirmar produto/)).toHaveLength(1);
  });

  it("contagem: uma lista só — o lido fica na linha do produto, com Desfazer da última leitura, e sobra entra na mesma lista", async () => {
    sessionStorage.setItem("coletor_inv_end_rodada", JSON.stringify(rodada));
    sessionStorage.setItem("coletor_inv_escopo", JSON.stringify({ tipo: "ENDERECO", produto_id: null, grupo_id: null, subgrupo_id: null, por_endereco: true, rotulo: "R08" }));
    mocks.rpc.mockImplementation(async (nome: string) => {
      if (nome === "rpc_coletor_inventario_endereco_resumo") {
        return { data: { sucesso: true, dados: { rodada_id: rodada.rodada_id, rodada: 1, status: "ABERTO", endereco: rodada.endereco,
          produtos: [
            { produto_id: "a", sku: "111", descricao: "A", lote: null, validade: null, quantidade: 29,
              partes: [{ parte_id: "pt1", embalagem: "UN", fator: 1, quantidade_informada: 5, quantidade: 5, criado_em: "2026-11-30T17:00:00Z" },
                       { parte_id: "pt2", embalagem: "CX", fator: 12, quantidade_informada: 2, quantidade: 24, criado_em: "2026-11-30T17:05:00Z" }] },
            { produto_id: "x", sku: "999", descricao: "Sobra", lote: null, validade: null, quantidade: 3,
              partes: [{ parte_id: "pt3", embalagem: "UN", fator: 1, quantidade_informada: 3, quantidade: 3, criado_em: "2026-11-30T17:06:00Z" }] },
          ], total_produtos: 2, total_partes: 3,
          esperados: [
            { produto_id: "a", sku: "111", referencia: null, descricao: "Produto A" },
            { produto_id: "b", sku: "222", referencia: null, descricao: "Produto B" },
          ] } }, error: null };
      }
      if (nome === "rpc_coletor_inventario_endereco_desfazer_parte") return { data: { sucesso: true, dados: { parte_id: "pt2", total_produto: 5 } }, error: null };
      return { data: [], error: null };
    });
    await montar(<InventarioEnderecoContagemPage onNavigate={mocks.navegar} />);
    await act(async () => { await new Promise((r) => setTimeout(r, 10)); });
    // não existe mais a segunda lista
    expect(container.textContent).not.toContain("Lido neste endereço");
    const card = container.querySelector('[aria-label="Produto a contar"]') as HTMLElement;
    const itens = Array.from(card.querySelectorAll("li")).map((li) => li.textContent || "");
    expect(itens).toHaveLength(3);
    expect(itens[0]).toContain("222");
    expect(itens[0]).toContain("A ler");
    expect(itens[0]).not.toContain("Desfazer");
    const a = itens.find((t) => t.includes("111")) as string;
    expect(a).toContain("29 UN");
    expect(a).toContain("2 leituras · última: 2 CX × 12");
    expect(a).toContain("Desfazer última");
    expect(itens.find((t) => t.includes("999"))).toContain("Desfazer");
    expect(card.textContent).toContain("1 de 2 lidos");
    await clicar(botao(/^Desfazer última$/)[0]);
    expect(chamadas("rpc_coletor_inventario_endereco_desfazer_parte")[0][1]).toEqual({ p_parte_id: "pt2" });
  });

  it("contagem: vários produtos no endereço ficam numa lista compacta abaixo da leitura, os que faltam primeiro", async () => {
    sessionStorage.setItem("coletor_inv_end_rodada", JSON.stringify(rodada));
    sessionStorage.setItem("coletor_inv_escopo", JSON.stringify({ tipo: "ENDERECO", produto_id: null, grupo_id: null, subgrupo_id: null, por_endereco: true, rotulo: "R08" }));
    mocks.rpc.mockImplementation(async (nome: string) => {
      if (nome === "rpc_coletor_inventario_endereco_resumo") {
        return { data: { sucesso: true, dados: { rodada_id: rodada.rodada_id, rodada: 1, status: "ABERTO", endereco: rodada.endereco,
          produtos: [{ produto_id: "a", sku: "111", descricao: "A", lote: null, validade: null, quantidade: 5,
            partes: [{ parte_id: "pt1", embalagem: "UN", fator: 1, quantidade_informada: 5, quantidade: 5, criado_em: "2026-11-30T17:00:00Z" }] }], total_produtos: 1, total_partes: 1,
          esperados: [
            { produto_id: "a", sku: "111", referencia: "R-A", descricao: "Produto A" },
            { produto_id: "b", sku: "222", referencia: "222", descricao: "Produto B" },
            { produto_id: "c", sku: "333", referencia: null, descricao: "Produto C" },
          ] } }, error: null };
      }
      return { data: [], error: null };
    });
    await montar(<InventarioEnderecoContagemPage onNavigate={mocks.navegar} />);
    await act(async () => { await new Promise((r) => setTimeout(r, 10)); });
    const card = container.querySelector('[aria-label="Produto a contar"]') as HTMLElement;
    expect(card.textContent).toContain("1 de 3 lidos");
    const itens = Array.from(card.querySelectorAll("li")).map((li) => li.textContent || "");
    expect(itens[0]).toContain("222");
    expect(itens[0]).toContain("A ler");
    expect(itens[0]).not.toContain("Ref.");
    expect(itens[2]).toContain("111 · Ref. R-A");
    expect(itens[2]).toContain("5 UN");
    // A leitura vem antes da lista: não é empurrada para baixo quando a lista cresce
    const html = container.innerHTML;
    expect(html.indexOf("Confirmar produto (EAN)")).toBeLessThan(html.indexOf("Produtos a contar"));
  });

  it("contagem: zona sem saldo no endereço pede para ler o que encontrar", async () => {
    sessionStorage.setItem("coletor_inv_end_rodada", JSON.stringify(rodada));
    sessionStorage.setItem("coletor_inv_escopo", JSON.stringify({ tipo: "ENDERECO", produto_id: null, grupo_id: null, subgrupo_id: null, por_endereco: true, rotulo: "R01-P01-N01-A01" }));
    await montar(<InventarioEnderecoContagemPage onNavigate={mocks.navegar} />);
    expect(container.querySelector('[aria-label="Produto a contar"]')?.textContent).toContain("O sistema não tem saldo neste endereço");
  });

  it("contagem no inventário livre: quantidade 0 vira Zerar produto, confirma e envia 0 sem lote nem datas", async () => {
    sessionStorage.setItem("coletor_inv_end_rodada", JSON.stringify(rodada));
    sessionStorage.setItem("coletor_inventario_tipo", "LIVRE");
    mocks.codigo = "789";
    mocks.execute.mockResolvedValue({ success: true, data: { sucesso: true, codigo: "PARTE_REGISTRADA",
      dados: { parte_id: "z1", zerado: true, quantidade: 0 } } });
    await montar(<InventarioEnderecoContagemPage onNavigate={mocks.navegar} />);
    await clicar(botao(/Ler produto/)[0]);
    await act(async () => { await new Promise((r) => setTimeout(r, 10)); });
    await digitar(container.querySelector('input[type="number"]') as HTMLInputElement, "0");
    expect(botao(/^Registrar leitura$/)).toHaveLength(0);
    expect(container.textContent).toContain("Com 0, o produto vai para 0 neste endereço ao fechar.");
    await clicar(botao(/^Zerar produto$/)[0]);
    expect(mocks.execute).not.toHaveBeenCalled();
    expect(container.textContent).toContain("Zerar 123456 neste endereço?");
    const noSheet = botao(/^Zerar produto$/);
    await clicar(noSheet[noSheet.length - 1]);
    expect(mocks.execute).toHaveBeenCalledWith("rpc_coletor_inventario_endereco_parte", expect.objectContaining({
      p_rodada_id: "r1", p_ean: "789", p_quantidade: 0, p_lote: null, p_validade: null, p_fabricacao: null }));
  });

  it("contagem fora do livre: quantidade 0 não registra nem oferece zerar", async () => {
    sessionStorage.setItem("coletor_inv_end_rodada", JSON.stringify(rodada));
    mocks.codigo = "789";
    await montar(<InventarioEnderecoContagemPage onNavigate={mocks.navegar} />);
    await clicar(botao(/Ler produto/)[0]);
    await act(async () => { await new Promise((r) => setTimeout(r, 10)); });
    await digitar(container.querySelector('input[type="number"]') as HTMLInputElement, "0");
    expect(botao(/^Zerar produto$/)).toHaveLength(0);
    expect(botao(/^Registrar leitura$/)[0]?.disabled).toBe(true);
  });

  it("contagem: produto lido com 0 aparece como Zerado, com a leitura e o Desfazer", async () => {
    sessionStorage.setItem("coletor_inv_end_rodada", JSON.stringify(rodada));
    sessionStorage.setItem("coletor_inventario_tipo", "LIVRE");
    mocks.rpc.mockImplementation(async (nome: string) => {
      if (nome === "rpc_coletor_inventario_endereco_resumo") {
        return { data: { sucesso: true, dados: { rodada_id: "r1", rodada: 1, status: "ABERTO", endereco: rodada.endereco,
          produtos: [{ produto_id: "p9", sku: "SKU-9", descricao: "Produto 9", lote: null, validade: null, quantidade: 0, zerado: true,
            partes: [{ parte_id: "z9", embalagem: "UN", fator: 1, quantidade_informada: 0, quantidade: 0, zerado: true, criado_em: "2026-12-15T10:00:00Z" }] }],
          total_produtos: 1, total_partes: 1 } }, error: null };
      }
      return { data: [], error: null };
    });
    await montar(<InventarioEnderecoContagemPage onNavigate={mocks.navegar} />);
    expect(container.textContent).toContain("Zerado");
    expect(container.textContent).toContain("Lido com 0");
    expect(container.textContent).not.toContain("A ler");
    expect(botao(/^Desfazer$/)).toHaveLength(1);
  });

  it("serviço: só o inventário livre aceita leitura com 0", () => {
    expect(aceitaLeituraZero("LIVRE")).toBe(true);
    expect(aceitaLeituraZero("GERAL")).toBe(false);
    expect(aceitaLeituraZero(null)).toBe(false);
    guardarTipoInventario("LIVRE");
    expect(lerTipoInventario()).toBe("LIVRE");
    guardarTipoInventario(null);
    expect(lerTipoInventario()).toBeNull();
  });

  it("serviço: escopo que limita endereço × produto e rótulos dos tipos", () => {
    expect(escopoLimitaEndereco({ tipo: "ZONA", produto_id: null, grupo_id: null, subgrupo_id: null, rotulo: "Z" })).toBe(true);
    expect(escopoLimitaEndereco({ tipo: "ROTATIVO", produto_id: null, grupo_id: null, subgrupo_id: null, rotulo: null })).toBe(false);
    expect(escopoLimitaProduto({ tipo: "ROTATIVO", produto_id: null, grupo_id: null, subgrupo_id: null, rotulo: null })).toBe(true);
    expect(escopoLimitaProduto({ tipo: "GERAL", produto_id: null, grupo_id: null, subgrupo_id: null, rotulo: null })).toBe(false);
    expect(textoEscopo({ tipo: "ROTATIVO", produto_id: null, grupo_id: null, subgrupo_id: null, rotulo: "Saídas · 01/11/2026 a 30/11/2026" }))
      .toBe("Rotativo · Saídas · 01/11/2026 a 30/11/2026");
    expect(textoEscopo({ tipo: "ENDERECO", produto_id: null, grupo_id: null, subgrupo_id: null, rotulo: "R01-P01-N01-A01" })).toBe("Por endereço · R01-P01-N01-A01");
  });

  it("serviço: parâmetros da leitura e rótulo da rodada", () => {
    expect(paramsParte({ rodadaId: "r1", ean: "789", quantidade: 3, idOperacao: "op" })).toEqual({
      p_rodada_id: "r1", p_ean: "789", p_quantidade: 3, p_lote: null, p_validade: null, p_fabricacao: null, p_id_operacao: "op",
    });
    expect(rotuloRodada(1)).toBe("1ª contagem");
    expect(rotuloRodada(2)).toBe("Recontagem · 2ª contagem");
  });
});
