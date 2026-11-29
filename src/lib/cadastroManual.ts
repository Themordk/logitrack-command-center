/**
 * Permissão do botão de cadastro manual (Novo produto, Novo parceiro, Novo documento…).
 *
 * Cada tela de cadastro tem um submódulo "<modulo>.cadastro-manual" com a ação EXECUTE,
 * criado desmarcado em todos os perfis (migration 20261129160000_permissao_cadastro_manual).
 * Sem a permissão o botão some da tela; a gravação continua decidida no banco.
 */
import { usePermissions } from "@/contexts/PermissionsContext";

export const MODULOS_CADASTRO_MANUAL = [
  "web.dados-mestres.produtos",
  "web.dados-mestres.parceiros",
  "web.dados-mestres.grupos",
  "web.dados-mestres.subgrupos",
  "web.dados-mestres.rotas",
  "web.dados-mestres.tipos-entrada",
  "web.dados-mestres.tipos-saida",
  "web.atividades.entradas",
  "web.atividades.saidas",
] as const;

export type ModuloCadastroManual = (typeof MODULOS_CADASTRO_MANUAL)[number];

export function moduloCadastroManual(modulo: ModuloCadastroManual): string {
  return `${modulo}.cadastro-manual`;
}

/** true quando o perfil do usuário libera o botão de cadastro manual da tela. */
export function usePodeCadastrarManual(modulo: ModuloCadastroManual): boolean {
  const { can } = usePermissions();
  return can(moduloCadastroManual(modulo), "EXECUTE");
}
