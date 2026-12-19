import { beforeEach, describe, expect, it, vi } from "vitest";
import { fireEvent, render, screen, waitFor, within } from "@testing-library/react";

const UUID = (n: number) => `00000000-0000-4000-8000-${String(n).padStart(12, "0")}`;
const T = UUID(1), E1 = UUID(2), E2 = UUID(3), A1 = UUID(4), A2 = UUID(5), TU1 = UUID(6), TU2 = UUID(7);

const dados: Record<string, any[]> = {
  usuario: [],
  empresa: [{ id: E1, razaosocial: "Empresa Um", ativo: true }, { id: E2, razaosocial: "Empresa Dois", ativo: true }],
  perfil: [{ id: UUID(8), nome: "OPERADOR", ativo: true }],
  armazem: [
    { id: A1, descricao: "Armazém Um", empresa_id: E1, ativo: true },
    { id: A2, descricao: "Armazém Dois", empresa_id: E2, ativo: true },
  ],
  turnos: [
    { id: TU1, descricao: "Turno do Um", armazem_id: A1, ativo: true },
    { id: TU2, descricao: "Turno do Dois", armazem_id: A2, ativo: true },
  ],
  zona_atividade: [],
};
const consultas: { tabela: string; filtros: Record<string, unknown> }[] = [];

function builder(tabela: string) {
  const filtros: Record<string, unknown> = {};
  const b: any = {
    select: () => b, order: () => b, range: () => b, ilike: () => b, or: () => b, limit: () => b, neq: () => b,
    eq: (k: string, v: unknown) => { filtros[k] = v; return b; },
    in: (k: string, v: unknown[]) => { filtros[k] = v; return b; },
    then: (ok: (r: unknown) => unknown) => {
      consultas.push({ tabela, filtros: { ...filtros } });
      const linhas = (dados[tabela] ?? []).filter((l) =>
        Object.entries(filtros).every(([k, v]) => k === "tenant_id" || k === "Ativo" || k === "tipo_grupo" || (Array.isArray(v) ? v.includes(l[k]) : l[k] === v)),
      );
      return Promise.resolve({ data: linhas, error: null, count: linhas.length }).then(ok);
    },
  };
  return b;
}

vi.mock("@/integrations/supabase/client", () => ({
  supabase: { from: (t: string) => builder(t), rpc: vi.fn(), functions: { invoke: vi.fn() } },
}));
vi.mock("@/contexts/TenantContext", () => ({
  useTenant: () => ({ tenantId: T, empresaId: E1, armazemId: A1, empresaVersion: 0 }),
}));

import { UsuariosPage } from "../UsuariosPage";

function opcoes(select: HTMLElement) {
  return within(select).getAllByRole("option").map((o) => o.textContent);
}

describe("Novo usuário: listas seguem a empresa do formulário", () => {
  beforeEach(() => { consultas.length = 0; });

  it("lista do tenant, sem filtrar pela empresa da sessão", async () => {
    render(<UsuariosPage />);
    await waitFor(() => expect(consultas.some((c) => c.tabela === "usuario")).toBe(true));
    const lista = consultas.find((c) => c.tabela === "usuario")!;
    expect(lista.filtros.empresa_id).toBeUndefined();
  });

  it("trocar a empresa troca armazéns e turnos, limpa o armazém e não apaga o nome digitado", async () => {
    render(<UsuariosPage />);
    fireEvent.click(await screen.findByRole("button", { name: /novo usuário/i }));
    const [empresa, armazem, turno] = (await screen.findAllByRole("combobox")) as HTMLSelectElement[];

    await waitFor(() => expect(opcoes(armazem)).toContain("Armazém Um"));
    await waitFor(() => expect(opcoes(turno).join("|")).toContain("Turno do Um"));
    expect(opcoes(turno).join("|")).not.toContain("Turno do Dois");

    fireEvent.change(screen.getByPlaceholderText("Nome completo"), { target: { value: "Maria Souza" } });
    fireEvent.change(empresa, { target: { value: E2 } });

    await waitFor(() => expect(opcoes(armazem)).toContain("Armazém Dois"));
    expect(opcoes(armazem)).not.toContain("Armazém Um");
    expect(armazem.value).toBe("");
    await waitFor(() => expect(opcoes(turno).join("|")).toContain("Turno do Dois"));
    expect(opcoes(turno).join("|")).not.toContain("Turno do Um");
    expect((screen.getByPlaceholderText("Nome completo") as HTMLInputElement).value).toBe("Maria Souza");
  });
});
