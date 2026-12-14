import { useState, useEffect, useMemo, useRef, type ReactNode } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { supabase } from "@/integrations/supabase/client";
import { useTenant } from "@/contexts/TenantContext";
import { usePermissions } from "@/contexts/PermissionsContext";
import { toast } from "sonner";
import { Loader2, Info, Search, Check } from "lucide-react";
import { cn } from "@/lib/utils";
import { parseError } from "@/lib/errorMapper";
import { Button } from "@/components/ui/button";
import { Label } from "@/components/ui/label";
import { Switch } from "@/components/ui/switch";
import { BarraAcoesCelular, ESPACO_BARRA_CELULAR, PageHeader, SectionCard, fmtNumero } from "@/components/ds";
import { useIsMobile } from "@/hooks/use-mobile";
import {
  MODALIDADE_OPCOES, PERMISSAO_CRIAR_LIVRE, TEXTO_LIVRE, contadoPorEndereco, ehLivre, paramsApuracao, temEscopoDeProduto,
  textoContagemPorEndereco, toleranciaValida,
} from "@/modules/inventario/novoInventarioApuracao";
import { MODALIDADE_ROTULO, type ModalidadeApuracao } from "@/modules/inventario/inventarioEndereco.service";
import { formatDate } from "@/utils/dateTime";
import { CRITERIO_ROTATIVO_OPTIONS, CRITERIO_LABELS, type CriterioRotativo } from "@/modules/inventario/criterios";

const TIPO_OPTIONS = [
  { value: "GERAL", label: "Geral" },
  { value: "LIVRE", label: "Livre" },
  { value: "ROTATIVO", label: "Rotativo" },
  { value: "ZONA", label: "Por zona" },
  { value: "ENDERECO", label: "Por endereço" },
  { value: "PRODUTO", label: "Por produto" },
  { value: "GRUPO_PRODUTO", label: "Por grupo de produto" },
  { value: "SUBGRUPO_PRODUTO", label: "Por subgrupo de produto" },
] as const;
type Tipo = typeof TIPO_OPTIONS[number]["value"] | "";

const PERIODO_OPTIONS = [
  { value: "HOJE", label: "Data atual" },
  { value: "ONTEM", label: "Dia anterior" },
  { value: "7D", label: "Última semana" },
  { value: "15D", label: "Últimos 15 dias" },
  { value: "30D", label: "Último mês" },
] as const;
type PeriodoOpt = typeof PERIODO_OPTIONS[number]["value"];

// Retorna { inicio, fim } em ISO YYYY-MM-DD no fuso America/Fortaleza.
function todayFortaleza(): Date {
  const parts = new Intl.DateTimeFormat("en-CA", {
    timeZone: "America/Fortaleza",
    year: "numeric", month: "2-digit", day: "2-digit",
  }).formatToParts(new Date());
  const y = parts.find(p => p.type === "year")?.value ?? "1970";
  const m = parts.find(p => p.type === "month")?.value ?? "01";
  const d = parts.find(p => p.type === "day")?.value ?? "01";
  return new Date(`${y}-${m}-${d}T00:00:00-03:00`);
}
function toISODate(d: Date): string {
  return new Intl.DateTimeFormat("en-CA", {
    timeZone: "America/Fortaleza",
    year: "numeric", month: "2-digit", day: "2-digit",
  }).format(d);
}
function resolvePeriodo(opt: PeriodoOpt): { inicio: string; fim: string } {
  const fim = todayFortaleza();
  const inicio = new Date(fim);
  switch (opt) {
    case "HOJE":  break;
    case "ONTEM": inicio.setDate(inicio.getDate() - 1); fim.setDate(fim.getDate() - 1); break;
    case "7D":    inicio.setDate(inicio.getDate() - 6); break;
    case "15D":   inicio.setDate(inicio.getDate() - 14); break;
    case "30D":   inicio.setDate(inicio.getDate() - 29); break;
  }
  return { inicio: toISODate(inicio), fim: toISODate(fim) };
}

const ERROR_MAP: Record<string, string> = {
  TIPO_TAREFA_NAO_CONFIGURADO: "Tipo de execução não configurado. Acesse Configurações > Inventário.",
  ESCOPO_ZONA_OBRIGATORIO: "Selecione uma zona de atividade.",
  ESCOPO_ENDERECO_OBRIGATORIO: "Selecione um endereço.",
  ESCOPO_PRODUTO_OBRIGATORIO: "Selecione um produto.",
  ESCOPO_GRUPO_OBRIGATORIO: "Selecione um grupo de produto.",
  CRITERIO_ROTATIVO_OBRIGATORIO: "Selecione o critério do inventário rotativo.",
  SEM_ITENS_ELEGIVEIS: "Nenhum item elegível para este inventário. Ajuste o critério ou o período de análise e tente novamente.",
  CRITERIO_DESCONTINUADO: "Este critério não está mais disponível. Escolha Saídas, Cortes, Cancelamentos ou Devoluções do período.",
  PERIODO_INVALIDO: "Período de análise inválido. A data inicial deve ser anterior ou igual à data final.",
  ARMAZEM_OBRIGATORIO: "Armazém não identificado. Recarregue a página.",
  TENANT_OBRIGATORIO: "Empresa não identificada. Recarregue a página.",
  INVENTARIO_NAO_ENCONTRADO: "Inventário não encontrado.",
  INVENTARIO_STATUS_INVALIDO: "Inventário em status inválido para gerar tarefas.",
  LOOP_SEM_PROGRESSO: "Geração de tarefas não avançou. Verifique os filtros e tente novamente.",
  PERIODO_OBRIGATORIO: "Selecione o período de análise.",
  CONTEXTO_TENANT_INVALIDO: "Sua sessão não pertence ao tenant selecionado. Entre novamente pelo endereço correto.",
  EMPRESA_INVALIDA: "A empresa selecionada não pertence ao contexto atual ou está inativa.",
  ARMAZEM_INVALIDO: "O armazém selecionado não pertence à empresa atual ou está inativo.",
  USUARIO_INVALIDO: "O usuário da sessão não está vinculado à empresa selecionada.",
  ERRO_DESCONHECIDO: "Ocorreu um erro inesperado.",
};

// RPCs retornam { sucesso: boolean, codigo?: string, ... } — converte falha em throw.
/** Recusa de regra devolvida pelo banco ({sucesso:false, codigo, mensagem}). */
class ErroNegocioInventario extends Error {
  constructor(public codigo: string, public mensagemServidor?: string) {
    super(codigo);
  }
}

const unwrap = (data: any) => {
  const j = Array.isArray(data) ? data[0] : data;
  if (j && j.sucesso === false) throw new ErroNegocioInventario(j.codigo || "ERRO_DESCONHECIDO", j.mensagem || undefined);
  return j;
};

interface Option { id: string; label: string; sublabel?: string; }
interface Props { onNavigate: (path: string) => void; }

export function NovoInventarioPage({ onNavigate }: Props) {
  const { tenantId, empresaId, armazemId, armazemNome, armazemLoading, armazemErro, usuarioId } = useTenant();
  const isMobile = useIsMobile();
  const queryClient = useQueryClient();
  const { can } = usePermissions();
  // Livre só aparece para quem tem a permissão (o banco recusa sem ela: SEM_PERMISSAO_INVENTARIO_LIVRE)
  const tiposVisiveis = TIPO_OPTIONS.filter((o) => o.value !== "LIVRE" || can(PERMISSAO_CRIAR_LIVRE, "EXECUTE"));
  // A lista de inventários fica em cache; depois de criar (mesmo se a geração falhar), ela busca de novo
  const atualizarLista = () => queryClient.invalidateQueries({ queryKey: ["inventarios-list"] });

  // Nome da empresa para exibir no card de contexto do resumo
  const [empresaNome, setEmpresaNome] = useState<string | null>(null);
  useEffect(() => {
    if (!empresaId) { setEmpresaNome(null); return; }
    let cancel = false;
    (async () => {
      const { data } = await (supabase as any).from("empresa")
        .select("razaosocial, codigo").eq("id", empresaId).maybeSingle();
      if (!cancel) setEmpresaNome(data?.razaosocial || data?.codigo || null);

    })();
    return () => { cancel = true; };
  }, [empresaId]);

  // Permite refazer a prévia após uma falha da RPC (botão "Tentar novamente")
  const [previewNonce, setPreviewNonce] = useState(0);


  // --- Dados Gerais
  const [tipo, setTipo] = useState<Tipo>("");
  const [descricao, setDescricao] = useState("");
  const [dataPlanejada, setDataPlanejada] = useState(() => toISODate(todayFortaleza()));
  const [tipoExecucao, setTipoExecucao] = useState("");
  const [bloquearMov, setBloquearMov] = useState(false);
  // Inventário geral por endereço: como apurar as diferenças (decidido na criação, não muda depois)
  const [modalidade, setModalidade] = useState<ModalidadeApuracao>("SALDO");
  const [tolPct, setTolPct] = useState("");
  const [tolUn, setTolUn] = useState("");
  const [mesmoOperador, setMesmoOperador] = useState(false);

  // --- Escopo ROTATIVO
  const [criterio, setCriterio] = useState<"" | CriterioRotativo>("");
  const [priorizarPicking, setPriorizarPicking] = useState(true);
  const [periodoAnalise, setPeriodoAnalise] = useState<PeriodoOpt>("30D");

  // --- Escopo ZONA / GRUPO (select simples)
  const [zonas, setZonas] = useState<Option[]>([]);
  const [zonaId, setZonaId] = useState("");
  const [grupos, setGrupos] = useState<Option[]>([]);
  const [grupoId, setGrupoId] = useState("");
  const [subgrupos, setSubgrupos] = useState<Option[]>([]);
  const [subgrupoId, setSubgrupoId] = useState("");

  // --- Escopo ENDERECO / PRODUTO (combobox com busca)
  const [enderecoId, setEnderecoId] = useState("");
  const [enderecoLabel, setEnderecoLabel] = useState("");
  const [enderecoSearch, setEnderecoSearch] = useState("");
  const [enderecoResults, setEnderecoResults] = useState<Option[]>([]);
  const [enderecoLoading, setEnderecoLoading] = useState(false);
  const [enderecoOpen, setEnderecoOpen] = useState(false);

  const [produtoId, setProdutoId] = useState("");
  const [produtoLabel, setProdutoLabel] = useState("");
  const [produtoSearch, setProdutoSearch] = useState("");
  const [produtoResults, setProdutoResults] = useState<Option[]>([]);
  const [produtoLoading, setProdutoLoading] = useState(false);
  const [produtoOpen, setProdutoOpen] = useState(false);

  // --- Submissão
  const [saving, setSaving] = useState(false);
  const [saveError, setSaveError] = useState<string | null>(null);
  const [progresso, setProgresso] = useState<{ geradas: number; finalizado: boolean } | null>(null);

  // --- Resumo (prévia)
  const [resumo, setResumo] = useState<{ enderecos: number; skus: number; enderecosCadastrados: number; skusCadastrados: number; codigo: string | null; loading: boolean; truncado: boolean; erro: string | null; calculado: boolean; comSaldo?: number; picking?: number }>({
    enderecos: 0, skus: 0, enderecosCadastrados: 0, skusCadastrados: 0, codigo: null, loading: false, truncado: false, erro: null, calculado: false,
  });

  const debounceRef = useRef<any>(null);
  const enderecoReqRef = useRef(0);
  const previewRef = useRef<any>(null);

  // Reset escopo ao trocar tipo
  useEffect(() => {
    setCriterio(""); setPriorizarPicking(true); setPeriodoAnalise("30D");
    setZonaId(""); setGrupoId(""); setSubgrupoId("");
    setEnderecoId(""); setEnderecoLabel(""); setEnderecoSearch(""); setEnderecoResults([]);
    setProdutoId(""); setProdutoLabel(""); setProdutoSearch(""); setProdutoResults([]);
  }, [tipo]);

  // Tipos de execução disponíveis
  const TIPOS_EXEC = useMemo(() => [
    { value: "AUDITORIA", label: "Auditoria" },
    { value: "ATUALIZACAO", label: "Atualização" },
  ], []);

  // Carregar zonas
  useEffect(() => {
    if (tipo !== "ZONA" || !tenantId || !armazemId) return;
    (async () => {
      const { data } = await (supabase as any).from("zona_atividade")
        .select("id, descricao")
        .eq("tenant_id", tenantId).eq("armazem_id", armazemId)
        .order("descricao");
      setZonas((data || []).map((z: any) => ({ id: z.id, label: z.descricao })));
    })();
  }, [tipo, tenantId, armazemId]);

  // Carregar grupos (e subgrupos, rotulados "Grupo › Subgrupo")
  useEffect(() => {
    if ((tipo !== "GRUPO_PRODUTO" && tipo !== "SUBGRUPO_PRODUTO") || !tenantId || !empresaId) return;
    (async () => {
      const { data } = await (supabase as any).from("grupo_produto")
        .select("id, descricao")
        .eq("tenant_id", tenantId).eq("empresa_id", empresaId).eq("ativo", true)
        .order("descricao");
      const listaGrupos: Option[] = (data || []).map((g: any) => ({ id: g.id, label: g.descricao }));
      setGrupos(listaGrupos);
      if (tipo !== "SUBGRUPO_PRODUTO") return;
      const { data: subs } = await (supabase as any).from("subgrupo_produto")
        .select("id, descricao, grupo_id")
        .eq("tenant_id", tenantId).eq("empresa_id", empresaId).eq("ativo", true)
        .order("descricao");
      const nomeGrupo = new Map(listaGrupos.map((g) => [g.id, g.label]));
      setSubgrupos(((subs || []) as { id: string; descricao: string; grupo_id: string }[])
        .map((sg) => ({ id: sg.id, label: [nomeGrupo.get(sg.grupo_id), sg.descricao].filter(Boolean).join(" › ") }))
        .sort((a, b) => a.label.localeCompare(b.label, "pt-BR")));
    })();
  }, [tipo, tenantId, empresaId]);

  // Busca endereços (debounce)
  useEffect(() => {
    if (tipo !== "ENDERECO" || !tenantId || !armazemId) return;
    if (debounceRef.current) clearTimeout(debounceRef.current);
    debounceRef.current = setTimeout(async () => {
      setEnderecoLoading(true);
      const reqId = ++enderecoReqRef.current;
      const termo = enderecoSearch.trim();
      let data: any[] | null = null;
      if (termo && /^\d+$/.test(termo)) {
        const res = await (supabase as any).rpc("fn_buscar_endereco_por_codigo", {
          p_tenant_id: tenantId, p_armazem_id: armazemId, p_termo: termo, p_limite: 50,
        });
        data = res.data;
      } else {
        let q = (supabase as any).from("endereco")
          .select("id, codigo_endereco, descricao")
          .eq("tenant_id", tenantId).eq("armazem_id", armazemId).eq("ativo", true)
          .order("codigo_endereco").limit(50);
        if (termo) q = q.ilike("descricao", `%${termo}%`);
        const res = await q;
        data = res.data;
      }
      if (reqId !== enderecoReqRef.current) return;
      setEnderecoResults((data || []).map((e: any) => ({
        id: e.id,
        label: String(e.codigo_endereco ?? ""),
        sublabel: e.descricao || undefined,
      })));
      setEnderecoLoading(false);
    }, 300);
    return () => clearTimeout(debounceRef.current);
  }, [tipo, tenantId, armazemId, enderecoSearch]);

  // Busca produtos (debounce)
  useEffect(() => {
    if (tipo !== "PRODUTO" || !tenantId) return;
    if (debounceRef.current) clearTimeout(debounceRef.current);
    debounceRef.current = setTimeout(async () => {
      if (!produtoSearch || produtoSearch.length < 2) { setProdutoResults([]); return; }
      setProdutoLoading(true);
      let q = (supabase as any).from("produto")
        .select("id, sku, descricao")
        .eq("tenant_id", tenantId).eq("ativo", true).limit(50);
      if (empresaId) q = q.eq("empresa_id", empresaId);
      q = q.or(`sku.ilike.%${produtoSearch}%,descricao.ilike.%${produtoSearch}%`);
      const { data } = await q;
      setProdutoResults((data || []).map((p: any) => ({ id: p.id, label: p.sku, sublabel: p.descricao })));
      setProdutoLoading(false);
    }, 300);
    return () => clearTimeout(debounceRef.current);
  }, [tipo, tenantId, empresaId, produtoSearch]);

  // Prévia: Total Endereços / SKUs por escopo (consulta estoque_geral)
  useEffect(() => {
    const RESET = { enderecos: 0, skus: 0, enderecosCadastrados: 0, skusCadastrados: 0, codigo: null as string | null, loading: false, truncado: false, erro: null as string | null, calculado: false, comSaldo: 0, picking: 0 };
    // Livre não tem prévia: não há lista de endereços, conta só o que o operador ler
    if (!tenantId || !empresaId || !armazemId || !tipo || ehLivre(tipo)) {
      setResumo(RESET);
      return;
    }
    // Tipos que exigem seleção antes de calcular
    if (
      (tipo === "ZONA" && !zonaId) ||
      (tipo === "ENDERECO" && !enderecoId) ||
      (tipo === "PRODUTO" && !produtoId) ||
      (tipo === "GRUPO_PRODUTO" && !grupoId) ||
      (tipo === "SUBGRUPO_PRODUTO" && !subgrupoId) ||
      (tipo === "ROTATIVO" && (!criterio || !periodoAnalise))
    ) {
      setResumo(RESET);
      return;
    }

    if (previewRef.current) clearTimeout(previewRef.current);
    const cancelled = { v: false };
    const done = (patch: Partial<typeof RESET>) => {
      if (!cancelled.v) setResumo({ ...RESET, calculado: true, ...patch });
    };
    setResumo({ ...RESET, loading: true });
    previewRef.current = setTimeout(async () => {
      try {
        // Produto, grupo e subgrupo: endereços a contar = saldo + picking do escopo
        if (temEscopoDeProduto(tipo)) {
          const { data, error } = await supabase.rpc("rpc_inventario_preview_escopo", {
            p_armazem_id: armazemId, p_tipo: tipo,
            p_produto_id: tipo === "PRODUTO" ? produtoId : undefined,
            p_grupo_id: tipo === "GRUPO_PRODUTO" ? grupoId : undefined,
            p_subgrupo_id: tipo === "SUBGRUPO_PRODUTO" ? subgrupoId : undefined,
          });
          if (error) throw error;
          const r = (typeof data === "string" ? JSON.parse(data) : data) as
            { sucesso?: boolean; codigo?: string; mensagem?: string; dados?: Record<string, number> } | null;
          if (!r?.sucesso) throw new Error(r?.mensagem || "Não foi possível calcular a prévia.");
          done({
            enderecos: Number(r.dados?.enderecos || 0), skus: Number(r.dados?.skus_escopo || 0),
            comSaldo: Number(r.dados?.enderecos_com_saldo || 0), picking: Number(r.dados?.enderecos_picking || 0),
            codigo: r.codigo || null,
          });
          return;
        }
        const periodo = tipo === "ROTATIVO"
          ? resolvePeriodo(periodoAnalise) : null;
        const { data, error } = await (supabase as any).rpc("fn_preview_inventario", {
          p_tenant_id: tenantId, p_empresa_id: empresaId, p_armazem_id: armazemId,
          p_tipo_inventario: tipo, p_zona_atividade_id: tipo === "ZONA" ? zonaId : null,
          p_endereco_id: tipo === "ENDERECO" ? enderecoId : null,
          p_produto_id: tipo === "PRODUTO" ? produtoId : null,
          p_grupo_produto_id: tipo === "GRUPO_PRODUTO" ? grupoId : null,
          p_criterio_selecao: tipo === "ROTATIVO" ? criterio : null,
          p_curva: null,
          p_data_inicio_analise: periodo?.inicio ?? null, p_data_fim_analise: periodo?.fim ?? null,
        });
        if (error) throw error;
        const resposta = Array.isArray(data) ? data[0] : data;
        const result = resposta?.codigo === "SEM_ESTOQUE" ? resposta : unwrap(data);
        done({
          enderecos: Number(result?.enderecos_elegiveis || 0),
          skus: Number(result?.skus_elegiveis || 0),
          enderecosCadastrados: Number(result?.enderecos_cadastrados || 0),
          skusCadastrados: Number(result?.skus_cadastrados || 0),
          codigo: result?.codigo || null,
        });
      } catch (err: unknown) {
        const parsed = parseError(err, "inventario-preview");
        done({ erro: parsed.title || "Erro ao calcular o resumo" });
      }
    }, 250);
    return () => { cancelled.v = true; clearTimeout(previewRef.current); };
  }, [tipo, tenantId, empresaId, armazemId, zonaId, enderecoId, produtoId, grupoId, subgrupoId, criterio, periodoAnalise, previewNonce]);



  // Validação
  const isValid = useMemo(() => {
    if (!tipo || !tipoExecucao) return false;
    if (tipo === "ZONA") return !!zonaId;
    if (tipo === "ENDERECO") return !!enderecoId;
    if (tipo === "PRODUTO" && !produtoId) return false;
    if (tipo === "GRUPO_PRODUTO" && !grupoId) return false;
    if (tipo === "SUBGRUPO_PRODUTO" && !subgrupoId) return false;
    if (tipo === "ROTATIVO") {
      if (!criterio) return false;
      if (!periodoAnalise) return false;
    }
    if (contadoPorEndereco(tipo) && !toleranciaValida(tolPct, tolUn)) return false;
    return true;
  }, [tipo, tipoExecucao, zonaId, enderecoId, produtoId, grupoId, subgrupoId, criterio, periodoAnalise, tolPct, tolUn]);

  const mapError = (err: unknown): string => {
    // Mensagem do banco vale mais que o texto genérico (ex.: INVENTARIO_SOBREPOSTO diz qual inventário está aberto)
    if (err instanceof ErroNegocioInventario && err.mensagemServidor) return err.mensagemServidor;
    const raw = err instanceof Error ? err.message : typeof err === "string" ? err : JSON.stringify(err);
    for (const code in ERROR_MAP) if (raw.includes(code)) return ERROR_MAP[code];
    const parsed = parseError(err, "inventario-criar");
    return [parsed.title, parsed.instruction].filter(Boolean).join(" ");
  };

  const handleSave = async () => {
    if (criacaoBloqueadaPeloResumo || saving) return;
    if (!isValid) { toast.error("Preencha todos os campos obrigatórios."); return; }
    if (!tenantId || !empresaId || !armazemId) {
      const msg = armazemErro || ERROR_MAP.ARMAZEM_OBRIGATORIO;
      setSaveError(msg);
      toast.error(msg);
      return;
    }

    setSaving(true);
    setSaveError(null);
    setProgresso(null);
    try {
      // Pré-checagem: tipo de execução precisa estar configurado para o tenant
      const { data: cfg, error: cfgError } = await (supabase as any).from("inventario_tipo_tarefa")
        .select("tipo_tarefa_id")
        .eq("tenant_id", tenantId)
        .eq("tipo_execucao", tipoExecucao)
        .maybeSingle();
      if (cfgError) throw cfgError;
      if (!cfg) throw new Error("TIPO_TAREFA_NAO_CONFIGURADO");

      const payload: any = {
        p_tenant_id: tenantId,
        p_empresa_id: empresaId,
        p_armazem_id: armazemId,
        p_usuario_id: usuarioId,
        p_descricao: descricao || null,
        p_tipo_inventario: tipo,
        p_tipo_execucao: tipoExecucao,
        p_bloquear_movimentacao: bloquearMov,
        p_data_planejada: dataPlanejada || null,
        p_zona_atividade_id: tipo === "ZONA" ? zonaId : null,
        p_endereco_id: tipo === "ENDERECO" ? enderecoId : null,
        p_produto_id: tipo === "PRODUTO" ? produtoId : null,
        p_grupo_produto_id: tipo === "GRUPO_PRODUTO" ? grupoId : null,
        p_subgrupo_produto_id: tipo === "SUBGRUPO_PRODUTO" ? subgrupoId : null,
        p_criterio_selecao: tipo === "ROTATIVO" ? criterio : null,
        p_curva: null,
        p_max_enderecos_dia: null,
        p_priorizar_picking: tipo === "ROTATIVO" ? priorizarPicking : false,
        p_data_inicio_analise: tipo === "ROTATIVO"
          ? resolvePeriodo(periodoAnalise).inicio : null,
        p_data_fim_analise: tipo === "ROTATIVO"
          ? resolvePeriodo(periodoAnalise).fim : null,
        ...paramsApuracao(tipo, modalidade, tolPct, tolUn, mesmoOperador),
      };
      const { data, error } = await supabase.rpc("fn_criar_inventario_v2" as any, payload);
      if (error) throw error;
      const inv = unwrap(data);
      const inventarioId = inv?.inventario_id;
      if (!inventarioId) throw new Error("Inventário não retornado pelo backend.");

      // Verificar se precisa gerar tarefas ou se é contagem livre (GERAL)
      const proximoPasso = inv?.proximo_passo;

      if (proximoPasso === 'PRONTO') {
        // Contado por endereço (geral, produto, grupo, subgrupo): não há tarefas prévias
        toast.success("Inventário criado. Os operadores já podem contar por endereço no coletor.");
        atualizarLista();
        onNavigate("/atividades/inventario");
      } else {
        // Demais tipos: loop de geração de tarefas (fluxo original)
        let acumulado = 0;
        let finalizado = false;
        let safety = 500;
        while (!finalizado && safety-- > 0) {
          const { data: gen, error: genErr } = await supabase.rpc("fn_gerar_tarefas_inventario" as any, {
            p_tenant_id: tenantId,
            p_inventario_id: inventarioId,
            p_chunk_size: 200,
          });
          if (genErr) throw genErr;
          let g: any;
          try {
            g = unwrap(gen);
          } catch (e) {
            // O inventário já foi criado: sem tarefas, ele fica na lista para ser cancelado
            if (e instanceof ErroNegocioInventario && acumulado === 0) {
              throw new ErroNegocioInventario(
                e.codigo,
                `${e.mensagemServidor || mapError(e)} O inventário ficou criado sem tarefas; cancele-o na lista de inventários.`,
              );
            }
            throw e;
          }
          const geradasChunk = Number(g?.tarefas_geradas || 0);
          acumulado += geradasChunk;
          finalizado = !!g?.finalizado;
          setProgresso({ geradas: acumulado, finalizado });
          if (!finalizado && geradasChunk === 0) throw new Error("LOOP_SEM_PROGRESSO");
        }
        toast.success(`Inventário criado com ${acumulado} ${acumulado === 1 ? "tarefa" : "tarefas"}.`);
        atualizarLista();
        onNavigate("/atividades/inventario");
      }
    } catch (err: unknown) {
      atualizarLista();
      const msg = mapError(err);
      setSaveError(msg);
      toast.error(msg);
    } finally {
      setSaving(false);
    }
  };

  // --- estilos (design system: tokens, campos h-9, rótulo acima)
  const inputClass =
    "h-9 w-full rounded-md border border-input bg-background px-3 text-body text-foreground outline-none transition-colors focus-visible:ring-2 focus-visible:ring-ring disabled:opacity-50 max-md:h-11";
  const labelClass = "mb-1 block text-body-sm font-medium text-foreground";
  const ajudaClass = "mt-1 text-caption text-muted-foreground";

  const Toggle = ({ id, checked, onChange, label, disabled }: { id: string; checked: boolean; onChange: (v: boolean) => void; label: string; disabled?: boolean }) => (
    <div className="flex items-center gap-3">
      <Switch id={id} checked={checked} onCheckedChange={onChange} disabled={disabled} />
      <Label htmlFor={id} className="text-body font-normal text-foreground">{label}</Label>
    </div>
  );

  // Busca com lista (endereço e produto)
  const Combobox = ({ id, value, label, results, loading, open, setOpen, search, setSearch, onPick, placeholder, emptyMsg }: any) => (
    <div className="relative">
      <button
        id={id}
        type="button"
        onClick={() => setOpen(!open)}
        aria-expanded={open}
        className={cn(inputClass, "flex items-center justify-between gap-2 text-left")}
      >
        <span className={cn("truncate", !value && "text-muted-foreground")}>{label || placeholder}</span>
        <Search className="h-4 w-4 shrink-0 text-muted-foreground" aria-hidden />
      </button>
      {open && (
        <div className="absolute left-0 right-0 top-full z-20 mt-1 flex max-h-72 flex-col overflow-hidden rounded-lg border border-border bg-popover shadow-overlay">
          <div className="border-b border-border p-2">
            <input
              autoFocus
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder={placeholder}
              aria-label={placeholder}
              className={inputClass}
            />
          </div>
          <div className="overflow-auto">
            {loading ? (
              <div className="flex items-center justify-center py-4"><Loader2 className="h-4 w-4 animate-spin text-muted-foreground" aria-hidden /></div>
            ) : results.length === 0 ? (
              <p className="py-4 text-center text-body-sm text-muted-foreground">{emptyMsg}</p>
            ) : results.map((r: Option) => (
              <button
                key={r.id}
                type="button"
                onClick={() => { onPick(r); setOpen(false); }}
                className={cn("flex min-h-11 w-full items-center gap-2 border-b border-border px-3 py-2 text-left text-body-sm transition-colors last:border-0 hover:bg-muted/50", value === r.id && "bg-muted/50")}
              >
                {value === r.id && <Check className="h-4 w-4 shrink-0 text-primary" aria-hidden />}
                <span className="font-mono font-medium text-foreground">{r.label}</span>
                {r.sublabel && <span className="truncate text-muted-foreground">{r.sublabel}</span>}
              </button>
            ))}
          </div>
        </div>
      )}
    </div>
  );

  const tipoLabel = TIPO_OPTIONS.find(t => t.value === tipo)?.label || "—";
  const execLabel = TIPOS_EXEC.find(t => t.value === tipoExecucao)?.label || "—";

  const periodoResumo = tipo === "ROTATIVO" && criterio ? resolvePeriodo(periodoAnalise) : null;
  const periodoLabel = periodoResumo
    ? `${formatDate(`${periodoResumo.inicio}T00:00:00-03:00`)} a ${formatDate(`${periodoResumo.fim}T00:00:00-03:00`)}` : "—";
  const avisoSemEstoque = tipo === "ROTATIVO"
    ? "Nenhum endereço com saldo atende a este critério no período selecionado. Ajuste o período ou o critério."
    : temEscopoDeProduto(tipo)
      ? "Nenhum endereço deste armazém tem saldo ou picking dos produtos escolhidos."
      : "Nenhuma posição com saldo no armazém selecionado para este escopo. Nenhuma tarefa de inventário será gerada.";

  const buttonText = saving
    ? (progresso ? `Gerando tarefas (${progresso.geradas})` : "Criando…")
    : "Criar inventário";

  // Contexto operacional (tenant/empresa/armazém) — distingue "carregando" de "inexistente"
  const contextoCarregando = armazemLoading || (!!empresaId && !armazemId && !armazemErro);
  const contextoPronto = !!tenantId && !!empresaId && !!armazemId;

  // Escopo sem posições de estoque: nenhuma tarefa será gerada (GERAL é contagem livre)
  const semEstoque =
    tipo !== "" && tipo !== "GERAL" && !ehLivre(tipo) &&
    resumo.calculado && !resumo.loading && !resumo.erro && resumo.enderecos === 0;
  // GERAL é contagem livre: nunca bloqueado por estoque zerado.
  const criacaoBloqueadaPeloResumo = tipo !== "GERAL" && !ehLivre(tipo) && (
    resumo.loading || !resumo.calculado || !!resumo.erro || resumo.enderecos === 0
  );
  const motivoBloqueio = !contextoPronto
    ? (armazemErro || (contextoCarregando ? "Resolvendo o contexto de empresa/armazém…" : "Empresa ou armazém não identificados."))
    : criacaoBloqueadaPeloResumo
      ? (resumo.erro
        ? "A prévia falhou. Tente novamente antes de criar."
        : resumo.loading || !resumo.calculado
          ? "Aguardando o cálculo da prévia."
          : (tipo === "ROTATIVO" ? avisoSemEstoque : "Nenhum endereço elegível para este escopo."))
      : undefined;


  const numeroResumo = (v: number) =>
    resumo.loading ? "…" : !resumo.calculado || resumo.erro ? "—" : `${fmtNumero(v)}${resumo.truncado ? "+" : ""}`;

  const linhaResumo = (rotulo: string, valor: ReactNode, destaque?: boolean) => (
    <div className="flex items-start justify-between gap-3 py-2">
      <dt className="text-body-sm text-muted-foreground">{rotulo}</dt>
      <dd className={cn("min-w-0 text-right text-body-sm", destaque ? "font-semibold tabular-nums text-foreground" : "text-foreground")}>{valor}</dd>
    </div>
  );

  // Como apurar: o mesmo bloco para geral, produto, grupo e subgrupo (contados por endereço)
  const blocoApuracao = (
    <>
                  <fieldset>
                    <legend className={labelClass}>Como apurar as diferenças</legend>
                    <div className="mt-1 flex flex-col">
                      {MODALIDADE_OPCOES.map((m) => (
                        <label key={m.value} className="flex min-h-11 cursor-pointer items-start gap-3 py-2">
                          <input
                            type="radio" name="modalidade" value={m.value}
                            checked={modalidade === m.value}
                            onChange={() => setModalidade(m.value)}
                            className="mt-0.5 h-4 w-4 accent-primary"
                          />
                          <span className="flex flex-col">
                            <span className="text-body text-foreground">{m.label}</span>
                            <span className="text-body-sm text-muted-foreground">{m.descricao}</span>
                          </span>
                        </label>
                      ))}
                    </div>
                    <p className={ajudaClass}>Não muda depois de criado.</p>
                  </fieldset>
                  {modalidade !== "UNICA" && (
                    <>
                      <div className="grid gap-4 sm:grid-cols-2">
                        <div>
                          <label htmlFor="inv-tol-pct" className={labelClass}>Tolerância em %</label>
                          <input id="inv-tol-pct" type="number" min={0} max={100} step="0.01" inputMode="decimal" value={tolPct} placeholder="0"
                            onChange={(e) => setTolPct(e.target.value)} className={cn(inputClass, "tabular-nums")} />
                        </div>
                        <div>
                          <label htmlFor="inv-tol-un" className={labelClass}>Tolerância em unidades</label>
                          <input id="inv-tol-un" type="number" min={0} step="1" inputMode="decimal" value={tolUn} placeholder="0"
                            onChange={(e) => setTolUn(e.target.value)} className={cn(inputClass, "tabular-nums")} />
                        </div>
                      </div>
                      <p className={cn(ajudaClass, "-mt-2", !toleranciaValida(tolPct, tolUn) && "text-danger")}>
                        {toleranciaValida(tolPct, tolUn)
                          ? "Diferença até esse limite é aceita sem recontagem. Vale a que for maior. Em branco = 0 (precisa bater exato)."
                          : "Use de 0 a 100% e unidades a partir de 0."}
                      </p>
                      <Toggle id="inv-mesmo-operador" checked={mesmoOperador} onChange={setMesmoOperador}
                        label="Permitir que o mesmo operador reconte o endereço" />
                    </>
                  )}
    </>
  );

  const desativarCriar = saving || !isValid || !contextoPronto || criacaoBloqueadaPeloResumo;
  const botaoCriar = (className?: string) => (
    <Button type="button" onClick={handleSave} title={motivoBloqueio} disabled={desativarCriar} className={className}>
      {saving && <Loader2 className="h-4 w-4 animate-spin" aria-hidden />}
      {buttonText}
    </Button>
  );
  /** Linha acima do botão no celular: por que não cria ou o tamanho do que vai ser contado. */
  const contextoBarra = !isValid
    ? "Preencha o tipo de inventário, a execução e o escopo."
    : motivoBloqueio
      ?? (ehLivre(tipo)
        ? "Contagem única · só os itens lidos"
        : tipo && resumo.calculado && !resumo.erro
          ? `${numeroResumo(resumo.enderecos)} endereços · ${numeroResumo(resumo.skus)} SKUs`
          : undefined);

  return (
    <div className={cn("space-y-6", isMobile && ESPACO_BARRA_CELULAR)}>
      <PageHeader
        title="Novo inventário"
        description={armazemNome ?? undefined}
        actions={
          <Button variant="ghost" size="sm" onClick={() => onNavigate("/atividades/inventario")} disabled={saving}>
            Voltar à lista
          </Button>
        }
      />

      {saveError && (
        <div role="alert" className="rounded-lg border border-danger/25 bg-danger/10 px-4 py-3 text-body-sm">
          <p className="font-medium text-danger">Não foi possível criar o inventário</p>
          <p className="mt-0.5 text-foreground">{saveError}</p>
        </div>
      )}

      {armazemErro && (
        <div role="alert" className="rounded-lg border border-danger/25 bg-danger/10 px-4 py-3 text-body-sm">
          <p className="font-medium text-danger">Armazém indisponível</p>
          <p className="mt-0.5 text-foreground">{armazemErro}</p>
        </div>
      )}

      {/* Celular: uma coluna (dados, escopo, resumo). Computador: resumo fixo à direita. */}
      <div className="grid gap-6 lg:grid-cols-[minmax(0,1fr)_20rem] lg:items-start">
        <div className="flex min-w-0 flex-col gap-6">
          <SectionCard title="Dados gerais">
            <div className="grid gap-4 sm:grid-cols-2">
              <div>
                <label htmlFor="inv-tipo" className={labelClass}>Tipo de inventário</label>
                <select id="inv-tipo" value={tipo} onChange={(e) => setTipo(e.target.value as Tipo)} className={inputClass}>
                  <option value="">Selecione</option>
                  {tiposVisiveis.map(o => <option key={o.value} value={o.value}>{o.label}</option>)}
                </select>
              </div>
              <div>
                <label htmlFor="inv-execucao" className={labelClass}>Tipo de execução</label>
                <select id="inv-execucao" value={tipoExecucao} onChange={(e) => setTipoExecucao(e.target.value)} className={inputClass}>
                  <option value="">Selecione</option>
                  {TIPOS_EXEC.map(t => <option key={t.value} value={t.value}>{t.label}</option>)}
                </select>
                <p className={ajudaClass}>Auditoria só registra a diferença. Atualização ajusta o estoque.</p>
              </div>
              <div>
                <label htmlFor="inv-descricao" className={labelClass}>Descrição</label>
                <input id="inv-descricao" type="text" value={descricao} onChange={(e) => setDescricao(e.target.value)} className={inputClass} />
              </div>
              <div>
                <label htmlFor="inv-data" className={labelClass}>Data planejada</label>
                <input id="inv-data" type="date" value={dataPlanejada} onChange={(e) => setDataPlanejada(e.target.value)} className={inputClass} />
              </div>
              {!contadoPorEndereco(tipo) && (
                <div className="sm:col-span-2">
                  <Toggle id="inv-bloquear" checked={bloquearMov} onChange={setBloquearMov} label="Bloquear movimentações do endereço durante a contagem" />
                </div>
              )}
            </div>
          </SectionCard>

          {tipo && (
            <SectionCard title="Escopo">
              {tipo === "GERAL" && (
                <div className="flex flex-col gap-4">
                  <p className="flex items-start gap-2 text-body-sm text-foreground">
                    <Info className="mt-0.5 h-4 w-4 shrink-0 text-muted-foreground" aria-hidden />
                    Contagem por endereço: o operador abre um endereço no coletor, lê os produtos e fecha o endereço antes de abrir outro.
                  </p>
                  {blocoApuracao}
                </div>
              )}

              {ehLivre(tipo) && (
                <div className="flex flex-col gap-2">
                  <p className="flex items-start gap-2 text-body-sm text-foreground">
                    <Info className="mt-0.5 h-4 w-4 shrink-0 text-muted-foreground" aria-hidden />
                    {TEXTO_LIVRE}
                  </p>
                  <p className={ajudaClass}>Sempre contagem única.</p>
                </div>
              )}

              {tipo === "ROTATIVO" && (
                <div className="flex flex-col gap-4">
                  <fieldset>
                    <legend className={labelClass}>Critério de seleção</legend>
                    <div className="mt-1 flex flex-col">
                      {CRITERIO_ROTATIVO_OPTIONS.map(c => (
                        <label key={c.value} className="flex min-h-11 cursor-pointer items-start gap-3 py-2">
                          <input
                            type="radio" name="criterio" value={c.value}
                            checked={criterio === c.value}
                            onChange={() => setCriterio(c.value)}
                            className="mt-0.5 h-4 w-4 accent-primary"
                          />
                          <span className="flex flex-col">
                            <span className="text-body text-foreground">{c.label}</span>
                            <span className="text-body-sm text-muted-foreground">{c.descricao}</span>
                          </span>
                        </label>
                      ))}
                    </div>
                  </fieldset>

                  {criterio && (
                    <div className="sm:max-w-xs">
                      <label htmlFor="periodo-analise" className={labelClass}>Período de análise</label>
                      <select id="periodo-analise" value={periodoAnalise} onChange={(e) => setPeriodoAnalise(e.target.value as PeriodoOpt)} className={inputClass}>
                        {PERIODO_OPTIONS.map(p => <option key={p.value} value={p.value}>{p.label}</option>)}
                      </select>
                    </div>
                  )}

                  <Toggle id="inv-picking" checked={priorizarPicking} onChange={setPriorizarPicking} label="Priorizar endereços de picking" />
                </div>
              )}

              {tipo === "ZONA" && (
                <div>
                  <label htmlFor="inv-zona" className={labelClass}>Zona de atividade</label>
                  {zonas.length === 0 ? (
                    <p className="text-body-sm text-muted-foreground">Nenhuma zona cadastrada para este armazém.</p>
                  ) : (
                    <select id="inv-zona" value={zonaId} onChange={(e) => setZonaId(e.target.value)} className={inputClass}>
                      <option value="">Selecione a zona</option>
                      {zonas.map(z => <option key={z.id} value={z.id}>{z.label}</option>)}
                    </select>
                  )}
                </div>
              )}

              {tipo === "ENDERECO" && (
                <div>
                  <label htmlFor="inv-endereco" className={labelClass}>Endereço</label>
                  <Combobox
                    id="inv-endereco"
                    value={enderecoId}
                    label={enderecoLabel}
                    results={enderecoResults}
                    loading={enderecoLoading}
                    open={enderecoOpen}
                    setOpen={setEnderecoOpen}
                    search={enderecoSearch}
                    setSearch={setEnderecoSearch}
                    onPick={(o: Option) => { setEnderecoId(o.id); setEnderecoLabel(o.label); }}
                    placeholder="Buscar endereço"
                    emptyMsg="Nenhum endereço encontrado."
                  />
                </div>
              )}

              {tipo === "PRODUTO" && (
                <div>
                  <label htmlFor="inv-produto" className={labelClass}>Produto</label>
                  <Combobox
                    id="inv-produto"
                    value={produtoId}
                    label={produtoLabel}
                    results={produtoResults}
                    loading={produtoLoading}
                    open={produtoOpen}
                    setOpen={setProdutoOpen}
                    search={produtoSearch}
                    setSearch={setProdutoSearch}
                    onPick={(o: Option) => { setProdutoId(o.id); setProdutoLabel(`${o.label} — ${o.sublabel || ""}`); }}
                    placeholder="Buscar por SKU ou descrição"
                    emptyMsg={produtoSearch.length < 2 ? "Digite ao menos 2 caracteres." : "Nenhum produto encontrado."}
                  />
                </div>
              )}

              {tipo === "GRUPO_PRODUTO" && (
                <div>
                  <label htmlFor="inv-grupo" className={labelClass}>Grupo de produto</label>
                  <select id="inv-grupo" value={grupoId} onChange={(e) => setGrupoId(e.target.value)} className={inputClass}>
                    <option value="">Selecione o grupo</option>
                    {grupos.map(g => <option key={g.id} value={g.id}>{g.label}</option>)}
                  </select>
                </div>
              )}

              {tipo === "SUBGRUPO_PRODUTO" && (
                <div>
                  <label htmlFor="inv-subgrupo" className={labelClass}>Subgrupo de produto</label>
                  {subgrupos.length === 0 ? (
                    <p className="text-body-sm text-muted-foreground">Nenhum subgrupo de produto ativo cadastrado.</p>
                  ) : (
                    <select id="inv-subgrupo" value={subgrupoId} onChange={(e) => setSubgrupoId(e.target.value)} className={inputClass}>
                      <option value="">Selecione o subgrupo</option>
                      {subgrupos.map(g => <option key={g.id} value={g.id}>{g.label}</option>)}
                    </select>
                  )}
                </div>
              )}

              {tipo !== "GERAL" && !ehLivre(tipo) && contadoPorEndereco(tipo) && (
                <div className="mt-4 flex flex-col gap-4 border-t border-border pt-4">
                  <p className="flex items-start gap-2 text-body-sm text-foreground">
                    <Info className="mt-0.5 h-4 w-4 shrink-0 text-muted-foreground" aria-hidden />
                    {textoContagemPorEndereco(tipo)}
                  </p>
                  {blocoApuracao}
                </div>
              )}
            </SectionCard>
          )}
        </div>

        <aside className="lg:sticky lg:top-4">
          <SectionCard title="Resumo">
            <dl className="divide-y divide-border">
              {linhaResumo("Empresa", <span className="block truncate">{empresaNome || (empresaId ? "…" : "Não identificada")}</span>)}
              {linhaResumo(
                "Armazém",
                contextoCarregando ? "Carregando…" : armazemId ? (armazemNome || "Armazém ativo") : <span className="text-danger">Indisponível</span>,
              )}
              {linhaResumo("Tipo", tipoLabel)}
              {linhaResumo("Execução", execLabel)}
              {tipo === "ROTATIVO" && criterio && linhaResumo("Critério", CRITERIO_LABELS[criterio] || criterio)}
              {contadoPorEndereco(tipo) && linhaResumo("Apuração", MODALIDADE_ROTULO[ehLivre(tipo) ? "UNICA" : modalidade])}
              {ehLivre(tipo) && linhaResumo("Endereços", "Qualquer endereço do armazém")}
              {ehLivre(tipo) && linhaResumo("Ajusta", "Só os itens lidos")}
              {ehLivre(tipo) && linhaResumo("ERP", "Não envia")}
              {tipo === "ROTATIVO" && criterio && linhaResumo("Período", periodoLabel)}
              {!contextoCarregando && !resumo.erro && !ehLivre(tipo) && (
                <>
                  {linhaResumo(tipo === "GERAL" ? "Endereços cadastrados" : temEscopoDeProduto(tipo) ? "Endereços a contar" : "Endereços elegíveis", numeroResumo(resumo.enderecos), true)}
                  {linhaResumo(tipo === "GERAL" ? "SKUs cadastrados" : temEscopoDeProduto(tipo) ? "SKUs do escopo" : "SKUs elegíveis", numeroResumo(resumo.skus), true)}
                </>
              )}
              {progresso && linhaResumo("Tarefas geradas", fmtNumero(progresso.geradas), true)}
            </dl>

            {resumo.erro && (
              <div role="alert" className="mt-3 flex flex-col gap-2 rounded-md border border-danger/25 bg-danger/10 p-3 text-body-sm">
                <p className="font-medium text-danger">Não foi possível calcular a prévia</p>
                <p className="text-foreground">{resumo.erro}</p>
                <Button variant="outline" size="sm" className="self-start" onClick={() => setPreviewNonce((n) => n + 1)}>
                  Tentar de novo
                </Button>
              </div>
            )}
            {semEstoque && (
              <p className="mt-3 rounded-md border border-warning/25 bg-warning/10 p-3 text-body-sm text-foreground">{avisoSemEstoque}</p>
            )}
            {temEscopoDeProduto(tipo) && resumo.calculado && !resumo.erro && resumo.enderecos > 0 && (
              <p className="mt-3 text-caption text-muted-foreground">
                Entram só endereços com saldo no WMS ({fmtNumero(resumo.picking ?? 0)} de picking). Produto sem saldo não vira item a contar; se for achado, o operador abre o endereço no coletor e registra a sobra.
              </p>
            )}
            {tipo !== "GERAL" && !temEscopoDeProduto(tipo) && resumo.calculado && !resumo.erro && (
              <p className="mt-3 text-caption text-muted-foreground">
                Cadastrados no armazém: {fmtNumero(resumo.enderecosCadastrados)} endereços e {fmtNumero(resumo.skusCadastrados)} SKUs.
              </p>
            )}
          </SectionCard>
        </aside>
      </div>

      <div className="hidden flex-col gap-2 border-t border-border pt-4 md:flex md:flex-row md:items-center md:justify-end">
        {motivoBloqueio && isValid && <p className="text-body-sm text-muted-foreground sm:mr-auto">{motivoBloqueio}</p>}
        <div className="flex flex-col-reverse gap-2 sm:flex-row">
          <Button variant="outline" onClick={() => onNavigate("/atividades/inventario")} disabled={saving}>
            Cancelar
          </Button>
          {botaoCriar()}
        </div>
      </div>

      {/* Celular: criar fica preso à base, com o motivo quando ainda não dá para criar */}
      <BarraAcoesCelular aberta={isMobile} aria-label="Criar inventário"
        contexto={contextoBarra && <span className="tabular-nums">{contextoBarra}</span>}>
        {botaoCriar("h-11 flex-1")}
      </BarraAcoesCelular>
    </div>
  );
}
