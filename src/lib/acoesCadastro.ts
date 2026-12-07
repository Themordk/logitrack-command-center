/**
 * Botões de registro nas telas de cadastro e documentos.
 *
 * Novo (cadastro manual) → "Criar" (CREATE) · Editar → "Editar" (UPDATE) · Excluir → "Excluir" (DELETE),
 * todos do módulo da tela em Perfis de Acesso. A permissão só esconde o botão; a gravação
 * continua decidida no banco (as tabelas desses cadastros só conferem o tenant no RLS).
 */
import { usePermissions } from "@/contexts/PermissionsContext";

export const MODULOS_CADASTRO = [
  "web.dados-mestres.produtos",
  "web.dados-mestres.parceiros",
  "web.dados-mestres.grupos",
  "web.dados-mestres.subgrupos",
  "web.dados-mestres.rotas",
  "web.dados-mestres.tipos-entrada",
  "web.dados-mestres.tipos-saida",
  "web.atividades.entradas",
  "web.atividades.saidas",
  "web.config.motivos-ocorrencia",
] as const;

export type ModuloCadastro = (typeof MODULOS_CADASTRO)[number];

export interface AcoesCadastro {
  criar: boolean;
  editar: boolean;
  excluir: boolean;
}

export function useAcoesCadastro(modulo: ModuloCadastro): AcoesCadastro {
  const { can } = usePermissions();
  return {
    criar: can(modulo, "CREATE"),
    editar: can(modulo, "UPDATE"),
    excluir: can(modulo, "DELETE"),
  };
}
