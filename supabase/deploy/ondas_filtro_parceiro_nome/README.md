# Release · Ondas de Carregamento — filtro "Parceiro" por nome (03/12/2026)

O filtro "Cód. ERP Parceiro" da tela Operação › Ondas de Carregamento vira **Parceiro**:
acha a onda quando **qualquer pedido** dela tem parceiro cuja razão social ou nome fantasia
**contém** o texto digitado (sem diferenciar maiúsculas, acentos nem espaços repetidos) ou cujo
**código ERP é igual** ao texto. `%` e `_` digitados são literais.

## O que entra

| Bloco | Camada | Arquivo |
|---|---|---|
| A | Banco | `supabase/migrations/20261203190000_ondas_filtro_parceiro_nome.sql` — `listar_ondas_carregamento` e `rpc_ondas_carregamento_lista` ganham `p_parceiro_nome` (DROP + CREATE; corpo da produção de 03/12, S2.5/S2.6 preservadas) |
| B | Frontend | `MovimentoSaidaPage.tsx` (campo "Parceiro"), `ondaCarregamentoService.ts` (`parceiroNome` → `p_parceiro_nome`), `types.ts`, teste do service, `AGENTS.md` |

Fora do pacote (não vão para produção): `qa_teste_ondas_filtro_parceiro.sql` (bateria `qa.*`, só QA).

## Compatibilidade e ordem

- `p_parceiro_codigo_erp` continua aceito (obsoleto): o **frontend atual funciona com o banco novo**.
- O **frontend novo não funciona com o banco antigo** (PostgREST não acha a função com `p_parceiro_nome`).
- Ordem obrigatória: **banco (Fase 1) → frontend (Fase 3)**.

## Fases

- [x] Fase 0 — `00_foto_pre_deploy.sql` na produção: os 3 `ok = true`; `migration_ja_aplicada = 0`; `overloads = 2`.
- [x] Fase 1 — `apply_migration` (nome `ondas_filtro_parceiro_nome`) com o conteúdo da migration.
- [x] Verificação — `98_verificacao_pos_deploy.sql` com os valores esperados; advisors de segurança sem item novo.
- [x] Fase 3 — merge do PR na `main`; acompanhar o deployment na Vercel.
- [ ] Teste na tela: filtrar por parte do nome de um cliente conhecido, com e sem acento.

## Se algo falhar

- Fase 0 com `ok = false`: parar; a função mudou em produção depois da montagem do pacote. Refazer a migration a partir do corpo atual.
- Fase 1 com erro: nada fica gravado (transação). Corrigir e reaplicar.
- Depois da Fase 3, problema na tela: reverter o merge na `main` (o banco novo continua servindo o frontend antigo).
- Problema no banco: `99_reversao.sql` (= `supabase/rollback/20261203_ondas_filtro_parceiro_nome_reverter.sql`) **junto com** a reversão do frontend.

## Riscos

- Custo do filtro: medido em produção, só leitura, 120 ms para 2.441 ondas em 30 dias no maior tenant; a tela abre no dia atual. Sem índice novo.
- Advisor "SECURITY DEFINER executável por authenticated" continua como antes (mesmos grants); `anon` sem EXECUTE.

## Registro

### QA (`pwynobnbftqcqygjtrdk`) — 03/12/2026
- QA × produção antes: `rpc_ondas_carregamento_lista` igual; `listar_ondas_carregamento` diferia só em comentários/CRLF (lógica igual); `_fn_normalizar_marca` igual.
- Migration aplicada às 15:52 (America/Fortaleza): ok.
- Bateria `qa.fn_teste_ondas_filtro_parceiro()` como usuário `admin` (role authenticated + `request.jwt.claims`): **12 ok, 0 falhas** — vazio = sem filtro; razão social sem acento/caixa/espaços; fantasia; código ERP igual (parcial não); achada pelo 2º pedido com `parceiro_nome` do 1º; `%`/`_` literais; termo inexistente; combinação com nº da onda; compatibilidade `p_parceiro_codigo_erp`; outro tenant recusado; `anon` sem EXECUTE.
- Reversão testada em transação abortada: assinaturas antigas, `anon` sem EXECUTE, lista (6) e filtro por código ERP (1) respondendo como `admin`.
- Frontend: `vitest` 112 arquivos / 742 testes ok; `build` ok; `design:check` igual à linha de base; `tsc` e `eslint` sem erro novo (2 erros de tipo e 32 de lint já existentes na `main`).

### Produção (`dcpmykhxysvxnpgmlyli`) — 03/12/2026, com aprovação do dono
- Fase 0 (16:03): 3 hashes `ok = true`; última migration `20261203140408`; `migration_ja_aplicada = 0`; `overloads = 2`.
- Fase 1 (16:04): `apply_migration` `ondas_filtro_parceiro_nome` — sucesso.
- Verificação: os 13 campos do `98_verificacao_pos_deploy.sql` com o valor esperado.
- Fumaça como usuário real (role authenticated, transação abortada): tenant ok; 7 dias sem filtro = 667 ondas, com parte do nome de um cliente (minúsculas, sem acento) = 3; chamada antiga (`p_parceiro_codigo_erp`) ok; 3 chamadas em 137 ms.
- Fase 3: PR #66 mesclado (`08d5330`); Vercel produção publicada às 16:08.
- Logs da API 15:55–16:07: 46 chamadas a `rpc_ondas_carregamento_lista`, todas 200.
