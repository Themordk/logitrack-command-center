import { beforeEach, describe, expect, it, vi } from "vitest";

const rpc = vi.fn();
vi.mock("@/integrations/supabase/client", () => ({ supabase: { rpc: (...a: unknown[]) => rpc(...a) } }));

import { AbastRpcError, abastecimentoService } from "../abastecimentoService";
import {
  classificarSemOrigem, entradaInicial, textoCaixas, etapasVisiveis, resumoGeracao, textoRegras, seloEtapaTarefa, seloPrioridade, textoComoRetirar, textoQuantidade,
  textoResponsavel, textoSaldoPicking, unidadesDaEntrada,
} from "../abastecimentoExibicao";
import { parseError } from "../errorMapper";

describe("abastecimentoService", () => {
  beforeEach(() => rpc.mockReset());

  it("gerar envia pickings, id de operação, esperado e a quantidade da falta", async () => {
    rpc.mockResolvedValue({ data: { sucesso: true, codigo: "ABASTECIMENTO_GERADO", mensagem: "ok", dados: { abastecimento_id: "a", total_tarefas: 2, itens: [], sem_origem: [] } }, error: null });
    const r = await abastecimentoService.gerar({
      armazemId: "arm", tipo: "REATIVO", pickings: ["pk"], idOperacao: "op", quantidadeMinima: 6,
      esperado: [{ picking_endereco_id: "pk", quantidade: 12 }], observacao: "  ",
    });
    expect(rpc).toHaveBeenCalledWith("rpc_abastecimento_gerar", {
      p_armazem_id: "arm", p_tipo: "REATIVO", p_pickings: ["pk"], p_id_operacao: "op", p_atribuir_a: null,
      p_observacao: null, p_esperado: [{ picking_endereco_id: "pk", quantidade: 12 }], p_quantidade_minima: 6,
    });
    expect(r).toMatchObject({ codigo: "ABASTECIMENTO_GERADO", abastecimento_id: "a", total_tarefas: 2, mudancas: [] });
  });

  it("lista vazia de pickings vai como nulo (todos os pickings)", async () => {
    rpc.mockResolvedValue({ data: { sucesso: true, dados: { itens: null, sem_origem: null, resumo: {}, config: {} } }, error: null });
    const s = await abastecimentoService.simular({ armazemId: "arm", tipo: "CORRETIVO", pickings: [] });
    expect(rpc.mock.calls[0][1]).toEqual({ p_armazem_id: "arm", p_tipo: "CORRETIVO", p_pickings: null });
    expect(s.itens).toEqual([]);
    expect(s.sem_origem).toEqual([]);
  });

  it("recusa do banco vira AbastRpcError com código e mensagem", async () => {
    rpc.mockResolvedValue({ data: { sucesso: false, codigo: "ENDERECO_DIFERENTE", mensagem: "Este não é o endereço da tarefa. Vá para R01." }, error: null });
    const erro = await abastecimentoService.conferirOrigem("t", " 123 ").catch((e) => e);
    expect(erro).toBeInstanceOf(AbastRpcError);
    expect(erro.codigo).toBe("ENDERECO_DIFERENTE");
    expect(rpc.mock.calls[0][1]).toEqual({ p_tarefa_id: "t", p_codigo: "123" });
    // Código sem texto próprio no mapa: a mensagem do banco é o título.
    expect(parseError(erro).title).toBe("Este não é o endereço da tarefa. Vá para R01.");
  });

  it("código mapeado usa o título do mapa e a mensagem do banco como detalhe", () => {
    const p = parseError(new AbastRpcError("ABAST_HU_EM_MAOS", "A HU HU-1 está com você. Devolva antes de sair."));
    expect(p.title).toBe("A HU está com você.");
    expect(p.details).toBe("A HU HU-1 está com você. Devolva antes de sair.");
  });

  it("descer direto manda p_modo DIRETO; pelo staging manda o código lido", async () => {
    rpc.mockResolvedValue({ data: { sucesso: true, codigo: "HU_NO_STAGING", mensagem: "ok", dados: {} }, error: null });
    await abastecimentoService.descer({ tarefaId: "t", codigoStaging: "STG", idOperacao: "op" });
    await abastecimentoService.descer({ tarefaId: "t", direto: true, idOperacao: "op2" });
    expect(rpc.mock.calls[0][1]).toEqual({ p_tarefa_id: "t", p_codigo_staging: "STG", p_modo: null, p_id_operacao: "op" });
    expect(rpc.mock.calls[1][1]).toEqual({ p_tarefa_id: "t", p_codigo_staging: null, p_modo: "DIRETO", p_id_operacao: "op2" });
  });
});

describe("abastecimentoExibicao", () => {
  it("quantidade em caixas, HU inteira e unidades", () => {
    expect(textoQuantidade({ quantidade: 36, unidade: "CAIXA", fator: 12, caixas: 3 })).toBe("3 cx (36 un.)");
    expect(textoQuantidade({ quantidade: 40, unidade: "CAIXA", fator: 12 })).toBe("3 cx + 4 un. (40 un.)");
    expect(textoQuantidade({ quantidade: 1200, unidade: "HU_INTEIRA", fator: 12 })).toBe("HU inteira · 100 cx (1.200 un.)");
    expect(textoQuantidade({ quantidade: 18, unidade: "HU_INTEIRA", fator: 8 })).toBe("HU inteira · 2 cx + 2 un. (18 un.)");
    expect(textoQuantidade({ quantidade: 18, unidade: "UNIDADE", fator: 8 })).toBe("2 cx + 2 un. (18 un.)");
    expect(textoQuantidade({ quantidade: 7, unidade: "UNIDADE", fator: 1 })).toBe("7 un.");
    expect(textoQuantidade({ quantidade: 7, unidade: "UNIDADE", fator: 12 })).toBe("7 un.");
    expect(textoCaixas(16, 8)).toBe("2 cx");
    expect(textoCaixas(18, null)).toBe("18 un.");
  });

  it("entrada em caixas vira unidades só quando a tarefa é em caixa", () => {
    expect(unidadesDaEntrada(2, { unidade: "CAIXA", fator: 12 })).toBe(24);
    expect(unidadesDaEntrada(5, { unidade: "UNIDADE", fator: 12 })).toBe(5);
    expect(unidadesDaEntrada(-1, { unidade: "CAIXA", fator: 12 })).toBe(0);
    expect(entradaInicial({ unidade: "CAIXA", fator: 12, quantidade: 36, entregue: 12 })).toBe(2);
    expect(entradaInicial({ unidade: "UNIDADE", fator: 1, quantidade: 9, entregue: 0 })).toBe(9);
  });

  it("cores por etapa: esperando = warning, executando = info, fim = success, cancelada = neutral", () => {
    expect(seloEtapaTarefa("AGUARDANDO_DESCIDA").tone).toBe("warning");
    expect(seloEtapaTarefa("PRONTA", "EM_ANDAMENTO")).toEqual({ label: "Abastecendo", tone: "info" });
    expect(seloEtapaTarefa("CONCLUIDA").tone).toBe("success");
    expect(seloEtapaTarefa("CANCELADA").tone).toBe("neutral");
  });

  it("prioridade normal não tem selo", () => {
    expect(seloPrioridade("NORMAL")).toBeNull();
    expect(seloPrioridade("URGENTE")?.tone).toBe("danger");
    expect(seloPrioridade("ALTA")?.tone).toBe("warning");
  });

  it("como retirar e saldo do picking", () => {
    expect(textoComoRetirar({ caminho: "INTEIRA", exige_empilhadeira: true, modo_execucao: "DIRETO" })).toBe("Empilhadeira · HU inteira");
    expect(textoComoRetirar({ caminho: "DESCER", exige_empilhadeira: true, modo_execucao: "STAGING" })).toBe("Empilhadeira · pelo staging");
    expect(textoComoRetirar({ caminho: "NO_LUGAR", exige_empilhadeira: false, modo_execucao: "DIRETO" })).toBe("Tirar no lugar");
    expect(textoSaldoPicking(4, 10, 40)).toBe("4 de 10–40");
    expect(textoSaldoPicking(4, null, null)).toBe("4");
  });

  it("responsável no coletor", () => {
    expect(textoResponsavel({ com_voce: true, com: "Ana", disponivel: false })).toEqual({ texto: "Com você", tone: "success" });
    expect(textoResponsavel({ com_voce: false, com: "Ana", disponivel: false }).texto).toBe("Com: Ana");
    expect(textoResponsavel({ com_voce: false, com: null, disponivel: true }).texto).toBe("Disponível para assumir");
  });

  it("etapas do coletor seguem permissão e modo", () => {
    expect(etapasVisiveis({ descer_hu: true, abastecer: false, devolver_hu: false }, "DIRETO")).toEqual(["ABASTECER", "DEVOLVER"]);
    expect(etapasVisiveis({ descer_hu: true, abastecer: false, devolver_hu: false }, "STAGING")).toEqual(["DESCER", "ABASTECER", "DEVOLVER"]);
    expect(etapasVisiveis({ descer_hu: false, abastecer: true, devolver_hu: true }, "STAGING")).toEqual(["ABASTECER", "DEVOLVER"]);
  });

  const so = (pk: string, motivo: string) => ({ produto_id: "p", picking_endereco_id: pk, sku: "1", picking: pk, quantidade: 1, motivo });

  it("resumo da geração separa sem saldo no pulmão da regra do picking", () => {
    expect(resumoGeracao({ codigo: "ABASTECIMENTO_GERADO", total_tarefas: 3, mudancas: [],
      sem_origem: [so("a", "Sem saldo no pulmão"), so("b", "Lote diferente do picking")] })).toBe("3 tarefas geradas · 1 barrado por regra do picking · 1 sem saldo no pulmão.");
    expect(resumoGeracao({ codigo: "NADA_A_ABASTECER", total_tarefas: 0, sem_origem: [], mudancas: [] })).toBe("Nenhum picking precisa de abastecimento agora.");
  });

  it("sem saldo no pulmão vira número; regra do picking fica agrupada; picking atendido em parte não conta", () => {
    const c = classificarSemOrigem([
      so("a", "Sem saldo no pulmão"), so("b", "Sem saldo no pulmão"), so("c", "Sem saldo no pulmão para o restante"),
      so("d", "Lote diferente do picking"), so("e", "Lote diferente do picking"), so("f", "Picking bloqueado"),
    ], ["c"]);
    expect(c.semSaldo).toBe(2);
    expect(c.porRegra.map((r) => [r.motivo, r.pickings.length])).toEqual([["Lote diferente do picking", 2], ["Picking bloqueado", 1]]);
    expect(textoRegras(c.porRegra)).toBe("3 pickings não entram por regra do picking: 2 lote diferente do picking, 1 picking bloqueado.");
    expect(textoRegras([])).toBeNull();
    expect(textoRegras([{ motivo: "Picking inativo", pickings: 1 }])).toBe("1 picking não entra por regra do picking: 1 picking inativo.");
  });
});
