-- =====================================================================
-- 2026-11-29 · Inventário · Onda 2 (4/6) · Escopo sem sobreposição (ponto 8)
--
-- Antes: nada impedia o mesmo endereço × SKU em dois inventários de atualização
-- abertos (produção: 41 pares entre os inventários 73 e 76); cada um ajusta o
-- saldo por conta própria.
-- Agora, só para inventário de ATUALIZAÇÃO (auditoria não mexe no estoque):
--   • criar: recusa GERAL com outro inventário de atualização aberto no armazém,
--     e recusa os demais tipos com GERAL aberto ou com endereço × SKU elegível já
--     em outro inventário aberto → INVENTARIO_SOBREPOSTO (número, total, amostra);
--   • gerar tarefas: a mesma checagem (pega o caso de dois inventários criados
--     antes da primeira geração);
--   • contagem livre do GERAL: recusa o par que está em outro inventário aberto.
-- Criar e gerar seguram uma trava por armazém durante a checagem.
-- Corpos iguais aos atuais (criar e gerar = produção; contagem livre = Onda 1),
-- mais o bloco marcado "Onda 2 (ponto 8)".
-- Reversão: supabase/deploy/inventario_onda2/99_reversao.sql
-- =====================================================================

CREATE OR REPLACE FUNCTION public.fn_criar_inventario_v2(p_tenant_id uuid, p_empresa_id uuid, p_armazem_id uuid, p_usuario_id uuid, p_descricao text, p_tipo_inventario enum_tipo_inventario, p_tipo_execucao enum_execucao_inventario, p_bloquear_movimentacao boolean DEFAULT true, p_data_planejada date DEFAULT NULL::date, p_zona_atividade_id uuid DEFAULT NULL::uuid, p_endereco_id uuid DEFAULT NULL::uuid, p_produto_id uuid DEFAULT NULL::uuid, p_grupo_produto_id uuid DEFAULT NULL::uuid, p_criterio_selecao enum_criterio_selecao_inventario DEFAULT NULL::enum_criterio_selecao_inventario, p_curva enum_curva DEFAULT NULL::enum_curva, p_max_enderecos_dia integer DEFAULT NULL::integer, p_priorizar_picking boolean DEFAULT false, p_data_inicio_analise date DEFAULT NULL::date, p_data_fim_analise date DEFAULT NULL::date)
 RETURNS json
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
DECLARE
  v_inventario_id uuid;
  v_considerar_saldo boolean;
  v_status_inicial public.enum_status_inventario;
  v_bloquear boolean;
  v_proximo_passo text;
  v_auth_tenant uuid;
  v_conflito bigint;
  v_qtd_conflito integer;
  v_amostra json;
BEGIN
  v_auth_tenant := public.get_current_tenant();
  IF auth.uid() IS NULL OR v_auth_tenant IS NULL OR v_auth_tenant <> p_tenant_id THEN
    RETURN json_build_object('sucesso', false, 'codigo', 'CONTEXTO_TENANT_INVALIDO');
  END IF;
  IF NOT EXISTS (SELECT 1 FROM public.empresa e WHERE e.id=p_empresa_id AND e.tenant_id=p_tenant_id AND e.ativo=true) THEN
    RETURN json_build_object('sucesso', false, 'codigo', 'EMPRESA_INVALIDA');
  END IF;
  IF NOT EXISTS (SELECT 1 FROM public.armazem a WHERE a.id=p_armazem_id AND a.tenant_id=p_tenant_id AND a.empresa_id=p_empresa_id AND a.ativo=true) THEN
    RETURN json_build_object('sucesso', false, 'codigo', 'ARMAZEM_INVALIDO');
  END IF;
  IF p_usuario_id IS NULL OR NOT EXISTS (
    SELECT 1 FROM public.usuario u
    WHERE u.id=p_usuario_id AND u.auth_user_id=auth.uid()
      AND u.tenant_id=p_tenant_id AND u.empresa_id=p_empresa_id AND u.ativo=true
  ) THEN
    RETURN json_build_object('sucesso', false, 'codigo', 'USUARIO_INVALIDO');
  END IF;
  IF NOT EXISTS (
    SELECT 1 FROM public.inventario_tipo_tarefa itt
    JOIN public.tipo_tarefa tt ON tt.id=itt.tipo_tarefa_id
    WHERE itt.tenant_id=p_tenant_id AND itt.tipo_execucao=p_tipo_execucao
      AND tt.tenant_id=p_tenant_id AND tt.ativo=true
  ) THEN
    RETURN json_build_object('sucesso', false, 'codigo', 'TIPO_TAREFA_NAO_CONFIGURADO');
  END IF;

  IF p_tipo_inventario='ZONA' AND p_zona_atividade_id IS NULL THEN RETURN json_build_object('sucesso',false,'codigo','ESCOPO_ZONA_OBRIGATORIO'); END IF;
  IF p_tipo_inventario='ENDERECO' AND p_endereco_id IS NULL THEN RETURN json_build_object('sucesso',false,'codigo','ESCOPO_ENDERECO_OBRIGATORIO'); END IF;
  IF p_tipo_inventario='PRODUTO' AND p_produto_id IS NULL THEN RETURN json_build_object('sucesso',false,'codigo','ESCOPO_PRODUTO_OBRIGATORIO'); END IF;
  IF p_tipo_inventario='GRUPO_PRODUTO' AND p_grupo_produto_id IS NULL THEN RETURN json_build_object('sucesso',false,'codigo','ESCOPO_GRUPO_OBRIGATORIO'); END IF;

  IF p_tipo_inventario='ROTATIVO' THEN
    IF p_criterio_selecao IS NULL THEN
      RETURN json_build_object('sucesso',false,'codigo','CRITERIO_ROTATIVO_OBRIGATORIO');
    END IF;
    IF p_criterio_selecao NOT IN ('SAIDAS','CORTES','ESTORNOS','DEVOLUCOES') THEN
      RETURN json_build_object('sucesso',false,'codigo','CRITERIO_DESCONTINUADO');
    END IF;
    IF p_data_inicio_analise IS NULL OR p_data_fim_analise IS NULL THEN
      RETURN json_build_object('sucesso',false,'codigo','PERIODO_OBRIGATORIO');
    END IF;
    IF p_data_inicio_analise > p_data_fim_analise THEN
      RETURN json_build_object('sucesso',false,'codigo','PERIODO_INVALIDO');
    END IF;
  END IF;

  IF p_tipo_inventario <> 'GERAL' AND NOT EXISTS (
    SELECT 1 FROM public.fn_inventario_itens_elegiveis(
      p_tenant_id, p_empresa_id, p_armazem_id, p_tipo_inventario,
      p_zona_atividade_id, p_endereco_id, p_produto_id, p_grupo_produto_id,
      CASE WHEN p_tipo_inventario='ROTATIVO' THEN p_criterio_selecao END, NULL,
      p_data_inicio_analise, p_data_fim_analise)
  ) THEN
    RETURN json_build_object('sucesso',false,'codigo','SEM_ITENS_ELEGIVEIS',
      'mensagem','Nenhum endereço com saldo atende aos critérios do inventário.');
  END IF;

  -- Onda 2 (ponto 8): um endereço × SKU só fica em um inventário de ATUALIZAÇÃO aberto por vez
  IF p_tipo_execucao = 'ATUALIZACAO' THEN
    PERFORM pg_advisory_xact_lock(hashtextextended('inventario_escopo:' || p_armazem_id::text, 0));
    IF p_tipo_inventario = 'GERAL' THEN
      v_conflito := public._fn_inventario_aberto_no_armazem(p_tenant_id, p_armazem_id, NULL, false);
      IF v_conflito IS NOT NULL THEN
        RETURN json_build_object('sucesso', false, 'codigo', 'INVENTARIO_SOBREPOSTO',
          'mensagem', format('O inventário nº %s, de atualização, está aberto neste armazém. Finalize, encerre ou cancele esse inventário antes de abrir um geral.', v_conflito),
          'dados', json_build_object('inventario_numero', v_conflito, 'total', NULL));
      END IF;
    ELSE
      v_conflito := public._fn_inventario_aberto_no_armazem(p_tenant_id, p_armazem_id, NULL, true);
      IF v_conflito IS NOT NULL THEN
        RETURN json_build_object('sucesso', false, 'codigo', 'INVENTARIO_SOBREPOSTO',
          'mensagem', format('O inventário geral nº %s está aberto neste armazém e já cobre estes endereços. Finalize, encerre ou cancele o geral antes.', v_conflito),
          'dados', json_build_object('inventario_numero', v_conflito, 'total', NULL));
      END IF;
      WITH conflitos AS (
        SELECT DISTINCT el.endereco_id, el.produto_id, i.numero_inventario AS numero
          FROM public.fn_inventario_itens_elegiveis(
                 p_tenant_id, p_empresa_id, p_armazem_id, p_tipo_inventario,
                 p_zona_atividade_id, p_endereco_id, p_produto_id, p_grupo_produto_id,
                 CASE WHEN p_tipo_inventario='ROTATIVO' THEN p_criterio_selecao END, NULL,
                 p_data_inicio_analise, p_data_fim_analise) el
          JOIN public.tarefa t ON t.tenant_id = p_tenant_id AND t.tipo_documento_origem = 'INVENTARIO'
                              AND t.id_local_origem = el.endereco_id AND t.produto_id = el.produto_id
                              AND t.status <> 'CANCELADA'
          JOIN public.inventario i ON i.id = t.id_documento_origem AND i.tenant_id = p_tenant_id
                                  AND i.tipo_execucao = 'ATUALIZACAO'
                                  AND i.status IN ('CRIADO', 'GERANDO_TAREFAS', 'EM_CONTAGEM', 'AGUARDANDO_RECONTAGEM', 'EM_ANALISE')
      )
      SELECT count(*)::integer,
             (SELECT json_agg(x) FROM (
                SELECT coalesce(e.descricao, e.codigo_endereco::text) AS endereco, p.sku, c2.numero AS inventario
                  FROM conflitos c2
                  JOIN public.endereco e ON e.id = c2.endereco_id
                  JOIN public.produto p ON p.id = c2.produto_id
                 ORDER BY e.descricao, p.sku LIMIT 20) x),
             min(numero)
        INTO v_qtd_conflito, v_amostra, v_conflito
        FROM conflitos;
      IF v_qtd_conflito > 0 THEN
        RETURN json_build_object('sucesso', false, 'codigo', 'INVENTARIO_SOBREPOSTO',
          'mensagem', format('%s endereço × SKU deste inventário já estão no inventário nº %s, ainda aberto. Finalize, encerre ou cancele aquele inventário antes, ou mude o escopo.', v_qtd_conflito, v_conflito),
          'dados', json_build_object('inventario_numero', v_conflito, 'total', v_qtd_conflito, 'amostra', v_amostra));
      END IF;
    END IF;
  END IF;

  v_considerar_saldo := (p_tipo_execucao='ATUALIZACAO');
  IF p_tipo_inventario='GERAL' THEN
    v_status_inicial := 'EM_CONTAGEM'; v_bloquear := false; v_proximo_passo := 'PRONTO';
  ELSE
    v_status_inicial := 'CRIADO'; v_bloquear := p_bloquear_movimentacao; v_proximo_passo := 'fn_gerar_tarefas_inventario';
  END IF;

  INSERT INTO public.inventario (
    tenant_id,empresa_id,armazem_id,descricao,tipo_inventario,tipo_execucao,origem,status,
    criado_por,bloquear_movimentacao,considerar_saldo_atual,data_planejada,zona_atividade_id,
    endereco_id,produto_id,grupo_produto_id,criterio_selecao,curva,max_enderecos_dia,
    priorizar_picking,data_inicio_analise,data_fim_analise,total_itens,cursor_processamento,iniciado_em
  ) VALUES (
    p_tenant_id,p_empresa_id,p_armazem_id,p_descricao,p_tipo_inventario,p_tipo_execucao,'MANUAL',v_status_inicial,
    p_usuario_id,v_bloquear,v_considerar_saldo,p_data_planejada,p_zona_atividade_id,p_endereco_id,
    p_produto_id,p_grupo_produto_id,
    CASE WHEN p_tipo_inventario='ROTATIVO' THEN p_criterio_selecao END,
    NULL,
    p_max_enderecos_dia,p_priorizar_picking,
    CASE WHEN p_tipo_inventario='ROTATIVO' THEN p_data_inicio_analise END,
    CASE WHEN p_tipo_inventario='ROTATIVO' THEN p_data_fim_analise END,
    0,0,now()
  ) RETURNING id INTO v_inventario_id;

  RETURN json_build_object('sucesso',true,'inventario_id',v_inventario_id,'proximo_passo',v_proximo_passo);
END;
$function$
;

CREATE OR REPLACE FUNCTION public.fn_gerar_tarefas_inventario_internal(p_tenant_id uuid, p_inventario_id uuid, p_chunk_size integer DEFAULT 200)
 RETURNS json
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
DECLARE
  v_inv              RECORD;
  v_tipo_tarefa_id   uuid;
  v_distintos_atual  integer := 0;
  v_vagas_enderecos  integer;
  v_total_gerado     integer := 0;
  v_enderecos_gerados integer := 0;
  v_tarefas_existentes integer := 0;
  v_conflito bigint;
  v_qtd_conflito integer;
  v_amostra json;
BEGIN
  SELECT inv.*
    INTO v_inv
    FROM public.inventario inv
   WHERE inv.id = p_inventario_id
     AND inv.tenant_id = p_tenant_id
   FOR UPDATE;

  IF NOT FOUND THEN
    RETURN json_build_object('sucesso', false, 'codigo', 'INVENTARIO_NAO_ENCONTRADO');
  END IF;

  IF v_inv.status NOT IN ('CRIADO', 'GERANDO_TAREFAS') THEN
    RETURN json_build_object('sucesso', false, 'codigo', 'INVENTARIO_STATUS_INVALIDO');
  END IF;

  SELECT itt.tipo_tarefa_id
    INTO v_tipo_tarefa_id
    FROM public.inventario_tipo_tarefa itt
    JOIN public.tipo_tarefa tt
      ON tt.id = itt.tipo_tarefa_id
     AND tt.tenant_id = itt.tenant_id
   WHERE itt.tipo_execucao = v_inv.tipo_execucao
     AND itt.tenant_id = p_tenant_id
     AND tt.ativo = true
   LIMIT 1;

  IF v_tipo_tarefa_id IS NULL THEN
    RETURN json_build_object('sucesso', false, 'codigo', 'TIPO_TAREFA_NAO_CONFIGURADO');
  END IF;

  -- Onda 2 (ponto 8): recusa gerar tarefa para endereço × SKU que está em outro
  -- inventário de ATUALIZAÇÃO aberto (os dois ajustariam o mesmo saldo)
  IF v_inv.tipo_execucao = 'ATUALIZACAO' THEN
    PERFORM pg_advisory_xact_lock(hashtextextended('inventario_escopo:' || v_inv.armazem_id::text, 0));
    v_conflito := public._fn_inventario_aberto_no_armazem(p_tenant_id, v_inv.armazem_id, p_inventario_id, true);
    IF v_conflito IS NOT NULL THEN
      RETURN json_build_object('sucesso', false, 'codigo', 'INVENTARIO_SOBREPOSTO',
        'mensagem', format('O inventário geral nº %s está aberto neste armazém e já cobre estes endereços. Finalize, encerre ou cancele o geral antes de gerar as tarefas.', v_conflito),
        'dados', json_build_object('inventario_numero', v_conflito, 'total', NULL),
        'inventario_id', p_inventario_id, 'tarefas_geradas', 0, 'proximo_cursor', 0, 'finalizado', true);
    END IF;
    WITH conflitos AS (
      SELECT DISTINCT el.endereco_id, el.produto_id, i.numero_inventario AS numero
        FROM public.fn_inventario_itens_elegiveis(
               p_tenant_id, v_inv.empresa_id, v_inv.armazem_id, v_inv.tipo_inventario,
               v_inv.zona_atividade_id, v_inv.endereco_id, v_inv.produto_id, v_inv.grupo_produto_id,
               v_inv.criterio_selecao, v_inv.curva, v_inv.data_inicio_analise, v_inv.data_fim_analise) el
        JOIN public.tarefa t ON t.tenant_id = p_tenant_id AND t.tipo_documento_origem = 'INVENTARIO'
                            AND t.id_local_origem = el.endereco_id AND t.produto_id = el.produto_id
                            AND t.status <> 'CANCELADA' AND t.id_documento_origem <> p_inventario_id
        JOIN public.inventario i ON i.id = t.id_documento_origem AND i.tenant_id = p_tenant_id
                                AND i.tipo_execucao = 'ATUALIZACAO'
                                AND i.status IN ('CRIADO', 'GERANDO_TAREFAS', 'EM_CONTAGEM', 'AGUARDANDO_RECONTAGEM', 'EM_ANALISE')
       WHERE NOT EXISTS (SELECT 1 FROM public.tarefa t2
                          WHERE t2.tenant_id = p_tenant_id AND t2.id_documento_origem = p_inventario_id
                            AND t2.id_local_origem = el.endereco_id AND t2.produto_id = el.produto_id)
    )
    SELECT count(*)::integer,
             (SELECT json_agg(x) FROM (
                SELECT coalesce(e.descricao, e.codigo_endereco::text) AS endereco, p.sku, c2.numero AS inventario
                  FROM conflitos c2
                  JOIN public.endereco e ON e.id = c2.endereco_id
                  JOIN public.produto p ON p.id = c2.produto_id
                 ORDER BY e.descricao, p.sku LIMIT 20) x),
             min(numero)
        INTO v_qtd_conflito, v_amostra, v_conflito
        FROM conflitos;
    IF v_qtd_conflito > 0 THEN
      RETURN json_build_object('sucesso', false, 'codigo', 'INVENTARIO_SOBREPOSTO',
        'mensagem', format('%s endereço × SKU deste inventário já estão no inventário nº %s, ainda aberto. Finalize, encerre ou cancele aquele inventário antes, ou cancele este e crie outro com escopo diferente.', v_qtd_conflito, v_conflito),
        'dados', json_build_object('inventario_numero', v_conflito, 'total', v_qtd_conflito, 'amostra', v_amostra),
        'inventario_id', p_inventario_id, 'tarefas_geradas', 0, 'proximo_cursor', 0, 'finalizado', true);
    END IF;
  END IF;

  SELECT COUNT(*)::integer, COUNT(DISTINCT t.id_local_origem)::integer
    INTO v_tarefas_existentes, v_distintos_atual
    FROM public.tarefa t
   WHERE t.id_documento_origem = p_inventario_id
     AND t.tenant_id = p_tenant_id;

  v_vagas_enderecos := CASE
    WHEN v_inv.max_enderecos_dia IS NULL THEN NULL
    ELSE GREATEST(v_inv.max_enderecos_dia - v_distintos_atual, 0)
  END;

  WITH elegiveis AS (
    SELECT el.*,
           CASE WHEN v_inv.priorizar_picking AND el.tipo_endereco = 'PICKING' THEN 0 ELSE 1 END AS prioridade
      FROM public.fn_inventario_itens_elegiveis(
             p_tenant_id, v_inv.empresa_id, v_inv.armazem_id, v_inv.tipo_inventario,
             v_inv.zona_atividade_id, v_inv.endereco_id, v_inv.produto_id, v_inv.grupo_produto_id,
             v_inv.criterio_selecao, v_inv.curva, v_inv.data_inicio_analise, v_inv.data_fim_analise
           ) el
     WHERE NOT EXISTS (
             SELECT 1 FROM public.tarefa t
              WHERE t.tenant_id = p_tenant_id
                AND t.id_documento_origem = p_inventario_id
                AND t.id_local_origem = el.endereco_id
                AND t.produto_id = el.produto_id)
  ),
  ranqueados AS (
    SELECT e.*,
           DENSE_RANK() OVER (ORDER BY e.prioridade, e.codigo_endereco, e.endereco_id) AS rank_endereco
      FROM elegiveis e
  ),
  selecionados AS (
    SELECT r.*
      FROM ranqueados r
     WHERE v_vagas_enderecos IS NULL
        OR r.rank_endereco <= v_vagas_enderecos
  ),
  tarefas_inseridas AS (
    INSERT INTO public.tarefa (
      id, tenant_id, empresa_id, armazem_id, tipo_documento_origem, tipo_tarefa_id,
      id_local_origem, produto_id, quantidade_requerida, id_documento_origem,
      ordem_tarefa, contagem_inventario, status, criado_em, criado_por
    )
    SELECT
      gen_random_uuid(), p_tenant_id, v_inv.empresa_id, v_inv.armazem_id,
      'INVENTARIO', v_tipo_tarefa_id, s.endereco_id, s.produto_id, s.quantidade_total,
      p_inventario_id, s.ordem_execucao, 1, 'CRIADA', now(), NULL
    FROM selecionados s
    ORDER BY s.prioridade, s.codigo_endereco, s.produto_id
    RETURNING id_local_origem
  ),
  bloqueio AS (
    UPDATE public.endereco e
       SET situacao = 'BLOQUEADO_INVENTARIO'
     WHERE v_inv.bloquear_movimentacao = true
       AND e.tenant_id = p_tenant_id
       AND e.id IN (SELECT DISTINCT id_local_origem FROM tarefas_inseridas)
    RETURNING e.id
  )
  SELECT COUNT(*)::integer, COUNT(DISTINCT id_local_origem)::integer
    INTO v_total_gerado, v_enderecos_gerados
    FROM tarefas_inseridas;

  IF v_total_gerado = 0 AND v_tarefas_existentes = 0 THEN
    UPDATE public.inventario
       SET status = 'CRIADO', updated_at = now()
     WHERE id = p_inventario_id;

    RETURN json_build_object(
      'sucesso', false,
      'codigo', 'SEM_ITENS_ELEGIVEIS',
      'mensagem', 'Nenhum endereço com saldo atende aos critérios do inventário.',
      'inventario_id', p_inventario_id,
      'tarefas_geradas', 0,
      'proximo_cursor', 0,
      'finalizado', true
    );
  END IF;

  UPDATE public.inventario
     SET total_itens = COALESCE(total_itens, 0) + v_total_gerado,
         status = 'EM_CONTAGEM',
         updated_at = now()
   WHERE id = p_inventario_id;

  RETURN json_build_object(
    'sucesso', true,
    'inventario_id', p_inventario_id,
    'tarefas_geradas', v_total_gerado,
    'enderecos_gerados', v_enderecos_gerados,
    'proximo_cursor', 0,
    'finalizado', true
  );
END;
$function$
;

CREATE OR REPLACE FUNCTION public.fn_inventario_contagem_livre(p_tenant_id uuid, p_inventario_id uuid, p_usuario_id uuid, p_endereco_codigo numeric, p_ean text, p_quantidade numeric, p_lote text DEFAULT ''::text, p_validade date DEFAULT '1900-01-01'::date, p_fabricacao date DEFAULT '1900-01-01'::date, p_id_operacao uuid DEFAULT NULL::uuid)
 RETURNS json
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
DECLARE
    v_inv              RECORD;
    v_endereco         RECORD;
    v_embalagem        RECORD;
    v_produto          RECORD;
    v_tarefa_existente RECORD;
    v_tipo_tarefa_id   uuid;
    v_saldo_sistema    numeric := 0;
    v_qtd_final        numeric;
    v_tarefa_id        uuid;
    v_execucao_id      uuid;
    v_resultado        text;
    v_divergencia      numeric;
    v_ret              jsonb;
    v_conflito         bigint;
BEGIN
  PERFORM public.assert_tenant_access(p_tenant_id); -- seguranca 2026-10-12 L2
    IF p_tenant_id IS NULL THEN
        RETURN json_build_object('sucesso', false, 'codigo', 'TENANT_OBRIGATORIO');
    END IF;

    -- Reenvio da mesma operação: devolve o que já foi gravado
    IF p_id_operacao IS NOT NULL THEN
        PERFORM pg_advisory_xact_lock(hashtextextended('inventario_operacao:' || p_id_operacao::text, 0));
        SELECT o.resultado INTO v_ret FROM public.inventario_operacao o
         WHERE o.tenant_id = p_tenant_id AND o.id_operacao = p_id_operacao;
        IF FOUND THEN RETURN (v_ret || jsonb_build_object('reprocessado', true))::json; END IF;
    END IF;

    IF p_quantidade IS NULL OR p_quantidade < 0 THEN
        RETURN json_build_object('sucesso', false, 'codigo', 'QUANTIDADE_INVALIDA',
               'mensagem', 'Informe uma quantidade igual ou maior que zero.');
    END IF;

    SELECT inv.id, inv.tenant_id, inv.empresa_id, inv.armazem_id,
           inv.tipo_inventario, inv.tipo_execucao, inv.status,
           inv.considerar_saldo_atual
      INTO v_inv
      FROM public.inventario inv
     WHERE inv.id = p_inventario_id
       AND inv.tenant_id = p_tenant_id
       FOR UPDATE;

    IF NOT FOUND THEN
        RETURN json_build_object('sucesso', false, 'codigo', 'INVENTARIO_NAO_ENCONTRADO');
    END IF;
    IF v_inv.tipo_inventario <> 'GERAL' THEN
        RETURN json_build_object('sucesso', false, 'codigo', 'INVENTARIO_NAO_GERAL',
               'mensagem', 'Esta função é exclusiva para inventários do tipo GERAL');
    END IF;
    IF v_inv.status <> 'EM_CONTAGEM' THEN
        RETURN json_build_object('sucesso', false, 'codigo', 'INVENTARIO_STATUS_INVALIDO',
               'mensagem', 'Inventário não está em contagem');
    END IF;

    SELECT e.id, e.codigo_endereco, e.descricao, e.armazem_id
      INTO v_endereco
      FROM public.endereco e
     WHERE e.codigo_endereco = p_endereco_codigo
       AND e.tenant_id = p_tenant_id
       AND e.ativo = true
     LIMIT 1;

    IF NOT FOUND THEN
        RETURN json_build_object('sucesso', false, 'codigo', 'ENDERECO_NAO_ENCONTRADO',
               'mensagem', 'Endereço não encontrado ou inativo');
    END IF;
    IF v_endereco.armazem_id <> v_inv.armazem_id THEN
        RETURN json_build_object('sucesso', false, 'codigo', 'ENDERECO_ARMAZEM_INVALIDO',
               'mensagem', 'Endereço não pertence ao armazém deste inventário');
    END IF;

    SELECT pe.produto_id, pe.fator, pe.embalagem, pe.ean
      INTO v_embalagem
      FROM public.produto_embalagem pe
     WHERE pe.ean = p_ean
       AND pe.tenant_id = p_tenant_id
       AND pe.ativo = true
     LIMIT 1;

    IF NOT FOUND THEN
        RETURN json_build_object('sucesso', false, 'codigo', 'EAN_NAO_ENCONTRADO',
               'mensagem', 'EAN não cadastrado ou inativo');
    END IF;

    SELECT p.id, p.sku, p.descricao
      INTO v_produto
      FROM public.produto p
     WHERE p.id = v_embalagem.produto_id
       AND p.tenant_id = p_tenant_id
       AND p.empresa_id = v_inv.empresa_id
       AND p.ativo = true;

    IF NOT FOUND THEN
        RETURN json_build_object('sucesso', false, 'codigo', 'PRODUTO_EMPRESA_INVALIDO',
               'mensagem', 'Produto não pertence à empresa deste inventário');
    END IF;

    v_qtd_final := p_quantidade * COALESCE(v_embalagem.fator, 1);

    SELECT tipo_tarefa_id INTO v_tipo_tarefa_id
      FROM public.inventario_tipo_tarefa
     WHERE tipo_execucao = v_inv.tipo_execucao
       AND tenant_id     = p_tenant_id
     LIMIT 1;

    IF v_tipo_tarefa_id IS NULL THEN
        RETURN json_build_object('sucesso', false, 'codigo', 'TIPO_TAREFA_NAO_CONFIGURADO');
    END IF;

    SELECT COALESCE(SUM(eg.quantidade_total), 0)
      INTO v_saldo_sistema
      FROM public.estoque_geral eg
     WHERE eg.endereco_id = v_endereco.id
       AND eg.produto_id  = v_embalagem.produto_id
       AND eg.tenant_id   = p_tenant_id
       AND eg.empresa_id  = v_inv.empresa_id;

    SELECT t.id, t.status, t.quantidade_executada
      INTO v_tarefa_existente
      FROM public.tarefa t
     WHERE t.id_documento_origem   = p_inventario_id
       AND t.tipo_documento_origem = 'INVENTARIO'
       AND t.id_local_origem       = v_endereco.id
       AND t.produto_id            = v_embalagem.produto_id
       AND t.tenant_id             = p_tenant_id
       FOR UPDATE;

    IF FOUND THEN
        IF v_tarefa_existente.status IN ('CONCLUIDA', 'DIVERGENTE') THEN
            RETURN json_build_object(
                'sucesso', false,
                'codigo', 'JA_CONTADO',
                'mensagem', 'Este produto já foi contado neste endereço',
                'tarefa_id', v_tarefa_existente.id,
                'quantidade_anterior', v_tarefa_existente.quantidade_executada
            );
        END IF;
        v_tarefa_id := v_tarefa_existente.id;
    ELSE
        -- Onda 2 (ponto 8): o par já está em outro inventário de ATUALIZAÇÃO aberto
        IF v_inv.tipo_execucao = 'ATUALIZACAO' THEN
            v_conflito := public._fn_inventario_par_em_outro(p_tenant_id, v_endereco.id, v_embalagem.produto_id, p_inventario_id);
            IF v_conflito IS NOT NULL THEN
                RETURN json_build_object('sucesso', false, 'codigo', 'INVENTARIO_SOBREPOSTO',
                       'mensagem', format('Este produto neste endereço está no inventário nº %s, ainda aberto. Conte por aquele inventário ou peça ao supervisor para encerrá-lo.', v_conflito),
                       'dados', json_build_object('inventario_numero', v_conflito));
            END IF;
        END IF;
        INSERT INTO public.tarefa (
            id, tenant_id, empresa_id, armazem_id,
            tipo_documento_origem, tipo_tarefa_id,
            id_local_origem, produto_id,
            quantidade_requerida, id_documento_origem,
            ordem_tarefa, contagem_inventario,
            status, criado_em, criado_por
        )
        VALUES (
            gen_random_uuid(), p_tenant_id, v_inv.empresa_id, v_inv.armazem_id,
            'INVENTARIO', v_tipo_tarefa_id,
            v_endereco.id, v_embalagem.produto_id,
            v_saldo_sistema, p_inventario_id,
            0, 1,
            'ATRIBUIDA', now(), p_usuario_id
        )
        RETURNING id INTO v_tarefa_id;

        INSERT INTO public.tarefa_atribuicao (
            tenant_id, empresa_id, tarefa_id,
            usuario_id, tipo_convocacao, status
        )
        VALUES (
            p_tenant_id, v_inv.empresa_id, v_tarefa_id,
            p_usuario_id, 'AUTO_CONVOCADO', 'ATRIBUIDA'
        );
    END IF;

    v_divergencia := v_qtd_final - v_saldo_sistema;

    IF v_divergencia = 0 THEN
        v_resultado := 'SEM_DIVERGENCIA';
    ELSE
        v_resultado := 'DIVERGENCIA';
    END IF;

    UPDATE public.tarefa
       SET quantidade_executada  = v_qtd_final,
           quantidade_executada4 = v_qtd_final,
           contagem_inventario   = 1,
           status                = 'CONCLUIDA',
           concluido_em          = now()
     WHERE id = v_tarefa_id
       AND tenant_id = p_tenant_id;

    INSERT INTO public.tarefa_execucao (
        tenant_id, tarefa_id, usuario_id, status,
        atribuido_em, iniciado_em, concluido_em,
        quantidade_executada, endereco_origem_id,
        lote, validade, fabricacao, contagem
    )
    VALUES (
        p_tenant_id, v_tarefa_id, p_usuario_id, 'CONCLUIDA',
        now(), now(), now(),
        v_qtd_final, v_endereco.id,
        COALESCE(NULLIF(p_lote, ''), NULL),
        NULLIF(p_validade, DATE '1900-01-01'),
        NULLIF(p_fabricacao, DATE '1900-01-01'),
        1
    )
    RETURNING id INTO v_execucao_id;

    IF v_inv.tipo_execucao = 'ATUALIZACAO' THEN
        PERFORM public.processar_movimento_estoque(v_execucao_id);
    END IF;

    UPDATE public.inventario
       SET total_itens         = COALESCE(total_itens, 0) + 1,
           total_divergencias  = COALESCE(total_divergencias, 0) +
                                 CASE WHEN v_divergencia <> 0 THEN 1 ELSE 0 END,
           updated_at          = now()
     WHERE id = p_inventario_id
       AND tenant_id = p_tenant_id;

    v_ret := jsonb_build_object(
        'sucesso',            true,
        'tarefa_id',          v_tarefa_id,
        'resultado',          v_resultado,
        'produto_sku',        v_produto.sku,
        'produto_descricao',  v_produto.descricao,
        'embalagem',          v_embalagem.embalagem,
        'fator',              v_embalagem.fator,
        'quantidade_contada', v_qtd_final,
        'saldo_sistema',      v_saldo_sistema,
        'divergencia',        v_divergencia
    );

    IF p_id_operacao IS NOT NULL THEN
        INSERT INTO public.inventario_operacao (tenant_id, id_operacao, origem, tarefa_id, usuario_id, resultado)
        VALUES (p_tenant_id, p_id_operacao, 'contagem_livre', v_tarefa_id, p_usuario_id, v_ret);
    END IF;

    RETURN v_ret::json;
END;
$function$
;
