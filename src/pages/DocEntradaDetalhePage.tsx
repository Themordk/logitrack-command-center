import { HistoricoMovimentosCard } from "@/components/movimentos/DocumentosRemovidosBloco";
import { EventosIntegracaoDocumentoCard } from "@/pages/integracao/eventos-documento/components/EventosIntegracaoDocumentoCard";
import { Fragment, useEffect, useState } from "react";
import { supabase } from "@/integrations/supabase/client";
import { Button } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";
import { ArrowLeft, AlertTriangle } from "lucide-react";
import { EmptyState, PageHeader, SectionCard, StatusPill, type Tone } from "@/components/ds";
import { useIsMobile } from "@/hooks/use-mobile";
import { InfoDocumento, ItensDocumentoCartoes } from "@/components/documentos/documentoCelular";
import { cn } from "@/lib/utils";
import { formatDateTime, formatDate } from "@/utils/dateTime";
import { DescricaoCell } from "@/components/DescricaoCell";

interface Props {
  documentoId: string;
  onBack: () => void;
  backLabel?: string;
}

interface Header {
  id: string;
  numero_nota: string;
  data_emissao: string;
  data_entrada: string;
  status: number;
  qtd_volume: number | null;
  valor_total_produtos: number;
  valor_total_nota: number;
  created_at: string | null;
  parceiro_id: string;
  tipo_entrada_id: string;
  chave_nfe: string | null;
  excluido_em?: string | null;
  excluido_por?: string | null;
  motivo_exclusao_id?: string | null;
  observacao_exclusao?: string | null;
}

interface ItemRow {
  id: string;
  produto_id: string;
  quantidade: number;
  valor_unidade: number;
  valor_total: number;
  produto_sku?: string;
  produto_descricao?: string;
  lotes?: { id: string; lote: string; validade: string; fabricacao: string; serie: string | null; quantidade: number }[];
}

/** Situação do documento: aguardando movimento = neutral, em movimento = info, concluído = success, excluído = neutral. */
const STATUS_MAP: Record<number, { label: string; tom: Tone }> = {
  0: { label: "Pendente", tom: "neutral" },
  1: { label: "Em movimento", tom: "info" },
  2: { label: "Concluído", tom: "success" },
  99: { label: "Excluído", tom: "neutral" },
};

function fmtMoney(v: number | null | undefined): string {
  return Number(v || 0).toLocaleString("pt-BR", { style: "currency", currency: "BRL" });
}

export function DocEntradaDetalhePage({ documentoId, onBack, backLabel }: Props) {
  const isMobile = useIsMobile();
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [header, setHeader] = useState<Header | null>(null);
  const [parceiro, setParceiro] = useState<{ razaosocial: string; cnpj: string } | null>(null);
  const [tipoEntrada, setTipoEntrada] = useState<string>("");
  const [armazem, setArmazem] = useState<string>("");
  const [items, setItems] = useState<ItemRow[]>([]);
  const [exclusao, setExclusao] = useState<{ usuario: string; motivo: string; numero_ocorrencia: string | number | null } | null>(null);

  useEffect(() => {
    async function load() {
      try {
        setLoading(true);
        const { data: doc, error: docErr } = await (supabase as any)
          .from("documento_entrada")
          .select("id, numero_nota, data_emissao, data_entrada, status, qtd_volume, valor_total_produtos, valor_total_nota, created_at, parceiro_id, tipo_entrada_id, armazem_id, chave_nfe, excluido_em, excluido_por, motivo_exclusao_id, observacao_exclusao")
          .eq("id", documentoId)
          .single();
        if (docErr) throw docErr;
        setHeader(doc as Header);

        if (doc.status === 99) {
          const [usrRes, motRes, ocoRes] = await Promise.all([
            doc.excluido_por
              ? (supabase as any).from("usuario").select("nome").eq("id", doc.excluido_por).maybeSingle()
              : Promise.resolve({ data: null }),
            doc.motivo_exclusao_id
              ? (supabase as any).from("motivo_ocorrencia").select("descricao").eq("id", doc.motivo_exclusao_id).maybeSingle()
              : Promise.resolve({ data: null }),
            (supabase as any)
              .from("ocorrencia_operacional")
              .select("numero_ocorrencia")
              .eq("documento_origem_id", documentoId)
              .order("criado_em", { ascending: false })
              .limit(1),
          ]);
          setExclusao({
            usuario: usrRes.data?.nome || "—",
            motivo: motRes.data?.descricao || "—",
            numero_ocorrencia: ocoRes.data?.[0]?.numero_ocorrencia ?? null,
          });
        }

        const [parceiroRes, tipoRes, armRes, itemsRes] = await Promise.all([
          (supabase as any).from("parceiro").select("razaosocial, cnpj").eq("id", doc.parceiro_id).single(),
          doc.tipo_entrada_id
            ? (supabase as any).from("tipo_entrada").select("descricao").eq("id", doc.tipo_entrada_id).single()
            : Promise.resolve({ data: null }),
          doc.armazem_id
            ? (supabase as any).from("armazem").select("descricao").eq("id", doc.armazem_id).single()
            : Promise.resolve({ data: null }),
          (supabase as any)
            .from("documento_entrada_item")
            .select("id, produto_id, quantidade, valor_unidade, valor_total")
            .eq("documento_entrada_id", documentoId),
        ]);

        setParceiro(parceiroRes.data || null);
        setTipoEntrada(tipoRes.data?.descricao || "");
        setArmazem(armRes.data?.descricao || "");

        const rawItems = (itemsRes.data || []) as ItemRow[];
        if (rawItems.length === 0) {
          setItems([]);
          return;
        }

        const produtoIds = Array.from(new Set(rawItems.map((i) => i.produto_id)));
        const itemIds = rawItems.map((i) => i.id);

        const [prodRes, lotesRes] = await Promise.all([
          (supabase as any).from("produto").select("id, sku, descricao").in("id", produtoIds),
          (supabase as any)
            .from("documento_entrada_item_lote")
            .select("id, documento_entrada_item_id, lote, validade, fabricacao, serie, quantidade")
            .in("documento_entrada_item_id", itemIds),
        ]);

        const produtoMap = new Map<string, { sku: string; descricao: string }>();
        (prodRes.data || []).forEach((p: any) => produtoMap.set(p.id, { sku: p.sku, descricao: p.descricao }));

        const lotesMap = new Map<string, ItemRow["lotes"]>();
        (lotesRes.data || []).forEach((l: any) => {
          const arr = lotesMap.get(l.documento_entrada_item_id) || [];
          arr.push({ id: l.id, lote: l.lote, validade: l.validade, fabricacao: l.fabricacao, serie: l.serie, quantidade: Number(l.quantidade) });
          lotesMap.set(l.documento_entrada_item_id, arr);
        });

        const enriched = rawItems.map((it) => ({
          ...it,
          produto_sku: produtoMap.get(it.produto_id)?.sku || "—",
          produto_descricao: produtoMap.get(it.produto_id)?.descricao || "—",
          lotes: lotesMap.get(it.id) || [],
        }));
        setItems(enriched);
      } catch (err: any) {
        console.error(err);
        setError(err.message || "Erro ao carregar documento.");
      } finally {
        setLoading(false);
      }
    }
    load();
  }, [documentoId]);

  if (loading) {
    return (
      <div className="flex flex-col gap-4">
        <Skeleton className="h-10 w-48" />
        <Skeleton className="h-56" />
        <Skeleton className="h-64" />
      </div>
    );
  }

  if (error || !header) {
    return (
      <div className="flex flex-col gap-4">
        <Button variant="ghost" size="sm" className="-ml-2 self-start text-muted-foreground" onClick={onBack}>
          <ArrowLeft aria-hidden="true" /> {backLabel || "Voltar"}
        </Button>
        <EmptyState
          icon={AlertTriangle}
          title="Não foi possível abrir o documento"
          description={`${error || "Documento não encontrado."} Volte para a lista e tente de novo.`}
        />
      </div>
    );
  }

  const statusInfo = STATUS_MAP[header.status] || { label: String(header.status), tom: "neutral" as Tone };
  const totalSkus = items.length;
  const totalQtde = items.reduce((s, it) => s + Number(it.quantidade || 0), 0);

  return (
    <div className="flex flex-col gap-4">
      <div className="flex flex-col gap-2">
        <Button variant="ghost" size="sm" className="-ml-2 self-start text-muted-foreground" onClick={onBack}>
          <ArrowLeft aria-hidden="true" /> {backLabel || "Voltar"}
        </Button>
        <PageHeader
          className="mb-0"
          title={`NF ${header.numero_nota}`}
          meta={<StatusPill tone={statusInfo.tom}>{statusInfo.label}</StatusPill>}
          description={parceiro?.razaosocial || "Documento de entrada"}
        />
      </div>

      {header.status === 99 && (
        <SectionCard title="Documento excluído">
          <dl className="grid grid-cols-2 gap-4 md:grid-cols-4">
            <InfoDocumento label="Excluído por" value={exclusao?.usuario} />
            <InfoDocumento label="Excluído em" value={formatDateTime(header.excluido_em)} valorClassName="tabular-nums" />
            <InfoDocumento label="Motivo" value={exclusao?.motivo} />
            <InfoDocumento label="Ocorrência" value={exclusao?.numero_ocorrencia ? `#${exclusao.numero_ocorrencia}` : "—"} valorClassName="font-mono" />
            <InfoDocumento className="col-span-2 md:col-span-4" label="Observação" value={header.observacao_exclusao} />
          </dl>
        </SectionCard>
      )}

      <SectionCard title="Dados do documento">
        <dl className="grid grid-cols-2 gap-4 md:grid-cols-4">
          <InfoDocumento label="Nº da nota" value={header.numero_nota} valorClassName="font-mono" />
          <InfoDocumento label="Emissão" value={formatDate(header.data_emissao)} valorClassName="tabular-nums" />
          <InfoDocumento label="Entrada" value={formatDate(header.data_entrada)} valorClassName="tabular-nums" />
          <InfoDocumento label="Tipo de entrada" value={tipoEntrada} />
          <InfoDocumento className="col-span-2 md:col-span-1" label="Parceiro" value={parceiro?.razaosocial} />
          <InfoDocumento label="CNPJ" value={parceiro?.cnpj} valorClassName="font-mono" />
          <InfoDocumento label="Armazém" value={armazem} />
          <InfoDocumento label="Volumes" value={header.qtd_volume ?? "—"} valorClassName="tabular-nums" />
          <InfoDocumento className="col-span-2 md:col-span-1" label="Chave de acesso" value={header.chave_nfe} valorClassName="break-all font-mono" />
          <InfoDocumento label="Valor dos produtos" value={fmtMoney(header.valor_total_produtos)} valorClassName="tabular-nums" />
          <InfoDocumento label="Valor total da nota" value={fmtMoney(header.valor_total_nota)} valorClassName="tabular-nums" />
          <InfoDocumento label="Criado em" value={formatDateTime(header.created_at)} valorClassName="tabular-nums" />
        </dl>
      </SectionCard>

      <SectionCard flush title={`Itens do documento (${items.length})`}>
        {items.length === 0 ? (
          <EmptyState title="Nenhum item neste documento" description="Os itens aparecem quando o documento é importado ou cadastrado com produtos." />
        ) : isMobile ? (
          <ItensDocumentoCartoes
            valorTotal={header.valor_total_produtos}
            itens={items.map((it) => ({
              id: it.id, sku: it.produto_sku, descricao: it.produto_descricao, quantidade: it.quantidade,
              valorUnit: it.valor_unidade, valorTotal: it.valor_total, lotes: it.lotes,
            }))}
          />
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-body-sm">
              <thead>
                <tr className="border-b border-border bg-muted/50 text-caption text-muted-foreground">
                  <th className="px-4 py-2 text-left font-medium">SKU</th>
                  <th className="px-4 py-2 text-left font-medium">Produto</th>
                  <th className="px-4 py-2 text-right font-medium">Quantidade</th>
                  <th className="px-4 py-2 text-right font-medium">Valor unit.</th>
                  <th className="px-4 py-2 text-right font-medium">Valor total</th>
                </tr>
              </thead>
              <tbody>
                {items.map((it) => (
                  <Fragment key={it.id}>
                    <tr className="border-b border-border">
                      <td className="px-4 py-2 font-mono text-foreground">{it.produto_sku}</td>
                      <td className="px-4 py-2 text-foreground"><DescricaoCell text={it.produto_descricao} /></td>
                      <td className="px-4 py-2 text-right tabular-nums text-foreground">{Number(it.quantidade).toLocaleString("pt-BR")}</td>
                      <td className="px-4 py-2 text-right tabular-nums text-muted-foreground">{fmtMoney(it.valor_unidade)}</td>
                      <td className="px-4 py-2 text-right tabular-nums text-foreground">{fmtMoney(it.valor_total)}</td>
                    </tr>
                    {it.lotes && it.lotes.length > 0 && (
                      <tr key={`${it.id}-lotes`} className="border-b border-border bg-muted/20">
                        <td colSpan={5} className="px-8 py-2">
                          <table className="w-full text-caption">
                            <thead>
                              <tr className="text-muted-foreground">
                                <th className="py-1 pr-4 text-left font-medium">Lote</th>
                                <th className="py-1 pr-4 text-left font-medium">Validade</th>
                                <th className="py-1 pr-4 text-left font-medium">Fabricação</th>
                                <th className="py-1 pr-4 text-left font-medium">Série</th>
                                <th className="py-1 text-right font-medium">Quantidade</th>
                              </tr>
                            </thead>
                            <tbody>
                              {it.lotes.map((l) => (
                                <tr key={l.id} className="text-foreground">
                                  <td className="py-0.5 pr-4 font-mono">{l.lote || "—"}</td>
                                  <td className="py-0.5 pr-4 tabular-nums">{formatDate(l.validade)}</td>
                                  <td className="py-0.5 pr-4 tabular-nums">{formatDate(l.fabricacao)}</td>
                                  <td className="py-0.5 pr-4 font-mono">{l.serie || "—"}</td>
                                  <td className="py-0.5 text-right tabular-nums">{Number(l.quantidade).toLocaleString("pt-BR")}</td>
                                </tr>
                              ))}
                            </tbody>
                          </table>
                        </td>
                      </tr>
                    )}
                  </Fragment>
                ))}
              </tbody>
              <tfoot>
                <tr className="border-t border-border bg-muted/30 font-medium">
                  <td colSpan={2} className="px-4 py-2 text-muted-foreground">
                    Total: {totalSkus} SKU{totalSkus === 1 ? "" : "s"}
                  </td>
                  <td className="px-4 py-2 text-right tabular-nums text-foreground">{totalQtde.toLocaleString("pt-BR")}</td>
                  <td></td>
                  <td className="px-4 py-2 text-right tabular-nums text-foreground">{fmtMoney(header.valor_total_produtos)}</td>
                </tr>
              </tfoot>
            </table>
          </div>
        )}
      </SectionCard>

      <HistoricoMovimentosCard documentoId={documentoId} tipo="entrada" />
      <EventosIntegracaoDocumentoCard entidade="documento_entrada" documentoId={documentoId} />
    </div>
  );
}
