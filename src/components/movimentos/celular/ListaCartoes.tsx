import { useLayoutEffect, useRef, useState } from "react";
import { useVirtualizer } from "@tanstack/react-virtual";

import { LISTA_CARTOES_VIRTUAL_A_PARTIR } from "./detalheMovimento";

interface ListaCartoesProps<T> {
  itens: T[];
  chave: (item: T) => string;
  render: (item: T) => React.ReactNode;
  /** Elemento que rola (o detalhe em tela cheia); sem ele, lista simples. */
  scrollEl: HTMLElement | null;
  /** Altura estimada de um cartão + espaço (px). */
  estimativa?: number;
  "aria-label"?: string;
}

/**
 * Lista de cartões do detalhe: simples até 60 cartões; acima disso, virtual
 * (só os visíveis no DOM), para movimentos de centenas de SKUs rolarem leves.
 */
export function ListaCartoes<T>(props: ListaCartoesProps<T>) {
  if (props.scrollEl && props.itens.length > LISTA_CARTOES_VIRTUAL_A_PARTIR) {
    return <ListaVirtual {...props} scrollEl={props.scrollEl} />;
  }
  return (
    <ul aria-label={props["aria-label"]} className="space-y-2">
      {props.itens.map((it) => <li key={props.chave(it)}>{props.render(it)}</li>)}
    </ul>
  );
}

function ListaVirtual<T>({ itens, chave, render, scrollEl, estimativa = 128, ...rest }: ListaCartoesProps<T> & { scrollEl: HTMLElement }) {
  const listaRef = useRef<HTMLUListElement>(null);
  const [margem, setMargem] = useState(0);

  // Distância do topo da lista até o topo da área que rola (o resumo e os filtros ficam acima).
  useLayoutEffect(() => {
    const el = listaRef.current;
    if (!el) return;
    const medir = () => setMargem(el.getBoundingClientRect().top - scrollEl.getBoundingClientRect().top + scrollEl.scrollTop);
    medir();
    const ro = typeof ResizeObserver !== "undefined" ? new ResizeObserver(medir) : null;
    ro?.observe(scrollEl);
    return () => ro?.disconnect();
  }, [scrollEl, itens.length]);

  const virt = useVirtualizer({
    count: itens.length,
    getScrollElement: () => scrollEl,
    estimateSize: () => estimativa,
    overscan: 6,
    scrollMargin: margem,
    getItemKey: (i) => chave(itens[i]),
  });

  return (
    <ul ref={listaRef} aria-label={rest["aria-label"]} className="relative" style={{ height: virt.getTotalSize() }}>
      {virt.getVirtualItems().map((v) => (
        <li
          key={v.key}
          data-index={v.index}
          ref={virt.measureElement}
          className="absolute inset-x-0 top-0 pb-2"
          style={{ transform: `translateY(${v.start - margem}px)` }}
        >
          {render(itens[v.index])}
        </li>
      ))}
    </ul>
  );
}
