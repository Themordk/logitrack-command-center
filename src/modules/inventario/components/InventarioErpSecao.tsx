import { useCallback, useMemo, useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { Loader2 } from "lucide-react";
import { useTenant } from "@/contexts/TenantContext";
import { formatDateTime } from "@/utils/dateTime";
import { EmptyState, SectionCard, StatusPill, fmtNumero } from "@/components/ds";
import { Button } from "@/components/ui/button";
import { Label } from "@/components/ui/label";
import { Skeleton } from "@/components/ui/skeleton";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import {
  DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { listarFluxos } from "@/pages/integracao/retornos/retornosService";
import { retornosKeys } from "@/pages/integracao/retornos/retornosKeys";
import { usePermissaoRetorno } from "@/pages/integracao/retornos/useRetornos";
import { useEnviarAoErp } from "@/pages/integracao/retornos/components/useEnviarAoErp";
import { ConfirmarEnvioErpDialog } from "@/pages/integracao/retornos/components/ConfirmarEnvioErpDialog";
import {
  ENVIO_ITEM, EVENTO_INVENTARIO_FINALIZADO, fetchIntegracaoInventario, fmtAjusteErp, fmtQtdErp, filtrarItensErp, inventarioErpKeys,
  observacaoItemErp, podeEnviarInventario, resumoTotaisErp, situacaoIntegracaoInventario, type FiltroItemErp,
} from "../inventarioErp.service";

interface Props {
  inventarioId: string;
  onNavigate: (path: string) => void;
}

const LIMITE_LINHAS = 50;
const th = "text-caption font-medium text-muted-foreground";

/**
 * Bloco "Integração com o ERP" da apuração, só para inventário finalizado de produto, grupo,
 * subgrupo ou rotativo. Mostra o resultado guardado por produto ao finalizar e o envio.
 */
export function InventarioErpSecao({ inventarioId, onNavigate }: Props) {
  const qc = useQueryClient();
  const { tenantId, empresaId } = useTenant();
  const { podeEditar } = usePermissaoRetorno();
  const [filtro, setFiltro] = useState<FiltroItemErp>("");
  const [todas, setTodas] = useState(false);

  const q = useQuery({
    queryKey: inventarioErpKeys.detalhe(inventarioId),
    queryFn: () => fetchIntegracaoInventario(inventarioId),
    staleTime: 0,
    // envio em andamento: acompanha até sair de "Aguardando envio"
    refetchInterval: (query) => (query.state.data?.status === "pendente" ? 10_000 : false),
  });
  const d = q.data;

  const fluxos = useQuery({
    queryKey: retornosKeys.fluxos(tenantId as string, empresaId as string, false),
    queryFn: () => listarFluxos(tenantId as string, empresaId as string, false),
    enabled: podeEditar && !!tenantId && !!empresaId && podeEnviarInventario(d),
  });
  const fluxosAtivos = useMemo(
    () => (fluxos.data ?? []).filter((f) => f.ativo && f.versao_publicada != null && f.evento === EVENTO_INVENTARIO_FINALIZADO),
    [fluxos.data],
  );

  const recarregar = useCallback(() => {
    void qc.invalidateQueries({ queryKey: inventarioErpKeys.detalhe(inventarioId) });
    void qc.invalidateQueries({ queryKey: ["inventarios-list"] });
    void qc.invalidateQueries({ queryKey: ["retorno-execucoes"] });
  }, [qc, inventarioId]);
  const envio = useEnviarAoErp(inventarioId, recarregar);

  if (q.isLoading) return <Skeleton className="h-40 w-full rounded-lg" />;
  if (q.error) {
    return (
      <SectionCard title="Integração com o ERP">
        <p className="text-body-sm text-danger">{(q.error as Error).message} Use Atualizar para tentar de novo.</p>
      </SectionCard>
    );
  }
  if (!d || !d.elegivel || !d.finalizado) return null;

  const situacao = situacaoIntegracaoInventario(d.status) ?? { rotulo: d.status, tom: "neutral" as const };
  const linhas = filtrarItensErp(d.itens, filtro);
  const visiveis = todas ? linhas : linhas.slice(0, LIMITE_LINHAS);
  const mostrarEnviar = podeEditar && podeEnviarInventario(d) && fluxosAtivos.length > 0;

  const botaoEnviar = !mostrarEnviar ? null : fluxosAtivos.length === 1 ? (
    <Button size="sm" disabled={envio.enviando} onClick={() => void envio.enviar(fluxosAtivos[0].id, fluxosAtivos[0].nome)}>
      {envio.enviando && <Loader2 className="h-4 w-4 animate-spin" aria-hidden />}
      {d.totais.enviados > 0 || d.totais.com_erro > 0 ? "Reenviar ao ERP" : "Enviar ao ERP"}
    </Button>
  ) : (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <Button size="sm" disabled={envio.enviando}>
          {envio.enviando && <Loader2 className="h-4 w-4 animate-spin" aria-hidden />}
          Enviar ao ERP
        </Button>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end">
        {fluxosAtivos.map((f) => (
          <DropdownMenuItem key={f.id} onSelect={() => void envio.enviar(f.id, f.nome)}>{f.nome}</DropdownMenuItem>
        ))}
      </DropdownMenuContent>
    </DropdownMenu>
  );

  const descricao = (
    <span className="inline-flex flex-wrap items-center gap-2">
      <StatusPill tone={situacao.tom}>{situacao.rotulo}</StatusPill>
      <span>{resumoTotaisErp(d.totais)}</span>
      {d.atualizado_em && d.status !== "nao_enviado" && <span>· {formatDateTime(d.atualizado_em)}</span>}
    </span>
  );

  return (
    <SectionCard title="Integração com o ERP" description={descricao} actions={botaoEnviar} flush>
      {d.fluxos_ativos === 0 && (
        <div className="border-b border-border px-4 py-3 text-body-sm text-muted-foreground">
          Nenhum fluxo ativo para o evento Inventário · Finalizado. Crie e publique um em Retornos ao ERP para enviar este resultado.
          <Button variant="link" size="sm" className="ml-1 h-auto p-0" onClick={() => onNavigate("/config/integracao/retornos")}>
            Abrir Retornos ao ERP
          </Button>
        </div>
      )}
      {d.status === "erro" && d.mensagem && (
        <div className="border-b border-border px-4 py-3 text-body-sm text-danger">{d.mensagem}</div>
      )}

      {d.itens.length === 0 ? (
        <EmptyState title="Sem resultado por produto"
          description="O resultado por produto é guardado quando o inventário é finalizado. Este inventário foi finalizado antes da integração existir." />
      ) : (
        <>
          <div className="flex flex-wrap items-end gap-3 px-4 py-3">
            <div className="flex flex-col gap-1">
              <Label className="text-body-sm font-medium">Situação do produto</Label>
              <Select value={filtro || "TODOS"} onValueChange={(v) => { setFiltro(v === "TODOS" ? "" : (v as FiltroItemErp)); setTodas(false); }}>
                <SelectTrigger className="h-9 w-56" aria-label="Situação do produto"><SelectValue /></SelectTrigger>
                <SelectContent>
                  <SelectItem value="TODOS">Todos</SelectItem>
                  <SelectItem value="pendente">A enviar</SelectItem>
                  <SelectItem value="erro">Erro no ERP</SelectItem>
                  <SelectItem value="enviado">Enviados</SelectItem>
                  <SelectItem value="nao_enviar">Não vão ao ERP</SelectItem>
                </SelectContent>
              </Select>
            </div>
          </div>
          <div className="overflow-x-auto border-t border-border">
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead className={th}>SKU</TableHead>
                  <TableHead className={th}>Produto</TableHead>
                  <TableHead className={`${th} text-right`}>Saldo antes</TableHead>
                  <TableHead className={`${th} text-right`}>Contado</TableHead>
                  <TableHead className={`${th} text-right`}>Ajuste</TableHead>
                  <TableHead className={th}>Situação</TableHead>
                  <TableHead className={th}>Observação</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {visiveis.length === 0 ? (
                  <TableRow>
                    <TableCell colSpan={7}>
                      <EmptyState title="Nenhum produto nesta situação" description="Escolha outra situação para ver os produtos." />
                    </TableCell>
                  </TableRow>
                ) : visiveis.map((i) => {
                  const st = ENVIO_ITEM[i.envio_status] ?? { rotulo: i.envio_status, tom: "neutral" as const };
                  const obs = observacaoItemErp(i);
                  return (
                    <TableRow key={i.produto_id}>
                      <TableCell className="px-3 py-2 font-mono text-body-sm">{i.sku}</TableCell>
                      <TableCell className="max-w-[280px] truncate px-3 py-2 text-body-sm" title={i.descricao ?? undefined}>{i.descricao ?? "—"}</TableCell>
                      <TableCell className="px-3 py-2 text-right text-body-sm tabular-nums">{fmtQtdErp(i.saldo_antes)}</TableCell>
                      <TableCell className="px-3 py-2 text-right text-body-sm tabular-nums">{fmtQtdErp(i.contado)}</TableCell>
                      <TableCell className="px-3 py-2 text-right text-body-sm tabular-nums">
                        {fmtAjusteErp(i.ajuste)}
                      </TableCell>
                      <TableCell className="px-3 py-2"><StatusPill tone={st.tom}>{st.rotulo}</StatusPill></TableCell>
                      <TableCell className={`max-w-[320px] px-3 py-2 text-body-sm ${i.envio_status === "erro" ? "text-danger" : "text-muted-foreground"}`}>
                        <span className="line-clamp-2" title={obs ?? undefined}>{obs ?? "—"}</span>
                      </TableCell>
                    </TableRow>
                  );
                })}
              </TableBody>
            </Table>
          </div>
          {linhas.length > LIMITE_LINHAS && (
            <div className="flex items-center justify-between border-t border-border px-4 py-3 text-body-sm text-muted-foreground">
              <span className="tabular-nums">
                {todas ? `${fmtNumero(linhas.length)} produtos` : `${fmtNumero(LIMITE_LINHAS)} de ${fmtNumero(linhas.length)} produtos`}
              </span>
              <Button variant="ghost" size="sm" onClick={() => setTodas((t) => !t)}>{todas ? "Mostrar menos" : "Mostrar todos"}</Button>
            </div>
          )}
        </>
      )}

      <ConfirmarEnvioErpDialog confirmacao={envio.confirmacao} enviando={envio.enviando}
        onConfirmar={() => void envio.confirmar()} onCancelar={envio.cancelar} />
    </SectionCard>
  );
}
