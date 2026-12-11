# Release 10/12/2026 — Armazenagem com vários pickings

Plano aprovado pelo dono em 10/12/2026 ("Plano aprovado… crie um branch à parte… depois de aprovado,
nós vamos aplicar em produção"). Decisões do dono:

- produto com **Vários pickings** pode ser armazenado em endereço de picking diferente do mapeado;
- se o endereço ainda não é picking do produto, o operador **informa tipo, mínimo e máximo** (como no
  primeiro picking da armazenagem de compra) e o endereço vira mais um picking do produto;
- pode **repetir o tipo** (ex.: dois Fracionado) só para produto com vários pickings;
- vale para a **armazenagem de cancelamentos e para a de entrada** (as duas usam as mesmas telas e a mesma regra).

## O que entra

| Bloco | Camada | Arquivo | Situação |
|---|---|---|---|
| A | Banco | `supabase/migrations/20261210170000_picking_produto_picking_adicional.sql` | QA 10/12/2026 · produção 11/12/2026 |
| B | Banco | `supabase/migrations/20261210170100_armazenagem_varios_pickings.sql` | QA 10/12/2026 · produção 11/12/2026 |
| C | Frontend | `armazenagemService.ts`, `types/armazenagem.ts`, `ArmazenagemIniciarPage.tsx`, `ArmazenagemExecucaoPage.tsx` (+ testes) | `main` em 11/12/2026 (PR #85) |
| — | Reversão | `supabase/rollback/20261210_armazenagem_varios_pickings_reverter.sql` | Testada no QA (transação desfeita) |
| — | QA | `qa_teste_armz_varios_pickings.sql` → `qa.fn_teste_armz_varios_pickings()` | **25/25 ok** no QA · nunca rodar em produção |

### Banco — bloco A (estrutura)
- `picking_produto.picking_adicional boolean not null default false` (sem custo: default constante).
- A trava "1 picking por tipo" (`picking_produto_unq_tipo_por_produto`) vira índice único parcial
  `WHERE NOT picking_adicional`. Cadastro de produto, Mapear picking e Mudança de picking continuam
  gravando o principal (`false`) e continuam barrados como antes (caso H06 da bateria).
- Nada no banco nem no frontend usa `ON CONFLICT` nessa trava (conferido em 10/12/2026).

### Banco — bloco B (regras)
- **`_fn_armz_destino_picking`** (nova, interna, sem acesso pela API): regra de picking das duas armazenagens.
  Picking fixo continua igual (`PICKING_ENDERECO_DIVERGENTE`, `PICKING_FIXO_INVALIDO`). Endereço novo:
  `PICKING_NAO_CADASTRADO` com `dados.adicional`, `pickings_existentes` e `tipos_disponiveis`; com tipo/mín./máx.:
  confere `PICKING_PARAMETROS_INVALIDOS`, `PICKING_TIPO_JA_MAPEADO` (só picking fixo), mistura de produtos
  quando o armazém não permite (`PICKING_ENDERECO_OUTRO_PRODUTO`, `ENDERECO_COM_OUTRO_PRODUTO`, mesma regra
  de `rpc_validar_endereco_picking`) e `CAPACIDADE_EXCEDIDA` com `dados.picking_novo = true` **antes de gravar**.
  Mapeamento inativo no mesmo endereço é reativado.
- **`finalizar_armazenagem`** e **`finalizar_armazenagem_cancelamento`** chamam a função acima. A regra de
  picking passou para **depois** da validação de quantidade (não cadastra picking de armazenagem recusada).
  Fora isso o corpo é o de produção: no QA, a comparação linha a linha com a versão anterior mostra só o trecho
  de picking trocado pela chamada.
- **`rpc_coletor_armazenagem_destino`**: `produto.permite_outro_picking`; `pickings[].mapeado` e `tipo_picking`;
  com vários pickings, lista também até 10 endereços de picking com saldo do produto ainda não mapeados
  (status `NAO_MAPEADO`, fora o endereço de cancelamento). Sem pulmão e sem espaço: `OUTRO_PICKING` (antes
  `SEM_DESTINO`); espaço só para parte: sobra em `quantidade_outro_picking` (antes ficava sem destino).
  **Com pulmão a recomendação não muda** (pulmão), mas o operador pode escolher outro picking.
- Versões anteriores ficam como `*_bkp_20261210`, sem acesso pela API. Apagar na próxima release.
- Permissões das 3 RPCs: `authenticated` e `service_role` (anon e PUBLIC revogados), iguais às anteriores.
- QA × produção antes: `finalizar_armazenagem` e `rpc_coletor_armazenagem_destino` iguais;
  `finalizar_armazenagem_cancelamento` só diferia em quebras de linha (CRLF). As migrations partem do texto de produção.

### Frontend — bloco C
- **Conferir produto**: com `OUTRO_PICKING` o card Picking mostra "Outro endereço · Bipe na próxima etapa",
  o botão vira "SEGUIR PARA OUTRO PICKING" (em vez de "REGISTRAR OCORRÊNCIA") e a lista "Ver pickings ou outro
  endereço" mostra os pickings mapeados, os endereços com saldo ainda não mapeados e "Outro endereço de picking".
  Indo para outro endereço, a quantidade sugerida é a parte destinada a outro picking.
- **Armazenar**: endereço diferente do sugerido vira informação (azul), não alerta, para produto com vários
  pickings. O cadastro do picking novo mostra "Novo picking deste produto", os endereços que ele já tem e só os
  tipos aceitos pelo banco; confere mínimo ≤ máximo antes de chamar. Se o máximo informado não comporta a
  quantidade, "Armazenar N no picking" reenvia o cadastro com a parte que cabe; há "Corrigir mínimo e máximo"
  e "Bipar outro endereço".
- Testes: `armazenagemService.test.ts` (+7), `ArmazenagemIniciarVariosPickings.test.tsx` (5, inclui o cenário do
  print do dono), `ArmazenagemExecucaoVariosPickings.test.tsx` (5). Suíte inteira: 139 arquivos, 900 testes ok.
- `tsc`: só os 2 erros que já existiam em `transferenciaService.test.ts`. `eslint` nos arquivos tocados: 17 → 16
  problemas (todos anteriores). `design:check`: nenhum número subiu. `build` ok.

## Ordem de publicação

1. **Fase 0** — `00_foto_pre_deploy.sql` em produção. Qualquer `ok = false` → parar.
2. **Fase 1 — banco**: `apply_migration` com o bloco A, depois o bloco B, com os nomes
   `picking_produto_picking_adicional` e `armazenagem_varios_pickings`.
   O frontend atual continua funcionando com o banco novo: ele ignora os campos novos; a única diferença visível
   é que, para produto com vários pickings sem pulmão, a tela antiga recebe `OUTRO_PICKING` e pré-seleciona
   pulmão (escondido). Por isso publique o frontend logo em seguida.
3. **Verificação** — `98_verificacao_pos_deploy.sql` (valores esperados ao lado de cada campo) e `get_advisors`.
4. **Fase 2 — frontend**: merge do PR na `main`; acompanhar a Vercel.
5. **Na operação**: produto 2880069 (CAPA PORCA) no cancelamento → "SEGUIR PARA OUTRO PICKING" → bipar
   endereço → informar tipo/mín./máx. → confirmar. Conferir o novo picking em Relatórios › Produtos Mapeados.

## Riscos e pontos de atenção
- **Volume**: há ~93 mil produtos com `varios_pickings = true` em produção (8.231 com picking mapeado, todos
  Fracionado). A regra nova vale para todos: confira se o campo está certo no cadastro/integração.
- Endereços de picking com saldo mas sem mapeamento continuam como estão; passam a ser mapeados quando o
  operador armazenar neles (com mín./máx.).
- O cadastro de produto (web) e Mapear picking continuam limitados a 1 picking por tipo; cadastrar o 2º
  Fracionado fora da armazenagem não faz parte desta release.

## Reversão
Reverter o frontend e rodar `supabase/rollback/20261210_armazenagem_varios_pickings_reverter.sql`.
Pickings **adicionais** criados enquanto a release esteve no ar não cabem na trava antiga: são copiados para
`picking_produto_adicional_bkp_20261210` e removidos (o estoque fica onde está). No QA a reversão devolveu as
3 funções com os mesmos hashes de antes (`8f841d83…`, `df1fb414…` no QA / `f1fc4d15…` em produção, `2e89b164…`),
permissões iguais, restrição de volta, coluna removida e 1 picking adicional de teste copiado.

## Validação em QA — 10/12/2026

QA (`pwynobnbftqcqygjtrdk`), tenant `corelogitrack`, Armazem 01, usuário de coletor com permissão de armazenagem
como `authenticated` (JWT simulado), massa inventada QA-VP-* criada e desfeita na própria bateria.
Pulmão do armazém desligado e regra sem mistura de SKU durante a bateria (desfeito no fim).

| Caso | Esperado | Obtido |
|---|---|---|
| D01 Vários pickings, picking acima do máximo, sem pulmão | `OUTRO_PICKING`, 8 UN, nada sem destino | ✅ |
| D02 Lista de pickings | mapeado (Fracionado, acima do máximo) + não mapeado com saldo; sem o de cancelamento | ✅ |
| D03 Picking fixo, sem espaço, sem pulmão | continua `SEM_DESTINO` | ✅ |
| D04 Com pulmão | continua `PULMAO` | ✅ |
| D05 Espaço só para parte | 2 no picking, 6 para outro picking, 0 sem destino | ✅ |
| F01 Cancelamento em endereço novo sem mín./máx. | `PICKING_NAO_CADASTRADO` adicional, 3 tipos, 1 existente | ✅ |
| F02 Máximo menor que a quantidade | `CAPACIDADE_EXCEDIDA` (picking_novo), nada cadastrado | ✅ |
| F03 Mínimo > máximo | `PICKING_PARAMETROS_INVALIDOS` | ✅ |
| F04 Endereço é picking de outro produto | `PICKING_ENDERECO_OUTRO_PRODUTO` | ✅ |
| F05 Endereço com saldo de outro produto | `ENDERECO_COM_OUTRO_PRODUTO` | ✅ |
| F06 Com tipo/mín./máx. | 2º Fracionado (adicional), 5 UN movidas do cancelamento | ✅ |
| F07 Segunda armazenagem no picking novo | usa o mapeamento, tarefa concluída | ✅ |
| F08 Picking fixo em outro endereço | continua `PICKING_ENDERECO_DIVERGENTE` | ✅ |
| F09 Quantidade acima | `QUANTIDADE_EXCEDIDA` antes da regra de picking | ✅ |
| H01–H05 Regra interna | tipo repetido em picking fixo recusado; tipo livre cadastra principal; inativo reativado; produto sem picking = `PICKING_FIXO_INVALIDO`; picking cheio = `CAPACIDADE_EXCEDIDA` | ✅ |
| H06 Trava do cadastro comum | 2º Fracionado principal continua barrado | ✅ |
| E01–E03 Armazenagem de entrada | quantidade antes do picking; pede tipo/mín./máx.; cadastra e armazena | ✅ |
| S01 Permissões | função interna e `_bkp` fora da API; RPCs só `authenticated` | ✅ |
| S02–S03 Outro tenant | recusado ("Tenant inválido para o usuário autenticado") | ✅ |

Corpo das 4 funções no QA = arquivo da migration (hash normalizado, sem comentários/espaços).
Observação: no QA o filtro "fora o endereço de cancelamento" da função de destino foi aplicado depois da migration
B (ajuste no mesmo dia); o arquivo da migration já contém o ajuste e o hash do QA confere com ele.

Pendente: olhar as duas telas no coletor (360 px) no preview da Vercel apontado para o QA.

## Registro da publicação — 11/12/2026 (aprovada pelo dono: "aprovado. pode subir em produção")
- **Fase 0 (07:35)**: foto ok — as 3 funções com os hashes esperados; última migration 20261205141627;
  restrição de tipo presente, sem coluna nova, sem `_bkp`/função interna; 8.510 pickings (todos ativos;
  eram 8.487 na montagem, crescimento normal da operação).
- **Fase 1**: `picking_produto_picking_adicional` → registrada como 20261211103553 (07:35);
  `armazenagem_varios_pickings` → 20261211103820 (07:38). Ambas sem erro. O main não tinha mudado desde a
  abertura do PR (sem conflito).
- **Verificação (07:38)**: `98_verificacao_pos_deploy.sql` com todos os valores esperados (coluna 1, índice
  parcial 1, restrição antiga 0, 8.510 pickings, 0 adicionais, 3 `_bkp` sem API, função interna sem API,
  RPCs só `authenticated`) e os 4 corpos com os hashes do arquivo/QA.
  Leitura como operador real do tenant do produto 2880069 (role `authenticated`, transação desfeita):
  `rpc_coletor_armazenagem_destino` devolveu `OUTRO_PICKING` com 8 UN e `permite_outro_picking = true`
  para a tarefa de cancelamento do print (picking R5000-P01-N01-A01 com 233 UN, armazém sem pulmão).
  Advisors de segurança: nenhum alerta novo; `finalizar_armazenagem` continua sem `search_path` fixo e as RPCs
  SECURITY DEFINER continuam executáveis por `authenticated`, como já eram antes.
- **Fase 2**: PR #85 com merge na `main` (commit 0575dc6); deployment de produção na Vercel
  `dpl_BLgVmfyHk6gC47b8yyKk8W1Lc3y2`.
- **Limpeza agendada**: apagar `finalizar_armazenagem_bkp_20261210`, `finalizar_armazenagem_cancelamento_bkp_20261210`
  e `rpc_coletor_armazenagem_destino_bkp_20261210` depois de 14 dias sem incidente (a partir de 25/12/2026),
  com aprovação do dono. A reversão depende delas até lá.
