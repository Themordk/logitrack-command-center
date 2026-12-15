# Zerar item no inventário livre (15/12/2026)

No inventário livre, ler um produto com quantidade 0 quer dizer "o produto não está neste endereço".
Ao fechar o endereço, todas as linhas de saldo dele ali fora de HU vão para 0 (todos os lotes e
validades); o resto não muda. Plano aprovado pelo dono em 15/12/2026 (doc "Plano · Zerar item no
inventário livre", decisões nas recomendações).

## Regra

| Situação | Ao fechar o endereço |
|---|---|
| Produto lido com 0 | Todas as linhas dele no endereço fora de HU vão para 0 |
| Produto com lote/validade lido com 0 | Todos os lotes e validades vão para 0; o operador não informa lote nem datas |
| Saldo do produto em HU no endereço | Não muda |
| Produto sem saldo lido com 0 | Item registrado com 0; nenhum ajuste |
| 0 e quantidade do mesmo produto no mesmo endereço aberto | Segunda leitura recusada (`PRODUTO_LIDO_COM_ZERO` / `PRODUTO_JA_CONTADO`) |
| Zero repetido | Devolve a mesma leitura |
| Livre de auditoria | Registra 0; estoque não muda |
| Outros tipos de inventário | Continuam recusando 0 (`QUANTIDADE_INVALIDA`) |

## O que entra

| Arquivo | O que faz |
|---|---|
| `migrations/20261215100000_inv_livre_zerar.sql` | Coluna `inventario_contagem_parte.zerado` e regra da tabela (0 só com `zerado`); `rpc_coletor_inventario_endereco_parte` aceita 0 no livre; `_fn_inv_end_fechar_rodada` zera as linhas fora de HU do produto zerado; `rpc_coletor_inventario_endereco_resumo` e `rpc_inventario_apuracao_endereco` devolvem `zerado` |

Âncoras (8) conferidas uma vez no QA e na produção em 15/12/2026. Marcador `/* inv_livre_zero */`.

Frontend (ramo `feat/inventario-livre-zerar`): na contagem do endereço do livre, 0 troca o botão
para "Zerar produto" e abre a confirmação presa à base; sem lote nem datas; o produto aparece com o
selo "Zerado" (warning) e a leitura "Lido com 0", com Desfazer. Fora do livre, 0 continua sem
registrar. A apuração na web mostra "Zerado na leitura". Novos códigos no errorMapper e na lista de
recusas definitivas da fila sem sinal.

## O que não entra

- `qa_teste_inventario_livre_zerar.sql` (bateria `qa.fn_teste_inventario_livre_zerar`, só QA).

## Fases

1. Fase 0 — `00_foto_pre_deploy.sql` em produção (4 funções; `ok_*` = true).
2. Fase 1 — a migration por `apply_migration`.
3. Verificação — `98_verificacao_pos_deploy.sql` e advisors de segurança.
4. Fase 2 — merge do PR na `main`. Com o banco novo e o front antigo, nada muda para o operador
   (o coletor antigo não envia 0).

Reversão: `99_reversao.sql` (recusa com leitura zero em endereço aberto).

## Testes no QA (15/12/2026)

`qa.fn_teste_inventario_livre_zerar()` como usuário autenticado: **9/9**. `qa.fn_teste_inventario_livre()`: **10/10**.

| Caso | Resultado |
|---|---|
| Z1 A 8 lido com 0 = 0, B 5 não lido = 5, resumo marca zerado, saída de 8 | ok |
| Z2 Lotes L1 = 5 e L2 = 3 lidos com 0 sem lote: os dois = 0 | ok |
| Z3 Solto 4 + HU 10, lido com 0: solto = 0, HU = 10 | ok |
| Z4 Produto sem saldo lido com 0: nenhum ajuste, 1 item com 0 | ok |
| Z5 0 depois 3 e 3 depois 0: recusados com o código certo | ok |
| Z6 Lido com 0 e desfeito: saldo 8 | ok |
| Z7 Zero repetido: mesma leitura; mesmo id de operação = reprocessado | ok |
| Z8 Auditoria: contado 0, estoque 8 | ok |
| Z9 Inventário por endereço recusa 0; livre recusa negativo | ok |

Frontend: vitest 1100/1100; `tsc` só com os 2 erros antigos; build ok; `design:check` sem mudança.

## Registro

Produção, 15/12/2026, aprovado pelo dono às 07:24 (Fortaleza), depois do teste dele no link de prévia.

| Hora (UTC) | Passo | Resultado |
|---|---|---|
| 10:24 | Fase 0 · foto | 4 funções em `deploy_inventario_livre_zerar.funcao`; sem marcador; sem coluna; regra antiga presente; 107 leituras; 2 endereços abertos; última migration 20261214160018 |
| 10:24 | `inv_livre_zerar` | ok (8 âncoras uma vez) |
| 10:25 | 98 · verificação | coluna e regra nova ok; regra antiga removida; 4 funções com marcador; 0 leituras zero; migration registrada |
| 10:25 | Comparação com o QA | 4 funções iguais (sem contar comentários) |
| 10:25 | Advisors de segurança | nada sobre os objetos da release |
| 10:25 | Frontend | PR #95 na `main` (b36d3700); Vercel `dpl_CQgfCXmFy6bJKfPmoaNtLPdyFaqM` READY |

Limpeza: o schema `deploy_inventario_livre_zerar` pode sair a partir de 29/12/2026 sem incidente, com aprovação do dono.
