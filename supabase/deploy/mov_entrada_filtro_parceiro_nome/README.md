# Release · Movimento de Entrada — filtro "Parceiro" por nome (04/12/2026)

O filtro "Cód. ERP do parceiro" da tela Operação › Movimento de Entrada vira **Parceiro**, igual
ao das Ondas de Carregamento: acha o movimento quando **qualquer NF** dele tem parceiro cuja razão
social ou nome fantasia **contém** o texto (sem diferenciar maiúsculas, acentos nem espaços
repetidos) ou cujo **código ERP é igual** ao texto. `%` e `_` digitados são literais.

## O que entra

| Bloco | Camada | Arquivo |
|---|---|---|
| A | Banco | `supabase/migrations/20261204200000_movimentos_entrada_filtro_parceiro_nome.sql` — `listar_movimentos_entrada` ganha `p_parceiro_nome` (DROP + CREATE; corpo da produção de 04/12, igual no QA) |
| B | Frontend | `MovimentoEntradaPage.tsx` (campo "Parceiro"; `p_parceiro_nome` só vai quando preenchido; `p_parceiro_codigo_erp` não é mais enviado), teste da página, `AGENTS.md` — no PR #75 |

Fora do pacote (não vão para produção): `qa_teste_mov_entrada_filtro_parceiro.sql` (bateria `qa.*`, só QA).

## Compatibilidade e ordem

- `p_parceiro_codigo_erp` continua aceito (obsoleto): o **frontend atual funciona com o banco novo**.
- O **frontend novo funciona com o banco antigo enquanto o campo Parceiro está vazio** (o parâmetro só vai quando preenchido); com o campo preenchido, a lista falha até o banco subir.
- Ordem: **banco (Fase 1) → frontend (Fase 3)**.

## Fases

- [x] Fase 0 — `00_foto_pre_deploy.sql` na produção: os 2 `ok = true`; `migration_ja_aplicada = 0`; `overloads = 1`.
- [x] Fase 1 — `apply_migration` (nome `movimentos_entrada_filtro_parceiro_nome`) com o conteúdo da migration.
- [x] Verificação — `98_verificacao_pos_deploy.sql` com os valores esperados; advisors de segurança sem item novo.
- [x] Fase 3 — merge do PR na `main`; acompanhar o deployment na Vercel.
- [ ] Teste na tela: filtrar por parte do nome de um fornecedor conhecido, com e sem acento.

## Se algo falhar

- Fase 0 com `ok = false`: parar; a função mudou em produção depois da montagem do pacote.
- Fase 1 com erro: nada fica gravado (transação). Corrigir e reaplicar.
- Problema no banco: `99_reversao.sql` **junto com** a reversão do frontend.

## Riscos

- Custo do filtro: medido em produção, só leitura, ~22 ms para 295 movimentos em 30 dias no maior tenant. Sem índice novo.
- Grants iguais aos de hoje (`authenticated`, `service_role`); `anon` sem EXECUTE.

## Registro

### QA (`pwynobnbftqcqygjtrdk`) — 04/12/2026
- QA × produção antes: `listar_movimentos_entrada` e `_fn_normalizar_marca` iguais.
- Migration aplicada às 20:28 (America/Fortaleza): ok.
- Bateria `qa.fn_teste_mov_entrada_filtro_parceiro()` como usuário `admin` (role authenticated + `request.jwt.claims`): **11 ok, 0 falhas** — vazio = sem filtro; razão social sem acento/caixa/espaços; fantasia; código ERP igual (parcial não); `%` literal; termo inexistente; combinação com nº do movimento; compatibilidade `p_parceiro_codigo_erp`; outro tenant recusado; `anon` sem EXECUTE.
- Reversão testada em transação abortada: 1 assinatura (a antiga), `anon` sem EXECUTE, `authenticated` com EXECUTE.

### Produção
- 04/12/2026 21:08 (Fortaleza): aplicada junto com a release Operação no celular. Registro completo em `../release_mobile_operacao/README.md`.
