import { describe, expect, it, vi, beforeEach } from "vitest";
import { render, renderHook, screen } from "@testing-library/react";

const permitidos = new Set<string>();
vi.mock("@/contexts/PermissionsContext", () => ({
  usePermissions: () => ({ can: (m: string, a: string) => a === "EXECUTE" && permitidos.has(m) }),
}));

import { MODULOS_CADASTRO_MANUAL, moduloCadastroManual, usePodeCadastrarManual } from "@/lib/cadastroManual";
import { menuGrupoDoModulo } from "@/lib/menuRegistry";
import { CrudTable } from "@/components/crud/CrudTable";

describe("permissão de cadastro manual", () => {
  beforeEach(() => permitidos.clear());

  it("monta o código do submódulo como na migration", () => {
    expect(moduloCadastroManual("web.dados-mestres.produtos")).toBe("web.dados-mestres.produtos.cadastro-manual");
    expect(MODULOS_CADASTRO_MANUAL).toHaveLength(9);
  });

  it("submódulo fica no mesmo grupo de menu da tela (ocultar o menu oculta o botão)", () => {
    for (const m of MODULOS_CADASTRO_MANUAL) {
      expect(menuGrupoDoModulo(moduloCadastroManual(m))).toBe(menuGrupoDoModulo(m));
    }
  });

  it("sem a permissão EXECUTE o botão fica escondido", () => {
    const { result } = renderHook(() => usePodeCadastrarManual("web.dados-mestres.parceiros"));
    expect(result.current).toBe(false);
  });

  it("com a permissão EXECUTE o botão aparece", () => {
    permitidos.add("web.dados-mestres.parceiros.cadastro-manual");
    const { result } = renderHook(() => usePodeCadastrarManual("web.dados-mestres.parceiros"));
    expect(result.current).toBe(true);
  });

  it("CrudTable não mostra o botão Novo com canCreate falso", () => {
    const props = {
      title: "Parceiros", columns: [], data: [], loading: false,
      page: 0, totalPages: 1, total: 0, pageSize: 50,
      onPageChange: () => {}, onNew: () => {}, onEdit: () => {}, onDelete: () => {},
      newLabel: "Novo Parceiro",
    };
    const { rerender } = render(<CrudTable {...props} canCreate={false} />);
    expect(screen.queryByText("Novo Parceiro")).toBeNull();
    rerender(<CrudTable {...props} canCreate />);
    expect(screen.getByText("Novo Parceiro")).toBeTruthy();
  });
});
