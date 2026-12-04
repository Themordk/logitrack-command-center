/**
 * Design system · diálogo no celular.
 *
 * Passe em `DialogContent className` para que, abaixo de 640 px, o diálogo vire um
 * painel preso à base da tela (ao alcance do polegar), com rolagem própria e respiro
 * para a barra do sistema. No desktop nada muda.
 */
export const PAINEL_CELULAR = [
  "max-sm:top-auto max-sm:bottom-0 max-sm:translate-y-0",
  "max-sm:max-h-[92dvh] max-sm:overflow-y-auto",
  "max-sm:rounded-t-lg max-sm:rounded-b-none max-sm:border-x-0 max-sm:border-b-0",
  "max-sm:px-4 max-sm:pt-5 max-sm:pb-[max(1.25rem,env(safe-area-inset-bottom))]",
  "max-sm:data-[state=open]:slide-in-from-bottom-[48%] max-sm:data-[state=closed]:slide-out-to-bottom-[48%]",
].join(" ");

/** Espaço no fim da página para o conteúdo não ficar escondido atrás da BarraAcoesCelular. */
export const ESPACO_BARRA_CELULAR = "pb-36 md:pb-0";
