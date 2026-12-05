import { AlertTriangle, RefreshCw } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";
import { parseError } from "@/lib/errorMapper";

/** Carregando uma aba do detalhe de movimento: cartões no celular, linhas no desktop. */
export function CarregandoAba({ cartoes }: { cartoes: boolean }) {
  return (
    <div className="space-y-2 p-3" aria-busy="true" aria-label="Carregando">
      {Array.from({ length: cartoes ? 4 : 6 }).map((_, i) => <Skeleton key={i} className={cartoes ? "h-28 w-full" : "h-9 w-full"} />)}
    </div>
  );
}

/** Erro ao carregar uma aba do detalhe: mensagem do errorMapper + tentar de novo. */
export function ErroAbaDetalhe({ erro, onTentar, contexto = "movimento-detalhe" }: { erro: unknown; onTentar: () => void; contexto?: string }) {
  const parsed = parseError(erro, contexto);
  return (
    <div className="flex flex-col items-center justify-center gap-2 px-4 py-12 text-center">
      <AlertTriangle className="h-5 w-5 text-warning" aria-hidden="true" />
      <p className="text-body-sm text-foreground">{parsed.title}</p>
      {parsed.instruction && <p className="text-caption text-muted-foreground">{parsed.instruction}</p>}
      <Button variant="outline" size="sm" onClick={onTentar} className="mt-1">
        <RefreshCw aria-hidden="true" /> Tentar de novo
      </Button>
    </div>
  );
}
