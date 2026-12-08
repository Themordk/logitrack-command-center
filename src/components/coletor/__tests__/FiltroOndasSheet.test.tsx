import { describe, it, expect, vi } from "vitest";
import { fireEvent, render, screen } from "@testing-library/react";
import { FiltroOndasSheet } from "../FiltroOndasSheet";
import { EMPTY_ONDAS_FILTERS } from "@/hooks/useOndasFilter";

const CHAVE = "23261212345678000190550010001717171000000017";

function montar(props: Partial<Parameters<typeof FiltroOndasSheet>[0]> = {}) {
  const onApply = vi.fn();
  const onClear = vi.fn();
  const onClose = vi.fn();
  render(
    <FiltroOndasSheet
      open
      onClose={onClose}
      filters={EMPTY_ONDAS_FILTERS}
      tiposSaida={["VENDAS"]}
      onApply={onApply}
      onClear={onClear}
      {...props}
    />,
  );
  return { onApply, onClear, onClose };
}

describe("FiltroOndasSheet", () => {
  it("sem exibirNotaFiscal não mostra o campo (conferência de saída continua igual)", () => {
    montar();
    expect(screen.queryByLabelText("Chave de acesso ou nº da NF")).toBeNull();
    expect(screen.getByLabelText("Nº do movimento de saída")).toBeTruthy();
  });

  it("com exibirNotaFiscal aplica a chave junto com os outros filtros", () => {
    const { onApply, onClose } = montar({ exibirNotaFiscal: true });
    fireEvent.change(screen.getByLabelText("Nº do movimento de saída"), { target: { value: "1138" } });
    fireEvent.change(screen.getByLabelText("Chave de acesso ou nº da NF"), { target: { value: CHAVE } });
    fireEvent.click(screen.getByRole("button", { name: "Aplicar" }));
    expect(onApply).toHaveBeenCalledWith({ ...EMPTY_ONDAS_FILTERS, numeroMovimento: "1138", notaFiscal: CHAVE });
    expect(onClose).toHaveBeenCalled();
  });

  it("Enter do leitor de código de barras aplica direto", () => {
    const { onApply, onClose } = montar({ exibirNotaFiscal: true });
    const campo = screen.getByLabelText("Chave de acesso ou nº da NF");
    fireEvent.change(campo, { target: { value: CHAVE } });
    fireEvent.keyDown(campo, { key: "Enter" });
    expect(onApply).toHaveBeenCalledWith({ ...EMPTY_ONDAS_FILTERS, notaFiscal: CHAVE });
    expect(onClose).toHaveBeenCalled();
  });

  it("abre com o filtro de NF já aplicado e Limpar filtros zera", () => {
    const { onClear, onApply } = montar({ exibirNotaFiscal: true, filters: { ...EMPTY_ONDAS_FILTERS, notaFiscal: "171717" } });
    expect((screen.getByLabelText("Chave de acesso ou nº da NF") as HTMLInputElement).value).toBe("171717");
    fireEvent.click(screen.getByRole("button", { name: "Limpar filtros" }));
    expect(onClear).toHaveBeenCalled();
    expect(onApply).not.toHaveBeenCalled();
  });
});
