import { supabase } from "@/integrations/supabase/client";

/**
 * Busca de produto por texto (SKU, descrição, referência) e por EAN.
 *
 * Usa as RPCs rpc_buscar_produto e rpc_buscar_produto_por_ean, que filtram o tenant pelo
 * JWT e usam os índices trigram. A consulta direta na tabela (select + ilike) não usava
 * esses índices por causa do RLS e varria todos os produtos do tenant a cada busca
 * (média de 827 ms; ~35 ms pela RPC). Termo mínimo: 3 caracteres (o banco recusa com
 * TERMO_CURTO abaixo disso).
 */

export const TERMO_MINIMO_BUSCA_PRODUTO = 3;

export interface ProdutoBuscaItem {
  id: string;
  sku: string;
  descricao: string;
  referencia: string | null;
  url_imagem: string | null;
  /** EAN que casou com o termo, quando o produto veio pela busca por EAN. */
  ean_match?: string | null;
}

interface LinhaProduto {
  id: string;
  sku: string;
  descricao: string;
  referencia: string | null;
  url_imagem: string | null;
}

interface LinhaEan {
  produto_id: string;
  ean: string;
  sku: string;
  descricao: string;
  referencia: string | null;
  url_imagem: string | null;
  empresa_id: string;
  ativo: boolean;
}

export interface OpcoesBuscaProduto {
  empresaId: string;
  termo: string;
  /** Máximo de produtos pela busca de texto (o banco limita a 100). */
  limite?: number;
  /** Máximo de linhas pela busca de EAN (o banco limita a 100). */
  limiteEan?: number;
}

/**
 * Junta o resultado das duas buscas sem repetir produto: primeiro os da busca por texto,
 * depois os que só casaram pelo EAN (apenas ativos da empresa informada).
 */
export function juntarResultadosBusca(
  produtos: LinhaProduto[],
  eans: LinhaEan[],
  empresaId: string,
): ProdutoBuscaItem[] {
  const mapa = new Map<string, ProdutoBuscaItem>();
  for (const p of produtos) {
    mapa.set(p.id, {
      id: p.id,
      sku: p.sku,
      descricao: p.descricao,
      referencia: p.referencia ?? null,
      url_imagem: p.url_imagem ?? null,
    });
  }
  for (const e of eans) {
    if (!e.produto_id || e.ativo !== true || e.empresa_id !== empresaId) continue;
    const existente = mapa.get(e.produto_id);
    if (existente) {
      if (!existente.ean_match) existente.ean_match = e.ean;
      continue;
    }
    mapa.set(e.produto_id, {
      id: e.produto_id,
      sku: e.sku,
      descricao: e.descricao,
      referencia: e.referencia ?? null,
      url_imagem: e.url_imagem ?? null,
      ean_match: e.ean,
    });
  }
  return Array.from(mapa.values());
}

/** Busca produtos ativos da empresa por SKU, descrição, referência ou EAN. */
export async function buscarProdutos({
  empresaId,
  termo,
  limite = 30,
  limiteEan = 10,
}: OpcoesBuscaProduto): Promise<ProdutoBuscaItem[]> {
  const t = termo.trim();
  if (!empresaId || t.length < TERMO_MINIMO_BUSCA_PRODUTO) return [];

  const [prodRes, eanRes] = await Promise.all([
    supabase.rpc("rpc_buscar_produto" as never, {
      p_empresa_id: empresaId,
      p_termo: t,
      p_somente_ativos: true,
      p_limite: limite,
      p_offset: 0,
    } as never),
    supabase.rpc("rpc_buscar_produto_por_ean" as never, {
      p_termo: t,
      p_empresa_id: empresaId,
      p_limite: limiteEan,
    } as never),
  ]);

  if (prodRes.error) throw prodRes.error;
  if (eanRes.error) throw eanRes.error;

  return juntarResultadosBusca(
    (prodRes.data as LinhaProduto[] | null) ?? [],
    (eanRes.data as LinhaEan[] | null) ?? [],
    empresaId,
  );
}
