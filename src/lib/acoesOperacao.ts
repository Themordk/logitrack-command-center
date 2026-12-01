/**
 * Permissões por ação das telas de Operação (coluna "Executar" em Perfis de Acesso).
 *
 * Cada ação é um submódulo <tela>.<acao> com EXECUTE, criado por
 * fn_seed_permissoes_acoes_operacao (migration 20261129180000_permissoes_acoes_operacao).
 * O banco também recusa a ação sem a permissão (_fn_exigir_acao → ACAO_SEM_PERMISSAO);
 * aqui só se esconde o botão.
 */
import { useCallback } from "react";
import { usePermissions } from "@/contexts/PermissionsContext";

export const ACAO = {
  entradaGerarMovimento: "web.atividades.entradas.gerar-movimento",
  saidaGerarOnda: "web.atividades.saidas.gerar-onda",

  movLiberarConferencia: "web.atividades.movimentos.liberar-conferencia",
  movRetirarConferencia: "web.atividades.movimentos.retirar-conferencia",
  movLiberarArmazenagem: "web.atividades.movimentos.liberar-armazenagem",
  movLiberarErroTransporte: "web.atividades.movimentos.liberar-erro-transporte",
  movResponsaveis: "web.atividades.movimentos.responsaveis",
  movCancelar: "web.atividades.movimentos.cancelar",
  /** Cancela o movimento e exclui (status 99) as NFs dele; só sem produto armazenado. */
  movCancelarExcluirDocumento: "web.atividades.movimentos.cancelar-excluir-documento",

  ondaLiberar: "web.atividades.mov-saida.liberar",
  ondaRetirar: "web.atividades.mov-saida.retirar",
  ondaCancelar: "web.atividades.mov-saida.cancelar",
  /** Cancela a onda e exclui (status 99) os pedidos dela; só CRIADA/LIBERADO e sem item separado. */
  ondaCancelarExcluirDocumento: "web.atividades.mov-saida.cancelar-excluir-documento",
  ondaLimparSeparacao: "web.atividades.mov-saida.limpar-separacao",
  ondaLimparSeparacaoItem: "web.atividades.mov-saida.limpar-separacao-item",
  ondaLimparConferencia: "web.atividades.mov-saida.limpar-conferencia",
  ondaLimparConferenciaItem: "web.atividades.mov-saida.limpar-conferencia-item",
  ondaPrioridade: "web.atividades.mov-saida.prioridade",
  ondaResponsaveis: "web.atividades.mov-saida.responsaveis",
  ondaAbastecer: "web.atividades.mov-saida.abastecer",

  abastecimentoGerar: "web.atividades.abastecimento.gerar",
  abastecimentoCancelar: "web.atividades.abastecimento.cancelar",

  inventarioLiberar: "web.atividades.inventario.liberar",
  inventarioPausar: "web.atividades.inventario.pausar",
  inventarioFinalizar: "web.atividades.inventario.finalizar",

  ocorrenciaInvestigar: "web.atividades.ocorrencias.investigar",
  ocorrenciaTratar: "web.atividades.ocorrencias.tratar",
  ocorrenciaResolver: "web.atividades.ocorrencias.resolver",
} as const;

export type CodigoAcao = (typeof ACAO)[keyof typeof ACAO];

/** Devolve `pode(acao)`: true quando o perfil tem a ação marcada. */
export function usePodeExecutar(): (acao: CodigoAcao) => boolean {
  const { can } = usePermissions();
  return useCallback((acao: CodigoAcao) => can(acao, "EXECUTE"), [can]);
}
