# Inventário livre (14/12/2026)

Novo tipo de inventário **Livre**: contagem única, em qualquer endereço do armazém, que ajusta
**só os itens lidos**. Plano aprovado pelo dono em 14/12/2026 (doc "Plano · Inventário livre").

## Regra

| Situação | O que acontece |
|---|---|
| Item lido (produto + lote + validade + fabricação + HU) | Fica com a quantidade contada, para mais ou para menos |
| Produto com saldo no endereço e não lido | Não muda |
| Endereço não aberto | Não muda |
| Produto novo lido no endereço | Cria o saldo |
| Mesmo endereço contado de novo | Abre um ciclo novo; vale a última contagem |
| Auditoria | Registra o contado; não mexe no estoque |

- Sempre contagem única (o banco força `UNICA`, mesmo que a tela mande outra).
- Sem lista de endereços, sem "Falta contar", sem bloqueio de endereço.
- Endereço bloqueado é recusado (`ENDERECO_BLOQUEADO`); endereço aberto em outro inventário também (`ENDERECO_EM_OUTRO_INVENTARIO`).
- Vários livres podem estar abertos; um livre aberto não impede criar outros inventários.
- Finaliza direto da contagem (sem endereço aberto no coletor).
- "Zerar não contados" é recusado (já era para todo inventário por endereço).
- **Não vai ao ERP** (como o geral): `_fn_inventario_erp_elegivel` não mudou.
- Permissão própria `web.atividades.inventario.criar-livre` (EXECUTE), nasce desligada; só perfis de acesso total recebem pelo gatilho. Marcada como sensível em Perfis de Acesso.

## O que entra

| Ordem | Arquivo | O que faz |
|---|---|---|
| 1 | `migrations/20261214120000_inv_livre_enum.sql` | Valor `LIVRE` no enum (tem de ser uma migration sozinha) |
| 2 | `migrations/20261214120100_inv_livre_funcoes.sql` | Permissão + seed no provisionamento; criação, abrir/fechar endereço, telas e finalizar |
| 3 | `migrations/20261214120200_inv_livre_escopo.sql` | `_fn_inv_no_escopo`: livre aceita qualquer produto (sem isso a leitura dava `PRODUTO_FORA_DO_ESCOPO`) |
| 4 | `migrations/20261214120300_inv_livre_acompanhamento.sql` | Acompanhamento libera "Finalizar" ainda em contagem |

Funções alteradas (todas por troca de trecho com âncora única e marcador `/* inv_livre */`; a
migration para se a âncora não aparecer exatamente uma vez): `fn_provisionar_tenant_completo`,
`fn_criar_inventario_v2`, `_fn_inventario_aberto_no_armazem`, `_fn_inv_escopo_json`,
`_fn_inv_end_abrir_rodada`, `_fn_inv_end_fechar_rodada`, `_fn_inv_acomp_faltando`,
`_fn_inventario_cobertura_geral`, `rpc_coletor_inventario_enderecos_a_contar`,
`rpc_coletor_inventario_cards`, `rpc_inventario_alterar_status`, `_fn_inv_no_escopo`,
`rpc_inventario_acompanhamento`. Âncoras conferidas em QA e produção (somente leitura) em 14/12/2026.

Frontend (branch `feat/inventario-livre`): Novo inventário (tipo Livre só com a permissão),
acompanhamento (Finalizar na contagem, sem "Falta contar"), lista/itens (Finalizar no menu),
coletor (rótulo "Livre · Qualquer endereço · só os itens lidos"), Perfis de Acesso (sensível) e
o antigo "Contagem livre" do geral sem forma de apurar passa a se chamar "Contagem sem endereço".

## O que não entra

- `qa_teste_inventario_livre.sql` (bateria `qa.fn_teste_inventario_livre`, só QA).

## Fases

1. **Fase 0** — `00_foto_pre_deploy.sql` em produção. Conferir `funcoes_na_foto = 13` e os `ok_*` = true.
2. **Fase 1** — as 4 migrations na ordem acima, uma por vez, por `apply_migration`.
3. **Verificação** — `98_verificacao_pos_deploy.sql` (esperado ao lado de cada campo) e advisors de segurança.
4. **Fase 2** — merge do PR na `main` (o front só mostra o tipo para quem tem a permissão; com o banco antigo, nada muda para ninguém).
5. **Depois** — dar a permissão aos perfis que o dono indicar (Perfis de Acesso › Operação › Inventário › Criar inventário livre).

Reversão: `99_reversao.sql` (recusa se houver livre aberto; o valor do enum fica).

## Testes no QA (14/12/2026)

Bateria `qa.fn_teste_inventario_livre()` como usuário autenticado: **10/10**.

| Caso | Resultado |
|---|---|
| 01 Criar com permissão (única, em contagem, sem bloqueio); sem permissão = `SEM_PERMISSAO_INVENTARIO_LIVRE` | ok |
| 02 A 8→10, B 5→2, C 3 não lido = 3, D sem saldo lido 4 = 4; endereço não fica bloqueado | ok |
| 03 Reabrir o endereço (ciclo 2: 10→7); finalizar recusado com endereço aberto, liberado depois, sem motivo | ok |
| 04 Auditoria registra 12 e o estoque fica 8, sem movimento | ok |
| 05 Lote: L1=5 intacto, L2=3 criado; leitura sem datas = `CONTROLE_OBRIGATORIO` | ok |
| 06 Endereço com 3.001 produtos, 1 lido: fecha em 14 ms e cria 1 item | ok |
| 07 Endereço bloqueado recusado; endereço aberto em outro inventário recusado | ok |
| 08 Sem "falta contar", coletor `SEM_LISTA`, zerar recusado, rótulo "Livre · qualquer endereço do armazém" | ok |
| 09 Livre de atualização aberto não impede criar inventário por endereço de atualização | ok |
| 10 Inventário de outro cliente: `INVENTARIO_NAO_ENCONTRADO` | ok |

Frontend: vitest 1092/1092, `tsc` só com os 2 erros antigos, build ok, `design:check` sem mudança.

## Registro

Produção, 14/12/2026, aprovado pelo dono às 09:18 (Fortaleza).

| Hora (UTC) | Passo | Resultado |
|---|---|---|
| 12:18 | Fase 0 · foto | 13 funções guardadas em `deploy_inventario_livre.funcao`; sem marcador; enum sem LIVRE; última migration 20261214013531; 2 inventários abertos |
| 12:19 | `inv_livre_enum` | ok |
| 12:19 | `inv_livre_funcoes` | ok (todas as âncoras uma vez) |
| 12:20 | `inv_livre_escopo` | ok |
| 12:20 | `inv_livre_acompanhamento` | ok |
| 12:20 | 98 · verificação | enum ok; 11 funções com marcador; 6 de 6 clientes com a permissão; 6 concessões, todas em perfil de acesso total; seed sem execução pública; 0 livres |
| 12:20 | Comparação com o QA | 13 funções iguais (2 só diferem por comentário: a produção guarda o corpo sem linhas `--`) |
| 12:20 | Advisors de segurança | nada novo sobre os objetos da release |
| 12:21 | Frontend | PR #89 na `main` (dc93082a); Vercel `dpl_EkcsuWFWALyqjmdmHHjRh5s8bcgc` READY |

Limpeza: o schema `deploy_inventario_livre` pode sair a partir de 28/12/2026 sem incidente, com aprovação do dono.
