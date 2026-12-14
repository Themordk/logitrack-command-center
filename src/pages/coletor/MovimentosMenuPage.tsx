import { ColetorLayout } from "@/components/coletor/ColetorLayout";
import { ArrowLeftRight, ArrowDownToLine, ArrowUpDown, ListChecks, Replace } from "lucide-react";
import { usePermissions } from "@/contexts/PermissionsContext";

interface Props { onNavigate: (path: string) => void; }

const options = [
  { label: "Movimentar pulmão", desc: "Mover, juntar, tirar parte, paletizar, descer ou subir HU e saldo do pulmão", icon: ArrowUpDown, path: "/coletor/movimentos/pulmao", modulo: "coletor.movimentos.pulmao" },
  { label: "Tarefas de movimentação", desc: "Consolidações e realocações geradas pelo gestor", icon: ListChecks, path: "/coletor/movimentos/tarefas", modulo: "coletor.movimentos.pulmao" },
  { label: "Transferência entre picking", desc: "Só picking → picking. Pulmão e HU vão por Movimentar pulmão", icon: ArrowLeftRight, path: "/coletor/movimentos/transferencia/origem", modulo: "coletor.movimentos" },
  { label: "Mudança de picking", desc: "Transferir todos os itens de um endereço para outro", icon: Replace, path: "/coletor/movimentos/mudanca-picking/origem", modulo: "coletor.movimentos" },
  { label: "Abastecimento", desc: "Descer HU, abastecer o picking e devolver a sobra", icon: ArrowDownToLine, path: "/coletor/movimentos/abastecimento", modulo: "coletor.abastecimento" },
];

export function MovimentosMenuPage({ onNavigate }: Props) {
  const { can } = usePermissions();
  const permitidas = options.filter((o) => can(o.modulo, "READ") || can(o.modulo, "EXECUTE"));
  return (
    <ColetorLayout title="Movimentos" onNavigate={onNavigate} showBack backPath="/coletor/home">
      <div className="flex flex-col gap-3">
        {permitidas.length === 0 && (
          <p className="rounded-lg border border-border bg-card p-4 text-body text-foreground">
            Seu perfil não tem nenhum movimento. Peça ao administrador em Perfis de Acesso.
          </p>
        )}
        {permitidas.map((o) => {
          const Icone = o.icon;
          return (
            <button
              key={o.label}
              type="button"
              onClick={() => onNavigate(o.path)}
              className="flex min-h-[72px] items-center gap-4 rounded-lg border border-border bg-card p-4 text-left transition-colors active:bg-muted"
            >
              <Icone className="h-5 w-5 shrink-0 text-muted-foreground" aria-hidden />
              <span className="min-w-0">
                <span className="block text-body font-medium text-foreground">{o.label}</span>
                <span className="block text-body text-muted-foreground">{o.desc}</span>
              </span>
            </button>
          );
        })}
      </div>
    </ColetorLayout>
  );
}
