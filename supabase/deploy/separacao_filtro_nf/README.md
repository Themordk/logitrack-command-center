# Release — Separação: filtro por chave de acesso ou nº da NF

No coletor, em Separação › Filtrar lista, entra o campo **"Chave de acesso ou nº da NF"**. O
operador lê o código de barras do DANFE (o Enter do leitor já aplica) ou digita o número da nota,
e a lista mostra só as ondas cujos pedidos têm aquela NF-e. Os outros filtros continuam iguais e
se combinam com o novo. A conferência de saída usa o mesmo painel e **não muda** (o campo só
aparece na separação).

**Situação: aplicada em produção em 01/12/2026 (aprovação do dono: "Aprovado! Pode subir em produção", após validar o Preview).**

## O que entra

| Bloco | Camada | Conteúdo |
|---|---|---|
| A | Banco | `supabase/migrations/20261201190000_separacao_buscar_ondas_notas_fiscais.sql`: `separacao_buscar_ondas` v5, igual à v4 com uma coluna a mais no fim, `notas_fiscais jsonb` = `[{numero, chave}]` |
| B | Frontend | `useOndasFilter` (campo `notaFiscal`, regra em `ondaCorrespondeNotaFiscal`/`filtrarOndasColetor`), `FiltroOndasSheet` (prop `exibirNotaFiscal`), `SeparacaoIniciarPage` (liga o campo), tipo da RPC em `types.ts` |

Não entra: Edge Function, dado alterado, mudança na conferência de saída.

## Regras

- **Banco:** NF-e válidas dos pedidos da onda = `documento_saida_nf` sem `data_cancelamento` (como
  `carga_listar`) e fora de `CANCELADA`/`DENEGADA`/`INUTILIZADA` (em produção há 3 NF INUTILIZADA
  sem data de cancelamento). Onda sem NF devolve `[]`.
- **Filtro (local, como os demais da lista, para continuar valendo offline):** considera só os
  dígitos do que foi lido ou digitado. Até 9 dígitos compara com o **número** da NF (contém,
  ignorando zeros à esquerda, como o filtro de NF-e da Montagem de Carga); acima de 9, com a
  **chave de acesso** (contém; a chave inteira de 44 dígitos é o caso do leitor). Sem dígito
  nenhum, não encontra onda.
- A NF só existe na separação quando o faturamento é antes da separação. Em produção, em 01/12,
  12 das 27 ondas em separação já tinham NF.

## Ordem

1. Fase 0 — `00_foto_pre_deploy.sql` (todos os `*_ok` = true).
2. Fase 1 — banco: a migration do bloco A (`apply_migration`, nome `separacao_buscar_ondas_notas_fiscais`).
3. Verificação — `98_verificacao_pos_deploy.sql` (esperado ao lado de cada campo) + advisors de
   segurança (esperado: nada novo; a função já existia com os mesmos grants).
4. Fase 3 — frontend: merge do branch `feat/separacao-filtro-nf` na `main`.

**Banco antes do front.** O front atual funciona com o banco novo (a coluna a mais é ignorada).
O front novo com o banco antigo também abre, mas o campo de NF não encontraria nenhuma onda.

## Riscos

- `DROP` + `CREATE` da função (o tipo de retorno muda): acontece na transação da migration; uma
  chamada do coletor exatamente nesse instante espera o fim da transação (milissegundos). Grants
  refeitos iguais aos de antes (authenticated e service_role; anon não).
- Custo: a subconsulta das NF sobre todas as ondas em separação da produção levou 2,3 ms (índices
  `idx_mov_saida_doc_movimento` e `idx_documento_saida_nf_documento`).
- Coletor que estava com a lista em cache (offline) antes da publicação: o campo de NF não acha
  nada até a lista ser atualizada (botão de atualizar ou ao reabrir a tela online).

## Testes

### QA (`pwynobnbftqcqygjtrdk`), como `authenticated` com `request.jwt.claims`, em blocos desfeitos

| Teste (arquivo em `supabase/tests/`, só QA) | Resultado |
|---|---|
| `separacao_buscar_ondas_notas_fiscais_qa.sql` · onda sem NF | `notas_fiscais = []` em todas |
| NF AUTORIZADA + CANCELADA (com data) + INUTILIZADA (sem data) no pedido | só a autorizada, com número e chave |
| Duas NF válidas | 2 itens |
| Outras ondas da lista | não recebem a NF |
| Outro tenant / usuário de outra sessão | recusados (`Tenant inválido…` / `USUARIO_SESSAO_INVALIDO`) |
| anon | sem EXECUTE |
| `separacao_buscar_ondas_notas_fiscais_reversao_qa.sql` · reversão | hash volta a `94713887…` (= produção), grants iguais |
| Paridade v4 × v5 | mesmas ondas, mesma ordem e mesmas 13 colunas para os 6 usuários do tenant de QA |

Resultado: **0 falhas** nas duas baterias. A v5 ficou aplicada no QA (hash `fbb23ca4…`) para
testar o Preview do frontend.

### Frontend

- Novos: `src/hooks/__tests__/useOndasFilter.test.ts` (15) e
  `src/components/coletor/__tests__/FiltroOndasSheet.test.tsx` (4): chave completa, chave com
  espaços, parte da chave, número com e sem zeros, número não procura dentro da chave, lista sem a
  coluna (cache antigo), filtro salvo antes do campo novo, combinação com os outros filtros,
  campo ausente na conferência, Enter do leitor, limpar.
- vitest 741/741 · build ok · `design:check` sem piora (−2 cores fixas, linha de base atualizada) · tsc sem erro.

### Roteiro de fumaça no Preview (QA)

1. Coletor › Separação › Filtrar lista: aparece "Chave de acesso ou nº da NF".
2. Ler a chave de um DANFE de pedido de onda liberada: lista fica só com a onda dele.
3. Digitar o número da NF sem os zeros: mesma onda. Limpar filtros: lista completa.
4. Coletor › Conferência › Filtrar lista: sem o campo novo.

## Registro

| Quando | O quê | Resultado |
|---|---|---|
| 01/12/2026 | Foto da produção (leitura) | `funcao_ok`, `sem_coluna_nova_ok`, `grants_ok` = true; última migration `20261201175915`; 24 ondas em separação; 494 NF válidas |
| 01/12/2026 | QA: migration + baterias | aplicada; 0 falhas; reversão ensaiada |
| 01/12/2026 15:51 | Preview da Vercel (QA) | `feat/separacao-filtro-nf` @ 2300658, READY; validado pelo dono |
| 01/12/2026 15:55 | Fase 0 — foto da produção | todos os `*_ok` = true; hash `94713887…`; última migration `20261201175915`; 23 ondas em separação; 494 NF válidas |
| 01/12/2026 15:56 | Fase 1 — migration em produção | ok; registrada como `20261201185617` |
| 01/12/2026 15:56 | Verificação | hash `fbb23ca4…` (= QA), coluna nova, 1 versão só, grants iguais (authenticated e service_role sim, anon não), contagens iguais à foto |
| 01/12/2026 15:57 | Fumaça (como authenticated, 5 usuários, só leitura) | 33 linhas, 16 com NF, 0 com a coluna inválida |
| 01/12/2026 15:57 | Advisors de segurança | nada novo; para esta função só o aviso que já existia (SECURITY DEFINER executável por authenticated) |
| 01/12/2026 | Fase 3 — frontend | PR para a `main` (ver abaixo) |
