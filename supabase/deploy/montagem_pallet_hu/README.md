# Montagem da HU pelo padrão do pallet — 11/12/2026

Plano "Lastro, camada e fator caixa na montagem da HU", aprovado pelo dono em 11/12/2026 (decisões 1 a 7 conforme
a recomendação; decisão 7: a conversão em caixas e camadas aparece sempre, o detalhe de montagem só com HU).

## O que faz (fase 1)

- **Padrão do pallet** (`_fn_hu_padrao_pallet`): lastro (caixas por camada) × camada (camadas) = caixas; × `produto.fator_caixa`
  (vazio ou < 1 = 1) = unidades. Só vale com lastro e camada > 0.
- **Ocupação da HU** (`_fn_hu_ocupacao`): por produto, unidades ÷ pallet dele; HU mista soma as frações (produto sem padrão
  fica fora da conta).
- **Consulta para o coletor** (`rpc_coletor_hu_montagem(p_hu_id, p_produto_id)`): padrão do produto, o que já está na HU
  (caixas, camadas, ainda cabe), ocupação e peso estimado. Sem HU devolve só o padrão (para a conversão).
- **Registro de excesso** (`trg_hu_item_acima_pallet` → `_fn_hu_item_acima_pallet`): quando um item entra numa HU **Aberta**
  e a ocupação passa de 100%, grava `ACIMA_DO_PALLET` em `hu_evento` com o excesso em unidades e caixas. Nunca recusa
  (decisão 1) e funciona para qualquer caminho que grave `hu_item`, inclusive a fila offline da conferência.

Desvio do plano: `finalizar_conferencia_entrada_item` **não** ganhou `p_acima_pallet_confirmado`. O gatilho registra a
passagem sem mudar a assinatura da função usada pela fila offline; toda gravação acima do pallet passou pelo aviso do coletor.

## Arquivos

| Ordem | Arquivo | QA |
|---|---|---|
| 1 | `migrations/20261211100000_hu_montagem_pallet.sql` | aplicado em 11/12/2026 (`hu_montagem_pallet`) |
| 2 | `migrations/20261211100100_hu_montagem_pallet_texto.sql` | aplicado em 11/12/2026 (texto "36 un." no histórico) |
| — | `qa_teste_hu_montagem.sql` | bateria `qa.fn_teste_hu_montagem()` — **só QA**; 11/12/2026: 7/7 ok, nada gravado |
| — | `99_reversao.sql` | tira gatilho e funções, apaga os eventos `ACIMA_DO_PALLET` e volta a trava antiga do `hu_evento` |

Bateria (como o usuário Izaias, role authenticated): padrão sem HU (5050328 = 50 cx / 400 un.), HU com 136 un. (3 camadas
+ 2 cx, cabe 264, 34%, 312,8 de 920 kg), produto sem padrão, pallet misto 84% sem evento, 109% grava evento com 36 un.
(4,5 cx), retirada e HU Fechada sem evento, HU/produto inexistente e login desconhecido recusados.

## Frontend

`modules/recebimento/montagemHU.ts` (chamada, cache offline, conversão, aviso), `components/coletor/MontagemPallet.tsx`
(bloco "Como montar este pallet" e aviso "Passa do pallet"), `RecebimentoExecucaoPage` (bloco com HU, conversão sempre,
aviso antes de gravar e soma offline), cadastro de produto (ajuda, pallet calculado, aviso de fator CX diferente e
inteiros > 0) e rótulo do evento no histórico da HU.

## Produção

Nada aplicado. Só com "pode aplicar em produção" do dono. Antes: conferir em produção (somente leitura) a cobertura de
lastro/camada/fator caixa nos produtos.
