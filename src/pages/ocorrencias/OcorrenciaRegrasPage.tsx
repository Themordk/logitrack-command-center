import { Fragment, useMemo, useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import { supabase } from "@/integrations/supabase/client";
import { useTenant } from "@/contexts/TenantContext";
import { EmptyState, PageHeader, PAINEL_CELULAR, SectionCard, StatusPill } from "@/components/ds";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Skeleton } from "@/components/ui/skeleton";
import { Switch } from "@/components/ui/switch";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { cn } from "@/lib/utils";
import { PRIORIDADE_LABEL, filtroArmazemMotivo } from "@/lib/motivoOcorrencia";
import { useOcorrenciaAcesso } from "@/modules/ocorrencias/ocorrenciaAcesso";
import {
  CONTAR_POR_LABEL,
  ETAPA_EVENTO_LABEL,
  FONTE_LABEL,
  ORIGEM_REGRA_LABEL,
  RESULTADO_AJUDA,
  RESULTADO_LABEL,
  agruparPorEtapa,
  aceitaRepeticao,
  argsSalvarRegra,
  descreverRepeticao,
  formDaRegra,
  listarPontos,
  listarRegras,
  mensagemErroRegra,
  ocorrenciaPontosWebKeys,
  ocorrenciaRegrasKeys,
  pontoEfetivo,
  pontoTemConfigNoEscopo,
  regraEfetiva,
  restaurarPonto,
  restaurarRegra,
  resultadosPermitidos,
  salvarPonto,
  salvarRegra,
  validarRegra,
  type ContarPor,
  type EventoRegra,
  type FormRegra,
  type ResultadoRegra,
} from "@/lib/ocorrenciaRegras";

/** Valor de Select para "sem escolha" (o Radix não aceita valor vazio). */
const NENHUM = "__nenhum__";
const TODOS = "todos";

/**
 * Ocorrências › Regras automáticas (Fase 1, 08/12/2026).
 * Para cada situação que o sistema detecta, o cliente escolhe o que ela gera e, nas leituras
 * erradas do coletor, quantas repetições numa janela de tempo abrem a ocorrência.
 * Tudo é decidido e validado no banco; a tela só lê, edita o formulário e envia.
 */
export function OcorrenciaRegrasPage() {
  const { tenantId, armazemId, armazemNome } = useTenant();
  const { pode } = useOcorrenciaAcesso();
  const podeEditar = pode("regras", "UPDATE");
  const [escopo, setEscopo] = useState<string>(TODOS);
  const escopoArmazem = escopo !== TODOS && !!armazemId;
  const armazemEscopo = escopoArmazem ? armazemId : null;
  const [editando, setEditando] = useState<EventoRegra | null>(null);

  const regras = useQuery({
    queryKey: ocorrenciaRegrasKeys.lista(tenantId, armazemEscopo),
    queryFn: () => listarRegras(armazemEscopo),
    enabled: !!tenantId,
  });

  const grupos = useMemo(() => agruparPorEtapa(regras.data ?? []), [regras.data]);
  const personalizadas = (regras.data ?? []).filter((e) => (escopoArmazem ? e.regra_armazem : e.regra_todos)).length;
  const descricaoEscopo = escopoArmazem ? `Armazém ${armazemNome ?? "atual"}` : "Todos os armazéns";

  return (
    <div className="px-6 py-6">
      <PageHeader
        title="Regras automáticas"
        description={`${descricaoEscopo} · ${personalizadas} ${personalizadas === 1 ? "regra personalizada" : "regras personalizadas"} · contagens dos últimos 7 dias`}
      />

      <div className="mb-4 flex flex-wrap items-end gap-3">
        <div className="w-64">
          <Label htmlFor="escopo-regras" className="mb-1 block text-body-sm font-medium">Valer para</Label>
          <Select value={escopo} onValueChange={setEscopo}>
            <SelectTrigger id="escopo-regras" className="h-9">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value={TODOS}>Todos os armazéns</SelectItem>
              {armazemId && <SelectItem value={armazemId}>Só o armazém {armazemNome ?? "atual"}</SelectItem>}
            </SelectContent>
          </Select>
        </div>
        <p className="pb-2 text-caption text-muted-foreground">
          A regra do armazém vale antes da regra de todos os armazéns. Sem regra, vale o padrão.
        </p>
      </div>

      <SectionCard flush>
        {regras.isLoading ? (
          <div className="space-y-2 p-4">
            {Array.from({ length: 8 }).map((_, i) => <Skeleton key={i} className="h-10 w-full" />)}
          </div>
        ) : regras.isError ? (
          <EmptyState
            title="Não foi possível carregar as regras"
            description={mensagemErroRegra(regras.error, "Confira a conexão e tente de novo.").titulo}
            action={<Button variant="outline" size="sm" onClick={() => regras.refetch()}>Tentar de novo</Button>}
          />
        ) : grupos.length === 0 ? (
          <EmptyState title="Nenhuma situação disponível" description="As situações aparecem aqui quando o módulo de ocorrências está ativo." />
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-body-sm">
              <thead className="sticky top-0 z-10 bg-card">
                <tr className="border-b border-border text-left text-caption font-medium text-muted-foreground">
                  <th className="px-3 py-2 font-medium">Situação</th>
                  <th className="px-3 py-2 font-medium">Origem</th>
                  <th className="px-3 py-2 font-medium">Resultado</th>
                  <th className="px-3 py-2 font-medium">Abre ocorrência</th>
                  <th className="px-3 py-2 font-medium">Regra em uso</th>
                  <th className="px-3 py-2 text-right font-medium">Eventos</th>
                  <th className="px-3 py-2 text-right font-medium">Ocorrências</th>
                  <th className="px-3 py-2"><span className="sr-only">Ações</span></th>
                </tr>
              </thead>
              <tbody>
                {grupos.map((g) => (
                  <Fragment key={g.etapa}>
                    <tr className="border-b border-border bg-muted/40">
                      <td colSpan={8} className="px-3 py-1.5 text-caption font-medium text-muted-foreground">
                        {ETAPA_EVENTO_LABEL[g.etapa] ?? g.etapa}
                      </td>
                    </tr>
                    {g.eventos.map((e) => {
                      const ef = regraEfetiva(e);
                      return (
                        <tr key={e.codigo} className="border-b border-border transition-colors hover:bg-muted/50">
                          <td className="px-3 py-2">
                            <div className="text-foreground">{e.descricao}</div>
                            <div className="font-mono text-caption text-muted-foreground">{e.codigo}</div>
                          </td>
                          <td className="px-3 py-2 text-muted-foreground">{FONTE_LABEL[e.fonte]}</td>
                          <td className="px-3 py-2">
                            <StatusPill tone="neutral" dot={false}>{RESULTADO_LABEL[ef.resultado]}</StatusPill>
                          </td>
                          <td className="px-3 py-2 text-foreground">{descreverRepeticao(ef)}</td>
                          <td className={cn("px-3 py-2", ef.origem === "PADRAO" ? "text-muted-foreground" : "text-foreground")}>
                            {ORIGEM_REGRA_LABEL[ef.origem]}
                          </td>
                          <td className="px-3 py-2 text-right tabular-nums">{e.eventos_7d.toLocaleString("pt-BR")}</td>
                          <td className="px-3 py-2 text-right tabular-nums">{e.ocorrencias_7d.toLocaleString("pt-BR")}</td>
                          <td className="px-3 py-2 text-right">
                            {podeEditar && (
                              <Button variant="ghost" size="sm" onClick={() => setEditando(e)}>Editar</Button>
                            )}
                          </td>
                        </tr>
                      );
                    })}
                  </Fragment>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </SectionCard>

      <PontosColetorSection armazemId={armazemEscopo} podeEditar={podeEditar} />

      {editando && (
        <EditarRegraDialog
          key={`${editando.codigo}-${armazemEscopo ?? TODOS}`}
          evento={editando}
          armazemId={armazemEscopo}
          descricaoEscopo={descricaoEscopo}
          onClose={() => setEditando(null)}
        />
      )}
    </div>
  );
}

/** Em quais áreas do coletor aparece o botão "Registrar ocorrência" (Fase 2). */
function PontosColetorSection({ armazemId, podeEditar }: { armazemId: string | null; podeEditar: boolean }) {
  const { tenantId } = useTenant();
  const queryClient = useQueryClient();
  const escopoArmazem = !!armazemId;
  const pontos = useQuery({
    queryKey: ocorrenciaPontosWebKeys.lista(tenantId, armazemId),
    queryFn: () => listarPontos(armazemId),
    enabled: !!tenantId,
  });
  const atualizar = () => queryClient.invalidateQueries({ queryKey: ocorrenciaRegrasKeys.todas });
  const falhou = (err: unknown, padrao: string) => {
    const m = mensagemErroRegra(err, padrao);
    toast.error(m.titulo, m.detalhe ? { description: m.detalhe } : undefined);
  };
  const salvar = useMutation({
    mutationFn: (v: { codigo: string; visivel: boolean }) => salvarPonto(v.codigo, armazemId, v.visivel),
    onSuccess: (_r, v) => { toast.success(v.visivel ? "Botão ligado nesta área." : "Botão desligado nesta área."); void atualizar(); },
    onError: (err) => falhou(err, "Não foi possível salvar."),
  });
  const restaurar = useMutation({
    mutationFn: (codigo: string) => restaurarPonto(codigo, armazemId),
    onSuccess: () => { toast.success("Padrão restaurado."); void atualizar(); },
    onError: (err) => falhou(err, "Não foi possível restaurar o padrão."),
  });
  const ocupado = salvar.isPending || restaurar.isPending;

  return (
    <SectionCard
      flush
      className="mt-6"
      title="Botão Registrar ocorrência no coletor"
      description="Leituras erradas continuam sendo registradas mesmo com o botão desligado. Corte na separação e ocorrência na entrega são sempre exibidos."
    >
      {pontos.isLoading ? (
        <div className="space-y-2 p-4">
          {Array.from({ length: 4 }).map((_, i) => <Skeleton key={i} className="h-10 w-full" />)}
        </div>
      ) : pontos.isError ? (
        <EmptyState
          title="Não foi possível carregar as áreas"
          description={mensagemErroRegra(pontos.error, "Confira a conexão e tente de novo.").titulo}
          action={<Button variant="outline" size="sm" onClick={() => pontos.refetch()}>Tentar de novo</Button>}
        />
      ) : (
        <div className="overflow-x-auto">
          <table className="w-full text-body-sm">
            <thead>
              <tr className="border-b border-border text-left text-caption font-medium text-muted-foreground">
                <th className="px-3 py-2 font-medium">Área do coletor</th>
                <th className="px-3 py-2 font-medium">Botão</th>
                <th className="px-3 py-2 font-medium">Regra em uso</th>
                <th className="px-3 py-2"><span className="sr-only">Ações</span></th>
              </tr>
            </thead>
            <tbody>
              {(pontos.data ?? []).map((p) => {
                const ef = pontoEfetivo(p);
                const idSwitch = `ponto-${p.codigo}`;
                return (
                  <tr key={p.codigo} className="border-b border-border transition-colors last:border-0 hover:bg-muted/50">
                    <td className="px-3 py-2">
                      <div className="text-foreground">{p.area}</div>
                      <div className="text-caption text-muted-foreground">{p.telas}</div>
                    </td>
                    <td className="px-3 py-2">
                      <div className="flex items-center gap-2">
                        <Switch
                          id={idSwitch}
                          checked={ef.visivel}
                          disabled={!podeEditar || ocupado}
                          onCheckedChange={(v) => salvar.mutate({ codigo: p.codigo, visivel: v })}
                          aria-label={`Botão Registrar ocorrência em ${p.area}`}
                        />
                        <Label htmlFor={idSwitch} className="text-body-sm text-foreground">{ef.visivel ? "Aparece" : "Não aparece"}</Label>
                      </div>
                    </td>
                    <td className={cn("px-3 py-2", ef.origem === "PADRAO" ? "text-muted-foreground" : "text-foreground")}>
                      {ORIGEM_REGRA_LABEL[ef.origem]}
                    </td>
                    <td className="px-3 py-2 text-right">
                      {podeEditar && pontoTemConfigNoEscopo(p, escopoArmazem) && (
                        <Button variant="ghost" size="sm" disabled={ocupado} onClick={() => restaurar.mutate(p.codigo)}>Restaurar padrão</Button>
                      )}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}
    </SectionCard>
  );
}

interface EditarProps {
  evento: EventoRegra;
  armazemId: string | null;
  descricaoEscopo: string;
  onClose: () => void;
}

function EditarRegraDialog({ evento, armazemId, descricaoEscopo, onClose }: EditarProps) {
  const { tenantId } = useTenant();
  const queryClient = useQueryClient();
  const escopoArmazem = !!armazemId;
  const [form, setForm] = useState<FormRegra>(() => formDaRegra(evento, escopoArmazem));
  const [tentouSalvar, setTentouSalvar] = useState(false);
  const regraPropria = escopoArmazem ? evento.regra_armazem : evento.regra_todos;
  const herdaDeTodos = escopoArmazem && !evento.regra_armazem && !!evento.regra_todos;
  const erros = validarRegra(evento, form);
  const geraOcorrencia = form.resultado === "TRATAR" || form.resultado === "INFORMATIVA";
  const repete = geraOcorrencia && aceitaRepeticao(evento);
  const set = <K extends keyof FormRegra>(k: K, v: FormRegra[K]) => setForm((f) => ({ ...f, [k]: v }));

  const motivos = useQuery({
    queryKey: ["ocorrencia-regras", "motivos", tenantId, armazemId],
    enabled: !!tenantId && geraOcorrencia,
    queryFn: async () => {
      const { data, error } = await supabase
        .from("motivo_ocorrencia")
        .select("id, descricao, etapa_ocorrencia")
        .eq("tenant_id", tenantId as string)
        .eq("ativo", true)
        .or(filtroArmazemMotivo(armazemId))
        .order("descricao");
      if (error) throw error;
      return data ?? [];
    },
  });
  const perfis = useQuery({
    queryKey: ["ocorrencia-regras", "perfis", tenantId],
    enabled: !!tenantId && geraOcorrencia,
    queryFn: async () => {
      const { data, error } = await supabase.from("perfil").select("id, nome").eq("tenant_id", tenantId as string).eq("ativo", true).order("nome");
      if (error) throw error;
      return data ?? [];
    },
  });
  const motivosDaEtapa = useMemo(() => {
    const todos = motivos.data ?? [];
    const daEtapa = todos.filter((m) => m.etapa_ocorrencia === evento.etapa);
    return daEtapa.length ? daEtapa : todos;
  }, [motivos.data, evento.etapa]);

  const aoTerminar = (msg: string) => {
    toast.success(msg);
    queryClient.invalidateQueries({ queryKey: ocorrenciaRegrasKeys.todas });
    onClose();
  };
  const aoFalhar = (err: unknown, padrao: string) => {
    const m = mensagemErroRegra(err, padrao);
    toast.error(m.titulo, m.detalhe ? { description: m.detalhe } : undefined);
  };

  const salvar = useMutation({
    mutationFn: () => salvarRegra(argsSalvarRegra(evento.codigo, armazemId, evento, form)),
    onSuccess: () => aoTerminar("Regra salva."),
    onError: (err) => aoFalhar(err, "Não foi possível salvar a regra."),
  });
  const restaurar = useMutation({
    mutationFn: () => restaurarRegra(evento.codigo, armazemId),
    onSuccess: () => aoTerminar("Padrão restaurado."),
    onError: (err) => aoFalhar(err, "Não foi possível restaurar o padrão."),
  });
  const ocupado = salvar.isPending || restaurar.isPending;

  const onSalvar = () => {
    setTentouSalvar(true);
    if (Object.keys(erros).length === 0) salvar.mutate();
  };
  const erro = (k: keyof FormRegra) =>
    tentouSalvar && erros[k] ? <p className="mt-1 text-caption text-danger">{erros[k]}</p> : null;

  return (
    <Dialog open onOpenChange={(aberto) => !aberto && !ocupado && onClose()}>
      <DialogContent className={cn("sm:max-w-lg", PAINEL_CELULAR)}>
        <DialogHeader>
          <DialogTitle className="text-heading-sm">Editar regra</DialogTitle>
          <DialogDescription className="text-body-sm">
            {evento.descricao} · {descricaoEscopo}
          </DialogDescription>
        </DialogHeader>

        <div className="space-y-4">
          {herdaDeTodos && (
            <p className="rounded-md border border-border bg-muted/40 px-3 py-2 text-body-sm text-muted-foreground">
              Hoje vale a regra de todos os armazéns. Salvar aqui cria uma regra só para este armazém.
            </p>
          )}

          <div>
            <Label htmlFor="regra-resultado" className="mb-1 block text-body-sm font-medium">Resultado</Label>
            <Select value={form.resultado} onValueChange={(v) => set("resultado", v as ResultadoRegra)}>
              <SelectTrigger id="regra-resultado" className="h-9"><SelectValue /></SelectTrigger>
              <SelectContent>
                {resultadosPermitidos(evento).map((r) => (
                  <SelectItem key={r} value={r}>{RESULTADO_LABEL[r]}</SelectItem>
                ))}
              </SelectContent>
            </Select>
            <p className="mt-1 text-caption text-muted-foreground">
              {RESULTADO_AJUDA[form.resultado]}
              {evento.obrigatorio && " Esta situação vem de uma rotina do sistema e sempre gera ocorrência."}
            </p>
            {erro("resultado")}
          </div>

          {repete && (
            <div>
              <span className="mb-1 block text-body-sm font-medium">Quando abrir a ocorrência</span>
              <div className="grid grid-cols-3 gap-3">
                <div>
                  <Label htmlFor="regra-limite" className="mb-1 block text-caption text-muted-foreground">Vezes</Label>
                  <Input id="regra-limite" inputMode="numeric" className="h-9 tabular-nums" value={form.limite_ocorrencias}
                    onChange={(ev) => set("limite_ocorrencias", ev.target.value)} />
                </div>
                <div>
                  <Label htmlFor="regra-janela" className="mb-1 block text-caption text-muted-foreground">Em até (min)</Label>
                  <Input id="regra-janela" inputMode="numeric" className="h-9 tabular-nums" value={form.janela_minutos}
                    disabled={Number(form.limite_ocorrencias) <= 1}
                    onChange={(ev) => set("janela_minutos", ev.target.value)} />
                </div>
                <div>
                  <Label htmlFor="regra-contar" className="mb-1 block text-caption text-muted-foreground">Contar</Label>
                  <Select value={form.contar_por} onValueChange={(v) => set("contar_por", v as ContarPor)}
                    disabled={Number(form.limite_ocorrencias) <= 1}>
                    <SelectTrigger id="regra-contar" className="h-9"><SelectValue /></SelectTrigger>
                    <SelectContent>
                      {(Object.keys(CONTAR_POR_LABEL) as ContarPor[]).map((c) => (
                        <SelectItem key={c} value={c}>{CONTAR_POR_LABEL[c]}</SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                </div>
              </div>
              <p className="mt-1 text-caption text-muted-foreground">
                Ex.: 2 vezes em 60 min por operador. A 1ª leitura errada só fica registrada; a 2ª dentro de 1 hora abre a
                ocorrência e as seguintes somam nela até ser resolvida.
              </p>
              {erro("limite_ocorrencias")}
              {erro("janela_minutos")}
            </div>
          )}

          {geraOcorrencia && (
            <>
              <div>
                <Label htmlFor="regra-motivo" className="mb-1 block text-body-sm font-medium">Motivo</Label>
                <Select value={form.motivo_ocorrencia_id || NENHUM} onValueChange={(v) => set("motivo_ocorrencia_id", v === NENHUM ? "" : v)}>
                  <SelectTrigger id="regra-motivo" className="h-9"><SelectValue /></SelectTrigger>
                  <SelectContent>
                    <SelectItem value={NENHUM}>Sem motivo</SelectItem>
                    {motivosDaEtapa.map((m) => <SelectItem key={m.id} value={m.id}>{m.descricao}</SelectItem>)}
                  </SelectContent>
                </Select>
                <p className="mt-1 text-caption text-muted-foreground">Usado só quando a rotina não informa um motivo.</p>
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div>
                  <Label htmlFor="regra-prioridade" className="mb-1 block text-body-sm font-medium">Prioridade</Label>
                  <Select value={form.prioridade || NENHUM} onValueChange={(v) => set("prioridade", v === NENHUM ? "" : v)}>
                    <SelectTrigger id="regra-prioridade" className="h-9"><SelectValue /></SelectTrigger>
                    <SelectContent>
                      <SelectItem value={NENHUM}>Do motivo</SelectItem>
                      {["BAIXA", "NORMAL", "ALTA", "CRITICA"].map((p) => <SelectItem key={p} value={p}>{PRIORIDADE_LABEL[p] ?? p}</SelectItem>)}
                    </SelectContent>
                  </Select>
                </div>
                {form.resultado === "TRATAR" && (
                  <div>
                    <Label htmlFor="regra-sla" className="mb-1 block text-body-sm font-medium">Prazo (horas)</Label>
                    <Input id="regra-sla" inputMode="numeric" className="h-9 tabular-nums" placeholder="Do motivo"
                      value={form.sla_horas} onChange={(ev) => set("sla_horas", ev.target.value)} />
                    {erro("sla_horas")}
                  </div>
                )}
              </div>

              <div>
                <Label htmlFor="regra-perfil" className="mb-1 block text-body-sm font-medium">Perfil responsável</Label>
                <Select value={form.perfil_responsavel_id || NENHUM} onValueChange={(v) => set("perfil_responsavel_id", v === NENHUM ? "" : v)}>
                  <SelectTrigger id="regra-perfil" className="h-9"><SelectValue /></SelectTrigger>
                  <SelectContent>
                    <SelectItem value={NENHUM}>Sem responsável</SelectItem>
                    {(perfis.data ?? []).map((p) => <SelectItem key={p.id} value={p.id}>{p.nome}</SelectItem>)}
                  </SelectContent>
                </Select>
                <p className="mt-1 text-caption text-muted-foreground">Fica gravado na ocorrência para indicar quem trata.</p>
              </div>
            </>
          )}
        </div>

        <DialogFooter className="gap-2 sm:justify-between">
          {regraPropria ? (
            <Button variant="ghost" onClick={() => restaurar.mutate()} disabled={ocupado}>Restaurar padrão</Button>
          ) : <span />}
          <div className="flex gap-2">
            <Button variant="outline" onClick={onClose} disabled={ocupado}>Cancelar</Button>
            <Button onClick={onSalvar} disabled={ocupado}>Salvar regra</Button>
          </div>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
