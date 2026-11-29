import { useCallback, useEffect, useState } from "react";
import { ColetorLayout } from "@/components/coletor/ColetorLayout";
import { ScanField } from "@/components/coletor/ScanField";
import { ActionButton } from "@/components/coletor/ActionButton";
import { StickyFooter } from "@/components/coletor/StickyFooter";
import { StatusOverlay, type OverlayType } from "@/components/coletor/StatusOverlay";
import { ConfirmacaoSheet } from "@/components/coletor/ConfirmacaoSheet";
import { RefreshListButton } from "@/components/coletor/RefreshListButton";
import { StatusPill } from "@/components/ds";
import { Skeleton } from "@/components/ui/skeleton";
import { ResultDialog } from "@/components/feedback/ResultDialog";
import { useResultDialog } from "@/hooks/useResultDialog";
import { useFeedback } from "@/hooks/useFeedback";
import { useOffline } from "@/contexts/OfflineContext";
import { novaChaveOperacao } from "@/lib/inventarioOperacao";
import {
  MODALIDADE_DICA, MODALIDADE_ROTULO, chaveCacheSituacao, guardarRodada, inventarioEnderecoService,
  lerRodada, resolverCodigoEndereco, rotuloEndereco, rotuloRodada,
  type RodadaAberta, type SituacaoInventario,
} from "@/modules/inventario/inventarioEndereco.service";

interface Props { onNavigate: (path: string) => void; }

const ROTA_CONTAGEM = "/coletor/inventario/enderecos/contagem";

/**
 * Inventário geral por endereço · escolha do endereço.
 * O operador lê a etiqueta do endereço; o banco decide se ele abre (1ª contagem ou
 * recontagem), se já está fechado ou se está com outro operador.
 */
export function InventarioEnderecosPage({ onNavigate }: Props) {
  const inventarioId = sessionStorage.getItem("coletor_inventario_id") || "";
  const numero = sessionStorage.getItem("coletor_inventario_numero") || "";
  const { isOnline, cacheData, getCachedData } = useOffline();
  const result = useResultDialog({ coletorMode: true });
  const feedback = useFeedback();

  const [sit, setSit] = useState<SituacaoInventario | null>(null);
  const [minha, setMinha] = useState<RodadaAberta | null>(lerRodada());
  const [carregando, setCarregando] = useState(true);
  const [doCache, setDoCache] = useState(false);
  const [abrindo, setAbrindo] = useState(false);
  const [lido, setLido] = useState("");
  const [overlay, setOverlay] = useState<OverlayType>(null);
  const [overlayMsg, setOverlayMsg] = useState("");
  const [confirmarEncerrar, setConfirmarEncerrar] = useState(false);
  const [encerrando, setEncerrando] = useState(false);

  const carregar = useCallback(async () => {
    if (!inventarioId) { onNavigate("/coletor/inventario"); return; }
    setCarregando(true);
    try {
      if (!isOnline) {
        const cache = await getCachedData<SituacaoInventario>(chaveCacheSituacao(inventarioId));
        setSit(cache);
        setDoCache(true);
        setMinha(lerRodada() ?? cache?.minha_rodada ?? null);
        return;
      }
      const r = await inventarioEnderecoService.situacao(inventarioId);
      if (!r.sucesso || !r.dados) {
        result.showWarning(r.mensagem || "Não foi possível carregar o inventário.", { onClose: () => onNavigate("/coletor/inventario") });
        return;
      }
      if (r.dados.modo === "LIVRE") { onNavigate("/coletor/inventario/livre/endereco"); return; }
      setSit(r.dados);
      setDoCache(false);
      setMinha(r.dados.minha_rodada);
      guardarRodada(r.dados.minha_rodada);
      await cacheData(chaveCacheSituacao(inventarioId), r.dados, 720).catch(() => {});
    } catch (e) {
      result.showError(e, { context: "inventario-enderecos" });
    } finally {
      setCarregando(false);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [inventarioId, isOnline]);

  useEffect(() => { void carregar(); }, [carregar]);

  const avisar = (mensagem: string) => {
    feedback.error();
    setOverlayMsg("Atenção");
    setOverlay("warning");
    result.showWarning(mensagem, { onClose: () => setLido("") });
  };

  const handleScan = async (codigo: string) => {
    setLido(codigo);
    if (!isOnline) {
      avisar("Sem sinal. Abrir um endereço precisa de conexão. Procure um ponto com sinal e leia de novo.");
      return;
    }
    setAbrindo(true);
    try {
      const cod = await resolverCodigoEndereco(codigo);
      if (cod == null) { avisar("Endereço não encontrado. Confira a etiqueta e leia de novo."); return; }
      const r = await inventarioEnderecoService.abrir(inventarioId, cod, novaChaveOperacao());
      if (!r.sucesso || !r.dados) { avisar(r.mensagem || "Não foi possível abrir o endereço."); return; }
      guardarRodada(r.dados);
      setMinha(r.dados);
      feedback.success();
      setOverlayMsg(r.dados.rodada > 1 ? "Recontagem" : "Endereço aberto");
      setOverlay("success");
      setTimeout(() => onNavigate(ROTA_CONTAGEM), 600);
    } catch (e) {
      feedback.error();
      result.showError(e, { context: "inventario-endereco-abrir", onClose: () => setLido("") });
    } finally {
      setAbrindo(false);
    }
  };

  const encerrar = async () => {
    setEncerrando(true);
    try {
      const r = await inventarioEnderecoService.encerrarContagem(inventarioId);
      setConfirmarEncerrar(false);
      if (!r.sucesso) { avisar(r.mensagem || "Não foi possível encerrar a contagem."); return; }
      feedback.success();
      result.showSuccess(r.mensagem || "Contagem encerrada.", { onClose: () => onNavigate("/coletor/inventario") });
    } catch (e) {
      feedback.error();
      result.showError(e, { context: "inventario-encerrar-contagem" });
    } finally {
      setEncerrando(false);
    }
  };

  const modalidade = sit?.inventario.modalidade_apuracao ?? null;
  const totais = sit?.totais;
  const recontagens = sit?.recontagens ?? [];

  return (
    <ColetorLayout title={`Inventário nº ${numero}`} onNavigate={onNavigate} showBack backPath="/coletor/inventario">
      <div className="flex flex-1 flex-col gap-3">
        <div className="flex items-start justify-between gap-3 rounded-lg border border-border bg-card p-4">
          <div className="min-w-0">
            <p className="text-heading-sm text-foreground">{modalidade ? MODALIDADE_ROTULO[modalidade] : "Contagem por endereço"}</p>
            <p className="mt-1 text-body text-muted-foreground">
              {modalidade ? MODALIDADE_DICA[modalidade] : "Abra um endereço, leia os produtos e feche o endereço."}
            </p>
            {doCache && <p className="mt-1 text-body text-warning">Sem sinal: mostrando o último retrato salvo.</p>}
          </div>
          <RefreshListButton onRefresh={carregar} />
        </div>

        {minha ? (
          <div className="rounded-lg border border-primary/40 bg-card p-4">
            <p className="text-body text-muted-foreground">Endereço aberto com você</p>
            <p className="mt-1 break-all font-mono text-heading text-foreground">{rotuloEndereco(minha.endereco)}</p>
            <StatusPill tone={minha.rodada > 1 ? "warning" : "info"} className="mt-2 h-7 text-body">{rotuloRodada(minha.rodada)}</StatusPill>
            <p className="mt-2 text-body text-muted-foreground">Feche este endereço antes de abrir outro.</p>
          </div>
        ) : (
          <>
            <ScanField label="Ler endereço" lastScanned={lido} onScan={handleScan} disabled={abrindo || carregando}
              placeholder="Etiqueta do endereço" />
            {abrindo && <p className="text-body text-muted-foreground">Abrindo o endereço…</p>}
          </>
        )}

        {carregando && !sit ? (
          <div className="grid grid-cols-2 gap-2">
            {[0, 1, 2, 3].map((i) => <Skeleton key={i} className="h-[72px] rounded-lg" />)}
          </div>
        ) : totais ? (
          <div className="grid grid-cols-2 gap-2">
            <Total rotulo="Concluídos" valor={totais.concluidos} />
            <Total rotulo="Esperando recontagem" valor={totais.aguardando_recontagem} />
            <Total rotulo="Com o supervisor" valor={totais.em_apuracao} />
            <Total rotulo="Abertos agora" valor={totais.abertos} />
          </div>
        ) : null}

        {recontagens.length > 0 && (
          <section className="flex flex-col gap-2" aria-label="Endereços esperando recontagem">
            <h2 className="text-heading-sm text-foreground">Esperando recontagem</h2>
            {recontagens.map((e) => (
              <div key={e.endereco_id} className="rounded-lg border border-border bg-card p-3">
                <div className="flex items-center justify-between gap-2">
                  <span className="min-w-0 break-all font-mono text-heading-sm text-foreground">{e.descricao || e.codigo}</span>
                  <span className="shrink-0 text-body text-muted-foreground">{e.proxima_rodada}ª contagem</span>
                </div>
                {!e.posso_recontar && <p className="mt-1 text-body text-muted-foreground">Você já contou: outro operador reconta.</p>}
              </div>
            ))}
          </section>
        )}

        {(minha || (sit?.pode_encerrar && isOnline)) && (
          <StickyFooter>
            <div className="flex flex-col gap-2">
              {sit?.pode_encerrar && isOnline && !minha && (
                <ActionButton variant="secondary" onClick={() => setConfirmarEncerrar(true)}>Encerrar contagem do inventário</ActionButton>
              )}
              {minha && <ActionButton onClick={() => onNavigate(ROTA_CONTAGEM)}>Continuar contagem</ActionButton>}
            </div>
          </StickyFooter>
        )}
      </div>

      <ConfirmacaoSheet
        open={confirmarEncerrar}
        titulo={`Encerrar a contagem do inventário nº ${numero}?`}
        confirmar="Encerrar contagem"
        voltar="Continuar contando"
        carregando={encerrando}
        onConfirmar={encerrar}
        onFechar={() => setConfirmarEncerrar(false)}
      >
        <p>Ninguém mais abre endereço neste inventário. Ele vai para Em apuração e o supervisor confere as diferenças.</p>
        {totais && totais.aguardando_recontagem > 0 && (
          <p className="text-warning">{totais.aguardando_recontagem} endereço(s) esperando recontagem ficam para o supervisor decidir.</p>
        )}
      </ConfirmacaoSheet>

      <StatusOverlay type={overlay} message={overlayMsg} onDone={() => setOverlay(null)} />
      <ResultDialog {...result.dialogProps} />
    </ColetorLayout>
  );
}

function Total({ rotulo, valor }: { rotulo: string; valor: number }) {
  return (
    <div className="rounded-lg border border-border bg-card p-3">
      <p className="text-body text-muted-foreground">{rotulo}</p>
      <p className="mt-1 font-mono text-heading tabular-nums text-foreground">{valor.toLocaleString("pt-BR")}</p>
    </div>
  );
}
