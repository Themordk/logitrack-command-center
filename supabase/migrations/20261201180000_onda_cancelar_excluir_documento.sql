-- 01/12/2026 · Ondas de Carregamento › "Cancelar onda e excluir pedidos"
--
-- Numa única transação: cancela a onda (movimento de saída) e exclui (status 99) todos os
-- pedidos (documento_saida) dela, liberando o pedido para ser reimportado do ERP.
-- Só vale para onda CRIADA ou LIBERADO e sem item separado. Mesmo desenho da ação da entrada
-- (20261201120000_movimento_entrada_cancelar_excluir_documento.sql).
--
-- Regras (decididas só no banco, por _fn_onda_canc_excl_analise):
--   · Status da onda tem de ser CRIADA ou LIBERADO.
--   · Bloqueia se há item separado: qtd_separada > 0, execução de separação (SEP/SEP-AUT)
--     concluída ou com coleta pendente com quantidade > 0, ou saída/transferência no ledger
--     (estoque_movimento) de algum item da onda que não foi estornada. Onda com separação
--     limpa ("Limpar separação" estorna a saída, tipo 99) não bloqueia.
--   · Bloqueia se há execução em andamento, pausada ou com coleta pendente.
--   · Bloqueia se a onda está numa carga ativa (EM_MONTAGEM, LIBERADA, EM_CARREGAMENTO),
--     se algum volume da onda já foi expedido, se algum pedido está cancelado (9) ou
--     também está em outra onda ativa.
--   · Corte não conta como separação: a ação segue e o registro do corte fica como histórico.
--   · Não há reserva gravada em estoque_geral: o saldo comprometido são as tarefas de
--     separação abertas; cancelá-las libera o saldo.
--
-- O que a ação faz:
--   · execuções só atribuídas → CANCELADA; tarefas abertas → CANCELADA (o gatilho encerra as
--     atribuições e recalcula as quantidades do item; cancelado_origem =
--     CANCELAR_ONDA_EXCLUIR_DOCUMENTO). Tarefas já concluídas (ex.: corte) ficam como estão.
--   · itens → CANCELADO.
--   · volumes da onda → cancelados como fn_cancelar_volume_expedicao (cópia em
--     volume_expedicao_cancelado com o motivo, jobs de impressão pendentes cancelados, volume
--     removido da tabela ativa), sem exigir a permissão de Volumes: a autorização é a desta ação.
--   · onda → CANCELADA (o retorno ao ERP saida.onda_cancelada dispara como no cancelamento atual).
--   · cada pedido → ocorrência EXCLUSAO_DOCUMENTO com o motivo, status 99 + excluido_em/por,
--     motivo_exclusao_id, observacao_exclusao (gatilho grava integracao.documento_evento_log) e
--     remoção do integracao.id_map — igual a fn_excluir_documento_entrada/saida. A situação do
--     pedido (S2) passa a 'excluido' pelos gatilhos existentes.
--
-- Permissão: nova ação web.atividades.mov-saida.cancelar-excluir-documento (EXECUTE),
-- concedida na criação a quem já pode "Cancelar onda".
--
-- Reversão: supabase/rollback/20261201_onda_cancelar_excluir_documento_reverter.sql

-- ───────────────────────────── 1. Permissão da ação (seed) ─────────────────────────────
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
      ('web.atividades.movimentos',   'cancelar-excluir-documento', 'Movimento de Entrada · Cancelar movimento e excluir documento', ARRAY['web.atividades.movimentos.cancelar:EXECUTE']),
      ('web.atividades.mov-saida',    'liberar',                 'Ondas · Liberar para separação',                       ARRAY['web.atividades.mov-saida:READ']),
      ('web.atividades.mov-saida',    'retirar',                 'Ondas · Retirar da separação',                         ARRAY['web.atividades.mov-saida:READ']),
      ('web.atividades.mov-saida',    'cancelar',                'Ondas · Cancelar onda',                                ARRAY['web.atividades.mov-saida:READ']),
      ('web.atividades.mov-saida',    'cancelar-excluir-documento', 'Ondas · Cancelar onda e excluir pedidos',         ARRAY['web.atividades.mov-saida.cancelar:EXECUTE']),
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

-- Cria a ação nova em todos os tenants (as existentes não mudam: ON CONFLICT DO NOTHING).
DO $$
DECLARE v_t uuid;
BEGIN
  FOR v_t IN SELECT id FROM public.tenant LOOP
    PERFORM public.fn_seed_permissoes_acoes_operacao(v_t);
  END LOOP;
END $$;

-- ───────────────────────────── 2. Análise (regra única) ─────────────────────────────
-- Retrato da onda e bloqueios. Usada pela prévia e pela execução (que a chama de novo
-- depois de travar as linhas). NULL = onda não encontrada.
CREATE OR REPLACE FUNCTION public._fn_onda_canc_excl_analise(p_tenant_id uuid, p_movimento_saida_id uuid)
RETURNS jsonb
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path TO 'public'
AS $function$
DECLARE
  v_onda           record;
  v_bloq           jsonb := '[]'::jsonb;
  v_docs           jsonb;
  v_docs_integr    integer;
  v_itens          record;
  v_exec_sep       boolean;
  v_tem_estoque    boolean;
  v_operadores     text;
  v_tarefas        integer;
  v_volumes        jsonb;
  v_vol_expedido   text;
  v_carga          text;
  v_doc_cancel     text;
  v_doc_outra      text;
BEGIN
  SELECT ms.id, ms.numero_onda, ms.status::text AS status
    INTO v_onda
    FROM public.movimento_saida ms
   WHERE ms.id = p_movimento_saida_id AND ms.tenant_id = p_tenant_id;
  IF NOT FOUND THEN RETURN NULL; END IF;

  -- Pedidos vinculados (os já excluídos ficam fora)
  SELECT coalesce(jsonb_agg(jsonb_build_object(
           'id', ds.id, 'numero_pedido', ds.numero_pedido, 'parceiro', pa.razaosocial,
           'status', ds.status, 'integracao_estado', ds.integracao_estado)
           ORDER BY ds.numero_pedido), '[]'::jsonb),
         count(*) FILTER (WHERE ds.integracao_estado = 'integrado')
    INTO v_docs, v_docs_integr
    FROM public.movimento_saida_documento msd
    JOIN public.documento_saida ds ON ds.id = msd.documento_saida_id AND ds.tenant_id = p_tenant_id
    LEFT JOIN public.parceiro pa ON pa.id = ds.parceiro_id
   WHERE msd.movimento_saida_id = v_onda.id AND msd.tenant_id = p_tenant_id
     AND ds.status <> 99;

  -- Itens
  SELECT count(*)                                                  AS itens,
         count(*) FILTER (WHERE coalesce(msi.qtde_cortada, 0) > 0) AS itens_com_corte,
         coalesce(sum(msi.qtd_separada), 0)                        AS qtd_separada
    INTO v_itens
    FROM public.movimento_saida_item msi
   WHERE msi.movimento_saida_id = v_onda.id AND msi.tenant_id = p_tenant_id;

  -- Separação já executada (quantidade > 0; corte total conclui com 0 e não conta)
  SELECT EXISTS (
    SELECT 1
      FROM public.tarefa t
      JOIN public.tipo_tarefa tt ON tt.id = t.tipo_tarefa_id AND tt.codigo IN ('SEP', 'SEP-AUT')
      JOIN public.tarefa_execucao te ON te.tarefa_id = t.id
     WHERE t.tenant_id = p_tenant_id AND t.tipo_documento_origem = 'MOVIMENTO_SAIDA_ITEM'
       AND t.id_documento_origem IN (SELECT msi.id FROM public.movimento_saida_item msi
                                      WHERE msi.movimento_saida_id = v_onda.id AND msi.tenant_id = p_tenant_id)
       AND te.status::text IN ('CONCLUIDA', 'COLETA_PENDENTE')
       AND coalesce(te.quantidade_executada, 0) > 0)
    INTO v_exec_sep;

  -- Saída ou transferência de estoque originada por algum item da onda (ledger) que ainda não
  -- voltou: "Limpar separação" estorna a saída (tipo 99, estorno_da_execucao_id) e não conta.
  SELECT EXISTS (
    SELECT 1
      FROM public.movimento_saida_item msi
      JOIN public.estoque_movimento em
        ON em.tenant_id = p_tenant_id AND em.produto_id = msi.produto_id
       AND em.documento_origem_id = msi.id::text
       AND em.tipo_documento_origem = 'MOVIMENTO_SAIDA_ITEM'
     WHERE msi.movimento_saida_id = v_onda.id AND msi.tenant_id = p_tenant_id
       AND (em.tarefa_execucao_id IS NULL
            OR public._fn_execucao_saldo_a_estornar(em.tarefa_execucao_id) > 0))
    INTO v_tem_estoque;

  -- Tarefas abertas e execuções em andamento
  SELECT count(*) FILTER (WHERE t.status::text NOT IN ('CONCLUIDA', 'CANCELADA', 'AUDITADA'))
    INTO v_tarefas
    FROM public.tarefa t
   WHERE t.tenant_id = p_tenant_id AND t.tipo_documento_origem = 'MOVIMENTO_SAIDA_ITEM'
     AND t.id_documento_origem IN (SELECT msi.id FROM public.movimento_saida_item msi
                                    WHERE msi.movimento_saida_id = v_onda.id AND msi.tenant_id = p_tenant_id);

  SELECT string_agg(DISTINCT coalesce(u.nome, 'operador sem nome'), ', ')
    INTO v_operadores
    FROM public.tarefa t
    JOIN public.tarefa_execucao te ON te.tarefa_id = t.id
    LEFT JOIN public.usuario u ON u.id = te.usuario_id
   WHERE t.tenant_id = p_tenant_id AND t.tipo_documento_origem = 'MOVIMENTO_SAIDA_ITEM'
     AND t.id_documento_origem IN (SELECT msi.id FROM public.movimento_saida_item msi
                                    WHERE msi.movimento_saida_id = v_onda.id AND msi.tenant_id = p_tenant_id)
     AND te.status::text IN ('EM_ANDAMENTO', 'PAUSADA', 'COLETA_PENDENTE');

  -- Volumes
  SELECT coalesce(jsonb_agg(ve.codigo_volume ORDER BY ve.numero_volume, ve.codigo_volume)
                    FILTER (WHERE ve.status::text <> 'EXPEDIDO'), '[]'::jsonb),
         string_agg(ve.codigo_volume, ', ' ORDER BY ve.codigo_volume) FILTER (WHERE ve.status::text = 'EXPEDIDO')
    INTO v_volumes, v_vol_expedido
    FROM public.volume_expedicao ve
   WHERE ve.tenant_id = p_tenant_id AND ve.movimento_saida_id = v_onda.id;

  -- Carga ativa
  SELECT string_agg(DISTINCT '#' || c.numero_carga::text, ', ')
    INTO v_carga
    FROM public.carga_documento cd
    JOIN public.carga c ON c.id = cd.carga_id
   WHERE cd.movimento_saida_id = v_onda.id AND cd.ativo
     AND c.status::text IN ('EM_MONTAGEM', 'LIBERADA', 'EM_CARREGAMENTO');

  -- Pedidos cancelados e pedidos também em outra onda ativa
  SELECT string_agg(ds.numero_pedido::text, ', ' ORDER BY ds.numero_pedido)
    INTO v_doc_cancel
    FROM public.movimento_saida_documento msd
    JOIN public.documento_saida ds ON ds.id = msd.documento_saida_id AND ds.tenant_id = p_tenant_id
   WHERE msd.movimento_saida_id = v_onda.id AND msd.tenant_id = p_tenant_id AND ds.status = 9;

  SELECT string_agg(DISTINCT format('pedido %s na onda #%s', ds.numero_pedido, ms2.numero_onda), '; ')
    INTO v_doc_outra
    FROM public.movimento_saida_documento msd
    JOIN public.movimento_saida_documento msd2
      ON msd2.documento_saida_id = msd.documento_saida_id AND msd2.movimento_saida_id <> msd.movimento_saida_id
    JOIN public.movimento_saida ms2 ON ms2.id = msd2.movimento_saida_id AND ms2.tenant_id = p_tenant_id
                                   AND ms2.status::text <> 'CANCELADA'
    JOIN public.documento_saida ds ON ds.id = msd.documento_saida_id AND ds.status <> 99
   WHERE msd.movimento_saida_id = v_onda.id AND msd.tenant_id = p_tenant_id;

  -- Bloqueios (o primeiro é o que a execução devolve)
  IF v_onda.status = 'CANCELADA' THEN
    v_bloq := v_bloq || jsonb_build_object('codigo', 'CANC_EXCL_ONDA_CANCELADA',
      'mensagem', 'A onda já está cancelada.');
  ELSIF v_onda.status NOT IN ('CRIADA', 'LIBERADO') THEN
    v_bloq := v_bloq || jsonb_build_object('codigo', 'CANC_EXCL_ONDA_STATUS',
      'mensagem', 'A separação desta onda já começou. A ação só vale para onda Criada ou Liberada.');
  ELSIF v_itens.qtd_separada > 0 OR v_exec_sep OR v_tem_estoque THEN
    v_bloq := v_bloq || jsonb_build_object('codigo', 'CANC_EXCL_ONDA_ITEM_SEPARADO',
      'mensagem', 'Esta onda já tem item separado. A ação só vale para onda sem separação.');
  END IF;

  IF v_operadores IS NOT NULL THEN
    v_bloq := v_bloq || jsonb_build_object('codigo', 'CANC_EXCL_EXECUCAO_EM_ANDAMENTO',
      'mensagem', format('Há tarefa em execução com: %s. Peça para sair da etapa e tente de novo.', v_operadores));
  END IF;

  IF v_carga IS NOT NULL THEN
    v_bloq := v_bloq || jsonb_build_object('codigo', 'CANC_EXCL_ONDA_EM_CARGA',
      'mensagem', format('A onda está na carga %s. Remova a onda da carga antes.', v_carga));
  END IF;

  IF v_vol_expedido IS NOT NULL THEN
    v_bloq := v_bloq || jsonb_build_object('codigo', 'CANC_EXCL_VOLUME_EXPEDIDO',
      'mensagem', format('Volume já expedido: %s.', v_vol_expedido));
  END IF;

  IF jsonb_array_length(v_docs) = 0 AND v_onda.status <> 'CANCELADA' THEN
    v_bloq := v_bloq || jsonb_build_object('codigo', 'CANC_EXCL_SEM_DOCUMENTO',
      'mensagem', 'A onda não tem pedido para excluir. Use Cancelar onda.');
  END IF;

  IF v_doc_cancel IS NOT NULL THEN
    v_bloq := v_bloq || jsonb_build_object('codigo', 'CANC_EXCL_DOCUMENTO_EM_CANCELAMENTO',
      'mensagem', format('O pedido %s já foi cancelado pelo ERP. Use Cancelar onda.', v_doc_cancel));
  END IF;

  IF v_doc_outra IS NOT NULL THEN
    v_bloq := v_bloq || jsonb_build_object('codigo', 'CANC_EXCL_DOCUMENTO_EM_OUTRO_MOVIMENTO',
      'mensagem', format('Pedido também vinculado a outra onda ativa (%s). Remova o pedido de uma das ondas antes.', v_doc_outra));
  END IF;

  RETURN jsonb_build_object(
    'movimento_saida_id', v_onda.id,
    'numero_onda',        v_onda.numero_onda,
    'status',             v_onda.status,
    'pode',               jsonb_array_length(v_bloq) = 0,
    'bloqueios',          v_bloq,
    'documentos',         v_docs,
    'volumes',            v_volumes,
    'resumo', jsonb_build_object(
      'itens',                 v_itens.itens,
      'itens_com_corte',       v_itens.itens_com_corte,
      'tarefas_a_cancelar',    v_tarefas,
      'volumes_a_cancelar',    jsonb_array_length(v_volumes),
      'documentos_integrados', v_docs_integr));
END;
$function$;

REVOKE ALL ON FUNCTION public._fn_onda_canc_excl_analise(uuid, uuid) FROM public, anon, authenticated;
GRANT EXECUTE ON FUNCTION public._fn_onda_canc_excl_analise(uuid, uuid) TO service_role;

-- ───────────────────────────── 3. Prévia (somente leitura) ─────────────────────────────
CREATE OR REPLACE FUNCTION public.rpc_onda_cancelar_excluir_previa(p_movimento_saida_id uuid)
RETURNS jsonb
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path TO 'public'
AS $function$
DECLARE
  v_tenant  uuid := public.get_current_tenant();
  v_analise jsonb;
  v_motivos jsonb;
BEGIN
  IF v_tenant IS NULL THEN
    RAISE EXCEPTION USING ERRCODE = 'P0001', MESSAGE = jsonb_build_object('codigo', 'SESSAO_SEM_TENANT', 'mensagem', 'Sessão sem empresa válida. Entre novamente.')::text;
  END IF;
  PERFORM public._fn_exigir_acao('rpc_onda_cancelar_excluir_previa',
    ARRAY['web.atividades.mov-saida.cancelar-excluir-documento:EXECUTE'], 'cancelar a onda e excluir os pedidos');

  v_analise := public._fn_onda_canc_excl_analise(v_tenant, p_movimento_saida_id);
  IF v_analise IS NULL THEN
    RAISE EXCEPTION USING ERRCODE = 'P0001', MESSAGE = jsonb_build_object('codigo', 'CANC_EXCL_ONDA_NAO_ENCONTRADA', 'mensagem', 'Onda não encontrada.')::text;
  END IF;

  -- Motivos de exclusão (sem nenhum, os de OUTROS — mesma regra da exclusão de documento)
  SELECT coalesce(jsonb_agg(jsonb_build_object('id', mo.id, 'descricao', mo.descricao,
                                               'exige_observacao', coalesce(mo.exige_observacao, false))
                            ORDER BY mo.descricao), '[]'::jsonb)
    INTO v_motivos
    FROM public.motivo_ocorrencia mo
   WHERE mo.tenant_id = v_tenant AND mo.ativo AND mo.etapa_ocorrencia = 'EXCLUSAO';
  IF jsonb_array_length(v_motivos) = 0 THEN
    SELECT coalesce(jsonb_agg(jsonb_build_object('id', mo.id, 'descricao', mo.descricao,
                                                 'exige_observacao', coalesce(mo.exige_observacao, false))
                              ORDER BY mo.descricao), '[]'::jsonb)
      INTO v_motivos
      FROM public.motivo_ocorrencia mo
     WHERE mo.tenant_id = v_tenant AND mo.ativo AND mo.etapa_ocorrencia = 'OUTROS';
  END IF;

  RETURN v_analise || jsonb_build_object('motivos', v_motivos);
END;
$function$;

REVOKE ALL ON FUNCTION public.rpc_onda_cancelar_excluir_previa(uuid) FROM public, anon;
GRANT EXECUTE ON FUNCTION public.rpc_onda_cancelar_excluir_previa(uuid) TO authenticated, service_role;

-- ───────────────────────────── 4. Execução (atômica) ─────────────────────────────
CREATE OR REPLACE FUNCTION public.rpc_onda_cancelar_excluir(
  p_movimento_saida_id uuid,
  p_motivo_ocorrencia_id uuid,
  p_observacao text DEFAULT NULL)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public'
AS $function$
DECLARE
  v_tenant     uuid := public.get_current_tenant();
  v_usuario    uuid;
  v_obs        text := nullif(btrim(p_observacao), '');
  v_motivo     record;
  v_onda       record;
  v_analise    jsonb;
  v_doc        record;
  v_vol        record;
  v_snap       jsonb;
  v_ocorr      jsonb;
  v_docs_out   jsonb := '[]'::jsonb;
  v_ocorr_doc  jsonb := '{}'::jsonb;
  v_execs      integer := 0;
  v_tarefas    integer := 0;
  v_vols       integer := 0;
  v_jobs       integer := 0;
  v_n          integer;
  v_texto      text;
BEGIN
  IF v_tenant IS NULL THEN
    RAISE EXCEPTION USING ERRCODE = 'P0001', MESSAGE = jsonb_build_object('codigo', 'SESSAO_SEM_TENANT', 'mensagem', 'Sessão sem empresa válida. Entre novamente.')::text;
  END IF;
  PERFORM public._fn_exigir_acao('rpc_onda_cancelar_excluir',
    ARRAY['web.atividades.mov-saida.cancelar-excluir-documento:EXECUTE'], 'cancelar a onda e excluir os pedidos');

  SELECT u.id INTO v_usuario
    FROM public.usuario u
   WHERE u.auth_user_id = auth.uid() AND u.tenant_id = v_tenant;

  -- Motivo
  IF p_motivo_ocorrencia_id IS NULL THEN
    RAISE EXCEPTION USING ERRCODE = 'P0001', MESSAGE = jsonb_build_object('codigo', 'CANC_EXCL_MOTIVO_OBRIGATORIO', 'mensagem', 'Selecione o motivo da exclusão.')::text;
  END IF;
  SELECT mo.id, mo.descricao, coalesce(mo.exige_observacao, false) AS exige_observacao
    INTO v_motivo
    FROM public.motivo_ocorrencia mo
   WHERE mo.id = p_motivo_ocorrencia_id AND mo.tenant_id = v_tenant AND mo.ativo;
  IF NOT FOUND THEN
    RAISE EXCEPTION USING ERRCODE = 'P0001', MESSAGE = jsonb_build_object('codigo', 'CANC_EXCL_MOTIVO_INVALIDO', 'mensagem', 'O motivo selecionado não está mais ativo. Escolha outro.')::text;
  END IF;
  IF v_motivo.exige_observacao AND v_obs IS NULL THEN
    RAISE EXCEPTION USING ERRCODE = 'P0001', MESSAGE = jsonb_build_object('codigo', 'CANC_EXCL_OBSERVACAO_OBRIGATORIA', 'mensagem', 'Este motivo exige observação. Descreva o que aconteceu.')::text;
  END IF;

  -- Trava a onda, as tarefas, os itens, os pedidos e os volumes (nessa ordem) antes de decidir:
  -- quem estiver concluindo uma separação agora termina antes ou espera esta transação.
  SELECT ms.id, ms.numero_onda
    INTO v_onda
    FROM public.movimento_saida ms
   WHERE ms.id = p_movimento_saida_id AND ms.tenant_id = v_tenant
     FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION USING ERRCODE = 'P0001', MESSAGE = jsonb_build_object('codigo', 'CANC_EXCL_ONDA_NAO_ENCONTRADA', 'mensagem', 'Onda não encontrada.')::text;
  END IF;

  PERFORM 1 FROM public.tarefa t
   WHERE t.tenant_id = v_tenant AND t.tipo_documento_origem = 'MOVIMENTO_SAIDA_ITEM'
     AND t.id_documento_origem IN (SELECT msi.id FROM public.movimento_saida_item msi
                                    WHERE msi.movimento_saida_id = v_onda.id AND msi.tenant_id = v_tenant)
   ORDER BY t.id FOR UPDATE;

  PERFORM 1 FROM public.movimento_saida_item msi
   WHERE msi.movimento_saida_id = v_onda.id AND msi.tenant_id = v_tenant
   ORDER BY msi.id FOR UPDATE;

  PERFORM 1 FROM public.documento_saida ds
   WHERE ds.tenant_id = v_tenant
     AND ds.id IN (SELECT msd.documento_saida_id FROM public.movimento_saida_documento msd
                    WHERE msd.movimento_saida_id = v_onda.id AND msd.tenant_id = v_tenant)
   ORDER BY ds.id FOR UPDATE;

  PERFORM 1 FROM public.volume_expedicao ve
   WHERE ve.tenant_id = v_tenant AND ve.movimento_saida_id = v_onda.id
   ORDER BY ve.id FOR UPDATE;

  v_analise := public._fn_onda_canc_excl_analise(v_tenant, v_onda.id);
  IF jsonb_array_length(v_analise -> 'bloqueios') > 0 THEN
    RAISE EXCEPTION USING ERRCODE = 'P0001', MESSAGE = (v_analise -> 'bloqueios' -> 0)::text;
  END IF;

  PERFORM set_config('app.cancelamento_origem', 'CANCELAR_ONDA_EXCLUIR_DOCUMENTO', true);
  v_texto := format('Onda #%s cancelada e pedidos excluídos. Motivo: %s.', v_onda.numero_onda, v_motivo.descricao)
             || coalesce(' ' || v_obs, '');

  -- Execuções só atribuídas (ninguém começou) e tarefas abertas.
  -- Tarefas antes dos itens: o gatilho recalcula as quantidades do item ao cancelar a tarefa.
  UPDATE public.tarefa_execucao te
     SET status = 'CANCELADA'
    FROM public.tarefa t
   WHERE te.tarefa_id = t.id AND te.tenant_id = v_tenant AND t.tenant_id = v_tenant
     AND t.tipo_documento_origem = 'MOVIMENTO_SAIDA_ITEM'
     AND t.id_documento_origem IN (SELECT msi.id FROM public.movimento_saida_item msi
                                    WHERE msi.movimento_saida_id = v_onda.id AND msi.tenant_id = v_tenant)
     AND te.status::text = 'ATRIBUIDA';
  GET DIAGNOSTICS v_execs = ROW_COUNT;

  UPDATE public.tarefa t
     SET status = 'CANCELADA'
   WHERE t.tenant_id = v_tenant AND t.tipo_documento_origem = 'MOVIMENTO_SAIDA_ITEM'
     AND t.id_documento_origem IN (SELECT msi.id FROM public.movimento_saida_item msi
                                    WHERE msi.movimento_saida_id = v_onda.id AND msi.tenant_id = v_tenant)
     AND t.status::text NOT IN ('CONCLUIDA', 'CANCELADA', 'AUDITADA');
  GET DIAGNOSTICS v_tarefas = ROW_COUNT;

  UPDATE public.movimento_saida_item
     SET status = 'CANCELADO'
   WHERE tenant_id = v_tenant AND movimento_saida_id = v_onda.id;

  -- Volumes: mesma baixa de fn_cancelar_volume_expedicao (expedidos já bloquearam acima)
  FOR v_vol IN
    SELECT ve.*
      FROM public.volume_expedicao ve
     WHERE ve.tenant_id = v_tenant AND ve.movimento_saida_id = v_onda.id
     ORDER BY ve.numero_volume, ve.codigo_volume
  LOOP
    SELECT to_jsonb(v) INTO v_snap FROM public.vw_volume_expedicao_lista v WHERE v.id = v_vol.id;

    INSERT INTO public.volume_expedicao_cancelado (id, tenant_id, empresa_id, movimento_saida_id, documento_saida_id,
           codigo_volume, numero_volume, status_anterior, dados, motivo, cancelado_por)
    VALUES (v_vol.id, v_vol.tenant_id, v_vol.empresa_id, v_vol.movimento_saida_id, v_vol.documento_saida_id,
           v_vol.codigo_volume, v_vol.numero_volume, v_vol.status::text,
           coalesce(v_snap, '{}'::jsonb) || jsonb_build_object('origem', 'CANCELAR_ONDA_EXCLUIR_DOCUMENTO'),
           v_texto, v_usuario);

    UPDATE public.fila_impressao
       SET status = 'CANCELADO', cancelado_em = now(), cancelado_por = v_usuario, erro_mensagem = 'Volume cancelado'
     WHERE tipo_documento_origem = 'volume_expedicao' AND documento_origem_id = v_vol.id
       AND status IN ('PENDENTE', 'ERRO', 'REIMPRESSAO');
    GET DIAGNOSTICS v_n = ROW_COUNT;
    v_jobs := v_jobs + v_n;

    DELETE FROM public.volume_expedicao WHERE id = v_vol.id AND tenant_id = v_tenant;
    v_vols := v_vols + 1;
  END LOOP;

  -- Onda (dispara saida.onda_cancelada no retorno ao ERP, como o cancelamento atual)
  UPDATE public.movimento_saida
     SET status = 'CANCELADA'
   WHERE id = v_onda.id AND tenant_id = v_tenant;

  -- Pedidos: mesma exclusão de fn_excluir_documento_saida
  FOR v_doc IN
    SELECT ds.id, ds.numero_pedido, ds.empresa_id
      FROM public.documento_saida ds
      JOIN public.movimento_saida_documento msd ON msd.documento_saida_id = ds.id
     WHERE msd.movimento_saida_id = v_onda.id AND msd.tenant_id = v_tenant
       AND ds.tenant_id = v_tenant AND ds.status <> 99
     ORDER BY ds.numero_pedido
  LOOP
    v_ocorr := public.registrar_ocorrencia_operacional(
      p_tenant_id             := v_tenant,
      p_empresa_id            := v_doc.empresa_id,
      p_armazem_id            := NULL,
      p_etapa_ocorrencia      := 'EXCLUSAO',
      p_tipo_ocorrencia       := 'EXCLUSAO_DOCUMENTO',
      p_motivo_ocorrencia_id  := p_motivo_ocorrencia_id,
      p_produto_id            := NULL,
      p_endereco_id           := NULL,
      p_tarefa_id             := NULL,
      p_tarefa_execucao_id    := NULL,
      p_documento_origem_id   := v_doc.id,
      p_tipo_documento_origem := 'DOCUMENTO_SAIDA',
      p_usuario_criador_id    := v_usuario,
      p_usuario_causador_id   := v_usuario,
      p_quantidade_esperada   := 0,
      p_quantidade_real       := 0,
      p_lote                  := NULL,
      p_validade              := NULL,
      p_observacao            := format('Exclusão do pedido %s com o cancelamento da onda #%s.', v_doc.numero_pedido, v_onda.numero_onda)
                                 || coalesce(' ' || v_obs, ''),
      p_prioridade            := NULL,
      p_categoria             := 'CORRETIVA');

    UPDATE public.documento_saida
       SET status              = 99,
           excluido_em         = now(),
           excluido_por        = v_usuario,
           motivo_exclusao_id  = p_motivo_ocorrencia_id,
           observacao_exclusao = format('Cancelamento da onda #%s.', v_onda.numero_onda) || coalesce(' ' || v_obs, '')
     WHERE id = v_doc.id AND tenant_id = v_tenant;

    -- Libera a reimportação do ERP
    DELETE FROM integracao.id_map
     WHERE tenant_id = v_tenant AND entidade = 'documento_saida' AND id_interno = v_doc.id;

    v_ocorr_doc := v_ocorr_doc || jsonb_build_object(v_doc.id::text, v_ocorr ->> 'ocorrencia_id');
    v_docs_out := v_docs_out || jsonb_build_object(
      'documento_saida_id', v_doc.id,
      'numero_pedido',      v_doc.numero_pedido,
      'ocorrencia_id',      v_ocorr ->> 'ocorrencia_id',
      'numero_ocorrencia',  v_ocorr ->> 'numero_ocorrencia');
  END LOOP;

  -- Volumes cancelados apontam para a ocorrência do pedido deles
  UPDATE public.volume_expedicao_cancelado vc
     SET ocorrencia_id = (v_ocorr_doc ->> vc.documento_saida_id::text)::uuid
   WHERE vc.tenant_id = v_tenant AND vc.movimento_saida_id = v_onda.id
     AND vc.ocorrencia_id IS NULL AND vc.documento_saida_id IS NOT NULL
     AND v_ocorr_doc ? vc.documento_saida_id::text
     AND vc.dados ->> 'origem' = 'CANCELAR_ONDA_EXCLUIR_DOCUMENTO';

  RETURN jsonb_build_object(
    'sucesso',  true,
    'codigo',   'ONDA_CANCELADA_DOCUMENTOS_EXCLUIDOS',
    'mensagem', format('Onda #%s cancelada e %s pedido(s) excluído(s).', v_onda.numero_onda, jsonb_array_length(v_docs_out)),
    'dados', jsonb_build_object(
      'movimento_saida_id',   v_onda.id,
      'numero_onda',          v_onda.numero_onda,
      'status_anterior',      v_analise ->> 'status',
      'documentos',           v_docs_out,
      'tarefas_canceladas',   v_tarefas,
      'execucoes_canceladas', v_execs,
      'volumes_cancelados',   v_vols,
      'jobs_cancelados',      v_jobs));
END;
$function$;

REVOKE ALL ON FUNCTION public.rpc_onda_cancelar_excluir(uuid, uuid, text) FROM public, anon;
GRANT EXECUTE ON FUNCTION public.rpc_onda_cancelar_excluir(uuid, uuid, text) TO authenticated, service_role;
