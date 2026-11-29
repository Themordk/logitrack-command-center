# Inventário · Onda 2 de correções (encerramento e escopo)

Correções dos pontos 6 a 10 do levantamento "Correções pré-integração" (29/11/2026), feitas antes
da integração do inventário com o ERP. Depende da Onda 1 (`supabase/deploy/inventario_onda1`).
Risco: médio (cancela tarefas, fecha funções para o usuário logado, novas recusas na criação).

## O que muda

| # | Antes | Depois |
|---|---|---|
| 6 | Inventário não tinha cancelamento nem como fechar com pendências; 12 abertos em produção, o mais antigo há 139 dias | Status CANCELADO (só sem ajuste gravado; o gatilho recusa também por update direto) e "Encerrar com pendências" (cancela as tarefas abertas e finaliza; ajustes feitos continuam). Motivo obrigatório nos dois. A lista mostra "Aberto há N dias" quando passa do prazo (`armazem_config.inventario_prazo_alerta_dias`, padrão 7) |
| 7 | Finalizar o GERAL não mostrava os endereços com saldo que ninguém visitou | `COBERTURA_INCOMPLETA` com números e amostra; só finaliza com motivo, que vai para o histórico com a cobertura. O GERAL também passa a recusar finalizar com tarefa aberta |
| 8 | Nada impedia o mesmo endereço × SKU em dois inventários de atualização abertos (41 pares entre 73 e 76) | `INVENTARIO_SOBREPOSTO` ao criar, ao gerar tarefas e na contagem livre do GERAL. GERAL de atualização não abre com outro inventário de atualização aberto no armazém. Auditoria não entra na regra |
| 9 | "Zerar não contados" rodava no navegador, 10 por vez, sem motivo nem permissão | `rpc_inventario_zerar_nao_contados`: uma chamada, tudo ou nada, motivo obrigatório, histórico `ZERADOS_EM_LOTE` |
| 10 | `processar_movimento_estoque`, `fn_inventario_finalizar_conferencia_endereco` e `fn_criar_inventario` (antiga) abertas a qualquer usuário logado | Só banco e service_role. O gatilho `trg_tarefa_execucao_estoque` passa a SECURITY DEFINER antes do REVOKE, porque a conferência de entrada grava execução como usuário logado |

Permissões (decisão 4 do plano): nova "Inventário · Supervisão" (`web.atividades.inventario.supervisao`,
EXECUTE) para resolver divergência, cancelar, encerrar e zerar em lote; vai para os perfis que hoje
têm Inventário · Alterar. Pausar, retomar e finalizar usam as permissões por ação
(`.pausar`, `.liberar`, `.finalizar`) quando elas existem no tenant; sem elas, vale Inventário · Alterar.

## Ordem de aplicação

Banco (nesta ordem, depois da Onda 1), depois o frontend:

1. `migrations/20261129170000_inventario_onda2_enum.sql` (sozinha: valor novo de enum)
2. `migrations/20261129170100_inventario_onda2_base.sql`
3. `migrations/20261129170200_inventario_onda2_status.sql`
4. `migrations/20261129170300_inventario_onda2_escopo.sql`
5. `migrations/20261129170400_inventario_onda2_zerar.sql`
6. `migrations/20261129170500_inventario_onda2_permissoes.sql`
7. Frontend: `InventarioPage`, `InventarioItensPage`, `NovoInventarioPage`, `modules/inventario/inventarioStatus.service`,
   `modules/inventario/components/AcaoInventarioDialog`, `errorMapper`, `useOfflineSync`, `types.ts`.

O frontend antigo continua funcionando com o banco novo, com duas diferenças: "Zerar não contados"
antigo continua chamando a contagem item a item (sem motivo), e o "Liberar/Pausar" antigo já era
recusado pelo gatilho da Onda 1 fora da regra.

## Antes de publicar em produção

- Inventários 73 e 76 (tiaotruck, GERAL, atualização, abertos): com a regra do ponto 8, a contagem
  livre recusa os 41 pares que estão nos dois. Decidir com o cliente antes (recomendação: finalizar os dois).
- Criar um GERAL de atualização passa a ser recusado em armazém com outro inventário de atualização
  aberto. Conferir os 12 abertos (aba "Correções pré-integração").
- A permissão "Inventário · Supervisão" entra pelo seed desta Onda; o `fn_provisionar_tenant_completo`
  não foi alterado (há um pacote em andamento de permissões por ação que mexe nele). Tenant novo sem
  o seed usa Inventário · Alterar até alguém rodar `fn_seed_permissao_inventario_supervisao`.

## Testes

- QA × produção: `fn_criar_inventario_v2`, `fn_gerar_tarefas_inventario_internal`,
  `processar_movimento_estoque`, `trg_tarefa_execucao_estoque` e `vw_inventario_lista` eram idênticas
  nos dois projetos antes da aplicação. `fn_inventario_finalizar_geral` difere (permissão por ação no
  QA) e não é tocada: a RPC de status fecha o GERAL por `_fn_inventario_fechar`.
- Bateria `qa_teste_inventario_onda2.sql` → `SELECT qa.fn_teste_inventario_onda2();` (só QA).
- Regressão: `SELECT qa.fn_teste_inventario_onda1();` (a bateria da Onda 1 passou a isolar o armazém).

## Reversão

`99_reversao.sql`: recria as nove funções a partir de `integracao.bkp_funcao_definicao`, volta a
lista e reabre as três funções. Fica o valor CANCELADO do enum (sem uso) e os inventários cancelados.

## Registro

| Data | Ambiente | O quê | Resultado |
|---|---|---|---|
| 29/11/2026 | QA (`pwynobnbftqcqygjtrdk`) | Migrations 1 a 6 aplicadas | OK. A 4 foi aplicada como patch das definições atuais; md5 das três funções igual ao arquivo |
| 29/11/2026 | QA | `qa.fn_teste_inventario_onda2()` | 23 casos, 0 falhas |
| 29/11/2026 | QA | `qa.fn_teste_inventario_onda1()` (regressão) | 20 casos, 0 falhas |
| 29/11/2026 | QA | Reversão em transação desfeita | 9 funções restauradas, todas iguais ao backup; gatilho de estoque volta a SECURITY INVOKER; três funções reabertas; lista igual à de produção (md5); bateria da Onda 1 com 0 falhas no estado revertido |
| 29/11/2026 | QA | Depois da reversão desfeita | Onda 2 intacta; baterias Onda 2 (23) e Onda 1 (20) com 0 falhas |
| 29/11/2026 | Local | `tsc`, `vitest` (674 testes), `vite build`, `design:check` | OK (2 erros de tipo pré-existentes em `transferenciaService.test.ts`); catraca melhorou |
| — | Produção | — | Não aplicado |
