-- Trava na troca do tipo do endereço (pulmão ⇄ picking), pedido do dono em 18/12/2026.
-- Uma análise só decide o que impede a troca; a tela pergunta antes (rpc_endereco_troca_tipo_verificar)
-- e o gatilho recusa ao gravar, com o mesmo texto. O gatilho só roda quando o tipo muda de fato.
--
-- Pulmão → picking: HU no endereço (pelo cadastro da HU ou por saldo em HU) e reserva de pulmão ativa.
-- Picking → pulmão: produto mapeado como picking (picking_produto ativo).
-- Os dois sentidos: tarefa aberta com origem ou destino no endereço (inclui abastecimento e ordem de movimentação).

CREATE OR REPLACE FUNCTION public._fn_endereco_troca_tipo_analise(p_tenant uuid, p_endereco uuid, p_tipo_novo text)
RETURNS jsonb
LANGUAGE plpgsql
STABLE SECURITY DEFINER
SET search_path TO 'public'
AS $function$
DECLARE
  e record;
  v_bloq jsonb := '[]'::jsonb;
  v_n int; v_ex text; v_ate timestamptz;
  v_padrao constant uuid := '00000000-0000-0000-0000-000000000000';
BEGIN
  SELECT en.id, en.descricao, en.tipo_endereco::text AS tipo INTO e
    FROM public.endereco en WHERE en.id = p_endereco AND en.tenant_id = p_tenant;
  IF e.id IS NULL THEN
    RETURN jsonb_build_object('pode', false, 'bloqueios', jsonb_build_array(jsonb_build_object(
      'codigo', 'ENDERECO_NAO_ENCONTRADO', 'mensagem', 'Endereço não encontrado. Atualize a lista.', 'quantidade', 0)));
  END IF;
  IF p_tipo_novo IS NULL OR p_tipo_novo NOT IN ('PULMAO', 'PICKING') THEN
    RETURN jsonb_build_object('pode', false, 'tipo_atual', e.tipo, 'bloqueios', jsonb_build_array(jsonb_build_object(
      'codigo', 'TIPO_ENDERECO_INVALIDO', 'mensagem', 'Escolha Pulmão ou Picking.', 'quantidade', 0)));
  END IF;
  IF p_tipo_novo = e.tipo THEN
    RETURN jsonb_build_object('pode', true, 'tipo_atual', e.tipo, 'tipo_novo', p_tipo_novo, 'bloqueios', '[]'::jsonb);
  END IF;

  IF e.tipo = 'PULMAO' THEN
    -- HU no endereço: pelo cadastro da HU ou por saldo em HU (pega cadastro desatualizado)
    WITH hus AS (
      SELECT h.id, h.codigo_hu FROM public.hu h
       WHERE h.tenant_id = p_tenant AND h.endereco_id = e.id
         AND h.status::text IN ('ABERTA', 'FECHADA', 'EM_TRANSITO', 'ARMAZENADA')
      UNION
      SELECT h.id, h.codigo_hu FROM public.estoque_geral g JOIN public.hu h ON h.id = g.hu_id
       WHERE g.tenant_id = p_tenant AND g.endereco_id = e.id AND g.quantidade_total > 0 AND g.hu_id <> v_padrao)
    SELECT count(*), string_agg(codigo_hu, ', ' ORDER BY codigo_hu) FILTER (WHERE rn <= 3)
      INTO v_n, v_ex
      FROM (SELECT hus.*, row_number() OVER (ORDER BY codigo_hu) rn FROM hus) x;
    IF v_n > 0 THEN
      v_bloq := v_bloq || jsonb_build_object('codigo', 'TROCA_TIPO_HU_NO_ENDERECO', 'quantidade', v_n,
        'mensagem', format('O endereço tem %s %s (%s%s). Leve para outro pulmão pelo coletor em Movimentar pulmão › Mover HU e depois troque o tipo.',
                           v_n, CASE WHEN v_n = 1 THEN 'HU' ELSE 'HUs' END, v_ex, CASE WHEN v_n > 3 THEN '…' ELSE '' END));
    END IF;

    SELECT count(*), max(r.expira_em) INTO v_n, v_ate FROM public.armz_reserva_endereco r
     WHERE r.tenant_id = p_tenant AND r.endereco_id = e.id AND r.expira_em > now();
    IF v_n > 0 THEN
      v_bloq := v_bloq || jsonb_build_object('codigo', 'TROCA_TIPO_RESERVA_PULMAO', 'quantidade', v_n,
        'mensagem', format('Há HU a caminho deste pulmão, com o destino reservado até %s. Espere a armazenagem terminar e tente de novo.',
                           to_char(v_ate AT TIME ZONE 'America/Fortaleza', 'HH24:MI')));
    END IF;
  ELSE
    SELECT count(*), string_agg(p.sku, ', ' ORDER BY p.sku) FILTER (WHERE rn <= 3) INTO v_n, v_ex
      FROM (SELECT pp.produto_id, row_number() OVER (ORDER BY pr.sku) rn FROM public.picking_produto pp
              JOIN public.produto pr ON pr.id = pp.produto_id
             WHERE pp.tenant_id = p_tenant AND pp.endereco_id = e.id AND pp.ativo) x
      JOIN public.produto p ON p.id = x.produto_id;
    IF v_n > 0 THEN
      v_bloq := v_bloq || jsonb_build_object('codigo', 'TROCA_TIPO_PICKING_MAPEADO', 'quantidade', v_n,
        'mensagem', format('O endereço é picking de %s %s (SKU %s%s). Tire o picking no cadastro do produto (aba Picking) ou pela Mudança de picking e depois troque o tipo.',
                           v_n, CASE WHEN v_n = 1 THEN 'produto' ELSE 'produtos' END, v_ex, CASE WHEN v_n > 3 THEN '…' ELSE '' END));
    END IF;
  END IF;

  -- Tarefa aberta com o endereço na origem ou no destino (dos dois lados)
  WITH ids AS (
    SELECT t.id FROM public.tarefa t
     WHERE t.tenant_id = p_tenant AND (t.id_local_origem = e.id OR t.id_local_destino = e.id)
       AND t.status::text NOT IN ('CONCLUIDA', 'AUDITADA', 'CANCELADA')
    UNION
    SELECT a.tarefa_id FROM public.abast_tarefa a
     WHERE a.tenant_id = p_tenant AND e.id IN (a.picking_endereco_id, a.endereco_origem_id, a.endereco_atual_id)
       AND a.etapa NOT IN ('CONCLUIDA', 'CANCELADA')
    UNION
    SELECT m.tarefa_id FROM public.ordem_movimentacao_tarefa m
     WHERE m.tenant_id = p_tenant AND e.id IN (m.endereco_origem_id, m.endereco_destino_id)
       AND m.etapa IN ('AGUARDANDO', 'EM_MOVIMENTO')),
  det AS (
    SELECT tt.codigo, t.criado_em, row_number() OVER (ORDER BY t.criado_em) rn
      FROM ids JOIN public.tarefa t ON t.id = ids.id JOIN public.tipo_tarefa tt ON tt.id = t.tipo_tarefa_id)
  SELECT count(*), string_agg(codigo || ' de ' || to_char(criado_em AT TIME ZONE 'America/Fortaleza', 'DD/MM/YYYY'), ', ' ORDER BY criado_em)
                     FILTER (WHERE rn <= 3)
    INTO v_n, v_ex FROM det;
  IF v_n > 0 THEN
    v_bloq := v_bloq || jsonb_build_object('codigo', 'TROCA_TIPO_TAREFA_ABERTA', 'quantidade', v_n,
      'mensagem', format('Há %s %s neste endereço (%s%s). Conclua ou cancele e depois troque o tipo.',
                         v_n, CASE WHEN v_n = 1 THEN 'tarefa aberta' ELSE 'tarefas abertas' END, v_ex, CASE WHEN v_n > 3 THEN '…' ELSE '' END));
  END IF;

  RETURN jsonb_build_object('pode', jsonb_array_length(v_bloq) = 0, 'endereco', e.descricao,
                            'tipo_atual', e.tipo, 'tipo_novo', p_tipo_novo, 'bloqueios', v_bloq);
END $function$;

-- Prévia para a tela (somente leitura)
CREATE OR REPLACE FUNCTION public.rpc_endereco_troca_tipo_verificar(p_endereco_id uuid, p_tipo_novo text)
RETURNS jsonb
LANGUAGE plpgsql
STABLE SECURITY DEFINER
SET search_path TO 'public'
AS $function$
DECLARE v_ctx jsonb; v_a jsonb;
BEGIN
  v_ctx := public._fn_mov_contexto(ARRAY['web.armazem.enderecos:UPDATE', 'web.armazem.enderecos:READ']);
  IF NOT (v_ctx->>'sucesso')::boolean THEN RETURN v_ctx; END IF;
  v_a := public._fn_endereco_troca_tipo_analise((v_ctx->>'tenant_id')::uuid, p_endereco_id, p_tipo_novo);
  RETURN jsonb_build_object('sucesso', true,
    'codigo', CASE WHEN (v_a->>'pode')::boolean THEN 'TROCA_TIPO_LIVRE' ELSE 'ENDERECO_TROCA_TIPO_BLOQUEADA' END,
    'mensagem', CASE WHEN (v_a->>'pode')::boolean THEN 'Pode trocar o tipo.'
                     ELSE (SELECT string_agg(b->>'mensagem', ' ') FROM jsonb_array_elements(v_a->'bloqueios') b) END,
    'dados', v_a);
END $function$;

-- Garantia ao gravar
CREATE OR REPLACE FUNCTION public._fn_endereco_validar_troca_tipo()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public'
AS $function$
DECLARE v_a jsonb;
BEGIN
  v_a := public._fn_endereco_troca_tipo_analise(NEW.tenant_id, OLD.id, NEW.tipo_endereco::text);
  IF NOT (v_a->>'pode')::boolean THEN
    RAISE EXCEPTION USING ERRCODE = 'P0001', MESSAGE = jsonb_build_object(
      'codigo', 'ENDERECO_TROCA_TIPO_BLOQUEADA',
      'mensagem', (SELECT string_agg(b->>'mensagem', ' ') FROM jsonb_array_elements(v_a->'bloqueios') b),
      'bloqueios', v_a->'bloqueios')::text;
  END IF;
  RETURN NEW;
END $function$;

REVOKE ALL ON FUNCTION public._fn_endereco_troca_tipo_analise(uuid, uuid, text) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public._fn_endereco_validar_troca_tipo() FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.rpc_endereco_troca_tipo_verificar(uuid, text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.rpc_endereco_troca_tipo_verificar(uuid, text) TO authenticated, service_role;

DROP TRIGGER IF EXISTS trg_endereco_troca_tipo ON public.endereco;
CREATE TRIGGER trg_endereco_troca_tipo
  BEFORE UPDATE OF tipo_endereco ON public.endereco
  FOR EACH ROW WHEN (OLD.tipo_endereco IS DISTINCT FROM NEW.tipo_endereco)
  EXECUTE FUNCTION public._fn_endereco_validar_troca_tipo();
