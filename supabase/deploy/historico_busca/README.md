# Release — Histórico de movimentações: busca por SKU, HU ou lote e código da HU

Plano aprovado pelo dono em 14/12/2026 ("está aprovado, você pode iniciar"), com o ajuste:
o seletor "Buscar por" abre sempre em **SKU**, já selecionado; HU e Lote o usuário escolhe quando precisar.

## O que entra

| Bloco | Camada | Arquivo | Situação |
|---|---|---|---|
| A | Banco | `indice_producao.sql` (índice do ledger por lote, `CONCURRENTLY`) | Só para produção; no QA veio pela migration |
| B | Banco | `supabase/migrations/20261214213000_historico_movimentos_busca_sku_hu_lote.sql` | Aplicado no QA 14/12/2026 |
| C | Frontend | `movimentacoes.service.ts`, `MovimentacoesReportPage.tsx`, `errorMapper.ts` (+ testes) | Branch `feat/historico-busca` |
| — | Reversão | `supabase/rollback/20261214_historico_movimentos_busca_reverter.sql` | — |
| — | QA | `qa_teste_historico_movimentos.sql` → `qa.fn_teste_historico_movimentos()` | **11/11** no QA · nunca rodar em produção |

### Banco
- RPC nova `rpc_relatorio_historico_movimentos(p_data_inicio, p_data_fim, p_busca_tipo SKU|HU|LOTE, p_busca, p_empresa_id?, p_tipo_mov?, p_armazem_id?, p_rua?, p_predio?, p_nivel?, p_apto?)`.
  Tenant da sessão (`get_current_tenant()`), `SECURITY DEFINER` com `tenant_id` em todo join, `anon` sem acesso.
- **SKU**: SKU exato (sem caixa e espaços nas pontas), como antes.
- **HU**: código normalizado por `_fn_hu_normalizar_codigo` (minúscula, espaços, `]C1`, `(00)`+SSCC); traz os movimentos com a HU
  em `hu_id` **ou** em `hu_destino_id`. O id `00000000-…` (a HU "SEM_HU" do cadastro) conta como sem HU e não é buscável.
- **Lote**: lote exato sem caixa e espaços; pode trazer mais de um SKU.
- Cada linha traz `hu_codigo` e `hu_destino_codigo` (código da HU de origem e de destino).
- Saldo global do SKU = saldo atual − efeito dos movimentos a partir do fim do período − acumulado dentro do período.
  Mesmo número da função antiga, sem ler o histórico anterior à data inicial.
- **Período no dia de America/Fortaleza** (a função antiga usava o fuso do servidor, UTC: movimento depois das 21h caía no dia seguinte).
- Busca por predicado próprio em `RETURN QUERY EXECUTE … USING` (plano por chamada, como `fn_ocupacao_base`).
- Erros `{codigo, mensagem}`: `HISTORICO_BUSCA_OBRIGATORIA`, `HISTORICO_HU_NAO_ENCONTRADA`, `HISTORICO_PERIODO_INVALIDO`,
  `HISTORICO_MUITAS_LINHAS` (acima de 20.000 linhas), `EMPRESA_INVALIDA`, `SESSAO_SEM_TENANT`.
- `rpc_historico_movimento_com_saldo` **não muda** e continua atendendo a tela atual de produção. Sai num release seguinte,
  depois que o frontend novo estiver em produção.

### Frontend
- "Buscar por *" = seletor SKU · HU · Lote (abre e volta em SKU no "Limpar") + campo de valor; Enter gera.
- Etiqueta de HU lida ou colada com o seletor em SKU (`HU-…`, `]C1…`, `(00)…`) troca para HU sozinha. 18 dígitos soltos não trocam (podem ser SKU).
- Coluna HU com o código em mono; origem ≠ destino mostra `HU-A → HU-B`; clicar num código gera o histórico daquela HU.
  Cartão do celular, Excel e PDF com o mesmo texto.
- Resumo do topo mostra o que foi buscado ("HU: HU-000000119"). Com mais de um SKU no resultado, o cartão "Saldo global"
  mostra "N SKUs" (o saldo de cada SKU fica nas linhas).
- Indicadores migrados para `KpiCard`; rótulos dos filtros em caixa de frase. `design:check`: cor fixa 1329 → 1324, texto minúsculo 648 → 645.

## Ordem de publicação
1. Produção: rodar `indice_producao.sql` sozinho (fora de transação) e conferir `indisvalid = true`.
2. Produção: aplicar a migration (bloco B). A tela atual continua funcionando (função antiga intacta).
3. Conferência (somente leitura):
   ```sql
   select p.oid::regprocedure, p.prosecdef, has_function_privilege('anon', p.oid, 'execute') anon,
          has_function_privilege('authenticated', p.oid, 'execute') auth
     from pg_proc p where p.proname = 'rpc_relatorio_historico_movimentos';
   -- esperado: prosecdef t, anon f, auth t
   ```
4. Frontend (bloco C): merge na `main`. Se subir antes do banco, o relatório falha (a API não acha a RPC nova).
5. Na tela: gerar um SKU com movimento e conferir com o relatório de antes; depois uma HU e um lote.
6. Release seguinte: remover `rpc_historico_movimento_com_saldo`.

## Reversão
Voltar o frontend; depois `supabase/rollback/20261214_historico_movimentos_busca_reverter.sql`
(em produção, o índice com `DROP INDEX CONCURRENTLY`, fora de transação). Nada muda em tabela nem no ledger.

## Validação no QA — 14/12/2026
QA (`pwynobnbftqcqygjtrdk`), usuário admin como `authenticated` (JWT simulado, tudo desfeito).

| Caso | Resultado |
|---|---|
| 01 SKU: nova × antiga, todas as colunas e saldos, nos 34 SKUs com movimento | ok, 0 diferenças |
| 02 Período no meio da história: saldo global igual ao da antiga | ok |
| 03 HU como origem e como destino, com código certo | ok (HU-000000119: 2 de 2) |
| 04 HU em minúscula, com espaços e com `]C1` | ok |
| 05 Movimento sem HU volta sem código; buscar "SEM_HU" é recusado | ok (110 linhas) |
| 06 Lote sem caixa e espaços | ok |
| 07 Filtros de tipo e endereço iguais aos da antiga | ok |
| 08 Erros (busca vazia, tipo inválido, HU inexistente, período invertido, empresa de fora) | ok |
| 09 Movimento às 22h entra no dia local | ok |
| 10 Sessão sem usuário → `SESSAO_SEM_TENANT` | ok |
| 11 `anon` sem acesso, `authenticated` com acesso | ok |

Também conferido à parte: com `p_empresa_id` preenchido (como a tela envia), nova × antiga iguais em 6 SKUs.
O limite de 20.000 linhas não pôde ser exercitado (o QA tem 118 movimentos).

## Medição em produção (somente leitura, autorizada no plano — D4)
Ledger de produção em 14/12/2026: ~76 mil movimentos, 47 MB; o SKU com mais movimentos tem 494; 3.256 movimentos com lote.
- Saldo global do SKU mais movimentado (janela sobre todos os movimentos dele, o caso mais pesado de hoje): **6 ms**.
- Busca por lote **sem** o índice novo: 32 ms (lê os 36 mil movimentos do tenant). Com o índice, vai direto às linhas do lote e não cresce com o ledger.
