# Inventário geral por endereço — banco

Plano aprovado em 29/11/2026 ("Plano contagem por endereço", aba do documento do inventário).
Vale para inventário **geral, por produto, por grupo e por subgrupo de produto** criado com uma
modalidade de apuração. Produto, grupo e subgrupo sempre nascem assim (padrão: contagem × saldo,
tolerância 0, outro operador reconta — plano "Rotativo · produto e grupo", aprovado em 29/11/2026).
Inventário sem modalidade (geral antigo, zona, endereço, rotativo por critério e os de produto/grupo
que já estavam abertos) continua no fluxo antigo, sem mudança.

### Escopo (produto, grupo, subgrupo)

- `_fn_inv_no_escopo` é a regra única de "produto no escopo" (geral = todos).
- Endereços a contar = só onde há saldo no WMS dos produtos do escopo, na ordem do percurso (picking mapeado sem saldo não entra; produto sem saldo não vira item a contar — achado no lugar entra como sobra, abrindo o endereço no coletor)
  (`_fn_inv_end_sugeridos`, `rpc_coletor_inventario_enderecos_a_contar`). Abrir endereço fora da
  lista é permitido, com aviso (`dados.fora_da_lista`): é assim que entra a sobra fora do lugar.
- A leitura recusa produto fora do escopo (`PRODUTO_FORA_DO_ESCOPO`); ao fechar o endereço só os
  produtos do escopo entram (os outros produtos do endereço não são zerados nem viram item).
- Sobreposição de inventários de atualização é checada por produto (escopo × escopo e escopo ×
  tarefas abertas do fluxo antigo). Um geral em apuração também bloqueia a criação de outro.
- `rpc_inventario_preview_escopo` dá a prévia da criação na web.

### Escopo (zona, endereço, rotativo) — desde 30/11/2026

Todo tipo novo nasce por endereço (contagem × saldo por padrão); o fluxo por tarefa fica só para os
inventários antigos ainda abertos.
- Zona e endereço limitam **endereços**: qualquer produto do endereço vale (como no geral) e endereço
  fora da zona ou do endereço escolhido é recusado ao abrir (`ENDERECO_FORA_DO_ESCOPO`).
- Rotativo limita **produtos**: os produtos do critério (saídas, cortes, cancelamentos, devoluções no
  período) são congelados na criação em `inventario_escopo_produto`; daí em diante funciona como o
  grupo (lista sugerida, sobra fora da lista com aviso, produto fora recusado). "Priorizar picking"
  põe os endereços de picking no começo da lista; "máximo de endereços por dia" não se aplica.
- `_fn_inv_endereco_no_escopo`, `_fn_inv_produto_no_escopo` e `_fn_inv_escopo_ok` são a regra única
  de endereço × produto no escopo (fechar, cobertura, sobreposição). Sobreposição entre inventários de
  atualização é checada por endereço × produto com saldo.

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
9. `migrations/20261130090800_inv_escopo_enum.sql` (sozinha: tipo `SUBGRUPO_PRODUTO`)
10. `migrations/20261130090810_inv_escopo_produto_grupo.sql` (escopo; confere o md5 de `fn_criar_inventario_v2` antes; troca por trecho com âncora conferida)
11. `migrations/20261130090820_inv_escopo_zona_endereco_rotativo.sql` (zona, endereço e rotativo no mesmo motor; troca por trecho com âncora conferida)
12. `migrations/20261130090830_inv_finalizar_sem_diferenca.sql` (encerrar sem diferença e sem saldo do escopo por contar já finaliza; "saldo não contado" vale para todo inventário por endereço)
13. `migrations/20261207090000_inv_acompanhamento.sql` (tela de acompanhamento: `rpc_inventario_acompanhamento`, situação FALTA_CONTAR na lista da apuração, mensagens do lote e Realtime em `inventario_endereco_rodada`)
14. `migrations/20261207090100_inv_finalizar_ao_decidir.sql` (a última decisão do supervisor — Aceitar ou Resolver item — finaliza o inventário quando nada mais está pendente e não há saldo do escopo sem contar; mensagem do ajuste em formato brasileiro)
15. `migrations/20261208090000_inv_controle_lote_validade.sql` (lote, validade e fabricação na apuração: motivo da diferença por produto, fila por produto, `rpc_inventario_resolver_produto` com linha nova de lote/validade, coletor recusa leitura sem os campos que o tipo de controle exige; coluna `inventario_endereco_item.origem`)

Depende das Ondas 1 e 2 do inventário. No QA foram aplicadas mais duas correções pequenas
(`inv_enderecos_fix_status_tarefa`, `inv_enderecos_fix_search_path`), já incorporadas aos arquivos
acima: em produção basta aplicar os quinze arquivos, na ordem. O 13º depende do pacote `inventario_erp` (usa `inventario_integracao` e `_fn_inventario_erp_elegivel`): aplique aquele pacote antes.

## Teste (só QA)

`qa_teste_inventario_geral_enderecos.sql` cria `qa.fn_teste_inventario_geral_enderecos()`:
45 casos, todos com o papel `authenticated` e a sessão de usuários reais (supervisor e três
operadores do tenant corelogitrack; um usuário do qa-lms-alfa para o isolamento). Tudo é desfeito
no fim. Resultado em 30/11/2026: **45/45**; regressão Onda 1 **20/20** e Onda 2 **23/23**.

`qa_teste_inventario_escopo.sql` cria `qa.fn_teste_inventario_escopo()` (aplique depois do arquivo
acima, usa os ajudantes `qa._ie_*`): 13 casos de produto, grupo (auditoria) e subgrupo — sobra fora
do lugar, produto fora do escopo, endereço com outro produto, sobreposição, convivência com o fluxo
por tarefa, isolamento. Resultado em 30/11/2026: **14/14** (29/11: picking sem saldo fora da lista, caso 12b). As baterias das Ondas 1 e 2 criam o
inventário por produto "como antigo" (`qa._inv_como_legado`) para continuar testando o fluxo por tarefa.

`qa_teste_inventario_escopo_enderecos.sql` cria `qa.fn_teste_inventario_escopo_enderecos()`: 12 casos
de zona (lista só da zona, endereço fora recusado, qualquer produto vale, cobertura, sobreposição,
encerrar e finalizar), endereço (vazio recusado, outro endereço recusado) e rotativo (produtos
congelados, esperado no endereço, produto fora recusado, sobra fora da lista, sobreposição) e
isolamento, e o encerrar que já finaliza quando não há diferença (e não finaliza com endereço do escopo
sem contar). Resultado em 30/11/2026: **12/12**; regressão geral 45/45, escopo 14/14, Ondas 1 e 2 sem falhas.

`qa_teste_inventario_acompanhamento.sql` cria `qa.fn_teste_inventario_acompanhamento()` (usa os
ajudantes `qa._ie_*`): 10 casos da tela de acompanhamento — progresso e falta contar, lista Falta contar,
endereço aberto no coletor com operador e leituras, fila "Precisa de você" ordenada pelo valor em R$
(e pela rua), aceitar em lote e repetir (diz quem decidiu), para finalizar com saldo sem contar,
resultado do finalizado em unidades e R$, isolamento, Realtime e grants. Resultado em 07/12/2026:
**10/10**; regressão geral 45/45 (caso 18 passou a contar os endereços que faltam contar em "Todos"),
escopo, escopo por endereço, Ondas 1 e 2 e retorno do inventário ao ERP sem falhas.

Finalizar ao decidir (07/12/2026): casos 11 (aceitar a última diferença finaliza) e 12 (resolver o
último item divergente finaliza) na mesma bateria — **12/12**. Escopo caso 10 passou a esperar o
inventário finalizado já no aceite; as baterias das Ondas 1 e 2 também tiram do armazém, durante o
teste, inventários abertos "Em apuração". Regressão: geral 45/45, escopo 14/14, escopo por endereço
12/12, Onda 1 20/20, Onda 2 23/23, retorno ao ERP 9/9.

`qa_teste_inventario_controle.sql` cria `qa.fn_teste_inventario_controle()` (usa os ajudantes `qa._ie_*`):
12 casos de lote, validade e fabricação — campos obrigatórios no coletor (validade, lote, datas trocadas),
produto só por unidade ignora lote e datas, motivo VALIDADE / LOTE / QUANTIDADE com "de → para", fila por
produto, recusas do Resolver do produto (motivo, linha faltando, campos da linha nova, validade repetida,
linha de outro endereço, operador sem supervisão, outro cliente), resolver movendo o estoque entre
validades com linha nova do supervisor, resolver o último produto finaliza, acesso. Resultado em 08/12/2026:
**12/12**; regressão sem falhas (acompanhamento 12, geral 45, escopo 14, escopo por endereço 12, Ondas 1 e 2,
retorno ao ERP 9).

## Reversão

`99_reversao.sql` (recusa se houver inventário por endereço aberto). Testada em transação desfeita:
as funções voltam idênticas à cópia, nenhuma função nova fica, permissão de execução de
`fn_criar_inventario_v2` igual à anterior.

## Pendências conhecidas

- Tenant novo provisionado por `fn_provisionar_tenant_completo` não ganha o módulo
  "Inventário · Encerrar contagem": cai em Inventário · Alterar (mesma regra das outras ações).
  Rodar `fn_seed_permissao_inventario_encerrar_contagem(tenant)` depois do provisionamento.
- Leitura de HU dentro do endereço ainda não entra (as partes são por EAN, sem HU).
