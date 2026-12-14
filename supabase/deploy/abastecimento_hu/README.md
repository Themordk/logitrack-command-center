# Release · Abastecimento de picking com HU (back-end)

Plano: Claude Doc "Plano · Abastecimento de picking com HU" (11/12/2026).
Situação: **aplicado só no QA** (`pwynobnbftqcqygjtrdk`). Produção não foi tocada.
Depende da release de armazenagem com HU (produção ainda não tem HU).

## Ordem de aplicação

| Arquivo | O que faz |
|---|---|
| `migrations/20261211170000_abast_enum_reativo.sql` | Tipo `REATIVO` (arquivo próprio: valor novo de enum não pode ser usado na mesma transação) |
| `migrations/20261211170100_abast_estrutura.sql` | Colunas do abastecimento em `armazem_config` + gatilho de validação; tabelas `abast_tarefa` (plano por tarefa), `abast_reserva` (reserva com dono), `abast_operacao` (idempotência); `abastecimento.origem_tarefa_id`; tipos de tarefa `ABAST-DESC`/`ABAST-DEV` (+ LMS); permissões `coletor.abastecimento` (READ) e `.descer-hu`/`.abastecer`/`.devolver-hu` (EXECUTE); seeds no provisionamento; eventos novos da HU |
| `migrations/20261211170200_abast_funcoes_base.sql` | Staging fora da sugestão de pulmão; `_fn_picking_aceita` (regra de mistura única, `rpc_validar_endereco_picking` passa a usá-la com resposta idêntica); reserva; `_fn_abast_mover`; `_fn_abast_sugerir`; status automático do documento; cancelamento de tarefa por qualquer caminho |
| `migrations/20261211170300_abast_rpcs_web.sql` | `_fn_abast_gerar` e as RPCs da web; reativo da separação; `fn_gerar_abastecimento` vira casca do núcleo novo (tela antiga continua funcionando) |
| `migrations/20261211170400_abast_rpcs_coletor.sql` | RPCs do coletor (listar, assumir, sair, conferir origem, descer, entregar, devolver) e a coleta/entrega antigas pelo mesmo núcleo |
| `migrations/20261211170500_abast_grants_limpeza.sql` | `EXECUTE` só para usuário logado nas RPCs (nada para `anon`/`PUBLIC`); remove `fn_gerar_abastecimento_old` |
| `migrations/20261211170600_abast_apoio_front.sql` | Apoio às telas: `rpc_abastecimento_gerar` aceita `REATIVO` com `p_quantidade_minima` (falta pedida na liberação da onda); `rpc_abastecimento_operadores` (quem pode receber tarefa) |
| `migrations/20261211170700_abast_necessidades.sql` | `rpc_abastecimento_necessidades`: prontos para abastecer, sem saldo no pulmão e barrados por regra do picking (por motivo), para o painel sem lista de pickings |
| `qa_teste_abastecimento_hu.sql` | **Só QA.** Massa (`qa._abast_fixture`) e bateria `qa.fn_teste_abastecimento_hu()` |
| `qa_teste_abastecimento_hu_telas.sql` | **Só QA.** Bateria `qa.fn_teste_abastecimento_hu_telas()` (usa a massa do arquivo acima) |
| `99_reversao.sql` | Volta tudo (ver condições no topo do arquivo) |

Antes do deploy em produção, guardar os corpos atuais para a reversão:

```sql
SELECT string_agg(pg_get_functiondef(p.oid) || ';', E'\n\n')
  FROM pg_proc p
 WHERE p.pronamespace = 'public'::regnamespace
   AND p.proname IN ('fn_gerar_abastecimento', 'rpc_coletor_abastecimento_confirmar_coleta',
                     'rpc_coletor_abastecimento_confirmar_entrega', 'rpc_separacao_solicitar_abastecimento');
```
Salvar o resultado em `00_snapshot_producao.sql` (o `99_reversao.sql` o inclui).

## Decisões adotadas (recomendação do plano, a pedido do dono em 11/12/2026)

| # | Decisão | Como ficou |
|---|---|---|
| Modo | Direto · Via staging · Misto por armazém | `armazem_config.abast_modo`, padrão `DIRETO` |
| 1 | HU inteira quando cabe | Conteúdo ≤ (máximo − saldo − a caminho) + tolerância × máximo, dentro da capacidade, HU com uma linha só e nada reservado. `abast_tolerancia_hu_pct` padrão 10 |
| Unidade | Caixas fechadas | Arredonda para baixo pela maior embalagem ativa (ou `produto.fator_caixa`); unidades só quando falta menos de uma caixa. **Reativo arredonda para cima** (a separação está esperando) |
| Origem | Ordem | Validade mais curta (produto com lote/validade) → HU já aberta ou saldo solto → menor HU que cobre o alvo → entrada mais antiga. Vencida fica fora. Uma HU atende uma tarefa só |
| 9 | Staging | Endereço em `armazem_config.endereco_staging_id`, obrigatório em Via staging e Misto, nunca picking nem quarentena/avaria/cancelamento/armazenagem automática |
| 10 | Nível sem empilhadeira | `abast_nivel_sem_empilhadeira`, padrão 1 (0 = tudo pelo empilhador) |
| 11 | Volta sem reserva | Mostra "Estava em", pede o tamanho atual e avalia como a Armazenar HU (`_fn_armz_pulmao_avaliar`); pode voltar ao mesmo, ir a outro pulmão ou juntar com outra HU |
| R6 | HU fora da posição | Continua `ARMAZENADA`, disponibilidade `EM_MOVIMENTO`, todo o saldo dela bloqueado por reserva tipo `HU` |
| Prazo | Staging | `abast_prazo_staging_min` padrão 60; painel conta atenção (> prazo) e atraso (> 2× prazo) |
| Prioridade | | Reativo e preventivo com demanda = Urgente; corretivo com saldo zero = Alta; demais = Normal |
| Preventivo | Demanda | Itens Pendentes das ondas da empresa do armazém; o excesso de demanda sobre a soma dos máximos vai para o picking principal |

## Contrato (o que a tela vai chamar)

Web (permissão `web.atividades.abastecimento` READ; gerar/cancelar com as ações próprias):
- `rpc_abastecimento_simular(p_armazem_id, p_tipo, p_produtos?, p_pickings?)` → `dados.itens[]`, `dados.sem_origem[]` (com `motivo`), `dados.resumo`, `dados.config`
- `rpc_abastecimento_gerar(p_armazem_id, p_tipo, p_pickings?, p_id_operacao?, p_atribuir_a?, p_observacao?, p_esperado?, p_quantidade_minima?)` → recalcula, reserva e devolve `dados.itens`, `dados.sem_origem` e `dados.mudancas` (simulado × gerado por picking). `REATIVO` exige um picking e `p_quantidade_minima` (completa até o máximo, nunca menos que a falta)
- `rpc_abastecimento_operadores()` → usuários ativos com Descer HU ou Abastecer (para "Atribuir a")
- `rpc_abastecimento_fila(p_armazem_id, p_tipo?, p_busca?, p_limit?, p_offset?)` → fila paginada por picking
- `rpc_abastecimento_painel(p_armazem_id, p_status?, p_tipo?, p_data_de?, p_data_ate?, p_limit?, p_offset?)` → `indicadores` + `documentos` (data local America/Fortaleza)
- `rpc_abastecimento_detalhe(p_abastecimento_id)` → documento, tarefas (com descer/devolver, responsável e execuções)
- `rpc_abastecimento_cancelar(p_abastecimento_id, p_motivo?)`, `rpc_abastecimento_cancelar_tarefa(p_tarefa_id)`

Coletor (cada etapa confere a própria permissão e quem está com a tarefa):
- `rpc_coletor_abast_listar(p_armazem_id, p_etapa?)` → itens com `etapa_coletor` (DESCER/ABASTECER/DEVOLVER), `tarefa_acao_id`, `com_voce`/`com`/`disponivel`, `estava_em`, `pode_escolher_modo`, `sugere_direto`
- `rpc_coletor_abast_assumir(p_tarefa_id)`, `rpc_coletor_abast_sair(p_tarefa_id)`
- `rpc_coletor_abast_conferir_origem(p_tarefa_id, p_codigo)` → endereço ou HU; troca de HU (`HU_TROCADA`)
- `rpc_coletor_abast_descer(p_tarefa_id, p_codigo_staging, p_modo?, p_id_operacao?)` → no misto `p_modo = 'DIRETO'` leva direto
- `rpc_coletor_abast_entregar(p_tarefa_id, p_codigo_picking, p_quantidade, p_id_operacao?)`
- `rpc_coletor_abast_devolver_opcoes(p_tarefa_id, p_tamanho?)`, `rpc_coletor_abast_devolver(p_tarefa_id, p_codigo, p_tamanho?, p_id_operacao?)` → endereço ou HU (juntar)

Permissão por etapa: Descer = `descer-hu`; Abastecer = `descer-hu` no modo direto com empilhadeira, senão `abastecer`; Devolver = `descer-hu` no modo direto, senão `devolver-hu`.

Códigos para o `errorMapper`: `ABAST_STAGING_OBRIGATORIO`, `ABAST_STAGING_OUTRO_ARMAZEM`, `ABAST_STAGING_PICKING`, `ABAST_STAGING_REPETIDO`, `ABAST_HU_NO_STAGING`, `ABAST_SALDO_MUDOU`, `ABAST_RESERVA_INSUFICIENTE`, `ABAST_ETAPA_INVALIDA`, `ABAST_EM_EXECUCAO`, `ABAST_DEVOLUCAO_OBRIGATORIA`, `ABAST_HU_EM_MAOS`, `ABASTECIMENTO_SEM_ORIGEM`, `NADA_A_ABASTECER`, `TAREFA_COM_OUTRO`, `TAREFA_ENCERRADA`, `SEM_PERMISSAO`, `CODIGO_NAO_ENCONTRADO`, `ENDERECO_DIFERENTE`, `HU_DIFERENTE`, `HU_TROCA_RECUSADA`, `HU_SALDO_BLOQUEADO`, `STAGING_DIFERENTE`, `MODO_NAO_PERMITIDO`, `PICKING_DIFERENTE`, `QUANTIDADE_INVALIDA`, `MISTURA_PRODUTO`, `MISTURA_LOTE`, `MISTURA_VALIDADE`, `CAPACIDADE_EXCEDIDA`, `JUNTAR_RECUSADO`, `TAMANHO_INVALIDO`, `HU_OBRIGATORIA`, e os da Armazenar HU na devolução (`ENDERECO_OCUPADO`, `HU_NAO_CABE`, `ESTRUTURA_INCOMPATIVEL`, `ENDERECO_STAGING`…).

Eventos novos da HU (para `huExibicao`): `RETIRADA_ABASTECIMENTO`, `DESCIDA_STAGING`, `DESCIDA_DIRETO`, `DEVOLVIDA`, `RECEBEU_JUNCAO`, `TROCA_ABASTECIMENTO`.

## Mudanças de comportamento para a tela antiga

- `fn_gerar_abastecimento` gravando: usa só os pickings (`destino`) enviados e recalcula origem e quantidade no banco.
- Coleta/entrega antigas: a tarefa termina na primeira entrega (grava o que coube). Tarefa anterior ao plano em endereço com mais de uma HU ou lote recusa com `HU_OBRIGATORIA`.
- `rpc_abastecimento_cancelar` aceita `GERADO` e `EM_EXECUCAO`, cancela as tarefas e devolve a reserva; recusa com coleta pendente ou modo direto em execução.

## Histórico no QA (11/12/2026)

Migrations aplicadas, nesta ordem: `abast_enum_reativo`, `abast_estrutura`, `abast_funcoes_base`, `abast_sugerir_hu_unica`, `abast_sugerir_disponibilidade_hu`, `abast_rpcs_web`, `abast_rpcs_coletor_a`, `abast_rpcs_coletor_b`, `abast_hu_evento_novos`, `abast_ajustes_status_conferir`, `abast_ajustes_mover_reativo_permissao`, `abast_gerar_permissao_contexto`, `abast_painel_necessidades`, `abast_grants_limpeza`, `abast_apoio_front` (telas), `abast_necessidades` (revisão de usabilidade). Os ajustes intermediários já estão dentro dos arquivos acima (os 50 corpos de função dos arquivos conferem com o QA).

- Bateria `qa.fn_teste_abastecimento_hu_telas()`: **2/2** (reativo e operadores; resumo do painel). `rpc_abastecimento_necessidades` como autenticado no Armazem 01: 132 ms. Depois da `abast_apoio_front`, `qa.fn_teste_abastecimento_hu()` continua 20/20.
- Bateria `qa.fn_teste_abastecimento_hu()`: **20/20**, como usuário autenticado (administrador, empilhador e abastecedor com perfis separados, operador sem permissão), tudo desfeito no fim.
- `rpc_validar_endereco_picking`: resposta idêntica à anterior em 1.896 combinações.
- Regressão: `fn_teste_armz_varios_pickings`, `fn_teste_armz_leituras`, `fn_teste_hu`, `fn_teste_hu_h4h5`, `fn_teste_hu_montagem`, `fn_teste_recebimento_encerrar_hus` OK. `fn_teste_armazenagem_hu`, `fn_teste_hu_h2`, `fn_teste_hu_h7h9` e `fn_teste_recebimento_liberar_armz` falham por massa do QA (pulmão R05 com as 5 posições ocupadas; movimento 333 mudou de situação), não pelo abastecimento.
- Tempo como autenticado no Armazem 01 (5.500 pickings): simular 110 ms, fila 70 ms, painel 8 ms, lista do coletor 7 ms.
- Advisors: nenhuma RPC nova executável por `anon`; `abast_operacao` com RLS e sem política é proposital (só funções gravam).

## Observações

- HU armazenada costuma ficar `RESERVADA` desde a conferência (a armazenagem não volta para `DISPONIVEL`). O abastecimento aceita `RESERVADA`; só `EM_MOVIMENTO`, `BLOQUEADA` e `DESCARTADA` ficam fora.
- O lançamento (`estoque_movimento.hu_id`) guarda a HU de origem; o picking é creditado sem HU.
- Linhas de outros produtos da mesma HU movidas na descida/devolução ficam com execução de sistema (não contam produtividade).

## Telas (front-end, mesmo branch)

- Web: `AbastecimentoPage` (indicadores, aviso dos barrados por regra do picking e documentos; sem lista de pickings), `AbastecimentoGeracaoPage` (simular → desmarcar pickings → gerar com `p_esperado`; "Gerar" no cabeçalho; sem saldo no pulmão só como número), `AbastecimentoDetalhePage` (tarefas por etapa, histórico, cancelar). Configuração do modo, staging, prazo, nível e tolerância em Armazéns › Configurações.
- Liberação de onda: "Abastecer" e "Gerar abastecimento de todos" chamam `rpc_abastecimento_gerar` tipo `REATIVO` (a tela não lê mais `estoque_geral`).
- Coletor: Movimentos › Abastecimento (lista por etapa) e `/coletor/movimentos/abastecimento/tarefa` (Descer, Abastecer, Devolver). As telas antigas de coleta e entrega saíram; os endereços antigos abrem a lista.
