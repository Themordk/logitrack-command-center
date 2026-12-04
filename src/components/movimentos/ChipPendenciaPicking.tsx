import { StatusPill } from "@/components/ds";
import type { SituacaoSaldo } from "@/lib/pendenciasPicking.types";

const ROTULO_PENDENCIA_PICKING: Record<Exclude<SituacaoSaldo, "OK">, string> = {
  SEM_PICKING_MAPEADO: "Sem picking",
  SEM_SALDO_ENDERECO: "Sem saldo no endereço",
  SEM_SALDO_PICKING: "Sem saldo no picking",
};

/** Pendência de saldo/picking de um item da onda (impede a separação: tom danger). */
export function ChipPendenciaPicking({ situacao }: { situacao: SituacaoSaldo }) {
  if (situacao === "OK") return null;
  return <StatusPill tone="danger">{ROTULO_PENDENCIA_PICKING[situacao] ?? "Sem saldo no picking"}</StatusPill>;
}
