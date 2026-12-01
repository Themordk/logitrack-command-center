import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { describe, expect, it } from "vitest";
import { parseError } from "@/lib/errorMapper";
import {
  pendenciaConfirmacao,
  rotuloStatusMovimento,
  type PreviaCancelarExcluir,
} from "@/lib/movimentoEntradaCancelarExcluirService";

const migration = readFileSync(
  resolve(__dirname, "../../../supabase/migrations/20261201120000_movimento_entrada_cancelar_excluir_documento.sql"),
  "utf8",
);

const previa = (over: Partial<PreviaCancelarExcluir> = {}): PreviaCancelarExcluir => ({
  movimento_entrada_id: "m1",
  numero_movimento: 670,
  status: "LIB_ARMAZENAGEM",
  pode: true,
  bloqueios: [],
  documentos: [{ id: "d1", numero_nota: "123", parceiro: "Fornecedor", status: 1, integracao_estado: "nao_integra" }],
  resumo: { itens: 3, itens_conferidos: 3, qtd_conferida: 30, tarefas_a_cancelar: 2, hus_a_descartar: 0, documentos_integrados: 0 },
  motivos: [
    { id: "a", descricao: "NF com erro", exige_observacao: false },
    { id: "b", descricao: "Outro", exige_observacao: true },
  ],
  ...over,
});

describe("cancelar movimento e excluir documento", () => {
  it("só libera o botão com prévia sem bloqueio, motivo, observação exigida e ciência", () => {
    expect(pendenciaConfirmacao(undefined, "a", "", true)).not.toBeNull();
    expect(pendenciaConfirmacao(previa({ pode: false }), "a", "", true)).not.toBeNull();
    expect(pendenciaConfirmacao(previa(), "", "", true)).toBe("Selecione o motivo.");
    expect(pendenciaConfirmacao(previa(), "b", "  ", true)).toBe("Este motivo exige observação.");
    expect(pendenciaConfirmacao(previa(), "a", "", false)).not.toBeNull();
    expect(pendenciaConfirmacao(previa(), "a", "", true)).toBeNull();
    expect(pendenciaConfirmacao(previa(), "b", "NF duplicada", true)).toBeNull();
  });

  it("rótulo do status em caixa de frase", () => {
    expect(rotuloStatusMovimento("LIB_ARMAZENAGEM")).toBe("Liberado para armazenagem");
    expect(rotuloStatusMovimento("EM_CONFERENCIA")).toBe("Em conferência");
    expect(rotuloStatusMovimento(null)).toBe("—");
  });

  it("todo código de bloqueio que o banco devolve tem mensagem no errorMapper", () => {
    const codigos = new Set([...migration.matchAll(/'(CANC_EXCL_[A-Z_]+)'/g)].map((m) => m[1]));
    expect(codigos.size).toBeGreaterThan(5);
    for (const codigo of codigos) {
      const p = parseError({ message: JSON.stringify({ codigo, mensagem: "detalhe do banco" }) });
      expect(p.errorCode).toBe(codigo);
      expect(p.details).toBe("detalhe do banco");
    }
  });

  it("a recusa do banco mostra a mensagem dele como detalhe", () => {
    const p = parseError({
      message: JSON.stringify({ codigo: "CANC_EXCL_EXECUCAO_EM_ANDAMENTO", mensagem: "Há tarefa em execução com: Maria." }),
    });
    expect(p.title).toBe("Há tarefa em execução neste movimento.");
    expect(p.details).toContain("Maria");
  });
});
