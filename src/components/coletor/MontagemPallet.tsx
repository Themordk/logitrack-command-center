/**
 * Padrão do pallet do produto na conferência com HU (plano aprovado em 11/12/2026).
 * Só exibe o que rpc_coletor_hu_montagem devolveu (via modules/recebimento/montagemHU): caixas por camada,
 * camadas, unidades por caixa, o que já está na HU e quanto ainda cabe. Texto mínimo de 14 px (coletor).
 */
import { ActionButton } from "./ActionButton";
import { StatusPill } from "@/components/ds";
import {
  caixasNoDesenho,
  camadaAtual,
  formatarNum as n,
  percentual,
  textoCamadasNaHU,
  type AvaliacaoPallet,
  type MontagemHU,
} from "@/modules/recebimento/montagemHU";

/** Desenho só até um tamanho que ainda se lê no coletor. */
const DESENHO_MAX_CAIXAS = 160;

function DesenhoCamadas({ m }: { m: MontagemHU }) {
  const lastro = m.produto.lastro ?? 0;
  const camadas = m.produto.camada ?? 0;
  if (!lastro || !camadas || lastro * camadas > DESENHO_MAX_CAIXAS) return null;
  const preenchidas = caixasNoDesenho(m);
  const linhas = Array.from({ length: camadas }, (_, i) => camadas - 1 - i); // de cima para baixo
  return (
    <div
      className="flex w-28 shrink-0 flex-col gap-0.5"
      role="img"
      aria-label={`${n(Math.min(preenchidas, lastro * camadas))} de ${n(lastro * camadas)} caixas na HU`}
    >
      {linhas.map((linha) => (
        <div key={linha} className="grid gap-0.5" style={{ gridTemplateColumns: `repeat(${lastro}, minmax(0, 1fr))` }}>
          {Array.from({ length: lastro }, (_, c) => {
            const cheia = linha * lastro + c < preenchidas;
            return (
              <span
                key={c}
                className={`h-2 rounded-sm border ${cheia ? "border-primary bg-primary/60" : "border-border bg-transparent"}`}
              />
            );
          })}
        </div>
      ))}
    </div>
  );
}

interface BlocoProps {
  montagem: MontagemHU | null;
  carregando?: boolean;
  /** Abre a consulta do produto (para cadastrar o padrão). */
  onVerProduto?: () => void;
}

/** "Como montar este pallet": só com HU em uso (decisão 7). */
export function BlocoMontagemPallet({ montagem: m, carregando, onVerProduto }: BlocoProps) {
  if (carregando && !m) {
    return <div className="h-24 w-full rounded-lg border border-border bg-card" aria-busy="true" aria-label="Carregando o padrão do pallet" />;
  }
  if (!m || !m.hu) return null;
  const p = m.produto;
  if (!p.tem_padrao) {
    return (
      <section aria-label="Padrão do pallet" className="flex items-center justify-between gap-3 rounded-lg border border-border bg-card px-4 py-3">
        <p className="text-body text-muted-foreground">Padrão de pallet não cadastrado para este produto.</p>
        {onVerProduto && (
          <button type="button" onClick={onVerProduto} className="min-h-[48px] shrink-0 px-2 text-body font-medium text-primary">
            Ver produto
          </button>
        )}
      </section>
    );
  }
  const camada = camadaAtual(m);
  const naHU = m.na_hu;
  const mista = m.ocupacao?.mista;
  return (
    <section aria-label="Como montar este pallet" className="flex flex-col gap-3 rounded-lg border-2 border-primary/60 bg-card p-4">
      <h2 className="text-heading-sm text-foreground">Como montar este pallet</h2>
      <dl className="grid grid-cols-3 gap-2 text-center tabular-nums">
        <div className="flex flex-col-reverse">
          <dt className="text-body text-muted-foreground">por camada</dt>
          <dd className="text-heading text-foreground">{n(p.lastro ?? 0)} cx</dd>
        </div>
        <div className="flex flex-col-reverse">
          <dt className="text-body text-muted-foreground">camadas</dt>
          <dd className="text-heading text-foreground">{n(p.camada ?? 0)}</dd>
        </div>
        <div className="flex flex-col-reverse">
          <dt className="text-body text-muted-foreground">por caixa</dt>
          <dd className="text-heading text-foreground">{n(p.un_por_caixa)} un.</dd>
        </div>
      </dl>
      <div className="flex gap-4">
        {!mista && <DesenhoCamadas m={m} />}
        <dl className="flex min-w-0 flex-1 flex-col gap-2 tabular-nums">
          <div>
            <dt className="text-body text-muted-foreground">Pallet completo</dt>
            <dd className="text-body font-semibold text-foreground">{n(p.cx_por_pallet ?? 0)} cx · {n(p.un_por_pallet ?? 0)} un.</dd>
          </div>
          <div>
            <dt className="text-body text-muted-foreground">{mista ? "Deste produto na HU" : "Nesta HU"}</dt>
            <dd className="text-body font-semibold text-foreground">
              {n(naHU?.caixas ?? 0)} cx · {n(naHU?.unidades ?? 0)} un.
            </dd>
            {textoCamadasNaHU(m) && <dd className="text-body text-muted-foreground">{textoCamadasNaHU(m)}</dd>}
          </div>
          {!mista && naHU?.ainda_cabe_un != null && (
            <div>
              <dt className="text-body text-muted-foreground">Ainda cabe</dt>
              <dd className="text-body font-semibold text-foreground">
                {n(Math.floor(naHU.ainda_cabe_un / p.un_por_caixa))} cx · {n(naHU.ainda_cabe_un)} un.
              </dd>
            </div>
          )}
        </dl>
      </div>
      {!mista && camada != null && <p className="text-body text-muted-foreground">Montando a camada {n(camada)} de {n(p.camada ?? 0)}</p>}
      {mista && m.ocupacao && (
        <p className="text-body text-foreground tabular-nums">
          Pallet com {n(m.hu.produtos)} produtos · ocupado {percentual(m.ocupacao.fracao)}
          {m.ocupacao.produtos_sem_padrao > 0 && <span className="text-muted-foreground"> ({n(m.ocupacao.produtos_sem_padrao)} sem padrão fora da conta)</span>}
        </p>
      )}
      {m.peso?.pallet_kg != null && (
        <p className="text-body text-muted-foreground tabular-nums">
          Peso estimado: {n(m.peso.estimado_kg ?? 0)} de {n(m.peso.pallet_kg)} kg
        </p>
      )}
    </section>
  );
}

interface AvisoProps {
  open: boolean;
  montagem: MontagemHU | null;
  avaliacao: AvaliacaoPallet | null;
  qtdUn: number;
  onCorrigir: () => void;
  onConfirmar: () => void;
}

/** Aviso antes de gravar quando a HU passa do pallet (decisão 1: só avisa). Fechar = corrigir. */
export function AvisoPalletSheet({ open, montagem: m, avaliacao: a, qtdUn, onCorrigir, onConfirmar }: AvisoProps) {
  if (!open || !m || !a) return null;
  const p = m.produto;
  const mista = m.ocupacao?.mista;
  const caixasDepois = Math.floor(a.naHuDepoisUn / p.un_por_caixa);
  return (
    <div className="fixed inset-0 z-50 flex flex-col justify-end" role="dialog" aria-modal="true" aria-label="A HU vai passar do pallet do produto">
      <div className="absolute inset-0 bg-background/80" onClick={onCorrigir} />
      <div className="relative flex max-h-[90vh] w-full flex-col gap-4 overflow-y-auto rounded-t-lg border-t-2 border-warning bg-card p-4 shadow-overlay">
        <span className="self-start"><StatusPill tone="warning">Passa do pallet</StatusPill></span>
        <h2 className="text-heading-sm text-foreground">A HU vai passar do pallet do produto</h2>
        <div className="flex flex-col gap-2 text-body text-foreground tabular-nums">
          {mista ? (
            <p>Com {n(qtdUn)} un., o pallet fica {percentual(a.depois)} ocupado, somando os produtos da HU.</p>
          ) : (
            <p>Com {n(qtdUn)} un., a HU fica com {n(caixasDepois)} cx ({n(a.naHuDepoisUn)} un.).</p>
          )}
          <p>O pallet do produto é {n(p.cx_por_pallet ?? 0)} cx ({n(p.un_por_pallet ?? 0)} un.).</p>
          <p className="font-semibold">Passa {n(a.excessoCx)} cx ({n(a.excessoUn)} un.).</p>
          <p className="text-muted-foreground">Se confirmar, a passagem fica no histórico da HU.</p>
        </div>
        <div className="flex flex-col gap-2">
          <ActionButton variant="primary" onClick={onCorrigir}>Corrigir quantidade</ActionButton>
          <ActionButton variant="secondary" onClick={onConfirmar}>Confirmar mesmo assim</ActionButton>
        </div>
      </div>
    </div>
  );
}
