# Release · Hora e dia de Fortaleza nas listas de Ondas e Movimento de Entrada (05/12/2026)

Relato do dono (05/12/2026 08:42): na lista de Ondas de Carregamento a hora da onda aparecia 3 h adiantada
em relação a Fortaleza.

## Causa

- `listar_ondas_carregamento` / `rpc_ondas_carregamento_lista` devolviam `data_emissao` como
  `timestamp without time zone` (`ms.data_emissao::timestamp` com a sessão do banco em UTC). A tela lia
  "11:37" sem fuso como hora local e mostrava 3 h a mais.
- Os filtros "Data de / Data até" das Ondas e do Movimento de Entrada usavam o dia de UTC: o que é
  criado depois das 21h em Fortaleza caía no dia seguinte.
- Varredura das funções do banco: nenhuma outra função usada pelas telas devolve data sem fuso; os
  relatórios já filtram com `AT TIME ZONE`.

## O que entra

| Camada | Mudança |
|---|---|
| Banco | `20261205120000_fuso_listas_ondas_entrada.sql`: as duas funções das Ondas são recriadas com `data_emissao timestamptz` e filtro pelo dia de Fortaleza (mesmos argumentos, grants e comentário); `listar_movimentos_entrada` muda só o filtro de datas (CREATE OR REPLACE) |
| Frontend | Nenhuma: a tela já formata com `formatDateTime` em America/Fortaleza; com o fuso na resposta passa a mostrar a hora certa |

Compatibilidade: a tela atual funciona com o banco novo e vice-versa (com o banco antigo só volta o problema).

## QA (projeto pwynobnbftqcqygjtrdk), 05/12/2026

- Arquivo de partida reproduz produção (hash de `listar_ondas_carregamento` igual a `8761f861…`).
- Migration aplicada. Desfazendo só as linhas alteradas, as três funções ficam idênticas às de produção; `anon` sem EXECUTE, `authenticated` com EXECUTE; 3 funções, sem sobrecarga.
- Teste como usuário real (role `authenticated` + `request.jwt.claims`, transação desfeita), registro marcado às 22:30 de 04/12 em Fortaleza (01:30 UTC de 05/12):
  - Ondas: `data_emissao` = `2026-12-05 01:30:00+00` (22:30 em Fortaleza); aparece no filtro de 04/12 e não no de 05/12.
  - Movimento de Entrada: aparece no filtro de 04/12 e não no de 05/12.
- Reversão (`99_reversao.sql`) em transação desfeita: as três funções voltam idênticas às de produção.

## Fases para produção (só com "pode aplicar em produção")

- [x] Fase 0 — `00_foto_pre_deploy.sql`: três `ok = true`, `migration_ja_aplicada = 0`, `overloads = 3`.
- [x] Fase 1 — `apply_migration fuso_listas_ondas_entrada` com o arquivo da migration.
- [x] Verificação — `98_verificacao_pos_deploy.sql` e advisors de segurança sem item novo.
- [x] Fase 3 — merge do PR (só documentação e migration; não muda a tela).

## Se algo falhar

| Onde | O que fazer |
|---|---|
| Fase 0 não bate | Parar: a função mudou em produção depois da montagem. |
| Fase 1 com erro | Nada fica gravado (uma transação). Corrigir e reaplicar. |
| Depois de publicado | `99_reversao.sql` (volta a hora sem fuso e o dia de UTC). |

## Registro

### Produção — 05/12/2026 (horário de Fortaleza)
- **11:12 · Fase 0:** três `ok = true`; última migration `20261205000843`; migration não aplicada; 3 funções.
- **11:13 · Fase 1:** `apply_migration fuso_listas_ondas_entrada` ok (versão `20261205141342`).
- **11:16 · Verificação:** `migration_registrada = 1`, `overloads = 3`, `rpc_data_com_fuso = true`, `listar_data_com_fuso = true`, filtros de Fortaleza nas duas listas, `anon` sem EXECUTE e `authenticated` com EXECUTE.
- **Teste como usuário real** (transação desfeita), maior cliente: onda mais recente nº 7045 com `data_emissao = 2026-12-05 14:16:19+00` = 11:16 em Fortaleza (hora real da criação); 38 ondas e 6 movimentos de entrada no filtro de hoje.
- **Advisors de segurança:** iguais à linha de base (comparação do resultado inteiro, sem diferença).
- **11:18 · Fase 3:** merge do #83 (`c10f543`); Vercel `dpl_GmBsUGjisKFRm8sioWS21H5o3KKK` em READY.
- **Pós-publicação:** sem erros de runtime na Vercel e sem erros no Postgres desde 11:13; chamadas às funções alteradas sem falha.
- **Desvios:** nenhum.
