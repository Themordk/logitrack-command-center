/** Textos e tons dos movimentos do pulmão. Só exibição: as regras moram nas RPCs. */
import type { Tone } from "@/components/ds";
import type { AcaoMov, AcaoOrdem, EtapaOrdemTarefa, StatusOrdem, TamanhoHU, TipoHU, TipoOrdem } from "@/lib/movimentacaoService";

export const ROTA_MOV_MENU = "/coletor/movimentos";
export const ROTA_MOV_PULMAO = "/coletor/movimentos/pulmao";
export const ROTA_MOV_TAREFAS = "/coletor/movimentos/tarefas";
export const ROTA_MOV_WEB = "/atividades/movimentacao";

export const ACAO_MOV: Record<AcaoMov, { titulo: string; descricao: string; destino: string }> = {
  MOVER_HU: { titulo: "Mover HU inteira", descricao: "Leva a HU com tudo dentro para outro pulmão.", destino: "Leia o pulmão de destino" },
  JUNTAR: { titulo: "Juntar com outra HU", descricao: "Passa tudo desta HU para outra HU do mesmo produto.", destino: "Leia a etiqueta da HU que vai receber" },
  TIRAR_PARTE: { titulo: "Tirar parte", descricao: "Leva só uma parte para outro pulmão, numa HU nova ou numa que já está lá.", destino: "Leia o endereço de destino" },
  PALETIZAR: { titulo: "Paletizar saldo solto", descricao: "Cria uma HU no lugar para o saldo que está sem HU.", destino: "" },
  DESCER: { titulo: "Descer para o picking", descricao: "Leva um produto do pulmão para o picking dele.", destino: "Leia o picking de destino" },
  SUBIR: { titulo: "Subir para o pulmão", descricao: "Tira saldo do picking e guarda num pulmão, dentro de uma HU.", destino: "Leia o pulmão de destino" },
};

/** Ordem em que as ações aparecem no coletor (a mais comum primeiro). */
export const ORDEM_ACOES: AcaoMov[] = ["MOVER_HU", "TIRAR_PARTE", "DESCER", "JUNTAR", "PALETIZAR", "SUBIR"];

export const TIPOS_HU: { valor: TipoHU; rotulo: string }[] = [
  { valor: "PALLET", rotulo: "Pallet" }, { valor: "CAIXA", rotulo: "Caixa" }, { valor: "VOLUME", rotulo: "Volume" }, { valor: "OUTRO", rotulo: "Outro" },
];
export const TAMANHOS_HU: TamanhoHU[] = ["P", "M", "G", "GG", "EG"];

/** Motivos rápidos; o texto vai para o histórico da HU. */
export const MOTIVOS_MOV = ["Destino sugerido ocupado", "Destino sugerido com problema", "Mais perto da operação", "Correção", "Pedido do gestor"];

export const ACAO_ORDEM: Record<AcaoOrdem, string> = { MOVER_HU: "Mover HU", JUNTAR: "Juntar HUs" };

export const TIPO_ORDEM: Record<TipoOrdem, string> = {
  CONSOLIDACAO: "Consolidação", REALOCACAO: "Realocação", ESVAZIAR_ENDERECO: "Esvaziar endereço",
};

export const STATUS_ORDEM: Record<StatusOrdem, { rotulo: string; tom: Tone }> = {
  GERADA: { rotulo: "Gerada", tom: "neutral" },
  EM_EXECUCAO: { rotulo: "Em execução", tom: "info" },
  CONCLUIDA: { rotulo: "Concluída", tom: "success" },
  CANCELADA: { rotulo: "Cancelada", tom: "neutral" },
};

export const ETAPA_TAREFA_MOV: Record<EtapaOrdemTarefa, { rotulo: string; tom: Tone }> = {
  AGUARDANDO: { rotulo: "Aguardando", tom: "neutral" },
  EM_MOVIMENTO: { rotulo: "Em movimento", tom: "info" },
  CONCLUIDA: { rotulo: "Concluída", tom: "success" },
  CANCELADA: { rotulo: "Cancelada", tom: "neutral" },
};

export const PRIORIDADE_MOV: Record<string, { rotulo: string; tom: Tone }> = {
  NORMAL: { rotulo: "Normal", tom: "neutral" },
  ALTA: { rotulo: "Alta", tom: "warning" },
  URGENTE: { rotulo: "Urgente", tom: "danger" },
};

export const n = (v: number | null | undefined) => Number(v || 0).toLocaleString("pt-BR");
export const pct = (v: number | null | undefined) => `${Number(v || 0).toLocaleString("pt-BR", { maximumFractionDigits: 0 })}%`;

/** Minutos restantes até um horário ISO (para o "pode desfazer por mais N min"). */
export function minutosAte(iso: string | null | undefined, agora = Date.now()): number {
  if (!iso) return 0;
  return Math.max(0, Math.ceil((new Date(iso).getTime() - agora) / 60_000));
}
