/**
 * Módulo Ocorrências · ponto único de acesso no frontend (Fase 1, 08/12/2026).
 *
 * Mesmo desenho do LMS (lmsAcesso): hoje vale o RBAC (módulo ativo + permissão do perfil;
 * menu oculto pelo perfil já vem filtrado de fn_usuario_permissoes). Quando o licenciamento
 * vier, ele entra aqui e em fn_ocorrencia_acesso no banco, sem mudar telas nem RPCs.
 * O banco é quem trava de verdade: estas checagens só escondem menu, rotas e botões.
 */
import { useCallback, useMemo } from "react";
import { usePermissions } from "@/contexts/PermissionsContext";

export type OcorrenciaArea = "lista" | "regras" | "motivos" | "prazos";
export type OcorrenciaAcao = "READ" | "CREATE" | "UPDATE" | "DELETE" | "EXECUTE";

export const OCORRENCIA_MODULOS: Record<OcorrenciaArea, string> = {
  lista: "web.atividades.ocorrencias",
  regras: "web.ocorrencias.regras",
  motivos: "web.config.motivos-ocorrencia",
  prazos: "web.config.ocorrencia-sla",
};

/** Rotas web do módulo, na ordem do menu. */
export const OCORRENCIA_ROTAS: Array<{ area: OcorrenciaArea; path: string; label: string }> = [
  { area: "lista", path: "/atividades/ocorrencias", label: "Ocorrências" },
  { area: "regras", path: "/ocorrencias/regras", label: "Regras automáticas" },
  { area: "motivos", path: "/config/motivos-ocorrencia", label: "Motivos de ocorrência" },
  { area: "prazos", path: "/config/ocorrencia-sla", label: "Prazos (SLA)" },
];

type Can = (modulo: string, acao: string) => boolean;

/** Regra pura (testável sem React). */
export function criarAcessoOcorrencias(can: Can) {
  const pode = (area: OcorrenciaArea, acao: OcorrenciaAcao = "READ") => can(OCORRENCIA_MODULOS[area], acao);
  const rotasVisiveis = OCORRENCIA_ROTAS.filter((r) => pode(r.area, "READ"));
  return {
    pode,
    rotasVisiveis,
    temModulo: rotasVisiveis.length > 0,
    rotaInicial: rotasVisiveis[0]?.path ?? null,
  };
}

export function useOcorrenciaAcesso() {
  const { can, loading } = usePermissions();
  const canEstavel = useCallback((m: string, a: string) => can(m, a), [can]);
  const acesso = useMemo(() => criarAcessoOcorrencias(canEstavel), [canEstavel]);
  return { ...acesso, carregando: loading };
}
