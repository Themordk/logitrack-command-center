import json,re,glob,os,sys
sys.path.insert(0,'/home/claude/release')
from parse import arquivos
R='/home/claude/logitrack-command-center/supabase/deploy/'
OUT=R+'release_estoque_operacao/'
os.makedirs(OUT+'ensaio',exist_ok=True)
foto=json.load(open('/home/claude/release/foto_prod.json'))
S=json.load(open('/home/claude/release/semcoment.json')); Q=S['Q']
fp=json.load(open('/home/claude/release/func_pacote.json'))
# nomes de funções da release: as do fp + as do resumo final (já em fp)
nomes=set(fp)
# ---- ordem das migrations
arqs=[(p,f) for p,f in arquivos(extra=False)]
# extras agora estão no repositório
arqs=[(p,f) for p in ['inventario_onda1','inventario_onda2','inventario_geral_enderecos','inventario_erp','recebimento_coletor_rpc','armazenagem_hu_coletor','montagem_pallet_hu','liberar_armz_coletor','armz_leituras_rpc','abastecimento_hu','quantidade_inteira','release_estoque_operacao'] for f in glob.glob(R+p+'/migrations/*.sql')]
arqs.sort(key=lambda x:os.path.basename(x[1]))
ordem=[(i+1,os.path.basename(f)[:14],p,os.path.basename(f)[15:-4],os.path.relpath(f,R)) for i,(p,f) in enumerate(arqs)]
json.dump(ordem,open('/home/claude/release/ordem.json','w'),indent=0)
versoes=[o[1] for o in ordem]
# ---- 00 foto
sigs=[f['sig'] for f in foto]
def lit(s): return "'"+s.replace("'","''")+"'"
foto_sql=f"""-- Release estoque-operacao · Fase 0 · foto da PRODUÇÃO antes do deploy
-- Guarda o corpo e quem executa cada uma das {len(sigs)} funções de produção que a release substitui, remenda, troca de
-- permissão ou remove, e a estrutura das tabelas, no schema fechado deploy_estoque_operacao (usado pelo 99_reversao.sql).
-- Depois confere se a produção ainda é a mesma de 13/12/2026 (hashes calculados nesse dia). Algum ok = false: PARAR.

CREATE SCHEMA IF NOT EXISTS deploy_estoque_operacao;
REVOKE ALL ON SCHEMA deploy_estoque_operacao FROM PUBLIC, anon, authenticated;
CREATE TABLE IF NOT EXISTS deploy_estoque_operacao.funcao (
  assinatura text PRIMARY KEY, definicao text NOT NULL, executam text[] NOT NULL, hash text NOT NULL,
  foto_em timestamptz NOT NULL DEFAULT now());
CREATE TABLE IF NOT EXISTS deploy_estoque_operacao.estrutura (
  chave text PRIMARY KEY, valor jsonb NOT NULL, foto_em timestamptz NOT NULL DEFAULT now());
REVOKE ALL ON ALL TABLES IN SCHEMA deploy_estoque_operacao FROM PUBLIC, anon, authenticated;

INSERT INTO deploy_estoque_operacao.funcao (assinatura, definicao, executam, hash)
SELECT p.oid::regprocedure::text, pg_get_functiondef(p.oid),
       ARRAY(SELECT CASE WHEN a.grantee = 0 THEN 'PUBLIC' ELSE a.grantee::regrole::text END
               FROM aclexplode(coalesce(p.proacl, acldefault('f', p.proowner))) a WHERE a.privilege_type = 'EXECUTE'),
       md5(pg_get_functiondef(p.oid))
  FROM unnest(ARRAY[{', '.join(lit(s) for s in sigs)}]::text[]) s(sig)
  JOIN pg_proc p ON p.oid = to_regprocedure(s.sig)
ON CONFLICT (assinatura) DO NOTHING;

INSERT INTO deploy_estoque_operacao.estrutura (chave, valor)
SELECT 'colunas', jsonb_agg(table_name||'.'||column_name||':'||data_type ORDER BY 1) FROM information_schema.columns WHERE table_schema = 'public'
UNION ALL SELECT 'gatilhos', jsonb_agg(c.relname||'.'||tg.tgname ORDER BY 1) FROM pg_trigger tg JOIN pg_class c ON c.oid = tg.tgrelid
  WHERE NOT tg.tgisinternal AND c.relnamespace = 'public'::regnamespace
UNION ALL SELECT 'policies', jsonb_agg(tablename||'.'||policyname ORDER BY 1) FROM pg_policies WHERE schemaname = 'public'
UNION ALL SELECT 'funcoes', jsonb_agg(p.oid::regprocedure::text ORDER BY 1) FROM pg_proc p WHERE p.pronamespace IN ('public'::regnamespace, 'integracao'::regnamespace)
ON CONFLICT (chave) DO NOTHING;

SELECT f.assinatura, f.hash = e.esperado AS ok
  FROM (VALUES {', '.join('('+lit(x['sig'])+', '+lit(x['h'])+')' for x in foto)}) e(assinatura, esperado)
  LEFT JOIN deploy_estoque_operacao.funcao f ON f.assinatura = e.assinatura
 WHERE f.hash IS DISTINCT FROM e.esperado;   -- nenhuma linha = tudo igual

SELECT json_build_object(
  'funcoes_na_foto', (SELECT count(*) FROM deploy_estoque_operacao.funcao),            -- esperado {len(sigs)}
  'ultima_migration', (SELECT max(version) FROM supabase_migrations.schema_migrations), -- esperado 20261211103820
  'release_ja_aplicada', (SELECT count(*) FROM supabase_migrations.schema_migrations WHERE version IN ({', '.join(lit(v) for v in versoes)})), -- esperado 0
  'inventarios_abertos', (SELECT count(*) FROM public.inventario WHERE status::text NOT IN ('FINALIZADO','CANCELADO')), -- esperado 0
  'abast_coleta_pendente', (SELECT count(*) FROM public.tarefa_execucao WHERE status::text = 'COLETA_PENDENTE'));
"""
open(OUT+'00_foto_pre_deploy.sql','w').write(foto_sql)
# ---- ensaio: foto com os corpos literais da produção (só QA)
def dq(s):
    t='foto'
    while f'${t}$' in s: t+='x'
    return f'${t}${s}${t}$'
ens=["-- SÓ QA. Foto da produção de 13/12/2026 com os corpos literais, para o ensaio da reversão no QA.",
     "CREATE SCHEMA IF NOT EXISTS deploy_estoque_operacao;",
     "CREATE TABLE IF NOT EXISTS deploy_estoque_operacao.funcao (assinatura text PRIMARY KEY, definicao text NOT NULL, executam text[] NOT NULL, hash text NOT NULL, foto_em timestamptz NOT NULL DEFAULT now());",
     "DELETE FROM deploy_estoque_operacao.funcao;"]
for x in foto:
    ens.append("INSERT INTO deploy_estoque_operacao.funcao (assinatura, definicao, executam, hash) VALUES ("+lit(x['sig'])+", "+dq(x['def'])+", ARRAY["+", ".join(lit(a) for a in x['acl'])+"]::text[], "+lit(x['h'])+");")
open(OUT+'ensaio/qa_foto_producao.sql','w').write('\n'.join(ens)+'\n')
# ---- 99 reversão
def corpo(p):
    s=open(R+p+'/99_reversao.sql').read()
    out=[]
    for l in s.split('\n'):
        if re.fullmatch(r'\s*(BEGIN|COMMIT|ROLLBACK)\s*;\s*',l): continue
        if l.startswith('\\i'): out.append('-- (corpos de produção: restaurados da foto no passo final)'); continue
        out.append(l)
    s='\n'.join(out)
    # trava do hu_evento: NOT VALID, para não apagar histórico já gravado
    s=re.sub(r"(ADD CONSTRAINT hu_evento_evento_check CHECK \(evento = ANY \(ARRAY\[[^\]]*\](?:::text\[\])?\)\))",r"\1 NOT VALID",s)
    s=s.replace("DELETE FROM public.hu_evento WHERE evento = 'ACIMA_DO_PALLET';","-- eventos ACIMA_DO_PALLET ficam no histórico (trava volta com NOT VALID)")
    return s
qa_only=[k for k in Q if k.split('(')[0] in nomes and k not in set(json.load(open('/home/claude/release/hashes.json'))['P'])]
rev=["-- Release estoque-operacao · reversão única (uma transação). Volta o banco ao estado da foto (00_foto_pre_deploy.sql).",
     "-- Ordem: pacotes do mais novo para o mais antigo, depois remove as funções criadas pela release e restaura da foto",
     "-- o corpo e as permissões de cada função de produção. Antes, volte o front para o deploy anterior na Vercel.",
     "-- Perde: registros novos (HU armazenada pelo fluxo novo, tarefas de abastecimento com HU, contagens por endereço,",
     "-- integração do inventário, sugestões gravadas). Ajustes de estoque já feitos ficam.",
     "-- Não volta: valores novos de enum (Postgres não remove) e eventos novos já gravados em hu_evento (trava NOT VALID).",
     "","BEGIN;","",
     "-- 1 · quantidade_inteira",
     "DROP TRIGGER IF EXISTS trg_tarefa_execucao_000_quantidade_inteira ON public.tarefa_execucao;",
     "DROP FUNCTION IF EXISTS public.tg_tarefa_execucao_quantidade_inteira();",
     "DROP FUNCTION IF EXISTS public._fn_produto_aceita_fracao(uuid);",""]
for i,p in enumerate(['abastecimento_hu','armz_leituras_rpc','liberar_armz_coletor','montagem_pallet_hu','armazenagem_hu_coletor','recebimento_coletor_rpc','inventario_geral_enderecos','inventario_erp','inventario_onda2','inventario_onda1']):
    rev.append(f"-- {i+2} · {p} (de {p}/99_reversao.sql, sem BEGIN/COMMIT)")
    rev.append(corpo(p)); rev.append("")
rev.append("-- 12 · funções criadas pela release que sobraram")
rev.append("DO $rev$\nDECLARE s text;\nBEGIN\n  FOREACH s IN ARRAY ARRAY["+", ".join(lit(k) for k in sorted(qa_only))+"]::text[] LOOP\n    EXECUTE 'DROP FUNCTION IF EXISTS ' || s;\n  END LOOP;\nEND $rev$;\n")
rev.append("""-- 13 · funções de produção: corpo e permissões da foto
DO $rev$
DECLARE r record;
BEGIN
  FOR r IN SELECT * FROM deploy_estoque_operacao.funcao LOOP
    BEGIN
      EXECUTE r.definicao;
    EXCEPTION WHEN invalid_function_definition OR duplicate_function THEN
      EXECUTE 'DROP FUNCTION ' || r.assinatura;
      EXECUTE r.definicao;
    END;
    EXECUTE format('REVOKE ALL ON FUNCTION %s FROM PUBLIC, anon, authenticated, service_role', r.assinatura);
    IF 'PUBLIC' = ANY (r.executam) THEN EXECUTE format('GRANT EXECUTE ON FUNCTION %s TO PUBLIC', r.assinatura); END IF;
    IF 'anon' = ANY (r.executam) THEN EXECUTE format('GRANT EXECUTE ON FUNCTION %s TO anon', r.assinatura); END IF;
    IF 'authenticated' = ANY (r.executam) THEN EXECUTE format('GRANT EXECUTE ON FUNCTION %s TO authenticated', r.assinatura); END IF;
    IF 'service_role' = ANY (r.executam) THEN EXECUTE format('GRANT EXECUTE ON FUNCTION %s TO service_role', r.assinatura); END IF;
  END LOOP;
END $rev$;
""")
rev.append("-- 14 · registro das migrations da release")
rev.append("DELETE FROM supabase_migrations.schema_migrations WHERE version IN ("+", ".join(lit(v) for v in versoes)+");")
rev.append("\nCOMMIT;\n")
open(OUT+'99_reversao.sql','w').write('\n'.join(rev))
print('ordem',len(ordem),'foto',len(sigs),'sobras',len(qa_only))
# ---- 98 verificação
alvo=sorted(k for k in Q if k.split('(')[0] in nomes)
vals=", ".join("("+lit(k)+", "+lit(Q[k])+")" for k in alvo)
ver=f"""-- Release estoque-operacao · verificação depois das migrations (somente leitura). Rodar antes de publicar o front.
-- 1) Funções: o corpo (sem comentários e espaços) de cada função da release tem de ser igual ao do QA de 13/12/2026.
--    Esperado: nenhuma linha. Linha com situacao = DIFERENTE ou FALTA = parar e comparar com o QA antes do front.
WITH qa(assinatura, hash) AS (VALUES {vals}),
prod AS (
  SELECT n.nspname||'.'||p.proname||'('||pg_get_function_identity_arguments(p.oid)||')' AS assinatura,
         md5(regexp_replace(regexp_replace(p.prosrc, '--[^\\n]*', '', 'g'), '\\s+', '', 'g')) AS hash
    FROM pg_proc p JOIN pg_namespace n ON n.oid = p.pronamespace
   WHERE n.nspname IN ('public', 'integracao'))
SELECT qa.assinatura, CASE WHEN prod.assinatura IS NULL THEN 'FALTA' ELSE 'DIFERENTE' END AS situacao
  FROM qa LEFT JOIN prod USING (assinatura)
 WHERE prod.hash IS DISTINCT FROM qa.hash
 ORDER BY 1;

-- 2) Registro, objetos novos e trechos-chave (valor esperado ao lado)
SELECT json_build_object(
  'migrations_da_release', (SELECT count(*) FROM supabase_migrations.schema_migrations WHERE version IN ({', '.join(lit(v) for v in versoes)})), -- {len(versoes)}
  'tabelas_novas', (SELECT count(*) FROM pg_class WHERE relnamespace = 'public'::regnamespace AND relkind = 'r' AND relname IN
     ('inventario_evento','inventario_operacao','inventario_escopo_produto','inventario_endereco_rodada','inventario_endereco_item',
      'inventario_contagem_parte','inventario_integracao','inventario_erp_item','armz_reserva_endereco','abast_tarefa','abast_reserva','abast_operacao')), -- 12
  'gatilho_quantidade_inteira', (SELECT count(*) FROM pg_trigger WHERE tgname = 'trg_tarefa_execucao_000_quantidade_inteira'), -- 1
  'gatilho_encerrar_hus', (SELECT count(*) FROM pg_trigger WHERE tgname = 'trg_mov_entrada_encerrar_hus'), -- 1
  'gatilho_acima_pallet', (SELECT count(*) FROM pg_trigger WHERE tgname = 'trg_hu_item_acima_pallet'), -- 1
  'resumo_caixas_e_liberar', (SELECT position('fator_caixa' IN d) > 0 AND position('liberar_armazenagem' IN d) > 0
     FROM pg_get_functiondef('public.rpc_coletor_recebimento_resumo(uuid)'::regprocedure) d), -- true
  'destino_aceita_fracao', (SELECT position('aceita_fracao' IN pg_get_functiondef(p.oid)) > 0 FROM pg_proc p
     WHERE p.proname = 'rpc_coletor_armazenagem_destino' AND p.pronamespace = 'public'::regnamespace LIMIT 1), -- true
  'provisionamento_seeds', (SELECT position('fn_seed_permissoes_abastecimento' IN d) > 0 AND position('fn_seed_permissoes_coletor_acoes' IN d) > 0
     FROM pg_get_functiondef('public.fn_provisionar_tenant_completo(uuid)'::regprocedure) d), -- true
  'realtime_rodada', (SELECT count(*) FROM pg_publication_tables WHERE pubname = 'supabase_realtime' AND tablename = 'inventario_endereco_rodada'), -- 1
  'inventarios_abertos', (SELECT count(*) FROM public.inventario WHERE status::text NOT IN ('FINALIZADO','CANCELADO')), -- 0
  'modulos_abastecimento_coletor', (SELECT count(*) FROM public.modulo WHERE codigo LIKE 'coletor.abastecimento.%'), -- maior que 0 (3 por tenant)
  'execucao_fracionada_nova', (SELECT count(*) FROM public.tarefa_execucao te JOIN public.tarefa t ON t.id = te.tarefa_id
     WHERE coalesce(te.concluido_em, te.iniciado_em) > (SELECT max(foto_em) FROM deploy_estoque_operacao.funcao) AND NOT public._fn_produto_aceita_fracao(t.produto_id)
       AND te.quantidade_executada <> trunc(te.quantidade_executada)) -- 0
);
"""
open(OUT+'98_verificacao_pos_deploy.sql','w').write(ver)
print('98: funcoes comparadas',len(alvo))
