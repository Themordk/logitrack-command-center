# Release 04/12/2026 — Curva ABC: filtro de Saldo Atual

Plano aprovado pelo dono em 04/12/2026 ("Aprovado. Pode aplicar em QA").
Filtro por faixa de saldo atual (De / Até, inclusivo) no relatório Curva ABC de Estoque, para listar
só itens zerados (0 a 0), itens com 1 ou 2 unidades (1 a 2), "até N" ou "a partir de N".

## O que entra

| Bloco | Camada | Arquivo | Situação |
|---|---|---|---|
| A | Banco | `supabase/migrations/20261204125243_curva_abc_filtro_saldo.sql` | Aplicado no QA e em produção 04/12/2026 ~09:52 |
| B | Frontend | `curvaAbc.service.ts`, `CurvaAbcReportPage.tsx`, `types.ts` (+ testes) | Branch `feat/curva-abc-filtro-saldo` → `main` |
| — | Reversão | `supabase/rollback/20261204_curva_abc_filtro_saldo_reverter.sql` | Testada no QA (em transação desfeita) |
| — | QA | `qa_teste_curva_abc_filtro_saldo.sql` → `qa.fn_teste_curva_abc_filtro_saldo()` | **20/20 ok** no QA · nunca rodar em produção |

### Banco (bloco A)
- `rpc_relatorio_curva_abc` ganha `p_saldo_min numeric` e `p_saldo_max numeric` no fim, ambos `DEFAULT NULL`.
- Erro novo: faixa negativa ou mínimo > máximo → `HINT = 'CURVA_ABC_SALDO_INVALIDO'` (SQLSTATE 22023).
- O filtro age só na exibição (CTE `exibicao`), como grupo/marca/SKU/classe. Classificação A/B/C, posição,
  % acumulado e os totais por classe continuam sendo os da curva inteira.
- Saldo = `estoque_geral.quantidade_total` (disponível + bloqueado); com armazém filtrado, só o daquele armazém.
- A versão anterior fica como `rpc_relatorio_curva_abc_bkp_20261204`, sem acesso pela API
  (revogada de PUBLIC, anon e authenticated). Pode ser apagada na próxima release.
- Permissões da nova: `authenticated`, `service_role` (anon e PUBLIC revogados), igual à anterior.
- QA × produção antes da mudança: mesma lógica; a de produção só tinha comentários a mais e quebras de linha CRLF.
  A migration parte do texto de produção.

### Frontend (bloco B)
- Campo "Saldo atual (un)" com De e Até no espaço livre da grade de filtros.
- Validação na tela antes de chamar o banco (negativo, De > Até, texto que não é número).
- Filtro aparece no cabeçalho e no PDF ("Zerado", "1 a 2", "≥ 5", "≤ 2"); "Limpar" zera os dois campos.
- Linha "Exibindo X de Y SKUs: os filtros não mudam a classe nem os totais por classe" quando há filtro.

## Ordem de publicação

1. **Banco primeiro** (bloco A) em produção. O frontend atual continua funcionando: ele não envia
   os parâmetros novos e recebe exatamente a mesma resposta (caso 01 da bateria, comparação byte a byte).
2. Conferência pós-deploy (somente leitura) em produção:
   ```sql
   select p.oid::regprocedure, has_function_privilege('anon', p.oid, 'execute') anon,
          has_function_privilege('authenticated', p.oid, 'execute') auth
     from pg_proc p where p.proname like 'rpc_relatorio_curva_abc%';
   -- esperado: a de 16 parâmetros (anon f, auth t) e a _bkp_20261204 (anon f, auth f)
   ```
3. **Depois o frontend** (bloco B): merge na `main`. Se o frontend subir antes do banco, a tela falha
   ao gerar o relatório (a API não acha a função com `p_saldo_min`/`p_saldo_max`).
4. Na tela, gerar a curva sem filtro de saldo e conferir que os números são os de antes; depois "0 a 0".

## Reversão

Na ordem inversa: reverter o frontend, depois rodar `20261204_curva_abc_filtro_saldo_reverter.sql`.
No QA, a reversão devolveu a função com o mesmo hash da original (`4eb13e4e…`), permissões iguais
e nenhuma cópia `_bkp` restante.

## Validação em QA — 04/12/2026

QA (`pwynobnbftqcqygjtrdk`), tenant `corelogitrack`, usuário `admin` como `authenticated`
(JWT simulado em transação desfeita), período 21/11 a 23/11/2026, 11 SKUs na curva.
Arranjo: saldos de 5 produtos ajustados para 0 · 1 · 2 · 2,5 · (1 no armazém + 5 fora), desfeito no fim.

| Caso | Esperado | Obtido |
|---|---|---|
| 00 Sessão do usuário | tenant corelogitrack | ✅ |
| 01 Sem filtro de saldo | igual à versão anterior, byte a byte | ✅ (19 ms) |
| 02 Saldos arranjados aparecem | 0, 1, 2, 2,5, 6 | ✅ |
| 03 Só zerados (0 a 0) | 1 item, igual ao esperado | ✅ |
| 04 1 ou 2 unidades (1 a 2) | 2 itens; exclui 0, 2,5 e 6 | ✅ |
| 05 Só mínimo (≥ 2,5) | 8 itens | ✅ |
| 06 Só máximo (≤ 2) | 3 itens | ✅ |
| 07 Fracionado (2,5 a 2,5) | 1 item | ✅ |
| 03–07 Classes, totais e posição | iguais aos da curva inteira; `skus_exibidos` = itens | ✅ |
| 08 Saldo 0 a 2 + classe A | interseção correta | ✅ |
| 09 Com armazém, 1 a 1 | inclui produto com 1 no armazém e 5 fora | ✅ |
| 10 Sem armazém, 1 a 1 | o mesmo produto (saldo 6) fica fora | ✅ |
| 11 Faixa sem itens | lista vazia, resumo mantido | ✅ |
| 12 De > Até (3 a 1) | `CURVA_ABC_SALDO_INVALIDO` | ✅ |
| 13 Mínimo negativo | `CURVA_ABC_SALDO_INVALIDO` | ✅ |
| 14 Máximo negativo | `CURVA_ABC_SALDO_INVALIDO` | ✅ |
| 15 Outro tenant | recusado ("Tenant inválido para o usuário autenticado") | ✅ |
| 16 authenticated chama a `_bkp` | sem permissão | ✅ |
| 17 anon / authenticated | anon não executa; authenticated executa | ✅ |
| 18 Sobrecarga | uma única `rpc_relatorio_curva_abc` | ✅ |
| 19 Arranjo desfeito | nenhuma posição de teste gravada | ✅ |

Frontend: Vitest 113 arquivos / 752 testes ok (17 da Curva ABC, 6 deles da tela) · `tsc` ok · build ok ·
`design:check` sem aumento em nenhum indicador · lint sem erro novo (os 12 `any` já existiam).
Tela conferida renderizada em 1440 px (tema escuro e claro) e 768 px, com dados simulados.

Pendências fora desta release:
- `package-lock.json` está fora de sincronia com o `package.json` (`npm ci` recusa: faltam
  `@tanstack/react-virtual`, `jspdf`, `@xyflow/react`…). Rodar `npm install` e commitar o lock.
- Os tenants `qa-lms-alfa`/`qa-lms-beta` seguem sem usuários com login; o teste usou o `admin` do corelogitrack.

## Registro — produção (04/12/2026)

Aprovação do dono: "pode aplicar em produção" (04/12/2026 09:51).

| Hora (Fortaleza) | Passo | Resultado |
|---|---|---|
| 09:52 | Foto pré-deploy | ok: só a assinatura de 14 parâmetros, md5 `25c53e4d…` igual ao da análise; migration ainda não registrada; 2 conexões ativas |
| 09:52 | `apply_migration curva_abc_filtro_saldo` | ok, registrada como versão `20261204125243` (arquivo renomeado para essa versão) |
| 09:53 | Verificação pós-deploy | ok: nova com 16 parâmetros (corpo md5 `035af769…`, igual ao QA), authenticated sim / anon não; `_bkp_20261204` sem acesso; advisors de segurança sem item da Curva ABC |
| 09:53 | Teste somente leitura como usuário do tenant (30 dias, critério VALOR) | sem filtro = versão anterior (igual); 1.988 SKUs; 0 a 0 = 436 (esperado 436); 1 a 2 = 427 (esperado 427); classes iguais; 3 a 1 → `CURVA_ABC_SALDO_INVALIDO`; 285 ms antes × 261 ms agora |

Limpeza: apagar `rpc_relatorio_curva_abc_bkp_20261204` a partir de 18/12/2026, sem incidente.
