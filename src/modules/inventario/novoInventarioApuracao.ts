/**
 * Criação do inventário geral por endereço: opções e parâmetros de apuração
 * (fn_criar_inventario_v2). O banco valida de novo (MODALIDADE_INVALIDA,
 * MODALIDADE_SO_GERAL, TOLERANCIA_INVALIDA) e ignora tolerância na contagem única.
 */
import type { ModalidadeApuracao } from "./inventarioEndereco.service";

export const MODALIDADE_OPCOES: { value: ModalidadeApuracao; label: string; descricao: string }[] = [
  {
    value: "SALDO",
    label: "Contagem × saldo",
    descricao: "Compara a contagem com o saldo do sistema. Se não bater, o supervisor aceita ou pede recontagem (até 3 contagens).",
  },
  {
    value: "CONTAGENS",
    label: "Contagem × contagem",
    descricao: "Cada endereço é contado duas vezes, às cegas, por operadores diferentes. Se não baterem, há uma 3ª; depois, o supervisor decide.",
  },
  {
    value: "UNICA",
    label: "Contagem única",
    descricao: "O que o operador contar é o valor final e ajusta o estoque quando o endereço é fechado.",
  },
];

const num = (v: string) => (v.trim() === "" ? 0 : Number(v.replace(",", ".")));

export function toleranciaValida(pct: string, un: string): boolean {
  const p = num(pct);
  const u = num(un);
  return Number.isFinite(p) && Number.isFinite(u) && p >= 0 && p <= 100 && u >= 0;
}

/** Parâmetros novos de fn_criar_inventario_v2 (só o GERAL leva modalidade). */
export function paramsApuracao(tipo: string, modalidade: ModalidadeApuracao, pct: string, un: string, mesmoOperador: boolean) {
  if (tipo !== "GERAL") return {};
  const comTolerancia = modalidade !== "UNICA";
  return {
    p_modalidade_apuracao: modalidade,
    p_tolerancia_pct: comTolerancia ? num(pct) : 0,
    p_tolerancia_unidades: comTolerancia ? num(un) : 0,
    p_permite_mesmo_operador_recontagem: comTolerancia ? mesmoOperador : false,
  };
}
