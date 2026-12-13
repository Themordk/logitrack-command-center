# Liberar armazenagem pelo coletor no fim da conferência

Plano auxiliar de 11/12/2026 (doc "Plano · Liberar armazenagem pelo coletor no fim da conferência"). Decisões: as seis recomendações do plano.

## Arquivos (aplicar nesta ordem)

| Arquivo | O que faz |
| --- | --- |
| `migrations/20261211120000_liberar_armz_coletor_permissao.sql` | `fn_seed_permissoes_coletor_acoes`; cria o módulo `coletor.recebimento.liberar-armazenagem` (EXECUTE) em todos os tenants, sem conceder a perfil nenhum (acesso total recebe pelo gatilho); inclui o seed em `fn_provisionar_tenant_completo` (substituição com trava se o texto mudou) |
| `migrations/20261211120100_liberar_armz_coletor_rpc.sql` | colunas `movimento_entrada.armazenagem_liberada_em/_por/_origem/armazenagem_liberacao_operacao_id`; `_fn_recebimento_liberar_armz_avaliar`; `rpc_coletor_recebimento_resumo` com `liberar_armazenagem` e `pode_armazenar`; `rpc_coletor_recebimento_liberar_armazenagem` |
| `99_reversao.sql` | desfaz tudo (resumo volta ao de 09/12/2026) |
| `qa_teste_recebimento_liberar_armz.sql` | bateria, **só QA** |

Depende de `recebimento_coletor_rpc` (resumo, contexto do coletor, `_fn_recebimento_hus_abertas`) e de `liberar_armazenagem` atual.

## Histórico no QA (pwynobnbftqcqygjtrdk)

- 11/12/2026: aplicadas as duas migrations (`liberar_armz_coletor_permissao`, `liberar_armz_coletor_rpc`).
- `qa.fn_teste_recebimento_liberar_armz()`: **10/10** (como role authenticated, movimento 333): pode liberar sem esperado no resumo; sem permissão esconde e recusa; item divergente recusa só com o código; qtd conferida ≠ NF recusa; volumes diferentes esconde; armazenagem automática esconde; outro tenant recusa; libera com 3 tarefas, status LIB_ARMAZENAGEM e origem COLETOR; repetir a operação não duplica; já liberado recusa e esconde. Tudo desfeito (333 continua Conferido, sem tarefa de armazenagem).
- Advisors de segurança: só o aviso usual de SECURITY DEFINER chamável por authenticated na RPC nova (intencional, como as outras `rpc_coletor_*`).

## Limites

- Só a liberação pelo coletor grava `armazenagem_liberada_*`; a da web (`liberar_armazenagem` direto) não muda.
- Movimento finalizado sem conexão não mostra o botão; a liberação fica com o supervisor (decisão 5: liberar pela lista do coletor fica para depois).
