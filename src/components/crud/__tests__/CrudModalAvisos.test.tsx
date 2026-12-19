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

describe("CrudModal: trocar um campo limpa os dependentes", () => {
  it("trocar a empresa limpa armazém e turno; manter a mesma não limpa", () => {
    const campos: FieldSpec[] = [
      { name: "empresa_id", label: "Empresa", type: "select", options: [{ value: "e1", label: "E1" }, { value: "e2", label: "E2" }], clearsOnChange: ["armazem_id", "turno_id"] },
      { name: "armazem_id", label: "Armazém", type: "select", options: [{ value: "a1", label: "A1" }] },
      { name: "turno_id", label: "Turno", type: "select", options: [{ value: "t1", label: "T1" }] },
    ];
    const formas: Record<string, any>[] = [];
    render(
      <CrudModal
        open
        onClose={() => undefined}
        title="Novo Usuário"
        fields={campos}
        initialData={{ empresa_id: "e1", armazem_id: "a1", turno_id: "t1" }}
        onSave={vi.fn()}
        onFormChange={(f) => formas.push(f)}
      />,
    );
    const [empresa] = screen.getAllByRole("combobox");
    fireEvent.change(empresa, { target: { value: "e1" } });
    expect(formas.at(-1)).toMatchObject({ empresa_id: "e1", armazem_id: "a1", turno_id: "t1" });
    fireEvent.change(empresa, { target: { value: "e2" } });
    expect(formas.at(-1)).toMatchObject({ empresa_id: "e2", armazem_id: "", turno_id: "" });
  });
});
