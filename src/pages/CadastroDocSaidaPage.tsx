import { useState, useEffect } from "react";
import { supabase } from "@/integrations/supabase/client";
import { useTenant } from "@/contexts/TenantContext";
import { toast } from "sonner";
import { Loader2, Plus, Trash2, Save, ArrowLeft } from "lucide-react";
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogFooter } from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";
import { BarraAcoesCelular, EmptyState, ESPACO_BARRA_CELULAR, PageHeader, PAINEL_CELULAR, SectionCard } from "@/components/ds";
import { CampoDocumento, InfoDocumento } from "@/components/documentos/documentoCelular";
import { CAMPO_FORM, moedaBR } from "@/components/documentos/documentoFormato";
import { useIsMobile } from "@/hooks/use-mobile";
import { cn } from "@/lib/utils";
import { dataLocalISO } from "@/lib/dateUtils";
import { ProdutoSearchInput, ProdutoSearchResult } from "@/components/produto/ProdutoSearchInput";
import { ParceiroSearchInput } from "@/components/parceiro/ParceiroSearchInput";
import { parseError } from "@/lib/errorMapper";


interface DocItem {
  produto_id: string;
  produto_nome?: string;
  quantidade: number;
  valor_unit: number;
  valor_total: number;
}




export function CadastroDocSaidaPage({ onBack }: { onBack?: () => void }) {
  const { tenantId, empresaId, empresaVersion } = useTenant();
  const isMobile = useIsMobile();

  const [numeroPedido, setNumeroPedido] = useState("");
  const [dataEmissao, setDataEmissao] = useState(dataLocalISO());
  const [parceiroId, setParceiroId] = useState("");
  const [tipoPedidoId, setTipoPedidoId] = useState("");
  const [rotaId, setRotaId] = useState("");
  const [vendedor, setVendedor] = useState("");
  const [transportador, setTransportador] = useState("");
  const [observacao, setObservacao] = useState("");

  const [tiposSaida, setTiposSaida] = useState<{ id: string; descricao: string }[]>([]);
  const [rotas, setRotas] = useState<{ id: string; descricao: string }[]>([]);

  const [items, setItems] = useState<DocItem[]>([]);
  const [showItemModal, setShowItemModal] = useState(false);
  const emptyForm = (): DocItem => ({ produto_id: "", quantidade: 0, valor_unit: 0, valor_total: 0 });
  const [itemForm, setItemForm] = useState<DocItem>(emptyForm());
  const [itemProduto, setItemProduto] = useState<ProdutoSearchResult | null>(null);
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    if (!tenantId || !empresaId) {
      setTiposSaida([]); setRotas([]);
      return;
    }
    // Reset seleções ao trocar empresa
    setParceiroId(""); setTipoPedidoId(""); setRotaId(""); setItems([]);
    Promise.all([
      (supabase as any).from("tipo_saida").select("id, descricao").eq("tenant_id", tenantId).eq("empresa_id", empresaId).eq("ativo", true).order("descricao"),
      (supabase as any).from("rotas").select("id, descricao").eq("tenant_id", tenantId).eq("empresa_id", empresaId).eq("ativo", true).order("descricao"),
    ]).then(([tRes, rRes]) => {
      setTiposSaida(tRes.data || []);
      setRotas(rRes.data || []);
    });
  }, [tenantId, empresaId, empresaVersion]);

  const valorTotalPedido = items.reduce((s, i) => s + i.valor_total, 0);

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
        valor_unit: unit,
        valor_total: total,
      },
    ]);
    resetItemForm();
    if (!keepOpen) setShowItemModal(false);
  };



  const removeItem = (idx: number) => setItems(items.filter((_, i) => i !== idx));

  const handleSave = async () => {
    if (!numeroPedido || !parceiroId || !tipoPedidoId) {
      toast.error("Preencha os campos obrigatórios: Nº Pedido, Parceiro e Tipo de Saída.");
      return;
    }
    if (items.length === 0) {
      toast.error("Adicione pelo menos um item.");
      return;
    }
    setSaving(true);
    try {
      const { data: doc, error: docErr } = await (supabase as any)
        .from("documento_saida")
        .insert({
          tenant_id: tenantId,
          empresa_id: empresaId,
          numero_pedido: Number(numeroPedido),
          data_emissao: dataEmissao,
          parceiro_id: parceiroId,
          tipo_pedido_id: tipoPedidoId,
          rota_id: rotaId || null,
          vendedor: vendedor || null,
          transportador: transportador || null,
          observacao: observacao || null,
          valor_pedido: valorTotalPedido,
          status: 0,
        })
        .select("id")
        .single();
      if (docErr) throw docErr;

      const docItems = items.map((item) => ({
        tenant_id: tenantId,
        documento_saida_id: doc.id,
        produto_id: item.produto_id,
        quantidade: item.quantidade,
        valor_unit: item.valor_unit,
        valor_total: item.valor_total,
      }));
      const { error: itemErr } = await (supabase as any).from("documento_saida_item").insert(docItems);
      if (itemErr) throw itemErr;

      toast.success("Documento de saída salvo.");
      if (onBack) onBack();
      else {
        setNumeroPedido("");
        setParceiroId("");
        setTipoPedidoId("");
        setRotaId("");
        setVendedor("");
        setTransportador("");
        setObservacao("");
        setItems([]);
      }
    } catch (err: any) {
      const parsed = parseError(err, "salvar doc-saida");
      toast.error(parsed.title);
    } finally {
      setSaving(false);
    }
  };

  const inputClass = CAMPO_FORM;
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
          title="Novo documento de saída"
          description="Preencha os dados do pedido e adicione os itens"
          actions={!isMobile && botaoSalvar()}
        />
      </div>

      <SectionCard title="Dados do documento">
        <div className="grid grid-cols-2 gap-4 md:grid-cols-3">
          <CampoDocumento label="Nº do pedido *" htmlFor="saida-numero">
            <input id="saida-numero" inputMode="numeric" value={numeroPedido} onChange={(e) => setNumeroPedido(e.target.value)} className={cn(inputClass, "font-mono")} placeholder="000000" />
          </CampoDocumento>
          <CampoDocumento label="Emissão *" htmlFor="saida-emissao">
            <input id="saida-emissao" type="date" value={dataEmissao} onChange={(e) => setDataEmissao(e.target.value)} className={inputClass} />
          </CampoDocumento>
          <CampoDocumento label="Parceiro *" className="col-span-2">
            <ParceiroSearchInput
              value={parceiroId || null}
              onChange={(id) => setParceiroId(id ?? "")}
              tenantId={tenantId}
              empresaId={empresaId}
            />
          </CampoDocumento>
          <CampoDocumento label="Tipo de saída *" htmlFor="saida-tipo" className="col-span-2 md:col-span-1">
            <select id="saida-tipo" value={tipoPedidoId} onChange={(e) => setTipoPedidoId(e.target.value)} className={inputClass}>
              <option value="">Selecione</option>
              {tiposSaida.map((t) => <option key={t.id} value={t.id}>{t.descricao}</option>)}
            </select>
          </CampoDocumento>
          <CampoDocumento label="Rota" htmlFor="saida-rota" className="col-span-2 md:col-span-1">
            <select id="saida-rota" value={rotaId} onChange={(e) => setRotaId(e.target.value)} className={inputClass}>
              <option value="">Selecione</option>
              {rotas.map((r) => <option key={r.id} value={r.id}>{r.descricao}</option>)}
            </select>
          </CampoDocumento>
          <CampoDocumento label="Vendedor" htmlFor="saida-vendedor">
            <input id="saida-vendedor" value={vendedor} onChange={(e) => setVendedor(e.target.value)} className={inputClass} />
          </CampoDocumento>
          <CampoDocumento label="Transportador" htmlFor="saida-transportador">
            <input id="saida-transportador" value={transportador} onChange={(e) => setTransportador(e.target.value)} className={inputClass} />
          </CampoDocumento>
          <CampoDocumento label="Observação" htmlFor="saida-observacao" className="col-span-2">
            <input id="saida-observacao" value={observacao} onChange={(e) => setObservacao(e.target.value)} className={inputClass} />
          </CampoDocumento>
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
          <EmptyState title="Nenhum item adicionado" description="Use Adicionar item para incluir os produtos do pedido." />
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
                  <InfoDocumento label="Quantidade" value={item.quantidade.toLocaleString("pt-BR")} valorClassName="tabular-nums" />
                  <InfoDocumento label="Valor unit." value={moedaBR(item.valor_unit)} valorClassName="truncate tabular-nums" />
                  <InfoDocumento label="Valor total" value={moedaBR(item.valor_total)} valorClassName="truncate tabular-nums" />
                </dl>
              </article>
            ))}
            <div className="flex items-center justify-between rounded-lg border border-border bg-muted/30 px-3 py-2 text-body-sm">
              <span className="text-muted-foreground">Total do pedido</span>
              <span className="font-medium tabular-nums text-foreground">{moedaBR(valorTotalPedido)}</span>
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
                    <td className="px-4 py-2 text-right tabular-nums text-foreground">{moedaBR(item.valor_unit)}</td>
                    <td className="px-4 py-2 text-right tabular-nums text-foreground">{moedaBR(item.valor_total)}</td>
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
                  <td colSpan={3} className="px-4 py-2 text-right font-medium text-muted-foreground">Total do pedido</td>
                  <td className="px-4 py-2 text-right font-semibold tabular-nums text-foreground">{moedaBR(valorTotalPedido)}</td>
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
            <CampoDocumento label="Produto *">
              <ProdutoSearchInput
                value={itemProduto}
                onChange={(p) => {
                  setItemProduto(p);
                  setItemForm((f) => ({
                    ...f,
                    produto_id: p?.id ?? "",
                    valor_unit: Number(p?.preco_custo ?? 0),
                    valor_total: f.quantidade * Number(p?.preco_custo ?? 0),
                  }));
                }}
                tenantId={tenantId}
                empresaId={empresaId}
                autoFocus
              />
            </CampoDocumento>
            {itemProduto && (
              <div className="flex flex-wrap gap-x-4 gap-y-1 rounded-md bg-muted/40 px-3 py-2 text-caption text-muted-foreground">
                <span>SKU <span className="font-mono text-foreground">{itemProduto.sku}</span></span>
                {itemProduto.referencia && <span>Ref. <span className="text-foreground">{itemProduto.referencia}</span></span>}
                {itemProduto.ean_match && <span>EAN <span className="font-mono text-foreground">{itemProduto.ean_match}</span></span>}
              </div>
            )}
            <div className="grid grid-cols-2 gap-3 sm:grid-cols-3">
              <CampoDocumento label="Quantidade *" htmlFor="saida-item-qtd" className="col-span-2 sm:col-span-1">
                <input
                  id="saida-item-qtd"
                  type="number"
                  inputMode="decimal"
                  min={0}
                  value={itemForm.quantidade || ""}
                  onChange={(e) => {
                    const qty = Number(e.target.value);
                    setItemForm((f) => ({ ...f, quantidade: qty, valor_total: qty * f.valor_unit }));
                  }}
                  className={cn(inputClass, "tabular-nums")}
                />
              </CampoDocumento>
              <CampoDocumento label="Valor unit." htmlFor="saida-item-unit">
                <input id="saida-item-unit" readOnly value={moedaBR(itemForm.valor_unit)}
                  className={cn(inputClass, "cursor-not-allowed bg-muted/40 tabular-nums text-muted-foreground")} title="Valor do cadastro do produto" />
              </CampoDocumento>
              <CampoDocumento label="Valor total" htmlFor="saida-item-total">
                <input id="saida-item-total" readOnly value={moedaBR(itemForm.valor_total)}
                  className={cn(inputClass, "cursor-not-allowed bg-muted/40 tabular-nums text-muted-foreground")} />
              </CampoDocumento>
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
