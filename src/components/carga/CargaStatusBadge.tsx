import type { CargaStatus } from "@/lib/cargaService";
import { CARGA_STATUS_LABEL, CARGA_STATUS_TONE } from "@/lib/cargaExibicao";
import { StatusPill } from "@/components/ds";

/** Situação da carga (cor por etapa + texto; não depende só da cor). */
export function CargaStatusBadge({ status, tamanho }: { status: CargaStatus; tamanho?: "padrao" | "coletor" }) {
  return <StatusPill tone={CARGA_STATUS_TONE[status] ?? "neutral"} tamanho={tamanho}>{CARGA_STATUS_LABEL[status] ?? status}</StatusPill>;
}
