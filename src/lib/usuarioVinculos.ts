import { supabase } from "@/integrations/supabase/client";

/**
 * Cadastro de usuário: armazém é da empresa; turno e zona de atividade são do armazém.
 * As listas seguem a empresa e o armazém escolhidos no formulário (nunca os da sessão), e o banco
 * confere ao gravar (gatilho trg_usuario_vinculos_empresa: USUARIO_ARMAZEM_OUTRA_EMPRESA,
 * USUARIO_TURNO_OUTRA_EMPRESA, USUARIO_TURNO_FORA_DO_ARMAZEM, USUARIO_ZONA_FORA_DO_ARMAZEM).
 */

export interface Opcao {
  value: string;
  label: string;
}

const db = supabase as unknown as { from: (t: string) => any };

export function rotuloTurno(t: { descricao: string; hora_inicio?: string | null; hora_fim?: string | null }): string {
  return t.hora_inicio && t.hora_fim
    ? `${t.descricao} (${String(t.hora_inicio).slice(0, 5)} - ${String(t.hora_fim).slice(0, 5)})`
    : t.descricao;
}

export async function armazensDaEmpresa(tenantId: string, empresaId: string): Promise<Opcao[]> {
  const { data, error } = await db
    .from("armazem")
    .select("id, descricao")
    .eq("tenant_id", tenantId)
    .eq("empresa_id", empresaId)
    .eq("ativo", true)
    .order("descricao");
  if (error) throw error;
  return (data ?? []).map((a: { id: string; descricao: string }) => ({ value: a.id, label: a.descricao }));
}

/** Com armazém: só os turnos dele. Sem armazém: os turnos de todos os armazéns da empresa. */
export async function turnosDoVinculo(tenantId: string, armazemIds: string[]): Promise<Opcao[]> {
  if (armazemIds.length === 0) return [];
  const { data, error } = await db
    .from("turnos")
    .select("id, descricao, hora_inicio, hora_fim")
    .eq("tenant_id", tenantId)
    .in("armazem_id", armazemIds)
    .eq("ativo", true)
    .order("descricao");
  if (error) throw error;
  return (data ?? []).map((t: { id: string; descricao: string; hora_inicio?: string; hora_fim?: string }) => ({
    value: t.id,
    label: rotuloTurno(t),
  }));
}

/** Zonas de separação (PICKING) do armazém. Sem armazém não há zona a escolher. */
export async function zonasDoArmazem(tenantId: string, armazemId: string): Promise<Opcao[]> {
  const { data, error } = await db
    .from("zona_atividade")
    .select("id, descricao")
    .eq("tenant_id", tenantId)
    .eq("armazem_id", armazemId)
    .eq("tipo_grupo", "PICKING")
    .eq("Ativo", true)
    .order("descricao");
  if (error) throw error;
  return (data ?? []).map((z: { id: string; descricao: string }) => ({ value: z.id, label: z.descricao }));
}

export type Nota = { tone: "danger" | "muted"; text: string } | undefined;

export interface EstadoVinculos {
  empresaNome?: string;
  empresaId: string;
  armazemId: string;
  turnoId: string;
  zonaId: string;
  carregando: boolean;
  erro: boolean;
  armazens: Opcao[];
  turnos: Opcao[];
  zonas: Opcao[];
}

/**
 * Avisos embaixo dos campos. "danger" = o valor gravado não serve para a empresa/armazém escolhidos
 * (o banco recusaria): a tela trava Salvar. "muted" = falta cadastro para existir o vínculo.
 */
export function avisosVinculos(e: EstadoVinculos): Record<string, Nota> {
  if (!e.empresaId) return {};
  if (e.erro) {
    return { armazem_id: { tone: "danger", text: "Não foi possível carregar armazéns e turnos da empresa. Feche e abra de novo." } };
  }
  if (e.carregando) return {};
  const notas: Record<string, Nota> = {};
  const empresa = e.empresaNome ?? "escolhida";
  const armazem = e.armazens.find((a) => a.value === e.armazemId);

  if (e.armazemId && !armazem) {
    notas.armazem_id = { tone: "danger", text: `O armazém gravado não é da empresa ${empresa}. Escolha um armazém da empresa ou deixe em branco.` };
  } else if (e.armazens.length === 0) {
    notas.armazem_id = {
      tone: "muted",
      text: `A empresa ${empresa} não tem armazém ativo. Cadastre um armazém para essa empresa antes de vincular armazém, turno e zona.`,
    };
  }

  if (e.turnoId && !e.turnos.some((t) => t.value === e.turnoId)) {
    notas.turno_id = {
      tone: "danger",
      text: armazem ? `O turno gravado não é do armazém ${armazem.label}. Escolha um turno dele.` : `O turno gravado não é de um armazém da empresa ${empresa}. Escolha outro.`,
    };
  } else if (e.armazens.length > 0 && e.turnos.length === 0) {
    notas.turno_id = {
      tone: "muted",
      text: armazem ? `O armazém ${armazem.label} não tem turno ativo. Cadastre o turno em Turnos.` : `Nenhum armazém da empresa ${empresa} tem turno ativo.`,
    };
  }

  if (e.zonaId && !e.zonas.some((z) => z.value === e.zonaId)) {
    notas.zona_atividade_separacao = {
      tone: "danger",
      text: armazem ? `A zona gravada não é do armazém ${armazem.label}. Escolha uma zona dele.` : "Para restringir a separação a uma zona, escolha antes o armazém.",
    };
  } else if (e.armazens.length > 0) {
    notas.zona_atividade_separacao = armazem
      ? e.zonas.length === 0
        ? { tone: "muted", text: `O armazém ${armazem.label} não tem zona de separação. O usuário separa em todas.` }
        : undefined
      : { tone: "muted", text: "Escolha o armazém para restringir a separação a uma zona." };
  }
  return notas;
}

/** Primeiro aviso que impede salvar (o banco recusaria o vínculo). */
export function bloqueioVinculos(notas: Record<string, Nota>): string | null {
  return Object.values(notas).find((n) => n?.tone === "danger")?.text ?? null;
}
