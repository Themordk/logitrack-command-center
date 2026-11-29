# Release · Retorno ao ERP (Importar do ERP) + Permissões · 29/11/2026

Pacote para produção (Supabase `dcpmykhxysvxnpgmlyli` + Vercel `main`) do que está na branch
`feat/armazenagem-fluxo` e ainda não foi publicado. Montado e conferido no QA (`pwynobnbftqcqygjtrdk`).

**Aplicar em produção só com a autorização do dono para esta release, fora do pico, com PITR conferido.**

## O que entra

| Bloco | O quê | Commits | Banco | Edge | Front |
|---|---|---|---|---|---|
| A | Retorno ao ERP: evento de movimentação interna (`estoque.estrutura_alterada`) e botão **Importar do ERP** configurável por fluxo (prévia, confirmar, cancelar) | b860d474, 9f8be72b | 4 migrations `20261126190000..190300` | retorno-dispatcher | sim |
| B | Nó **Gravar no LogiTrack** com os campos do cadastro vindos da documentação da API (obrigatórios marcados) | 51acd2e0 | `20261129120000_retorno_gravar_contrato_doc` | retorno-dispatcher | sim |
| C | Botão Importar do ERP só ativo com fluxo configurado (Omie continua pelo caminho atual, sync-entidade) | 3978beca | `20261129140000_retorno_importacao_botao_habilitado` | — | sim |
| D | Cadastros: botões Novo / Editar / Excluir seguem Criar / Editar / Excluir do perfil | 38ba5515, fab42dc1 | — | — | sim |
| E | Operação: permissão por ação (26 ações) com bloqueio no banco | ecbd6658 | `20261129180000_permissoes_acoes_operacao` | — | sim |
| — | Merge da `main` na branch (conflitos em AGENTS.md e linha de base da catraca) | 26e3c9ec | — | — | — |

O `retorno-dispatcher` de produção (v6) é o código anterior ao S1: ele também passa a enviar
`p_resultado`/`p_mensagem` do nó "Atualizar documento", que o banco de produção já aceita.

### O que não entra
- `supabase/deploy/*/qa_teste_*.sql`, o schema `qa` e a função `qa.fn_teste_acao_aninhada` (só QA).
- Migrations que estão no QA de outras frentes: `inventario_onda1_*`, `rpc_relatorio_inventario_usuario_tipo`
  (incluem uma `rpc_inventario_alterar_status` que não está no repositório).
- `integration-gateway` e `sync-entidade`: sem mudança.
- Configuração de fluxos Omie: nenhuma (decisão do dono; Omie segue pelo sync-entidade).

## Conferido antes (29/11/2026)

| Item | Situação |
|---|---|
| Aprovação do dono para esta release | ✅ 29/11/2026 |
| Janela fora do pico | ✅ domingo 13:30–13:50 (banco ~10 min com a conferência; 0 tarefas em execução na foto) |
| PITR / backup recente no painel | ⚠️ não confirmado explicitamente pelo dono; a reversão é o `99_reversao.sql` |
| Nenhuma das 7 migrations em produção | ✅ (última: `20261127133122` fase10_38) |
| Dependências do pacote existem em produção (15 funções, 14 tabelas, pg_cron) | ✅ |
| 12 funções recriadas inteiras: corpo de produção = versão "anterior" dos rollbacks (md5 sem espaços) | ✅ 12/12 |
| 15 funções de ação: uma assinatura cada em produção (a migration edita por inserção de linha) | ✅ |
| `fn_provisionar_tenant_completo` de produção tem a linha de referência do seed do corte | ✅ |
| Rotas dos 9 botões Importar existem em `integracao.api_doc` de produção | ✅ |
| Testes no QA como usuário real (permissões por ação) | ✅ 13/13 (`supabase/deploy/permissoes_acoes_operacao/qa_teste_*.sql`) |
| Testes no QA do Gravar com contrato | ✅ 8/8 (`supabase/deploy/retorno_gravar_contrato/qa_teste_*.sql`) |
| `98_verificacao_pos_deploy.sql` rodado no QA | ✅ todos os campos de estrutura batem |
| Reversão testada no QA (begin … rollback) | ✅ ver Registro |
| Advisors de segurança no QA: nada grave do pacote | ✅ (só RPCs chamáveis por usuário logado, padrão do projeto) |
| Frontend (branch com a main): tsc · vitest 706 · build · design:check (melhorou) | ✅ |
| O frontend atual (main) funciona com o banco novo? | ✅ ver "Compatibilidade" |

## Fases

### Fase 0 · foto (somente leitura)
1. Rodar `00_foto_pre_deploy.sql` em produção.
2. Toda linha `ok = true` e o resumo igual ao esperado do arquivo. **Qualquer diferença: parar.**
3. Copiar o resultado para "Registro".

### Fase 1 · banco (uma migration por vez, nesta ordem; anotar horário e resultado)
1. `supabase/migrations/20261126190000_retorno_novos_eventos_00_base.sql`
2. `supabase/migrations/20261126190100_retorno_novos_eventos_01_movimentacao_interna.sql`
3. `supabase/migrations/20261126190200_retorno_novos_eventos_02_importacao.sql`
4. `supabase/migrations/20261126190300_retorno_novos_eventos_03_funcoes_compartilhadas.sql`
5. `supabase/migrations/20261129120000_retorno_gravar_contrato_doc.sql`
6. `supabase/migrations/20261129140000_retorno_importacao_botao_habilitado.sql`
7. `supabase/migrations/20261129180000_permissoes_acoes_operacao.sql`

Use o nome do arquivo sem a versão como nome da migration (o `98` confere pelos nomes).
Erro em qualquer uma: parar e decidir com o dono entre corrigir ou rodar `99_reversao.sql`.

### Fase 1b · verificação
1. `98_verificacao_pos_deploy.sql`: comparar cada campo com o esperado escrito ao lado.
2. Advisors de segurança: nada novo além de RPCs `authenticated` do pacote e `retorno_importacao_recurso` sem política (INFO).

### Fase 2 · Edge Function
- Publicar `retorno-dispatcher` a partir de `supabase/functions/retorno-dispatcher` (`index.ts` + `motor.ts`),
  `verify_jwt = false` (igual hoje). Conferir que a versão passou de 6 para 7.
- Fazer logo depois da Fase 1: o dispatcher novo usa funções criadas pelas migrations.

### Fase 3 · frontend
- PR `feat/armazenagem-fluxo` → `main` (já contém a `main` de 28/11). Acompanhar a publicação na Vercel
  e os erros de runtime nos primeiros minutos.
- **Só depois da Fase 1**: o front novo chama RPCs novas (Importar do ERP, contrato do Gravar,
  retirar conferência, prioridade, cancelar abastecimento, liberar/pausar inventário, status da ocorrência).

### Fase 4 · conferir com usuário
- Supervisor: liberar uma onda e gerar movimento continuam funcionando (ações nasceram marcadas).
- Perfis de Acesso › Operação mostra as linhas "· <ação>" abaixo de cada tela.
- Cadastros: Novo/Editar/Excluir aparecem só para quem tem Criar/Editar/Excluir.
- Produtos › Importar do ERP continua ativo (Omie, importação padrão); Rotas/Subgrupos/Tipos ficam desativados até haver fluxo.

## Compatibilidade e riscos

- **Front atual com o banco novo:** funciona. As ações nasceram marcadas para quem tem Visualizar na tela,
  "Responsáveis" segue a regra que o banco já tinha (Editar), e as telas antigas que gravam direto na tabela
  continuam gravando (o RLS não mudou).
- **Supervisores nos cadastros (Bloco D, só frontend):** quem tem só Visualizar perde Novo/Editar/Excluir.
  Em produção: SUPERVISOR de corelogitrack (2 usuários), teste (2), jrlub (1, fica com Editar em 1 tela),
  tiaotruck (2, fica com Editar e Excluir em 1 tela). Marcar Criar/Editar/Excluir antes da Fase 3 se eles cadastram.
- **Usuário sem perfil:** 1 em produção (jrlub). Vê todos os botões (regra antiga do frontend), mas o banco
  recusa as 26 ações (`ACAO_SEM_PERMISSAO`). Dar um perfil a ele antes ou depois.
- **Janela entre Fase 1 e Fase 2:** fluxos de retorno seguem rodando com o dispatcher v6; manter a janela curta.
- **Bloqueio por ação:** vale quando a função é chamada direto pela API (texto do comando cita a função).
  Coletor, cron, gatilhos e chamadas internas passam. Gravação direta na tabela pela API continua possível (RLS só por tenant).
- **Conhecidos, fora do pacote:** "Gerar abastecimento preventivo (todos)" chama `gerar_abastecimento_preventivo`,
  que não existe em produção nem no QA; "Atualizar ERP" do Movimento de Entrada é um aviso de "em breve".

## Se algo falhar
| Fase | O que fazer |
|---|---|
| 0 | Não seguir. Descobrir o que mudou em produção e refazer a foto. |
| 1 (migration N) | As anteriores ficam; decidir entre corrigir e reaplicar N ou rodar `99_reversao.sql` (desfaz as 7 numa transação). |
| 1b | Campo fora do esperado: investigar antes da Fase 2/3. |
| 2 | Republicar o dispatcher anterior: código da v6 de produção guardado em `dispatcher_v6_producao/` (baixado em 29/11/2026). |
| 3 | Reverter o merge na `main` (Vercel volta ao deploy anterior). O banco novo funciona com o front antigo. |
| Reverter tudo | Front anterior → dispatcher v6 → `99_reversao.sql`. |

`99_reversao.sql` junta os 4 rollbacks em ordem inversa numa transação. A parte de 26/11 é funcional:
desliga gatilhos, cron, eventos e botão, e devolve as funções do motor; mantém as tabelas novas
(apagar é o bloco 5, comentado). Fluxos `importar.*` e `estoque.estrutura_alterada` ficam inativos.

## Registro

### Testes no QA · 29/11/2026
- Reversão: as instruções executáveis do `99_reversao.sql` (DO, DROP, UPDATE, edição por texto) rodadas em
  `BEGIN … ROLLBACK` sem erro; estado antes do ROLLBACK: funções com checagem 0, módulos de ação 0,
  provisionamento sem o seed novo (corte mantido), convocação de volta a Editar, 12 funções novas removidas,
  cron e gatilhos removidos, subcampos de embalagens removidos. Os 12 corpos recriados são idênticos aos de produção (md5).
  QA conferido intacto depois do ROLLBACK.
- `98_verificacao_pos_deploy.sql` no QA: migrations 7 · tabelas 4 · eventos 39 (9 importar) · nós 13 · cron 1 ·
  tipo_controle obrigatório · embalagens 9 · recursos 9 (Omie 5) · funções com checagem 15 · funções novas 12.

### Produção · 29/11/2026 (horário de Fortaleza)
Aprovada pelo dono ("aprovado! pode atualizar a produção"). Sem desvios do roteiro.

| Hora | Fase | Resultado |
|---|---|---|
| 13:30 | 0 · foto | 28/28 funções `ok = true`; resumo igual ao esperado (última migration 20261127133122, módulos 452, permissões 1494, concessões 2565, eventos 29, nós 11, api_doc md5 a7d7dcc0…, sobrecargas 15). 14 execuções de retorno pendentes (antigas, de out–nov) e 0 tarefas em execução |
| 13:31–13:35 | 1 · migrations 1–4 | `retorno_novos_eventos_00_base`, `_01_movimentacao_interna`, `_02_importacao`, `_03_funcoes_compartilhadas`: ok |
| 13:37 | 1 · migration 5 | `retorno_gravar_contrato_doc`: ok |
| 13:38 | 1 · migration 6 | `retorno_importacao_botao_habilitado`: ok |
| 13:40 | 1 · migration 7 | `permissoes_acoes_operacao`: ok (seed nos 6 clientes, guarda em 15 funções) |
| 13:40 | 1b · verificação | `98`: os 22 campos iguais ao esperado (migrations 7 · tabelas 4 · eventos 39/9 · nós 13 · cron 1 · tipo_controle true · embalagens 9 · recursos 9/5 · módulos 608 · permissões 1650 · concessões 2984 · módulos de ação 156 · funções com checagem 15 · provisiona/convocar true · funções novas 12 · fluxos 29 · tenants 6). Nenhum perfil com Visualizar ficou sem as ações da tela |
| 13:41 | 1b · advisors | Nada grave novo. Do pacote só aparecem as RPCs chamáveis por `authenticated` (padrão) e `retorno_importacao_recurso` sem política (INFO, lida só por funções). O ERROR `vw_lms_timeline_operador` e os 3 avisos `anon` já existiam |
| 13:44 | 2 · Edge Function | `retorno-dispatcher` v6 → v7, `verify_jwt = false`; código publicado idêntico ao repositório (index.ts e motor.ts). Ticks e `retorno-interativo-expirar` rodando |
| 13:46 | 3 · frontend | PR #59 mergeado na `main` (1c5288f4); Vercel `dpl_BKVT7poZ3xkE3PaJWbQdnYiyhyrY` READY às ~13:48. Sem erro de runtime. Volta rápida: promover `dpl_6fKD9uF6TMbNn2Ri5zJfAvuQcWpw` (#58) |
| 13:49 | 4 · conferência (leitura) | Usuários ativos com Visualizar na tela que têm a ação efetiva: liberar onda 26/26, gerar movimento 26/26, gerar onda 26/26, liberar conferência 26/26. Logs do Postgres sem `ACAO_SEM_PERMISSAO` nem erro novo |

Pendente com o dono: conferir na tela (Perfis de Acesso › Operação; cadastros com supervisor; Importar do ERP em Produtos).
