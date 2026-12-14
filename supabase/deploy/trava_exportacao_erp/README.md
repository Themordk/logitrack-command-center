# Trava de ajustes após envio de itens ao ERP

Pacote de 11/12/2026, versão 3 (13/12/2026: consulta GET não conta como envio). Quem decide a trava é o nó "Atualizar documento" do fluxo de retorno ao ERP.
Análise feita na produção (`dcpmykhxysvxnpgmlyli`) só com consultas de leitura. **Aplicado no QA (`pwynobnbftqcqygjtrdk`) em 14/12/2026; produção ainda não.**

## Como funciona

1. O nó "Atualizar documento" ganha a opção **Travar limpeza e corte no WMS** (`config.travar_ajustes`):
   - `automatico` (padrão; também quando a chave não existe): trava se algum envio do caminho deu certo. Envio = Ação do ERP, Webhook ou Requisição HTTP que grava (PUT, PATCH, POST, DELETE); consulta GET não conta;
   - `sempre`: trava sempre que o nó roda;
   - `nao`: não trava (caminho que só envia status).
2. Quando a execução termina (sucesso ou erro), um gatilho de fim de transação lê a opção do nó na versão do fluxo daquela execução e os passos gravados pelo dispatcher. Se for o caso, grava o pedido × onda em `documento_saida_trava_ajuste`.
3. Enquanto um fluxo que trava está na fila para um pedido da onda, a onda também fica travada ("envio em andamento").
4. As 6 rotinas de ajuste recusam com `ONDA_EXPORTADA_ERP`: limpar separação (item e onda), limpar conferência (item e onda) e cortar (web e coletor). A mensagem traz a onda, o pedido, a regra e a hora.
5. Rede de segurança: o gatilho em `tarefa_execucao` recusa qualquer limpeza (`LIMPEZA_*`) numa onda travada.
6. Exceção: o cancelamento automático por NF cancelada no ERP continua funcionando.

**O `retorno-dispatcher` não muda.** O banco lê a configuração do nó e os passos que o dispatcher já grava.

**Fluxos que travam** (confirmado pelo dono em 11/12/2026): "Separação Finalizada (Corte Parcial)" e "Separação Finalizada (Corte Total)", da Tiaotruck.

Todos os outros nós existentes recebem `nao`, para manter o comportamento de hoje. Isso inclui "Separação Finalizada (Desbloqueio)", que só muda status. Inclui também os fluxos Omie das outras empresas, que ainda estão por decidir.

## Arquivos

| Arquivo | Para quê |
|---|---|
| `00_conferencia_previa.sql` | Só leitura. Âncoras das RPCs, os 2 fluxos, valor que cada nó vai receber e prévia da carga inicial. |
| `migrations/…_1_estrutura.sql` | Tabela `documento_saida_trava_ajuste` (RLS, só leitura pela API) e as funções. Não liga nada sozinha. |
| `migrations/…_2_fluxos.sql` | Grava `travar_ajustes` nos nós existentes (rascunho, publicado e versões) e atualiza o catálogo do nó. Guarda cópia em `integracao._bkp_trava_ajuste_20261211`. Não altera o `updated_at` dos fluxos. |
| `migrations/…_3_aplicacao.sql` | Gatilhos em `integracao.retorno_execucao` e a carga inicial (histórico). |
| `migrations/…_4_rpcs.sql` | Cópia `*_bkp_20261211` e o bloco da trava nas 7 funções. Para tudo se a âncora não bater. |
| `migrations/…_5_gatilho_limpeza.sql` | Gatilho em `tarefa_execucao` |
| `10_conferencia_pos_deploy.sql` | Só leitura. Conferência logo depois e acompanhamento diário. |
| `99_reversao.sql` | Desfaz tudo numa transação: tira os blocos marcados, a chave dos nós, os gatilhos e as funções |
| `qa_teste_trava_exportacao_erp.sql` | Bateria do QA: `SELECT qa.fn_teste_trava_exportacao_erp();` → 19/19 |
| Frontend | Branch `feat/trava-ajustes-erp`: opção no nó, padrão para nós novos, resumo no canvas, prévia, mensagem de erro, testes e regra no `AGENTS.md` |

## Publicação (ordem)

1. **QA:**
   - se os 2 fluxos não existirem lá, rodar antes `SET trava.permitir_sem_fluxos = 'on';`;
   - aplicar as migrations 1 a 5;
   - rodar a bateria (19 ok);
   - testar na tela uma onda com itens enviados e uma sem.
2. **Produção**, fora do horário de ondas: rodar `00_conferencia_previa.sql`. Se alguma âncora não estiver com 1 ocorrência, ou se os 2 fluxos não aparecerem, **parar**.
3. Aplicar as migrations 1 a 5, nessa ordem e na mesma janela. A 3 confere se a 2 foi aplicada.
4. Rodar `10_conferencia_pos_deploy.sql`. Esperado:
   - peças: 7 | 7 | 2 | 1 | 0;
   - 2 fluxos que travam;
   - permissões: f, f, t, t, f, t, f.
5. **Frontend:** merge do branch `feat/trava-ajustes-erp` na `main` (antes, atualizar com a `main` do dia e rodar `tsc`, `vitest`, `npm run design:check` e `build`).
6. Avisar os supervisores.

## Testes de 11/12

- **Banco local** (PostgreSQL 16, mesmas assinaturas e âncoras): 29 cenários ok.
  - Configuração dos nós: os 2 fluxos ficaram com `automatico` e os demais com `nao`; o `updated_at` dos fluxos não mudou.
  - Carga inicial: só travou as ondas que tiveram itens enviados.
  - As 6 ações são recusadas.
  - Envio em andamento trava a onda.
  - Na conclusão da execução, a trava é gravada.
  - A opção `nao` não trava. Nó sem a opção trava por padrão. `sempre` trava sem envio.
  - Consulta GET antes do nó não trava; PUT trava.
  - Execução em lote trava os 2 pedidos.
  - Reaplicar não duplica a trava.
  - O gatilho de limpeza recusa.
  - A isenção da NF cancelada funciona.
  - Isolamento entre tenants e RLS funcionam; a API não grava travas direto.
  - Limpeza numa onda sem trava continua funcionando.
- **Busca dos 2 fluxos:** sem os ids, acha pelo nome; sem os ids e sem os nomes, para.
- **Reversão:** as RPCs voltam idênticas e as definições dos fluxos voltam iguais à cópia. Reaplicar depois da reversão funciona.
- **Bateria do QA** no banco local: 19/19.
- **Frontend:**
  - `tsc` ok;
  - `vitest` completo (11/12): 137 arquivos, 885 testes ok; refeito em 13/12 nos módulos afetados: 11 arquivos, 118 testes ok;
  - `design:check` sem nenhuma piora.
- **Produção (só leitura):** as 8 âncoras aparecem 1 vez. Prévia da carga inicial (13/12): 874 ondas com itens enviados, das quais 7 Separado, 11 Em conferência, 26 Conferido e 1 Criada estão abertas.


## Registro

### QA · 14/12/2026 (`pwynobnbftqcqygjtrdk`)

| Passo | Resultado |
|---|---|
| Foto antes | 8 âncoras com 1 ocorrência; 5 funções iguais à produção, as 2 de corte diferentes por outro pacote em teste (a trava entra antes da mudança) |
| Migrations 1 a 5 (a 2 com `SET trava.permitir_sem_fluxos = 'on'`) | Todas ok; corpo das 7 funções novas igual ao arquivo (md5) |
| `10_conferencia_pos_deploy.sql` | Peças 7 \| 7 \| 2 \| 1 \| 0; permissões f, f, t, t, f, t, f; nenhum fluxo do QA trava (o QA não tem os fluxos da Tiaotruck) |
| Bateria `qa.fn_teste_trava_exportacao_erp()` | 19 ok, 0 falhas, nada ficou gravado. Três ajustes na bateria (não na trava): ordenar por `created_at` (`movimento_saida` não tem `updated_at`), criar execuções ATRIBUIDA quando o QA não tem separação em andamento, um evento por execução (índice `retorno_exec_evento_fluxo_uk`) |
| Como usuário real (JOSE, supervisor; `role authenticated`, transação desfeita) | As 6 ações recusadas com `ONDA_EXPORTADA_ERP`; `rpc_onda_trava_exportacao` = bloqueada na onda travada e livre na outra; RLS mostra só as travas do tenant; sem INSERT |
| Isolamento | Tenant de outro cliente → 42501 na trava e na limpeza; diagnóstico interno → sem permissão |
| Avisos de segurança | Só os 2 esperados (`_fn_onda_trava_exportacao` e `rpc_onda_trava_exportacao` executáveis por `authenticated`, ambas conferem o tenant) |
| Reversão (`99_reversao.sql`) | As 7 funções idênticas às cópias `_bkp` (md5 do corpo e modo de segurança); nenhuma peça sobrou |
| Reaplicação das migrations 1 a 5 | Peças 7 \| 7 \| 2 \| 1 \| 0; bateria 19/0. **Trava ligada no QA.** |

### Frontend · 14/12/2026

Branch `feat/trava-ajustes-erp` a partir da `main` `dc93082` (inclui #89). O patch entrou sem conflito. Preview da Vercel conferido: usa o endereço e a chave do QA.

Teste de usabilidade do formulário do nó (página de teste com o componente real, Chrome em 1440 px, temas claro e escuro, teclado e leitor de rótulo):
- campo com rótulo ligado, abre e troca pelo teclado, sem erro no console;
- ajustes feitos: nó novo em fluxo de **entrada** nasce com "Não travar" (antes vinha Automático e o canvas mostrava "trava ajustes" sem efeito); texto de ajuda do Automático de 5 para 3 linhas; o aviso do formulário passou a usar os tons `warning`/`danger` (no tema claro o amarelo antigo ficava ilegível), o que tirou 6 cores fora do padrão (catraca atualizada: 1915 → 1909).

Resultados finais: `tsc` ok; `vitest` 170 arquivos, 1.098 testes ok (4 novos em `travaAjustes.test.ts`); `design:check` melhorou e foi travado; `build` ok. O `package-lock.json` da `main` está fora de sincronia com o `package.json` (`@lovable.dev/vite-plugin-dev-server-bridge`), problema anterior a este pacote: testado com `npm install` e o lock não entra no commit.
