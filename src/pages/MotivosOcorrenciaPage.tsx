import { useState } from "react";
import { useTenant } from "@/contexts/TenantContext";
import { useCrud } from "@/hooks/useCrud";
import { CrudTable, type ColumnSpec } from "@/components/crud/CrudTable";
import { CrudModal, type FieldSpec } from "@/components/crud/CrudModal";
import { DeleteConfirmDialog } from "@/components/crud/DeleteConfirmDialog";
import { StatusPill } from "@/components/ds";
import { useAcoesCadastro } from "@/lib/acoesCadastro";
import {
  ACAO_AUTOMATICA_LABEL,
  ETAPA_MOTIVO_LABEL,
  ETAPAS_MOTIVO,
  NATUREZA_LABEL,
  PRIORIDADE_TOM,
  PRIORIDADE_LABEL,
  TIPO_OCORRENCIA_LABEL,
  TIPOS_OCORRENCIA_MOTIVO,
  motivoParaGravar,
} from "@/lib/motivoOcorrencia";

/**
 * Cadastro de motivos de ocorrência (Fase 0 do plano de Ocorrências, 07/12/2026).
 * Só campos que o sistema executa: categoria e "alerta em % do SLA" saíram do formulário
 * (o alerta fica na configuração de SLA). O armazém é escolha explícita: vazio vale para todos.
 */
export function MotivosOcorrenciaPage() {
  const { tenantId, armazemId } = useTenant();
  const crud = useCrud({ table: "motivo_ocorrencia", tenantId, orderBy: "descricao" });
  const acoes = useAcoesCadastro("web.config.motivos-ocorrencia");
  const [modalOpen, setModalOpen] = useState(false);
  const [editItem, setEditItem] = useState<any>(null);
  const [deleteItem, setDeleteItem] = useState<any>(null);
  const [filterEtapa, setFilterEtapa] = useState("");

  const simNao = (v: boolean) => (v ? "Sim" : "Não");

  const columns: ColumnSpec[] = [
    { key: "descricao", label: "Descrição" },
    { key: "etapa_ocorrencia", label: "Etapa", render: (row) => ETAPA_MOTIVO_LABEL[row.etapa_ocorrencia] ?? row.etapa_ocorrencia },
    { key: "armazem_id", label: "Armazém", render: (row) => (row.armazem_id ? (row.armazem_id === armazemId ? "Este armazém" : "Outro armazém") : "Todos") },
    { key: "tipo_ocorrencia_padrao", label: "Tipo padrão", render: (row) => (row.tipo_ocorrencia_padrao ? TIPO_OCORRENCIA_LABEL[row.tipo_ocorrencia_padrao] ?? row.tipo_ocorrencia_padrao : "—") },
    {
      key: "prioridade_padrao",
      label: "Prioridade",
      render: (row) => {
        const p = row.prioridade_padrao || "NORMAL";
        return <StatusPill tone={PRIORIDADE_TOM[p] ?? "neutral"} dot={false}>{PRIORIDADE_LABEL[p] ?? p}</StatusPill>;
      },
    },
    { key: "natureza_padrao", label: "Natureza", render: (row) => NATUREZA_LABEL[row.natureza_padrao ?? ""] },
    { key: "acao_automatica", label: "Ação automática", render: (row) => ACAO_AUTOMATICA_LABEL[row.acao_automatica ?? "NENHUMA"] ?? "Nenhuma" },
    { key: "sla_horas", label: "SLA", render: (row) => (row.sla_horas ? `${row.sla_horas} h` : "—") },
    { key: "exige_observacao", label: "Exige observação", render: (row) => simNao(!!row.exige_observacao) },
    {
      key: "permite_corte",
      label: "Específico da etapa",
      render: (row) =>
        row.etapa_ocorrencia === "SEPARACAO" ? `Permite corte: ${simNao(!!row.permite_corte)}`
        : row.etapa_ocorrencia === "ENTREGA" ? `Impede entrega: ${simNao(!!row.impede_entrega)}`
        : "—",
    },
    { key: "ativo", label: "Status", type: "badge" },
  ];

  const fields: FieldSpec[] = [
    { name: "descricao", label: "Descrição", type: "text", required: true, placeholder: "Ex.: Produto avariado no recebimento" },
    { name: "etapa_ocorrencia", label: "Etapa", type: "select", required: true, options: ETAPAS_MOTIVO.map((e) => ({ value: e, label: ETAPA_MOTIVO_LABEL[e] })) },
    { name: "somente_armazem", label: "Vale só para o armazém selecionado (desligado = todos os armazéns)", type: "switch", defaultValue: false },
    { name: "tipo_ocorrencia_padrao", label: "Tipo de ocorrência padrão", type: "select", options: TIPOS_OCORRENCIA_MOTIVO.map((t) => ({ value: t, label: TIPO_OCORRENCIA_LABEL[t] })) },
    { name: "prioridade_padrao", label: "Prioridade padrão", type: "select", required: true, defaultValue: "NORMAL", options: Object.entries(PRIORIDADE_LABEL).map(([value, label]) => ({ value, label })) },
    {
      name: "natureza_padrao", label: "Natureza", type: "select", defaultValue: "",
      options: [
        { value: "", label: NATUREZA_LABEL[""] },
        { value: "TRATAR", label: NATUREZA_LABEL.TRATAR },
        { value: "INFORMATIVA", label: NATUREZA_LABEL.INFORMATIVA },
      ],
    },
    { name: "acao_automatica", label: "Ação automática", type: "select", defaultValue: "NENHUMA", options: Object.entries(ACAO_AUTOMATICA_LABEL).map(([value, label]) => ({ value, label })) },
    { name: "sla_horas", label: "Prazo de tratamento (horas)", type: "number", placeholder: "Vazio = prazo da prioridade" },
    { name: "exige_observacao", label: "Exige observação ao registrar", type: "switch", defaultValue: false },
    { name: "permite_corte", label: "Permite corte", type: "switch", defaultValue: false, visibleWhen: (f) => f.etapa_ocorrencia === "SEPARACAO" },
    { name: "impede_entrega", label: "Impede a entrega (parada fica não entregue)", type: "switch", defaultValue: false, visibleWhen: (f) => f.etapa_ocorrencia === "ENTREGA" },
    { name: "ativo", label: "Ativo", type: "switch", defaultValue: true },
  ];

  const handleSave = async (data: Record<string, any>) => {
    const payload = motivoParaGravar(data, armazemId);
    if (editItem) return crud.update(editItem.id, payload);
    return crud.create(payload);
  };

  const filteredData = filterEtapa ? crud.data.filter((d: any) => d.etapa_ocorrencia === filterEtapa) : crud.data;

  return (
    <>
      <div className="mb-2 flex items-center justify-end">
        <select
          value={filterEtapa}
          onChange={(e) => setFilterEtapa(e.target.value)}
          aria-label="Filtrar por etapa"
          className="h-9 rounded-md border border-input bg-background px-3 text-body-sm text-foreground"
        >
          <option value="">Todas as etapas</option>
          {ETAPAS_MOTIVO.map((e) => (
            <option key={e} value={e}>{ETAPA_MOTIVO_LABEL[e]}</option>
          ))}
        </select>
      </div>
      <CrudTable
        title="Motivos de Ocorrência"
        columns={columns}
        data={filteredData}
        loading={crud.loading}
        search={crud.search}
        onSearchChange={crud.setSearch}
        page={crud.page}
        totalPages={crud.totalPages}
        total={crud.total}
        pageSize={crud.pageSize}
        onPageChange={crud.setPage}
        onNew={() => { setEditItem(null); setModalOpen(true); }}
        onEdit={(row) => { setEditItem({ ...row, somente_armazem: !!row.armazem_id, natureza_padrao: row.natureza_padrao ?? "" }); setModalOpen(true); }}
        onDelete={(row) => setDeleteItem(row)}
        canCreate={acoes.criar}
        canEdit={acoes.editar}
        canDelete={acoes.excluir && acoes.editar}
        newLabel="Novo motivo"
        searchPlaceholder="Buscar motivo"
      />

      <CrudModal
        open={modalOpen}
        onClose={() => setModalOpen(false)}
        title={editItem ? "Editar motivo" : "Novo motivo"}
        fields={fields}
        initialData={editItem}
        onSave={handleSave}
      />
      <DeleteConfirmDialog
        open={!!deleteItem}
        onClose={() => setDeleteItem(null)}
        onConfirm={async () => (deleteItem ? crud.remove(deleteItem.id) : false)}
      />
    </>
  );
}
