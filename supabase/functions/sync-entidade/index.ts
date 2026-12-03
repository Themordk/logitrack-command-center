import {
    createClient
} from 'https://esm.sh/@supabase/supabase-js@2'
const SUPABASE_URL = Deno.env.get('SUPABASE_URL') !,
    SUPABASE_SERVICE_KEY = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY') !,
    MAX_PAGINAS_POR_LOTE = 6
const CORS = {
    'Access-Control-Allow-Origin': '*',
    'Access-Control-Allow-Methods': 'POST, OPTIONS',
    'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type'
}
// v18 (2026-12-02): Fase 2, Etapa 2 — pular o que não mudou. Liga por sync_config.opcoes.hash_modo:
//   'atual' (padrão) -> igual à v17, nada é calculado;
//   'sombra' -> calcula a marca (SHA-256 do registro do Omie + versão + config_extra), processa tudo como hoje,
//              grava a marca dos registros processados por completo e mede divergência: registros que o modo
//              ativo pularia têm o retrato dos dados do WMS comparado antes e depois (integracao_sync_digest);
//   'ativo'  -> registro com a mesma marca, confirmada há menos de opcoes.revalidar_min (padrão 60), é pulado.
//   Marca só é gravada quando o handler conclui o registro sem falha (completo); falha da RPC de marca = página
//   pelo caminho de hoje. Contadores em sync_log.payload_amostra.hash.
// v17 (2026-12-02): Fase 2, Etapa 1 do plano de performance — uma execução por vez.
//   Antes de cada configuração chama integracao_sync_iniciar. Com sync_config.opcoes.trava = true:
//     * outra execução viva do mesmo tenant/empresa/entidade -> sai sem chamar o Omie (status 'ignorado');
//     * renova a vez a cada página (integracao_sync_renovar) e devolve no fim (integracao_sync_finalizar);
//     * para ao passar do orçamento de tempo (opcoes.orcamento_ms, padrão 100 s) e grava o cursor;
//     * opcoes.max_paginas limita as páginas por execução;
//     * REDUNDANT do Omie: no máximo 3 tentativas (antes era ilimitado).
//   Trava desligada, ou RPC indisponível: comportamento idêntico à v16.
// v15 (2026-12-01): quantidade do item de recebimento configuravel por tenant via
//   erp_conexao.config_extra.qtd_entrada_origem:
//     'recebida' -> itensAjustes.nQtdeRecebida (unidade de estoque do Omie, itensAjustes.cUnidade)
//                   e valor_unidade recalculado = vTotalItem / nQtdeRecebida
//     'nfe' / ausente (default) -> itensCabec.nQtdeNFe (comportamento legado, unidade do XML)
//   JRLUB: 'recebida' (alinha a entrada em CX com a saida, converter_embalagem_saida=false).
//   Sem nQtdeRecebida > 0 -> usa nQtdeNFe + WARN no log.
// v14 (2026-10-02): recebimentos consulta os itens ANTES de criar a nota e descarta itens cujo
//   CFOP de entrada esteja em config_extra.cfops_entrada_ignorar (JRLUB: 1407). Nota sem itens
//   restantes nao e importada (contada como ignorada, nao como erro). Nota mista ja importada e
//   ainda nao iniciada tem os itens excluidos removidos. Nota excluida (99) nao e alterada.
// v13 (2026-09-28): tipo de saida / tipo de entrada resolvidos pelo CFOP do documento
//   via public.integracao_resolver_tipo_cfop (integracao.mapa_cfop_tipo + padrao em config_extra).
//   Pedido: det[].produto.cfop | Recebimento: itensRecebimento[].itensAjustes.cCFOPEntrada
//   Tenant sem mapeamento e sem padrao -> comportamento legado (primeiro tipo ativo) + WARN no log.
//   documento_saida.sistema_origem passa a ser 'omie' (antes ficava o default 'manual').
// v11 (2026-09-26): conversao de embalagem em pedidos_saida passa a ser configuravel por tenant
// via erp_conexao.config_extra.converter_embalagem_saida (default = true, mantem comportamento v9).
// JRLUB: false -> quantidade importada exatamente como no ERP (caixa).
// Tambem grava documento_saida_item.unidade_erp / quantidade_erp (rastreabilidade).
// v10 (2026-08-07): FIX — extractRpcResult defensivo para evitar erro 22P02
// quando integracao_upsert_produto retorna TABLE e o Supabase client
// devolve array/string/object dependendo do contexto.
// v9 (2026-08-01): pedidos_saida agora converte quantidade em embalagem fechada para unidade base
// usando produto.fator_caixa. Unidades tratadas: CX, PCT, FD, FARDO, BAG.
// Se fator_caixa for NULL ou <= 1, mantem quantidade original (regra do dono).
const UNIDADES_EMBALAGEM_FECHADA = new Set(['CX','PCT','FD','FARDO','BAG'])

function extractRpcResult(data: unknown): Record<string, unknown> | null {
    if (data == null) return null;
    if (Array.isArray(data)) {
        return data.length > 0 && typeof data[0] === 'object' && data[0] !== null
            ? data[0] as Record<string, unknown>
            : null;
    }
    if (typeof data === 'object') {
        return data as Record<string, unknown>;
    }
    if (typeof data === 'string') {
        try {
            const parsed = JSON.parse(data);
            if (Array.isArray(parsed)) {
                return parsed.length > 0 && typeof parsed[0] === 'object' ? parsed[0] : null;
            }
            if (typeof parsed === 'object' && parsed !== null) return parsed;
        } catch { /* nao e JSON valido */ }
        return null;
    }
    return null;
}

// v18: marca de conteúdo (Fase 2, Etapa 2)
const HASH_VERSAO = 'v18-1';
const ENTIDADE_ID_MAP: Record < string, string > = {
    parceiros: 'parceiro',
    produtos: 'produto',
    recebimentos: 'documento_entrada',
    pedidos_saida: 'documento_saida',
    grupo_produto: 'grupo_produto'
};

function canonico(v: unknown): string {
    if (v === null || v === undefined || typeof v !== 'object') return JSON.stringify(v ?? null);
    if (Array.isArray(v)) return '[' + v.map(canonico).join(',') + ']';
    const o = v as Record < string, unknown > ;
    return '{' + Object.keys(o).filter(k => o[k] !== undefined).sort().map(k => JSON.stringify(k) + ':' + canonico(o[k])).join(',') + '}';
}

async function sha256Hex(s: string): Promise < string > {
    const b = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(s));
    return Array.from(new Uint8Array(b)).map(x => x.toString(16).padStart(2, '0')).join('');
}

function extIdDe(h: EntityHandler, reg: Record < string, unknown > ): string {
    if (h.idField.includes('.')) {
        const [a, b] = h.idField.split('.');
        return String((reg[a] as Record < string, unknown > )?.[b] ?? '');
    }
    return String(reg[h.idField] ?? '');
}

interface SyncConfig {
    config_id: string;
    tenant_id: string;
    empresa_id: string;
    erp_provedor_id: string;
    intervalo_minutos: number;
    ultimo_sync_em: string | null;
    cursor_state: Record < string, unknown > ;
    credenciais: Record < string, unknown > ;
    config_extra: Record < string, unknown >
}
interface EntityHandler {
    endpoint: string;
    call: string;
    listKey: string;
    idField: string;
    extraParams ? : Record < string, unknown > ;
    pageSize ? : number;
    maxPaginas ? : number;
    reqPageField ? : string;
    reqPageSizeField ? : string;
    resTotalPagesField ? : string;
    upsert: (sb: any, tId: string, eId: string, reg: Record < string, unknown > , ctx: SyncContext) => Promise < {
        id: string;inserido: boolean;ignorado ? : boolean;completo ? : boolean
    } >
}
interface SyncContext {
    cacheGrupos: Map < string, string > ;
    cacheParceiros: Map < string, string > ;
    cacheFatorCaixa: Map < string, number | null > ;
    parceiroPlaceholderId: string | null;
    credenciais: Record < string, unknown > ;
    configExtra: Record < string, unknown >
}

function dh(s: string): string {
    return s.replace(/&amp;/g, '&').replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&#39;/g, "'")
}

function parseOmieDate(d: string | null | undefined): string {
    if (!d) return new Date().toISOString();
    const p = d.split('/');
    if (p.length === 3) return `${p[2]}-${p[1]}-${p[0]}T00:00:00Z`;
    return new Date().toISOString()
}

function mapTipoControle(r: Record < string, unknown > ): string {
    if (String(r.produto_lote ?? 'N').toUpperCase() === 'S') return 'LOTE';
    return 'UNIDADE'
}

function mapTipoSeparacao(u: string): string {
    return ['CX', 'PCT', 'FD', 'FARDO', 'BAG'].includes(u.toUpperCase()) ? 'CAIXARIA' : 'FRACIONADO'
}

function mapPesoVariavel(u: string): boolean {
    return ['KG', 'G', 'TON', 'LT', 'ML'].includes(u.toUpperCase())
}

function mapTipoParceiro(tags: Array < {
    tag: string
} > ): string {
    const t = (tags || []).map(x => (x.tag || '').toLowerCase());
    if (t.some(x => x.includes('transport'))) return 'TRANSPORTADOR';
    if (t.some(x => x.includes('client'))) return 'CLIENTE';
    if (t.some(x => x.includes('fornec'))) return 'FORNECEDOR';
    return 'CLIENTE'
}

function extractImageUrl(r: Record < string, unknown > ): string | null {
    const i = r.imagens as Array < {
        url_imagem ? : string
    } > | undefined;
    return Array.isArray(i) && i.length > 0 && i[0].url_imagem ? i[0].url_imagem : null
}

// v11: conversao de embalagem configuravel por tenant (default true)
function deveConverterEmbalagem(ctx: SyncContext): boolean {
    const v = ctx.configExtra?.converter_embalagem_saida;
    if (v === false || v === 'false' || v === 0 || v === 'N') return false;
    return true
}

// v13: resolve tipo de saida/entrada pelo CFOP (mapa por tenant + padrao explicito)
async function resolverTipoCfop(sb: any, tId: string, eId: string, direcao: 'SAIDA' | 'ENTRADA', cfops: string[]): Promise < { tipoId: string | null; origem: string; cfop: string | null } > {
    const { data, error } = await sb.rpc('integracao_resolver_tipo_cfop', {
        p_tenant_id: tId, p_empresa_id: eId, p_direcao: direcao, p_cfops: cfops
    });
    if (error) {
        console.error(`[sync-entidade] Erro resolver CFOP ${direcao}:`, error);
        return { tipoId: null, origem: 'erro', cfop: null }
    }
    const row = extractRpcResult(data);
    return { tipoId: (row?.tipo_id as string) ?? null, origem: String(row?.origem ?? 'nao_configurado'), cfop: (row?.cfop as string) ?? null }
}

// v14: CFOPs de entrada que NAO devem ser importados (config_extra.cfops_entrada_ignorar, ex.: ["1407"])
function normCfop(c: string): string { return String(c ?? '').replace(/\D/g, '') }
// v15: origem da quantidade do item de recebimento
function usarQtdRecebida(ctx: SyncContext): boolean {
    const v = String(ctx.configExtra?.qtd_entrada_origem ?? '').trim().toLowerCase();
    return v === 'recebida'
}

function cfopsEntradaIgnorados(ctx: SyncContext): Set < string > {
    const v = ctx.configExtra?.cfops_entrada_ignorar;
    return new Set((Array.isArray(v) ? v : []).map(x => normCfop(String(x))).filter(x => x.length === 4))
}

// Comportamento legado (v12 e anteriores) mantido SOMENTE para tenants sem mapeamento/padrao
async function tipoLegado(sb: any, tabela: 'tipo_saida' | 'tipo_entrada', tId: string, eId: string): Promise < string | null > {
    const { data } = await sb.from(tabela).select('id').eq('tenant_id', tId).eq('empresa_id', eId).eq('ativo', true).limit(1).maybeSingle();
    console.warn(`[sync-entidade] WARN: ${tabela} sem mapeamento CFOP/padrao para tenant=${tId}; usando primeiro ativo (legado)`);
    return data?.id ?? null
}

async function getFatorCaixa(sb: any, tId: string, produtoId: string, ctx: SyncContext): Promise < number | null > {
    if (ctx.cacheFatorCaixa.has(produtoId)) return ctx.cacheFatorCaixa.get(produtoId) ?? null;
    const { data: prodRow } = await sb
        .from('produto')
        .select('fator_caixa')
        .eq('id', produtoId)
        .eq('tenant_id', tId)
        .maybeSingle();
    const fator = (prodRow?.fator_caixa ?? null) as number | null;
    ctx.cacheFatorCaixa.set(produtoId, fator);
    return fator
}
async function fetchOmiePagina(cred: Record < string, unknown > , cfgEx: Record < string, unknown > , h: EntityHandler, cursor: Record < string, unknown > , tent = 1, maxTent = Infinity): Promise < {
    registros: Record < string,
    unknown > [];totalPaginas: number
} > {
    const ak = cred.app_key as string,
        as2 = cred.app_secret as string,
        bu = (cfgEx.omie_base_url as string) || 'https://app.omie.com.br/api/v1';
    const pag = Math.max((cursor.pagina as number) || 1, 1);
    const param: Record < string, unknown >= {
        [h.reqPageField || 'pagina']: pag,
        [h.reqPageSizeField || 'registros_por_pagina']: h.pageSize || 50,
        ...(h.extraParams || {})
    };
    const res = await fetch(`${bu}${h.endpoint}`, {
        method: 'POST',
        headers: {
            'Content-Type': 'application/json'
        },
        body: JSON.stringify({
            call: h.call,
            app_key: ak,
            app_secret: as2,
            param: [param]
        })
    });
    const text = await res.text();
    if (res.status === 500 && text.includes('REDUNDANT')) {
        if (tent >= maxTent) throw new Error(`Omie REDUNDANT: limite de ${maxTent} tentativas atingido`);
        const m = text.match(/Aguarde (\d+) segundos/);
        const w = m ? parseInt(m[1]) + 3 : 35;
        await new Promise(r => setTimeout(r, w * 1000));
        return fetchOmiePagina(cred, cfgEx, h, cursor, tent + 1, maxTent)
    }
    if (res.status === 500 && text.includes('existem registros')) return {
        registros: [],
        totalPaginas: 1
    };
    if (!res.ok) throw new Error(`Omie HTTP ${res.status}: ${text}`);
    const data = JSON.parse(text);
    if (data.faultstring) throw new Error(`Omie: ${data.faultstring}`);
    return {
        registros: (data[h.listKey] ?? []),
        totalPaginas: Number(data[h.resTotalPagesField || 'total_de_paginas'] ?? 1)
    }
}
async function fetchOmieDetalhe(cred: Record < string, unknown > , cfgEx: Record < string, unknown > , endpoint: string, call: string, param: Record < string, unknown > ): Promise < Record < string, unknown >> {
    const ak = cred.app_key as string,
        as2 = cred.app_secret as string,
        bu = (cfgEx.omie_base_url as string) || 'https://app.omie.com.br/api/v1';
    const res = await fetch(`${bu}${endpoint}`, {
        method: 'POST',
        headers: {
            'Content-Type': 'application/json'
        },
        body: JSON.stringify({
            call,
            app_key: ak,
            app_secret: as2,
            param: [param]
        })
    });
    const text = await res.text();
    if (!res.ok) throw new Error(`Omie HTTP ${res.status}: ${text}`);
    const data = JSON.parse(text);
    if (data.faultstring) throw new Error(`Omie: ${data.faultstring}`);
    return data
}
const OMIE_CONSULTA: Record < string, {
    call: string;endpoint: string;buildParam: (f: Record < string, unknown > ) => Record < string,
    unknown >
} >= {
    produtos: {
        call: 'ConsultarProduto',
        endpoint: '/geral/produtos/',
        buildParam: (f) => ({
            codigo_produto: Number(f.codigo_produto || f.codigo_produto_omie || 0),
            codigo_produto_integracao: '',
            codigo: String(f.codigo || f.sku || '')
        })
    },
    parceiros: {
        call: 'ConsultarCliente',
        endpoint: '/geral/clientes/',
        buildParam: (f) => ({
            codigo_cliente_omie: Number(f.codigo_cliente_omie || f.codigo_cliente || 0),
            codigo_cliente_integracao: String(f.codigo_integracao || '')
        })
    },
    grupo_produto: {
        call: 'ConsultarFamilia',
        endpoint: '/geral/familias/',
        buildParam: (f) => ({
            codigo: String(f.codigo || f.codigo_grupo || '')
        })
    }
}
async function fetchOmieUnitario(cred: Record < string, unknown > , cfgEx: Record < string, unknown > , entidade: string, filtro: Record < string, unknown > ): Promise < Record < string, unknown >> {
    const cfg = OMIE_CONSULTA[entidade];
    if (!cfg) throw new Error(`Consulta unitaria nao suportada: ${entidade}`);
    return fetchOmieDetalhe(cred, cfgEx, cfg.endpoint, cfg.call, cfg.buildParam(filtro))
}
async function ensureParceiro(sb: any, tId: string, eId: string, codigoOmie: string | number, ctx: SyncContext): Promise < string | null > {
    const key = String(codigoOmie);
    if (!key || key === '0') return null;
    if (ctx.cacheParceiros.has(key)) return ctx.cacheParceiros.get(key) !;
    const {
        data
    } = await sb.rpc('integracao_get_id_interno', {
        p_tenant_id: tId,
        p_empresa_id: eId,
        p_entidade: 'parceiro',
        p_id_externo: key
    });
    if (data) {
        ctx.cacheParceiros.set(key, data);
        return data
    }
    try {
        const reg = await fetchOmieUnitario(ctx.credenciais, ctx.configExtra, 'parceiros', {
            codigo_cliente_omie: Number(codigoOmie)
        });
        const {
            id
        } = await OMIE_HANDLERS.parceiros.upsert(sb, tId, eId, reg, ctx);
        if (id) {
            await sb.rpc('integracao_upsert_id_map', {
                p_tenant_id: tId,
                p_empresa_id: eId,
                p_erp_provedor_id: 'omie',
                p_entidade: 'parceiro',
                p_id_externo: key,
                p_id_interno: id,
                p_codigo_externo: null
            });
            ctx.cacheParceiros.set(key, id);
            return id
        }
    } catch (e) {
        console.error(`[sync-entidade] Falha parceiro ${key}:`, e)
    }
    return null
}
async function ensureProduto(sb: any, tId: string, eId: string, codigoOmie: string | number, ctx: SyncContext): Promise < string | null > {
    const key = String(codigoOmie);
    if (!key || key === '0') return null;
    const ck = 'prod_' + key;
    if (ctx.cacheParceiros.has(ck)) return ctx.cacheParceiros.get(ck) !;
    const {
        data
    } = await sb.rpc('integracao_get_id_interno', {
        p_tenant_id: tId,
        p_empresa_id: eId,
        p_entidade: 'produto',
        p_id_externo: key
    });
    if (data) {
        ctx.cacheParceiros.set(ck, data);
        return data
    }
    try {
        const reg = await fetchOmieUnitario(ctx.credenciais, ctx.configExtra, 'produtos', {
            codigo_produto: Number(codigoOmie)
        });
        const {
            id
        } = await OMIE_HANDLERS.produtos.upsert(sb, tId, eId, reg, ctx);
        if (id) {
            await sb.rpc('integracao_upsert_id_map', {
                p_tenant_id: tId,
                p_empresa_id: eId,
                p_erp_provedor_id: 'omie',
                p_entidade: 'produto',
                p_id_externo: key,
                p_id_interno: id,
                p_codigo_externo: null
            });
            ctx.cacheParceiros.set(ck, id);
            return id
        }
    } catch (e) {
        console.error(`[sync-entidade] Falha produto ${key}:`, e)
    }
    return null
}
const OMIE_HANDLERS: Record < string, EntityHandler >= {
    grupo_produto: {
        endpoint: '/geral/familias/',
        call: 'PesquisarFamilias',
        listKey: 'famCadastro',
        idField: 'codigo',
        async upsert(sb, tId, eId, reg) {
            const ce = String(reg.codigo ?? '');
            const d = dh(String(reg.nomeFamilia || reg.descricao || `Grupo ${ce}`)).trim();
            const ativo = String(reg.inativo ?? '').toUpperCase() !== 'S';
            const {
                data,
                error
            } = await sb.rpc('integracao_upsert_grupo_produto', {
                p_tenant_id: tId,
                p_empresa_id: eId,
                p_descricao: d,
                p_codigo_erp: ce,
                p_ativo: ativo
            });
            if (error) throw error;
            return {
                id: data,
                inserido: true
            }
        }
    },
    parceiros: {
        endpoint: '/geral/clientes/',
        call: 'ListarClientes',
        listKey: 'clientes_cadastro',
        idField: 'codigo_cliente_omie',
        extraParams: {
            apenas_importado_api: 'N'
        },
        async upsert(sb, tId, eId, reg) {
            const ddd = String(reg.telefone1_ddd ?? ''),
                num = String(reg.telefone1_numero ?? reg.telefone2_numero ?? '');
            const tel = (ddd && num) ? `(${ddd}) ${num}` : (num || '');
            const {
                data,
                error
            } = await sb.rpc('integracao_upsert_parceiro', {
                p_tenant_id: tId,
                p_empresa_id: eId,
                p_cnpj: (reg.cnpj_cpf as string) || '',
                p_razao_social: ((reg.razao_social as string) || (reg.nome_fantasia as string) || 'N/A').substring(0, 200),
                p_nome_fantasia: ((reg.nome_fantasia as string) || '').substring(0, 200),
                p_endereco: (reg.endereco as string) || '',
                p_numero: (reg.endereco_numero as string) || '',
                p_complemento: (reg.complemento as string) || '',
                p_bairro: (reg.bairro as string) || '',
                p_cidade: (reg.cidade as string) || '',
                p_estado: (reg.estado as string) || '',
                p_cep: (reg.cep as string) || '',
                p_telefone: tel,
                p_email: (reg.email as string) || '',
                p_tipo_parceiro: mapTipoParceiro((reg.tags as Array < {
                    tag: string
                } > ) || []),
                p_ativo: reg.inativo !== 'S',
                p_codigo_erp: String(reg.codigo_cliente_omie ?? ''),
                p_rota_id: null,
                p_contato: (reg.contato as string) || null,
                p_inscricao_estadual: (reg.inscricao_estadual as string) || null,
                p_codigo_erp_omie: (reg.codigo_cliente_integracao as string) || null
            });
            if (error) throw error;
            return {
                id: data,
                inserido: true
            }
        }
    },
    produtos: {
        endpoint: '/geral/produtos/',
        call: 'ListarProdutos',
        listKey: 'produto_servico_cadastro',
        idField: 'codigo_produto',
        extraParams: {
            apenas_importado_api: 'N',
            filtrar_apenas_omiepdv: 'N'
        },
        async upsert(sb, tId, eId, reg, ctx) {
            const cp = String(reg.codigo_produto ?? ''),
                un = String(reg.unidade ?? 'UN');
            let completo = true; // v18
            let gId: string | null = null;
            const cf = reg.codigo_familia ? String(reg.codigo_familia) : null;
            if (cf && cf !== '0') {
                gId = ctx.cacheGrupos.get(cf) ?? null;
                if (!gId) {
                    const df = reg.descricao_familia ? dh(String(reg.descricao_familia)).trim() : `Grupo ${cf}`;
                    const {
                        data: g,
                        error: ge
                    } = await sb.rpc('integracao_upsert_grupo_produto', {
                        p_tenant_id: tId,
                        p_empresa_id: eId,
                        p_descricao: df,
                        p_codigo_erp: cf,
                        p_ativo: true
                    });
                    if (!ge && g) {
                        ctx.cacheGrupos.set(cf, g);
                        gId = g
                    } else completo = false
                }
            }
            const pb = Number(reg.peso_bruto ?? 0),
                pl = Number(reg.peso_liq ?? 0);
            const {
                data: rows,
                error
            } = await sb.rpc('integracao_upsert_produto', {
                p_tenant_id: tId,
                p_empresa_id: eId,
                p_sku: String(reg.codigo || cp),
                p_descricao: String(reg.descricao ?? '').substring(0, 500),
                p_referencia: String(reg.codigo || cp),
                p_marca: (reg.marca as string) || null,
                p_preco_custo: Number(reg.valor_unitario) > 0 ? Number(reg.valor_unitario) : null,
                p_peso_variavel: mapPesoVariavel(un),
                p_ativo: reg.inativo !== 'S',
                p_codigo_erp: cp,
                p_tipo_controle: mapTipoControle(reg),
                p_tipo_separacao: mapTipoSeparacao(un),
                p_usa_picking: true,
                p_varios_pickings: false,
                p_parceiro_id: ctx.parceiroPlaceholderId,
                p_grupo_id: gId,
                p_peso_bruto: pb > 0 ? pb : null,
                p_peso_liquido: pl > 0 ? pl : null,
                p_url_imagem: extractImageUrl(reg)
            });
            if (error) throw error;
            const row = extractRpcResult(rows);
            const prodId = row?.produto_id as string | undefined;
            const ins = (row?.inserido as boolean) ?? false;
            if (!prodId) {
                console.error(`[sync-entidade] WARN: integracao_upsert_produto retornou formato inesperado. rows=${JSON.stringify(rows)}`);
                return { id: '', inserido: false };
            }
            const ean = String(reg.ean ?? '').trim();
            if (ean && prodId) {
                try {
                    const { error: embErr } = await sb.rpc('integracao_upsert_embalagem', {
                        p_tenant_id: tId,
                        p_empresa_id: eId,
                        p_produto_id: prodId,
                        p_ean: ean,
                        p_fator: 1,
                        p_embalagem: un || 'UN',
                        p_altura: Number(reg.altura ?? 0) > 0 ? Number(reg.altura) : null,
                        p_largura: Number(reg.largura ?? 0) > 0 ? Number(reg.largura) : null,
                        p_comprimento: Number(reg.profundidade ?? 0) > 0 ? Number(reg.profundidade) : null,
                        p_peso_bruto: pb > 0 ? pb : null,
                        p_peso_liq: pl > 0 ? pl : null,
                        p_ativo: true,
                        p_codigo_erp: ean
                    });
                    if (embErr) completo = false
                } catch (e) {
                    completo = false;
                    console.error(`[sync-entidade] Erro embalagem:`, e)
                }
            }
            return {
                id: prodId,
                inserido: ins,
                completo
            }
        }
    },
    recebimentos: {
        endpoint: '/produtos/recebimentonfe/',
        call: 'ListarRecebimentos',
        listKey: 'recebimentos',
        idField: 'cabec.nIdReceb',
        reqPageField: 'nPagina',
        reqPageSizeField: 'nRegistrosPorPagina',
        resTotalPagesField: 'nTotalPaginas',
        pageSize: 10,
        maxPaginas: 2,
        extraParams: {
            cEtapa: '60'
        },
        async upsert(sb, tId, eId, reg, ctx) {
            const cabec = (reg.cabec as Record < string, unknown > ) ?? reg;
            const nIdReceb = cabec.nIdReceb as number;
            const modelo = String(cabec.cModeloNFe ?? '');
            if (!['55', '65', ''].includes(modelo)) return {
                id: '',
                inserido: false
            };
            if (String(cabec.cEtapa ?? '') === '70') return {
                id: '',
                inserido: false
            };
            // v14: detalhe (itens + CFOP) consultado ANTES de criar a nota
            const ignorar = cfopsEntradaIgnorados(ctx);
            let completo = true; // v18
            let det: Record < string, unknown > | null = null;
            try {
                det = await fetchOmieDetalhe(ctx.credenciais, ctx.configExtra, '/produtos/recebimentonfe/', 'ConsultarRecebimento', {
                    nIdReceb,
                    cChaveNfe: ''
                })
            } catch (e) {
                // com regra de exclusao ativa, sem o detalhe nao da para decidir: tenta no proximo ciclo
                if (ignorar.size > 0) throw e;
                completo = false;
                console.error(`[recebimentos] Erro detalhe ${nIdReceb}:`, e)
            }
            const itensTodos = ((det?.itensRecebimento as Array < Record < string, unknown >> ) ?? []);
            const cfopItem = (it: Record < string, unknown > ) => String(((it.itensAjustes as Record < string, unknown > ) ?? {}).cCFOPEntrada ?? '').trim();
            const itensR = itensTodos.filter(it => !ignorar.has(normCfop(cfopItem(it))));
            const itensIgnorados = itensTodos.length - itensR.length;
            if (itensTodos.length > 0 && itensR.length === 0) {
                console.log(`[recebimentos] IGNORADO receb=${nIdReceb} nota=${cabec.cNumeroNFe} todos os itens com CFOP de exclusao`);
                return { id: '', inserido: false, ignorado: true }
            }
            const fornId = String(cabec.nIdFornecedor ?? '0');
            let parceiroId = await ensureParceiro(sb, tId, eId, fornId, ctx);
            if (!parceiroId) parceiroId = ctx.parceiroPlaceholderId;
            if (!parceiroId) return {
                id: '',
                inserido: false
            };
            // v13: tipo de entrada pelo CFOP dos itens importados
            const cfopsEntrada = itensR.map(cfopItem).filter(c => c.length > 0);
            const tipoEnt = await resolverTipoCfop(sb, tId, eId, 'ENTRADA', cfopsEntrada);
            const tipoEntradaId = tipoEnt.tipoId ?? await tipoLegado(sb, 'tipo_entrada', tId, eId);
            const {
                data: docId,
                error: dErr
            } = await sb.rpc('integracao_upsert_documento_entrada', {
                p_tenant_id: tId,
                p_empresa_id: eId,
                p_parceiro_id: parceiroId,
                p_tipo_entrada_id: tipoEntradaId,
                p_numero_nota: String(cabec.cNumeroNFe ?? ''),
                p_data_emissao: parseOmieDate(cabec.dEmissaoNFe as string),
                p_data_entrada: parseOmieDate((reg.infoAdicionais as Record < string, unknown > )?.dRegistro as string ?? cabec.dEmissaoNFe as string),
                p_valor_total_prod: Number(cabec.nValorNFe ?? 0),
                p_valor_total_nota: Number(cabec.nValorNFe ?? 0),
                p_qtd_volume: 0,
                p_status: 0 as any,
                p_codigo_erp: String(nIdReceb),
                p_chave_nfe: (cabec.cChaveNFe as string) || null
            });
            if (dErr) throw dErr;
            if (!docId) return {
                id: '',
                inserido: false
            };
            // nota excluida no WMS (status 99): nao mexer
            const { data: docRow } = await sb.from('documento_entrada').select('status').eq('id', docId).maybeSingle();
            if (docRow?.status === 99) return { id: docId, inserido: false };
            try {
                if (!det) return { id: docId, inserido: true, completo: false };
                const totais = (det.totais as Record < string, unknown > ) ?? {};
                if (Number(totais.vTotalProdutos ?? 0) > 0 || Number(totais.vTotalNFe ?? 0) > 0) {
                    await sb.from('documento_entrada').update({
                        valor_total_produtos: Number(totais.vTotalProdutos ?? cabec.nValorNFe ?? 0),
                        valor_total_nota: Number(totais.vTotalNFe ?? cabec.nValorNFe ?? 0)
                    }).eq('id', docId)
                }
                if (tipoEnt.tipoId && tipoEnt.origem === 'cfop') {
                    const { error: tErr } = await sb.from('documento_entrada')
                        .update({ tipo_entrada_id: tipoEnt.tipoId })
                        .eq('id', docId).eq('tenant_id', tId).eq('status', 0)
                        .or(`tipo_entrada_id.is.null,tipo_entrada_id.neq.${tipoEnt.tipoId}`);
                    if (tErr) { completo = false; console.error(`[recebimentos] Erro tipo_entrada ${nIdReceb}:`, tErr) }
                } else if (cfopsEntrada.length > 0 && tipoEnt.origem !== 'cfop') {
                    console.warn(`[recebimentos] CFOP sem mapeamento receb=${nIdReceb} cfops=${cfopsEntrada.join(',')} origem=${tipoEnt.origem}`)
                }
                const resolverProd = async (it: Record < string, unknown > ): Promise < string | null > => {
                    const ic = (it.itensCabec as Record < string, unknown > ) ?? it;
                    const nIdProd = ic.nIdProduto as number ?? 0;
                    const codProd = String(ic.cCodigoProduto ?? '').trim();
                    let prodId: string | null = null;
                    if (nIdProd > 0) prodId = await ensureProduto(sb, tId, eId, nIdProd, ctx);
                    if (!prodId && codProd) {
                        const {
                            data: pByCode
                        } = await sb.from('produto').select('id').eq('tenant_id', tId).eq('empresa_id', eId).eq('sku', codProd).maybeSingle();
                        prodId = pByCode?.id ?? null
                    }
                    return prodId
                };
                const prodMantidos = new Set < string > ();
                const qtdRecebida = usarQtdRecebida(ctx);
                for (const item of itensR) {
                    const ic = (item.itensCabec as Record < string, unknown > ) ?? item;
                    const ia = (item.itensAjustes as Record < string, unknown > ) ?? {};
                    const prodId = await resolverProd(item);
                    if (!prodId) { completo = false; continue }
                    prodMantidos.add(prodId);
                    const qtdNFe = Number(ic.nQtdeNFe ?? ic.quantidade ?? 0);
                    const valorTotal = Number(ic.vTotalItem ?? ic.valor_total ?? 0);
                    let qtdFinal = qtdNFe;
                    let valorUnitFinal = Number(ic.nPrecoUnit ?? ic.valor_unidade ?? 0);
                    // v15: quantidade recebida (unidade de estoque do Omie) em vez da quantidade do XML
                    if (qtdRecebida) {
                        const qtdRec = Number(ia.nQtdeRecebida ?? 0);
                        if (qtdRec > 0) {
                            qtdFinal = qtdRec;
                            valorUnitFinal = valorTotal > 0 ? Math.round((valorTotal / qtdRec) * 10000) / 10000 : 0;
                            if (qtdRec !== qtdNFe) console.log(`[recebimentos] Qtd recebida receb=${nIdReceb} produto=${prodId} ${ic.cUnidadeNfe ?? '?'} ${qtdNFe} -> ${ia.cUnidade ?? '?'} ${qtdRec}`)
                        } else {
                            console.warn(`[recebimentos] WARN nQtdeRecebida ausente receb=${nIdReceb} produto=${prodId}; usando nQtdeNFe=${qtdNFe}`)
                        }
                    }
                    const { error: itErr } = await sb.rpc('integracao_upsert_documento_entrada_item', {
                        p_tenant_id: tId,
                        p_documento_entrada_id: docId,
                        p_produto_id: prodId,
                        p_quantidade: qtdFinal,
                        p_valor_unidade: valorUnitFinal,
                        p_valor_total: valorTotal
                    });
                    if (itErr) { completo = false; console.error(`[recebimentos] Erro item receb=${nIdReceb} produto=${prodId}:`, itErr) }
                }
                // v14: nota mista ja importada antes da regra -> remove itens com CFOP excluido
                //      (somente nota nao iniciada: status 0 e sem movimento de entrada)
                if (itensIgnorados > 0 && docRow?.status === 0) {
                    const { count: emMov } = await sb.from('movimento_entrada_documento').select('id', { count: 'exact', head: true }).eq('documento_entrada_id', docId);
                    if (!emMov) {
                        for (const item of itensTodos.filter(it => ignorar.has(normCfop(cfopItem(it))))) {
                            const prodId = await resolverProd(item);
                            if (!prodId || prodMantidos.has(prodId)) continue;
                            const { error: delErr } = await sb.from('documento_entrada_item').delete()
                                .eq('documento_entrada_id', docId).eq('tenant_id', tId).eq('produto_id', prodId);
                            if (delErr) { completo = false; console.error(`[recebimentos] Erro removendo item CFOP excluido ${nIdReceb}:`, delErr) }
                            else console.log(`[recebimentos] Item CFOP excluido removido receb=${nIdReceb} produto=${prodId}`)
                        }
                    }
                }
            } catch (e) {
                completo = false;
                console.error(`[recebimentos] Erro itens ${nIdReceb}:`, e)
            }
            return {
                id: docId,
                inserido: true,
                completo
            }
        }
    },
    pedidos_saida: {
        endpoint: '/produtos/pedido/',
        call: 'ListarPedidos',
        listKey: 'pedido_venda_produto',
        idField: 'cabecalho.codigo_pedido',
        extraParams: {
            apenas_importado_api: 'N',
            etapa: '60'
        },
        async upsert(sb, tId, eId, reg, ctx) {
            const cab = (reg.cabecalho as Record < string, unknown > ) ?? reg;
            const info = (reg.infoCadastro as Record < string, unknown > ) ?? {};
            const totalPed = (reg.total_pedido as Record < string, unknown > ) ?? {};
            const obs = (reg.observacoes as Record < string, unknown > ) ?? {};
            const frete = (reg.frete as Record < string, unknown > ) ?? {};
            const infoAd = (reg.informacoes_adicionais as Record < string, unknown > ) ?? {};
            const cancelado = String(info.cancelado ?? 'N').toUpperCase() === 'S';
            const wmsStatus = cancelado ? 9 : 0;
            let completo = true; // v18
            const codCliente = String(cab.codigo_cliente ?? '');
            const parceiroId = await ensureParceiro(sb, tId, eId, codCliente, ctx);
            if (!parceiroId) return {
                id: '',
                inserido: false
            };
            const itens = (reg.det as Array < Record < string, unknown >> ) ?? [];
            // v13: tipo de saida pelo CFOP dos itens do pedido
            const cfopsSaida = itens
                .map(it => String(((it.produto as Record < string, unknown > ) ?? it).cfop ?? '').trim())
                .filter(c => c.length > 0);
            const tipoSai = await resolverTipoCfop(sb, tId, eId, 'SAIDA', cfopsSaida);
            const tipoSaidaId = tipoSai.tipoId ?? await tipoLegado(sb, 'tipo_saida', tId, eId);
            if (tipoSai.origem === 'padrao' && cfopsSaida.length > 0) {
                console.warn(`[pedidos_saida] CFOP sem mapeamento pedido=${cab.codigo_pedido} cfops=${cfopsSaida.join(',')} -> tipo padrao`)
            }
            const codTransp = Number(frete.codigo_transportadora ?? 0);
            let transportador: string | null = null;
            if (codTransp > 0) {
                const {
                    data: tp
                } = await sb.from('parceiro').select('razaosocial').eq('tenant_id', tId).eq('codigo_erp', String(codTransp)).maybeSingle();
                transportador = tp?.razaosocial ?? null
            }
            const ce = String(cab.codigo_pedido ?? '');
            const {
                data: dId,
                error
            } = await sb.rpc('integracao_upsert_documento_saida', {
                p_tenant_id: tId,
                p_empresa_id: eId,
                p_parceiro_id: parceiroId,
                p_tipo_pedido_id: tipoSaidaId,
                p_rota_id: null,
                p_numero_pedido: Number(cab.numero_pedido || ce),
                p_data_emissao: parseOmieDate((info.dInc as string) || (cab.data_previsao as string)),
                p_valor_pedido: Number(totalPed.valor_total_pedido ?? totalPed.valor_mercadorias ?? 0),
                p_observacao: (obs.obs_venda as string) || (infoAd.dados_adicionais_nf as string) || null,
                p_transportador: transportador,
                p_status: wmsStatus,
                p_codigo_erp: ce
            });
            if (error) throw error;
            // v13: origem correta + tipo pelo CFOP em pedidos ainda sem onda (status 0)
            if (dId) {
                await sb.from('documento_saida').update({ sistema_origem: 'omie' })
                    .eq('id', dId).eq('tenant_id', tId).eq('sistema_origem', 'manual');
                if (tipoSai.tipoId && tipoSai.origem === 'cfop') {
                    const { error: tErr } = await sb.from('documento_saida').update({ tipo_pedido_id: tipoSai.tipoId })
                        .eq('id', dId).eq('tenant_id', tId).eq('status', 0).or(`tipo_pedido_id.is.null,tipo_pedido_id.neq.${tipoSai.tipoId}`);
                    if (tErr) { completo = false; console.error(`[pedidos_saida] Erro tipo_saida pedido=${ce}:`, tErr) }
                }
            }
            const converter = deveConverterEmbalagem(ctx);
            for (const item of itens) {
                const prod = (item.produto as Record < string, unknown > ) ?? item;
                const codProd = String(prod.codigo_produto ?? '');
                const produtoId = await ensureProduto(sb, tId, eId, codProd, ctx);
                if (!produtoId) { completo = false; continue }
                const unidade = String(prod.unidade ?? '').trim().toUpperCase();
                const qtdOriginal = Number(prod.quantidade ?? 0);
                const valorTotal = Number(prod.valor_total ?? 0);
                let qtdFinal = qtdOriginal;
                let valorUnitFinal = Number(prod.valor_unitario ?? 0);
                // Conversao embalagem fechada -> unidade base (somente se o tenant usa conversao)
                if (converter && UNIDADES_EMBALAGEM_FECHADA.has(unidade) && qtdOriginal > 0) {
                    const fator = await getFatorCaixa(sb, tId, produtoId, ctx);
                    if (fator && fator > 1) {
                        qtdFinal = qtdOriginal * fator;
                        valorUnitFinal = valorTotal > 0 ? valorTotal / qtdFinal : 0;
                        console.log(`[sync-entidade] Conversao ${unidade}->UN pedido=${ce} produto=${produtoId} fator=${fator} qtd=${qtdOriginal}->${qtdFinal}`)
                    }
                }
                const {
                    data: itemId,
                    error: itErr
                } = await sb.rpc('integracao_upsert_documento_saida_item', {
                    p_tenant_id: tId,
                    p_documento_saida_id: dId,
                    p_produto_id: produtoId,
                    p_quantidade: qtdFinal,
                    p_valor_unit: valorUnitFinal,
                    p_valor_total: valorTotal
                });
                if (itErr) {
                    completo = false;
                    console.error(`[sync-entidade] Erro item pedido=${ce} produto=${produtoId}:`, itErr);
                    continue
                }
                // v11: rastreabilidade da unidade/quantidade original do ERP
                if (itemId) {
                    const { error: upErr } = await sb.from('documento_saida_item')
                        .update({ unidade_erp: unidade || null, quantidade_erp: qtdOriginal })
                        .eq('id', itemId)
                        .eq('tenant_id', tId)
                        .is('unidade_erp', null);
                    if (upErr) { completo = false; console.error(`[sync-entidade] Erro unidade_erp item=${itemId}:`, upErr) }
                }
            }
            return {
                id: dId,
                inserido: true,
                completo
            }
        }
    }
}

function jsonRes(body: unknown, status = 200): Response {
    return new Response(JSON.stringify(body, null, 2), {
        status,
        headers: {
            ...CORS,
            'Content-Type': 'application/json'
        }
    })
}
Deno.serve(async (req: Request) => {
    if (req.method === 'OPTIONS') return new Response(null, {
        status: 204,
        headers: CORS
    });
    const t0 = Date.now();
    const sb = createClient(SUPABASE_URL, SUPABASE_SERVICE_KEY, {
        auth: {
            persistSession: false
        }
    });
    let entidade = '',
        modulo = 'cadastros',
        tenantId: string | null = null,
        empresaId: string | null = null,
        filtro: Record < string, unknown > | null = null;
    if (req.method === 'POST') {
        try {
            const b = await req.json();
            entidade = b.entidade ?? '';
            modulo = b.modulo ?? 'cadastros';
            tenantId = b.tenant_id ?? null;
            empresaId = b.empresa_id ?? null;
            filtro = b.filtro ?? null
        } catch (_) {}
    };
    if (!entidade) return jsonRes({
        error: 'Parametro entidade obrigatorio'
    }, 400);
    if (!tenantId || !empresaId) return jsonRes({
        error: 'tenant_id e empresa_id obrigatorios'
    }, 400);
    if (filtro && Object.keys(filtro).length > 0) {
        try {
            const {
                data: credRows,
                error: credErr
            } = await sb.rpc('integracao_get_credenciais', {
                p_tenant_id: tenantId,
                p_empresa_id: empresaId
            });
            if (credErr || !credRows?.length) return jsonRes({
                sucesso: false,
                erro: 'Nenhuma conexao ERP ativa'
            }, 404);
            const conn = credRows[0];
            const erpProvId = conn.erp_provedor_id as string;
            const credenciais = conn.credenciais as Record < string,
                unknown > ;
            const configExtra = (conn.config_extra as Record < string, unknown > ) || {};
            if (erpProvId !== 'omie') return jsonRes({
                sucesso: false,
                erro: `Import unitario nao implementado para ${erpProvId}`
            }, 400);
            const registro = await fetchOmieUnitario(credenciais, configExtra, entidade, filtro);
            const handler = OMIE_HANDLERS[entidade];
            if (!handler) return jsonRes({
                sucesso: false,
                erro: `Handler ${entidade} nao encontrado`
            }, 400);
            const ctx: SyncContext = {
                cacheGrupos: new Map(),
                cacheParceiros: new Map(),
                cacheFatorCaixa: new Map(),
                parceiroPlaceholderId: null,
                credenciais,
                configExtra
            };
            if (entidade === 'produtos') {
                const {
                    data: pR
                } = await sb.from('parceiro').select('id').eq('tenant_id', tenantId).eq('empresa_id', empresaId).eq('codigo_erp', 'OMIE_DEFAULT').limit(1);
                ctx.parceiroPlaceholderId = pR?. [0]?.id ?? null;
                const {
                    data: gs
                } = await sb.from('grupo_produto').select('id,codigo_erp').eq('tenant_id', tenantId).eq('empresa_id', empresaId);
                for (const g of gs ?? [])
                    if (g.codigo_erp) ctx.cacheGrupos.set(String(g.codigo_erp), g.id)
            };
            const {
                id,
                inserido
            } = await handler.upsert(sb, tenantId, empresaId, registro, ctx);
            if (!id) return jsonRes({
                sucesso: false,
                erro: 'Nao foi possivel processar'
            }, 422);
            const extId = String(handler.idField.includes('.') ? (registro[handler.idField.split('.')[0]] as Record < string, unknown > )?. [handler.idField.split('.')[1]] : registro[handler.idField] ?? '');
            if (extId) {
                await sb.rpc('integracao_upsert_id_map', {
                    p_tenant_id: tenantId,
                    p_empresa_id: empresaId,
                    p_erp_provedor_id: erpProvId,
                    p_entidade: entidade === 'parceiros' ? 'parceiro' : entidade === 'produtos' ? 'produto' : entidade,
                    p_id_externo: extId,
                    p_id_interno: id,
                    p_codigo_externo: null
                })
            };
            await sb.rpc('integracao_log_sync', {
                p_tenant_id: tenantId,
                p_empresa_id: empresaId,
                p_erp_provedor_id: erpProvId,
                p_modulo: modulo,
                p_entidade: entidade,
                p_operacao: 'manual',
                p_status: 'sucesso',
                p_buscados: 1,
                p_inseridos: inserido ? 1 : 0,
                p_atualizados: inserido ? 0 : 1,
                p_duracao_ms: Date.now() - t0,
                p_disparado_por: 'manual'
            });
            return jsonRes({
                sucesso: true,
                modo: 'unitario',
                id_interno: id,
                id_externo: extId,
                inserido,
                entidade,
                duration_ms: Date.now() - t0
            })
        } catch (e) {
            const msg = e instanceof Error ? e.message : String(e);
            try {
                await sb.rpc('integracao_log_sync', {
                    p_tenant_id: tenantId,
                    p_empresa_id: empresaId,
                    p_erp_provedor_id: 'omie',
                    p_modulo: modulo,
                    p_entidade: entidade,
                    p_operacao: 'manual',
                    p_status: 'erro',
                    p_mensagem_erro: msg,
                    p_duracao_ms: Date.now() - t0,
                    p_disparado_por: 'manual'
                })
            } catch (_) {};
            return jsonRes({
                sucesso: false,
                erro: msg,
                modo: 'unitario'
            }, 422)
        }
    };
    const {
        data: configs,
        error: cfgErr
    } = await sb.rpc('integracao_get_sync_configs', {
        p_modulo: modulo,
        p_entidade: entidade,
        p_tenant_id: tenantId,
        p_empresa_id: empresaId
    });
    if (cfgErr || !configs?.length) return jsonRes({
        error: cfgErr?.message ?? `Nenhuma config ativa para ${modulo}/${entidade}`
    }, 404);
    const results = [];
    for (const cfg of (configs as SyncConfig[])) {
        const {
            tenant_id: tId,
            empresa_id: eId,
            erp_provedor_id,
            credenciais,
            config_extra,
            cursor_state
        } = cfg;
        // v17: trava (uma execucao por vez). Falha ao consultar a trava = segue como na v16.
        let trava: { permitido: boolean; trava: boolean; execucao_id?: string; ttl_s?: number; opcoes?: Record < string, unknown >; motivo?: string } = {
            permitido: true,
            trava: false
        };
        try {
            const { data: tv, error: tvErr } = await sb.rpc('integracao_sync_iniciar', {
                p_tenant_id: tId,
                p_empresa_id: eId,
                p_entidade: entidade
            });
            if (tvErr) console.error('[sync-entidade] trava indisponivel, seguindo sem trava:', tvErr.message)
            else if (tv) trava = tv
        } catch (e) {
            console.error('[sync-entidade] trava indisponivel, seguindo sem trava:', e)
        };
        if (!trava.permitido) {
            console.log(`[sync-entidade] ${entidade} tenant=${tId} ignorado: ${trava.motivo ?? 'EM_EXECUCAO'}`);
            results.push({
                tenant_id: tId,
                empresa_id: eId,
                erp_provedor_id,
                status: 'ignorado',
                motivo: trava.motivo ?? 'EM_EXECUCAO'
            });
            continue
        };
        const opcTrava = (trava.trava ? (trava.opcoes || {}) : {}) as Record < string, unknown >;
        const orcamentoMs = trava.trava ? (Number(opcTrava.orcamento_ms) > 0 ? Number(opcTrava.orcamento_ms) : 100000) : Infinity;
        const maxPaginasOpc = trava.trava && Number(opcTrava.max_paginas) > 0 ? Number(opcTrava.max_paginas) : 0;
        const maxTentOmie = trava.trava ? 3 : Infinity;
        // v18: marca de conteúdo. Sem opção, sem configuração ou RPC indisponível = caminho de hoje.
        const opcCfg = (trava.opcoes || {}) as Record < string, unknown > ;
        const hashModo = opcCfg.hash_modo === 'sombra' || opcCfg.hash_modo === 'ativo' ? String(opcCfg.hash_modo) : 'atual';
        const revalidarMin = Number(opcCfg.revalidar_min) > 0 ? Number(opcCfg.revalidar_min) : 60;
        const entMapa = ENTIDADE_ID_MAP[entidade];
        let hashSal = '';
        const hashStats = {
            iguais: 0,
            pulados: 0,
            alterados_ou_vencidos: 0,
            sem_marca: 0,
            gravados: 0,
            divergentes: 0,
            divergentes_ids: [] as string[],
            falhas: 0
        };
        try {
        const pi = Math.max((cursor_state?.pagina as number) || 1, 1);
        let fetched = 0,
            inseridos = 0,
            atualizados = 0,
            errors = 0,
            ignorados = 0,
            errMsg: string | null = null,
            totalPag = 1,
            paginaFinal = pi,
            concluido = false;
        try {
            if (erp_provedor_id !== 'omie') throw new Error(`Adapter ${erp_provedor_id} nao implementado`);
            const handler = OMIE_HANDLERS[entidade];
            if (!handler) throw new Error(`Handler ${entidade} nao encontrado`);
            const ctx: SyncContext = {
                cacheGrupos: new Map(),
                cacheParceiros: new Map(),
                cacheFatorCaixa: new Map(),
                parceiroPlaceholderId: null,
                credenciais,
                configExtra: config_extra || {}
            };
            if (['produtos', 'recebimentos', 'pedidos_saida'].includes(entidade)) {
                const {
                    data: pR
                } = await sb.from('parceiro').select('id').eq('tenant_id', tId).eq('empresa_id', eId).eq('codigo_erp', 'OMIE_DEFAULT').limit(1);
                ctx.parceiroPlaceholderId = pR?. [0]?.id ?? null;
                const {
                    data: gs
                } = await sb.from('grupo_produto').select('id,codigo_erp').eq('tenant_id', tId).eq('empresa_id', eId);
                for (const g of gs ?? [])
                    if (g.codigo_erp) ctx.cacheGrupos.set(String(g.codigo_erp), g.id)
            };
            if (hashModo !== 'atual') hashSal = await sha256Hex(HASH_VERSAO + '|' + entidade + '|' + canonico(config_extra || {}));
            let pag = pi;
            const pagLim = pi + (maxPaginasOpc || handler.maxPaginas || MAX_PAGINAS_POR_LOTE) - 1;
            do {
                const r = await fetchOmiePagina(credenciais, config_extra || {}, handler, {
                    pagina: pag
                }, 1, maxTentOmie);
                totalPag = r.totalPaginas;
                fetched += r.registros.length;
                // v18: marcas da página (uma busca por página)
                let marcas: Map < string, { id_interno: string; hash: string | null; em: number } > | null = null;
                const hashDoReg = new Map < Record < string, unknown > , { extId: string; hash: string } > ();
                let retratoAntes: Map < string, string > | null = null;
                const limiteFresco = Date.now() - revalidarMin * 60000;
                const ehIgual = (reg: Record < string, unknown > ): boolean => {
                    const h = hashDoReg.get(reg);
                    if (!marcas || !h) return false;
                    const m = marcas.get(h.extId);
                    return !!m && m.hash === h.hash && m.em >= limiteFresco
                };
                const paraGravar: Array < { id_externo: string; id_interno: string; hash: string } > = [];
                if (hashModo !== 'atual' && entMapa && r.registros.length > 0) {
                    try {
                        for (const reg of r.registros) {
                            const ex = extIdDe(handler, reg);
                            if (ex) hashDoReg.set(reg, { extId: ex, hash: await sha256Hex(hashSal + '|' + canonico(reg)) })
                        };
                        const { data: mh, error: mhErr } = await sb.rpc('integracao_sync_hash_buscar', {
                            p_tenant_id: tId,
                            p_empresa_id: eId,
                            p_erp_provedor_id: erp_provedor_id,
                            p_entidade: entMapa,
                            p_ids_externos: [...new Set([...hashDoReg.values()].map(x => x.extId))]
                        });
                        if (mhErr) throw mhErr;
                        marcas = new Map();
                        for (const m of (mh ?? []) as Array < { id_externo: string; id_interno: string; hash_conteudo: string | null; hash_em: string | null } > )
                            marcas.set(m.id_externo, { id_interno: m.id_interno, hash: m.hash_conteudo, em: m.hash_em ? Date.parse(m.hash_em) : 0 });
                        if (hashModo === 'sombra') {
                            const seriaPular = [...new Set(r.registros.filter(ehIgual).map(reg => marcas!.get(hashDoReg.get(reg)!.extId)!.id_interno))];
                            if (seriaPular.length > 0) {
                                const { data: ra, error: raErr } = await sb.rpc('integracao_sync_digest', {
                                    p_tenant_id: tId,
                                    p_entidade: entMapa,
                                    p_ids: seriaPular
                                });
                                if (raErr) throw raErr;
                                retratoAntes = new Map();
                                for (const id of seriaPular) retratoAntes.set(id, '');
                                for (const x of (ra ?? []) as Array < { ref_id: string; marca: string } > ) retratoAntes.set(x.ref_id, x.marca)
                            }
                        }
                    } catch (e) {
                        hashStats.falhas++;
                        console.error('[sync-entidade] marca indisponivel nesta pagina, seguindo pelo caminho de hoje:', e);
                        marcas = null;
                        retratoAntes = null
                    }
                };
                for (const reg of r.registros) {
                    // v18: pular o que não mudou (modo ativo)
                    if (marcas) {
                        const h = hashDoReg.get(reg);
                        if (!h || !marcas.has(h.extId) || !marcas.get(h.extId)!.hash) hashStats.sem_marca++;
                        else if (ehIgual(reg)) hashStats.iguais++;
                        else hashStats.alterados_ou_vencidos++;
                        if (hashModo === 'ativo' && ehIgual(reg)) {
                            hashStats.pulados++;
                            continue
                        }
                    };
                    try {
                        const {
                            id,
                            inserido
                            ,
                            ignorado,
                            completo
                        } = await handler.upsert(sb, tId, eId, reg, ctx);
                        if (ignorado) {
                            ignorados++;
                            continue
                        };
                        if (!id) {
                            errors++;
                            continue
                        };
                        const extId = String(handler.idField.includes('.') ? (reg[handler.idField.split('.')[0]] as Record < string, unknown > )?. [handler.idField.split('.')[1]] : reg[handler.idField] ?? '');
                        if (inserido && extId) {
                            await sb.rpc('integracao_upsert_id_map', {
                                p_tenant_id: tId,
                                p_empresa_id: eId,
                                p_erp_provedor_id: erp_provedor_id,
                                p_entidade: entidade === 'parceiros' ? 'parceiro' : entidade === 'produtos' ? 'produto' : entidade === 'recebimentos' ? 'documento_entrada' : entidade === 'pedidos_saida' ? 'documento_saida' : entidade,
                                p_id_externo: extId,
                                p_id_interno: id,
                                p_codigo_externo: null
                            });
                            inseridos++
                        } else {
                            atualizados++
                        };
                        // v18: marca só de registro concluído sem falha
                        const hReg = marcas ? hashDoReg.get(reg) : undefined;
                        if (hReg && completo !== false) paraGravar.push({ id_externo: hReg.extId, id_interno: id, hash: hReg.hash })
                    } catch (e) {
                        errors++;
                        console.error('[sync-entidade] Erro:', e)
                    }
                };
                // v18: grava as marcas da página e mede a divergência do modo sombra
                if (marcas && paraGravar.length > 0) {
                    const { data: ng, error: gErr } = await sb.rpc('integracao_sync_hash_gravar', {
                        p_tenant_id: tId,
                        p_empresa_id: eId,
                        p_erp_provedor_id: erp_provedor_id,
                        p_entidade: entMapa,
                        p_itens: paraGravar,
                        p_revalidar_min: revalidarMin
                    });
                    if (gErr) {
                        hashStats.falhas++;
                        console.error('[sync-entidade] falha ao gravar marcas:', gErr.message)
                    } else hashStats.gravados += Number(ng) || 0
                };
                if (retratoAntes && retratoAntes.size > 0) {
                    const { data: rd, error: rdErr } = await sb.rpc('integracao_sync_digest', {
                        p_tenant_id: tId,
                        p_entidade: entMapa,
                        p_ids: [...retratoAntes.keys()]
                    });
                    if (rdErr) {
                        hashStats.falhas++;
                        console.error('[sync-entidade] falha ao medir divergencia:', rdErr.message)
                    } else {
                        const depois = new Map < string, string > ();
                        for (const x of (rd ?? []) as Array < { ref_id: string; marca: string } > ) depois.set(x.ref_id, x.marca);
                        for (const [id, antes] of retratoAntes) {
                            if ((depois.get(id) ?? '') !== antes) {
                                hashStats.divergentes++;
                                if (hashStats.divergentes_ids.length < 20) hashStats.divergentes_ids.push(id)
                            }
                        }
                    }
                };
                paginaFinal = pag;
                concluido = pag >= totalPag;
                await sb.rpc('integracao_save_cursor', {
                    p_tenant_id: tId,
                    p_empresa_id: eId,
                    p_entidade: entidade,
                    p_cursor: concluido ? {} : {
                        pagina: pag + 1
                    },
                    p_concluido: concluido
                });
                if (concluido || pag >= pagLim) break;
                // v17: orcamento de tempo e renovacao da vez (so com trava ligada)
                if (trava.trava) {
                    if (Date.now() - t0 > orcamentoMs) {
                        console.log(`[sync-entidade] ${entidade} tenant=${tId} orcamento de ${orcamentoMs} ms atingido na pag ${pag}; continua no proximo ciclo`);
                        break
                    }
                    if (trava.execucao_id) await sb.rpc('integracao_sync_renovar', {
                        p_execucao_id: trava.execucao_id,
                        p_ttl_s: trava.ttl_s ?? 300
                    })
                };
                await new Promise(r => setTimeout(r, 250));
                pag++
            } while (true)
        } catch (e) {
            errMsg = e instanceof Error ? e.message : String(e);
            console.error('[sync-entidade] Erro:', e)
        };
        const st = errMsg ? 'erro' : concluido ? 'sucesso' : 'parcial';
        const dur = Date.now() - t0;
        await sb.rpc('integracao_log_sync', {
            p_tenant_id: tId,
            p_empresa_id: eId,
            p_erp_provedor_id: erp_provedor_id,
            p_modulo: modulo,
            p_entidade: entidade,
            p_operacao: 'full_sync',
            p_status: st,
            p_buscados: fetched,
            p_inseridos: inseridos,
            p_atualizados: atualizados,
            p_erros: errors,
            p_mensagem_erro: errMsg ?? (concluido ? null : `parcial: pag ${paginaFinal}/${totalPag}`),
            p_duracao_ms: dur,
            p_payload_amostra: (ignorados > 0 || hashModo !== 'atual') ? {
                ...(ignorados > 0 ? { ignorados_cfop: ignorados } : {}),
                ...(hashModo !== 'atual' ? { hash: { modo: hashModo, revalidar_min: revalidarMin, ...hashStats } } : {})
            } : null,
            p_disparado_por: 'cron'
        });
        results.push({
            tenant_id: tId,
            empresa_id: eId,
            erp_provedor_id,
            status: st,
            pagina_final: paginaFinal,
            total_paginas: totalPag,
            concluido,
            fetched,
            inseridos,
            atualizados,
            errors,
            ignorados,
            duration_ms: dur,
            error: errMsg,
            hash: hashModo !== 'atual' ? { modo: hashModo, ...hashStats } : undefined
        })
        } finally {
            // v17: devolve a vez mesmo com erro
            if (trava.execucao_id) {
                try {
                    await sb.rpc('integracao_sync_finalizar', {
                        p_execucao_id: trava.execucao_id
                    })
                } catch (e) {
                    console.error('[sync-entidade] falha ao devolver a trava (expira sozinha):', e)
                }
            }
        }
    };
    return jsonRes({
        results
    })
})
