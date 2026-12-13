import { readFileSync, readdirSync } from "node:fs";
import { resolve } from "node:path";
import { describe, expect, it, vi } from "vitest";
import { renderHook } from "@testing-library/react";

const permitidos = new Set<string>();
vi.mock("@/contexts/PermissionsContext", () => ({
  usePermissions: () => ({ can: (m: string, a: string) => permitidos.has(`${m}:${a}`) }),
}));

import { ACAO, usePodeExecutar } from "@/lib/acoesOperacao";
import { ehAcaoSensivel } from "@/lib/perfisAcesso";
import { menuGrupoDoModulo } from "@/lib/menuRegistry";
import { parseError } from "@/lib/errorMapper";

const pastaMigrations = resolve(__dirname, "../../../supabase/migrations");

/** Última migration que (re)define o seed das ações: é a lista que vale no banco. */
const migration = readdirSync(pastaMigrations)
  .filter((f) => f.endsWith(".sql"))
  .sort()
  .map((f) => readFileSync(resolve(pastaMigrations, f), "utf8"))
  .filter((sql) => sql.includes("CREATE OR REPLACE FUNCTION public.fn_seed_permissoes_acoes_operacao"))
  .at(-1) ?? "";

/** Códigos criados pelo seed: ('<tela>', '<sufixo>', ... */
function codigosDoSeed(): string[] {
  const re = /\('(web\.atividades\.[a-z-]+)',\s*'([a-z-]+)',\s*'/g;
  const out: string[] = [];
  for (const m of migration.matchAll(re)) out.push(`${m[1]}.${m[2]}`);
  return out;
}

describe("permissões por ação da Operação", () => {
  it("o frontend usa exatamente as ações criadas no banco", () => {
    expect(new Set(Object.values(ACAO))).toEqual(new Set(codigosDoSeed()));
  });

  it("toda ação fica no grupo Operação do menu (ocultar o menu oculta a ação)", () => {
    for (const codigo of Object.values(ACAO)) expect(menuGrupoDoModulo(codigo)).toBe("operacao");
  });

  it("pode() olha a permissão EXECUTE da ação", () => {
    permitidos.clear();
    permitidos.add(`${ACAO.ondaLiberar}:EXECUTE`);
    permitidos.add(`${ACAO.ondaCancelar}:READ`);
    const { result } = renderHook(() => usePodeExecutar());
    expect(result.current(ACAO.ondaLiberar)).toBe(true);
    expect(result.current(ACAO.ondaCancelar)).toBe(false);
  });

  it("cancelar e limpar aparecem como ação sensível em Perfis de Acesso", () => {
    expect(ehAcaoSensivel({ codigo: ACAO.ondaCancelar }, "EXECUTE")).toBe(true);
    expect(ehAcaoSensivel({ codigo: ACAO.ondaLimparConferenciaItem }, "EXECUTE")).toBe(true);
    expect(ehAcaoSensivel({ codigo: ACAO.movCancelar }, "EXECUTE")).toBe(true);
    expect(ehAcaoSensivel({ codigo: ACAO.movCancelarExcluirDocumento }, "EXECUTE")).toBe(true);
    expect(ehAcaoSensivel({ codigo: ACAO.ondaLiberar }, "EXECUTE")).toBe(false);
    // liberar armazenagem: sensível só no coletor (o operador libera sem o supervisor); a da web segue como era
    expect(ehAcaoSensivel({ codigo: "coletor.recebimento.liberar-armazenagem" }, "EXECUTE")).toBe(true);
    expect(ehAcaoSensivel({ codigo: ACAO.movLiberarArmazenagem }, "EXECUTE")).toBe(false);
  });

  it("recusa do banco vira mensagem de permissão, também quando a RPC devolve ERRO_INTERNO", () => {
    const interno = JSON.stringify({ codigo: "ACAO_SEM_PERMISSAO", mensagem: "Seu perfil não tem permissão para gerar abastecimento." });
    const direto = parseError({ message: interno });
    expect(direto.errorCode).toBe("ACAO_SEM_PERMISSAO");
    expect(direto.title).toBe("Seu perfil não tem permissão para esta ação.");
    expect(direto.details).toContain("gerar abastecimento");

    const embrulhado = parseError({ sucesso: false, codigo: "ERRO_INTERNO", mensagem: interno });
    expect(embrulhado.errorCode).toBe("ACAO_SEM_PERMISSAO");
    expect(embrulhado.details).toContain("gerar abastecimento");
  });
});
