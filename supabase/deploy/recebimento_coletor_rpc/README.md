# recebimento_coletor_rpc — RPCs do recebimento no coletor

Plano: "Plano · RPCs do recebimento no coletor" (aprovado em 09/12/2026).
Troca as gravações e leituras diretas das telas do recebimento por três RPCs.

## O que entra
| Arquivo | O que faz |
|---|---|
| `migrations/20261209120000_recebimento_coletor_rpc.sql` | Colunas `total_volume_conferido_por/_em/_operacao_id` em `movimento_entrada`; `_fn_recebimento_coletor_contexto`, `_fn_recebimento_status_texto`; `rpc_coletor_recebimento_iniciar`, `rpc_coletor_recebimento_confirmar_volumes`, `rpc_coletor_recebimento_resumo`; grants só para `authenticated`. |
| `migrations/20261209160000_recebimento_encerrar_hus.sql` | Ao finalizar a conferência, fecha as HUs Abertas com itens e descarta as vazias do recebimento (gatilho `trg_mov_entrada_encerrar_hus` em `conferencia_finalizada_em`). |
| `qa_teste_recebimento_coletor.sql` | Bateria `qa.fn_teste_recebimento_coletor()` (só QA). |
| `qa_teste_recebimento_encerrar_hus.sql` | Bateria `qa.fn_teste_recebimento_encerrar_hus()` (só QA). |
| `99_reversao.sql` | Remove as funções e as colunas. Volte o frontend junto. |

## Ordem
1. Migration (apply_migration).
2. Frontend com `recebimentoService` (mesma release: o frontend novo depende das RPCs; o antigo continua funcionando com o banco novo).
3. Conferir: advisors de segurança, uma conferência com volume e uma sem.

## Códigos
`SEM_SESSAO`, `SEM_PERMISSAO`, `MOVIMENTO_NAO_ENCONTRADO`, `MOVIMENTO_AGUARDANDO_LIBERACAO`,
`STATUS_NAO_PERMITE_CONFERENCIA`, `VOLUMES_INVALIDOS` (recusas, `sucesso=false`);
`CONFERENCIA_INICIADA`, `VOLUMES_CONFERIDOS`, `VOLUMES_JA_CONFIRMADOS`, `VOLUMES_DIVERGENTES`, `OK` (`sucesso=true`).

## QA
- 09/12/2026: migration aplicada no QA (pwynobnbftqcqygjtrdk).
- 09/12/2026: bateria `qa.fn_teste_recebimento_coletor()` no QA: 11 casos ok, 0 falhas (role authenticated com request.jwt.claims,
  conferente Izaias e segundo operador do tenant corelogitrack, movimentos 331 e 329). Conferido depois: nada ficou gravado.
- 09/12/2026: resumo ajustado no QA em dois passos (migrations recebimento_coletor_resumo_divergentes e
  recebimento_coletor_resumo_cego; o arquivo da migration já tem a versão final). totais.divergentes passa a contar os
  itens DIVERGENTE do movimento, inclusive os não lidos (movimento 331: 2), e a resposta não traz esperado, SKU
  divergente nem status DIVERGENTE (conferência cega). Bateria rodada de novo: 0 falhas.
- 09/12/2026: encerramento das HUs aplicado no QA (migrations recebimento_encerrar_hus e recebimento_coletor_resumo_hus).
  `qa.fn_teste_recebimento_encerrar_hus()`: 4 casos ok (resumo avisa 1 com itens + 1 vazia; finalizar fecha e
  descarta com evento; HU de fora intacta; finalizar de novo não repete). `qa.fn_teste_recebimento_coletor()` passou
  a pôr o movimento em EM_CONFERENCIA no arranjo (o 331 foi finalizado no teste do dono): 0 falhas.

Não aplicar em produção sem "pode aplicar em produção" do dono.
- 11/12/2026: contagem cega também nos volumes (decisão do dono): rpc_coletor_recebimento_confirmar_volumes não devolve
  mais `esperados` na divergência, só `contados` (migration recebimento_coletor_volumes_cego no QA; o arquivo da migration
  já tem a versão final). A tela de volumes divergentes mostra "Você informou N volumes". Bateria: 0 falhas.
- 11/12/2026: HU-000000112 (movimento 331, aberta antes da regra de encerrar HUs) fechada no QA por
  _fn_recebimento_encerrar_hus, com o mesmo evento da finalização (FECHADA, origem FINALIZAR_CONFERENCIA, em nome de quem finalizou).
- 11/12/2026: caixas + unidades no coletor. rpc_coletor_recebimento_resumo passa a trazer `fator_caixa` em itens e produtos
  (arquivo 20261209120000 já com a versão final; aplicado no QA por troca de trecho) e a nova migration
  `20261211180000_recebimento_fator_caixa.sql` acrescenta `fator_caixa` em fn_conferencia_buscar_produto_por_barcode
  (função que já existe em produção: guardar o corpo atual no snapshot antes do deploy). Bateria do recebimento: 0 falhas.
