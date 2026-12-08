# Teste local da sync-entidade (sem Omie e sem banco)

`mock.ts` imita o PostgREST do Supabase e o Omie (porta 9999) e registra cada chamada.
`driver.ts` chama a função (porta 8000) nos modos `atual`, `sombra` e `ativo` e confere:

- modo `atual`: mesmas chamadas de gravação, Omie e cursor da v17 (comparação chamada a chamada);
- `sombra`: mesmas gravações do `atual`, marcas gravadas, 2ª passada com todos iguais, divergência detectada;
- `ativo`: tudo igual é pulado; só o pedido alterado é processado; vencido o prazo, tudo é reprocessado;
  registro incompleto não grava marca e volta no ciclo seguinte; falha na busca de marca = caminho de hoje.

```bash
D=deno   # ou o binário do pacote npm "deno"
export SUPABASE_URL=http://localhost:9999 SUPABASE_SERVICE_ROLE_KEY=chave-teste NO_PROXY=localhost
sed "s#https://esm.sh/@supabase/supabase-js@2#npm:@supabase/supabase-js@2#" ../../../functions/sync-entidade/index.ts > /tmp/fn/index.ts
$D run -A mock.ts &
$D run -A /tmp/fn/index.ts &
MODO_ROTULO=v18 $D run -A driver.ts
```
