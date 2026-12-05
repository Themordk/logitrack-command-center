/** Formatos e classes comuns das telas de documentos de Operação (entrada e saída). */
export const moedaBR = (v: number | null | undefined) =>
  Number(v || 0).toLocaleString("pt-BR", { style: "currency", currency: "BRL" });

/** Classe dos campos (filtros e formulários) das telas de documentos. */
export const CAMPO_FILTRO = "h-9 w-full min-w-0 rounded-md border border-input bg-background px-3 text-body text-foreground placeholder:text-muted-foreground outline-none focus-visible:ring-2 focus-visible:ring-ring";
export const CAMPO_FORM = "h-10 w-full min-w-0 rounded-md border border-input bg-background px-3 text-body text-foreground placeholder:text-muted-foreground outline-none focus-visible:ring-2 focus-visible:ring-ring";
