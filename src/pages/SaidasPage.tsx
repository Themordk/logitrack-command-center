import { useState, useEffect, useCallback } from "react";
import { getRouteParam, clearRouteParam } from "@/lib/deepLinkParam";

import { useQuery } from "@tanstack/react-query";
import { supabase } from "@/integrations/supabase/client";
import { useTenant } from "@/contexts/TenantContext";
import { toast } from "sonner";
import { Loader2, FileText, ChevronLeft, ChevronRight, Truck, Plus, Eye, Trash2, RefreshCcw } from "lucide-react";
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogFooter } from "@/components/ui/dialog";
import { fetchOptions } from "@/hooks/useCrud";
import { useRefreshCooldown } from "@/hooks/useRefreshCooldown";
import { CadastroDocSaidaPage } from "./CadastroDocSaidaPage";
import { DocSaidaDetalhePage } from "./DocSaidaDetalhePage";
import { BotaoImportarERP } from "@/components/erp/ImportarDoERPModal";
import { ImportarPedidoSaidaModal } from "@/components/erp/ImportarPedidoSaidaModal";
import { ExcluirDocumentosModal } from "@/components/documentos/ExcluirDocumentosModal";
import { formatDate, formatDateTime } from "@/utils/dateTime";
import { parseError } from "@/lib/errorMapper";
import { useAcoesCadastro } from "@/lib/acoesCadastro";
import { Button } from "@/components/ui/button";
import { ACAO, usePodeExecutar } from "@/lib/acoesOperacao";


interface DocSaida {
  id: string;
  numero_pedido: number;
  data_emissao: string;
  parceiro_id: string;
  tipo_pedido_id: string | null;
  tipo_saida_descricao?: string;
  valor_pedido: number;
  parceiro_nome?: string;
  total_skus?: number;
  excluido_em?: string | null;
  excluido_por_nome?: string | null;
}

export function SaidasPage() {
  const { tenantId, empresaId, armazemId, usuarioId, empresaVersion } = useTenant();
  const pode = usePodeExecutar();
  const acoes = useAcoesCadastro("web.atividades.saidas");
  const [selected, setSelected] = useState<Set<string>>(new Set());
  const [page, setPage] = useState(1);
  const pageSize = 20;
  const [aba, setAba] = useState<"pendentes" | "excluidos">("pendentes");
  const isExcluidos = aba === "excluidos";
  const [showExcluir, setShowExcluir] = useState(false);
  const [showCadastro, setShowCadastro] = useState(false);
  const [detalheId, setDetalheId] = useState<string | null>(null);
  const [importOpen, setImportOpen] = useState(false);

  // Filtros
  const [filtroNumero, setFiltroNumero] = useState("");
  const [filtroParceiro, setFiltroParceiro] = useState("");
  const [filtroDataInicio, setFiltroDataInicio] = useState("");
  const [filtroDataFim, setFiltroDataFim] = useState("");
  const [filtroTipoSaida, setFiltroTipoSaida] = useState("");

  const handleFiltroChange = useCallback(() => { setPage(1); }, []);

  const [showModal, setShowModal] = useState(false);
  const [generating, setGenerating] = useState(false);
  const [boxOptions, setBoxOptions] = useState<{ value: string; label: string }[]>([]);
  const [rotaOptions, setRotaOptions] = useState<{ value: string; label: string }[]>([]);
  const [veiculoOptions, setVeiculoOptions] = useState<{ value: string; label: string }[]>([]);
  const [formData, setFormData] = useState({
    box_id: "",
    rota_id: "",
    veiculo_id: "",
    observacao: "",
  });

  useEffect(() => { setPage(1); }, [empresaId, armazemId]);

  // Deep-link: /atividades/saidas?detalhe=<uuid> (ou documento_id=<uuid>) abre direto o detalhe
  // Lido no mount e também em hashchange, pois o ImportarPedidoSaidaModal ("Ver documento")
  // navega dentro da própria página sem remontá-la.
  const [origemDetalhe, setOrigemDetalhe] = useState<string | null>(null);
  const [ondaOrigem, setOndaOrigem] = useState<string | null>(null);
  const lerDeepLink = useCallback(() => {
    const detalheParam = getRouteParam("detalhe") || getRouteParam("documento_id");
    const origemParam = getRouteParam("origem");
    const ondaParam = getRouteParam("onda");
    if (detalheParam) setDetalheId(detalheParam);
    setOrigemDetalhe(origemParam);
    setOndaOrigem(ondaParam);
    ["detalhe", "documento_id", "origem", "onda"].forEach((p) => clearRouteParam(p));
  }, []);
  useEffect(() => {
    lerDeepLink();
    window.addEventListener("hashchange", lerDeepLink);
    return () => window.removeEventListener("hashchange", lerDeepLink);
  }, [lerDeepLink]);


  const listQuery = useQuery({
    queryKey: ["saidas-lista", aba, tenantId, empresaId, page, filtroNumero, filtroParceiro, filtroDataInicio, filtroDataFim, filtroTipoSaida],
    queryFn: async () => {
      const from = (page - 1) * pageSize;
      const to = from + pageSize - 1;
      let query = (supabase as any)
        .from("documento_saida")
        .select(
          `id, numero_pedido, data_emissao, parceiro_id, tipo_pedido_id, valor_pedido, excluido_em, excluido_por,
           parceiro:parceiro_id${filtroParceiro ? "!inner" : ""} ( razaosocial ),
           itens:documento_saida_item ( count )`,
          { count: "exact" }
        )
        .eq("tenant_id", tenantId)
        .eq("empresa_id", empresaId)
        .eq("status", isExcluidos ? 99 : 0)
        .order(isExcluidos ? "excluido_em" : "data_emissao", { ascending: false })
        .range(from, to);

      if (filtroNumero) query = query.eq("numero_pedido", filtroNumero);
      if (filtroParceiro) query = query.ilike("parceiro.razaosocial", `%${filtroParceiro}%`);
      if (filtroDataInicio) query = query.gte("data_emissao", filtroDataInicio);
      if (filtroDataFim) query = query.lte("data_emissao", filtroDataFim + "T23:59:59");
      if (filtroTipoSaida) query = query.eq("tipo_pedido_id", filtroTipoSaida);

      const { data, error, count } = await query;
      if (error) throw error;

      const usuarioMap = new Map<string, string>();
      if (isExcluidos) {
        const ids = Array.from(new Set((data || []).map((d: any) => d.excluido_por).filter(Boolean)));
        if (ids.length > 0) {
          const { data: users } = await (supabase as any).from("usuario").select("id, nome").in("id", ids);
          (users || []).forEach((u: any) => usuarioMap.set(u.id, u.nome));
        }
      }

      // Busca descrições de tipo_saida (não tem FK direta, busca manual)
      const tipoPedidoIds = Array.from(new Set((data || []).map((d: any) => d.tipo_pedido_id).filter(Boolean))) as string[];
      const tipoSaidaMap = new Map<string, string>();
      if (tipoPedidoIds.length > 0) {
        const { data: tipoSaidas } = await (supabase as any)
          .from("tipo_saida")
          .select("id, descricao")
          .in("id", tipoPedidoIds);
        (tipoSaidas || []).forEach((ts: any) => tipoSaidaMap.set(ts.id, ts.descricao));
      }

      const enriched: DocSaida[] = (data || []).map((doc: any) => ({
        id: doc.id,
        numero_pedido: doc.numero_pedido,
        data_emissao: doc.data_emissao,
        parceiro_id: doc.parceiro_id,
        tipo_pedido_id: doc.tipo_pedido_id,
        tipo_saida_descricao: doc.tipo_pedido_id ? (tipoSaidaMap.get(doc.tipo_pedido_id) || "—") : "—",
        valor_pedido: doc.valor_pedido,
        parceiro_nome: doc.parceiro?.razaosocial || "—",
        total_skus: doc.itens?.[0]?.count ?? 0,
        excluido_em: doc.excluido_em ?? null,
        excluido_por_nome: doc.excluido_por ? usuarioMap.get(doc.excluido_por) || "—" : null,
      }));
      return { rows: enriched, count: count || 0 };
    },
    enabled: !!tenantId && !!empresaId,
    staleTime: 30_000,
  });

  const docs = listQuery.data?.rows ?? [];
  const total = listQuery.data?.count ?? 0;
  const loading = listQuery.isLoading;
  const { refetch: refetchLista } = listQuery;
  const fetchDocs = useCallback(async () => {
    await refetchLista();
  }, [refetchLista]);
  const { refresh: atualizarDados, state: refreshState } = useRefreshCooldown(fetchDocs, 3000);

  const tiposSaidaQuery = useQuery({
    queryKey: ["saidas-tipos-saida", tenantId, empresaId, empresaVersion],
    queryFn: async () => {
      const { data, error } = await (supabase as any)
        .from("tipo_saida").select("id, descricao")
        .eq("tenant_id", tenantId).eq("empresa_id", empresaId).eq("ativo", true).order("descricao");
      if (error) throw error;
      return (data || []) as { id: string; descricao: string }[];
    },
    enabled: !!tenantId && !!empresaId,
  });

  useEffect(() => {
    if (listQuery.error) toast.error(`Erro: ${(listQuery.error as Error).message}`);
  }, [listQuery.error]);


  const toggleSelect = (id: string) => {
    setSelected((prev) => { const next = new Set(prev); next.has(id) ? next.delete(id) : next.add(id); return next; });
  };
  const toggleAll = () => {
    setSelected(selected.size === docs.length ? new Set() : new Set(docs.map((d) => d.id)));
  };

  const openModal = async () => {
    if (tenantId) {
      const [bx, rt, vc] = await Promise.all([
        fetchOptions("box", tenantId, "descricao", { armazem_id: armazemId }),
        fetchOptions("rotas", tenantId, "descricao", { empresa_id: empresaId, armazem_id: armazemId }),
        fetchOptions("veiculos", tenantId, "descricao", { empresa_id: empresaId }),
      ]);
      setBoxOptions(bx);
      setRotaOptions(rt);
      setVeiculoOptions(vc);
    }
    setFormData({ box_id: "", rota_id: "", veiculo_id: "", observacao: "" });
    setShowModal(true);
  };

  const handleGenerate = async () => {
    setGenerating(true);
    try {
      const { data, error } = await (supabase as any).rpc("gerar_onda_separacao", {
        p_tenant_id: tenantId,
        p_empresa_id: empresaId,
        p_usuario_id: usuarioId,
        p_documentos: Array.from(selected),
        p_box_id: formData.box_id || null,
        p_rota_id: formData.rota_id || null,
        p_veiculo_id: formData.veiculo_id || null,
      });
      if (error) throw error;
      if (!data?.sucesso) {
        toast.error(parseError(data, "gerar-onda-separacao").title);
        return;
      }
      toast.success(data.mensagem || "Onda de carregamento gerada com sucesso!");
      setShowModal(false);
      setSelected(new Set());
      fetchDocs();
    } catch (err: any) {
      toast.error(parseError(err, "gerar-onda-separacao").title);
    } finally {
      setGenerating(false);
    }
  };

  const totalPages = Math.ceil(total / pageSize);
  const inputClass = "w-full h-10 px-3 rounded-lg border border-border bg-secondary/40 text-sm text-foreground outline-none focus:border-primary";

  const clearFilters = () => {
    setFiltroNumero("");
    setFiltroParceiro("");
    setFiltroDataInicio("");
    setFiltroDataFim("");
    setPage(1);
  };

  const hasFilters = filtroNumero || filtroParceiro || filtroDataInicio || filtroDataFim || filtroTipoSaida;

  if (showCadastro) {
    return <CadastroDocSaidaPage onBack={() => { setShowCadastro(false); fetchDocs(); }} />;
  }

  if (detalheId) {
    const voltarParaOnda = origemDetalhe === "mov-saida" && !!ondaOrigem;
    return (
      <DocSaidaDetalhePage
        documentoId={detalheId}
        backLabel={origemDetalhe === "mov-saida" ? "Voltar para a onda" : undefined}
        onBack={() => {
          if (voltarParaOnda) {
            window.location.hash = `#/atividades/mov-saida?onda=${ondaOrigem}`;
            return;
          }
          setDetalheId(null);
          fetchDocs();
        }}
      />
    );
  }

  return (
    <div className="flex flex-col flex-1 min-h-0 gap-4 animate-fade-in">
      <div className="flex items-center justify-between">
        <div>
          <h1 className="text-lg font-bold text-foreground">Documentos de Saída {isExcluidos ? "Excluídos" : "Pendentes"}</h1>
          <p className="text-xs text-muted-foreground">{isExcluidos ? "Documentos excluídos com rastreabilidade de ocorrência" : "Selecione documentos para gerar uma onda de carregamento"}</p>
        </div>
        <div className="flex items-center gap-2">
          {!isExcluidos && (
            <>
              <button
                onClick={atualizarDados}
                disabled={refreshState !== "idle"}
                className="flex items-center gap-2 px-3 py-2 rounded-lg border border-border text-sm font-medium text-muted-foreground hover:text-foreground hover:bg-secondary transition-colors disabled:opacity-50"
                title="Atualizar dados"
              >
                <RefreshCcw size={14} className={refreshState === "loading" ? "animate-spin" : ""} />
                Atualizar Dados
              </button>
              {acoes.criar && (
                <Button variant="outline" size="sm" onClick={() => setShowCadastro(true)}>
                  <Plus className="h-4 w-4" aria-hidden />
                  Novo documento
                </Button>
              )}
              <BotaoImportarERP evento="importar.documento_saida" onClick={() => setImportOpen(true)} />
              {acoes.excluir && (
                <button onClick={() => setShowExcluir(true)} disabled={selected.size === 0} className="flex items-center gap-2 px-4 py-2.5 rounded-lg bg-destructive text-destructive-foreground text-sm font-medium hover:bg-destructive/90 disabled:opacity-40 disabled:cursor-not-allowed transition-colors">
                  <Trash2 size={14} /> Excluir Selecionados ({selected.size})
                </button>
              )}
              {pode(ACAO.saidaGerarOnda) && (
                <Button size="sm" onClick={openModal} disabled={selected.size === 0}>
                  <Truck className="h-4 w-4" aria-hidden />
                  Gerar onda ({selected.size})
                </Button>
              )}
            </>
          )}
        </div>
      </div>

      <div className="flex items-center gap-2">
        {(["pendentes", "excluidos"] as const).map((t) => (
          <button
            key={t}
            onClick={() => { setAba(t); setPage(1); setSelected(new Set()); }}
            className={`px-3 py-1.5 rounded-full text-xs font-medium border transition-colors ${
              aba === t
                ? "bg-primary text-primary-foreground border-primary"
                : "border-border text-muted-foreground hover:text-foreground hover:bg-secondary"
            }`}
          >
            {t === "pendentes" ? "Pendentes" : "Excluídos"}
          </button>
        ))}
      </div>

      {/* Filtros de busca */}
      {!isExcluidos && (
        <div className="flex flex-wrap items-end gap-3 p-4 rounded-lg border border-border bg-secondary/30">
          <div className="flex flex-col gap-1">
            <label className="text-[11px] font-medium text-muted-foreground uppercase">Nº Pedido</label>
            <input
              type="text"
              placeholder="Buscar por número..."
              value={filtroNumero}
              onChange={(e) => { setFiltroNumero(e.target.value); handleFiltroChange(); }}
              className="h-9 w-44 px-3 rounded-lg border border-border bg-background text-sm text-foreground placeholder:text-muted-foreground outline-none focus:border-primary"
              title="Busca exata pelo número do pedido"
            />
          </div>
          <div className="flex flex-col gap-1">
            <label className="text-[11px] font-medium text-muted-foreground uppercase">Parceiro</label>
            <input
              type="text"
              placeholder="Nome do parceiro..."
              value={filtroParceiro}
              onChange={(e) => { setFiltroParceiro(e.target.value); handleFiltroChange(); }}
              className="h-9 w-52 px-3 rounded-lg border border-border bg-background text-sm text-foreground placeholder:text-muted-foreground outline-none focus:border-primary"
            />
          </div>
          <div className="flex flex-col gap-1">
            <label className="text-[11px] font-medium text-muted-foreground uppercase">Data Emissão (De)</label>
            <input
              type="date"
              value={filtroDataInicio}
              onChange={(e) => { setFiltroDataInicio(e.target.value); handleFiltroChange(); }}
              className="h-9 w-40 px-3 rounded-lg border border-border bg-background text-sm text-foreground outline-none focus:border-primary"
            />
          </div>
          <div className="flex flex-col gap-1">
            <label className="text-[11px] font-medium text-muted-foreground uppercase">Data Emissão (Até)</label>
            <input
              type="date"
              value={filtroDataFim}
              onChange={(e) => { setFiltroDataFim(e.target.value); handleFiltroChange(); }}
              className="h-9 w-40 px-3 rounded-lg border border-border bg-background text-sm text-foreground outline-none focus:border-primary"
            />
          </div>
          <div className="flex flex-col gap-1">
            <label className="text-[11px] font-medium text-muted-foreground uppercase">Tipo Saída</label>
            <select
              value={filtroTipoSaida}
              onChange={(e) => { setFiltroTipoSaida(e.target.value); handleFiltroChange(); }}
              className="h-9 w-44 px-3 rounded-lg border border-border bg-background text-sm text-foreground outline-none focus:border-primary"
            >
              <option value="">Todos</option>
              {(tiposSaidaQuery.data ?? []).map((t) => (
                <option key={t.id} value={t.id}>{t.descricao}</option>
              ))}
            </select>
          </div>
          {hasFilters && (
            <button
              onClick={() => { clearFilters(); setFiltroTipoSaida(""); }}
              className="h-9 px-3 rounded-lg border border-border text-xs text-muted-foreground hover:text-foreground hover:bg-secondary transition-colors"
            >
              Limpar filtros
            </button>
          )}
        </div>
      )}

      <div className="card-surface flex flex-col flex-1 min-h-0 overflow-hidden">
        {loading ? (
          <div className="flex items-center justify-center py-16"><Loader2 size={20} className="animate-spin text-muted-foreground" /></div>
        ) : docs.length === 0 ? (
          <div className="flex flex-col items-center justify-center py-16 text-muted-foreground">
            <FileText size={32} className="mb-2 opacity-40" />
            <p className="text-sm">{isExcluidos ? "Nenhum documento excluído encontrado." : "Nenhum documento de saída pendente."}</p>
          </div>
        ) : (
          <div className="flex-1 min-h-0 overflow-auto">
            <table className="w-full text-sm">
              <thead className="sticky top-0 z-10">
                <tr className="border-b border-border bg-secondary backdrop-blur">
                  {!isExcluidos && (
                    <th className="px-4 py-2.5 text-left w-10 bg-secondary">
                      <input type="checkbox" checked={selected.size === docs.length && docs.length > 0} onChange={toggleAll} className="rounded border-border" />
                    </th>
                  )}
                  <th className="px-4 py-2.5 text-left text-xs font-medium text-muted-foreground uppercase bg-secondary">Nº Pedido</th>
                  <th className="px-4 py-2.5 text-left text-xs font-medium text-muted-foreground uppercase bg-secondary">Data Emissão</th>
                  <th className="px-4 py-2.5 text-left text-xs font-medium text-muted-foreground uppercase bg-secondary">Parceiro</th>
                  {!isExcluidos && (
                    <th className="px-4 py-2.5 text-left text-xs font-medium text-muted-foreground uppercase bg-secondary">Tipo Saída</th>
                  )}
                  <th className="px-4 py-2.5 text-center text-xs font-medium text-muted-foreground uppercase bg-secondary">SKUs</th>
                  <th className="px-4 py-2.5 text-right text-xs font-medium text-muted-foreground uppercase bg-secondary">Valor</th>
                  {isExcluidos && (
                    <>
                      <th className="px-4 py-2.5 text-left text-xs font-medium text-muted-foreground uppercase bg-secondary">Excluído em</th>
                      <th className="px-4 py-2.5 text-left text-xs font-medium text-muted-foreground uppercase bg-secondary">Excluído por</th>
                      <th className="px-4 py-2.5 text-center text-xs font-medium text-muted-foreground uppercase bg-secondary">Status</th>
                    </>
                  )}
                  <th className="px-4 py-2.5 text-center text-xs font-medium text-muted-foreground uppercase w-16 bg-secondary">Ações</th>
                </tr>
              </thead>
              <tbody>
                {docs.map((doc) => (
                  <tr
                    key={doc.id}
                    className={`border-b border-border/50 table-row-hover ${isExcluidos ? "" : "cursor-pointer"}`}
                    onClick={() => { if (!isExcluidos) toggleSelect(doc.id); }}
                  >
                    {!isExcluidos && (
                      <td className="px-4 py-2.5"><input type="checkbox" checked={selected.has(doc.id)} onChange={() => toggleSelect(doc.id)} onClick={(e) => e.stopPropagation()} className="rounded border-border" /></td>
                    )}
                    <td className="px-4 py-2.5 font-mono text-xs text-foreground">{doc.numero_pedido}</td>
                    <td className="px-4 py-2.5 text-muted-foreground text-xs">{formatDate(doc.data_emissao)}</td>
                    <td className="px-4 py-2.5 text-foreground">{doc.parceiro_nome}</td>
                    {!isExcluidos && (
                      <td className="px-4 py-2.5 text-foreground text-xs">{doc.tipo_saida_descricao}</td>
                    )}
                    <td className="px-4 py-2.5 text-center text-muted-foreground">{doc.total_skus}</td>
                    <td className="px-4 py-2.5 text-right font-mono text-foreground">{doc.valor_pedido.toLocaleString("pt-BR", { style: "currency", currency: "BRL" })}</td>
                    {isExcluidos && (
                      <>
                        <td className="px-4 py-2.5 text-muted-foreground text-xs">{doc.excluido_em ? formatDateTime(doc.excluido_em) : "—"}</td>
                        <td className="px-4 py-2.5 text-muted-foreground text-xs">{doc.excluido_por_nome || "—"}</td>
                        <td className="px-4 py-2.5 text-center">
                          <span className="inline-flex items-center px-2 py-0.5 rounded text-[10px] font-medium border bg-red-500/15 text-red-400 border-red-500/30">EXCLUÍDO</span>
                        </td>
                      </>
                    )}
                    <td className="px-4 py-2.5 text-center">
                      <button
                        onClick={(e) => { e.stopPropagation(); setDetalheId(doc.id); }}
                        className="p-1.5 rounded hover:bg-secondary text-muted-foreground hover:text-foreground transition-colors"
                        title="Ver detalhes"
                      >
                        <Eye size={14} />
                      </button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
        <div className="flex items-center justify-between px-4 py-2.5 border-t border-border bg-secondary/20">
          <span className="text-xs text-muted-foreground">
            {total} documento{total === 1 ? "" : "s"}{hasFilters ? ` (filtrado)` : ""}
          </span>
          <div className="flex items-center gap-1">
            <button onClick={() => setPage((p) => Math.max(1, p - 1))} disabled={page === 1} className="p-1.5 rounded hover:bg-secondary disabled:opacity-30"><ChevronLeft size={14} /></button>
            <span className="text-xs text-muted-foreground px-2">{page} / {Math.max(1, totalPages)}</span>
            <button onClick={() => setPage((p) => Math.min(totalPages, p + 1))} disabled={page >= totalPages} className="p-1.5 rounded hover:bg-secondary disabled:opacity-30"><ChevronRight size={14} /></button>
          </div>
        </div>
      </div>

      <Dialog open={showModal} onOpenChange={setShowModal}>
        <DialogContent className="sm:max-w-lg">
          <DialogHeader><DialogTitle>Gerar Onda de Carregamento</DialogTitle></DialogHeader>
          <div className="space-y-4 py-2">
            <div className="grid grid-cols-2 gap-4">
              <div>
                <label className="block text-xs font-medium text-muted-foreground mb-1.5 uppercase">Box</label>
                <select value={formData.box_id} onChange={(e) => setFormData({ ...formData, box_id: e.target.value })} className={inputClass}>
                  <option value="">Selecione...</option>
                  {boxOptions.map((b) => <option key={b.value} value={b.value}>{b.label}</option>)}
                </select>
              </div>
              <div>
                <label className="block text-xs font-medium text-muted-foreground mb-1.5 uppercase">Rota</label>
                <select value={formData.rota_id} onChange={(e) => setFormData({ ...formData, rota_id: e.target.value })} className={inputClass}>
                  <option value="">Selecione...</option>
                  {rotaOptions.map((r) => <option key={r.value} value={r.value}>{r.label}</option>)}
                </select>
              </div>
            </div>
            <div>
              <label className="block text-xs font-medium text-muted-foreground mb-1.5 uppercase">Veículo</label>
              <select value={formData.veiculo_id} onChange={(e) => setFormData({ ...formData, veiculo_id: e.target.value })} className={inputClass}>
                <option value="">Selecione...</option>
                {veiculoOptions.map((v) => <option key={v.value} value={v.value}>{v.label}</option>)}
              </select>
            </div>
            <div>
              <label className="block text-xs font-medium text-muted-foreground mb-1.5 uppercase">Observação</label>
              <textarea value={formData.observacao} onChange={(e) => setFormData({ ...formData, observacao: e.target.value })} rows={2} className="w-full px-3 py-2 rounded-lg border border-border bg-secondary/40 text-sm text-foreground outline-none focus:border-primary resize-none" />
            </div>
            <div className="p-3 rounded-lg bg-secondary/50 border border-border space-y-1">
              <p className="text-xs text-muted-foreground">{selected.size} documento(s) selecionado(s)</p>
              <p className="text-[11px] text-muted-foreground/80">A prioridade será definida automaticamente pelo Tipo de Saída dos documentos.</p>
            </div>

          </div>
          <DialogFooter>
            <button onClick={() => setShowModal(false)} className="px-4 py-2 rounded-lg text-sm text-muted-foreground hover:text-foreground transition-colors">Cancelar</button>
            <button onClick={handleGenerate} disabled={generating} className="flex items-center gap-2 px-4 py-2 rounded-lg bg-primary text-primary-foreground text-sm font-medium hover:bg-primary/90 disabled:opacity-50 transition-colors">
              {generating && <Loader2 size={14} className="animate-spin" />}
              Gerar Onda
            </button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
      <ImportarPedidoSaidaModal
        isOpen={importOpen}
        onClose={() => setImportOpen(false)}
        onSuccess={() => fetchDocs()}
      />
      <ExcluirDocumentosModal
        isOpen={showExcluir}
        onClose={() => setShowExcluir(false)}
        onSuccess={() => { setSelected(new Set()); fetchDocs(); }}
        documentoIds={Array.from(selected)}
        tipoDocumento="saida"
      />
    </div>
  );
}
