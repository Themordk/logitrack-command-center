import { useState } from "react";
import { useTenant } from "@/contexts/TenantContext";
import { useCrud } from "@/hooks/useCrud";
import { usePermissions } from "@/contexts/PermissionsContext";
import { CrudTable, type ColumnSpec } from "@/components/crud/CrudTable";
import { CrudModal, type FieldSpec } from "@/components/crud/CrudModal";
import { DeleteConfirmDialog } from "@/components/crud/DeleteConfirmDialog";
import { StatusPill } from "@/components/ds";
import { PRIORIDADE_LABEL, PRIORIDADE_TOM } from "@/lib/motivoOcorrencia";

/**
 * Prazos de tratamento por prioridade (Fase 0 do plano de Ocorrências, 07/12/2026).
 * O prazo da ocorrência é gravado na abertura: SLA do motivo, senão o desta tela
 * (armazém selecionado antes do "todos os armazéns"). Gravar exige Editar em web.config.ocorrencia-sla.
 */
export function OcorrenciaSlaConfigPage() {
  const { tenantId, armazemId } = useTenant();
  const { can } = usePermissions();
  const podeEditar = can("web.config.ocorrencia-sla", "UPDATE");
  const crud = useCrud({ table: "ocorrencia_sla_config", tenantId, orderBy: "prioridade" });
  const [modalOpen, setModalOpen] = useState(false);
  const [editItem, setEditItem] = useState<any>(null);
  const [deleteItem, setDeleteItem] = useState<any>(null);

  const columns: ColumnSpec[] = [
    {
      key: "prioridade",
      label: "Prioridade",
      render: (row) => (
        <StatusPill tone={PRIORIDADE_TOM[row.prioridade] ?? "neutral"} dot={false}>
          {PRIORIDADE_LABEL[row.prioridade] ?? row.prioridade}
        </StatusPill>
      ),
    },
    { key: "armazem_id", label: "Armazém", render: (row) => (row.armazem_id ? (row.armazem_id === armazemId ? "Este armazém" : "Outro armazém") : "Todos") },
    { key: "sla_horas", label: "Prazo", render: (row) => `${row.sla_horas} h` },
    { key: "notificar_percentual", label: "Avisar em", render: (row) => (row.notificar_percentual != null ? `${row.notificar_percentual}% do prazo` : "—") },
    { key: "ativo", label: "Status", type: "badge" },
  ];

  const fields: FieldSpec[] = [
    { name: "prioridade", label: "Prioridade", type: "select", required: true, options: Object.entries(PRIORIDADE_LABEL).map(([value, label]) => ({ value, label })) },
    { name: "somente_armazem", label: "Vale só para o armazém selecionado (desligado = todos os armazéns)", type: "switch", defaultValue: false },
    { name: "sla_horas", label: "Prazo de tratamento (horas)", type: "number", required: true, placeholder: "Ex.: 24" },
    { name: "notificar_percentual", label: "Avisar o responsável ao atingir (% do prazo)", type: "number", defaultValue: 80, placeholder: "Ex.: 80" },
    { name: "ativo", label: "Ativo", type: "switch", defaultValue: true },
  ];

  const handleSave = async (data: Record<string, any>) => {
    const { somente_armazem, ...resto } = data;
    const payload: Record<string, unknown> = { ...resto, armazem_id: somente_armazem && armazemId ? armazemId : null };
    for (const c of ["id", "tenant_id", "created_at", "created_by", "updated_at", "updated_by"]) delete payload[c];
    if (editItem) return crud.update(editItem.id, payload);
    return crud.create(payload);
  };

  return (
    <>
      <CrudTable
        title="Prazos de Ocorrência (SLA)"
        columns={columns}
        data={crud.data}
        loading={crud.loading}
        page={crud.page}
        totalPages={crud.totalPages}
        total={crud.total}
        pageSize={crud.pageSize}
        onPageChange={crud.setPage}
        onNew={() => { setEditItem(null); setModalOpen(true); }}
        onEdit={(row) => { setEditItem({ ...row, somente_armazem: !!row.armazem_id }); setModalOpen(true); }}
        onDelete={(row) => setDeleteItem(row)}
        canCreate={podeEditar}
        canEdit={podeEditar}
        canDelete={podeEditar}
        newLabel="Novo prazo"
      />
      <CrudModal
        open={modalOpen}
        onClose={() => setModalOpen(false)}
        title={editItem ? "Editar prazo" : "Novo prazo"}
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
