# Fase 2 · Etapa 1 — uma execução do sync por vez (Omie)

Plano aprovado em 02/12/2026. Publicação em produção só na janela noturna (19h–7h, horário de Fortaleza)
ou com o dono acompanhando. Nada aqui toca o retorno ao ERP (`sync-retorno`, `retorno-dispatcher`).

## O que entra

| Peça | Arquivo | Efeito com a trava desligada |
|---|---|---|
| Painel de saúde `integracao.vw_sync_saude` | `migrations/20261202140000_sync_saude_painel.sql` | Só leitura (já em QA e produção) |
| Colunas `sync_config.opcoes`, `em_execucao_ate`, `execucao_id`, `execucao_iniciada_em` | `migrations/20261202150000_sync_trava_execucao.sql` | Ficam vazias |
| RPCs `integracao_sync_iniciar` / `_renovar` / `_finalizar` (só `service_role`) | mesma migration | `iniciar` devolve `permitido` sem gravar |
| Disparador `cron_disparar_sync_entidade` v3 (backup `_bkp_20261202`) | mesma migration | Filtro novo é sempre verdadeiro |
| Edge Function `sync-entidade` v17 | `functions/sync-entidade/index.ts` | Igual à v16 |

### Com `opcoes.trava = true` numa configuração

- Uma execução por tenant/empresa/entidade. A segunda sai sem chamar o Omie (`status: 'ignorado'`, `motivo: 'EM_EXECUCAO'`).
- A vez dura `ttl_trava_s` (padrão 300 s, limite 60–900), é renovada a cada página e devolvida no fim (`finally`).
  Execução derrubada (546) perde a vez sozinha quando o TTL vence; a execução antiga não renova nem solta a nova.
- Orçamento de tempo: para depois da página em que passar de `orcamento_ms` (padrão 100000) e grava o cursor; o próximo ciclo continua.
- `max_paginas` limita as páginas por execução (sem a chave, vale o limite atual do handler).
- `REDUNDANT` do Omie: no máximo 3 tentativas (na v16 era ilimitado).
- Se as RPCs falharem ou não existirem, a função segue sem trava (comportamento da v16).

Opções em uso em produção (ajustadas em 02/12 depois de observar):
```json
{"trava": true, "ttl_trava_s": 160, "orcamento_ms": 100000}
```
e em `pedidos_saida` `"orcamento_ms": 50000`.

Por quê: a Edge Function é encerrada em 150 s de relógio (sem 546 nem log). Em `pedidos_saida` da Jrpneus
uma página leva 65–75 s; com orçamento de 100 s a execução fazia a 2ª página e passava de 150 s, salvando o
cursor sem gravar o `sync_log`. Regra: orçamento + tempo da página mais lenta < 150 s. TTL de 160 s faz a vez
de uma execução encerrada vencer logo depois do limite de relógio.

## Validação em QA (02/12/2026)

QA × produção: `cron_disparar_sync_entidade` v2 com o mesmo md5 nos dois (`4da1af909dd8aa42ebf7cee5fc299fc7`) antes da migration.

| Item | Resultado |
|---|---|
| Migration `20261202150000` aplicada no QA | ok |
| Bateria `qa.fn_teste_sync_trava()` (`qa_teste_sync_trava.sql`) | 12 ok, 0 falhas |
| Reversão executada no QA dentro de bloco desfeito | disparador volta ao md5 da v2; colunas removidas |
| `deno check` da v16 e da v17 | sem erros nos dois |

Casos da bateria: trava desligada não grava · pega a vez · segunda execução recusada · disparador pula a configuração
em execução · só o dono renova · TTL 60–900 s · só o dono solta · vez vencida é retomada sem interferência da antiga ·
TTL e opções vindos de `opcoes` · sem configuração permite · só `service_role` executa e backup fechado ·
`authenticated` recebe permissão negada.

A concorrência entre duas execuções simultâneas é garantida pelo `UPDATE … WHERE em_execucao_ate IS NULL OR < now()`:
a segunda espera o bloqueio da linha, reavalia a condição e não atualiza nada.

Não testado no QA: a Edge Function contra o Omie (o QA não tem conexão Omie nem configurações de sync).
**Atenção:** no QA o disparador aponta para a URL das funções de produção. Não crie `sync_config` ativa no QA fora de bloco desfeito.

md5 esperados depois da migration (iguais no QA):

| Função | md5 |
|---|---|
| cron_disparar_sync_entidade (v3) | 396183338b5496a146c55053e31cd169 |
| cron_disparar_sync_entidade_bkp_20261202 | bdd3eab3a2b28c57b3e2eee690bcedfa |
| integracao_sync_iniciar | f6bd2631e8ca435131358dc7de402512 |
| integracao_sync_renovar | 59ba637961cb5cc70d3ec3a72537fc17 |
| integracao_sync_finalizar | 68b5068a0ae6373c769c4c6e2869cbf1 |

## Publicação em produção (`dcpmykhxysvxnpgmlyli`)

1. Conferir que o disparador ainda está na v2: md5 `4da1af909dd8aa42ebf7cee5fc299fc7`.
2. Aplicar `migrations/20261202150000_sync_trava_execucao.sql`. Conferir os md5 da tabela acima.
3. Publicar `sync-entidade` v17 (`verify_jwt` igual ao da v16). Com a trava desligada nada muda.
4. Observar 15 min em `vw_sync_saude`: execuções e erros iguais aos de antes.
5. Ligar por tenant, nesta ordem, com 30 min de observação entre um e outro:
   ```sql
   update integracao.sync_config
      set opcoes = opcoes || '{"trava": true, "ttl_trava_s": 180, "orcamento_ms": 100000}'
    where tenant_id = '<tenant>' and ativo;
   ```
   CORE LogiTrack → Jrpneus → JRLUB.
6. Acompanhar 48 h:
   ```sql
   select tenant, entidade, execucoes_24h, sobrepostas_24h, erros_24h, erros_concorrencia_omie_24h,
          minutos_desde_ultimo_sync, duracao_media_s
     from integracao.vw_sync_saude where ativo order by sobrepostas_24h desc;
   ```
   Esperado: `sobrepostas_24h` e `erros_concorrencia_omie_24h` caindo para perto de zero; `minutos_desde_ultimo_sync`
   não cresce em entidades de 1 minuto.

## Publicado em 02/12/2026 (com o dono acompanhando)

| Hora (Fortaleza) | Passo |
|---|---|
| 10:50 | Migration aplicada; md5 conferidos (iguais ao QA) |
| 10:51 | `sync-entidade` v17 publicada (conteúdo conferido byte a byte com o repositório) |
| 10:56 | Trava ligada na CORE LogiTrack |
| 11:01 | Trava ligada na Jrpneus |
| 11:07 | Trava ligada na JRLUB (antecipada: as execuções de pedidos sem trava da JRLUB dividiam o worker com as da Jrpneus e as duas morriam juntas com 546 `WORKER_RESOURCE_LIMIT`) |
| 11:32 | `ttl_trava_s` 160 em tudo e `orcamento_ms` 50000 em `pedidos_saida` |

Primeira meia hora com as três ligadas: 0 execuções sobrepostas, 0 erros, 0 respostas 546 (antes: 2–4 a cada
10 min) e requisições REST do sync de ~17 mil para ~12 mil a cada 10 min. Jrpneus `pedidos_saida` voltou a
gravar execuções (estava sem execução concluída desde 09:23).

## Reversão

- Desligar só um tenant (imediato): `update integracao.sync_config set opcoes = opcoes - 'trava', em_execucao_ate = null, execucao_id = null where tenant_id = '<tenant>';`
- Tudo: `rollback/20261202_sync_trava_execucao_reverter.sql` (testado no QA). A v17 tolera a ausência das RPCs;
  voltar a função para a v16 é opcional (código em `git show c55d005:supabase/functions/sync-entidade/index.ts`).

---

# Fase 2 · Etapa 2 — pular o que não mudou

Tudo desligado por padrão. Liga por configuração: `sync_config.opcoes.hash_modo` = `sombra` ou `ativo`
(`revalidar_min`, padrão 60, é o prazo máximo para reprocessar um registro mesmo sem mudança).

| Peça | Arquivo |
|---|---|
| `id_map.hash_conteudo` / `hash_em`, `integracao_sync_hash_buscar`, `integracao_sync_hash_gravar`, `integracao_sync_digest` | `migrations/20261202170000_sync_hash_conteudo.sql` |
| `integracao_upsert_produto` v4 e `integracao_upsert_embalagem` v3: só regravam quando algum valor muda (cópias `_bkp_20261202`) | mesma migration |
| `sync-entidade` v18 | `functions/sync-entidade/index.ts` |
| Reversão | `rollback/20261202_sync_hash_conteudo_reverter.sql` |

## Como funciona

- **Marca** = SHA-256 de `versão | entidade | config_extra | registro do Omie` (JSON com chaves ordenadas). Qualquer
  mudança no registro do Omie, na configuração do tenant ou na versão da marca faz o registro ser reprocessado.
- Uma busca por página (`integracao_sync_hash_buscar`) e uma gravação por página (`integracao_sync_hash_gravar`).
- A marca só é gravada quando o registro foi concluído sem nenhuma falha (pedido: cliente, todos os produtos e itens;
  recebimento: detalhe e itens; produto: grupo e embalagem). Registro incompleto volta no ciclo seguinte.
- Só atualiza mapeamento que já existe (`id_map`) e aponta para o mesmo registro; não cria mapeamento.
- **Sombra**: processa tudo como hoje; para os registros que o modo ativo pularia, compara o retrato dos dados do WMS
  antes e depois (`integracao_sync_digest`, só os campos que o sync grava). Diferença = `divergentes` no
  `sync_log.payload_amostra.hash`.
- **Ativo**: pula registro com a mesma marca confirmada há menos de `revalidar_min`.
- Qualquer falha das RPCs de marca: a página segue pelo caminho de hoje (`falhas` no contador).

## Validação (QA e local, 02/12/2026)

| Item | Resultado |
|---|---|
| Migration aplicada no QA; código no banco igual ao do arquivo (md5 de cada função) | ok |
| `qa.fn_teste_sync_hash()` (`qa_teste_sync_hash.sql`) | 7 casos, 0 falhas: 120 chamadas de produto v4 × v3 e 120 de embalagem v3 × v2 com resultado idêntico (sem mudança, com mudança, inserção, religação de SKU, regras SEMPRE/SE_VAZIO/SOMENTE_CRIACAO); sem mudança a v4/v3 não grava a linha; marcas; retrato; permissões |
| Conferência: v3 regravou 40 de 40 produtos sem mudança; v4 regravou 0 de 40; com mudança, 40 de 40 | ok |
| `deno check` da v18 | sem erros |
| Reversão executada no QA em bloco desfeito | produto volta ao md5 da v3 (`d0e760bb…`), embalagem ao da v2 (`56635b66…`), colunas e RPCs removidas; QA segue na Etapa 2 depois do teste |
| Teste local (`harness/`) | `atual` = v17 chamada a chamada (49 chamadas); `sombra` = mesmas gravações; `ativo` pula 4 de 4 iguais, processa só o alterado, revalida após 60 min, não marca registro incompleto, cai no caminho de hoje se a busca de marca falha |

## Publicação

1. Conferir no banco: `integracao_upsert_produto` md5 `d0e760bb1d78cf4fe088a45e827756af`; embalagem sem CR md5 `56635b6603add7d0de9d8d52bf09e595`.
2. Aplicar `20261202170000_sync_hash_conteudo.sql` e conferir os md5 (produto v4 `12d0f8cf5e66df5d69dc000d1036c393` pela definição completa; `prosrc` da embalagem v3 `7da887c8bc1cda49486f35ea8f9419ee`).
3. Publicar `sync-entidade` v18 (modo `atual` em todos: igual à v17). Conferir o conteúdo publicado com o do repositório.
4. Ligar a sombra por tenant (CORE → Jrpneus → JRLUB):
   ```sql
   update integracao.sync_config set opcoes = opcoes || '{"hash_modo":"sombra","revalidar_min":60}'
    where tenant_id = '<tenant>' and ativo and entidade <> 'nf_pedido_saida';
   ```
5. Acompanhar 24–48 h:
   ```sql
   select t.nome, l.entidade, count(*) execucoes,
          sum((l.payload_amostra->'hash'->>'iguais')::int) iguais,
          sum((l.payload_amostra->'hash'->>'alterados_ou_vencidos')::int) a_processar,
          sum((l.payload_amostra->'hash'->>'divergentes')::int) divergentes,
          sum((l.payload_amostra->'hash'->>'falhas')::int) falhas
     from integracao.sync_log l join tenant t on t.id = l.tenant_id
    where l.criado_em > now() - interval '24 hours' and l.payload_amostra ? 'hash'
    group by 1, 2 order by 1, 2;
   ```
   Avança para `ativo` só com `divergentes` = 0. Se `iguais` ficar em zero depois da 2ª volta, o registro do Omie tem
   um campo que muda a cada consulta e precisa sair da marca.

## Publicado em 02/12/2026 (com o dono acompanhando)

| Hora (Fortaleza) | Passo |
|---|---|
| 15:06 | Migration aplicada em produção; md5 conferidos (iguais ao QA) |
| 15:10 | `sync-entidade` v18 publicada (conteúdo conferido byte a byte com o repositório); modo `atual` em todos |
| 15:14 | Sombra ligada na CORE LogiTrack (`revalidar_min` 60) |

Primeiros ciclos da CORE em sombra: 1ª passada gravou as marcas (pedidos 8, recebimentos 6); a partir da 2ª, pedidos
8 de 8 e recebimentos 6 de 7 iguais, 0 divergência, 0 falha. As quedas 546 seguiram no ritmo de antes da publicação
(1 a 2 workers por hora, iguais na v17).

## Reversão

- Voltar um tenant ao caminho de hoje (imediato): `update integracao.sync_config set opcoes = opcoes - 'hash_modo' where tenant_id = '<tenant>';`
- Forçar reprocessamento total de uma entidade: `update integracao.id_map set hash_em = null where tenant_id = '<tenant>' and entidade = '<entidade>';`
- Tudo: `rollback/20261202_sync_hash_conteudo_reverter.sql`. A v18 tolera a ausência das RPCs (página pelo caminho de hoje).
