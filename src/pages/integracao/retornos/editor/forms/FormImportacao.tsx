// Nós exclusivos dos fluxos "Importar do ERP" (importar.*): Confirmar com o usuário e Gravar no LogiTrack (§6.3).
// O Gravar traz os campos do cadastro da documentação da API (fonte única, também do site para desenvolvedores):
// o usuário só liga cada campo a um dado dos nós anteriores ou informa um valor fixo.
import { useEffect, useMemo, type ReactNode } from "react";
import { AlertTriangle, Trash2 } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Skeleton } from "@/components/ui/skeleton";
import { Tabs, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { formatDate } from "@/utils/dateTime";
import { cn } from "@/lib/utils";
import type { CampoMapeado } from "../../retornos.types";
import { useContratoImportacao } from "../../useRetornos";
import { obterCaminho, renderTemplate } from "../avaliacao";
import { BlocoCodigo, Campo } from "../campos/Campo";
import { CaminhoInput } from "../campos/CaminhoInput";
import { usePainel } from "../campos/painelContext";
import { TemplateInput } from "../campos/TemplateInput";
import {
  faltasMapeamento, faltasNoCorpo, limparVazios, mesclarComContrato, modoGravar, preencherPeloNome, totalObrigatorios,
  type CampoContrato,
} from "../contratoGravar";
import { payloadAnterior } from "../previaRequisicao";
import { geraSaida } from "../saidasAnteriores";
import { usePreviaPayload } from "../usePreviaPayload";
import type { FormNoProps } from "./formTypes";

const ULTIMO = "__ultimo";
const campoCls = "h-9 rounded-md bg-secondary/40";

function Aviso({ children, tom = "warning" }: { children: ReactNode; tom?: "warning" | "danger" }) {
  return (
    <div className={cn("flex items-start gap-2 rounded-md border px-3 py-2 text-caption",
      tom === "danger" ? "border-danger/25 bg-danger/10 text-danger" : "border-warning/25 bg-warning/10 text-warning")} role={tom === "danger" ? "alert" : undefined}>
      <AlertTriangle size={14} className="mt-0.5 shrink-0" aria-hidden /> <div>{children}</div>
    </div>
  );
}

const eventoDoFluxo = (p: FormNoProps): string | null => {
  const g = p.nos.find((n) => n.data.tipo === "gatilho.evento");
  return (g?.data.config.evento as string | undefined) ?? null;
};

const noGravar = (p: FormNoProps) => p.nos.find((n) => n.data.tipo === "acao.gravar_logitrack");

/** Nós que vêm antes deste e geram saída (payload, requisições). */
function nosComSaida(p: FormNoProps, soPayload: boolean) {
  return p.nos.filter((n) => n.id !== p.no.id && (soPayload ? n.data.tipo === "dados.payload" : geraSaida(n.data.tipo) && n.data.tipo !== "acao.gravar_logitrack"));
}

/** Id do nó cuja saída vale: o escolhido ou o último payload antes deste (mesma regra do dispatcher). */
function useOrigem(p: FormNoProps, chave: "previa_de" | "corpo_de") {
  const escolhido = p.config[chave] as string | undefined;
  const anterior = useMemo(
    () => payloadAnterior(p.no.id, p.nos.map((n) => ({ id: n.id, tipo: n.data.tipo })), p.ligacoes),
    [p.no.id, p.nos, p.ligacoes],
  );
  const id = escolhido ?? anterior.id;
  const valor = id ? obterCaminho(p.contexto, `saidas.${id}`) : undefined;
  return { id, valor, escolhido, ambiguo: !escolhido && anterior.ambiguo };
}

function SeletorOrigem({ p, chave, rotulo, rotuloUltimo, soPayload, dica }: {
  p: FormNoProps; chave: "previa_de" | "corpo_de"; rotulo: string; rotuloUltimo: string; soPayload: boolean; dica: string;
}) {
  const opcoes = nosComSaida(p, soPayload);
  const id = `imp-${chave}`;
  return (
    <Campo rotulo={rotulo} htmlFor={id} dica={dica}>
      <Select value={(p.config[chave] as string) ?? ULTIMO} disabled={p.somenteLeitura}
        onValueChange={(v) => {
          const { [chave]: _c, ...resto } = p.config;
          void _c;
          p.alterar(v === ULTIMO ? resto : { ...resto, [chave]: v });
        }}>
        <SelectTrigger id={id} className={campoCls}><SelectValue /></SelectTrigger>
        <SelectContent>
          <SelectItem value={ULTIMO}>{rotuloUltimo}</SelectItem>
          {opcoes.map((n) => (
            <SelectItem key={n.id} value={n.id}>
              {n.data.nome || n.id} <span className="font-mono text-muted-foreground">· {n.id}</span>
            </SelectItem>
          ))}
        </SelectContent>
      </Select>
    </Campo>
  );
}

/** Corpo que o Gravar (modo campos) monta com a amostra: mesmo motor do Montar payload, sem os vazios. */
function useCorpoGravar(p: FormNoProps, cfgGravar: Record<string, unknown> | undefined) {
  const ativo = !!cfgGravar && modoGravar(cfgGravar) === "campos";
  const previa = usePreviaPayload(ativo ? { modo: "mapeamento", campos: cfgGravar?.campos ?? [] } : undefined, p.contexto, p.tenantId, p.empresaId, p.fluxoId);
  return { ativo, ...previa, corpo: previa.valor === undefined ? undefined : limparVazios(previa.valor) };
}

// ---------- Confirmar com o usuário ----------
export function ParametrosConfirmar(p: FormNoProps) {
  const expira = Number(p.config.expira_minutos) || 15;
  const foraDoIntervalo = expira < 1 || expira > 60;
  const gravar = noGravar(p);
  const gravarCampos = !!gravar && modoGravar(gravar.data.config) === "campos";
  return (
    <div className="flex flex-col gap-5">
      <p className="text-body-sm text-muted-foreground">
        O fluxo para aqui e a tela mostra a prévia. Só segue para os próximos nós quando o usuário confirmar.
        Em Testar e Simular não há pausa.
      </p>
      <Campo rotulo="Título" htmlFor="cf-titulo">
        <TemplateInput id="cf-titulo" value={(p.config.titulo as string) ?? ""}
          onChange={(v) => p.alterar({ ...p.config, titulo: v })} />
      </Campo>
      <Campo rotulo="Mensagem" htmlFor="cf-msg" dica="Aceita variáveis, como {{importacao.valor}}.">
        <TemplateInput id="cf-msg" multilinha value={(p.config.mensagem as string) ?? ""}
          onChange={(v) => p.alterar({ ...p.config, mensagem: v })} />
      </Campo>
      <SeletorOrigem p={p} chave="previa_de" rotulo="Prévia mostrada" soPayload={false}
        rotuloUltimo={gravarCampos ? "O registro que o Gravar no LogiTrack vai enviar" : "Último payload montado"}
        dica="O que o usuário confere antes de gravar." />
      <Campo rotulo="Expira em (minutos)" htmlFor="cf-expira" dica="De 1 a 60. Depois disso a prévia é descartada e o usuário busca de novo.">
        <Input id="cf-expira" type="number" min={1} max={60} disabled={p.somenteLeitura} value={expira}
          onChange={(e) => p.alterar({ ...p.config, expira_minutos: Math.min(60, Math.max(1, Number(e.target.value) || 15)) })}
          className={`${campoCls} w-32 tabular-nums`} />
        {foraDoIntervalo && <p className="text-caption text-danger" role="alert">Use um valor de 1 a 60 minutos.</p>}
      </Campo>
    </div>
  );
}

export function ResultadoConfirmar(p: FormNoProps) {
  const origem = useOrigem(p, "previa_de");
  const gravar = noGravar(p);
  const usaGravar = !p.config.previa_de && !!gravar && modoGravar(gravar.data.config) === "campos";
  const corpoGravar = useCorpoGravar(p, usaGravar ? gravar?.data.config : undefined);
  const valor = usaGravar ? corpoGravar.corpo : origem.valor;
  const titulo = renderTemplate((p.config.titulo as string) || "Confirme a importação", p.contexto);
  const mensagem = renderTemplate((p.config.mensagem as string) ?? "", p.contexto);
  return (
    <div className="flex flex-col gap-3">
      <p className="text-caption text-muted-foreground">Como o usuário vê na tela do cadastro</p>
      <div className="flex flex-col gap-2 rounded-lg border border-border p-4">
        <p className="text-heading-sm text-foreground">{titulo}</p>
        {mensagem && <p className="whitespace-pre-wrap text-body-sm text-muted-foreground">{mensagem}</p>}
        <BlocoCodigo>{valor === undefined ? "Sem prévia: escolha uma amostra ou use Testar." : JSON.stringify(valor, null, 2)}</BlocoCodigo>
      </div>
      {!usaGravar && origem.ambiguo && <Aviso>Há mais de um payload antes deste nó. Escolha qual vira a prévia.</Aviso>}
      {!usaGravar && !origem.id && <Aviso>Nenhum payload antes deste nó. O usuário verá a prévia vazia.</Aviso>}
    </div>
  );
}

// ---------- Gravar no LogiTrack ----------
const ROTULO_FORMATO: Record<string, string> = { texto: "texto", numero: "número", inteiro: "inteiro", booleano: "sim/não" };
const TIPOS_VALOR = [
  { v: "caminho", r: "Dado do fluxo" },
  { v: "fixo", r: "Valor fixo" },
  { v: "expressao", r: "Expressão" },
] as const;

function rotuloTipo(c: CampoContrato): string {
  if (c.lista) return "lista";
  if (c.valores.length) return "opções da API";
  return (c.formato && ROTULO_FORMATO[c.formato]) || (c.tipo ?? "texto");
}

/** Editor do valor fixo: opções da documentação, sim/não ou texto livre. */
function ValorFixo({ c, valor, onChange, invalido, disabled, id }: {
  c: CampoContrato; valor: unknown; onChange: (v: unknown) => void; invalido: boolean; disabled: boolean; id: string;
}) {
  const borda = invalido ? "border-danger" : "";
  if (c.valores.length || c.formato === "booleano") {
    const opcoes = c.valores.length
      ? c.valores.map((o) => ({ v: o.valor, r: o.valor, d: o.descricao }))
      : [{ v: "true", r: "Sim", d: null }, { v: "false", r: "Não", d: null }];
    return (
      <Select value={valor === undefined || valor === null || valor === "" ? undefined : String(valor)} disabled={disabled}
        onValueChange={(v) => onChange(c.formato === "booleano" ? v === "true" : v)}>
        <SelectTrigger id={id} aria-invalid={invalido || undefined} className={cn(campoCls, borda)}><SelectValue placeholder="Escolha" /></SelectTrigger>
        <SelectContent>
          {opcoes.map((o) => (
            <SelectItem key={o.v} value={o.v}>
              <span className="font-mono">{o.r}</span>{o.d && <span className="text-muted-foreground"> · {o.d}</span>}
            </SelectItem>
          ))}
        </SelectContent>
      </Select>
    );
  }
  return (
    <Input id={id} value={valor === undefined || valor === null ? "" : String(valor)} disabled={disabled} aria-invalid={invalido || undefined}
      inputMode={c.formato === "numero" || c.formato === "inteiro" ? "decimal" : undefined}
      onChange={(e) => onChange(e.target.value)} className={cn(campoCls, "font-mono", borda)} />
  );
}

interface LinhaProps {
  c: CampoContrato;
  m: CampoMapeado | undefined;
  onChange: (m: CampoMapeado) => void;
  /** Caminho absoluto da lista de origem quando a linha está dentro de uma lista. */
  base: string | null;
  /** Caminho do campo no contrato ("itens[].quantidade"), para marcar o que falta. */
  caminho: string;
  faltas: Set<string>;
  somenteLeitura: boolean;
}

function LinhaCampo({ c, m, onChange, base, caminho, faltas, somenteLeitura }: LinhaProps) {
  const id = `gravar-${caminho.replace(/[^a-z0-9]/gi, "-")}`;
  const invalido = faltas.has(caminho);
  const atual: CampoMapeado = m ?? { campo: c.nome, tipo: c.lista ? "lista" : "caminho", valor: "" };
  const tipo = (atual.tipo ?? "caminho") as string;
  const rotulo = (
    <div className="min-w-0">
      <label htmlFor={id} className="break-all font-mono text-body-sm text-foreground">
        {c.nome}{c.obrigatorio_efetivo && <span className="text-danger"> *</span>}
      </label>
      <p className="text-caption text-muted-foreground">
        {rotuloTipo(c)}{c.obrigatorio_importacao && !c.obrigatorio ? " · obrigatório no Importar do ERP" : ""}
      </p>
    </div>
  );
  const ajuda = (
    <>
      {c.descricao && <p className="text-caption text-muted-foreground">{c.descricao}</p>}
      {invalido && <p className="text-caption text-danger">Obrigatório: ligue a um dado do fluxo ou informe um valor fixo.</p>}
    </>
  );
  const paraRelativo = (v: string) => (base && v.startsWith(`${base}.0.`) ? v.slice(base.length + 3) : v);

  if (c.lista) {
    const origem = String(atual.valor ?? "");
    const origemAbs = origem.startsWith("$raiz.") ? origem.slice(6) : base ? `${base}.0.${origem}` : origem;
    const filhos = atual.campos ?? [];
    return (
      <div className="flex flex-col gap-2 border-b border-border py-3">
        <div className="grid grid-cols-[minmax(0,11rem)_minmax(0,1fr)] gap-3">
          {rotulo}
          <div className="flex flex-col gap-1">
            <CaminhoInput id={id} value={origem} invalido={invalido} placeholder="Lista de origem, ex.: saidas.http_1.corpo.itens"
              aria-label={`Lista de origem de ${c.nome}`} onChange={(v) => onChange({ ...atual, tipo: "lista", valor: paraRelativo(v) })} />
            <p className="text-caption text-muted-foreground">Uma linha do registro para cada item desta lista.</p>
            {ajuda}
          </div>
        </div>
        <div className="ml-4 border-l border-border pl-4">
          {c.campos.map((f) => (
            <LinhaCampo key={f.nome} c={f} m={filhos.find((x) => x.campo === f.nome)} base={origem ? origemAbs : null}
              caminho={`${caminho}[].${f.nome}`} faltas={faltas} somenteLeitura={somenteLeitura}
              onChange={(nm) => {
                const existe = filhos.some((x) => x.campo === nm.campo);
                onChange({ ...atual, tipo: "lista", campos: existe ? filhos.map((x) => (x.campo === nm.campo ? nm : x)) : [...filhos, nm] });
              }} />
          ))}
        </div>
      </div>
    );
  }

  return (
    <div className="grid grid-cols-[minmax(0,11rem)_minmax(0,1fr)] gap-3 border-b border-border py-3">
      {rotulo}
      <div className="flex flex-col gap-1">
        <div className="flex gap-2">
          <Select value={tipo} disabled={somenteLeitura}
            onValueChange={(t) => onChange({ ...atual, tipo: t as CampoMapeado["tipo"], valor: t === "fixo" ? (c.padrao ?? "") : "" })}>
            <SelectTrigger aria-label={`Origem do valor de ${c.nome}`} className={cn(campoCls, "w-36 shrink-0")}><SelectValue /></SelectTrigger>
            <SelectContent>{TIPOS_VALOR.map((t) => <SelectItem key={t.v} value={t.v}>{t.r}</SelectItem>)}</SelectContent>
          </Select>
          <div className="min-w-0 flex-1">
            {tipo === "fixo" ? (
              <ValorFixo c={c} valor={atual.valor} invalido={invalido} disabled={somenteLeitura} id={id}
                onChange={(v) => onChange({ ...atual, valor: v })} />
            ) : tipo === "expressao" ? (
              <Input id={id} value={String(atual.valor ?? "")} disabled={somenteLeitura} aria-invalid={invalido || undefined}
                placeholder='ex.: $uppercase(corpo.descricao)' onChange={(e) => onChange({ ...atual, valor: e.target.value })}
                className={cn(campoCls, "font-mono", invalido && "border-danger")} />
            ) : (
              <CaminhoInput id={id} value={String(atual.valor ?? "")} invalido={invalido}
                placeholder={base ? "ex.: codigo" : "ex.: saidas.http_1.corpo.codigo"}
                onChange={(v) => onChange({ ...atual, valor: paraRelativo(v) })} />
            )}
          </div>
        </div>
        {ajuda}
      </div>
    </div>
  );
}

function CamposDoCadastro(p: FormNoProps) {
  const evento = eventoDoFluxo(p);
  const contrato = useContratoImportacao(evento);
  const { caminhos } = usePainel();
  const atuais = p.config.campos as CampoMapeado[] | undefined;
  const mescla = useMemo(() => (contrato.data ? mesclarComContrato(atuais, contrato.data.campos) : null), [contrato.data, atuais]);

  // Primeira abertura (ou documentação nova): traz todos os campos do cadastro para o nó.
  useEffect(() => {
    if (!mescla || p.somenteLeitura) return;
    if (JSON.stringify(mescla.campos) !== JSON.stringify(atuais ?? [])) p.alterar({ ...p.config, modo: "campos", campos: mescla.campos });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [mescla]);

  if (!evento) return <Aviso>Escolha o evento do gatilho para ver os campos do cadastro.</Aviso>;
  if (contrato.isLoading) {
    return <div className="flex flex-col gap-2" aria-busy="true">{[0, 1, 2, 3].map((i) => <Skeleton key={i} className="h-12 w-full" />)}</div>;
  }
  if (contrato.error || !contrato.data) {
    return <Aviso tom="danger">Não foi possível ler os campos do cadastro na documentação da API. Feche e abra o nó de novo.</Aviso>;
  }
  const doc = contrato.data;
  if (!doc.campos.length) {
    return <Aviso>A documentação da API não tem os campos de POST {doc.endpoint}. Cadastre-os na documentação ou use Payload pronto.</Aviso>;
  }
  const campos = mescla?.campos ?? atuais ?? [];
  const faltas = new Set(faltasMapeamento(campos, doc.campos));
  const obrigatorios = doc.campos.filter((c) => c.obrigatorio_efetivo);
  const opcionais = doc.campos.filter((c) => !c.obrigatorio_efetivo);
  const faltamTopo = obrigatorios.filter((c) => faltas.has(c.nome)).length;
  const alterarCampo = (nm: CampoMapeado) =>
    p.alterar({ ...p.config, modo: "campos", campos: campos.map((x) => (x.campo === nm.campo ? nm : x)) });
  const linha = (c: CampoContrato) => (
    <LinhaCampo key={c.nome} c={c} m={campos.find((x) => x.campo === c.nome)} base={null} caminho={c.nome}
      faltas={faltas} somenteLeitura={p.somenteLeitura} onChange={alterarCampo} />
  );
  const preencher = () => {
    const r = preencherPeloNome(campos, doc.campos, caminhos);
    if (!r.ligados) { toast.info("Nenhum campo vazio com nome igual nas saídas dos nós anteriores."); return; }
    p.alterar({ ...p.config, modo: "campos", campos: r.campos });
    toast.success(`${r.ligados} ${r.ligados === 1 ? "campo ligado" : "campos ligados"} pelo nome. Confira antes de publicar.`);
  };

  return (
    <div className="flex flex-col gap-4">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <p className="text-caption text-muted-foreground">
          Campos de <span className="font-mono text-foreground">POST {doc.endpoint}</span> na documentação da API
          {doc.doc_atualizado_em ? ` (atualizada em ${formatDate(doc.doc_atualizado_em)})` : ""}. Campos vazios não são enviados: a API aplica o padrão dela.
        </p>
        <Button variant="outline" size="sm" disabled={p.somenteLeitura} onClick={preencher}>Preencher pelo nome</Button>
      </div>
      <section aria-label="Obrigatórios" className="flex flex-col">
        <h4 className="text-heading-sm text-foreground">
          Obrigatórios <span className="text-body-sm font-normal text-muted-foreground tabular-nums">
            · {totalObrigatorios(doc.campos) - faltamTopo} de {totalObrigatorios(doc.campos)} preenchidos</span>
        </h4>
        {obrigatorios.map(linha)}
      </section>
      {opcionais.length > 0 && (
        <section aria-label="Opcionais" className="flex flex-col">
          <h4 className="text-heading-sm text-foreground">Opcionais</h4>
          {opcionais.map(linha)}
        </section>
      )}
      {mescla && mescla.foraDoContrato.length > 0 && (
        <section aria-label="Fora da documentação" className="flex flex-col gap-2">
          <h4 className="text-heading-sm text-foreground">Fora da documentação</h4>
          <p className="text-caption text-muted-foreground">Estes campos saíram da documentação da API e ainda são enviados. Remova se a API não os aceita mais.</p>
          {mescla.foraDoContrato.map((nome) => (
            <div key={nome} className="flex items-center justify-between rounded-md border border-border px-3 py-2">
              <span className="font-mono text-body-sm">{nome}</span>
              <Button variant="ghost" size="icon" aria-label={`Remover ${nome}`} disabled={p.somenteLeitura}
                onClick={() => p.alterar({ ...p.config, modo: "campos", campos: campos.filter((x) => x.campo !== nome) })}>
                <Trash2 className="h-4 w-4" aria-hidden />
              </Button>
            </div>
          ))}
        </section>
      )}
    </div>
  );
}

export function ParametrosGravar(p: FormNoProps) {
  const modo = modoGravar(p.config);
  const confirmar = p.nos.some((n) => n.data.tipo === "logica.confirmar_usuario");
  return (
    <div className="flex flex-col gap-5">
      <p className="text-body-sm text-muted-foreground">
        Envia o registro para a API do LogiTrack desta tela, com a chave da conexão ERP da empresa. A API valida e
        grava como numa integração normal. Saídas: sucesso (registro gravado) e erro.
      </p>
      <Tabs value={modo} onValueChange={(v) => {
        if (p.somenteLeitura) return;
        p.alterar(v === "campos" ? { ...p.config, modo: "campos", campos: p.config.campos ?? [] } : { ...p.config, modo: "payload" });
      }}>
        <TabsList>
          <TabsTrigger value="campos">Campos do cadastro</TabsTrigger>
          <TabsTrigger value="payload">Payload pronto</TabsTrigger>
        </TabsList>
      </Tabs>
      {modo === "campos" ? (
        <CamposDoCadastro {...p} />
      ) : (
        <SeletorOrigem p={p} chave="corpo_de" rotulo="Corpo" rotuloUltimo="Último payload montado" soPayload
          dica="Monte o corpo no formato da API do LogiTrack (o mesmo que o ERP enviaria)." />
      )}
      {!confirmar && <Aviso>Sem Confirmar com o usuário, o registro é gravado direto, sem prévia na tela.</Aviso>}
    </div>
  );
}

export function ResultadoGravar(p: FormNoProps) {
  const modo = modoGravar(p.config);
  const origem = useOrigem(p, "corpo_de");
  const corpoCampos = useCorpoGravar(p, modo === "campos" ? p.config : undefined);
  const contrato = useContratoImportacao(modo === "campos" ? eventoDoFluxo(p) : null);
  const rota = obterCaminho(p.contexto, "importacao.rota") ?? contrato.data?.rota;
  const valor = modo === "campos" ? corpoCampos.corpo : origem.valor;
  const faltas = modo === "campos" && contrato.data && valor !== undefined ? faltasNoCorpo(valor, contrato.data.campos) : [];
  return (
    <div className="flex flex-col gap-3">
      <p className="font-mono text-caption text-primary">POST /{typeof rota === "string" && rota ? rota : "rota-da-tela"}</p>
      {modo === "campos" && corpoCampos.erro !== undefined ? (
        <Aviso tom="danger">Erro ao montar o registro: {corpoCampos.erro}</Aviso>
      ) : (
        <BlocoCodigo>{valor === undefined ? "Sem corpo: escolha uma amostra ou use Testar." : JSON.stringify(valor, null, 2)}</BlocoCodigo>
      )}
      {faltas.length > 0 && (
        <Aviso tom="danger">
          Com esta amostra, ficariam vazios: <span className="font-mono">{faltas.join(", ")}</span>. A gravação seria recusada.
        </Aviso>
      )}
      {modo === "payload" && origem.ambiguo && <Aviso>Há mais de um payload antes deste nó. Escolha qual vira o corpo.</Aviso>}
      <p className="text-caption text-muted-foreground">Campos vazios não são enviados. Em Testar e Simular o registro não é gravado.</p>
    </div>
  );
}
