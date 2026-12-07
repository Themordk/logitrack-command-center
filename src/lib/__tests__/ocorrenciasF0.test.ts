import { describe, expect, it } from "vitest";
import { filtroArmazemMotivo, motivoParaGravar, novaChaveOcorrencia } from "@/lib/motivoOcorrencia";
import { situacaoPrazo } from "@/lib/ocorrenciaPrazo";
import { camposAlterados } from "@/lib/ocorrenciaTratamentoService";

describe("motivo de ocorrência · gravação", () => {
  it("armazém é escolha explícita: desligado grava nulo (todos os armazéns)", () => {
    expect(motivoParaGravar({ etapa_ocorrencia: "RECEBIMENTO", somente_armazem: false }, "arm-1").armazem_id).toBeNull();
    expect(motivoParaGravar({ etapa_ocorrencia: "RECEBIMENTO", somente_armazem: true }, "arm-1").armazem_id).toBe("arm-1");
  });

  it("vazios viram nulo e ação automática nunca fica vazia", () => {
    const m = motivoParaGravar({ etapa_ocorrencia: "RECEBIMENTO", tipo_ocorrencia_padrao: "", natureza_padrao: "", acao_automatica: "", sla_horas: "" }, null);
    expect(m.tipo_ocorrencia_padrao).toBeNull();
    expect(m.natureza_padrao).toBeNull();
    expect(m.acao_automatica).toBe("NENHUMA");
    expect(m.sla_horas).toBeNull();
  });

  it("flags que não se aplicam à etapa ficam desligadas", () => {
    const m = motivoParaGravar({ etapa_ocorrencia: "RECEBIMENTO", permite_corte: true, impede_entrega: true }, null);
    expect(m.permite_corte).toBe(false);
    expect(m.impede_entrega).toBe(false);
    const sep = motivoParaGravar({ etapa_ocorrencia: "SEPARACAO", permite_corte: true }, null);
    expect(sep.permite_corte).toBe(true);
  });

  it("não envia campos que saíram do formulário nem o campo de tela", () => {
    const m = motivoParaGravar({ etapa_ocorrencia: "OUTROS", categoria_padrao: "CORRETIVA", sla_notificar_percentual: 80, somente_armazem: true, id: "x" }, "a");
    expect(m).not.toHaveProperty("categoria_padrao");
    expect(m).not.toHaveProperty("sla_notificar_percentual");
    expect(m).not.toHaveProperty("somente_armazem");
    expect(m).not.toHaveProperty("id");
  });

  it("lista de motivos traz os de todos os armazéns e os do armazém atual", () => {
    expect(filtroArmazemMotivo("a1")).toBe("armazem_id.is.null,armazem_id.eq.a1");
    expect(filtroArmazemMotivo(null)).toBe("armazem_id.is.null");
  });

  it("chave de idempotência é única por abertura", () => {
    expect(novaChaveOcorrencia()).not.toBe(novaChaveOcorrencia());
    expect(novaChaveOcorrencia().startsWith("coletor:")).toBe(true);
  });
});

describe("prazo da ocorrência", () => {
  const agora = new Date("2026-12-07T12:00:00Z");
  it("encerrada não mostra prazo; informativa e sem prazo são neutras", () => {
    expect(situacaoPrazo({ status: "RESOLVIDA", vencimento_sla_em: "2026-12-07T10:00:00Z" }, agora)).toBeNull();
    expect(situacaoPrazo({ status: "ABERTA", natureza: "INFORMATIVA" }, agora)).toEqual({ rotulo: "Informativa", tom: "neutral" });
    expect(situacaoPrazo({ status: "ABERTA", natureza: "TRATAR" }, agora)).toEqual({ rotulo: "Sem prazo", tom: "neutral" });
  });
  it("vencido é danger; último quarto do prazo é warning; antes disso neutro", () => {
    expect(situacaoPrazo({ status: "ABERTA", criado_em: "2026-12-06T12:00:00Z", vencimento_sla_em: "2026-12-07T10:00:00Z" }, agora))
      .toEqual({ rotulo: "Vencido há 2 h", tom: "danger" });
    expect(situacaoPrazo({ status: "ABERTA", criado_em: "2026-12-06T16:00:00Z", vencimento_sla_em: "2026-12-07T14:00:00Z" }, agora)?.tom).toBe("warning");
    expect(situacaoPrazo({ status: "EM_TRATAMENTO", criado_em: "2026-12-07T11:00:00Z", vencimento_sla_em: "2026-12-08T11:00:00Z" }, agora))
      .toEqual({ rotulo: "Vence em 23 h", tom: "neutral" });
  });
});

describe("complemento da ocorrência", () => {
  const original = { tipo_ocorrencia: "OUTROS", prioridade: "NORMAL", categoria: "CORRETIVA", quantidade_esperada: 10, quantidade_real: 7, lote: null, validade: "2027-01-31" };
  const base = { tipo: "OUTROS", prioridade: "NORMAL", categoria: "CORRETIVA", qtdEsp: "10", qtdReal: "7", lote: "", validade: "2027-01-31" };
  it("sem mudança não envia nada", () => {
    expect(camposAlterados(original, base)).toEqual({});
  });
  it("envia só o que mudou, no formato da RPC", () => {
    expect(camposAlterados(original, { ...base, tipo: "AVARIA", qtdReal: "8", lote: "L1", validade: "" }))
      .toEqual({ tipo_ocorrencia: "AVARIA", quantidade_real: 8, lote: "L1", validade: null });
  });
});
