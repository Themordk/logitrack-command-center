import { useState, useEffect } from "react";
import { supabase } from "@/integrations/supabase/client";
import { useTenant } from "@/contexts/TenantContext";
import { toast } from "sonner";
import { Loader2, Plus, Trash2, Save, ArrowLeft } from "lucide-react";
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogFooter } from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";
import { BarraAcoesCelular, EmptyState, ESPACO_BARRA_CELULAR, PageHeader, PAINEL_CELULAR, SectionCard } from "@/components/ds";
import { useIsMobile } from "@/hooks/use-mobile";
import { cn } from "@/lib/utils";
import { dataLocalISO } from "@/lib/dateUtils";
import { ProdutoSearchInput, ProdutoSearchResult } from "@/components/produto/ProdutoSearchInput";
import { ParceiroSearchInput } from "@/components/parceiro/ParceiroSearchInput";
import { parseError } from "@/lib/errorMapper";

interface DocItem {
  id?: string;
  produto_id: string;
  produto_nome?: string;
  quantidade: number;
  valor_unidade: number;
  valor_total: number;
}



export function CadastroDocEntradaPage({ onBack }: { onBack?: () => void }) {
  const { tenantId, empresaId, empresaVersion } = useTenant();
  const isMobile = useIsMobile();

  // Header
  const [numeroNota, setNumeroNota] = useState("");
  const [dataEmissao, setDataEmissao] = useState(dataLocalISO());
  const [dataEntrada, setDataEntrada] = useState(dataLocalISO());
  const [parceiroId, setParceiroId] = useState("");
  const [tipoEntradaId, setTipoEntradaId] = useState("");
  const [armazemId, setArmazemId] = useState("");
  const [qtdVolume, setQtdVolume] = useState<number | "">("");

  // Options
  const [tiposEntrada, setTiposEntrada] = useState<{ id: string; descricao: string }[]>([]);
  const [armazens, setArmazens] = useState<{ id: string; descricao: string }[]>([]);

  // Items
  const [items, setItems] = useState<DocItem[]>([]);
  const [showItemModal, setShowItemModal] = useState(false);
  const emptyForm = (): DocItem => ({ produto_id: "", quantidade: 0, valor_unidade: 0, valor_total: 0 });
  const [itemForm, setItemForm] = useState<DocItem>(emptyForm());
  const [itemProduto, setItemProduto] = useState<ProdutoSearchResult | null>(null);
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    if (!tenantId || !empresaId) {
      setTiposEntrada([]); setArmazens([]);
      return;
    }
    // Reset seleções dependentes ao trocar empresa
    setParceiroId(""); setTipoEntradaId(""); setArmazemId(""); setItems([]);
    Promise.all([
      (supabase as any).from("tipo_entrada").select("id, descricao").eq("tenant_id", tenantId).eq("empresa_id", empresaId).eq("ativo", true).order("descricao"),
      (supabase as any).from("armazem").select("id, descricao").eq("tenant_id", tenantId).eq("empresa_id", empresaId).eq("ativo", true).order("descricao"),
    ]).then(([tRes, aRes]) => {
      setTiposEntrada(tRes.data || []);
      setArmazens(aRes.data || []);
    });
  }, [tenantId, empresaId, empresaVersion]);

  const valorTotalProdutos = items.reduce((s, i) => s + i.valor_total, 0);

  const resetItemForm = () => {
    setItemProduto(null);
    setItemForm(emptyForm());
  };

  const addItem = (keepOpen = false) => {
    if (!itemProduto || itemForm.quantidade <= 0) {
      toast.error("Selecione um produto e informe a quantidade.");
      return;
    }
    const unit = Number(itemProduto.preco_custo ?? 0);
    const total = unit * itemForm.quantidade;
    setItems((prev) => [
      ...prev,
      {
        produto_id: itemProduto.id,
        produto_nome: `${itemProduto.sku} - ${itemProduto.descricao}`,
        quantidade: itemForm.quantidade,
        valor_unidade: unit,
        valor_total: total,
      },
    ]);
    resetItemForm();
    if (!keepOpen) setShowItemModal(false);
  };



  const removeItem = (idx: number) => setItems(items.filter((_, i) => i !== idx));

  const handleSave = async () => {
    if (!numeroNota || !parceiroId || !tipoEntradaId || !armazemId) {
      toast.error("Preencha os campos obrigatórios: Nº Nota, Parceiro, Tipo de Entrada e Armazém.");
      return;
    }
    if (items.length === 0) {
      toast.error("Adicione pelo menos um item.");
      return;
    }
    setSaving(true);
    try {
      const { data: doc, error: docErr } = await (supabase as any)
        .from("documento_entrada")
        .insert({
          tenant_id: tenantId,
          empresa_id: empresaId,
          numero_nota: numeroNota,
          data_emissao: dataEmissao,
          data_entrada: dataEntrada,
          parceiro_id: parceiroId,
          tipo_entrada_id: tipoEntradaId,
          armazem_id: armazemId,
          qtd_volume: qtdVolume || null,
          valor_total_nota: valorTotalProdutos,
          valor_total_produtos: valorTotalProdutos,
          status: 0,
        })
        .select("id")
        .single();
      if (docErr) throw docErr;

      const docItems = items.map((item) => ({
        tenant_id: tenantId,
        documento_entrada_id: doc.id,
        produto_id: item.produto_id,
        quantidade: item.quantidade,
        valor_unidade: item.valor_unidade,
        valor_total: item.valor_total,
      }));
      const { error: itemErr } = await (supabase as any).from("documento_entrada_item").insert(docItems);
      if (itemErr) throw itemErr;

      toast.success("Documento de entrada salvo.");
      if (onBack) onBack();
      else {
        // Reset form
        setNumeroNota("");
        setParceiroId("");
        setTipoEntradaId("");
        setArmazemId("");
        setQtdVolume("");
        setItems([]);
      }
    } catch (err: any) {
      const parsed = parseError(err, "salvar doc-entrada");
      toast.error(parsed.title);
    } finally {
      setSaving(false);
    }
  };

  const inputClass = "h-10 w-full min-w-0 rounded-md border border-input bg-background px-3 text-body text-foreground placeholder:text-muted-foreground outline-none focus-visible:ring-2 focus-visible:ring-ring";
  const moeda = (v: number) => Number(v || 0).toLocaleString("pt-BR", { style: "currency", currency: "BRL" });
  const botaoSalvar = (classe?: string) => (
    <Button onClick={handleSave} disabled={saving} className={classe}>
      {saving ? <Loader2 className="animate-spin" aria-hidden="true" /> : <Save aria-hidden="true" />}
      Salvar documento
    </Button>
  );

  return (
    <div className={cn("flex flex-col gap-4", isMobile && ESPACO_BARRA_CELULAR)}>
      <div className="flex flex-col gap-2">
        {onBack && (
          <Button variant="ghost" size="sm" className="-ml-2 self-start text-muted-foreground" onClick={onBack}>
            <ArrowLeft aria-hidden="true" />Voltar
          </Button>
        )}
        <PageHeader
          className="mb-0"
          title="Novo documento de entrada"
          description="Preencha os dados da nota e adicione os itens"
          actions={!isMobile && botaoSalvar()}
        />
      </div>

      <SectionCard title="Dados do documento">
        <div className="grid grid-cols-2 gap-4 md:grid-cols-3">
          <Campo label="Nº da nota *" htmlFor="doc-numero" className="col-span-2 md:col-span-1">
            <input id="doc-numero" inputMode="numeric" value={numeroNota} onChange={(e) => setNumeroNota(e.target.value)} className={cn(inputClass, "font-mono")} placeholder="000000" />
          </Campo>
          <Campo label="Emissão *" htmlFor="doc-emissao">
            <input id="doc-emissao" type="date" value={dataEmissao} onChange={(e) => setDataEmissao(e.target.value)} className={inputClass} />
          </Campo>
          <Campo label="Entrada *" htmlFor="doc-entrada">
            <input id="doc-entrada" type="date" value={dataEntrada} onChange={(e) => setDataEntrada(e.target.value)} className={inputClass} />
          </Campo>
          <div className="col-span-2 flex min-w-0 flex-col gap-1">
            <span className="text-body-sm font-medium text-muted-foreground">Parceiro *</span>
            <ParceiroSearchInput
              value={parceiroId || null}
              onChange={(id) => setParceiroId(id ?? "")}
              tenantId={tenantId}
              empresaId={empresaId}
            />
          </div>
          <Campo label="Tipo de entrada *" htmlFor="doc-tipo" className="col-span-2 md:col-span-1">
            <select id="doc-tipo" value={tipoEntradaId} onChange={(e) => setTipoEntradaId(e.target.value)} className={inputClass}>
              <option value="">Selecione</option>
              {tiposEntrada.map((t) => <option key={t.id} value={t.id}>{t.descricao}</option>)}
            </select>
          </Campo>
          <Campo label="Armazém *" htmlFor="doc-armazem" className="col-span-2 md:col-span-1">
            <select id="doc-armazem" value={armazemId} onChange={(e) => setArmazemId(e.target.value)} className={inputClass}>
              <option value="">Selecione</option>
              {armazens.map((a) => <option key={a.id} value={a.id}>{a.descricao}</option>)}
            </select>
          </Campo>
          <Campo label="Volumes" htmlFor="doc-volumes">
            <input id="doc-volumes" type="number" inputMode="numeric" value={qtdVolume} onChange={(e) => setQtdVolume(e.target.value ? Number(e.target.value) : "")} className={cn(inputClass, "tabular-nums")} placeholder="0" />
          </Campo>
          <Campo label="Valor total da nota" htmlFor="doc-valor">
            <input
              id="doc-valor"
              readOnly
              value={moeda(valorTotalProdutos)}
              className={cn(inputClass, "cursor-not-allowed bg-muted/40 tabular-nums text-muted-foreground")}
              title="Calculado a partir dos itens"
            />
          </Campo>
        </div>
      </SectionCard>

      <SectionCard
        flush
        title={`Itens do documento (${items.length})`}
        actions={
          <Button variant="outline" size="sm" onClick={() => { resetItemForm(); setShowItemModal(true); }}>
            <Plus aria-hidden="true" />Adicionar item
          </Button>
        }
      >
        {items.length === 0 ? (
          <EmptyState title="Nenhum item adicionado" description="Use Adicionar item para incluir os produtos da nota." />
        ) : isMobile ? (
          <div className="space-y-2 p-3" data-testid="novo-doc-itens">
            {items.map((item, idx) => (
              <article key={idx} className="space-y-2 rounded-lg border border-border bg-card p-3" aria-label={item.produto_nome}>
                <div className="flex items-start gap-2">
                  <p className="line-clamp-2 min-w-0 flex-1 text-body-sm text-foreground">{item.produto_nome}</p>
                  <Button variant="ghost" size="icon" className="h-9 w-9 shrink-0 text-danger hover:bg-danger/10 hover:text-danger"
                    aria-label={`Remover ${item.produto_nome}`} onClick={() => removeItem(idx)}>
                    <Trash2 aria-hidden="true" />
                  </Button>
                </div>
                <dl className="grid grid-cols-3 gap-2">
                  <div className="min-w-0"><dt className="text-caption text-muted-foreground">Quantidade</dt><dd className="text-body-sm font-medium tabular-nums">{item.quantidade.toLocaleString("pt-BR")}</dd></div>
                  <div className="min-w-0"><dt className="text-caption text-muted-foreground">Valor unit.</dt><dd className="truncate text-body-sm font-medium tabular-nums">{moeda(item.valor_unidade)}</dd></div>
                  <div className="min-w-0"><dt className="text-caption text-muted-foreground">Valor total</dt><dd className="truncate text-body-sm font-medium tabular-nums">{moeda(item.valor_total)}</dd></div>
                </dl>
              </article>
            ))}
            <div className="flex items-center justify-between rounded-lg border border-border bg-muted/30 px-3 py-2 text-body-sm">
              <span className="text-muted-foreground">Total dos produtos</span>
              <span className="font-medium tabular-nums text-foreground">{moeda(valorTotalProdutos)}</span>
            </div>
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-body-sm">
              <thead>
                <tr className="border-b border-border bg-muted/50 text-caption text-muted-foreground">
                  <th className="px-4 py-2 text-left font-medium">Produto</th>
                  <th className="px-4 py-2 text-right font-medium">Quantidade</th>
                  <th className="px-4 py-2 text-right font-medium">Valor unit.</th>
                  <th className="px-4 py-2 text-right font-medium">Valor total</th>
                  <th className="w-12 px-4 py-2"><span className="sr-only">Ações</span></th>
                </tr>
              </thead>
              <tbody>
                {items.map((item, idx) => (
                  <tr key={idx} className="border-b border-border">
                    <td className="px-4 py-2 text-foreground">{item.produto_nome}</td>
                    <td className="px-4 py-2 text-right tabular-nums text-muted-foreground">{item.quantidade.toLocaleString("pt-BR")}</td>
                    <td className="px-4 py-2 text-right tabular-nums text-foreground">{moeda(item.valor_unidade)}</td>
                    <td className="px-4 py-2 text-right tabular-nums text-foreground">{moeda(item.valor_total)}</td>
                    <td className="px-4 py-2">
                      <Button variant="ghost" size="icon" className="h-8 w-8 text-danger hover:bg-danger/10 hover:text-danger"
                        aria-label={`Remover ${item.produto_nome}`} onClick={() => removeItem(idx)}>
                        <Trash2 aria-hidden="true" />
                      </Button>
                    </td>
                  </tr>
                ))}
              </tbody>
              <tfoot>
                <tr className="bg-muted/30">
                  <td colSpan={3} className="px-4 py-2 text-right font-medium text-muted-foreground">Total dos produtos</td>
                  <td className="px-4 py-2 text-right font-semibold tabular-nums text-foreground">{moeda(valorTotalProdutos)}</td>
                  <td></td>
                </tr>
              </tfoot>
            </table>
          </div>
        )}
      </SectionCard>

      {/* Celular: salvar sempre ao alcance, preso à base da tela */}
      <BarraAcoesCelular aberta={isMobile} aria-label="Salvar documento">
        {botaoSalvar("h-11 flex-1")}
      </BarraAcoesCelular>

      <Dialog open={showItemModal} onOpenChange={(o) => { setShowItemModal(o); if (!o) resetItemForm(); }}>
        <DialogContent className={cn("sm:max-w-xl", PAINEL_CELULAR)}>
          <DialogHeader><DialogTitle className="text-heading-sm">Adicionar item</DialogTitle></DialogHeader>
          <div className="space-y-4">
            <div className="flex min-w-0 flex-col gap-1">
              <span className="text-body-sm font-medium text-muted-foreground">Produto *</span>
              <ProdutoSearchInput
                value={itemProduto}
                onChange={(p) => {
                  setItemProduto(p);
                  setItemForm((f) => ({
                    ...f,
                    produto_id: p?.id ?? "",
                    valor_unidade: Number(p?.preco_custo ?? 0),
                    valor_total: f.quantidade * Number(p?.preco_custo ?? 0),
                  }));
                }}
                tenantId={tenantId}
                empresaId={empresaId}
                autoFocus
              />
            </div>
            {itemProduto && (
              <div className="flex flex-wrap gap-x-4 gap-y-1 rounded-md bg-muted/40 px-3 py-2 text-caption text-muted-foreground">
                <span>SKU <span className="font-mono text-foreground">{itemProduto.sku}</span></span>
                {itemProduto.referencia && <span>Ref. <span className="text-foreground">{itemProduto.referencia}</span></span>}
                {itemProduto.ean_match && <span>EAN <span className="font-mono text-foreground">{itemProduto.ean_match}</span></span>}
              </div>
            )}
            <div className="grid grid-cols-2 gap-3 sm:grid-cols-3">
              <Campo label="Quantidade *" htmlFor="item-quantidade" className="col-span-2 sm:col-span-1">
                <input
                  id="item-quantidade"
                  type="number"
                  inputMode="decimal"
                  min={0}
                  value={itemForm.quantidade || ""}
                  onChange={(e) => {
                    const qty = Number(e.target.value);
                    setItemForm((f) => ({ ...f, quantidade: qty, valor_total: qty * f.valor_unidade }));
                  }}
                  className={cn(inputClass, "tabular-nums")}
                />
              </Campo>
              <Campo label="Valor unit." htmlFor="item-unit">
                <input id="item-unit" readOnly value={moeda(itemForm.valor_unidade)}
                  className={cn(inputClass, "cursor-not-allowed bg-muted/40 tabular-nums text-muted-foreground")} title="Valor do cadastro do produto" />
              </Campo>
              <Campo label="Valor total" htmlFor="item-total">
                <input id="item-total" readOnly value={moeda(itemForm.valor_total)}
                  className={cn(inputClass, "cursor-not-allowed bg-muted/40 tabular-nums text-muted-foreground")} />
              </Campo>
            </div>
          </div>
          <DialogFooter className="gap-2">
            <Button variant="ghost" onClick={() => { setShowItemModal(false); resetItemForm(); }}>Cancelar</Button>
            <Button variant="outline" onClick={() => addItem(true)} disabled={!itemProduto || itemForm.quantidade <= 0}>
              Adicionar e continuar
            </Button>
            <Button onClick={() => addItem(false)} disabled={!itemProduto || itemForm.quantidade <= 0}>
              Adicionar e fechar
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}

function Campo({ label, htmlFor, className, children }: { label: string; htmlFor: string; className?: string; children: React.ReactNode }) {
  return (
    <div className={cn("flex min-w-0 flex-col gap-1", className)}>
      <label htmlFor={htmlFor} className="text-body-sm font-medium text-muted-foreground">{label}</label>
      {children}
    </div>
  );
}
