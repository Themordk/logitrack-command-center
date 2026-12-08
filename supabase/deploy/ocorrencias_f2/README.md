# Release · Ocorrências Operacionais — Fase 2 (coletor)

Migration: `supabase/migrations/20261208160000_ocorrencias_f2.sql`
Pré-requisito: Fases 0 e 1 aplicadas. Frontend: branch `feat/ocorrencias-operacionais`. **Banco e telas sobem juntos.**

## O que muda

| Parte | Mudança |
|---|---|
| Leituras erradas | O coletor avisa o banco (`fn_ocorrencia_disparar`) em 9 pontos. O banco decide pela regra do cliente: por padrão, 2 leituras erradas do mesmo operador em 60 min abrem a ocorrência e as seguintes somam nela. |
| Catálogo | 2 leituras novas: `ARMZ.PRODUTO_FORA_MOVIMENTO` e `INV.PRODUTO_INCORRETO` (21 situações, 9 do coletor). |
| Botão no coletor | `ocorrencia_ponto_catalogo` (6 áreas: Início, Recebimento, Armazenagem, Conferência, Abastecimento, Inventário) + `ocorrencia_ponto_config` (todos os armazéns ou um armazém). Sem configuração, aparece. |
| Web | Seção "Botão Registrar ocorrência no coletor" em Ocorrências › Regras automáticas (Administrador liga/desliga, Supervisor vê). |

Ficam fora da configuração, porque são fluxos obrigatórios: corte na separação, ocorrência na parada de entrega e o registro quando não há destino na armazenagem.

### Onde o coletor detecta a leitura errada

| Evento | Tela | Quando |
|---|---|---|
| `RECEB.PRODUTO_FORA_MOVIMENTO` | Recebimento › execução | `fn_conferencia_buscar_produto_por_barcode` responde `PRODUTO_NAO_ENCONTRADO` |
| `ARMZ.PRODUTO_FORA_MOVIMENTO` | Armazenagem › itens | produto sem armazenagem pendente no movimento (não vale para cancelamento) |
| `ARMZ.ENDERECO_INCORRETO` | Armazenagem › execução | endereço lido diferente do destino escolhido (picking × pulmão ou outro picking) |
| `SEP.ENDERECO_INCORRETO` | Separação › endereço | offline: diferente do endereço da tarefa; online: `separacao_confirmar_endereco` = `ENDERECO_DIVERGENTE` |
| `SEP.PRODUTO_INCORRETO` | Separação › produto | EAN de outro produto |
| `CONF.PRODUTO_FORA_PEDIDO` | Conferência › produto | EAN que não está em nenhum item da onda |
| `INV.ENDERECO_INCORRETO` | Inventário › endereço | endereço lido diferente do da tarefa |
| `INV.PRODUTO_INCORRETO` | Inventário › produto | EAN de outro produto |
| `EMB.VOLUME_OUTRA_CARGA` | Embarque › execução | `EMBARQUE_UNIDADE_OUTRA_CARGA` |

O aviso vai em segundo plano: nunca bloqueia nem atrasa o operador; sem sinal entra na fila offline com chave de idempotência e a hora do bipe. O operador só vê um aviso quando a repetição abre a ocorrência.
"EAN não cadastrado" não conta como leitura errada (é falta de cadastro, não erro do operador).

## Testes no QA (08/12/2026, como usuários conectados, tudo desfeito)

| Bateria | Resultado |
|---|---|
| `qa_teste_ocorrencias_f2.sql` (PAULO operador, JOSE supervisor, admin) | **13/13** |
| `98_verificacao_pos_deploy.sql` | **6/6** |
| Ensaio de `99_reversao.sql` | **4/4** (Fase 1 continua disparando depois) |
| Security advisors | só as 4 RPCs novas expostas a `authenticated`; nada para `anon` |
| Frontend | 915 testes (10 novos), tipos sem erro novo, lint sem erro novo nos arquivos tocados, design:check melhorou (travado), build ok |

## Ordem em produção

1. Fases 0 e 1 (pacotes `ocorrencias_f0`, `ocorrencias_f1`).
2. `00_foto_pre_deploy.sql`.
3. Migration `20261208160000_ocorrencias_f2`.
4. `98_verificacao_pos_deploy.sql`.
5. Publicar o frontend.

## Reversão

`99_reversao.sql`, antes das reversões da Fase 1 e da Fase 0 se for voltar tudo (ordem: 2 → 1 → 0).

## Limites conhecidos

- A detecção é no coletor (é o único jeito de pegar a leitura offline). Um coletor desatualizado não envia eventos; não há perda de dado operacional, só de auditoria.
- A visibilidade do botão é lida a cada 5 min (ou ao trocar de armazém); sem sinal vale a última resposta guardada no aparelho.
