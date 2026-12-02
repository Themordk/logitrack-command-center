// Roda cenários contra a função (porta 8000) e o mock (porta 9999).
const M = 'http://localhost:9999', F = 'http://localhost:8000';
const post = async (u: string, b: unknown) => (await fetch(u, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(b) })).json();
const pedido = (cod: number, qtd = 1, prods = [11, 12]) => ({
  cabecalho: { codigo_pedido: cod, numero_pedido: String(cod), codigo_cliente: 900 + cod, data_previsao: '01/12/2026' },
  infoCadastro: { cancelado: 'N', dInc: '01/12/2026' },
  total_pedido: { valor_total_pedido: 100 },
  frete: {}, observacoes: {}, informacoes_adicionais: {},
  det: prods.map(p => ({ produto: { codigo_produto: p, quantidade: qtd, unidade: 'UN', valor_total: 10 * qtd, valor_unitario: 10, cfop: '5102' } }))
});
const run = async () => (await post(F, { tenant_id: 'T', empresa_id: 'E', modulo: 'movimentos', entidade: 'pedidos_saida' })).results[0];
const logs = async () => (await fetch(M + '/__log')).json();
const escrita = (l: any[]) => l.filter(x => (x.k === 'rpc' && !['integracao_sync_hash_buscar','integracao_sync_hash_gravar','integracao_sync_digest','integracao_log_sync','integracao_sync_iniciar','integracao_sync_finalizar','integracao_sync_renovar'].includes(x.fn)) || x.k === 'rest' || x.k === 'omie')
  .map(x => JSON.stringify(x.k === 'rpc' ? [x.fn, x.body] : x));
const logSync = (l: any[]) => l.filter(x => x.fn === 'integracao_log_sync').map(x => x.body);
const out: any = {};
const paginas = [[pedido(1), pedido(2)], [pedido(3), pedido(4)]];
await post(M + '/__cfg', { opcoes: {}, paginas });
await fetch(M + '/__reset', { method: 'POST', body: '{}' });
out.modo = Deno.env.get('MODO_ROTULO');
// 1) atual
let r = await run(); let l = await logs();
out.atual = { status: r.status, hash: r.hash ?? null, escrita: escrita(l), payload: logSync(l)[0].p_payload_amostra };
if (Deno.env.get('SO_ATUAL')) { console.log(JSON.stringify(out)); Deno.exit(0); }
// 2) sombra 1ª e 2ª passada
await post(M + '/__cfg', { opcoes: { hash_modo: 'sombra' } });
r = await run(); l = await logs();
out.sombra1 = { status: r.status, hash: r.hash, mesmasEscritas: JSON.stringify(escrita(l)) === JSON.stringify(out.atual.escrita) };
r = await run(); l = await logs();
out.sombra2 = { status: r.status, hash: r.hash, mesmasEscritas: JSON.stringify(escrita(l)) === JSON.stringify(out.atual.escrita), payload: logSync(l)[0].p_payload_amostra };
// 3) sombra com divergência simulada no pedido 3
const doc3 = (await (await fetch(M + '/__estado')).json()).wms.map((x: any) => x[0]).find((_: any, i: number) => i === 2);
await post(M + '/__cfg', { mutarDigestNoItem: doc3 });
r = await run(); l = await logs();
out.sombra_div = { hash: r.hash, doc3 };
await post(M + '/__cfg', { mutarDigestNoItem: null });
// 4) ativo: nada mudou -> tudo pulado
await post(M + '/__cfg', { opcoes: { hash_modo: 'ativo' } });
r = await run(); l = await logs();
out.ativo_igual = { status: r.status, hash: r.hash, escritas: escrita(l).filter(x => !x.includes('"omie"') && !x.includes('save_cursor')).length, omie: l.filter((x: any) => x.k === 'omie').length };
// 5) ativo: pedido 2 mudou no Omie -> só ele é processado
await post(M + '/__cfg', { paginas: [[pedido(1), pedido(2, 5)], [pedido(3), pedido(4)]] });
r = await run(); l = await logs();
out.ativo_mudou = { hash: r.hash, upserts_doc: l.filter((x: any) => x.fn === 'integracao_upsert_documento_saida').map((x: any) => x.body.p_codigo_erp) };
// 6) ativo: depois do prazo de revalidação tudo é reprocessado
await post(M + '/__envelhecer', { min: 61 });
r = await run(); l = await logs();
out.ativo_revalida = { hash: r.hash, upserts_doc: l.filter((x: any) => x.fn === 'integracao_upsert_documento_saida').length };
// 7) registro incompleto (produto sem mapeamento e Omie falha) não grava marca
await post(M + '/__cfg', { produtoSemMapa: ['13'], paginas: [[pedido(1), pedido(2, 5)], [pedido(3, 1, [11, 13]), pedido(4)]] });
await post(M + '/__envelhecer', { min: 61 });
r = await run(); l = await logs();
const gr = l.filter((x: any) => x.fn === 'integracao_sync_hash_gravar').flatMap((x: any) => x.body.p_itens.map((i: any) => i.id_externo));
out.incompleto = { hash: r.hash, gravados_ids: gr };
r = await run(); l = await logs();
out.incompleto_2a = { upserts_doc: l.filter((x: any) => x.fn === 'integracao_upsert_documento_saida').map((x: any) => x.body.p_codigo_erp) };
// 8) falha na busca de marca -> página segue pelo caminho de hoje
await post(M + '/__cfg', { produtoSemMapa: [], falhaHashBuscar: true });
r = await run(); l = await logs();
out.falha_busca = { status: r.status, hash: r.hash, upserts_doc: l.filter((x: any) => x.fn === 'integracao_upsert_documento_saida').length };
console.log(JSON.stringify(out, null, 1));
