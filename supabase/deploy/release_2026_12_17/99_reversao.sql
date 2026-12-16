-- Release 17/12/2026 · reversão. Cada bloco é independente: reverta só o bloco que deu problema.
-- Sempre volte o FRONTEND antes (revert do merge na main), para nenhuma tela chamar RPC que deixou de existir.
-- Os corpos antigos das funções vêm da foto da Fase 0 (deploy_rel_20261217.funcao), tirada em produção logo antes.

-- ════════════════════ Bloco C · Movimentos do pulmão ════════════════════
-- Antes, confira (todas precisam dar 0; se não, encerre ou cancele as ordens pela tela primeiro):
--   SELECT count(*) FROM public.ordem_movimentacao_tarefa WHERE etapa IN ('AGUARDANDO', 'EM_MOVIMENTO');
--   SELECT count(*) FROM public.abast_reserva WHERE ativa AND tipo = 'MOVIMENTO';
--   SELECT count(*) FROM public.hu WHERE disponibilidade::text = 'EM_MOVIMENTO'
--      AND id IN (SELECT hu_origem_id FROM public.ordem_movimentacao_tarefa);
-- Não volta (fica sem uso, sem efeito): valor AVULSO do enum, coluna estoque_movimento.hu_destino_id (ledger imutável),
-- tipos de tarefa MOV-* e permissões (dados), eventos novos aceitos em hu_evento, HUs criadas e estoque já movimentado (fatos).
BEGIN;
SELECT cron.unschedule('mov-reconciliar-hu') WHERE EXISTS (SELECT 1 FROM cron.job WHERE jobname = 'mov-reconciliar-hu');
SELECT cron.unschedule('mov-hu-em-movimento') WHERE EXISTS (SELECT 1 FROM cron.job WHERE jobname = 'mov-hu-em-movimento');

-- RPCs e funções novas
DROP FUNCTION IF EXISTS public.rpc_coletor_mov_ler_origem(uuid, text);
DROP FUNCTION IF EXISTS public.rpc_coletor_mov_destinos(uuid, text, uuid, uuid, jsonb);
DROP FUNCTION IF EXISTS public.rpc_coletor_mov_conferir_destino(uuid, text, uuid, text, uuid, jsonb, text);
DROP FUNCTION IF EXISTS public.rpc_coletor_mov_hu(uuid, text, uuid, text, uuid);
DROP FUNCTION IF EXISTS public.rpc_coletor_mov_paletizar(uuid, jsonb, text, text, uuid);
DROP FUNCTION IF EXISTS public.rpc_coletor_mov_tirar_parte(uuid, jsonb, text, text, text, text, uuid, text, boolean, uuid);
DROP FUNCTION IF EXISTS public.rpc_coletor_mov_juntar(uuid, text, boolean, uuid);
DROP FUNCTION IF EXISTS public.rpc_coletor_mov_desfazer(uuid, uuid);
DROP FUNCTION IF EXISTS public.rpc_coletor_abast_avulso(uuid, jsonb, text, boolean, uuid);
DROP FUNCTION IF EXISTS public.rpc_coletor_mov_tarefas_listar(uuid);
DROP FUNCTION IF EXISTS public.rpc_coletor_mov_tarefa_assumir(uuid);
DROP FUNCTION IF EXISTS public.rpc_coletor_mov_tarefa_sair(uuid);
DROP FUNCTION IF EXISTS public.rpc_coletor_mov_tarefa_coletar(uuid, text);
DROP FUNCTION IF EXISTS public.rpc_coletor_mov_tarefa_entregar(uuid, text, text, boolean, uuid);
DROP FUNCTION IF EXISTS public.rpc_movimentacao_consolidacao_sugerir(uuid, jsonb);
DROP FUNCTION IF EXISTS public.rpc_movimentacao_ocupacao_resumo(uuid);
DROP FUNCTION IF EXISTS public.rpc_movimentacao_gerar(uuid, text, jsonb, uuid, uuid, text, text, text);
DROP FUNCTION IF EXISTS public.rpc_movimentacao_painel(uuid, text, integer, integer);
DROP FUNCTION IF EXISTS public.rpc_movimentacao_detalhe(uuid);
DROP FUNCTION IF EXISTS public.rpc_movimentacao_cancelar(uuid, text, uuid);
DROP FUNCTION IF EXISTS public.rpc_movimentacao_cancelar_tarefa(uuid, text);
DROP FUNCTION IF EXISTS public.rpc_movimentacao_hu_devolver_origem(uuid, text);
DROP FUNCTION IF EXISTS public.rpc_movimentacao_operadores();
DROP FUNCTION IF EXISTS public.rpc_movimentacao_indicadores(uuid, date, date);
DROP FUNCTION IF EXISTS public.rpc_armazem_config_obter(uuid);
DROP FUNCTION IF EXISTS public.rpc_armazem_config_impacto(uuid, jsonb);
DROP FUNCTION IF EXISTS public.rpc_armazem_config_salvar(uuid, jsonb, uuid);
DROP FUNCTION IF EXISTS public.rpc_armazem_config_historico(uuid, integer);
DROP FUNCTION IF EXISTS public.cron_mov_hu_em_movimento();
DROP FUNCTION IF EXISTS public.cron_mov_reconciliar_hu();
DROP FUNCTION IF EXISTS public._fn_mov_consolidacao_grupos(uuid, uuid);
DROP FUNCTION IF EXISTS public._fn_mov_ordem_tarefa_encerrar(uuid, uuid, text, text);
DROP FUNCTION IF EXISTS public._fn_mov_ordem_recalcular(uuid);
DROP FUNCTION IF EXISTS public._fn_mov_hu_ocupacao_pct(uuid, uuid);
DROP FUNCTION IF EXISTS public._fn_mov_conteudo(uuid, uuid, uuid);
DROP FUNCTION IF EXISTS public._fn_mov_hu_criar(uuid, uuid, uuid, uuid, text, text, uuid, text);
DROP FUNCTION IF EXISTS public._fn_mov_regra_motivo(jsonb, uuid, uuid, text);
DROP FUNCTION IF EXISTS public._fn_mov_itens_conferir(uuid, uuid, jsonb);
DROP FUNCTION IF EXISTS public._fn_mov_hu(uuid, uuid, uuid, uuid, uuid, text, text, uuid, uuid, uuid);
DROP FUNCTION IF EXISTS public._fn_mov_hu_reconciliar(uuid);
DROP FUNCTION IF EXISTS public._fn_mov_linha(uuid, uuid, uuid, numeric, uuid, uuid, boolean, uuid);
DROP FUNCTION IF EXISTS public._fn_mov_validar_destino(uuid, uuid, uuid, jsonb);
DROP FUNCTION IF EXISTS public._fn_mov_pendencias(uuid, uuid[], uuid[], boolean, uuid);
DROP FUNCTION IF EXISTS public._fn_mov_criar_tarefa(uuid, uuid, uuid, text, uuid, numeric, uuid, uuid, uuid, text, uuid, text);
DROP FUNCTION IF EXISTS public._fn_mov_hu_item_creditar(uuid, uuid, uuid, text, date, date, numeric, uuid, uuid);
DROP FUNCTION IF EXISTS public._fn_mov_erro_json(text, text);
DROP FUNCTION IF EXISTS public._fn_mov_falha(text, text, jsonb);
DROP FUNCTION IF EXISTS public._fn_mov_op_gravar(uuid, uuid, text, uuid, uuid, jsonb);
DROP FUNCTION IF EXISTS public._fn_mov_op_ler(uuid, uuid);
DROP FUNCTION IF EXISTS public._fn_mov_contexto(text[]);
DROP FUNCTION IF EXISTS public._fn_armazem_config_impacto(uuid, uuid, jsonb);
DROP FUNCTION IF EXISTS public._fn_armazem_config_validar(uuid, uuid, jsonb);
DROP FUNCTION IF EXISTS public._fn_armazem_config_valores(uuid, uuid);
DROP FUNCTION IF EXISTS public._fn_armazem_config_campos();
DROP FUNCTION IF EXISTS public._fn_armazem_config_catalogo();

-- Funções que existiam antes voltam ao corpo de produção (rpc_transferencia_confirmar, fn_pme_creditar_estoque_destino,
-- rpc_hu_juntar/_dividir/_detalhe, as seis do picking, rpc_coletor_abast_devolver/_opcoes, _fn_armz_pulmao_candidatos,
-- _fn_armz_pulmao_avaliar, _fn_armz_sugerir_pulmao, fn_provisionar_tenant_completo)
DO $$
DECLARE r record;
BEGIN
  FOR r IN SELECT assinatura, definicao FROM deploy_rel_20261217.funcao
            WHERE assinatura <> 'public.rpc_coletor_hu_consulta(text)' LOOP
    EXECUTE r.definicao;
  END LOOP;
END $$;

-- Só depois do snapshot (as funções antigas não usam mais estas)
DROP FUNCTION IF EXISTS public._fn_hu_aceita(uuid, uuid, uuid, jsonb);
DROP FUNCTION IF EXISTS public._fn_pulmao_mistura(uuid, uuid, uuid, jsonb, uuid);
DROP FUNCTION IF EXISTS public._fn_hu_itens_json(uuid);
DROP FUNCTION IF EXISTS public._fn_mistura_mensagem(text, text);
DROP FUNCTION IF EXISTS public._fn_mistura_codigo(jsonb, jsonb, jsonb);
DROP FUNCTION IF EXISTS public._fn_armazem_regras(uuid, uuid);
DROP FUNCTION IF EXISTS public.fn_seed_tipos_tarefa_mov_pulmao(uuid);
DROP FUNCTION IF EXISTS public.fn_seed_permissoes_mov_pulmao(uuid);

-- Tabelas novas
DROP TABLE IF EXISTS public.ordem_movimentacao_tarefa;
DROP TABLE IF EXISTS public.ordem_movimentacao;
DROP TABLE IF EXISTS public.mov_operacao;
DROP TABLE IF EXISTS public.armazem_config_evento;

-- Regras por escopo: só a de picking existia antes
DELETE FROM public.regra_armazenagem WHERE escopo <> 'PICKING';
ALTER TABLE public.regra_armazenagem DROP CONSTRAINT IF EXISTS regra_armazenagem_uq_armazem_escopo;
ALTER TABLE public.regra_armazenagem ADD CONSTRAINT regra_armazenagem_uq_armazem UNIQUE (tenant_id, armazem_id);
ALTER TABLE public.regra_armazenagem DROP COLUMN IF EXISTS escopo;

-- Configurações novas do armazém
ALTER TABLE public.armazem_config DROP CONSTRAINT IF EXISTS ck_armazem_config_pulmao;
ALTER TABLE public.armazem_config
  DROP COLUMN IF EXISTS pulmao_controle_hu, DROP COLUMN IF EXISTS pulmao_solto_ocupa_posicao, DROP COLUMN IF EXISTS pulmao_excesso_pallet,
  DROP COLUMN IF EXISTS pulmao_exigir_medidas, DROP COLUMN IF EXISTS pulmao_priorizar_perto_picking, DROP COLUMN IF EXISTS pulmao_reserva_destino_min,
  DROP COLUMN IF EXISTS consolidacao_ocupacao_max_pct, DROP COLUMN IF EXISTS consolidacao_hu_fica, DROP COLUMN IF EXISTS mov_destino_diferente,
  DROP COLUMN IF EXISTS mov_avulso, DROP COLUMN IF EXISTS mov_exige_motivo, DROP COLUMN IF EXISTS mov_fefo_descida_avulsa,
  DROP COLUMN IF EXISTS mov_prazo_hu_em_movimento_min;
COMMIT;
-- Fora de transação (um comando por vez):
DROP INDEX CONCURRENTLY IF EXISTS public.ix_estoque_movimento_end_origem_criado;
DROP INDEX CONCURRENTLY IF EXISTS public.ix_estoque_movimento_end_destino_criado;
DROP INDEX CONCURRENTLY IF EXISTS public.ix_estoque_movimento_hu_criado;

-- ════════════════════ Bloco B · Consulta de HU ════════════════════
BEGIN;
DROP FUNCTION IF EXISTS public.rpc_coletor_hu_verificar_local_lido(uuid, text);
DO $$ BEGIN
  EXECUTE (SELECT definicao FROM deploy_rel_20261217.funcao WHERE assinatura = 'public.rpc_coletor_hu_consulta(text)');
END $$;
COMMIT;

-- ════════════════════ Bloco A · Histórico de movimentações ════════════════════
-- A RPC antiga (rpc_historico_movimento_com_saldo) não foi alterada: o frontend antigo volta a funcionar sozinho.
DROP FUNCTION IF EXISTS public.rpc_relatorio_historico_movimentos(date, date, text, text, uuid, smallint, uuid, integer, integer, integer, integer);
-- Fora de transação:
DROP INDEX CONCURRENTLY IF EXISTS public.ix_estoque_movimento_lote_criado;
