// Mock de PostgREST (Supabase) + Omie para testar a sync-entidade localmente.
type Any = any;
const log: Any[] = [];
let cfg: Any = { opcoes: {}, entidade: 'pedidos_saida', paginas: [], falhaHashBuscar: false, produtoSemMapa: [], mutarDigestNoItem: null as string | null };
const idmap = new Map<string, { id_interno: string; hash_conteudo: string | null; hash_em: number | null }>(); // key = entidade|id_externo
const wms = new Map<string, number>(); // estado por documento (para o retrato)
let agora = () => Date.now();
const uuidDe = (s: string) => {
  let h = 0; for (const c of s) h = (h * 31 + c.charCodeAt(0)) >>> 0;
  const x = h.toString(16).padStart(8, '0');
  return `${x}-0000-4000-8000-${x}${x}`.slice(0, 36);
};
function json(b: unknown, st = 200) { return new Response(JSON.stringify(b), { status: st, headers: { 'content-type': 'application/json' } }); }

Deno.serve({ port: 9999 }, async (req) => {
  const u = new URL(req.url);
  const body = req.method === 'GET' || req.method === 'HEAD' ? null : await req.json().catch(() => null);
  if (u.pathname === '/__log') { const l = [...log]; log.length = 0; return json(l); }
  if (u.pathname === '/__cfg') { cfg = { ...cfg, ...body }; return json(cfg); }
  if (u.pathname === '/__estado') return json({ idmap: [...idmap.entries()], wms: [...wms.entries()] });
  if (u.pathname === '/__envelhecer') { for (const v of idmap.values()) if (v.hash_em) v.hash_em -= body.min * 60000; return json(true); }
  if (u.pathname === '/__reset') { idmap.clear(); wms.clear(); return json(true); }

  // Omie
  if (u.pathname.startsWith('/omie')) {
    const call = body.call; const param = body.param[0];
    log.push({ k: 'omie', call, pag: param.pagina ?? param.nPagina ?? null });
    if (call === 'ListarPedidos') {
      const pg = cfg.paginas[(param.pagina ?? 1) - 1] ?? [];
      return json({ pedido_venda_produto: pg, total_de_paginas: cfg.paginas.length });
    }
    if (call === 'ConsultarProduto') return json({ faultstring: 'produto nao encontrado' }, 500);
    if (call === 'ConsultarCliente') return json({ faultstring: 'cliente nao encontrado' }, 500);
    return json({ faultstring: 'nao mockado ' + call }, 500);
  }

  // PostgREST
  if (u.pathname.startsWith('/rest/v1/rpc/')) {
    const fn = u.pathname.slice('/rest/v1/rpc/'.length);
    log.push({ k: 'rpc', fn, body });
    switch (fn) {
      case 'integracao_get_sync_configs':
        return json([{ config_id: 'C1', tenant_id: 'T', empresa_id: 'E', erp_provedor_id: 'omie', credenciais: { app_key: 'k', app_secret: 's' }, config_extra: { omie_base_url: 'http://localhost:9999/omie', converter_embalagem_saida: false }, cursor_state: {} }]);
      case 'integracao_sync_iniciar': return json({ permitido: true, trava: true, execucao_id: 'X1', ttl_s: 160, opcoes: cfg.opcoes });
      case 'integracao_sync_renovar': case 'integracao_sync_finalizar': return json(true);
      case 'integracao_save_cursor': case 'integracao_log_sync': return json(null);
      case 'integracao_get_id_interno': {
        if (body.p_entidade === 'produto' && cfg.produtoSemMapa.includes(body.p_id_externo)) return json(null);
        return json(uuidDe(body.p_entidade + body.p_id_externo));
      }
      case 'integracao_resolver_tipo_cfop': return json([{ tipo_id: uuidDe('tipo'), origem: 'cfop', cfop: '5102' }]);
      case 'integracao_upsert_documento_saida': { const id = uuidDe('doc' + body.p_codigo_erp); if (!wms.has(id)) wms.set(id, 0); return json(id); }
      case 'integracao_upsert_documento_saida_item': {
        if (cfg.mutarDigestNoItem && body.p_documento_saida_id === cfg.mutarDigestNoItem) wms.set(body.p_documento_saida_id, (wms.get(body.p_documento_saida_id) ?? 0) + 1);
        return json(uuidDe('item' + body.p_documento_saida_id + body.p_produto_id));
      }
      case 'integracao_upsert_id_map': {
        const k = body.p_entidade + '|' + body.p_id_externo;
        if (!idmap.has(k)) idmap.set(k, { id_interno: body.p_id_interno, hash_conteudo: null, hash_em: null });
        return json(null);
      }
      case 'integracao_sync_hash_buscar': {
        if (cfg.falhaHashBuscar) return json({ code: 'XX', message: 'falha simulada' }, 500);
        return json(body.p_ids_externos.filter((x: string) => idmap.has(body.p_entidade + '|' + x)).map((x: string) => {
          const m = idmap.get(body.p_entidade + '|' + x)!;
          return { id_externo: x, id_interno: m.id_interno, hash_conteudo: m.hash_conteudo, hash_em: m.hash_em ? new Date(m.hash_em).toISOString() : null };
        }));
      }
      case 'integracao_sync_hash_gravar': {
        let n = 0;
        for (const it of body.p_itens) {
          const m = idmap.get(body.p_entidade + '|' + it.id_externo);
          if (!m || m.id_interno !== it.id_interno) continue;
          if (m.hash_conteudo !== it.hash || !m.hash_em || m.hash_em < agora() - body.p_revalidar_min * 60000) { m.hash_conteudo = it.hash; m.hash_em = agora(); n++; }
        }
        return json(n);
      }
      case 'integracao_sync_digest': return json(body.p_ids.filter((i: string) => wms.has(i)).map((i: string) => ({ ref_id: i, marca: 'm' + wms.get(i) })));
    }
    return json({ message: 'rpc nao mockada ' + fn }, 404);
  }
  if (u.pathname.startsWith('/rest/v1/')) {
    const tab = u.pathname.slice('/rest/v1/'.length);
    log.push({ k: 'rest', m: req.method, tab, q: u.search, body });
    if (req.method === 'GET') return json([]);
    return json([]);
  }
  return json({ message: 'nao encontrado' }, 404);
});
