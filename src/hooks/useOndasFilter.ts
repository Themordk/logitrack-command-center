import { useCallback, useMemo, useState } from "react";

export interface OndasFilters {
  tipoSaida: string;
  numeroMovimento: string;
  numeroDocumento: string;
  /** Chave de acesso (44 dígitos, inteira ou parte) ou nº da NF-e vinculada ao movimento. */
  notaFiscal: string;
}

export const EMPTY_ONDAS_FILTERS: OndasFilters = {
  tipoSaida: "",
  numeroMovimento: "",
  numeroDocumento: "",
  notaFiscal: "",
};

/** NF-e válida de um pedido da onda, como vem de separacao_buscar_ondas.notas_fiscais. */
export interface NotaFiscalOnda {
  numero?: string | null;
  chave?: string | null;
}

interface FiltravelOnda {
  numero_onda: number;
  pedidos: string;
  tipo_venda: string;
  notas_fiscais?: NotaFiscalOnda[] | null;
}

/** Nº da NF-e tem no máximo 9 dígitos; acima disso a busca é pela chave de acesso. */
const MAX_DIGITOS_NUMERO_NF = 9;

const soDigitos = (v: string | null | undefined) => (v ?? "").replace(/\D/g, "");
const semZerosEsquerda = (v: string) => v.replace(/^0+(?=\d)/, "");

/**
 * Busca por NF-e: aceita a chave lida do código de barras do DANFE (com ou sem espaços/pontos)
 * ou o número da nota. Até 9 dígitos compara com o número (contém, ignorando zeros à esquerda,
 * como no filtro de NF-e da Montagem de Carga); acima disso, com a chave de acesso (contém).
 * Texto sem nenhum dígito não encontra nenhuma onda.
 */
export function ondaCorrespondeNotaFiscal(notas: NotaFiscalOnda[] | null | undefined, busca: string): boolean {
  const digitos = soDigitos(busca);
  if (!digitos) return false;
  const lista = Array.isArray(notas) ? notas : [];
  if (digitos.length > MAX_DIGITOS_NUMERO_NF) {
    return lista.some((nf) => soDigitos(nf?.chave).includes(digitos));
  }
  const alvo = semZerosEsquerda(digitos);
  return lista.some((nf) => {
    const numero = soDigitos(nf?.numero);
    return numero !== "" && semZerosEsquerda(numero).includes(alvo);
  });
}

export function contarFiltrosOndas(filters: OndasFilters): number {
  return [filters.tipoSaida, filters.numeroMovimento, filters.numeroDocumento, filters.notaFiscal].filter(
    (v) => (v ?? "").trim() !== "",
  ).length;
}

export function filtrarOndasColetor<T extends FiltravelOnda>(lista: T[], filters: OndasFilters): T[] {
  const tipo = filters.tipoSaida.trim().toLowerCase();
  const mov = filters.numeroMovimento.trim().toLowerCase();
  const doc = filters.numeroDocumento.trim().toLowerCase();
  const nf = (filters.notaFiscal ?? "").trim();
  if (!tipo && !mov && !doc && !nf) return lista;

  return lista.filter((o) => {
    if (tipo && (o.tipo_venda || "").trim().toLowerCase() !== tipo) return false;
    if (mov && !String(o.numero_onda ?? "").toLowerCase().includes(mov)) return false;
    if (doc && !(o.pedidos || "").toLowerCase().includes(doc)) return false;
    if (nf && !ondaCorrespondeNotaFiscal(o.notas_fiscais, nf)) return false;
    return true;
  });
}

function readFilters(key: string): OndasFilters {
  try {
    const raw = sessionStorage.getItem(key);
    if (!raw) return EMPTY_ONDAS_FILTERS;
    const parsed = JSON.parse(raw);
    return { ...EMPTY_ONDAS_FILTERS, ...parsed };
  } catch {
    return EMPTY_ONDAS_FILTERS;
  }
}

export function useOndasFilter(storageKey: string) {
  const [filters, setFiltersState] = useState<OndasFilters>(() => readFilters(storageKey));

  const persist = useCallback(
    (next: OndasFilters) => {
      setFiltersState(next);
      try {
        if (contarFiltrosOndas(next) === 0) sessionStorage.removeItem(storageKey);
        else sessionStorage.setItem(storageKey, JSON.stringify(next));
      } catch {
        /* storage indisponível */
      }
    },
    [storageKey],
  );

  const clear = useCallback(() => persist(EMPTY_ONDAS_FILTERS), [persist]);

  const activeCount = useMemo(() => contarFiltrosOndas(filters), [filters]);

  const apply = useCallback(<T extends FiltravelOnda>(lista: T[]): T[] => filtrarOndasColetor(lista, filters), [filters]);

  return { filters, setFilters: persist, clear, activeCount, apply };
}
