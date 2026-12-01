-- 20261201173000_sync_erp_sem_update_vazio
-- v1 (2026-12-01): o sync ERP só grava quando o dado mudou.
-- Problema: integracao_upsert_parceiro e integracao_upsert_id_map regravavam o registro inteiro a
-- cada envio, mesmo idêntico (parceiro: ~26 updates por linha; id_map: 1,13 mi updates em 157 mil
-- linhas). Cada update vazio gera tupla nova + WAL, e o WAL inteiro é decodificado pelo Realtime.
-- Agora cada UPDATE / ON CONFLICT DO UPDATE leva um WHERE ... IS DISTINCT FROM com os mesmos
-- valores do SET. Comportamento e retorno das funções não mudam.
-- Efeito colateral aceito: integracao.id_map.atualizado_em e parceiro_codigo_erp.atualizado_em
-- passam a significar "última mudança", não "último envio" (nenhuma função do banco lê esses campos).
-- Plano de performance de processamento, Fase 1, item 6.
-- Reversão: supabase/rollback/20261201_sync_erp_sem_update_vazio_reverter.sql

DO $mig$
DECLARE
  v_def  text;
  v_novo text;
  -- integracao_upsert_parceiro (v atual usa \r\n)
  c_p1 constant text := E'      rota_id            = COALESCE(p_rota_id, rota_id)\r\n    WHERE id = v_id;';
  c_p2 constant text := E'      atualizado_em = now();';
  c_p3 constant text := E'     WHERE p.id = v_id;';
  c_p4 constant text := E'    UPDATE public.parceiro SET ativo = p_ativo WHERE id = v_id;';
  -- integracao_upsert_id_map (usa \n)
  c_m1 constant text := E'    atualizado_em   = now();';
BEGIN
  ---------------------------------------------------------------- parceiro
  v_def := pg_get_functiondef('public.integracao_upsert_parceiro(uuid,uuid,text,text,text,text,text,text,text,text,text,text,text,text,text,boolean,text,uuid,text,text,text)'::regprocedure);
  IF v_def NOT LIKE '%IS DISTINCT FROM%' THEN
    IF (length(v_def) - length(replace(v_def, c_p1, ''))) / length(c_p1) <> 1
       OR (length(v_def) - length(replace(v_def, c_p2, ''))) / length(c_p2) <> 1
       OR (length(v_def) - length(replace(v_def, c_p3, ''))) / length(c_p3) <> 1
       OR (length(v_def) - length(replace(v_def, c_p4, ''))) / length(c_p4) <> 1 THEN
      RAISE EXCEPTION 'integracao_upsert_parceiro não está na versão esperada; migration abortada';
    END IF;

    EXECUTE replace(v_def, 'FUNCTION public.integracao_upsert_parceiro(', 'FUNCTION public.integracao_upsert_parceiro_bkp_20261201(');
    EXECUTE 'REVOKE ALL ON FUNCTION public.integracao_upsert_parceiro_bkp_20261201(uuid,uuid,text,text,text,text,text,text,text,text,text,text,text,text,text,boolean,text,uuid,text,text,text) FROM PUBLIC, anon, authenticated, service_role';

    v_novo := v_def;
    v_novo := replace(v_novo, c_p1,
      E'      rota_id            = COALESCE(p_rota_id, rota_id)\r\n' ||
      E'    WHERE id = v_id\r\n' ||
      E'      -- v2026-12-01: só grava se algum valor muda\r\n' ||
      E'      AND (razaosocial, nome_fantasia, cnpj, endereco, bairro, cidade, estado, cep, telefone, email,\r\n' ||
      E'           contato, inscricao_estadual, codigo_erp_omie, codigo_erp, tipo_parceiro,\r\n' ||
      E'           eh_cliente, eh_fornecedor, eh_transportador, rota_id)\r\n' ||
      E'          IS DISTINCT FROM\r\n' ||
      E'          (p_razao_social, COALESCE(NULLIF(p_nome_fantasia, \'\'), nome_fantasia),\r\n' ||
      E'           CASE WHEN v_achou_por = \'codigo\' AND v_cnpj_ok THEN v_cnpj ELSE cnpj END,\r\n' ||
      E'           v_end, COALESCE(NULLIF(p_bairro, \'\'), \'N/A\'), COALESCE(NULLIF(p_cidade, \'\'), \'N/A\'),\r\n' ||
      E'           COALESCE(NULLIF(p_estado, \'\'), \'N/A\'), COALESCE(NULLIF(p_cep, \'\'), cep),\r\n' ||
      E'           COALESCE(NULLIF(p_telefone, \'\'), telefone), COALESCE(NULLIF(p_email, \'\'), email),\r\n' ||
      E'           COALESCE(NULLIF(p_contato, \'\'), contato), COALESCE(NULLIF(p_inscricao_estadual, \'\'), inscricao_estadual),\r\n' ||
      E'           COALESCE(NULLIF(p_codigo_erp_omie, \'\'), codigo_erp_omie), COALESCE(NULLIF(codigo_erp, \'\'), v_codigo),\r\n' ||
      E'           CASE WHEN v_cod_princ IS NULL OR v_cod_princ = \'\' OR v_cod_princ = v_codigo THEN v_tipo ELSE tipo_parceiro END,\r\n' ||
      E'           eh_cliente OR v_tipo = \'CLIENTE\', eh_fornecedor OR v_tipo = \'FORNECEDOR\',\r\n' ||
      E'           eh_transportador OR v_tipo = \'TRANSPORTADOR\', COALESCE(p_rota_id, rota_id));');
    v_novo := replace(v_novo, c_p2,
      E'      atualizado_em = now()\r\n' ||
      E'    WHERE (public.parceiro_codigo_erp.parceiro_id, public.parceiro_codigo_erp.empresa_id,\r\n' ||
      E'           public.parceiro_codigo_erp.tipo_parceiro, public.parceiro_codigo_erp.ativo)\r\n' ||
      E'          IS DISTINCT FROM (EXCLUDED.parceiro_id, EXCLUDED.empresa_id, EXCLUDED.tipo_parceiro, EXCLUDED.ativo);');
    v_novo := replace(v_novo, c_p3,
      E'     WHERE p.id = v_id\r\n' ||
      E'       AND p.ativo IS DISTINCT FROM (SELECT bool_or(a.ativo) FROM public.parceiro_codigo_erp a WHERE a.parceiro_id = p.id);');
    v_novo := replace(v_novo, c_p4,
      E'    UPDATE public.parceiro SET ativo = p_ativo WHERE id = v_id AND ativo IS DISTINCT FROM p_ativo;');
    EXECUTE v_novo;
  END IF;

  ---------------------------------------------------------------- id_map
  v_def := pg_get_functiondef('public.integracao_upsert_id_map(uuid,uuid,text,text,text,uuid,text)'::regprocedure);
  IF v_def NOT LIKE '%IS DISTINCT FROM%' THEN
    IF (length(v_def) - length(replace(v_def, c_m1, ''))) / length(c_m1) <> 1 THEN
      RAISE EXCEPTION 'integracao_upsert_id_map não está na versão esperada; migration abortada';
    END IF;

    EXECUTE replace(v_def, 'FUNCTION public.integracao_upsert_id_map(', 'FUNCTION public.integracao_upsert_id_map_bkp_20261201(');
    EXECUTE 'REVOKE ALL ON FUNCTION public.integracao_upsert_id_map_bkp_20261201(uuid,uuid,text,text,text,uuid,text) FROM PUBLIC, anon, authenticated, service_role';

    v_novo := replace(v_def, c_m1,
      E'    atualizado_em   = now()\n' ||
      E'  -- v2026-12-01: só grava se o mapeamento muda\n' ||
      E'  WHERE integracao.id_map.id_interno IS DISTINCT FROM EXCLUDED.id_interno\n' ||
      E'     OR (EXCLUDED.codigo_externo IS NOT NULL\n' ||
      E'         AND integracao.id_map.codigo_externo IS DISTINCT FROM EXCLUDED.codigo_externo);');
    EXECUTE v_novo;
  END IF;
END
$mig$;
