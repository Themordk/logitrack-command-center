# Release · Movimentos verticais do pulmão (back-end)

Plano: Claude Doc "Plano · Movimentos verticais (pulmão ↔ picking, pulmão ↔ pulmão e consolidação de HU)" (14/12/2026).
Situação: **aplicado só no QA** (`pwynobnbftqcqygjtrdk`). Produção não foi tocada.
Depende das releases de armazenagem com HU e de abastecimento com HU (em produção desde 14/12/2026).

## Ordem de aplicação

| Arquivo | O que faz |
|---|---|
| `migrations/20261214190000_mov_pulmao_enum_avulso.sql` | Tipo `AVULSO` em `enum_tipo_abastecimento` (arquivo próprio: valor novo de enum não pode ser usado na mesma transação) |
| `migrations/20261214190100_mov_pulmao_estrutura.sql` | `estoque_movimento.hu_destino_id`; 13 colunas novas em `armazem_config` (pulmão, consolidação, movimentação) com padrões que mantêm o comportamento de hoje; `regra_armazenagem.escopo` (PICKING, PULMAO, HU); tabelas `armazem_config_evento`, `mov_operacao`, `ordem_movimentacao`, `ordem_movimentacao_tarefa`; reserva tipo `MOVIMENTO`; tipos de tarefa `MOV-HU`, `MOV-PALET`, `MOV-PULM`, `MOV-CONS`, `MOV-SUBIR`; permissões `coletor.movimentos.pulmao` (+ 6 ações) e `web.atividades.movimentacao` (+ gerar/cancelar), com seed no provisionamento; eventos novos da HU |
| `migrations/20261214190200_mov_pulmao_regras.sql` | Leitor único das regras (`_fn_armazem_regras`), mistura por escopo, `_fn_hu_aceita`; sugestão e avaliação de pulmão obedecem às regras novas; as funções do picking passam a ler só o escopo PICKING e a devolução do abastecimento o escopo HU (com recuo para PICKING) |
| `migrations/20261214190300_mov_pulmao_config_rpcs.sql` | Configurações do armazém por etapa: catálogo (etapas → cartões → campos, com "Vale em"), `rpc_armazem_config_obter/_impacto/_salvar/_historico` |
| `migrations/20261214190400_mov_pulmao_motor.sql` | Motor: `_fn_mov_validar_destino`, `_fn_mov_linha`, `_fn_mov_hu`, `_fn_mov_hu_reconciliar`, `_fn_mov_pendencias`, idempotência e registro de recusas; trava `USE_MOVIMENTO_PULMAO` na transferência de picking; regra "Pulmão exige HU" no crédito genérico; cron diário de reconciliação |
| `migrations/20261214190500_mov_pulmao_coletor.sql` | RPCs do coletor: ler origem, destinos, conferir destino, Mover HU, Paletizar, Tirar parte (também Dividir e Subir), Juntar, Desfazer, Descer (abastecimento AVULSO) |
| `migrations/20261214190600_mov_pulmao_ordens.sql` | Consolidação planejada (F4): sugestão, resumo, gerar, painel, detalhe, cancelar, devolver HU à origem, operadores, indicadores; tarefas no coletor (listar, assumir, sair, coletar, entregar); cron de HU em movimento; telas de HU encaminham HU armazenada para os movimentos novos |
| `migrations/20261214190700_mov_pulmao_ajustes.sql` | Caminho de busca fixo nas funções auxiliares e índices (ver passo 3) |
| `qa/qa_fn_teste_mov_config.sql` | **Só QA.** Bateria das configurações (12 casos). Faixas e tempos do LMS ficam fora do catálogo: são editados em Produtividade (LMS) › Configurações |
| `qa/qa_fn_teste_mov_pulmao.sql` | **Só QA.** Massa `qa._mov_massa()` e bateria dos movimentos (16 casos) |
| `99_reversao.sql` | Volta tudo (condições no topo do arquivo) |

No QA ficaram registradas também as migrações de correção feitas durante os testes (`mov_pulmao_config_rpcs_envelope`, `mov_pulmao_coletor_fix_registros`, `_fix_fefo`, `mov_pulmao_fix_ordem_destino`, `mov_pulmao_fix_devolver_alias`, `mov_pulmao_search_path`, `mov_pulmao_indices`). **Os arquivos deste pacote já são a versão consolidada**: em produção, aplicar só os 8 arquivos da tabela.

### Passo 1 · antes do deploy em produção, guardar os corpos atuais para a reversão

```sql
SELECT string_agg(pg_get_functiondef(p.oid) || ';', E'\n\n' ORDER BY p.proname)
  FROM pg_proc p
 WHERE p.pronamespace = 'public'::regnamespace
   AND p.proname IN ('rpc_transferencia_confirmar', 'fn_pme_creditar_estoque_destino', 'rpc_hu_juntar', 'rpc_hu_dividir', 'rpc_hu_detalhe',
                     '_fn_picking_aceita', '_fn_armz_destino_picking', '_fn_abast_sugerir', 'rpc_mapear_picking',
                     'rpc_mudanca_picking_executar', 'rpc_sugerir_endereco_picking', 'rpc_coletor_abast_devolver',
                     'rpc_coletor_abast_devolver_opcoes', '_fn_armz_pulmao_candidatos', '_fn_armz_pulmao_avaliar',
                     '_fn_armz_sugerir_pulmao', 'fn_provisionar_tenant_completo');
```
Salvar o resultado em `00_snapshot_producao.sql` (o `99_reversao.sql` o inclui).

### Passo 2 · aplicar as migrações 190000 a 190600, uma por vez, na ordem.

### Passo 3 · índices do ledger em produção
A migração 190700 cria os índices dentro de transação. Em produção, rode antes, fora de transação, e depois aplique a 190700 (os `IF NOT EXISTS` a tornam neutra):
```sql
CREATE INDEX CONCURRENTLY IF NOT EXISTS ix_estoque_movimento_end_origem_criado ON public.estoque_movimento (endereco_origem_id, criado_em);
CREATE INDEX CONCURRENTLY IF NOT EXISTS ix_estoque_movimento_end_destino_criado ON public.estoque_movimento (endereco_destino_id, criado_em);
CREATE INDEX CONCURRENTLY IF NOT EXISTS ix_estoque_movimento_hu_criado ON public.estoque_movimento (hu_id, criado_em)
  WHERE hu_id IS NOT NULL AND hu_id <> '00000000-0000-0000-0000-000000000000'::uuid;
```
Em 14/12/2026 o ledger de produção tinha 78 mil linhas (47 MB): a criação leva segundos.

### Passo 4 · conferência pós-deploy
- `SELECT count(*) FROM tipo_tarefa WHERE codigo LIKE 'MOV-%'` = 5 × número de tenants.
- `SELECT jobname FROM cron.job WHERE jobname LIKE 'mov-%'` → `mov-reconciliar-hu`, `mov-hu-em-movimento`.
- `SELECT count(*) FROM regra_armazenagem WHERE escopo <> 'PICKING'` = 0 (as regras de pulmão e HU só nascem quando alguém salva).
- `SELECT _fn_mov_hu_reconciliar(id)->>'ok', count(*) FROM hu WHERE status = 'ARMAZENADA' GROUP BY 1` → só `true`.

## Decisões aplicadas

| # | Decisão | Como ficou |
|---|---|---|
| D1 | Pulmão sem HU | `armazem_config.pulmao_controle_hu`: `OPCIONAL` (padrão, igual a hoje) ou `OBRIGATORIO`. Obrigatório recusa qualquer crédito sem HU em pulmão (`PULMAO_EXIGE_HU`), inclusive na armazenagem de entrada |
| D2 | Descida avulsa | É um abastecimento: documento `AVULSO` com uma tarefa `ABAST` já concluída; aparece no painel e nos relatórios de abastecimento |
| D3 | Destino da parte tirada | Sempre uma HU: `p_hu_destino = 'NOVA'` ou o código de uma HU que já está no endereço de destino, aceita só se as regras de mistura e capacidade do armazém deixarem |
| D9 | Padrão da tela de configuração | Mantido o painel lateral; o back-end entrega etapas → cartões → campos com "Vale em" para a tela desenhar |
| D11 | Textos | Caixa de frase, mensagens "o que aconteceu + o que fazer", recusas por regra começam com "Regra do armazém:" |

Invariantes garantidos no motor: só o disponível se move (reserva é respeitada); uma HU fica em um endereço só; picking nunca guarda HU; `hu_item` = estoque da HU, conferido no fim de cada movimento (`DIVERGENCIA_HU` desfaz tudo); cada movimento grava tarefa, execução, ledger (HU de origem e de destino) e evento da HU na mesma transação.

## Contrato (o que as telas vão chamar)

Todas devolvem `{sucesso, codigo, mensagem, dados}`; recusa = `{sucesso: false, codigo, mensagem}` (às vezes com `pendencias`, `regra`, `pode_confirmar`). Gravações aceitam `p_id_operacao` (gerado no clique): repetir devolve a 1ª resposta com `repetida: true`.

**Configurações do armazém** (web, `web.armazem.armazens` READ; salvar com UPDATE)
- `rpc_armazem_config_obter(p_armazem_id)` → `dados.etapas[]` (código, título, descrição, `diferentes_do_padrao`, `cartoes[]` com `vale_em[]` e `campos[]` com `chave`, `rotulo`, `tipo` booleano/inteiro/opcao/endereco, `valor`, `padrao`, `alterado`, `min`/`max`/`unidade`, `opcoes[]`, `ajuda`), `pode_editar`, `ultima_alteracao`
- `rpc_armazem_config_impacto(p_armazem_id, p_alteracoes)` → `dados.avisos[]` (`chave`, `quantidade`, `nivel` info/atencao, `mensagem`). Mostrar antes de salvar
- `rpc_armazem_config_salvar(p_armazem_id, p_alteracoes, p_id_operacao)` → `CONFIG_SALVA` / `CONFIG_SEM_ALTERACAO`, `dados.alteradas`, `dados.avisos`. `p_alteracoes` = `{ "cfg.<coluna>": valor, "regra.PULMAO.<coluna>": valor, ... }` (só as chaves do catálogo)
- `rpc_armazem_config_historico(p_armazem_id, p_limite)` → `dados.itens[]` (quando, quem, etapa, rótulo, de, para)

**Coletor · Movimentar pulmão** (`coletor.movimentos.pulmao` READ; cada ação confere a sua)
- `rpc_coletor_mov_ler_origem(p_armazem_id, p_codigo)` → endereço ou HU; `dados.hus[]` (itens com `estoque_geral_id`, disponível, reservado, `un_por_caixa`, ocupação), `dados.solto[]`, `dados.pendencias[]`, `dados.acoes[]` (MOVER_HU, JUNTAR, TIRAR_PARTE, PALETIZAR, DESCER, SUBIR) e `dados.aviso`
- `rpc_coletor_mov_destinos(p_armazem_id, p_acao, p_endereco_origem_id, p_hu_id?, p_itens?)` → `pulmoes[]` sugeridos, `hus[]` candidatas, `pickings[]`; em MOVER_HU reserva o 1º pulmão por `pulmao_reserva_destino_min`
- `rpc_coletor_mov_conferir_destino(p_armazem_id, p_acao, p_endereco_origem_id, p_codigo, p_hu_id?, p_itens?, p_hu_destino?)` → aceito ou o motivo, sem gravar
- `rpc_coletor_mov_hu(p_hu_id, p_codigo_destino, p_destino_sugerido_id?, p_motivo?, p_id_operacao?)` → `HU_MOVIDA`
- `rpc_coletor_mov_paletizar(p_endereco_id, p_linhas, p_tipo_hu?, p_tamanho?, p_id_operacao?)` → `HU_PALETIZADA` + `dados.etiqueta` (a tela chama `useSolicitarImpressao`)
- `rpc_coletor_mov_tirar_parte(p_endereco_origem_id, p_itens, p_codigo_destino, p_hu_destino, p_tipo_hu?, p_tamanho?, p_destino_sugerido_id?, p_motivo?, p_confirmar_excesso?, p_id_operacao?)` → `PARTE_MOVIDA` (pulmão) ou `SUBIDO_PULMAO` (origem picking); `ACIMA_DO_PALLET` com `pode_confirmar` pede reenvio com `p_confirmar_excesso = true`
- `rpc_coletor_mov_juntar(p_hu_origem_id, p_codigo_hu_destino, p_confirmar_excesso?, p_id_operacao?)` → `HUS_JUNTADAS`
- `rpc_coletor_abast_avulso(p_endereco_origem_id, p_itens, p_codigo_picking, p_confirmar_fefo?, p_id_operacao?)` → `DESCIDO_PICKING`; `FEFO_VALIDADE_MAIS_CURTA` com `pode_confirmar` conforme a regra
- `rpc_coletor_mov_desfazer(p_tarefa_id, p_id_operacao?)` → `MOVIMENTO_DESFEITO` (mesmo operador, até 15 min, nada mudou depois); `dados.desfazer_ate` vem em cada resposta de sucesso

**Coletor · Tarefas de movimentação (F4)**: `rpc_coletor_mov_tarefas_listar(p_armazem_id)`, `_tarefa_assumir(p_tarefa_id)`, `_tarefa_sair(p_tarefa_id)`, `_tarefa_coletar(p_tarefa_id, p_codigo_hu)` (HU passa a EM_MOVIMENTO; `DESTINO_MUDOU` traz alternativas), `_tarefa_entregar(p_tarefa_id, p_codigo_destino, p_motivo?, p_confirmar_excesso?, p_id_operacao?)`

**Web · Movimentação de pulmão** (`web.atividades.movimentacao` READ; `.gerar` e `.cancelar` EXECUTE)
- `rpc_movimentacao_ocupacao_resumo(p_armazem_id)`, `rpc_movimentacao_consolidacao_sugerir(p_armazem_id, p_filtros?)` (grupos de mesmo SKU/lote/validade, HU que fica pela regra `consolidacao_hu_fica`, posições liberadas)
- `rpc_movimentacao_gerar(p_armazem_id, p_tipo, p_itens, p_id_operacao?, p_atribuir_a?, p_observacao?, p_prioridade?, p_origem?)`; itens `{acao: 'JUNTAR', hu_origem_id, hu_destino_id}` ou `{acao: 'MOVER_HU', hu_origem_id, endereco_destino_id}`; o que não passa volta em `dados.recusados[]`
- `rpc_movimentacao_painel(p_armazem_id, p_status?, p_pagina?, p_tamanho?)`, `rpc_movimentacao_detalhe(p_ordem_id)`, `rpc_movimentacao_cancelar(p_ordem_id, p_motivo, p_id_operacao?)`, `rpc_movimentacao_cancelar_tarefa(p_tarefa_id, p_motivo)`, `rpc_movimentacao_hu_devolver_origem(p_tarefa_id, p_motivo)`, `rpc_movimentacao_operadores()`, `rpc_movimentacao_indicadores(p_armazem_id, p_data_de, p_data_ate)`

Códigos novos para o `errorMapper`: `USE_MOVIMENTO_PULMAO`, `SALDO_RESERVADO`, `SALDO_INSUFICIENTE`, `SALDO_MUDOU`, `HU_COM_RESERVA`, `HU_EM_MOVIMENTO`, `HU_COM_TAREFA`, `ENDERECO_COM_TAREFA`, `ENDERECO_EM_INVENTARIO`, `ENDERECO_ESPECIAL`, `HU_NAO_ARMAZENADA`, `HU_OUTRO_ARMAZEM`, `HU_OUTRA_EMPRESA`, `HU_FORA_DO_DESTINO`, `HU_DESTINO_OBRIGATORIA`, `HU_DESTINO_CHEIA`, `ACIMA_DO_PALLET`, `HU_SEM_MEDIDA`, `PULMAO_EXIGE_HU`, `PICKING_NAO_GUARDA_HU`, `DESTINO_NAO_PICKING`, `ORIGEM_NAO_PULMAO`, `MESMA_HU`, `MESMO_ENDERECO`, `MESMO_LUGAR`, `ITEM_JA_EM_HU`, `ITEM_REPETIDO`, `PRODUTO_UNICO`, `NADA_A_MOVER`, `DIVERGENCIA_HU`, `MOV_SO_POR_ORDEM`, `DESTINO_DIFERENTE_BLOQUEADO`, `MOTIVO_OBRIGATORIO`, `FEFO_VALIDADE_MAIS_CURTA`, `DESFAZER_EXPIRADO`, `DESFAZER_SALDO_MUDOU`, `DESFAZER_JA_FEITO`, `DESFAZER_NAO_PERMITIDO`, `DESTINO_MUDOU`, `HU_EM_MAOS`, `HU_MUDOU`, `TAREFA_NAO_EM_MOVIMENTO`, `NADA_GERADO`, `ORDEM_ENCERRADA`, `CONFIG_CHAVE_INVALIDA`, `CONFIG_VALOR_INVALIDO`, `CONFIG_FORA_DA_FAIXA`, `CONFIG_ENDERECO_INVALIDO`, `CONFIG_CANCELAMENTO_SEM_ENDERECO`, `CONFIG_AREA_REPETIDA`, `MISTURA_PRODUTO`/`_LOTE`/`_VALIDADE` (agora também no pulmão e na HU).

Eventos novos da HU (para `huExibicao`): `PALETIZADA`, `PARTE_RETIRADA`, `PARTE_RECEBIDA`, `CONSOLIDADA`, `SUBIDA_PICKING`, `DESCIDA_AVULSA`, `EM_MOVIMENTO`, `DEVOLVIDA_ORIGEM`, `MOVIMENTO_DESFEITO`.

## Mudanças de comportamento para telas que já existem

- **Transferência de picking**: recusa origem ou destino de pulmão e HU informada (`USE_MOVIMENTO_PULMAO`) e destino inativo, bloqueado ou em inventário (`ENDERECO_BLOQUEADO`). Em produção, nos últimos 120 dias, 1 de 3.627 transferências envolveu pulmão e nenhuma levou HU: avisar a equipe do cliente que esse caso passa a ser feito em Movimentar pulmão.
- **Tela de HU**: dividir e juntar HU armazenada passam a responder `USE_MOVIMENTO_PULMAO`; `rpc_hu_detalhe` traz `acoes.mover_pulmao`, `juntar_pulmao`, `tirar_parte_pulmao` e `consolidar`.
- **Modal atual de configurações do armazém** (`ArmazemConfigModal`): lê `regra_armazenagem` com `maybeSingle()`. Quando alguém salvar uma regra de pulmão ou de HU pela tela nova, o armazém passa a ter 2 ou 3 linhas. **A tela nova precisa entrar junto com este pacote, ou o modal antigo precisa filtrar `escopo = 'PICKING'`.**
- Com as configurações padrão, picking, sugestão de pulmão, avaliação de pulmão e devolução do abastecimento respondem exatamente como antes (3.704 respostas comparadas antes e depois no QA, todas iguais).

## Testes no QA (14/12/2026)

| Bateria | Resultado |
|---|---|
| `qa.fn_teste_mov_pulmao()` | 16/16 |
| `qa.fn_teste_mov_config()` | 12/12 |
| `qa.fn_teste_cfg_persistencia()` (todas as configurações do armazém: grava, lê, marca alterado e registra histórico) | 44/44 |
| `qa.fn_teste_cfg_regras()` (cada configuração mudando o comportamento do WMS) | 35/36 · o caso 36 mostra que "Motor de sugestão ativo" desligado não desliga a sugestão de picking (comportamento anterior, decisão do dono pendente) |
| `qa.fn_teste_cfg_regras_ordem()` (ordem das sugestões com dados que forçam resultados diferentes) | 3/3 |
| `qa.fn_teste_abastecimento_hu()` / `_telas()` | 20/20 · 2/2 |
| `qa.fn_teste_hu()`, `_h2`, `_h4h5`, `_h7h9`, `_montagem` | sem falha (D03 de `_h7h9` atualizado para o código novo `USE_MOVIMENTO_PULMAO`) |
| `qa.fn_teste_armz_leituras()`, `_armz_varios_pickings()` | sem falha |
| `qa.fn_teste_armazenagem_hu()` | não roda: massa do QA consumida em 11/12 (HUs 113/114 já armazenadas). Não é efeito deste pacote |
| `qa.fn_teste_quantidade_inteira()` | caso 3 não roda: não há tarefa de conferência de entrada aberta no QA. Não é efeito deste pacote |

Tempos medidos no QA (5.551 endereços): ler origem 41 ms, destinos 42 ms, subir para HU nova 64 ms, resumo 21 ms, sugestão de consolidação 11 ms, configurações 8 ms.

Arquivo das baterias de configuração: `qa/qa_fn_teste_cfg_armazem.sql` (só QA; cada caso se desfaz sozinho).

### Ajustes feitos durante as baterias de configuração

- **Áreas de staging** (pedido do dono, 14/12/2026): a etapa nova "Áreas de staging" reúne, um endereço por finalidade, o staging do abastecimento (com o prazo), o endereço de cancelamento (com gerar tarefas e prazo ideal), avaria e quarentena. As etapas "Endereços" e o cartão de staging do Abastecimento saíram; a armazenagem automática continua em Recebimento. Não mudou tabela nem coluna. `_fn_armazem_config_validar` recusa o mesmo endereço em duas áreas (`CONFIG_AREA_REPETIDA`).
- **`rpc_armazem_config_salvar`**: erro levantado por gatilho (ex.: `ABAST_STAGING_OBRIGATORIO`) agora volta no envelope `{sucesso:false, codigo, mensagem}`, como os demais.
- **`rpc_coletor_mov_desfazer`**: a checagem "a HU mudou depois" comparava `hu_evento.created_at` (relógio) com `criado_em` do ledger (início da transação) + 2 s; em transação lenta, ou quando a etiqueta da HU nova era impressa (evento `IMPRESSA`), o desfazer era recusado sem motivo. Agora ignora os eventos da própria transação do movimento e os eventos `IMPRESSA`/`VERIFICADA`.

### Permissões da tela web em Perfis de Acesso (16/12/2026)
Os módulos `web.atividades.movimentacao` (+ `.gerar`, `.cancelar`) nasciam sem `modulo.menu_grupo` e, por isso, apareciam
em "Outros" na aba Web de Perfis de Acesso, e não em Operação. `fn_seed_permissoes_mov_pulmao` passou a gravar
`menu_grupo = 'operacao'` nos módulos web (e corrige quem já existia), com as ações no padrão das outras telas
("Movimentação de pulmão · Gerar ordem"). Aplicado no QA (3 tenants); no QA não sobrou módulo web sem grupo.
Ocultar o menu Operação num perfil agora também tira o acesso a esta tela, como nas demais.
