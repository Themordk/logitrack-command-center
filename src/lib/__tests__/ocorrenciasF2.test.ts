import { beforeEach, describe, expect, it, vi } from "vitest";
import { act, renderHook, waitFor } from "@testing-library/react";
import {
  avisoDoDisparo,
  gravarPontosCache,
  lerPontosCache,
  montarContextoLeitura,
  pontoVisivel,
} from "@/lib/ocorrenciaColetor";
import { pontoEfetivo, pontoTemConfigNoEscopo, type PontoRegistro } from "@/lib/ocorrenciaRegras";

const execute = vi.fn();
const rpcMock = vi.fn();
const toastInfo = vi.fn();

vi.mock("@/contexts/TenantContext", () => ({
  useTenant: () => ({ tenantId: "t1", empresaId: "e1", armazemId: "a1" }),
}));
vi.mock("@/hooks/useOfflineAction", () => ({
  useOfflineAction: () => ({ execute, isOnline: true }),
}));
vi.mock("@/integrations/supabase/client", () => ({
  supabase: { rpc: (...args: unknown[]) => rpcMock(...args) },
}));
vi.mock("sonner", () => ({ toast: { info: (...a: unknown[]) => toastInfo(...a) } }));

import { useLeituraErrada } from "@/hooks/useLeituraErrada";
import { limparPontosOcorrencia, useOcorrenciaPonto } from "@/hooks/useOcorrenciaPonto";

describe("contexto da leitura errada", () => {
  it("leva empresa, armazém, hora do bipe e chave; descarta vazios", () => {
    const ctx = montarContextoLeitura(
      { empresaId: "e1", armazemId: null },
      { valorLido: " A-01 ", valorEsperado: "", tarefaId: "t9", produtoId: null, dados: {} },
      new Date("2026-12-08T13:00:00Z"),
      "leitura:fixa",
    );
    expect(ctx).toEqual({
      empresa_id: "e1",
      ocorrido_em: "2026-12-08T13:00:00.000Z",
      chave: "leitura:fixa",
      valor_lido: "A-01",
      tarefa_id: "t9",
    });
  });

  it("corta textos longos em 200 caracteres", () => {
    const ctx = montarContextoLeitura({ empresaId: "e1", armazemId: "a1" }, { valorLido: "x".repeat(500) });
    expect(String(ctx.valor_lido)).toHaveLength(200);
    expect(String(ctx.chave)).toMatch(/^leitura:/);
  });

  it("só avisa o operador quando a repetição abre a ocorrência", () => {
    expect(avisoDoDisparo({ resultado: "AGUARDANDO_REPETICAO" })).toBeNull();
    expect(avisoDoDisparo({ resultado: "OCORRENCIA_AGRUPADA", numero_ocorrencia: 9 })).toBeNull();
    expect(avisoDoDisparo({ resultado: "OCORRENCIA_CRIADA", numero_ocorrencia: 271 })).toMatch(/^Ocorrência 271 registrada/);
    expect(avisoDoDisparo(null)).toBeNull();
  });
});

describe("pontos de registro", () => {
  beforeEach(() => localStorage.clear());

  it("sem resposta do servidor, o botão aparece", () => {
    expect(pontoVisivel(null, "COLETOR.INICIO")).toBe(true);
    expect(pontoVisivel({ "COLETOR.INICIO": false }, "COLETOR.INICIO")).toBe(false);
    expect(pontoVisivel({ "COLETOR.INICIO": false }, "COLETOR.INVENTARIO")).toBe(true);
    expect(pontoVisivel({ "COLETOR.INICIO": false }, null)).toBe(true);
  });

  it("cache vale só para o mesmo armazém", () => {
    gravarPontosCache("a1", { "COLETOR.INICIO": false });
    expect(lerPontosCache("a1")).toEqual({ "COLETOR.INICIO": false });
    expect(lerPontosCache("a2")).toBeNull();
  });

  it("regra do armazém vence a geral, que vence o padrão", () => {
    const p: PontoRegistro = { codigo: "COLETOR.INICIO", area: "Início", descricao: "", telas: "", visivel_padrao: true, todos: false, armazem: null };
    expect(pontoEfetivo(p)).toEqual({ visivel: false, origem: "TODOS" });
    expect(pontoEfetivo({ ...p, armazem: true })).toEqual({ visivel: true, origem: "ARMAZEM" });
    expect(pontoEfetivo({ ...p, todos: null })).toEqual({ visivel: true, origem: "PADRAO" });
    expect(pontoTemConfigNoEscopo(p, false)).toBe(true);
    expect(pontoTemConfigNoEscopo(p, true)).toBe(false);
  });
});

describe("useLeituraErrada", () => {
  beforeEach(() => {
    execute.mockReset();
    toastInfo.mockReset();
  });

  it("envia ao disparo pela fila offline e avisa quando abre ocorrência", async () => {
    execute.mockResolvedValue({ success: true, offline: false, data: { resultado: "OCORRENCIA_CRIADA", numero_ocorrencia: 12 } });
    const { result } = renderHook(() => useLeituraErrada());
    act(() => result.current("SEP.ENDERECO_INCORRETO", { valorLido: "B-01", valorEsperado: "A-01", tarefaId: "t1" }));
    await waitFor(() => expect(toastInfo).toHaveBeenCalledTimes(1));
    const [nome, params] = execute.mock.calls[0];
    expect(nome).toBe("fn_ocorrencia_disparar");
    expect(params.p_evento_codigo).toBe("SEP.ENDERECO_INCORRETO");
    expect(params.p_contexto).toMatchObject({ empresa_id: "e1", armazem_id: "a1", valor_lido: "B-01", valor_esperado: "A-01", tarefa_id: "t1" });
  });

  it("falha no envio não lança erro nem avisa o operador", async () => {
    const aviso = vi.spyOn(console, "warn").mockImplementation(() => {});
    execute.mockRejectedValue(new Error("rede"));
    const { result } = renderHook(() => useLeituraErrada());
    expect(() => result.current("CONF.PRODUTO_FORA_PEDIDO", { valorLido: "789" })).not.toThrow();
    await waitFor(() => expect(aviso).toHaveBeenCalled());
    expect(toastInfo).not.toHaveBeenCalled();
    aviso.mockRestore();
  });
});

describe("useOcorrenciaPonto", () => {
  beforeEach(() => {
    localStorage.clear();
    limparPontosOcorrencia();
    rpcMock.mockReset();
  });

  it("esconde o botão quando a área está desligada e guarda a resposta", async () => {
    rpcMock.mockResolvedValue({ data: { "COLETOR.INVENTARIO": false, "COLETOR.INICIO": true }, error: null });
    const { result } = renderHook(() => useOcorrenciaPonto("COLETOR.INVENTARIO"));
    expect(result.current).toBe(true);
    await waitFor(() => expect(result.current).toBe(false));
    expect(rpcMock).toHaveBeenCalledWith("rpc_coletor_ocorrencia_pontos", { p_armazem_id: "a1" });
    expect(lerPontosCache("a1")).toEqual({ "COLETOR.INVENTARIO": false, "COLETOR.INICIO": true });
  });

  it("erro do servidor mantém o botão", async () => {
    rpcMock.mockResolvedValue({ data: null, error: { message: "falhou" } });
    const { result } = renderHook(() => useOcorrenciaPonto("COLETOR.INICIO"));
    await waitFor(() => expect(rpcMock).toHaveBeenCalled());
    expect(result.current).toBe(true);
  });
});
