import { describe, expect, it } from "vitest";
import { configInicial } from "./novoNo";
import { resumoNo } from "./resumoNo";
import type { FluxoNode } from "./definicaoRf";

function gatilho(entidade: string): FluxoNode {
  return { id: "g", type: "no", position: { x: 0, y: 0 }, data: { tipo: "gatilho.manual", nome: "g", config: { entidade }, extra: {} } } as unknown as FluxoNode;
}

describe("trava de limpeza e corte no nó Atualizar documento (padrão Não travar, dono 14/12/2026)", () => {
  it("nó novo nasce com Não travar em qualquer fluxo", () => {
    expect(configInicial("acao.atualizar_documento", [gatilho("documento_saida")])).toMatchObject({ travar_ajustes: "nao" });
    expect(configInicial("acao.atualizar_documento", [gatilho("documento_entrada")])).toMatchObject({ travar_ajustes: "nao" });
    expect(configInicial("acao.atualizar_documento", [])).toMatchObject({ travar_ajustes: "nao" });
  });

  it("o resumo no canvas só cita a trava quando ela foi ligada", () => {
    expect(resumoNo("acao.atualizar_documento", { travar_ajustes: "automatico" })).toContain("trava ajustes");
    expect(resumoNo("acao.atualizar_documento", { travar_ajustes: "sempre" })).toContain("trava ajustes");
    expect(resumoNo("acao.atualizar_documento", { travar_ajustes: "nao" })).not.toContain("trava ajustes");
    expect(resumoNo("acao.atualizar_documento", {})).not.toContain("trava ajustes");
  });
});
