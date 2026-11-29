# Inventário · Onda 1 de correções (contagem e status)

Correções dos pontos 1 a 5 do levantamento "Correções pré-integração" (29/11/2026), feitas antes
da integração do inventário com o ERP. Risco: alto (mexe em contagem e em ajuste de estoque).

## O que muda

| # | Antes | Depois |
|---|---|---|
| 1 | O coletor dizia se era a 1ª, 2ª ou 3ª contagem; "não contado" valia 0 | O servidor decide; contagem fora de hora → `CONTAGEM_DESATUALIZADA` |
| 2 | Reenvio (clique duplo, offline) gravava de novo; aceitava contagem em item encerrado | Chave de operação (`p_id_operacao`) devolve o resultado já gravado; item encerrado → `TAREFA_JA_CONCLUIDA` |
| 3 | Abrir a lista da 2ª/3ª contagem reabria inventário finalizado ou pausado | Lista vazia fora de contagem; status só sai de CRIADO ou AGUARDANDO_RECONTAGEM |
| 4 | "Liberar"/"Pausar" gravavam status direto na tabela | `rpc_inventario_alterar_status` (PAUSAR, RETOMAR, FINALIZAR) + gatilho que recusa transição fora da regra; histórico em `inventario_evento` |
| 5 | Três contagens diferentes: sem ajuste e sem resolução; inventário finalizava assim mesmo | `rpc_inventario_resolver_divergencia` (quantidade final + motivo); inventário só finaliza sem divergência aberta |

Também muda: tarefa CANCELADA passa a contar como encerrada para finalizar o inventário.

## Ordem de aplicação

Banco (nesta ordem), depois o frontend:

1. `migrations/20261129130000_inventario_onda1_base.sql`
2. `migrations/20261129130100_inventario_onda1_status.sql`
3. `migrations/20261129130200_inventario_onda1_contagem.sql`
4. `migrations/20261129130300_inventario_onda1_divergencia.sql`
5. Frontend: `InventarioPage`, `InventarioItensPage`, coletor (`InventarioProdutoPage`, `InventarioLivreProdutoPage`), `useOfflineSync`, `errorMapper`, `inventarioOperacao`.

O frontend antigo continua funcionando com o banco novo (os parâmetros novos têm default), exceto
"Liberar/Pausar" da web, que passa a ser recusado pelo gatilho quando tentar uma transição proibida.
Por isso o banco vai primeiro e o frontend logo em seguida.

## Antes de publicar em produção

- Decidir com cada cliente o destino dos 12 inventários abertos (aba "Correções pré-integração").
  O gatilho não impede nenhuma das ações recomendadas lá (finalizar continua permitido).
- O inventário 60 (corelogitrack, reaberto) continua EM_CONTAGEM com 1 divergência: depois da
  publicação, resolver pela tela e ele finaliza sozinho.

## Testes

- QA × produção: as funções trocadas eram idênticas nos dois projetos antes da aplicação.
- Bateria `qa_teste_inventario_onda1.sql` → `SELECT qa.fn_teste_inventario_onda1();` (só QA).

## Reversão

`99_reversao.sql`: recria as três funções antigas a partir de `integracao.bkp_funcao_definicao` e
remove o que a Onda 1 criou. Ajustes feitos por resolução de divergência continuam no estoque.

## Registro

| Data | Ambiente | O quê | Resultado |
|---|---|---|---|
| 29/11/2026 | QA (`pwynobnbftqcqygjtrdk`) | Migrations 1 a 4 aplicadas | OK |
| 29/11/2026 | QA | `qa.fn_teste_inventario_onda1()` | 16 casos, 0 falhas |
| 29/11/2026 | QA | Reversão executada dentro de transação desfeita | 3 funções restauradas, hashes iguais aos de produção |
| 29/11/2026 | QA | Chamada como `authenticated` (RLS) | Sessão ok; `inventario_operacao` e auxiliares bloqueadas |
| 29/11/2026 | Local | `tsc`, `vitest` (657 testes), `vite build` | OK (2 erros de tipo pré-existentes em `transferenciaService.test.ts`) |
| — | Produção | — | Não aplicado |
