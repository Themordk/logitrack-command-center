import { describe, expect, it } from "vitest";
import {
  agruparPorEtapa,
  argsSalvarRegra,
  descreverRepeticao,
  formDaRegra,
  formatarJanela,
  mensagemErroRegra,
  regraEfetiva,
  resultadosPermitidos,
  validarRegra,
  type EventoRegra,
  type RegraGravada,
} from "@/lib/ocorrenciaRegras";
import { criarAcessoOcorrencias } from "@/modules/ocorrencias/ocorrenciaAcesso";
import { MENU_GRUPOS, menuGrupoDoModulo } from "@/lib/menuRegistry";

const regra = (parcial: Partial<RegraGravada>): RegraGravada => ({
  id: "r1", armazem_id: null, evento_codigo: "SEP.ENDERECO_INCORRETO", resultado: "TRATAR", limite_ocorrencias: 1,
  janela_minutos: null, contar_por: null, motivo_ocorrencia_id: null, prioridade: null, sla_horas: null,
  perfil_responsavel_id: null, ...parcial,
});

const coletor: EventoRegra = {
  codigo: "SEP.ENDERECO_INCORRETO", etapa: "SEPARACAO", descricao: "Endereço lido diferente do esperado na separação",
  fonte: "COLETOR", obrigatorio: false,
  padrao: { resultado: "TRATAR", limite_ocorrencias: 2, janela_minutos: 60, contar_por: "OPERADOR" },
  regra_todos: null, regra_armazem: null, eventos_7d: 0, ocorrencias_7d: 0,
};

const banco: EventoRegra = {
  ...coletor, codigo: "SEP.CORTE", descricao: "Corte de item", fonte: "BANCO", obrigatorio: true,
  padrao: { resultado: "TRATAR", limite_ocorrencias: 1, janela_minutos: null, contar_por: null },
};

describe("regraEfetiva (mesma precedência do banco)", () => {
  it("sem regra vale o padrão do catálogo", () => {
    const ef = regraEfetiva(coletor);
    expect(ef.origem).toBe("PADRAO");
    expect(descreverRepeticao(ef)).toBe("2 vezes em 1 h, por operador");
  });

  it("regra do armazém vence a de todos os armazéns", () => {
    const ev = { ...coletor, regra_todos: regra({ resultado: "INFORMATIVA" }), regra_armazem: regra({ armazem_id: "a1", resultado: "SO_EVENTO" }) };
    expect(regraEfetiva(ev).origem).toBe("ARMAZEM");
    expect(regraEfetiva(ev).resultado).toBe("SO_EVENTO");
    expect(regraEfetiva({ ...ev, regra_armazem: null }).origem).toBe("TODOS");
  });

  it("descreve repetição só quando gera ocorrência", () => {
    expect(descreverRepeticao({ resultado: "SO_EVENTO", limite_ocorrencias: 3, janela_minutos: 60, contar_por: "OPERADOR" })).toBe("—");
    expect(descreverRepeticao({ resultado: "TRATAR", limite_ocorrencias: 1, janela_minutos: null, contar_por: null })).toBe("Cada evento");
    expect(descreverRepeticao({ resultado: "TRATAR", limite_ocorrencias: 3, janela_minutos: 90, contar_por: "TAREFA" })).toBe("3 vezes em 1 h 30 min, por tarefa");
    expect(formatarJanela(45)).toBe("45 min");
    expect(formatarJanela(120)).toBe("2 h");
  });
});

describe("formulário da regra", () => {
  it("evento obrigatório só aceita A tratar ou Informativa", () => {
    expect(resultadosPermitidos(banco)).toEqual(["TRATAR", "INFORMATIVA"]);
    const form = { ...formDaRegra(banco, false), resultado: "DESLIGADO" as const };
    expect(validarRegra(banco, form).resultado).toMatch(/sempre gera ocorrência/);
  });

  it("repetição acima de 1 exige janela; limites como no banco", () => {
    const base = formDaRegra(coletor, false);
    expect(validarRegra(coletor, { ...base, limite_ocorrencias: "3", janela_minutos: "" }).janela_minutos).toBeTruthy();
    expect(validarRegra(coletor, { ...base, limite_ocorrencias: "101" }).limite_ocorrencias).toBeTruthy();
    expect(validarRegra(coletor, { ...base, limite_ocorrencias: "1", janela_minutos: "" })).toEqual({});
    expect(validarRegra(coletor, { ...base, sla_horas: "0" }).sla_horas).toBeTruthy();
  });

  it("formulário parte da regra do escopo; armazém sem regra própria parte da efetiva", () => {
    const ev = { ...coletor, regra_todos: regra({ resultado: "INFORMATIVA", limite_ocorrencias: 3, janela_minutos: 30, contar_por: "PRODUTO", sla_horas: 4 }) };
    expect(formDaRegra(ev, false)).toMatchObject({ resultado: "INFORMATIVA", limite_ocorrencias: "3", janela_minutos: "30", contar_por: "PRODUTO", sla_horas: "4" });
    expect(formDaRegra(ev, true)).toMatchObject({ resultado: "INFORMATIVA", limite_ocorrencias: "3", sla_horas: "" });
  });

  it("argumentos: evento do banco não envia repetição; Só registrar não envia motivo nem prazo", () => {
    const f = { ...formDaRegra(banco, false), limite_ocorrencias: "5", janela_minutos: "30", sla_horas: "8", motivo_ocorrencia_id: "m1" };
    expect(argsSalvarRegra(banco.codigo, null, banco, f)).toMatchObject({
      p_limite_ocorrencias: 1, p_janela_minutos: null, p_contar_por: null, p_sla_horas: 8, p_motivo_ocorrencia_id: "m1",
    });
    const so = { ...formDaRegra(coletor, false), resultado: "SO_EVENTO" as const, motivo_ocorrencia_id: "m1", sla_horas: "8" };
    expect(argsSalvarRegra(coletor.codigo, "a1", coletor, so)).toMatchObject({
      p_armazem_id: "a1", p_resultado: "SO_EVENTO", p_limite_ocorrencias: 1, p_motivo_ocorrencia_id: null, p_sla_horas: null,
    });
    const rep = { ...formDaRegra(coletor, false), limite_ocorrencias: "3", janela_minutos: "120", contar_por: "OPERADOR" as const };
    expect(argsSalvarRegra(coletor.codigo, null, coletor, rep)).toMatchObject({ p_limite_ocorrencias: 3, p_janela_minutos: 120, p_contar_por: "OPERADOR" });
  });
});

describe("listagem e erros", () => {
  it("agrupa por etapa na ordem do fluxo", () => {
    const rec = { ...coletor, codigo: "RECEB.X", etapa: "RECEBIMENTO" };
    const outro = { ...coletor, codigo: "X", etapa: "OUTROS" };
    expect(agruparPorEtapa([outro, coletor, rec]).map((g) => g.etapa)).toEqual(["RECEBIMENTO", "SEPARACAO", "OUTROS"]);
  });

  it("usa a mensagem do banco quando o código não está mapeado", () => {
    const err = { message: JSON.stringify({ codigo: "QA_CODIGO_NOVO", mensagem: "Mensagem que o banco escreveu." }) };
    expect(mensagemErroRegra(err, "padrão").titulo).toBe("Mensagem que o banco escreveu.");
    const semPermissao = { message: JSON.stringify({ codigo: "SEM_PERMISSAO_MODULO", mensagem: "Seu perfil não pode alterar regras." }) };
    expect(mensagemErroRegra(semPermissao, "padrão").titulo).toMatch(/permissão/);
    expect(mensagemErroRegra(new Error("rede"), "Falhou.").titulo).toBe("Falhou.");
  });

  it("código mapeado mostra título fixo e a mensagem do banco como detalhe", () => {
    const err = { message: JSON.stringify({ codigo: "OCORRENCIA_REGRA_INVALIDA", mensagem: "Prazo deve ficar entre 1 e 8760 horas." }) };
    const m = mensagemErroRegra(err, "padrão");
    expect(m.titulo).toBe("A regra tem um campo inválido.");
    expect(m.detalhe).toBe("Prazo deve ficar entre 1 e 8760 horas.");
  });
});

describe("acesso ao módulo e menu", () => {
  it("rotas visíveis seguem a permissão de cada tela", () => {
    const permitidos = new Set(["web.atividades.ocorrencias:READ", "web.ocorrencias.regras:READ"]);
    const acesso = criarAcessoOcorrencias((m, a) => permitidos.has(`${m}:${a}`));
    expect(acesso.rotasVisiveis.map((r) => r.path)).toEqual(["/atividades/ocorrencias", "/ocorrencias/regras"]);
    expect(acesso.pode("regras", "UPDATE")).toBe(false);
    expect(criarAcessoOcorrencias(() => false).temModulo).toBe(false);
  });

  it("telas de ocorrência e ações delas ficam no grupo Ocorrências, como grava o banco", () => {
    for (const codigo of ["web.atividades.ocorrencias", "web.atividades.ocorrencias.resolver", "web.config.motivos-ocorrencia",
      "web.config.ocorrencia-sla", "web.ocorrencias.regras"]) {
      expect(menuGrupoDoModulo(codigo), codigo).toBe("ocorrencias");
    }
    expect(menuGrupoDoModulo("web.atividades.inventario")).toBe("operacao");
    expect(menuGrupoDoModulo("web.config.perfis")).toBe("configuracoes");
    const grupo = MENU_GRUPOS.find((g) => g.id === "ocorrencias");
    expect(grupo?.itens.map((i) => i.path)).toEqual(["/atividades/ocorrencias", "/ocorrencias/regras", "/config/motivos-ocorrencia", "/config/ocorrencia-sla"]);
  });
});
