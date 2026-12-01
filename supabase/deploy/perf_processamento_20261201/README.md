# Release 01/12/2026 — Performance de processamento do banco (Fases 0 e 1)

Plano aprovado pelo dono em 01/12/2026 ("Plano aprovado, pode começar a execução", com o
cancelamento das 20 ondas paradas). Medição: `pg_stat_statements` de 26/11 a 01/12/2026.

## O que entra

| Bloco | Camada | Arquivo | Situação |
|---|---|---|---|
| A | Dado | Cancelamento das 20 ondas CRIADA do tenant CORE LogiTrack bloqueadas por `SEM_ESTOQUE_DISPONIVEL` desde jul–set/2026, via `fn_cancelar_onda_carregamento` (lista em `snapshot_ondas_canceladas_20261201.csv`) | Aplicado em produção 01/12 ~14:00 |
| B | Banco | `20261201170500_cron_expurgo_job_run_details.sql` (expurgo inicial de 2,24 mi linhas feito à parte, em lotes) | Aplicado em produção |
| C | Banco | `20261201171000_drop_indices_duplicados.sql` (rodado comando a comando, `CONCURRENTLY`) | Aplicado em produção |
| D | Banco | `20261201172000_backoff_liberacao_automatica_onda.sql` | Aplicado em produção |
| E | Banco | `20261201173000_sync_erp_sem_update_vazio.sql` | Aplicado em produção |
| F | Banco | `20261201174000_heartbeat_impressora_throttle.sql` | Aplicado em produção |
| G | Banco | `20261201175000_rpc_busca_produto_trigram.sql` | Aplicado em produção |
| H | Frontend | `produtoBuscaService` + coletor › Consulta de produto › Buscar usando as RPCs do bloco G | Branch `perf/busca-produto-rpc-trigram` (preview) |

A versão anterior de cada função alterada ficou no banco como `<função>_bkp_20261201`, sem acesso
pela API. Cada migration tem reversão em `supabase/rollback/20261201_*_reverter.sql`.

## Resultado medido

- `cron_liberar_separacao_automatica`: 1,47 s → ~0,2 s por execução (era 45% do tempo do banco).
- Busca de produto no coletor: 501 ms → 35 ms (texto) e 22 ms (EAN), mesma consulta, mesmo tenant.
- Sync ERP: envio idêntico de parceiro/id_map não regrava (testado em bloco desfeito).

## Riscos

- Pedidos das ondas canceladas voltaram para a fila (status 0). Só o pedido 48 tinha importação
  concluída e gerou a onda 5152, que entrou no backoff.
- `integracao.id_map.atualizado_em` e `parceiro_codigo_erp.atualizado_em` passam a marcar a última
  mudança, não o último envio. Nenhuma função do banco lê esses campos.
- O expurgo inicial de `cron.job_run_details` gerou um pico de WAL que atrasou o Realtime ~10 s
  por volta das 14:01.

## Ordem do bloco H

Banco já está pronto (bloco G). Merge do branch na `main` depois de validado o preview; o front
antigo continua funcionando com o banco novo.
