# Release · Operação no celular (04/12/2026)

Junta os PRs #72 a #76 numa publicação só: Produtividade Operacional, Gerar Entradas, Gerar Saídas,
Movimento de Entrada e Ondas de Carregamento responsivos no celular, mais o filtro **Parceiro** por
nome no Movimento de Entrada. Aprovada no QA (preview da Vercel) pelo dono em 04/12/2026.

Branch da release: `release/mobile-operacao` (main `5c21c94` + #72 + pilha #73→#76, conflitos de
`AGENTS.md` e da catraca do design resolvidos no commit de junção).

## O que entra

| Bloco | PR | Commits | Camada | Conteúdo |
|---|---|---|---|---|
| A | #72 | `2ca99b4` | Frontend | Produtividade Operacional responsiva (cartões, gráficos com nome abreviado) |
| B | #73 | `b66a6e9` | Frontend | Gerar Entradas responsiva; peças comuns em `components/documentos/documentoCelular` |
| C | #74 | `7998aae` | Frontend | Gerar Saídas no mesmo padrão |
| D | #75 | `18d63e2` | Frontend | Movimento de Entrada no celular; peças comuns em `components/movimentos/celular` |
| E | #75 | `d1e402c` | **Banco** + Frontend | Filtro Parceiro por nome: `listar_movimentos_entrada` ganha `p_parceiro_nome` (pacote em `../mov_entrada_filtro_parceiro_nome/`) |
| F | #76 | `6992f5c` | Frontend | Ondas de Carregamento no padrão do Movimento de Entrada (celular e desktop) |

Única mudança de banco: bloco E. Sem Edge Function. Todas as outras RPCs que as telas chamam já
existem em produção com EXECUTE para `authenticated` (conferido em 04/12, 26 funções).

Fora do pacote: `qa_teste_mov_entrada_filtro_parceiro.sql` (bateria `qa.*`, só QA).

Problema antigo, **não** desta release: o botão "Gerar abastecimento preventivo (todos)" da liberação
da onda chama `gerar_abastecimento_preventivo`, que não existe em produção (já registrado em
`permissoes_acoes_operacao/LEIA-ME.md`). A release mantém a chamada como estava.

## Conferência antes (04/12/2026, 21:05)

| Item | Situação |
|---|---|
| Aprovação do dono no QA | ok ("projeto aprovado") |
| Aprovação para aplicar em produção | ok ("pode aplicar em produção", 04/12 21:08) |
| Foto da produção (`00_foto_pre_deploy.sql`) | 2 de 2 `ok`; última migration `20261204125243`; migration ainda não aplicada; 1 assinatura |
| Bateria `qa.fn_teste_mov_entrada_filtro_parceiro` no QA | 11 ok, 0 falhas (rodada de novo às 21:05) |
| Reversão do banco testada no QA | ok (transação abortada) |
| Frontend na branch da release | `tsc` ok · `vitest` 879 testes ok · `build` ok |
| Catraca do design | paleta 2111, cor fixa 1785, texto miúdo 749, cantos 90, emoji 22, efeito 13, título solto 42 (nenhum número subiu) |
| Advisors de segurança da produção (linha de base) | 7 grupos, todos anteriores; `listar_movimentos_entrada` já aparece como SECURITY DEFINER para `authenticated` (esperado) |
| Ponto de volta do frontend | deployment de produção `dpl_3k1XxfHinM6vTQhxudRWJyzWQQmq` (main `5c21c94`) |
| Ordem | banco antes do frontend; o frontend atual funciona com o banco novo |
| Janela | fora do pico da operação; banco leva segundos (troca de uma função, sem carga de dados) |

## Fases

- [x] **Fase 0** — rodar `../mov_entrada_filtro_parceiro_nome/00_foto_pre_deploy.sql` na produção. Qualquer `ok = false`, `migration_ja_aplicada <> 0` ou `overloads <> 1` → parar.
- [x] **Fase 1 — banco** — `apply_migration` com nome `movimentos_entrada_filtro_parceiro_nome` e o conteúdo de `supabase/migrations/20261204200000_movimentos_entrada_filtro_parceiro_nome.sql`.
- [x] **Verificação** — `../mov_entrada_filtro_parceiro_nome/98_verificacao_pos_deploy.sql`: `migration_registrada = 1`, `overloads = 1`, `tem_p_parceiro_nome = true`, `anon_executa = false`, `authenticated_executa = true`. Advisors de segurança sem item novo em relação à linha de base.
- [x] **Fase 3 — frontend** — mudar a base dos PRs #75 e #76 para `main` (para o GitHub marcá-los como publicados), fazer o merge do PR da release na `main` e acompanhar o deployment de produção na Vercel e os erros de runtime nos primeiros minutos.
- [ ] **Depois** — no celular: Produtividade, Gerar Entradas, Gerar Saídas, Movimento de Entrada (filtro Parceiro por parte do nome, com e sem acento) e Ondas. No desktop: abrir uma onda e um movimento.

## Se algo falhar

| Onde | O que fazer |
|---|---|
| Fase 0 não bate | Parar. A função mudou em produção depois da montagem; refazer a migration sobre o corpo novo. |
| Fase 1 com erro | Nada fica gravado (uma transação). Corrigir e reaplicar. |
| Verificação não bate | `99_reversao.sql` do pacote do banco; a tela atual continua funcionando. |
| Frontend com erro | Na Vercel, voltar para `dpl_3k1XxfHinM6vTQhxudRWJyzWQQmq` (Instant Rollback). O banco novo é compatível com a tela antiga, então não precisa reverter o banco. |
| Só o filtro Parceiro com problema | Reverter o banco (`99_reversao.sql`) **e** o frontend; sem o banco, a tela nova falha com o campo Parceiro preenchido. |

## Registro

### Produção — 04/12/2026 (horário de Fortaleza)
- **21:08:07 · Fase 0:** foto bate (2 de 2 `ok`); última migration `20261204125243`; migration não aplicada; 1 assinatura.
- **21:08 · Fase 1:** `apply_migration movimentos_entrada_filtro_parceiro_nome` ok, registrada como versão `20261205000843`.
- **21:08:48 · Verificação:** `migration_registrada = 1`, `overloads = 1`, `tem_p_parceiro_nome = true`, `anon_executa = false`, `authenticated_executa = true`. Hash novo de `listar_movimentos_entrada(…,text,text)`: `333e1e83b8df65ed48eb2fd803475db1`.
- **Teste como usuário real** (role `authenticated` + `request.jwt.claims`, transação desfeita), maior tenant: sem filtro 667 movimentos; parte do nome de um fornecedor em minúsculas 3; termo inexistente 0; chamada antiga com `p_parceiro_codigo_erp` continua aceita.
- **Advisors de segurança:** mesmo conteúdo da linha de base; só mudou a assinatura da própria função no aviso já existente de SECURITY DEFINER para `authenticated`. Nenhum item novo.
- **21:09 · Fase 3:** PRs #75 e #76 com base trocada para `main`; merge do #77 (`394be41`). #72 a #77 marcados como publicados.
- **~21:15 · Vercel:** deployment de produção `dpl_9EiwHCFLdAzb2SRjexSJQPLmZEAs` em READY. Ponto de volta: `dpl_3k1XxfHinM6vTQhxudRWJyzWQQmq`.
- **Pós-publicação:** sem erros de runtime na Vercel (1 h) e sem erros no Postgres desde 21:08; chamadas a `listar_movimentos_entrada` em produção sem falha.
- **Desvios:** nenhum.
- **Pendente:** teste na tela pelo dono (celular e desktop), conforme a seção Fases.

### Correções publicadas depois — 04/12/2026 (Fortaleza)
- **21:49 · #79** (`53da738`): volta o menu "…" por linha na tabela de itens da onda (limpar separação/conferência do item), que a release tinha levado só para o painel do item e condicionado à quantidade. Relatado pelo dono às 21:29.
- **21:49 · #80** (`cd559a6`): cores por etapa nos status de entrada e saída (cinza só cancelado/excluído; amarelo = parado esperando alguém; azul = executando; verde = terminou; vermelho = impede), regra escolhida pelo dono às 21:37.
- Sem banco. Deployment de produção `dpl_HcmxEJNtAHFJQNmhnnh41bK9iTsW` em READY; sem erros de runtime na Vercel nos primeiros minutos. Ponto de volta: `dpl_9EiwHCFLdAzb2SRjexSJQPLmZEAs`.
- Em seguida: #81 (mesma regra de cores no coletor e na situação da carga), aguardando QA.
