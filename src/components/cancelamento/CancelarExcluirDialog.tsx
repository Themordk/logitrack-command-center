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
import { PAINEL_CELULAR, StatusPill } from "@/components/ds";
import { cn } from "@/lib/utils";
import { parseError } from "@/lib/errorMapper";
import { pendenciaConfirmacao, type PreviaCancelarExcluirComum } from "@/lib/cancelarExcluir";

export interface ExecucaoCancelarExcluir<T> {
  mensagem: string;
  /** Números das ocorrências registradas, para o aviso de sucesso. */
  ocorrencias: string[];
  resultado: T;
}

interface Props<T> {
  open: boolean;
  /** id do movimento/onda; null fecha a consulta. */
  alvoId: string | null;
  onClose: () => void;
  onSuccess: (resultado: T) => void;
  /** Ex.: "Cancelar movimento e excluir documento". */
  titulo: string;
  descricao: string;
  /** Ex.: "Movimento", "Onda". */
  rotuloAlvo: string;
  tituloDocumentos: string;
  textoCiencia: string;
  /** Contexto do errorMapper para a prévia e para a execução. */
  contextoErro: string;
  queryKey: readonly unknown[];
  habilitado: boolean;
  carregarPrevia: (alvoId: string) => Promise<PreviaCancelarExcluirComum>;
  executar: (p: { alvoId: string; motivoId: string; observacao: string }) => Promise<ExecucaoCancelarExcluir<T>>;
}

/**
 * Diálogo comum das ações "cancelar e excluir documento". Prévia, bloqueios e regra vêm do
 * banco; o diálogo só exibe e envia motivo e observação.
 */
export function CancelarExcluirDialog<T>({
  open, alvoId, onClose, onSuccess, titulo, descricao, rotuloAlvo, tituloDocumentos, textoCiencia,
  contextoErro, queryKey, habilitado, carregarPrevia, executar,
}: Props<T>) {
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
  }, [open, alvoId]);

  const previaQuery = useQuery({
    queryKey,
    queryFn: () => carregarPrevia(alvoId as string),
    enabled: open && !!alvoId && habilitado,
    staleTime: 0,
    gcTime: 0,
    retry: false,
  });
  const previa = previaQuery.data;
  const motivoSelecionado = previa?.motivos.find((m) => m.id === motivoId);
  const pendencia = pendenciaConfirmacao(previa, motivoId, observacao, ciente);
  const erroPrevia = previaQuery.error ? parseError(previaQuery.error, `${contextoErro}-previa`) : null;

  const confirmar = async () => {
    if (!alvoId || pendencia || travado.current) return;
    travado.current = true;
    setExecutando(true);
    try {
      const r = await executar({ alvoId, motivoId, observacao });
      toast.success(r.mensagem, {
        description: r.ocorrencias.length ? `Ocorrência ${r.ocorrencias.map((o) => `#${o}`).join(", ")} registrada.` : undefined,
      });
      onSuccess(r.resultado);
      onClose();
    } catch (e) {
      const p = parseError(e, contextoErro);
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
      <DialogContent className={cn("flex max-h-[90vh] max-w-xl flex-col", PAINEL_CELULAR)}>
        <DialogHeader className="text-left">
          <DialogTitle className="text-heading-sm">{titulo}</DialogTitle>
          <DialogDescription className="text-body-sm">{descricao}</DialogDescription>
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
                  <span className="text-muted-foreground">{rotuloAlvo} </span>
                  <span className="font-mono text-foreground">#{previa.numero}</span>
                </div>
                <StatusPill tone="neutral">{previa.rotuloStatus}</StatusPill>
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
                    {tituloDocumentos}
                  </p>
                  <ul className="divide-y divide-border max-h-40 overflow-y-auto">
                    {previa.documentos.map((d) => (
                      <li key={d.id} className="flex items-center justify-between gap-3 px-3 py-2 text-body-sm">
                        <span className="font-mono text-foreground">{d.rotulo}</span>
                        <span className="truncate text-muted-foreground" title={d.parceiro ?? undefined}>{d.parceiro ?? "—"}</span>
                      </li>
                    ))}
                  </ul>
                </div>
              )}

              {previa.pode && previa.avisos.length > 0 && (
                <ul className="list-disc pl-5 space-y-1 text-body-sm text-muted-foreground">
                  {previa.avisos.map((a) => <li key={a}>{a}</li>)}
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
                    {textoCiencia}
                  </label>
                </>
              )}
            </>
          )}
        </div>

        <DialogFooter className="gap-2 max-sm:flex-col-reverse">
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
