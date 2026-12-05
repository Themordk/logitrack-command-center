import { useState, useEffect, useCallback } from "react";
import { getRouteParam, clearRouteParam } from "@/lib/deepLinkParam";

import { useQuery } from "@tanstack/react-query";
import { supabase } from "@/integrations/supabase/client";
import { useTenant } from "@/contexts/TenantContext";
import { toast } from "sonner";
import { Loader2, ChevronLeft, ChevronRight, Truck, Plus, Eye, Trash2, RefreshCw, Filter } from "lucide-react";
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
  const [selected, setSelected] = useState<Map<string, DocSaida>>(new Map());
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


  // Seleção guarda o documento inteiro: continua valendo ao trocar de página e a barra lista o que foi marcado
  const toggleSelect = (doc: DocSaida) => {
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
    setFormData({ box_id: "", rota_id: "", veiculo_id: "" });
    setShowModal(true);
  };

  const handleGenerate = async () => {
    setGenerating(true);
    try {
      const { data, error } = await (supabase as any).rpc("gerar_onda_separacao", {
        p_tenant_id: tenantId,
        p_empresa_id: empresaId,
        p_usuario_id: usuarioId,
        p_documentos: Array.from(selected.keys()),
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
      limparSelecao();
      fetchDocs();
    } catch (err: any) {
      toast.error(parseError(err, "gerar-onda-separacao").title);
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
    setFiltroTipoSaida("");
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

  const qtdFiltros = [filtroNumero, filtroParceiro, filtroDataInicio, filtroDataFim, filtroTipoSaida].filter(Boolean).length;
  const podeGerar = pode(ACAO.saidaGerarOnda);
  const qtdSel = selected.size;

  return (
    <div className={cn("flex flex-col gap-4 md:flex-1 md:min-h-0", isMobile && !isExcluidos && qtdSel > 0 && ESPACO_BARRA_CELULAR)}>
      <PageHeader
        className="mb-0"
        title={isMobile ? "Documentos de saída" : `Documentos de saída ${isExcluidos ? "excluídos" : "pendentes"}`}
        description={isExcluidos ? "Documentos excluídos, com a ocorrência que registrou a exclusão" : "Selecione pedidos para gerar uma onda de carregamento"}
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
            <BotaoImportarERP evento="importar.documento_saida" onClick={() => setImportOpen(true)} />
            {acoes.excluir && (
              <Button variant="destructive" size="sm" onClick={() => setShowExcluir(true)} disabled={qtdSel === 0}>
                <Trash2 aria-hidden="true" />
                Excluir ({qtdSel})
              </Button>
            )}
            {podeGerar && (
              <Button size="sm" onClick={openModal} disabled={qtdSel === 0}>
                <Truck aria-hidden="true" />
                Gerar onda ({qtdSel})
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
            aria-controls="saidas-filtros"
            onClick={() => setFiltrosAbertos((v) => !v)}
          >
            <Filter aria-hidden="true" />
            Filtros{qtdFiltros > 0 && ` (${qtdFiltros})`}
          </Button>
        )}
        {!isExcluidos && isMobile && (
          <MenuMaisAcoesDocumentos
            evento="importar.documento_saida"
            onAtualizar={atualizarDados}
            atualizando={refreshState !== "idle"}
            onNovo={acoes.criar ? () => setShowCadastro(true) : undefined}
            onImportar={() => setImportOpen(true)}
          />
        )}
      </div>

      {/* Filtros de busca: sempre visíveis no desktop; no celular, recolhidos atrás de "Filtros" */}
      {!isExcluidos && (!isMobile || filtrosAbertos) && (
        <div id="saidas-filtros" className="grid grid-cols-2 gap-3 rounded-lg border border-border bg-card p-3 md:flex md:flex-wrap md:items-end md:p-4">
          <CampoDocumento label="Nº do pedido" htmlFor="filtro-pedido" className="col-span-2 md:w-44">
            <input
              id="filtro-pedido"
              type="text"
              inputMode="numeric"
              placeholder="Número exato"
              title="Busca exata pelo número do pedido"
              value={filtroNumero}
              onChange={(e) => { setFiltroNumero(e.target.value); handleFiltroChange(); }}
              className={CAMPO_FILTRO}
            />
          </CampoDocumento>
          <CampoDocumento label="Parceiro" htmlFor="filtro-parceiro-saida" className="col-span-2 md:w-56">
            <input
              id="filtro-parceiro-saida"
              type="text"
              placeholder="Nome do parceiro"
              value={filtroParceiro}
              onChange={(e) => { setFiltroParceiro(e.target.value); handleFiltroChange(); }}
              className={CAMPO_FILTRO}
            />
          </CampoDocumento>
          <CampoDocumento label="Emissão de" htmlFor="filtro-saida-ini" className="md:w-40">
            <input
              id="filtro-saida-ini"
              type="date"
              value={filtroDataInicio}
              onChange={(e) => { setFiltroDataInicio(e.target.value); handleFiltroChange(); }}
              className={CAMPO_FILTRO}
            />
          </CampoDocumento>
          <CampoDocumento label="Emissão até" htmlFor="filtro-saida-fim" className="md:w-40">
            <input
              id="filtro-saida-fim"
              type="date"
              value={filtroDataFim}
              onChange={(e) => { setFiltroDataFim(e.target.value); handleFiltroChange(); }}
              className={CAMPO_FILTRO}
            />
          </CampoDocumento>
          <CampoDocumento label="Tipo de saída" htmlFor="filtro-tipo-saida" className="col-span-2 md:w-48">
            <select
              id="filtro-tipo-saida"
              value={filtroTipoSaida}
              onChange={(e) => { setFiltroTipoSaida(e.target.value); handleFiltroChange(); }}
              className={CAMPO_FILTRO}
            >
              <option value="">Todos</option>
              {(tiposSaidaQuery.data ?? []).map((t) => (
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
            title={isExcluidos ? "Nenhum documento excluído" : "Nenhum pedido pendente"}
            description={isExcluidos
              ? "Os documentos aparecem aqui quando alguém os exclui, com o motivo registrado."
              : hasFilters
                ? "Nenhum pedido atende aos filtros. Ajuste ou limpe os filtros."
                : "Os pedidos aparecem aqui quando são importados do ERP ou cadastrados."}
          />
        ) : isMobile ? (
          <div className="space-y-2 p-3" data-testid="saidas-cartoes">
            {!isExcluidos && (
              <div className="flex items-center gap-3 px-1">
                <Checkbox id="selecionar-pagina-saida" className="h-5 w-5" checked={paginaToda} onCheckedChange={togglePagina} />
                <label htmlFor="selecionar-pagina-saida" className="text-body-sm text-muted-foreground">Selecionar todos desta página</label>
              </div>
            )}
            {docs.map((doc) => (
              <CartaoDocumento
                key={doc.id}
                rotulo={`Pedido ${doc.numero_pedido}`}
                parceiro={doc.parceiro_nome || "—"}
                metricas={[
                  { label: "Emissão", valor: formatDate(doc.data_emissao) },
                  { label: "SKUs", valor: doc.total_skus ?? 0 },
                ]}
                rodape={<>
                  <span className="font-medium text-foreground">{moedaBR(doc.valor_pedido)}</span>
                  {isExcluidos
                    ? <> · excluído {doc.excluido_em ? formatDateTime(doc.excluido_em) : "—"} por {doc.excluido_por_nome || "—"}</>
                    : <> · {doc.tipo_saida_descricao}</>}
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
                      <Checkbox aria-label="Selecionar todos desta página" checked={paginaToda} onCheckedChange={togglePagina} />
                    </th>
                  )}
                  <th className="px-4 py-2 text-left font-medium">Nº pedido</th>
                  <th className="px-4 py-2 text-left font-medium">Emissão</th>
                  <th className="px-4 py-2 text-left font-medium">Parceiro</th>
                  {!isExcluidos && <th className="px-4 py-2 text-left font-medium">Tipo de saída</th>}
                  <th className="px-4 py-2 text-right font-medium">SKUs</th>
                  <th className="px-4 py-2 text-right font-medium">Valor</th>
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
                        <Checkbox aria-label={`Selecionar pedido ${doc.numero_pedido}`} checked={selected.has(doc.id)} onCheckedChange={() => toggleSelect(doc)} />
                      </td>
                    )}
                    <td className="px-4 py-2 font-mono text-foreground">{doc.numero_pedido}</td>
                    <td className="px-4 py-2 text-muted-foreground tabular-nums">{formatDate(doc.data_emissao)}</td>
                    <td className="px-4 py-2 text-foreground">{doc.parceiro_nome}</td>
                    {!isExcluidos && <td className="px-4 py-2 text-foreground">{doc.tipo_saida_descricao}</td>}
                    <td className="px-4 py-2 text-right tabular-nums text-muted-foreground">{doc.total_skus}</td>
                    <td className="px-4 py-2 text-right tabular-nums text-foreground">{moedaBR(doc.valor_pedido)}</td>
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
                        aria-label={`Ver detalhes do pedido ${doc.numero_pedido}`}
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

      {/* Celular: com pedidos marcados, as ações ficam presas à base da tela */}
      <BarraSelecaoDocumentos
        aberta={isMobile && !isExcluidos && qtdSel > 0}
        qtd={qtdSel}
        onVer={() => setVerSelecionados(true)}
        onLimpar={limparSelecao}
        onExcluir={acoes.excluir ? () => setShowExcluir(true) : undefined}
        acaoPrincipal={podeGerar ? { rotulo: "Gerar onda", icone: <Truck aria-hidden="true" />, onClick: openModal } : undefined}
      />

      <SelecionadosDialog
        aberto={verSelecionados}
        onAbertoChange={setVerSelecionados}
        itens={Array.from(selected.values()).map((d) => ({ id: d.id, rotulo: `Pedido ${d.numero_pedido}`, parceiro: d.parceiro_nome || "—", valor: d.valor_pedido }))}
        onRemover={(id) => { const d = selected.get(id); if (d) toggleSelect(d); }}
        onLimpar={limparSelecao}
      />

      <Dialog open={showModal} onOpenChange={setShowModal}>
        <DialogContent className={cn("sm:max-w-lg", PAINEL_CELULAR)}>
          <DialogHeader>
            <DialogTitle className="text-heading-sm">Gerar onda de carregamento</DialogTitle>
            <DialogDescription>{qtdSel} pedido{qtdSel === 1 ? "" : "s"} selecionado{qtdSel === 1 ? "" : "s"}</DialogDescription>
          </DialogHeader>
          <div className="space-y-4">
            <div className="grid grid-cols-2 gap-3">
              <CampoDocumento label="Box" htmlFor="onda-box">
                <select id="onda-box" value={formData.box_id} onChange={(e) => setFormData({ ...formData, box_id: e.target.value })} className={CAMPO_FORM}>
                  <option value="">Selecione</option>
                  {boxOptions.map((b) => <option key={b.value} value={b.value}>{b.label}</option>)}
                </select>
              </CampoDocumento>
              <CampoDocumento label="Rota" htmlFor="onda-rota">
                <select id="onda-rota" value={formData.rota_id} onChange={(e) => setFormData({ ...formData, rota_id: e.target.value })} className={CAMPO_FORM}>
                  <option value="">Selecione</option>
                  {rotaOptions.map((r) => <option key={r.value} value={r.value}>{r.label}</option>)}
                </select>
              </CampoDocumento>
            </div>
            <CampoDocumento label="Veículo" htmlFor="onda-veiculo">
              <select id="onda-veiculo" value={formData.veiculo_id} onChange={(e) => setFormData({ ...formData, veiculo_id: e.target.value })} className={CAMPO_FORM}>
                <option value="">Selecione</option>
                {veiculoOptions.map((v) => <option key={v.value} value={v.value}>{v.label}</option>)}
              </select>
            </CampoDocumento>
            <p className="text-caption text-muted-foreground">A prioridade da onda vem do tipo de saída dos pedidos.</p>
          </div>
          <DialogFooter className="gap-2">
            <Button variant="outline" onClick={() => setShowModal(false)}>Cancelar</Button>
            <Button onClick={handleGenerate} disabled={generating}>
              {generating && <Loader2 className="animate-spin" aria-hidden="true" />}
              Gerar onda
            </Button>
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
        onSuccess={() => { limparSelecao(); fetchDocs(); }}
        documentoIds={Array.from(selected.keys())}
        tipoDocumento="saida"
      />
    </div>
  );
}
