import { createContext, useCallback, useContext, useMemo, useState, type ReactNode } from "react";
import type { OcorrenciaContexto } from "@/components/ocorrencia/RegistrarOcorrenciaModal";
import type { PontoColetor } from "@/lib/ocorrenciaColetor";

interface OcorrenciaColetorContextType {
  contexto: OcorrenciaContexto;
  setContexto: (ctx: OcorrenciaContexto) => void;
  clearContexto: () => void;
  fabVisivel: boolean;
  /** Área do coletor (Ocorrências Fase 2): o botão só aparece se o ponto estiver ligado. */
  fabPonto: PontoColetor | null;
  setFabVisivel: (v: boolean, ponto?: PontoColetor | null) => void;
}

const Ctx = createContext<OcorrenciaColetorContextType | null>(null);

export function OcorrenciaColetorProvider({ children }: { children: ReactNode }) {
  const [contexto, setContextoState] = useState<OcorrenciaContexto>({});
  const [fabVisivel, setFabVisivelState] = useState(false);
  const [fabPonto, setFabPonto] = useState<PontoColetor | null>(null);

  const setContexto = useCallback((ctx: OcorrenciaContexto) => setContextoState(ctx), []);
  const clearContexto = useCallback(() => setContextoState({}), []);
  const setFabVisivel = useCallback((v: boolean, ponto?: PontoColetor | null) => {
    setFabVisivelState(v);
    setFabPonto(v ? ponto ?? null : null);
  }, []);

  const value = useMemo(
    () => ({ contexto, setContexto, clearContexto, fabVisivel, fabPonto, setFabVisivel }),
    [contexto, setContexto, clearContexto, fabVisivel, fabPonto, setFabVisivel],
  );

  return <Ctx.Provider value={value}>{children}</Ctx.Provider>;
}

export function useOcorrenciaColetorContext() {
  const ctx = useContext(Ctx);
  if (!ctx) throw new Error("useOcorrenciaColetorContext deve ser usado dentro de OcorrenciaColetorProvider");
  return ctx;
}
