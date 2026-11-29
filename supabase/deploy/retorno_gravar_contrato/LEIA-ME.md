# Gravar no LogiTrack com os campos do cadastro (29/11/2026)

Ordem para produção (depois do pacote `retorno_novos_eventos`):
1. Migration `20261129120000_retorno_gravar_contrato_doc.sql` (funções + ajustes na documentação da API: `tipo_controle` obrigatório no Importar do ERP e `embalagens[]` estruturadas).
2. Edge Function `retorno-dispatcher` (repo `supabase/functions/retorno-dispatcher`).
3. Frontend.

Reversão: `supabase/rollback/20261129_retorno_gravar_contrato_doc_reverter.sql` e o dispatcher anterior.

QA (29/11): `qa.fn_teste_retorno_gravar_contrato()` 8/8 e `qa.fn_teste_retorno_novos_eventos()` 25/25 como usuário autenticado. Ponta a ponta pelo dispatcher v5 (modo teste): corpo montado com caminho, expressão e valor fixo; obrigatório vazio recusado antes do POST com o nome do campo.
Antes deste pacote, o QA estava com a documentação de `api_doc_enum` e de produtos/parceiros/rotas mais antiga que a de produção; foi copiada de produção.

## Botão ativo só com fluxo (29/11)
Migration `20261129140000_retorno_importacao_botao_habilitado.sql` (depois da anterior). Reversão: `supabase/rollback/20261129_retorno_importacao_botao_habilitado_reverter.sql`.
QA como usuário autenticado: sem fluxo e sem Omie, os 9 botões vêm desativados (`SEM_FLUXO`); com conexão Omie ativa, produto/parceiro/grupo/NF/pedido ficam ativos pela importação padrão; com fluxo publicado e ativo (rota), o botão fica ativo.
Atenção na produção: empresas sem Omie e sem fluxo passam a ver os botões desativados (antes abriam e falhavam ou mostravam aviso).
