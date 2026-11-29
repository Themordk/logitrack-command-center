-- =====================================================================
-- 2026-11-29 · Inventário · Onda 1 (1/4) · Base
--
-- Correções antes da integração com o ERP (pontos 1 a 5 do levantamento).
-- Esta migration só cria estrutura; nenhum dado existente é alterado.
--   • guarda a definição atual das funções que a Onda 1 troca
--     (integracao.bkp_funcao_definicao), para a reversão;
--   • tarefa_execucao.contagem: qual contagem a execução registrou
--     (1, 2, 3; 4 = resolução de divergência pelo supervisor);
--   • inventario_operacao: chave de operação do coletor → resultado gravado
--     (reenvio da mesma chave devolve o mesmo resultado, sem gravar de novo);
--   • inventario_evento: histórico de status e de resolução de divergência;
--   • _fn_inventario_contexto: tenant + usuário da sessão + permissão.
-- Reversão: supabase/deploy/inventario_onda1/99_reversao.sql
-- =====================================================================

-- 1. Cópia das definições atuais (reversão)
INSERT INTO integracao.bkp_funcao_definicao (id, funcao, definicao, motivo, criado_em)
SELECT gen_random_uuid(), f, pg_get_functiondef(f::regprocedure), 'Antes de inventario_onda1', now()
  FROM unnest(ARRAY[
    'public.fn_inventario_registrar_contagem(uuid,uuid,uuid,integer,numeric,uuid,text,date,date,uuid)',
    'public.fn_inventario_contagem_livre(uuid,uuid,uuid,numeric,text,numeric,text,date,date)',
    'public.fn_inventario_buscar_tarefas(uuid,uuid,uuid,uuid,integer)'
  ]) AS f
 WHERE to_regprocedure(f) IS NOT NULL;

-- 2. Número da contagem na execução
ALTER TABLE public.tarefa_execucao ADD COLUMN IF NOT EXISTS contagem smallint;
COMMENT ON COLUMN public.tarefa_execucao.contagem IS
  'Inventário: contagem registrada por esta execução (1, 2, 3; 4 = resolução de divergência). Nulo nas execuções anteriores a 2026-11-29 e nas demais tarefas.';

-- 3. Chave de operação (idempotência do coletor e do offline)
CREATE TABLE IF NOT EXISTS public.inventario_operacao (
  tenant_id   uuid        NOT NULL REFERENCES public.tenant(id),
  id_operacao uuid        NOT NULL,
  origem      text        NOT NULL CHECK (origem IN ('registrar_contagem', 'contagem_livre')),
  tarefa_id   uuid,
  usuario_id  uuid,
  resultado   jsonb       NOT NULL,
  criado_em   timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (tenant_id, id_operacao)
);
COMMENT ON TABLE public.inventario_operacao IS
  'Resultado de cada contagem enviada com chave de operação. Escrita e leitura só pelas RPCs de contagem (SECURITY DEFINER).';
ALTER TABLE public.inventario_operacao ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.inventario_operacao FROM anon, authenticated;

-- 4. Histórico do inventário
CREATE TABLE IF NOT EXISTS public.inventario_evento (
  id              uuid        PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id       uuid        NOT NULL REFERENCES public.tenant(id),
  inventario_id   uuid        NOT NULL REFERENCES public.inventario(id) ON DELETE CASCADE,
  tarefa_id       uuid,
  evento          text        NOT NULL CHECK (evento IN ('STATUS_ALTERADO', 'DIVERGENCIA_RESOLVIDA')),
  status_anterior text,
  status_novo     text,
  usuario_id      uuid,
  motivo          text,
  dados           jsonb       NOT NULL DEFAULT '{}'::jsonb,
  criado_em       timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS idx_inventario_evento_inventario
  ON public.inventario_evento (tenant_id, inventario_id, criado_em);
ALTER TABLE public.inventario_evento ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS inventario_evento_select_tenant ON public.inventario_evento;
CREATE POLICY inventario_evento_select_tenant ON public.inventario_evento
  FOR SELECT TO authenticated USING (tenant_id = public.get_current_tenant());
REVOKE ALL ON public.inventario_evento FROM anon, authenticated;
GRANT SELECT ON public.inventario_evento TO authenticated;

-- 5. Contexto da sessão (mesmo molde de _fn_hu_contexto)
CREATE OR REPLACE FUNCTION public._fn_inventario_contexto(p_permissoes text[])
RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path TO 'public' AS $function$
DECLARE v_tenant uuid := public.get_current_tenant(); v_usuario uuid; v_par text; v_ok boolean := false;
BEGIN
  IF v_tenant IS NULL THEN
    RETURN jsonb_build_object('sucesso', false, 'codigo', 'SEM_SESSAO', 'mensagem', 'Sessão sem tenant válido.');
  END IF;
  SELECT u.id INTO v_usuario FROM public.usuario u
   WHERE u.auth_user_id = auth.uid() AND u.tenant_id = v_tenant AND u.ativo LIMIT 1;
  IF v_usuario IS NOT NULL THEN
    FOREACH v_par IN ARRAY p_permissoes LOOP
      IF public.fn_usuario_tem_permissao(v_usuario, split_part(v_par, ':', 1), split_part(v_par, ':', 2)) THEN
        v_ok := true; EXIT;
      END IF;
    END LOOP;
  END IF;
  IF NOT v_ok THEN
    RETURN jsonb_build_object('sucesso', false, 'codigo', 'SEM_PERMISSAO',
      'mensagem', 'Seu perfil não tem permissão para esta ação no inventário.');
  END IF;
  RETURN jsonb_build_object('sucesso', true, 'tenant_id', v_tenant, 'usuario_id', v_usuario);
END $function$;
REVOKE ALL ON FUNCTION public._fn_inventario_contexto(text[]) FROM PUBLIC, anon, authenticated;
