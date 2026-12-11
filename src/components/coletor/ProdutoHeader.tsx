import { decomporCaixas, textoCaixas } from "@/lib/quantidadeCaixa";
import type { ReactNode } from "react";
import type { OcorrenciaContexto } from "@/components/ocorrencia/RegistrarOcorrenciaModal";
import { OcorrenciaIconButton } from "./OcorrenciaIconButton";

interface Props {
  sku?: string;
  descricao: string;
  restante: number;
  fatorCaixa?: number | null;
  linhas?: 1 | 2;
  /** Rótulo do número de baixo (padrão: "Falta armazenar"). */
  rotuloRestante?: string;
  /** Linha de detalhes (lote, datas) em texto secundário. */
  detalhes?: ReactNode;
  /** Selos ou avisos do produto (HU, vários pickings, cache). */
  children?: ReactNode;
  onOcorrencia?: OcorrenciaContexto;
}

const n = (v: number) => v.toLocaleString("pt-BR");

/**
 * Cartão do produto nas etapas da armazenagem (padrão de 11/12/2026): SKU em mono e a ocorrência no topo,
 * descrição e detalhes na largura toda, e quanto falta em número grande e neutro embaixo (cor só para situação e ação).
 */
export function ProdutoHeader({ sku, descricao, restante, fatorCaixa, linhas = 2, rotuloRestante = "Falta armazenar", detalhes, children, onOcorrencia }: Props) {
  // Com fator de caixa: caixas + unidades em destaque e o total embaixo (padrão de 11/12/2026)
  const d = decomporCaixas(restante, fatorCaixa);
  const caixas = d && d.caixas > 0 ? textoCaixas(restante, fatorCaixa) : null;
  return (
    <section aria-label="Produto" className="flex shrink-0 flex-col gap-2 rounded-lg border border-border bg-card p-4">
      <div className="flex items-start gap-3">
        <div className="flex min-w-0 flex-1 flex-col gap-0.5">
          {sku && <span className="break-all font-mono text-heading-sm text-foreground">{sku}</span>}
          <span className={`text-body text-foreground ${linhas === 1 ? "line-clamp-1" : "line-clamp-2"}`}>{descricao}</span>
        </div>
        {onOcorrencia && <OcorrenciaIconButton contexto={onOcorrencia} />}
      </div>
      {detalhes && <span className="text-body text-muted-foreground tabular-nums">{detalhes}</span>}
      {children}
      <div className="flex items-baseline justify-between gap-3 border-t border-border pt-2">
        <span className="text-body text-muted-foreground">{rotuloRestante}</span>
        <span className="flex flex-col items-end text-right tabular-nums">
          <span className="text-heading text-foreground">{caixas ?? `${n(restante)} un.`}</span>
          {caixas && <span className="text-body text-muted-foreground">{n(restante)} un. no total</span>}
        </span>
      </div>
    </section>
  );
}
