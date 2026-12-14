import { afterEach, describe, expect, it, vi } from "vitest";
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true });

import { AvisoPalletSheet, BlocoMontagemPallet } from "@/components/coletor/MontagemPallet";
import { avaliarMontagem, type MontagemHU } from "@/modules/recebimento/montagemHU";

const base: MontagemHU = {
  produto: { produto_id: "p1", tem_padrao: true, lastro: 5, camada: 10, un_por_caixa: 8, cx_por_pallet: 50, un_por_pallet: 400, peso_un: 2.3 },
  hu: { hu_id: "h1", codigo_hu: "HU-000000115", status: "ABERTA", tipo_hu: "PALLET", produtos: 1, unidades: 136 },
  na_hu: { unidades: 136, caixas: 17, sobra_un: 0, camadas_completas: 3, caixas_na_camada: 2, ainda_cabe_un: 264 },
  ocupacao: { fracao: 0.34, mista: false, produtos_sem_padrao: 0 },
  peso: { estimado_kg: 312.8, pallet_kg: 920 },
};

let raiz: Root | undefined;
let el: HTMLDivElement;
function montar(no: React.ReactNode) {
  el = document.createElement("div"); document.body.append(el);
  raiz = createRoot(el);
  act(() => raiz?.render(no));
}
afterEach(() => { act(() => raiz?.unmount()); el?.remove(); });

describe("BlocoMontagemPallet", () => {
  it("mostra o padrão, o que está na HU, o que cabe e a camada", () => {
    montar(<BlocoMontagemPallet montagem={base} />);
    const t = el.textContent || "";
    expect(t).toContain("Como montar este pallet");
    expect(t).toContain("por camada5 cx");
    expect(t).toContain("50 cx · 400 un.");
    expect(t).toContain("17 cx · 136 un.");
    expect(t).toContain("3 camadas + 2 cx");
    expect(t).toContain("33 cx · 264 un.");
    expect(t).toContain("Montando a camada 4 de 10");
    expect(t).toContain("312,8 de 920 kg");
    expect(el.querySelector('[role="img"]')?.getAttribute("aria-label")).toBe("17 de 50 caixas na HU");
  });

  it("pallet misto mostra a ocupação somada, sem desenho", () => {
    montar(<BlocoMontagemPallet montagem={{ ...base, hu: { ...base.hu!, produtos: 2 }, ocupacao: { fracao: 0.84, mista: true, produtos_sem_padrao: 0 } }} />);
    expect(el.textContent).toContain("Pallet com 2 produtos · ocupado 84%");
    expect(el.querySelector('[role="img"]')).toBeNull();
  });

  it("sem padrão cadastrado oferece ver o produto; sem HU não aparece", () => {
    const ver = vi.fn();
    montar(<BlocoMontagemPallet montagem={{ ...base, produto: { ...base.produto, tem_padrao: false } }} onVerProduto={ver} />);
    expect(el.textContent).toContain("Padrão de pallet não cadastrado");
    act(() => el.querySelector("button")?.click());
    expect(ver).toHaveBeenCalled();
    act(() => raiz?.render(<BlocoMontagemPallet montagem={{ ...base, hu: null }} />));
    expect(el.textContent).toBe("");
  });
});

describe("AvisoPalletSheet", () => {
  it("diz quanto passa e separa corrigir de confirmar", () => {
    const corrigir = vi.fn(), confirmar = vi.fn();
    montar(<AvisoPalletSheet open montagem={base} avaliacao={avaliarMontagem(base, 320)} qtdUn={320} onCorrigir={corrigir} onConfirmar={confirmar} />);
    const t = el.textContent || "";
    expect(t).toContain("a HU fica com 57 cx (456 un.)");
    expect(t).toContain("Passa 7 cx (56 un.)");
    const botoes = Array.from(el.querySelectorAll("button"));
    act(() => botoes.find((b) => b.textContent === "Confirmar mesmo assim")?.click());
    expect(confirmar).toHaveBeenCalledTimes(1);
    expect(corrigir).not.toHaveBeenCalled();
  });
});
