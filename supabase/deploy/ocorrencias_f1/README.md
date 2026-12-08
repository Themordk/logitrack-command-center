# Release · Ocorrências Operacionais — Fase 1 (fundação do módulo)

Migration: `supabase/migrations/20261208120000_ocorrencias_f1.sql`
Pré-requisito: Fase 0 (`supabase/deploy/ocorrencias_f0`) aplicada.
Frontend: branch `feat/ocorrencias-operacionais` (menu "Ocorrências" e tela Regras automáticas). **Banco e tela sobem juntos.**

## O que muda

| Parte | Mudança | Quem percebe |
|---|---|---|
| Menu | Grupo novo **Ocorrências** com Ocorrências, Motivos, Prazos (SLA) e Regras automáticas. Códigos dos módulos antigos mantidos; só `menu_grupo` muda. | Todos que usam as telas |
| Acesso | `fn_ocorrencia_acesso` (ponto único para a futura licença, como `fn_lms_acesso`). Módulo `web.ocorrencias.regras`: Administrador lê e altera, Supervisor só lê. | Perfis |
| Catálogo | `ocorrencia_evento_catalogo`: 19 situações (7 leituras erradas no coletor, 10 rotinas do banco, manual e "outra rotina"). Global, só leitura. | — |
| Regras | `ocorrencia_regra` (+ histórico): por evento, para todos os armazéns ou um armazém. Resultado: Desligado, Só registrar, Informativa ou A tratar; repetição N vezes em T minutos contada por operador/tarefa/endereço/produto/documento; motivo, prioridade, prazo e perfil responsável. | Administrador |
| Eventos | `ocorrencia_evento`: todo evento detectado, imutável para o usuário. | Auditoria |
| Origem | As 22 funções que já gravam ocorrência **não mudam**: o gatilho de padrões lê a pilha de chamadas (PG_CONTEXT) e descobre o evento. Falha nessa leitura nunca bloqueia a operação (volta ao comportamento da Fase 0). | — |
| Coletor | `fn_ocorrencia_disparar(evento, contexto)`: entrada única das leituras erradas (usada a partir da Fase 2), com janela de repetição, agrupamento na ocorrência aberta e idempotência (fila offline). | Operador (Fase 2) |

Sem regra cadastrada vale o padrão do catálogo: rotinas do banco geram ocorrência como hoje; leituras erradas = 2 em 60 min por operador.

## Testes no QA (08/12/2026, como usuários conectados, tudo desfeito)

QA × produção: `_fn_ocorrencia_aplicar_padroes` e `fn_provisionar_tenant_completo` do QA eram as da Fase 0 / iguais à produção antes da aplicação.

| Bateria | Resultado |
|---|---|
| `qa_teste_ocorrencias_f1.sql` (JOSE supervisor, PAULO operador, admin) | **23/23** |
| `qa_teste_ocorrencias_f0.sql` (regressão da Fase 0 com o gatilho novo) | **24/24** |
| `98_verificacao_pos_deploy.sql` | **11/11** |
| Ensaio de `99_reversao.sql` (Fase 1) | funções voltam idênticas à foto (md5), registro funciona |
| Ensaio das reversões Fase 1 → Fase 0 em sequência | **5/5** (assinatura antiga, telas antigas gravam) |
| Security advisors | só as 5 RPCs novas previstas expostas a `authenticated`; nada para `anon`; nenhuma tabela sem política |

Casos da bateria F1: evento descoberto pela pilha (rotina real `_fn_registrar_divergencia_volume_nf`), leitura de pilha SQL/PL/pgSQL/aninhada, seed idempotente, registro manual, listar/alterar regra por perfil, isolamento entre clientes, evento inválido no disparo, janela por operador (1ª aguarda, 2ª abre, 3ª agrupa), reenvio offline, escrita direta negada, evento fora da janela, recomeço após resolver, obrigatório não desliga, validação de janela, regra do armazém vence a geral (natureza, prioridade, prazo), Só registrar, Desligado, 3 em 120 min, restaurar padrão com histórico.

Achado e corrigido durante os testes: a pilha de um bloco `DO` avulso (console) aparecia como "outra rotina"; agora é ignorada (`inline_code_block`), então registro feito pelo console conta como manual.

## Ordem em produção

1. `00_foto_pre_deploy.sql` — guardar resultado; `ocorrencias_f0_ok` e `ancora_provisionamento_ok` têm de ser true.
2. Migration `20261208120000_ocorrencias_f1`.
3. `98_verificacao_pos_deploy.sql` — todos `*_ok` true.
4. Publicar o frontend da branch.

## Reversão

`99_reversao.sql` (uma transação). Se for preciso voltar também a Fase 0, rode **primeiro** a reversão da Fase 1 e depois a da Fase 0.
Mantém as colunas novas de `ocorrencia_operacional`; apaga regras e registro de eventos.

## Pendências (fases seguintes)

- Fase 2: coletor chama `fn_ocorrencia_disparar` nas leituras erradas e os pontos de registro por tela.
- Perfil responsável da regra ainda não filtra a fila (fica gravado na ocorrência).
- Contagem por TAREFA/ENDERECO/PRODUTO/DOCUMENTO junta os eventos sem esse dado numa chave só ("-").
