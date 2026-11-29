import { useState } from "react";
import { ENTREGA_GERAR_EM_OPCOES, ENTREGA_PADRAO, normalizarEntregaTipoSaida, resumoEntregaTipoSaida } from "@/lib/entregaTipoSaida";
import { useTenant } from "@/contexts/TenantContext";
import { useCrud } from "@/hooks/useCrud";
import { CrudTable, type ColumnSpec } from "@/components/crud/CrudTable";
import { DeleteConfirmDialog } from "@/components/crud/DeleteConfirmDialog";
import { ImportarDoERPModal, BotaoImportarERP } from "@/components/erp/ImportarDoERPModal";
import { Sheet, SheetContent, SheetHeader, SheetTitle, SheetFooter } from "@/components/ui/sheet";
import { Switch } from "@/components/ui/switch";
import { Badge } from "@/components/ui/badge";
import { PADRAO_EXIBICAO_COLETOR } from "@/lib/exibicaoColetor";
import { MOMENTO_CONFERENCIA_LABEL, MOMENTO_CONFERENCIA_OPCOES, type MomentoConferencia } from "@/lib/momentoConferencia";
import { Save, Loader2 } from "lucide-react";
import { useAcoesCadastro } from "@/lib/acoesCadastro";

const ETAPA_CONCLUSAO_LABEL = { SEPARACAO: "Separação", CONFERENCIA: "Conferência", EMBARQUE: "Embarque" } as const;

/** Espelha a regra do banco (tg_tipo_saida_etapa_conclusao) só para exibir antes de salvar. */
/** Etapas de geração de volume possíveis para as etapas que o tipo executa (mesma regra do banco — A10). */
function etapasVolumePermitidas(t: { realiza_conferencia?: boolean | null; realiza_embarque?: boolean | null }): string[] {
  return ["NENHUMA", "SEPARAÇÃO", ...(t.realiza_conferencia ? ["CONFERÊNCIA"] : []), ...(t.realiza_embarque ? ["CARREGAMENTO"] : [])];
}

function etapaConclusao(t: { realiza_embarque?: boolean | null; realiza_conferencia?: boolean | null }): keyof typeof ETAPA_CONCLUSAO_LABEL {
  if (t.realiza_embarque) return "EMBARQUE";
  if (t.realiza_conferencia) return "CONFERENCIA";
  return "SEPARACAO";
}

export function TiposSaidaPage() {
  const { tenantId, empresaId } = useTenant();
  const acoes = useAcoesCadastro("web.dados-mestres.tipos-saida");
  const crud = useCrud({ table: "tipo_saida", tenantId, orderBy: "descricao" });
  const [modalOpen, setModalOpen] = useState(false);
  const [editItem, setEditItem] = useState<any>(null);
  const [deleteItem, setDeleteItem] = useState<any>(null);
  const [importOpen, setImportOpen] = useState(false);
  const [form, setForm] = useState<Record<string, any>>({});
  const [saving, setSaving] = useState(false);

  const boolBadge = (val: any) => (
    <span className={`inline-flex items-center px-2 py-0.5 rounded text-xs font-medium ${val ? "bg-emerald-500/10 text-emerald-500" : "bg-muted text-muted-foreground"}`}>
      {val ? "Sim" : "Não"}
    </span>
  );

  const prioridadeBadge = (val: string) => {
    const colors: Record<string, string> = {
      BAIXA: "bg-muted text-muted-foreground",
      NORMAL: "bg-blue-500/10 text-blue-500",
      ALTA: "bg-orange-500/10 text-orange-500",
      URGENTE: "bg-red-500/10 text-red-500",
    };
    return <span className={`inline-flex items-center px-2 py-0.5 rounded text-xs font-medium ${colors[val] || colors.NORMAL}`}>{val || "NORMAL"}</span>;
  };

  const columns: ColumnSpec[] = [
    { key: "descricao", label: "Descrição" },
    { key: "codigo_erp", label: "Código ERP" },
    { key: "realiza_conferencia", label: "Realiza Conferência", type: "custom", render: (row) => boolBadge(row.realiza_conferencia) },
    { key: "realiza_embarque", label: "Realiza Embarque", type: "custom", render: (row) => boolBadge(row.realiza_embarque) },
    { key: "realiza_entrega", label: "Entrega", type: "custom", render: (row) => {
      const txt = resumoEntregaTipoSaida(row);
      return txt === "Não" ? boolBadge(false) : (
        <span className="inline-flex items-center px-2 py-0.5 rounded text-xs font-medium bg-emerald-500/10 text-emerald-500">{txt}</span>
      );
    } },
    { key: "etapa_conclusao", label: "Conclui em", type: "custom", render: (row) => (
      <span className="inline-flex items-center px-2 py-0.5 rounded text-xs font-medium bg-green-500/10 text-green-500">
        {ETAPA_CONCLUSAO_LABEL[etapaConclusao(row)]}
      </span>
    ) },
    { key: "momento_conferencia", label: "Modo Conferência", type: "custom", render: (row) => (
      row.realiza_conferencia
        ? <span className="text-xs text-foreground">{MOMENTO_CONFERENCIA_LABEL[row.momento_conferencia as MomentoConferencia] ?? MOMENTO_CONFERENCIA_LABEL.PRE_FATURAMENTO}</span>
        : <span className="text-xs text-muted-foreground">—</span>
    ) },
    { key: "conferencia_checkout", label: "Conferência Checkout", type: "custom", render: (row) => boolBadge(row.conferencia_checkout) },
    { key: "separa_pulmao", label: "Separa Pulmão", type: "custom", render: (row) => boolBadge(row.separa_pulmao) },
    { key: "libera_sem_saldo_picking", label: "Libera s/ Saldo Pick.", type: "custom", render: (row) => boolBadge(row.libera_sem_saldo_picking) },
    { key: "exibe_parceiro_separacao", label: "Coletor", type: "custom", render: (row) => {
      const opcoes = [
        { ativo: row.exibe_parceiro_separacao, label: "Parc. Sep." },
        { ativo: row.exibe_vendedor_separacao, label: "Vend. Sep." },
        { ativo: row.exibe_parceiro_conferencia, label: "Parc. Conf." },
        { ativo: row.exibe_vendedor_conferencia, label: "Vend. Conf." },
      ].filter(({ ativo }) => ativo === true);
      return opcoes.length ? <div className="flex flex-wrap gap-1">
        {opcoes.map(({ label }) => <Badge key={label} variant="outline" className="text-[10px] bg-secondary text-foreground">{label}</Badge>)}
      </div> : "—";
    } },
    { key: "gera_mov_automatico", label: "Gera Mov. Automático", type: "custom", render: (row) => boolBadge(row.gera_mov_automatico) },
    { key: "libera_mov_automatico", label: "Libera Mov. Automático", type: "custom", render: (row) => boolBadge(row.libera_mov_automatico) },
    { key: "conferencia_cega", label: "Conf. Cega", type: "custom", render: (row) => boolBadge(row.conferencia_cega) },
    { key: "gera_volume_etapa", label: "Gera Volume Em", type: "custom", render: (row) => (
      <span className="inline-flex items-center px-2 py-0.5 rounded text-xs font-medium bg-blue-500/10 text-blue-500">
        {row.gera_volume_etapa || "NENHUMA"}
      </span>
    ) },
    { key: "gera_abastecimento_automatico", label: "Abast. Automático", type: "custom", render: (row) => boolBadge(row.gera_abastecimento_automatico) },
    { key: "prioridade", label: "Prioridade", type: "custom", render: (row) => prioridadeBadge(row.prioridade) },
    { key: "reserva_separacao_movimento", label: "Reserva Sep. Movimento", type: "custom", render: (row) => boolBadge(row.reserva_separacao_movimento) },
    { key: "reserva_conferencia_movimento", label: "Reserva Conf. Movimento", type: "custom", render: (row) => boolBadge(row.reserva_conferencia_movimento) },
    { key: "ativo", label: "Status", type: "badge" },
  ];

  const openModal = (item: any | null) => {
    setEditItem(item);
    setForm(item ? { libera_sem_saldo_picking: false, ...PADRAO_EXIBICAO_COLETOR, ...ENTREGA_PADRAO, ...item } : {
      ...ENTREGA_PADRAO,
      descricao: "", codigo_erp: "", prioridade: "NORMAL",
      realiza_conferencia: true, conferencia_checkout: false, conferencia_cega: false, realiza_embarque: false, exige_confirmacao_veiculo: false, reserva_embarque_carga: false, permite_mesmo_operador_conf_emb: true, libera_embarque_automatico: false,
      momento_conferencia: "PRE_FATURAMENTO",
      separa_pulmao: false, ...PADRAO_EXIBICAO_COLETOR, gera_volume_etapa: "CONFERÊNCIA",
      reimprime_volume_nf: false, divergencia_volume_nf: "AVISAR",
      gera_mov_automatico: false, libera_mov_automatico: false,
      gera_abastecimento_automatico: false,
      libera_sem_saldo_picking: false,
      reserva_separacao_movimento: true, reserva_conferencia_movimento: true,
      permite_mesmo_operador_sep_conf: true,
      ativo: true,
    });
    setModalOpen(true);
  };

  const set = (name: string, value: any) => setForm((p) => ({ ...p, [name]: value }));

  const handleSave = async () => {
    if (!form.descricao) return;
    setSaving(true);
    const payload: any = normalizarEntregaTipoSaida<Record<string, any>>({ ...PADRAO_EXIBICAO_COLETOR, ...form, empresa_id: empresaId });
    delete payload.etapa_conclusao; // calculada no banco (gatilho) a partir das etapas ligadas
    if (!payload.realiza_conferencia) {
      payload.conferencia_checkout = false;
      payload.conferencia_cega = false;
      payload.reserva_conferencia_movimento = true;
      payload.permite_mesmo_operador_sep_conf = true;
      payload.permite_mesmo_operador_conf_emb = true;
      payload.momento_conferencia = "PRE_FATURAMENTO";
    }
    if (!payload.realiza_embarque) {
      payload.exige_confirmacao_veiculo = false;
      payload.reserva_embarque_carga = false;
      payload.permite_mesmo_operador_conf_emb = true;
      payload.libera_embarque_automatico = false;
    }
    if (!etapasVolumePermitidas(payload).includes(payload.gera_volume_etapa || "NENHUMA")) {
      payload.gera_volume_etapa = "NENHUMA";
    }
    if (payload.momento_conferencia !== "POS_FATURAMENTO") {
      payload.momento_conferencia = "PRE_FATURAMENTO";
    }
    const ok = editItem
      ? await crud.update(editItem.id, payload)
      : await crud.create(payload);
    setSaving(false);
    if (ok) setModalOpen(false);
  };

  const inputClass = "w-full h-10 px-3 rounded-lg border border-border bg-secondary/40 text-sm text-foreground placeholder:text-muted-foreground outline-none focus:border-primary focus:ring-1 focus:ring-primary/30";
  const sectionClass = "space-y-3 p-4 rounded-lg border border-border/50 bg-secondary/20";
  const sectionTitleClass = "text-xs font-semibold text-muted-foreground uppercase tracking-wide mb-3";

  return (
    <>
      <CrudTable
        title="Tipos de Saída"
        columns={columns}
        data={crud.data}
        loading={crud.loading}
        search={crud.search}
        onSearchChange={crud.setSearch}
        page={crud.page}
        totalPages={crud.totalPages}
        total={crud.total}
        pageSize={crud.pageSize}
        onPageChange={crud.setPage}
        onNew={() => openModal(null)}
        canCreate={acoes.criar}
        canEdit={acoes.editar}
        canDelete={acoes.excluir}
        onEdit={(row) => openModal(row)}
        onDelete={(row) => setDeleteItem(row)}
        headerActions={<BotaoImportarERP evento="importar.tipo_saida" onClick={() => setImportOpen(true)} />}
        newLabel="Novo Tipo de Saída"
      />

      <ImportarDoERPModal
        isOpen={importOpen}
        onClose={() => setImportOpen(false)}
        onSuccess={() => crud.refresh()}
        config={{
          evento: "importar.tipo_saida",
          titulo: "Importar tipo de saída do ERP",
          labelCampo: "código do tipo de saída no ERP",
          placeholderCampo: "Ex: 5.102",
          tipoCampo: "text",
          entidade: "somente_fluxo",
          mensagemSemFluxo:
            "A importação de tipos de saída usa um fluxo do Retorno ao ERP. Peça ao suporte ou ao administrador para ativar um fluxo com o gatilho Importar do ERP desta tela.",
        }}
      />

      <Sheet open={modalOpen} onOpenChange={(v) => !v && setModalOpen(false)}>
        <SheetContent side="right" className="w-full sm:max-w-2xl !p-0 flex flex-col gap-0">
          <SheetHeader className="px-6 py-4 border-b border-border shrink-0">
            <SheetTitle>{editItem ? "Editar Tipo de Saída" : "Novo Tipo de Saída"}</SheetTitle>
          </SheetHeader>

          <div className="flex-1 overflow-y-auto px-6 py-4">
            <div className="space-y-5">
            {/* ── Dados gerais ── */}
            <div className={sectionClass}>
              <p className={sectionTitleClass}>Dados gerais</p>
              <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
                <div>
                  <label className="block text-xs font-medium text-muted-foreground mb-1.5">Descrição *</label>
                  <input value={form.descricao || ""} onChange={(e) => set("descricao", e.target.value)} placeholder="Tipo de saída" className={inputClass} />
                </div>
                <div>
                  <label className="block text-xs font-medium text-muted-foreground mb-1.5">Código ERP</label>
                  <input value={form.codigo_erp || ""} onChange={(e) => set("codigo_erp", e.target.value)} placeholder="Código no ERP" className={inputClass} />
                </div>
                <div>
                  <label className="block text-xs font-medium text-muted-foreground mb-1.5">Prioridade *</label>
                  <select value={form.prioridade || "NORMAL"} onChange={(e) => set("prioridade", e.target.value)} className={inputClass}>
                    {["BAIXA", "NORMAL", "ALTA", "URGENTE"].map((v) => <option key={v} value={v}>{v}</option>)}
                  </select>
                </div>
              </div>
              <div className="mt-4 rounded-md border border-border bg-background/40 px-3 py-2">
                <p className="text-sm text-foreground">
                  Este tipo conclui ao fim da: <b>{ETAPA_CONCLUSAO_LABEL[etapaConclusao(form)]}</b>
                </p>
                <p className="text-xs text-muted-foreground mt-0.5">
                  A onda fica concluída na última etapa ligada (separação → conferência → embarque). Ondas já liberadas mantêm a regra da liberação.
                </p>
              </div>
            </div>

            {/* ── Informações exibidas no coletor ── */}
            <div className={sectionClass}>
              <p className={sectionTitleClass}>Informações exibidas no coletor</p>
              <p className="text-xs text-muted-foreground">Escolha o que o operador vê ao escolher a onda no coletor.</p>
              <div className="grid grid-cols-3 items-center gap-x-2 gap-y-3">
                <div />
                <span className="text-xs text-muted-foreground uppercase text-center">Separação</span>
                <span className={`text-xs text-muted-foreground uppercase text-center ${!form.realiza_conferencia ? "opacity-50" : ""}`}>Conferência</span>
                {([
                  ["Parceiro", "exibe_parceiro_separacao", "exibe_parceiro_conferencia"],
                  ["Vendedor", "exibe_vendedor_separacao", "exibe_vendedor_conferencia"],
                ] as const).map(([label, separacao, conferencia]) => (
                  <div key={label} className="contents">
                    <span className="text-sm text-foreground">{label}</span>
                    <div className="flex justify-center">
                      <Switch aria-label={`Exibir ${label.toLowerCase()} na separação`} checked={!!form[separacao]} onCheckedChange={(v) => set(separacao, v)} />
                    </div>
                    <div className={`flex justify-center ${!form.realiza_conferencia ? "opacity-50" : ""}`}>
                      <Switch aria-label={`Exibir ${label.toLowerCase()} na conferência`} checked={!!form[conferencia]} onCheckedChange={(v) => set(conferencia, v)} disabled={!form.realiza_conferencia} />
                    </div>
                  </div>
                ))}
              </div>
              <p className="text-[11px] text-muted-foreground">Em ondas com pedidos de tipos diferentes, a informação só aparece se todos os tipos permitirem.</p>
            </div>

            {/* ── Separação ── */}
            <div className={sectionClass}>
              <p className={sectionTitleClass}>Separação e volume</p>
              <div className="space-y-3">
                <div className="flex items-center gap-3">
                  <Switch
                    id="separa-pulmao"
                    checked={!!form.separa_pulmao}
                    onCheckedChange={(v) => set("separa_pulmao", v)}
                  />
                  <div>
                    <label htmlFor="separa-pulmao" className="text-sm text-foreground">Separa pulmão</label>
                    <p className="text-xs text-muted-foreground">
                      {form.separa_pulmao
                        ? "A separação também pode buscar o produto direto nos endereços de pulmão quando o picking não tiver saldo"
                        : "A separação busca o produto somente nos endereços de picking"}
                    </p>
                  </div>
                </div>
                <div className="flex items-center gap-3">
                  <Switch
                    id="libera-sem-saldo-picking"
                    checked={!!form.libera_sem_saldo_picking}
                    onCheckedChange={(v) => set("libera_sem_saldo_picking", v)}
                  />
                  <div>
                    <label htmlFor="libera-sem-saldo-picking" className="text-sm text-foreground">Libera sem saldo no picking</label>
                    <p className="text-xs text-muted-foreground">
                      {form.libera_sem_saldo_picking
                        ? `Libera a onda mesmo com item zerado no picking ou sem picking mapeado. O item aparece no coletor com aviso e só pode ser coletado após abastecimento/mapeamento, ou cortado.${form.gera_abastecimento_automatico ? " O abastecimento do pulmão para o picking é gerado automaticamente na liberação." : ""}`
                        : "A onda só é liberada quando todos os itens têm saldo no picking"}
                    </p>
                  </div>
                </div>
                <div>
                  <label className="block text-xs font-medium text-muted-foreground mb-1.5">Gera volume na etapa</label>
                  <select aria-label="Gera volume na etapa"
                    value={etapasVolumePermitidas(form).includes(form.gera_volume_etapa || "NENHUMA") ? (form.gera_volume_etapa || "NENHUMA") : "NENHUMA"}
                    onChange={(e) => set("gera_volume_etapa", e.target.value)} className={inputClass}>
                    {etapasVolumePermitidas(form).map((v) => <option key={v} value={v}>{v}</option>)}
                  </select>
                  <p className="text-xs text-muted-foreground mt-1">
                    {({
                      NENHUMA: "Não gera volumes de expedição. Se o tipo realiza embarque, os volumes são gerados no próprio embarque.",
                      "SEPARAÇÃO": "Os volumes e as etiquetas são gerados ao final da separação.",
                      "CONFERÊNCIA": "Os volumes e as etiquetas são gerados ao final da conferência.",
                      CARREGAMENTO: "Os volumes e as etiquetas são gerados no embarque, pelo operador no coletor.",
                    } as Record<string, string>)[etapasVolumePermitidas(form).includes(form.gera_volume_etapa || "NENHUMA") ? (form.gera_volume_etapa || "NENHUMA") : "NENHUMA"]}
                    {!form.realiza_conferencia && !form.realiza_embarque && " Conferência e carregamento aparecem aqui quando a etapa correspondente está ligada."}
                  </p>
                </div>
                <div className="flex items-center gap-3">
                  <Switch
                    id="reimprime-volume-nf"
                    checked={!!form.reimprime_volume_nf}
                    onCheckedChange={(v) => set("reimprime_volume_nf", v)}
                  />
                  <div>
                    <label htmlFor="reimprime-volume-nf" className="text-sm text-foreground">Reimprimir etiqueta de volume quando a NF for autorizada</label>
                    <p className="text-xs text-muted-foreground">
                      {form.reimprime_volume_nf
                        ? "As etiquetas já impressas sem a NF saem de novo, com número e chave da NF, na mesma impressora. Volumes já expedidos ficam de fora."
                        : "As etiquetas não são reimpressas. A NF só aparece nas etiquetas impressas depois da autorização."}
                    </p>
                  </div>
                </div>
                <div>
                  <label className="block text-xs font-medium text-muted-foreground mb-1.5">Volumes diferentes da NF</label>
                  <select aria-label="Volumes diferentes da NF"
                    value={form.divergencia_volume_nf || "AVISAR"}
                    onChange={(e) => set("divergencia_volume_nf", e.target.value)} className={inputClass}>
                    <option value="AVISAR">Avisar</option>
                    <option value="BLOQUEAR">Bloquear</option>
                    <option value="IGNORAR">Ignorar</option>
                  </select>
                  <p className="text-xs text-muted-foreground mt-1">
                    {({
                      AVISAR: "Quando a quantidade de volumes do WMS difere da NF autorizada, o operador é avisado e uma ocorrência é registrada.",
                      BLOQUEAR: "Não deixa gerar volumes em quantidade diferente da NF autorizada nem fechar a carga com divergência. Uma ocorrência é registrada.",
                      IGNORAR: "Não compara a quantidade de volumes com a NF.",
                    } as Record<string, string>)[form.divergencia_volume_nf || "AVISAR"]}
                  </p>
                </div>
              </div>
            </div>

            {/* ── Conferência ── */}
            <div className={sectionClass}>
              <p className={sectionTitleClass}>Conferência</p>
              <div className="space-y-3">
                <div className="flex items-center gap-3">
                  <Switch
                    id="realiza-conferencia"
                    checked={!!form.realiza_conferencia}
                    onCheckedChange={(v) => set("realiza_conferencia", v)}
                  />
                  <div>
                    <label htmlFor="realiza-conferencia" className="text-sm text-foreground">Realiza conferência</label>
                    <p className="text-xs text-muted-foreground">
                      {form.realiza_conferencia
                        ? "Depois da separação, a onda passa pela conferência no coletor"
                        : "A onda não passa por conferência: segue direto da separação para a próxima etapa"}
                    </p>
                  </div>
                </div>
                <div className="flex items-center gap-3">
                  <Switch
                    id="conferencia-checkout"
                    checked={!!form.conferencia_checkout}
                    onCheckedChange={(v) => set("conferencia_checkout", v)}
                    disabled={!form.realiza_conferencia}
                    className={!form.realiza_conferencia ? "opacity-50" : ""}
                  />
                  <div>
                    <label htmlFor="conferencia-checkout" className={`text-sm ${!form.realiza_conferencia ? "text-muted-foreground opacity-50" : "text-foreground"}`}>Conferência checkout</label>
                    <p className={`text-xs ${!form.realiza_conferencia ? "text-muted-foreground opacity-30" : "text-muted-foreground"}`}>
                      {form.conferencia_checkout
                        ? "Cada leitura soma a quantidade da embalagem lida, sem digitar (vale para operadores com checkout liberado no cadastro de usuários)"
                        : "O operador lê o produto e digita a quantidade conferida"}
                    </p>
                  </div>
                </div>
                <div className="flex items-center gap-3">
                  <Switch
                    id="conferencia-cega"
                    checked={!!form.conferencia_cega}
                    onCheckedChange={(v) => set("conferencia_cega", v)}
                    disabled={!form.realiza_conferencia}
                    className={!form.realiza_conferencia ? "opacity-50" : ""}
                  />
                  <div>
                    <label htmlFor="conferencia-cega" className={`text-sm ${!form.realiza_conferencia ? "text-muted-foreground opacity-50" : "text-foreground"}`}>Conferência cega</label>
                    <p className={`text-xs ${!form.realiza_conferencia ? "text-muted-foreground opacity-30" : "text-muted-foreground"}`}>
                      {form.conferencia_cega
                        ? "O operador não vê a quantidade esperada; o sistema compara o que ele contou com o separado"
                        : "O operador vê a quantidade esperada de cada item durante a conferência"}
                    </p>
                  </div>
                </div>
                <div className={`pt-1 ${!form.realiza_conferencia ? "opacity-50" : ""}`}>
                  <label htmlFor="momento-conferencia" className="text-xs text-muted-foreground mb-1 block">Modo de conferência</label>
                  <select
                    id="momento-conferencia"
                    value={form.realiza_conferencia ? (form.momento_conferencia || "PRE_FATURAMENTO") : "PRE_FATURAMENTO"}
                    onChange={(e) => set("momento_conferencia", e.target.value)}
                    disabled={!form.realiza_conferencia}
                    className={inputClass}
                  >
                    {MOMENTO_CONFERENCIA_OPCOES.map((o) => (
                      <option key={o.value} value={o.value}>{o.label}</option>
                    ))}
                  </select>
                  <p className="text-xs text-muted-foreground mt-1">
                    {form.momento_conferencia === "POS_FATURAMENTO" && form.realiza_conferencia
                      ? "A onda só aparece na conferência do coletor depois que todos os pedidos tiverem NF autorizada vinculada (enviada pelo ERP)."
                      : "A onda aparece na conferência assim que a separação termina, antes da emissão da NF."}
                  </p>
                </div>
                <div className="flex items-center gap-3">
                  <Switch
                    id="permite-mesmo-operador"
                    checked={form.permite_mesmo_operador_sep_conf !== false}
                    onCheckedChange={(v) => set("permite_mesmo_operador_sep_conf", v)}
                    disabled={!form.realiza_conferencia}
                    className={!form.realiza_conferencia ? "opacity-50" : ""}
                  />
                  <div>
                    <label htmlFor="permite-mesmo-operador" className={`text-sm ${!form.realiza_conferencia ? "text-muted-foreground opacity-50" : "text-foreground"}`}>
                      Permite o mesmo operador separar e conferir
                    </label>
                    <p className={`text-xs ${!form.realiza_conferencia ? "text-muted-foreground opacity-30" : "text-muted-foreground"}`}>
                      {form.permite_mesmo_operador_sep_conf !== false
                        ? "Quem separou a onda também pode conferi-la"
                        : "Quem separou a onda não pode conferi-la"}
                    </p>
                  </div>
                </div>
              </div>
            </div>

            {/* ── Embarque e conclusão ── */}
            <div className={sectionClass}>
              <p className={sectionTitleClass}>Embarque e conclusão</p>
              <div className="space-y-3">
                <div className="flex items-center gap-3">
                  <Switch
                    id="realiza-embarque"
                    checked={!!form.realiza_embarque}
                    onCheckedChange={(v) => set("realiza_embarque", v)}
                  />
                  <div>
                    <label htmlFor="realiza-embarque" className="text-sm text-foreground">Realiza embarque</label>
                    <p className="text-xs text-muted-foreground">
                      {form.realiza_embarque
                        ? "As ondas entram na Montagem de Carga e os volumes são bipados no veículo pelo coletor"
                        : "A onda é concluída sem montagem de carga nem embarque no coletor"}
                    </p>
                  </div>
                </div>
                <div className="flex items-center gap-3">
                  <Switch
                    id="exige-confirmacao-veiculo"
                    checked={!!form.exige_confirmacao_veiculo}
                    onCheckedChange={(v) => set("exige_confirmacao_veiculo", v)}
                    disabled={!form.realiza_embarque}
                    className={!form.realiza_embarque ? "opacity-50" : ""}
                  />
                  <div>
                    <label htmlFor="exige-confirmacao-veiculo" className={`text-sm ${!form.realiza_embarque ? "text-muted-foreground opacity-50" : "text-foreground"}`}>Exige confirmação do veículo no embarque</label>
                    <p className={`text-xs ${!form.realiza_embarque ? "text-muted-foreground opacity-30" : "text-muted-foreground"}`}>
                      {!form.realiza_embarque
                        ? "Disponível quando o tipo realiza embarque"
                        : form.exige_confirmacao_veiculo
                        ? "Em carga de veículo próprio, o operador bipa o QR da etiqueta do veículo antes dos volumes (etiqueta impressa no cadastro de veículos)"
                        : "O embarque começa direto pelos volumes, sem ler a etiqueta do veículo"}
                    </p>
                  </div>
                </div>
                <div className="flex items-center gap-3">
                  <Switch
                    id="permite-mesmo-operador-conf-emb"
                    checked={form.permite_mesmo_operador_conf_emb !== false}
                    onCheckedChange={(v) => set("permite_mesmo_operador_conf_emb", v)}
                    disabled={!form.realiza_embarque || !form.realiza_conferencia}
                    className={!form.realiza_embarque || !form.realiza_conferencia ? "opacity-50" : ""}
                  />
                  <div>
                    <label htmlFor="permite-mesmo-operador-conf-emb" className={`text-sm ${!form.realiza_embarque || !form.realiza_conferencia ? "text-muted-foreground opacity-50" : "text-foreground"}`}>
                      Permite o mesmo operador conferir e embarcar
                    </label>
                    <p className={`text-xs ${!form.realiza_embarque || !form.realiza_conferencia ? "text-muted-foreground opacity-30" : "text-muted-foreground"}`}>
                      {!form.realiza_embarque || !form.realiza_conferencia
                        ? "Disponível quando o tipo realiza conferência e embarque"
                        : form.permite_mesmo_operador_conf_emb !== false
                        ? "Quem conferiu a onda também pode embarcá-la"
                        : "Quem conferiu a onda não pode embarcar a carga dela"}
                    </p>
                  </div>
                </div>
              </div>
            </div>

            {/* ── Entrega ── */}
            <div className={sectionClass}>
              <p className={sectionTitleClass}>Entrega</p>
              <p className="text-xs text-muted-foreground mb-3">
                {form.realiza_embarque
                  ? "Define se os pedidos deste tipo geram demanda para o menu Entregas do coletor (carga de veículo próprio com entregador vinculado)."
                  : "Disponível quando o tipo realiza embarque: só pedidos que entram em carga podem ir para entrega."}
              </p>
              <div className="space-y-3">
                <div className="flex items-center gap-3">
                  <Switch
                    id="realiza-entrega"
                    checked={!!form.realiza_entrega && !!form.realiza_embarque}
                    onCheckedChange={(v) => set("realiza_entrega", v)}
                    disabled={!form.realiza_embarque}
                    className={!form.realiza_embarque ? "opacity-50" : ""}
                  />
                  <div>
                    <label htmlFor="realiza-entrega" className={`text-sm ${!form.realiza_embarque ? "text-muted-foreground opacity-50" : "text-foreground"}`}>Realiza entrega</label>
                    <p className={`text-xs ${!form.realiza_embarque ? "text-muted-foreground opacity-30" : "text-muted-foreground"}`}>
                      {!form.realiza_embarque
                        ? "Disponível quando o tipo realiza embarque"
                        : form.realiza_entrega
                        ? "Os pedidos deste tipo vão para o entregador do veículo da carga"
                        : "Nenhuma demanda de entrega é enviada para pedidos deste tipo"}
                    </p>
                  </div>
                </div>
                <div className="space-y-1.5">
                  <label className={`text-sm ${!form.realiza_embarque || !form.realiza_entrega ? "text-muted-foreground opacity-50" : "text-foreground"}`}>
                    Gerar entrega quando a carga estiver
                  </label>
                  <div className="grid grid-cols-2 gap-2" role="radiogroup" aria-label="Gerar entrega quando a carga estiver">
                    {ENTREGA_GERAR_EM_OPCOES.map((o) => {
                      const ativo = (form.entrega_gerar_em || "FECHADA") === o.value;
                      const desab = !form.realiza_embarque || !form.realiza_entrega;
                      return (
                        <button
                          key={o.value}
                          type="button"
                          role="radio"
                          aria-checked={ativo}
                          disabled={desab}
                          onClick={() => set("entrega_gerar_em", o.value)}
                          className={`text-left rounded-md border px-3 py-2 transition-colors ${desab ? "opacity-50 cursor-not-allowed" : "hover:bg-secondary/50"} ${ativo ? "border-primary bg-primary/10" : "border-border"}`}
                        >
                          <span className="block text-sm text-foreground">{o.label}</span>
                          <span className="block text-[11px] text-muted-foreground leading-snug">{o.descricao}</span>
                        </button>
                      );
                    })}
                  </div>
                </div>
                <div className="flex items-center gap-3">
                  <Switch
                    id="entrega-confere-volume"
                    checked={!!form.entrega_confere_volume && !!form.realiza_entrega && !!form.realiza_embarque}
                    onCheckedChange={(v) => set("entrega_confere_volume", v)}
                    disabled={!form.realiza_embarque || !form.realiza_entrega}
                    className={!form.realiza_embarque || !form.realiza_entrega ? "opacity-50" : ""}
                  />
                  <div>
                    <label htmlFor="entrega-confere-volume" className={`text-sm ${!form.realiza_embarque || !form.realiza_entrega ? "text-muted-foreground opacity-50" : "text-foreground"}`}>
                      Confere volume na entrega
                    </label>
                    <p className={`text-xs ${!form.realiza_embarque || !form.realiza_entrega ? "text-muted-foreground opacity-30" : "text-muted-foreground"}`}>
                      {!form.realiza_embarque || !form.realiza_entrega
                        ? "Disponível quando o tipo realiza entrega"
                        : form.entrega_confere_volume
                        ? "Entrega garantida: o entregador lê cada volume do pedido no cliente antes de confirmar (falta só com ocorrência registrada)"
                        : "O entregador confirma a entrega sem ler os volumes"}
                    </p>
                  </div>
                </div>
              </div>
            </div>

            {/* ── Reserva de tarefas ── */}
            <div className={sectionClass}>
              <p className={sectionTitleClass}>Reserva de tarefas</p>
              <p className="text-xs text-muted-foreground mb-3">
                Define se a onda (ou a carga, no embarque) inteira é reservada para 1 operador ou se múltiplos operadores podem trabalhar simultaneamente.
              </p>
              <div className="space-y-3">
                <div className="flex items-center gap-3">
                  <Switch
                    checked={!!form.reserva_separacao_movimento}
                    onCheckedChange={(v) => set("reserva_separacao_movimento", v)}
                  />
                  <div>
                    <label className="text-sm text-foreground">Reserva todo o movimento na separação</label>
                    <p className="text-xs text-muted-foreground">
                      {form.reserva_separacao_movimento
                        ? "Apenas 1 operador pode separar a onda"
                        : "Múltiplos operadores podem separar a mesma onda"}
                    </p>
                  </div>
                </div>
                <div className="flex items-center gap-3">
                  <Switch
                    checked={!!form.reserva_conferencia_movimento}
                    onCheckedChange={(v) => set("reserva_conferencia_movimento", v)}
                    disabled={!form.realiza_conferencia}
                    className={!form.realiza_conferencia ? "opacity-50" : ""}
                  />
                  <div>
                    <label className={`text-sm ${!form.realiza_conferencia ? "text-muted-foreground opacity-50" : "text-foreground"}`}>
                      Reserva todo o movimento na conferência
                    </label>
                    <p className={`text-xs ${!form.realiza_conferencia ? "text-muted-foreground opacity-30" : "text-muted-foreground"}`}>
                      {form.reserva_conferencia_movimento
                        ? "Apenas 1 operador pode conferir a onda"
                        : "Múltiplos operadores podem conferir a mesma onda"}
                    </p>
                  </div>
                </div>
                <div className="flex items-center gap-3">
                  <Switch
                    id="reserva-embarque-carga"
                    checked={!!form.reserva_embarque_carga}
                    onCheckedChange={(v) => set("reserva_embarque_carga", v)}
                    disabled={!form.realiza_embarque}
                    className={!form.realiza_embarque ? "opacity-50" : ""}
                  />
                  <div>
                    <label htmlFor="reserva-embarque-carga" className={`text-sm ${!form.realiza_embarque ? "text-muted-foreground opacity-50" : "text-foreground"}`}>
                      Reserva toda a carga no embarque
                    </label>
                    <p className={`text-xs ${!form.realiza_embarque ? "text-muted-foreground opacity-30" : "text-muted-foreground"}`}>
                      {!form.realiza_embarque
                        ? "Disponível quando o tipo realiza embarque"
                        : form.reserva_embarque_carga
                        ? "Apenas 1 operador embarca a carga: ela fica com quem iniciar o embarque"
                        : "Múltiplos operadores podem embarcar a mesma carga"}
                    </p>
                  </div>
                </div>
              </div>
            </div>

            {/* ── Automação ── */}
            <div className={sectionClass}>
              <p className={sectionTitleClass}>Automação</p>
              <div className="space-y-3">
                <div className="flex items-center gap-3">
                  <Switch
                    id="gera-mov-automatico"
                    checked={!!form.gera_mov_automatico}
                    onCheckedChange={(v) => set("gera_mov_automatico", v)}
                  />
                  <div>
                    <label htmlFor="gera-mov-automatico" className="text-sm text-foreground">Gera movimento automático</label>
                    <p className="text-xs text-muted-foreground">
                      {form.gera_mov_automatico
                        ? "O job das saídas agrupa os pedidos importados deste tipo em ondas (movimentos de saída) automaticamente"
                        : "As ondas são geradas manualmente na tela Gerar Saídas"}
                    </p>
                  </div>
                </div>
                <div className="flex items-center gap-3">
                  <Switch
                    id="libera-mov-automatico"
                    checked={!!form.libera_mov_automatico}
                    onCheckedChange={(v) => set("libera_mov_automatico", v)}
                  />
                  <div>
                    <label htmlFor="libera-mov-automatico" className="text-sm text-foreground">Libera movimento automático</label>
                    <p className="text-xs text-muted-foreground">
                      {form.libera_mov_automatico
                        ? "O job das saídas libera as ondas criadas para a separação no coletor, sem ação do supervisor"
                        : "O supervisor libera cada onda para a separação"}
                    </p>
                  </div>
                </div>
                <div className="flex items-center gap-3">
                  <Switch
                    id="libera-embarque-automatico"
                    checked={!!form.libera_embarque_automatico}
                    onCheckedChange={(v) => set("libera_embarque_automatico", v)}
                    disabled={!form.realiza_embarque}
                    className={!form.realiza_embarque ? "opacity-50" : ""}
                  />
                  <div>
                    <label htmlFor="libera-embarque-automatico" className={`text-sm ${!form.realiza_embarque ? "text-muted-foreground opacity-50" : "text-foreground"}`}>
                      Libera embarque automático
                    </label>
                    <p className={`text-xs ${!form.realiza_embarque ? "text-muted-foreground opacity-30" : "text-muted-foreground"}`}>
                      {!form.realiza_embarque
                        ? "Disponível quando o tipo realiza embarque"
                        : "A carga montada com veículo (ou transportadora) é liberada para o coletor pelo job das saídas, 2 minutos após a última alteração"}
                    </p>
                  </div>
                </div>
                <div className="flex items-center gap-3">
                  <Switch
                    id="gera-abastecimento-automatico"
                    checked={!!form.gera_abastecimento_automatico}
                    onCheckedChange={(v) => set("gera_abastecimento_automatico", v)}
                  />
                  <div>
                    <label htmlFor="gera-abastecimento-automatico" className="text-sm text-foreground">Gera abastecimento automático</label>
                    <p className="text-xs text-muted-foreground">
                      {form.gera_abastecimento_automatico
                        ? "Ao liberar a onda, gera abastecimento do pulmão para o picking quando o picking não tem saldo para os itens"
                        : "O abastecimento do picking para esta onda é feito pelas regras normais de abastecimento"}
                    </p>
                  </div>
                </div>
              </div>
            </div>

            {/* ── Status ── */}
            <div className="flex items-center gap-3 px-4">
              <Switch id="tipo-ativo" checked={form.ativo !== false} onCheckedChange={(v) => set("ativo", v)} />
              <div>
                <label htmlFor="tipo-ativo" className="text-sm text-foreground font-medium">Ativo</label>
                <p className="text-xs text-muted-foreground">
                  {form.ativo !== false ? "Pedidos deste tipo são aceitos e processados" : "Tipo inativo: não entra em geração nem liberação automática"}
                </p>
              </div>
            </div>
            </div>
          </div>

          <SheetFooter className="px-6 py-4 border-t border-border shrink-0 flex-row justify-end gap-2">
            <button onClick={() => setModalOpen(false)} className="px-4 py-2 rounded-lg border border-border text-sm text-muted-foreground hover:text-foreground hover:bg-secondary transition-colors">
              Cancelar
            </button>
            <button onClick={handleSave} disabled={saving} className="flex items-center gap-2 px-4 py-2 rounded-lg bg-primary text-primary-foreground text-sm font-medium hover:bg-primary/90 disabled:opacity-50 transition-colors">
              {saving ? <Loader2 size={14} className="animate-spin" /> : <Save size={14} />}
              {saving ? "Salvando..." : "Salvar"}
            </button>
          </SheetFooter>
        </SheetContent>
      </Sheet>


      <DeleteConfirmDialog
        open={!!deleteItem}
        onClose={() => setDeleteItem(null)}
        onConfirm={async () => deleteItem ? crud.remove(deleteItem.id) : false}
      />
    </>
  );
}
