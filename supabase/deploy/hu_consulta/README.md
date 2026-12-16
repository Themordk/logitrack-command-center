# Consulta de HU no coletor (16/12/2026)

Branch `feat/consulta-hu`. Deixa a Consulta de HU dizer ao operador onde a HU está (ou que ela não existe mais),
o que tem dentro e o que aconteceu com ela, sem a tela ler tabela.

## O que muda
- `rpc_coletor_hu_consulta(p_codigo_hu)`: mantém `hu`, `itens`, `estoque` e `ultima_verificacao` e passa a devolver
  `situacao`, `conteudo`, `eventos` (6 últimos, sem IMPRESSA) e `acoes.verificar_local`.
  HU levada inteira ao picking (DESCARTADA com picking no evento) aparece como `ESVAZIADA_NO_PICKING`.
- `rpc_coletor_hu_verificar_local_lido(p_hu_id, p_endereco)` (nova): resolve a etiqueta do endereço no banco
  (código numérico ou descrição, preferindo o armazém da HU) e chama a `rpc_coletor_hu_verificar_local` existente.
- Frontend: `ConsultaHUPage` reescrita; `STATUS_HU` passa a usar os tons do design system (também na tela web Atividades › HU).

## Ordem de publicação
1. Migration `supabase/migrations/20261216213000_hu_consulta_coletor_situacao.sql`.
   É compatível com a tela atual de produção: só acrescenta campos e uma função nova.
2. Frontend (merge da branch).

## Conferência pós-deploy
- Coletor › Consulta de HU com uma HU armazenada: "Está em", conteúdo em caixas e "Verificar local" no rodapé.
- Com uma HU esvaziada no picking: selo "Encerrada", local e data do encerramento, sem "Verificar local".

## Testes
- QA: `qa.fn_teste_hu_consulta()` (arquivo `qa_teste_hu_consulta.sql`), 10/10.
- Frontend: `ConsultaHUPage.test.tsx` (6) e `huExibicao.test.ts`.

## Reversão
`supabase/rollback/20261216_hu_consulta_coletor_reverter.sql` (definição de produção de 16/12/2026). Volte o frontend junto.
