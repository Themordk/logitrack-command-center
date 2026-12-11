/**
 * Quantidade em caixas + unidades (padrão do dono, 11/12/2026): sempre que o produto tem fator de caixa
 * (produto.fator_caixa > 1), o coletor mostra quantas caixas e quantas unidades soltas, e o total em unidades,
 * para o operador não precisar fazer conta. Ex.: fator 8 e 18 un. → "2 cx + 2 un." e "18 un.".
 */

const n = (v: number) => Number(v).toLocaleString("pt-BR");

/** Caixas cheias e unidades soltas; null quando o produto não tem caixa (fator ≤ 1). */
export function decomporCaixas(qtd: number, fator: number | null | undefined): { caixas: number; unidades: number } | null {
  const f = Math.floor(Number(fator || 0));
  const q = Math.max(0, Number(qtd || 0));
  if (f <= 1 || !Number.isFinite(q)) return null;
  const caixas = Math.floor(q / f);
  return { caixas, unidades: Math.round((q - caixas * f) * 1000) / 1000 };
}

/** "2 cx + 2 un.", "2 cx" ou "5 un."; null quando o produto não tem caixa. */
export function textoCaixas(qtd: number, fator: number | null | undefined): string | null {
  const d = decomporCaixas(qtd, fator);
  if (!d) return null;
  if (d.caixas === 0) return `${n(d.unidades)} un.`;
  return d.unidades > 0 ? `${n(d.caixas)} cx + ${n(d.unidades)} un.` : `${n(d.caixas)} cx`;
}

/** Linha completa: "2 cx + 2 un. · 18 un." com caixa (e ao menos uma caixa cheia); "18 un." sem caixa. */
export function textoQuantidadeCaixas(qtd: number, fator: number | null | undefined): string {
  const d = decomporCaixas(qtd, fator);
  if (!d || d.caixas === 0) return `${n(qtd)} un.`;
  return `${textoCaixas(qtd, fator)} · ${n(qtd)} un.`;
}

/** Total em unidades de "caixas + unidades soltas". */
export function unidadesDeCaixas(caixas: number, unidades: number, fator: number | null | undefined): number {
  const f = Math.floor(Number(fator || 0));
  return Math.max(0, Number(caixas || 0)) * (f > 1 ? f : 1) + Math.max(0, Number(unidades || 0));
}
