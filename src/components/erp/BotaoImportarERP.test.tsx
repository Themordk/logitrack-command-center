import { beforeEach, describe, expect, it, vi } from "vitest";
import type { ReactNode } from "react";
import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { TooltipProvider } from "@/components/ui/tooltip";

const svc = vi.hoisted(() => ({ importacaoDisponivel: vi.fn() }));
vi.mock("@/pages/integracao/retornos/retornosService", () => svc);
vi.mock("@/contexts/TenantContext", () => ({ useTenant: () => ({ tenantId: "t1", empresaId: "emp1" }) }));
vi.mock("@/integrations/supabase/client", () => ({ supabase: { functions: { invoke: vi.fn() } } }));

import { BotaoImportarERP } from "./ImportarDoERPModal";
import { motivoBotaoDesativado } from "./importacaoFluxo";

const linha = (extra: Record<string, unknown> = {}) => [{
  evento: "importar.produto", entidade: "produto", tela: "Produtos", fluxos_ativos: 0, disponivel: false,
  fluxo_id: null, fluxo_nome: null, tem_confirmacao: false, importacao_padrao: false, habilitado: false, motivo: "SEM_FLUXO", ...extra,
}];

function montar(onClick = vi.fn()) {
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  const Wrapper = ({ children }: { children: ReactNode }) => (
    <QueryClientProvider client={qc}><TooltipProvider>{children}</TooltipProvider></QueryClientProvider>
  );
  render(<BotaoImportarERP evento="importar.produto" onClick={onClick} />, { wrapper: Wrapper });
  return onClick;
}

describe("BotaoImportarERP", () => {
  beforeEach(() => vi.clearAllMocks());

  it("sem fluxo configurado: desativado e explica como ativar", async () => {
    svc.importacaoDisponivel.mockResolvedValue(linha());
    const onClick = montar();
    const motivo = await screen.findByLabelText(/indisponível/);
    expect(motivo.getAttribute("aria-label")).toMatch(/Importar do ERP · Produtos/);
    const botao = screen.getByRole("button", { name: "Importar do ERP" });
    expect(botao).toBeDisabled();
    fireEvent.click(botao);
    expect(onClick).not.toHaveBeenCalled();
  });

  it("com fluxo ativo: ativo e abre o diálogo", async () => {
    svc.importacaoDisponivel.mockResolvedValue(linha({ fluxos_ativos: 1, disponivel: true, habilitado: true, motivo: null }));
    const onClick = montar();
    const botao = screen.getByRole("button", { name: "Importar do ERP" });
    await waitFor(() => expect(botao).toBeEnabled());
    fireEvent.click(botao);
    expect(onClick).toHaveBeenCalled();
    expect(screen.queryByLabelText(/indisponível/)).toBeNull();
  });

  it("com importação padrão do Omie e sem fluxo: continua ativo", async () => {
    svc.importacaoDisponivel.mockResolvedValue(linha({ importacao_padrao: true, habilitado: true, motivo: null }));
    montar();
    await waitFor(() => expect(screen.getByRole("button", { name: "Importar do ERP" })).toBeEnabled());
  });

  it("consulta recusada (ex.: sem permissão): desativado com o motivo", async () => {
    svc.importacaoDisponivel.mockRejectedValue({ message: "RETORNO_ACESSO_NEGADO" });
    montar();
    const motivo = await screen.findByLabelText(/indisponível/);
    expect(motivo.getAttribute("aria-label")).toMatch(/permissão/);
    expect(screen.getByRole("button", { name: "Importar do ERP" })).toBeDisabled();
  });
});

describe("motivoBotaoDesativado", () => {
  it("só tem texto quando o banco diz que o botão não está habilitado", () => {
    expect(motivoBotaoDesativado({ habilitado: true, tela: "Rotas" }, false)).toBeNull();
    expect(motivoBotaoDesativado({ habilitado: false, tela: "Rotas" }, false)).toMatch(/Importar do ERP · Rotas/);
    expect(motivoBotaoDesativado(null, false)).toMatch(/não tem importação/);
    expect(motivoBotaoDesativado({ habilitado: true, tela: "Rotas" }, true)).toMatch(/permissão/);
  });
});
