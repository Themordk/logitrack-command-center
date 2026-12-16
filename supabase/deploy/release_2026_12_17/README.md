# Release 17/12/2026 · Histórico de movimentações, consulta de HU e movimentos do pulmão

Branch de release: `release/2026-12-17` (main + #94 + #98 + #93, conflitos resolvidos).
Situação: **pacote montado, aguardando aprovação do dono**. Produção não foi tocada.

## O que entra

| Bloco | O que é | PR | Banco | Frontend |
|---|---|---|---|---|
| A | Histórico de movimentações: busca por SKU, HU ou lote; código da HU na coluna | #94 `feat/historico-busca` | `historico_busca/indice_producao.sql` + `supabase/migrations/20261214213000_historico_movimentos_busca_sku_hu_lote.sql` | `MovimentacoesReportPage`, `movimentacoes.service` |
| B | Consulta de HU no coletor: situação, conteúdo, histórico, verificar local | #98 `feat/consulta-hu` | `supabase/migrations/20261216213000_hu_consulta_coletor_situacao.sql` | `ConsultaHUPage`, `huService`, `huExibicao` |
| C | Movimentos do pulmão (coletor e web), configurações do armazém por etapa, permissões em Operação | #93 `feat/movimentos-pulmao` | `mov_pulmao/migrations/20261214190000…190700` (8 arquivos) + 3 índices `CONCURRENTLY` | Movimentar pulmão e Tarefas de movimentação (coletor), Movimentação de pulmão (web), `ArmazemConfigModal` novo |

Não entra: PR #81 (cores no coletor, de 04/12, nunca juntado), o que está no QA sem arquivo (ocorrências configuráveis,
saneamento de coringa, ajustes do LMS) e a decisão pendente do cartão "Sugestão de picking". Baterias `qa_*` e o schema `qa` nunca vão para produção.

## Conferências feitas em 16/12/2026

| Item | Resultado |
|---|---|
| Produção × repositório | Produção está em `20261215102448` (inv_livre_zerar). Nenhuma migration dos blocos A, B e C está lá |
| Corpo das funções dos pacotes × QA | 68 funções: iguais ao QA, a menos de comentários; o catálogo das configurações é o mesmo JSON |
| Trechos que o bloco C substitui em funções de produção | 15 âncoras, todas presentes **uma vez** nas funções de produção |
| Chamadas do bloco C a funções de produção | só a funções que existem em produção, com a mesma assinatura |
| RPCs chamadas pelo frontend novo | 30, todas criadas pelos próprios pacotes |
| Dados de produção que as restrições novas exigem | 0 eventos de HU fora da lista nova; 0 reservas de tipo fora de PICKING/HU; 0 regras duplicadas por armazém; objetos novos ainda não existem |
| Frontend integrado (`release/2026-12-17`) | `tsc` ok; `vitest` 172 arquivos, 1.125 testes; `vite build` ok; `design:check` melhorou (travado) |
| Baterias no QA | histórico 11/11; consulta HU 10/10; pulmão 16/16, config 12/12, persistência 44/44, regras 35/36 (caso 36 = decisão pendente), ordem 3/3 |
| Ensaio de foto + verificação + reversão no QA | ok em 16/12 (ver Registro) |

Produção hoje: 6 tenants, 12 armazéns, 9 linhas em `armazem_config`, ledger com 78.990 linhas (48 MB), 3 HUs armazenadas.

## Ordem (uma janela, ~40 min com conferências)

**Fase 0 · foto** — `00_foto_pre_deploy.sql`. As 18 funções precisam vir `ok = true`; senão, PARAR.

**Fase 1 · banco** (uma migration por vez, conferindo o resultado de cada uma)
1. A · índice do lote: `historico_busca/indice_producao.sql` (fora de transação; conferir `indisvalid`).
2. A · `historico_movimentos_busca_sku_hu_lote`.
3. B · `hu_consulta_coletor_situacao`.
4. C · índices do ledger, fora de transação, um por vez (README do `mov_pulmao`, passo 3).
5. C · `mov_pulmao_enum_avulso` (sozinho: valor novo de enum).
6. C · `mov_pulmao_estrutura`, `_regras`, `_config_rpcs`, `_motor`, `_coletor`, `_ordens`, `_ajustes`.

**Fase 2 · verificação** — `98_verificacao_pos_deploy.sql` (esperado ao lado de cada campo) e advisors de segurança.

**Fase 3 · frontend** — merge de `release/2026-12-17` na `main`; acompanhar a Vercel e os erros nos primeiros 30 min.

**Fase 4 · liberar para as pessoas** — em Perfis de Acesso, dar `Movimentação de pulmão` (Operação) e
`Movimentar pulmão` (Coletor › Estoque) a quem vai usar: as permissões novas só nascem para perfis de acesso total.
Avisar a equipe: a transferência passa a ser só picking → picking; pulmão e HU vão por Movimentar pulmão.

Se a Fase 1 falhar no bloco C: reverter só o C (`99_reversao.sql`, bloco C) e publicar o frontend sem o pulmão
(merge de #94 e #98, que não dependem do #93).

## Reversão
`99_reversao.sql`, por bloco e na ordem C → B → A; sempre voltar o frontend antes. Os corpos antigos vêm da foto da Fase 0
(`deploy_rel_20261217`). Não voltam: valor `AVULSO` do enum, coluna `estoque_movimento.hu_destino_id`, tipos de tarefa e permissões (ficam sem uso).
O schema `deploy_rel_20261217` sai após 14 dias sem incidente, com aprovação do dono.

## Registro

| Quando | Passo | Resultado |
|---|---|---|
| 16/12 19:20 | Ensaio no QA (foto + 98 + reversão numa transação desfeita) | não rodou: o conector pediu confirmação e ninguém respondeu. Refazer antes da janela |
| 16/12 | Ensaio no QA, 2ª tentativa | ok: 98 como esperado no QA; depois da reversão, tabelas 0, cron 0, colunas novas 0, `verificar_local_lido` 0, unique antiga de regra 1 |
| 16/12 19:22 | Aprovação do dono | "plano aprovado, pode subir em produção" |
| 16/12 | Fase 0 · foto em produção | 18/18 funções ok; última migration 20261215102448; nenhum objeto novo; ledger 78.990; estoque 605.201,8383; 4 execuções em andamento |
| 16/12 | Fase 1 · A | índice `ix_estoque_movimento_lote_criado` (CONCURRENTLY) ok; `historico_movimentos_busca_sku_hu_lote` ok |
| 16/12 | Fase 1 · B | `hu_consulta_coletor_situacao` ok |
| 16/12 | Fase 1 · C | 3 índices do ledger (CONCURRENTLY) ok; `enum_avulso`, `estrutura`, `regras`, `config_rpcs`, `motor`, `coletor`, `ordens`, `ajustes` ok, sem erro |
| 16/12 19:44 | Fase 2 · verificação | todos os campos como esperado: migrations 10, tabelas 4 com RLS, tipos 30, módulos web 18 / coletor 42, cron 2, índices válidos 4, marcadores todos true, ledger e estoque iguais à foto, HUs armazenadas {"true": 3} |
| 16/12 19:45 | Fase 2 · advisors de segurança | nada novo relevante: objetos da release só aparecem no aviso geral de RPC definer executável por `authenticated` (padrão do projeto); `mov_operacao` com RLS e sem policy é de propósito (só as RPCs gravam). `fn_provisionar_tenant_completo` sem search_path fixo já era assim antes |
