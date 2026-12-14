import { describe, expect, it } from "vitest";
import {
  acaoPrincipal, ehInventarioLivre, faseDoInventario, partesProgresso, fmtDif, fmtMoeda, haQuantoTempo, itensParaFinalizar, larguraPartes, linhaColetor,
  linhaDecisao, linhaItem, motivoNaoFinaliza, textoProgresso,
  type Acompanhamento, type ParaFinalizar, type ProgressoInventario,
} from "../inventarioAcompanhamento.service";

const est = (p: Partial<Acompanhamento["estado"]>) => ({ recebendo_contagem: false, em_contagem: false, em_apuracao: false, aberto: false, finalizado: false, ...p });
const pf = (p: Partial<ParaFinalizar> = {}): ParaFinalizar => ({
  diferencas_enderecos: 0, diferencas_itens: 0, esperando_recontagem_enderecos: 0, esperando_recontagem_itens: 0,
  abertos_no_coletor: 0, saldo_sem_contar_enderecos: 0, saldo_sem_contar_skus: 0, pede_motivo: false, pode_finalizar: true, ...p,
});
const prog = (p: Partial<ProgressoInventario> = {}): ProgressoInventario => ({
  esperados: 150, concluidos: 128, em_contagem: 2, para_recontar: 3, com_diferenca: 2, falta_contar: 15, pct_concluido: 85.3, ...p,
});
const tudo = { encerrar: true, finalizar: true, erp: true };

describe("acompanhamento · inventário livre", () => {
  const livre = (e: Partial<Acompanhamento["estado"]>) =>
    ({ estado: est(e), inventario: { tipo_inventario: "LIVRE" } }) as Acompanhamento;

  it("finaliza direto da contagem; sem a permissão de finalizar, volta para encerrar", () => {
    expect(ehInventarioLivre(livre({ em_contagem: true }))).toBe(true);
    expect(acaoPrincipal(livre({ em_contagem: true }), tudo)).toBe("FINALIZAR");
    expect(acaoPrincipal(livre({ em_contagem: true }), { ...tudo, finalizar: false })).toBe("ENCERRAR");
    expect(acaoPrincipal({ estado: est({ em_contagem: true }), inventario: { tipo_inventario: "GERAL" } } as Acompanhamento, tudo)).toBe("ENCERRAR");
  });

  it("progresso sem total esperado e sem falta contar", () => {
    expect(textoProgresso(prog({ esperados: 0, concluidos: 3, com_diferenca: 0, para_recontar: 0, em_contagem: 1, falta_contar: 0 }), true))
      .toBe("3 endereços contados · 1 em contagem");
    expect(textoProgresso(prog({ esperados: 0, concluidos: 0, com_diferenca: 0, para_recontar: 0, em_contagem: 0 }), true))
      .toBe("Nenhum endereço contado ainda");
    expect(partesProgresso(true).map((p) => p.chave)).not.toContain("falta_contar");
    expect(partesProgresso().map((p) => p.chave)).toContain("falta_contar");
  });
});

describe("acompanhamento · fase e ação principal", () => {
  it("uma ação principal por fase, só com a permissão", () => {
    expect(faseDoInventario(est({ em_contagem: true }))).toBe("CONTAGEM");
    expect(acaoPrincipal({ estado: est({ em_contagem: true }) } as Acompanhamento, tudo)).toBe("ENCERRAR");
    expect(acaoPrincipal({ estado: est({ em_contagem: true }) } as Acompanhamento, { ...tudo, encerrar: false })).toBeNull();
    expect(acaoPrincipal({ estado: est({ em_apuracao: true }) } as Acompanhamento, tudo)).toBe("FINALIZAR");
    const fin = (status: string | null, elegivel = true) =>
      ({ estado: est({ finalizado: true }), erp: { elegivel, status, mensagem: null, atualizado_em: null } }) as Acompanhamento;
    expect(acaoPrincipal(fin("nao_enviado"), tudo)).toBe("ENVIAR_ERP");
    expect(acaoPrincipal(fin("erro"), tudo)).toBe("ENVIAR_ERP");
    expect(acaoPrincipal(fin("integrado"), tudo)).toBeNull();
    expect(acaoPrincipal(fin("nao_enviado", false), tudo)).toBeNull();
    expect(acaoPrincipal(fin("erro"), { ...tudo, erp: false })).toBeNull();
    expect(acaoPrincipal(undefined, tudo)).toBeNull();
  });

  it("diz por que Finalizar está desativado, na ordem do que impede", () => {
    expect(motivoNaoFinaliza(pf())).toBeNull();
    expect(motivoNaoFinaliza(pf({ pode_finalizar: false, diferencas_enderecos: 2, abertos_no_coletor: 1 }))).toBe("Decida as diferenças para liberar.");
    expect(motivoNaoFinaliza(pf({ pode_finalizar: false, esperando_recontagem_enderecos: 1 }))).toBe("Há endereços esperando recontagem.");
    expect(motivoNaoFinaliza(pf({ pode_finalizar: false, abertos_no_coletor: 1 }))).toBe("Feche ou descarte os endereços abertos no coletor.");
  });

  it("para finalizar: impede em vermelho, saldo sem contar em atenção, resolvido neutro", () => {
    const l = itensParaFinalizar(pf({ diferencas_enderecos: 2, saldo_sem_contar_enderecos: 15 }));
    expect(l.find((x) => x.chave === "diferencas")).toMatchObject({ valor: 2, texto: "Impede finalizar", tom: "danger" });
    expect(l.find((x) => x.chave === "saldo")).toMatchObject({ valor: 15, texto: "Pede motivo ao finalizar", tom: "warning" });
    expect(l.find((x) => x.chave === "coletor")).toMatchObject({ valor: 0, tom: "neutral" });
  });
});

describe("acompanhamento · progresso e textos", () => {
  it("barra por situação soma 100% e ignora partes vazias", () => {
    const partes = larguraPartes(prog({ em_contagem: 0 }));
    expect(partes.map((p) => p.chave)).toEqual(["concluidos", "para_recontar", "com_diferenca", "falta_contar"]);
    expect(Math.round(partes.reduce((s, p) => s + p.pct, 0))).toBe(100);
    expect(larguraPartes(prog({ esperados: 0, concluidos: 0, em_contagem: 0, para_recontar: 0, com_diferenca: 0, falta_contar: 0 }))).toEqual([]);
    expect(textoProgresso(prog())).toBe("128 de 150 endereços concluídos · 85,3%");
    expect(textoProgresso(prog({ esperados: 0 }))).toBe("Nenhum endereço com saldo no escopo");
  });

  it("diferença, dinheiro e tempo em pt-BR", () => {
    expect(fmtDif(-6)).toBe("−6");
    expect(fmtDif(1.5)).toBe("+1,5");
    expect(fmtDif(0)).toBe("0");
    expect(fmtMoeda(-42.3).replace(/\s/g, " ")).toBe("−R$ 42,30");
    expect(fmtMoeda(5.5).replace(/\s/g, " ")).toBe("+R$ 5,50");
    expect(haQuantoTempo("2026-12-07T18:00:00Z", "2026-12-07T18:00:30Z")).toBe("agora");
    expect(haQuantoTempo("2026-12-07T17:54:00Z", "2026-12-07T18:00:00Z")).toBe("há 6 min");
    expect(haQuantoTempo("2026-12-07T16:45:00Z", "2026-12-07T18:00:00Z")).toBe("há 1 h 15 min");
  });

  it("linhas da fila e do coletor", () => {
    expect(linhaItem({ sku: "4800094", descricao: "Parafuso 8 mm", saldo_sistema: 40, contado: 34, diferenca: -6, valor: -33 }))
      .toBe("4800094 Parafuso 8 mm · sistema 40 · contado 34 · −6");
    expect(linhaDecisao({ endereco_id: "e", rotulo: "R", rodada_atual: 2, ultimo_operador: "Paulo", itens: 1, valor: -42.3, pode_recontar: true, itens_lista: [] }).replace(/\s/g, " "))
      .toBe("−R$ 42,30 · 2ª contagem · Paulo");
    expect(linhaDecisao({ endereco_id: "e", rotulo: "R", rodada_atual: 1, ultimo_operador: null, itens: 1, valor: 0, pode_recontar: true, itens_lista: [] }))
      .toBe("1ª contagem");
    const c = { endereco_id: "e", rotulo: "R", operador: "Pedro", aberto_por_mim: false, aberto_em: "2026-12-07T17:58:00Z", rodada: 1, leituras: 1 };
    expect(linhaColetor(c, "2026-12-07T18:00:00Z")).toBe("Pedro · há 2 min · 1 leitura");
    expect(linhaColetor({ ...c, aberto_por_mim: true, leituras: 3 }, "2026-12-07T18:00:00Z")).toBe("Com você · há 2 min · 3 leituras");
  });
});
