# Release 01/12/2026 — Cancelar movimento e excluir documento

Nova ação no menu do Movimento de Entrada: cancela o movimento e exclui (status 99) as NFs dele
numa transação só, liberando a reimportação do ERP. Só vale para movimento sem produto armazenado.
Aprovada pelo dono para produção em 01/12/2026 ("Pode atualizar em produção").

## O que entra

| Bloco | Camada | Arquivo / commit |
|---|---|---|
| A | Banco | `supabase/migrations/20261201120000_movimento_entrada_cancelar_excluir_documento.sql` (seed da permissão, `_fn_mov_entrada_canc_excl_analise`, `rpc_movimento_entrada_cancelar_excluir_previa`, `rpc_movimento_entrada_cancelar_excluir`) |
| B | Frontend | `CancelarExcluirDocumentoDialog`, `movimentoEntradaCancelarExcluirService`, item no menu ⋮ do movimento, `ACAO.movCancelarExcluirDocumento`, códigos `CANC_EXCL_*` no errorMapper (commit 8ea08f9) |
| C | Build | limite do precache do PWA 5 → 8 MB (o `main` não compilava: pacote principal com 5,26 MB) |

Não entra: nada de Edge Function, nenhum dado de produção alterado.

## Ordem

1. Fase 0 — `00_foto_pre_deploy.sql` (todos os `*_ok` = true).
2. Fase 1 — banco: a migration do bloco A.
3. Verificação — `98_verificacao_pos_deploy.sql` + advisors de segurança (esperado: só +2 em
   `authenticated_security_definer_function_executable`, as duas RPCs novas).
4. Fase 3 — frontend: merge na `main` (Vercel publica). O front só chama as RPCs novas, então
   banco antes do front; o front atual funciona igual com o banco novo.

## Riscos e o que fazer

- Sem a permissão marcada o item não aparece; a permissão é concedida na criação a quem já podia
  "Cancelar movimento" (pode ser desmarcada em Perfis de Acesso).
- A ação não desfaz: movimento cancelado e NF excluída não voltam. A reversão abaixo só remove a ação.
- Mercadoria já conferida continua fisicamente na doca; nenhuma tarefa é criada para ela.
- Se algo der errado no banco: `99_reversao.sql` (ensaiada no QA em 01/12; o seed volta ao hash
  `05ceaaeb…`) e reverter o merge na `main`.

## Testes

- QA (`pwynobnbftqcqygjtrdk`), como usuário `authenticated`, em bloco desfeito no fim:
  movimento com armazenagem parcial bloqueado na prévia e na execução; usuário sem permissão →
  `ACAO_SEM_PERMISSAO`; item com `qtd_armazenada` → bloqueado; sem motivo → recusado; movimento real
  gerado e liberado para conferência (3 tarefas) → cancelado, tarefas canceladas com origem e usuário,
  atribuições encerradas, NF em 99 com quem/motivo/observação, ocorrência EXCLUSAO_DOCUMENTO, log de
  exclusão, `id_map` removido; segunda chamada → já cancelado.
- Frontend: vitest 263/263, build ok, design:check sem piora, tsc sem erro novo.

## Registro

| Horário (Fortaleza) | Passo | Resultado |
|---|---|---|
| 01/12 ~10:20 | QA: migration aplicada; bateria acima | todos ok |
| 01/12 ~10:30 | QA: reversão ensaiada e migration reaplicada | ok; hashes QA = produção |
| 01/12 10:36 | Fase 0 (foto produção) | seed `05ceaaeb…` ok; nada da ação existia; última migration 20261129164005; 17 perfis com Cancelar; 487 movimentos ativos; 144 NFs em 99 |
| 01/12 10:37 | Fase 1: `apply_migration` | ok, registrada como 20261201133757 |
| 01/12 10:38 | Verificação | 3 funções SECURITY DEFINER; análise sem grant para `authenticated`, RPCs sem `anon`; 6 módulos (1 por tenant); 17 perfis com a ação nova (= 17 com Cancelar); movimentos ativos e NFs em 99 iguais à foto |
| 01/12 10:38 | Advisors de segurança | só +2 esperados (as RPCs novas); `anon` sem mudança |
| 01/12 10:39 | Fumaça em produção (só prévia, leitura) | MOV-670 (Lib. Armazenagem) liberado, 3 itens conferidos, 3 tarefas a cancelar; MOV-841 (Armazenagem parcial) bloqueado; outro tenant → "Movimento não encontrado" |

Hashes em produção depois do deploy: seed `9ec46ced…`, análise `6bf2fccb…`, prévia `3ed6a561…`,
execução `e75adec5…`.
