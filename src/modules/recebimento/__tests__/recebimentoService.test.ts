import { beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({ rpc: vi.fn() }));
vi.mock("@/integrations/supabase/client", () => ({ supabase: { rpc: mocks.rpc } }));

import { buscarResumoConferencia, confirmarVolumes, ErroRecebimento, iniciarConferencia, liberarArmazenagem } from "@/modules/recebimento/recebimentoService";
import { parseError } from "@/lib/errorMapper";

const resp = (data: unknown) => Promise.resolve({ data, error: null });

describe("recebimentoService", () => {
  beforeEach(() => mocks.rpc.mockReset());

  it("confirmarVolumes manda a operação e devolve a divergência com esperados × contados", async () => {
    mocks.rpc.mockReturnValue(resp({
      sucesso: true, codigo: "VOLUMES_DIVERGENTES", mensagem: "Os volumes não batem com a NF.",
      dados: { esperados: 3, contados: 2 },
    }));
    const r = await confirmarVolumes("m1", 2, "op1");
    expect(mocks.rpc).toHaveBeenCalledWith("rpc_coletor_recebimento_confirmar_volumes",
      { p_movimento_entrada_id: "m1", p_volumes: 2, p_id_operacao: "op1" });
    expect(r).toEqual({ situacao: "divergentes", mensagem: "Os volumes não batem com a NF.", esperados: 3, contados: 2 });
  });

  it("confirmarVolumes trata volumes já confirmados como seguir em frente", async () => {
    mocks.rpc.mockReturnValue(resp({ sucesso: true, codigo: "VOLUMES_JA_CONFIRMADOS", mensagem: "Já confirmados." }));
    expect((await confirmarVolumes("m1", 3, "op2")).situacao).toBe("ja_confirmados");
  });

  it("recusa do banco vira erro com código que o errorMapper reconhece", async () => {
    mocks.rpc.mockReturnValue(resp({ sucesso: false, codigo: "VOLUMES_INVALIDOS", mensagem: "Informe um número inteiro." }));
    const erro = await confirmarVolumes("m1", 0, "op3").catch((e: unknown) => e);
    expect(erro).toBeInstanceOf(ErroRecebimento);
    expect(parseError(erro)).toMatchObject({ errorCode: "VOLUMES_INVALIDOS", title: "Quantidade de volumes inválida." });
  });

  it("iniciarConferencia lê tarefas, documentos e se precisa de volume", async () => {
    mocks.rpc.mockReturnValue(resp({
      sucesso: true, codigo: "CONFERENCIA_INICIADA",
      dados: { movimento_id: "m1", numero: "374", armazem_id: "a1", tarefas: null, documentos: ["d1"], precisa_confirmar_volume: true },
    }));
    expect(await iniciarConferencia("m1")).toEqual({
      movimentoId: "m1", numero: 374, armazemId: "a1", tarefas: [], documentos: ["d1"], precisaConfirmarVolume: true,
    });
  });

  it("buscarResumoConferencia converte números e mantém a ordem dos grupos do banco", async () => {
    mocks.rpc.mockReturnValue(resp({
      sucesso: true, codigo: "OK",
      dados: {
        numero: 374,
        itens: [{ tarefa_execucao_id: "e1", quantidade_executada: "5", tarefa_concluida: false }],
        grupos: [
          { codigo_hu: "HU-1", produtos: [{ produto_id: "p1", sku: "A1", descricao: "A", quantidade: "5", lotes: [], operadores: ["Ana"] }] },
          { codigo_hu: null, produtos: [{ produto_id: "p2", sku: "B2", descricao: "B", quantidade: "2", lotes: ["L1"], operadores: [] }] },
        ],
        totais: { produtos: 2, unidades: "7", hus: 1, divergentes: 1 },
      },
    }));
    const r = await buscarResumoConferencia("m1");
    expect(r.itens[0].quantidade_executada).toBe(5);
    expect(r.grupos.map((g) => g.codigo_hu)).toEqual(["HU-1", null]);
    expect(r.grupos[1].produtos[0].quantidade).toBe(2);
    expect(r.totais).toEqual({ produtos: 2, unidades: 7, hus: 1, divergentes: 1 });
    // banco sem o campo: o botão de liberar não aparece
    expect(r.liberarArmazenagem.pode).toBe(false);
    expect(r.podeArmazenar).toBe(false);
  });

  it("buscarResumoConferencia lê se pode liberar a armazenagem pelo coletor", async () => {
    mocks.rpc.mockReturnValue(resp({
      sucesso: true, codigo: "OK",
      dados: { numero: 333, itens: [], grupos: [], totais: { produtos: 3, unidades: 101, hus: 0, divergentes: 0 },
               liberar_armazenagem: { pode: true, codigo: "OK", mensagem: null }, pode_armazenar: true },
    }));
    const r = await buscarResumoConferencia("m333");
    expect(r.liberarArmazenagem).toEqual({ pode: true, codigo: "OK", mensagem: null });
    expect(r.podeArmazenar).toBe(true);
  });

  it("liberarArmazenagem manda a operação e lê tarefas e status", async () => {
    mocks.rpc.mockReturnValue(resp({
      sucesso: true, codigo: "ARMAZENAGEM_LIBERADA", mensagem: "Armazenagem do movimento 333 liberada.",
      dados: { status_movimento: "LIB_ARMAZENAGEM", tarefas_criadas: "3", pode_armazenar: false },
    }));
    const r = await liberarArmazenagem("m333", "op9");
    expect(mocks.rpc).toHaveBeenCalledWith("rpc_coletor_recebimento_liberar_armazenagem",
      { p_movimento_entrada_id: "m333", p_id_operacao: "op9" });
    expect(r).toEqual({ mensagem: "Armazenagem do movimento 333 liberada.", statusMovimento: "LIB_ARMAZENAGEM", tarefasCriadas: 3, podeArmazenar: false });
  });

  it("recusa da liberação vira erro que o errorMapper explica", async () => {
    mocks.rpc.mockReturnValue(resp({ sucesso: false, codigo: "LIBERAR_SEM_PERMISSAO", mensagem: "Seu perfil não libera." }));
    const erro = await liberarArmazenagem("m333", "op1").catch((e: unknown) => e);
    expect(parseError(erro)).toMatchObject({ errorCode: "LIBERAR_SEM_PERMISSAO", title: "Seu perfil não libera armazenagem pelo coletor." });
  });
});
