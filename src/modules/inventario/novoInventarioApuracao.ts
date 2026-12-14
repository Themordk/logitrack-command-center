/**
 * Criação do inventário por endereço (geral, produto, grupo e subgrupo): opções e
 * parâmetros de apuração (fn_criar_inventario_v2). O banco valida de novo
 * (MODALIDADE_INVALIDA, MODALIDADE_NAO_PERMITIDA, TOLERANCIA_INVALIDA), ignora a
 * tolerância na contagem única e usa contagem × saldo quando produto/grupo/subgrupo
 * chega sem modalidade.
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

/** Tipos contados por endereço (com apuração). Desde 30/11/2026 são todos; o fluxo por tarefa fica só para os antigos. */
export const TIPOS_POR_ENDERECO = ["GERAL", "PRODUTO", "GRUPO_PRODUTO", "SUBGRUPO_PRODUTO", "ZONA", "ENDERECO", "ROTATIVO", "LIVRE"] as const;

/** Permissão própria (Perfis de Acesso › Operação › Inventário); nasce desligada e o banco confere de novo. */
export const PERMISSAO_CRIAR_LIVRE = "web.atividades.inventario.criar-livre";

/**
 * Inventário livre: contagem única em qualquer endereço do armazém. Só os itens lidos
 * mudam (para mais ou para menos); o que não foi lido fica como está. Sem lista de
 * endereços, sem bloqueio e sem envio ao ERP.
 */
export function ehLivre(tipo: string): boolean {
  return tipo === "LIVRE";
}

export const TEXTO_LIVRE =
  "O operador abre qualquer endereço no coletor, lê os produtos que quiser e fecha. Cada item lido fica com a quantidade contada, para mais ou para menos. Produto não lido e endereço não aberto não mudam. Não há lista de endereços nem bloqueio, e o inventário não é enviado ao ERP.";

export function contadoPorEndereco(tipo: string): boolean {
  return (TIPOS_POR_ENDERECO as readonly string[]).includes(tipo);
}

/** Produto, grupo e subgrupo: o escopo limita os produtos e a lista de endereços a contar (prévia própria). */
export function temEscopoDeProduto(tipo: string): boolean {
  return tipo === "PRODUTO" || tipo === "GRUPO_PRODUTO" || tipo === "SUBGRUPO_PRODUTO";
}

/** Zona e endereço limitam endereços (qualquer produto do endereço vale); os demais limitam produtos. */
export function escopoPorEndereco(tipo: string): boolean {
  return tipo === "ZONA" || tipo === "ENDERECO";
}

/** Texto do bloco "como funciona" na criação, por tipo. */
export function textoContagemPorEndereco(tipo: string): string {
  if (tipo === "ZONA") return "Contagem por endereço: o coletor mostra os endereços da zona com saldo. O operador abre cada endereço, lê todos os produtos que achar e fecha. Endereço fora da zona é recusado.";
  if (tipo === "ENDERECO") return "Contagem por endereço: o operador abre o endereço escolhido no coletor, lê todos os produtos que achar e fecha.";
  if (tipo === "ROTATIVO") return "Contagem por endereço: os produtos do critério são guardados ao criar. O coletor mostra os endereços com saldo deles; o operador lê só esses produtos e fecha. Produto achado em outro endereço entra abrindo aquele endereço.";
  return "Contagem por endereço: o coletor mostra os endereços com saldo dos produtos escolhidos. O operador abre cada endereço, lê só os produtos do inventário e fecha. Produto achado em outro endereço entra abrindo aquele endereço.";
}

/** Parâmetros de apuração de fn_criar_inventario_v2 (só os tipos contados por endereço levam). */
export function paramsApuracao(tipo: string, modalidade: ModalidadeApuracao, pct: string, un: string, mesmoOperador: boolean) {
  if (!contadoPorEndereco(tipo)) return {};
  // O livre é sempre contagem única (o banco força de novo)
  if (ehLivre(tipo)) modalidade = "UNICA";
  const comTolerancia = modalidade !== "UNICA";
  return {
    p_modalidade_apuracao: modalidade,
    p_tolerancia_pct: comTolerancia ? num(pct) : 0,
    p_tolerancia_unidades: comTolerancia ? num(un) : 0,
    p_permite_mesmo_operador_recontagem: comTolerancia ? mesmoOperador : false,
  };
}
