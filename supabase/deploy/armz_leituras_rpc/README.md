# Leituras da armazenagem pelo banco (Conferir produto e Armazenar)

Plano de 11/12/2026 (doc "Plano · Leituras da armazenagem pelo banco"), decisões: as cinco recomendações.

## Arquivos (aplicar nesta ordem)

| Arquivo | O que faz |
| --- | --- |
| `migrations/20261211130000_armz_leituras_log_sugestao.sql` | Valor `RECOMENDACAO_DESTINO` no tipo da sugestão; colunas `tarefa_id` e `operacao_id` em `log_sugestao_armazenagem` + índice único (tenant, operação). Arquivo próprio: o valor novo do enum não pode ser usado na mesma transação |
| `migrations/20261211130100_armz_leituras_destino.sql` | `rpc_coletor_armazenagem_destino` com `produto.eans` e, com tarefa, `tarefa.movimento_entrada_id` e `tarefa.documentos` (todas as NFs). Só acrescenta campos; parte da versão do QA de 11/12 (vários pickings + HU) |
| `migrations/20261211130200_armz_leituras_rpcs.sql` | `rpc_coletor_armz_ler_endereco`, `rpc_coletor_armz_documento_cancelado`, `rpc_coletor_armz_registrar_sugestao` e `_fn_armz_coletor_recusa_contexto` |
| `99_reversao.sql` | Desfaz (o valor do enum fica) |
| `qa_teste_armz_leituras.sql` | Bateria, **só QA** |

Para produção: o destino de produção ainda não tem a parte de HU (release `armazenagem_hu_coletor`); esta release vai depois dela.

## Achados

- O registro da sugestão nunca gravou: a tela mandava `tipo_sugestao = 'RECOMENDACAO_DESTINO'`, que não existia no enum, e às vezes `motivo_sugestao` nulo (NOT NULL). O erro era engolido no navegador (tabela vazia no QA).
- A tela Armazenar aceitava endereço de outro armazém do tenant até o `finalizar_armazenagem` recusar.
- O aviso de documento cancelado vigiava só a 1ª NF do movimento.

## Histórico no QA (pwynobnbftqcqygjtrdk)

- 11/12/2026: aplicadas `armz_leituras_log_sugestao`, `armz_leituras_destino` (corpo conferido por md5 com o arquivo), `armz_leituras_rpcs` e `armz_leituras_rpcs_mensagem` (mesmo arquivo 3 com a frase de recusa da armazenagem).
- `qa.fn_teste_armz_leituras()`: **9/9** como role authenticated (destino com EANs/movimento/NFs; endereço OK e aviso de tipo; inexistente; outro armazém; bloqueado e endereço de cancelamento; cancelamento na 2ª NF; sugestão grava sem duplicar e com motivo vazio; sem permissão; outro tenant).
- `qa.fn_teste_armz_varios_pickings()`: **26/26** depois do destino ampliado.
- `qa.fn_teste_armazenagem_hu()` não rodou: a massa dela (HU-000000113/114 Fechadas no movimento 332) mudou com os testes manuais no QA.
- Advisors de segurança (11/12/2026): só `authenticated_security_definer_function_executable` nas 3 RPCs e no destino (intencional, mesmo padrão das RPCs do coletor); nada para `anon`, helper sem grant, search_path fixo.

## Frontend (branch feat/armazenagem-telas-ds)

Conferir produto e Armazenar deixam de ler `produto_embalagem`, `tarefa`, `movimento_entrada_item`, `movimento_entrada_documento`, `endereco`, `documento_entrada` e de gravar em `log_sugestao_armazenagem`. Testes: `ArmazenagemIniciarLeituras`, `armazenagemLeituras` e os de execução sem simular tabela.
