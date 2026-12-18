import { describe, expect, it, vi } from "vitest";
import { fireEvent, render, screen } from "@testing-library/react";
import { CrudModal, type FieldSpec } from "../CrudModal";

const campos: FieldSpec[] = [
  { name: "tipo_endereco", label: "Tipo Endereço", type: "enum", required: true, enumValues: ["PULMAO", "PICKING"] },
  {
    name: "tamanho_max_hu",
    label: "Maior HU aceita",
    type: "enum",
    enumValues: ["P", "M", "G"],
    visibleWhen: (f) => f.tipo_endereco === "PULMAO",
    requiredWhen: (f) => f.tipo_endereco === "PULMAO",
  },
];

describe("CrudModal: aviso no campo e Salvar travado", () => {
  it("mostra o aviso do banco embaixo do campo e não salva", () => {
    const onSave = vi.fn().mockResolvedValue(true);
    render(
      <CrudModal
        open
        onClose={() => undefined}
        title="Editar Endereço"
        fields={campos}
        initialData={{ tipo_endereco: "PICKING" }}
        onSave={onSave}
        fieldNotes={{ tipo_endereco: { tone: "danger", text: "O endereço tem 2 HUs (HU-1, HU-2)." } }}
        saveBlocked="O endereço tem 2 HUs (HU-1, HU-2)."
      />,
    );
    expect(screen.getByRole("alert").textContent).toBe("O endereço tem 2 HUs (HU-1, HU-2).");
    const salvar = screen.getByRole("button", { name: /salvar/i });
    expect((salvar as HTMLButtonElement).disabled).toBe(true);
    fireEvent.click(salvar);
    expect(onSave).not.toHaveBeenCalled();
  });

  it("asterisco aparece só quando o campo é obrigatório para o tipo escolhido", () => {
    render(
      <CrudModal open onClose={() => undefined} title="Editar Endereço" fields={campos} initialData={{ tipo_endereco: "PULMAO" }} onSave={vi.fn()} />,
    );
    const rotulo = screen.getByText("Maior HU aceita");
    expect(rotulo.textContent).toContain("*");
  });

  it("sem aviso, Salvar continua liberado", () => {
    render(
      <CrudModal open onClose={() => undefined} title="Editar Endereço" fields={campos} initialData={{ tipo_endereco: "PICKING" }} onSave={vi.fn()} />,
    );
    expect((screen.getByRole("button", { name: /salvar/i }) as HTMLButtonElement).disabled).toBe(false);
    expect(screen.queryByRole("alert")).toBeNull();
  });
});
