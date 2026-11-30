# Inventário → ERP (retorno da contagem) — banco

Plano aprovado em 30/11/2026 (aba "Plano · Integração do inventário com o ERP" do documento do
inventário), com as recomendações D1–D8 e D5 = incluir o rotativo. ERP piloto (D7) ainda em aberto:
os testes usam o receptor de teste.

## O que entra

Vale para inventário **de atualização** criado com modalidade de apuração (contado por endereço) dos
tipos **produto, grupo de produto, subgrupo de produto e rotativo** — os que contam o produto inteiro
no armazém (`_fn_inventario_erp_elegivel`). Geral, zona, endereço e auditoria ficam fora nesta fase.

Ao virar **FINALIZADO**, o banco:
1. tira uma **foto** do resultado por produto em `inventario_erp_item` (uma linha por produto:
   saldo antes, contado, ajuste aplicado, saldo do WMS ao finalizar, endereços e por local) e o
   estado em `inventario_integracao` (`_fn_inventario_erp_montar`, uma vez só);
2. emite o evento de retorno **`inventario.finalizado`** (entidade `inventario`) pelo gatilho adiado
   `trg_zz_retorno_inventario` (roda no commit; sem fluxo ativo sai cedo; nunca bloqueia a operação).

### Produto íntegro × não enviado
Só vai ao ERP o produto que foi contado inteiro. Os demais ficam em `nao_enviados` com motivo:
`NAO_CONTADO`, `PENDENCIA_NA_APURACAO`, `AJUSTE_NAO_APLICADO`, `ENDERECO_SEM_CONTAGEM` (com os
endereços) e `PRODUTO_SEM_CODIGO_ERP`. Texto em `_fn_inventario_erp_motivo_texto`.

### Contexto do evento (`integracao.fn_retorno_contexto_inventario`)
- `inventario`: id, numero, descricao, tipo, escopo, execucao, modalidade, armazem{codigo_erp}, datas,
  finalizado_por, totais{produtos, a_enviar, ja_enviados, com_ajuste, entradas, saidas, nao_enviados}.
- `itens[]`: só íntegros e ainda pendentes/erro — chave `INV<numero>-<codigo_erp|sku>`, produto,
  saldo_antes, contado, ajuste, quantidade_ajuste, movimento (ENTRADA | SAIDA | SEM_DIFERENCA),
  saldo_wms_ao_finalizar, enderecos, por_local.
- `nao_enviados[]`: produto + motivo.

O envio é **em lote** (um envio com todos os itens, montado pelo nó "Montar payload" a partir de
`itens`): o nó "Dividir por item" ainda não existe no motor (catálogo `disponivel=false`). O
`retorno-dispatcher` não precisou de mudança.

### Situação da integração
- Gatilho `trg_zz_retorno_execucao_inventario` recalcula `inventario_integracao.status`
  (nao_enviado | pendente | integrado | erro | ignorado; execuções descartadas não contam) e marca
  cada item da execução como `enviado` ou `erro` (`_fn_inventario_marcar_itens`).
- Reenvio manual pelo caminho de sempre (`integracao_retorno_verificar_envio` →
  `integracao_retorno_executar`), que só aceita inventário FINALIZADO e reenvia só o que falta.
- Tela: `rpc_inventario_integracao(inventario)` (exige Visualizar em `web.atividades.inventario`) e a
  coluna `integracao_status` em `vw_inventario_lista`.

### Decisões registradas
- D8 (apagar movimentos de quantidade zero) **não** foi feito: `fn_pme_processar_inventario` usa esses
  movimentos como trava de idempotência.
- Lote vazio vira nulo e validade 1900-01-01 vira nula no contexto.

## Arquivos e ordem

Depende dos pacotes `inventario_geral_enderecos` (contagem por endereço, escopos) e do motor de
retorno ao ERP já publicado.

1. `migrations/20261201090000_inventario_erp_evento.sql` — entidade `inventario` nas CHECKs, evento no
   catálogo, tabelas, cálculo/foto, contexto, emissão, situação, RPC da tela, coluna da lista.
2. `migrations/20261201090100_inventario_erp_motor.sql` — guarda 6 funções do motor em
   `integracao.bkp_funcao_definicao` (motivo `Antes de inventario_erp`) e acrescenta o ramo
   `inventario` em `fn_retorno_contexto`, `integracao_retorno_contexto_documento`,
   `svc_atualizar_documento`, `integracao_retorno_verificar_envio`, `integracao_retorno_executar` e
   `integracao_retorno_documentos_recentes` (troca por âncora: falha se a âncora não existir).
3. `qa_teste_retorno_inventario.sql` — **só QA**. Bateria `qa.fn_teste_retorno_inventario()`.
4. `99_reversao.sql` — reversão completa.

## Validação em QA (30/11/2026)

- Funções no QA idênticas aos arquivos (md5 das 11 funções da migration 090000).
- `qa.fn_teste_retorno_inventario()`: 9 casos, 0 falhas — fluxo por grupo com itens e não enviados,
  erro → reenvio manual → sucesso, foto congelada após ajuste posterior, `ENDERECO_SEM_CONTAGEM`,
  auditoria não elegível, sem fluxo ativo não emite, isolamento entre tenants.
- Regressões com 0 falhas: `fn_teste_inventario_geral_enderecos`, `fn_teste_inventario_escopo`,
  `fn_teste_inventario_escopo_enderecos`, onda 1, onda 2 e `fn_teste_retorno_novos_eventos`.

## Produção

Ainda não aplicado. Só com "pode aplicar em produção". Antes: fechar ou cancelar os inventários
antigos que continuam abertos em produção.
