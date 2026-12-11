import { beforeEach, describe, expect, it, vi } from "vitest";
import { renderHook, waitFor } from "@testing-library/react";

const m = vi.hoisted(() => ({ rpc: vi.fn(), from: vi.fn(), on: vi.fn(), canal: vi.fn() }));
vi.mock("@/integrations/supabase/client", () => {
  const canal = { on: (...a: unknown[]) => { m.on(...a); return canal; }, subscribe: () => canal };
  return { supabase: { rpc: m.rpc, from: m.from, channel: (n: string) => { m.canal(n); return canal; }, removeChannel: vi.fn() } };
});

import {
  ErroArmazenagem, documentoCanceladoNaTarefa, eansParaConferencia, guardarDocumentosTarefa, lerDocumentosTarefa,
  lerEnderecoArmazenagem, registrarSugestaoArmazenagem,
} from "@/lib/armazenagemService";
import { useCancelamentoListener } from "@/hooks/useCancelamentoListener";
import { parseError } from "@/lib/errorMapper";

beforeEach(() => { vi.clearAllMocks(); sessionStorage.clear(); });

describe("leituras da armazenagem pelo banco", () => {
  it("lê o endereço pela RPC com tarefa, destino e origem do cancelamento", async () => {
    m.rpc.mockResolvedValue({ data: { sucesso: true, codigo: "OK", dados: { endereco: { id: "e1", descricao: "R01", tipo: "PULMAO", situacao: "LIVRE", codigo: 101 }, aviso: "TIPO_DIFERENTE" } }, error: null });
    const r = await lerEnderecoArmazenagem({ codigo: "101", tarefaId: "t1", destinoTipo: "PICKING", origemCancelamentoId: "" });
    expect(m.rpc).toHaveBeenCalledWith("rpc_coletor_armz_ler_endereco", { p_codigo: "101", p_tarefa_id: "t1", p_destino_tipo: "PICKING", p_origem_cancelamento_id: null });
    expect(r).toEqual({ endereco: expect.objectContaining({ id: "e1" }), aviso: "TIPO_DIFERENTE" });
  });

  it("recusa do banco vira erro com código que o errorMapper traduz", async () => {
    m.rpc.mockResolvedValue({ data: { sucesso: false, codigo: "ENDERECO_OUTRO_ARMAZEM", mensagem: "O endereço R01 é do armazém B." }, error: null });
    const erro = await lerEnderecoArmazenagem({ codigo: "101", tarefaId: "t1" }).catch((e) => e);
    expect(erro).toBeInstanceOf(ErroArmazenagem);
    expect(erro.codigo).toBe("ENDERECO_OUTRO_ARMAZEM");
    const p = parseError(erro, "armazenagem-execucao-endereco");
    expect(p.title).toBe("Endereço de outro armazém.");
    expect(p.details).toBe("O endereço R01 é do armazém B.");
  });

  it("documento cancelado olha a tarefa e devolve a NF cancelada", async () => {
    m.rpc.mockResolvedValue({ data: { sucesso: true, codigo: "OK", dados: { cancelado: true, documento_entrada_id: "nf2", numero_nf: "101", motivo: null, origem: null } }, error: null });
    expect(await documentoCanceladoNaTarefa("t1")).toEqual({ cancelado: true, documentoEntradaId: "nf2", numeroNf: "101", motivo: "Cancelamento solicitado", origem: "ERP" });
    expect(m.rpc).toHaveBeenCalledWith("rpc_coletor_armz_documento_cancelado", { p_tarefa_id: "t1" });
  });

  it("registra a sugestão com id de operação e campos vazios como nulos", async () => {
    m.rpc.mockResolvedValue({ data: { sucesso: true, codigo: "JA_REGISTRADO", dados: { id: "x" } }, error: null });
    await registrarSugestaoArmazenagem({ tarefaId: "t1", enderecoEscolhidoId: "e1", enderecoRecomendadoId: "", motivo: "", quantidade: 24, idOperacao: "op" });
    expect(m.rpc).toHaveBeenCalledWith("rpc_coletor_armz_registrar_sugestao", {
      p_tarefa_id: "t1", p_endereco_escolhido_id: "e1", p_endereco_recomendado_id: null, p_endereco_destino_id: null,
      p_motivo: null, p_quantidade: 24, p_lote: null, p_id_operacao: "op",
    });
  });

  it("EANs normalizados e NFs guardadas para a tela seguinte", () => {
    expect(eansParaConferencia([{ ean: " 789x ", fator: 0 }])).toEqual([{ ean: "789X", fator: 1 }]);
    guardarDocumentosTarefa([{ id: "nf1", numero_nf: "1", status: 1, cancelado: false }]);
    expect(lerDocumentosTarefa().map((d) => d.id)).toEqual(["nf1"]);
    sessionStorage.setItem("coletor_armazenagem_documentos", "lixo");
    expect(lerDocumentosTarefa()).toEqual([]);
  });
});

describe("aviso de cancelamento com várias NFs", () => {
  it("vigia todas as NFs e confere pelo banco, sem ler documento_entrada", async () => {
    const verificar = vi.fn().mockResolvedValue({ documentoEntradaId: "nf2", numeroNota: "101", motivo: "Cancelada", origem: "ERP", estagio: "" });
    const { result } = renderHook(() => useCancelamentoListener(["nf1", "nf2"], "tenant", { verificar }));
    await waitFor(() => expect(result.current.cancelamento?.documentoEntradaId).toBe("nf2"));
    expect(m.on).toHaveBeenCalledWith("postgres_changes", expect.objectContaining({ filter: "referencia_id=in.(nf1,nf2)" }), expect.any(Function));
    expect(m.from).not.toHaveBeenCalled();
  });

  it("uma NF continua como antes", () => {
    m.from.mockReturnValue({ select: () => ({ eq: () => ({ in: () => ({ eq: () => ({ maybeSingle: () => Promise.resolve({ data: null }) }) }) }) }) });
    renderHook(() => useCancelamentoListener("nf1", "tenant"));
    expect(m.on).toHaveBeenCalledWith("postgres_changes", expect.objectContaining({ filter: "referencia_id=eq.nf1" }), expect.any(Function));
    expect(m.from).toHaveBeenCalledWith("documento_entrada");
  });
});
