import { Loader2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { PAINEL_CELULAR } from "@/components/ds";
import { CAMPO_FORM } from "@/components/documentos/documentoFormato";
import { cn } from "@/lib/utils";
import { PRIORIDADES_ONDA, ROTULO_PRIORIDADE } from "@/lib/ondaCarregamentoExibicao";

/**
 * Confirmação de uma ação da onda (retirar, cancelar, limpar separação/conferência
 * total ou do item). Mostra o erro do banco dentro do diálogo, nunca JSON.
 */
export function ConfirmarAcaoOndaDialog({ aberto, titulo, descricao, rotulo, destrutiva, carregando, erro, onConfirmar, onFechar }: {
  aberto: boolean;
  titulo: string;
  descricao: string;
  /** Verbo + objeto: "Cancelar onda", "Limpar separação". */
  rotulo: string;
  destrutiva?: boolean;
  carregando: boolean;
  erro?: { titulo: string; instrucao?: string } | null;
  onConfirmar: () => void;
  onFechar: () => void;
}) {
  return (
    <Dialog open={aberto} onOpenChange={(v) => { if (!v && !carregando) onFechar(); }}>
      <DialogContent className={cn("max-w-md", PAINEL_CELULAR)}>
        <DialogHeader className="text-left">
          <DialogTitle className="text-heading-sm">{titulo}</DialogTitle>
          <DialogDescription className="text-body-sm">{descricao}</DialogDescription>
        </DialogHeader>
        {erro && (
          <div role="alert" className="rounded-md border border-danger/25 bg-danger/10 p-3">
            <p className="text-body-sm font-medium text-danger">{erro.titulo}</p>
            {erro.instrucao && <p className="mt-1 text-caption text-muted-foreground">{erro.instrucao}</p>}
          </div>
        )}
        <DialogFooter className="gap-2 max-sm:flex-col-reverse">
          <Button variant="outline" onClick={onFechar} disabled={carregando}>Voltar</Button>
          <Button variant={destrutiva ? "destructive" : "default"} onClick={onConfirmar} disabled={carregando}>
            {carregando && <Loader2 className="animate-spin" aria-hidden="true" />}
            {rotulo}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

/** Prioridade da onda (rpc_onda_definir_prioridade). */
export function PrioridadeOndaDialog({ aberto, valor, onValor, salvando, onSalvar, onFechar }: {
  aberto: boolean;
  valor: string;
  onValor: (v: string) => void;
  salvando: boolean;
  onSalvar: () => void;
  onFechar: () => void;
}) {
  return (
    <Dialog open={aberto} onOpenChange={(v) => { if (!v && !salvando) onFechar(); }}>
      <DialogContent className={cn("max-w-sm", PAINEL_CELULAR)}>
        <DialogHeader className="text-left">
          <DialogTitle className="text-heading-sm">Prioridade da onda</DialogTitle>
          <DialogDescription className="text-body-sm">Ondas mais prioritárias aparecem primeiro no coletor.</DialogDescription>
        </DialogHeader>
        <div role="radiogroup" aria-label="Prioridade" className="grid gap-2">
          {PRIORIDADES_ONDA.map((p) => (
            <Button
              key={p}
              type="button"
              role="radio"
              aria-checked={valor === p}
              variant="outline"
              onClick={() => onValor(p)}
              className={cn("h-11 justify-start", valor === p && "border-primary bg-primary/10 text-foreground")}
            >
              {ROTULO_PRIORIDADE[p]}
            </Button>
          ))}
        </div>
        <DialogFooter className="gap-2 max-sm:flex-col-reverse">
          <Button variant="outline" onClick={onFechar} disabled={salvando}>Cancelar</Button>
          <Button onClick={onSalvar} disabled={salvando || !valor}>
            {salvando && <Loader2 className="animate-spin" aria-hidden="true" />}
            Salvar prioridade
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

/** Corte de um item na liberação (cortar_item_onda_web; motivo da etapa Separação). */
export function CorteItemDialog({ item, motivos, motivoId, onMotivo, observacao, onObservacao, exigeObservacao, salvando, onConfirmar, onFechar }: {
  item: { sku?: string; qtd_esperada?: number } | null;
  motivos: { id: string; descricao: string }[];
  motivoId: string;
  onMotivo: (v: string) => void;
  observacao: string;
  onObservacao: (v: string) => void;
  exigeObservacao: boolean;
  salvando: boolean;
  onConfirmar: () => void;
  onFechar: () => void;
}) {
  return (
    <Dialog open={!!item} onOpenChange={(v) => { if (!v && !salvando) onFechar(); }}>
      <DialogContent className={cn("max-w-md", PAINEL_CELULAR)}>
        <DialogHeader className="text-left">
          <DialogTitle className="text-heading-sm">Cortar item</DialogTitle>
          <DialogDescription className="text-body-sm">
            SKU <span className="font-mono">{item?.sku}</span>
            {item?.qtd_esperada != null && <> · {Number(item.qtd_esperada).toLocaleString("pt-BR")} un esperadas</>}
          </DialogDescription>
        </DialogHeader>
        <div className="space-y-1">
          <label htmlFor="corte-motivo" className="text-body-sm font-medium text-foreground">Motivo da ocorrência</label>
          <select id="corte-motivo" value={motivoId} onChange={(e) => onMotivo(e.target.value)} className={CAMPO_FORM}>
            <option value="">Selecione o motivo</option>
            {motivos.map((m) => <option key={m.id} value={m.id}>{m.descricao}</option>)}
          </select>
          {motivos.length === 0 && (
            <p className="text-caption text-muted-foreground">Nenhum motivo de corte ativo na etapa Separação. Cadastre em Motivos de ocorrência.</p>
          )}
        </div>
        {exigeObservacao && (
          <div className="space-y-1">
            <label htmlFor="corte-observacao" className="text-body-sm font-medium text-foreground">Observação</label>
            <textarea id="corte-observacao" value={observacao} onChange={(e) => onObservacao(e.target.value)} rows={2}
              placeholder="Descreva o que aconteceu"
              className="w-full resize-none rounded-md border border-input bg-background px-3 py-2 text-body text-foreground outline-none focus-visible:ring-2 focus-visible:ring-ring" />
            <p className="text-caption text-muted-foreground">Este motivo exige observação.</p>
          </div>
        )}
        <DialogFooter className="gap-2 max-sm:flex-col-reverse">
          <Button variant="outline" onClick={onFechar} disabled={salvando}>Cancelar</Button>
          <Button variant="destructive" onClick={onConfirmar} disabled={salvando || !motivoId || (exigeObservacao && !observacao.trim())}>
            {salvando && <Loader2 className="animate-spin" aria-hidden="true" />}
            Cortar item
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
