-- Reversão de 20261202170000_sync_hash_conteudo
-- 1) Desligar a Etapa 2 em todas as entidades (efeito imediato, sem deploy):
UPDATE integracao.sync_config SET opcoes = opcoes - 'hash_modo' - 'revalidar_min';

-- 2) Restaurar as gravações de produto (v3) e embalagem (v2) a partir das cópias:
DO $rb$
DECLARE v_def text;
BEGIN
  v_def := pg_get_functiondef('public.integracao_upsert_produto_bkp_20261202(uuid,uuid,text,text,text,text,numeric,boolean,boolean,text,text,text,boolean,boolean,uuid,uuid,numeric,numeric,text)'::regprocedure);
  EXECUTE replace(v_def, 'FUNCTION public.integracao_upsert_produto_bkp_20261202(', 'FUNCTION public.integracao_upsert_produto(');
  v_def := pg_get_functiondef('public.integracao_upsert_embalagem_bkp_20261202(uuid,uuid,uuid,text,numeric,text,numeric,numeric,numeric,numeric,numeric,boolean,text)'::regprocedure);
  EXECUTE replace(v_def, 'FUNCTION public.integracao_upsert_embalagem_bkp_20261202(', 'FUNCTION public.integracao_upsert_embalagem(');
END
$rb$;

-- 3) Remover RPCs e colunas. A sync-entidade v18 tolera a ausência (volta ao caminho de hoje):
DROP FUNCTION IF EXISTS public.integracao_sync_hash_buscar(uuid, uuid, text, text, text[]);
DROP FUNCTION IF EXISTS public.integracao_sync_hash_gravar(uuid, uuid, text, text, jsonb, integer);
DROP FUNCTION IF EXISTS public.integracao_sync_digest(uuid, text, uuid[]);
ALTER TABLE integracao.id_map
  DROP COLUMN IF EXISTS hash_em,
  DROP COLUMN IF EXISTS hash_conteudo;
