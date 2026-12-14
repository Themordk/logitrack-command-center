/**
 * Peças de HU da conferência de entrada no coletor (plano de 09/12/2026, telas 05 a 08 do design):
 * o bloco "Os itens vão para", a faixa curta da HU em uso e os painéis Usar HU existente e Criar HU nova.
 * Só exibem e chamam; quem decide se a HU aceita itens é o banco (módulo recebimento/huConferencia).
 */
import { useEffect, useState } from "react";
import { Check, Package, Plus, RefreshCw, ScanLine, X } from "lucide-react";
import { Button } from "@/components/ui/button";
import { StatusPill } from "@/components/ds";
import { ScanField } from "@/components/coletor/ScanField";
import { ActionButton } from "@/components/coletor/ActionButton";
import { cn } from "@/lib/utils";
import {
  ROTULO_TIPO_HU, TAMANHOS_HU, TIPOS_HU, descreverHU, rotuloHU, rotuloStatusHU, textoConteudoHU,
  type HuEmUso, type ResultadoBuscaHU, type TamanhoHU, type TipoHU,
} from "@/modules/recebimento/huConferencia";

// Sem efeito de hover: no toque ele fica "preso" depois do toque (coletor não tem hover)
const BOTAO = "h-12 w-full justify-center gap-2 text-body font-medium hover:bg-background hover:text-foreground";

/* ───────────── Bloco "Os itens vão para" ───────────── */

interface DestinoProps {
  hu: HuEmUso | null;
  conteudo: { produtos: number; unidades: number };
  onUsar: () => void;
  onCriar: () => void;
  onTrocar: () => void;
  onSoltar: () => void;
  onFechar: () => void;
}

export function DestinoItensHU({ hu, conteudo, onUsar, onCriar, onTrocar, onSoltar, onFechar }: DestinoProps) {
  if (!hu) {
    return (
      <section aria-label="Destino dos itens" className="flex flex-col gap-3 rounded-lg border border-border bg-card p-4">
        <div className="flex items-center gap-3">
          <Package className="h-6 w-6 shrink-0 text-muted-foreground" aria-hidden />
          <div className="flex flex-col">
            <span className="text-body text-muted-foreground">Os itens vão para</span>
            <span className="text-heading-sm text-foreground">Sem HU (soltos)</span>
          </div>
        </div>
        <p className="text-body text-muted-foreground">
          Para colocar numa HU, leia a etiqueta dela no campo abaixo ou escolha uma opção.
        </p>
        <div className="flex flex-col gap-2">
          <Button variant="outline" className={BOTAO} onClick={onUsar}>
            <ScanLine className="h-5 w-5" aria-hidden /> Usar HU existente
          </Button>
          <Button variant="outline" className={BOTAO} onClick={onCriar}>
            <Plus className="h-5 w-5" aria-hidden /> Criar HU nova
          </Button>
        </div>
      </section>
    );
  }
  return (
    <section aria-label="Destino dos itens" className="flex flex-col gap-3 rounded-lg border border-info/40 bg-info/10 p-4">
      <div className="flex items-center gap-3">
        <Package className="h-6 w-6 shrink-0 text-info" aria-hidden />
        <div className="flex min-w-0 flex-1 flex-col">
          <span className="text-body text-muted-foreground">Os itens vão para a HU</span>
          <span className="break-all font-mono text-heading text-foreground">{hu.codigo}</span>
        </div>
        <StatusPill tone="info">Em uso</StatusPill>
      </div>
      <p className="text-body text-foreground tabular-nums">
        {[descreverHU(hu), textoConteudoHU(conteudo)].filter(Boolean).join(" · ")}
      </p>
      <div className="grid grid-cols-2 gap-2">
        <Button variant="outline" className={BOTAO} onClick={onTrocar}>
          <RefreshCw className="h-5 w-5" aria-hidden /> Trocar HU
        </Button>
        <Button variant="outline" className={BOTAO} onClick={onFechar} disabled={conteudo.produtos === 0}>
          <Check className="h-5 w-5" aria-hidden /> Fechar HU
        </Button>
        <Button variant="outline" className={cn(BOTAO, "col-span-2")} onClick={onSoltar}>
          <X className="h-5 w-5" aria-hidden /> Conferir sem HU
        </Button>
      </div>
    </section>
  );
}

/** Faixa curta da HU em uso, no topo da tela da quantidade. */
export function FaixaHUEmUso({ hu, onTrocar }: { hu: HuEmUso; onTrocar: () => void }) {
  return (
    <div className="flex items-center gap-2 rounded-lg border border-info/40 bg-info/10 py-1 pl-3 pr-1">
      <Package className="h-5 w-5 shrink-0 text-info" aria-hidden />
      <span className="min-w-0 flex-1 truncate text-body text-foreground">
        <span className="font-mono font-medium">{rotuloHU(hu.codigo)}</span>
        {hu.tipo && <span className="text-muted-foreground"> · {ROTULO_TIPO_HU[hu.tipo] ?? hu.tipo}</span>}
      </span>
      <Button variant="ghost" className="h-12 px-3 text-body text-primary hover:bg-transparent hover:text-primary" onClick={onTrocar}>Trocar</Button>
    </div>
  );
}

/* ───────────── Painel preso à base ───────────── */

function Painel({ titulo, children, onFechar, ocupado }: {
  titulo: string; children: React.ReactNode; onFechar: () => void; ocupado?: boolean;
}) {
  return (
    <div className="fixed inset-0 z-50 flex flex-col justify-end" role="dialog" aria-modal="true" aria-label={titulo}>
      <div className="absolute inset-0 bg-background/80" onClick={() => !ocupado && onFechar()} />
      <div className="relative flex max-h-[92vh] w-full flex-col gap-4 overflow-y-auto rounded-t-lg border-t border-border bg-card p-4 shadow-overlay">
        <div className="flex items-center justify-between gap-3">
          <h2 className="text-heading-sm text-foreground">{titulo}</h2>
          <button type="button" onClick={onFechar} disabled={ocupado} aria-label="Fechar"
            className="-mr-2 flex h-12 w-12 shrink-0 items-center justify-center rounded-md text-muted-foreground transition-colors">
            <X className="h-5 w-5" aria-hidden />
          </button>
        </div>
        {children}
      </div>
    </div>
  );
}

/* ───────────── Usar HU existente ───────────── */

interface UsarProps {
  open: boolean;
  onBuscar: (codigo: string) => Promise<ResultadoBuscaHU>;
  onUsar: (hu: HuEmUso) => void;
  onFechar: () => void;
}

export function UsarHUSheet({ open, onBuscar, onUsar, onFechar }: UsarProps) {
  const [buscando, setBuscando] = useState(false);
  const [resultado, setResultado] = useState<ResultadoBuscaHU | null>(null);
  useEffect(() => { if (open) setResultado(null); }, [open]);
  if (!open) return null;

  const ler = async (codigo: string) => {
    setBuscando(true);
    setResultado(null);
    try {
      setResultado(await onBuscar(codigo));
    } catch {
      setResultado({ ok: false, mensagem: "Não foi possível consultar a HU. Confira a conexão e leia de novo." });
    } finally {
      setBuscando(false);
    }
  };

  return (
    <Painel titulo="Usar HU existente" onFechar={onFechar} ocupado={buscando}>
      <ScanField label="Ler etiqueta da HU" placeholder="Código da HU ou SSCC do pallet" onScan={(c) => void ler(c)} disabled={buscando} />
      {buscando && <p className="text-body text-muted-foreground">Consultando a HU…</p>}
      {resultado?.ok === false && (
        <p role="alert" className="rounded-lg border border-danger/40 bg-danger/10 p-3 text-body text-foreground">{resultado.mensagem}</p>
      )}
      {resultado?.ok && (
        <div className="flex flex-col gap-1 rounded-lg border border-info/40 bg-info/10 px-4 py-3">
          <div className="flex items-center gap-2">
            <span className="min-w-0 flex-1 break-all font-mono text-heading-sm text-foreground">{resultado.hu.codigo}</span>
            <StatusPill tone="warning">{rotuloStatusHU(resultado.status)}</StatusPill>
          </div>
          <span className="text-body text-muted-foreground tabular-nums">
            {[descreverHU(resultado.hu), `${resultado.qtdItens.toLocaleString("pt-BR")} ${resultado.qtdItens === 1 ? "item" : "itens"}`]
              .filter(Boolean).join(" · ")}
          </span>
        </div>
      )}
      <div className="flex flex-col gap-2">
        <ActionButton onClick={() => resultado?.ok && onUsar(resultado.hu)} disabled={!resultado?.ok}>Usar esta HU</ActionButton>
        <ActionButton variant="secondary" onClick={onFechar} disabled={buscando}>Cancelar</ActionButton>
      </div>
    </Painel>
  );
}

/* ───────────── Criar HU nova ───────────── */

interface CriarProps {
  open: boolean;
  criando: boolean;
  onCriar: (p: { tipo: TipoHU; tamanho: TamanhoHU; sscc: string }) => void;
  onFechar: () => void;
}

function Opcao({ selecionada, children, onClick }: { selecionada: boolean; children: React.ReactNode; onClick: () => void }) {
  return (
    <button type="button" aria-pressed={selecionada} onClick={onClick}
      className={cn(
        "flex h-12 items-center justify-center gap-1.5 rounded-md border px-2 text-body transition-colors",
        selecionada ? "border-2 border-primary bg-primary/10 font-medium text-foreground" : "border-border bg-background text-foreground",
      )}>
      {selecionada && <Check className="h-4 w-4 shrink-0" aria-hidden />}
      {children}
    </button>
  );
}

export function CriarHUSheet({ open, criando, onCriar, onFechar }: CriarProps) {
  const [tipo, setTipo] = useState<TipoHU>("PALLET");
  const [tamanho, setTamanho] = useState<TamanhoHU>("M");
  const [sscc, setSscc] = useState("");
  useEffect(() => {
    if (open) { setTipo("PALLET"); setTamanho("M"); setSscc(""); }
  }, [open]);
  if (!open) return null;

  return (
    <Painel titulo="Criar HU nova" onFechar={onFechar} ocupado={criando}>
      <fieldset className="flex flex-col gap-2">
        <legend className="mb-2 text-body font-medium text-foreground">Tipo</legend>
        <div className="grid grid-cols-2 gap-2">
          {TIPOS_HU.map((t) => (
            <Opcao key={t} selecionada={tipo === t} onClick={() => setTipo(t)}>{ROTULO_TIPO_HU[t]}</Opcao>
          ))}
        </div>
      </fieldset>
      <fieldset className="flex flex-col gap-2">
        <legend className="mb-2 text-body font-medium text-foreground">Tamanho</legend>
        <div className="grid grid-cols-5 gap-2">
          {TAMANHOS_HU.map((t) => (
            <Opcao key={t} selecionada={tamanho === t} onClick={() => setTamanho(t)}>{t}</Opcao>
          ))}
        </div>
      </fieldset>
      <div className="flex flex-col gap-1.5">
        <label htmlFor="hu-sscc" className="text-body font-medium text-foreground">SSCC do fornecedor (opcional)</label>
        <input id="hu-sscc" value={sscc} onChange={(e) => setSscc(e.target.value)} inputMode="numeric" autoComplete="off"
          placeholder="Leia a etiqueta GS1 do pallet"
          className="h-12 w-full rounded-md border border-input bg-background px-3 text-body text-foreground outline-none focus:ring-2 focus:ring-ring" />
        <span className="text-body text-muted-foreground">Com o SSCC, a HU usa esse código e não imprime etiqueta nova.</span>
      </div>
      <div className="flex flex-col gap-2">
        <ActionButton loading={criando} onClick={() => onCriar({ tipo, tamanho, sscc })}>
          {sscc.trim() ? "Criar HU com o SSCC" : "Criar HU e imprimir etiqueta"}
        </ActionButton>
        <ActionButton variant="secondary" onClick={onFechar} disabled={criando}>Cancelar</ActionButton>
      </div>
    </Painel>
  );
}
