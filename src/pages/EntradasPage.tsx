import { useState, useEffect, useCallback } from "react";
import { getRouteParam, clearRouteParam } from "@/lib/deepLinkParam";

import { useQuery } from "@tanstack/react-query";
import { supabase } from "@/integrations/supabase/client";
import { useTenant } from "@/contexts/TenantContext";
import { toast } from "sonner";
import { Loader2, ChevronLeft, ChevronRight, Truck, Plus, Eye, Trash2, RefreshCw, Filter } from "lucide-react";
import { CadastroDocEntradaPage } from "./CadastroDocEntradaPage";
import { DocEntradaDetalhePage } from "./DocEntradaDetalhePage";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle, DialogFooter } from "@/components/ui/dialog";
import { Checkbox } from "@/components/ui/checkbox";
import { Skeleton } from "@/components/ui/skeleton";
import { EmptyState, ESPACO_BARRA_CELULAR, PageHeader, PAINEL_CELULAR, StatusPill } from "@/components/ds";
import {
  BarraSelecaoDocumentos, CampoDocumento, CartaoDocumento, MenuMaisAcoesDocumentos, SelecionadosDialog,
} from "@/components/documentos/documentoCelular";
import { CAMPO_FILTRO, CAMPO_FORM, moedaBR } from "@/components/documentos/documentoFormato";
import { useIsMobile } from "@/hooks/use-mobile";
import { cn } from "@/lib/utils";
import { BotaoImportarERP } from "@/components/erp/ImportarDoERPModal";
import { useRefreshCooldown } from "@/hooks/useRefreshCooldown";
import { ImportarNfeChaveModal } from "@/components/erp/ImportarNfeChaveModal";
import { ExcluirDocumentosModal } from "@/components/documentos/ExcluirDocumentosModal";
import { formatDate, formatDateTime } from "@/utils/dateTime";
import { parseError } from "@/lib/errorMapper";
import { useAcoesCadastro } from "@/lib/acoesCadastro";
import { Button } from "@/components/ui/button";
import { ACAO, usePodeExecutar } from "@/lib/acoesOperacao";



interface DocEntry {
  id: string;
  numero_nota: string;
  data_emissao: string;
  parceiro_id: string;
  tipo_entrada_id: string;
  valor_total_nota: number;
  qtd_volume: number | null;
  parceiro_nome?: string;
  total_skus?: number;
  tipo_entrada_descricao?: string;
  excluido_em?: string | null;
  excluido_por_nome?: string | null;
}

export function EntradasPage() {
  const { tenantId, empresaId, armazemId, usuarioId, empresaVersion } = useTenant();
  const pode = usePodeExecutar();
  const acoes = useAcoesCadastro("web.atividades.entradas");
  const [selected, setSelected] = useState<Map<string, DocEntry>>(new Map());
  const [page, setPage] = useState(1);
  const pageSize = 20;
  const [aba, setAba] = useState<"pendentes" | "excluidos">("pendentes");
  const isExcluidos = aba === "excluidos";
  const [showExcluir, setShowExcluir] = useState(false);
  const [showCadastro, setShowCadastro] = useState(false);
  const [detalheId, setDetalheId] = useState<string | null>(null);
  const [importOpen, setImportOpen] = useState(false);
  const [verSelecionados, setVerSelecionados] = useState(false);
  const [filtrosAbertos, setFiltrosAbertos] = useState(false);
  const isMobile = useIsMobile();

  // Filtros
  const [filtroNumero, setFiltroNumero] = useState("");
  const [filtroParceiro, setFiltroParceiro] = useState("");
  const [filtroDataInicio, setFiltroDataInicio] = useState("");
  const [filtroDataFim, setFiltroDataFim] = useState("");
  const [filtroTipoEntrada, setFiltroTipoEntrada] = useState("");

  // Limpa página ao mudar filtro
  const handleFiltroChange = useCallback(() => { setPage(1); }, []);


  // Modal state
  const [showModal, setShowModal] = useState(false);
  const [boxes, setBoxes] = useState<{ id: string; descricao: string }[]>([]);
  const [armazens, setArmazens] = useState<{ id: string; descricao: string }[]>([]);
  const [formData, setFormData] = useState({
    box_id: "",
    armazem_id: "",
    placa_veiculo: "",
    valor_descarga: "",
    confirma_volume: true,
    crossdocking: false,
    observacao: "",
  });
  const [generating, setGenerating] = useState(false);

  useEffect(() => { setPage(1); }, [empresaId, armazemId]);

  // Deep-link: /atividades/entradas?detalhe=<uuid> abre direto o detalhe
  const [origemDetalhe, setOrigemDetalhe] = useState<string | null>(null);
  const [movimentoOrigem, setMovimentoOrigem] = useState<string | null>(null);
  useEffect(() => {
    const lerDeepLink = () => {
      const detalheParam = getRouteParam("detalhe") || getRouteParam("documento_id");
      if (!detalheParam) return;
      setOrigemDetalhe(getRouteParam("origem"));
      setMovimentoOrigem(getRouteParam("movimento"));
      setDetalheId(detalheParam);
      ["detalhe", "documento_id", "origem", "movimento"].forEach(clearRouteParam);
    };
    lerDeepLink();
    window.addEventListener("hashchange", lerDeepLink);
    return () => window.removeEventListener("hashchange", lerDeepLink);
  }, []);


  const listQuery = useQuery({
    queryKey: ["entradas-lista", aba, tenantId, empresaId, armazemId, page, filtroNumero, filtroParceiro, filtroDataInicio, filtroDataFim, filtroTipoEntrada],
    queryFn: async () => {
      const from = (page - 1) * pageSize;
      const to = from + pageSize - 1;
      let query = (supabase as any)
        .from("documento_entrada")
        .select(
          `id, numero_nota, data_emissao, parceiro_id, tipo_entrada_id, valor_total_nota, qtd_volume,
           excluido_em, excluido_por,
           parceiro:parceiro_id${filtroParceiro ? "!inner" : ""} ( razaosocial ),
           tipo_entrada:tipo_entrada_id ( descricao ),
           itens:documento_entrada_item ( count )`,
          { count: "exact" }
        )
        .eq("tenant_id", tenantId)
        .eq("empresa_id", empresaId)
        .eq("status", isExcluidos ? 99 : 0)
        .order(isExcluidos ? "excluido_em" : "data_emissao", { ascending: false })
        .range(from, to);

      if (armazemId) query = query.or(`armazem_id.eq.${armazemId},armazem_id.is.null`);

      if (filtroNumero) query = query.ilike("numero_nota", `%${filtroNumero}%`);
      if (filtroParceiro) query = query.ilike("parceiro.razaosocial", `%${filtroParceiro}%`);
      if (filtroDataInicio) query = query.gte("data_emissao", filtroDataInicio);
      if (filtroDataFim) query = query.lte("data_emissao", filtroDataFim + "T23:59:59");
      if (filtroTipoEntrada) query = query.eq("tipo_entrada_id", filtroTipoEntrada);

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

      const enriched: DocEntry[] = (data || []).map((doc: any) => ({
        id: doc.id,
        numero_nota: doc.numero_nota,
        data_emissao: doc.data_emissao,
        parceiro_id: doc.parceiro_id,
        tipo_entrada_id: doc.tipo_entrada_id,
        valor_total_nota: doc.valor_total_nota,
        qtd_volume: doc.qtd_volume,
        parceiro_nome: doc.parceiro?.razaosocial || "—",
        tipo_entrada_descricao: doc.tipo_entrada?.descricao || "—",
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

  const tiposEntradaQuery = useQuery({
    queryKey: ["entradas-tipos-entrada", tenantId, empresaId, empresaVersion],
    queryFn: async () => {
      const { data, error } = await (supabase as any)
        .from("tipo_entrada").select("id, descricao")
        .eq("tenant_id", tenantId).eq("empresa_id", empresaId).eq("ativo", true).order("descricao");
      if (error) throw error;
      return (data || []) as { id: string; descricao: string }[];
    },
    enabled: !!tenantId && !!empresaId,
  });

  useEffect(() => {
    if (listQuery.error) toast.error(`Erro: ${(listQuery.error as Error).message}`);
  }, [listQuery.error]);


  // Seleção guarda o documento inteiro: continua valendo ao trocar de página e a barra lista o que foi marcado
  const toggleSelect = (doc: DocEntry) => {
    setSelected((prev) => {
      const next = new Map(prev);
      if (next.has(doc.id)) next.delete(doc.id);
      else next.set(doc.id, doc);
      return next;
    });
  };

  const paginaToda = docs.length > 0 && docs.every((d) => selected.has(d.id));
  const togglePagina = () => {
    setSelected((prev) => {
      const next = new Map(prev);
      if (paginaToda) docs.forEach((d) => next.delete(d.id));
      else docs.forEach((d) => next.set(d.id, d));
      return next;
    });
  };
  const limparSelecao = () => setSelected(new Map());

  const openModal = async () => {
    // Fetch boxes (filtra por armazém ativo se houver) e armazens (por empresa ativa) em paralelo
    let boxQuery = (supabase as any)
      .from("box")
      .select("id, descricao, armazem_id")
      .eq("tenant_id", tenantId)
      .eq("ativo", true)
      .order("descricao");
    if (armazemId) boxQuery = boxQuery.eq("armazem_id", armazemId);

    const [boxRes, armRes] = await Promise.all([
      boxQuery,
      (supabase as any)
        .from("armazem")
        .select("id, descricao")
        .eq("tenant_id", tenantId)
        .eq("empresa_id", empresaId)
        .eq("ativo", true)
        .order("descricao"),
    ]);
    if (boxRes.error) toast.error(`Erro ao carregar boxes: ${boxRes.error.message}`);
    setBoxes(boxRes.data || []);
    setArmazens(armRes.data || []);
    setFormData({
      box_id: "",
      armazem_id: armazemId || "",
      placa_veiculo: "",
      valor_descarga: "",
      confirma_volume: true,
      crossdocking: false,
      observacao: "",
    });
    setShowModal(true);
  };

  const handleGenerate = async () => {
    if (!formData.box_id) { toast.error("Selecione um Box."); return; }
    setGenerating(true);
    try {
      const { data, error } = await (supabase as any).rpc("gerar_movimento_entrada", {
        p_tenant_id: tenantId,
        p_usuario_id: usuarioId,
        p_documento_entrada_ids: Array.from(selected.keys()),
        p_box_id: formData.box_id,
        p_armazem_id: formData.armazem_id || armazemId || null,
        p_placa_veiculo: formData.placa_veiculo || null,
        p_valor_descarga: formData.valor_descarga ? parseFloat(formData.valor_descarga) : null,
        p_confirma_volume: formData.confirma_volume,
        p_crossdocking: formData.crossdocking,
        p_observacao: formData.observacao || null,
      });
      if (error) throw error;
      if (!data?.sucesso) {
        toast.error(parseError(data, "gerar-movimento-entrada").title);
        return;
      }
      toast.success(data.mensagem || "Movimento de entrada gerado com sucesso!");
      setShowModal(false);
      limparSelecao();
      fetchDocs();
    } catch (err: any) {
      toast.error(parseError(err, "gerar-movimento-entrada").title);
    } finally {
      setGenerating(false);
    }
  };

  const totalPages = Math.ceil(total / pageSize);

  const clearFilters = () => {
    setFiltroNumero("");
    setFiltroParceiro("");
    setFiltroDataInicio("");
    setFiltroDataFim("");
    setFiltroTipoEntrada("");
    setPage(1);
  };

  const hasFilters = filtroNumero || filtroParceiro || filtroDataInicio || filtroDataFim || filtroTipoEntrada;

  if (showCadastro) {
    return <CadastroDocEntradaPage onBack={() => { setShowCadastro(false); fetchDocs(); }} />;
  }

  if (detalheId) {
    return <DocEntradaDetalhePage
        documentoId={detalheId}
        backLabel={origemDetalhe === "mov-entrada" ? "Voltar para o movimento" : undefined}
        onBack={() => {
          if (origemDetalhe === "mov-entrada" && movimentoOrigem) {
            const mov = movimentoOrigem;
            setOrigemDetalhe(null);
            setMovimentoOrigem(null);
            window.location.hash = `#/atividades/movimentos?movimento=${mov}`;
            return;
          }
          setOrigemDetalhe(null);
          setMovimentoOrigem(null);
          setDetalheId(null);
          fetchDocs();
        }}
      />;
  }

  const qtdFiltros = [filtroNumero, filtroParceiro, filtroDataInicio, filtroDataFim, filtroTipoEntrada].filter(Boolean).length;
  const podeGerar = pode(ACAO.entradaGerarMovimento);
  const qtdSel = selected.size;
  const moeda = moedaBR;

  return (
    <div className={cn("flex flex-col gap-4 md:flex-1 md:min-h-0", isMobile && !isExcluidos && qtdSel > 0 && ESPACO_BARRA_CELULAR)}>
      <PageHeader
        className="mb-0"
        title={isMobile ? "Documentos de entrada" : `Documentos de entrada ${isExcluidos ? "excluídos" : "pendentes"}`}
        description={isExcluidos ? "Documentos excluídos, com a ocorrência que registrou a exclusão" : "Selecione documentos para gerar um movimento de entrada"}
        actions={!isExcluidos && !isMobile && (
          <>
            <Button variant="outline" size="sm" onClick={atualizarDados} disabled={refreshState !== "idle"}>
              <RefreshCw className={cn(refreshState === "loading" && "animate-spin")} aria-hidden="true" />
              Atualizar
            </Button>
            {acoes.criar && (
              <Button variant="outline" size="sm" onClick={() => setShowCadastro(true)}>
                <Plus aria-hidden="true" />
                Novo documento
              </Button>
            )}
            <BotaoImportarERP evento="importar.documento_entrada" onClick={() => setImportOpen(true)} />
            {acoes.excluir && (
              <Button variant="destructive" size="sm" onClick={() => setShowExcluir(true)} disabled={qtdSel === 0}>
                <Trash2 aria-hidden="true" />
                Excluir ({qtdSel})
              </Button>
            )}
            {podeGerar && (
              <Button size="sm" onClick={openModal} disabled={qtdSel === 0}>
                <Truck aria-hidden="true" />
                Gerar movimento ({qtdSel})
              </Button>
            )}
          </>
        )}
      />

      <div className="flex flex-wrap items-center gap-2">
        <div className="flex items-center gap-1" role="group" aria-label="Situação dos documentos">
          {(["pendentes", "excluidos"] as const).map((t) => (
            <Button
              key={t}
              size="sm"
              variant={aba === t ? "secondary" : "ghost"}
              aria-pressed={aba === t}
              onClick={() => { setAba(t); setPage(1); limparSelecao(); }}
            >
              {t === "pendentes" ? "Pendentes" : "Excluídos"}
            </Button>
          ))}
        </div>
        {!isExcluidos && isMobile && (
          <Button
            variant="outline"
            size="sm"
            className="ml-auto"
            aria-expanded={filtrosAbertos}
            aria-controls="entradas-filtros"
            onClick={() => setFiltrosAbertos((v) => !v)}
          >
            <Filter aria-hidden="true" />
            Filtros{qtdFiltros > 0 && ` (${qtdFiltros})`}
          </Button>
        )}
        {!isExcluidos && isMobile && (
          <MenuMaisAcoesDocumentos
            evento="importar.documento_entrada"
            onAtualizar={atualizarDados}
            atualizando={refreshState !== "idle"}
            onNovo={acoes.criar ? () => setShowCadastro(true) : undefined}
            onImportar={() => setImportOpen(true)}
          />
        )}
      </div>

      {/* Filtros de busca: sempre visíveis no desktop; no celular, recolhidos atrás de "Filtros" */}
      {!isExcluidos && (!isMobile || filtrosAbertos) && (
        <div id="entradas-filtros" className="grid grid-cols-2 gap-3 rounded-lg border border-border bg-card p-3 md:flex md:flex-wrap md:items-end md:p-4">
          <CampoDocumento label="Nº do documento" htmlFor="filtro-numero" className="col-span-2 md:w-44">
            <input
              id="filtro-numero"
              type="text"
              inputMode="numeric"
              placeholder="Buscar por número"
              value={filtroNumero}
              onChange={(e) => { setFiltroNumero(e.target.value); handleFiltroChange(); }}
              className={CAMPO_FILTRO}
            />
          </CampoDocumento>
          <CampoDocumento label="Parceiro" htmlFor="filtro-parceiro" className="col-span-2 md:w-56">
            <input
              id="filtro-parceiro"
              type="text"
              placeholder="Nome do parceiro"
              value={filtroParceiro}
              onChange={(e) => { setFiltroParceiro(e.target.value); handleFiltroChange(); }}
              className={CAMPO_FILTRO}
            />
          </CampoDocumento>
          <CampoDocumento label="Emissão de" htmlFor="filtro-data-ini" className="md:w-40">
            <input
              id="filtro-data-ini"
              type="date"
              value={filtroDataInicio}
              onChange={(e) => { setFiltroDataInicio(e.target.value); handleFiltroChange(); }}
              className={CAMPO_FILTRO}
            />
          </CampoDocumento>
          <CampoDocumento label="Emissão até" htmlFor="filtro-data-fim" className="md:w-40">
            <input
              id="filtro-data-fim"
              type="date"
              value={filtroDataFim}
              onChange={(e) => { setFiltroDataFim(e.target.value); handleFiltroChange(); }}
              className={CAMPO_FILTRO}
            />
          </CampoDocumento>
          <CampoDocumento label="Tipo de entrada" htmlFor="filtro-tipo-entrada" className="col-span-2 md:w-48">
            <select
              id="filtro-tipo-entrada"
              value={filtroTipoEntrada}
              onChange={(e) => { setFiltroTipoEntrada(e.target.value); handleFiltroChange(); }}
              className={CAMPO_FILTRO}
            >
              <option value="">Todos</option>
              {(tiposEntradaQuery.data ?? []).map((t) => (
                <option key={t.id} value={t.id}>{t.descricao}</option>
              ))}
            </select>
          </CampoDocumento>
          {hasFilters && (
            <Button variant="ghost" size="sm" className="col-span-2 md:col-span-1" onClick={clearFilters}>
              Limpar filtros
            </Button>
          )}
        </div>
      )}

      <div className="flex flex-col overflow-hidden rounded-lg border border-border bg-card md:flex-1 md:min-h-0">
        {loading ? (
          <div className="space-y-2 p-3" aria-busy="true" aria-label="Carregando documentos">
            {Array.from({ length: 6 }).map((_, i) => <Skeleton key={i} className={isMobile ? "h-28 w-full" : "h-9 w-full"} />)}
          </div>
        ) : docs.length === 0 ? (
          <EmptyState
            title={isExcluidos ? "Nenhum documento excluído" : "Nenhum documento pendente"}
            description={isExcluidos
              ? "Os documentos aparecem aqui quando alguém os exclui, com o motivo registrado."
              : hasFilters
                ? "Nenhum documento atende aos filtros. Ajuste ou limpe os filtros."
                : "Os documentos aparecem aqui quando são importados do ERP ou cadastrados."}
          />
        ) : isMobile ? (
          <div className="space-y-2 p-3" data-testid="entradas-cartoes">
            {!isExcluidos && (
              <div className="flex items-center gap-3 px-1">
                <Checkbox
                  id="selecionar-pagina"
                  className="h-5 w-5"
                  checked={paginaToda}
                  onCheckedChange={togglePagina}
                />
                <label htmlFor="selecionar-pagina" className="text-body-sm text-muted-foreground">Selecionar todos desta página</label>
              </div>
            )}
            {docs.map((doc) => (
              <CartaoDocumento
                key={doc.id}
                rotulo={`NF ${doc.numero_nota}`}
                parceiro={doc.parceiro_nome || "—"}
                metricas={[
                  { label: "Emissão", valor: formatDate(doc.data_emissao) },
                  { label: "SKUs", valor: doc.total_skus ?? 0 },
                  { label: "Volumes", valor: doc.qtd_volume ?? "—" },
                ]}
                rodape={<>
                  <span className="font-medium text-foreground">{moeda(doc.valor_total_nota)}</span> · {doc.tipo_entrada_descricao}
                  {isExcluidos && <> · excluído {doc.excluido_em ? formatDateTime(doc.excluido_em) : "—"} por {doc.excluido_por_nome || "—"}</>}
                </>}
                excluido={isExcluidos}
                selecionado={selected.has(doc.id)}
                onSelecionar={() => toggleSelect(doc)}
                onVer={() => setDetalheId(doc.id)}
              />
            ))}
          </div>
        ) : (
          <div className="flex-1 min-h-0 overflow-auto">
            <table className="w-full text-body-sm">
              <thead className="sticky top-0 z-10 bg-muted">
                <tr className="border-b border-border text-caption text-muted-foreground">
                  {!isExcluidos && (
                    <th className="w-10 px-4 py-2 text-left">
                      <Checkbox
                        aria-label="Selecionar todos desta página"
                        checked={paginaToda}
                        onCheckedChange={togglePagina}
                      />
                    </th>
                  )}
                  <th className="px-4 py-2 text-left font-medium">Nº nota</th>
                  <th className="px-4 py-2 text-left font-medium">Emissão</th>
                  <th className="px-4 py-2 text-left font-medium">Parceiro</th>
                  <th className="px-4 py-2 text-left font-medium">Tipo de entrada</th>
                  <th className="px-4 py-2 text-right font-medium">SKUs</th>
                  <th className="px-4 py-2 text-right font-medium">Volumes</th>
                  <th className="px-4 py-2 text-right font-medium">Valor total</th>
                  {isExcluidos && (
                    <>
                      <th className="px-4 py-2 text-left font-medium">Excluído em</th>
                      <th className="px-4 py-2 text-left font-medium">Excluído por</th>
                      <th className="px-4 py-2 text-center font-medium">Situação</th>
                    </>
                  )}
                  <th className="w-16 px-4 py-2 text-center font-medium"><span className="sr-only">Ações</span></th>
                </tr>
              </thead>
              <tbody>
                {docs.map((doc) => (
                  <tr
                    key={doc.id}
                    className={cn("border-b border-border transition-colors hover:bg-muted/50", !isExcluidos && "cursor-pointer", selected.has(doc.id) && "bg-primary/5")}
                    onClick={() => { if (!isExcluidos) toggleSelect(doc); }}
                  >
                    {!isExcluidos && (
                      <td className="px-4 py-2" onClick={(e) => e.stopPropagation()}>
                        <Checkbox
                          aria-label={`Selecionar NF ${doc.numero_nota}`}
                          checked={selected.has(doc.id)}
                          onCheckedChange={() => toggleSelect(doc)}
                        />
                      </td>
                    )}
                    <td className="px-4 py-2 font-mono text-foreground">{doc.numero_nota}</td>
                    <td className="px-4 py-2 text-muted-foreground tabular-nums">{formatDate(doc.data_emissao)}</td>
                    <td className="px-4 py-2 text-foreground">{doc.parceiro_nome}</td>
                    <td className="px-4 py-2 text-foreground">{doc.tipo_entrada_descricao}</td>
                    <td className="px-4 py-2 text-right tabular-nums text-muted-foreground">{doc.total_skus}</td>
                    <td className="px-4 py-2 text-right tabular-nums text-muted-foreground">{doc.qtd_volume ?? "—"}</td>
                    <td className="px-4 py-2 text-right tabular-nums text-foreground">{moeda(doc.valor_total_nota)}</td>
                    {isExcluidos && (
                      <>
                        <td className="px-4 py-2 text-muted-foreground tabular-nums">{doc.excluido_em ? formatDateTime(doc.excluido_em) : "—"}</td>
                        <td className="px-4 py-2 text-muted-foreground">{doc.excluido_por_nome || "—"}</td>
                        <td className="px-4 py-2 text-center"><StatusPill tone="neutral">Excluído</StatusPill></td>
                      </>
                    )}
                    <td className="px-4 py-2 text-center">
                      <Button
                        variant="ghost"
                        size="icon"
                        className="h-8 w-8 text-muted-foreground"
                        aria-label={`Ver detalhes da NF ${doc.numero_nota}`}
                        title="Ver detalhes"
                        onClick={(e) => { e.stopPropagation(); setDetalheId(doc.id); }}
                      >
                        <Eye aria-hidden="true" />
                      </Button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}

        <div className="flex flex-wrap items-center justify-between gap-2 border-t border-border px-3 py-2 md:px-4">
          <span className="text-caption text-muted-foreground tabular-nums">
            {total} documento{total === 1 ? "" : "s"}{hasFilters ? " (filtrado)" : ""}
            {!isMobile && qtdSel > 0 && (
              <>
                {" · "}{qtdSel} selecionado{qtdSel === 1 ? "" : "s"}{" "}
                <Button variant="link" size="sm" className="h-auto px-1" onClick={() => setVerSelecionados(true)}>Ver</Button>
                <Button variant="link" size="sm" className="h-auto px-1" onClick={limparSelecao}>Limpar</Button>
              </>
            )}
          </span>
          <div className="flex items-center gap-1">
            <Button variant="ghost" size={isMobile ? "sm" : "icon"} className={cn(!isMobile && "h-8 w-8")}
              onClick={() => setPage((p) => Math.max(1, p - 1))} disabled={page === 1} aria-label="Página anterior">
              <ChevronLeft aria-hidden="true" />{isMobile && "Anterior"}
            </Button>
            <span className="px-2 text-caption text-muted-foreground tabular-nums">{page} / {Math.max(1, totalPages)}</span>
            <Button variant="ghost" size={isMobile ? "sm" : "icon"} className={cn(!isMobile && "h-8 w-8")}
              onClick={() => setPage((p) => Math.min(totalPages, p + 1))} disabled={page >= totalPages} aria-label="Próxima página">
              {isMobile && "Próxima"}<ChevronRight aria-hidden="true" />
            </Button>
          </div>
        </div>
      </div>

      {/* Celular: com documentos marcados, as ações ficam presas à base da tela */}
      <BarraSelecaoDocumentos
        aberta={isMobile && !isExcluidos && qtdSel > 0}
        qtd={qtdSel}
        onVer={() => setVerSelecionados(true)}
        onLimpar={limparSelecao}
        onExcluir={acoes.excluir ? () => setShowExcluir(true) : undefined}
        acaoPrincipal={podeGerar ? { rotulo: "Gerar movimento", icone: <Truck aria-hidden="true" />, onClick: openModal } : undefined}
      />

      <SelecionadosDialog
        aberto={verSelecionados}
        onAbertoChange={setVerSelecionados}
        itens={Array.from(selected.values()).map((d) => ({ id: d.id, rotulo: `NF ${d.numero_nota}`, parceiro: d.parceiro_nome || "—", valor: d.valor_total_nota }))}
        onRemover={(id) => { const d = selected.get(id); if (d) toggleSelect(d); }}
        onLimpar={limparSelecao}
      />

      {/* Modal Gerar Movimento */}
      <Dialog open={showModal} onOpenChange={setShowModal}>
        <DialogContent className={cn("sm:max-w-lg", PAINEL_CELULAR)}>
          <DialogHeader>
            <DialogTitle className="text-heading-sm">Gerar movimento de entrada</DialogTitle>
            <DialogDescription>{qtdSel} documento{qtdSel === 1 ? "" : "s"} selecionado{qtdSel === 1 ? "" : "s"}</DialogDescription>
          </DialogHeader>
          <div className="space-y-4">
            <CampoDocumento label="Box *" htmlFor="gerar-box">
              <select
                id="gerar-box"
                value={formData.box_id}
                onChange={(e) => setFormData({ ...formData, box_id: e.target.value })}
                className={CAMPO_FORM}
              >
                <option value="">Selecione</option>
                {boxes.map((b) => <option key={b.id} value={b.id}>{b.descricao}</option>)}
              </select>
            </CampoDocumento>
            <CampoDocumento label="Armazém" htmlFor="gerar-armazem">
              <select
                id="gerar-armazem"
                value={formData.armazem_id}
                onChange={(e) => setFormData({ ...formData, armazem_id: e.target.value })}
                className={CAMPO_FORM}
              >
                <option value="">Selecione</option>
                {armazens.map((a) => <option key={a.id} value={a.id}>{a.descricao}</option>)}
              </select>
            </CampoDocumento>
            <div className="grid grid-cols-2 gap-3">
              <CampoDocumento label="Placa do veículo" htmlFor="gerar-placa">
                <input
                  id="gerar-placa"
                  value={formData.placa_veiculo}
                  onChange={(e) => setFormData({ ...formData, placa_veiculo: e.target.value })}
                  placeholder="ABC-1234"
                  autoCapitalize="characters"
                  className={cn(CAMPO_FORM, "font-mono uppercase")}
                />
              </CampoDocumento>
              <CampoDocumento label="Valor da descarga" htmlFor="gerar-descarga">
                <input
                  id="gerar-descarga"
                  type="number"
                  inputMode="decimal"
                  step="0.01"
                  value={formData.valor_descarga}
                  onChange={(e) => setFormData({ ...formData, valor_descarga: e.target.value })}
                  placeholder="0,00"
                  className={cn(CAMPO_FORM, "tabular-nums")}
                />
              </CampoDocumento>
            </div>
            <div className="flex flex-wrap items-center gap-x-6 gap-y-3">
              <label className="flex min-h-9 cursor-pointer items-center gap-2 text-body text-foreground">
                <Checkbox className="h-5 w-5" checked={formData.confirma_volume} onCheckedChange={(v) => setFormData({ ...formData, confirma_volume: v === true })} />
                Confirma volume
              </label>
              <label className="flex min-h-9 cursor-pointer items-center gap-2 text-body text-foreground">
                <Checkbox className="h-5 w-5" checked={formData.crossdocking} onCheckedChange={(v) => setFormData({ ...formData, crossdocking: v === true })} />
                Crossdocking
              </label>
            </div>
            <CampoDocumento label="Observação" htmlFor="gerar-observacao">
              <textarea
                id="gerar-observacao"
                value={formData.observacao}
                onChange={(e) => setFormData({ ...formData, observacao: e.target.value })}
                rows={3}
                className="w-full resize-none rounded-md border border-input bg-background px-3 py-2 text-body text-foreground outline-none focus-visible:ring-2 focus-visible:ring-ring"
              />
            </CampoDocumento>
          </div>
          <DialogFooter className="gap-2">
            <Button variant="outline" onClick={() => setShowModal(false)}>Cancelar</Button>
            <Button onClick={handleGenerate} disabled={generating || !formData.box_id}>
              {generating && <Loader2 className="animate-spin" aria-hidden="true" />}
              Gerar movimento
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
      <ImportarNfeChaveModal
        isOpen={importOpen}
        onClose={() => setImportOpen(false)}
        onSuccess={() => fetchDocs()}
      />
      <ExcluirDocumentosModal
        isOpen={showExcluir}
        onClose={() => setShowExcluir(false)}
        onSuccess={() => { limparSelecao(); fetchDocs(); }}
        documentoIds={Array.from(selected.keys())}
        tipoDocumento="entrada"
      />
    </div>
  );
}
