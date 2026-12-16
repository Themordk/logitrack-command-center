/**
 * Configurações do armazém por etapa (painel lateral aberto pela lista de Armazéns).
 * Etapas, cartões, campos, textos, padrões e limites vêm de rpc_armazem_config_obter; a tela só desenha.
 * Antes de gravar, mostra o que muda e os avisos de rpc_armazem_config_impacto; a gravação é uma só
 * (rpc_armazem_config_salvar), com histórico em rpc_armazem_config_historico.
 */
import { useEffect, useMemo, useRef, useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { Loader2, RotateCcw, Search } from "lucide-react";
import { toast } from "sonner";
import { Sheet, SheetContent, SheetHeader, SheetTitle, SheetDescription } from "@/components/ui/sheet";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Tabs, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Switch } from "@/components/ui/switch";
import { Skeleton } from "@/components/ui/skeleton";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { EmptyState, SectionCard, StatusPill } from "@/components/ds";
import { useTenant } from "@/contexts/TenantContext";
import { parseError } from "@/lib/errorMapper";
import { cn } from "@/lib/utils";
import { formatDateTime } from "@/utils/dateTime";
import {
  movimentacaoKeys, movimentacaoService, novoIdOperacao,
  type AlteracoesConfig, type AvisoImpacto, type CampoConfig, type EtapaConfig, type ValorConfig,
} from "@/lib/movimentacaoService";
import { EnderecoSearchInput } from "./EnderecoSearchInput";

interface Props {
  open: boolean;
  onClose: () => void;
  armazem: { id: string; descricao: string; empresa_id: string } | null;
  /** Abre direto numa etapa (ex.: "PULMAO"), para outras telas apontarem a regra certa. */
  etapaInicial?: string | null;
}

type Aba = "regras" | "historico";

const normalizar = (s: string) => s.normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase();
const igual = (a: ValorConfig | undefined, b: ValorConfig | undefined) => (a ?? null) === (b ?? null);

/** Texto do valor para o resumo e o histórico; o rótulo das opções vem do catálogo. */
function textoValor(campo: CampoConfig | undefined, v: ValorConfig | undefined, rotuloEndereco?: string | null): string {
  if (v === null || v === undefined || v === "") return "Não definido";
  if (!campo) return String(v);
  if (campo.tipo === "booleano") return v ? "Sim" : "Não";
  if (campo.tipo === "opcao") return campo.opcoes?.find((o) => o.valor === v)?.rotulo ?? String(v);
  if (campo.tipo === "endereco") return rotuloEndereco ?? (v === campo.valor ? campo.endereco?.descricao ?? "Endereço" : "Endereço escolhido");
  return campo.unidade ? `${v} ${campo.unidade}` : String(v);
}

export function ArmazemConfigModal({ open, onClose, armazem, etapaInicial }: Props) {
  const { tenantId } = useTenant();
  const queryClient = useQueryClient();
  const armazemId = armazem?.id ?? "";

  const [aba, setAba] = useState<Aba>("regras");
  const [busca, setBusca] = useState("");
  const [rascunho, setRascunho] = useState<AlteracoesConfig>({});
  const [rotulosEndereco, setRotulosEndereco] = useState<Record<string, string | null>>({});
  const [etapaAtiva, setEtapaAtiva] = useState<string | null>(null);
  const [revisando, setRevisando] = useState(false);
  const [avisos, setAvisos] = useState<AvisoImpacto[] | null>(null);
  const [salvando, setSalvando] = useState(false);
  const [confirmarDescarte, setConfirmarDescarte] = useState(false);
  const idOperacao = useRef(novoIdOperacao());
  const corpo = useRef<HTMLDivElement>(null);
  const secoes = useRef<Record<string, HTMLElement | null>>({});

  const config = useQuery({
    queryKey: movimentacaoKeys.config(armazemId),
    queryFn: () => movimentacaoService.obterConfig(armazemId),
    enabled: open && !!armazemId,
    staleTime: 0,
  });

  const historico = useQuery({
    queryKey: movimentacaoKeys.historicoConfig(armazemId),
    queryFn: () => movimentacaoService.historicoConfig(armazemId, 100),
    enabled: open && !!armazemId && aba === "historico",
  });

  // Ao abrir outro armazém, começa limpo.
  useEffect(() => {
    if (!open) return;
    setAba("regras");
    setBusca("");
    setRascunho({});
    setRotulosEndereco({});
    setAvisos(null);
    setRevisando(false);
    idOperacao.current = novoIdOperacao();
  }, [open, armazemId]);

  const etapas = useMemo(() => config.data?.etapas ?? [], [config.data]);
  const podeEditar = !!config.data?.pode_editar;

  const campos = useMemo(() => {
    const m = new Map<string, { campo: CampoConfig; etapa: EtapaConfig }>();
    etapas.forEach((e) => e.cartoes.forEach((c) => c.campos.forEach((f) => m.set(f.chave, { campo: f, etapa: e }))));
    return m;
  }, [etapas]);

  // Abre na etapa pedida assim que os dados chegam.
  useEffect(() => {
    if (!open || !config.data) return;
    const alvo = etapaInicial?.toUpperCase() ?? null;
    const primeira = config.data.etapas[0]?.codigo ?? null;
    const destino = alvo && config.data.etapas.some((e) => e.codigo === alvo) ? alvo : primeira;
    setEtapaAtiva(destino);
    if (alvo && destino === alvo) requestAnimationFrame(() => secoes.current[alvo]?.scrollIntoView({ block: "start" }));
  }, [open, config.data, etapaInicial]);

  const valorAtual = (f: CampoConfig): ValorConfig => (f.chave in rascunho ? rascunho[f.chave] : f.valor);

  const alterar = (f: CampoConfig, v: ValorConfig, rotulo?: string | null) => {
    setRascunho((r) => {
      const novo = { ...r };
      if (igual(v, f.valor)) delete novo[f.chave];
      else novo[f.chave] = v;
      return novo;
    });
    if (f.tipo === "endereco") setRotulosEndereco((m) => ({ ...m, [f.chave]: rotulo ?? null }));
  };

  const pendentes = Object.keys(rascunho);
  const pendentesPorEtapa = useMemo(() => {
    const m: Record<string, number> = {};
    pendentes.forEach((k) => { const e = campos.get(k)?.etapa.codigo; if (e) m[e] = (m[e] ?? 0) + 1; });
    return m;
  }, [pendentes, campos]);

  // Quantas regras ficam diferentes do padrão, contando o que ainda não foi salvo.
  const diferentesPorEtapa = useMemo(() => {
    const m: Record<string, number> = {};
    etapas.forEach((e) => {
      m[e.codigo] = e.cartoes.reduce((n, c) => n + c.campos.filter((f) => !igual(f.chave in rascunho ? rascunho[f.chave] : f.valor, f.padrao)).length, 0);
    });
    return m;
  }, [etapas, rascunho]);

  const termo = normalizar(busca.trim());
  const etapasVisiveis = useMemo(() => {
    if (!termo) return etapas;
    return etapas
      .map((e) => ({
        ...e,
        cartoes: e.cartoes.filter((c) =>
          normalizar(`${e.titulo} ${c.titulo} ${c.descricao ?? ""} ${c.campos.map((f) => `${f.rotulo} ${f.ajuda ?? ""}`).join(" ")}`).includes(termo)),
      }))
      .filter((e) => e.cartoes.length > 0);
  }, [etapas, termo]);

  const irPara = (codigo: string) => {
    setEtapaAtiva(codigo);
    secoes.current[codigo]?.scrollIntoView({ block: "start", behavior: "smooth" });
  };

  const aoRolar = () => {
    const el = corpo.current;
    if (!el) return;
    const topo = el.getBoundingClientRect().top + 16;
    let atual: string | null = etapasVisiveis[0]?.codigo ?? null;
    for (const e of etapasVisiveis) {
      const s = secoes.current[e.codigo];
      if (s && s.getBoundingClientRect().top <= topo) atual = e.codigo;
    }
    if (atual && atual !== etapaAtiva) setEtapaAtiva(atual);
  };

  const fechar = () => {
    if (pendentes.length > 0) { setConfirmarDescarte(true); return; }
    onClose();
  };

  const revisar = async () => {
    if (!armazemId || pendentes.length === 0) return;
    setRevisando(true);
    setAvisos(null);
    try {
      setAvisos(await movimentacaoService.impactoConfig(armazemId, rascunho));
    } catch (e) {
      setAvisos([]);
      const p = parseError(e, "armazem-config-impacto");
      toast.error(p.title, { description: p.details || p.instruction || undefined });
    }
  };

  const salvar = async () => {
    if (!armazemId) return;
    setSalvando(true);
    try {
      const r = await movimentacaoService.salvarConfig(armazemId, rascunho, idOperacao.current);
      idOperacao.current = novoIdOperacao();
      toast.success(r.mensagem || "Configurações salvas.");
      setRascunho({});
      setRotulosEndereco({});
      setRevisando(false);
      await Promise.all([
        queryClient.invalidateQueries({ queryKey: movimentacaoKeys.config(armazemId) }),
        queryClient.invalidateQueries({ queryKey: movimentacaoKeys.historicoConfig(armazemId) }),
        queryClient.invalidateQueries({ queryKey: movimentacaoKeys.todas }),
      ]);
    } catch (e) {
      const p = parseError(e, "armazem-config-salvar");
      toast.error(p.title, { description: p.details || p.instruction || undefined });
    } finally {
      setSalvando(false);
    }
  };

  const ultima = config.data?.ultima_alteracao;

  return (
    <>
      <Sheet open={open} onOpenChange={(v) => !v && fechar()}>
        <SheetContent side="right" className="w-full sm:max-w-2xl !p-0 flex flex-col gap-0" onOpenAutoFocus={(e) => e.preventDefault()}>
          <SheetHeader className="shrink-0 space-y-3 border-b border-border px-6 pt-4 pb-3 text-left">
            <div className="space-y-0.5">
              <SheetTitle className="text-heading-sm">Configurações do armazém</SheetTitle>
              <SheetDescription className="text-body-sm">
                {armazem?.descricao}
                {ultima ? ` · alterado em ${formatDateTime(ultima.em)}${ultima.por ? ` por ${ultima.por}` : ""}` : " · sem alterações registradas"}
              </SheetDescription>
            </div>
            <Tabs value={aba} onValueChange={(v) => setAba(v as Aba)}>
              <TabsList className="h-9">
                <TabsTrigger value="regras">Regras</TabsTrigger>
                <TabsTrigger value="historico">Histórico</TabsTrigger>
              </TabsList>
            </Tabs>
            {aba === "regras" && (
              <>
                <div className="relative">
                  <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" aria-hidden="true" />
                  <Input value={busca} onChange={(e) => setBusca(e.target.value)} placeholder="Buscar configuração (mistura, staging, motivo…)"
                    aria-label="Buscar configuração" className="h-9 pl-9" />
                </div>
                <nav aria-label="Etapas do armazém" className="-mx-1 flex gap-1 overflow-x-auto pb-1">
                  {etapasVisiveis.map((e) => (
                    <Button key={e.codigo} type="button" variant="ghost" size="sm" onClick={() => irPara(e.codigo)}
                      aria-current={etapaAtiva === e.codigo ? "true" : undefined}
                      className={cn("shrink-0 gap-1.5 text-body-sm font-medium text-muted-foreground",
                        etapaAtiva === e.codigo && "bg-muted text-foreground")}>
                      {e.titulo}
                      {diferentesPorEtapa[e.codigo] > 0 && (
                        <span className="tabular-nums text-caption text-muted-foreground" title="Regras diferentes do padrão">{diferentesPorEtapa[e.codigo]}</span>
                      )}
                      {pendentesPorEtapa[e.codigo] > 0 && <span className="h-1.5 w-1.5 rounded-full bg-warning" aria-label="Alteração não salva" />}
                    </Button>
                  ))}
                </nav>
              </>
            )}
          </SheetHeader>

          <div ref={corpo} onScroll={aoRolar} className="flex-1 overflow-y-auto px-6 py-5">
            {aba === "historico" ? (
              <Historico carregando={historico.isLoading} erro={historico.error} itens={historico.data ?? []} campos={campos} />
            ) : config.isLoading ? (
              <div className="space-y-4">
                <Skeleton className="h-6 w-40" />
                <Skeleton className="h-40 w-full" />
                <Skeleton className="h-32 w-full" />
              </div>
            ) : config.error ? (
              <EmptyState title="Não foi possível abrir as configurações"
                description={parseError(config.error, "armazem-config-obter").title}
                action={<Button variant="outline" size="sm" onClick={() => config.refetch()}>Tentar de novo</Button>} />
            ) : etapasVisiveis.length === 0 ? (
              <EmptyState title="Nenhuma configuração encontrada" description={`Nada corresponde a "${busca}". Tente outra palavra.`} />
            ) : (
              <div className="space-y-8">
                {!podeEditar && (
                  <p className="rounded-md border border-border bg-muted/40 px-3 py-2 text-body-sm text-muted-foreground">
                    Seu perfil pode ver estas regras, mas não alterar. Peça a permissão de alterar Armazéns ao administrador.
                  </p>
                )}
                {etapasVisiveis.map((e) => (
                  <section key={e.codigo} ref={(el) => { secoes.current[e.codigo] = el; }} className="scroll-mt-4 space-y-3" aria-labelledby={`etapa-${e.codigo}`}>
                    <div>
                      <h3 id={`etapa-${e.codigo}`} className="text-heading-sm text-foreground">{e.titulo}</h3>
                      <p className="text-body-sm text-muted-foreground">{e.descricao}</p>
                    </div>
                    {e.cartoes.map((c) => (
                      <SectionCard key={c.codigo} title={c.titulo} description={c.descricao}>
                        <div className="space-y-4">
                          {c.campos.map((f) => (
                            <Campo key={f.chave} campo={f} valor={valorAtual(f)} pendente={f.chave in rascunho} desabilitado={!podeEditar || salvando}
                              armazemId={armazemId} tenantId={tenantId} rotuloEndereco={rotulosEndereco[f.chave]}
                              onChange={(v, rotulo) => alterar(f, v, rotulo)} />
                          ))}
                          {c.vale_em.length > 0 && (
                            <p className="border-t border-border pt-3 text-caption text-muted-foreground">
                              <span className="font-medium">Vale em:</span> {c.vale_em.join(" · ")}
                            </p>
                          )}
                        </div>
                      </SectionCard>
                    ))}
                  </section>
                ))}
                <p className="text-caption text-muted-foreground">
                  Faixas de desempenho e tempos de jornada ficam em Produtividade (LMS) › Configurações, por empresa e por armazém.
                </p>
              </div>
            )}
          </div>

          {aba === "regras" && (
            <div className="flex shrink-0 items-center justify-between gap-2 border-t border-border px-6 py-3">
              <span className="text-body-sm text-muted-foreground tabular-nums">
                {pendentes.length === 0 ? "Nenhuma alteração" : pendentes.length === 1 ? "1 alteração não salva" : `${pendentes.length} alterações não salvas`}
              </span>
              <div className="flex gap-2">
                <Button variant="outline" onClick={() => (pendentes.length ? setRascunho({}) : onClose())} disabled={salvando}>
                  {pendentes.length ? "Descartar" : "Fechar"}
                </Button>
                <Button onClick={revisar} disabled={!podeEditar || pendentes.length === 0 || salvando}>Revisar e salvar</Button>
              </div>
            </div>
          )}
        </SheetContent>
      </Sheet>

      <Dialog open={revisando} onOpenChange={(v) => !v && !salvando && setRevisando(false)}>
        <DialogContent className="sm:max-w-lg">
          <DialogHeader>
            <DialogTitle>Salvar {pendentes.length === 1 ? "1 alteração" : `${pendentes.length} alterações`}?</DialogTitle>
            <DialogDescription>
              Mudar uma regra não mexe em estoque nem em endereço. O que já está fora da nova regra fica onde está; os próximos movimentos já obedecem.
            </DialogDescription>
          </DialogHeader>
          <div className="max-h-[50vh] space-y-4 overflow-y-auto">
            <ul className="divide-y divide-border rounded-md border border-border">
              {pendentes.map((k) => {
                const item = campos.get(k);
                return (
                  <li key={k} className="px-3 py-2 text-body-sm">
                    <div className="text-caption text-muted-foreground">{item?.etapa.titulo}</div>
                    <div className="font-medium text-foreground">{item?.campo.rotulo ?? k}</div>
                    <div className="text-muted-foreground">
                      {textoValor(item?.campo, item?.campo.valor)} <span aria-hidden="true">→</span>
                      <span className="sr-only">passa a ser</span> <span className="text-foreground">{textoValor(item?.campo, rascunho[k], rotulosEndereco[k])}</span>
                    </div>
                  </li>
                );
              })}
            </ul>
            <div className="space-y-2">
              <h4 className="text-body-sm font-medium text-foreground">Impacto</h4>
              {avisos === null ? (
                <div className="space-y-2"><Skeleton className="h-5 w-full" /><Skeleton className="h-5 w-2/3" /></div>
              ) : avisos.length === 0 ? (
                <p className="text-body-sm text-muted-foreground">Nenhum endereço ou HU fica fora das novas regras.</p>
              ) : (
                <ul className="space-y-2">
                  {avisos.map((a, i) => (
                    <li key={`${a.chave}-${i}`} className="flex items-start gap-2 text-body-sm">
                      <StatusPill tone={a.nivel === "atencao" ? "warning" : "neutral"} className="mt-0.5 shrink-0">
                        {a.nivel === "atencao" ? "Atenção" : "Info"}
                      </StatusPill>
                      <span className="text-foreground">{a.mensagem}</span>
                    </li>
                  ))}
                </ul>
              )}
            </div>
          </div>
          <DialogFooter>
            <Button variant="outline" onClick={() => setRevisando(false)} disabled={salvando}>Voltar</Button>
            <Button onClick={salvar} disabled={salvando || avisos === null}>
              {salvando && <Loader2 className="h-4 w-4 animate-spin" />}
              {salvando ? "Salvando…" : "Salvar alterações"}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      <Dialog open={confirmarDescarte} onOpenChange={setConfirmarDescarte}>
        <DialogContent className="sm:max-w-md">
          <DialogHeader>
            <DialogTitle>Sair sem salvar?</DialogTitle>
            <DialogDescription>
              {pendentes.length === 1 ? "1 alteração será descartada." : `${pendentes.length} alterações serão descartadas.`}
            </DialogDescription>
          </DialogHeader>
          <DialogFooter>
            <Button variant="outline" onClick={() => setConfirmarDescarte(false)}>Continuar editando</Button>
            <Button variant="destructive" onClick={() => { setConfirmarDescarte(false); setRascunho({}); onClose(); }}>Descartar e sair</Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </>
  );
}

interface CampoProps {
  campo: CampoConfig;
  valor: ValorConfig;
  pendente: boolean;
  desabilitado: boolean;
  armazemId: string;
  tenantId: string | null;
  rotuloEndereco?: string | null;
  onChange: (v: ValorConfig, rotulo?: string | null) => void;
}

function Campo({ campo: f, valor, pendente, desabilitado, armazemId, tenantId, onChange }: CampoProps) {
  const id = `cfg-${f.chave.replace(/\./g, "-")}`;
  const foraDoPadrao = !igual(valor, f.padrao);
  const [texto, setTexto] = useState(valor === null || valor === undefined ? "" : String(valor));
  useEffect(() => { if (f.tipo === "inteiro") setTexto(valor === null || valor === undefined ? "" : String(valor)); }, [valor, f.tipo]);

  const rodape = (
    <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
      {f.ajuda && <p className="text-caption text-muted-foreground">{f.ajuda}</p>}
      {f.tipo === "inteiro" && f.min != null && f.max != null && (
        <p className="text-caption text-muted-foreground tabular-nums">Entre {f.min} e {f.max}{f.unidade ? ` ${f.unidade}` : ""}.</p>
      )}
      {pendente && <StatusPill tone="warning">Não salvo</StatusPill>}
      {foraDoPadrao && f.tipo !== "endereco" && (
        <Button type="button" variant="link" className="h-auto p-0 text-caption" disabled={desabilitado} onClick={() => onChange(f.padrao)}>
          <RotateCcw className="h-3.5 w-3.5" aria-hidden="true" />
          Voltar ao padrão ({textoValor(f, f.padrao)})
        </Button>
      )}
    </div>
  );

  if (f.tipo === "booleano") {
    return (
      <div className="space-y-1">
        <div className="flex items-start justify-between gap-4">
          <Label htmlFor={id} className="text-body-sm font-medium leading-5">{f.rotulo}</Label>
          <Switch id={id} checked={!!valor} disabled={desabilitado} onCheckedChange={(v) => onChange(v)} />
        </div>
        {rodape}
      </div>
    );
  }

  if (f.tipo === "opcao") {
    return (
      <div className="space-y-1.5">
        <Label htmlFor={id} className="text-body-sm font-medium">{f.rotulo}</Label>
        <Select value={valor == null ? undefined : String(valor)} onValueChange={(v) => onChange(v)} disabled={desabilitado}>
          <SelectTrigger id={id} className="h-9 max-w-xs"><SelectValue placeholder="Escolha" /></SelectTrigger>
          <SelectContent>
            {(f.opcoes ?? []).map((o) => <SelectItem key={o.valor} value={o.valor}>{o.rotulo}</SelectItem>)}
          </SelectContent>
        </Select>
        {rodape}
      </div>
    );
  }

  if (f.tipo === "inteiro") {
    return (
      <div className="space-y-1.5">
        <Label htmlFor={id} className="text-body-sm font-medium">{f.rotulo}</Label>
        <div className="flex items-center gap-2">
          <Input id={id} type="number" inputMode="numeric" step={1} min={f.min} max={f.max} className="h-9 w-28 tabular-nums"
            value={texto} disabled={desabilitado}
            onChange={(e) => setTexto(e.target.value)}
            onBlur={() => {
              if (texto.trim() === "") { setTexto(valor == null ? "" : String(valor)); return; }
              const n = Number(texto);
              if (Number.isFinite(n)) onChange(Math.trunc(n));
            }} />
          {f.unidade && <span className="text-body-sm text-muted-foreground">{f.unidade}</span>}
        </div>
        {rodape}
      </div>
    );
  }

  // endereco
  return (
    <div className="space-y-1.5">
      <EnderecoSearchInput label={f.rotulo} value={(valor as string | null) ?? null} armazemId={armazemId || null} tenantId={tenantId}
        disabled={desabilitado} onChange={(idEnd, codigo, descricao) => onChange(idEnd, descricao ?? codigo ?? null)} />
      {rodape}
    </div>
  );
}

function Historico({ carregando, erro, itens, campos }: {
  carregando: boolean; erro: unknown;
  itens: { alterado_em: string; usuario: string | null; etapa: string; chave: string; rotulo: string | null; valor_anterior: ValorConfig; valor_novo: ValorConfig }[];
  campos: Map<string, { campo: CampoConfig; etapa: EtapaConfig }>;
}) {
  if (carregando) return <div className="space-y-2">{[0, 1, 2, 3].map((i) => <Skeleton key={i} className="h-12 w-full" />)}</div>;
  if (erro) return <EmptyState title="Não foi possível carregar o histórico" description={parseError(erro, "armazem-config-historico").title} />;
  if (itens.length === 0) return <EmptyState title="Nenhuma alteração registrada" description="Cada regra salva aparece aqui com quem mudou, quando e o valor anterior." />;
  return (
    <ul className="divide-y divide-border rounded-lg border border-border">
      {itens.map((h, i) => {
        const c = campos.get(h.chave);
        return (
          <li key={`${h.alterado_em}-${h.chave}-${i}`} className="space-y-0.5 px-4 py-3">
            <div className="flex flex-wrap items-baseline justify-between gap-2">
              <span className="text-body-sm font-medium text-foreground">{h.rotulo ?? c?.campo.rotulo ?? h.chave}</span>
              <span className="text-caption text-muted-foreground tabular-nums">{formatDateTime(h.alterado_em)}</span>
            </div>
            <div className="text-body-sm text-muted-foreground">
              {textoValor(c?.campo, h.valor_anterior, h.valor_anterior === c?.campo.valor ? undefined : null)} → <span className="text-foreground">{textoValor(c?.campo, h.valor_novo, h.valor_novo === c?.campo.valor ? undefined : null)}</span>
            </div>
            <div className="text-caption text-muted-foreground">{c?.etapa.titulo ?? h.etapa} · {h.usuario ?? "Sistema"}</div>
          </li>
        );
      })}
    </ul>
  );
}
