-- Abastecimento de picking com HU · parte 5: coletor.
--   Etapas: DESCER (empilhador → staging), ABASTECER (levar ao picking), DEVOLVER (sobra da HU de volta ao pulmão ou junto
--   de outra HU). Cada etapa confere a própria permissão e quem está com a tarefa. A tela antiga (coleta/entrega) passa
--   pelo mesmo núcleo (fase 1: destrava o abastecimento vindo de HU).

-- ───────────── Leitura de códigos ─────────────
CREATE OR REPLACE FUNCTION public._fn_abast_endereco_por_codigo(p_tenant uuid, p_armazem uuid, p_codigo text)
RETURNS uuid
LANGUAGE sql
STABLE SECURITY DEFINER
SET search_path TO 'public'
AS $function$
  SELECT e.id FROM public.endereco e
   WHERE e.tenant_id = p_tenant
     AND ((btrim(COALESCE(p_codigo, '')) ~ '^[0-9]+$' AND e.codigo_endereco = btrim(p_codigo)::numeric)
          OR upper(e.descricao) = upper(btrim(COALESCE(p_codigo, ''))))
   ORDER BY (e.armazem_id = p_armazem) DESC
   LIMIT 1;
$function$;

CREATE OR REPLACE FUNCTION public._fn_abast_hu_por_codigo(p_tenant uuid, p_codigo text)
RETURNS uuid
LANGUAGE sql
STABLE SECURITY DEFINER
SET search_path TO 'public'
AS $function$
  SELECT h.id FROM public.hu h
   WHERE h.tenant_id = p_tenant AND h.id <> public.hu_padrao() AND btrim(COALESCE(p_codigo, '')) <> ''
     AND public._fn_hu_normalizar_codigo(h.codigo_hu) = public._fn_hu_normalizar_codigo(p_codigo)
   LIMIT 1;
$function$;
REVOKE ALL ON FUNCTION public._fn_abast_endereco_por_codigo(uuid, uuid, text) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public._fn_abast_hu_por_codigo(uuid, text) FROM PUBLIC, anon, authenticated;

-- ───────────── Permissão e dono de cada etapa ─────────────
-- DESCER: descer-hu. ABASTECER: descer-hu no modo direto com empilhadeira, senão abastecer.
-- DEVOLVER: descer-hu no modo direto, senão devolver-hu.
CREATE OR REPLACE FUNCTION public._fn_abast_permissao_etapa(p_etapa text, p_modo_execucao text, p_exige boolean)
RETURNS text
LANGUAGE sql
IMMUTABLE
AS $function$
  SELECT CASE
    WHEN p_etapa = 'DESCER' THEN 'coletor.abastecimento.descer-hu'
    WHEN p_etapa = 'ABASTECER' AND p_modo_execucao = 'DIRETO' AND p_exige THEN 'coletor.abastecimento.descer-hu'
    WHEN p_etapa = 'ABASTECER' THEN 'coletor.abastecimento.abastecer'
    WHEN p_etapa = 'DEVOLVER' AND p_modo_execucao = 'DIRETO' THEN 'coletor.abastecimento.descer-hu'
    ELSE 'coletor.abastecimento.devolver-hu' END;
$function$;

-- Resolve a tarefa lida (principal, descer ou devolver) para o plano e a etapa do coletor
CREATE OR REPLACE FUNCTION public._fn_abast_resolver(p_tenant uuid, p_tarefa uuid, OUT tarefa_principal uuid, OUT etapa_coletor text)
RETURNS record
LANGUAGE sql
STABLE SECURITY DEFINER
SET search_path TO 'public'
AS $function$
  SELECT a.tarefa_id,
         CASE WHEN a.tarefa_descer_id = p_tarefa THEN 'DESCER'
              WHEN a.tarefa_devolver_id = p_tarefa THEN 'DEVOLVER' ELSE 'ABASTECER' END
    FROM public.abast_tarefa a
   WHERE a.tenant_id = p_tenant AND p_tarefa IN (a.tarefa_id, a.tarefa_descer_id, a.tarefa_devolver_id)
   LIMIT 1;
$function$;

-- Assume a tarefa (ou confirma que já é do operador). Devolve null se pode seguir, ou a recusa.
CREATE OR REPLACE FUNCTION public._fn_abast_assumir(p_tarefa uuid, p_usuario uuid)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public'
AS $function$
DECLARE v_dono text; v_status text;
BEGIN
  SELECT t.status::text INTO v_status FROM public.tarefa t WHERE t.id = p_tarefa FOR UPDATE;
  IF v_status IN ('CONCLUIDA', 'CANCELADA') THEN
    RETURN jsonb_build_object('sucesso', false, 'codigo', 'TAREFA_ENCERRADA',
      'mensagem', CASE v_status WHEN 'CANCELADA' THEN 'Esta tarefa foi cancelada. Volte à lista.' ELSE 'Esta tarefa já foi concluída. Volte à lista.' END);
  END IF;
  SELECT u.nome INTO v_dono FROM public.tarefa_atribuicao ta JOIN public.usuario u ON u.id = ta.usuario_id
   WHERE ta.tarefa_id = p_tarefa AND ta.liberado_em IS NULL AND ta.usuario_id <> p_usuario LIMIT 1;
  IF v_dono IS NOT NULL THEN
    RETURN jsonb_build_object('sucesso', false, 'codigo', 'TAREFA_COM_OUTRO',
      'mensagem', format('Esta tarefa está com %s. Escolha outra tarefa ou peça ao gestor para liberar.', v_dono));
  END IF;
  PERFORM public._fn_atribuicao_abrir(p_tarefa, p_usuario, 'AUTO_CONVOCADO', p_usuario, now());
  UPDATE public.tarefa SET status = 'ATRIBUIDA' WHERE id = p_tarefa AND status = 'CRIADA';
  RETURN NULL;
END $function$;
REVOKE ALL ON FUNCTION public._fn_abast_resolver(uuid, uuid) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public._fn_abast_assumir(uuid, uuid) FROM PUBLIC, anon, authenticated;

-- Trava o resto da HU (tudo o que não é a parte do picking) enquanto ela está fora da posição.
-- Devolve a quantidade bloqueada por outra rotina (> 0 = a HU não pode sair).
CREATE OR REPLACE FUNCTION public._fn_abast_reservar_hu_resto(p_tarefa uuid, p_somente_conferir boolean DEFAULT false)
RETURNS numeric
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public'
AS $function$
DECLARE a record; l record; v_estranho numeric := 0; v_nosso numeric;
BEGIN
  SELECT * INTO a FROM public.abast_tarefa WHERE tarefa_id = p_tarefa;
  IF a.hu_id = public.hu_padrao() THEN RETURN 0; END IF;
  FOR l IN SELECT eg.* FROM public.estoque_geral eg
            WHERE eg.hu_id = a.hu_id AND eg.tenant_id = a.tenant_id AND eg.quantidade_total > 0
            ORDER BY eg.id FOR UPDATE LOOP
    SELECT COALESCE(sum(ar.quantidade), 0) INTO v_nosso FROM public.abast_reserva ar
     WHERE ar.tarefa_id = p_tarefa AND ar.estoque_geral_id = l.id AND ar.ativa;
    v_estranho := v_estranho + GREATEST(COALESCE(l.quantidade_bloqueada, 0) - v_nosso, 0);
  END LOOP;
  IF v_estranho > 0 OR p_somente_conferir THEN RETURN v_estranho; END IF;
  FOR l IN SELECT eg.* FROM public.estoque_geral eg
            WHERE eg.hu_id = a.hu_id AND eg.tenant_id = a.tenant_id AND eg.quantidade_disponivel > 0
            ORDER BY eg.id LOOP
    PERFORM public._fn_abast_reservar(p_tarefa, l.id, 'HU', l.quantidade_disponivel);
  END LOOP;
  UPDATE public.hu SET disponibilidade = 'EM_MOVIMENTO' WHERE id = a.hu_id;
  RETURN 0;
END $function$;
REVOKE ALL ON FUNCTION public._fn_abast_reservar_hu_resto(uuid, boolean) FROM PUBLIC, anon, authenticated;

-- ───────────── Núcleo: entregar no picking ─────────────
CREATE OR REPLACE FUNCTION public._fn_abast_entregar(p_tarefa uuid, p_usuario uuid, p_picking uuid, p_qtd numeric)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public'
AS $function$
DECLARE a record; l record; v_res numeric; v_linha uuid; v_ok jsonb; v_hu_real boolean; v_hu_total numeric := 0;
  v_zerou boolean := false; v_dev uuid; v_proximo text; v_picking_desc text; v_hu record; v_sku text; v_msg text;
  v_codigo text;
BEGIN
  SELECT * INTO a FROM public.abast_tarefa WHERE tarefa_id = p_tarefa FOR UPDATE;
  IF a.etapa <> 'PRONTA' THEN
    RETURN jsonb_build_object('sucesso', false, 'codigo', 'ABAST_ETAPA_INVALIDA',
      'mensagem', CASE a.etapa WHEN 'AGUARDANDO_DESCIDA' THEN 'A HU ainda não desceu. O empilhador precisa levá-la ao staging antes.'
                               WHEN 'AGUARDANDO_DEVOLUCAO' THEN 'O picking já foi abastecido; falta devolver a HU.'
                               ELSE 'Esta tarefa já foi encerrada. Volte à lista.' END);
  END IF;
  SELECT descricao INTO v_picking_desc FROM public.endereco WHERE id = a.picking_endereco_id;
  IF p_picking IS DISTINCT FROM a.picking_endereco_id THEN
    RETURN jsonb_build_object('sucesso', false, 'codigo', 'PICKING_DIFERENTE',
      'mensagem', format('Este não é o picking da tarefa. Leve para %s.', v_picking_desc));
  END IF;

  SELECT COALESCE(sum(ar.quantidade), 0), (array_agg(ar.estoque_geral_id ORDER BY ar.criado_em))[1]
    INTO v_res, v_linha
    FROM public.abast_reserva ar WHERE ar.tarefa_id = p_tarefa AND ar.ativa AND ar.tipo = 'PICKING';
  IF p_qtd IS NULL OR p_qtd <= 0 OR p_qtd > v_res THEN
    RETURN jsonb_build_object('sucesso', false, 'codigo', 'QUANTIDADE_INVALIDA',
      'mensagem', format('Informe de 1 a %s un.', trim(to_char(v_res, 'FM999G999G990D####'))),
      'dados', jsonb_build_object('maximo', v_res));
  END IF;

  SELECT * INTO l FROM public.estoque_geral WHERE id = v_linha;
  v_ok := public._fn_picking_aceita(a.tenant_id, a.armazem_id, a.produto_id, a.picking_endereco_id,
            NULLIF(l.lote, ''), NULLIF(l.data_validade, DATE '1900-01-01'), p_qtd);
  IF NOT (v_ok->>'valido')::boolean THEN
    v_codigo := CASE WHEN v_ok->'codigos' ? 'MISTURA_LOTE' THEN 'MISTURA_LOTE'
                     WHEN v_ok->'codigos' ? 'MISTURA_VALIDADE' THEN 'MISTURA_VALIDADE'
                     WHEN v_ok->'codigos' ? 'MISTURA_PRODUTO' OR v_ok->'codigos' ? 'PICKING_OUTRO_PRODUTO' THEN 'MISTURA_PRODUTO'
                     WHEN v_ok->'codigos' ? 'CAPACIDADE_EXCEDIDA' THEN 'CAPACIDADE_EXCEDIDA'
                     WHEN v_ok->'codigos' ? 'ENDERECO_BLOQUEADO' THEN 'ENDERECO_BLOQUEADO'
                     ELSE v_ok->'codigos'->>0 END;
    RETURN jsonb_build_object('sucesso', false, 'codigo', v_codigo, 'mensagem', v_ok->'erros'->>0,
      'dados', jsonb_build_object('codigos', v_ok->'codigos', 'erros', v_ok->'erros',
        'cabe', CASE WHEN (v_ok->'endereco'->>'capacidade') IS NOT NULL
                     THEN GREATEST((v_ok->'endereco'->>'capacidade')::numeric - (v_ok->'endereco'->>'saldo_atual')::numeric, 0) END));
  END IF;

  v_hu_real := a.hu_id <> public.hu_padrao();
  SELECT p.sku INTO v_sku FROM public.produto p WHERE p.id = a.produto_id;
  IF v_hu_real THEN
    SELECT * INTO v_hu FROM public.hu WHERE id = a.hu_id FOR UPDATE;
    SELECT COALESCE(sum(eg.quantidade_total), 0) INTO v_hu_total FROM public.estoque_geral eg WHERE eg.hu_id = a.hu_id AND eg.quantidade_total > 0;
    v_zerou := p_qtd >= v_hu_total;
    IF v_zerou THEN
      -- R2: grava Descartada antes da baixa, para o gatilho da HU não marcar Desmontada
      UPDATE public.hu SET status = 'DESCARTADA', disponibilidade = 'DESCARTADA', ativo = false, encerrada_em = now(),
             endereco_id = a.picking_endereco_id, updated_by = p_usuario
       WHERE id = a.hu_id;
      PERFORM public._fn_hu_evento(a.tenant_id, a.hu_id, 'DESCARTADA', v_hu.status::text, 'DESCARTADA', p_usuario,
        format('Levada inteira ao picking %s pelo abastecimento: a HU foi encerrada.', v_picking_desc),
        jsonb_build_object('picking', v_picking_desc, 'quantidade', p_qtd, 'sku', v_sku, 'tarefa_id', p_tarefa), NULL);
    END IF;
  END IF;

  PERFORM public._fn_abast_mover(p_tarefa, p_tarefa, p_usuario, v_linha, p_qtd, a.picking_endereco_id, public.hu_padrao(), false, false);

  IF v_hu_real AND NOT v_zerou THEN
    PERFORM public._fn_abast_hu_item_baixar(a.hu_id, a.produto_id, l.lote, l.data_validade, l.data_fabricacao, p_qtd);
    PERFORM public._fn_hu_evento(a.tenant_id, a.hu_id, 'RETIRADA_ABASTECIMENTO', 'ARMAZENADA', 'ARMAZENADA', p_usuario,
      format('%s un. de %s para o picking %s.', p_qtd, v_sku, v_picking_desc),
      jsonb_build_object('picking', v_picking_desc, 'quantidade', p_qtd, 'sku', v_sku, 'tarefa_id', p_tarefa), NULL);
  END IF;

  UPDATE public.abast_tarefa SET quantidade_entregue = quantidade_entregue + p_qtd, updated_at = now() WHERE tarefa_id = p_tarefa;

  IF NOT v_hu_real OR v_zerou THEN
    PERFORM public._fn_abast_liberar(p_tarefa);
    UPDATE public.abast_tarefa SET etapa = 'CONCLUIDA', updated_at = now() WHERE tarefa_id = p_tarefa;
    v_proximo := NULL;
  ELSIF a.endereco_atual_id <> a.endereco_origem_id OR (a.modo_execucao = 'DIRETO' AND a.exige_empilhadeira) THEN
    -- A HU está fora da posição: a sobra fica travada e nasce a tarefa de devolver
    UPDATE public.abast_reserva SET tipo = 'HU' WHERE tarefa_id = p_tarefa AND ativa AND tipo = 'PICKING';
    PERFORM public._fn_abast_reservar_hu_resto(p_tarefa);
    v_dev := public._fn_abast_criar_tarefa_devolver(p_tarefa,
      CASE WHEN a.modo_execucao = 'DIRETO'
             OR public.fn_usuario_tem_permissao(p_usuario, 'coletor.abastecimento.devolver-hu', 'EXECUTE') THEN p_usuario END);
    UPDATE public.abast_tarefa SET etapa = 'AGUARDANDO_DEVOLUCAO', updated_at = now() WHERE tarefa_id = p_tarefa;
    v_proximo := 'DEVOLVER';
  ELSE
    -- Retirada no próprio endereço: a HU fica onde está e o resto volta a ficar disponível
    PERFORM public._fn_abast_liberar(p_tarefa);
    UPDATE public.hu SET disponibilidade = 'DISPONIVEL' WHERE id = a.hu_id AND disponibilidade = 'EM_MOVIMENTO';
    UPDATE public.abast_tarefa SET etapa = 'CONCLUIDA', updated_at = now() WHERE tarefa_id = p_tarefa;
    v_proximo := NULL;
  END IF;

  UPDATE public.tarefa SET quantidade_executada = COALESCE(quantidade_executada, 0) + p_qtd,
         status = 'CONCLUIDA', concluido_em = now()
   WHERE id = p_tarefa;
  PERFORM public._fn_abast_recalcular(a.abastecimento_id);

  v_msg := CASE WHEN v_zerou THEN format('HU %s levada inteira ao picking %s.', v_hu.codigo_hu, v_picking_desc)
                WHEN v_proximo = 'DEVOLVER' THEN format('%s un. no picking %s. Agora devolva a HU %s.', p_qtd, v_picking_desc, v_hu.codigo_hu)
                ELSE format('%s un. no picking %s.', p_qtd, v_picking_desc) END;
  RETURN jsonb_build_object('sucesso', true, 'codigo', 'ABASTECIMENTO_ENTREGUE', 'mensagem', v_msg,
    'dados', jsonb_build_object('tarefa_id', p_tarefa, 'entregue', p_qtd, 'planejado', a.quantidade_planejada,
      'falta', GREATEST(a.quantidade_planejada - a.quantidade_entregue - p_qtd, 0),
      'hu_encerrada', v_zerou, 'proximo', v_proximo, 'tarefa_devolver_id', v_dev));
END $function$;
REVOKE ALL ON FUNCTION public._fn_abast_entregar(uuid, uuid, uuid, numeric) FROM PUBLIC, anon, authenticated;

-- ───────────── Lista do coletor ─────────────
CREATE OR REPLACE FUNCTION public.rpc_coletor_abast_listar(p_armazem_id uuid, p_etapa text DEFAULT NULL)
RETURNS jsonb
LANGUAGE plpgsql
STABLE SECURITY DEFINER
SET search_path TO 'public'
AS $function$
DECLARE v_ctx jsonb; v_tenant uuid; v_usuario uuid; v_desc boolean; v_abast boolean; v_dev boolean; cfg record; v_itens jsonb;
BEGIN
  v_ctx := public._fn_abast_contexto(ARRAY['coletor.abastecimento:READ', 'coletor.abastecimento.descer-hu:EXECUTE',
                                            'coletor.abastecimento.abastecer:EXECUTE', 'coletor.abastecimento.devolver-hu:EXECUTE']);
  IF NOT (v_ctx->>'sucesso')::boolean THEN RETURN v_ctx; END IF;
  v_tenant := (v_ctx->>'tenant_id')::uuid; v_usuario := (v_ctx->>'usuario_id')::uuid;
  IF public._fn_abast_armazem(v_tenant, p_armazem_id) IS NULL THEN
    RETURN jsonb_build_object('sucesso', false, 'codigo', 'ARMAZEM_NAO_ENCONTRADO', 'mensagem', 'Armazém não encontrado.');
  END IF;
  v_desc := public.fn_usuario_tem_permissao(v_usuario, 'coletor.abastecimento.descer-hu', 'EXECUTE');
  v_abast := public.fn_usuario_tem_permissao(v_usuario, 'coletor.abastecimento.abastecer', 'EXECUTE');
  v_dev := public.fn_usuario_tem_permissao(v_usuario, 'coletor.abastecimento.devolver-hu', 'EXECUTE');
  SELECT * INTO cfg FROM public._fn_abast_config(v_tenant, p_armazem_id);

  WITH base AS (
    SELECT a.*, CASE a.etapa WHEN 'AGUARDANDO_DESCIDA' THEN 'DESCER' WHEN 'PRONTA' THEN 'ABASTECER' ELSE 'DEVOLVER' END AS etapa_coletor,
           CASE a.etapa WHEN 'AGUARDANDO_DESCIDA' THEN a.tarefa_descer_id WHEN 'PRONTA' THEN a.tarefa_id ELSE a.tarefa_devolver_id END AS tarefa_acao
      FROM public.abast_tarefa a
     WHERE a.tenant_id = v_tenant AND a.armazem_id = p_armazem_id
       AND a.etapa IN ('AGUARDANDO_DESCIDA', 'PRONTA', 'AGUARDANDO_DEVOLUCAO')),
  vis AS (
    SELECT b.*, (SELECT ta.usuario_id FROM public.tarefa_atribuicao ta WHERE ta.tarefa_id = b.tarefa_acao AND ta.liberado_em IS NULL
                  ORDER BY ta.atribuido_em DESC LIMIT 1) AS dono_id
      FROM base b
     WHERE (p_etapa IS NULL OR b.etapa_coletor = p_etapa)
       AND CASE public._fn_abast_permissao_etapa(b.etapa_coletor, b.modo_execucao, b.exige_empilhadeira)
             WHEN 'coletor.abastecimento.descer-hu' THEN v_desc
             WHEN 'coletor.abastecimento.abastecer' THEN v_abast
             ELSE v_dev END)
  SELECT COALESCE(jsonb_agg(public._fn_abast_item_json(v.tarefa_id) || jsonb_build_object(
           'etapa_coletor', v.etapa_coletor, 'tarefa_acao_id', v.tarefa_acao,
           'com_voce', v.dono_id = v_usuario, 'com', (SELECT nome FROM public.usuario WHERE id = v.dono_id),
           'disponivel', v.dono_id IS NULL,
           'estava_em', CASE WHEN v.etapa_coletor = 'DEVOLVER' THEN (SELECT descricao FROM public.endereco WHERE id = v.endereco_origem_id) END,
           'sugere_direto', CASE WHEN v.etapa_coletor = 'DESCER' AND v.modo_config = 'MISTO' THEN v.caminho = 'INTEIRA' END,
           'pode_escolher_modo', v.etapa_coletor = 'DESCER' AND v.modo_config = 'MISTO',
           'staging_atrasada', v.staging_desde IS NOT NULL AND v.staging_desde < now() - make_interval(mins => cfg.prazo_min),
           'origem_rua', eo.rua, 'origem_predio', eo.predio, 'origem_nivel', eo.nivel)
         ORDER BY (v.dono_id = v_usuario) DESC NULLS LAST,
                  CASE (SELECT t.prioridade_tarefa::text FROM public.tarefa t WHERE t.id = v.tarefa_id)
                    WHEN 'URGENTE' THEN 0 WHEN 'ALTA' THEN 1 WHEN 'NORMAL' THEN 2 ELSE 3 END,
                  CASE v.etapa_coletor WHEN 'DEVOLVER' THEN 0 WHEN 'DESCER' THEN 1 ELSE 2 END,
                  eo.rua, eo.predio, eo.nivel, eo.apto, v.created_at), '[]'::jsonb)
    INTO v_itens
    FROM vis v JOIN public.endereco eo ON eo.id = v.endereco_atual_id
   WHERE v.dono_id IS NULL OR v.dono_id = v_usuario
      OR EXISTS (SELECT 1 FROM public.tarefa_atribuicao g WHERE g.tarefa_id = v.tarefa_acao AND g.liberado_em IS NULL
                   AND g.tipo_convocacao = 'AUTO_CONVOCADO');

  RETURN jsonb_build_object('sucesso', true, 'dados', jsonb_build_object(
    'itens', v_itens,
    'contagem', jsonb_build_object(
      'descer', (SELECT count(*) FROM jsonb_array_elements(v_itens) i WHERE i->>'etapa_coletor' = 'DESCER'),
      'abastecer', (SELECT count(*) FROM jsonb_array_elements(v_itens) i WHERE i->>'etapa_coletor' = 'ABASTECER'),
      'devolver', (SELECT count(*) FROM jsonb_array_elements(v_itens) i WHERE i->>'etapa_coletor' = 'DEVOLVER')),
    'permissoes', jsonb_build_object('descer_hu', v_desc, 'abastecer', v_abast, 'devolver_hu', v_dev),
    'config', jsonb_build_object('modo', cfg.modo, 'staging', cfg.staging_desc, 'prazo_staging_min', cfg.prazo_min)));
END $function$;

-- ───────────── Assumir e sair ─────────────
CREATE OR REPLACE FUNCTION public.rpc_coletor_abast_assumir(p_tarefa_id uuid)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public'
AS $function$
DECLARE v_ctx jsonb; v_tenant uuid; v_usuario uuid; r record; a record; v_err jsonb;
BEGIN
  v_ctx := public._fn_abast_contexto(NULL);
  IF NOT (v_ctx->>'sucesso')::boolean THEN RETURN v_ctx; END IF;
  v_tenant := (v_ctx->>'tenant_id')::uuid; v_usuario := (v_ctx->>'usuario_id')::uuid;
  SELECT * INTO r FROM public._fn_abast_resolver(v_tenant, p_tarefa_id);
  IF r.tarefa_principal IS NULL THEN
    RETURN jsonb_build_object('sucesso', false, 'codigo', 'TAREFA_NAO_ENCONTRADA', 'mensagem', 'Tarefa de abastecimento não encontrada.');
  END IF;
  SELECT * INTO a FROM public.abast_tarefa WHERE tarefa_id = r.tarefa_principal;
  IF NOT public.fn_usuario_tem_permissao(v_usuario, public._fn_abast_permissao_etapa(r.etapa_coletor, a.modo_execucao, a.exige_empilhadeira), 'EXECUTE') THEN
    RETURN jsonb_build_object('sucesso', false, 'codigo', 'SEM_PERMISSAO',
      'mensagem', 'Seu perfil não tem permissão para esta etapa do abastecimento. Peça ao administrador em Perfis de Acesso.');
  END IF;
  v_err := public._fn_abast_assumir(p_tarefa_id, v_usuario);
  IF v_err IS NOT NULL THEN RETURN v_err; END IF;
  RETURN jsonb_build_object('sucesso', true, 'codigo', 'TAREFA_ASSUMIDA', 'mensagem', 'Tarefa com você.',
    'dados', public._fn_abast_item_json(r.tarefa_principal) || jsonb_build_object('etapa_coletor', r.etapa_coletor, 'tarefa_acao_id', p_tarefa_id));
END $function$;

CREATE OR REPLACE FUNCTION public.rpc_coletor_abast_sair(p_tarefa_id uuid)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public'
AS $function$
DECLARE v_ctx jsonb; v_tenant uuid; v_usuario uuid; r record; a record; v_atr uuid;
BEGIN
  v_ctx := public._fn_abast_contexto(NULL);
  IF NOT (v_ctx->>'sucesso')::boolean THEN RETURN v_ctx; END IF;
  v_tenant := (v_ctx->>'tenant_id')::uuid; v_usuario := (v_ctx->>'usuario_id')::uuid;
  SELECT * INTO r FROM public._fn_abast_resolver(v_tenant, p_tarefa_id);
  IF r.tarefa_principal IS NULL THEN
    RETURN jsonb_build_object('sucesso', false, 'codigo', 'TAREFA_NAO_ENCONTRADA', 'mensagem', 'Tarefa de abastecimento não encontrada.');
  END IF;
  SELECT * INTO a FROM public.abast_tarefa WHERE tarefa_id = r.tarefa_principal FOR UPDATE;
  IF r.etapa_coletor = 'DEVOLVER' AND a.modo_execucao = 'DIRETO' THEN
    RETURN jsonb_build_object('sucesso', false, 'codigo', 'ABAST_HU_EM_MAOS',
      'mensagem', 'A HU está com você. Devolva a HU a um pulmão antes de sair da tarefa.');
  END IF;
  SELECT ta.id INTO v_atr FROM public.tarefa_atribuicao ta
   WHERE ta.tarefa_id = p_tarefa_id AND ta.usuario_id = v_usuario AND ta.liberado_em IS NULL LIMIT 1;
  IF v_atr IS NULL THEN
    RETURN jsonb_build_object('sucesso', true, 'codigo', 'NADA_A_LIBERAR', 'mensagem', 'A tarefa não estava com você.');
  END IF;
  PERFORM public._fn_atribuicao_encerrar(v_atr, 'SAIR_ETAPA', 'OPERADOR', v_usuario, NULL, 'LIBERADA');
  UPDATE public.tarefa SET status = 'CRIADA' WHERE id = p_tarefa_id AND status IN ('ATRIBUIDA', 'EM_ANDAMENTO');
  -- Modo direto: a HU volta a ficar disponível no lugar (nada foi movido)
  IF r.etapa_coletor = 'ABASTECER' AND a.etapa = 'PRONTA' AND a.endereco_atual_id = a.endereco_origem_id THEN
    PERFORM public._fn_abast_liberar(a.tarefa_id, 'HU');
    UPDATE public.hu SET disponibilidade = 'DISPONIVEL' WHERE id = a.hu_id AND disponibilidade = 'EM_MOVIMENTO';
  END IF;
  RETURN jsonb_build_object('sucesso', true, 'codigo', 'TAREFA_LIBERADA', 'mensagem', 'Tarefa devolvida para a fila.');
END $function$;

-- ───────────── Conferir a origem (endereço ou HU; troca de HU) ─────────────
CREATE OR REPLACE FUNCTION public.rpc_coletor_abast_conferir_origem(p_tarefa_id uuid, p_codigo text)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public'
AS $function$
DECLARE v_ctx jsonb; v_tenant uuid; v_usuario uuid; r record; a record; cfg record; v_err jsonb; v_hu uuid; v_end uuid;
  v_atual_desc text; h2 record; l2 record; v_ok jsonb; v_qtd numeric; v_total2 numeric; v_linhas2 integer; v_cam text; v_unid text;
  v_exige2 boolean; v_antigo text; v_codigo text := 'ORIGEM_CONFIRMADA'; v_hu_conf boolean := false; v_estranho numeric;
BEGIN
  v_ctx := public._fn_abast_contexto(NULL);
  IF NOT (v_ctx->>'sucesso')::boolean THEN RETURN v_ctx; END IF;
  v_tenant := (v_ctx->>'tenant_id')::uuid; v_usuario := (v_ctx->>'usuario_id')::uuid;
  SELECT * INTO r FROM public._fn_abast_resolver(v_tenant, p_tarefa_id);
  IF r.tarefa_principal IS NULL THEN
    RETURN jsonb_build_object('sucesso', false, 'codigo', 'TAREFA_NAO_ENCONTRADA', 'mensagem', 'Tarefa de abastecimento não encontrada.');
  END IF;
  SELECT * INTO a FROM public.abast_tarefa WHERE tarefa_id = r.tarefa_principal FOR UPDATE;
  IF NOT public.fn_usuario_tem_permissao(v_usuario, public._fn_abast_permissao_etapa(r.etapa_coletor, a.modo_execucao, a.exige_empilhadeira), 'EXECUTE') THEN
    RETURN jsonb_build_object('sucesso', false, 'codigo', 'SEM_PERMISSAO',
      'mensagem', 'Seu perfil não tem permissão para esta etapa do abastecimento. Peça ao administrador em Perfis de Acesso.');
  END IF;
  IF (r.etapa_coletor = 'DESCER' AND a.etapa <> 'AGUARDANDO_DESCIDA') OR (r.etapa_coletor = 'ABASTECER' AND a.etapa <> 'PRONTA')
     OR (r.etapa_coletor = 'DEVOLVER' AND a.etapa <> 'AGUARDANDO_DEVOLUCAO') THEN
    RETURN jsonb_build_object('sucesso', false, 'codigo', 'ABAST_ETAPA_INVALIDA', 'mensagem', 'Esta etapa já foi feita. Volte à lista.');
  END IF;
  v_err := public._fn_abast_assumir(p_tarefa_id, v_usuario);
  IF v_err IS NOT NULL THEN RETURN v_err; END IF;
  SELECT * INTO cfg FROM public._fn_abast_config(v_tenant, a.armazem_id);
  SELECT descricao INTO v_atual_desc FROM public.endereco WHERE id = a.endereco_atual_id;

  v_hu := public._fn_abast_hu_por_codigo(v_tenant, p_codigo);
  IF v_hu IS NULL THEN
    v_end := public._fn_abast_endereco_por_codigo(v_tenant, a.armazem_id, p_codigo);
    IF v_end IS NULL THEN
      RETURN jsonb_build_object('sucesso', false, 'codigo', 'CODIGO_NAO_ENCONTRADO',
        'mensagem', format('Nenhum endereço ou HU com o código %s.', COALESCE(p_codigo, '')));
    END IF;
    IF v_end <> a.endereco_atual_id THEN
      RETURN jsonb_build_object('sucesso', false, 'codigo', 'ENDERECO_DIFERENTE',
        'mensagem', format('Este não é o endereço da tarefa. Vá para %s.', v_atual_desc));
    END IF;
  ELSIF v_hu = a.hu_id THEN
    v_hu_conf := true; v_codigo := 'HU_CONFIRMADA';
  ELSIF r.etapa_coletor = 'DEVOLVER' OR a.endereco_atual_id <> a.endereco_origem_id THEN
    RETURN jsonb_build_object('sucesso', false, 'codigo', 'HU_DIFERENTE',
      'mensagem', format('Esta não é a HU da tarefa. Leia a HU %s.', (SELECT codigo_hu FROM public.hu WHERE id = a.hu_id)));
  ELSE
    -- Troca de HU: só aceita HU que a regra colocaria na lista (mesmo produto, pulmão do armazém, mistura do picking)
    SELECT h.*, e.armazem_id AS e_armazem, e.tipo_endereco::text AS e_tipo, e.nivel AS e_nivel, e.situacao::text AS e_situacao
      INTO h2 FROM public.hu h LEFT JOIN public.endereco e ON e.id = h.endereco_id WHERE h.id = v_hu FOR UPDATE OF h;
    IF h2.status <> 'ARMAZENADA' OR h2.e_armazem IS DISTINCT FROM a.armazem_id OR h2.e_tipo <> 'PULMAO'
       OR h2.e_situacao NOT IN ('LIVRE', 'OCUPADO') OR public._fn_endereco_eh_staging(h2.endereco_id)
       OR COALESCE(h2.disponibilidade::text, 'DISPONIVEL') IN ('EM_MOVIMENTO', 'BLOQUEADA', 'DESCARTADA')
       OR EXISTS (SELECT 1 FROM public.abast_tarefa x WHERE x.hu_id = v_hu AND x.etapa IN ('AGUARDANDO_DESCIDA', 'PRONTA', 'AGUARDANDO_DEVOLUCAO')) THEN
      RETURN jsonb_build_object('sucesso', false, 'codigo', 'HU_TROCA_RECUSADA',
        'mensagem', format('A HU %s não pode substituir a da tarefa: ela não está armazenada e livre num pulmão deste armazém.', h2.codigo_hu));
    END IF;
    v_exige2 := h2.e_nivel > cfg.nivel_sem;
    IF v_exige2 IS DISTINCT FROM a.exige_empilhadeira THEN
      RETURN jsonb_build_object('sucesso', false, 'codigo', 'HU_TROCA_RECUSADA',
        'mensagem', format('A HU %s está em outra altura (com ou sem empilhadeira). Use a HU %s ou peça ao gestor para gerar de novo.',
                           h2.codigo_hu, (SELECT codigo_hu FROM public.hu WHERE id = a.hu_id)));
    END IF;
    SELECT eg.* INTO l2 FROM public.estoque_geral eg
     WHERE eg.hu_id = v_hu AND eg.produto_id = a.produto_id AND eg.quantidade_disponivel > 0
       AND (eg.data_validade = DATE '1900-01-01' OR eg.data_validade >= current_date)
       AND (public._fn_picking_aceita(v_tenant, a.armazem_id, a.produto_id, a.picking_endereco_id,
              NULLIF(eg.lote, ''), NULLIF(eg.data_validade, DATE '1900-01-01'), 0)->>'valido')::boolean
     ORDER BY NULLIF(eg.data_validade, DATE '1900-01-01') NULLS LAST, eg.quantidade_disponivel DESC
     LIMIT 1 FOR UPDATE;
    IF NOT FOUND THEN
      RETURN jsonb_build_object('sucesso', false, 'codigo', 'HU_TROCA_RECUSADA',
        'mensagem', format('A HU %s não tem saldo deste produto que possa entrar no picking (lote, validade ou mistura).', h2.codigo_hu));
    END IF;
    SELECT codigo_hu INTO v_antigo FROM public.hu WHERE id = a.hu_id;
    v_qtd := LEAST((SELECT COALESCE(sum(quantidade), 0) FROM public.abast_reserva WHERE tarefa_id = a.tarefa_id AND ativa AND tipo = 'PICKING'),
                   l2.quantidade_disponivel);
    PERFORM public._fn_abast_liberar(a.tarefa_id);
    UPDATE public.hu SET disponibilidade = 'DISPONIVEL' WHERE id = a.hu_id AND disponibilidade = 'EM_MOVIMENTO';
    PERFORM public._fn_abast_reservar(a.tarefa_id, l2.id, 'PICKING', v_qtd);
    SELECT COALESCE(sum(quantidade_total), 0), count(*) INTO v_total2, v_linhas2
      FROM public.estoque_geral WHERE hu_id = v_hu AND quantidade_total > 0;
    v_cam := CASE WHEN v_linhas2 = 1 AND v_total2 = v_qtd THEN 'INTEIRA' WHEN a.exige_empilhadeira THEN 'DESCER' ELSE 'NO_LUGAR' END;
    v_unid := CASE WHEN v_cam = 'INTEIRA' THEN 'HU_INTEIRA' WHEN a.fator > 1 AND v_qtd >= a.fator THEN 'CAIXA' ELSE 'UNIDADE' END;
    UPDATE public.abast_tarefa SET hu_id = v_hu, linha_origem_id = l2.id, endereco_origem_id = h2.endereco_id,
           endereco_atual_id = h2.endereco_id, quantidade_planejada = v_qtd, caminho = v_cam, unidade = v_unid,
           motivo = format('HU trocada na coleta (era %s)', v_antigo), updated_at = now()
     WHERE tarefa_id = a.tarefa_id;
    UPDATE public.tarefa SET id_local_origem = h2.endereco_id, quantidade_requerida = v_qtd WHERE id = a.tarefa_id;
    IF a.tarefa_descer_id IS NOT NULL THEN
      UPDATE public.tarefa SET id_local_origem = h2.endereco_id, quantidade_requerida = v_total2 WHERE id = a.tarefa_descer_id;
    END IF;
    PERFORM public._fn_hu_evento(v_tenant, v_hu, 'TROCA_ABASTECIMENTO', 'ARMAZENADA', 'ARMAZENADA', v_usuario,
      format('Lida no lugar da HU %s no abastecimento.', v_antigo), jsonb_build_object('tarefa_id', a.tarefa_id, 'hu_anterior', v_antigo), NULL);
    SELECT * INTO a FROM public.abast_tarefa WHERE tarefa_id = r.tarefa_principal;
    v_codigo := 'HU_TROCADA'; v_hu_conf := true;
  END IF;

  -- Modo direto com empilhadeira: ao confirmar a HU, ela sai da posição com o operador e o resto fica travado
  IF v_hu_conf AND r.etapa_coletor = 'ABASTECER' AND a.modo_execucao = 'DIRETO' AND a.exige_empilhadeira
     AND a.hu_id <> public.hu_padrao() THEN
    v_estranho := public._fn_abast_reservar_hu_resto(a.tarefa_id);
    IF v_estranho > 0 THEN
      RETURN jsonb_build_object('sucesso', false, 'codigo', 'HU_SALDO_BLOQUEADO',
        'mensagem', format('A HU tem %s un. bloqueadas por outra rotina (inventário ou separação). Peça ao gestor para conferir.', v_estranho));
    END IF;
  END IF;

  PERFORM public.rpc_tarefa_iniciar(ARRAY[p_tarefa_id], v_usuario, 'BIPE_ORIGEM', NULL);
  UPDATE public.tarefa SET status = 'EM_ANDAMENTO' WHERE id = p_tarefa_id AND status IN ('CRIADA', 'ATRIBUIDA');

  RETURN jsonb_build_object('sucesso', true, 'codigo', v_codigo,
    'mensagem', CASE WHEN v_codigo = 'HU_TROCADA' THEN 'HU trocada. A reserva passou para esta HU.'
                     WHEN v_hu_conf THEN 'HU confirmada.' ELSE 'Endereço confirmado. Leia a HU.' END,
    'dados', public._fn_abast_item_json(a.tarefa_id) || jsonb_build_object('etapa_coletor', r.etapa_coletor,
      'tarefa_acao_id', p_tarefa_id, 'hu_confirmada', v_hu_conf,
      'precisa_hu', NOT v_hu_conf AND a.hu_id <> public.hu_padrao(),
      'staging', CASE WHEN r.etapa_coletor = 'DESCER' THEN cfg.staging_desc END));
END $function$;

-- ───────────── Descer a HU ao staging (empilhador) ─────────────
-- No misto, p_modo = 'DIRETO' leva a HU direto ao picking (a mesma pessoa segue a tarefa).
CREATE OR REPLACE FUNCTION public.rpc_coletor_abast_descer(p_tarefa_id uuid, p_codigo_staging text DEFAULT NULL, p_modo text DEFAULT NULL,
  p_id_operacao uuid DEFAULT NULL)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public'
AS $function$
DECLARE v_ctx jsonb; v_tenant uuid; v_usuario uuid; r record; a record; cfg record; v_err jsonb; v_r jsonb; v_end uuid;
  l record; v_linha_pk uuid; v_total numeric := 0; v_estranho numeric; v_hu record; v_assumiu boolean := false;
BEGIN
  v_ctx := public._fn_abast_contexto(ARRAY['coletor.abastecimento.descer-hu:EXECUTE']);
  IF NOT (v_ctx->>'sucesso')::boolean THEN RETURN v_ctx; END IF;
  v_tenant := (v_ctx->>'tenant_id')::uuid; v_usuario := (v_ctx->>'usuario_id')::uuid;
  v_r := public._fn_abast_op_ler(v_tenant, p_id_operacao);
  IF v_r IS NOT NULL THEN RETURN v_r; END IF;

  SELECT * INTO r FROM public._fn_abast_resolver(v_tenant, p_tarefa_id);
  IF r.tarefa_principal IS NULL OR r.etapa_coletor <> 'DESCER' THEN
    RETURN jsonb_build_object('sucesso', false, 'codigo', 'TAREFA_NAO_ENCONTRADA', 'mensagem', 'Tarefa de descida não encontrada.');
  END IF;
  SELECT * INTO a FROM public.abast_tarefa WHERE tarefa_id = r.tarefa_principal FOR UPDATE;
  IF a.etapa <> 'AGUARDANDO_DESCIDA' THEN
    RETURN jsonb_build_object('sucesso', false, 'codigo', 'ABAST_ETAPA_INVALIDA', 'mensagem', 'Esta HU já desceu. Volte à lista.');
  END IF;
  v_err := public._fn_abast_assumir(p_tarefa_id, v_usuario);
  IF v_err IS NOT NULL THEN RETURN v_err; END IF;
  SELECT * INTO cfg FROM public._fn_abast_config(v_tenant, a.armazem_id);
  SELECT * INTO v_hu FROM public.hu WHERE id = a.hu_id FOR UPDATE;

  v_estranho := public._fn_abast_reservar_hu_resto(a.tarefa_id, true);
  IF v_estranho > 0 THEN
    RETURN jsonb_build_object('sucesso', false, 'codigo', 'HU_SALDO_BLOQUEADO',
      'mensagem', format('A HU tem %s un. bloqueadas por outra rotina (inventário ou separação). Peça ao gestor para conferir.', v_estranho));
  END IF;

  IF p_modo = 'DIRETO' THEN
    IF a.modo_config <> 'MISTO' THEN
      RETURN jsonb_build_object('sucesso', false, 'codigo', 'MODO_NAO_PERMITIDO',
        'mensagem', 'Este armazém usa o staging. Leve a HU ao staging.');
    END IF;
    -- Misto, "Levar ao picking": a descida termina sem movimento e a principal segue com este operador
    PERFORM public._fn_abast_reservar_hu_resto(a.tarefa_id);
    UPDATE public.tarefa SET status = 'CONCLUIDA', concluido_em = now(), quantidade_executada = 0 WHERE id = p_tarefa_id;
    UPDATE public.abast_tarefa SET modo_execucao = 'DIRETO', etapa = 'PRONTA', updated_at = now() WHERE tarefa_id = a.tarefa_id;
    v_err := public._fn_abast_assumir(a.tarefa_id, v_usuario);
    UPDATE public.tarefa SET status = 'EM_ANDAMENTO' WHERE id = a.tarefa_id AND status IN ('CRIADA', 'ATRIBUIDA');
    PERFORM public._fn_hu_evento(v_tenant, a.hu_id, 'DESCIDA_DIRETO', 'ARMAZENADA', 'ARMAZENADA', v_usuario,
      'Descida para levar direto ao picking.', jsonb_build_object('tarefa_id', a.tarefa_id), NULL);
    PERFORM public._fn_abast_recalcular(a.abastecimento_id);
    RETURN public._fn_abast_op_gravar(v_tenant, p_id_operacao, 'rpc_coletor_abast_descer', jsonb_build_object(
      'sucesso', true, 'codigo', 'HU_COM_VOCE', 'mensagem', 'Leve a HU ao picking.',
      'dados', public._fn_abast_item_json(a.tarefa_id) || jsonb_build_object('proximo', 'ABASTECER', 'tarefa_acao_id', a.tarefa_id)));
  END IF;

  IF cfg.staging_id IS NULL THEN
    RETURN jsonb_build_object('sucesso', false, 'codigo', 'ABAST_STAGING_OBRIGATORIO',
      'mensagem', 'O armazém não tem endereço de staging. Peça ao gestor para configurar.');
  END IF;
  v_end := public._fn_abast_endereco_por_codigo(v_tenant, a.armazem_id, p_codigo_staging);
  IF v_end IS DISTINCT FROM cfg.staging_id THEN
    RETURN jsonb_build_object('sucesso', false, 'codigo', 'STAGING_DIFERENTE',
      'mensagem', format('Este não é o staging. Deixe a HU em %s.', cfg.staging_desc));
  END IF;

  PERFORM public._fn_abast_reservar_hu_resto(a.tarefa_id);
  SELECT ar.estoque_geral_id INTO v_linha_pk FROM public.abast_reserva ar
   WHERE ar.tarefa_id = a.tarefa_id AND ar.ativa AND ar.tipo = 'PICKING' ORDER BY ar.criado_em LIMIT 1;
  FOR l IN SELECT eg.* FROM public.estoque_geral eg
            WHERE eg.hu_id = a.hu_id AND eg.tenant_id = v_tenant AND eg.quantidade_total > 0 ORDER BY eg.id LOOP
    PERFORM public._fn_abast_mover(p_tarefa_id, a.tarefa_id, v_usuario, l.id, l.quantidade_total, cfg.staging_id, a.hu_id, true,
                                   l.id IS DISTINCT FROM v_linha_pk);
    v_total := v_total + l.quantidade_total;
  END LOOP;

  UPDATE public.abast_tarefa SET endereco_atual_id = cfg.staging_id, staging_desde = now(), etapa = 'PRONTA', updated_at = now()
   WHERE tarefa_id = a.tarefa_id;
  UPDATE public.tarefa SET status = 'CONCLUIDA', concluido_em = now(), quantidade_executada = v_total WHERE id = p_tarefa_id;
  PERFORM public._fn_hu_evento(v_tenant, a.hu_id, 'DESCIDA_STAGING', 'ARMAZENADA', 'ARMAZENADA', v_usuario,
    format('Descida ao staging %s (estava em %s).', cfg.staging_desc, (SELECT descricao FROM public.endereco WHERE id = a.endereco_origem_id)),
    jsonb_build_object('tarefa_id', a.tarefa_id, 'staging', cfg.staging_desc, 'estava_em_id', a.endereco_origem_id), NULL);

  -- Quem também é abastecedor recebe a sequência numa tela só
  IF public.fn_usuario_tem_permissao(v_usuario, 'coletor.abastecimento.abastecer', 'EXECUTE') THEN
    v_err := public._fn_abast_assumir(a.tarefa_id, v_usuario);
    v_assumiu := v_err IS NULL;
  END IF;
  PERFORM public._fn_abast_recalcular(a.abastecimento_id);

  RETURN public._fn_abast_op_gravar(v_tenant, p_id_operacao, 'rpc_coletor_abast_descer', jsonb_build_object(
    'sucesso', true, 'codigo', 'HU_NO_STAGING', 'mensagem', format('HU %s no staging %s.', v_hu.codigo_hu, cfg.staging_desc),
    'dados', public._fn_abast_item_json(a.tarefa_id) || jsonb_build_object(
      'proximo', CASE WHEN v_assumiu THEN 'ABASTECER' END, 'tarefa_acao_id', CASE WHEN v_assumiu THEN a.tarefa_id END)));
END $function$;

-- ───────────── Entregar no picking ─────────────
CREATE OR REPLACE FUNCTION public.rpc_coletor_abast_entregar(p_tarefa_id uuid, p_codigo_picking text, p_quantidade numeric,
  p_id_operacao uuid DEFAULT NULL)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public'
AS $function$
DECLARE v_ctx jsonb; v_tenant uuid; v_usuario uuid; a record; v_err jsonb; v_r jsonb; v_picking uuid;
BEGIN
  v_ctx := public._fn_abast_contexto(NULL);
  IF NOT (v_ctx->>'sucesso')::boolean THEN RETURN v_ctx; END IF;
  v_tenant := (v_ctx->>'tenant_id')::uuid; v_usuario := (v_ctx->>'usuario_id')::uuid;
  v_r := public._fn_abast_op_ler(v_tenant, p_id_operacao);
  IF v_r IS NOT NULL THEN RETURN v_r; END IF;

  SELECT * INTO a FROM public.abast_tarefa WHERE tarefa_id = p_tarefa_id AND tenant_id = v_tenant FOR UPDATE;
  IF NOT FOUND THEN
    RETURN jsonb_build_object('sucesso', false, 'codigo', 'TAREFA_NAO_ENCONTRADA', 'mensagem', 'Tarefa de abastecimento não encontrada.');
  END IF;
  IF NOT public.fn_usuario_tem_permissao(v_usuario, public._fn_abast_permissao_etapa('ABASTECER', a.modo_execucao, a.exige_empilhadeira), 'EXECUTE') THEN
    RETURN jsonb_build_object('sucesso', false, 'codigo', 'SEM_PERMISSAO',
      'mensagem', 'Seu perfil não tem permissão para esta etapa do abastecimento. Peça ao administrador em Perfis de Acesso.');
  END IF;
  v_err := public._fn_abast_assumir(p_tarefa_id, v_usuario);
  IF v_err IS NOT NULL THEN RETURN v_err; END IF;

  v_picking := public._fn_abast_endereco_por_codigo(v_tenant, a.armazem_id, p_codigo_picking);
  IF v_picking IS NULL THEN
    RETURN jsonb_build_object('sucesso', false, 'codigo', 'ENDERECO_NAO_ENCONTRADO',
      'mensagem', format('Nenhum endereço com o código %s.', COALESCE(p_codigo_picking, '')));
  END IF;
  -- Modo direto com empilhadeira: se ninguém conferiu a HU antes, ela sai agora com o operador
  IF a.modo_execucao = 'DIRETO' AND a.exige_empilhadeira AND a.hu_id <> public.hu_padrao() THEN
    IF public._fn_abast_reservar_hu_resto(p_tarefa_id) > 0 THEN
      RETURN jsonb_build_object('sucesso', false, 'codigo', 'HU_SALDO_BLOQUEADO',
        'mensagem', 'A HU tem saldo bloqueado por outra rotina (inventário ou separação). Peça ao gestor para conferir.');
    END IF;
  END IF;

  v_r := public._fn_abast_entregar(p_tarefa_id, v_usuario, v_picking, p_quantidade);
  RETURN public._fn_abast_op_gravar(v_tenant, p_id_operacao, 'rpc_coletor_abast_entregar', v_r);
END $function$;

-- ───────────── Devolver: opções e gravação ─────────────
CREATE OR REPLACE FUNCTION public.rpc_coletor_abast_devolver_opcoes(p_tarefa_id uuid, p_tamanho text DEFAULT NULL)
RETURNS jsonb
LANGUAGE plpgsql
STABLE SECURITY DEFINER
SET search_path TO 'public'
AS $function$
DECLARE v_ctx jsonb; v_tenant uuid; v_usuario uuid; r record; a record; v_hu record; v_estava jsonb; v_sug jsonb; v_juntar jsonb;
  v_conteudo jsonb; v_regra record; v_tam_ord integer;
BEGIN
  v_ctx := public._fn_abast_contexto(NULL);
  IF NOT (v_ctx->>'sucesso')::boolean THEN RETURN v_ctx; END IF;
  v_tenant := (v_ctx->>'tenant_id')::uuid; v_usuario := (v_ctx->>'usuario_id')::uuid;
  SELECT * INTO r FROM public._fn_abast_resolver(v_tenant, p_tarefa_id);
  IF r.tarefa_principal IS NULL OR r.etapa_coletor <> 'DEVOLVER' THEN
    RETURN jsonb_build_object('sucesso', false, 'codigo', 'TAREFA_NAO_ENCONTRADA', 'mensagem', 'Tarefa de devolução não encontrada.');
  END IF;
  SELECT * INTO a FROM public.abast_tarefa WHERE tarefa_id = r.tarefa_principal;
  IF NOT public.fn_usuario_tem_permissao(v_usuario, public._fn_abast_permissao_etapa('DEVOLVER', a.modo_execucao, a.exige_empilhadeira), 'EXECUTE') THEN
    RETURN jsonb_build_object('sucesso', false, 'codigo', 'SEM_PERMISSAO',
      'mensagem', 'Seu perfil não tem permissão para esta etapa do abastecimento. Peça ao administrador em Perfis de Acesso.');
  END IF;
  SELECT * INTO v_hu FROM public.hu WHERE id = a.hu_id;
  SELECT * INTO v_regra FROM public.regra_armazenagem ra WHERE ra.tenant_id = v_tenant AND ra.armazem_id = a.armazem_id AND ra.ativo LIMIT 1;
  v_tam_ord := array_position(enum_range(NULL::public.enum_tamanho_hu), COALESCE(p_tamanho, v_hu.tamanho::text)::public.enum_tamanho_hu);

  SELECT COALESCE(jsonb_agg(jsonb_build_object('sku', p.sku, 'descricao', p.descricao, 'quantidade', eg.quantidade_total,
           'lote', NULLIF(eg.lote, ''), 'validade', NULLIF(eg.data_validade, DATE '1900-01-01')) ORDER BY p.sku), '[]'::jsonb)
    INTO v_conteudo
    FROM public.estoque_geral eg JOIN public.produto p ON p.id = eg.produto_id
   WHERE eg.hu_id = a.hu_id AND eg.quantidade_total > 0;

  -- "Estava em": avaliado como na Armazenar HU, com o tamanho informado
  SELECT jsonb_build_object('endereco_id', c.endereco_id, 'endereco', c.descricao, 'codigo_endereco', c.codigo_endereco,
           'aceito', c.codigo_basico IS NULL AND c.ok_posicao AND c.ok_estrutura
                     AND (v_tam_ord IS NULL OR c.tamanho_max IS NULL
                          OR v_tam_ord <= array_position(enum_range(NULL::public.enum_tamanho_hu), c.tamanho_max::public.enum_tamanho_hu))
                     AND c.ok_altura AND c.ok_peso AND c.ok_m3,
           'mesmo_lugar', c.endereco_id = a.endereco_atual_id, 'livres', c.livres, 'tamanho_max', c.tamanho_max)
    INTO v_estava
    FROM public._fn_armz_pulmao_candidatos(v_tenant, a.armazem_id, a.hu_id, a.produto_id, a.endereco_origem_id) c;

  SELECT COALESCE(jsonb_agg(x.j ORDER BY x.ord), '[]'::jsonb) INTO v_sug FROM (
    SELECT jsonb_build_object('endereco_id', c.endereco_id, 'endereco', c.descricao, 'codigo_endereco', c.codigo_endereco,
             'livres', c.livres, 'tamanho_max', c.tamanho_max, 'mesmo_produto', c.mesmo_produto) AS j,
           row_number() OVER (ORDER BY (c.endereco_id = a.endereco_origem_id) DESC,
             CASE WHEN c.tamanho_max IS NOT NULL AND v_tam_ord IS NOT NULL
                  THEN array_position(enum_range(NULL::public.enum_tamanho_hu), c.tamanho_max::public.enum_tamanho_hu) - v_tam_ord END NULLS LAST,
             c.mesmo_produto DESC, c.distancia NULLS LAST, c.rua, c.predio, c.nivel, c.apto) AS ord
      FROM public._fn_armz_pulmao_candidatos(v_tenant, a.armazem_id, a.hu_id, a.produto_id, NULL) c
     WHERE c.codigo_basico IS NULL AND c.ok_posicao AND c.ok_estrutura AND c.ok_altura AND c.ok_peso AND c.ok_m3
       AND (v_tam_ord IS NULL OR c.tamanho_max IS NULL
            OR v_tam_ord <= array_position(enum_range(NULL::public.enum_tamanho_hu), c.tamanho_max::public.enum_tamanho_hu))
     ORDER BY 2 LIMIT 5) x;

  -- Juntar: HU armazenada e livre no pulmão do armazém, só com o mesmo produto quando a mistura de produto é proibida
  SELECT COALESCE(jsonb_agg(jsonb_build_object('hu_id', h.id, 'hu', h.codigo_hu, 'endereco', e.descricao,
           'quantidade', (SELECT sum(x.quantidade_total) FROM public.estoque_geral x WHERE x.hu_id = h.id AND x.quantidade_total > 0))
           ORDER BY abs(e.rua - eo.rua), abs(e.predio - eo.predio), e.nivel), '[]'::jsonb)
    INTO v_juntar
    FROM public.hu h
    JOIN public.endereco e ON e.id = h.endereco_id
    JOIN public.endereco eo ON eo.id = a.endereco_origem_id
   WHERE h.tenant_id = v_tenant AND h.id <> a.hu_id AND h.status = 'ARMAZENADA'
     AND e.armazem_id = a.armazem_id AND e.tipo_endereco = 'PULMAO' AND NOT public._fn_endereco_eh_staging(e.id)
     AND COALESCE(h.disponibilidade::text, 'DISPONIVEL') NOT IN ('EM_MOVIMENTO', 'BLOQUEADA', 'DESCARTADA')
     AND EXISTS (SELECT 1 FROM public.estoque_geral x WHERE x.hu_id = h.id AND x.produto_id = a.produto_id AND x.quantidade_total > 0)
     AND (COALESCE(v_regra.permite_mistura_sku, false)
          OR NOT EXISTS (SELECT 1 FROM public.estoque_geral x WHERE x.hu_id = h.id AND x.quantidade_total > 0 AND x.produto_id <> a.produto_id))
   LIMIT 5;

  RETURN jsonb_build_object('sucesso', true, 'dados', public._fn_abast_item_json(a.tarefa_id) || jsonb_build_object(
    'tarefa_acao_id', p_tarefa_id, 'hu', v_hu.codigo_hu, 'tamanho_atual', COALESCE(p_tamanho, v_hu.tamanho::text),
    'tamanhos', to_jsonb(enum_range(NULL::public.enum_tamanho_hu)), 'conteudo', v_conteudo,
    'estava_em', v_estava, 'sugestoes', v_sug, 'juntar_com', v_juntar));
END $function$;

CREATE OR REPLACE FUNCTION public.rpc_coletor_abast_devolver(p_tarefa_id uuid, p_codigo text, p_tamanho text DEFAULT NULL,
  p_id_operacao uuid DEFAULT NULL)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public'
AS $function$
DECLARE v_ctx jsonb; v_tenant uuid; v_usuario uuid; r record; a record; v_err jsonb; v_r jsonb; v_hu record; v_dest uuid; v_dest_desc text;
  v_alvo record; v_aval jsonb; l record; v_total numeric := 0; v_regra record; v_estava text; v_linha_pk uuid; v_juntou boolean := false;
  v_conflito text;
BEGIN
  v_ctx := public._fn_abast_contexto(NULL);
  IF NOT (v_ctx->>'sucesso')::boolean THEN RETURN v_ctx; END IF;
  v_tenant := (v_ctx->>'tenant_id')::uuid; v_usuario := (v_ctx->>'usuario_id')::uuid;
  v_r := public._fn_abast_op_ler(v_tenant, p_id_operacao);
  IF v_r IS NOT NULL THEN RETURN v_r; END IF;

  SELECT * INTO r FROM public._fn_abast_resolver(v_tenant, p_tarefa_id);
  IF r.tarefa_principal IS NULL OR r.etapa_coletor <> 'DEVOLVER' THEN
    RETURN jsonb_build_object('sucesso', false, 'codigo', 'TAREFA_NAO_ENCONTRADA', 'mensagem', 'Tarefa de devolução não encontrada.');
  END IF;
  SELECT * INTO a FROM public.abast_tarefa WHERE tarefa_id = r.tarefa_principal FOR UPDATE;
  IF NOT public.fn_usuario_tem_permissao(v_usuario, public._fn_abast_permissao_etapa('DEVOLVER', a.modo_execucao, a.exige_empilhadeira), 'EXECUTE') THEN
    RETURN jsonb_build_object('sucesso', false, 'codigo', 'SEM_PERMISSAO',
      'mensagem', 'Seu perfil não tem permissão para esta etapa do abastecimento. Peça ao administrador em Perfis de Acesso.');
  END IF;
  IF a.etapa <> 'AGUARDANDO_DEVOLUCAO' THEN
    RETURN jsonb_build_object('sucesso', false, 'codigo', 'ABAST_ETAPA_INVALIDA', 'mensagem', 'Esta HU já foi devolvida. Volte à lista.');
  END IF;
  v_err := public._fn_abast_assumir(p_tarefa_id, v_usuario);
  IF v_err IS NOT NULL THEN RETURN v_err; END IF;
  SELECT * INTO v_hu FROM public.hu WHERE id = a.hu_id FOR UPDATE;
  SELECT descricao INTO v_estava FROM public.endereco WHERE id = a.endereco_origem_id;
  SELECT * INTO v_regra FROM public.regra_armazenagem ra WHERE ra.tenant_id = v_tenant AND ra.armazem_id = a.armazem_id AND ra.ativo LIMIT 1;

  IF p_tamanho IS NOT NULL AND p_tamanho IS DISTINCT FROM v_hu.tamanho::text THEN
    IF NOT (p_tamanho = ANY (enum_range(NULL::public.enum_tamanho_hu)::text[])) THEN
      RETURN jsonb_build_object('sucesso', false, 'codigo', 'TAMANHO_INVALIDO', 'mensagem', 'Escolha um tamanho da lista.');
    END IF;
    UPDATE public.hu SET tamanho = p_tamanho::public.enum_tamanho_hu, updated_by = v_usuario WHERE id = a.hu_id;
  END IF;

  SELECT ar.estoque_geral_id INTO v_linha_pk FROM public.abast_reserva ar
   WHERE ar.tarefa_id = a.tarefa_id AND ar.ativa ORDER BY ar.criado_em LIMIT 1;

  SELECT h.*, e.armazem_id AS e_armazem, e.tipo_endereco::text AS e_tipo, e.descricao AS e_desc INTO v_alvo
    FROM public.hu h LEFT JOIN public.endereco e ON e.id = h.endereco_id
   WHERE h.id = public._fn_abast_hu_por_codigo(v_tenant, p_codigo);

  IF v_alvo.id IS NOT NULL THEN
    -- Juntar com outra HU já armazenada
    IF v_alvo.id = a.hu_id THEN
      RETURN jsonb_build_object('sucesso', false, 'codigo', 'HU_DIFERENTE',
        'mensagem', 'Leia o endereço de destino ou a HU com que vai juntar, não a própria HU.');
    END IF;
    IF v_alvo.status <> 'ARMAZENADA' OR v_alvo.e_armazem IS DISTINCT FROM a.armazem_id OR v_alvo.e_tipo <> 'PULMAO'
       OR public._fn_endereco_eh_staging(v_alvo.endereco_id)
       OR COALESCE(v_alvo.disponibilidade::text, 'DISPONIVEL') IN ('EM_MOVIMENTO', 'BLOQUEADA', 'DESCARTADA')
       OR EXISTS (SELECT 1 FROM public.abast_tarefa x WHERE x.hu_id = v_alvo.id AND x.etapa IN ('AGUARDANDO_DESCIDA', 'PRONTA', 'AGUARDANDO_DEVOLUCAO')) THEN
      RETURN jsonb_build_object('sucesso', false, 'codigo', 'JUNTAR_RECUSADO',
        'mensagem', format('A HU %s não está armazenada e livre num pulmão deste armazém.', v_alvo.codigo_hu));
    END IF;
    SELECT CASE
      WHEN NOT COALESCE(v_regra.permite_mistura_sku, false) AND EXISTS (
             SELECT 1 FROM public.estoque_geral x, public.estoque_geral y
              WHERE x.hu_id = a.hu_id AND x.quantidade_total > 0 AND y.hu_id = v_alvo.id AND y.quantidade_total > 0
                AND x.produto_id <> y.produto_id) THEN 'MISTURA_PRODUTO'
      WHEN NOT COALESCE(v_regra.permite_mistura_lote, false) AND EXISTS (
             SELECT 1 FROM public.estoque_geral x JOIN public.estoque_geral y ON y.produto_id = x.produto_id
               JOIN public.produto p ON p.id = x.produto_id
              WHERE x.hu_id = a.hu_id AND x.quantidade_total > 0 AND y.hu_id = v_alvo.id AND y.quantidade_total > 0
                AND p.tipo_controle::text IN ('LOTE', 'VALIDADE', 'SERIE') AND x.lote <> y.lote) THEN 'MISTURA_LOTE'
      WHEN NOT COALESCE(v_regra.permite_mistura_validade, false) AND EXISTS (
             SELECT 1 FROM public.estoque_geral x JOIN public.estoque_geral y ON y.produto_id = x.produto_id
               JOIN public.produto p ON p.id = x.produto_id
              WHERE x.hu_id = a.hu_id AND x.quantidade_total > 0 AND y.hu_id = v_alvo.id AND y.quantidade_total > 0
                AND p.tipo_controle::text = 'VALIDADE'
                AND abs(x.data_validade - y.data_validade) > COALESCE(v_regra.tolerancia_validade_dias, 0)) THEN 'MISTURA_VALIDADE'
      END INTO v_conflito;
    IF v_conflito IS NOT NULL THEN
      RETURN jsonb_build_object('sucesso', false, 'codigo', v_conflito,
        'mensagem', CASE v_conflito WHEN 'MISTURA_PRODUTO' THEN format('A HU %s tem outro produto e este armazém não mistura produtos.', v_alvo.codigo_hu)
                                    WHEN 'MISTURA_LOTE' THEN format('A HU %s tem outro lote e este armazém não mistura lotes.', v_alvo.codigo_hu)
                                    ELSE format('A HU %s tem outra validade fora da tolerância do armazém.', v_alvo.codigo_hu) END);
    END IF;
    v_dest := v_alvo.endereco_id; v_dest_desc := v_alvo.e_desc;
    -- A HU devolvida se encerra (Descartada) antes da baixa; o conteúdo passa para a de destino
    UPDATE public.hu SET status = 'DESCARTADA', disponibilidade = 'DESCARTADA', ativo = false, encerrada_em = now(), updated_by = v_usuario
     WHERE id = a.hu_id;
    FOR l IN SELECT eg.* FROM public.estoque_geral eg WHERE eg.hu_id = a.hu_id AND eg.quantidade_total > 0 ORDER BY eg.id LOOP
      PERFORM public._fn_abast_mover(p_tarefa_id, a.tarefa_id, v_usuario, l.id, l.quantidade_total, v_dest, v_alvo.id, false,
                                     l.id IS DISTINCT FROM v_linha_pk);
      v_total := v_total + l.quantidade_total;
    END LOOP;
    UPDATE public.hu_item SET hu_id = v_alvo.id, updated_at = now() WHERE hu_id = a.hu_id;
    PERFORM public._fn_hu_evento(v_tenant, a.hu_id, 'JUNTADA', 'ARMAZENADA', 'DESCARTADA', v_usuario,
      format('Juntada à HU %s em %s na devolução do abastecimento.', v_alvo.codigo_hu, v_dest_desc),
      jsonb_build_object('hu_destino', v_alvo.codigo_hu, 'endereco', v_dest_desc, 'quantidade', v_total, 'tarefa_id', a.tarefa_id), NULL);
    PERFORM public._fn_hu_evento(v_tenant, v_alvo.id, 'RECEBEU_JUNCAO', 'ARMAZENADA', 'ARMAZENADA', v_usuario,
      format('Recebeu o conteúdo da HU %s (%s un.).', v_hu.codigo_hu, v_total),
      jsonb_build_object('hu_origem', v_hu.codigo_hu, 'quantidade', v_total, 'tarefa_id', a.tarefa_id), NULL);
    v_juntou := true;
  ELSE
    v_dest := public._fn_abast_endereco_por_codigo(v_tenant, a.armazem_id, p_codigo);
    IF v_dest IS NULL THEN
      RETURN jsonb_build_object('sucesso', false, 'codigo', 'CODIGO_NAO_ENCONTRADO',
        'mensagem', format('Nenhum endereço ou HU com o código %s.', COALESCE(p_codigo, '')));
    END IF;
    v_aval := public._fn_armz_pulmao_avaliar(v_tenant, a.armazem_id, a.hu_id, v_dest);
    IF NOT (v_aval->>'aceito')::boolean THEN
      RETURN jsonb_build_object('sucesso', false, 'codigo', v_aval->>'codigo', 'mensagem', v_aval->>'mensagem');
    END IF;
    v_dest_desc := v_aval->>'endereco';
    IF v_dest <> a.endereco_atual_id THEN
      FOR l IN SELECT eg.* FROM public.estoque_geral eg WHERE eg.hu_id = a.hu_id AND eg.quantidade_total > 0 ORDER BY eg.id LOOP
        PERFORM public._fn_abast_mover(p_tarefa_id, a.tarefa_id, v_usuario, l.id, l.quantidade_total, v_dest, a.hu_id, false,
                                       l.id IS DISTINCT FROM v_linha_pk);
        v_total := v_total + l.quantidade_total;
      END LOOP;
    ELSE
      SELECT COALESCE(sum(quantidade_total), 0) INTO v_total FROM public.estoque_geral WHERE hu_id = a.hu_id AND quantidade_total > 0;
    END IF;
    UPDATE public.hu SET disponibilidade = 'DISPONIVEL', updated_by = v_usuario WHERE id = a.hu_id;
    PERFORM public._fn_hu_evento(v_tenant, a.hu_id, 'DEVOLVIDA', 'ARMAZENADA', 'ARMAZENADA', v_usuario,
      CASE WHEN v_dest = a.endereco_origem_id THEN format('Devolvida ao endereço de antes (%s).', v_dest_desc)
           ELSE format('Devolvida em %s (estava em %s).', v_dest_desc, v_estava) END,
      jsonb_build_object('endereco', v_dest_desc, 'estava_em', v_estava, 'destino_trocado', v_dest <> a.endereco_origem_id,
                         'tamanho', COALESCE(p_tamanho, v_hu.tamanho::text), 'quantidade', v_total, 'tarefa_id', a.tarefa_id), NULL);
  END IF;

  PERFORM public._fn_abast_liberar(a.tarefa_id);
  UPDATE public.abast_tarefa SET etapa = 'CONCLUIDA', endereco_atual_id = v_dest, staging_desde = NULL, updated_at = now()
   WHERE tarefa_id = a.tarefa_id;
  UPDATE public.tarefa SET status = 'CONCLUIDA', concluido_em = now(), quantidade_executada = v_total, id_local_destino = v_dest
   WHERE id = p_tarefa_id;
  PERFORM public._fn_abast_recalcular(a.abastecimento_id);

  RETURN public._fn_abast_op_gravar(v_tenant, p_id_operacao, 'rpc_coletor_abast_devolver', jsonb_build_object(
    'sucesso', true, 'codigo', CASE WHEN v_juntou THEN 'HU_JUNTADA' ELSE 'HU_DEVOLVIDA' END,
    'mensagem', CASE WHEN v_juntou THEN format('HU %s juntada à HU %s em %s.', v_hu.codigo_hu, v_alvo.codigo_hu, v_dest_desc)
                     ELSE format('HU %s guardada em %s.', v_hu.codigo_hu, v_dest_desc) END,
    'dados', jsonb_build_object('tarefa_id', a.tarefa_id, 'endereco', v_dest_desc, 'quantidade', v_total,
      'destino_trocado', v_dest <> a.endereco_origem_id, 'juntou', v_juntou)));
END $function$;

-- ───────────── Tela antiga (fase 1): coleta e entrega pelo mesmo núcleo ─────────────
CREATE OR REPLACE FUNCTION public.rpc_coletor_abastecimento_confirmar_coleta(p_tenant_id uuid, p_empresa_id uuid, p_tarefa_id uuid,
  p_endereco_origem_id uuid, p_quantidade numeric, p_usuario_id uuid)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public'
AS $function$
DECLARE v_usuario uuid; t record; a record; cfg record; v_n integer; l record; v_res numeric; v_pend numeric; v_exec uuid;
  v_err jsonb; v_linha uuid; v_qtd numeric;
BEGIN
  PERFORM public.assert_tenant_match(p_tenant_id);
  v_usuario := public._fn_usuario_chamador(p_tenant_id, p_usuario_id);
  IF NOT (public.fn_usuario_tem_permissao(v_usuario, 'coletor.movimentos', 'EXECUTE')
          OR public.fn_usuario_tem_permissao(v_usuario, 'coletor.abastecimento.abastecer', 'EXECUTE')
          OR public.fn_usuario_tem_permissao(v_usuario, 'coletor.abastecimento.descer-hu', 'EXECUTE')) THEN
    RETURN jsonb_build_object('sucesso', false, 'codigo', 'SEM_PERMISSAO', 'mensagem', 'Seu perfil não tem permissão para abastecer.');
  END IF;

  SELECT * INTO t FROM public.tarefa WHERE id = p_tarefa_id AND tenant_id = p_tenant_id FOR UPDATE;
  IF NOT FOUND THEN
    RETURN jsonb_build_object('sucesso', false, 'codigo', 'TAREFA_NAO_ENCONTRADA', 'mensagem', 'Tarefa não encontrada.');
  END IF;
  IF t.status IN ('CONCLUIDA', 'CANCELADA') THEN
    RETURN jsonb_build_object('sucesso', false, 'codigo', 'TAREFA_JA_CONCLUIDA', 'mensagem', 'Tarefa já concluída ou cancelada.');
  END IF;

  SELECT * INTO a FROM public.abast_tarefa WHERE tarefa_id = p_tarefa_id FOR UPDATE;
  IF NOT FOUND THEN
    -- Tarefa gerada antes do plano novo: monta o plano agora, com a linha certa do endereço (R3)
    IF t.id_documento_origem IS NULL THEN
      RETURN jsonb_build_object('sucesso', false, 'codigo', 'TAREFA_SEM_DOCUMENTO', 'mensagem', 'Tarefa sem documento de abastecimento. Gere de novo.');
    END IF;
    SELECT count(*) INTO v_n FROM public.estoque_geral eg
     WHERE eg.tenant_id = p_tenant_id AND eg.empresa_id = t.empresa_id AND eg.produto_id = t.produto_id
       AND eg.endereco_id = p_endereco_origem_id AND eg.quantidade_disponivel > 0;
    IF v_n > 1 THEN
      RETURN jsonb_build_object('sucesso', false, 'codigo', 'HU_OBRIGATORIA',
        'mensagem', 'Há mais de uma HU ou lote deste produto no endereço. Leia a HU para dizer de qual tirar.');
    END IF;
    SELECT eg.* INTO l FROM public.estoque_geral eg
     WHERE eg.tenant_id = p_tenant_id AND eg.empresa_id = t.empresa_id AND eg.produto_id = t.produto_id
       AND eg.endereco_id = p_endereco_origem_id AND eg.quantidade_disponivel > 0;
    IF NOT FOUND THEN
      RETURN jsonb_build_object('sucesso', false, 'codigo', 'SALDO_INSUFICIENTE', 'mensagem', 'Saldo insuficiente no endereço de origem.');
    END IF;
    v_qtd := LEAST(GREATEST(t.quantidade_requerida - COALESCE(t.quantidade_executada, 0), 0), l.quantidade_disponivel);
    IF v_qtd <= 0 THEN
      RETURN jsonb_build_object('sucesso', false, 'codigo', 'SALDO_DISPONIVEL_INSUFICIENTE',
        'mensagem', format('Saldo disponível insuficiente. Disponível: %s', l.quantidade_disponivel));
    END IF;
    SELECT * INTO cfg FROM public._fn_abast_config(p_tenant_id, COALESCE(t.armazem_id, (SELECT armazem_id FROM public.endereco WHERE id = p_endereco_origem_id)));
    UPDATE public.tarefa SET tipo_documento_origem = 'ABASTECIMENTO' WHERE id = p_tarefa_id AND tipo_documento_origem IS NULL;
    PERFORM public._fn_abast_reservar(p_tarefa_id, l.id, 'PICKING', v_qtd);
    INSERT INTO public.abast_tarefa (tarefa_id, tenant_id, empresa_id, armazem_id, abastecimento_id, produto_id, picking_endereco_id,
      hu_id, linha_origem_id, endereco_origem_id, endereco_atual_id, modo_config, modo_execucao, caminho, unidade, fator,
      exige_empilhadeira, etapa, quantidade_planejada, motivo)
    VALUES (p_tarefa_id, p_tenant_id, t.empresa_id, COALESCE(t.armazem_id, (SELECT armazem_id FROM public.endereco WHERE id = p_endereco_origem_id)),
      t.id_documento_origem, t.produto_id, t.id_local_destino, l.hu_id, l.id, p_endereco_origem_id, p_endereco_origem_id,
      cfg.modo, 'DIRETO', 'NO_LUGAR', 'UNIDADE', 1, false, 'PRONTA', v_qtd, 'Tarefa anterior ao plano novo');
    SELECT * INTO a FROM public.abast_tarefa WHERE tarefa_id = p_tarefa_id;
  END IF;

  IF a.etapa <> 'PRONTA' THEN
    RETURN jsonb_build_object('sucesso', false, 'codigo', 'ABAST_ETAPA_INVALIDA',
      'mensagem', CASE a.etapa WHEN 'AGUARDANDO_DESCIDA' THEN 'Esta tarefa precisa da descida da HU pelo empilhador.'
                               ELSE 'Esta tarefa não está pronta para coleta.' END);
  END IF;
  IF p_endereco_origem_id IS DISTINCT FROM a.endereco_atual_id THEN
    RETURN jsonb_build_object('sucesso', false, 'codigo', 'ENDERECO_ORIGEM_INVALIDO', 'mensagem', 'Endereço de origem não corresponde à tarefa.');
  END IF;
  v_err := public._fn_abast_assumir(p_tarefa_id, v_usuario);
  IF v_err IS NOT NULL THEN RETURN v_err; END IF;

  SELECT COALESCE(sum(ar.quantidade), 0), (array_agg(ar.estoque_geral_id ORDER BY ar.criado_em))[1] INTO v_res, v_linha
    FROM public.abast_reserva ar WHERE ar.tarefa_id = p_tarefa_id AND ar.ativa AND ar.tipo = 'PICKING';
  SELECT COALESCE(sum(te.quantidade_executada), 0) INTO v_pend FROM public.tarefa_execucao te
   WHERE te.tarefa_id = p_tarefa_id AND te.status = 'COLETA_PENDENTE';
  IF p_quantidade IS NULL OR p_quantidade <= 0 OR v_pend + p_quantidade > v_res THEN
    RETURN jsonb_build_object('sucesso', false, 'codigo', 'QUANTIDADE_EXCEDIDA',
      'mensagem', format('Quantidade excede o requerido. Máximo permitido: %s', GREATEST(v_res - v_pend, 0)),
      'dados', jsonb_build_object('maximo_permitido', GREATEST(v_res - v_pend, 0)));
  END IF;
  SELECT * INTO l FROM public.estoque_geral WHERE id = v_linha;

  INSERT INTO public.tarefa_execucao (tenant_id, tarefa_id, usuario_id, status, iniciado_em, quantidade_executada,
    hu, lote, validade, fabricacao, endereco_origem_id, endereco_destino_id)
  VALUES (p_tenant_id, p_tarefa_id, v_usuario, 'COLETA_PENDENTE', now(), p_quantidade,
    l.hu_id, l.lote, l.data_validade, l.data_fabricacao, p_endereco_origem_id, a.picking_endereco_id)
  RETURNING id INTO v_exec;
  UPDATE public.tarefa SET status = 'EM_ANDAMENTO' WHERE id = p_tarefa_id AND status <> 'EM_ANDAMENTO';

  RETURN jsonb_build_object('sucesso', true, 'codigo', 'COLETA_CONFIRMADA', 'mensagem', 'Coleta confirmada com sucesso.',
    'dados', jsonb_build_object('execucao_id', v_exec));
END $function$;

CREATE OR REPLACE FUNCTION public.rpc_coletor_abastecimento_confirmar_entrega(p_tenant_id uuid, p_empresa_id uuid, p_tarefa_id uuid,
  p_tarefa_execucao_id uuid, p_endereco_destino_id uuid, p_quantidade numeric, p_usuario_id uuid)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public'
AS $function$
DECLARE v_usuario uuid; te record; v_r jsonb;
BEGIN
  PERFORM public.assert_tenant_match(p_tenant_id);
  v_usuario := public._fn_usuario_chamador(p_tenant_id, p_usuario_id);
  SELECT * INTO te FROM public.tarefa_execucao
   WHERE id = p_tarefa_execucao_id AND tarefa_id = p_tarefa_id AND tenant_id = p_tenant_id FOR UPDATE;
  IF NOT FOUND THEN
    RETURN jsonb_build_object('sucesso', false, 'codigo', 'EXECUCAO_NAO_ENCONTRADA', 'mensagem', 'Execução de coleta não encontrada.');
  END IF;
  IF te.status <> 'COLETA_PENDENTE' THEN
    RETURN jsonb_build_object('sucesso', false, 'codigo', 'COLETA_JA_ENTREGUE',
      'mensagem', format('Coleta já foi entregue ou cancelada (status: %s).', te.status), 'dados', jsonb_build_object('status_atual', te.status));
  END IF;
  IF p_quantidade > te.quantidade_executada THEN
    RETURN jsonb_build_object('sucesso', false, 'codigo', 'QUANTIDADE_EXCEDE_COLETA',
      'mensagem', format('Quantidade maior que o coletado. Coletado: %s', te.quantidade_executada),
      'dados', jsonb_build_object('coletado', te.quantidade_executada));
  END IF;

  -- A coleta pendente vira registro de etapa; o movimento real é a execução que o núcleo grava
  UPDATE public.tarefa_execucao SET status = 'CANCELADA', cancelado_origem = 'ENTREGA_ABASTECIMENTO' WHERE id = te.id;
  v_r := public._fn_abast_entregar(p_tarefa_id, v_usuario, p_endereco_destino_id, p_quantidade);
  IF NOT (v_r->>'sucesso')::boolean THEN
    RAISE EXCEPTION USING ERRCODE = 'P0001', MESSAGE = jsonb_build_object('codigo', v_r->>'codigo', 'mensagem', v_r->>'mensagem')::text;
  END IF;
  RETURN jsonb_build_object('sucesso', true, 'codigo', 'ABASTECIMENTO_CONCLUIDO', 'mensagem', v_r->>'mensagem',
    'dados', jsonb_build_object('tarefa_concluida', true, 'quantidade_entregue', p_quantidade,
      'quantidade_total_executada', p_quantidade, 'proximo', v_r->'dados'->'proximo'));
END $function$;

-- Lista antiga: só o que está pronto para o abastecedor (descida e devolução ficam no menu novo)
DO $$
DECLARE v_def text := pg_get_functiondef('public.rpc_coletor_abastecimento_listar_tarefas(uuid,uuid)'::regprocedure);
  a text := $x$      AND (t.quantidade_requerida - COALESCE(t.quantidade_executada, 0)) > 0
  ),$x$;
BEGIN
  IF position('abast_tarefa' IN v_def) > 0 THEN RETURN; END IF;
  IF position(a IN v_def) = 0 THEN RAISE EXCEPTION 'rpc_coletor_abastecimento_listar_tarefas mudou: trecho não encontrado.'; END IF;
  EXECUTE replace(v_def, a, $x$      AND (t.quantidade_requerida - COALESCE(t.quantidade_executada, 0)) > 0
      AND NOT EXISTS (SELECT 1 FROM abast_tarefa x WHERE x.tarefa_id = t.id AND x.etapa <> 'PRONTA')
  ),$x$);
END $$;

GRANT EXECUTE ON FUNCTION public.rpc_coletor_abast_listar(uuid, text) TO authenticated;
GRANT EXECUTE ON FUNCTION public.rpc_coletor_abast_assumir(uuid) TO authenticated;
GRANT EXECUTE ON FUNCTION public.rpc_coletor_abast_sair(uuid) TO authenticated;
GRANT EXECUTE ON FUNCTION public.rpc_coletor_abast_conferir_origem(uuid, text) TO authenticated;
GRANT EXECUTE ON FUNCTION public.rpc_coletor_abast_descer(uuid, text, text, uuid) TO authenticated;
GRANT EXECUTE ON FUNCTION public.rpc_coletor_abast_entregar(uuid, text, numeric, uuid) TO authenticated;
GRANT EXECUTE ON FUNCTION public.rpc_coletor_abast_devolver_opcoes(uuid, text) TO authenticated;
GRANT EXECUTE ON FUNCTION public.rpc_coletor_abast_devolver(uuid, text, text, uuid) TO authenticated;
REVOKE ALL ON FUNCTION public.rpc_coletor_abast_listar(uuid, text) FROM anon;
REVOKE ALL ON FUNCTION public.rpc_coletor_abast_assumir(uuid) FROM anon;
REVOKE ALL ON FUNCTION public.rpc_coletor_abast_sair(uuid) FROM anon;
REVOKE ALL ON FUNCTION public.rpc_coletor_abast_conferir_origem(uuid, text) FROM anon;
REVOKE ALL ON FUNCTION public.rpc_coletor_abast_descer(uuid, text, text, uuid) FROM anon;
REVOKE ALL ON FUNCTION public.rpc_coletor_abast_entregar(uuid, text, numeric, uuid) FROM anon;
REVOKE ALL ON FUNCTION public.rpc_coletor_abast_devolver_opcoes(uuid, text) FROM anon;
REVOKE ALL ON FUNCTION public.rpc_coletor_abast_devolver(uuid, text, text, uuid) FROM anon;
