# Abastecimento · desempenho da sugestão (`_fn_abast_sugerir`)

Correção pós-release `estoque-operacao` (13/12/2026). Só troca o corpo de uma função interna; não muda tabela, índice nem permissão.

## Problema
No cliente com 8.188 pickings (3.334 abaixo do mínimo, nenhum pulmão), `rpc_abastecimento_necessidades` levava 55 s
e as telas param em 8 s. Duas partes da função custavam quase tudo:

| Trecho | Antes | Depois |
|---|---|---|
| Fator da caixa: uma consulta em `produto_embalagem` (153 mil linhas, sem índice que sirva) por picking | ~41 s | uma consulta agrupada (CTE `fat`) |
| Soma dos máximos do produto (preventivo): subconsulta linha a linha | ~9,6 s | soma em janela |

A regra não muda: fator = maior `fator` de embalagem ativa > 1, senão `produto.fator_caixa`, senão 1.

## Conferência feita
- Produção, cópia temporária (`pg_temp`, transação desfeita): saída idêntica à da função atual em 4 cenários
  (cliente grande e cliente que usa abastecimento, corretivo e preventivo). Corretivo do cliente grande: 54,0 s → 0,9 s;
  preventivo: 11,6 s → 0,3 s.
- QA, aplicada: 53 cenários (corretivo, preventivo e 51 reativos com quantidades 1, 7 e 50 em pickings com caixa)
  idênticos ao resultado guardado antes; baterias `qa.fn_teste_abastecimento_hu` (20 casos) e
  `qa.fn_teste_abastecimento_hu_telas` (2 casos) com 0 falhas.

## Aplicar em produção (só com o ok do dono)
1. `apply_migration` com `migrations/20261213230000_abast_sugerir_desempenho.sql` (nome `abast_sugerir_desempenho`).
   A guarda para se a função mudou desde a release.
2. `98_verificacao.sql` e o tempo de `rpc_abastecimento_necessidades` como usuário do cliente grande.
3. Reversão: `99_reversao.sql` (volta o corpo anterior).

## Registro
| Quando | Passo | Resultado |
|---|---|---|
| 13/12 22:50 | Teste em produção (cópia temporária) | 4 cenários iguais; 54 s → 0,9 s |
| 13/12 23:00 | QA | Aplicada; 53 cenários iguais; baterias 0 falhas; hash novo `6a988cef…` |
| 13/12 22:36 | Produção (ok do dono às 22:34) | Aplicada; hash `6a988cef…`, registrada, sem acesso de `anon`/`authenticated` |
| 13/12 22:38 | Tempos como usuário | Cliente grande: necessidades 0,76 s (antes 55 s), simulação 0,81 s, fila 0,74 s. Cliente que usa abastecimento: necessidades 0,11 s, simulação preventiva 0,12 s |
