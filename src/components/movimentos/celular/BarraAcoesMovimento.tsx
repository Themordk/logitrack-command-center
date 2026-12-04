import { Loader2, MoreHorizontal } from "lucide-react";
import { Button } from "@/components/ui/button";
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuSeparator, DropdownMenuTrigger } from "@/components/ui/dropdown-menu";
import { BarraAcoesCelular } from "@/components/ds";
import { cn } from "@/lib/utils";

export interface AcaoBarraMovimento {
  chave: string;
  rotulo: string;
  onClick: () => void;
  /** Irreversível: vai sempre para o menu, em vermelho, depois de um separador. */
  destrutiva?: boolean;
}

/**
 * Barra presa à base do detalhe no celular: a ação principal da etapa e, ao lado,
 * "Mais ações" com as demais. Sem nenhuma ação, a barra some.
 */
export function BarraAcoesMovimento({ principal, demais, executando }: {
  principal: AcaoBarraMovimento | null;
  demais: AcaoBarraMovimento[];
  /** Chave da ação em andamento (mostra o carregando no botão e trava a barra). */
  executando?: string | null;
}) {
  if (!principal && demais.length === 0) return null;
  const comuns = demais.filter((a) => !a.destrutiva);
  const destrutivas = demais.filter((a) => a.destrutiva);
  return (
    <BarraAcoesCelular aberta aria-label="Ações do movimento" className="z-50">
      {principal && (
        <Button className="h-11 flex-1" onClick={principal.onClick} disabled={!!executando}>
          {executando === principal.chave && <Loader2 className="animate-spin" aria-hidden="true" />}
          {principal.rotulo}
        </Button>
      )}
      {demais.length > 0 && (
        <DropdownMenu>
          <DropdownMenuTrigger asChild>
            <Button variant="outline" className={cn("h-11", !principal && "flex-1")} disabled={!!executando}>
              <MoreHorizontal aria-hidden="true" />
              Mais ações
            </Button>
          </DropdownMenuTrigger>
          <DropdownMenuContent align="end" side="top" className="w-64">
            {comuns.map((a) => (
              <DropdownMenuItem key={a.chave} className="min-h-11" onSelect={a.onClick}>{a.rotulo}</DropdownMenuItem>
            ))}
            {comuns.length > 0 && destrutivas.length > 0 && <DropdownMenuSeparator />}
            {destrutivas.map((a) => (
              <DropdownMenuItem key={a.chave} className="min-h-11 text-danger focus:text-danger" onSelect={a.onClick}>{a.rotulo}</DropdownMenuItem>
            ))}
          </DropdownMenuContent>
        </DropdownMenu>
      )}
    </BarraAcoesCelular>
  );
}
