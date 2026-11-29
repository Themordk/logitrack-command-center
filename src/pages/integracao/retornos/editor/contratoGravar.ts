// Nó "Gravar no LogiTrack" com os campos do cadastro. O contrato vem da documentação da API
// (integracao_retorno_importacao_contrato → integracao.api_doc / api_doc_enum), fonte única também do site.
// As regras de vazio/obrigatório espelham o dispatcher (motor.ts: limparVazios, faltasNoCorpo) e o banco
// (_fn_retorno_gravar_faltas); a tela só ajuda a preencher e mostra o que falta.
import type { CampoMapeado } from "../retornos.types";

export interface ValorContrato { valor: string; descricao: string | null }

export interface CampoContrato {
  nome: string;
  caminho: string;
  tipo: string | null;
  formato: "texto" | "numero" | "inteiro" | "booleano" | null;
  descricao: string | null;
  obrigatorio: boolean;
  obrigatorio_importacao: boolean;
  obrigatorio_efetivo: boolean;
  padrao: unknown;
  valores: ValorContrato[];
  lista: boolean;
  campos: CampoContrato[];
}

export interface ContratoImportacao {
  evento: string;
  rota: string;
  endpoint: string;
  tela: string;
  documentado: boolean;
  doc_atualizado_em: string | null;
  versao_desde: string | null;
  campos: CampoContrato[];
}

type Obj = Record<string, unknown>;

/** Modo do nó: "campos" (do cadastro) ou "payload" (corpo pronto de um Montar payload). Mesma regra do dispatcher. */
export const modoGravar = (cfg: Obj): "campos" | "payload" =>
  cfg.modo === "campos" || (cfg.modo === undefined && Array.isArray(cfg.campos)) ? "campos" : "payload";

/** Uma linha de mapeamento vazia para cada campo do contrato (listas com os subcampos). */
export function campoInicial(c: CampoContrato): CampoMapeado {
  if (c.lista) return { campo: c.nome, tipo: "lista", valor: "", campos: c.campos.map(campoInicial) };
  const padrao = c.padrao === null || c.padrao === undefined ? undefined : c.padrao;
  return {
    campo: c.nome,
    tipo: padrao === undefined ? "caminho" : "fixo",
    valor: padrao ?? "",
    ...(c.formato ? { formato: c.formato } : {}),
  };
}

export const camposIniciais = (contrato: CampoContrato[]): CampoMapeado[] => contrato.map(campoInicial);

/**
 * Junta o que já está configurado com o contrato atual: mantém os valores do usuário, acrescenta campos novos da
 * documentação e deixa no fim os que saíram dela (continuam sendo enviados até alguém removê-los).
 */
export function mesclarComContrato(campos: CampoMapeado[] | undefined, contrato: CampoContrato[]): { campos: CampoMapeado[]; foraDoContrato: string[] } {
  const atuais = new Map((campos ?? []).map((c) => [c.campo, c]));
  const out: CampoMapeado[] = contrato.map((c) => {
    const m = atuais.get(c.nome);
    if (!m) return campoInicial(c);
    if (c.lista) {
      const filhos = mesclarComContrato(m.campos, c.campos);
      return { ...m, tipo: "lista", campos: filhos.campos };
    }
    return { ...m, ...(c.formato && !m.formato ? { formato: c.formato } : {}) };
  });
  const nomes = new Set(contrato.map((c) => c.nome));
  const fora = (campos ?? []).filter((c) => !nomes.has(c.campo));
  return { campos: [...out, ...fora], foraDoContrato: fora.map((c) => c.campo) };
}

/** A linha tem valor configurado (mesma regra de _fn_retorno_gravar_faltas). */
export function mapeado(m: CampoMapeado | undefined): boolean {
  if (!m) return false;
  const tipo = m.tipo ?? "caminho";
  if (tipo === "fixo") return m.valor !== null && m.valor !== undefined && String(m.valor) !== "";
  if (tipo === "objeto") return true;
  return String(m.valor ?? "").trim() !== "";
}

/** Obrigatórios sem mapeamento, como o banco valida ao publicar (ex.: "itens[].quantidade"). */
export function faltasMapeamento(campos: CampoMapeado[] | undefined, contrato: CampoContrato[], prefixo = ""): string[] {
  const porNome = new Map((campos ?? []).map((c) => [c.campo, c]));
  const faltas: string[] = [];
  for (const c of contrato) {
    const m = porNome.get(c.nome);
    const ok = mapeado(m);
    if (c.obrigatorio_efetivo && !ok) faltas.push(`${prefixo}${c.nome}`);
    if (c.lista && ok && (m?.tipo ?? "caminho") === "lista") faltas.push(...faltasMapeamento(m?.campos, c.campos, `${prefixo}${c.nome}[].`));
  }
  return faltas;
}

const vazio = (v: unknown) => v === null || v === undefined || (typeof v === "string" && v.trim() === "");

/** Tira do corpo os campos sem valor (a API aplica os padrões dela). Igual ao dispatcher. */
export function limparVazios(v: unknown): unknown {
  if (Array.isArray(v)) return v.map(limparVazios);
  if (v && typeof v === "object") {
    const out: Obj = {};
    for (const [k, x] of Object.entries(v as Obj)) {
      const limpo = limparVazios(x);
      if (vazio(limpo) || (Array.isArray(limpo) && limpo.length === 0)) continue;
      out[k] = limpo;
    }
    return out;
  }
  return v;
}

/** Obrigatórios sem valor no corpo montado com a amostra (ex.: "itens[2].quantidade"). Igual ao dispatcher. */
export function faltasNoCorpo(corpo: unknown, contrato: CampoContrato[], prefixo = ""): string[] {
  const obj = corpo && typeof corpo === "object" && !Array.isArray(corpo) ? (corpo as Obj) : {};
  const faltas: string[] = [];
  for (const c of contrato) {
    const v = obj[c.nome];
    if (c.obrigatorio_efetivo && (vazio(v) || (Array.isArray(v) && v.length === 0))) faltas.push(`${prefixo}${c.nome}`);
    if (c.lista && Array.isArray(v)) v.forEach((item, i) => faltas.push(...faltasNoCorpo(item, c.campos, `${prefixo}${c.nome}[${i + 1}].`)));
  }
  return faltas;
}

// ---------- Preencher pelo nome ----------
const normalizar = (s: string) => s.toLowerCase().normalize("NFD").replace(/[̀-ͯ]/g, "").replace(/[^a-z0-9]/g, "");
const ultimaParte = (caminho: string) => caminho.split(".").filter((p) => !/^\d+$/.test(p)).pop() ?? "";

/** Prefere a saída mais recente de nós anteriores (saidas.*) e caminhos mais curtos. */
function melhor(candidatos: string[]): string | undefined {
  return [...candidatos].sort((a, b) => {
    const sa = a.startsWith("saidas.") ? 0 : 1;
    const sb = b.startsWith("saidas.") ? 0 : 1;
    return sa - sb || a.split(".").length - b.split(".").length || a.localeCompare(b);
  })[0];
}

/**
 * Liga os campos vazios aos caminhos disponíveis (saídas dos nós anteriores e contexto) cujo último nome
 * bate com o nome do campo, sem diferenciar maiúsculas, acentos e "_". Listas: acha o array pelo nome e
 * liga os subcampos relativos ao item. Nunca sobrescreve o que já foi preenchido.
 */
export function preencherPeloNome(campos: CampoMapeado[], contrato: CampoContrato[], caminhos: string[], base: string | null = null): { campos: CampoMapeado[]; ligados: number } {
  let ligados = 0;
  const porNome = new Map(contrato.map((c) => [c.nome, c]));
  const doEscopo = base ? caminhos.filter((c) => c.startsWith(`${base}.0.`)).map((c) => c.slice(base.length + 3)) : caminhos;
  const out = campos.map((m) => {
    const c = porNome.get(m.campo);
    if (!c) return m;
    if (c.lista) {
      let valor = String(m.valor ?? "").trim();
      let novo = m;
      if (!valor) {
        const achado = melhor(doEscopo.filter((p) => normalizar(ultimaParte(p)) === normalizar(c.nome) && caminhos.some((x) => x.startsWith(`${base ? `${base}.0.` : ""}${p}.0.`))));
        if (achado) { valor = achado; novo = { ...m, tipo: "lista", valor }; ligados++; }
      }
      if (!valor) return novo;
      const absoluto = base ? `${base}.0.${valor}` : valor;
      const filhos = preencherPeloNome(novo.campos ?? [], c.campos, caminhos, absoluto);
      ligados += filhos.ligados;
      return { ...novo, campos: filhos.campos };
    }
    if (mapeado(m)) return m;
    const achado = melhor(doEscopo.filter((p) => !p.includes(".0.") && normalizar(ultimaParte(p)) === normalizar(c.nome)));
    if (!achado) return m;
    ligados++;
    return { ...m, tipo: "caminho" as const, valor: achado };
  });
  return { campos: out, ligados };
}

/** Caminho absoluto (do painel) → relativo ao item da lista; fora dela vira $raiz. (mesma regra do Montar payload). */
export function caminhoRelativo(caminho: string, base: string | null): string {
  if (!base) return caminho;
  if (caminho.startsWith(`${base}.0.`)) return caminho.slice(base.length + 3);
  if (caminho.startsWith("$raiz.")) return caminho;
  return `$raiz.${caminho}`;
}

export const totalObrigatorios = (contrato: CampoContrato[]): number =>
  contrato.reduce((n, c) => n + (c.obrigatorio_efetivo ? 1 : 0), 0);
