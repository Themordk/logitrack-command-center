-- Reversão da Onda 2 do inventário (migrations 20261129170000 … 20261129170500).
-- Uma transação. Devolve as nove funções à definição guardada em
-- integracao.bkp_funcao_definicao (estado da Onda 1), reabre as três funções
-- fechadas para o usuário logado e remove o que a Onda 2 criou.
-- Fica: o valor CANCELADO do enum (Postgres não remove valor de enum) e os
-- inventários já cancelados, que continuam CANCELADO (a Onda 1 não tem saída
-- desse status). A coluna armazem_config.inventario_prazo_alerta_dias e a
-- permissão "Inventário · Supervisão" ficam sem uso (remova à parte se quiser).
-- Ajustes de estoque feitos nesse período continuam no estoque e no ledger.

BEGIN;

-- 1) Funções novas
DROP FUNCTION IF EXISTS public.rpc_inventario_zerar_nao_contados(uuid, integer, text, text, integer, integer, integer, integer);

-- 2) Funções trocadas: volta ao que estava antes da Onda 2
DO $do$
DECLARE r record; n int := 0;
BEGIN
  FOR r IN SELECT DISTINCT ON (funcao) funcao, definicao
             FROM integracao.bkp_funcao_definicao
            WHERE motivo = 'Antes de inventario_onda2'
            ORDER BY funcao, criado_em DESC LOOP
    EXECUTE r.definicao;
    n := n + 1;
  END LOOP;
  IF n <> 9 THEN
    RAISE EXCEPTION 'Reversão: esperadas 9 definições guardadas, encontradas %', n;
  END IF;
END
$do$;
-- (pg_get_functiondef guarda SECURITY INVOKER/DEFINER: trg_tarefa_execucao_estoque e
--  tg_inventario_validar_status voltam como estavam)

-- 3) Lista de inventários como antes (sem dias em aberto nem alerta de prazo)
DROP VIEW IF EXISTS public.vw_inventario_lista;
CREATE VIEW public.vw_inventario_lista WITH (security_invoker = true) AS
 SELECT i.id, i.tenant_id, i.empresa_id, i.armazem_id, i.numero_inventario, i.tipo_inventario,
    i.descricao, i.status, i.criado_em, i.criado_por, i.total_itens, i.total_divergencias,
    i.acuracidade, i.origem, i.tipo_execucao, i.observacao, u.login AS criado_por_nome
   FROM inventario i
     LEFT JOIN usuario u ON u.id = i.criado_por
  WHERE i.tenant_id = get_current_tenant();
GRANT SELECT, INSERT, UPDATE, DELETE, TRUNCATE, REFERENCES, TRIGGER ON public.vw_inventario_lista TO anon, authenticated, service_role;

-- 4) Funções auxiliares
DROP FUNCTION IF EXISTS public._fn_inventario_contexto_acao(text);
DROP FUNCTION IF EXISTS public._fn_inventario_itens_ajustados(uuid, uuid);
DROP FUNCTION IF EXISTS public._fn_inventario_fechar(uuid, uuid, uuid);
DROP FUNCTION IF EXISTS public._fn_inventario_cancelar_tarefas(uuid, uuid, text);
DROP FUNCTION IF EXISTS public._fn_inventario_cobertura_geral(uuid, uuid);
DROP FUNCTION IF EXISTS public._fn_inventario_aberto_no_armazem(uuid, uuid, uuid, boolean);
DROP FUNCTION IF EXISTS public._fn_inventario_par_em_outro(uuid, uuid, uuid, uuid);
DROP FUNCTION IF EXISTS public.fn_seed_permissao_inventario_supervisao(uuid);

-- 5) Histórico: volta a aceitar só os eventos da Onda 1
DELETE FROM public.inventario_evento WHERE evento = 'ZERADOS_EM_LOTE';
ALTER TABLE public.inventario_evento DROP CONSTRAINT IF EXISTS inventario_evento_evento_check;
ALTER TABLE public.inventario_evento ADD CONSTRAINT inventario_evento_evento_check
  CHECK (evento IN ('STATUS_ALTERADO', 'DIVERGENCIA_RESOLVIDA'));

-- 6) Reabre as três funções como estavam
GRANT EXECUTE ON FUNCTION public.processar_movimento_estoque(uuid) TO authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.fn_inventario_finalizar_conferencia_endereco(uuid, uuid, uuid, numeric, text, date, date, uuid, uuid) TO authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.fn_criar_inventario(uuid, uuid, uuid, uuid, text, enum_tipo_inventario, enum_execucao_inventario, uuid, uuid, uuid, uuid, integer, uuid) TO authenticated, service_role;

NOTIFY pgrst, 'reload schema';
COMMIT;
