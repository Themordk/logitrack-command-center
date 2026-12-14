import { useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { supabase } from "@/integrations/supabase/client";
import { formatDate, formatDateTime } from "@/utils/dateTime";
import { parseError } from "@/lib/errorMapper";
import { EmptyState, PageHeader, fmtNumero } from "@/components/ds";
import { Button } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";

interface Props {
  onNavigate: (path: string) => void;
  inventarioId: string;
  numeroInventario: number;
  tarefaId: string;
  sku: string;
}

interface Execucao {
  id: string;
  usuario_login: string | null;
  quantidade_executada: number | null;
  endereco_descricao: string | null;
  lote: string | null;
  fabricacao: string | null;
  validade: string | null;
  hu_codigo: string | null;
  concluido_em: string | null;
}

const TAMANHO_PAGINA = 30;
const cabecalho = "text-caption font-medium text-muted-foreground";

/**
 * Registros de contagem de um item do inventário (uma linha por execução gravada
 * pelo coletor ou pela resolução de divergência), do mais recente ao mais antigo.
 */
export function InventarioExecucaoPage({ onNavigate, inventarioId, numeroInventario, tarefaId, sku }: Props) {
  const [pagina, setPagina] = useState(1);

  const consulta = useQuery({
    queryKey: ["inventario-execucoes", tarefaId, pagina],
    enabled: !!tarefaId,
    staleTime: 0,
    queryFn: async () => {
      const de = (pagina - 1) * TAMANHO_PAGINA;
      const { data, error, count } = await supabase
        .from("vw_inventario_execucao" as never)
        .select("id, usuario_login, quantidade_executada, endereco_descricao, lote, fabricacao, validade, hu_codigo, concluido_em", {
          count: "exact",
        })
        .eq("tarefa_id", tarefaId)
        .order("concluido_em", { ascending: false })
        .range(de, de + TAMANHO_PAGINA - 1);
      if (error) throw error;
      return { linhas: (data ?? []) as unknown as Execucao[], total: count ?? 0 };
    },
  });

  const linhas = consulta.data?.linhas ?? [];
  const total = consulta.data?.total ?? 0;
  const totalPaginas = Math.max(1, Math.ceil(total / TAMANHO_PAGINA));
  const voltar = () => onNavigate(`/atividades/inventario/${inventarioId}/itens?numero=${numeroInventario}`);
  const qtd = (v: number | null) => (v == null ? "—" : fmtNumero(Number(v)));

  const vazio = (
    <EmptyState
      title={tarefaId ? "Nenhuma contagem registrada para este item." : "Item não informado."}
      description={
        tarefaId
          ? "As contagens aparecem aqui quando o coletor grava o item ou o supervisor resolve a divergência."
          : "Volte aos itens do inventário e abra as contagens pelo menu ⋯ da linha."
      }
    />
  );

  return (
    <div className="space-y-6">
      <PageHeader
        title="Contagens do item"
        description={
          <>
            Inventário nº {numeroInventario} · SKU <span className="font-mono">{sku || "—"}</span>
          </>
        }
        actions={
          <Button variant="ghost" size="sm" onClick={voltar}>
            Voltar aos itens
          </Button>
        }
      />

      {consulta.isError && (
        <div role="alert" className="rounded-lg border border-danger/25 bg-danger/10 px-4 py-3 text-body-sm text-danger">
          {parseError(consulta.error, "inventario-execucao-page").title} Atualize a página e tente de novo.
        </div>
      )}

      {/* Celular: um cartão por contagem */}
      <div className="flex flex-col gap-3 md:hidden">
        {consulta.isLoading ? (
          Array.from({ length: 3 }, (_, i) => <Skeleton key={i} className="h-24 w-full rounded-lg" />)
        ) : linhas.length === 0 ? (
          <div className="rounded-lg border border-border">{vazio}</div>
        ) : (
          linhas.map((ex) => (
            <div key={ex.id} className="rounded-lg border border-border bg-card p-4">
              <div className="flex items-start justify-between gap-2">
                <span className="font-mono text-body font-medium">{ex.endereco_descricao || "—"}</span>
                <span className="text-heading-sm tabular-nums">{qtd(ex.quantidade_executada)}</span>
              </div>
              <p className="mt-1 text-body-sm text-muted-foreground">
                {ex.usuario_login || "—"} · <span className="tabular-nums">{formatDateTime(ex.concluido_em)}</span>
              </p>
              {(ex.lote || ex.validade || ex.fabricacao || ex.hu_codigo) && (
                <p className="mt-1 text-body-sm text-muted-foreground">
                  {[
                    ex.lote && `Lote ${ex.lote}`,
                    ex.fabricacao && `Fab. ${formatDate(ex.fabricacao)}`,
                    ex.validade && `Val. ${formatDate(ex.validade)}`,
                    ex.hu_codigo && `HU ${ex.hu_codigo}`,
                  ]
                    .filter(Boolean)
                    .join(" · ")}
                </p>
              )}
            </div>
          ))
        )}
      </div>

      {/* Tablet e computador: tabela */}
      <div className="hidden overflow-x-auto rounded-lg border border-border md:block">
        <Table>
          <TableHeader>
            <TableRow>
              <TableHead className={cabecalho}>Data</TableHead>
              <TableHead className={cabecalho}>Usuário</TableHead>
              <TableHead className={cabecalho}>Endereço</TableHead>
              <TableHead className={`${cabecalho} text-right`}>Quantidade</TableHead>
              <TableHead className={cabecalho}>Lote</TableHead>
              <TableHead className={cabecalho}>Fabricação</TableHead>
              <TableHead className={cabecalho}>Validade</TableHead>
              <TableHead className={cabecalho}>HU</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {consulta.isLoading ? (
              Array.from({ length: 4 }, (_, i) => (
                <TableRow key={i}>
                  <TableCell colSpan={8}><Skeleton className="h-5 w-full" /></TableCell>
                </TableRow>
              ))
            ) : linhas.length === 0 ? (
              <TableRow>
                <TableCell colSpan={8}>{vazio}</TableCell>
              </TableRow>
            ) : (
              linhas.map((ex) => (
                <TableRow key={ex.id} className="text-body-sm hover:bg-muted/50">
                  <TableCell className="whitespace-nowrap tabular-nums">{formatDateTime(ex.concluido_em)}</TableCell>
                  <TableCell>{ex.usuario_login || "—"}</TableCell>
                  <TableCell className="whitespace-nowrap font-mono">{ex.endereco_descricao || "—"}</TableCell>
                  <TableCell className="text-right font-medium tabular-nums">{qtd(ex.quantidade_executada)}</TableCell>
                  <TableCell className="text-muted-foreground">{ex.lote || "—"}</TableCell>
                  <TableCell className="whitespace-nowrap text-muted-foreground tabular-nums">{ex.fabricacao ? formatDate(ex.fabricacao) : "—"}</TableCell>
                  <TableCell className="whitespace-nowrap text-muted-foreground tabular-nums">{ex.validade ? formatDate(ex.validade) : "—"}</TableCell>
                  <TableCell className="font-mono text-muted-foreground">{ex.hu_codigo || "—"}</TableCell>
                </TableRow>
              ))
            )}
          </TableBody>
        </Table>
      </div>

      {total > TAMANHO_PAGINA && (
        <div className="flex flex-col items-center justify-between gap-2 sm:flex-row">
          <span className="text-body-sm text-muted-foreground tabular-nums">
            {fmtNumero((pagina - 1) * TAMANHO_PAGINA + 1)}–{fmtNumero(Math.min(pagina * TAMANHO_PAGINA, total))} de {fmtNumero(total)}
          </span>
          <div className="flex items-center gap-2">
            <Button variant="ghost" size="sm" disabled={pagina === 1} onClick={() => setPagina((p) => Math.max(1, p - 1))}>
              Anterior
            </Button>
            <span className="text-body-sm text-muted-foreground tabular-nums">{pagina} / {totalPaginas}</span>
            <Button variant="ghost" size="sm" disabled={pagina >= totalPaginas} onClick={() => setPagina((p) => p + 1)}>
              Próxima
            </Button>
          </div>
        </div>
      )}
    </div>
  );
}
