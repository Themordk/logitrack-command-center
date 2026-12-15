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
  MODALIDADE_DICA, MODALIDADE_ROTULO, chaveCacheAContar, chaveCacheSituacao, escopoLimitaEndereco, guardarEscopo, guardarRodada, guardarTipoInventario,
  inventarioEnderecoService, lerRodada, proximoEndereco, resolverCodigoEndereco, rotuloEndereco, rotuloRodada, textoEscopo,
  type EnderecoAContar, type EnderecosAContar, type RodadaAberta, type SituacaoInventario,
} from "@/modules/inventario/inventarioEndereco.service";
import { SITUACAO_ENDERECO } from "@/modules/inventario/inventarioApuracao.service";

interface Props { onNavigate: (path: string) => void; }

const ROTA_CONTAGEM = "/coletor/inventario/enderecos/contagem";

/** Quantos endereços pendentes a lista mostra (o resto fica no resumo). */
const LIMITE_LISTA = 30;

/**
 * Inventário por endereço · escolha do endereço (geral, produto, grupo e subgrupo).
 * O operador lê a etiqueta do endereço; o banco decide se ele abre (1ª contagem ou
 * recontagem), se já está fechado ou se está com outro operador. Com escopo (produto,
 * grupo, subgrupo), a tela mostra a lista de endereços a contar; endereço fora dela
 * abre com aviso (sobra fora do lugar).
 */
export function InventarioEnderecosPage({ onNavigate }: Props) {
  const inventarioId = sessionStorage.getItem("coletor_inventario_id") || "";
  const numero = sessionStorage.getItem("coletor_inventario_numero") || "";
  const { isOnline, cacheData, getCachedData } = useOffline();
  const result = useResultDialog({ coletorMode: true });
  const feedback = useFeedback();

  const [sit, setSit] = useState<SituacaoInventario | null>(null);
  const [lista, setLista] = useState<EnderecosAContar | null>(null);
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
        const [cache, cacheLista] = await Promise.all([
          getCachedData<SituacaoInventario>(chaveCacheSituacao(inventarioId)),
          getCachedData<EnderecosAContar>(chaveCacheAContar(inventarioId)).catch(() => null),
        ]);
        setSit(cache);
        setLista(cacheLista);
        setDoCache(true);
        setMinha(lerRodada() ?? cache?.minha_rodada ?? null);
        return;
      }
      const [r, rl] = await Promise.all([
        inventarioEnderecoService.situacao(inventarioId),
        inventarioEnderecoService.aContar(inventarioId).catch(() => null),
      ]);
      if (!r.sucesso || !r.dados) {
        result.showWarning(r.mensagem || "Não foi possível carregar o inventário.", { onClose: () => onNavigate("/coletor/inventario") });
        return;
      }
      if (r.dados.modo === "LIVRE") { onNavigate("/coletor/inventario/livre/endereco"); return; }
      setSit(r.dados);
      setDoCache(false);
      setMinha(r.dados.minha_rodada);
      guardarRodada(r.dados.minha_rodada);
      guardarEscopo(r.dados.inventario.escopo);
      guardarTipoInventario(r.dados.inventario.tipo_inventario);
      await cacheData(chaveCacheSituacao(inventarioId), r.dados, 720).catch(() => {});
      if (rl?.sucesso && rl.dados) {
        setLista(rl.dados);
        await cacheData(chaveCacheAContar(inventarioId), rl.dados, 720).catch(() => {});
      }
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
      if (r.dados.fora_da_lista) {
        // Sobra fora do lugar: abre, mas o operador precisa saber que só valem os produtos do inventário
        feedback.error();
        setOverlayMsg("Fora da lista");
        setOverlay("warning");
        result.showWarning(r.mensagem || "Endereço fora da lista deste inventário. Leia só os produtos do inventário.", {
          onClose: () => onNavigate(ROTA_CONTAGEM),
        });
        return;
      }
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
  const escopoTexto = textoEscopo(sit?.inventario.escopo ?? lista?.escopo);
  const comLista = !!escopoTexto;
  // Zona e endereço: só os endereços do escopo valem; nos escopos de produto, sobra em outro endereço entra
  const soEnderecosDoEscopo = escopoLimitaEndereco(sit?.inventario.escopo ?? lista?.escopo);
  const dicaOutroLugar = soEnderecosDoEscopo ? "" : " Achou o produto em outro lugar? Leia a etiqueta daquele endereço.";
  // Com lista de endereços, as recontagens aparecem nela
  const recontagens = comLista ? [] : sit?.recontagens ?? [];
  const pendentes = (lista?.enderecos ?? []).filter((e) => e.situacao !== "CONCLUIDO");
  const concluidos = (lista?.enderecos ?? []).length - pendentes.length;
  // Roteiro: com lista, a tela mostra primeiro para onde o operador vai; os demais ficam embaixo
  const proximo = comLista ? proximoEndereco(lista?.enderecos) : null;
  const depois = pendentes.filter((e) => e.endereco_id !== proximo?.endereco_id);

  return (
    <ColetorLayout title={`Inventário nº ${numero}`} onNavigate={onNavigate} showBack backPath="/coletor/inventario">
      <div className="flex flex-1 flex-col gap-3">
        {comLista ? (
          // Inventário com escopo: o contexto fica numa linha; o destaque é o endereço para onde ir
          <div className="flex items-start justify-between gap-3">
            <div className="min-w-0">
              <p className="line-clamp-2 text-body text-muted-foreground">{escopoTexto}</p>
              <p className="text-body text-muted-foreground">{modalidade ? MODALIDADE_ROTULO[modalidade] : "Contagem por endereço"}</p>
              {doCache && <p className="mt-1 text-body text-warning">Sem sinal: mostrando o último retrato salvo.</p>}
            </div>
            <RefreshListButton onRefresh={carregar} />
          </div>
        ) : (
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
        )}

        {minha ? (
          <div className="rounded-lg border border-primary/40 bg-card p-4">
            <p className="text-body text-muted-foreground">Endereço aberto com você</p>
            <p className="mt-1 break-all font-mono text-heading text-foreground">{rotuloEndereco(minha.endereco)}</p>
            <StatusPill tone={minha.rodada > 1 ? "warning" : "info"} className="mt-2 h-7 text-body">{rotuloRodada(minha.rodada)}</StatusPill>
            <p className="mt-2 text-body text-muted-foreground">Feche este endereço antes de abrir outro.</p>
          </div>
        ) : comLista ? (
          <>
            {carregando && !lista ? (
              <Skeleton className="h-[120px] rounded-lg" />
            ) : proximo ? (
              <div className="rounded-lg border border-primary/40 bg-card p-4">
                <div className="flex items-center justify-between gap-2">
                  <span className="text-body text-muted-foreground">Vá para o endereço</span>
                  <StatusPill tone={proximo.situacao === "AGUARDANDO_RECONTAGEM" ? "warning" : "info"} className="h-7 text-body">
                    {proximo.situacao === "AGUARDANDO_RECONTAGEM" ? `${proximo.proxima_rodada ?? 2}ª contagem` : "1ª contagem"}
                  </StatusPill>
                </div>
                <p className="mt-2 break-all font-mono text-heading text-foreground">{proximo.descricao || proximo.codigo}</p>
              </div>
            ) : (
              <div className="rounded-lg border border-border bg-card p-4">
                <p className="text-heading-sm text-foreground">Nenhum endereço da lista para você agora</p>
                <p className="mt-1 text-body text-muted-foreground">
                  Os endereços estão contados, em contagem com outro operador ou com o supervisor.{dicaOutroLugar}
                </p>
              </div>
            )}
            <ScanField label="Confirmar endereço" lastScanned={lido} onScan={handleScan} disabled={abrindo || carregando}
              placeholder="Leia a etiqueta do endereço" />
            {abrindo
              ? <p className="text-body text-muted-foreground">Abrindo o endereço…</p>
              : <p className="text-body text-muted-foreground">Está em outro endereço da lista? Leia a etiqueta dele.</p>}
          </>
        ) : (
          <>
            <ScanField label="Ler endereço" lastScanned={lido} onScan={handleScan} disabled={abrindo || carregando}
              placeholder="Etiqueta do endereço" />
            {abrindo && <p className="text-body text-muted-foreground">Abrindo o endereço…</p>}
          </>
        )}

        {comLista ? null : carregando && !sit ? (
          <div className="grid grid-cols-2 gap-2">
            {[0, 1, 2, 3].map((i) => <Skeleton key={i} className="h-[72px] rounded-lg" />)}
          </div>
        ) : totais ? (
          <div className="grid grid-cols-2 gap-2">
            <Total rotulo="Concluídos" valor={totais.concluidos} />
            <Total rotulo="Para recontar" valor={totais.aguardando_recontagem} />
            <Total rotulo="Com diferença" valor={totais.em_apuracao} />
            <Total rotulo="Abertos agora" valor={totais.abertos} />
          </div>
        ) : null}

        {comLista && lista && (
          <section className="flex flex-col gap-2" aria-label="Endereços a contar">
            <div className="flex items-baseline justify-between gap-2">
              <h2 className="text-heading-sm text-foreground">{proximo || minha ? "Depois" : "Endereços a contar"}</h2>
              <span className="text-body text-muted-foreground tabular-nums">
                {(lista.totais?.concluidos ?? concluidos).toLocaleString("pt-BR")} de {(lista.totais?.total ?? lista.enderecos.length).toLocaleString("pt-BR")} concluídos
              </span>
            </div>
            {depois.length === 0 ? (
              <p className="rounded-lg border border-border bg-card p-3 text-body text-muted-foreground">
                {pendentes.length === 0
                  ? `Todos os endereços da lista foram contados.${dicaOutroLugar}`
                  : "Nenhum outro endereço pendente na lista."}
              </p>
            ) : (
              depois.slice(0, LIMITE_LISTA).map((e) => <LinhaEndereco key={e.endereco_id} e={e} />)
            )}
            {depois.length > LIMITE_LISTA && (
              <p className="text-body text-muted-foreground">Mais {(depois.length - LIMITE_LISTA).toLocaleString("pt-BR")} endereço(s) na lista.</p>
            )}
          </section>
        )}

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
        <p>Ninguém mais abre endereço neste inventário. Se houver diferença ou endereço sem contar, ele vai para Em apuração com o supervisor; senão, já é finalizado.</p>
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

function LinhaEndereco({ e }: { e: EnderecoAContar }) {
  const st = e.situacao === "NAO_CONTADO"
    ? { rotulo: "A contar", tom: "neutral" as const }
    : e.situacao === "ABERTO"
      ? { rotulo: e.aberto_por_mim ? "Com você" : "Em contagem", tom: "info" as const }
      : e.situacao === "AGUARDANDO_RECONTAGEM"
        ? { rotulo: `${e.proxima_rodada ?? 2}ª contagem`, tom: "warning" as const }
        : SITUACAO_ENDERECO[e.situacao];
  const detalhe = e.situacao === "ABERTO" && !e.aberto_por_mim && e.operador_aberto ? `Com ${e.operador_aberto}`
    : e.situacao === "AGUARDANDO_RECONTAGEM" && !e.posso_recontar ? "Você já contou: outro operador reconta."
    : e.fora_da_lista ? "Fora da lista: aberto para sobra."
    : null;
  return (
    <div className="rounded-lg border border-border bg-card p-3">
      <div className="flex items-center justify-between gap-2">
        <span className="min-w-0 break-all font-mono text-heading-sm text-foreground">{e.descricao || e.codigo}</span>
        <StatusPill tone={st.tom} className="h-7 shrink-0 text-body">{st.rotulo}</StatusPill>
      </div>
      {detalhe && <p className="mt-1 text-body text-muted-foreground">{detalhe}</p>}
    </div>
  );
}
