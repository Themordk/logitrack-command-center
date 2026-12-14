import { useState, useEffect } from "react";
import { ColetorLayout } from "@/components/coletor/ColetorLayout";
import { ScanField } from "@/components/coletor/ScanField";
import { supabase } from "@/integrations/supabase/client";
import { toast } from "sonner";
import { MapPin } from "lucide-react";
import { useResultDialog } from "@/hooks/useResultDialog";
import { ResultDialog } from "@/components/feedback/ResultDialog";
import { useOffline } from "@/contexts/OfflineContext";
import { iniciarContexto } from "@/lib/lmsTimestamp";


interface Props { onNavigate: (path: string) => void; }

const HISTORICO_KEY = "coletor_inventario_livre_historico";

export function InventarioLivreEnderecoPage({ onNavigate }: Props) {
  const [lastScanned, setLastScanned] = useState("");
  const [loading, setLoading] = useState(false);
  const result = useResultDialog({ coletorMode: true });
  const [contados, setContados] = useState(0);
  const { isOnline, cacheData, getCachedData } = useOffline();

  const numero = sessionStorage.getItem("coletor_inventario_numero") || "";

  useEffect(() => {
    try {
      const raw = sessionStorage.getItem(HISTORICO_KEY);
      const arr = raw ? JSON.parse(raw) : [];
      setContados(Array.isArray(arr) ? arr.length : 0);
    } catch {
      setContados(0);
    }
  }, []);

  const handleScan = async (code: string) => {
    setLastScanned(code);
    setLoading(true);
    const cacheKey = `inventario_livre_endereco_${code}`;
    try {
      let found: any = null;

      if (!isOnline) {
        found = await getCachedData<any>(cacheKey);
      } else {
        const { data: enderecos, error } = await (supabase as any)
          .from("endereco")
          .select("id, descricao, codigo_endereco, armazem_id")
          .or(`descricao.eq.${code},codigo_endereco.eq.${code}`)
          .limit(1);
        if (error) throw error;
        found = enderecos?.[0] || null;
        if (found) await cacheData(cacheKey, found, 240).catch(() => {});
      }

      if (!found) {
        result.showWarning(
          isOnline ? "Endereço não encontrado." : "Endereço não encontrado em cache. Conecte-se para validar.",
          { onClose: () => setLastScanned("") },
        );
        setLoading(false);
        return;
      }

      sessionStorage.setItem("coletor_inventario_livre_endereco_id", String(found.id));
      sessionStorage.setItem("coletor_inventario_livre_endereco_codigo", String(found.codigo_endereco ?? ""));
      sessionStorage.setItem("coletor_inventario_livre_endereco_descricao", String(found.descricao ?? ""));
      // LMS (Fase 2): bipe do endereço = início da contagem livre (a tarefa nasce na confirmação)
      void iniciarContexto("CONTAGEM_LIVRE", String(found.id));

      // Track distinct addresses visited in session
      try {
        const raw = sessionStorage.getItem(HISTORICO_KEY);
        const arr: string[] = raw ? JSON.parse(raw) : [];
        if (!arr.includes(String(found.id))) {
          arr.push(String(found.id));
          sessionStorage.setItem(HISTORICO_KEY, JSON.stringify(arr));
        }
      } catch { /* ignore */ }

      toast.success("Endereço confirmado.");
      onNavigate("/coletor/inventario/livre/produto");
    } catch (err: unknown) {
      result.showError(err, { context: "inventario-livre-endereco", onClose: () => setLastScanned("") });
    } finally {
      setLoading(false);
    }
  };

  return (
    <ColetorLayout
      title={`Inventário nº ${numero}`}
      onNavigate={onNavigate}
      showBack
      backPath="/coletor/inventario"
    >
      {/* Tela de execução: sem botão de saída. A seta volta para a lista de inventários,
          onde fica "Sair da etapa" (mesmo padrão da separação e da conferência). */}
      <div className="flex flex-1 flex-col gap-3">
        <div className="rounded-2xl border border-[hsl(222,35%,22%)] bg-[hsl(222,40%,12%)] p-4">
          <div className="flex items-center gap-2">
            <MapPin className="h-5 w-5 text-[hsl(217,91%,60%)]" aria-hidden />
            <span className="text-base font-semibold text-white">Contagem sem endereço</span>
          </div>
          <p className="mt-1 text-sm text-[hsl(213,31%,70%)]">Leia qualquer endereço do armazém e depois os produtos dele.</p>
        </div>

        <ScanField
          label="Ler endereço"
          lastScanned={lastScanned}
          onScan={handleScan}
          placeholder="Código de barras do endereço"
        />
        {loading && <p className="text-sm text-[hsl(213,31%,70%)]">Validando o endereço…</p>}

        <div className="flex items-center justify-between rounded-2xl border border-[hsl(222,35%,22%)] bg-[hsl(222,40%,12%)] p-4">
          <span className="text-sm text-[hsl(213,31%,70%)]">Endereços contados nesta sessão</span>
          <span className="font-mono text-xl font-semibold tabular-nums text-white">{contados}</span>
        </div>
      </div>

      <ResultDialog {...result.dialogProps} />
    </ColetorLayout>
  );
}
