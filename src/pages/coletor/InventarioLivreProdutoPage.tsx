import { useState, useEffect } from "react";
import { supabase } from "@/integrations/supabase/client";
import { ColetorLayout } from "@/components/coletor/ColetorLayout";
import { ScanField } from "@/components/coletor/ScanField";
import { ActionButton } from "@/components/coletor/ActionButton";
import { toast } from "sonner";
import { MapPin, Package, BoxIcon } from "lucide-react";
import { useResultDialog } from "@/hooks/useResultDialog";
import { ResultDialog } from "@/components/feedback/ResultDialog";
import { parseError } from "@/lib/errorMapper";
import { useOfflineAction } from "@/hooks/useOfflineAction";
import { novaChaveOperacao } from "@/lib/inventarioOperacao";


interface Props { onNavigate: (path: string) => void; }

interface EmbalagemInfo { ean: string; fator: number; embalagem: string }
interface ProdutoInfo { sku: string; descricao: string; tipo_controle: string }

const ERROR_MAP: Record<string, string> = {
  INVENTARIO_NAO_ENCONTRADO: "Inventário não encontrado.",
  INVENTARIO_NAO_GERAL: "Este inventário não é do tipo Geral.",
  INVENTARIO_STATUS_INVALIDO: "Inventário não está em contagem.",
  ENDERECO_NAO_ENCONTRADO: "Endereço não encontrado ou inativo.",
  ENDERECO_ARMAZEM_INVALIDO: "Endereço não pertence ao armazém deste inventário.",
  EAN_NAO_ENCONTRADO: "EAN não cadastrado ou inativo.",
  PRODUTO_EMPRESA_INVALIDO: "Produto não pertence à empresa deste inventário.",
  JA_CONTADO: "Este produto já foi contado neste endereço.",
  TIPO_TAREFA_NAO_CONFIGURADO: "Tipo de tarefa não configurado. Acesse Configurações > Inventário.",
};

export function InventarioLivreProdutoPage({ onNavigate }: Props) {
  const [eanScanned, setEanScanned] = useState("");
  const [embalagemInfo, setEmbalagemInfo] = useState<EmbalagemInfo | null>(null);
  const [produtoInfo, setProdutoInfo] = useState<ProdutoInfo | null>(null);
  const [eanConfirmado, setEanConfirmado] = useState(false);
  const [quantidade, setQuantidade] = useState("");
  const [confirming, setConfirming] = useState(false);
  const [showLoteModal, setShowLoteModal] = useState(false);
  const [lote, setLote] = useState("");
  const [fabricacao, setFabricacao] = useState("");
  const [validade, setValidade] = useState("");
  const result = useResultDialog({ coletorMode: true });
  const { execute: executeOffline } = useOfflineAction();



  const numero = sessionStorage.getItem("coletor_inventario_numero") || "";
  const inventarioId = sessionStorage.getItem("coletor_inventario_id") || "";
  const enderecoCodigo = sessionStorage.getItem("coletor_inventario_livre_endereco_codigo") || "";
  const enderecoDescricao = sessionStorage.getItem("coletor_inventario_livre_endereco_descricao") || "";
  const tenantId = localStorage.getItem("core_tenant_id");
  const usuarioId = localStorage.getItem("core_usuario_id");

  useEffect(() => {
    if (!enderecoCodigo) {
      onNavigate("/coletor/inventario/livre/endereco");
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const handleScanEan = async (code: string) => {
    setEanScanned(code);
    setEmbalagemInfo(null);
    setProdutoInfo(null);
    setEanConfirmado(false);

    try {
      const { data, error } = await (supabase as any)
        .from("produto_embalagem")
        .select("fator, produto_id, embalagem, ean")
        .eq("ean", code)
        .limit(1);
      if (error || !data || data.length === 0) {
        result.showWarning("EAN não cadastrado no sistema.", {
          instruction: "Escaneie o EAN correto do produto.",
          onClose: () => setEanScanned(""),
        });
        return;
      }
      const emb = data[0];

      const { data: prod } = await (supabase as any)
        .from("produto")
        .select("sku, descricao, tipo_controle")
        .eq("id", emb.produto_id)
        .limit(1);

      const produto = prod?.[0];
      setEmbalagemInfo({ ean: emb.ean, fator: emb.fator, embalagem: emb.embalagem });
      setProdutoInfo({ sku: produto?.sku || "—", descricao: produto?.descricao || "—", tipo_controle: produto?.tipo_controle || "UNIDADE" });
      setEanConfirmado(true);
      toast.success(`EAN confirmado! Fator: ${emb.fator}`);
    } catch (err: unknown) {
      const parsed = parseError(err, "inventario-livre-ean");
      result.showParsedError(parsed);
    }

  };

  const requiresLote = () => {
    const ctrl = produtoInfo?.tipo_controle;
    return ctrl === "LOTE" || ctrl === "LOTE_SERIE" || ctrl === "VALIDADE";
  };

  const handleConfirmarClick = () => {
    if (!eanConfirmado || quantidade === "") return;
    const qtd = Number(quantidade);
    if (isNaN(qtd) || qtd < 0) {
      result.showWarning("Informe uma quantidade válida.");
      return;
    }
    if (requiresLote()) {
      setShowLoteModal(true);
      return;
    }
    handleConfirmar();
  };

  const handleConfirmar = async () => {
    if (!eanConfirmado || quantidade === "") return;
    const qtd = Number(quantidade);
    if (isNaN(qtd) || qtd < 0) {
      result.showWarning("Informe uma quantidade válida.");
      return;
    }

    setConfirming(true);
    try {
      const offlineResult = await executeOffline("fn_inventario_contagem_livre", {
        // Chave da operação: reenvio da mesma contagem não ajusta o estoque de novo.
        p_id_operacao: novaChaveOperacao(),
        p_tenant_id: tenantId,
        p_inventario_id: inventarioId,
        p_usuario_id: usuarioId,
        p_endereco_codigo: Number(enderecoCodigo),
        p_ean: eanScanned,
        // Enviar a quantidade na embalagem escaneada: a RPC já multiplica
        // internamente pelo fator (v_qtd_final := p_quantidade * fator).
        p_quantidade: qtd,
        p_lote: lote || "",
        p_validade: validade || "1900-01-01",
        p_fabricacao: fabricacao || "1900-01-01",
      });

      if (!offlineResult.success) throw offlineResult.data;

      if (offlineResult.offline) {
        toast.info("Contagem salva. Será enviada quando a conexão retornar.");
        resetForm();
        return;
      }

      const data = offlineResult.data;
      let rpcResult: any = data;
      if (typeof data === "string") {
        try { rpcResult = JSON.parse(data); } catch { /* keep */ }
      }

      if (rpcResult && typeof rpcResult === "object" && rpcResult.sucesso === false) {
        const msg = rpcResult.mensagem || ERROR_MAP[rpcResult.codigo] || "Erro desconhecido";
        result.showWarning(msg);
        return;
      }

      const isDiverg = rpcResult?.resultado === "DIVERGENCIA";
      const details = isDiverg
        ? `Divergência: ${(rpcResult.divergencia ?? 0) > 0 ? "+" : ""}${rpcResult.divergencia} • Sistema: ${rpcResult.saldo_sistema} • Contado: ${rpcResult.quantidade_contada}`
        : "Sem divergência";

      result.showSuccess("Contagem registrada!", {
        details,
        onClose: resetForm,
      });
    } catch (err: unknown) {
      result.showError(err, { context: "inventario-livre-contagem" });
    } finally {
      setConfirming(false);
      setShowLoteModal(false);
    }
  };

  const resetForm = () => {
    setEanScanned("");
    setEmbalagemInfo(null);
    setProdutoInfo(null);
    setEanConfirmado(false);
    setQuantidade("");
    setLote("");
    setFabricacao("");
    setValidade("");
    toast.info("Escaneie outro produto ou volte para endereços.");
  };



  return (
    <ColetorLayout
      title={`Inventário #${numero} — Contagem Livre`}
      onNavigate={onNavigate}
      showBack
      backPath="/coletor/inventario/livre/endereco"
    >
      <div className="flex flex-col gap-3 flex-1">
        {/* Address card */}
        <div className="bg-[hsl(222,40%,12%)] rounded-2xl border border-[hsl(222,35%,22%)] p-4 space-y-2">
          <div className="flex items-center gap-2 mb-1">
            <MapPin size={18} className="text-[hsl(217,91%,60%)]" />
            <span className="text-sm font-bold text-white">Endereço</span>
          </div>
          <div className="text-xs text-[hsl(213,31%,55%)]">
            Código: <span className="font-bold text-[hsl(213,31%,91%)]">{enderecoCodigo || "—"}</span>
          </div>
          <div className="mt-2 py-3 px-4 bg-[hsl(217,91%,50%)]/10 rounded-xl border border-[hsl(217,91%,50%)]/30 text-center">
            <p className="text-2xl font-black text-white tracking-wide font-mono">{enderecoDescricao || "—"}</p>
          </div>
        </div>

        {/* EAN scan */}
        <ScanField
          label="Escanear EAN do Produto"
          lastScanned={eanScanned}
          onScan={handleScanEan}
          placeholder="Escaneie o código de barras"
        />

        {eanConfirmado && (
          <>
            {/* Product */}
            <div className="bg-[hsl(222,40%,12%)] rounded-2xl border border-[hsl(222,35%,22%)] p-4 space-y-2">
              <div className="flex items-center gap-2 mb-1">
                <Package size={18} className="text-[hsl(217,91%,60%)]" />
                <span className="text-sm font-bold text-white">Produto identificado</span>
              </div>
              <div className="text-xs text-[hsl(213,31%,55%)]">SKU: <span className="font-bold text-[hsl(213,31%,91%)]">{produtoInfo?.sku || "—"}</span></div>
              <div className="text-xs text-[hsl(213,31%,55%)]">Descrição: <span className="font-bold text-[hsl(213,31%,91%)]">{produtoInfo?.descricao || "—"}</span></div>
            </div>

            {/* Embalagem — SEMPRE visível após scan confirmado */}
            {embalagemInfo && (
              <div className="bg-[hsl(222,40%,12%)] rounded-2xl border border-[hsl(222,35%,22%)] p-4 space-y-2">
                <div className="flex items-center gap-2 mb-1">
                  <BoxIcon size={18} className="text-[hsl(217,91%,60%)]" />
                  <span className="text-sm font-bold text-white">Embalagem escaneada</span>
                  <span className={`ml-auto px-2 py-0.5 rounded-lg text-xs font-bold ${
                    embalagemInfo.fator > 1
                      ? "bg-[hsl(217,91%,50%)]/20 text-[hsl(217,91%,70%)] border border-[hsl(217,91%,50%)]/40"
                      : "bg-[hsl(142,76%,36%)]/20 text-[hsl(142,76%,50%)] border border-[hsl(142,76%,36%)]/40"
                  }`}>
                    {embalagemInfo.embalagem}
                  </span>
                </div>
                <div className="text-xs text-[hsl(213,31%,55%)]">EAN: <span className="font-bold text-[hsl(213,31%,91%)]">{embalagemInfo.ean}</span></div>
                <div className="text-xs text-[hsl(213,31%,55%)]">
                  Fator: <span className="font-bold text-[hsl(217,91%,60%)]">{embalagemInfo.fator}</span> UN por {embalagemInfo.embalagem}
                </div>
              </div>
            )}

            {/* Quantidade */}
            <div className="bg-[hsl(222,40%,12%)] rounded-2xl border border-[hsl(222,35%,22%)] p-4">
              <label className="text-xs text-[hsl(213,31%,55%)] block mb-2">
                Quantidade em {embalagemInfo?.embalagem || "UN"}
              </label>
              <input
                type="number"
                inputMode="numeric"
                value={quantidade}
                onChange={(e) => setQuantidade(e.target.value)}
                placeholder="0"
                className="w-full h-12 rounded-xl bg-[hsl(222,35%,8%)] border border-[hsl(222,35%,22%)] text-center text-xl font-bold text-white outline-none focus:border-[hsl(217,91%,50%)]"
              />
              {embalagemInfo && embalagemInfo.fator > 1 && quantidade !== "" && Number(quantidade) > 0 && (
                <div className="mt-2 text-center text-xs font-bold text-[hsl(217,91%,60%)]">
                  = {Number(quantidade) * embalagemInfo.fator} UN
                </div>
              )}
            </div>

            <ActionButton
              onClick={handleConfirmarClick}
              disabled={!quantidade || confirming}
              loading={confirming}
              variant="success"
            >
              Confirmar Contagem
            </ActionButton>
          </>
        )}

        <ActionButton onClick={() => onNavigate("/coletor/inventario/livre/endereco")} variant="secondary">
          Outro endereço
        </ActionButton>
      </div>

      <ResultDialog {...result.dialogProps} />


      {/* Lote/Validade Modal */}
      {showLoteModal && produtoInfo && (
        <div className="fixed inset-0 z-50 bg-black/70 flex items-end justify-center p-4">
          <div className="w-full max-w-sm bg-[hsl(222,40%,10%)] rounded-2xl border border-[hsl(222,35%,22%)] p-4 space-y-3 animate-in slide-in-from-bottom duration-200">
            <h3 className="text-lg font-bold text-white">
              {produtoInfo.tipo_controle === "VALIDADE" ? "Informações de Validade" : "Informações do Lote"}
            </h3>

            <div className="rounded-lg bg-[hsl(222,40%,14%)] p-2 text-center">
              <span className="text-xs text-[hsl(213,31%,55%)] uppercase">Quantidade</span>
              <p className="text-2xl font-bold text-white">{quantidade}</p>
            </div>

            {(produtoInfo.tipo_controle === "LOTE" || produtoInfo.tipo_controle === "LOTE_SERIE") && (
              <div>
                <label className="block text-xs font-semibold text-[hsl(213,31%,55%)] mb-1 uppercase">Lote *</label>
                <input
                  value={lote}
                  onChange={(e) => setLote(e.target.value)}
                  className="w-full h-12 px-3 rounded-xl border border-[hsl(222,35%,22%)] bg-[hsl(222,40%,14%)] text-lg text-white outline-none focus:border-[hsl(217,91%,50%)]"
                  autoFocus
                />
              </div>
            )}

            {(produtoInfo.tipo_controle === "VALIDADE" || produtoInfo.tipo_controle === "LOTE" || produtoInfo.tipo_controle === "LOTE_SERIE") && (
              <>
                <div>
                  <label className="block text-xs font-semibold text-[hsl(213,31%,55%)] mb-1 uppercase">Fabricação *</label>
                  <input
                    type="date"
                    value={fabricacao}
                    onChange={(e) => setFabricacao(e.target.value)}
                    className="w-full h-12 px-3 rounded-xl border border-[hsl(222,35%,22%)] bg-[hsl(222,40%,14%)] text-sm text-white outline-none focus:border-[hsl(217,91%,50%)]"
                  />
                </div>
                <div>
                  <label className="block text-xs font-semibold text-[hsl(213,31%,55%)] mb-1 uppercase">Validade *</label>
                  <input
                    type="date"
                    value={validade}
                    onChange={(e) => setValidade(e.target.value)}
                    className="w-full h-12 px-3 rounded-xl border border-[hsl(222,35%,22%)] bg-[hsl(222,40%,14%)] text-sm text-white outline-none focus:border-[hsl(217,91%,50%)]"
                  />
                </div>
              </>
            )}

            <ActionButton
              onClick={handleConfirmar}
              loading={confirming}
              variant="success"
              disabled={
                confirming ||
                ((produtoInfo.tipo_controle === "LOTE" || produtoInfo.tipo_controle === "LOTE_SERIE") && !lote) ||
                ((produtoInfo.tipo_controle === "VALIDADE" || produtoInfo.tipo_controle === "LOTE" || produtoInfo.tipo_controle === "LOTE_SERIE") && (!fabricacao || !validade))
              }
            >
              CONFIRMAR
            </ActionButton>
            <ActionButton onClick={() => setShowLoteModal(false)} variant="secondary">
              CANCELAR
            </ActionButton>
          </div>
        </div>
      )}
    </ColetorLayout>
  );
}
