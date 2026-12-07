import { describe, expect, it, vi, beforeEach } from "vitest";
import { render, renderHook, screen } from "@testing-library/react";

const permitidos = new Set<string>();
vi.mock("@/contexts/PermissionsContext", () => ({
  usePermissions: () => ({ can: (m: string, a: string) => permitidos.has(`${m}:${a}`) }),
}));

import { MODULOS_CADASTRO, useAcoesCadastro } from "@/lib/acoesCadastro";
import { getModuleForRoute } from "@/hooks/useRoutePermission";
import { CrudTable } from "@/components/crud/CrudTable";

const props = {
  title: "Parceiros", columns: [{ key: "nome", label: "Nome" }], data: [{ id: "1", nome: "Cliente QA" }], loading: false,
  page: 1, totalPages: 1, total: 1, pageSize: 50,
  onPageChange: () => {}, onNew: () => {}, onEdit: () => {}, onDelete: () => {},
  newLabel: "Novo Parceiro",
};

describe("botões de registro nas telas de cadastro", () => {
  beforeEach(() => permitidos.clear());

  it("cobre as 10 telas com os mesmos módulos das rotas", () => {
    expect(MODULOS_CADASTRO).toHaveLength(10);
    expect(getModuleForRoute("/config/motivos-ocorrencia")).toBe("web.config.motivos-ocorrencia");
    expect(getModuleForRoute("/dados-mestres/produtos")).toBe("web.dados-mestres.produtos");
    expect(getModuleForRoute("/atividades/saidas")).toBe("web.atividades.saidas");
  });

  it("só Visualizar: nenhum botão de registro", () => {
    permitidos.add("web.dados-mestres.parceiros:READ");
    const { result } = renderHook(() => useAcoesCadastro("web.dados-mestres.parceiros"));
    expect(result.current).toEqual({ criar: false, editar: false, excluir: false });
  });

  it("cada ação vem da sua permissão", () => {
    permitidos.add("web.dados-mestres.parceiros:CREATE");
    permitidos.add("web.dados-mestres.parceiros:DELETE");
    const { result } = renderHook(() => useAcoesCadastro("web.dados-mestres.parceiros"));
    expect(result.current).toEqual({ criar: true, editar: false, excluir: true });
  });

  it("CrudTable esconde Novo, Editar e Excluir conforme as permissões", () => {
    const { rerender } = render(<CrudTable {...props} canCreate={false} canEdit={false} canDelete={false} />);
    expect(screen.queryByText("Novo Parceiro")).toBeNull();
    expect(screen.queryByTitle("Editar")).toBeNull();
    expect(screen.queryByTitle("Excluir")).toBeNull();
    rerender(<CrudTable {...props} canCreate canEdit canDelete />);
    expect(screen.getByText("Novo Parceiro")).toBeTruthy();
    expect(screen.getByTitle("Editar")).toBeTruthy();
    expect(screen.getByTitle("Excluir")).toBeTruthy();
  });
});
