# Quantidade inteira para produto sem peso variável (11/12/2026)

Decisão do dono: produto que não tem **Peso variável** no cadastro não pode receber quantidade fracionada em nenhuma
movimentação. Produto controlado por **METROS** também aceita fração (é medida, não contagem).

## O que faz

| Arquivo | O que faz |
|---|---|
| `migrations/20261211190000_quantidade_inteira.sql` | `_fn_produto_aceita_fracao` (peso variável ou METROS); gatilho `trg_tarefa_execucao_000_quantidade_inteira` em `tarefa_execucao` que recusa fração com `{codigo: QUANTIDADE_FRACIONADA, mensagem}`; `rpc_coletor_armazenagem_destino.produto` ganha `aceita_fracao` (troca de trecho com conferência) |
| `qa_teste_quantidade_inteira.sql` | **Só QA.** Bateria `qa.fn_teste_quantidade_inteira()` (usa a massa de `abastecimento_hu/qa_teste_abastecimento_hu.sql`) |

O abastecimento leva `aceita_fracao` no item pela própria função `_fn_abast_item_json` (pacote `abastecimento_hu`, arquivo
20261211170300). A busca do produto da conferência já devolve `peso_variavel` e `tipo_controle`.

Por que um gatilho: conferência de entrada (`finalizar_conferencia_entrada_item`), armazenagem (`finalizar_armazenagem`,
`finalizar_armazenagem_cancelamento`), abastecimento (`_fn_abast_entregar`, usado pela tela nova e pela antiga) e as
demais tarefas gravam a quantidade em `tarefa_execucao`. Uma trava ali cobre todos os caminhos, inclusive a fila sem
conexão e chamadas diretas à API. Antes do gatilho, nenhuma dessas funções conferia fração.

## Antes de aplicar em produção

- Conferir que não há execução fracionada de produto sem peso variável (no QA: 0):
  `SELECT count(*) FROM tarefa_execucao te JOIN tarefa t ON t.id = te.tarefa_id JOIN produto p ON p.id = t.produto_id
   WHERE NOT COALESCE(p.peso_variavel, false) AND p.tipo_controle::text <> 'METROS' AND te.quantidade_executada <> trunc(te.quantidade_executada);`
  (o gatilho só olha linhas novas ou com quantidade alterada; as antigas ficam como estão).
- Guardar o corpo atual de `rpc_coletor_armazenagem_destino` no snapshot para a reversão.

## Reversão

`DROP TRIGGER trg_tarefa_execucao_000_quantidade_inteira ON public.tarefa_execucao;` e recriar
`rpc_coletor_armazenagem_destino` pelo snapshot (a chave `aceita_fracao` a mais não atrapalha telas antigas).

## QA (11/12/2026)

- `qa.fn_teste_quantidade_inteira()`: **3/3** — gatilho (fração recusada; inteiro, peso variável e METROS aceitos),
  abastecimento (entregar 1,5 recusa; com peso variável aceita; item traz `aceita_fracao`) e conferência de entrada
  (1,5 recusa com `QUANTIDADE_FRACIONADA`; 2 registra), como usuário autenticado, tudo desfeito.
- Regressão: abastecimento 20/20, telas do abastecimento 2/2, recebimento no coletor, armazenagem com vários pickings,
  leituras da armazenagem, HU e montagem de pallet sem falhas. `fn_teste_recebimento_encerrar_hus` depende da
  HU-000000112 aberta, que foi fechada a pedido do dono: falha por massa, não pela regra.
