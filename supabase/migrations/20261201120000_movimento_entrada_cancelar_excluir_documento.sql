-- 01/12/2026 · Movimento de Entrada › "Cancelar movimento e excluir documento"
--
-- Numa única transação: cancela o movimento de entrada e exclui (status 99) todos os
-- documentos de entrada (NFs) vinculados a ele, liberando a NF para ser reimportada do ERP.
-- Só vale para movimento SEM produto armazenado.
--
-- Hoje isso exigia dois passos em telas diferentes (Cancelar movimento → Documentos de
-- Entrada › Excluir) e o cancelamento só aceitava GERADO/LIBERADO sem execução. Aqui a ação
-- também cobre movimento em conferência, conferido, com divergência ou liberado para
-- armazenagem, desde que nada tenha sido armazenado.
--
-- Regras (decididas só no banco, por _fn_mov_entrada_canc_excl_analise):
--   · Bloqueia se há produto armazenado: status ARMAZENAGEM_PARCIAL/ARMAZENADO/EXPORTADO,
--     qtd_armazenada > 0 em algum item, entrada no ledger (estoque_movimento tipo 1) de algum
--     item, ou HU do movimento já armazenada/expedida/desmontada.
--   · Bloqueia se há tarefa em execução (EM_ANDAMENTO, PAUSADA, COLETA_PENDENTE) ou HU em trânsito.
--   · Bloqueia se a NF está em cancelamento pelo ERP (status 8) ou já cancelada (9),
--     ou se a NF também está em outro movimento ativo.
--   · Conferência não gera estoque (estoque só entra na armazenagem), então cancelar um
--     movimento conferido não mexe em estoque_geral nem em estoque_movimento.
--
-- O que a ação faz:
--   · execuções só atribuídas → CANCELADA; tarefas abertas → CANCELADA (o gatilho encerra as
--     atribuições; cancelado_origem = CANCELAR_MOVIMENTO_EXCLUIR_DOCUMENTO). Tarefas já
--     concluídas ficam como estão (histórico e LMS).
--   · itens → CANCELADO; HUs Abertas/Fechadas do movimento → DESCARTADA (evento em hu_evento).
--   · movimento → CANCELADO (o retorno ao ERP entrada.movimento_cancelado dispara como no
--     cancelamento atual, se houver fluxo ativo).
--   · cada NF → ocorrência EXCLUSAO_DOCUMENTO com o motivo, status 99 + excluido_em/por,
--     motivo_exclusao_id, observacao_exclusao (o gatilho grava integracao.documento_evento_log)
--     e remoção do integracao.id_map (permite reimportar) — igual a fn_excluir_documento_entrada.
--
-- Permissão: nova ação web.atividades.movimentos.cancelar-excluir-documento (EXECUTE),
-- concedida na criação a quem já pode "Cancelar movimento".
--
-- Reversão: supabase/rollback/20261201_movimento_entrada_cancelar_excluir_documento_reverter.sql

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
-- Devolve o retrato do movimento e os bloqueios. Usada pela prévia e pela execução
-- (que a chama de novo depois de travar as linhas). NULL = movimento não encontrado.
CREATE OR REPLACE FUNCTION public._fn_mov_entrada_canc_excl_analise(p_tenant_id uuid, p_movimento_entrada_id uuid)
RETURNS jsonb
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path TO 'public'
AS $function$
DECLARE
  v_mov            record;
  v_bloq           jsonb := '[]'::jsonb;
  v_docs           jsonb;
  v_itens          record;
  v_tem_estoque    boolean;
  v_hu_armazenada  text;
  v_hu_transito    text;
  v_hus_descartar  integer;
  v_operadores     text;
  v_tarefas        integer;
  v_doc_cancel     text;
  v_doc_outro      text;
  v_docs_integr    integer;
BEGIN
  SELECT me.id, me.numero_movimento, me.status::text AS status
    INTO v_mov
    FROM public.movimento_entrada me
   WHERE me.id = p_movimento_entrada_id AND me.tenant_id = p_tenant_id;
  IF NOT FOUND THEN RETURN NULL; END IF;

  -- Documentos vinculados
  SELECT coalesce(jsonb_agg(jsonb_build_object(
           'id', de.id, 'numero_nota', de.numero_nota, 'parceiro', pa.razaosocial,
           'status', de.status, 'integracao_estado', de.integracao_estado)
           ORDER BY de.numero_nota), '[]'::jsonb),
         count(*) FILTER (WHERE de.integracao_estado = 'integrado')
    INTO v_docs, v_docs_integr
    FROM public.movimento_entrada_documento med
    JOIN public.documento_entrada de ON de.id = med.documento_entrada_id AND de.tenant_id = p_tenant_id
    LEFT JOIN public.parceiro pa ON pa.id = de.parceiro_id
   WHERE med.movimento_entrada_id = v_mov.id AND med.tenant_id = p_tenant_id
     AND de.status <> 99;

  -- Itens
  SELECT count(*)                                                   AS itens,
         count(*) FILTER (WHERE coalesce(mei.qtd_conferida, 0) > 0) AS itens_conferidos,
         coalesce(sum(mei.qtd_conferida), 0)                        AS qtd_conferida,
         coalesce(sum(mei.qtd_armazenada), 0)                       AS qtd_armazenada
    INTO v_itens
    FROM public.movimento_entrada_item mei
   WHERE mei.movimento_entrada_id = v_mov.id AND mei.tenant_id = p_tenant_id;

  -- Entrada de estoque (ledger) originada por algum item do movimento
  SELECT EXISTS (
    SELECT 1
      FROM public.movimento_entrada_item mei
      JOIN public.estoque_movimento em
        ON em.tenant_id = p_tenant_id AND em.produto_id = mei.produto_id
       AND em.documento_origem_id = mei.id::text
       AND em.tipo_documento_origem = 'MOVIMENTO_ENTRADA_ITEM' AND em.tipo_movimento = 1
     WHERE mei.movimento_entrada_id = v_mov.id AND mei.tenant_id = p_tenant_id)
    INTO v_tem_estoque;

  -- HUs do movimento
  SELECT string_agg(h.codigo_hu, ', ' ORDER BY h.codigo_hu) FILTER (WHERE h.status::text IN ('ARMAZENADA', 'EXPEDIDA', 'DESMONTADA')),
         string_agg(h.codigo_hu, ', ' ORDER BY h.codigo_hu) FILTER (WHERE h.status::text = 'EM_TRANSITO'),
         count(*) FILTER (WHERE h.status::text IN ('ABERTA', 'FECHADA'))
    INTO v_hu_armazenada, v_hu_transito, v_hus_descartar
    FROM public.hu h
   WHERE h.tenant_id = p_tenant_id AND h.movimento_entrada_id = v_mov.id AND h.id <> public.hu_padrao();

  -- Tarefas abertas e execuções em andamento
  SELECT count(*) FILTER (WHERE t.status::text NOT IN ('CONCLUIDA', 'CANCELADA', 'AUDITADA'))
    INTO v_tarefas
    FROM public.tarefa t
   WHERE t.tenant_id = p_tenant_id AND t.tipo_documento_origem = 'MOVIMENTO_ENTRADA_ITEM'
     AND t.id_documento_origem IN (SELECT mei.id FROM public.movimento_entrada_item mei
                                    WHERE mei.movimento_entrada_id = v_mov.id AND mei.tenant_id = p_tenant_id);

  SELECT string_agg(DISTINCT coalesce(u.nome, 'operador sem nome'), ', ')
    INTO v_operadores
    FROM public.tarefa t
    JOIN public.tarefa_execucao te ON te.tarefa_id = t.id
    LEFT JOIN public.usuario u ON u.id = te.usuario_id
   WHERE t.tenant_id = p_tenant_id AND t.tipo_documento_origem = 'MOVIMENTO_ENTRADA_ITEM'
     AND t.id_documento_origem IN (SELECT mei.id FROM public.movimento_entrada_item mei
                                    WHERE mei.movimento_entrada_id = v_mov.id AND mei.tenant_id = p_tenant_id)
     AND te.status::text IN ('EM_ANDAMENTO', 'PAUSADA', 'COLETA_PENDENTE');

  -- NFs em cancelamento pelo ERP e NFs também em outro movimento ativo
  SELECT string_agg(de.numero_nota::text, ', ' ORDER BY de.numero_nota)
    INTO v_doc_cancel
    FROM public.movimento_entrada_documento med
    JOIN public.documento_entrada de ON de.id = med.documento_entrada_id AND de.tenant_id = p_tenant_id
   WHERE med.movimento_entrada_id = v_mov.id AND med.tenant_id = p_tenant_id AND de.status IN (8, 9);

  SELECT string_agg(DISTINCT format('NF %s no movimento #%s', de.numero_nota, me2.numero_movimento), '; ')
    INTO v_doc_outro
    FROM public.movimento_entrada_documento med
    JOIN public.movimento_entrada_documento med2
      ON med2.documento_entrada_id = med.documento_entrada_id AND med2.movimento_entrada_id <> med.movimento_entrada_id
    JOIN public.movimento_entrada me2 ON me2.id = med2.movimento_entrada_id AND me2.tenant_id = p_tenant_id
                                     AND me2.status::text <> 'CANCELADO'
    JOIN public.documento_entrada de ON de.id = med.documento_entrada_id AND de.status <> 99
   WHERE med.movimento_entrada_id = v_mov.id AND med.tenant_id = p_tenant_id;

  -- Bloqueios (o primeiro é o que a execução devolve)
  IF v_mov.status = 'CANCELADO' THEN
    v_bloq := v_bloq || jsonb_build_object('codigo', 'CANC_EXCL_MOVIMENTO_CANCELADO',
      'mensagem', 'O movimento já está cancelado.');
  ELSIF v_mov.status IN ('ARMAZENAGEM_PARCIAL', 'ARMAZENADO', 'EXPORTADO')
        OR v_itens.qtd_armazenada > 0 OR v_tem_estoque OR v_hu_armazenada IS NOT NULL THEN
    v_bloq := v_bloq || jsonb_build_object('codigo', 'CANC_EXCL_PRODUTO_ARMAZENADO',
      'mensagem', 'Este movimento já tem produto armazenado. A ação só vale para movimentos sem armazenagem.');
  END IF;

  IF v_operadores IS NOT NULL THEN
    v_bloq := v_bloq || jsonb_build_object('codigo', 'CANC_EXCL_EXECUCAO_EM_ANDAMENTO',
      'mensagem', format('Há tarefa em execução com: %s. Peça para sair da etapa e tente de novo.', v_operadores));
  END IF;

  IF v_hu_transito IS NOT NULL THEN
    v_bloq := v_bloq || jsonb_build_object('codigo', 'CANC_EXCL_EXECUCAO_EM_ANDAMENTO',
      'mensagem', format('HU em trânsito para armazenagem: %s. Conclua ou devolva a HU e tente de novo.', v_hu_transito));
  END IF;

  IF jsonb_array_length(v_docs) = 0 AND v_mov.status <> 'CANCELADO' THEN
    v_bloq := v_bloq || jsonb_build_object('codigo', 'CANC_EXCL_SEM_DOCUMENTO',
      'mensagem', 'O movimento não tem documento para excluir. Use Cancelar movimento.');
  END IF;

  IF v_doc_cancel IS NOT NULL THEN
    v_bloq := v_bloq || jsonb_build_object('codigo', 'CANC_EXCL_DOCUMENTO_EM_CANCELAMENTO',
      'mensagem', format('A NF %s está em cancelamento pelo ERP. Aguarde o fim do cancelamento.', v_doc_cancel));
  END IF;

  IF v_doc_outro IS NOT NULL THEN
    v_bloq := v_bloq || jsonb_build_object('codigo', 'CANC_EXCL_DOCUMENTO_EM_OUTRO_MOVIMENTO',
      'mensagem', format('Documento também vinculado a outro movimento ativo (%s). Remova a NF de um dos movimentos antes.', v_doc_outro));
  END IF;

  RETURN jsonb_build_object(
    'movimento_entrada_id', v_mov.id,
    'numero_movimento',     v_mov.numero_movimento,
    'status',               v_mov.status,
    'pode',                 jsonb_array_length(v_bloq) = 0,
    'bloqueios',            v_bloq,
    'documentos',           v_docs,
    'resumo', jsonb_build_object(
      'itens',                v_itens.itens,
      'itens_conferidos',     v_itens.itens_conferidos,
      'qtd_conferida',        v_itens.qtd_conferida,
      'tarefas_a_cancelar',   v_tarefas,
      'hus_a_descartar',      v_hus_descartar,
      'documentos_integrados', v_docs_integr));
END;
$function$;

REVOKE ALL ON FUNCTION public._fn_mov_entrada_canc_excl_analise(uuid, uuid) FROM public, anon, authenticated;
GRANT EXECUTE ON FUNCTION public._fn_mov_entrada_canc_excl_analise(uuid, uuid) TO service_role;

-- ───────────────────────────── 3. Prévia (somente leitura) ─────────────────────────────
CREATE OR REPLACE FUNCTION public.rpc_movimento_entrada_cancelar_excluir_previa(p_movimento_entrada_id uuid)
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
  PERFORM public._fn_exigir_acao('rpc_movimento_entrada_cancelar_excluir_previa',
    ARRAY['web.atividades.movimentos.cancelar-excluir-documento:EXECUTE'], 'cancelar o movimento e excluir o documento');

  v_analise := public._fn_mov_entrada_canc_excl_analise(v_tenant, p_movimento_entrada_id);
  IF v_analise IS NULL THEN
    RAISE EXCEPTION USING ERRCODE = 'P0001', MESSAGE = jsonb_build_object('codigo', 'CANC_EXCL_MOVIMENTO_NAO_ENCONTRADO', 'mensagem', 'Movimento não encontrado.')::text;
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

REVOKE ALL ON FUNCTION public.rpc_movimento_entrada_cancelar_excluir_previa(uuid) FROM public, anon;
GRANT EXECUTE ON FUNCTION public.rpc_movimento_entrada_cancelar_excluir_previa(uuid) TO authenticated, service_role;

-- ───────────────────────────── 4. Execução (atômica) ─────────────────────────────
CREATE OR REPLACE FUNCTION public.rpc_movimento_entrada_cancelar_excluir(
  p_movimento_entrada_id uuid,
  p_motivo_ocorrencia_id uuid,
  p_observacao text DEFAULT NULL)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public'
AS $function$
DECLARE
  v_tenant   uuid := public.get_current_tenant();
  v_usuario  uuid;
  v_obs      text := nullif(btrim(p_observacao), '');
  v_motivo   record;
  v_mov      record;
  v_analise  jsonb;
  v_doc      record;
  v_hu       record;
  v_ocorr    jsonb;
  v_docs_out jsonb := '[]'::jsonb;
  v_execs    integer := 0;
  v_tarefas  integer := 0;
  v_hus      integer := 0;
  v_texto    text;
BEGIN
  IF v_tenant IS NULL THEN
    RAISE EXCEPTION USING ERRCODE = 'P0001', MESSAGE = jsonb_build_object('codigo', 'SESSAO_SEM_TENANT', 'mensagem', 'Sessão sem empresa válida. Entre novamente.')::text;
  END IF;
  PERFORM public._fn_exigir_acao('rpc_movimento_entrada_cancelar_excluir',
    ARRAY['web.atividades.movimentos.cancelar-excluir-documento:EXECUTE'], 'cancelar o movimento e excluir o documento');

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

  -- Trava o movimento, as tarefas, os itens e os documentos (nessa ordem) antes de decidir:
  -- quem estiver concluindo uma armazenagem agora termina antes ou espera esta transação.
  SELECT me.id, me.numero_movimento
    INTO v_mov
    FROM public.movimento_entrada me
   WHERE me.id = p_movimento_entrada_id AND me.tenant_id = v_tenant
     FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION USING ERRCODE = 'P0001', MESSAGE = jsonb_build_object('codigo', 'CANC_EXCL_MOVIMENTO_NAO_ENCONTRADO', 'mensagem', 'Movimento não encontrado.')::text;
  END IF;

  PERFORM 1 FROM public.tarefa t
   WHERE t.tenant_id = v_tenant AND t.tipo_documento_origem = 'MOVIMENTO_ENTRADA_ITEM'
     AND t.id_documento_origem IN (SELECT mei.id FROM public.movimento_entrada_item mei
                                    WHERE mei.movimento_entrada_id = v_mov.id AND mei.tenant_id = v_tenant)
   ORDER BY t.id FOR UPDATE;

  PERFORM 1 FROM public.movimento_entrada_item mei
   WHERE mei.movimento_entrada_id = v_mov.id AND mei.tenant_id = v_tenant
   ORDER BY mei.id FOR UPDATE;

  PERFORM 1 FROM public.documento_entrada de
   WHERE de.tenant_id = v_tenant
     AND de.id IN (SELECT med.documento_entrada_id FROM public.movimento_entrada_documento med
                    WHERE med.movimento_entrada_id = v_mov.id AND med.tenant_id = v_tenant)
   ORDER BY de.id FOR UPDATE;

  v_analise := public._fn_mov_entrada_canc_excl_analise(v_tenant, v_mov.id);
  IF jsonb_array_length(v_analise -> 'bloqueios') > 0 THEN
    RAISE EXCEPTION USING ERRCODE = 'P0001', MESSAGE = (v_analise -> 'bloqueios' -> 0)::text;
  END IF;

  PERFORM set_config('app.cancelamento_origem', 'CANCELAR_MOVIMENTO_EXCLUIR_DOCUMENTO', true);
  v_texto := format('Movimento #%s cancelado e NF excluída. Motivo: %s.', v_mov.numero_movimento, v_motivo.descricao)
             || coalesce(' ' || v_obs, '');

  -- Execuções só atribuídas (ninguém começou) e tarefas abertas
  UPDATE public.tarefa_execucao te
     SET status = 'CANCELADA'
    FROM public.tarefa t
   WHERE te.tarefa_id = t.id AND te.tenant_id = v_tenant AND t.tenant_id = v_tenant
     AND t.tipo_documento_origem = 'MOVIMENTO_ENTRADA_ITEM'
     AND t.id_documento_origem IN (SELECT mei.id FROM public.movimento_entrada_item mei
                                    WHERE mei.movimento_entrada_id = v_mov.id AND mei.tenant_id = v_tenant)
     AND te.status::text = 'ATRIBUIDA';
  GET DIAGNOSTICS v_execs = ROW_COUNT;

  UPDATE public.tarefa t
     SET status = 'CANCELADA'
   WHERE t.tenant_id = v_tenant AND t.tipo_documento_origem = 'MOVIMENTO_ENTRADA_ITEM'
     AND t.id_documento_origem IN (SELECT mei.id FROM public.movimento_entrada_item mei
                                    WHERE mei.movimento_entrada_id = v_mov.id AND mei.tenant_id = v_tenant)
     AND t.status::text NOT IN ('CONCLUIDA', 'CANCELADA', 'AUDITADA');
  GET DIAGNOSTICS v_tarefas = ROW_COUNT;

  UPDATE public.movimento_entrada_item
     SET status_item_movimento = 'CANCELADO'
   WHERE tenant_id = v_tenant AND movimento_entrada_id = v_mov.id;

  -- HUs Abertas/Fechadas do movimento (sem estoque: armazenadas já bloquearam acima)
  FOR v_hu IN
    SELECT h.id, h.status::text AS status
      FROM public.hu h
     WHERE h.tenant_id = v_tenant AND h.movimento_entrada_id = v_mov.id
       AND h.id <> public.hu_padrao() AND h.status::text IN ('ABERTA', 'FECHADA')
     ORDER BY h.id
       FOR UPDATE
  LOOP
    UPDATE public.hu
       SET status = 'DESCARTADA', disponibilidade = 'DESCARTADA', ativo = false,
           encerrada_em = now(), updated_by = v_usuario
     WHERE id = v_hu.id;
    PERFORM public._fn_hu_evento(
      p_tenant     := v_tenant,
      p_hu         := v_hu.id,
      p_evento     := 'DESCARTADA',
      p_de         := v_hu.status,
      p_para       := 'DESCARTADA',
      p_usuario    := v_usuario,
      p_observacao := v_texto,
      p_dados      := jsonb_build_object('origem', 'CANCELAR_MOVIMENTO_EXCLUIR_DOCUMENTO', 'movimento_entrada_id', v_mov.id),
      p_motivo     := p_motivo_ocorrencia_id);
    v_hus := v_hus + 1;
  END LOOP;

  -- Movimento (dispara entrada.movimento_cancelado no retorno ao ERP, como o cancelamento atual)
  UPDATE public.movimento_entrada
     SET status = 'CANCELADO'
   WHERE id = v_mov.id AND tenant_id = v_tenant;

  -- Documentos: mesma exclusão de fn_excluir_documento_entrada
  FOR v_doc IN
    SELECT de.id, de.numero_nota, de.empresa_id, de.armazem_id
      FROM public.documento_entrada de
      JOIN public.movimento_entrada_documento med ON med.documento_entrada_id = de.id
     WHERE med.movimento_entrada_id = v_mov.id AND med.tenant_id = v_tenant
       AND de.tenant_id = v_tenant AND de.status <> 99
     ORDER BY de.numero_nota
  LOOP
    v_ocorr := public.registrar_ocorrencia_operacional(
      p_tenant_id             := v_tenant,
      p_empresa_id            := v_doc.empresa_id,
      p_armazem_id            := v_doc.armazem_id,
      p_etapa_ocorrencia      := 'EXCLUSAO',
      p_tipo_ocorrencia       := 'EXCLUSAO_DOCUMENTO',
      p_motivo_ocorrencia_id  := p_motivo_ocorrencia_id,
      p_produto_id            := NULL,
      p_endereco_id           := NULL,
      p_tarefa_id             := NULL,
      p_tarefa_execucao_id    := NULL,
      p_documento_origem_id   := v_doc.id,
      p_tipo_documento_origem := 'DOCUMENTO_ENTRADA',
      p_usuario_criador_id    := v_usuario,
      p_usuario_causador_id   := v_usuario,
      p_quantidade_esperada   := 0,
      p_quantidade_real       := 0,
      p_lote                  := NULL,
      p_validade              := NULL,
      p_observacao            := format('Exclusão da NF %s com o cancelamento do movimento #%s.', v_doc.numero_nota, v_mov.numero_movimento)
                                 || coalesce(' ' || v_obs, ''),
      p_prioridade            := NULL,
      p_categoria             := 'CORRETIVA');

    UPDATE public.documento_entrada
       SET status              = 99,
           excluido_em         = now(),
           excluido_por        = v_usuario,
           motivo_exclusao_id  = p_motivo_ocorrencia_id,
           observacao_exclusao = format('Cancelamento do movimento #%s.', v_mov.numero_movimento) || coalesce(' ' || v_obs, '')
     WHERE id = v_doc.id AND tenant_id = v_tenant;

    -- Libera a reimportação do ERP
    DELETE FROM integracao.id_map
     WHERE tenant_id = v_tenant AND entidade = 'documento_entrada' AND id_interno = v_doc.id;

    v_docs_out := v_docs_out || jsonb_build_object(
      'documento_entrada_id', v_doc.id,
      'numero_nota',          v_doc.numero_nota,
      'ocorrencia_id',        v_ocorr ->> 'ocorrencia_id',
      'numero_ocorrencia',    v_ocorr ->> 'numero_ocorrencia');
  END LOOP;

  RETURN jsonb_build_object(
    'sucesso',  true,
    'codigo',   'MOVIMENTO_CANCELADO_DOCUMENTOS_EXCLUIDOS',
    'mensagem', format('Movimento #%s cancelado e %s NF excluída(s).', v_mov.numero_movimento, jsonb_array_length(v_docs_out)),
    'dados', jsonb_build_object(
      'movimento_entrada_id', v_mov.id,
      'numero_movimento',     v_mov.numero_movimento,
      'status_anterior',      v_analise ->> 'status',
      'documentos',           v_docs_out,
      'tarefas_canceladas',   v_tarefas,
      'execucoes_canceladas', v_execs,
      'hus_descartadas',      v_hus));
END;
$function$;

REVOKE ALL ON FUNCTION public.rpc_movimento_entrada_cancelar_excluir(uuid, uuid, text) FROM public, anon;
GRANT EXECUTE ON FUNCTION public.rpc_movimento_entrada_cancelar_excluir(uuid, uuid, text) TO authenticated, service_role;
