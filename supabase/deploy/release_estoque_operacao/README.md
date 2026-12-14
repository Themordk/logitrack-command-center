# Release estoque-operacao · inventário, recebimento, armazenagem e abastecimento (13/12/2026)

Plano e análise: doc "Plano de subida · Inventário, recebimento, armazenagem e abastecimento".
Branch: `release/estoque-operacao` = `feat/abastecimento-hu` + `feat/montagem-pallet-hu` + `feat/liberar-armz-coletor`.
Aprovação do dono: 13/12/2026 20:50 (blocos G e H entram, trava de quantidade inteira sobe, aplicação na mesma noite).

## O que entra

| Bloco | Pacotes | Migrations |
|---|---|---|
| A · Inventário | `inventario_onda1`, `inventario_onda2`, `inventario_geral_enderecos` | 26 |
| B · Inventário → ERP | `inventario_erp` | 2 |
| C · Recebimento no coletor | `recebimento_coletor_rpc` | 3 |
| D · Armazenagem com HU | `armazenagem_hu_coletor`, `armz_leituras_rpc` | 6 |
| E · Abastecimento com HU | `abastecimento_hu` | 8 |
| F · Quantidade inteira | `quantidade_inteira` | 1 |
| G · Montagem pelo padrão do pallet | `montagem_pallet_hu` | 2 |
| H · Liberar armazenagem pelo coletor | `liberar_armz_coletor` | 2 |
| Junção | `release_estoque_operacao` (resumo do recebimento com caixas + liberar) | 1 |

Não entram: `qa_teste_*`, o schema `qa`, `ensaio/` (só QA). Sem Edge Function nova.

## Fases

1. `00_foto_pre_deploy.sql`: cria `deploy_estoque_operacao` (fechado) com o corpo e as permissões das 31 funções de produção tocadas e a estrutura; o 1º SELECT não pode devolver linha e o 2º deve dar 31 / 20261211103820 / 0 / 0.
2. Migrations abaixo, uma por vez com `apply_migration` (nome = arquivo sem a data), na ordem. Erro = parar.
3. `98_verificacao_pos_deploy.sql`: 1ª consulta sem linhas (179 funções iguais ao QA); 2ª com os valores do comentário.
4. Tempo das RPCs principais como usuário autenticado, sem gravar. Acima de 2 s = parar antes do front.
5. Front: merge de `release/estoque-operacao` na `main` (Vercel publica).
6. Validação do dono nas telas.

Voltar: primeiro o front (deploy anterior na Vercel). Banco: `99_reversao.sql` (uma transação; passo 13 restaura da foto).

## Ordem das migrations

| # | Versão | Pacote | Arquivo |
|---|---|---|---|
| 1 | `20261129130000` | inventario_onda1 | `inventario_onda1/migrations/20261129130000_inventario_onda1_base.sql` |
| 2 | `20261129130100` | inventario_onda1 | `inventario_onda1/migrations/20261129130100_inventario_onda1_status.sql` |
| 3 | `20261129130200` | inventario_onda1 | `inventario_onda1/migrations/20261129130200_inventario_onda1_contagem.sql` |
| 4 | `20261129130300` | inventario_onda1 | `inventario_onda1/migrations/20261129130300_inventario_onda1_divergencia.sql` |
| 5 | `20261129140000` | inventario_onda1 | `inventario_onda1/migrations/20261129140000_inventario_onda1_itens.sql` |
| 6 | `20261129170000` | inventario_onda2 | `inventario_onda2/migrations/20261129170000_inventario_onda2_enum.sql` |
| 7 | `20261129170100` | inventario_onda2 | `inventario_onda2/migrations/20261129170100_inventario_onda2_base.sql` |
| 8 | `20261129170200` | inventario_onda2 | `inventario_onda2/migrations/20261129170200_inventario_onda2_status.sql` |
| 9 | `20261129170300` | inventario_onda2 | `inventario_onda2/migrations/20261129170300_inventario_onda2_escopo.sql` |
| 10 | `20261129170400` | inventario_onda2 | `inventario_onda2/migrations/20261129170400_inventario_onda2_zerar.sql` |
| 11 | `20261129170500` | inventario_onda2 | `inventario_onda2/migrations/20261129170500_inventario_onda2_permissoes.sql` |
| 12 | `20261130090000` | inventario_geral_enderecos | `inventario_geral_enderecos/migrations/20261130090000_inv_enderecos_enum.sql` |
| 13 | `20261130090100` | inventario_geral_enderecos | `inventario_geral_enderecos/migrations/20261130090100_inv_enderecos_estrutura.sql` |
| 14 | `20261130090200` | inventario_geral_enderecos | `inventario_geral_enderecos/migrations/20261130090200_inv_enderecos_coletor.sql` |
| 15 | `20261130090300` | inventario_geral_enderecos | `inventario_geral_enderecos/migrations/20261130090300_inv_enderecos_supervisor.sql` |
| 16 | `20261130090400` | inventario_geral_enderecos | `inventario_geral_enderecos/migrations/20261130090400_inv_enderecos_criacao.sql` |
| 17 | `20261130090500` | inventario_geral_enderecos | `inventario_geral_enderecos/migrations/20261130090500_inv_enderecos_permissao.sql` |
| 18 | `20261130090600` | inventario_geral_enderecos | `inventario_geral_enderecos/migrations/20261130090600_inv_enderecos_web.sql` |
| 19 | `20261130090700` | inventario_geral_enderecos | `inventario_geral_enderecos/migrations/20261130090700_inv_coletor_lista_cards.sql` |
| 20 | `20261130090800` | inventario_geral_enderecos | `inventario_geral_enderecos/migrations/20261130090800_inv_escopo_enum.sql` |
| 21 | `20261130090810` | inventario_geral_enderecos | `inventario_geral_enderecos/migrations/20261130090810_inv_escopo_produto_grupo.sql` |
| 22 | `20261130090820` | inventario_geral_enderecos | `inventario_geral_enderecos/migrations/20261130090820_inv_escopo_zona_endereco_rotativo.sql` |
| 23 | `20261130090830` | inventario_geral_enderecos | `inventario_geral_enderecos/migrations/20261130090830_inv_finalizar_sem_diferenca.sql` |
| 24 | `20261201090000` | inventario_erp | `inventario_erp/migrations/20261201090000_inventario_erp_evento.sql` |
| 25 | `20261201090100` | inventario_erp | `inventario_erp/migrations/20261201090100_inventario_erp_motor.sql` |
| 26 | `20261207090000` | inventario_geral_enderecos | `inventario_geral_enderecos/migrations/20261207090000_inv_acompanhamento.sql` |
| 27 | `20261207090100` | inventario_geral_enderecos | `inventario_geral_enderecos/migrations/20261207090100_inv_finalizar_ao_decidir.sql` |
| 28 | `20261208090000` | inventario_geral_enderecos | `inventario_geral_enderecos/migrations/20261208090000_inv_controle_lote_validade.sql` |
| 29 | `20261209120000` | recebimento_coletor_rpc | `recebimento_coletor_rpc/migrations/20261209120000_recebimento_coletor_rpc.sql` |
| 30 | `20261209160000` | recebimento_coletor_rpc | `recebimento_coletor_rpc/migrations/20261209160000_recebimento_encerrar_hus.sql` |
| 31 | `20261209170000` | armazenagem_hu_coletor | `armazenagem_hu_coletor/migrations/20261209170000_armz_hu_base.sql` |
| 32 | `20261209170100` | armazenagem_hu_coletor | `armazenagem_hu_coletor/migrations/20261209170100_armz_hu_rpcs.sql` |
| 33 | `20261209170200` | armazenagem_hu_coletor | `armazenagem_hu_coletor/migrations/20261209170200_armz_hu_destino_listas.sql` |
| 34 | `20261211100000` | montagem_pallet_hu | `montagem_pallet_hu/migrations/20261211100000_hu_montagem_pallet.sql` |
| 35 | `20261211100100` | montagem_pallet_hu | `montagem_pallet_hu/migrations/20261211100100_hu_montagem_pallet_texto.sql` |
| 36 | `20261211120000` | liberar_armz_coletor | `liberar_armz_coletor/migrations/20261211120000_liberar_armz_coletor_permissao.sql` |
| 37 | `20261211120100` | liberar_armz_coletor | `liberar_armz_coletor/migrations/20261211120100_liberar_armz_coletor_rpc.sql` |
| 38 | `20261211130000` | armz_leituras_rpc | `armz_leituras_rpc/migrations/20261211130000_armz_leituras_log_sugestao.sql` |
| 39 | `20261211130100` | armz_leituras_rpc | `armz_leituras_rpc/migrations/20261211130100_armz_leituras_destino.sql` |
| 40 | `20261211130200` | armz_leituras_rpc | `armz_leituras_rpc/migrations/20261211130200_armz_leituras_rpcs.sql` |
| 41 | `20261211170000` | abastecimento_hu | `abastecimento_hu/migrations/20261211170000_abast_enum_reativo.sql` |
| 42 | `20261211170100` | abastecimento_hu | `abastecimento_hu/migrations/20261211170100_abast_estrutura.sql` |
| 43 | `20261211170200` | abastecimento_hu | `abastecimento_hu/migrations/20261211170200_abast_funcoes_base.sql` |
| 44 | `20261211170300` | abastecimento_hu | `abastecimento_hu/migrations/20261211170300_abast_rpcs_web.sql` |
| 45 | `20261211170400` | abastecimento_hu | `abastecimento_hu/migrations/20261211170400_abast_rpcs_coletor.sql` |
| 46 | `20261211170500` | abastecimento_hu | `abastecimento_hu/migrations/20261211170500_abast_grants_limpeza.sql` |
| 47 | `20261211170600` | abastecimento_hu | `abastecimento_hu/migrations/20261211170600_abast_apoio_front.sql` |
| 48 | `20261211170700` | abastecimento_hu | `abastecimento_hu/migrations/20261211170700_abast_necessidades.sql` |
| 49 | `20261211180000` | recebimento_coletor_rpc | `recebimento_coletor_rpc/migrations/20261211180000_recebimento_fator_caixa.sql` |
| 50 | `20261211190000` | quantidade_inteira | `quantidade_inteira/migrations/20261211190000_quantidade_inteira.sql` |
| 51 | `20261211191000` | release_estoque_operacao | `release_estoque_operacao/migrations/20261211191000_recebimento_resumo_final.sql` |

## Riscos conhecidos

- Trava de quantidade inteira: 263 produtos (261 tiaotruck, 2 jrlub) com fração e sem peso variável; uma conferência de saída
  aberta pede 0,7 un. A correção do cadastro em massa fica com o dono depois da subida. Para desligar a trava:
  `DROP TRIGGER trg_tarefa_execucao_000_quantidade_inteira ON public.tarefa_execucao;`
- `99_reversao.sql` não foi ensaiada inteira no QA (custo de reenviar ~0,8 MB de SQL pelo conector); os pacotes têm reversões
  próprias já usadas. A verificação 98 compara as 179 funções com o QA antes do front.
- Baterias sem dados no QA (13/12): `recebimento_encerrar_hus`, `recebimento_liberar_armz`, `armazenagem_hu`, caso 3 de
  `quantidade_inteira` — reescrever com dados próprios.

## Registro

| Quando | Passo | Resultado |
|---|---|---|
| 13/12 20:55 | Inventários abertos | 15 marcados como FINALIZADO (só status; estoque e tarefas intactos) |
| 13/12 21:01 | Fase 0 · foto | 31 funções, 0 divergências, última migration 20261211103820, 0 inventários abertos |
| 13/12 21:02–21:20 | Migrations 1 a 12 | Aplicadas (`inventario_onda1_*`, `inventario_onda2_*`, `inv_enderecos_enum`). A 7 falhou uma vez por duas chamadas no mesmo segundo (versão repetida), foi desfeita sozinha e reaplicada |
| 13/12 ~21:22 | Migration 13 `inv_enderecos_estrutura` | O conector pediu confirmação ao dono e o tempo esgotou; não entrou. Reaplicada às 21:25 com sucesso |
| 13/12 21:27–21:32 | Migrations 14 a 20 | Aplicadas. Antes da 15, hashes de `rpc_inventario_alterar_status` e `rpc_inventario_resolver_divergencia` conferidos |
| 13/12 21:38 | Migration 21 `inv_escopo_produto_grupo` | Dois ajustes, porque os corpos em produção não têm linhas de comentário: (1) a guarda passou a usar o md5 sem comentários e espaços (`86e8e61b…`, conferido reaplicando o patch 16 sobre a cópia do QA); (2) a âncora de `fn_inventario_buscar_tarefas` passou de `-- GERAL: contagem livre` para `IF v_tipo_inventario = 'GERAL' THEN`. A 1ª tentativa foi desfeita sozinha |
| 13/12 21:41–22:01 | Migrations 22 a 43 | Aplicadas uma por vez; âncoras de 22 a 28 conferidas antes (uma ocorrência cada) |
| 13/12 22:04 | Migration 44 `abast_rpcs_web` | Aplicada |
| 13/12 22:05–22:09 | Migration 45 `abast_rpcs_coletor` | Desvio: as linhas 1–343 (só `CREATE OR REPLACE`/`REVOKE`, iguais ao arquivo) foram enviadas por engano pelo `execute_sql`; o arquivo inteiro foi reaplicado pelo `apply_migration` e registrado. A verificação 98 confirmou os corpos iguais ao QA |
| 13/12 22:10–22:12 | Migrations 46 a 51 | Aplicadas. Antes da 49 e da 50, conferidos o corpo atual de `fn_conferencia_buscar_produto_por_barcode` e a âncora de `rpc_coletor_armazenagem_destino` |
| 13/12 22:15 | Verificação 98 | Parte 1: 179/179 funções presentes, 178 iguais ao QA; `fn_provisionar_tenant_completo` difere só pela chamada `fn_seed_modulos_ocorrencias`, que existe no QA por outro trabalho (fora da release). Parte 2: igual ao esperado (51 migrations, 12 tabelas, 3 gatilhos, Realtime, 0 inventários abertos, 0 execuções fracionadas novas) |
| 13/12 22:20 | Tempos como usuário (cliente com mais tarefas) | Acompanhamento 20 ms, resumo do recebimento 37 ms, movimento da armazenagem 63 ms, HU 3 ms, painel do abastecimento 154 ms, **necessidades do abastecimento 54,9 s** |
| 13/12 22:30 | Causa da lentidão | O armazém tem 8.188 pickings, 3.334 abaixo do mínimo e nenhum pulmão. `_fn_abast_sugerir` busca o fator da caixa em `produto_embalagem` (153 mil linhas) sem índice que sirva, uma vez por picking (~41 s), e soma os máximos por produto linha contra linha (~9,6 s). No cliente que usa abastecimento (226 pickings) painel, necessidades, simulação e lista do coletor responderam em menos de 0,1 s. Correção a preparar (índice + ajuste na função), QA primeiro |
| 13/12 22:35 | Segurança | Nenhuma função da release executável por `anon`; funções internas fechadas para `authenticated`; tabelas novas com RLS. O relatório do conector estava com data de 11/12 |
| 13/12 22:40 | Front | Dono aprovou publicar o front com a lentidão do abastecimento pendente (o cliente afetado não usa abastecimento) |

Os 51 arquivos exatamente como foram aplicados em produção (sem linhas de comentário, com os ajustes da 21) ficam em
`aplicado_producao/`, com o registro em UTC (`registro_utc.txt`).
