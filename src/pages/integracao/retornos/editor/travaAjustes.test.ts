import { describe, expect, it } from "vitest";
import { configInicial } from "./novoNo";
import { resumoNo } from "./resumoNo";
import type { FluxoNode } from "./definicaoRf";

function gatilho(entidade: string): FluxoNode {
  return { id: "g", type: "no", position: { x: 0, y: 0 }, data: { tipo: "gatilho.manual", nome: "g", config: { entidade }, extra: {} } } as unknown as FluxoNode;
}

describe("trava de limpeza e corte no nó Atualizar documento", () => {
  it("nó novo em fluxo de saída nasce com Automático", () => {
    expect(configInicial("acao.atualizar_documento", [gatilho("documento_saida")])).toMatchObject({ travar_ajustes: "automatico" });
  });

  it("nó novo sem gatilho definido também nasce com Automático (padrão seguro)", () => {
    expect(configInicial("acao.atualizar_documento", [])).toMatchObject({ travar_ajustes: "automatico" });
  });

  it("nó novo em fluxo de entrada nasce sem trava", () => {
    expect(configInicial("acao.atualizar_documento", [gatilho("documento_entrada")])).toMatchObject({ travar_ajustes: "nao" });
  });

  it("o resumo no canvas só cita a trava quando ela está ligada", () => {
    expect(resumoNo("acao.atualizar_documento", { travar_ajustes: "automatico" })).toContain("trava ajustes");
    expect(resumoNo("acao.atualizar_documento", { travar_ajustes: "sempre" })).toContain("trava ajustes");
    expect(resumoNo("acao.atualizar_documento", { travar_ajustes: "nao" })).not.toContain("trava ajustes");
  });
});
