-- Montagem da HU pelo padrão do pallet do produto (plano aprovado em 11/12/2026, fase 1).
-- Pallet completo = lastro (caixas por camada) × camada (camadas) caixas; em unidades × produto.fator_caixa
-- (decisão 2: fator_caixa; vazio ou < 1 = 1). Passar do pallet só avisa (decisão 1): o banco nunca recusa;
-- quando a HU Aberta passa do pallet, grava o evento ACIMA_DO_PALLET no histórico (gatilho em hu_item).

-- 1 · Evento novo no histórico da HU
ALTER TABLE public.hu_evento DROP CONSTRAINT IF EXISTS hu_evento_evento_check;
ALTER TABLE public.hu_evento ADD CONSTRAINT hu_evento_evento_check CHECK (evento = ANY (ARRAY[
  'CRIADA', 'EDITADA', 'ITEM_ADICIONADO', 'ITEM_REMOVIDO', 'FECHADA', 'REABERTA', 'ARMAZENADA', 'MOVIDA',
  'DESMONTADA', 'EXPEDIDA', 'DESCARTADA', 'IMPRESSA', 'VERIFICADA', 'DIVIDIDA', 'JUNTADA', 'ACIMA_DO_PALLET']));

-- 2 · Padrão do pallet de um produto (regra única)
CREATE OR REPLACE FUNCTION public._fn_hu_padrao_pallet(p_produto uuid)
RETURNS TABLE(lastro int, camada int, un_por_caixa numeric, cx_por_pallet int, un_por_pallet numeric,
              peso_un numeric, tem_padrao boolean)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path TO 'public'
AS $function$
  SELECT nullif(p.lastro, 0), nullif(p.camada, 0),
         GREATEST(COALESCE(p.fator_caixa, 1), 1)::numeric,
         CASE WHEN p.lastro > 0 AND p.camada > 0 THEN p.lastro * p.camada END,
         CASE WHEN p.lastro > 0 AND p.camada > 0 THEN (p.lastro * p.camada * GREATEST(COALESCE(p.fator_caixa, 1), 1))::numeric END,
         nullif(p.peso_bruto, 0),
         COALESCE(p.lastro > 0 AND p.camada > 0, false)
    FROM public.produto p WHERE p.id = p_produto;
$function$;

-- 3 · Ocupação da HU: por produto, a fração do pallet dele (só produtos com padrão)
CREATE OR REPLACE FUNCTION public._fn_hu_ocupacao(p_tenant uuid, p_hu uuid)
RETURNS TABLE(produto_id uuid, unidades numeric, un_por_pallet numeric, peso_un numeric, fracao numeric)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path TO 'public'
AS $function$
  SELECT i.produto_id, sum(i.quantidade), pp.un_por_pallet, pp.peso_un,
         CASE WHEN pp.tem_padrao THEN sum(i.quantidade) / pp.un_por_pallet END
    FROM public.hu_item i
    CROSS JOIN LATERAL public._fn_hu_padrao_pallet(i.produto_id) pp
   WHERE i.tenant_id = p_tenant AND i.hu_id = p_hu
   GROUP BY i.produto_id, pp.un_por_pallet, pp.peso_un, pp.tem_padrao;
$function$;

REVOKE ALL ON FUNCTION public._fn_hu_padrao_pallet(uuid) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public._fn_hu_ocupacao(uuid, uuid) FROM PUBLIC, anon, authenticated;

-- 4 · Consulta da montagem para o coletor (sem HU: só o padrão, para a conversão em caixas e camadas)
CREATE OR REPLACE FUNCTION public.rpc_coletor_hu_montagem(p_hu_id uuid, p_produto_id uuid)
RETURNS jsonb
LANGUAGE plpgsql
STABLE SECURITY DEFINER
SET search_path TO 'public'
AS $function$
DECLARE v_ctx jsonb; v_tenant uuid; v_hu record; v_pp record; v_na numeric := 0; v_cx int; v_ocup numeric := 0;
        v_sem int := 0; v_prod int := 0; v_unid numeric := 0; v_peso numeric; v_hu_json jsonb; v_na_json jsonb;
BEGIN
  v_ctx := public._fn_hu_contexto(ARRAY['coletor.recebimento:EXECUTE','coletor.armazenagem:EXECUTE','coletor.armazenagem:READ']);
  IF NOT (v_ctx->>'sucesso')::boolean THEN RETURN v_ctx; END IF;
  v_tenant := (v_ctx->>'tenant_id')::uuid;

  IF NOT EXISTS (SELECT 1 FROM public.produto p WHERE p.id = p_produto_id AND p.tenant_id = v_tenant) THEN
    RETURN jsonb_build_object('sucesso', false, 'codigo', 'PRODUTO_NAO_ENCONTRADO', 'mensagem', 'Produto não encontrado.');
  END IF;
  SELECT * INTO v_pp FROM public._fn_hu_padrao_pallet(p_produto_id);

  IF p_hu_id IS NOT NULL THEN
    SELECT h.id, h.codigo_hu, h.status::text AS status, h.tipo_hu::text AS tipo INTO v_hu
      FROM public.hu h WHERE h.id = p_hu_id AND h.tenant_id = v_tenant AND h.id <> public.hu_padrao();
    IF NOT FOUND THEN
      RETURN jsonb_build_object('sucesso', false, 'codigo', 'NAO_ENCONTRADO', 'mensagem', 'HU não encontrada.');
    END IF;
    SELECT COALESCE(sum(o.unidades) FILTER (WHERE o.produto_id = p_produto_id), 0),
           COALESCE(sum(o.fracao), 0),
           count(*) FILTER (WHERE o.fracao IS NULL),
           count(*),
           COALESCE(sum(o.unidades), 0),
           sum(o.unidades * o.peso_un)
      INTO v_na, v_ocup, v_sem, v_prod, v_unid, v_peso
      FROM public._fn_hu_ocupacao(v_tenant, p_hu_id) o;
    v_cx := floor(v_na / v_pp.un_por_caixa);
    v_hu_json := jsonb_build_object('hu_id', v_hu.id, 'codigo_hu', v_hu.codigo_hu, 'status', v_hu.status, 'tipo_hu', v_hu.tipo,
                                    'produtos', v_prod, 'unidades', v_unid);
    v_na_json := jsonb_build_object(
      'unidades', v_na,
      'caixas', v_cx,
      'sobra_un', v_na - v_cx * v_pp.un_por_caixa,
      'camadas_completas', CASE WHEN v_pp.tem_padrao THEN floor(v_cx::numeric / v_pp.lastro) END,
      'caixas_na_camada', CASE WHEN v_pp.tem_padrao THEN v_cx % v_pp.lastro END,
      'ainda_cabe_un', CASE WHEN v_pp.tem_padrao THEN GREATEST(v_pp.un_por_pallet - v_na, 0) END);
  END IF;

  RETURN jsonb_build_object('sucesso', true, 'codigo', 'OK', 'dados', jsonb_build_object(
    'produto', jsonb_build_object('produto_id', p_produto_id, 'tem_padrao', v_pp.tem_padrao,
      'lastro', v_pp.lastro, 'camada', v_pp.camada, 'un_por_caixa', v_pp.un_por_caixa,
      'cx_por_pallet', v_pp.cx_por_pallet, 'un_por_pallet', v_pp.un_por_pallet, 'peso_un', v_pp.peso_un),
    'hu', v_hu_json,
    'na_hu', v_na_json,
    'ocupacao', CASE WHEN p_hu_id IS NOT NULL THEN jsonb_build_object(
      'fracao', round(v_ocup, 6), 'mista', v_prod > 1 OR (v_prod = 1 AND v_na = 0),
      'produtos_sem_padrao', v_sem) END,
    'peso', CASE WHEN p_hu_id IS NOT NULL THEN jsonb_build_object(
      'estimado_kg', round(v_peso, 1),
      'pallet_kg', CASE WHEN v_pp.tem_padrao AND v_pp.peso_un IS NOT NULL THEN round(v_pp.un_por_pallet * v_pp.peso_un, 1) END) END));
END $function$;

REVOKE ALL ON FUNCTION public.rpc_coletor_hu_montagem(uuid, uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.rpc_coletor_hu_montagem(uuid, uuid) TO authenticated;

-- 5 · Gatilho: item entrando numa HU Aberta que passa do pallet → evento ACIMA_DO_PALLET (nunca recusa)
CREATE OR REPLACE FUNCTION public._fn_hu_item_acima_pallet()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public'
AS $function$
DECLARE v_status text; v_pp record; v_ocup numeric; v_exc numeric; v_add numeric; v_usuario uuid; v_sku text;
BEGIN
  v_add := NEW.quantidade - CASE WHEN TG_OP = 'UPDATE' THEN COALESCE(OLD.quantidade, 0) ELSE 0 END;
  IF v_add <= 0 OR NEW.hu_id = public.hu_padrao() THEN RETURN NEW; END IF;
  SELECT h.status::text INTO v_status FROM public.hu h WHERE h.id = NEW.hu_id;
  IF v_status IS DISTINCT FROM 'ABERTA' THEN RETURN NEW; END IF;
  SELECT * INTO v_pp FROM public._fn_hu_padrao_pallet(NEW.produto_id);
  IF NOT COALESCE(v_pp.tem_padrao, false) THEN RETURN NEW; END IF;
  SELECT COALESCE(sum(o.fracao), 0) INTO v_ocup FROM public._fn_hu_ocupacao(NEW.tenant_id, NEW.hu_id) o;
  IF v_ocup <= 1 THEN RETURN NEW; END IF;
  -- Excesso em unidades deste produto (num pallet de um produto só = o que passou do pallet)
  v_exc := least((v_ocup - 1) * v_pp.un_por_pallet, v_add);
  SELECT u.id INTO v_usuario FROM public.usuario u WHERE u.auth_user_id = auth.uid() AND u.tenant_id = NEW.tenant_id LIMIT 1;
  SELECT p.sku INTO v_sku FROM public.produto p WHERE p.id = NEW.produto_id;
  PERFORM public._fn_hu_evento(NEW.tenant_id, NEW.hu_id, 'ACIMA_DO_PALLET', v_status, v_status,
    COALESCE(v_usuario, NEW.created_by),
    format('%s: %s un. acima do pallet do produto (%s cx de %s un.).', v_sku, round(v_exc, 2),
           v_pp.cx_por_pallet, v_pp.un_por_caixa),
    jsonb_build_object('produto_id', NEW.produto_id, 'sku', v_sku, 'adicionado_un', v_add,
      'excesso_un', round(v_exc, 2), 'excesso_cx', round(v_exc / v_pp.un_por_caixa, 2),
      'ocupacao', round(v_ocup, 4), 'un_por_pallet', v_pp.un_por_pallet, 'cx_por_pallet', v_pp.cx_por_pallet));
  RETURN NEW;
END $function$;
REVOKE ALL ON FUNCTION public._fn_hu_item_acima_pallet() FROM PUBLIC, anon, authenticated;

DROP TRIGGER IF EXISTS trg_hu_item_acima_pallet ON public.hu_item;
CREATE TRIGGER trg_hu_item_acima_pallet AFTER INSERT OR UPDATE OF quantidade ON public.hu_item
  FOR EACH ROW EXECUTE FUNCTION public._fn_hu_item_acima_pallet();
