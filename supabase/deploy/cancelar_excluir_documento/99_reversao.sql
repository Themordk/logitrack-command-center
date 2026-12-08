-- Reversão da release cancelar_excluir_documento (numa transação).
-- Mesmo conteúdo de supabase/rollback/20261201_movimento_entrada_cancelar_excluir_documento_reverter.sql
BEGIN;
-- Reverte 20261201120000_movimento_entrada_cancelar_excluir_documento.sql
-- Apaga as RPCs da ação "Cancelar movimento e excluir documento", a permissão da ação e
-- volta o seed de permissões por ação à versão de 20261129180000.
-- Não desfaz movimentos já cancelados nem NFs já excluídas por ela (ficam como ficaram,
-- com ocorrência e log de exclusão). Reverta o frontend junto: sem a permissão o item
-- some do menu, mas a tela ainda referencia as RPCs.

-- 1. RPCs
DROP FUNCTION IF EXISTS public.rpc_movimento_entrada_cancelar_excluir(uuid, uuid, text);
DROP FUNCTION IF EXISTS public.rpc_movimento_entrada_cancelar_excluir_previa(uuid);
DROP FUNCTION IF EXISTS public._fn_mov_entrada_canc_excl_analise(uuid, uuid);

-- 2. Permissão da ação
WITH alvo AS (
  SELECT m.id FROM public.modulo m WHERE m.codigo = 'web.atividades.movimentos.cancelar-excluir-documento'
), perms AS (
  SELECT p.id FROM public.permissao p WHERE p.modulo_id IN (SELECT id FROM alvo)
), del_pp AS (
  DELETE FROM public.perfil_permissao WHERE permissao_id IN (SELECT id FROM perms) RETURNING 1
), del_p AS (
  DELETE FROM public.permissao WHERE id IN (SELECT id FROM perms) RETURNING 1
)
SELECT (SELECT count(*) FROM del_pp), (SELECT count(*) FROM del_p);

DELETE FROM public.modulo WHERE codigo = 'web.atividades.movimentos.cancelar-excluir-documento';

-- 3. Seed sem a linha nova (idêntico a 20261129180000_permissoes_acoes_operacao.sql)
CREATE OR REPLACE FUNCTION public.fn_seed_permissoes_acoes_operacao(p_tenant_id uuid)
RETURNS integer
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public'
AS $function$
DECLARE
  v_acao    record;
  v_pai     record;
  v_mod_id  uuid;
  v_perm_id uuid;
  v_cnt     integer := 0;
BEGIN
  IF p_tenant_id IS NULL THEN RAISE EXCEPTION 'tenant_id obrigatório'; END IF;

  FOR v_acao IN
    SELECT * FROM (VALUES
      -- tela,                          sufixo,                    descrição,                                              concede a quem tem
      ('web.atividades.entradas',     'gerar-movimento',         'Gerar Entradas · Gerar movimento',                     ARRAY['web.atividades.entradas:READ']),
      ('web.atividades.saidas',       'gerar-onda',              'Gerar Saída · Gerar onda',                             ARRAY['web.atividades.saidas:READ']),
      ('web.atividades.movimentos',   'liberar-conferencia',     'Movimento de Entrada · Liberar para conferência',      ARRAY['web.atividades.movimentos:READ']),
      ('web.atividades.movimentos',   'retirar-conferencia',     'Movimento de Entrada · Retirar de conferência',        ARRAY['web.atividades.movimentos:READ']),
      ('web.atividades.movimentos',   'liberar-armazenagem',     'Movimento de Entrada · Liberar armazenagem',           ARRAY['web.atividades.movimentos:READ']),
      ('web.atividades.movimentos',   'liberar-erro-transporte', 'Movimento de Entrada · Liberar com erro no transporte', ARRAY['web.atividades.movimentos:READ']),
      ('web.atividades.movimentos',   'responsaveis',            'Movimento de Entrada · Responsáveis',                  ARRAY['web.atividades.entradas:UPDATE', 'web.atividades.movimentos:UPDATE']),
      ('web.atividades.movimentos',   'cancelar',                'Movimento de Entrada · Cancelar movimento',            ARRAY['web.atividades.movimentos:READ']),
      ('web.atividades.mov-saida',    'liberar',                 'Ondas · Liberar para separação',                       ARRAY['web.atividades.mov-saida:READ']),
      ('web.atividades.mov-saida',    'retirar',                 'Ondas · Retirar da separação',                         ARRAY['web.atividades.mov-saida:READ']),
      ('web.atividades.mov-saida',    'cancelar',                'Ondas · Cancelar onda',                                ARRAY['web.atividades.mov-saida:READ']),
      ('web.atividades.mov-saida',    'limpar-separacao',        'Ondas · Limpar separação total',                       ARRAY['web.atividades.mov-saida:READ']),
      ('web.atividades.mov-saida',    'limpar-separacao-item',   'Ondas · Limpar separação do item',                     ARRAY['web.atividades.mov-saida:READ']),
      ('web.atividades.mov-saida',    'limpar-conferencia',      'Ondas · Limpar conferência total',                     ARRAY['web.atividades.mov-saida:READ']),
      ('web.atividades.mov-saida',    'limpar-conferencia-item', 'Ondas · Limpar conferência do item',                   ARRAY['web.atividades.mov-saida:READ']),
      ('web.atividades.mov-saida',    'prioridade',              'Ondas · Prioridade',                                   ARRAY['web.atividades.mov-saida:READ']),
      ('web.atividades.mov-saida',    'responsaveis',            'Ondas · Responsáveis da onda',                         ARRAY['web.atividades.mov-saida:UPDATE']),
      ('web.atividades.mov-saida',    'abastecer',               'Ondas · Abastecer picking',                            ARRAY['web.atividades.mov-saida:READ']),
      ('web.atividades.abastecimento','gerar',                   'Abastecimento · Gerar abastecimento',                  ARRAY['web.atividades.abastecimento:READ']),
      ('web.atividades.abastecimento','cancelar',                'Abastecimento · Cancelar abastecimento',               ARRAY['web.atividades.abastecimento:READ']),
      ('web.atividades.inventario',   'liberar',                 'Inventário · Liberar contagem',                        ARRAY['web.atividades.inventario:READ']),
      ('web.atividades.inventario',   'pausar',                  'Inventário · Pausar',                                  ARRAY['web.atividades.inventario:READ']),
      ('web.atividades.inventario',   'finalizar',               'Inventário · Finalizar',                               ARRAY['web.atividades.inventario:READ']),
      ('web.atividades.ocorrencias',  'investigar',              'Ocorrências · Iniciar investigação',                   ARRAY['web.atividades.ocorrencias:READ']),
      ('web.atividades.ocorrencias',  'tratar',                  'Ocorrências · Iniciar tratamento',                     ARRAY['web.atividades.ocorrencias:READ']),
      ('web.atividades.ocorrencias',  'resolver',                'Ocorrências · Resolver',                               ARRAY['web.atividades.ocorrencias:READ'])
    ) AS a(pai, sufixo, descricao, concede)
  LOOP
    SELECT id, menu_grupo, ambiente INTO v_pai
      FROM public.modulo WHERE tenant_id = p_tenant_id AND codigo = v_acao.pai;
    IF NOT FOUND THEN CONTINUE; END IF;

    INSERT INTO public.modulo (tenant_id, codigo, descricao, ambiente, ativo, menu_grupo)
    VALUES (p_tenant_id, v_acao.pai || '.' || v_acao.sufixo, v_acao.descricao, v_pai.ambiente, true,
            coalesce(v_pai.menu_grupo, 'operacao'))
    ON CONFLICT (tenant_id, codigo) DO NOTHING;

    SELECT id INTO v_mod_id FROM public.modulo
     WHERE tenant_id = p_tenant_id AND codigo = v_acao.pai || '.' || v_acao.sufixo;

    v_perm_id := NULL;
    INSERT INTO public.permissao (tenant_id, modulo_id, acao, descricao)
    VALUES (p_tenant_id, v_mod_id, 'EXECUTE', v_acao.descricao || ' - EXECUTE')
    ON CONFLICT (tenant_id, modulo_id, acao) DO NOTHING
    RETURNING id INTO v_perm_id;

    -- Concede só na criação: rodar de novo não remarca o que o administrador desmarcou.
    IF v_perm_id IS NOT NULL THEN
      INSERT INTO public.perfil_permissao (tenant_id, perfil_id, permissao_id)
      SELECT DISTINCT p_tenant_id, pp.perfil_id, v_perm_id
        FROM public.perfil_permissao pp
        JOIN public.permissao pe ON pe.id = pp.permissao_id
        JOIN public.modulo m     ON m.id = pe.modulo_id
       WHERE pp.tenant_id = p_tenant_id
         AND (m.codigo || ':' || pe.acao::text) = ANY (v_acao.concede)
      ON CONFLICT (tenant_id, perfil_id, permissao_id) DO NOTHING;
      v_cnt := v_cnt + 1;
    END IF;
  END LOOP;
  RETURN v_cnt;
END;
$function$;

REVOKE ALL ON FUNCTION public.fn_seed_permissoes_acoes_operacao(uuid) FROM public, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.fn_seed_permissoes_acoes_operacao(uuid) TO service_role;

COMMIT;
