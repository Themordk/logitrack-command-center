# Release · Referência do produto na Curva ABC e nos Cortes de Separação (05/12/2026)

Pedido do dono (05/12/2026 10:43): mostrar a **referência** do cadastro do produto (`produto.referencia`)
nos relatórios Curva ABC e Cortes de Separação, porque o usuário decide ações a partir deles.

## O que entra

| Camada | Arquivo | Mudança |
|---|---|---|
| Banco | `supabase/migrations/20261205140000_referencia_relatorios_curva_cortes.sql` | `rpc_relatorio_curva_abc` devolve `referencia` em cada item (mesma assinatura); `fn_relatorio_cortes` ganha a coluna `referencia` depois de `descricao` (DROP + CREATE, mesmos argumentos, grants e comentário) |
| Frontend | `src/modules/reports/…` | Coluna "Referência" logo depois do SKU na tabela, no Excel, no PDF e na impressão; "Ref." ao lado do SKU no cartão do celular; helpers `colReferenciaProduto` / `exportColReferencia` / `textoReferencia` em `reportColumns` |

Regras, filtros, ordenação, totais e cards não mudam. Telas antigas seguem funcionando com o banco
novo (ignoram o campo) e a tela nova funciona com o banco antigo (mostra "—").

Corpos de partida: Curva ABC = `20261204125243` (igual à produção, hash `b141d83a…`);
Cortes = produção de 05/12/2026 (não havia migration no repositório; hash sem `\r` `cb26ed9f…`).

## QA (projeto pwynobnbftqcqygjtrdk)

- 05/12 · migration aplicada.
- Conferência por hash: desfazendo só as linhas novas, as duas funções voltam a ser idênticas às de produção (`curva_igual_prod = true`, `cortes_igual_prod = true`); `anon` sem EXECUTE, `authenticated` com EXECUTE, 1 assinatura.
- Teste como usuário real (role `authenticated` + `request.jwt.claims`, transação desfeita): Cortes 1 linha com referência; Curva ABC 11 de 11 itens com referência, `total_skus` igual.
- 05/12 11:0x · Reversão (`99_reversao.sql`) em transação desfeita: as duas funções voltam idênticas às de produção (`curva_volta_igual = true`, `cortes_volta_igual = true`), `anon` sem EXECUTE.
- Frontend: tsc ok · vitest 883 ok · build ok · design:check sem mudança · lint dos arquivos tocados igual (16 antigos).

## Fases para produção (só com "pode aplicar em produção")

- [x] Fase 0 — `00_foto_pre_deploy.sql`: os dois `ok = true`, `migration_ja_aplicada = 0`, `overloads_* = 1`.
- [x] Fase 1 — `apply_migration referencia_relatorios_curva_cortes` com o arquivo da migration.
- [x] Verificação — `98_verificacao_pos_deploy.sql` (valores esperados no arquivo) e advisors de segurança sem item novo.
- [x] Fase 3 — merge do PR na `main` e acompanhamento da Vercel.

## Se algo falhar

| Onde | O que fazer |
|---|---|
| Fase 0 não bate | Parar: a função mudou em produção depois da montagem. |
| Fase 1 com erro | Nada fica gravado (uma transação). Corrigir e reaplicar. |
| Depois de publicado | `99_reversao.sql`; a tela nova continua funcionando (Referência com "—"). |

## Registro

### Produção — 05/12/2026 (horário de Fortaleza)
- **11:12 · Fase 0:** os dois `ok = true`; migration não aplicada; 1 assinatura de cada função.
- **11:14 · Fase 1 (1ª tentativa):** o conector devolveu "Bad Gateway" sem resultado. Conferido em seguida: migration não registrada, funções inalteradas e nenhuma consulta em andamento (a transação não chegou a gravar).
- **11:16 · Fase 1 (2ª tentativa):** `apply_migration referencia_relatorios_curva_cortes` ok (versão `20261205141627`).
- **11:16 · Verificação:** `migration_registrada = 1`, `cortes_tem_referencia = true`, `curva_tem_referencia = true`, `overloads_cortes = 1`, `anon` sem EXECUTE nas duas, `authenticated` com EXECUTE.
- **Teste como usuário real** (transação desfeita), maior cliente, últimos 30 dias: Cortes 467 linhas, 467 com referência; Curva ABC 1.997 itens, 1.997 com referência, `total_skus` 1.997.
- **Advisors de segurança:** iguais à linha de base.
- **11:18 · Fase 3:** merge do #82 (`2bbd9af`); Vercel `dpl_8pKPQMRJLxm8EiZz3nvrZKrvh51i` em READY.
- **Pós-publicação:** sem erros de runtime na Vercel e sem erros no Postgres; chamadas às funções alteradas sem falha.
- **Desvios:** 1ª tentativa da Fase 1 perdida por erro de rede do conector (sem efeito no banco).
