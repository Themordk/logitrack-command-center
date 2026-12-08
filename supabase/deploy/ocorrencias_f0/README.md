# Release — Ocorrências Operacionais · Fase 0 (correções do módulo atual)

Primeira fase do plano "Módulo de Ocorrências Operacionais", aprovado pelo dono em 07/12/2026
(doc do plano no claude.ai). Corrige o módulo atual antes do menu próprio e do motor de gatilhos
(Fase 1). Decisões aprovadas: recomendações do plano aceitas; bipagem errada vira evento e só vira
ocorrência por repetição em janela de tempo configurável (entra na Fase 2).

**Situação: aplicada no QA (`pwynobnbftqcqygjtrdk`) em 07/12/2026. Produção: NÃO aplicada.**

## O que entra

| Bloco | Camada | Conteúdo |
|---|---|---|
| A | Banco | `supabase/migrations/20261207200000_ocorrencias_f0.sql` |
| B | Frontend | Branch `feat/ocorrencias-operacionais` (preview da Vercel aponta para o QA) |

### Banco (A)
- `ocorrencia_operacional`: `natureza` (INFORMATIVA/TRATAR), `vencimento_sla_em`, `chave_idempotencia`, `estoque_bloqueio_*`.
- Gatilho `trg_ocorrencia_aplicar_padroes` (antes de gravar): tipo e prioridade do motivo, natureza e
  prazo para **toda** ocorrência, inclusive as 3 funções que gravam direto (corte, liberação com divergência, erro de transporte).
- `registrar_ocorrencia_operacional` (+ `p_chave_idempotencia`): cobra "exige observação"; reenvio com a mesma chave
  devolve a ocorrência já gravada; `BLOQUEAR_ESTOQUE` bloqueia a diferença em **um** saldo e guarda o que bloqueou.
- Corte web e coletor: o banco confere motivo ativo, da Separação e com "permite corte" (`MOTIVO_INVALIDO_CORTE`).
- Tratamento só por RPC: `rpc_ocorrencia_operacional_alterar_status` (agora com CANCELADA, justificativa obrigatória,
  sem sobrescrever a observação; resolver/cancelar libera o bloqueio de estoque), `rpc_ocorrencia_comentar`,
  `rpc_ocorrencia_complementar`.
- Segurança: ocorrência e histórico só leitura para o usuário (escrita só por função); anexo só incluir;
  motivos e SLA só com a permissão da tela (`web.config.motivos-ocorrencia`, `web.config.ocorrencia-sla`);
  TRUNCATE/REFERENCES/TRIGGER revogados; `anon` sem acesso.
- Motivos: `natureza_padrao`; `acao_automatica` só `NENHUMA` | `BLOQUEAR_ESTOQUE`; padrões de `permite_corte`
  e `impede_entrega` passam a `false` e são limpos fora da Separação/Entrega.
- Backfill: ocorrências antigas recebem natureza (cancelamento/exclusão/remoção = INFORMATIVA), sem mexer em `updated_at`.

Nota sobre o "ledger": `estoque_movimento` registra movimentos entre endereços, não bloqueios. O rastro do bloqueio
fica na própria ocorrência (`estoque_bloqueio_id/qtd/liberado_em`) e em duas linhas do histórico (bloqueio e liberação).

### Frontend (B)
- Detalhe da ocorrência: mudar status, registrar histórico e complementar passam pelas RPCs (antes gravavam direto).
- Lista: filtro Natureza (abre em "A tratar") e coluna Prazo (vencido = danger, último quarto = warning).
- Motivos: armazém explícito ("vazio = todos"), etapas Exclusão/Cancelamento, natureza, ação automática com as 2 opções
  que existem, "exige observação" em todas as etapas, categoria e "% do SLA" fora do formulário; botões seguem a permissão.
- Prazos de Ocorrência (SLA): tela ligada ao menu Configurações e à rota `/config/ocorrencia-sla`.
- Listas de motivos (registro, corte web e coletor, liberação, erro de transporte): "do armazém ou de todos";
  erro de transporte passa a listar só motivos de Recebimento.
- Coletor: registro sem foto vai pela fila offline com chave de idempotência; com foto exige conexão.

## Ordem (produção, quando aprovado)

1. `00_foto_pre_deploy.sql` — todos os `*_ok` = true; guardar contagens.
2. Migration do bloco A (inclui a correção do gatilho achada no QA).
3. `98_verificacao_pos_deploy.sql` — todos os `*_ok` = true; contagens iguais à foto.
4. Advisors de segurança: esperado só +2 em `authenticated_security_definer_function_executable` (`rpc_ocorrencia_comentar`, `rpc_ocorrencia_complementar`).
5. Merge do branch na `main`. **O front antigo não funciona com o banco novo no detalhe da ocorrência** (gravava direto):
   publicar banco e front juntos.

Reversão: `99_reversao.sql` (volta funções das cópias `_bkp_20261207`, regras de acesso e restrições; mantém colunas e limpeza dos motivos). Com a Fase 1 aplicada, rode antes `ocorrencias_f1/99_reversao.sql`.

## Testes no QA (07/12/2026), como usuário `authenticated`, em bloco desfeito

Bateria `qa_teste_ocorrencias_f0.sql`: **24 de 24 casos ok** (JOSE supervisor, PAULO operador, admin; tenant `qa-lms-alfa` para isolamento).

| # | Caso | Resultado |
|---|---|---|
| 1 | Motivo que exige observação, sem texto | `MOTIVO_EXIGE_OBSERVACAO` |
| 2 | Padrões do motivo + SLA do motivo (4 h) | FALTA / ALTA / TRATAR / prazo +4 h |
| 3 | Mesma chave duas vezes | 1 ocorrência, segunda resposta `duplicada` |
| 4 | Sem motivo, prioridade NORMAL | prazo +24 h (SLA da prioridade) |
| 5–6 | Cancelamento de documento / motivo informativo | INFORMATIVA, sem prazo |
| 7 | `BLOQUEAR_ESTOQUE` (esperado 10, real 7) | 3 un bloqueadas num saldo, gravadas na ocorrência |
| 8 | Investigar com comentário | observação original intacta; comentário no histórico |
| 9 | Comentar e complementar | gravados, 2 linhas no histórico |
| 10, 11, 13 | Campo fora da lista / cancelar sem justificativa / complementar encerrada | `OCORRENCIA_CAMPO_INVALIDO` / `OCORRENCIA_JUSTIFICATIVA_OBRIGATORIA` / `OCORRENCIA_ENCERRADA` |
| 12 | Resolver ocorrência com bloqueio | 3 un liberadas, saldo igual ao inicial |
| 14–16 | Update na ocorrência, apagar e inserir histórico direto | `permission denied` |
| 17, 22 | Editar motivo sem / com permissão da tela | 0 linhas / 1 linha |
| 18, 23 | Ler ocorrência / anexar em ocorrência de outro cliente | 0 linhas / RLS recusa |
| 19 | Corte web com motivo sem "permite corte" | `MOTIVO_INVALIDO_CORTE` |
| 20 | Insert direto (como as 3 funções antigas) | recebe FALTA/ALTA, natureza e prazo |
| 21 | Operador resolve / comenta | `ACAO_SEM_PERMISSAO` |

Achado do QA: a 1ª versão do gatilho usava `record` e quebrava todo insert **sem motivo**
(`record "v_m" is not assigned yet`). Corrigido com variáveis simples antes de qualquer outro teste; já está na migration.

QA × produção: as funções alteradas eram idênticas nos dois projetos (md5) antes da aplicação.
Verificação pós-deploy no QA: 12/12 `*_ok`. Advisors: só as 2 RPCs novas.
Ensaio da `99_reversao.sql` em bloco desfeito: feito em 08/12/2026, em sequência depois da reversão da Fase 1 — 5/5 (assinatura antiga do registrar, sem gatilho, telas antigas gravam direto, registro funciona como supervisor).

Frontend: vitest 893/893 + 11 novos, build ok, `tsc` sem erro novo, lint sem piora nos arquivos tocados,
design:check melhorou (paleta 2087 → 2065, texto minúsculo 749 → 747; linha de base atualizada).

## Fica para a Fase 1
"Exige observação" nas 2 funções de recebimento que gravam direto (liberação com divergência e erro de transporte)
entra quando elas passarem pela função única de disparo. Colunas `categoria_padrao` e `sla_notificar_percentual`
saem do banco na Fase 1 (já fora do formulário).
