import { useEffect, useRef, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { Loader2 } from "lucide-react";
import { toast } from "sonner";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { Checkbox } from "@/components/ui/checkbox";
import { Skeleton } from "@/components/ui/skeleton";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { StatusPill } from "@/components/ds";
import { useTenant } from "@/contexts/TenantContext";
import { parseError } from "@/lib/errorMapper";
import {
  cancelarExcluirKeys,
  cancelarMovimentoExcluirDocumento,
  fetchPreviaCancelarExcluir,
  pendenciaConfirmacao,
  rotuloStatusMovimento,
  type ResultadoCancelarExcluir,
} from "@/lib/movimentoEntradaCancelarExcluirService";

interface Props {
  open: boolean;
  movimentoId: string | null;
  onClose: () => void;
  onSuccess: (resultado: ResultadoCancelarExcluir) => void;
}

const fmt = (v: number | string | null | undefined) => (v == null ? "—" : Number(v).toLocaleString("pt-BR"));

/**
 * Cancela o movimento de entrada e exclui (status 99) as NFs dele numa transação só.
 * Prévia e bloqueios vêm do banco (rpc_movimento_entrada_cancelar_excluir_previa);
 * a tela só envia motivo e observação.
 */
export function CancelarExcluirDocumentoDialog({ open, movimentoId, onClose, onSuccess }: Props) {
  const { tenantId } = useTenant();
  const [motivoId, setMotivoId] = useState("");
  const [observacao, setObservacao] = useState("");
  const [ciente, setCiente] = useState(false);
  const [executando, setExecutando] = useState(false);
  const travado = useRef(false);

  useEffect(() => {
    if (!open) return;
    setMotivoId("");
    setObservacao("");
    setCiente(false);
    travado.current = false;
  }, [open, movimentoId]);

  const previaQuery = useQuery({
    queryKey: cancelarExcluirKeys.previa(tenantId, movimentoId),
    queryFn: () => fetchPreviaCancelarExcluir(movimentoId as string),
    enabled: open && !!movimentoId && !!tenantId,
    staleTime: 0,
    gcTime: 0,
    retry: false,
  });
  const previa = previaQuery.data;
  const motivoSelecionado = previa?.motivos.find((m) => m.id === motivoId);
  const pendencia = pendenciaConfirmacao(previa, motivoId, observacao, ciente);
  const erroPrevia = previaQuery.error ? parseError(previaQuery.error, "cancelar-excluir-previa") : null;

  const confirmar = async () => {
    if (!movimentoId || pendencia || travado.current) return;
    travado.current = true;
    setExecutando(true);
    try {
      const r = await cancelarMovimentoExcluirDocumento({ movimentoId, motivoId, observacao });
      const ocorrencias = r.dados.documentos.map((d) => d.numero_ocorrencia).filter(Boolean);
      toast.success(r.mensagem, {
        description: ocorrencias.length ? `Ocorrência ${ocorrencias.map((o) => `#${o}`).join(", ")} registrada.` : undefined,
      });
      onSuccess(r);
      onClose();
    } catch (e) {
      const p = parseError(e, "cancelar-excluir-documento");
      toast.error(p.title, { description: p.details ?? p.instruction });
      // O banco recusou com a situação de agora: mostra a análise atualizada.
      void previaQuery.refetch();
    } finally {
      setExecutando(false);
      travado.current = false;
    }
  };

  return (
    <Dialog open={open} onOpenChange={(v) => { if (!v && !executando) onClose(); }}>
      <DialogContent className="max-w-xl max-h-[90vh] flex flex-col">
        <DialogHeader>
          <DialogTitle className="text-heading-sm">Cancelar movimento e excluir documento</DialogTitle>
          <DialogDescription className="text-body-sm">
            O movimento é cancelado e as NFs dele ficam como Excluída. As NFs podem ser importadas do ERP de novo.
          </DialogDescription>
        </DialogHeader>

        <div className="flex-1 min-h-0 overflow-y-auto space-y-4 pr-1">
          {previaQuery.isLoading && (
            <div className="space-y-3" aria-busy="true">
              <Skeleton className="h-10 w-full" />
              <Skeleton className="h-16 w-full" />
              <Skeleton className="h-9 w-full" />
            </div>
          )}

          {erroPrevia && (
            <div role="alert" className="rounded-md border border-danger/25 bg-danger/10 p-3 text-body-sm text-danger">
              <p className="font-medium">{erroPrevia.title}</p>
              {(erroPrevia.details || erroPrevia.instruction) && <p>{erroPrevia.details ?? erroPrevia.instruction}</p>}
            </div>
          )}

          {previa && (
            <>
              <div className="flex items-center justify-between gap-3">
                <div className="text-body-sm">
                  <span className="text-muted-foreground">Movimento </span>
                  <span className="font-mono text-foreground">#{previa.numero_movimento}</span>
                </div>
                <StatusPill tone="neutral">{rotuloStatusMovimento(previa.status)}</StatusPill>
              </div>

              {previa.bloqueios.length > 0 && (
                <div role="alert" className="rounded-md border border-danger/25 bg-danger/10 p-3 text-body-sm text-danger space-y-1">
                  <p className="font-medium">Não é possível cancelar e excluir</p>
                  {previa.bloqueios.map((b, i) => <p key={`${b.codigo}-${i}`}>{b.mensagem}</p>)}
                </div>
              )}

              {previa.documentos.length > 0 && (
                <div className="rounded-md border border-border">
                  <p className="px-3 py-2 border-b border-border text-caption font-medium text-muted-foreground">
                    Documentos que serão excluídos
                  </p>
                  <ul className="divide-y divide-border max-h-40 overflow-y-auto">
                    {previa.documentos.map((d) => (
                      <li key={d.id} className="flex items-center justify-between gap-3 px-3 py-2 text-body-sm">
                        <span className="font-mono text-foreground">NF {d.numero_nota}</span>
                        <span className="truncate text-muted-foreground" title={d.parceiro ?? undefined}>{d.parceiro ?? "—"}</span>
                      </li>
                    ))}
                  </ul>
                </div>
              )}

              {previa.pode && (
                <ul className="list-disc pl-5 space-y-1 text-body-sm text-muted-foreground">
                  <li>{fmt(previa.resumo.tarefas_a_cancelar)} tarefa(s) em aberto serão canceladas. Tarefas concluídas ficam no histórico.</li>
                  {previa.resumo.itens_conferidos > 0 && (
                    <li>
                      {fmt(previa.resumo.itens_conferidos)} item(ns) já conferidos ({fmt(previa.resumo.qtd_conferida)} un.). A mercadoria segue na doca e não entra no estoque.
                    </li>
                  )}
                  {previa.resumo.hus_a_descartar > 0 && <li>{fmt(previa.resumo.hus_a_descartar)} HU(s) do movimento serão descartadas.</li>}
                  {previa.resumo.documentos_integrados > 0 && (
                    <li>{fmt(previa.resumo.documentos_integrados)} NF(s) já tiveram etapas enviadas ao ERP. Confira o ERP depois da exclusão.</li>
                  )}
                </ul>
              )}

              {previa.pode && (
                <>
                  <div className="space-y-1.5">
                    <Label htmlFor="cancelar-excluir-motivo" className="text-body-sm font-medium">Motivo</Label>
                    <Select value={motivoId} onValueChange={setMotivoId} disabled={executando}>
                      <SelectTrigger id="cancelar-excluir-motivo" className="h-9">
                        <SelectValue placeholder="Selecione o motivo" />
                      </SelectTrigger>
                      <SelectContent>
                        {previa.motivos.map((m) => <SelectItem key={m.id} value={m.id}>{m.descricao}</SelectItem>)}
                      </SelectContent>
                    </Select>
                    {previa.motivos.length === 0 && (
                      <p className="text-caption text-danger">
                        Nenhum motivo de exclusão ativo. Cadastre em Configurações › Motivos de ocorrência (etapa Exclusão).
                      </p>
                    )}
                  </div>

                  <div className="space-y-1.5">
                    <Label htmlFor="cancelar-excluir-obs" className="text-body-sm font-medium">
                      Observação{motivoSelecionado?.exige_observacao ? "" : " (opcional)"}
                    </Label>
                    <Textarea
                      id="cancelar-excluir-obs"
                      value={observacao}
                      onChange={(e) => setObservacao(e.target.value)}
                      rows={2}
                      disabled={executando}
                    />
                    {motivoSelecionado?.exige_observacao && (
                      <p className="text-caption text-muted-foreground">Este motivo exige observação.</p>
                    )}
                  </div>

                  <label className="flex items-start gap-2 text-body-sm text-foreground cursor-pointer">
                    <Checkbox checked={ciente} onCheckedChange={(v) => setCiente(v === true)} className="mt-0.5" disabled={executando} />
                    Entendo que o movimento e as NFs não podem ser reativados. Para receber de novo, importe a NF e gere outro movimento.
                  </label>
                </>
              )}
            </>
          )}
        </div>

        <DialogFooter className="gap-2">
          <Button variant="outline" onClick={onClose} disabled={executando}>Voltar</Button>
          {previa?.pode && (
            <Button variant="destructive" onClick={confirmar} disabled={!!pendencia || executando} title={pendencia ?? undefined}>
              {executando && <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />}
              Cancelar e excluir
            </Button>
          )}
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
