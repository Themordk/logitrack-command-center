# Inventário geral por endereço — banco

Plano aprovado em 29/11/2026 ("Plano contagem por endereço", aba do documento do inventário).
Vale só para inventário **GERAL criado com uma modalidade de apuração**. Inventário geral sem
modalidade (os antigos) continua na contagem livre, sem mudança.

## Como funciona

- O operador **abre um endereço** no coletor, lê os produtos (o mesmo produto pode ser lido em
  várias **partes**, que somam) e **fecha o endereço**. Um endereço por operador e um operador por
  endereço. Endereço fechado não abre de novo ("já está fechado para contagem").
- Enquanto está aberto, o endereço fica `BLOQUEADO_INVENTARIO` (inventário de atualização); volta
  a `OCUPADO`/`LIVRE` quando o endereço termina.
- No fechamento, cada endereço × produto × lote × validade × HU vira um item (tarefa). Produto com
  saldo que não foi lido vale **zero**. Contagem às cegas: o coletor nunca recebe o saldo.
- Modalidades (`inventario.modalidade_apuracao`, definida na criação e imutável):

  | Modalidade | 1ª contagem | 2ª | 3ª |
  |---|---|---|---|
  | `SALDO` (contagem × saldo) | bate com o saldo (± tolerância) = final; senão vai ao supervisor | supervisor pede: bate com o saldo ou com a 1ª = final; senão supervisor | bate com saldo, 1ª ou 2ª = final; senão supervisor resolve |
  | `CONTAGENS` (contagem × contagem) | sempre pede a 2ª | igual à 1ª = final; senão 3ª automática | igual à 1ª ou à 2ª = final; senão supervisor |
  | `UNICA` | o contado é o final | — | — |

- Tolerância (`tolerancia_pct`, `tolerancia_unidades`, padrão 0) vale para SALDO e CONTAGENS.
- Recontagem por outro operador, salvo `permite_mesmo_operador_recontagem` (o supervisor muda com
  o inventário aberto; fica no histórico).
- "Encerrar contagem do inventário" (permissão **Inventário · Encerrar contagem**) leva para
  `EM_APURACAO`; só com nenhum endereço aberto. Finalizar o inventário por endereço só a partir de
  `EM_APURACAO`.
- Em `EM_APURACAO`, `rpc_inventario_alterar_status(…, 'RETOMAR')` (permissão Inventário · Liberar)
  devolve o inventário para `EM_CONTAGEM` sem finalizar e limpa `contagem_encerrada_em/por`: os
  operadores voltam a abrir endereços; concluídos e decisões já tomadas continuam valendo.
- O supervisor abre um endereço na web pelo código (`rpc_inventario_endereco_supervisor_abrir`,
  permissão Supervisão; `p_abrir = false` só confere e mostra o saldo). A contagem fica com o
  usuário dele e segue a mesma regra do coletor (`_fn_inv_end_abrir_rodada`, usada pelas duas RPCs).
  Na lista ele fecha a própria contagem: `FECHAR` sem motivo (segue a regra) ou `FECHAR_ACEITAR`
  com motivo (o que foi lido — inclusive nada — vira o saldo na hora). `FECHAR_ACEITAR` só aceita o
  que a regra mandou para o supervisor; na contagem × contagem a recontagem continua obrigatória.
- O ajuste de estoque sai quando o valor final é decidido (mesmo motor de sempre:
  `processar_movimento_estoque`, uma vez por item).

## RPCs

Coletor (permissão `coletor.inventario`): `rpc_coletor_inventario_enderecos_situacao`,
`rpc_coletor_inventario_endereco_abrir`, `rpc_coletor_inventario_endereco_parte` (aceita fila sem
sinal: `p_id_operacao`), `rpc_coletor_inventario_endereco_desfazer_parte`,
`rpc_coletor_inventario_endereco_resumo`, `rpc_coletor_inventario_endereco_fechar`,
`rpc_inventario_encerrar_contagem` (também da web).

Web (ler = Inventário · Ver; agir = Inventário · Supervisão): `rpc_inventario_apuracao`,
`rpc_inventario_apuracao_endereco`, `rpc_inventario_apuracao_decidir` (ACEITAR / RECONTAR; sem
lista = todos em apuração), `rpc_inventario_endereco_supervisor` (FECHAR / DESCARTAR / REABRIR),
`rpc_inventario_config_recontagem`.

Alteradas: `fn_criar_inventario_v2` (+4 parâmetros com padrão), `rpc_inventario_alterar_status`,
`rpc_inventario_resolver_divergencia`, `_fn_inventario_transicao_permitida`, `_fn_inventario_fechar`;
contagem livre, contagem por tarefa e zerar em lote recusam inventário por endereço
(`CONTAGEM_POR_ENDERECO`).

## Ordem de aplicação

1. `migrations/20261130090000_inv_enderecos_enum.sql` (sozinha: valor novo do enum)
2. `migrations/20261130090100_inv_enderecos_estrutura.sql`
3. `migrations/20261130090200_inv_enderecos_coletor.sql`
4. `migrations/20261130090300_inv_enderecos_supervisor.sql` (confere o md5 das duas funções da Onda 2 antes)
5. `migrations/20261130090400_inv_enderecos_criacao.sql` (troca por trecho, com âncora conferida)
6. `migrations/20261130090500_inv_enderecos_permissao.sql`
7. `migrations/20261130090600_inv_enderecos_web.sql` (lista com a modalidade; itens devolvem a modalidade)
8. `migrations/20261130090700_inv_coletor_lista_cards.sql` (dados dos cards da lista do coletor: execução, escopo, andamento — sem saldo)

Depende das Ondas 1 e 2 do inventário. No QA foram aplicadas mais duas correções pequenas
(`inv_enderecos_fix_status_tarefa`, `inv_enderecos_fix_search_path`), já incorporadas aos arquivos
acima: em produção basta aplicar os seis arquivos.

## Teste (só QA)

`qa_teste_inventario_geral_enderecos.sql` cria `qa.fn_teste_inventario_geral_enderecos()`:
45 casos, todos com o papel `authenticated` e a sessão de usuários reais (supervisor e três
operadores do tenant corelogitrack; um usuário do qa-lms-alfa para o isolamento). Tudo é desfeito
no fim. Resultado em 30/11/2026: **45/45**; regressão Onda 1 **20/20** e Onda 2 **23/23**.

## Reversão

`99_reversao.sql` (recusa se houver inventário por endereço aberto). Testada em transação desfeita:
as funções voltam idênticas à cópia, nenhuma função nova fica, permissão de execução de
`fn_criar_inventario_v2` igual à anterior.

## Pendências conhecidas

- Tenant novo provisionado por `fn_provisionar_tenant_completo` não ganha o módulo
  "Inventário · Encerrar contagem": cai em Inventário · Alterar (mesma regra das outras ações).
  Rodar `fn_seed_permissao_inventario_encerrar_contagem(tenant)` depois do provisionamento.
- Leitura de HU dentro do endereço ainda não entra (as partes são por EAN, sem HU).
