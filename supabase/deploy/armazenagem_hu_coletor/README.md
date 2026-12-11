# Armazenagem de entrada com HU (coletor) — 09/12/2026

Plano aprovado pelo dono em 09/12/2026 (doc "Plano · Armazenagem de entrada com HU (coletor)", decisões 1 a 7).

## O que muda

- **Movimento na armazenagem** (`rpc_coletor_armazenagem_movimento`): separa o recebimento em HUs (vão inteiras
  para um pulmão livre) e itens soltos (só a quantidade fora de HU, vão para o picking do produto). Já traz os EANs
  para a leitura sem sinal.
- **Pulmão sugerido** (`rpc_coletor_hu_armazenagem.destino`): até 3 pulmões que comportam a HU, na ordem
  medidas conhecidas → mesmo produto → mesma curva → perto do picking → menor sobra. O 1º fica reservado para o
  operador por 10 min (`armz_reserva_endereco`). Sem pulmão que comporte: "Sem pulmão livre" e o operador lê
  qualquer pulmão válido (decisão 6).
- **Conferir o endereço lido** (`rpc_coletor_armz_hu_conferir_endereco`, não grava): pulmão confere posição livre
  (`total_pallet` = nº de HUs, vazio = 1; estoque solto e reserva de outra HU contam — decisão 2), estrutura
  (pallet só em porta pallet, blocado e drive-in; caixa/volume também em porta pallet — decisão 3), tamanho
  (`endereco.tamanho_max_hu`, campo novo — decisão 4), altura, peso e m³ quando cadastrados. Endereço diferente do
  sugerido é aceito e fica no histórico (decisão 5).
- **HU no picking** (decisão 1): só vão os itens cujo picking é aquele endereço, até o máximo. Tudo cabe → HU
  encerrada (DESCARTADA); só parte → HU DESMONTADA e o resto vira item solto do movimento.
- **Listas** (`rpc_coletor_armazenagem_listar_movimentos`, `rpc_coletor_armazenagem_dashboard`): novas colunas
  `hus_pendentes` e `itens_soltos`; o painel passou a checar o tenant (`assert_tenant_access`) e a somar o executado
  pela tarefa. **Destino do item** (`rpc_coletor_armazenagem_destino`): desconta o que está em HU (`tarefa.em_hu`) e
  indica o pulmão para a parte que vai ao pulmão (`pulmao.sugerido`, `recomendacao.pulmao_endereco`).

## Arquivos

| Ordem | Arquivo | QA |
|---|---|---|
| 1 | `migrations/20261209170000_armz_hu_base.sql` | aplicado em 09/12/2026 (`armz_hu_base`) |
| 2 | `migrations/20261209170100_armz_hu_rpcs.sql` | aplicado em 11/12/2026 (`armz_hu_rpcs`) |
| 3 | `migrations/20261209170200_armz_hu_destino_listas.sql` | aplicado em 11/12/2026 (`armz_hu_destino_listas`) |
| — | `qa_teste_armazenagem_hu.sql` | bateria `qa.fn_teste_armazenagem_hu()` — **só QA**; 11/12/2026: 15/15 ok |
| — | `99_reversao.sql` | definições antigas copiadas do QA antes dos itens 2 e 3 |

Frontend: `ArmazenagemMovimentoPage` (rota `/coletor/armazenagem/itens` da entrada; cancelamentos seguem em
`ArmazenagemItensPage`), `ArmazenagemHUPage` reescrita, painel e lista de movimentos com "N HUs · N itens soltos",
pulmão indicado na execução do item e campo "Maior HU aceita" no cadastro de endereços.

## Histórico no QA

- 11/12/2026: antes de aplicar a parte 3, o destino (`rpc_coletor_armazenagem_destino`) já tinha mudado no QA pela
  release de vários pickings (20261210170100, também em produção). A parte 3 foi refeita sobre essa versão
  (mantém `OUTRO_PICKING`, `quantidade_outro_picking` e os endereços `NAO_MAPEADO`) e o `99_reversao.sql` volta para ela.
- Destino, lista de movimentos e painel passaram a `SECURITY DEFINER`: usam `_fn_armz_qtd_em_hu`/`_fn_armz_sugerir_pulmao`,
  fechadas ao `authenticated`; a checagem de tenant (`assert_tenant_access`) continua no início das três.
- Bateria como o usuário Izaias (role authenticated): 15/15. Casos 14 (sem permissão) e 15 (outro tenant) rodaram na
  forma reduzida: o QA não tem usuário sem permissão de armazenagem nem movimento/HU de outro tenant. Nada ficou gravado
  (pulmões QA-PUL-*, picking de teste e reservas desfeitos; HU-000000113/114 seguem Fechadas).
- Avisos de segurança: só os de sempre (RPC executável pelo `authenticated`, como as outras 400; `armz_reserva_endereco`
  com RLS e sem política, de propósito: só as funções gravam).

## Produção

Nada aplicado. Só com "pode aplicar em produção" do dono. Antes: conferir em produção (somente leitura) se as 5
funções antigas têm o mesmo corpo do QA e gerar o `99_reversao.sql` a partir da produção.
