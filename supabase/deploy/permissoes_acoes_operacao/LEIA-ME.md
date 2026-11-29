# Permissões por ação da Operação (29/11/2026)

## O que muda
- 26 ações das telas de Operação viram permissão própria (coluna "Executar" em Perfis de Acesso).
- Nascem marcadas para quem tem Visualizar na tela; "Responsáveis" segue Editar, como o banco já exigia.
- O banco recusa a ação sem a permissão (`ACAO_SEM_PERMISSAO`) quando a função é chamada direto pela API;
  chamadas internas (coletor, cron, gatilhos, outras RPCs) não são afetadas.

## Ordem de publicação
1. Banco: `supabase/migrations/20261129180000_permissoes_acoes_operacao.sql`.
   Edita a definição atual de 15 funções (insere uma linha marcada `-- acao-operacao`) e o provisionamento.
   Para no erro se alguma função tiver mais de uma assinatura ou não for encontrada.
2. Frontend: a tela passa a chamar 5 RPCs novas (retirar conferência, prioridade da onda, cancelar
   abastecimento, liberar/pausar inventário, status da ocorrência). Publicar só depois do banco.

## Conferir depois
- Perfis de Acesso › Operação mostra as linhas "· <ação>" logo abaixo de cada tela.
- Um supervisor consegue liberar onda e gerar movimento como antes.

## Reverter
`supabase/rollback/20261129_permissoes_acoes_operacao_reverter.sql` e o frontend anterior, juntos.

## Limites conhecidos
- As tabelas continuam com RLS só por tenant: um usuário que grave direto na tabela pela API
  (sem a tela) ainda consegue mudar status de onda/movimento/inventário/ocorrência. As telas não fazem mais isso.
- "Atualizar ERP" do Movimento de Entrada não ganhou permissão: hoje só mostra "será implementada em breve".
- "Gerar abastecimento preventivo (todos)" na liberação da onda chama `gerar_abastecimento_preventivo`,
  que não existe no banco (QA nem produção): o botão falha hoje, independente desta mudança.
