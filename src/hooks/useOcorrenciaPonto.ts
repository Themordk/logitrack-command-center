import { useEffect, useState } from "react";
import { supabase } from "@/integrations/supabase/client";
import { useTenant } from "@/contexts/TenantContext";
import { gravarPontosCache, lerPontosCache, pontoVisivel, type PontoColetor } from "@/lib/ocorrenciaColetor";

type RpcFn = (fn: string, args: Record<string, unknown>) => Promise<{ data: unknown; error: unknown }>;
/** RPC nova ainda fora dos tipos gerados: contrato explícito, sem any. */
const rpc: RpcFn = (fn, args) => (supabase.rpc as unknown as RpcFn).call(supabase, fn, args);

const VALIDADE_MS = 5 * 60 * 1000;

/** Cache do módulo: todas as telas do coletor dividem uma leitura a cada 5 min. */
const memoria: { chave: string | null; mapa: Record<string, boolean> | null; em: number; pedido: Promise<void> | null } = {
  chave: null, mapa: null, em: 0, pedido: null,
};
const ouvintes = new Set<() => void>();

function avisar() {
  ouvintes.forEach((f) => f());
}

function carregar(tenantId: string, armazemId: string | null) {
  const chave = `${tenantId}|${armazemId ?? ""}`;
  if (memoria.chave !== chave) {
    memoria.chave = chave;
    memoria.mapa = lerPontosCache(armazemId);
    memoria.em = 0;
    memoria.pedido = null;
  }
  if (memoria.pedido || Date.now() - memoria.em < VALIDADE_MS) return;
  memoria.pedido = rpc("rpc_coletor_ocorrencia_pontos", { p_armazem_id: armazemId })
    .then(({ data, error }) => {
      if (error || memoria.chave !== chave) return;
      memoria.mapa = (data ?? {}) as Record<string, boolean>;
      memoria.em = Date.now();
      gravarPontosCache(armazemId, memoria.mapa);
      avisar();
    })
    .catch(() => {
      // sem sinal: fica a última resposta guardada (ou o botão aparece)
    })
    .finally(() => {
      memoria.pedido = null;
    });
}

/** Esquece a leitura guardada (testes e troca de sessão). */
export function limparPontosOcorrencia() {
  memoria.chave = null;
  memoria.mapa = null;
  memoria.em = 0;
  memoria.pedido = null;
}

/**
 * Mostra ou não o botão "Registrar ocorrência" na área do coletor (Ocorrências Fase 2).
 * Lê rpc_coletor_ocorrencia_pontos; sem sinal usa a última resposta guardada e, sem nada
 * guardado, mostra o botão.
 */
export function useOcorrenciaPonto(ponto: PontoColetor | null | undefined): boolean {
  const { tenantId, armazemId: armazemCtx } = useTenant();
  const armazemId = armazemCtx ?? localStorage.getItem("core_armazem_id");
  const [, setVersao] = useState(0);

  useEffect(() => {
    if (!ponto || !tenantId) return;
    const ouvir = () => setVersao((v) => v + 1);
    ouvintes.add(ouvir);
    carregar(tenantId, armazemId);
    return () => {
      ouvintes.delete(ouvir);
    };
  }, [ponto, tenantId, armazemId]);

  const chaveAtual = tenantId ? `${tenantId}|${armazemId ?? ""}` : null;
  const mapa = memoria.chave === chaveAtual ? memoria.mapa : lerPontosCache(armazemId);
  return pontoVisivel(mapa, ponto);
}
