import { useCallback, useEffect, useMemo, useState } from "react";
import { AlertTriangle } from "lucide-react";
import { cn } from "@/lib/utils";
import { ColetorLayout } from "@/components/coletor/ColetorLayout";
import { ScanField } from "@/components/coletor/ScanField";
import { ActionButton } from "@/components/coletor/ActionButton";
import { StickyFooter } from "@/components/coletor/StickyFooter";
import { StatusOverlay, type OverlayType } from "@/components/coletor/StatusOverlay";
import { ConfirmacaoSheet } from "@/components/coletor/ConfirmacaoSheet";
import { StatusPill } from "@/components/ds";
import { ResultDialog } from "@/components/feedback/ResultDialog";
import { useResultDialog } from "@/hooks/useResultDialog";
import { useFeedback } from "@/hooks/useFeedback";
import { useOffline } from "@/contexts/OfflineContext";
import { useOfflineAction } from "@/hooks/useOfflineAction";
import { supabase } from "@/integrations/supabase/client";
import { getEanFromCache, saveEanToCache } from "@/lib/offlineEanCache";
import { OfflineStore, type PendingAction } from "@/lib/offlineStore";
import { novaChaveOperacao } from "@/lib/inventarioOperacao";
import {
  RPC_PARTE, aceitaLeituraZero, escopoLimitaEndereco, guardarRodada, inventarioEnderecoService, leiturasNaFila, lerEscopo, lerRodada, lerTipoInventario,
  paramsParte, produtoNoEscopo,
  rotuloEndereco, rotuloRodada, type ResumoRodada, type RetornoRpc, type ParteRegistrada,
} from "@/modules/inventario/inventarioEndereco.service";

interface Props { onNavigate: (path: string) => void; }

interface ProdutoLido {
  ean: string;
  fator: number;
  embalagem: string;
  sku: string | null;
  referencia: string | null;
  descricao: string | null;
  controle: string | null;
}

const LIMITE_ESPERADOS = 8;

/** Referência do cadastro do produto: código que o operador vê na caixa, ao lado do SKU */
function Referencia({ valor }: { valor: string | null | undefined }) {
  if (!valor) return null;
  return (
    <p className="mt-1 break-all text-body">
      <span className="text-muted-foreground">Ref. </span>
      <span className="font-mono font-medium text-foreground">{valor}</span>
    </p>
  );
}

interface LeituraParte {
  id: string;
  criado: string;
  quantidade: number;
  /** Caixa (2 CX × 12) ou lote; vazio na leitura simples em unidade. */
  detalhe: string;
}

interface ItemEndereco {
  chave: string;
  sku: string;
  referencia: string | null;
  descricao: string;
  esperado: boolean;
  quantidade: number;
  /** Inventário livre: lido com 0 (vai para 0 ao fechar o endereço). */
  zerado: boolean;
  /** Leituras do produto, a mais recente primeiro. */
  partes: LeituraParte[];
  naFila: boolean;
}

/** Selo do produto na lista do endereço: na fila, zerado, quantidade lida ou a ler. */
function SeloLeitura({ item }: { item: ItemEndereco }) {
  if (item.naFila) {
    return (
      <StatusPill tone="warning" className="h-7 shrink-0 text-body tabular-nums">
        {item.quantidade ? `Na fila · ${fmt(item.quantidade)}` : "Na fila · zerar"}
      </StatusPill>
    );
  }
  if (item.zerado) return <StatusPill tone="warning" className="h-7 shrink-0 text-body">Zerado</StatusPill>;
  return (
    <StatusPill tone={item.quantidade ? "success" : "neutral"} className="h-7 shrink-0 text-body tabular-nums">
      {item.quantidade ? `${fmt(item.quantidade)} UN` : "A ler"}
    </StatusPill>
  );
}

/** Linha de leituras do produto com o Desfazer (desfaz a leitura mais recente dele). */
function LinhaLeituras({ item, podeDesfazer, desfazendo, onDesfazer }: {
  item: ItemEndereco; podeDesfazer: boolean; desfazendo: string | null; onDesfazer: (parteId: string) => void;
}) {
  if (item.naFila || item.partes.length === 0) return null;
  const ultima = item.partes[0];
  const n = item.partes.length;
  const texto = n === 1
    ? (ultima.detalhe || "1 leitura")
    : `${n} leituras · última: ${ultima.detalhe || `${ultima.quantidade.toLocaleString("pt-BR")} UN`}`;
  return (
    <div className="mt-1 flex items-center justify-between gap-3">
      <p className="min-w-0 truncate text-body text-muted-foreground tabular-nums">{texto}</p>
      {podeDesfazer && (
        <button
          type="button"
          onClick={() => onDesfazer(ultima.id)}
          disabled={desfazendo !== null}
          aria-label={`${n > 1 ? "Desfazer a última leitura" : "Desfazer a leitura"} de ${item.sku}`}
          className="h-12 shrink-0 rounded-md border border-border px-3 text-body font-medium text-foreground transition-colors disabled:opacity-40"
        >
          {desfazendo === ultima.id ? "Desfazendo…" : n > 1 ? "Desfazer última" : "Desfazer"}
        </button>
      )}
    </div>
  );
}

const ROTA_ENDERECOS = "/coletor/inventario/enderecos";
const CODIGOS_SAIR = new Set(["RODADA_FECHADA", "RODADA_NAO_ABERTA", "RODADA_NAO_ENCONTRADA", "RODADA_DE_OUTRO_OPERADOR"]);

const fmt = (n: number) => n.toLocaleString("pt-BR");

/**
 * Inventário geral por endereço · contagem do endereço aberto.
 * Cada leitura é uma parte (o mesmo produto pode ser lido várias vezes e soma).
 * Sem sinal, a leitura vai para a fila do aparelho; fechar o endereço exige sinal
 * e a fila vazia. A contagem é às cegas: a tela nunca mostra o saldo do sistema.
 */
export function InventarioEnderecoContagemPage({ onNavigate }: Props) {
  const numero = sessionStorage.getItem("coletor_inventario_numero") || "";
  const rodada = useMemo(() => lerRodada(), []);
  const { isOnline, syncNow } = useOffline();
  const { execute } = useOfflineAction();
  const result = useResultDialog({ coletorMode: true });
  const feedback = useFeedback();

  const [resumo, setResumo] = useState<ResumoRodada | null>(null);
  const [fila, setFila] = useState<PendingAction[]>([]);
  const [lido, setLido] = useState("");
  const [produto, setProduto] = useState<ProdutoLido | null>(null);
  const [quantidade, setQuantidade] = useState("");
  const [lote, setLote] = useState("");
  const [validade, setValidade] = useState("");
  const [fabricacao, setFabricacao] = useState("");
  const [registrando, setRegistrando] = useState(false);
  const [desfazendo, setDesfazendo] = useState<string | null>(null);
  const [confirmarFechar, setConfirmarFechar] = useState(false);
  const [confirmarZerar, setConfirmarZerar] = useState(false);
  const [fechando, setFechando] = useState(false);
  const [overlay, setOverlay] = useState<OverlayType>(null);
  const [overlayMsg, setOverlayMsg] = useState("");

  const sair = useCallback((mensagem?: string) => {
    guardarRodada(null);
    if (mensagem) result.showWarning(mensagem, { onClose: () => onNavigate(ROTA_ENDERECOS) });
    else onNavigate(ROTA_ENDERECOS);
  }, [onNavigate, result]);

  const carregar = useCallback(async () => {
    if (!rodada) return;
    // A fila do aparelho e o resumo do servidor carregam em paralelo
    void OfflineStore.getPendingActions()
      .then((pend) => setFila(pend.filter((a) => a.action === RPC_PARTE && a.params?.p_rodada_id === rodada.rodada_id)))
      .catch(() => setFila([]));
    if (!isOnline) return;
    try {
      const r = await inventarioEnderecoService.resumo(rodada.rodada_id);
      if (!r.sucesso || !r.dados) {
        if (CODIGOS_SAIR.has(r.codigo || "")) sair(r.mensagem);
        return;
      }
      if (r.dados.status !== "ABERTO") { sair("Este endereço já foi fechado. Escolha outro endereço."); return; }
      setResumo(r.dados);
    } catch (e) {
      result.showError(e, { context: "inventario-endereco-resumo" });
    }
  }, [rodada, isOnline, sair, result]);

  useEffect(() => {
    if (!rodada) { onNavigate(ROTA_ENDERECOS); return; }
    void carregar();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [isOnline]);

  const totalProdutos = resumo?.total_produtos ?? 0;
  // Inventário livre: ler com 0 zera o produto no endereço ao fechar (o banco confere de novo)
  const permiteZero = useMemo(() => aceitaLeituraZero(lerTipoInventario()), []);

  // Inventário com escopo: depois de confirmar o endereço, o destaque é o produto a contar nele
  const escopo = useMemo(() => lerEscopo(), []);
  const comEscopo = !!escopo && escopo.tipo !== "GERAL";
  // Todo inventário que não é o geral mostra o(s) produto(s) a contar no endereço (sem quantidade)
  const escopoProduto = comEscopo;
  const leTudo = escopoLimitaEndereco(escopo);
  const lidoPorProduto = useMemo(() => {
    const m = new Map<string, number>();
    for (const p of resumo?.produtos ?? []) m.set(p.produto_id, (m.get(p.produto_id) ?? 0) + Number(p.quantidade ?? 0));
    return m;
  }, [resumo]);
  const esperados = useMemo(() => resumo?.esperados ?? [], [resumo]);
  const totalLeituras = (resumo?.total_partes ?? 0) + fila.length;

  // Lista única do endereço: esperados (escopo) + o que foi lido (inclusive sobra), um produto por linha
  const itensEndereco: ItemEndereco[] = useMemo(() => {
    const porProduto = new Map<string, ItemEndereco>();
    if (escopoProduto) {
      for (const e of esperados) {
        porProduto.set(e.produto_id, {
          chave: e.produto_id, sku: e.sku, referencia: e.referencia?.trim() || null, descricao: e.descricao,
          esperado: true, quantidade: 0, zerado: false, partes: [], naFila: false,
        });
      }
    }
    for (const p of resumo?.produtos ?? []) {
      const it = porProduto.get(p.produto_id) ?? {
        chave: p.produto_id, sku: p.sku, referencia: null, descricao: p.descricao, esperado: false, quantidade: 0, zerado: false, partes: [], naFila: false,
      };
      it.quantidade += Number(p.quantidade ?? 0);
      if (p.zerado) it.zerado = true;
      for (const pt of p.partes) {
        it.partes.push({
          id: pt.parte_id, criado: pt.criado_em, quantidade: pt.quantidade,
          detalhe: pt.zerado ? "Lido com 0"
            : pt.fator > 1 ? `${fmt(pt.quantidade_informada)} ${pt.embalagem ?? ""} × ${fmt(pt.fator)}` : (p.lote ? `Lote ${p.lote}` : ""),
        });
      }
      porProduto.set(p.produto_id, it);
    }
    const lista = [...porProduto.values()];
    for (const it of lista) it.partes.sort((x, y) => (x.criado < y.criado ? 1 : -1));
    // Os que faltam ler primeiro, depois os já lidos (cada grupo na ordem do servidor)
    const aLer = lista.filter((i) => !i.quantidade && !i.zerado);
    const lidos = lista.filter((i) => i.quantidade || i.zerado);
    const daFila: ItemEndereco[] = fila.map((a) => ({
      chave: a.id, sku: String(a.params?.p_ean ?? ""), referencia: null, descricao: "Esperando sinal para enviar",
      esperado: false, quantidade: Number(a.params?.p_quantidade ?? 0), zerado: false, partes: [], naFila: true,
    }));
    return [...daFila, ...aLer, ...lidos];
  }, [escopoProduto, esperados, resumo, fila]);

  const comEsperados = escopoProduto && esperados.length > 0;
  // Um só produto esperado (e nenhuma sobra lida): mostra em destaque
  const destaqueUnico = comEsperados && esperados.length === 1;
  const itemUnico = destaqueUnico ? itensEndereco.find((i) => i.esperado) : undefined;
  const semUnico = itensEndereco.filter((i) => i !== itemUnico);
  const aLerTodos = semUnico.filter((i) => i.esperado && !i.quantidade && !i.zerado);
  const aLerOcultos = Math.max(0, aLerTodos.length - LIMITE_ESPERADOS);
  const ocultos = new Set(aLerTodos.slice(LIMITE_ESPERADOS).map((i) => i.chave));
  const listaVisivel = semUnico.filter((i) => !ocultos.has(i.chave));

  const limparLeitura = () => {
    setLido(""); setProduto(null); setQuantidade(""); setLote(""); setValidade(""); setFabricacao("");
  };

  const avisar = (mensagem: string, onClose?: () => void) => {
    feedback.error();
    setOverlayMsg("Atenção");
    setOverlay("warning");
    result.showWarning(mensagem, { onClose });
  };

  const handleScanEan = async (codigo: string) => {
    setLido(codigo);
    setProduto(null);
    setQuantidade("");
    try {
      if (!isOnline) {
        const c = await getEanFromCache(codigo);
        if (!c) { avisar("Sem sinal e EAN fora do cache do aparelho. Leia de novo quando o sinal voltar.", limparLeitura); return; }
        setProduto({ ean: codigo, fator: Number(c.fator) || 1, embalagem: c.embalagem, sku: null, referencia: null, descricao: null, controle: null });
        return;
      }
      const { data, error } = await supabase
        .from("produto_embalagem")
        .select("ean, fator, embalagem, produto_id")
        .eq("ean", codigo)
        .eq("ativo", true)
        .order("fator")
        .limit(1);
      if (error) throw error;
      const emb = data?.[0];
      if (!emb) { avisar("EAN não cadastrado ou inativo. Confira a etiqueta do produto.", limparLeitura); return; }
      const { data: prods } = await supabase
        .from("produto")
        .select("id, sku, referencia, descricao, tipo_controle, grupo_id, subgrupo_id")
        .eq("id", emb.produto_id)
        .limit(1);
      const prod = prods?.[0] as
        | { id: string; sku: string; referencia: string | null; descricao: string; tipo_controle: string | null; grupo_id: string | null; subgrupo_id: string | null }
        | undefined;
      // Inventário por produto, grupo ou subgrupo: produto de fora nem chega a ser enviado (o servidor recusa de novo)
      if (prod && !produtoNoEscopo(lerEscopo(), prod)) {
        avisar(`O produto ${prod.sku} não faz parte deste inventário. Leia só os produtos do inventário.`, limparLeitura);
        return;
      }
      void saveEanToCache({ ean: emb.ean, fator: emb.fator, embalagem: emb.embalagem, produto_id: emb.produto_id });
      setProduto({
        ean: emb.ean, fator: Number(emb.fator) || 1, embalagem: emb.embalagem,
        sku: prod?.sku ?? null, referencia: prod?.referencia?.trim() || null, descricao: prod?.descricao ?? null, controle: prod?.tipo_controle ?? null,
      });
    } catch (e) {
      feedback.error();
      result.showError(e, { context: "inventario-endereco-ean", onClose: limparLeitura });
    }
  };

  const pedeLote = produto?.controle === "LOTE" || produto?.controle === "LOTE_SERIE";
  const pedeValidade = pedeLote || produto?.controle === "VALIDADE";
  // Produto por validade também pode ter lote na etiqueta: o campo aparece, sem ser obrigatório
  const mostraLote = pedeLote || produto?.controle === "VALIDADE";
  const qtd = Number(quantidade.replace(",", "."));
  // Zero só no livre: o produto não está no endereço (sem lote nem datas; o banco zera todas as linhas dele fora de HU)
  const zerando = permiteZero && quantidade !== "" && Number.isFinite(qtd) && qtd === 0;
  const qtdValida = quantidade !== "" && Number.isFinite(qtd) && (qtd > 0 || zerando);
  const podeRegistrar = !!produto && qtdValida
    && (zerando || ((!pedeLote || !!lote.trim()) && (!pedeValidade || (!!validade && !!fabricacao))));
  // Enter e o botão: com 0, primeiro a confirmação; com quantidade, registra direto
  const confirmarOuRegistrar = () => {
    if (!podeRegistrar || registrando) return;
    if (zerando) setConfirmarZerar(true);
    else void registrar();
  };

  const registrar = async () => {
    if (!rodada || !produto || !podeRegistrar) return;
    setRegistrando(true);
    try {
      const r = await execute(RPC_PARTE, paramsParte({
        rodadaId: rodada.rodada_id, ean: produto.ean, quantidade: zerando ? 0 : qtd,
        lote: zerando ? "" : lote.trim(), validade: zerando ? "" : validade, fabricacao: zerando ? "" : fabricacao,
        idOperacao: novaChaveOperacao(),
      }));
      setConfirmarZerar(false);
      if (!r.success) throw r.data;
      if (r.offline) {
        feedback.success();
        setOverlayMsg("Na fila");
        setOverlay("success");
        limparLeitura();
        void carregar();
        return;
      }
      const ret = (typeof r.data === "string" ? JSON.parse(r.data) : r.data) as RetornoRpc<ParteRegistrada>;
      if (!ret?.sucesso) {
        if (CODIGOS_SAIR.has(ret?.codigo || "")) { feedback.error(); sair(ret?.mensagem); return; }
        avisar(ret?.mensagem || "A leitura não foi registrada.");
        return;
      }
      feedback.success();
      setOverlayMsg(ret.dados?.zerado ? "Zerado" : `${fmt(ret.dados?.quantidade ?? qtd * produto.fator)} UN`);
      setOverlay("success");
      limparLeitura();
      void carregar();
    } catch (e) {
      feedback.error();
      result.showError(e, { context: "inventario-endereco-parte" });
    } finally {
      setRegistrando(false);
    }
  };

  const desfazer = async (parteId: string) => {
    setDesfazendo(parteId);
    try {
      const r = await inventarioEnderecoService.desfazerParte(parteId);
      if (!r.sucesso) {
        if (CODIGOS_SAIR.has(r.codigo || "")) { sair(r.mensagem); return; }
        avisar(r.mensagem || "Não foi possível desfazer a leitura.");
        return;
      }
      feedback.success();
      void carregar();
    } catch (e) {
      result.showError(e, { context: "inventario-endereco-desfazer" });
    } finally {
      setDesfazendo(null);
    }
  };

  const pedirFechar = async () => {
    if (!rodada) return;
    if (!isOnline) { avisar("Fechar o endereço precisa de sinal. As leituras continuam guardadas no aparelho."); return; }
    const naFila = await leiturasNaFila(rodada.rodada_id);
    if (naFila > 0) {
      void syncNow();
      avisar(`${naFila} leitura(s) ainda estão sendo enviadas. Espere um instante e feche de novo.`);
      return;
    }
    setConfirmarFechar(true);
  };

  const fechar = async () => {
    if (!rodada) return;
    setFechando(true);
    try {
      const r = await inventarioEnderecoService.fechar(rodada.rodada_id, novaChaveOperacao());
      setConfirmarFechar(false);
      if (!r.sucesso) {
        if (CODIGOS_SAIR.has(r.codigo || "")) { sair(r.mensagem); return; }
        avisar(r.mensagem || "Não foi possível fechar o endereço.");
        return;
      }
      guardarRodada(null);
      feedback.success();
      setOverlayMsg("Endereço fechado");
      setOverlay("success");
      result.showSuccess(r.mensagem || "Endereço fechado.", { onClose: () => onNavigate(ROTA_ENDERECOS) });
    } catch (e) {
      feedback.error();
      result.showError(e, { context: "inventario-endereco-fechar" });
    } finally {
      setFechando(false);
    }
  };

  if (!rodada) return null;

  return (
    <ColetorLayout title={`Inventário nº ${numero}`} onNavigate={onNavigate} showBack backPath={ROTA_ENDERECOS}>
      <div className="flex flex-1 flex-col gap-3">
        {comEscopo ? (
          <div className="flex items-center justify-between gap-2 rounded-lg border border-border bg-card px-4 py-3">
            <div className="min-w-0">
              <p className="text-body text-muted-foreground">Endereço confirmado</p>
              <p className="break-all font-mono text-heading-sm text-foreground">{rotuloEndereco(rodada.endereco)}</p>
            </div>
            <StatusPill tone={rodada.rodada > 1 ? "warning" : "info"} className="h-7 shrink-0 text-body">{rotuloRodada(rodada.rodada)}</StatusPill>
          </div>
        ) : (
          <div className="rounded-lg border border-border bg-card p-4">
            <div className="flex items-center justify-between gap-2">
              <span className="text-body text-muted-foreground">Endereço</span>
              <StatusPill tone={rodada.rodada > 1 ? "warning" : "info"} className="h-7 text-body">{rotuloRodada(rodada.rodada)}</StatusPill>
            </div>
            <p className="mt-2 break-all font-mono text-heading text-foreground">{rotuloEndereco(rodada.endereco)}</p>
          </div>
        )}

        {!produto ? (
          <ScanField label={escopoProduto ? "Confirmar produto (EAN)" : "Ler produto (EAN)"} lastScanned={lido} onScan={handleScanEan} placeholder="Código de barras do produto" />
        ) : (
          <div className="flex flex-col gap-3 rounded-lg border border-primary/40 bg-card p-4">
            <div className="flex items-start justify-between gap-3">
              <div className="min-w-0">
                <p className="font-mono text-heading-sm text-foreground">{produto.sku ?? produto.ean}</p>
                <Referencia valor={produto.referencia} />
                {produto.descricao && <p className="mt-1 line-clamp-2 text-body text-muted-foreground">{produto.descricao}</p>}
                {produto.fator <= 1 && <p className="mt-1 text-body text-muted-foreground">Embalagem {produto.embalagem}</p>}
              </div>
              {/* Ação terciária: trocar o produto lido (leitura errada) */}
              <button
                type="button"
                onClick={limparLeitura}
                disabled={registrando}
                className="-mr-1 h-11 shrink-0 rounded-md px-2 text-body font-medium text-primary transition-colors disabled:opacity-40"
              >
                Trocar produto
              </button>
            </div>
            {/* Embalagem com mais de 1 unidade: destaque de atenção para o operador não contar caixa como unidade */}
            {produto.fator > 1 && (
              <div role="alert" className="flex items-start gap-3 rounded-md border border-warning/40 bg-warning/10 p-3">
                <AlertTriangle className="mt-0.5 h-5 w-5 shrink-0 text-warning" aria-hidden="true" />
                <div className="min-w-0">
                  <p className="text-heading-sm text-warning">
                    Embalagem {produto.embalagem}: cada 1 = <span className="font-mono tabular-nums">{fmt(produto.fator)} UN</span>
                  </p>
                  <p className="mt-0.5 text-body text-foreground">
                    Você leu o código da {produto.embalagem}, não o da unidade. Informe quantas {produto.embalagem} contou.
                  </p>
                </div>
              </div>
            )}
            <label className="flex flex-col gap-1">
              <span className={cn("text-body font-medium", produto.fator > 1 ? "text-warning" : "text-foreground")}>
                Quantidade em {produto.embalagem}
              </span>
              <input
                type="number"
                inputMode="decimal"
                min={0}
                value={quantidade}
                onChange={(e) => setQuantidade(e.target.value)}
                onKeyDown={(e) => { if (e.key === "Enter") confirmarOuRegistrar(); }}
                enterKeyHint="done"
                autoFocus
                className="h-14 w-full rounded-md border border-input bg-background text-center font-mono text-heading tabular-nums text-foreground outline-none focus:ring-2 focus:ring-ring"
              />
              {zerando && (
                <span className="text-body text-warning">Com 0, o produto vai para 0 neste endereço ao fechar.</span>
              )}
              {produto.fator > 1 && qtdValida && !zerando && (
                <span className="text-center font-mono text-heading-sm tabular-nums text-warning">
                  {fmt(qtd)} {produto.embalagem} = {fmt(qtd * produto.fator)} UN
                </span>
              )}
            </label>
            {mostraLote && !zerando && (
              <label className="flex flex-col gap-1">
                <span className="text-body font-medium text-foreground">{pedeLote ? "Lote" : "Lote (se tiver)"}</span>
                <input value={lote} onChange={(e) => setLote(e.target.value)}
                  className="h-12 w-full rounded-md border border-input bg-background px-3 font-mono text-body text-foreground outline-none focus:ring-2 focus:ring-ring" />
              </label>
            )}
            {pedeValidade && !zerando && (
              <div className="grid grid-cols-2 gap-2">
                <label className="flex flex-col gap-1">
                  <span className="text-body font-medium text-foreground">Fabricação</span>
                  <input type="date" value={fabricacao} onChange={(e) => setFabricacao(e.target.value)}
                    className="h-12 w-full rounded-md border border-input bg-background px-2 text-body text-foreground outline-none focus:ring-2 focus:ring-ring" />
                </label>
                <label className="flex flex-col gap-1">
                  <span className="text-body font-medium text-foreground">Validade</span>
                  <input type="date" value={validade} onChange={(e) => setValidade(e.target.value)}
                    className="h-12 w-full rounded-md border border-input bg-background px-2 text-body text-foreground outline-none focus:ring-2 focus:ring-ring" />
                </label>
              </div>
            )}
            {/* Ação principal logo abaixo da quantidade: é o próximo passo natural depois de digitar */}
            <ActionButton onClick={confirmarOuRegistrar} disabled={!podeRegistrar} loading={registrando && !confirmarZerar}>
              {zerando ? "Zerar produto" : "Registrar leitura"}
            </ActionButton>
          </div>
        )}

        {/* Uma lista só: cada produto do endereço uma vez, com o que falta ler, o que já foi lido e o Desfazer na linha */}
        <section aria-label={escopoProduto ? "Produto a contar" : "Leituras deste endereço"}
          className={cn("rounded-lg border bg-card p-4", destaqueUnico ? "border-primary/40" : "border-border")}>
          <div className="flex items-baseline justify-between gap-2">
            <p className="text-body text-muted-foreground">
              {comEsperados ? (esperados.length > 1 ? "Produtos a contar" : "Produto a contar") : "Lido neste endereço"}
            </p>
            <span className="shrink-0 text-body tabular-nums text-muted-foreground">
              {comEsperados
                ? (esperados.length > 1 ? `${fmt(esperados.filter((e) => lidoPorProduto.get(e.produto_id)).length)} de ${fmt(esperados.length)} lidos` : "")
                : `${fmt(totalProdutos)} produto(s) · ${fmt(totalLeituras)} leitura(s)`}
            </span>
          </div>

          {escopoProduto && !comEsperados && (
            leTudo ? (
              <p className="mt-2 text-body text-foreground">
                O sistema não tem saldo neste endereço. Leia os produtos que encontrar; se estiver vazio, feche o endereço.
              </p>
            ) : escopo?.tipo === "PRODUTO" && escopo.rotulo ? (
              <p className="mt-2 break-words font-mono text-heading-sm text-foreground">{escopo.rotulo}</p>
            ) : (
              <p className="mt-2 text-body text-foreground">
                Leia os produtos {escopo?.rotulo && escopo.tipo !== "ROTATIVO" ? `de ${escopo.rotulo}` : "do inventário"} que estiverem neste endereço.
              </p>
            )
          )}

          {destaqueUnico && itemUnico && (
            // Um produto esperado: destaque grande para identificar a caixa
            <div className="mt-2">
              <div className="flex items-start justify-between gap-3">
                <div className="min-w-0">
                  <p className="font-mono text-heading text-foreground">{itemUnico.sku}</p>
                  <Referencia valor={itemUnico.referencia} />
                  <p className="mt-1 line-clamp-2 text-body text-muted-foreground">{itemUnico.descricao}</p>
                </div>
                {itemUnico.zerado ? (
                  <StatusPill tone="warning" className="h-7 shrink-0 text-body">Zerado</StatusPill>
                ) : (
                  <StatusPill tone={itemUnico.quantidade ? "success" : "neutral"} className="h-7 shrink-0 text-body tabular-nums">
                    {itemUnico.quantidade ? `Lido: ${fmt(itemUnico.quantidade)} UN` : "Ainda não lido"}
                  </StatusPill>
                )}
              </div>
              <LinhaLeituras item={itemUnico} podeDesfazer={isOnline} desfazendo={desfazendo} onDesfazer={desfazer} />
            </div>
          )}

          {listaVisivel.length > 0 && (
            <ul className={cn("flex flex-col divide-y divide-border", destaqueUnico ? "mt-3 border-t border-border" : "mt-2")}>
              {listaVisivel.map((it) => (
                <li key={it.chave} className="py-2">
                  <div className="flex items-center justify-between gap-3">
                    <div className="min-w-0">
                      <p className="truncate text-body">
                        <span className="font-mono font-medium text-foreground">{it.sku}</span>
                        {it.referencia && it.referencia !== it.sku && (
                          <span className="text-muted-foreground"> · Ref. <span className="font-mono text-foreground">{it.referencia}</span></span>
                        )}
                      </p>
                      <p className="truncate text-body text-muted-foreground">{it.descricao}</p>
                    </div>
                    <SeloLeitura item={it} />
                  </div>
                  <LinhaLeituras item={it} podeDesfazer={isOnline} desfazendo={desfazendo} onDesfazer={desfazer} />
                </li>
              ))}
              {aLerOcultos > 0 && (
                <li className="py-2 text-body text-muted-foreground">Mais {fmt(aLerOcultos)} produto(s) com saldo neste endereço.</li>
              )}
            </ul>
          )}

          {comEsperados
            ? leTudo && <p className="mt-2 text-body text-muted-foreground">Achou outro produto aqui? Leia também.</p>
            : !escopoProduto && itensEndereco.length === 0 && (
              <p className="mt-2 text-body text-muted-foreground">
                As leituras aparecem aqui. Leia cada produto do endereço; o mesmo produto pode ser lido mais de uma vez e soma.
              </p>
            )}
        </section>

        {/* Fechar o endereço só aparece quando não há leitura em andamento: uma ação principal por vez */}
        {!produto && (
          <StickyFooter>
            <ActionButton onClick={() => void pedirFechar()} disabled={fechando}>Fechar endereço</ActionButton>
          </StickyFooter>
        )}
      </div>

      <ConfirmacaoSheet
        open={confirmarZerar}
        titulo={`Zerar ${produto?.sku ?? produto?.ean ?? "o produto"} neste endereço?`}
        confirmar="Zerar produto"
        voltar="Voltar"
        carregando={registrando}
        onConfirmar={() => void registrar()}
        onFechar={() => setConfirmarZerar(false)}
      >
        <p>Ao fechar o endereço, todo o saldo deste produto aqui vai para 0. Os outros produtos não mudam.</p>
      </ConfirmacaoSheet>

      <ConfirmacaoSheet
        open={confirmarFechar}
        titulo={`Fechar o endereço ${rotuloEndereco(rodada.endereco)}?`}
        confirmar="Fechar endereço"
        voltar="Continuar lendo"
        carregando={fechando}
        onConfirmar={fechar}
        onFechar={() => setConfirmarFechar(false)}
      >
        <p className="tabular-nums">
          Você leu {fmt(totalProdutos)} produto(s) em {fmt(totalLeituras)} leitura(s).
        </p>
        <p>Produto que tem saldo no endereço e não foi lido conta como zero. Depois de fechado, o endereço não abre de novo para você.</p>
      </ConfirmacaoSheet>

      <StatusOverlay type={overlay} message={overlayMsg} onDone={() => setOverlay(null)} />
      <ResultDialog {...result.dialogProps} />
    </ColetorLayout>
  );
}
