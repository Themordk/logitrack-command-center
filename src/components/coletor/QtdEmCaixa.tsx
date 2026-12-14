import { decomporCaixas, textoCaixas } from "@/lib/quantidadeCaixa";

interface Props {
  qtd: number;
  fatorCaixa?: number | null;
  size?: "sm" | "md" | "lg";
  align?: "left" | "right" | "center";
  showZero?: boolean;
}

const sizeMap = {
  sm: { main: "text-body font-semibold", sub: "text-body" },
  md: { main: "text-heading-sm", sub: "text-body" },
  lg: { main: "text-heading", sub: "text-body" },
};

const n = (v: number) => Number(v).toLocaleString("pt-BR");

/**
 * Quantidade como o operador conta (padrão de 11/12/2026): com fator de caixa, "2 cx + 2 un." em destaque e o total
 * "18 un." embaixo; sem caixa (ou menos de uma caixa), só "18 un.".
 */
export function QtdEmCaixa({ qtd, fatorCaixa, size = "md", align = "right", showZero = true }: Props) {
  const s = sizeMap[size];
  const alignClass = align === "left" ? "text-left" : align === "center" ? "text-center" : "text-right";
  if (!showZero && qtd === 0) return null;
  const d = decomporCaixas(qtd, fatorCaixa);
  const comCaixa = !!d && d.caixas > 0;

  return (
    <div className={alignClass}>
      <p className={`${s.main} text-foreground tabular-nums`}>{comCaixa ? textoCaixas(qtd, fatorCaixa) : `${n(qtd)} un.`}</p>
      {comCaixa && <p className={`${s.sub} text-muted-foreground tabular-nums`}>{n(qtd)} un. no total</p>}
    </div>
  );
}
