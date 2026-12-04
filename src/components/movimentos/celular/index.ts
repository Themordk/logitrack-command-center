/**
 * Peças comuns das telas de movimento no celular (Movimento de Entrada e, em
 * seguida, Ondas de Carregamento): lista em cartões com progresso, filtros em
 * chips, detalhe em tela cheia com resumo e alertas, lista virtual de itens e
 * barra com a ação principal da etapa. Tela nova de movimento usa estas peças.
 */
export { BarraProgressoMovimento } from "./BarraProgressoMovimento";
export { CartaoMovimento, type CartaoMovimentoProps } from "./CartaoMovimento";
export { ChipsFiltro, type OpcaoChip } from "./ChipsFiltro";
export { DetalheMovimentoCelular, ResumoNumeros, AlertasMovimento, type AlertaMovimento } from "./DetalheMovimentoCelular";
export { useScrollDetalhe, useVoltarFechaDetalhe, LISTA_CARTOES_VIRTUAL_A_PARTIR } from "./detalheMovimento";
export { ListaCartoes } from "./ListaCartoes";
export { BarraAcoesMovimento, type AcaoBarraMovimento } from "./BarraAcoesMovimento";
