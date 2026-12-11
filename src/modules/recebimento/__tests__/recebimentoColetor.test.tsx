import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true });

import {
  gravarContextoMovimento, lerContextoMovimento, linhaParceiroNF, textoEncerrarHUs, textoTarefasLiberadas, textoTotais, totaisResumo,
} from "@/modules/recebimento/recebimentoColetor";
import { MovimentoEntradaCard, seloPrioridade } from "@/components/coletor/MovimentoEntradaCard";

describe("contexto e totais do recebimento no coletor", () => {
  beforeEach(() => sessionStorage.clear());

  it("descreve as tarefas criadas ao liberar pelo coletor", () => {
    expect(textoTarefasLiberadas(3)).toBe("3 tarefas de armazenagem criadas.");
    expect(textoTarefasLiberadas(1)).toBe("1 tarefa de armazenagem criada.");
    expect(textoTarefasLiberadas(0)).toBe("A armazenagem foi liberada.");
  });

  it("descreve o encerramento das HUs antes e depois de finalizar", () => {
    expect(textoEncerrarHUs(0, 0)).toBe("");
    expect(textoEncerrarHUs(2, 0)).toBe("2 HUs abertas serão fechadas.");
    expect(textoEncerrarHUs(0, 1)).toBe("1 HU vazia será descartada.");
    expect(textoEncerrarHUs(1, 3, true)).toBe("1 HU foi fechada e 3 HUs vazias foram descartadas.");
  });

  it("lê o contexto só do mesmo movimento", () => {
    gravarContextoMovimento({ id: "m1", numero: 152, parceiro: "Distribuidora Norte", notas: "171717" });
    expect(lerContextoMovimento("m1")?.numero).toBe(152);
    expect(lerContextoMovimento("m2")).toBeNull();
    expect(linhaParceiroNF({ parceiro: "Distribuidora Norte", notas: "171717" })).toBe("Distribuidora Norte · NF 171717");
  });

  it("soma produtos, unidades, HUs e divergências", () => {
    const t = totaisResumo([
      { sku: "A", codigo_hu: "HU-1", quantidade_executada: 24 },
      { sku: "B", codigo_hu: "HU-1", quantidade_executada: 40, divergente: true },
      { sku: "C", codigo_hu: null, quantidade_executada: 1036 },
    ]);
    expect(t).toEqual({ produtos: 3, unidades: 1100, hus: 1, divergentes: 1 });
    expect(textoTotais(t)).toBe("3 produtos · 1.100 un. · 1 HU");
    expect(textoTotais({ produtos: 1, unidades: 5, hus: 0 })).toBe("1 produto · 5 un.");
  });

  it("mostra prioridade só fora do normal", () => {
    expect(seloPrioridade("NORMAL")).toBeNull();
    expect(seloPrioridade("URGENTE")).toEqual({ rotulo: "Urgente", tom: "danger" });
    expect(seloPrioridade("MEDIA")).toEqual({ rotulo: "Média", tom: "warning" });
  });
});

describe("MovimentoEntradaCard", () => {
  let root: Root; let el: HTMLDivElement;
  beforeEach(() => { el = document.createElement("div"); document.body.appendChild(el); root = createRoot(el); });
  afterEach(() => { act(() => root.unmount()); el.remove(); });

  it("mostra status pela cor da etapa, NF em linha própria e quem está com o movimento", () => {
    act(() => root.render(
      <MovimentoEntradaCard numero={153} status="LIBERADO" prioridade="URGENTE" tipoEntrada="COMPRA" parceiro="Auto Peças Ceará"
        notas="171802" qtdDocumentos={2} box={null} itensPendentes={24} itensTotal={24} operadorNome={null}
        atribuidoAoUsuario={false} selecionado={false} onClick={() => {}} />,
    ));
    const t = el.textContent ?? "";
    expect(t).toContain("Movimento 153");
    expect(t).toContain("Liberado");
    expect(t).toContain("Urgente");
    expect(t).toContain("Auto Peças Ceará");
    expect(t).not.toContain("Auto Peças Ceará · NF");
    const linhaNF = Array.from(el.querySelectorAll("span")).find((s) => s.textContent === "NF 171802 (+1)");
    expect(linhaNF).toBeTruthy();
    expect(linhaNF?.querySelector(".font-mono")?.textContent).toBe("171802");
    expect(t).toContain("Disponível para assumir · 24 itens");
    expect(t).not.toMatch(/LIBERADO|URGENTE/);
  });
});
