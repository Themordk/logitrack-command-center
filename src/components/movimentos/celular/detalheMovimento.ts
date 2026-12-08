import { createContext, useContext, useEffect, useRef } from "react";

/** Acima disso a lista de cartões passa a desenhar só o que está na tela. */
export const LISTA_CARTOES_VIRTUAL_A_PARTIR = 60;

/** Elemento que rola dentro do detalhe (para a lista virtual de itens). */
export const ScrollDetalheContext = createContext<HTMLDivElement | null>(null);
export const useScrollDetalhe = () => useContext(ScrollDetalheContext);

/**
 * Fecha o detalhe também pelo botão Voltar do aparelho: ao abrir, empilha uma
 * entrada no histórico; o Voltar do aparelho (popstate) fecha. O botão Voltar da
 * tela chama `voltar()`, que desempilha a entrada e cai no mesmo caminho.
 */
export function useVoltarFechaDetalhe(aberto: boolean, onFechar: () => void) {
  const empilhado = useRef(false);
  const fecharRef = useRef(onFechar);
  fecharRef.current = onFechar;

  useEffect(() => {
    if (!aberto) return;
    window.history.pushState({ ...(window.history.state ?? {}), detalheMovimento: true }, "");
    empilhado.current = true;
    const aoVoltar = () => {
      if (!empilhado.current) return;
      empilhado.current = false;
      fecharRef.current();
    };
    window.addEventListener("popstate", aoVoltar);
    return () => {
      window.removeEventListener("popstate", aoVoltar);
      // Fechado por outro caminho (ex.: movimento cancelado): tira a entrada que sobrou.
      if (empilhado.current) {
        empilhado.current = false;
        window.history.back();
      }
    };
  }, [aberto]);

  return () => {
    if (empilhado.current) window.history.back();
    else fecharRef.current();
  };
}
