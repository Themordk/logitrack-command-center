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

Opções sugeridas para ligar:
```json
{"trava": true, "ttl_trava_s": 180, "orcamento_ms": 100000}
```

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

## Reversão

- Desligar só um tenant (imediato): `update integracao.sync_config set opcoes = opcoes - 'trava', em_execucao_ate = null, execucao_id = null where tenant_id = '<tenant>';`
- Tudo: `rollback/20261202_sync_trava_execucao_reverter.sql` (testado no QA). A v17 tolera a ausência das RPCs;
  voltar a função para a v16 é opcional (cópia em `/tmp` não vale: `git show c55d005:supabase/functions/sync-entidade/index.ts`).
