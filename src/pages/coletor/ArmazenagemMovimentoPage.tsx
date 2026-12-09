/**
 * Armazenagem de um movimento de entrada no coletor (Plano · Armazenagem de entrada com HU, 09/12/2026).
 * O banco separa o movimento em HUs (vão inteiras para um pulmão livre) e itens soltos (vão para o
 * picking do produto), por rpc_coletor_armazenagem_movimento. Ler a etiqueta da HU abre a tela da HU;
 * ler o EAN de um item solto abre a armazenagem do item. Cancelamentos continuam em ArmazenagemItensPage.
 */
import { useCallback, useEffect, useMemo, useState } from "react";
import { ColetorLayout } from "@/components/coletor/ColetorLayout";
import { ActionButton } from "@/components/coletor/ActionButton";
import { RefreshListButton } from "@/components/coletor/RefreshListButton";
import { ScanField } from "@/components/coletor/ScanField";
import { StatusOverlay, type OverlayType } from "@/components/coletor/StatusOverlay";
import { ResultDialog } from "@/components/feedback/ResultDialog";
import { StatusPill } from "@/components/ds";
import { Skeleton } from "@/components/ui/skeleton";
import { useResultDialog } from "@/hooks/useResultDialog";
import { useFeedback } from "@/hooks/useFeedback";
import { useOfflineCache } from "@/hooks/useOfflineCache";
import { useOcorrenciaColetorContext } from "@/contexts/OcorrenciaColetorContext";
import { ChevronRight, X } from "lucide-react";
import { normalizarCodigoHU, pareceCodigoHU } from "@/lib/huService";
import { CHAVE_HU_ARMAZENAGEM } from "./ArmazenagemHUPage";
import {
  embalagensDoProduto,
  limparEanConfirmado,
  registrarEanConfirmado,
  resolverLeituraArmazenagem,
} from "@/lib/armazenagemService";
import { definirOrigemArmazenagem } from "@/lib/armazenagemOrigem";
import { assumirTarefas } from "@/lib/lmsTimestamp";
import * as OfflineStore from "@/lib/offlineStore";
import {
  buscarArmazenagemMovimento,
  descreverConteudoHU,
  descreverHU,
  seloHU,
  type ArmazenagemMovimento,
  type HUDoMovimento,
  type ItemSolto,
} from "@/modules/armazenagem/armazenagemMovimento";

interface Props { onNavigate: (path: string) => void; }

/** Várias tarefas para o mesmo EAN (lotes diferentes): o operador toca na correta. */
interface SelecaoLeitura { codigo: string; tarefaIds: string[]; fatorPorProduto: Record<string, number>; }

const n = (v: number | null | undefined) => Number(v || 0).toLocaleString("pt-BR");

/** "= 2 cx + 4 un." quando o produto tem caixa; vazio sem caixa. */
function emCaixas(qtd: number, fator: number | null | undefined): string {
  const f = Number(fator || 0);
  if (f <= 1 || qtd < f) return "";
  const resto = qtd % f;
  return `= ${n(Math.floor(qtd / f))} cx${resto > 0 ? ` + ${n(resto)} un.` : ""}`;
}

export function ArmazenagemMovimentoPage({ onNavigate }: Props) {
  const { setFabVisivel, setContexto } = useOcorrenciaColetorContext();
  useEffect(() => {
    setFabVisivel(true);
    setContexto({ etapa: "ARMAZENAGEM" });
    return () => setFabVisivel(false);
  }, [setFabVisivel, setContexto]);

  const movimentoId = sessionStorage.getItem("coletor_armazenagem_movimento_id");
  const movimentoNumero = sessionStorage.getItem("coletor_armazenagem_movimento_numero") || "";

  const carregar = useCallback(async (): Promise<ArmazenagemMovimento | null> => {
    if (!movimentoId) return null;
    return buscarArmazenagemMovimento(movimentoId);
  }, [movimentoId]);

  const { data, loading, isFromCache, refetch, error } = useOfflineCache<ArmazenagemMovimento | null>(
    `armazenagem_movimento_v4_${movimentoId}`,
    carregar,
    15,
    !!movimentoId,
  );

  const hus = useMemo(() => data?.hus ?? [], [data]);
  const soltos = useMemo(() => data?.soltos ?? [], [data]);
  const eanMap = useMemo(() => data?.eanMap ?? {}, [data]);

  const result = useResultDialog({ coletorMode: true });
  const feedback = useFeedback();
  const [ultimoLido, setUltimoLido] = useState("");
  const [overlay, setOverlay] = useState<OverlayType>(null);
  const [overlayMsg, setOverlayMsg] = useState("");
  const [selecao, setSelecao] = useState<SelecaoLeitura | null>(null);
  const [pendente, setPendente] = useState<{ item: ItemSolto; conferencia: { codigo: string; fator: number } | null } | null>(null);

  const soltosSelecao = useMemo(
    () => (selecao ? soltos.filter((i) => selecao.tarefaIds.includes(i.tarefa_id)) : []),
    [soltos, selecao],
  );
  useEffect(() => { if (selecao && soltosSelecao.length === 0) setSelecao(null); }, [selecao, soltosSelecao.length]);
  const soltosVisiveis = selecao && soltosSelecao.length > 0 ? soltosSelecao : soltos;

  // Cache dos itens para a armazenagem do item abrir sem sinal (mesmo formato da lista antiga)
  useEffect(() => {
    for (const item of soltos) {
      OfflineStore.cacheData(`armazenagem_tarefa_${item.sku}`, {
        tarefa_id: item.tarefa_id, produto_id: item.produto_id, sku: item.sku, descricao: item.descricao,
        qtd_conferida: item.quantidade_requerida || 0, qtd_armazenada: item.quantidade_executada || 0,
        qtd_a_armazenar: item.qtd_restante || 0, validade: item.validade || null, fabricacao: item.fabricacao || null,
        lote: item.lote || null, varios_pickings: item.varios_pickings ? "S" : null,
        enderecos_picking: item.picking_endereco_desc || null, fator_caixa: item.fator_caixa,
      }, 120).catch(() => {});
      const embs = embalagensDoProduto(eanMap, item.produto_id);
      if (embs.length > 0) OfflineStore.cacheData(`ean_emb_produto_${item.produto_id}`, embs, 480).catch(() => {});
    }
  }, [soltos, eanMap]);

  const abrirItem = (item: ItemSolto, conferencia: { codigo: string; fator: number } | null) => {
    const s = (chave: string, valor: string) => sessionStorage.setItem(`coletor_armazenagem_${chave}`, valor);
    s("tarefa_id", item.tarefa_id);
    // LMS (Fase 2): escolher o item é a atribuição (o início vem no bipe da origem)
    void assumirTarefas([item.tarefa_id]);
    s("produto_id", item.produto_id);
    s("produto_desc", item.descricao);
    s("produto_sku", item.sku || "");
    s("qtd_restante", String(item.qtd_restante));
    s("lote", item.lote || "");
    s("validade", item.validade || "");
    s("fabricacao", item.fabricacao || "");
    s("picking_sugerido", item.picking_endereco_desc || "");
    s("varios_pickings", item.varios_pickings ? "S" : "N");
    s("fator", String(conferencia?.fator || item.fator_caixa || 1));
    s("qtd_requerida", String(item.quantidade_requerida ?? 0));
    s("qtd_executada", String(item.quantidade_executada ?? 0));
    s("movimento_item_id", item.movimento_entrada_item_id || "");
    if (conferencia) registrarEanConfirmado(item.tarefa_id, conferencia.codigo);
    else limparEanConfirmado();
    // Item solto vai sem HU: a HU se armazena inteira pela tela da HU
    sessionStorage.removeItem("coletor_armazenagem_hu");
    sessionStorage.removeItem("coletor_armazenagem_hu_codigo");
    definirOrigemArmazenagem("ENTRADA");
    onNavigate("/coletor/armazenagem/iniciar");
  };

  const abrirHU = (codigo: string) => {
    sessionStorage.setItem(CHAVE_HU_ARMAZENAGEM, normalizarCodigoHU(codigo));
    definirOrigemArmazenagem("ENTRADA");
    onNavigate("/coletor/armazenagem/hu");
  };

  const lerCodigo = (codigo: string) => {
    setUltimoLido(codigo);
    if (pareceCodigoHU(codigo)) { abrirHU(codigo); return; }
    const r = resolverLeituraArmazenagem(codigo, soltos, eanMap, {});
    if (r.tipo === "NAO_ENCONTRADO" || r.tipo === "HU") {
      feedback.error();
      setSelecao(null);
      result.showWarning("Código não encontrado neste movimento", {
        details: `Código lido: ${codigo}`,
        instruction: "Leia a etiqueta da HU ou o código de barras (EAN) da embalagem do produto solto.",
      });
      return;
    }
    if (r.tipo === "FORA_DO_MOVIMENTO") {
      feedback.error();
      setSelecao(null);
      result.showWarning("Este produto não está solto neste movimento", {
        details: `Código lido: ${codigo}`,
        instruction: hus.length > 0
          ? "Se ele está numa HU, leia a etiqueta da HU: a HU vai inteira para o pulmão."
          : "Confira se está com o produto certo ou volte e escolha o movimento correto.",
      });
      return;
    }
    const encontrados = soltos.filter((i) => r.tarefaIds.includes(i.tarefa_id));
    if (encontrados.length === 1) {
      const item = encontrados[0];
      setSelecao(null);
      setPendente({ item, conferencia: { codigo: r.codigo, fator: r.fatorPorProduto[item.produto_id] || 1 } });
      setOverlay("success");
      setOverlayMsg(`Produto confirmado: ${item.descricao}`);
      return;
    }
    setSelecao({ codigo: r.codigo, tarefaIds: r.tarefaIds, fatorPorProduto: r.fatorPorProduto });
    setOverlay("warning");
    setOverlayMsg(`${encontrados.length} itens para este código. Toque no correto.`);
  };

  const fecharOverlay = () => {
    setOverlay(null);
    if (pendente) {
      const { item, conferencia } = pendente;
      setPendente(null);
      abrirItem(item, conferencia);
    }
  };

  const tocarSolto = (item: ItemSolto) =>
    abrirItem(item, selecao ? { codigo: selecao.codigo, fator: selecao.fatorPorProduto[item.produto_id] || 1 } : null);

  const numero = data?.movimento.numero ?? movimentoNumero;
  const nada = !loading && !!data && hus.length === 0 && soltos.length === 0;

  return (
    <ColetorLayout title={`Movimento ${numero}`} onNavigate={onNavigate} showBack backPath="/coletor/armazenagem/movimentos">
      <StatusOverlay type={overlay} message={overlayMsg} onDone={fecharOverlay} />
      <ResultDialog {...result.dialogProps} />

      {loading ? (
        <div className="flex flex-col gap-3" aria-busy="true" aria-label="Carregando o movimento">
          <Skeleton className="h-[52px] w-full rounded-lg" />
          <Skeleton className="h-24 w-full rounded-lg" />
          <Skeleton className="h-24 w-full rounded-lg" />
        </div>
      ) : !data ? (
        <section className="flex flex-col gap-3 rounded-lg border border-border bg-card p-4">
          <p className="text-body text-foreground">
            {error ? "Não foi possível carregar o movimento. Confira a conexão e tente de novo." : "Escolha um movimento na lista."}
          </p>
          {error && <ActionButton variant="secondary" onClick={() => void refetch()}>Tentar de novo</ActionButton>}
          <ActionButton variant="secondary" onClick={() => onNavigate("/coletor/armazenagem/movimentos")}>Voltar aos movimentos</ActionButton>
        </section>
      ) : nada ? (
        <div className="flex flex-1 flex-col gap-4">
          <section className="flex flex-col gap-3 rounded-lg border border-border bg-card p-4">
            <span className="self-start"><StatusPill tone="success">Armazenado</StatusPill></span>
            <h2 className="font-mono text-heading text-foreground">Movimento {numero}</h2>
            <dl className="grid grid-cols-2 gap-3 tabular-nums">
              <div>
                <dt className="text-body text-muted-foreground">HUs armazenadas</dt>
                <dd className="text-heading-sm text-foreground">{n(data.armazenados.hus)}</dd>
              </div>
              <div>
                <dt className="text-body text-muted-foreground">Itens armazenados</dt>
                <dd className="text-heading-sm text-foreground">{n(data.armazenados.itens)}</dd>
              </div>
            </dl>
          </section>
          <div className="mt-auto flex flex-col gap-2 pb-2">
            <ActionButton variant="secondary" onClick={() => onNavigate("/coletor/home")}>Voltar ao início</ActionButton>
            <ActionButton onClick={() => onNavigate("/coletor/armazenagem/movimentos")}>Armazenar outro movimento</ActionButton>
          </div>
        </div>
      ) : (
        <div className="flex min-h-0 flex-1 flex-col gap-3">
          <ScanField
            compact
            label="Ler HU ou produto"
            placeholder="Etiqueta da HU ou EAN do produto solto"
            lastScanned={ultimoLido}
            onScan={lerCodigo}
            disabled={!!pendente}
          />
          <div className="flex items-center justify-between gap-2">
            <span className="text-body text-muted-foreground tabular-nums">
              {isFromCache ? "Lista salva no aparelho" : `${n(hus.length + soltos.length)} para armazenar`}
            </span>
            <RefreshListButton onRefresh={refetch} />
          </div>

          <div className="flex min-h-0 flex-1 flex-col gap-4 overflow-y-auto pb-2">
            {hus.length > 0 && (
              <section className="flex flex-col gap-2" aria-label="HUs">
                <header>
                  <h2 className="text-heading-sm text-foreground">HUs · {n(hus.length)}</h2>
                  <p className="text-body text-muted-foreground">Vão inteiras para um pulmão livre</p>
                </header>
                {hus.map((hu) => <CartaoHU key={hu.hu_id} hu={hu} onClick={() => abrirHU(hu.codigo_hu)} />)}
              </section>
            )}

            {soltos.length > 0 && (
              <section className="flex flex-col gap-2" aria-label="Itens soltos">
                <header>
                  <h2 className="text-heading-sm text-foreground">Itens soltos · {n(soltos.length)}</h2>
                  <p className="text-body text-muted-foreground">Vão para o picking do produto</p>
                </header>
                {selecao && (
                  <div role="status" className="flex items-center justify-between gap-2 rounded-lg border border-info/30 bg-info/10 px-3 py-2 text-body text-foreground">
                    <span className="min-w-0">
                      <span className="font-mono">{selecao.codigo}</span>: {n(soltosVisiveis.length)} itens. Toque no correto (lote).
                    </span>
                    <button
                      type="button"
                      onClick={() => setSelecao(null)}
                      className="flex min-h-[48px] shrink-0 items-center gap-1 px-2 font-medium text-primary"
                    >
                      <X className="h-5 w-5" aria-hidden /> Limpar
                    </button>
                  </div>
                )}
                {soltosVisiveis.map((item) => (
                  <CartaoSolto key={item.tarefa_id} item={item} destacado={!!selecao} onClick={() => tocarSolto(item)} />
                ))}
              </section>
            )}

            {(data.armazenados.hus > 0 || data.armazenados.itens > 0) && (
              <p className="text-body text-muted-foreground tabular-nums">
                Armazenados: {n(data.armazenados.hus)} {data.armazenados.hus === 1 ? "HU" : "HUs"} · {n(data.armazenados.itens)} {data.armazenados.itens === 1 ? "item" : "itens"}
              </p>
            )}
          </div>
        </div>
      )}
    </ColetorLayout>
  );
}

function CartaoHU({ hu, onClick }: { hu: HUDoMovimento; onClick: () => void }) {
  const selo = seloHU(hu.status);
  return (
    <button
      type="button"
      onClick={onClick}
      data-testid="hu-armazenagem"
      className="flex w-full items-center gap-3 rounded-lg border border-border bg-card px-4 py-3 text-left transition-colors active:bg-muted"
    >
      <span className="flex min-w-0 flex-1 flex-col gap-1">
        <span className="flex flex-wrap items-center gap-2">
          <span className="font-mono text-heading-sm text-foreground">{hu.codigo_hu}</span>
          <StatusPill tone={selo.tom}>{selo.rotulo}</StatusPill>
        </span>
        <span className="text-body text-foreground">
          {descreverHU(hu.tipo_hu, hu.tamanho)} · <span className="tabular-nums">{descreverConteudoHU(hu.produtos, hu.unidades)}</span>
        </span>
        <span className={hu.pode_armazenar ? "text-body text-muted-foreground" : "text-body text-warning"}>
          {hu.pode_armazenar ? "Leia a etiqueta para ver o pulmão" : hu.motivo}
        </span>
      </span>
      <ChevronRight className="h-5 w-5 shrink-0 text-muted-foreground" aria-hidden />
    </button>
  );
}

function CartaoSolto({ item, destacado, onClick }: { item: ItemSolto; destacado: boolean; onClick: () => void }) {
  return (
    <button
      type="button"
      onClick={onClick}
      data-testid="item-armazenagem"
      className={`flex w-full items-center gap-3 rounded-lg border bg-card px-4 py-3 text-left transition-colors active:bg-muted ${destacado ? "border-2 border-primary" : "border-border"}`}
    >
      <span className="flex min-w-0 flex-1 flex-col gap-1">
        <span className="flex flex-wrap items-center justify-between gap-2">
          <span className="font-mono text-heading-sm text-foreground">{item.sku}</span>
          <span className="text-heading-sm text-foreground tabular-nums">{n(item.qtd_restante)} un.</span>
        </span>
        <span className="line-clamp-2 text-body text-foreground">{item.descricao}</span>

        <span className="flex flex-wrap items-center gap-2 text-body text-muted-foreground">
          {item.picking_endereco_desc
            ? <><span className="font-mono text-foreground">{item.picking_endereco_desc}</span><span>Picking</span></>
            : <span className="text-warning">Sem picking cadastrado</span>}
          {item.lote && <span>· Lote {item.lote}</span>}
          {emCaixas(item.qtd_restante, item.fator_caixa) && <span className="tabular-nums">· {emCaixas(item.qtd_restante, item.fator_caixa)}</span>}
        </span>
      </span>
      <ChevronRight className="h-5 w-5 shrink-0 text-muted-foreground" aria-hidden />
    </button>
  );
}
