import { describe, expect, it, vi } from "vitest";
import { fireEvent, render, screen } from "@testing-library/react";
import type { FluxoNode } from "../definicaoRf";
import { PainelContext } from "../campos/painelContext";
import type { CampoContrato, ContratoImportacao } from "../contratoGravar";
import type { FormNoProps } from "./formTypes";

const campo = (nome: string, extra: Partial<CampoContrato> = {}): CampoContrato => ({
  nome, caminho: nome, tipo: "string", formato: "texto", descricao: null, obrigatorio: false, obrigatorio_importacao: false,
  obrigatorio_efetivo: false, padrao: null, valores: [], lista: false, campos: [], ...extra,
});
const contrato: ContratoImportacao = {
  evento: "importar.produto", rota: "master-data/produtos", endpoint: "/master-data/produtos", tela: "Produtos",
  documentado: true, doc_atualizado_em: "2026-11-29T12:00:00Z", versao_desde: "1.0.0",
  campos: [
    campo("codigo_erp", { obrigatorio: true, obrigatorio_efetivo: true, descricao: "Identificador único do produto no ERP." }),
    campo("tipo_controle", { tipo: "enum", obrigatorio_importacao: true, obrigatorio_efetivo: true, valores: [{ valor: "UNIDADE", descricao: "Só quantidade" }] }),
    campo("marca"),
  ],
};

vi.mock("../../useRetornos", () => ({
  useContratoImportacao: () => ({ data: contrato, isLoading: false, error: null }),
}));
vi.mock("../usePreviaPayload", () => ({ usePreviaPayload: () => ({ valor: undefined, calculando: false, mapa: [] }) }));
vi.mock("sonner", () => ({ toast: { success: vi.fn(), info: vi.fn() } }));

import { ParametrosGravar } from "./FormImportacao";

const no = (id: string, tipo: string, config: Record<string, unknown>) =>
  ({ id, type: "fluxo", position: { x: 0, y: 0 }, data: { tipo, nome: id, config, extra: {} } }) as unknown as FluxoNode;

function montar(config: Record<string, unknown>, alterar = vi.fn()) {
  const gravar = no("gravar_1", "acao.gravar_logitrack", config);
  const props: FormNoProps = {
    no: gravar, config, alterar, nos: [no("gatilho", "gatilho.evento", { evento: "importar.produto" }), gravar], ligacoes: [],
    contexto: {}, amostra: null, onDefinirAmostra: vi.fn(), avisos: [], tenantId: "t1", fluxoId: "f1", empresaId: "e1",
    onAbrirNo: vi.fn(), somenteLeitura: false,
  };
  render(
    <PainelContext.Provider value={{
      contexto: {}, somenteLeitura: false, grupos: [], anteriores: [], nosDoFluxo: [],
      caminhos: ["saidas.http_1.corpo.codigo_erp", "saidas.http_1.corpo.marca", "importacao.valor"],
    }}>
      <ParametrosGravar {...props} />
    </PainelContext.Provider>,
  );
  return alterar;
}

describe("ParametrosGravar · campos do cadastro", () => {
  it("abre com todos os campos da documentação (a 1ª abertura grava o esqueleto no nó)", () => {
    const alterar = montar({ modo: "campos", campos: [] });
    expect(alterar).toHaveBeenCalledWith(expect.objectContaining({
      modo: "campos",
      campos: [
        { campo: "codigo_erp", tipo: "caminho", valor: "", formato: "texto" },
        { campo: "tipo_controle", tipo: "caminho", valor: "", formato: "texto" },
        { campo: "marca", tipo: "caminho", valor: "", formato: "texto" },
      ],
    }));
  });

  it("marca obrigatórios com * e o campo vazio como inválido; opcional não", () => {
    montar({
      modo: "campos", campos: [
        { campo: "codigo_erp", tipo: "caminho", valor: "", formato: "texto" },
        { campo: "tipo_controle", tipo: "fixo", valor: "UNIDADE", formato: "texto" },
        { campo: "marca", tipo: "caminho", valor: "", formato: "texto" },
      ],
    });
    expect(screen.getByText("Obrigatórios")).toBeInTheDocument();
    expect(screen.getByText(/1 de 2 preenchidos/)).toBeInTheDocument();
    expect(screen.getByText("obrigatório no Importar do ERP", { exact: false })).toBeInTheDocument();
    const codigo = document.getElementById("gravar-codigo-erp") as HTMLInputElement;
    expect(codigo).toHaveAttribute("aria-invalid", "true");
    expect(codigo.className).toContain("border-danger");
    expect(document.getElementById("gravar-marca")).not.toHaveAttribute("aria-invalid");
    expect(screen.getAllByText("*")).toHaveLength(2);
  });

  it("Preencher pelo nome liga os vazios às saídas dos nós anteriores", () => {
    const alterar = montar({
      modo: "campos", campos: [
        { campo: "codigo_erp", tipo: "caminho", valor: "", formato: "texto" },
        { campo: "tipo_controle", tipo: "fixo", valor: "UNIDADE", formato: "texto" },
        { campo: "marca", tipo: "caminho", valor: "", formato: "texto" },
      ],
    });
    fireEvent.click(screen.getByRole("button", { name: "Preencher pelo nome" }));
    expect(alterar).toHaveBeenLastCalledWith(expect.objectContaining({
      campos: [
        { campo: "codigo_erp", tipo: "caminho", valor: "saidas.http_1.corpo.codigo_erp", formato: "texto" },
        { campo: "tipo_controle", tipo: "fixo", valor: "UNIDADE", formato: "texto" },
        { campo: "marca", tipo: "caminho", valor: "saidas.http_1.corpo.marca", formato: "texto" },
      ],
    }));
  });

  it("Payload pronto mostra o seletor de corpo", () => {
    montar({ modo: "payload" });
    expect(screen.getByText("Corpo")).toBeInTheDocument();
    expect(screen.queryByText("Obrigatórios")).not.toBeInTheDocument();
  });
});
