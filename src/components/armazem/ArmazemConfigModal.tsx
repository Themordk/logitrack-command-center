import { useEffect, useState } from "react";
import { Sheet, SheetContent, SheetHeader, SheetTitle } from "@/components/ui/sheet";
import { Loader2, Save, Trash2, MapPin, Settings2, ShieldCheck, BarChart3, Info, Clock, Scissors, ArrowDownToLine } from "lucide-react";
import { toast } from "sonner";
import { supabase } from "@/integrations/supabase/client";
import { useTenant } from "@/contexts/TenantContext";
import { EnderecoSearchInput } from "./EnderecoSearchInput";
import { DeleteConfirmDialog } from "@/components/crud/DeleteConfirmDialog";
import { parseError } from "@/lib/errorMapper";
import { Switch } from "@/components/ui/switch";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { prazoCancelamentoValido } from "@/lib/armazenagemOrigem";
import { AlertDialog, AlertDialogContent, AlertDialogHeader, AlertDialogTitle, AlertDialogDescription, AlertDialogFooter, AlertDialogCancel, AlertDialogAction } from "@/components/ui/alert-dialog";
import { Separator } from "@/components/ui/separator";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { MODO, MODO_DESCRICAO } from "@/lib/abastecimentoExibicao";
import type { ModoAbast } from "@/lib/abastecimentoService";

import { Tooltip, TooltipContent, TooltipProvider, TooltipTrigger } from "@/components/ui/tooltip";

interface Props {
  open: boolean;
  onClose: () => void;
  armazem: { id: string; descricao: string; empresa_id: string } | null;
}

interface RegraArmazenagem {
  id?: string;
  permite_mistura_sku: boolean;
  permite_mistura_lote: boolean;
  permite_mistura_validade: boolean;
  tolerancia_validade_dias: number;
  usar_cruzamento_curvas: boolean;
  priorizar_consolidacao: boolean;
  
  ativo: boolean;
}

const REGRA_DEFAULTS: RegraArmazenagem = {
  permite_mistura_sku: false,
  permite_mistura_lote: false,
  permite_mistura_validade: false,
  tolerancia_validade_dias: 0,
  usar_cruzamento_curvas: true,
  priorizar_consolidacao: true,
  
  ativo: true,
};

function HelpTip({ text }: { text: string }) {
  return (
    <TooltipProvider>
      <Tooltip>
        <TooltipTrigger asChild>
          <Info className="inline h-3.5 w-3.5 text-muted-foreground cursor-help ml-1" />
        </TooltipTrigger>
        <TooltipContent side="right" className="max-w-xs text-sm">
          <p>{text}</p>
        </TooltipContent>
      </Tooltip>
    </TooltipProvider>
  );
}

function SectionTitle({ icon, title, subtitle }: { icon: React.ReactNode; title: string; subtitle?: string }) {
  return (
    <div className="mb-3">
      <div className="flex items-center gap-2 text-sm font-semibold text-foreground">
        {icon}
        {title}
      </div>
      {subtitle && <p className="text-xs text-muted-foreground mt-0.5">{subtitle}</p>}
    </div>
  );
}

export function ArmazemConfigModal({ open, onClose, armazem }: Props) {
  const { tenantId, usuarioId } = useTenant();
  const [loading, setLoading] = useState(false);
  const [saving, setSaving] = useState(false);
  const [removing, setRemoving] = useState(false);
  const [confirmRemove, setConfirmRemove] = useState(false);

  // Config de endereços
  const [configId, setConfigId] = useState<string | null>(null);
  const [enderecoCancelamentoId, setEnderecoCancelamentoId] = useState<string | null>(null);
  const [gerarTarefaRetirada, setGerarTarefaRetirada] = useState(false);
  const [prazoCancelamentoHoras, setPrazoCancelamentoHoras] = useState(2);
  const [confirmarDesligar, setConfirmarDesligar] = useState(false);
  const [geracaoOriginal, setGeracaoOriginal] = useState(false);
  const [desligamentoConfirmado, setDesligamentoConfirmado] = useState(false);
  const [enderecoAvariaId, setEnderecoAvariaId] = useState<string | null>(null);
  const [enderecoQuarentenaId, setEnderecoQuarentenaId] = useState<string | null>(null);
  const [enderecoArmazenagemAutomaticaId, setEnderecoArmazenagemAutomaticaId] = useState<string | null>(null);

  // Regras de armazenagem
  const [regra, setRegra] = useState<RegraArmazenagem>(REGRA_DEFAULTS);

  const [corteExigeAutorizacao, setCorteExigeAutorizacao] = useState(false);
  const [corteTokenValidadeSeg, setCorteTokenValidadeSeg] = useState(180);

  // Abastecimento de picking com HU
  const [abastModo, setAbastModo] = useState<ModoAbast>("DIRETO");
  const [enderecoStagingId, setEnderecoStagingId] = useState<string | null>(null);
  const [abastPrazoStagingMin, setAbastPrazoStagingMin] = useState(60);
  const [abastNivelSemEmpilhadeira, setAbastNivelSemEmpilhadeira] = useState(1);
  const [abastToleranciaHuPct, setAbastToleranciaHuPct] = useState(10);

  useEffect(() => {
    if (!open || !armazem || !tenantId) return;
    let cancelled = false;
    (async () => {
      setLoading(true);
      const [cfgRes, regRes] = await Promise.all([
        (supabase as any)
          .from("armazem_config")
          .select("id, endereco_cancelamento_id, endereco_avaria_id, endereco_quarentena_id, endereco_armazenagem_automatica_id, corte_exige_autorizacao, corte_token_validade_seg, gerar_tarefa_retirada, prazo_endereco_cancelamento_horas, abast_modo, endereco_staging_id, abast_prazo_staging_min, abast_nivel_sem_empilhadeira, abast_tolerancia_hu_pct")
          .eq("armazem_id", armazem.id)
          .eq("tenant_id", tenantId)
          .maybeSingle(),
        (supabase as any)
          .from("regra_armazenagem")
          .select("id, permite_mistura_sku, permite_mistura_lote, permite_mistura_validade, tolerancia_validade_dias, usar_cruzamento_curvas, priorizar_consolidacao, ativo")
          .eq("armazem_id", armazem.id)
          .eq("tenant_id", tenantId)
          .maybeSingle(),
      ]);
      if (cancelled) return;

      const cfg = cfgRes.data;
      setConfigId(cfg?.id ?? null);
      setEnderecoCancelamentoId(cfg?.endereco_cancelamento_id ?? null);
      setGerarTarefaRetirada(!!cfg?.gerar_tarefa_retirada);
      setGeracaoOriginal(!!cfg?.gerar_tarefa_retirada);
      setDesligamentoConfirmado(false);
      setPrazoCancelamentoHoras(Number(cfg?.prazo_endereco_cancelamento_horas ?? 2));
      setEnderecoAvariaId(cfg?.endereco_avaria_id ?? null);
      setEnderecoQuarentenaId(cfg?.endereco_quarentena_id ?? null);
      setEnderecoArmazenagemAutomaticaId(cfg?.endereco_armazenagem_automatica_id ?? null);
      setCorteExigeAutorizacao(!!cfg?.corte_exige_autorizacao);
      setCorteTokenValidadeSeg(cfg?.corte_token_validade_seg ?? 180);
      setAbastModo((cfg?.abast_modo as ModoAbast) ?? "DIRETO");
      setEnderecoStagingId(cfg?.endereco_staging_id ?? null);
      setAbastPrazoStagingMin(Number(cfg?.abast_prazo_staging_min ?? 60));
      setAbastNivelSemEmpilhadeira(Number(cfg?.abast_nivel_sem_empilhadeira ?? 1));
      setAbastToleranciaHuPct(Number(cfg?.abast_tolerancia_hu_pct ?? 10));

      const reg = regRes.data;
      setRegra(reg ? { ...REGRA_DEFAULTS, ...reg } : { ...REGRA_DEFAULTS });

      setLoading(false);
    })();
    return () => { cancelled = true; };
  }, [open, armazem, tenantId]);

  const updateRegra = <K extends keyof RegraArmazenagem>(field: K, value: RegraArmazenagem[K]) => {
    setRegra((r) => ({ ...r, [field]: value }));
  };

  const handleSave = async () => {
    if (!armazem || !tenantId) return;
    if (!prazoCancelamentoValido(prazoCancelamentoHoras)) { toast.error("O prazo deve ser um número inteiro de pelo menos 1 hora."); return; }
    if (abastModo !== "DIRETO" && !enderecoStagingId) { toast.error("Escolha o endereço de staging ou use o modo Direto ao picking."); return; }
    if (!Number.isInteger(abastPrazoStagingMin) || abastPrazoStagingMin < 1) { toast.error("O prazo no staging deve ser um número inteiro de pelo menos 1 minuto."); return; }
    if (!Number.isInteger(abastNivelSemEmpilhadeira) || abastNivelSemEmpilhadeira < 0) { toast.error("O nível sem empilhadeira deve ser um número inteiro a partir de 0."); return; }
    if (!(abastToleranciaHuPct >= 0 && abastToleranciaHuPct <= 100)) { toast.error("A tolerância deve ficar entre 0% e 100%."); return; }
    if (geracaoOriginal && (!gerarTarefaRetirada || !enderecoCancelamentoId) && !desligamentoConfirmado) { setConfirmarDesligar(true); return; }
    setSaving(true);
    try {
      // 1. Salvar armazem_config
      const cfgPayload: any = {
        tenant_id: tenantId,
        empresa_id: armazem.empresa_id,
        armazem_id: armazem.id,
        endereco_cancelamento_id: enderecoCancelamentoId,
        gerar_tarefa_retirada: gerarTarefaRetirada && !!enderecoCancelamentoId,
        prazo_endereco_cancelamento_horas: prazoCancelamentoHoras,
        endereco_avaria_id: enderecoAvariaId,
        endereco_quarentena_id: enderecoQuarentenaId,
        endereco_armazenagem_automatica_id: enderecoArmazenagemAutomaticaId,
        corte_exige_autorizacao: corteExigeAutorizacao,
        corte_token_validade_seg: Math.min(900, Math.max(30, Math.round(corteTokenValidadeSeg || 180))),
        abast_modo: abastModo,
        endereco_staging_id: abastModo === "DIRETO" ? null : enderecoStagingId,
        abast_prazo_staging_min: abastPrazoStagingMin,
        abast_nivel_sem_empilhadeira: abastNivelSemEmpilhadeira,
        abast_tolerancia_hu_pct: abastToleranciaHuPct,
        ativo: true,
        updated_by: usuarioId,
      };
      if (!configId) cfgPayload.created_by = usuarioId;

      const cfgRes = await (supabase as any)
        .from("armazem_config")
        .upsert(cfgPayload, { onConflict: "tenant_id,armazem_id" })
        .select("id")
        .maybeSingle();
      if (cfgRes.error) throw cfgRes.error;
      if (cfgRes.data?.id) setConfigId(cfgRes.data.id);

      // 2. Salvar regra_armazenagem
      const regPayload: any = {
        tenant_id: tenantId,
        empresa_id: armazem.empresa_id,
        armazem_id: armazem.id,
        permite_mistura_sku: regra.permite_mistura_sku,
        permite_mistura_lote: regra.permite_mistura_lote,
        permite_mistura_validade: regra.permite_mistura_validade,
        tolerancia_validade_dias: regra.tolerancia_validade_dias,
        usar_cruzamento_curvas: regra.usar_cruzamento_curvas,
        priorizar_consolidacao: regra.priorizar_consolidacao,
        
        ativo: regra.ativo,
        updated_by: usuarioId,
      };
      if (!regra.id) regPayload.created_by = usuarioId;

      if (regra.id) {
        const { error } = await (supabase as any)
          .from("regra_armazenagem")
          .update(regPayload)
          .eq("id", regra.id);
        if (error) throw error;
      } else {
        const { data, error } = await (supabase as any)
          .from("regra_armazenagem")
          .insert(regPayload)
          .select("id")
          .maybeSingle();
        if (error) throw error;
        if (data?.id) setRegra((r) => ({ ...r, id: data.id }));
      }

      toast.success("Configurações salvas com sucesso!");
      onClose();
    } catch (err: any) {
      const p = parseError(err, "armazem-config-modal");
      toast.error((!p.errorCode && p.title === "Ocorreu um erro inesperado.") ? "Erro ao salvar configuração." : p.title, { description: p.details || p.instruction || undefined });
    } finally {
      setSaving(false);
    }
  };

  const handleRemove = async () => {
    if (!armazem || !tenantId) return false;
    setRemoving(true);
    try {
      if (configId) {
        const { error } = await (supabase as any)
          .from("armazem_config")
          .delete()
          .eq("id", configId)
          .eq("tenant_id", tenantId);
        if (error) throw error;
      }
      if (regra.id) {
        const { error } = await (supabase as any)
          .from("regra_armazenagem")
          .delete()
          .eq("id", regra.id)
          .eq("tenant_id", tenantId);
        if (error) throw error;
      }
      toast.success("Configuração removida.");
      setConfigId(null);
      setEnderecoCancelamentoId(null);
      setGerarTarefaRetirada(false);
      setGeracaoOriginal(false);
      setPrazoCancelamentoHoras(2);
      setDesligamentoConfirmado(false);
      setConfirmarDesligar(false);
      setEnderecoAvariaId(null);
      setEnderecoQuarentenaId(null);
      setEnderecoArmazenagemAutomaticaId(null);
      setAbastModo("DIRETO");
      setEnderecoStagingId(null);
      setAbastPrazoStagingMin(60);
      setAbastNivelSemEmpilhadeira(1);
      setAbastToleranciaHuPct(10);
      setRegra({ ...REGRA_DEFAULTS });
      setConfirmRemove(false);
      onClose();
      return true;
    } catch (err: any) {
      const p = parseError(err, "armazem-config-modal");
      toast.error((!p.errorCode && p.title === "Ocorreu um erro inesperado.") ? "Erro ao remover configuração." : p.title);
      return false;
    } finally {
      setRemoving(false);
    }
  };

  const hasAnyRecord = !!configId || !!regra.id;

  return (
    <>
      <Sheet open={open} onOpenChange={(v) => !v && onClose()}>
        <SheetContent side="right" className="w-full sm:max-w-2xl !p-0 flex flex-col gap-0">
          <SheetHeader className="px-6 py-4 border-b border-border">
            <SheetTitle className="flex items-center gap-2">
              <Settings2 size={16} className="text-primary" />
              Configurações do Armazém
            </SheetTitle>
            {armazem && (
              <p className="text-xs text-muted-foreground">{armazem.descricao}</p>
            )}
          </SheetHeader>

          <div className="flex-1 overflow-y-auto px-6 py-5 space-y-8">
            {loading ? (
              <div className="py-16 flex items-center justify-center text-muted-foreground">
                <Loader2 size={18} className="animate-spin mr-2" /> Carregando...
              </div>
            ) : (
              <>
                {/* Endereços operacionais */}
                <section>
                  <SectionTitle
                    icon={<MapPin size={14} className="text-primary" />}
                    title="Endereços operacionais"
                    subtitle="Endereços padrão usados por rotinas automáticas do armazém"
                  />
                  <div className="grid grid-cols-1 gap-4">
                    <EnderecoSearchInput
                      label="Endereço de Cancelamento"
                      value={enderecoCancelamentoId}
                      onChange={(id) => setEnderecoCancelamentoId(id)}
                      armazemId={armazem?.id ?? null}
                      tenantId={tenantId}
                    />
                    <div className="space-y-3">
                      <div className="flex items-start justify-between gap-4">
                        <Label htmlFor="gerar-armz-cancelamento" className="text-sm">Gerar tarefas de armazenagem para o endereço de cancelamento</Label>
                        <Switch id="gerar-armz-cancelamento" disabled={!enderecoCancelamentoId || saving} checked={gerarTarefaRetirada} onCheckedChange={v => { if (!v) setConfirmarDesligar(true); else { setGerarTarefaRetirada(true); setDesligamentoConfirmado(false); } }} />
                      </div>
                      <p className="text-xs text-muted-foreground">Ao ativar, cada item que cair neste endereço vira uma tarefa em Coletor &gt; Armazenagem &gt; Armazenar Cancelamentos (inclusive o saldo que já está lá). A Transferência manual a partir deste endereço fica bloqueada.</p>
                      <Label htmlFor="prazo-armz-cancelamento" className="text-xs uppercase tracking-wide text-muted-foreground">Prazo ideal no endereço de cancelamento (horas)</Label>
                      <Input id="prazo-armz-cancelamento" type="number" min={1} step={1} value={prazoCancelamentoHoras} onChange={e => setPrazoCancelamentoHoras(Number(e.target.value))} className="max-w-32" />
                      <p className="text-xs text-muted-foreground">Com 50% do prazo o item fica em ATENÇÃO; com 100% fica VENCIDO, sobe para prioridade URGENTE e o supervisor recebe uma notificação.</p>
                    </div>
                    <EnderecoSearchInput
                      label="Endereço de Avaria"
                      value={enderecoAvariaId}
                      onChange={(id) => setEnderecoAvariaId(id)}
                      armazemId={armazem?.id ?? null}
                      tenantId={tenantId}
                    />
                    <EnderecoSearchInput
                      label="Endereço de Quarentena"
                      value={enderecoQuarentenaId}
                      onChange={(id) => setEnderecoQuarentenaId(id)}
                      armazemId={armazem?.id ?? null}
                      tenantId={tenantId}
                    />
                    <EnderecoSearchInput
                      label="Endereço de Armazenagem Automática"
                      value={enderecoArmazenagemAutomaticaId}
                      onChange={(id) => setEnderecoArmazenagemAutomaticaId(id)}
                      armazemId={armazem?.id ?? null}
                      tenantId={tenantId}
                    />
                  </div>
                </section>

                <Separator />

                {/* Abastecimento de picking com HU */}
                <section>
                  <SectionTitle
                    icon={<ArrowDownToLine size={14} className="text-primary" />}
                    title="Abastecimento de picking"
                    subtitle="Como a HU sai do pulmão até o picking e quando precisa de empilhadeira."
                  />
                  <div className="space-y-4">
                    <div className="space-y-1.5 max-w-xs">
                      <Label htmlFor="abast-modo" className="text-body-sm font-medium">Modo</Label>
                      <Select value={abastModo} onValueChange={(v) => setAbastModo(v as ModoAbast)}>
                        <SelectTrigger id="abast-modo" className="h-9"><SelectValue /></SelectTrigger>
                        <SelectContent>
                          {(Object.keys(MODO) as ModoAbast[]).map((m) => <SelectItem key={m} value={m}>{MODO[m]}</SelectItem>)}
                        </SelectContent>
                      </Select>
                      <p className="text-caption text-muted-foreground">{MODO_DESCRICAO[abastModo]}</p>
                    </div>
                    {abastModo !== "DIRETO" && (
                      <div className="space-y-1.5">
                        <EnderecoSearchInput
                          label="Endereço de staging"
                          value={enderecoStagingId}
                          onChange={(id) => setEnderecoStagingId(id)}
                          armazemId={armazem?.id ?? null}
                          tenantId={tenantId}
                        />
                        <p className="text-caption text-muted-foreground">Onde a HU espera depois de descer. Não pode ser picking nem um dos endereços acima.</p>
                      </div>
                    )}
                    <div className="grid grid-cols-1 gap-4 sm:grid-cols-3">
                      {abastModo !== "DIRETO" && (
                        <div className="space-y-1.5">
                          <Label htmlFor="abast-prazo" className="text-body-sm font-medium">Prazo no staging (min)</Label>
                          <Input id="abast-prazo" type="number" min={1} step={1} className="h-9" value={abastPrazoStagingMin} onChange={(e) => setAbastPrazoStagingMin(Number(e.target.value))} />
                          <p className="text-caption text-muted-foreground">Acima disso a HU aparece como atrasada.</p>
                        </div>
                      )}
                      <div className="space-y-1.5">
                        <Label htmlFor="abast-nivel" className="text-body-sm font-medium">Nível sem empilhadeira</Label>
                        <Input id="abast-nivel" type="number" min={0} step={1} className="h-9" value={abastNivelSemEmpilhadeira} onChange={(e) => setAbastNivelSemEmpilhadeira(Number(e.target.value))} />
                        <p className="text-caption text-muted-foreground">Pulmões até este nível são retirados no lugar.</p>
                      </div>
                      <div className="space-y-1.5">
                        <Label htmlFor="abast-tolerancia" className="text-body-sm font-medium">Tolerância para HU inteira (%)</Label>
                        <Input id="abast-tolerancia" type="number" min={0} max={100} step={1} className="h-9" value={abastToleranciaHuPct} onChange={(e) => setAbastToleranciaHuPct(Number(e.target.value))} />
                        <p className="text-caption text-muted-foreground">Leva a HU inteira mesmo passando do que falta, até este % do máximo.</p>
                      </div>
                    </div>
                  </div>
                </section>

                <Separator />

                {/* Corte na separação */}
                <section>
                  <SectionTitle
                    icon={<Scissors size={14} className="text-primary" />}
                    title="Corte na separação"
                    subtitle="Quando ligado, só Supervisor e Administrador cortam direto. Os demais precisam do login e senha de um supervisor no coletor."
                  />
                  <div className="space-y-4">
                    <div className="flex items-start justify-between gap-4">
                      <Label htmlFor="corte-exige-autorizacao" className="text-sm font-medium">Exigir autorização do supervisor para corte</Label>
                      <Switch id="corte-exige-autorizacao" checked={corteExigeAutorizacao} onCheckedChange={setCorteExigeAutorizacao} />
                    </div>
                    <div className="space-y-1.5 max-w-xs">
                      <Label htmlFor="corte-token-validade" className="text-xs uppercase tracking-wide text-muted-foreground">Validade da autorização (segundos)</Label>
                      <Input id="corte-token-validade" type="number" min={30} max={900} value={corteTokenValidadeSeg}
                        onChange={(e) => setCorteTokenValidadeSeg(Number(e.target.value))} />
                      <p className="text-xs text-muted-foreground">Entre 30 e 900 segundos.</p>
                    </div>
                  </div>
                </section>

                <Separator />

                {/* Regras de mistura */}
                <section>
                  <SectionTitle
                    icon={<ShieldCheck size={14} className="text-primary" />}
                    title="Regras de mistura"
                    subtitle="Controla o que pode coexistir dentro de um mesmo endereço de picking"
                  />
                  <div className="space-y-4">
                    <div className="flex items-start justify-between gap-4">
                      <div className="space-y-0.5">
                        <Label className="text-sm font-medium flex items-center">
                          Permitir mistura de produtos (SKUs)
                          <HelpTip text="Quando ativado, um endereço de picking pode receber mais de um produto diferente." />
                        </Label>
                        <p className="text-xs text-muted-foreground">
                          {regra.permite_mistura_sku ? "Endereços podem ter produtos diferentes" : "Cada endereço aceita apenas um produto"}
                        </p>
                      </div>
                      <Switch checked={regra.permite_mistura_sku} onCheckedChange={(v) => updateRegra("permite_mistura_sku", v)} />
                    </div>

                    <Separator />

                    <div className="flex items-start justify-between gap-4">
                      <div className="space-y-0.5">
                        <Label className="text-sm font-medium flex items-center">
                          Permitir mistura de lotes
                          <HelpTip text="Permite que lotes diferentes do mesmo SKU fiquem no mesmo endereço de picking." />
                        </Label>
                        <p className="text-xs text-muted-foreground">
                          {regra.permite_mistura_lote ? "Lotes diferentes podem coexistir" : "Apenas um lote por endereço para o mesmo produto"}
                        </p>
                      </div>
                      <Switch checked={regra.permite_mistura_lote} onCheckedChange={(v) => updateRegra("permite_mistura_lote", v)} />
                    </div>

                    <Separator />

                    <div className="flex items-start justify-between gap-4">
                      <div className="space-y-0.5">
                        <Label className="text-sm font-medium flex items-center">
                          Permitir mistura de validades
                          <HelpTip text="Se desativado, a tolerância abaixo define a margem em dias." />
                        </Label>
                        <p className="text-xs text-muted-foreground">
                          {regra.permite_mistura_validade ? "Validades diferentes podem coexistir" : "Validades devem respeitar a tolerância configurada"}
                        </p>
                      </div>
                      <Switch checked={regra.permite_mistura_validade} onCheckedChange={(v) => updateRegra("permite_mistura_validade", v)} />
                    </div>

                    {!regra.permite_mistura_validade && (
                      <div className="pl-4 border-l-2 border-primary/20">
                        <Label className="text-sm font-medium flex items-center">
                          Tolerância de validade (dias)
                          <HelpTip text="Diferença máxima em dias entre validades que podem coexistir. Zero = validades devem ser idênticas." />
                        </Label>
                        <div className="flex items-center gap-3 mt-2">
                          <Input
                            type="number"
                            min={0}
                            max={365}
                            value={regra.tolerancia_validade_dias}
                            onChange={(e) => updateRegra("tolerancia_validade_dias", Math.max(0, parseInt(e.target.value) || 0))}
                            className="w-24"
                          />
                          <span className="text-xs text-muted-foreground">
                            {regra.tolerancia_validade_dias === 0
                              ? "Validades devem ser idênticas"
                              : `Aceita diferença de até ${regra.tolerancia_validade_dias} dias`}
                          </span>
                        </div>
                      </div>
                    )}
                  </div>
                </section>

                <Separator />

                {/* Motor de sugestão */}
                <section>
                  <SectionTitle
                    icon={<BarChart3 size={14} className="text-primary" />}
                    title="Motor de sugestão"
                    subtitle="Configura como o sistema sugere endereços de picking"
                  />
                  <div className="space-y-4">
                    <div className="flex items-start justify-between gap-4">
                      <div className="space-y-0.5">
                        <Label className="text-sm font-medium flex items-center">
                          Cruzamento de curvas
                          <HelpTip text="Cruza a curva do produto (A/B/C/D) com a curva do endereço para priorizar sugestão." />
                        </Label>
                        <p className="text-xs text-muted-foreground">
                          {regra.usar_cruzamento_curvas ? "Produto curva A → endereço curva A" : "Curvas não influenciam a sugestão"}
                        </p>
                      </div>
                      <Switch checked={regra.usar_cruzamento_curvas} onCheckedChange={(v) => updateRegra("usar_cruzamento_curvas", v)} />
                    </div>

                    <Separator />

                    <div className="flex items-start justify-between gap-4">
                      <div className="space-y-0.5">
                        <Label className="text-sm font-medium flex items-center">
                          Priorizar consolidação
                          <HelpTip text="Prioriza endereços onde o produto já está presente." />
                        </Label>
                        <p className="text-xs text-muted-foreground">
                          {regra.priorizar_consolidacao ? "Prioriza endereço onde o SKU já está" : "Não prioriza endereço existente"}
                        </p>
                      </div>
                      <Switch checked={regra.priorizar_consolidacao} onCheckedChange={(v) => updateRegra("priorizar_consolidacao", v)} />
                    </div>

                    <Separator />

                    <div className="flex items-start justify-between gap-4">
                      <div className="space-y-0.5">
                        <Label className="text-sm font-medium">Motor ativo</Label>
                        <p className="text-xs text-muted-foreground">
                          {regra.ativo
                            ? "O motor está ativo e sugere endereços com base nestas regras"
                            : "O motor está inativo — o operador escolherá sem sugestão"}
                        </p>
                      </div>
                      <Switch checked={regra.ativo} onCheckedChange={(v) => updateRegra("ativo", v)} />
                    </div>
                  </div>
                </section>

                <Separator />

                {/* Fase 7: faixas e tempos do LMS saíram daqui */}
                <p className="text-xs text-muted-foreground">
                  Faixas de performance e tempos de jornada agora ficam em Produtividade (LMS) › Configurações, por empresa e por armazém.
                </p>
              </>
            )}
          </div>

          <div className="border-t border-border px-6 py-3 flex items-center justify-between gap-2">
            <div>
              {hasAnyRecord && !loading && (
                <button
                  onClick={() => setConfirmRemove(true)}
                  disabled={removing}
                  className="flex items-center gap-2 px-3 py-2 rounded-lg border border-destructive/40 text-xs text-destructive hover:bg-destructive/10 disabled:opacity-50 transition-colors"
                >
                  <Trash2 size={13} /> Remover configuração
                </button>
              )}
            </div>
            <div className="flex gap-2">
              <button
                onClick={onClose}
                className="px-4 py-2 rounded-lg border border-border text-sm text-muted-foreground hover:text-foreground hover:bg-secondary transition-colors"
              >
                Cancelar
              </button>
              <button
                onClick={handleSave}
                disabled={saving || loading}
                className="flex items-center gap-2 px-4 py-2 rounded-lg bg-primary text-primary-foreground text-sm font-medium hover:bg-primary/90 disabled:opacity-50 transition-colors"
              >
                {saving ? <Loader2 size={14} className="animate-spin" /> : <Save size={14} />}
                {saving ? "Salvando..." : "Salvar"}
              </button>
            </div>
          </div>
        </SheetContent>
      </Sheet>

      <AlertDialog open={confirmarDesligar} onOpenChange={setConfirmarDesligar}>
        <AlertDialogContent><AlertDialogHeader><AlertDialogTitle>Desligar armazenagem de cancelamentos?</AlertDialogTitle><AlertDialogDescription>As tarefas abertas de cancelamento serão encerradas. O saldo não é alterado. Deseja continuar?</AlertDialogDescription></AlertDialogHeader><AlertDialogFooter><AlertDialogCancel>Manter ativo</AlertDialogCancel><AlertDialogAction onClick={() => { setGerarTarefaRetirada(false); setDesligamentoConfirmado(true); setConfirmarDesligar(false); }}>Desligar</AlertDialogAction></AlertDialogFooter></AlertDialogContent>
      </AlertDialog>
      <DeleteConfirmDialog
        open={confirmRemove}
        onClose={() => setConfirmRemove(false)}
        onConfirm={handleRemove}
        description="A configuração e as regras deste armazém serão removidas permanentemente."
      />
    </>
  );
}
