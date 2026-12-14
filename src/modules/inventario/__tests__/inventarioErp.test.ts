import { describe, expect, it } from "vitest";
import {
  filtrarItensErp, fmtAjusteErp, observacaoItemErp, podeEnviarInventario, resumoTotaisErp, seloErpInventario,
  situacaoIntegracaoInventario, valoresFiltroErpInventario,
  type IntegracaoInventario, type ItemInventarioErp,
} from "../inventarioErp.service";
import { contextoVazio } from "@/pages/integracao/retornos/editor/contextoVazio";
import { agruparEventos, termoRegistro } from "@/pages/integracao/retornos/editor/eventosCatalogo";
import { rotuloRegistroExecucao } from "@/pages/integracao/retornos/execucoes/execucoesUtils";
import { nomeEventoCurto } from "@/lib/integracaoStatus";

const item = (p: Partial<ItemInventarioErp>): ItemInventarioErp => ({
  produto_id: p.sku ?? "x", sku: "SKU", codigo_erp: "1", descricao: "Produto", saldo_antes: 10, contado: 10, ajuste: 0,
  envio_status: "pendente", envio_mensagem: null, enviado_em: null, motivo: null, motivo_texto: null,
  enderecos_sem_contagem: null, ...p,
});

const dados = (p: Partial<IntegracaoInventario>): IntegracaoInventario => ({
  elegivel: true, finalizado: true, status: "nao_enviado", mensagem: null, atualizado_em: null, foto_em: null,
  fluxos_ativos: 1, totais: { enviados: 0, a_enviar: 2, com_erro: 0, nao_enviados: 1 }, itens: [], ...p,
});

describe("inventário → ERP · tela", () => {
  it("situação usa os mesmos rótulos dos documentos e tom por significado", () => {
    expect(situacaoIntegracaoInventario("integrado")).toEqual({ rotulo: "Integrado", tom: "success" });
    expect(situacaoIntegracaoInventario("erro")?.tom).toBe("danger");
    expect(situacaoIntegracaoInventario("pendente")?.tom).toBe("warning");
    expect(situacaoIntegracaoInventario("ignorado")?.rotulo).toBe("Não enviado");
    expect(situacaoIntegracaoInventario("outro")).toBeNull();
  });

  it("selo da lista só aparece quando há envio (integrado, aguardando ou erro)", () => {
    expect(seloErpInventario("erro")).toEqual({ rotulo: "Erro no ERP", tom: "danger" });
    expect(seloErpInventario("integrado")).toEqual({ rotulo: "Integrado ao ERP", tom: "success" });
    expect(seloErpInventario("nao_enviado")).toBeNull();
    expect(seloErpInventario(null)).toBeNull();
  });

  it("filtro Não enviado junta nao_enviado e ignorado", () => {
    expect(valoresFiltroErpInventario("")).toBeNull();
    expect(valoresFiltroErpInventario("nao_enviado")).toEqual(["nao_enviado", "ignorado"]);
    expect(valoresFiltroErpInventario("erro")).toEqual(["erro"]);
  });

  it("A enviar inclui os que deram erro (vão no próximo envio)", () => {
    const itens = [item({ sku: "a", envio_status: "pendente" }), item({ sku: "b", envio_status: "erro" }), item({ sku: "c", envio_status: "enviado" })];
    expect(filtrarItensErp(itens, "pendente").map((i) => i.sku)).toEqual(["a", "b"]);
    expect(filtrarItensErp(itens, "enviado").map((i) => i.sku)).toEqual(["c"]);
    expect(filtrarItensErp(itens, "")).toHaveLength(3);
  });

  it("observação diz o motivo, os endereços sem contagem ou o erro do ERP", () => {
    expect(observacaoItemErp(item({ envio_status: "nao_enviar", motivo: "NAO_CONTADO", motivo_texto: "Não foi contado" }))).toBe("Não foi contado");
    expect(observacaoItemErp(item({
      envio_status: "nao_enviar", motivo: "ENDERECO_SEM_CONTAGEM", motivo_texto: "Endereço com saldo sem contagem",
      enderecos_sem_contagem: ["R01-P01", "R01-P02", "R01-P03", "R02-P01"],
    }))).toBe("Endereço com saldo sem contagem: R01-P01, R01-P02, R01-P03 e mais 1");
    expect(observacaoItemErp(item({ envio_status: "erro", envio_mensagem: "Produto bloqueado no ERP" }))).toBe("Produto bloqueado no ERP");
    expect(observacaoItemErp(item({ envio_status: "enviado" }))).toBeNull();
  });

  it("botão Enviar só com fluxo ativo e produto a enviar", () => {
    expect(podeEnviarInventario(dados({}))).toBe(true);
    expect(podeEnviarInventario(dados({ fluxos_ativos: 0 }))).toBe(false);
    expect(podeEnviarInventario(dados({ totais: { enviados: 3, a_enviar: 0, com_erro: 0, nao_enviados: 0 } }))).toBe(false);
    expect(podeEnviarInventario(dados({ elegivel: false }))).toBe(false);
    expect(podeEnviarInventario(undefined)).toBe(false);
  });

  it("resumo e ajuste formatados em pt-BR", () => {
    expect(resumoTotaisErp({ enviados: 12, a_enviar: 3, com_erro: 1, nao_enviados: 1 }))
      .toBe("12 enviados · 3 a enviar (1 com erro) · 1 não vai ao ERP");
    expect(resumoTotaisErp({ enviados: 0, a_enviar: 0, com_erro: 0, nao_enviados: 0 })).toBe("Nenhum produto");
    expect(fmtAjusteErp(2.5)).toBe("+2,5");
    expect(fmtAjusteErp(-1200)).toBe("-1.200");
    expect(fmtAjusteErp(0)).toBe("0");
  });
});

describe("inventário → ERP · editor e monitor", () => {
  it("grupo Inventário no seletor de evento", () => {
    const grupos = agruparEventos([
      { codigo: "inventario.finalizado", entidade: "inventario", nome: "Inventário · Finalizado", descricao: null, manual: false },
    ] as never);
    expect(grupos.map((g) => g.rotulo)).toEqual(["Inventário"]);
    expect(termoRegistro("inventario").plural).toBe("inventários");
  });

  it("esqueleto do contexto traz inventário, itens e não enviados", () => {
    const ctx = contextoVazio("inventario");
    expect(ctx).toHaveProperty("inventario.totais.a_enviar", null);
    expect(ctx).toHaveProperty("inventario.armazem.codigo_erp", null);
    expect(ctx).toHaveProperty("itens.0.chave", null);
    expect(ctx).toHaveProperty("itens.0.por_local.0.tipo_estoque.codigo_erp", null);
    expect(ctx).toHaveProperty("nao_enviados.0.motivo", null);
  });

  it("monitor chama o registro de Inventário nº", () => {
    expect(rotuloRegistroExecucao("inventario")).toEqual({ campo: "Inventário", prefixo: "Inventário nº" });
    expect(rotuloRegistroExecucao("documento_saida")).toEqual({ campo: "Documento", prefixo: null });
    expect(nomeEventoCurto("inventario.finalizado")).toBe("Inventário finalizado");
  });
});
