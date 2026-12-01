import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { describe, expect, it } from "vitest";
import { parseError } from "@/lib/errorMapper";
import { ACAO } from "@/lib/acoesOperacao";
import { ehAcaoSensivel } from "@/lib/perfisAcesso";
import { pendenciaConfirmacao } from "@/lib/cancelarExcluir";
import {
  previaOndaParaComum,
  rotuloStatusOnda,
  type PreviaOndaCancelarExcluir,
} from "@/lib/ondaCancelarExcluirService";

const migration = readFileSync(
  resolve(__dirname, "../../../supabase/migrations/20261201180000_onda_cancelar_excluir_documento.sql"),
  "utf8",
);

const previa = (over: Partial<PreviaOndaCancelarExcluir> = {}): PreviaOndaCancelarExcluir => ({
  movimento_saida_id: "o1",
  numero_onda: 1003,
  status: "LIBERADO",
  pode: true,
  bloqueios: [],
  documentos: [{ id: "d1", numero_pedido: 4521, parceiro: "Cliente A", status: 1, integracao_estado: "nao_integra" }],
  volumes: ["VOL-000040"],
  resumo: { itens: 4, itens_com_corte: 0, tarefas_a_cancelar: 4, volumes_a_cancelar: 1, documentos_integrados: 0 },
  motivos: [{ id: "m", descricao: "Pedido duplicado", exige_observacao: false }],
  ...over,
});

describe("cancelar onda e excluir pedidos", () => {
  it("adapta a prévia do banco para o diálogo comum", () => {
    const c = previaOndaParaComum(previa());
    expect(c.numero).toBe(1003);
    expect(c.rotuloStatus).toBe("Liberada");
    expect(c.documentos).toEqual([{ id: "d1", rotulo: "Pedido 4521", parceiro: "Cliente A" }]);
    expect(c.avisos[0]).toContain("4 tarefa(s) de separação");
    expect(c.avisos.some((a) => a.includes("VOL-000040"))).toBe(true);
    expect(c.avisos.some((a) => a.includes("corte"))).toBe(false);
  });

  it("avisa corte e pedidos já enviados ao ERP", () => {
    const c = previaOndaParaComum(previa({
      volumes: [],
      resumo: { itens: 2, itens_com_corte: 1, tarefas_a_cancelar: 0, volumes_a_cancelar: 0, documentos_integrados: 2 },
    }));
    expect(c.avisos.some((a) => a.includes("1 item(ns) com corte"))).toBe(true);
    expect(c.avisos.some((a) => a.includes("2 pedido(s) já tiveram etapas enviadas ao ERP"))).toBe(true);
    expect(c.avisos.some((a) => a.includes("volume"))).toBe(false);
  });

  it("rótulo do status da onda em caixa de frase", () => {
    expect(rotuloStatusOnda("CRIADA")).toBe("Criada");
    expect(rotuloStatusOnda("EM_PICKING")).toBe("Em separação");
    expect(rotuloStatusOnda(undefined)).toBe("—");
  });

  it("botão só libera com prévia sem bloqueio, motivo e ciência", () => {
    const c = previaOndaParaComum(previa());
    expect(pendenciaConfirmacao(previaOndaParaComum(previa({ pode: false })), "m", "", true)).not.toBeNull();
    expect(pendenciaConfirmacao(c, "", "", true)).toBe("Selecione o motivo.");
    expect(pendenciaConfirmacao(c, "m", "", false)).not.toBeNull();
    expect(pendenciaConfirmacao(c, "m", "", true)).toBeNull();
  });

  it("a ação é sensível em Perfis de Acesso", () => {
    expect(ehAcaoSensivel({ codigo: ACAO.ondaCancelarExcluirDocumento }, "EXECUTE")).toBe(true);
  });

  it("todo código de bloqueio que o banco devolve tem mensagem no errorMapper", () => {
    const codigos = new Set([...migration.matchAll(/'(CANC_EXCL_[A-Z_]+)'/g)].map((m) => m[1]));
    expect(codigos.has("CANC_EXCL_ONDA_ITEM_SEPARADO")).toBe(true);
    for (const codigo of codigos) {
      const p = parseError({ message: JSON.stringify({ codigo, mensagem: "detalhe do banco" }) });
      expect(p.errorCode).toBe(codigo);
      expect(p.details).toBe("detalhe do banco");
    }
  });
});
