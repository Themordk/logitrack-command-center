import { describe, expect, it } from "vitest";
import { lerResultadoTrocaTipo, trocaDeTipo } from "../enderecoTrocaTipo";

describe("trocaDeTipo", () => {
  it("só pergunta quando o tipo escolhido é diferente do gravado", () => {
    expect(trocaDeTipo("PULMAO", "PICKING")).toBe(true);
    expect(trocaDeTipo("PICKING", "PULMAO")).toBe(true);
    expect(trocaDeTipo("PULMAO", "PULMAO")).toBe(false);
  });

  it("não pergunta em cadastro novo nem com o campo vazio", () => {
    expect(trocaDeTipo(undefined, "PICKING")).toBe(false);
    expect(trocaDeTipo("PULMAO", "")).toBe(false);
  });
});

describe("lerResultadoTrocaTipo", () => {
  it("troca livre", () => {
    expect(
      lerResultadoTrocaTipo({ sucesso: true, codigo: "TROCA_TIPO_LIVRE", mensagem: "Pode trocar o tipo.", dados: { pode: true, bloqueios: [] } }),
    ).toEqual({ pode: true, mensagem: "", bloqueios: [] });
  });

  it("troca bloqueada traz a mensagem do banco e os bloqueios", () => {
    const r = lerResultadoTrocaTipo({
      sucesso: true,
      codigo: "ENDERECO_TROCA_TIPO_BLOQUEADA",
      mensagem: "O endereço tem 4 HUs (HU-1, HU-2, HU-3…).",
      dados: { pode: false, bloqueios: [{ codigo: "TROCA_TIPO_HU_NO_ENDERECO", mensagem: "O endereço tem 4 HUs (HU-1, HU-2, HU-3…).", quantidade: 4 }] },
    });
    expect(r.pode).toBe(false);
    expect(r.mensagem).toBe("O endereço tem 4 HUs (HU-1, HU-2, HU-3…).");
    expect(r.bloqueios).toEqual([{ codigo: "TROCA_TIPO_HU_NO_ENDERECO", mensagem: "O endereço tem 4 HUs (HU-1, HU-2, HU-3…).", quantidade: 4 }]);
  });

  it("sem permissão ou resposta estranha não libera a troca", () => {
    expect(lerResultadoTrocaTipo({ sucesso: false, codigo: "SEM_PERMISSAO", mensagem: "Seu perfil não tem permissão." })).toEqual({
      pode: false,
      mensagem: "Seu perfil não tem permissão.",
      bloqueios: [],
    });
    expect(lerResultadoTrocaTipo(null).pode).toBe(false);
  });
});

describe("erro do gatilho ao salvar", () => {
  it("vira mensagem legível com o texto do banco", async () => {
    const { parseError } = await import("../errorMapper");
    const mensagem = "O endereço tem 1 HU (HU-000000119). Leve para outro pulmão pelo coletor em Movimentar pulmão › Mover HU e depois troque o tipo.";
    const parsed = parseError(
      { code: "P0001", message: JSON.stringify({ codigo: "ENDERECO_TROCA_TIPO_BLOQUEADA", mensagem, bloqueios: [] }) },
      "atualizar em vw_endereco_listagem",
    );
    expect(parsed.type).toBe("business");
    expect(parsed.errorCode).toBe("ENDERECO_TROCA_TIPO_BLOQUEADA");
    expect(parsed.title).toBe("Não dá para trocar o tipo deste endereço agora.");
    expect(parsed.details).toBe(mensagem);
  });

  it("pulmão sem maior HU aceita também vira mensagem legível", async () => {
    const { parseError } = await import("../errorMapper");
    const parsed = parseError({
      code: "P0001",
      message: JSON.stringify({ codigo: "ENDERECO_PULMAO_SEM_TAMANHO_HU", mensagem: "O endereço 27.10.4.1 é de pulmão e precisa da maior HU aceita." }),
    });
    expect(parsed.type).toBe("business");
    expect(parsed.details).toBe("O endereço 27.10.4.1 é de pulmão e precisa da maior HU aceita.");
  });
});
