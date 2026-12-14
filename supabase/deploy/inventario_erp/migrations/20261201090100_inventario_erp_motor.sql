-- =====================================================================
-- 2026-12-01 · Inventário → ERP (2/2) · funções do motor aceitam a entidade "inventario"
--
-- Trechos novos inseridos por âncora conferida (cada âncora precisa existir uma única vez):
--   fn_retorno_contexto              ramo inventario → fn_retorno_contexto_inventario
--   contexto_documento               teste no editor com um inventário
--   svc_atualizar_documento          inventário: só carimba (status vem do gatilho)
--   verificar_envio / executar       "Enviar ao ERP" vale para inventário; número = nº do inventário
--   documentos_recentes              lista inventários finalizados elegíveis (dados de teste)
-- Reversão: supabase/deploy/inventario_erp/99_reversao.sql (volta às cópias guardadas aqui)
-- =====================================================================

CREATE OR REPLACE FUNCTION pg_temp.trocar_uma_vez(p_texto text, p_ancora text, p_novo text, p_onde text)
RETURNS text LANGUAGE plpgsql AS $f$
DECLARE n integer := (length(p_texto) - length(replace(p_texto, p_ancora, ''))) / greatest(length(p_ancora), 1);
BEGIN
  IF n <> 1 THEN
    RAISE EXCEPTION 'Âncora % encontrada % vez(es) em %', left(p_ancora, 60), n, p_onde;
  END IF;
  RETURN replace(p_texto, p_ancora, p_novo);
END $f$;

-- Cópias para a reversão
INSERT INTO integracao.bkp_funcao_definicao (funcao, definicao, motivo)
SELECT p.oid::regprocedure::text, pg_get_functiondef(p.oid), 'Antes de inventario_erp'
  FROM pg_proc p
 WHERE p.oid IN ('integracao.fn_retorno_contexto(text,uuid,text,uuid)'::regprocedure,
                 'public.integracao_retorno_contexto_documento(uuid,uuid,text,uuid,text)'::regprocedure,
                 'public.integracao_retorno_svc_atualizar_documento(uuid,text,boolean,text,text)'::regprocedure,
                 'public.integracao_retorno_verificar_envio(uuid,uuid)'::regprocedure,
                 'public.integracao_retorno_executar(uuid,uuid,text,boolean,boolean)'::regprocedure,
                 'public.integracao_retorno_documentos_recentes(uuid,uuid,text,jsonb,text,integer,text)'::regprocedure)
   AND NOT EXISTS (SELECT 1 FROM integracao.bkp_funcao_definicao b
                    WHERE b.funcao = p.oid::regprocedure::text AND b.motivo = 'Antes de inventario_erp');

DO $do$
DECLARE d text;
BEGIN
  -- contexto
  d := pg_get_functiondef('integracao.fn_retorno_contexto(text,uuid,text,uuid)'::regprocedure);
  d := pg_temp.trocar_uma_vez(d,
    E'  ELSIF p_entidade = \'cadastro_importacao\' THEN\n',
    E'  ELSIF p_entidade = \'inventario\' THEN\n'
 || E'    v_base := fn_retorno_contexto_inventario(p_documento_id);\n'
 || E'    SELECT empresa_id INTO v_emp FROM public.inventario WHERE id = p_documento_id;\n'
 || E'  ELSIF p_entidade = \'cadastro_importacao\' THEN\n',
    'fn_retorno_contexto');
  EXECUTE d;

  -- teste no editor
  d := pg_get_functiondef('public.integracao_retorno_contexto_documento(uuid,uuid,text,uuid,text)'::regprocedure);
  d := pg_temp.trocar_uma_vez(d,
    E'     OR p_entidade NOT IN (\'documento_saida\', \'documento_entrada\', \'movimentacao_interna\', \'cadastro_importacao\') THEN',
    E'     OR (p_entidade = \'inventario\' AND NOT EXISTS (SELECT 1 FROM public.inventario WHERE id = p_documento_id AND tenant_id = p_tenant_id AND empresa_id = p_empresa_id))\n'
 || E'     OR p_entidade NOT IN (\'documento_saida\', \'documento_entrada\', \'movimentacao_interna\', \'cadastro_importacao\', \'inventario\') THEN',
    'contexto_documento');
  EXECUTE d;

  -- Atualizar documento
  d := pg_get_functiondef('public.integracao_retorno_svc_atualizar_documento(uuid,text,boolean,text,text)'::regprocedure);
  d := pg_temp.trocar_uma_vez(d,
    E'    ELSIF e.entidade = \'movimentacao_interna\' THEN\n',
    E'    ELSIF e.entidade = \'inventario\' THEN\n'
 || E'      -- o status do inventário e dos produtos é recalculado pelo gatilho trg_zz_retorno_execucao_inventario\n'
 || E'      UPDATE public.inventario_integracao SET atualizado_em = now()\n'
 || E'      WHERE inventario_id = v_doc AND tenant_id = e.tenant_id AND empresa_id = e.empresa_id;\n'
 || E'    ELSIF e.entidade = \'movimentacao_interna\' THEN\n',
    'svc_atualizar_documento');
  EXECUTE d;

  -- Enviar ao ERP: pré-checagem
  d := pg_get_functiondef('public.integracao_retorno_verificar_envio(uuid,uuid)'::regprocedure);
  d := pg_temp.trocar_uma_vez(d,
    E'     OR (v_entidade = \'movimentacao_interna\' AND NOT EXISTS (SELECT 1 FROM public.movimentacao_interna WHERE id = p_documento_id AND tenant_id = f.tenant_id AND empresa_id = f.empresa_id)) THEN',
    E'     OR (v_entidade = \'movimentacao_interna\' AND NOT EXISTS (SELECT 1 FROM public.movimentacao_interna WHERE id = p_documento_id AND tenant_id = f.tenant_id AND empresa_id = f.empresa_id))\n'
 || E'     OR (v_entidade = \'inventario\' AND NOT EXISTS (SELECT 1 FROM public.inventario WHERE id = p_documento_id AND tenant_id = f.tenant_id AND empresa_id = f.empresa_id AND status = \'FINALIZADO\')) THEN',
    'verificar_envio');
  EXECUTE d;

  -- Enviar ao ERP: execução
  d := pg_get_functiondef('public.integracao_retorno_executar(uuid,uuid,text,boolean,boolean)'::regprocedure);
  d := pg_temp.trocar_uma_vez(d,
    E'     OR (v_entidade = \'movimentacao_interna\' AND NOT EXISTS (SELECT 1 FROM public.movimentacao_interna WHERE id = p_documento_id AND tenant_id = f.tenant_id AND empresa_id = f.empresa_id)) THEN',
    E'     OR (v_entidade = \'movimentacao_interna\' AND NOT EXISTS (SELECT 1 FROM public.movimentacao_interna WHERE id = p_documento_id AND tenant_id = f.tenant_id AND empresa_id = f.empresa_id))\n'
 || E'     OR (v_entidade = \'inventario\' AND NOT EXISTS (SELECT 1 FROM public.inventario WHERE id = p_documento_id AND tenant_id = f.tenant_id AND empresa_id = f.empresa_id AND status = \'FINALIZADO\')) THEN',
    'executar (documento)');
  d := pg_temp.trocar_uma_vez(d,
    E'coalesce(v_ctx #>> \'{documento,numero}\', v_ctx #>> \'{movimentacao,numero}\'),',
    E'coalesce(v_ctx #>> \'{documento,numero}\', v_ctx #>> \'{movimentacao,numero}\', v_ctx #>> \'{inventario,numero}\'),',
    'executar (número)');
  EXECUTE d;

  -- Dados de teste no editor
  d := pg_get_functiondef('public.integracao_retorno_documentos_recentes(uuid,uuid,text,jsonb,text,integer,text)'::regprocedure);
  d := pg_temp.trocar_uma_vez(d,
    E'      UNION ALL\n      SELECT ri.id, NULL, ri.created_at\n',
    E'      UNION ALL\n'
 || E'      SELECT i.id, NULL, i.finalizado_em\n'
 || E'      FROM public.inventario i\n'
 || E'      WHERE c.entidade = \'inventario\' AND i.status = \'FINALIZADO\'\n'
 || E'        AND i.tenant_id = p_tenant_id AND i.empresa_id = p_empresa_id\n'
 || E'        AND public._fn_inventario_erp_elegivel(i.id)\n'
 || E'        AND (p_busca IS NULL OR i.numero_inventario::text = ltrim(p_busca, \'0\'))\n'
 || E'      UNION ALL\n      SELECT ri.id, NULL, ri.created_at\n',
    'documentos_recentes (lista)');
  d := pg_temp.trocar_uma_vez(d,
    E'coalesce(v_ctx #>> \'{documento,numero}\', v_ctx #>> \'{movimentacao,numero}\', v_ctx #>> \'{importacao,valor}\'),',
    E'coalesce(v_ctx #>> \'{documento,numero}\', v_ctx #>> \'{movimentacao,numero}\', v_ctx #>> \'{importacao,valor}\', v_ctx #>> \'{inventario,numero}\'),',
    'documentos_recentes (número)');
  EXECUTE d;
END
$do$;
