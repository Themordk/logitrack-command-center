# Trava de ajustes após envio de itens ao ERP

Pacote de 11/12/2026, versão 4 (13/12/2026: consulta GET não conta como envio; 14/12/2026: padrão "Não travar"). Quem decide a trava é o nó "Atualizar documento" do fluxo de retorno ao ERP.
Análise feita na produção (`dcpmykhxysvxnpgmlyli`) só com consultas de leitura. **Aplicado no QA (`pwynobnbftqcqygjtrdk`) em 14/12/2026; produção ainda não.**

## Como funciona

1. O nó "Atualizar documento" ganha a opção **Travar limpeza e corte no WMS** (`config.travar_ajustes`):
   - `nao` (**padrão**, também quando a chave não existe; decisão do dono em 14/12/2026): não trava;
   - `automatico`: trava se algum envio do caminho deu certo. Envio = Ação do ERP, Webhook ou Requisição HTTP que grava (PUT, PATCH, POST, DELETE); consulta GET não conta;
   - `sempre`: trava sempre que o nó roda.
2. Quando a execução termina (sucesso ou erro), um gatilho de fim de transação lê a opção do nó na versão do fluxo daquela execução e os passos gravados pelo dispatcher. Se for o caso, grava o pedido × onda em `documento_saida_trava_ajuste`.
3. Enquanto um fluxo que trava está na fila para um pedido da onda, a onda também fica travada ("envio em andamento").
4. As 6 rotinas de ajuste recusam com `ONDA_EXPORTADA_ERP`: limpar separação (item e onda), limpar conferência (item e onda) e cortar (web e coletor). A mensagem traz a onda, o pedido, a regra e a hora.
5. Rede de segurança: o gatilho em `tarefa_execucao` recusa qualquer limpeza (`LIMPEZA_*`) numa onda travada.
6. Exceção: o cancelamento automático por NF cancelada no ERP continua funcionando.

**O `retorno-dispatcher` não muda.** O banco lê a configuração do nó e os passos que o dispatcher já grava.

**Nada trava na publicação** (decisão do dono em 14/12/2026). O pacote não altera nenhum fluxo: todos ficam em "Não travar" e a operação segue como hoje. Quem configura a exportação liga "Automático" (ou "Sempre") no nó "Atualizar documento" dos fluxos que devem travar e publica o fluxo; a trava vale das execuções seguintes em diante, sem carga do histórico. Candidatos levantados em 11/12: "Separação Finalizada (Corte Parcial)" e "Separação Finalizada (Corte Total)", da Tiaotruck ("Separação Finalizada (Desbloqueio)" só muda status e fica sem trava).

## Arquivos

| Arquivo | Para quê |
|---|---|
| `00_conferencia_previa.sql` | Só leitura. Âncoras das RPCs, quem chama as RPCs, nós que já tenham a opção (esperado: nenhum) e fluxos candidatos. |
| `migrations/…_1_estrutura.sql` | Tabela `documento_saida_trava_ajuste` (RLS, só leitura pela API) e as funções. Não liga nada sozinha. |
| `migrations/…_2_catalogo.sql` | Só a descrição e o exemplo do nó no catálogo do editor. Não altera fluxos. |
| `migrations/…_3_aplicacao.sql` | Gatilhos em `integracao.retorno_execucao` e a carga inicial (na publicação não trava nada; serve para republicar depois de uma reversão). |
| `migrations/…_4_rpcs.sql` | Cópia `*_bkp_20261211` e o bloco da trava nas 7 funções. Para tudo se a âncora não bater. |
| `migrations/…_5_gatilho_limpeza.sql` | Gatilho em `tarefa_execucao` |
| `10_conferencia_pos_deploy.sql` | Só leitura. Conferência logo depois e acompanhamento diário. |
| `99_reversao.sql` | Desfaz tudo numa transação: tira os blocos marcados, os gatilhos, as funções e a tabela e devolve o catálogo. A opção escolhida nos nós fica (inerte) |
| `qa_teste_trava_exportacao_erp.sql` | Bateria do QA: `SELECT qa.fn_teste_trava_exportacao_erp();` → 20/20 |
| Frontend | Branch `feat/trava-ajustes-erp`: opção no nó, padrão para nós novos, resumo no canvas, prévia, mensagem de erro, testes e regra no `AGENTS.md` |

## Publicação (ordem)

1. **QA:**
   - aplicar as migrations 1 a 5;
   - rodar a bateria (20 ok);
   - testar na tela uma onda com itens enviados e uma sem.
2. **Produção**, fora do horário de ondas: rodar `00_conferencia_previa.sql`. Se alguma âncora não estiver com 1 ocorrência, **parar**.
3. Aplicar as migrations 1 a 5, nessa ordem e na mesma janela.
4. Rodar `10_conferencia_pos_deploy.sql`. Esperado:
   - peças: 7 | 7 | 2 | 1 | 0;
   - nenhum fluxo que trava e nenhuma trava gravada;
   - permissões: f, f, t, t, f, t, f.
5. **Frontend:** merge do branch `feat/trava-ajustes-erp` na `main` (antes, atualizar com a `main` do dia e rodar `tsc`, `vitest`, `npm run design:check` e `build`).
6. Avisar os supervisores e quem configura fluxos.
7. Quando decidir, ligar "Automático" no nó "Atualizar documento" dos fluxos que enviam itens e publicar o fluxo.

## Testes de 11/12 (regra anterior: sem a opção = Automático; ver o Registro para o padrão atual)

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

### Padrão "Não travar" · 14/12/2026, tarde (decisão do dono)

O dono pediu que o nó venha em "Não travar" por padrão, para não haver impacto na operação, e que quem configura a exportação ligue a trava fluxo a fluxo. Decidiu também subir tudo em "Não travar", inclusive os 2 fluxos da Tiaotruck.

| Passo | Resultado |
|---|---|
| Mudanças no pacote | `_fn_trava_ajuste_modo`: sem a chave ou valor desconhecido = `nao`. A migration 2 passou a `…_2_catalogo.sql`, que só atualiza o catálogo e não altera fluxos (sem cópia `_bkp_trava_ajuste`, sem liberação de QA). A 3 perdeu a pré-checagem. A reversão não apaga mais a opção escolhida nos nós. `00` e `10` esperam nenhum fluxo travando na publicação. Bateria com o caso T16c (nó sem a opção, com PUT, não trava) |
| Reversão no QA (texto novo) | As 7 funções idênticas às cópias `_bkp`; nada sobrou; `integracao._bkp_trava_ajuste_20261211` apagada |
| Migrations 1 a 5 revisadas no QA | Todas ok. A 4 falhou na 1ª vez só no registro (colisão de horário com a 3, aplicadas no mesmo segundo; a transação foi desfeita inteira) e entrou na 2ª. Na produção, aplicar uma por vez, conferindo cada resultado |
| Código das funções no QA | md5 do corpo das 9 funções igual ao arquivo; bateria idêntica ao arquivo |
| Conferência | Peças 7 \| 7 \| 2 \| 1 \| 1. O 1 é o fluxo "teste" que o dono publicou no preview às 12:39 com "Sempre"; o padrão (`{}`) = `nao`; catálogo com `nao`; permissões f, f, t, t, f, t, f |
| Bateria | 20 ok, 0 falhas (T18 pulado: a onda 2744 está travada por "envio em andamento" de uma execução pendente do fluxo "teste" do dono, comportamento correto) |
| Frontend | Nó novo e nó sem a opção = "Não travar", que vem primeiro na lista. O aviso âmbar vira dica neutra ("escolha Automático para travar…"). `tsc` ok; `vitest` 170 arquivos, 1.096 testes; `design:check` sem piora |

### Produção · 14/12/2026 (`dcpmykhxysvxnpgmlyli`), aprovado pelo dono ("pode aplicar em produção", 12:56)

| Hora | Passo | Resultado |
|---|---|---|
| 12:57 | Foto (`00`) | 8 âncoras com 1 ocorrência; as 7 rotinas iguais às de 11/12; chamadores iguais; nenhum nó com a opção; nenhuma peça da trava; movimento baixo (12 execuções de tarefa em 10 min), nenhuma transação longa |
| 12:58 | Migration 1 (com `lock_timeout` de 5 s) | ok; corpo das 7 funções igual ao pacote (md5) |
| 12:58 | Migration 2 | ok; catálogo com `travar_ajustes: nao` |
| 12:59 | Migration 3 | ok; 2 gatilhos; carga inicial travou 0 pedidos |
| 12:59 | Migration 4 | ok; 7/7 rotinas com o bloco; sem o bloco, cada uma é idêntica à cópia `_bkp_20261211`; modo de segurança igual; cópias sem acesso pela API |
| 13:00 | Migration 5 | ok; gatilho de limpeza |
| 13:00 | `10_conferencia_pos_deploy.sql` | Peças 7 \| 7 \| 2 \| 1 \| 0; 0 travas; permissões f, f, t, t, f, t, f; as 6 rotinas continuam executáveis pela tela; nenhum erro novo no retorno ao ERP |
| 13:00 | Avisos de segurança | Só os 2 esperados (`_fn_onda_trava_exportacao` e `rpc_onda_trava_exportacao`) |
| 13:01 | Fumaça como supervisor da Tiaotruck (`role authenticated`, transação desfeita) | Trava simulada na onda 7677: limpar separação (item e onda), limpar conferência (item e onda) e corte web recusados com `ONDA_EXPORTADA_ERP`; leitura da tela: travada / livre. Depois: 0 travas gravadas, onda inalterada |
| 13:02 | Frontend | Merge do PR #91 na `main` (`49869fb`); deploy de produção da Vercel `READY`; o código publicado aponta para o Supabase de produção e tem o campo novo |
| 13:04 | Acompanhamento | Logs do banco desde 12:58 sem aviso `trava-exportacao-erp`, sem espera de bloqueio nem deadlock; 1 execução do retorno ao ERP concluída com sucesso depois da subida; 0 travas (esperado: nenhum fluxo liga a trava ainda) |

**Próximos passos:** acompanhar por 7 dias com a parte 5 do `10_conferencia_pos_deploy.sql`; avisar supervisores e quem configura fluxos; quando o dono decidir, ligar "Automático" no nó "Atualizar documento" do Corte Parcial e do Corte Total da Tiaotruck e publicar; depois de 14 dias sem incidente, apagar as 7 cópias `*_bkp_20261211`.
