import { rotuloResultadoIntegracao, valorTravaAjustes } from "@/lib/integracaoStatus";
import type { Catalogo, Destino, Regra, TipoNo } from "../retornos.types";

function valorTexto(v: Regra["valor"]): string {
  if (v === undefined || v === null) return "";
  if (Array.isArray(v)) return v.join(", ");
  return String(v);
}

export function nomeTipo(tipo: TipoNo, catalogo?: Catalogo): string {
  return catalogo?.nos.find((n) => n.tipo === tipo)?.nome ?? tipo;
}

export function resumoNo(
  tipo: TipoNo, config: Record<string, unknown>, catalogo?: Catalogo, destinos?: Destino[],
): string {
  const c = config ?? {};
  const destino = (id: unknown) => destinos?.find((d) => d.id === id)?.nome;
  switch (tipo) {
    case "gatilho.evento": {
      const ev = catalogo?.eventos.find((e) => e.codigo === c.evento)?.nome ?? (c.evento ? String(c.evento) : "Escolha o evento");
      return c.modo === "agrupado" ? `${ev} · Agrupado` : ev;
    }
    case "gatilho.manual":
      return c.entidade === "documento_entrada" ? "Manual · Entrada" : "Manual · Saída";
    case "logica.condicao": {
      const regras = Array.isArray(c.regras) ? (c.regras as Regra[]) : [];
      if (!regras.length) return "Configure as regras";
      const r = regras[0];
      const op = catalogo?.operadores.find((o) => o.codigo === r.operador)?.nome ?? r.operador;
      const base = `${r.campo} ${op} ${valorTexto(r.valor)}`.trim();
      return regras.length > 1 ? `${base} +${regras.length - 1}` : base;
    }
    case "logica.aguardar":
      return `${Number(c.minutos ?? 0)} min`;
    case "logica.dividir_itens":
      return "Por item";
    case "dados.payload":
      if (c.modo === "mapeamento") return `Mapeamento · ${Array.isArray(c.campos) ? c.campos.length : 0} campos`;
      return "JSONata";
    case "acao.http": {
      const d = destino(c.destino_id);
      return d ? `${String(c.metodo ?? "POST")} · ${d}` : "Escolha o destino";
    }
    case "acao.webhook":
      return destino(c.destino_id) ?? "Escolha o destino";
    case "acao.provedor":
      return catalogo?.operacoes_provedor.find((o) => o.operacao === c.operacao)?.nome ?? String(c.operacao ?? "Escolha a operação");
    case "acao.atualizar_documento":
      return `${rotuloResultadoIntegracao(c.resultado_integracao)} · marcador ${String(c.status_integracao || "—")}${valorTravaAjustes(c.travar_ajustes) === "nao" ? "" : " · trava ajustes"}`;
    case "acao.notificar":
      return String(c.titulo ?? "Sem título");
    case "logica.confirmar_usuario":
      return `${String(c.titulo || "Confirmar importação")} · expira em ${Number(c.expira_minutos) || 15} min`;
    case "acao.gravar_logitrack": {
      if (c.modo === "payload" || (c.modo === undefined && !Array.isArray(c.campos))) {
        return c.corpo_de ? `Corpo de ${String(c.corpo_de)}` : "Corpo do último payload";
      }
      const campos = Array.isArray(c.campos) ? (c.campos as { valor?: unknown; tipo?: string }[]) : [];
      const preenchidos = campos.filter((m) => m.tipo === "objeto" || String(m.valor ?? "").trim() !== "").length;
      return campos.length ? `Campos do cadastro · ${preenchidos} de ${campos.length} preenchidos` : "Campos do cadastro";
    }
    default:
      return "";
  }
}
