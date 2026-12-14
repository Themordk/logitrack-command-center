import { beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({ rpc: vi.fn() }));
vi.mock("@/integrations/supabase/client", () => ({ supabase: { rpc: mocks.rpc } }));

import {
  buscarArmazenagemMovimento,
  descreverConteudoHU,
  descreverHU,
  ErroArmazenagem,
  minutosReserva,
  seloHU,
  textoPendenciasArmazenagem,
} from "@/modules/armazenagem/armazenagemMovimento";
import { parseError } from "@/lib/errorMapper";

const resp = (data: unknown) => Promise.resolve({ data, error: null });

describe("buscarArmazenagemMovimento", () => {
  beforeEach(() => mocks.rpc.mockReset());

  it("separa HUs e itens soltos e monta o mapa de EAN", async () => {
    mocks.rpc.mockReturnValue(resp({
      sucesso: true, codigo: "OK",
      dados: {
        movimento: { id: "m1", numero: 332, status: "LIB_ARMAZENAGEM", armazem_id: "a1" },
        hus: [{ hu_id: "h1", codigo_hu: "HU-000000113", status: "FECHADA", tipo_hu: "PALLET", tamanho: "M", produtos: 1, unidades: 38, pendentes: 0, pode_armazenar: true, motivo: null }],
        soltos: [{ tarefa_id: "t1", produto_id: "p1", sku: "6850317", descricao: "REPARO", qtd_restante: "10", qtd_em_hu: 0 }],
        eans: [{ produto_id: "p1", ean: "7890000000017", fator: 1, ativo: true }, { produto_id: "p1", ean: " ", fator: 1, ativo: true }],
        armazenados: { hus: 0, itens: 0 },
        totais: { hus: 1, itens_soltos: 1, unidades_hu: 38, unidades_soltas: 10 },
      },
    }));
    const r = await buscarArmazenagemMovimento("m1");
    expect(mocks.rpc).toHaveBeenCalledWith("rpc_coletor_armazenagem_movimento", { p_movimento_entrada_id: "m1" });
    expect(r.hus).toHaveLength(1);
    expect(r.soltos[0].qtd_restante).toBe(10);
    expect(r.eanMap).toEqual({ "7890000000017": [{ produto_id: "p1", fator: 1 }] });
  });

  it("recusa do banco vira erro com código", async () => {
    mocks.rpc.mockReturnValue(resp({ sucesso: false, codigo: "MOVIMENTO_NAO_ENCONTRADO", mensagem: "Movimento não encontrado. Atualize a lista." }));
    const erro = await buscarArmazenagemMovimento("x").catch((e: unknown) => e);
    expect(erro).toBeInstanceOf(ErroArmazenagem);
    expect(parseError(erro)).toMatchObject({ errorCode: "MOVIMENTO_NAO_ENCONTRADO" });
  });
});

describe("textos da armazenagem", () => {
  it("resume HUs e itens soltos", () => {
    expect(textoPendenciasArmazenagem(2, 1)).toBe("2 HUs · 1 item solto");
    expect(textoPendenciasArmazenagem(1, 0)).toBe("1 HU");
    expect(textoPendenciasArmazenagem(0, 4)).toBe("4 itens soltos");
    expect(textoPendenciasArmazenagem(0, 0)).toBe("");
    expect(textoPendenciasArmazenagem(null, undefined)).toBe("");
  });

  it("descreve a HU em caixa de frase", () => {
    expect(descreverHU("PALLET", "M")).toBe("Pallet · tamanho M");
    expect(descreverHU("CAIXA", null)).toBe("Caixa");
    expect(descreverConteudoHU(1, 38)).toBe("1 produto · 38 un.");
    expect(descreverConteudoHU(2, 1200)).toBe("2 produtos · 1.200 un.");
  });

  it("selo da HU segue as cores por etapa", () => {
    expect(seloHU("FECHADA")).toEqual({ rotulo: "Fechada", tom: "warning" });
    expect(seloHU("ARMAZENADA").tom).toBe("success");
    expect(seloHU("DESCARTADA")).toEqual({ rotulo: "Encerrada", tom: "neutral" });
  });

  it("minutos da reserva arredondam para cima e não ficam negativos", () => {
    const agora = Date.parse("2026-12-09T12:00:00Z");
    expect(minutosReserva("2026-12-09T12:09:30Z", agora)).toBe(10);
    expect(minutosReserva("2026-12-09T11:59:00Z", agora)).toBe(0);
    expect(minutosReserva(null, agora)).toBeNull();
  });
});
