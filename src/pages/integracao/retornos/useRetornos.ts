import { useQuery } from "@tanstack/react-query";
import { useTenant } from "@/contexts/TenantContext";
import { usePermissions } from "@/contexts/PermissionsContext";
import { retornosKeys } from "./retornosKeys";
import { contratoImportacao, obterCatalogo, obterConfig } from "./retornosService";
import type { EventoImportacao } from "./retornos.types";

export const MODULO_RETORNO = "web.config.integracao.retornos";

export function useCatalogoRetorno() {
  return useQuery({
    queryKey: retornosKeys.catalogo(),
    queryFn: obterCatalogo,
    staleTime: 10 * 60 * 1000,
  });
}

export function useRetornoConfig() {
  const { tenantId, empresaId, empresaVersion } = useTenant();
  return useQuery({
    queryKey: retornosKeys.config(tenantId, empresaId, empresaVersion),
    queryFn: () => obterConfig(tenantId as string, empresaId as string),
    enabled: !!tenantId && !!empresaId,
    refetchInterval: 30_000,
  });
}

export function usePermissaoRetorno() {
  const { can } = usePermissions();
  return { podeVer: can(MODULO_RETORNO, "READ"), podeEditar: can(MODULO_RETORNO, "UPDATE") };
}

/** Campos do cadastro do botão Importar do ERP, lidos da documentação da API (fonte única). */
export function useContratoImportacao(evento: string | null | undefined) {
  const ehImportacao = !!evento && evento.startsWith("importar.");
  return useQuery({
    queryKey: retornosKeys.contratoImportacao(ehImportacao ? (evento as string) : null),
    queryFn: () => contratoImportacao(evento as EventoImportacao),
    enabled: ehImportacao,
    staleTime: 5 * 60 * 1000,
  });
}
