-- =====================================================================
-- 2026-11-29 · Inventário · Onda 1 (3/4) · Contagem (pontos 1, 2 e 3)
--
-- fn_inventario_registrar_contagem
--   • o servidor decide qual contagem está aberta (tarefa.contagem_inventario);
--     p_contagem diferente → CONTAGEM_DESATUALIZADA, nada gravado;
--   • a convergência usa só contagens que existiram (antes, a 1ª "não contada"
--     valia 0 e uma 2ª contagem 0 enviada por engano zerava o endereço);
--   • tarefa encerrada → TAREFA_JA_CONCLUIDA / TAREFA_CANCELADA, nada gravado;
--   • p_id_operacao (opcional): reenvio da mesma chave devolve o resultado
--     gravado, com "reprocessado": true, sem nova execução;
--   • quantidade nula ou negativa → QUANTIDADE_INVALIDA;
--   • três contagens diferentes → DIVERGENTE e o inventário NÃO finaliza
--     sozinho enquanto o supervisor não resolver (rpc_inventario_resolver_divergencia).
-- fn_inventario_contagem_livre (GERAL): mesma chave de operação e validação de quantidade.
-- fn_inventario_buscar_tarefas: não mexe mais em inventário finalizado ou pausado
--   (só CRIADO/AGUARDANDO_RECONTAGEM → EM_CONTAGEM) e devolve lista vazia fora de contagem.
--
-- Assinaturas: as duas RPCs de contagem ganham p_id_operacao no fim, com default,
-- então os coletores atuais continuam chamando como antes. As versões antigas são
-- removidas (manter as duas tornaria a chamada ambígua no PostgREST).
-- Reversão: supabase/deploy/inventario_onda1/99_reversao.sql
-- =====================================================================

-- ---------------------------------------------------------------------
-- 1. Registrar contagem (tarefas por endereço: ROTATIVO, ENDERECO, ZONA, PRODUTO, GRUPO)
-- ---------------------------------------------------------------------
DROP FUNCTION IF EXISTS public.fn_inventario_registrar_contagem(uuid, uuid, uuid, integer, numeric, uuid, text, date, date, uuid);

CREATE FUNCTION public.fn_inventario_registrar_contagem(
  p_tenant_id uuid, p_tarefa_id uuid, p_usuario uuid, p_contagem integer, p_quantidade numeric,
  p_endereco_origem_id uuid DEFAULT NULL, p_lote text DEFAULT NULL, p_validade date DEFAULT NULL,
  p_fabricacao date DEFAULT NULL, p_hu uuid DEFAULT NULL, p_id_operacao uuid DEFAULT NULL)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public' AS $function$
DECLARE
  v_tarefa      record;
  v_inv_status  enum_status_inventario;
  v_esperada    integer;
  v_q1          numeric;
  v_q2          numeric;
  v_q3          numeric;
  v_final       numeric;
  v_resultado   text;
  v_terminal    boolean := false;
  v_finalizou   boolean := false;
  v_execucao_id uuid;
  v_ret         jsonb;
BEGIN
  PERFORM public.assert_tenant_match(p_tenant_id);

  -- Reenvio da mesma operação: devolve o que já foi gravado
  IF p_id_operacao IS NOT NULL THEN
    PERFORM pg_advisory_xact_lock(hashtextextended('inventario_operacao:' || p_id_operacao::text, 0));
    SELECT o.resultado INTO v_ret FROM public.inventario_operacao o
     WHERE o.tenant_id = p_tenant_id AND o.id_operacao = p_id_operacao;
    IF FOUND THEN RETURN v_ret || jsonb_build_object('reprocessado', true); END IF;
  END IF;

  SELECT * INTO v_tarefa FROM public.tarefa
   WHERE id = p_tarefa_id AND tenant_id = p_tenant_id AND tipo_documento_origem = 'INVENTARIO'
   FOR UPDATE;
  IF NOT FOUND THEN
    RETURN jsonb_build_object('sucesso', false, 'codigo', 'TAREFA_NAO_ENCONTRADA', 'mensagem', 'Tarefa de inventário não encontrada.');
  END IF;

  IF v_tarefa.status IN ('CONCLUIDA', 'DIVERGENTE', 'CANCELADA') THEN
    RETURN jsonb_build_object('sucesso', false,
      'codigo', CASE WHEN v_tarefa.status = 'CANCELADA' THEN 'TAREFA_CANCELADA' ELSE 'TAREFA_JA_CONCLUIDA' END,
      'mensagem', CASE WHEN v_tarefa.status = 'CANCELADA' THEN 'Este item foi cancelado. A contagem não foi registrada.'
                       ELSE 'Este item já foi encerrado. A contagem não foi registrada.' END,
      'dados', jsonb_build_object('status_tarefa', v_tarefa.status::text));
  END IF;

  SELECT status INTO v_inv_status FROM public.inventario
   WHERE id = v_tarefa.id_documento_origem AND tenant_id = p_tenant_id;
  IF v_inv_status IS NULL OR v_inv_status NOT IN ('EM_CONTAGEM', 'AGUARDANDO_RECONTAGEM') THEN
    RETURN jsonb_build_object('sucesso', false, 'codigo', 'INVENTARIO_STATUS_INVALIDO',
      'mensagem', format('Inventário não está em contagem (status atual: %s).', v_inv_status),
      'dados', jsonb_build_object('status_atual', v_inv_status::text));
  END IF;

  IF p_quantidade IS NULL OR p_quantidade < 0 THEN
    RETURN jsonb_build_object('sucesso', false, 'codigo', 'QUANTIDADE_INVALIDA', 'mensagem', 'Informe uma quantidade igual ou maior que zero.');
  END IF;

  v_esperada := COALESCE(v_tarefa.contagem_inventario, 1)::integer;
  IF v_esperada NOT BETWEEN 1 AND 3 THEN v_esperada := 1; END IF;
  IF p_contagem IS NOT NULL AND p_contagem <> v_esperada THEN
    RETURN jsonb_build_object('sucesso', false, 'codigo', 'CONTAGEM_DESATUALIZADA',
      'mensagem', format('Este item está na %sª contagem. Atualize a lista e conte de novo.', v_esperada),
      'dados', jsonb_build_object('contagem_atual', v_esperada, 'contagem_enviada', p_contagem));
  END IF;

  -- Execução
  INSERT INTO public.tarefa_execucao (
    tenant_id, tarefa_id, usuario_id, status, atribuido_em, iniciado_em, concluido_em,
    quantidade_executada, endereco_origem_id, lote, validade, fabricacao, hu, contagem
  ) VALUES (
    v_tarefa.tenant_id, p_tarefa_id, p_usuario, 'CONCLUIDA',
    COALESCE((SELECT ta.atribuido_em::timestamptz FROM public.tarefa_atribuicao ta WHERE ta.tarefa_id = p_tarefa_id ORDER BY ta.atribuido_em DESC LIMIT 1), now()),
    COALESCE((SELECT min(te.iniciado_em) FROM public.tarefa_execucao te WHERE te.tarefa_id = p_tarefa_id AND te.status = 'CONCLUIDA'), now()),
    now(), p_quantidade, p_endereco_origem_id, p_lote, p_validade, p_fabricacao, p_hu, v_esperada
  ) RETURNING id INTO v_execucao_id;

  -- Grava a contagem no lugar dela
  IF v_esperada = 1 THEN
    UPDATE public.tarefa SET quantidade_executada = p_quantidade, contagem_inventario = 1 WHERE id = p_tarefa_id;
  ELSIF v_esperada = 2 THEN
    UPDATE public.tarefa SET quantidade_executada2 = p_quantidade, contagem_inventario = 2 WHERE id = p_tarefa_id;
  ELSE
    UPDATE public.tarefa SET quantidade_executada3 = p_quantidade, contagem_inventario = 3 WHERE id = p_tarefa_id;
  END IF;

  -- Só contagens que existiram entram na convergência
  v_q1 := CASE WHEN v_esperada = 1 THEN p_quantidade ELSE v_tarefa.quantidade_executada END;
  v_q2 := CASE WHEN v_esperada = 2 THEN p_quantidade WHEN v_esperada = 3 THEN v_tarefa.quantidade_executada2 END;
  v_q3 := CASE WHEN v_esperada = 3 THEN p_quantidade END;

  v_final := CASE
    WHEN v_q1 = v_tarefa.quantidade_requerida OR v_q2 = v_tarefa.quantidade_requerida
      OR v_q3 = v_tarefa.quantidade_requerida THEN v_tarefa.quantidade_requerida
    WHEN v_q1 = v_q2 THEN v_q1
    WHEN v_q1 = v_q3 THEN v_q1
    WHEN v_q2 = v_q3 THEN v_q2
  END;

  IF v_final IS NOT NULL THEN
    UPDATE public.tarefa SET status = 'CONCLUIDA', quantidade_executada4 = v_final, concluido_em = now() WHERE id = p_tarefa_id;
    v_terminal := true;
    v_resultado := 'INVENTARIO_CONCLUIDO';
    PERFORM public.processar_movimento_estoque(v_execucao_id);
  ELSIF v_esperada < 3 THEN
    UPDATE public.tarefa SET status = 'EM_ANDAMENTO', contagem_inventario = v_esperada + 1 WHERE id = p_tarefa_id;
    v_resultado := CASE v_esperada WHEN 1 THEN 'SEGUNDA_CONTAGEM_GERADA' ELSE 'TERCEIRA_CONTAGEM_GERADA' END;
  ELSE
    UPDATE public.tarefa SET status = 'DIVERGENTE', quantidade_executada4 = p_quantidade WHERE id = p_tarefa_id;
    v_terminal := true;
    v_resultado := 'DIVERGENCIA_FINAL';
  END IF;

  -- Recontagem pendente: sinaliza no inventário quando a 1ª contagem acabou
  IF v_resultado IN ('SEGUNDA_CONTAGEM_GERADA', 'TERCEIRA_CONTAGEM_GERADA') THEN
    IF NOT EXISTS (SELECT 1 FROM public.tarefa t
                    WHERE t.id_documento_origem = v_tarefa.id_documento_origem AND t.tipo_documento_origem = 'INVENTARIO'
                      AND t.tenant_id = p_tenant_id AND t.status IN ('CRIADA', 'ATRIBUIDA') AND t.contagem_inventario = 1) THEN
      UPDATE public.inventario SET status = 'AGUARDANDO_RECONTAGEM'
       WHERE id = v_tarefa.id_documento_origem AND tenant_id = p_tenant_id AND status = 'EM_CONTAGEM';
    END IF;
  END IF;

  IF v_terminal THEN
    IF v_tarefa.id_local_origem IS NOT NULL THEN
      PERFORM public._fn_inventario_liberar_endereco(p_tenant_id, v_tarefa.id_local_origem, p_tarefa_id);
    END IF;
    v_finalizou := public._fn_inventario_tentar_finalizar(p_tenant_id, v_tarefa.id_documento_origem, p_usuario);
  END IF;

  v_ret := jsonb_build_object(
    'sucesso', true,
    'codigo', v_resultado,
    'mensagem', CASE v_resultado
      WHEN 'INVENTARIO_CONCLUIDO' THEN 'Contagem convergiu. Item do inventário concluído.'
      WHEN 'SEGUNDA_CONTAGEM_GERADA' THEN 'Divergência na 1ª contagem. Segunda contagem necessária.'
      WHEN 'TERCEIRA_CONTAGEM_GERADA' THEN 'Divergência na 2ª contagem. Terceira contagem necessária.'
      ELSE 'Três contagens divergentes. O supervisor precisa resolver este item.' END,
    'dados', jsonb_build_object(
      'execucao_id', v_execucao_id,
      'contagem', v_esperada,
      'quantidade', p_quantidade,
      'tarefa_terminal', v_terminal,
      'inventario_finalizado', v_finalizou,
      'proxima_contagem', CASE WHEN v_terminal THEN NULL ELSE v_esperada + 1 END));

  IF p_id_operacao IS NOT NULL THEN
    INSERT INTO public.inventario_operacao (tenant_id, id_operacao, origem, tarefa_id, usuario_id, resultado)
    VALUES (p_tenant_id, p_id_operacao, 'registrar_contagem', p_tarefa_id, p_usuario, v_ret);
  END IF;

  RETURN v_ret;
END;
$function$;

REVOKE ALL ON FUNCTION public.fn_inventario_registrar_contagem(uuid, uuid, uuid, integer, numeric, uuid, text, date, date, uuid, uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.fn_inventario_registrar_contagem(uuid, uuid, uuid, integer, numeric, uuid, text, date, date, uuid, uuid) TO authenticated, service_role;

-- ---------------------------------------------------------------------
-- 2. Contagem livre (GERAL)
-- ---------------------------------------------------------------------
DROP FUNCTION IF EXISTS public.fn_inventario_contagem_livre(uuid, uuid, uuid, numeric, text, numeric, text, date, date);

CREATE FUNCTION public.fn_inventario_contagem_livre(
  p_tenant_id uuid, p_inventario_id uuid, p_usuario_id uuid, p_endereco_codigo numeric, p_ean text,
  p_quantidade numeric, p_lote text DEFAULT ''::text, p_validade date DEFAULT '1900-01-01'::date,
  p_fabricacao date DEFAULT '1900-01-01'::date, p_id_operacao uuid DEFAULT NULL)
RETURNS json LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public' AS $function$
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
$function$;

REVOKE ALL ON FUNCTION public.fn_inventario_contagem_livre(uuid, uuid, uuid, numeric, text, numeric, text, date, date, uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.fn_inventario_contagem_livre(uuid, uuid, uuid, numeric, text, numeric, text, date, date, uuid) TO authenticated, service_role;

-- ---------------------------------------------------------------------
-- 3. Buscar tarefas: não reabre inventário finalizado nem pausado
-- ---------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.fn_inventario_buscar_tarefas(p_tenant_id uuid, p_empresa_id uuid, p_usuario_id uuid, p_inventario_id uuid, p_contagem_inventario integer)
 RETURNS TABLE(id uuid, ordem_tarefa integer, sku text, descricao text, fator_caixa numeric, quantidade_requerida numeric, conferido numeric, id_local_origem uuid, status text, produto_id uuid)
 LANGUAGE plpgsql
 SET search_path TO 'public'
AS $function$
#variable_conflict use_column
DECLARE
    v_tipo_inventario enum_tipo_inventario;
    v_status_inventario enum_status_inventario;
BEGIN
  PERFORM set_config('logitrack.escrita_rpc', 'on', true); -- Fase 1.2
    SELECT inv.tipo_inventario, inv.status INTO v_tipo_inventario, v_status_inventario
      FROM public.inventario inv
     WHERE inv.id = p_inventario_id
       AND inv.tenant_id = p_tenant_id;

    -- Onda 1 (2026-11-29): fora de contagem não atribui nem muda status
    IF v_status_inventario IS NULL
       OR v_status_inventario NOT IN ('CRIADO', 'EM_CONTAGEM', 'AGUARDANDO_RECONTAGEM') THEN
        RETURN;
    END IF;

    -- GERAL: contagem livre
    IF v_tipo_inventario = 'GERAL' THEN
        UPDATE public.inventario
           SET status = 'EM_CONTAGEM'::enum_status_inventario
         WHERE inventario.id = p_inventario_id
           AND inventario.status = 'CRIADO';

        RETURN QUERY
        SELECT
            p_inventario_id,
            0::integer,
            'CONTAGEM_LIVRE'::text,
            'CONTAGEM_LIVRE'::text,
            0::numeric,
            0::numeric,
            0::numeric,
            NULL::uuid,
            'CONTAGEM_LIVRE'::text,
            NULL::uuid;
        RETURN;
    END IF;

    -- FLUXO ORIGINAL (demais tipos)
    WITH tarefas_disponiveis AS (
        SELECT t.id
          FROM tarefa t
          JOIN inventario msi ON msi.id = t.id_documento_origem
          JOIN tipo_tarefa tt ON tt.id = t.tipo_tarefa_id
         WHERE tt.codigo IN ('INV-AUDIT', 'INV-ATU')
           AND t.status IN (
                'CRIADA'::enum_status_tarefa,
                'ATRIBUIDA'::enum_status_tarefa,
                'EM_ANDAMENTO'::enum_status_tarefa
           )
           AND msi.id = p_inventario_id
           AND t.contagem_inventario = p_contagem_inventario
           AND t.quantidade_requerida > COALESCE(t.quantidade_executada, 0)
         ORDER BY t.ordem_tarefa
    ),
    tarefas_atribuidas AS (
        INSERT INTO tarefa_atribuicao (
            tenant_id, empresa_id, tarefa_id,
            usuario_id, tipo_convocacao, status
        )
        SELECT
            p_tenant_id, p_empresa_id, td.id,
            p_usuario_id, 'AUTO_CONVOCADO', 'ATRIBUIDA'
          FROM tarefas_disponiveis td
          ON CONFLICT DO NOTHING
          RETURNING tarefa_id
    )
    UPDATE tarefa t
       SET status = 'ATRIBUIDA'
      FROM tarefas_atribuidas ta
     WHERE t.id = ta.tarefa_id
       AND t.status = 'CRIADA';

    -- Status do inventário: só sai de CRIADO ou AGUARDANDO_RECONTAGEM
    UPDATE inventario i
       SET status = 'EM_CONTAGEM'::enum_status_inventario
     WHERE i.id = p_inventario_id
       AND i.status IN ('CRIADO', 'AGUARDANDO_RECONTAGEM');

    RETURN QUERY
    SELECT
        t.id,
        t.ordem_tarefa::integer,
        p.sku,
        p.descricao,
        p.fator_caixa::numeric,
        t.quantidade_requerida::numeric,
        COALESCE(t.quantidade_executada, 0)::numeric AS conferido,
        t.id_local_origem,
        t.status::text,
        t.produto_id                                  -- FIX #1
      FROM tarefa t
      JOIN tarefa_atribuicao ta
        ON ta.tarefa_id = t.id
       AND ta.usuario_id = p_usuario_id
       AND ta.status IN ('ATRIBUIDA', 'EM_EXECUCAO')
      JOIN inventario msi
        ON msi.id = t.id_documento_origem
      JOIN tipo_tarefa tt
        ON tt.id = t.tipo_tarefa_id
      JOIN produto p
        ON p.id = t.produto_id
     WHERE msi.id = p_inventario_id
       AND t.status IN ('CRIADA', 'ATRIBUIDA', 'EM_ANDAMENTO')
       AND t.contagem_inventario = p_contagem_inventario
     ORDER BY t.ordem_tarefa;
END;
$function$;
