/**
 * Consulta de HU no coletor (Plano HU — H8; revisada em 16/12/2026). Tudo vem de rpc_coletor_hu_consulta
 * (huService.consultaColetor): onde a HU está ou como foi encerrada, o conteúdo agrupado com caixas, o histórico e
 * se o local pode ser verificado. A cópia fica no aparelho para consultar sem sinal. "Verificar local" lê o endereço
 * (código da etiqueta ou descrição) e registra o evento VERIFICADA por rpc_coletor_hu_verificar_local_lido — precisa
 * de conexão; o banco recusa HU encerrada. A tela não lê tabela nem decide regra.
 */
import { useCallback, useState } from "react";
import { ColetorLayout } from "@/components/coletor/ColetorLayout";
import { ScanField } from "@/components/coletor/ScanField";
import { ActionButton } from "@/components/coletor/ActionButton";
import { QtdEmCaixa } from "@/components/coletor/QtdEmCaixa";
import { StatusPill } from "@/components/ds";
import { Skeleton } from "@/components/ui/skeleton";
import { ResultDialog } from "@/components/feedback/ResultDialog";
import { useResultDialog } from "@/hooks/useResultDialog";
import { useFeedback } from "@/hooks/useFeedback";
import { formatDateTime, formatDate } from "@/utils/dateTime";
import { useOfflineCache } from "@/hooks/useOfflineCache";
import { useOffline } from "@/contexts/OfflineContext";
import { huService, HuRpcError, normalizarCodigoHU, type ConsultaHUColetor } from "@/lib/huService";
import { ENCERRAMENTO_HU, STATUS_HU, motivoDivergencia, textoEventoHU } from "@/lib/huExibicao";

interface Props { onNavigate: (path: string) => void; }

const CARTAO = "rounded-lg border border-border bg-card p-4";

export function ConsultaHUPage({ onNavigate }: Props) {
  const [scanned, setScanned] = useState("");
  const [verificando, setVerificando] = useState(false);
  const [mostrarVerificar, setMostrarVerificar] = useState(false);
  const [ultimoEndereco, setUltimoEndereco] = useState("");
  const { isOnline } = useOffline();
  const result = useResultDialog({ coletorMode: true });
  const feedback = useFeedback();

  const fetchConsulta = useCallback(
    async () => ({ ...(await huService.consultaColetor(scanned)), consultado_em: new Date().toISOString() }),
    [scanned],
  );
  const { data, loading, isFromCache, error, refetch } = useOfflineCache<ConsultaHUColetor>(
    `consulta_hu_v3_${scanned}`, fetchConsulta, 60, !!scanned,
  );

  const handleScan = (code: string) => {
    setMostrarVerificar(false);
    setScanned(normalizarCodigoHU(code));
  };

  const verificar = async (code: string) => {
    if (!data?.hu) return;
    setUltimoEndereco(code);
    setVerificando(true);
    try {
      const r = await huService.verificarLocalLido(data.hu.id, code);
      if (r.confere) { feedback.success(); result.showSuccess(r.mensagem || "A HU confere no endereço."); }
      else { feedback.error(); result.showWarning(r.mensagem || "Divergência registrada."); }
      setMostrarVerificar(false);
      void refetch();
    } catch (err) {
      feedback.error();
      if (err instanceof HuRpcError) result.showWarning(err.message);
      else result.showError(err, { context: "hu-verificar-local" });
    } finally { setVerificando(false); }
  };

  const semConexaoESemCache = !!scanned && !loading && !data && !isOnline;
  const naoEncontrada = !!error && /não encontrada/i.test(String(error));

  return (
    <ColetorLayout title="Consulta de HU" onNavigate={onNavigate} showBack backPath="/coletor/consulta">
      <ResultDialog {...result.dialogProps} />
      <ScanField label="Leia a etiqueta da HU" onScan={handleScan} lastScanned={scanned} />

      {loading && (
        <div className="flex flex-col gap-3 pb-4" aria-busy="true" aria-label="Carregando a HU">
          <Skeleton className="h-36 w-full rounded-lg" />
          <Skeleton className="h-24 w-full rounded-lg" />
          <Skeleton className="h-32 w-full rounded-lg" />
        </div>
      )}

      {!loading && semConexaoESemCache && (
        <p role="status" className={`${CARTAO} text-body text-muted-foreground`}>
          Sem conexão, e esta HU não está guardada no aparelho. Consulte de novo quando o sinal voltar.
        </p>
      )}
      {!loading && !data && error && !semConexaoESemCache && (
        <div role="alert" className="rounded-lg border border-warning/40 bg-warning/10 p-4">
          <p className="text-heading-sm text-foreground">{naoEncontrada ? "HU não encontrada" : "Não foi possível consultar a HU"}</p>
          <p className="mt-1 text-body text-muted-foreground">
            {naoEncontrada
              ? <>Confira o código da etiqueta: <span className="font-mono text-foreground">{scanned}</span></>
              : "Verifique a conexão e leia a etiqueta de novo."}
          </p>
        </div>
      )}

      {!loading && data?.hu && (
        <ConteudoConsulta
          d={data}
          isFromCache={isFromCache}
          isOnline={isOnline}
          mostrarVerificar={mostrarVerificar}
          verificando={verificando}
          ultimoEndereco={ultimoEndereco}
          onAbrirVerificar={() => setMostrarVerificar(true)}
          onCancelarVerificar={() => setMostrarVerificar(false)}
          onVerificar={verificar}
        />
      )}
    </ColetorLayout>
  );
}

interface ConteudoProps {
  d: ConsultaHUColetor;
  isFromCache: boolean;
  isOnline: boolean;
  mostrarVerificar: boolean;
  verificando: boolean;
  ultimoEndereco: string;
  onAbrirVerificar: () => void;
  onCancelarVerificar: () => void;
  onVerificar: (code: string) => void;
}

function ConteudoConsulta({ d, isFromCache, isOnline, mostrarVerificar, verificando, ultimoEndereco,
                            onAbrirVerificar, onCancelarVerificar, onVerificar }: ConteudoProps) {
  const { hu, situacao: s, conteudo, eventos, acoes } = d;
  const status = STATUS_HU[hu.status] ?? { label: hu.status, tom: "neutral" as const };
  const enc = s.tipo ? ENCERRAMENTO_HU[s.tipo] : null;
  const divergencia = s.encerrada ? null : motivoDivergencia(hu);
  const linhas = conteudo.linhas;
  const skus = new Set(linhas.map((l) => l.sku)).size;
  const semSinal = !isOnline || isFromCache;
  const detalheHU = [[hu.tipo_hu, hu.tamanho].filter(Boolean).join(" "),
    hu.numero_movimento ? `Recebimento ${hu.numero_movimento}` : null, hu.nfs ? `NF ${hu.nfs}` : null].filter(Boolean).join(" · ");

  return (
    <div className="flex flex-col gap-3 pb-4">
      {isFromCache && (
        <p role="status" className="rounded-lg border border-warning/40 bg-warning/10 p-3 text-body text-foreground">
          Sem conexão. Dados guardados no aparelho{d.consultado_em ? ` em ${formatDateTime(d.consultado_em)}` : ""}.
        </p>
      )}

      {/* Situação: onde a HU está ou como saiu do ciclo */}
      <section className={CARTAO} aria-label="Situação da HU">
        <div className="flex items-start justify-between gap-2">
          <h2 className="break-all font-mono text-heading-sm text-foreground">{hu.codigo_hu}</h2>
          <StatusPill tone={status.tom} className="shrink-0">{enc ? enc.selo : status.label}</StatusPill>
        </div>

        {s.encerrada ? (
          <div className="mt-3">
            <p className="text-body text-foreground">
              {enc?.frase ?? status.label}
              {s.local_encerramento && <> {s.tipo === "ESVAZIADA_NO_PICKING" ? "" : "em "}<span className="font-mono">{s.local_encerramento}</span></>}
            </p>
            {s.encerrada_em && (
              <p className="text-body text-muted-foreground">{formatDateTime(s.encerrada_em)}{s.encerrada_por ? ` · ${s.encerrada_por}` : ""}</p>
            )}
            {s.motivo && <p className="mt-1 text-body text-muted-foreground">Motivo: {s.motivo}</p>}
            {s.ultimo_endereco && (
              <p className="mt-2 text-body text-muted-foreground">
                Último endereço da HU: <span className="font-mono text-foreground">{s.ultimo_endereco}</span>
              </p>
            )}
          </div>
        ) : s.endereco_atual ? (
          <div className="mt-3">
            <p className="text-body text-muted-foreground">Está em</p>
            <p className="break-all font-mono text-heading text-foreground">{s.endereco_atual}</p>
            {s.desde && <p className="text-body text-muted-foreground">Desde {formatDateTime(s.desde)}</p>}
          </div>
        ) : (
          <p className="mt-3 text-body text-foreground">
            {hu.status === "ABERTA" ? "Recebendo itens, ainda não armazenada." : "Aguardando armazenagem."}
          </p>
        )}

        {detalheHU && <p className="mt-2 text-body text-muted-foreground">{detalheHU}</p>}
      </section>

      {divergencia && (
        <p role="alert" className="rounded-lg border border-danger/40 bg-danger/10 p-3 text-body text-foreground">
          {divergencia}. Avise o supervisor.
        </p>
      )}

      {/* Conteúdo agrupado, com caixas */}
      <section className={CARTAO} aria-label="Conteúdo da HU">
        <h3 className="text-heading-sm text-foreground">
          {s.encerrada ? "Conteúdo ao encerrar" : "Conteúdo"}
          {linhas.length > 0 && <span className="font-normal text-muted-foreground"> · {skus} SKU{skus === 1 ? "" : "s"}</span>}
        </h3>
        {linhas.length === 0 ? (
          <p className="mt-2 text-body text-muted-foreground">A HU está vazia.</p>
        ) : (
          <ul className="mt-2 divide-y divide-border">
            {linhas.map((l, n) => (
              <li key={`${l.sku}-${l.lote ?? ""}-${l.validade ?? ""}-${n}`} className="flex items-start justify-between gap-3 py-2">
                <div className="min-w-0">
                  <p className="line-clamp-2 text-body text-foreground">{l.descricao}</p>
                  <p className="text-body text-muted-foreground">
                    <span className="font-mono">SKU {l.sku}</span>
                    {l.lote ? <> · Lote <span className="font-mono">{l.lote}</span></> : null}
                    {l.validade ? ` · Validade ${formatDate(l.validade)}` : null}
                  </p>
                </div>
                <div className="shrink-0"><QtdEmCaixa qtd={Number(l.quantidade)} fatorCaixa={l.fator_caixa} size="sm" /></div>
              </li>
            ))}
          </ul>
        )}
      </section>

      {d.ultima_verificacao && !s.encerrada && (
        <p className="text-body text-muted-foreground">
          Última verificação:{" "}
          <span className={d.ultima_verificacao.confere ? "text-foreground" : "text-warning"}>
            {d.ultima_verificacao.confere ? "conferiu" : "não conferiu"}
          </span>
          {d.ultima_verificacao.endereco ? <> em <span className="font-mono text-foreground">{d.ultima_verificacao.endereco}</span></> : null}
          {` · ${formatDateTime(d.ultima_verificacao.created_at)}`}
          {d.ultima_verificacao.usuario ? ` · ${d.ultima_verificacao.usuario}` : ""}
        </p>
      )}

      {/* Histórico */}
      {eventos.length > 0 && (
        <section className={CARTAO} aria-label="Histórico da HU">
          <h3 className="text-heading-sm text-foreground">Histórico</h3>
          <ol className="mt-2 flex flex-col gap-2">
            {eventos.map((e, n) => (
              <li key={`${e.em}-${n}`} className="text-body">
                <p className="text-foreground">{textoEventoHU(e)}</p>
                <p className="text-muted-foreground">{formatDateTime(e.em)}{e.usuario ? ` · ${e.usuario}` : ""}</p>
              </li>
            ))}
          </ol>
        </section>
      )}

      {/* Verificar local: só para HU em uso; o banco decide (acoes) */}
      {acoes.verificar_local && (
        !mostrarVerificar ? (
          <div className="flex flex-col gap-2">
            <ActionButton onClick={onAbrirVerificar} disabled={semSinal}>Verificar local</ActionButton>
            {semSinal && <p className="text-body text-muted-foreground">Verificar o local precisa de conexão.</p>}
          </div>
        ) : (
          <div className="flex flex-col gap-2">
            <ScanField label="Leia o endereço onde a HU está" onScan={onVerificar} lastScanned={ultimoEndereco} disabled={verificando} />
            <ActionButton variant="secondary" onClick={onCancelarVerificar} disabled={verificando}>Cancelar</ActionButton>
          </div>
        )
      )}
    </div>
  );
}
