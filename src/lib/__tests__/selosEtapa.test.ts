import { describe, expect, it } from "vitest";
import { seloInventario, seloTarefa, SELO_INVENTARIO } from "@/lib/selosEtapa";
import { CARGA_STATUS_TONE } from "@/lib/cargaExibicao";

describe("selos por etapa (coletor e carga)", () => {
  it("tarefa: pendente/atribuída esperam (warning), execução = info, concluída = success, cancelada = neutral", () => {
    expect(seloTarefa("PENDENTE")).toEqual({ rotulo: "Pendente", tom: "warning" });
    expect(seloTarefa(null)).toEqual({ rotulo: "Pendente", tom: "warning" });
    expect(seloTarefa("ATRIBUIDA").tom).toBe("warning");
    expect(seloTarefa("EM_EXECUCAO")).toEqual({ rotulo: "Em execução", tom: "info" });
    expect(seloTarefa("CONCLUIDA").tom).toBe("success");
    expect(seloTarefa("CANCELADA").tom).toBe("neutral");
  });

  it("inventário e carga: cinza só para cancelado", () => {
    const cinzaInv = Object.entries(SELO_INVENTARIO).filter(([, v]) => v.tom === "neutral").map(([k]) => k);
    expect(cinzaInv).toEqual(["CANCELADO"]);
    expect(seloInventario("EM_CONTAGEM")).toEqual({ rotulo: "Em contagem", tom: "info" });
    const cinzaCarga = Object.entries(CARGA_STATUS_TONE).filter(([, t]) => t === "neutral").map(([k]) => k);
    expect(cinzaCarga).toEqual(["CANCELADA"]);
    expect(CARGA_STATUS_TONE.LIBERADA).toBe("warning");
    expect(CARGA_STATUS_TONE.FECHADA).toBe("success");
  });
});
