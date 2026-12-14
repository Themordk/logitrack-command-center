import type { Catalogo, EntidadeRetorno, TipoNo } from "../retornos.types";
import type { FluxoNode } from "./definicaoRf";

const PREFIXO: Record<TipoNo, string> = {
  "gatilho.evento": "gatilho",
  "gatilho.manual": "gatilho",
  "logica.condicao": "cond",
  "logica.aguardar": "aguardar",
  "logica.dividir_itens": "dividir",
  "dados.payload": "payload",
  "acao.http": "http",
  "acao.webhook": "webhook",
  "acao.provedor": "erp",
  "acao.atualizar_documento": "atualizar",
  "acao.notificar": "notificar",
  "logica.confirmar_usuario": "confirmar",
  "acao.gravar_logitrack": "gravar",
};

/** Nós que só fazem sentido no botão Importar do ERP (backend: NO_SO_IMPORTACAO). */
export const NOS_SO_IMPORTACAO: readonly TipoNo[] = ["logica.confirmar_usuario", "acao.gravar_logitrack"];
/** Nós que o fluxo de importação não aceita: o usuário está esperando na tela (IMPORTACAO_SEM_AGUARDAR). */
export const NOS_FORA_DA_IMPORTACAO: readonly TipoNo[] = ["logica.aguardar"];

export const ehEventoImportacao = (evento: string | null | undefined) => !!evento && evento.startsWith("importar.");

export const ehGatilho = (tipo: string) => tipo.startsWith("gatilho.");

function hex4() {
  return Math.floor(Math.random() * 0x10000).toString(16).padStart(4, "0");
}

export function gerarId(tipo: TipoNo, existentes: FluxoNode[]): string {
  const ids = new Set(existentes.map((n) => n.id));
  let id = "";
  do { id = `${PREFIXO[tipo] ?? "no"}_${hex4()}`; } while (ids.has(id));
  return id;
}

export function nomeUnico(base: string, existentes: FluxoNode[]): string {
  const nomes = new Set(existentes.map((n) => n.data.nome));
  if (!nomes.has(base)) return base;
  let i = 2;
  while (nomes.has(`${base} ${i}`)) i++;
  return `${base} ${i}`;
}

export function entidadeDoGatilho(nodes: FluxoNode[], catalogo?: Catalogo): EntidadeRetorno | null {
  const g = nodes.find((n) => ehGatilho(n.data.tipo));
  if (!g) return null;
  if (g.data.tipo === "gatilho.manual") return (g.data.config.entidade as EntidadeRetorno) ?? null;
  const ev = g.data.config.evento;
  return catalogo?.eventos.find((e) => e.codigo === ev)?.entidade ?? null;
}

/** O fluxo é de um botão Importar do ERP (gatilho com evento importar.*). */
export function fluxoDeImportacao(nodes: FluxoNode[]): boolean {
  const g = nodes.find((n) => n.data.tipo === "gatilho.evento");
  return ehEventoImportacao(g?.data.config.evento as string | null | undefined);
}

/**
 * Motivo para um nó não poder entrar neste fluxo (null = pode). Espelha a validação do backend
 * (NO_SO_IMPORTACAO, IMPORTACAO_SEM_AGUARDAR, IMPORTACAO_GRAVAR_UNICO, IMPORTACAO_CONFIRMAR_UNICO).
 * `presentes` = tipos de nó já no fluxo.
 */
export function motivoNoIndisponivel(tipo: TipoNo, importacao: boolean, presentes: readonly TipoNo[]): string | null {
  if (!importacao && NOS_SO_IMPORTACAO.includes(tipo)) return "Só em fluxos do botão Importar do ERP.";
  if (importacao && NOS_FORA_DA_IMPORTACAO.includes(tipo)) return "O botão Importar do ERP não espera: o usuário está na tela.";
  if (importacao && NOS_SO_IMPORTACAO.includes(tipo) && presentes.includes(tipo)) return "Este fluxo já tem este nó.";
  return null;
}

export function configInicial(tipo: TipoNo, nodes: FluxoNode[], catalogo?: Catalogo): Record<string, unknown> {
  switch (tipo) {
    case "logica.condicao": return { regras: [], combinador: "e" };
    case "logica.aguardar": return { minutos: 5 };
    case "dados.payload": return { modo: "mapeamento", campos: [] };
    case "acao.http": return { metodo: "POST", caminho: "" };
    case "acao.webhook": return {};
    case "acao.provedor": {
      const ent = entidadeDoGatilho(nodes, catalogo);
      const ops = catalogo?.operacoes_provedor ?? [];
      const op = ops.find((o) => o.entidade === ent) ?? ops[0];
      return { provedor: "omie", operacao: op?.operacao ?? "", parametros: { ...(op?.parametros ?? {}) } };
    }
    case "acao.atualizar_documento":
      // A trava de limpeza e corte só existe na saída; em fluxo de entrada o nó nasce sem trava.
      return { resultado_integracao: "integrado", status_integracao: "retornado", marcar_exportado: false,
        travar_ajustes: entidadeDoGatilho(nodes, catalogo) === "documento_entrada" ? "nao" : "automatico" };
    case "acao.notificar":
      return { titulo: "Falha no retorno ao ERP", mensagem: "Documento {{documento.numero}}: {{erro.mensagem}}", cor: "red" };
    case "logica.confirmar_usuario":
      return { titulo: "Confirmar importação", mensagem: "Confira os dados antes de gravar no LogiTrack.", expira_minutos: 15 };
    // Os campos do cadastro entram quando o formulário abre e lê a documentação da API.
    case "acao.gravar_logitrack": return { modo: "campos", campos: [] };
    case "gatilho.evento": return { evento: null, modo: "imediato", filtros: [] };
    case "gatilho.manual": return { entidade: "documento_saida", filtros: [] };
    default: return {};
  }
}

export function criarNo(tipo: TipoNo, posicao: { x: number; y: number }, nodes: FluxoNode[], catalogo?: Catalogo): FluxoNode {
  const base = catalogo?.nos.find((n) => n.tipo === tipo)?.nome ?? tipo;
  return {
    id: gerarId(tipo, nodes),
    type: "fluxo",
    position: posicao,
    selected: true,
    data: { tipo, nome: nomeUnico(base, nodes), config: configInicial(tipo, nodes, catalogo), extra: {} },
  };
}

export const alinhar = (v: number) => Math.round(v / 20) * 20;

/** Procura espaço livre começando em (x,y), descendo 160 px. */
export function posicaoLivre(x: number, y: number, nodes: FluxoNode[]): { x: number; y: number } {
  let yy = y;
  const ocupado = (py: number) => nodes.some((n) => Math.abs(n.position.x - x) < 160 && Math.abs(n.position.y - py) < 120);
  let guarda = 0;
  while (ocupado(yy) && guarda++ < 50) yy += 160;
  return { x: alinhar(x), y: alinhar(yy) };
}

export function normalizarBusca(s: string) {
  return s.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase();
}

export function filtrarNos(catalogo: Catalogo | undefined, busca: string, semGatilhos: boolean) {
  const q = normalizarBusca(busca.trim());
  return (catalogo?.nos ?? []).filter((n) =>
    (!semGatilhos || !ehGatilho(n.tipo)) &&
    (!q || normalizarBusca(`${n.nome} ${n.descricao ?? ""}`).includes(q)),
  );
}

