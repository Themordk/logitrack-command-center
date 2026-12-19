import { useState, useEffect, useMemo, useRef } from "react";
import { supabase } from "@/integrations/supabase/client";
import { useTenant } from "@/contexts/TenantContext";
import { toast } from "sonner";
import { useCrud, fetchOptions } from "@/hooks/useCrud";
import { CrudTable, type ColumnSpec } from "@/components/crud/CrudTable";
import { CrudModal, type FieldSpec } from "@/components/crud/CrudModal";
import { DeleteConfirmDialog } from "@/components/crud/DeleteConfirmDialog";
import { KeyRound, Loader2 } from "lucide-react";
import { parseError } from "@/lib/errorMapper";
import { armazensDaEmpresa, avisosVinculos, bloqueioVinculos, turnosDoVinculo, zonasDoArmazem } from "@/lib/usuarioVinculos";

export function UsuariosPage() {
  const { tenantId, empresaId, armazemId, empresaVersion } = useTenant();
  const crud = useCrud({
    table: "usuario",
    tenantId,
    orderBy: "nome",
    searchFields: ["nome", "login", "email", "codigo_erp"],
    // FK explícita: usuario_perfil possui 2 FKs para usuario (usuario_id e created_by) — evita PGRST201
    select: "*, usuario_perfil!usuario_perfil_usuario_id_fkey(perfil_id, perfil(nome))",
    // Usuário pode ser de qualquer empresa do tenant: a lista mostra todos (coluna Empresa).
    escopoTenant: true,
  });
  const [modalOpen, setModalOpen] = useState(false);
  const [editItem, setEditItem] = useState<any>(null);
  const [deleteItem, setDeleteItem] = useState<any>(null);
  const [empresaOptions, setEmpresaOptions] = useState<{ value: string; label: string }[]>([]);
  const [armazemOptions, setArmazemOptions] = useState<{ value: string; label: string }[]>([]);
  const [turnoOptions, setTurnoOptions] = useState<{ value: string; label: string }[]>([]);
  const [perfilOptions, setPerfilOptions] = useState<{ value: string; label: string }[]>([]);
  const [zonaOptions, setZonaOptions] = useState<{ value: string; label: string }[]>([]);
  const [resetConfirm, setResetConfirm] = useState<any>(null);
  const [resetting, setResetting] = useState(false);

  // Empresas, perfis (do tenant) e nomes das zonas para a coluna da lista.
  const [zonaRotulos, setZonaRotulos] = useState<Record<string, string>>({});
  useEffect(() => {
    if (tenantId) {
      fetchOptions("empresa", tenantId, "razaosocial").then(setEmpresaOptions);
      fetchOptions("perfil", tenantId, "nome").then(setPerfilOptions);
      (async () => {
        const { data } = await (supabase as any)
          .from("zona_atividade")
          .select("id, descricao")
          .eq("tenant_id", tenantId);
        setZonaRotulos(Object.fromEntries((data || []).map((z: any) => [z.id, z.descricao])));
      })();
    }
    setModalOpen(false);
    setEditItem(null);
  }, [tenantId, empresaVersion]);

  // Armazém, turno e zona seguem a empresa e o armazém escolhidos no formulário (nunca os da sessão).
  const [formVinculo, setFormVinculo] = useState({ empresa: "", armazem: "", turno: "", zona: "" });
  const [vinculoEstado, setVinculoEstado] = useState({ carregando: false, erro: false });
  const consultaVinculo = useRef(0);
  useEffect(() => {
    const id = ++consultaVinculo.current;
    if (!modalOpen || !tenantId || !formVinculo.empresa) {
      setArmazemOptions([]);
      setTurnoOptions([]);
      setZonaOptions([]);
      setVinculoEstado({ carregando: false, erro: false });
      return;
    }
    setVinculoEstado({ carregando: true, erro: false });
    (async () => {
      const armazens = await armazensDaEmpresa(tenantId, formVinculo.empresa);
      const armazemValido = armazens.some((a) => a.value === formVinculo.armazem) ? formVinculo.armazem : "";
      const [turnos, zonas] = await Promise.all([
        turnosDoVinculo(tenantId, armazemValido ? [armazemValido] : armazens.map((a) => a.value)),
        armazemValido ? zonasDoArmazem(tenantId, armazemValido) : Promise.resolve([]),
      ]);
      if (id !== consultaVinculo.current) return;
      setArmazemOptions(armazens);
      setTurnoOptions(turnos);
      setZonaOptions(zonas);
      setVinculoEstado({ carregando: false, erro: false });
    })().catch((err) => {
      if (id !== consultaVinculo.current) return;
      console.error("Erro ao carregar armazéns, turnos e zonas da empresa:", err);
      setVinculoEstado({ carregando: false, erro: true });
    });
  }, [modalOpen, tenantId, formVinculo.empresa, formVinculo.armazem]);

  const notasVinculo = avisosVinculos({
    empresaNome: empresaOptions.find((e) => e.value === formVinculo.empresa)?.label,
    empresaId: formVinculo.empresa,
    armazemId: formVinculo.armazem,
    turnoId: formVinculo.turno,
    zonaId: formVinculo.zona,
    carregando: vinculoEstado.carregando,
    erro: vinculoEstado.erro,
    armazens: armazemOptions,
    turnos: turnoOptions,
    zonas: zonaOptions,
  });

  const columns: ColumnSpec[] = [
    { key: "nome", label: "Nome" },
    { key: "login", label: "Login" },
    {
      key: "empresa_id",
      label: "Empresa",
      render: (row: any) => empresaOptions.find((e) => e.value === row.empresa_id)?.label ?? "—",
    },
    {
      key: "perfil",
      label: "Perfil",
      render: (row: any) => {
        const perfis = row.usuario_perfil;
        if (Array.isArray(perfis) && perfis.length > 0) {
          return perfis[0]?.perfil?.nome ?? "—";
        }
        return "—";
      },
    },
    { key: "habilidade", label: "Habilidade" },
    { key: "tipo_operacao", label: "Operação" },
    {
      key: "zona_atividade_separacao",
      label: "Zona Separação",
      render: (row: any) => {
        if (!row.zona_atividade_separacao) return <span className="text-muted-foreground">—</span>;
        return zonaRotulos[row.zona_atividade_separacao] ?? "—";
      },
    },
    { key: "ativo", label: "Status", type: "badge" },
  ];

  const getEditInitialData = (item: any) => {
    if (!item) return null;
    const perfis = item.usuario_perfil;
    const perfilId = Array.isArray(perfis) && perfis.length > 0
      ? perfis[0]?.perfil_id || ""
      : "";
    return { ...item, perfil_id: perfilId };
  };

  // Objeto estável: o CrudModal recarrega o formulário quando initialData muda, e esta página
  // re-renderiza a cada troca de empresa/armazém no formulário.
  const dadosIniciais = useMemo(
    () => (editItem ? getEditInitialData(editItem) : empresaId ? { empresa_id: empresaId, armazem_id: armazemId || undefined } : null),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [editItem, empresaId, armazemId, modalOpen],
  );

  const fields: FieldSpec[] = useMemo(() => [
    { name: "empresa_id", label: "Empresa", type: "select", required: true, options: empresaOptions, clearsOnChange: ["armazem_id", "turno_id", "zona_atividade_separacao"] },
    { name: "armazem_id", label: "Armazém", type: "select", required: false, options: armazemOptions, clearsOnChange: ["turno_id", "zona_atividade_separacao"] },
    { name: "turno_id", label: "Turno", type: "select", required: false, options: turnoOptions },
    { name: "perfil_id", label: "Perfil de Usuário", type: "select", required: true, options: perfilOptions },
    { name: "nome", label: "Nome", type: "text", required: true, placeholder: "Nome completo" },
    { name: "login", label: "Login", type: "text", required: true, placeholder: "Login do usuário" },
    { name: "senha", label: "Senha", type: "text", placeholder: "Senha de acesso (mín. 6 caracteres)" },
    { name: "habilidade", label: "Habilidade", type: "enum", enumValues: ["TREINANDO", "BASICO", "BOM", "ESPECIALISTA"] },
    { name: "tipo_operacao", label: "Tipo de Operação", type: "enum", required: true, enumValues: ["RECEBIMENTO", "ARMAZENAGEM", "MOVIMENTOS", "SEPARACAO", "CONFERENCIA", "EXPEDICAO", "AUDITORIA"] },
    { name: "tipo_usuario", label: "Tipo de Usuário", type: "enum", enumValues: ["OPERADOR", "GESTOR", "ADMINISTRADOR"] },
    { name: "participa_lms", label: "Participa da Produtividade (LMS)", type: "switch", defaultValue: true },
    { name: "codigo_erp", label: "Código ERP", type: "text", placeholder: "Opcional" },
    {
      name: "zona_atividade_separacao",
      label: "Zona de Atividade (Separação)",
      type: "select",
      required: false,
      options: [{ value: "", label: "Todas as zonas (sem restrição)" }, ...zonaOptions],
      placeholder: "Selecione a zona...",
    },
    { name: "permite_checkout", label: "Permite Checkout", type: "switch", defaultValue: false },
    { name: "ativo", label: "Ativo", type: "switch", defaultValue: true },
  ], [empresaOptions, armazemOptions, turnoOptions, perfilOptions, zonaOptions]);

  const handleResetPassword = async () => {
    if (!resetConfirm) return;
    setResetting(true);
    try {
      const { data, error } = await supabase.functions.invoke("reset-password", {
        body: { usuario_id: resetConfirm.id },
      });
      if (error || !data?.success) {
        if (data?.error) {
          toast.error(data.error);
        } else {
          const parsed = parseError(error, "resetar senha");
          const fallbackToRaw = !parsed.errorCode && parsed.title === "Ocorreu um erro inesperado.";
          toast.error(fallbackToRaw ? "Erro ao resetar senha." : parsed.title);
        }
      } else {
        toast.success(data.message || "Senha resetada com sucesso!");
      }
    } catch (err: any) {
      toast.error((() => { const p = parseError(err, "usuarios-page"); return (!p.errorCode && p.title === "Ocorreu um erro inesperado.") ? "Erro ao resetar senha." : p.title; })());
    } finally {
      setResetting(false);
      setResetConfirm(null);
    }
  };

  return (
    <>
      <CrudTable
        title="Usuários"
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
        onNew={() => { setEditItem(null); setModalOpen(true); }}
        onEdit={(row) => { setEditItem(row); setModalOpen(true); }}
        onDelete={(row) => setDeleteItem(row)}
        newLabel="Novo Usuário"
        searchPlaceholder="Buscar por nome, login ou e-mail..."
        extraRowActions={(row) => (
          <button
            onClick={() => setResetConfirm(row)}
            title="Resetar Senha"
            className="p-1.5 rounded-md text-muted-foreground hover:text-amber-500 hover:bg-amber-500/10 transition-colors"
          >
            <KeyRound size={15} />
          </button>
        )}
      />
      <CrudModal
        open={modalOpen}
        onClose={() => setModalOpen(false)}
        title={editItem ? "Editar Usuário" : "Novo Usuário"}
        fields={editItem ? fields.filter(f => f.name !== "senha") : fields}
        initialData={dadosIniciais}
        onFormChange={(form) => {
          const v = { empresa: form.empresa_id || "", armazem: form.armazem_id || "", turno: form.turno_id || "", zona: form.zona_atividade_separacao || "" };
          setFormVinculo((p) => (p.empresa === v.empresa && p.armazem === v.armazem && p.turno === v.turno && p.zona === v.zona ? p : v));
        }}
        fieldNotes={notasVinculo}
        saveBlocked={bloqueioVinculos(notasVinculo)}
        onSave={async (data) => {
          const { perfil_id, senha, ...rest } = data;
          if (rest.zona_atividade_separacao === "" || rest.zona_atividade_separacao === undefined) {
            rest.zona_atividade_separacao = null;
          }

          if (editItem) {
            const ok = await crud.update(editItem.id, rest);
            if (!ok) return false;

            if (perfil_id) {
              await (supabase as any).from("usuario_perfil").delete().eq("usuario_id", editItem.id);
              await (supabase as any).from("usuario_perfil").insert({
                tenant_id: tenantId,
                usuario_id: editItem.id,
                perfil_id,
              });
            }
            crud.refresh();
            return true;
          }

          const { data: result, error } = await supabase.functions.invoke("create-usuario", {
            body: {
              ...rest,
              perfil_id,
              senha: senha || undefined,
              tenant_id: tenantId,
              zona_atividade_separacao: rest.zona_atividade_separacao || null,
            },
          });
          if (error || !result?.success) {
            // A função responde {success:false, error}; com status 400 o texto vem em error.context.
            let texto: string | undefined = result?.error;
            if (!texto && error && typeof (error as any).context?.json === "function") {
              try { texto = (await (error as any).context.json())?.error; } catch { /* sem corpo */ }
            }
            if (texto) {
              const inicioJson = texto.indexOf("{");
              const p = parseError({ message: inicioJson >= 0 ? texto.slice(inicioJson) : texto }, "criar usuario");
              if (p.type === "business") toast.error(p.title, { id: "crud-erro-salvar", description: p.details ?? p.instruction });
              else toast.error(texto);
            } else {
              const parsed = parseError(error, "criar usuario");
              const fallbackToRaw = !parsed.errorCode && parsed.title === "Ocorreu um erro inesperado.";
              toast.error(fallbackToRaw ? "Erro ao criar usuário" : parsed.title);
            }
            return false;
          }
          toast.success("Usuário criado com sucesso!");
          crud.refresh();
          return true;
        }}
      />
      <DeleteConfirmDialog
        open={!!deleteItem}
        onClose={() => setDeleteItem(null)}
        onConfirm={async () => deleteItem ? crud.remove(deleteItem.id) : false}
      />

      {/* Reset Password Confirmation Dialog */}
      {resetConfirm && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 p-4">
          <div className="w-full max-w-sm rounded-2xl bg-card border border-border p-6 space-y-4">
            <div className="flex flex-col items-center gap-2">
              <div className="w-10 h-10 rounded-xl bg-amber-500/10 flex items-center justify-center">
                <KeyRound size={20} className="text-amber-500" />
              </div>
              <h3 className="text-base font-bold text-foreground">Resetar Senha</h3>
              <p className="text-sm text-center text-muted-foreground">
                A senha de <strong>{resetConfirm.nome}</strong> será redefinida para <code className="text-xs bg-muted px-1.5 py-0.5 rounded">123456</code>. O usuário será obrigado a trocar a senha no próximo login.
              </p>
            </div>
            <div className="flex gap-2">
              <button
                onClick={() => setResetConfirm(null)}
                disabled={resetting}
                className="flex-1 h-9 rounded-lg border border-border text-sm text-muted-foreground hover:bg-muted transition-colors"
              >
                Cancelar
              </button>
              <button
                onClick={handleResetPassword}
                disabled={resetting}
                className="flex-1 flex items-center justify-center gap-2 h-9 rounded-lg bg-amber-500 text-white text-sm font-medium hover:bg-amber-600 disabled:opacity-50 transition-colors"
              >
                {resetting && <Loader2 size={14} className="animate-spin" />}
                Confirmar
              </button>
            </div>
          </div>
        </div>
      )}
    </>
  );
}
