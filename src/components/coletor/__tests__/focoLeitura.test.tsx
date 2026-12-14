import { afterEach, describe, expect, it, vi } from "vitest";
import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import { useState } from "react";
import { ResultDialog } from "@/components/feedback/ResultDialog";
import { ScanField } from "@/components/coletor/ScanField";
import { avisoAbertoAgora, EVENTO_REFOCAR_LEITURA, ESPERA_FECHAR_AVISO_MS, pedirFocoLeitura } from "@/lib/coletorFoco";

/**
 * Leitura errada no coletor (11/12/2026, telas da armazenagem): o Enter que o leitor manda junto com o código
 * não pode fechar o aviso na hora, e ao fechar o aviso o campo de leitura volta a ficar focado.
 */
vi.mock("@/hooks/useFeedback", () => ({ useFeedback: () => ({ success: vi.fn(), error: vi.fn() }) }));

afterEach(() => { cleanup(); vi.restoreAllMocks(); vi.useRealTimers(); });

describe("espera para fechar o aviso do coletor", () => {
  it("considera recém-aberto só dentro da espera", () => {
    expect(avisoAbertoAgora(1000, 1000 + ESPERA_FECHAR_AVISO_MS - 1)).toBe(true);
    expect(avisoAbertoAgora(1000, 1000 + ESPERA_FECHAR_AVISO_MS)).toBe(false);
    expect(avisoAbertoAgora(0, 5000)).toBe(false);
  });
});

function Aviso({ coletorMode }: { coletorMode: boolean }) {
  const [aberto, setAberto] = useState(true);
  return (
    <>
      <ResultDialog open={aberto} onClose={() => setAberto(false)} type="warning" title="EAN não corresponde ao produto esperado" coletorMode={coletorMode} />
      {!aberto && <span>fechado</span>}
    </>
  );
}

describe("ResultDialog no coletor", () => {
  it("não fecha com o OK logo depois de abrir (Enter do leitor) e fecha depois da espera", async () => {
    let agora = 10_000;
    vi.spyOn(Date, "now").mockImplementation(() => agora);
    render(<Aviso coletorMode />);
    const ok = screen.getByRole("button", { name: "OK" });
    // o foco não vai para o OK: assim o Enter que sobra da leitura não o aciona
    expect(document.activeElement).not.toBe(ok);
    fireEvent.click(ok);
    expect(screen.queryByText("fechado")).toBeNull();
    agora += ESPERA_FECHAR_AVISO_MS + 10;
    await act(async () => { fireEvent.click(ok); });
    expect(screen.getByText("fechado")).toBeInTheDocument();
  });

  it("fora do coletor fecha na hora, como antes", async () => {
    render(<Aviso coletorMode={false} />);
    await act(async () => { fireEvent.click(screen.getByRole("button", { name: "OK" })); });
    expect(screen.getByText("fechado")).toBeInTheDocument();
  });

  it("ao fechar pede o foco de volta para o campo de leitura", async () => {
    let agora = 10_000;
    vi.spyOn(Date, "now").mockImplementation(() => agora);
    const pedido = vi.fn();
    window.addEventListener(EVENTO_REFOCAR_LEITURA, pedido);
    render(<Aviso coletorMode />);
    agora += ESPERA_FECHAR_AVISO_MS + 10;
    await act(async () => { fireEvent.click(screen.getByRole("button", { name: "OK" })); });
    await act(async () => { await new Promise((r) => setTimeout(r, 50)); });
    expect(pedido).toHaveBeenCalled();
    window.removeEventListener(EVENTO_REFOCAR_LEITURA, pedido);
  });
});

describe("ScanField", () => {
  it("volta a focar o campo quando um aviso do coletor fecha", async () => {
    vi.useFakeTimers();
    render(<><ScanField label="Bipe o EAN do produto" onScan={vi.fn()} /><button type="button">outro</button></>);
    const campo = screen.getByLabelText("Bipe o EAN do produto");
    screen.getByRole("button", { name: "outro" }).focus();
    expect(document.activeElement).not.toBe(campo);
    act(() => { pedirFocoLeitura(); vi.advanceTimersByTime(150); });
    expect(document.activeElement).toBe(campo);
  });
});
