import { describe, expect, it } from "vitest";
import { avisosVinculos, bloqueioVinculos, rotuloTurno, type EstadoVinculos } from "../usuarioVinculos";
import { parseError } from "../errorMapper";

const base: EstadoVinculos = {
  empresaNome: "FL02",
  empresaId: "emp",
  armazemId: "",
  turnoId: "",
  zonaId: "",
  carregando: false,
  erro: false,
  armazens: [{ value: "a1", label: "Armazem 01" }],
  turnos: [{ value: "t1", label: "Diurno (07:00 - 17:00)" }],
  zonas: [],
};

describe("avisosVinculos", () => {
  it("sem empresa ou carregando não avisa nada", () => {
    expect(avisosVinculos({ ...base, empresaId: "" })).toEqual({});
    expect(avisosVinculos({ ...base, carregando: true })).toEqual({});
  });

  it("empresa sem armazém avisa e não trava", () => {
    const n = avisosVinculos({ ...base, armazens: [], turnos: [] });
    expect(n.armazem_id?.tone).toBe("muted");
    expect(n.armazem_id?.text).toContain("A empresa FL02 não tem armazém ativo");
    expect(bloqueioVinculos(n)).toBeNull();
  });

  it("armazém gravado de outra empresa trava o salvar", () => {
    const n = avisosVinculos({ ...base, armazemId: "de-outra-empresa" });
    expect(n.armazem_id?.tone).toBe("danger");
    expect(bloqueioVinculos(n)).toContain("O armazém gravado não é da empresa FL02");
  });

  it("turno gravado fora da lista do armazém trava o salvar", () => {
    const n = avisosVinculos({ ...base, armazemId: "a1", turnoId: "t-outro" });
    expect(n.turno_id).toEqual({ tone: "danger", text: "O turno gravado não é do armazém Armazem 01. Escolha um turno dele." });
  });

  it("armazém sem turno e sem zona só informa", () => {
    const n = avisosVinculos({ ...base, armazemId: "a1", turnos: [] });
    expect(n.turno_id?.tone).toBe("muted");
    expect(n.zona_atividade_separacao?.text).toBe("O armazém Armazem 01 não tem zona de separação. O usuário separa em todas.");
    expect(bloqueioVinculos(n)).toBeNull();
  });

  it("zona sem armazém pede o armazém antes; zona gravada de outro armazém trava", () => {
    expect(avisosVinculos(base).zona_atividade_separacao?.text).toBe("Escolha o armazém para restringir a separação a uma zona.");
    const n = avisosVinculos({ ...base, armazemId: "a1", zonaId: "z-outra", zonas: [{ value: "z1", label: "Zona A" }] });
    expect(n.zona_atividade_separacao?.tone).toBe("danger");
  });

  it("tudo coerente não avisa", () => {
    const n = avisosVinculos({ ...base, armazemId: "a1", turnoId: "t1", zonaId: "z1", zonas: [{ value: "z1", label: "Zona A" }] });
    expect(Object.values(n).filter(Boolean)).toEqual([]);
  });

  it("falha ao carregar trava com mensagem de o que fazer", () => {
    const n = avisosVinculos({ ...base, erro: true });
    expect(bloqueioVinculos(n)).toContain("Feche e abra de novo");
  });
});

describe("rotuloTurno", () => {
  it("mostra o horário quando existe", () => {
    expect(rotuloTurno({ descricao: "Diurno", hora_inicio: "07:00:00", hora_fim: "17:00:00" })).toBe("Diurno (07:00 - 17:00)");
    expect(rotuloTurno({ descricao: "Livre" })).toBe("Livre");
  });
});

describe("erros do gatilho do cadastro de usuário", () => {
  it.each([
    ["USUARIO_ARMAZEM_OUTRA_EMPRESA", "Armazém de outra empresa."],
    ["USUARIO_TURNO_OUTRA_EMPRESA", "Turno de outra empresa."],
    ["USUARIO_TURNO_FORA_DO_ARMAZEM", "Turno de outro armazém."],
    ["USUARIO_ZONA_FORA_DO_ARMAZEM", "Zona de separação de outro armazém."],
  ])("%s vira mensagem legível", (codigo, titulo) => {
    const p = parseError({ code: "P0001", message: JSON.stringify({ codigo, mensagem: "Texto do banco." }) });
    expect(p.type).toBe("business");
    expect(p.title).toBe(titulo);
    expect(p.details).toBe("Texto do banco.");
  });
});
