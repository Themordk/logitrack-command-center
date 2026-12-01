# Release — Cancelar onda e excluir pedidos

Nova ação no menu da onda (Operação › Ondas de Carregamento): cancela a onda e exclui (status 99)
os pedidos dela numa transação só, liberando a reimportação do ERP. Só para onda **CRIADA** ou
**LIBERADO** (na tela "Liberada") e sem item separado. Plano aprovado pelo dono em 01/12/2026, com
as decisões: cancelar os volumes junto, corte não bloqueia, permissão para quem já pode
"Cancelar onda".

**Situação: aplicada em produção em 01/12/2026 (aprovação do dono: "Pode aplicar").**

## O que entra

| Bloco | Camada | Conteúdo |
|---|---|---|
| A | Banco | `supabase/migrations/20261201180000_onda_cancelar_excluir_documento.sql`: seed da permissão, `_fn_onda_canc_excl_analise`, `rpc_onda_cancelar_excluir_previa`, `rpc_onda_cancelar_excluir` |
| B | Frontend | Diálogo comum `CancelarExcluirDialog` (a entrada passa a usá-lo, mesmo comportamento), `CancelarExcluirPedidosDialog`, `ondaCancelarExcluirService`, item no menu da onda, códigos `CANC_EXCL_ONDA_*` |
| C | Frontend | Correção do "Cancelar onda" atual: a função responde `{success, message}` e a tela lia `{sucesso}`, mostrava erro mesmo cancelando e exibia JSON cru. Agora fecha, avisa e atualiza a lista |

Não entra: Edge Function nenhuma; nenhum dado alterado na publicação.

## Regras (só no banco)

Bloqueia quando: onda fora de CRIADA/LIBERADO; item separado (`qtd_separada`, execução SEP/SEP-AUT
concluída ou com coleta pendente com quantidade, saída no ledger **não estornada**); execução em
andamento/pausada; onda em carga ativa; volume expedido; pedido cancelado (9); pedido em outra onda ativa.

Achado do QA: onda com **separação limpa** tem a saída no ledger e o estorno (tipo 99,
`LIMPEZA_SEPARACAO_ITEM`). A primeira versão bloqueava essas ondas; corrigido para usar
`_fn_execucao_saldo_a_estornar` (só conta saída que não voltou). Em produção há 6 ondas assim
(5 CRIADA, 1 LIBERADO).

## Ordem

1. Fase 0 — `00_foto_pre_deploy.sql` (todos os `*_ok` = true).
2. Fase 1 — banco: a migration do bloco A.
3. Verificação — `98_verificacao_pos_deploy.sql` + advisors de segurança (esperado: só +2 em
   `authenticated_security_definer_function_executable`, as duas RPCs novas) + fumaça só com a prévia.
4. Fase 3 — frontend: merge na `main`. O front atual funciona igual com o banco novo.

## Riscos

- A ação não desfaz: onda cancelada, pedido excluído e volume cancelado não voltam. A reversão só remove a ação.
- Etiquetas de volume já impressas continuam fisicamente na caixa; a janela lista os volumes que serão cancelados.
- Pedido que já enviou eventos ao ERP: a janela avisa para conferir o ERP depois.
- Saldo: não há reserva gravada; ao cancelar as tarefas de separação o saldo volta a ficar livre.

## Testes no QA (`pwynobnbftqcqygjtrdk`), como usuário `authenticated`, em bloco desfeito

| Teste | Resultado |
|---|---|
| Onda 2736 em separação | bloqueada na prévia e na execução (`CANC_EXCL_ONDA_STATUS`) |
| Usuário sem permissão | `ACAO_SEM_PERMISSAO` |
| Item com `qtd_separada` | `CANC_EXCL_ONDA_ITEM_SEPARADO` |
| Sem motivo | `CANC_EXCL_MOTIVO_OBRIGATORIO` |
| Onda 2735 (Liberada, separação limpa, 1 volume) | onda e itens cancelados; tarefa cancelada com `CANCELAR_ONDA_EXCLUIR_DOCUMENTO`; atribuições encerradas; VOL-000145 em `volume_expedicao_cancelado` com motivo, usuário e ocorrência; pedido 99 / etapa `excluido`; ocorrência #253; log de exclusão; `id_map` removido |
| Onda nova gerada (CRIADA) | cancelada; pedido 99 / `excluido` |
| Repetir | `CANC_EXCL_ONDA_CANCELADA` |
| Reversão (em bloco desfeito) | 3 funções e módulo removidos; seed volta a `9ec46ced…`; ação da entrada intacta |

Frontend: vitest 269/269, build ok, design:check sem piora, tsc sem erro novo.

## Registro

| Horário (Fortaleza) | Passo | Resultado |
|---|---|---|
| 01/12 ~14:45 | QA: migration aplicada | ok; funções idênticas ao arquivo (md5 do corpo) |
| 01/12 ~14:48 | QA: bateria | falhou na 2735 (separação limpa) → regra do ledger corrigida, reaplicada, bateria completa ok |
| 01/12 ~14:50 | QA: ensaio da reversão | ok |
| 01/12 14:52 | Leitura da produção | seed `9ec46ced…`; 158 ondas CRIADA/LIBERADO (1 com volume); 17 perfis com Cancelar onda |

Hashes esperados em produção depois do deploy (iguais ao QA): seed `0648159b…`, análise `b213e36d…`,
prévia `b34eaaf1…`, execução `b9f4b132…`.
| 01/12 14:55 | Aprovação do dono | "Pode aplicar" |
| 01/12 14:56 | Fase 0 (foto produção) | todos `*_ok` = true; seed `9ec46ced…`; 158 ondas CRIADA/LIBERADO; 17 perfis; 846 ondas canceladas; 308 pedidos 99; 0 volumes cancelados. Migrations de outra frente entre as duas releases (plano de performance: 20261201170206…170956); a única que toca ondas é `backoff_liberacao_automatica_onda` (cron só pega CRIADA e limpa o backoff de onda que saiu de CRIADA) — compatível |
| 01/12 14:59 | Fase 1: `apply_migration` | ok, registrada como 20261201175915 |
| 01/12 15:00 | Verificação | hashes = QA (seed `0648159b…`, análise `b213e36d…`, prévia `b34eaaf1…`, execução `b9f4b132…`); análise sem grant para `authenticated`, RPCs sem `anon`; 6 módulos (= 6 tenants com a tela); 17 perfis com a ação; ação da entrada intacta; contagens iguais à foto |
| 01/12 15:00 | Advisors de segurança | só +2 esperados (360 → 362, as RPCs novas); `anon` sem mudança |
| 01/12 15:01 | Fumaça (só prévia) | onda 1003 (Liberada, VOL-000040) liberada; onda 2059 (CRIADA, separação limpa) liberada; onda 960 (em separação) bloqueada; outro tenant → não encontrada |
