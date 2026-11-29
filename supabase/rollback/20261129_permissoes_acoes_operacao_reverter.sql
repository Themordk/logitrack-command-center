-- Reverte 20261129180000_permissoes_acoes_operacao.sql
-- Remove a checagem das funções de ação, volta a convocação à regra anterior (Editar na tela),
-- apaga as RPCs novas, as permissões por ação e o seed do provisionamento.
-- ATENÇÃO: o frontend desta versão chama as RPCs novas (retirar conferência, prioridade,
-- cancelar abastecimento, status de inventário e de ocorrência); reverta o frontend junto.

-- 1. Linhas de checagem inseridas nas funções
DO $$
DECLARE
  v_oid oid;
  v_def text;
BEGIN
  FOR v_oid IN
    SELECT p.oid FROM pg_proc p
     WHERE p.pronamespace = 'public'::regnamespace AND p.prokind = 'f'
       AND pg_get_functiondef(p.oid) LIKE '%-- acao-operacao%'
  LOOP
    v_def := regexp_replace(pg_get_functiondef(v_oid), '[^\n]*-- acao-operacao\n', '', 'g');
    EXECUTE v_def;
  END LOOP;
END $$;

-- 2. Convocação volta a exigir Editar na tela
CREATE OR REPLACE FUNCTION public._fn_usuario_pode_convocar(p_usuario_id uuid)
RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path TO 'public' AS $function$
  SELECT EXISTS (SELECT 1 FROM usuario u
                 WHERE u.id = p_usuario_id AND u.ativo
                   AND (u.tipo_usuario::text IN ('ADMINISTRADOR', 'GESTOR')
                        OR public.fn_usuario_tem_permissao(u.id, 'web.atividades.mov-saida', 'UPDATE')));
$function$;

CREATE OR REPLACE FUNCTION public._fn_usuario_pode_convocar_entrada(p_usuario_id uuid)
RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path TO 'public' AS $function$
  SELECT EXISTS (SELECT 1 FROM usuario u
                 WHERE u.id = p_usuario_id AND u.ativo
                   AND (u.tipo_usuario::text IN ('ADMINISTRADOR', 'GESTOR')
                        OR public.fn_usuario_tem_permissao(u.id, 'web.atividades.entradas', 'UPDATE')));
$function$;

-- 3. RPCs novas
DROP FUNCTION IF EXISTS public.rpc_movimento_entrada_retirar_conferencia(uuid);
DROP FUNCTION IF EXISTS public.rpc_onda_definir_prioridade(uuid, public.enum_prioridade_onda);
DROP FUNCTION IF EXISTS public.rpc_abastecimento_cancelar(uuid);
DROP FUNCTION IF EXISTS public.rpc_inventario_liberar_ou_pausar(uuid, text);
DROP FUNCTION IF EXISTS public.rpc_ocorrencia_operacional_alterar_status(uuid, text, text);

-- 4. Provisionamento
DO $$
DECLARE
  v_def text := pg_get_functiondef('public.fn_provisionar_tenant_completo(uuid)'::regprocedure);
BEGIN
  v_def := replace(v_def,
    E'\n  PERFORM public.fn_seed_permissoes_acoes_operacao(p_tenant_id); -- permissões por ação da Operação', '');
  EXECUTE v_def;
END $$;

-- 5. Permissões por ação (só as criadas por esta migration)
WITH alvo AS (
  SELECT m.id FROM public.modulo m
   WHERE m.codigo IN (
     'web.atividades.entradas.gerar-movimento', 'web.atividades.saidas.gerar-onda',
     'web.atividades.movimentos.liberar-conferencia', 'web.atividades.movimentos.retirar-conferencia',
     'web.atividades.movimentos.liberar-armazenagem', 'web.atividades.movimentos.liberar-erro-transporte',
     'web.atividades.movimentos.responsaveis', 'web.atividades.movimentos.cancelar',
     'web.atividades.mov-saida.liberar', 'web.atividades.mov-saida.retirar', 'web.atividades.mov-saida.cancelar',
     'web.atividades.mov-saida.limpar-separacao', 'web.atividades.mov-saida.limpar-separacao-item',
     'web.atividades.mov-saida.limpar-conferencia', 'web.atividades.mov-saida.limpar-conferencia-item',
     'web.atividades.mov-saida.prioridade', 'web.atividades.mov-saida.responsaveis', 'web.atividades.mov-saida.abastecer',
     'web.atividades.abastecimento.gerar', 'web.atividades.abastecimento.cancelar',
     'web.atividades.inventario.liberar', 'web.atividades.inventario.pausar', 'web.atividades.inventario.finalizar',
     'web.atividades.ocorrencias.investigar', 'web.atividades.ocorrencias.tratar', 'web.atividades.ocorrencias.resolver')
), perms AS (
  SELECT p.id FROM public.permissao p WHERE p.modulo_id IN (SELECT id FROM alvo)
), del_pp AS (
  DELETE FROM public.perfil_permissao WHERE permissao_id IN (SELECT id FROM perms) RETURNING 1
), del_p AS (
  DELETE FROM public.permissao WHERE id IN (SELECT id FROM perms) RETURNING 1
)
SELECT (SELECT count(*) FROM del_pp), (SELECT count(*) FROM del_p);

DELETE FROM public.modulo
 WHERE codigo IN (
   'web.atividades.entradas.gerar-movimento', 'web.atividades.saidas.gerar-onda',
   'web.atividades.movimentos.liberar-conferencia', 'web.atividades.movimentos.retirar-conferencia',
   'web.atividades.movimentos.liberar-armazenagem', 'web.atividades.movimentos.liberar-erro-transporte',
   'web.atividades.movimentos.responsaveis', 'web.atividades.movimentos.cancelar',
   'web.atividades.mov-saida.liberar', 'web.atividades.mov-saida.retirar', 'web.atividades.mov-saida.cancelar',
   'web.atividades.mov-saida.limpar-separacao', 'web.atividades.mov-saida.limpar-separacao-item',
   'web.atividades.mov-saida.limpar-conferencia', 'web.atividades.mov-saida.limpar-conferencia-item',
   'web.atividades.mov-saida.prioridade', 'web.atividades.mov-saida.responsaveis', 'web.atividades.mov-saida.abastecer',
   'web.atividades.abastecimento.gerar', 'web.atividades.abastecimento.cancelar',
   'web.atividades.inventario.liberar', 'web.atividades.inventario.pausar', 'web.atividades.inventario.finalizar',
   'web.atividades.ocorrencias.investigar', 'web.atividades.ocorrencias.tratar', 'web.atividades.ocorrencias.resolver');

DROP FUNCTION IF EXISTS public.fn_seed_permissoes_acoes_operacao(uuid);
DROP FUNCTION IF EXISTS public._fn_exigir_acao(text, text[], text);
